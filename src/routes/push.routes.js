import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { sendSuccess } from '../lib/api-response.js';
import { requireRole } from '../middleware/authentication.js';

const subscriptionSchema = z.object({
  endpoint: z.string().url().startsWith('https://').max(4096),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    p256dh: z
      .string()
      .min(40)
      .max(256)
      .regex(/^[A-Za-z0-9_-]+$/),
    auth: z
      .string()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/),
  }),
});

export function createPushRouter({ service }) {
  const router = Router();
  router.use('/push', requireRole('customer'));
  router.get('/push/config', (_request, response) =>
    sendSuccess(response, service.configuration()),
  );
  router.post(
    '/push/subscriptions',
    asyncHandler(async (request, response) => {
      const subscription = subscriptionSchema.parse(request.body);
      sendSuccess(
        response,
        await service.subscribe(request.identity.id, subscription, request.get('user-agent')),
        201,
      );
    }),
  );
  router.delete(
    '/push/subscriptions',
    asyncHandler(async (request, response) => {
      const { endpoint } = z
        .object({ endpoint: z.string().url().startsWith('https://').max(4096) })
        .parse(request.body);
      sendSuccess(response, await service.unsubscribe(request.identity.id, endpoint));
    }),
  );
  router.post(
    '/push/test',
    asyncHandler(async (request, response) => {
      const { endpoint } = z
        .object({ endpoint: z.string().url().startsWith('https://').max(4096) })
        .parse(request.body);
      sendSuccess(response, await service.sendTest(request.identity.id, endpoint));
    }),
  );
  return router;
}
