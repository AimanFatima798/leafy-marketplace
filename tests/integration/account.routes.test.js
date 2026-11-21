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

function context(identity = null) {
  const authRepository = { findSessionIdentity: vi.fn().mockResolvedValue(identity) };
  const authService = {
    login: vi.fn().mockResolvedValue({
      token: 'opaque-session-token',
      expiresAt: new Date(Date.now() + 60_000),
      user: identity,
    }),
  };
  const accountService = {
    profile: vi.fn().mockResolvedValue({ id: '3', name: 'Ayesha Khan' }),
    updateProfile: vi.fn().mockResolvedValue({ id: '3', name: 'Ayesha Khan' }),
    changePassword: vi.fn(),
    contact: vi.fn().mockResolvedValue({ id: '8', message: 'Received' }),
  };
  const app = createApp({
    environment,
    database: { query: vi.fn() },
    logger: pino({ level: 'silent' }),
    overrides: { authRepository, authService, accountService },
  });
  return { app, accountService };
}

async function csrf(agent) {
  return (await agent.get('/api/v1/auth/csrf')).body.data.csrfToken;
}

async function signIn(agent) {
  const token = await csrf(agent);
  await agent
    .post('/api/v1/auth/login')
    .set('Origin', environment.APP_ORIGIN)
    .set('X-CSRF-Token', token)
    .send({ email: 'customer@example.com', password: 'Password123' });
  return token;
}

describe('account and contact routes', () => {
  it('requires authentication for profile reads', async () => {
    const { app, accountService } = context();
    const response = await request(app).get('/api/v1/profile');

    expect(response.status).toBe(401);
    expect(accountService.profile).not.toHaveBeenCalled();
  });

  it('updates only validated profile fields for the current user', async () => {
    const identity = {
      id: 3,
      name: 'Ayesha Khan',
      email: 'customer@example.com',
      role: 'customer',
      status: 'active',
    };
    const { app, accountService } = context(identity);
    const agent = request.agent(app);
    const token = await signIn(agent);
    const response = await agent
      .patch('/api/v1/profile')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({ name: 'Ayesha Khan', role: 'admin' });

    expect(response.status).toBe(200);
    expect(accountService.updateProfile).toHaveBeenCalledWith('3', { name: 'Ayesha Khan' });
  });

  it('accepts a validated public contact message without exposing internal fields', async () => {
    const { app, accountService } = context();
    const agent = request.agent(app);
    const token = await csrf(agent);
    const response = await agent
      .post('/api/v1/contact')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({
        name: 'Ayesha Khan',
        email: 'ayesha@example.com',
        subject: 'Question about delivery',
        message: 'Could you explain the expected delivery window for Lahore?',
        website: '',
        status: 'resolved',
      });

    expect(response.status).toBe(201);
    expect(accountService.contact).toHaveBeenCalledWith(
      expect.not.objectContaining({ status: expect.anything() }),
    );
  });

  it('rejects honeypot submissions before persistence', async () => {
    const { app, accountService } = context();
    const agent = request.agent(app);
    const token = await csrf(agent);
    const response = await agent
      .post('/api/v1/contact')
      .set('Origin', environment.APP_ORIGIN)
      .set('X-CSRF-Token', token)
      .send({
        name: 'Bot User',
        email: 'bot@example.com',
        subject: 'Automated submission',
        message: 'This message is deliberately long enough for validation.',
        website: 'https://spam.example.com',
      });

    expect(response.status).toBe(422);
    expect(accountService.contact).not.toHaveBeenCalled();
  });
});
