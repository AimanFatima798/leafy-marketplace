import { describe, expect, it, vi } from 'vitest';
import { createAuthenticationMiddleware } from '../../src/middleware/authentication.js';

describe('authentication middleware', () => {
  it('treats a cookie-less serverless request as anonymous', async () => {
    const repository = { findSessionIdentity: vi.fn() };
    const request = {};
    const next = vi.fn();

    await createAuthenticationMiddleware({ repository })(request, {}, next);

    expect(request.identity).toBeNull();
    expect(repository.findSessionIdentity).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
  });
});
