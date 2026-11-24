import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { sendSuccess } from '../lib/api-response.js';
import { parsePagination } from '../lib/pagination.js';

const filterSchema = z
  .object({
    search: z.string().trim().min(1).max(100).optional(),
    category: z
      .string()
      .trim()
      .regex(/^[a-z0-9-]+$/)
      .max(120)
      .optional(),
    plantType: z.enum(['indoor', 'outdoor']).optional(),
    lightLevel: z.enum(['low', 'medium', 'bright_indirect', 'direct']).optional(),
    minPrice: z.coerce.number().min(0).max(100000000).optional(),
    maxPrice: z.coerce.number().min(0).max(100000000).optional(),
    inStock: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => value === 'true'),
    serviceArea: z.string().trim().min(1).max(100).optional(),
    featured: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => value === 'true'),
    sort: z.enum(['newest', 'price_asc', 'price_desc', 'name_asc', 'name_desc']).default('newest'),
    page: z.coerce.number().int().optional(),
    pageSize: z.coerce.number().int().optional(),
  })
  .refine(
    (value) =>
      value.minPrice === undefined ||
      value.maxPrice === undefined ||
      value.minPrice <= value.maxPrice,
    {
      message: 'Minimum price cannot exceed maximum price',
      path: ['minPrice'],
    },
  );

export function createCatalogueRouter({ service }) {
  const router = Router();
  router.get(
    '/',
    asyncHandler(async (request, response) => {
      const filters = filterSchema.parse(request.query);
      const pagination = parsePagination(filters);
      const result = await service.list(filters, pagination);
      sendSuccess(response, result.items, 200, result.meta);
    }),
  );
  router.get(
    '/categories',
    asyncHandler(async (_request, response) => {
      sendSuccess(response, await service.categories());
    }),
  );
  router.get(
    '/:slug',
    asyncHandler(async (request, response) => {
      const slug = z
        .string()
        .regex(/^[a-z0-9-]+$/)
        .max(200)
        .parse(request.params.slug);
      sendSuccess(response, await service.detail(slug));
    }),
  );
  return router;
}
