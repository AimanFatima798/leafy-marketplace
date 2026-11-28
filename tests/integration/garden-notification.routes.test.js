import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';

const environment = {
  NODE_ENV: 'test',
  APP_ORIGIN: 'http://localhost:3000',
  COOKIE_SECRET: 'a-different-cookie-secret-with-32-characters',
  SESSION_TTL_HOURS: 12,
  TRUST_PROXY: false,
};

function context(identity) {
  const authRepository = { findSessionIdentity: vi.fn().mockResolvedValue(identity) };
  const authService = {
    login: vi.fn().mockResolvedValue({
      token: 'opaque-session-token',
      expiresAt: new Date(Date.now() + 60_000),
      user: identity,
    }),
  };
  const gardenService = {
    garden: vi.fn().mockResolvedValue([]),
    eligiblePurchases: vi.fn().mockResolvedValue([]),
    addGardenPlant: vi.fn(),
    updateGardenPlant: vi.fn(),
    deleteGardenPlant: vi.fn(),
    reminders: vi.fn().mockResolvedValue([]),
    createReminder: vi.fn().mockResolvedValue({ id: '5' }),
    updateReminder: vi.fn(),
    completeReminder: vi.fn(),
    deleteReminder: vi.fn(),
  };
  const operationsService = {
    notifications: vi.fn().mockResolvedValue({
      items: [],
      meta: { page: 1, pageSize: 12, total: 0, totalPages: 0, unread: 0 },
    }),
    markNotificationRead: vi.fn(),
    markAllNotificationsRead: vi.fn(),
    nurseryReport: vi.fn(),
  };
  const pushService = {
    configuration: vi.fn().mockReturnValue({ configured: true, publicKey: 'public-key' }),
    subscribe: vi.fn().mockResolvedValue({ configured: true, subscribed: true }),
    unsubscribe: vi.fn().mockResolvedValue({ subscribed: false }),
    sendTest: vi.fn().mockResolvedValue({ configured: true, sent: 1, subscribed: 1 }),
  };
  const app = createApp({
    environment,
    database: { query: vi.fn() },
    logger: pino({ level: 'silent' }),
    overrides: { authRepository, authService, gardenService, operationsService, pushService },
  });
  return { app, gardenService, operationsService, pushService };
}

async function signIn(agent) {
  const csrfResponse = await agent.get('/api/v1/auth/csrf');
  const csrfToken = csrfResponse.body.data.csrfToken;
  await agent
    .post('/api/v1/auth/login')
    .set('Origin', environment.APP_ORIGIN)
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'user@example.com', password: 'Password123' });
  return csrfToken;
}

describe('garden and notification routes', () => {
  it('saves and tests only the signed-in customer push endpoint', async () => {
    const { app, pushService } = context({
      id: 3,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    });
    const agent = request.agent(app);
    const csrfToken = await signIn(agent);
    const subscription = {
      endpoint: 'https://push.example.test/device/123',
      keys: {
        p256dh: 'A'.repeat(65),
        auth: 'B'.repeat(24),
      },
    };

    const subscribeResponse = await agent
      .post('/api/v1/push/subscriptions')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send(subscription);
    const testResponse = await agent
      .post('/api/v1/push/test')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ endpoint: subscription.endpoint });

    expect(subscribeResponse.status).toBe(201);
    expect(testResponse.status).toBe(200);
    expect(pushService.subscribe).toHaveBeenCalledWith('3', subscription, undefined);
    expect(pushService.sendTest).toHaveBeenCalledWith('3', subscription.endpoint);
  });

  it('rejects insecure push subscription endpoints', async () => {
    const { app, pushService } = context({
      id: 3,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    });
    const agent = request.agent(app);
    const csrfToken = await signIn(agent);
    const response = await agent
      .post('/api/v1/push/subscriptions')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({
        endpoint: 'http://push.example.test/device/123',
        keys: { p256dh: 'A'.repeat(65), auth: 'B'.repeat(24) },
      });

    expect(response.status).toBe(422);
    expect(pushService.subscribe).not.toHaveBeenCalled();
  });

  it('lists delivered garden purchases for the signed-in customer', async () => {
    const { app, gardenService } = context({
      id: 3,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    });
    gardenService.eligiblePurchases.mockResolvedValue([
      { source_order_item_id: '12', plant_name: 'Snake Plant' },
    ]);
    const agent = request.agent(app);
    await signIn(agent);

    const response = await agent.get('/api/v1/garden/eligible-purchases');

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([{ source_order_item_id: '12', plant_name: 'Snake Plant' }]);
    expect(gardenService.eligiblePurchases).toHaveBeenCalledWith('3');
  });

  it('prevents nursery owners from reading customer gardens', async () => {
    const { app, gardenService } = context({
      id: 5,
      name: 'Owner',
      email: 'owner@example.com',
      role: 'nursery_owner',
      status: 'active',
      nursery_id: 2,
      nursery_status: 'approved',
    });
    const agent = request.agent(app);
    await signIn(agent);
    const response = await agent.get('/api/v1/garden');

    expect(response.status).toBe(403);
    expect(gardenService.garden).not.toHaveBeenCalled();
  });

  it('validates reminder recurrence before creation', async () => {
    const { app, gardenService } = context({
      id: 3,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    });
    const agent = request.agent(app);
    const csrfToken = await signIn(agent);
    const response = await agent
      .post('/api/v1/reminders')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({
        gardenPlantId: '2',
        type: 'watering',
        title: 'Water gently',
        durationDays: 0,
        nextDueAt: '2026-12-01T10:00:00.000Z',
      });

    expect(response.status).toBe(422);
    expect(gardenService.createReminder).not.toHaveBeenCalled();
  });

  it('allows any authenticated role to see only its own notifications', async () => {
    const { app, operationsService } = context({
      id: 5,
      name: 'Owner',
      email: 'owner@example.com',
      role: 'nursery_owner',
      status: 'active',
      nursery_id: 2,
      nursery_status: 'approved',
    });
    const agent = request.agent(app);
    await signIn(agent);
    const response = await agent.get('/api/v1/notifications?page=1&pageSize=10');

    expect(response.status).toBe(200);
    expect(operationsService.notifications).toHaveBeenCalledWith('5', {
      page: 1,
      pageSize: 10,
      offset: 0,
    });
  });
});
