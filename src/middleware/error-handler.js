import { ZodError } from 'zod';
import { isApplicationError } from '../lib/application-error.js';
import { sendError } from '../lib/api-response.js';
import { safelyEqual } from '../lib/security.js';

export function notFoundHandler(request, _response, next) {
  next({
    name: 'ApplicationError',
    code: 'ROUTE_NOT_FOUND',
    message: `No route exists for ${request.method} ${request.path}`,
    status: 404,
  });
}

export function errorHandler(error, request, response, _next) {
  if (response.headersSent) {
    return _next(error);
  }

  if (error instanceof SyntaxError && error?.type === 'entity.parse.failed') {
    return sendError(
      response,
      {
        code: 'INVALID_JSON',
        message: 'The request body contains invalid JSON.',
        requestId: request.id,
      },
      400,
    );
  }

  if (error instanceof ZodError) {
    return sendError(
      response,
      {
        code: 'VALIDATION_FAILED',
        message: 'Please correct the highlighted fields.',
        details: error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
        requestId: request.id,
      },
      422,
    );
  }

  if (isApplicationError(error) || error?.name === 'ApplicationError') {
    if (error.status >= 500) {
      request.log?.error(
        { err: error },
        'Request failed because an upstream service was unavailable',
      );
    }
    if (error.code === 'LOGIN_LOCKED' && error.details?.retryAfterSeconds) {
      response.set('Retry-After', String(error.details.retryAfterSeconds));
    }
    return sendError(
      response,
      {
        code: error.code,
        message: error.message,
        details: error.details,
        requestId: request.id,
      },
      error.status,
    );
  }

  request.log?.error({ err: error }, 'Unhandled request error');
  // Keep a minimal platform-visible record when the configured logger suppresses error entries.
  console.error(
    JSON.stringify({
      event: 'unhandled_request_error',
      requestId: request.id,
      method: request.method,
      path: request.path,
      errorName: error?.name,
      errorCode: error?.code,
      sqlState: error?.sqlState,
      message: error?.message,
    }),
  );
  const canViewDiagnostics =
    request.identity?.role === 'admin' ||
    safelyEqual(
      request.get('x-diagnostic-token'),
      request.app.locals.environment.DATABASE_DIAGNOSTIC_TOKEN,
    );
  const technicalCode =
    canViewDiagnostics && typeof error?.code === 'string'
      ? error.code
      : canViewDiagnostics && typeof error?.name === 'string'
        ? error.name
        : undefined;
  return sendError(
    response,
    {
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Please try again later.',
      details: technicalCode ? { technicalCode } : undefined,
      requestId: request.id,
    },
    500,
  );
}
