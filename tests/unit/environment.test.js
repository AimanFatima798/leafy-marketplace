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

  it('keeps PayFast optional but rejects partial merchant credentials', () => {
    expect(getEnvironment(validEnvironment).PAYFAST_MODE).toBe('sandbox');
    expect(() =>
      getEnvironment({ ...validEnvironment, PAYFAST_MERCHANT_ID: 'merchant-123' }),
    ).toThrow('PAYFAST_MERCHANT_ID');
  });

  it('accepts complete sandbox merchant credentials', () => {
    const environment = getEnvironment({
      ...validEnvironment,
      PAYFAST_MODE: 'sandbox',
      PAYFAST_MERCHANT_ID: 'merchant-123',
      PAYFAST_MERCHANT_NAME: 'Leafy',
      PAYFAST_SECURED_KEY: 'secured-key',
      PAYFAST_RESPONSE_SECRET: 'response-secret',
    });

    expect(environment.PAYFAST_MODE).toBe('sandbox');
    expect(environment.PAYFAST_TIMEOUT_MS).toBe(8000);
  });

  it('requires HTTPS for configured production card payments', () => {
    expect(() =>
      getEnvironment({
        ...validEnvironment,
        NODE_ENV: 'production',
        APP_ORIGIN: 'http://leafy.example.com',
        PAYFAST_MODE: 'live',
        PAYFAST_MERCHANT_ID: 'merchant-123',
        PAYFAST_MERCHANT_NAME: 'Leafy',
        PAYFAST_SECURED_KEY: 'secured-key',
        PAYFAST_RESPONSE_SECRET: 'response-secret',
      }),
    ).toThrow('must use HTTPS');
  });
});
