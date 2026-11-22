import { describe, expect, it } from 'vitest';
import { clientRateLimitKey } from '../../src/middleware/rate-limits.js';

describe('rate-limit client key', () => {
  it('uses a valid Vercel-forwarded address when request.ip is unavailable', () => {
    expect(
      clientRateLimitKey({
        headers: { 'x-vercel-forwarded-for': '203.0.113.10, 10.0.0.1' },
        socket: {},
      }),
    ).toBe('203.0.113.10');
  });

  it('uses a restrictive shared fallback instead of throwing for malformed requests', () => {
    expect(
      clientRateLimitKey({
        ip: 'not-an-ip',
        headers: { 'x-forwarded-for': 'also-invalid' },
        socket: {},
      }),
    ).toBe('unidentified-client');
  });
});
