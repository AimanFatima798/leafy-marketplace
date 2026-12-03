import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { sendSuccess } from '../lib/api-response.js';
import { parsePagination } from '../lib/pagination.js';
import { requireApprovedNursery, requireRole } from '../middleware/authentication.js';
import { imageUploadRateLimit } from '../middleware/rate-limits.js';

const uploadedImageSchema = z.object({
  url: z
    .string()
    .trim()
    .max(2048)
    .url()
    .refine((value) => value.startsWith('https://'), 'Image URLs must use HTTPS'),
  pathname: z.string().trim().min(1).max(1024),
  originalFilename: z.string().trim().min(1).max(255),
  altText: z.string().trim().min(3).max(250),
});

const retainedImageSchema = z.object({
  id: z.string().regex(/^[1-9][0-9]*$/),
  altText: z.string().trim().min(3).max(250),
});

const plantFields = {
  categoryId: z.string().regex(/^[1-9][0-9]*$/),
  name: z.string().trim().min(2).max(160),
  price: z.coerce.number().min(0).max(100000000),
  stockQuantity: z.coerce.number().int().min(0).max(1000000),
  lowStockThreshold: z.coerce.number().int().min(0).max(1000000),
  deliveryMinDays: z.coerce.number().int().min(1).max(60),
  deliveryMaxDays: z.coerce.number().int().min(1).max(60),
  description: z.string().trim().min(20).max(10000),
  plantType: z.enum(['indoor', 'outdoor', 'both']),
  lightLevel: z.enum(['low', 'medium', 'bright_indirect', 'direct']),
  soilInfo: z.string().trim().min(5).max(1000),
  careInfo: z.string().trim().min(10).max(2000),
  status: z.enum(['draft', 'active', 'inactive', 'archived']),
  images: z.array(z.union([uploadedImageSchema, retainedImageSchema])).max(5),
};
function validateDeliveryDays(value, context) {
  const hasMinimum = value.deliveryMinDays !== undefined;
  const hasMaximum = value.deliveryMaxDays !== undefined;
  if (hasMinimum !== hasMaximum) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Minimum and maximum delivery days must be provided together.',
      path: [hasMinimum ? 'deliveryMaxDays' : 'deliveryMinDays'],
    });
  } else if (hasMinimum && value.deliveryMaxDays < value.deliveryMinDays) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Maximum delivery days cannot be less than the minimum.',
      path: ['deliveryMaxDays'],
    });
  }
}

const createPlantSchema = z
  .object({
    ...plantFields,
    images: z.array(uploadedImageSchema).max(5).default([]),
    currency: z.literal('PKR').default('PKR'),
    lowStockThreshold: plantFields.lowStockThreshold.default(5),
    deliveryMinDays: plantFields.deliveryMinDays.default(3),
    deliveryMaxDays: plantFields.deliveryMaxDays.default(5),
    status: plantFields.status.default('draft'),
  })
  .superRefine(validateDeliveryDays);
const updatePlantSchema = z
  .object(
    Object.fromEntries(
      Object.entries(plantFields).map(([key, schema]) => [key, schema.optional()]),
    ),
  )
  .refine((value) => Object.keys(value).length > 0, 'At least one field must be changed')
  .superRefine(validateDeliveryDays);

