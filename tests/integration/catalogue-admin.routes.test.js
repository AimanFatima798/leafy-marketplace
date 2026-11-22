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

function createContext(identity = null) {
  const authRepository = { findSessionIdentity: vi.fn().mockResolvedValue(identity) };
  const authService = {
    login: vi.fn().mockResolvedValue({
      token: 'opaque-session-token',
      expiresAt: new Date(Date.now() + 60_000),
      user: identity,
    }),
  };
  const catalogueService = {
    list: vi.fn().mockResolvedValue({
      items: [{ id: '1', name: 'Monstera' }],
      meta: { page: 1, pageSize: 12, total: 1, totalPages: 1 },
    }),
    categories: vi.fn().mockResolvedValue([]),
    detail: vi.fn().mockResolvedValue({ id: '1', slug: 'monstera', name: 'Monstera' }),
  };
  const nurseryService = {
    profile: vi.fn(),
    listPlants: vi.fn().mockResolvedValue({ items: [], meta: {} }),
    createPlant: vi.fn().mockResolvedValue({ id: '4', name: 'Fern' }),
    updatePlant: vi.fn(),
  };
  const adminService = {
    listNurseries: vi.fn(),
    reviewNursery: vi.fn(),
    listCategories: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    listUsers: vi.fn(),
    updateUserStatus: vi.fn(),
    moderatePlant: vi.fn(),
    listOrders: vi.fn().mockResolvedValue({
      items: [],
      meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    }),
    order: vi.fn().mockResolvedValue({ id: '12', order_number: 'LFY-TEST' }),
    reports: vi.fn().mockResolvedValue({ customers: 12 }),
  };
  const app = createApp({
    environment,
    database: { query: vi.fn() },
    logger: pino({ level: 'silent' }),
    overrides: {
      authRepository,
      authService,
      catalogueService,
      nurseryService,
      adminService,
    },
  });
  return { app, catalogueService, nurseryService, adminService };
}

async function signIn(agent) {
  const csrfResponse = await agent.get('/api/v1/auth/csrf');
  const token = csrfResponse.body.data.csrfToken;
  await agent
    .post('/api/v1/auth/login')
    .set('Origin', environment.APP_ORIGIN)
    .set('X-CSRF-Token', token)
    .send({ email: 'user@example.com', password: 'Password123' });
  return token;
}

describe('catalogue, nursery and admin route boundaries', () => {
  it('validates and bounds public catalogue filters', async () => {
    const { app, catalogueService } = createContext();
    const response = await request(app).get('/api/v1/plants?page=1&pageSize=500&sort=malicious');

    expect(response.status).toBe(422);
    expect(catalogueService.list).not.toHaveBeenCalled();
  });

  it('passes only parsed catalogue values to the service', async () => {
    const { app, catalogueService } = createContext();
    const response = await request(app).get(
      '/api/v1/plants?category=indoor-plants&inStock=true&page=2&pageSize=10',
    );

    expect(response.status).toBe(200);
    expect(catalogueService.list).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'indoor-plants', inStock: true }),
      { page: 2, pageSize: 10, offset: 10 },
    );
  });

  it('blocks pending nurseries from publishing listings', async () => {
    const identity = {
      id: 7,
      name: 'Owner',
      email: 'owner@example.com',
      role: 'nursery_owner',
      status: 'active',
      nursery_id: 3,
      nursery_status: 'pending',
    };
    const { app, nurseryService } = createContext(identity);
    const agent = request.agent(app);
    const token = await signIn(agent);
    const response = await agent
      .post('/api/v1/nursery/plants')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({});

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('NURSERY_NOT_APPROVED');
    expect(nurseryService.createPlant).not.toHaveBeenCalled();
  });

  it('blocks non-admin users from admin reports', async () => {
    const identity = {
      id: 2,
      name: 'Customer',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    };
    const { app, adminService } = createContext(identity);
    const agent = request.agent(app);
    await signIn(agent);
    const response = await agent.get('/api/v1/admin/reports');

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('ACCESS_DENIED');
    expect(adminService.reports).not.toHaveBeenCalled();
  });

  it('allows admins to view platform reports', async () => {
    const identity = {
      id: 1,
      name: 'Admin',
      email: 'admin@example.com',
      role: 'admin',
      status: 'active',
    };
    const { app, adminService } = createContext(identity);
    const agent = request.agent(app);
    await signIn(agent);
    const response = await agent.get('/api/v1/admin/reports');

    expect(response.status).toBe(200);
    expect(response.body.data.customers).toBe(12);
    expect(adminService.reports).toHaveBeenCalledOnce();
  });

  it('passes validated order groups to the admin service', async () => {
    const identity = {
      id: 1,
      name: 'Admin',
      email: 'admin@example.com',
      role: 'admin',
      status: 'active',
    };
    const { app, adminService } = createContext(identity);
    const agent = request.agent(app);
    await signIn(agent);

    const response = await agent.get('/api/v1/admin/orders?statusGroup=cancelled&pageSize=25');

    expect(response.status).toBe(200);
    expect(adminService.listOrders).toHaveBeenCalledWith(
      { statusGroup: 'cancelled' },
      { page: 1, pageSize: 25, offset: 0 },
    );
  });

  it('rejects unknown order groups before querying the service', async () => {
    const identity = {
      id: 1,
      name: 'Admin',
      email: 'admin@example.com',
      role: 'admin',
      status: 'active',
    };
    const { app, adminService } = createContext(identity);
    const agent = request.agent(app);
    await signIn(agent);

    const response = await agent.get('/api/v1/admin/orders?statusGroup=deleted');

    expect(response.status).toBe(422);
    expect(adminService.listOrders).not.toHaveBeenCalled();
  });

  it('allows admins to open complete order details by numeric ID', async () => {
    const identity = {
      id: 1,
      name: 'Admin',
      email: 'admin@example.com',
      role: 'admin',
      status: 'active',
    };
    const { app, adminService } = createContext(identity);
    const agent = request.agent(app);
    await signIn(agent);

    const response = await agent.get('/api/v1/admin/orders/12');

    expect(response.status).toBe(200);
    expect(response.body.data.order_number).toBe('LFY-TEST');
    expect(adminService.order).toHaveBeenCalledWith('12');
  });
});
