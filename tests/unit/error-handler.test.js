import { describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../../src/middleware/error-handler.js';

function createContext(providedToken) {
  const diagnosticToken = 'd'.repeat(48);
  const response = {
    headersSent: false,
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  const request = {
    id: 'request-id',
    get: vi.fn().mockReturnValue(providedToken),
    app: { locals: { environment: { DATABASE_DIAGNOSTIC_TOKEN: diagnosticToken } } },
    log: { error: vi.fn() },
  };
  return { diagnosticToken, request, response };
}

describe('error handler diagnostics', () => {
  it('returns only a technical code when the diagnostic token matches', () => {
    const context = createContext('d'.repeat(48));

    errorHandler(
      Object.assign(new Error('sensitive failure text'), { code: 'SAFE_TECHNICAL_CODE' }),
      context.request,
      context.response,
      vi.fn(),
    );

    expect(context.response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ details: { technicalCode: 'SAFE_TECHNICAL_CODE' } }),
      }),
    );
    expect(JSON.stringify(context.response.json.mock.calls)).not.toContain(
      'sensitive failure text',
    );
  });

  it('does not expose diagnostics when the token does not match', () => {
    const context = createContext('wrong-token-that-is-long-but-still-wrong');

    errorHandler(
      Object.assign(new Error('sensitive failure text'), { code: 'SAFE_TECHNICAL_CODE' }),
      context.request,
      context.response,
      vi.fn(),
    );

    const payload = context.response.json.mock.calls[0][0];
    expect(payload.error.details).toBeUndefined();
  });

  it('returns a safe technical code to an authenticated administrator', () => {
    const context = createContext('wrong-token-that-is-long-but-still-wrong');
    context.request.identity = { role: 'admin' };

    errorHandler(
      Object.assign(new Error('sensitive failure text'), { code: 'ER_SAFE_DATABASE_CODE' }),
      context.request,
      context.response,
      vi.fn(),
    );

    expect(context.response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ details: { technicalCode: 'ER_SAFE_DATABASE_CODE' } }),
      }),
    );
  });
});
