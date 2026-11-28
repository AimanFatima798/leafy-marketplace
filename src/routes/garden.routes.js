import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { sendSuccess } from '../lib/api-response.js';
import { requireRole } from '../middleware/authentication.js';

const idSchema = z.string().regex(/^[1-9][0-9]*$/);
const optionalImageUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => value.startsWith('/images/') || /^https:\/\//.test(value))
  .nullable()
  .optional();

export function createGardenRouter({ service }) {
  const router = Router();
  router.use('/garden', requireRole('customer'));
  router.use('/reminders', requireRole('customer'));

  router.get(
    '/garden/eligible-purchases',
    asyncHandler(async (request, response) => {
      sendSuccess(response, await service.eligiblePurchases(request.identity.id));
    }),
  );
  router.get(
    '/garden',
    asyncHandler(async (request, response) => {
      sendSuccess(response, await service.garden(request.identity.id));
    }),
  );
  router.post(
    '/garden',
    asyncHandler(async (request, response) => {
      const input = z
        .object({
          plantId: idSchema.optional(),
          sourceOrderItemId: idSchema.optional(),
          nickname: z.string().trim().min(1).max(120).optional(),
          acquiredAt: z.coerce.date().max(new Date()).optional(),
          notes: z.string().trim().max(5000).nullable().optional(),
          imageUrl: optionalImageUrl,
        })
        .refine((value) => value.nickname || value.plantId || value.sourceOrderItemId, {
          message: 'Provide a nickname, catalogue plant, or delivered order item',
          path: ['nickname'],
        })
        .parse(request.body);
      sendSuccess(response, await service.addGardenPlant(request.identity.id, input), 201);
    }),
  );
  router.patch(
    '/garden/:id',
    asyncHandler(async (request, response) => {
      const id = idSchema.parse(request.params.id);
      const updates = z
        .object({
          nickname: z.string().trim().min(1).max(120).optional(),
          acquiredAt: z.coerce.date().max(new Date()).nullable().optional(),
          notes: z.string().trim().max(5000).nullable().optional(),
          imageUrl: optionalImageUrl,
        })
        .refine((value) => Object.keys(value).length > 0)
        .parse(request.body);
      sendSuccess(response, await service.updateGardenPlant(request.identity.id, id, updates));
    }),
  );
  router.delete(
    '/garden/:id',
    asyncHandler(async (request, response) => {
      const id = idSchema.parse(request.params.id);
      sendSuccess(response, await service.deleteGardenPlant(request.identity.id, id));
    }),
  );

  router.get(
    '/reminders',
    asyncHandler(async (request, response) => {
      const { includeInactive } = z
        .object({
          includeInactive: z
            .enum(['true', 'false'])
            .optional()
            .transform((value) => value === 'true'),
        })
        .parse(request.query);
      sendSuccess(response, await service.reminders(request.identity.id, { includeInactive }));
    }),
  );
  router.post(
    '/reminders',
    asyncHandler(async (request, response) => {
      const input = z
        .object({
          gardenPlantId: idSchema,
          type: z.enum(['watering', 'fertilizing', 'inspection', 'custom']),
          title: z.string().trim().min(2).max(120),
          durationDays: z.coerce.number().int().min(1).max(3650),
          startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          reminderTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        })
        .parse(request.body);
      sendSuccess(response, await service.createReminder(request.identity.id, input), 201);
    }),
  );
  router.patch(
    '/reminders/:id',
    asyncHandler(async (request, response) => {
      const id = idSchema.parse(request.params.id);
      const updates = z
        .object({
          type: z.enum(['watering', 'fertilizing', 'inspection', 'custom']).optional(),
          title: z.string().trim().min(2).max(120).optional(),
          durationDays: z.coerce.number().int().min(1).max(3650).optional(),
          startDate: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional(),
          reminderTime: z
            .string()
            .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
            .optional(),
          isActive: z.boolean().optional(),
        })
        .refine((value) => Object.keys(value).length > 0)
        .refine(
          (value) => {
            const scheduleFields = [value.startDate, value.reminderTime, value.durationDays];
            return (
              scheduleFields.every((field) => field === undefined) || scheduleFields.every(Boolean)
            );
          },
          { message: 'Start date, reminder time and duration are required together' },
        )
        .parse(request.body);
      sendSuccess(response, await service.updateReminder(request.identity.id, id, updates));
    }),
  );
  router.post(
    '/reminders/:id/complete',
    asyncHandler(async (request, response) => {
      const id = idSchema.parse(request.params.id);
      const input = z
        .object({
          expectedDueAt: z.coerce.date(),
        })
        .parse(request.body);
      sendSuccess(
        response,
        await service.completeReminder(request.identity.id, id, input.expectedDueAt),
      );
    }),
  );
  router.delete(
    '/reminders/:id',
    asyncHandler(async (request, response) => {
      const id = idSchema.parse(request.params.id);
      sendSuccess(response, await service.deleteReminder(request.identity.id, id));
    }),
  );
  return router;
}
