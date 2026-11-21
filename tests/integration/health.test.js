import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';

const environment = {
  NODE_ENV: 'test',
  APP_ORIGIN: 'http://localhost:3000',
  COOKIE_SECRET: 'a-different-cookie-secret-with-32-characters',
  TRUST_PROXY: false,
};

describe('health endpoint', () => {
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
    const database = { query: vi.fn().mockRejectedValue(new Error('secret database failure')) };
    const app = createApp({ environment, database, logger: pino({ level: 'silent' }) });

    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL_ERROR');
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
});
