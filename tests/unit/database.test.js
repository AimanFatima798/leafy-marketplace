import { describe, expect, it } from 'vitest';
import { buildDatabasePoolOptions, buildDatabaseTlsOptions } from '../../src/config/database.js';

describe('database pool configuration', () => {
  const environment = {
    DATABASE_URL: 'mysql://leafy_app:password@example.com:3306/leafy',
    DATABASE_POOL_SIZE: 10,
    DATABASE_TLS: false,
  };

  it('keeps local database connections TLS-optional', () => {
    expect(buildDatabasePoolOptions(environment).ssl).toBeUndefined();
  });

  it('pins the configured CA and rejects untrusted certificates', () => {
    const options = buildDatabasePoolOptions({
      ...environment,
      DATABASE_TLS: true,
      DATABASE_SSL_CA_BASE64: Buffer.from('trusted-ca').toString('base64'),
    });

    expect(options.ssl.ca).toBe('trusted-ca');
    expect(options.ssl.rejectUnauthorized).toBe(true);
    expect(options.ssl.checkServerIdentity('proxy.example.com', {})).toBeUndefined();
  });

  it('reuses the verified TLS options for administrative connections', () => {
    const options = buildDatabaseTlsOptions({
      ...environment,
      DATABASE_TLS: true,
      DATABASE_SSL_CA_BASE64: Buffer.from('trusted-ca').toString('base64'),
    });

    expect(options.ssl.ca).toBe('trusted-ca');
    expect(options.ssl.rejectUnauthorized).toBe(true);
  });
});
