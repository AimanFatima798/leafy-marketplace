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
    configuration: vi.fn().mockReturnValue({
      deliveryAmount: '250.00',
      currency: 'PKR',
      paymentMethod: 'cod',
    }),
    quote: vi.fn().mockResolvedValue({ items: [], totalAmount: '0.00', currency: 'PKR' }),
    guestCheckout: vi.fn().mockResolvedValue({
      id: '11',
      orderNumber: 'LFY-20261123-ABC123',
      totalAmount: '750.00',
    }),
    trackGuestOrder: vi.fn(),
    claimGuestOrder: vi.fn(),
    mergeGuestShopping: vi.fn(),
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
    listOrders: vi.fn().mockResolvedValue({
      items: [],
      meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    }),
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
  it('adds and removes a validated customer wishlist item', async () => {
    const { app, commerceService } = context({
      id: 4,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    });
    commerceService.addWishlist.mockResolvedValue({ plantId: '2', saved: true });
    commerceService.removeWishlist.mockResolvedValue({ plantId: '2', saved: false });
    const agent = request.agent(app);
    const csrfToken = await signIn(agent);

    const added = await agent
      .post('/api/v1/wishlist')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ plantId: '2' });
    const removed = await agent
      .delete('/api/v1/wishlist/2')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken);

    expect(added.status).toBe(201);
    expect(removed.status).toBe(200);
    expect(commerceService.addWishlist).toHaveBeenCalledWith('4', '2');
    expect(commerceService.removeWishlist).toHaveBeenCalledWith('4', '2');
  });

  it('prevents non-customers from changing wishlist records', async () => {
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
    const csrfToken = await signIn(agent);
    const response = await agent
      .post('/api/v1/wishlist')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ plantId: '2' });

    expect(response.status).toBe(403);
    expect(commerceService.addWishlist).not.toHaveBeenCalled();
  });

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

  it('accepts a validated checkout without client-controlled totals', async () => {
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
        email: 'ayesha@example.com',
        address: {
          line1: 'House 12, Green Street',
          city: 'Lahore',
          region: 'Punjab',
          postalCode: '54000',
        },
      });

    expect(response.status).toBe(201);
    expect(commerceService.checkout).toHaveBeenCalledWith(
      '4',
      expect.objectContaining({ paymentMethod: 'cod' }),
    );
  });

  it('rejects client-controlled checkout totals', async () => {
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
        totalAmount: '0.01',
      });

    expect(response.status).toBe(422);
    expect(commerceService.checkout).not.toHaveBeenCalled();
  });

  it('rejects an invalid email without starting checkout', async () => {
    const { app, commerceService } = context(null);
    const agent = request.agent(app);
    const csrfResponse = await agent.get('/api/v1/auth/csrf');
    const response = await agent
      .post('/api/v1/guest/orders')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfResponse.body.data.csrfToken)
      .send({
        delivery: {
          name: 'Guest Customer',
          phone: '+92 300 1234567',
          email: 'not-an-email',
          address: {
            line1: 'House 12, Green Street',
            city: 'Lahore',
            region: 'Punjab',
            postalCode: '54000',
          },
        },
        items: [{ plantId: '2', quantity: 1 }],
        idempotencyKey: '123e4567-e89b-42d3-a456-426614174000',
        trackingToken: 'a'.repeat(43),
      });

    expect(response.status).toBe(422);
    expect(commerceService.guestCheckout).not.toHaveBeenCalled();
  });

  it('requires an email for registered checkout', async () => {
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
      });

    expect(response.status).toBe(422);
    expect(commerceService.checkout).not.toHaveBeenCalled();
  });

  it.each(['cod', 'card', 'demo'])('rejects client payment override %s', async (paymentMethod) => {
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
    const response = await agent
      .post('/api/v1/orders')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfToken)
      .send({ ...delivery, paymentMethod });

    expect(response.status).toBe(422);
    expect(response.body.error.details).toContainEqual(
      expect.objectContaining({
        field: '',
        message: expect.stringContaining('paymentMethod'),
      }),
    );
    expect(commerceService.checkout).not.toHaveBeenCalled();
  });

  it('allows guest checkout without a session and rejects client prices', async () => {
    const { app, commerceService } = context(null);
    const agent = request.agent(app);
    const csrfResponse = await agent.get('/api/v1/auth/csrf');
    const response = await agent
      .post('/api/v1/guest/orders')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfResponse.body.data.csrfToken)
      .send({
        delivery: {
          name: 'Guest Customer',
          phone: '+92 300 1234567',
          email: 'guest@example.com',
          address: {
            line1: 'House 12, Green Street',
            city: 'Lahore',
            region: 'Punjab',
            postalCode: '54000',
          },
        },
        items: [{ plantId: '2', quantity: 1, price: '0.01' }],
        idempotencyKey: '123e4567-e89b-42d3-a456-426614174000',
        trackingToken: 'a'.repeat(43),
      });

    expect(response.status).toBe(422);
    expect(commerceService.guestCheckout).not.toHaveBeenCalled();
  });

  it('accepts a valid server-priced guest checkout', async () => {
    const { app, commerceService } = context(null);
    const agent = request.agent(app);
    const csrfResponse = await agent.get('/api/v1/auth/csrf');
    const body = {
      delivery: {
        name: 'Guest Customer',
        phone: '+92 300 1234567',
        email: 'guest@example.com',
        address: {
          line1: 'House 12, Green Street',
          city: 'Lahore',
          region: 'Punjab',
          postalCode: '54000',
        },
      },
      items: [{ plantId: '2', quantity: 1 }],
      idempotencyKey: '123e4567-e89b-42d3-a456-426614174000',
      trackingToken: 'a'.repeat(43),
    };
    const response = await agent
      .post('/api/v1/guest/orders')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfResponse.body.data.csrfToken)
      .send(body);

    expect(response.status).toBe(201);
    expect(commerceService.guestCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ ...body.delivery, paymentMethod: 'cod' }),
      body.items,
      expect.objectContaining({ idempotencyKey: body.idempotencyKey }),
    );
  });

  it('requires an email for guest checkout', async () => {
    const { app, commerceService } = context(null);
    const agent = request.agent(app);
    const csrfResponse = await agent.get('/api/v1/auth/csrf');
    const response = await agent
      .post('/api/v1/guest/orders')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', csrfResponse.body.data.csrfToken)
      .send({
        delivery: {
          name: 'Guest Customer',
          phone: '+92 300 1234567',
          address: {
            line1: 'House 12, Green Street',
            city: 'Lahore',
            region: 'Punjab',
            postalCode: '54000',
          },
        },
        items: [{ plantId: '2', quantity: 1 }],
        idempotencyKey: '123e4567-e89b-42d3-a456-426614174000',
        trackingToken: 'a'.repeat(43),
      });

    expect(response.status).toBe(422);
    expect(commerceService.guestCheckout).not.toHaveBeenCalled();
  });

  it('exposes only safe shopping configuration', async () => {
    const { app } = context({
      id: 4,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    });
    const agent = request.agent(app);
    await signIn(agent);

    const response = await agent.get('/api/v1/shopping/config');

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      deliveryAmount: '250.00',
      currency: 'PKR',
      paymentMethod: 'cod',
    });
  });

  it('passes the delivered order-history filter to the scoped customer service', async () => {
    const { app, commerceService } = context({
      id: 4,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    });
    const agent = request.agent(app);
    await signIn(agent);

    const response = await agent.get('/api/v1/orders?status=delivered&pageSize=20');

    expect(response.status).toBe(200);
    expect(commerceService.listOrders).toHaveBeenCalledWith(
      '4',
      expect.objectContaining({ pageSize: 20 }),
      expect.objectContaining({ status: 'delivered' }),
    );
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
