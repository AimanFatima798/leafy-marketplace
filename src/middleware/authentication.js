import { ApplicationError } from '../lib/application-error.js';
import { hashToken } from '../lib/security.js';
import { publicIdentity } from '../services/auth.service.js';

export const SESSION_COOKIE_NAME = 'leafy_session';

export function createAuthenticationMiddleware({ repository }) {
  return async function attachIdentity(request, response, next) {
    const token = request.signedCookies?.[SESSION_COOKIE_NAME];
    if (!token || token === false) {
      request.identity = null;
      return next();
    }

    try {
      const identity = await repository.findSessionIdentity(hashToken(token));
      if (!identity || identity.status !== 'active') {
        response.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
        request.identity = null;
        return next();
      }
      request.sessionToken = token;
      request.identity = publicIdentity(identity);
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export function requireAuthentication(request, _response, next) {
  if (!request.identity) {
    return next(
      new ApplicationError({
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Please sign in to continue.',
        status: 401,
      }),
    );
  }
  return next();
}

export function requireRole(...roles) {
  return function roleGuard(request, _response, next) {
    if (!request.identity) {
      return requireAuthentication(request, _response, next);
    }
    if (!roles.includes(request.identity.role)) {
      return next(
        new ApplicationError({
          code: 'ACCESS_DENIED',
          message: 'You do not have permission to perform this action.',
          status: 403,
        }),
      );
    }
    return next();
  };
}

export function requireApprovedNursery(request, _response, next) {
  if (!request.identity) {
    return requireAuthentication(request, _response, next);
  }
  if (request.identity.role !== 'nursery_owner') {
    return next(
      new ApplicationError({
        code: 'ACCESS_DENIED',
        message: 'A nursery-owner account is required.',
        status: 403,
      }),
    );
  }
  if (request.identity.nursery?.status !== 'approved') {
    return next(
      new ApplicationError({
        code: 'NURSERY_NOT_APPROVED',
        message: 'Your nursery must be approved before you can perform this action.',
        status: 403,
      }),
    );
  }
  return next();
}
