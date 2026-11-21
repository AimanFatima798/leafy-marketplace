import { describe, expect, it } from 'vitest';
import { getEnvironment } from '../../src/config/environment.js';

const validEnvironment = {
  NODE_ENV: 'test',
  DATABASE_URL: 'mysql://user:password@localhost:3306/leafy_test',
  SESSION_SECRET: 'a-secure-session-secret-with-32-characters',
  COOKIE_SECRET: 'a-different-cookie-secret-with-32-characters',
};

describe('environment configuration', () => {
  it('applies safe local defaults', () => {
    const environment = getEnvironment(validEnvironment);

    expect(environment.PORT).toBe(3000);
    expect(environment.DATABASE_POOL_SIZE).toBe(10);
    expect(environment.TRUST_PROXY).toBe(false);
  });

  it('rejects missing database credentials', () => {
    expect(() => getEnvironment({ ...validEnvironment, DATABASE_URL: '' })).toThrow(
      'DATABASE_URL is required',
    );
  });

  it('rejects short application secrets', () => {
    expect(() => getEnvironment({ ...validEnvironment, SESSION_SECRET: 'short' })).toThrow(
      'at least 32 characters',
    );
  });

  it('rejects partial SMTP configuration', () => {
    expect(() => getEnvironment({ ...validEnvironment, SMTP_HOST: 'smtp.example.com' })).toThrow(
      'must be configured together',
    );
  });
});
