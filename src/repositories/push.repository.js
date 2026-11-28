import { addLocalReminderDays } from '../lib/reminder-schedule.js';

export function createPushRepository(database) {
  function safeLimit(value) {
    return Math.min(Math.max(Number.parseInt(value, 10) || 100, 1), 500);
  }

  return {
    async saveSubscription(userId, { endpointHash, encryptedSubscription, userAgent }) {
      await database.execute(
        `INSERT INTO push_subscriptions
           (user_id, endpoint_hash, encrypted_subscription, user_agent, is_active, failure_count)
         VALUES (?, ?, ?, ?, TRUE, 0)
         ON DUPLICATE KEY UPDATE
           user_id = VALUES(user_id), encrypted_subscription = VALUES(encrypted_subscription),
           user_agent = VALUES(user_agent), is_active = TRUE, failure_count = 0`,
        [userId, endpointHash, encryptedSubscription, userAgent ?? null],
      );
    },

    async removeSubscription(userId, endpointHash) {
      const [result] = await database.execute(
        `UPDATE push_subscriptions
         SET is_active = FALSE
         WHERE user_id = ? AND endpoint_hash = ?`,
        [userId, endpointHash],
      );
      return result.affectedRows > 0;
    },

    async subscriptionsForUser(userId, endpointHash) {
      const [rows] = await database.execute(
        `SELECT id AS subscription_id, encrypted_subscription
         FROM push_subscriptions
         WHERE user_id = ? AND is_active = TRUE
           AND (? IS NULL OR endpoint_hash = ?)`,
        [userId, endpointHash ?? null, endpointHash ?? null],
      );
      return rows;
    },

    async markSubscriptionExpired(subscriptionId) {
      await database.execute(
        `UPDATE push_subscriptions
         SET is_active = FALSE, failure_count = failure_count + 1
         WHERE id = ?`,
        [subscriptionId],
      );
    },

    async queueDueReminders(now, limit = 100) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [reminders] = await connection.execute(
          `SELECT cr.id, cr.next_due_at, cr.remaining_days, cr.timezone,
                  cr.title, gp.nickname, gp.user_id
           FROM care_reminders cr
           INNER JOIN garden_plants gp ON gp.id = cr.garden_plant_id
           WHERE cr.status = 'active' AND cr.remaining_days > 0 AND cr.next_due_at <= ?
           ORDER BY cr.next_due_at, cr.id
           LIMIT ${safeLimit(limit)}
           FOR UPDATE SKIP LOCKED`,
          [now],
        );

        let queued = 0;
        for (const reminder of reminders) {
          let scheduledFor = new Date(reminder.next_due_at);
          let remainingDays = Number(reminder.remaining_days);
          let latestDue = scheduledFor;
          while (scheduledFor <= now && remainingDays > 0) {
            latestDue = scheduledFor;
            remainingDays -= 1;
            scheduledFor = addLocalReminderDays(scheduledFor, 1, reminder.timezone);
          }

          const [subscriptions] = await connection.execute(
            `SELECT id FROM push_subscriptions
             WHERE user_id = ? AND is_active = TRUE`,
            [reminder.user_id],
          );
          for (const subscription of subscriptions) {
            const [result] = await connection.execute(
              `INSERT IGNORE INTO reminder_push_deliveries
                 (reminder_id, subscription_id, scheduled_for)
               VALUES (?, ?, ?)`,
              [reminder.id, subscription.id, latestDue],
            );
            queued += result.affectedRows;
          }

          await connection.execute(
            `UPDATE care_reminders
             SET remaining_days = ?, interval_days = GREATEST(?, 1),
                 next_due_at = ?, last_notified_at = ?,
                 status = ?, is_active = ?
             WHERE id = ?`,
            [
              remainingDays,
              remainingDays,
              scheduledFor,
              latestDue,
              remainingDays === 0 ? 'completed' : 'active',
              remainingDays > 0,
              reminder.id,
            ],
          );
        }
        await connection.commit();
        return { reminders: reminders.length, deliveries: queued };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async claimDeliveries(now, limit = 100) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT rpd.id, rpd.reminder_id, rpd.scheduled_for,
                  ps.id AS subscription_id, ps.encrypted_subscription,
                  cr.title, cr.duration_days, cr.remaining_days, gp.nickname
           FROM reminder_push_deliveries rpd
           INNER JOIN push_subscriptions ps ON ps.id = rpd.subscription_id
           INNER JOIN care_reminders cr ON cr.id = rpd.reminder_id
           INNER JOIN garden_plants gp ON gp.id = cr.garden_plant_id
           WHERE rpd.status IN ('pending', 'failed')
             AND rpd.attempt_count < 5 AND rpd.next_attempt_at <= ?
             AND ps.is_active = TRUE
           ORDER BY rpd.next_attempt_at, rpd.id
           LIMIT ${safeLimit(limit)}
           FOR UPDATE SKIP LOCKED`,
          [now],
        );
        if (rows.length) {
          const placeholders = rows.map(() => '?').join(', ');
          await connection.execute(
            `UPDATE reminder_push_deliveries
             SET status = 'sending', claimed_at = ?, attempt_count = attempt_count + 1
             WHERE id IN (${placeholders})`,
            [now, ...rows.map((row) => row.id)],
          );
        }
        await connection.commit();
        return rows;
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async markDeliverySent(deliveryId, subscriptionId, deliveredAt) {
      await database.execute(
        `UPDATE reminder_push_deliveries
         SET status = 'sent', delivered_at = ?, last_error = NULL
         WHERE id = ? AND status = 'sending'`,
        [deliveredAt, deliveryId],
      );
      await database.execute(
        `UPDATE push_subscriptions
         SET last_success_at = ?, failure_count = 0
         WHERE id = ?`,
        [deliveredAt, subscriptionId],
      );
    },

    async markDeliveryFailed(deliveryId, subscriptionId, { message, permanent, retryAt }) {
      await database.execute(
        `UPDATE reminder_push_deliveries
         SET status = 'failed', last_error = ?, next_attempt_at = ?
         WHERE id = ?`,
        [message.slice(0, 500), retryAt, deliveryId],
      );
      await database.execute(
        `UPDATE push_subscriptions
         SET failure_count = failure_count + 1, is_active = IF(?, FALSE, is_active)
         WHERE id = ?`,
        [permanent, subscriptionId],
      );
    },
  };
}
