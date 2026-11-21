import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { sendSuccess } from '../lib/api-response.js';

export function createHealthRouter({ database }) {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (_request, response) => {
      await database.query('SELECT 1');
      sendSuccess(response, { status: 'healthy' });
    }),
  );

  return router;
}
