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
      meta: {
        page: 1,
        pageSize: 12,
        total: 1,
        totalPages: 1,
        priceRange: { min: '1200.00', max: '4500.00', currency: 'PKR' },
      },
    }),
    categories: vi.fn().mockResolvedValue([]),
    detail: vi.fn().mockResolvedValue({ id: '1', slug: 'monstera', name: 'Monstera' }),
  };
  const nurseryService = {
    profile: vi.fn(),
    listPlants: vi.fn().mockResolvedValue({ items: [], meta: {} }),
    plant: vi.fn().mockResolvedValue({ id: '4', name: 'Fern', images: [] }),
    createPlant: vi.fn().mockResolvedValue({ id: '4', name: 'Fern' }),
    updatePlant: vi.fn().mockResolvedValue({ id: '4', name: 'Fern' }),
  };
  const imageStorage = {
    configuration: vi.fn().mockReturnValue({ configured: true, maxImages: 5 }),
    createClientUpload: vi.fn().mockResolvedValue({ clientToken: 'scoped-upload-token' }),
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
      imageStorage,
      adminService,
    },
  });
  return { app, catalogueService, nurseryService, imageStorage, adminService };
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

  it('accepts the descending name sort option for public catalogue filters', async () => {
    const { app, catalogueService } = createContext();
    const response = await request(app).get('/api/v1/plants?sort=name_desc');

    expect(response.status).toBe(200);
    expect(catalogueService.list).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'name_desc' }),
      { page: 1, pageSize: 12, offset: 0 },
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

  it('returns upload configuration only to an authenticated nursery owner', async () => {
    const identity = {
      id: 7,
      name: 'Owner',
      email: 'owner@example.com',
      role: 'nursery_owner',
      status: 'active',
      nursery_id: 3,
      nursery_status: 'approved',
    };
    const { app } = createContext(identity);
    const anonymous = await request(app).get('/api/v1/nursery/plant-images/configuration');
    expect(anonymous.status).toBe(401);

    const agent = request.agent(app);
    await signIn(agent);
    const response = await agent.get('/api/v1/nursery/plant-images/configuration');
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      configured: true,
      uploadPrefix: 'nurseries/3/plant-images',
    });
  });

  it('protects upload tokens with approval, authentication and CSRF', async () => {
    const identity = {
      id: 7,
      name: 'Owner',
      email: 'owner@example.com',
      role: 'nursery_owner',
      status: 'active',
      nursery_id: 3,
      nursery_status: 'approved',
    };
    const { app, imageStorage } = createContext(identity);
    const agent = request.agent(app);
    const token = await signIn(agent);
    const noCsrf = await agent
      .post('/api/v1/nursery/plant-images/upload')
      .set('Origin', environment.APP_ORIGIN)
      .send({ type: 'blob.generate-client-token' });
    expect(noCsrf.status).toBe(403);

    const response = await agent
      .post('/api/v1/nursery/plant-images/upload')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({ type: 'blob.generate-client-token' });
    expect(response.status).toBe(200);
    expect(response.body.clientToken).toBe('scoped-upload-token');
    expect(imageStorage.createClientUpload).toHaveBeenCalledWith(expect.anything(), '3');
  });

  it('rejects more than five images and retained image IDs on new listings', async () => {
    const identity = {
      id: 7,
      name: 'Owner',
      email: 'owner@example.com',
      role: 'nursery_owner',
      status: 'active',
      nursery_id: 3,
      nursery_status: 'approved',
    };
    const { app, nurseryService } = createContext(identity);
    const agent = request.agent(app);
    const token = await signIn(agent);
    const basePlant = {
      categoryId: '1',
      name: 'Fern',
      price: 900,
      currency: 'PKR',
      stockQuantity: 5,
      lowStockThreshold: 1,
      description: 'A healthy green fern for shaded indoor spaces.',
      plantType: 'indoor',
      lightLevel: 'low',
      soilInfo: 'Moist, draining soil',
      careInfo: 'Water when the surface begins to dry.',
      status: 'active',
    };
    const image = {
      url: 'https://store.public.blob.vercel-storage.com/fern.jpg',
      pathname: 'nurseries/3/plant-images/123e4567-e89b-42d3-a456-426614174000/fern.jpg',
      originalFilename: 'fern.jpg',
      altText: 'Healthy fern',
    };
    const tooMany = await agent
      .post('/api/v1/nursery/plants')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({ ...basePlant, images: Array.from({ length: 6 }, () => image) });
    expect(tooMany.status).toBe(422);

    const retained = await agent
      .post('/api/v1/nursery/plants')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({ ...basePlant, images: [{ id: '9', altText: 'Another listing image' }] });
    expect(retained.status).toBe(422);

    const invalidDeliveryWindow = await agent
      .post('/api/v1/nursery/plants')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({ ...basePlant, deliveryMinDays: 8, deliveryMaxDays: 3, images: [] });
    expect(invalidDeliveryWindow.status).toBe(422);
    expect(nurseryService.createPlant).not.toHaveBeenCalled();
  });

  it('accepts a nursery delivery window and passes only validated values', async () => {
    const identity = {
      id: 7,
      name: 'Owner',
      email: 'owner@example.com',
      role: 'nursery_owner',
      status: 'active',
      nursery_id: 3,
      nursery_status: 'approved',
    };
    const { app, nurseryService } = createContext(identity);
    const agent = request.agent(app);
    const token = await signIn(agent);
    const response = await agent
      .post('/api/v1/nursery/plants')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({
        categoryId: '1',
        name: 'Delivery Fern',
        price: 900,
        currency: 'PKR',
        stockQuantity: 5,
        lowStockThreshold: 1,
        deliveryMinDays: 4,
        deliveryMaxDays: 7,
        description: 'A healthy green fern for shaded indoor spaces.',
        plantType: 'indoor',
        lightLevel: 'low',
        soilInfo: 'Moist, draining soil',
        careInfo: 'Water when the surface begins to dry.',
        status: 'active',
        images: [],
      });

    expect(response.status).toBe(201);
    expect(nurseryService.createPlant).toHaveBeenCalledWith(
      '3',
      expect.objectContaining({ deliveryMinDays: 4, deliveryMaxDays: 7 }),
    );
  });

  it('allows owner lifecycle states but rejects the Admin-only suspended value', async () => {
    const identity = {
      id: 7,
      name: 'Owner',
      email: 'owner@example.com',
      role: 'nursery_owner',
      status: 'active',
      nursery_id: 3,
      nursery_status: 'approved',
    };
    const { app, nurseryService } = createContext(identity);
    const agent = request.agent(app);
    const token = await signIn(agent);

    const inactive = await agent
      .patch('/api/v1/nursery/plants/4')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({ status: 'inactive' });
    const suspended = await agent
      .patch('/api/v1/nursery/plants/4')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({ status: 'suspended' });

    expect(inactive.status).toBe(200);
    expect(nurseryService.updatePlant).toHaveBeenCalledWith('3', '4', {
      status: 'inactive',
    });
    expect(suspended.status).toBe(422);
  });

  it('validates and passes nursery lifecycle filters to the service', async () => {
    const identity = {
      id: 7,
      name: 'Owner',
      email: 'owner@example.com',
      role: 'nursery_owner',
      status: 'active',
      nursery_id: 3,
      nursery_status: 'approved',
    };
    const { app, nurseryService } = createContext(identity);
    const agent = request.agent(app);
    await signIn(agent);

    const filtered = await agent.get(
      '/api/v1/nursery/plants?status=out_of_stock&page=2&pageSize=10',
    );
    const invalid = await agent.get('/api/v1/nursery/plants?status=deleted');

    expect(filtered.status).toBe(200);
    expect(nurseryService.listPlants).toHaveBeenCalledWith(
      '3',
      { page: 2, pageSize: 10, offset: 10 },
      { status: 'out_of_stock' },
    );
    expect(invalid.status).toBe(422);
  });

  it('accepts only Active and Suspended Admin plant filters', async () => {
    const identity = {
      id: 1,
      name: 'Admin',
      email: 'admin@example.com',
      role: 'admin',
      status: 'active',
    };
    const { app, adminService } = createContext(identity);
    adminService.listPlants = vi.fn().mockResolvedValue({ items: [], meta: {} });
    const agent = request.agent(app);
    await signIn(agent);

    const active = await agent.get('/api/v1/admin/plants?status=active');
    const draft = await agent.get('/api/v1/admin/plants?status=draft');

    expect(active.status).toBe(200);
    expect(adminService.listPlants).toHaveBeenCalledWith(
      { status: 'active' },
      { page: 1, pageSize: 12, offset: 0 },
    );
    expect(draft.status).toBe(422);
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