export function createNurseryRouter({ service, commerceService, operationsService, imageStorage }) {
  const router = Router();
  router.use(requireRole('nursery_owner'));

  router.get(
    '/profile',
    asyncHandler(async (request, response) => {
      sendSuccess(response, await service.profile(request.identity.nursery.id));
    }),
  );
  router.patch(
    '/profile',
    asyncHandler(async (request, response) => {
      const updates = z
        .object({
          name: z.string().trim().min(2).max(160).optional(),
          description: z.string().trim().min(30).max(3000).optional(),
          contactPhone: z
            .string()
            .trim()
            .regex(/^\+?[0-9][0-9\s()-]{6,30}$/)
            .optional(),
          serviceArea: z.string().trim().min(2).max(160).optional(),
        })
        .refine((value) => Object.keys(value).length > 0)
        .parse(request.body);
      sendSuccess(response, await service.updateProfile(request.identity.nursery.id, updates));
    }),
  );

  router.get(
    '/plants',
    asyncHandler(async (request, response) => {
      const pagination = parsePagination(request.query);
      const filters = z
        .object({
          status: z
            .enum(['draft', 'active', 'inactive', 'out_of_stock', 'archived', 'suspended'])
            .optional(),
        })
        .parse(request.query);
      const result = await service.listPlants(request.identity.nursery.id, pagination, filters);
      sendSuccess(response, result.items, 200, result.meta);
    }),
  );

  router.get('/plant-images/configuration', (request, response) => {
    const configuration = imageStorage.configuration();
    sendSuccess(response, {
      ...configuration,
      uploadPrefix: configuration.configured
        ? `nurseries/${request.identity.nursery.id}/plant-images`
        : null,
    });
  });

  router.post(
    '/plant-images/upload',
    requireApprovedNursery,
    imageUploadRateLimit,
    asyncHandler(async (request, response) => {
      const result = await imageStorage.createClientUpload(request, request.identity.nursery.id);
      response.status(200).json(result);
    }),
  );

  router.get(
    '/plants/:id',
    asyncHandler(async (request, response) => {
      const plantId = z
        .string()
        .regex(/^[1-9][0-9]*$/)
        .parse(request.params.id);
      sendSuccess(response, await service.plant(request.identity.nursery.id, plantId));
    }),
  );

  router.post(
    '/plants',
    requireApprovedNursery,
    asyncHandler(async (request, response) => {
      const plant = await service.createPlant(
        request.identity.nursery.id,
        createPlantSchema.parse(request.body),
      );
      sendSuccess(response, plant, 201);
    }),
  );

  router.patch(
    '/plants/:id',
    requireApprovedNursery,
    asyncHandler(async (request, response) => {
      const plantId = z
        .string()
        .regex(/^[1-9][0-9]*$/)
        .parse(request.params.id);
      const plant = await service.updatePlant(
        request.identity.nursery.id,
        plantId,
        updatePlantSchema.parse(request.body),
      );
      sendSuccess(response, plant);
    }),
  );

  router.get(
    '/order-items',
    requireApprovedNursery,
    asyncHandler(async (request, response) => {
      const filters = z
        .object({
          view: z.enum(['all', 'active', 'delivered', 'cancelled']).default('active'),
          status: z
            .enum(['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'])
            .optional(),
        })
        .parse(request.query);
      const pagination = parsePagination(request.query);
      const result = await commerceService.listNurseryOrderItems(
        request.identity.nursery.id,
        filters,
        pagination,
      );
      sendSuccess(response, result.items, 200, result.meta);
    }),
  );

  router.patch(
    '/order-items/:id',
    requireApprovedNursery,
    asyncHandler(async (request, response) => {
      const itemId = z
        .string()
        .regex(/^[1-9][0-9]*$/)
        .parse(request.params.id);
      const update = z
        .object({
          status: z.enum(['confirmed', 'packed', 'shipped', 'delivered', 'cancelled']),
          note: z.string().trim().max(500).optional(),
        })
        .parse(request.body);
      sendSuccess(
        response,
        await commerceService.updateOrderItemStatus({
          nurseryId: request.identity.nursery.id,
          itemId,
          nextStatus: update.status,
          note: update.note,
          actorId: request.identity.id,
        }),
      );
    }),
  );

  router.get(
    '/reports',
    requireApprovedNursery,
    asyncHandler(async (request, response) => {
      const { period } = z
        .object({ period: z.enum(['7', '30', '90', '365']).default('30') })
        .parse(request.query);
      sendSuccess(
        response,
        await operationsService.nurseryReport(request.identity.nursery.id, Number(period)),
      );
    }),
  );
  return router;
}
