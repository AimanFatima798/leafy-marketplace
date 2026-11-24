import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { sendSuccess } from '../lib/api-response.js';
import { parsePagination } from '../lib/pagination.js';
import { requireRole } from '../middleware/authentication.js';

const idSchema = z.string().regex(/^[1-9][0-9]*$/);

export function createAdminRouter({ service }) {
  const router = Router();
  router.use(requireRole('admin'));

  router.get(
    '/nurseries',
    asyncHandler(async (request, response) => {
      const filters = z
        .object({
          status: z.enum(['pending', 'approved', 'rejected', 'suspended']).optional(),
          search: z.string().trim().min(1).max(100).optional(),
        })
        .parse(request.query);
      const pagination = parsePagination(request.query);
      const result = await service.listNurseries(filters, pagination);
      sendSuccess(response, result.items, 200, result.meta);
    }),
  );
  router.patch(
    '/nurseries/:id',
    asyncHandler(async (request, response) => {
      const nurseryId = idSchema.parse(request.params.id);
      const review = z
        .object({
          decision: z.enum(['approved', 'rejected']),
          reason: z.string().trim().min(10).max(500).optional(),
        })
        .refine((value) => value.decision !== 'rejected' || value.reason, {
          message: 'A rejection reason is required',
          path: ['reason'],
        })
        .parse(request.body);
      sendSuccess(
        response,
        await service.reviewNursery({
          nurseryId,
          ...review,
          reviewerId: request.identity.id,
          ipAddress: request.ip,
        }),
      );
    }),
  );

  router.get(
    '/delivery-holidays',
    asyncHandler(async (_request, response) => {
      sendSuccess(response, await service.listDeliveryHolidays());
    }),
  );
  router.post(
    '/delivery-holidays',
    asyncHandler(async (request, response) => {
      const input = z
        .object({
          name: z.string().trim().min(2).max(160),
          holidayDate: z.iso.date().optional(),
          recurringMonth: z.coerce.number().int().min(1).max(12).optional(),
          recurringDay: z.coerce.number().int().min(1).max(31).optional(),
        })
        .superRefine((value, context) => {
          const dated = Boolean(value.holidayDate);
          const recurring = value.recurringMonth !== undefined && value.recurringDay !== undefined;
          if (dated === recurring) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'Provide either one specific date or an annual month and day.',
              path: ['holidayDate'],
            });
          }
          if (recurring) {
            const testDate = new Date(Date.UTC(2024, value.recurringMonth - 1, value.recurringDay));
            if (
              testDate.getUTCMonth() + 1 !== value.recurringMonth ||
              testDate.getUTCDate() !== value.recurringDay
            ) {
              context.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'The annual holiday date is invalid.',
                path: ['recurringDay'],
              });
            }
          }
        })
        .parse(request.body);
      sendSuccess(
        response,
        await service.createDeliveryHoliday({ ...input, createdBy: request.identity.id }),
        201,
      );
    }),
  );
  router.patch(
    '/delivery-holidays/:id',
    asyncHandler(async (request, response) => {
      const holidayId = idSchema.parse(request.params.id);
      const { isActive } = z.object({ isActive: z.boolean() }).parse(request.body);
      sendSuccess(response, await service.setDeliveryHolidayActive(holidayId, isActive));
    }),
  );

  router.get(
    '/categories',
    asyncHandler(async (_request, response) => {
      sendSuccess(response, await service.listCategories());
    }),
  );
  router.post(
    '/categories',
    asyncHandler(async (request, response) => {
      const input = z
        .object({
          name: z.string().trim().min(2).max(100),
          description: z.string().trim().max(500).optional(),
        })
        .parse(request.body);
      sendSuccess(response, await service.createCategory(input), 201);
    }),
  );
  router.patch(
    '/categories/:id',
    asyncHandler(async (request, response) => {
      const categoryId = idSchema.parse(request.params.id);
      const updates = z
        .object({
          name: z.string().trim().min(2).max(100).optional(),
          description: z.string().trim().max(500).nullable().optional(),
          isActive: z.boolean().optional(),
        })
        .refine((value) => Object.keys(value).length > 0)
        .parse(request.body);
      sendSuccess(response, await service.updateCategory(categoryId, updates));
    }),
  );

  router.get(
    '/users',
    asyncHandler(async (request, response) => {
      const filters = z
        .object({
          role: z.enum(['customer', 'nursery_owner', 'admin']).optional(),
          status: z.enum(['active', 'suspended']).optional(),
          search: z.string().trim().min(1).max(100).optional(),
        })
        .parse(request.query);
      const pagination = parsePagination(request.query);
      const result = await service.listUsers(filters, pagination);
      sendSuccess(response, result.items, 200, result.meta);
    }),
  );
  router.patch(
    '/users/:id',
    asyncHandler(async (request, response) => {
      const userId = idSchema.parse(request.params.id);
      const { status } = z.object({ status: z.enum(['active', 'suspended']) }).parse(request.body);
      sendSuccess(
        response,
        await service.updateUserStatus({
          userId,
          status,
          actorId: request.identity.id,
          ipAddress: request.ip,
        }),
      );
    }),
  );

  router.patch(
    '/plants/:id',
    asyncHandler(async (request, response) => {
      const plantId = idSchema.parse(request.params.id);
      const { status } = z.object({ status: z.enum(['active', 'suspended']) }).parse(request.body);
      sendSuccess(
        response,
        await service.moderatePlant({
          plantId,
          status,
          actorId: request.identity.id,
          ipAddress: request.ip,
        }),
      );
    }),
  );

  router.get(
    '/plants',
    asyncHandler(async (request, response) => {
      const filters = z
        .object({
          status: z.enum(['draft', 'active', 'archived', 'suspended']).optional(),
          search: z.string().trim().min(1).max(100).optional(),
        })
        .parse(request.query);
      const pagination = parsePagination(request.query);
      const result = await service.listPlants(filters, pagination);
      sendSuccess(response, result.items, 200, result.meta);
    }),
  );

  router.get(
    '/orders',
    asyncHandler(async (request, response) => {
      const filters = z
        .object({
          statusGroup: z.enum(['all', 'active', 'delivered', 'cancelled']).default('all'),
          paymentStatus: z.enum(['pending', 'paid', 'failed', 'cancelled']).optional(),
          search: z.string().trim().min(1).max(100).optional(),
        })
        .parse(request.query);
      const pagination = parsePagination(request.query);
      const result = await service.listOrders(filters, pagination);
      sendSuccess(response, result.items, 200, result.meta);
    }),
  );

  router.get(
    '/orders/:id',
    asyncHandler(async (request, response) => {
      const orderId = z
        .string()
        .regex(/^[1-9][0-9]*$/)
        .parse(request.params.id);
      sendSuccess(response, await service.order(orderId));
    }),
  );

  router.get(
    '/reports',
    asyncHandler(async (_request, response) => {
      sendSuccess(response, await service.reports());
    }),
  );
  return router;
}
