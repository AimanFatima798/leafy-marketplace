import crypto from 'node:crypto';
import * as webPush from 'web-push';
import {
  decryptPushSubscription,
  encryptPushSubscription,
  subscriptionEndpointHash,
} from '../lib/push-subscription-crypto.js';

export function createPushService({ repository, environment, logger, clock = () => new Date() }) {
  const configured = Boolean(environment.VAPID_PUBLIC_KEY);
  if (configured) {
    webPush.setVapidDetails(
      environment.VAPID_SUBJECT,
      environment.VAPID_PUBLIC_KEY,
      environment.VAPID_PRIVATE_KEY,
    );
  }

  async function send(subscriptionRow, payload, topic) {
    const subscription = decryptPushSubscription(
      subscriptionRow.encrypted_subscription,
      environment.PUSH_SUBSCRIPTION_ENCRYPTION_KEY,
    );
    return webPush.sendNotification(subscription, JSON.stringify(payload), {
      TTL: 3600,
      urgency: 'high',
      topic,
    });
  }

  return {
    configuration() {
      return { configured, publicKey: configured ? environment.VAPID_PUBLIC_KEY : null };
    },

    async subscribe(userId, subscription, userAgent) {
      if (!configured) return { configured: false };
      await repository.saveSubscription(userId, {
        endpointHash: subscriptionEndpointHash(subscription.endpoint),
        encryptedSubscription: encryptPushSubscription(
          subscription,
          environment.PUSH_SUBSCRIPTION_ENCRYPTION_KEY,
        ),
        userAgent: userAgent?.slice(0, 500),
      });
      return { configured: true, subscribed: true };
    },

    async unsubscribe(userId, endpoint) {
      await repository.removeSubscription(userId, subscriptionEndpointHash(endpoint));
      return { subscribed: false };
    },

    async sendTest(userId, endpoint) {
      if (!configured) return { configured: false, sent: 0 };
      const subscriptions = await repository.subscriptionsForUser(
        userId,
        subscriptionEndpointHash(endpoint),
      );
      let sent = 0;
      const testId = Date.now();
      for (const subscription of subscriptions) {
        try {
          await send(
            subscription,
            {
              title: 'Leafy test notification',
              body: 'Background watering reminders are working on this device.',
              url: '/customer/garden',
              tag: `leafy-test-${testId}`,
            },
            `leafy-test-${testId}`.slice(0, 32),
          );
          sent += 1;
        } catch (error) {
          const permanent = error?.statusCode === 404 || error?.statusCode === 410;
          if (permanent) {
            await repository.markSubscriptionExpired(subscription.subscription_id);
          }
          logger?.warn?.({ statusCode: error?.statusCode }, 'Test push delivery failed');
        }
      }
      return { configured: true, sent, subscribed: subscriptions.length };
    },

    async dispatch() {
      if (!configured) throw new Error('Web Push credentials are not configured');
      const now = clock();
      const queued = await repository.queueDueReminders(now);
      const deliveries = await repository.claimDeliveries(now);
      let sent = 0;
      let failed = 0;
      for (const delivery of deliveries) {
        try {
          const topic = crypto
            .createHash('sha256')
            .update(`${delivery.reminder_id}:${new Date(delivery.scheduled_for).toISOString()}`)
            .digest('base64url')
            .slice(0, 32);
          const currentDay = Number(delivery.duration_days) - Number(delivery.remaining_days);
          await send(
            delivery,
            {
              title: 'Leafy watering reminder',
              body: `${delivery.nickname}: ${delivery.title}. Day ${currentDay} of ${delivery.duration_days}.`,
              url: '/customer/garden',
              tag: topic,
            },
            topic,
          );
          await repository.markDeliverySent(delivery.id, delivery.subscription_id, clock());
          sent += 1;
        } catch (error) {
          const permanent = error?.statusCode === 404 || error?.statusCode === 410;
          await repository.markDeliveryFailed(delivery.id, delivery.subscription_id, {
            message: permanent ? 'Push subscription expired' : 'Push delivery failed',
            permanent,
            retryAt: new Date(clock().getTime() + 5 * 60 * 1000),
          });
          logger?.warn?.(
            { deliveryId: delivery.id, statusCode: error?.statusCode },
            'Reminder push delivery failed',
          );
          failed += 1;
        }
      }
      return { ...queued, claimed: deliveries.length, sent, failed };
    },
  };
}
