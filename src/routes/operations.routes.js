import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { sendSuccess } from '../lib/api-response.js';
import { parsePagination } from '../lib/pagination.js';
import { requireAuthentication } from '../middleware/authentication.js';

const idSchema = z.string().regex(/^[1-9][0-9]*$/);

export function createOperationsRouter({ service }) {
  const router = Router();
  router.use('/notifications', requireAuthentication);

  router.get(
    '/notifications',
    asyncHandler(async (request, response) => {
      const pagination = parsePagination(request.query);
      const result = await service.notifications(request.identity.id, pagination);
      sendSuccess(response, result.items, 200, result.meta);
    }),
  );
  router.patch(
    '/notifications/read-all',
    asyncHandler(async (request, response) => {
      sendSuccess(response, await service.markAllNotificationsRead(request.identity.id));
    }),
  );
  router.patch(
    '/notifications/:id',
    asyncHandler(async (request, response) => {
      const id = idSchema.parse(request.params.id);
      sendSuccess(response, await service.markNotificationRead(request.identity.id, id));
    }),
  );
  return router;
}
