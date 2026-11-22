import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { sendError, sendSuccess } from '../lib/api-response.js';
import { safelyEqual } from '../lib/security.js';

export function createHealthRouter({ database, diagnosticToken }) {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (request, response) => {
      try {
        await database.query('SELECT 1');
        sendSuccess(response, { status: 'healthy' });
      } catch (error) {
        request.log?.error({ err: error }, 'Database health check failed');
        const canViewDiagnostics = safelyEqual(request.get('x-diagnostic-token'), diagnosticToken);
        const databaseCode =
          canViewDiagnostics && typeof error?.code === 'string' ? error.code : undefined;

        sendError(
          response,
          {
            code: 'DATABASE_UNAVAILABLE',
            message: 'The service is temporarily unavailable. Please try again later.',
            details: databaseCode ? { databaseCode } : undefined,
            requestId: request.id,
          },
          503,
        );
      }
    }),
  );

  return router;
}
