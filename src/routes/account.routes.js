import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { sendSuccess } from '../lib/api-response.js';
import { requireAuthentication } from '../middleware/authentication.js';
import { contactRateLimit } from '../middleware/rate-limits.js';

const passwordSchema = z.string().min(10).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/);

export function createAccountRouter({ service }) {
  const router = Router();
  router.use('/profile', requireAuthentication);

  router.get(
    '/profile',
    asyncHandler(async (request, response) => {
      sendSuccess(response, await service.profile(request.identity.id));
    }),
  );
  router.patch(
    '/profile',
    asyncHandler(async (request, response) => {
      const updates = z
        .object({
          name: z.string().trim().min(2).max(120).optional(),
          phone: z
            .string()
            .trim()
            .regex(/^\+?[0-9][0-9\s()-]{6,30}$/)
            .nullable()
            .optional(),
          address: z
            .object({
              line1: z.string().trim().min(5).max(200),
              line2: z.string().trim().max(200).optional(),
              city: z.string().trim().min(2).max(100),
              region: z.string().trim().min(2).max(100),
              postalCode: z.string().trim().min(3).max(20),
            })
            .nullable()
            .optional(),
        })
        .refine((value) => Object.keys(value).length > 0)
        .parse(request.body);
      sendSuccess(response, await service.updateProfile(request.identity.id, updates));
    }),
  );
  router.patch(
    '/profile/password',
    asyncHandler(async (request, response) => {
      const input = z
        .object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema })
        .refine((value) => value.currentPassword !== value.newPassword, {
          message: 'Choose a different password',
          path: ['newPassword'],
        })
        .parse(request.body);
      sendSuccess(
        response,
        await service.changePassword({
          userId: request.identity.id,
          sessionToken: request.sessionToken,
          ...input,
        }),
      );
    }),
  );

  router.post(
    '/contact',
    contactRateLimit,
    asyncHandler(async (request, response) => {
      const input = z
        .object({
          name: z.string().trim().min(2).max(120),
          email: z.string().trim().toLowerCase().email().max(254),
          subject: z.string().trim().min(3).max(160),
          message: z.string().trim().min(20).max(5000),
          website: z.string().max(0).optional(),
        })
        .parse(request.body);
      sendSuccess(response, await service.contact(input), 201);
    }),
  );
  return router;
}
