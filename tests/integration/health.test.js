import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import serverlessHandler, { createApp } from '../../src/app.js';

const environment = {
  NODE_ENV: 'test',
  APP_ORIGIN: 'http://localhost:3000',
  COOKIE_SECRET: 'a-different-cookie-secret-with-32-characters',
  TRUST_PROXY: false,
};

describe('health endpoint', () => {
  it('exports the serverless request handler', () => {
    expect(serverlessHandler).toBeTypeOf('function');
  });

  it('reports a healthy database connection', async () => {
    const database = { query: vi.fn().mockResolvedValue([[{ result: 1 }]]) };
    const app = createApp({ environment, database, logger: pino({ level: 'silent' }) });

    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, data: { status: 'healthy' } });
    expect(database.query).toHaveBeenCalledWith('SELECT 1');
    expect(response.headers['x-request-id']).toBeTruthy();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('does not expose database failures', async () => {
    const databaseError = Object.assign(new Error('secret database failure'), {
      code: 'ETIMEDOUT',
    });
    const database = { query: vi.fn().mockRejectedValue(databaseError) };
    const app = createApp({ environment, database, logger: pino({ level: 'silent' }) });

    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('DATABASE_UNAVAILABLE');
    expect(response.body.error.details).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toContain('secret database failure');
  });

  it('returns only a sanitized database code to authorized diagnostics', async () => {
    const databaseError = Object.assign(new Error('secret database failure'), {
      code: 'ETIMEDOUT',
    });
    const app = createApp({
      environment: { ...environment, DATABASE_DIAGNOSTIC_TOKEN: 'd'.repeat(48) },
      database: { query: vi.fn().mockRejectedValue(databaseError) },
      logger: pino({ level: 'silent' }),
    });

    const response = await request(app)
      .get('/api/v1/health')
      .set('x-diagnostic-token', 'd'.repeat(48));

    expect(response.status).toBe(503);
    expect(response.body.error.details).toEqual({ databaseCode: 'ETIMEDOUT' });
    expect(JSON.stringify(response.body)).not.toContain('secret database failure');
  });

  it('returns a predictable error for unknown API routes', async () => {
    const app = createApp({
      environment,
      database: { query: vi.fn() },
      logger: pino({ level: 'silent' }),
    });

    const response = await request(app).get('/api/v1/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('forces unversioned browser code to revalidate after a deployment', async () => {
    const app = createApp({
      environment: { ...environment, NODE_ENV: 'production' },
      database: { query: vi.fn() },
      logger: pino({ level: 'silent' }),
    });

    const [page, nestedPage, script, image] = await Promise.all([
      request(app).get('/'),
      request(app).get('/customer/checkout'),
      request(app).get('/js/pages/customer.pages.js'),
      request(app).get('/images/fern.webp'),
    ]);

    expect(page.headers['cache-control']).toBe('no-store, no-cache, must-revalidate');
    expect(nestedPage.headers['cache-control']).toBe('no-store, no-cache, must-revalidate');
    expect(script.headers['cache-control']).toBe('no-store, no-cache, must-revalidate');
    expect(image.headers['cache-control']).toContain('max-age=3600');
  });
});
