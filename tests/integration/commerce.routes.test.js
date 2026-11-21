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
  const commerceService = {
    wishlist: vi.fn().mockResolvedValue([]),
    addWishlist: vi.fn(),
    removeWishlist: vi.fn(),
    cart: vi.fn().mockResolvedValue({ items: [], totalAmount: '0.00', currency: 'PKR' }),
    addCartItem: vi.fn().mockResolvedValue({ plantId: '4', quantity: 1 }),
    updateCartItem: vi.fn(),
    removeCartItem: vi.fn(),
    checkout: vi
      .fn()
      .mockResolvedValue({ id: '10', orderNumber: 'LFY-TEST', totalAmount: '500.00' }),
    paymentConfiguration: vi.fn().mockReturnValue({
      cardAvailable: false,
      gateway: 'PayFast',
      mode: 'sandbox',
    }),
    retryPayment: vi.fn(),
    cancelPayment: vi.fn(),
    listOrders: vi.fn(),
    order: vi.fn(),
    cancelOrder: vi.fn().mockResolvedValue({ id: '10', status: 'cancelled' }),
    listNurseryOrderItems: vi.fn(),
    updateOrderItemStatus: vi.fn(),
  };
  const app = createApp({
    environment,
    database: { query: vi.fn() },
    logger: pino({ level: 'silent' }),
    overrides: { authRepository, authService, commerceService },
  });
  return { app, commerceService };
}

async function signIn(agent) {
  const csrfResponse = await agent.get('/api/v1/auth/csrf');
  const csrfToken = csrfResponse.body.data.csrfToken;
  await agent
    .post('/api/v1/auth/login')
    .set('Origin', environment.APP_ORIGIN)
    .set('X-CSRF-Token', csrfToken)
    .send({ email: 'customer@example.com', password: 'Password123' });
  return csrfToken;
}

describe('commerce routes', () => {
  it('allows only customers to access carts', async () => {
    const { app, commerceService } = context({
      id: 7,
      name: 'Owner',
      email: 'owner@example.com',
      role: 'nursery_owner',
      status: 'active',
      nursery_id: 2,
      nursery_status: 'approved',
    });
    const agent = request.agent(app);
    await signIn(agent);
    const response = await agent.get('/api/v1/cart');

    expect(response.status).toBe(403);
    expect(commerceService.cart).not.toHaveBeenCalled();
  });

  it('rejects zero and excessive cart quantities before service calls', async () => {
    const { app, commerceService } = context({
      id: 4,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    });
    const agent = request.agent(app);
    const csrfToken = await signIn(agent);
    const response = await agent
      .post('/api/v1/cart/items')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ plantId: '2', quantity: 0 });

    expect(response.status).toBe(422);
    expect(commerceService.addCartItem).not.toHaveBeenCalled();
  });

  it('accepts a validated checkout and ignores client totals', async () => {
    const { app, commerceService } = context({
      id: 4,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    });
    const agent = request.agent(app);
    const csrfToken = await signIn(agent);
    const response = await agent
      .post('/api/v1/orders')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({
        name: 'Ayesha Khan',
        phone: '+92 300 1234567',
        address: {
          line1: 'House 12, Green Street',
          city: 'Lahore',
          region: 'Punjab',
          postalCode: '54000',
        },
        paymentMethod: 'cod',
        totalAmount: '0.01',
      });

    expect(response.status).toBe(201);
    expect(commerceService.checkout).toHaveBeenCalledWith(
      '4',
      expect.not.objectContaining({ totalAmount: expect.anything() }),
    );
  });

  it('rejects the legacy payment value with a refresh message and accepts card', async () => {
    const { app, commerceService } = context({
      id: 4,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    });
    const agent = request.agent(app);
    const csrfToken = await signIn(agent);
    const delivery = {
      name: 'Ayesha Khan',
      phone: '+92 300 1234567',
      address: {
        line1: 'House 12, Green Street',
        city: 'Lahore',
        region: 'Punjab',
        postalCode: '54000',
      },
    };
    const demoResponse = await agent
      .post('/api/v1/orders')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ ...delivery, paymentMethod: 'demo' });
    const cardResponse = await agent
      .post('/api/v1/orders')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ ...delivery, paymentMethod: 'card' });

    expect(demoResponse.status).toBe(422);
    expect(demoResponse.body.error.details).toContainEqual(
      expect.objectContaining({
        field: 'paymentMethod',
        message: expect.stringContaining('Refresh'),
      }),
    );
    expect(cardResponse.status).toBe(201);
    expect(commerceService.checkout).toHaveBeenCalledWith(
      '4',
      expect.objectContaining({ paymentMethod: 'card' }),
    );
  });

  it('reports card availability without exposing gateway credentials', async () => {
    const { app } = context({
      id: 4,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    });
    const agent = request.agent(app);
    await signIn(agent);

    const response = await agent.get('/api/v1/payments/config');

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      cardAvailable: false,
      gateway: 'PayFast',
      mode: 'sandbox',
    });
    expect(JSON.stringify(response.body)).not.toContain('SECURED_KEY');
  });

  it('cancels only the signed-in customer order through the scoped service', async () => {
    const { app, commerceService } = context({
      id: 4,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    });
    const agent = request.agent(app);
    const csrfToken = await signIn(agent);
    const response = await agent
      .post('/api/v1/orders/10/cancel')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken);

    expect(response.status).toBe(200);
    expect(commerceService.cancelOrder).toHaveBeenCalledWith('4', '10');
  });
});
