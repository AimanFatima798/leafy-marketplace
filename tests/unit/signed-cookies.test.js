import { describe, expect, it, vi } from 'vitest';
import { createSignedCookieParser } from '../../src/middleware/signed-cookies.js';

describe('signed cookie parser', () => {
  it('reinitializes signed-cookie state when an adapter pre-populates cookies', () => {
    const request = { cookies: {}, headers: {} };
    const next = vi.fn();

    createSignedCookieParser('a-cookie-secret-with-at-least-32-characters')(request, {}, next);

    expect(request.secret).toBe('a-cookie-secret-with-at-least-32-characters');
    expect(request.signedCookies).toEqual(expect.any(Object));
    expect(next).toHaveBeenCalledOnce();
  });
});
