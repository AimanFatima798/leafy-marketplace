import pino from 'pino';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { ApplicationError } from '../../src/lib/application-error.js';

const environment = {
  NODE_ENV: 'test',
  APP_ORIGIN: 'http://localhost:3000',
  COOKIE_SECRET: 'a-different-cookie-secret-with-32-characters',
  SESSION_TTL_HOURS: 12,
  TRUST_PROXY: false,
};

function createTestContext() {
  const authRepository = {
    findSessionIdentity: vi.fn().mockResolvedValue(null),
  };
  const authService = {
    register: vi.fn().mockResolvedValue({
      id: '1',
      name: 'Ayesha Khan',
      email: 'ayesha@example.com',
      role: 'customer',
      status: 'active',
    }),
    login: vi.fn().mockResolvedValue({
      token: 'session-token',
      expiresAt: new Date(Date.now() + 60_000),
      user: { id: '1', name: 'Ayesha Khan', role: 'customer', status: 'active' },
    }),
    logout: vi.fn().mockResolvedValue(undefined),
    requestPasswordReset: vi.fn().mockResolvedValue(undefined),
    resetPassword: vi.fn().mockResolvedValue(undefined),
  };
  const app = createApp({
    environment,
    database: { query: vi.fn() },
    logger: pino({ level: 'silent' }),
    overrides: { authRepository, authService },
  });
  return { app, authRepository, authService };
}

async function csrf(agent) {
  const response = await agent.get('/api/v1/auth/csrf');
  return response.body.data.csrfToken;
}

describe('authentication routes', () => {
  let context;
  let agent;

  beforeEach(() => {
    context = createTestContext();
    agent = request.agent(context.app);
  });

  it('returns a clear client error for malformed JSON', async () => {
    const response = await agent
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_JSON');
  });

  it('rejects state changes without a CSRF token', async () => {
    const response = await agent
      .post('/api/v1/auth/login')
      .set('Origin', environment.APP_ORIGIN)
      .send({ email: 'ayesha@example.com', password: 'Password123' });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('CSRF_VALIDATION_FAILED');
    expect(context.authService.login).not.toHaveBeenCalled();
  });

  it('registers a validated customer', async () => {
    const token = await csrf(agent);
    const response = await agent
      .post('/api/v1/auth/register')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({
        name: '  Ayesha Khan  ',
        email: 'AYESHA@EXAMPLE.COM',
        password: 'StrongPassword123',
        role: 'customer',
      });

    expect(response.status).toBe(201);
    expect(response.body.data.user.role).toBe('customer');
    expect(context.authService.register).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Ayesha Khan', email: 'ayesha@example.com' }),
    );
  });

  it('rejects public admin registration and weak passwords', async () => {
    const token = await csrf(agent);
    const response = await agent
      .post('/api/v1/auth/register')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({
        name: 'Attacker',
        email: 'attacker@example.com',
        password: 'weak',
        role: 'admin',
      });

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('VALIDATION_FAILED');
    expect(context.authService.register).not.toHaveBeenCalled();
  });

  it('sets a signed HttpOnly session cookie after login', async () => {
    const token = await csrf(agent);
    const response = await agent
      .post('/api/v1/auth/login')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({ email: 'ayesha@example.com', password: 'StrongPassword123' });

    expect(response.status).toBe(200);
    const sessionCookie = response.headers['set-cookie'].find((value) =>
      value.startsWith('leafy_session='),
    );
    expect(sessionCookie).toContain('HttpOnly');
    expect(sessionCookie).toContain('SameSite=Lax');
    expect(sessionCookie).toContain('leafy_session=s%3A');
    expect(decodeURIComponent(sessionCookie)).toMatch(/session-token\.[A-Za-z0-9+/=_-]+/);
  });

  it('accepts a trusted proxy Forwarded header when rate limiting login', async () => {
    const token = await csrf(agent);
    const response = await agent
      .post('/api/v1/auth/login')
      .set('Origin', environment.APP_ORIGIN)
      .set('Forwarded', 'for=203.0.113.10;proto=https')
      .set('X-CSRF-Token', token)
      .send({ email: 'ayesha@example.com', password: 'StrongPassword123' });

    expect(response.status).toBe(200);
    expect(context.authService.login).toHaveBeenCalledOnce();
  });

  it('returns retry timing when an account is temporarily locked', async () => {
    context.authService.login.mockRejectedValueOnce(
      new ApplicationError({
        code: 'LOGIN_LOCKED',
        message: 'Too many incorrect password attempts. Please wait before trying again.',
        status: 429,
        details: { retryAfterSeconds: 60 },
      }),
    );
    const token = await csrf(agent);
    const response = await agent
      .post('/api/v1/auth/login')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({ email: 'ayesha@example.com', password: 'WrongPassword1' });

    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBe('60');
    expect(response.body.error).toMatchObject({
      code: 'LOGIN_LOCKED',
      details: { retryAfterSeconds: 60 },
    });
  });

  it('requires authentication for the current user endpoint', async () => {
    const response = await agent.get('/api/v1/auth/me');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('AUTHENTICATION_REQUIRED');
  });

  it('returns a generic forgot-password response', async () => {
    const token = await csrf(agent);
    const response = await agent
      .post('/api/v1/auth/forgot-password')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({ email: 'unknown@example.com' });

    expect(response.status).toBe(202);
    expect(response.body.data.message).not.toContain('unknown@example.com');
  });
});
