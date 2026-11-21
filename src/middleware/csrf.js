import { ApplicationError } from '../lib/application-error.js';
import { createOpaqueToken, safelyEqual } from '../lib/security.js';

export const CSRF_COOKIE_NAME = 'leafy_csrf';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function issueCsrfToken(request, response) {
  const token = createOpaqueToken();
  response.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: true,
    secure: request.app.locals.environment.NODE_ENV === 'production',
    sameSite: 'strict',
    signed: true,
    path: '/',
    maxAge: 2 * 60 * 60 * 1000,
  });
  return token;
}

export function csrfProtection(request, _response, next) {
  if (SAFE_METHODS.has(request.method)) {
    return next();
  }

  const expectedOrigin = request.app.locals.environment.APP_ORIGIN;
  const origin = request.get('origin');
  const cookieToken = request.signedCookies[CSRF_COOKIE_NAME];
  const headerToken = request.get('x-csrf-token');
  if (origin !== expectedOrigin || !safelyEqual(cookieToken, headerToken)) {
    return next(
      new ApplicationError({
        code: 'CSRF_VALIDATION_FAILED',
        message: 'Your security token is missing or expired. Refresh the page and try again.',
        status: 403,
      }),
    );
  }
  return next();
}
