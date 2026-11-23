import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { sendSuccess } from '../lib/api-response.js';
import { parsePagination } from '../lib/pagination.js';
import { requireRole } from '../middleware/authentication.js';
import { guestCheckoutRateLimit, guestOrderTrackingRateLimit } from '../middleware/rate-limits.js';

const customerOnly = requireRole('customer');
const idSchema = z.string().regex(/^[1-9][0-9]*$/);
const quantitySchema = z.coerce.number().int().min(1).max(100);
const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9\s()-]{6,30}$/);
const optionalEmailSchema = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().trim().toLowerCase().email().max(254).optional(),
);
const shoppingItemsSchema = z
  .array(z.object({ plantId: idSchema, quantity: quantitySchema }).strict())
  .min(1)
  .max(50)
  .superRefine((items, context) => {
    const seen = new Set();
    items.forEach((item, index) => {
      if (seen.has(item.plantId)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Each plant may appear only once.',
          path: [index, 'plantId'],
        });
      }
      seen.add(item.plantId);
    });
  });
const deliverySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    phone: phoneSchema,
    email: optionalEmailSchema,
    address: z
      .object({
        line1: z.string().trim().min(5).max(200),
        line2: z.string().trim().max(200).optional(),
        city: z.string().trim().min(2).max(100),
        region: z.string().trim().min(2).max(100),
        postalCode: z.string().trim().min(3).max(20),
      })
      .strict(),
  })
  .strict();
const trackingSchema = z
  .object({
    orderNumber: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^LFY-[0-9]{8}-[A-Z0-9_-]{6,20}$/),
    trackingToken: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{43,128}$/),
  })
  .strict();

export function createCommerceRouter({ service }) {
  const router = Router();

  router.get('/shopping/config', (_request, response) => {
    sendSuccess(response, service.configuration());
  });
  router.post(
    '/shopping/quote',
    asyncHandler(async (request, response) => {
      const { items } = z.object({ items: shoppingItemsSchema }).strict().parse(request.body);
      sendSuccess(response, await service.quote(items));
    }),
  );
  router.post(
    '/guest/orders',
    guestCheckoutRateLimit,
    asyncHandler(async (request, response) => {
      const input = z
        .object({
          delivery: deliverySchema,
          items: shoppingItemsSchema,
          idempotencyKey: z.string().uuid(),
          trackingToken: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
        })
        .strict()
        .parse(request.body);
      sendSuccess(
        response,
        await service.guestCheckout({ ...input.delivery, paymentMethod: 'cod' }, input.items, {
          idempotencyKey: input.idempotencyKey,
          trackingToken: input.trackingToken,
        }),
        201,
      );
    }),
  );
  router.post(
    '/guest/orders/track',
    guestOrderTrackingRateLimit,
    asyncHandler(async (request, response) => {
      const input = trackingSchema.parse(request.body);
      sendSuccess(response, await service.trackGuestOrder(input.orderNumber, input.trackingToken));
    }),
  );

  router.get(
    '/wishlist',
    customerOnly,
    asyncHandler(async (request, response) => {
      sendSuccess(response, await service.wishlist(request.identity.id));
    }),
  );
  router.post(
    '/wishlist',
    customerOnly,
    asyncHandler(async (request, response) => {
      const { plantId } = z.object({ plantId: idSchema }).strict().parse(request.body);
      sendSuccess(response, await service.addWishlist(request.identity.id, plantId), 201);
    }),
  );
  router.delete(
    '/wishlist/:plantId',
    customerOnly,
    asyncHandler(async (request, response) => {
      const plantId = idSchema.parse(request.params.plantId);
      sendSuccess(response, await service.removeWishlist(request.identity.id, plantId));
    }),
  );

  router.get(
    '/cart',
    customerOnly,
    asyncHandler(async (request, response) => {
      sendSuccess(response, await service.cart(request.identity.id));
    }),
  );
  router.post(
    '/cart/items',
    customerOnly,
    asyncHandler(async (request, response) => {
      const input = z
        .object({ plantId: idSchema, quantity: quantitySchema })
        .strict()
        .parse(request.body);
      sendSuccess(
        response,
        await service.addCartItem(request.identity.id, input.plantId, input.quantity),
        201,
      );
    }),
  );
  router.patch(
    '/cart/items/:id',
    customerOnly,
    asyncHandler(async (request, response) => {
      const itemId = idSchema.parse(request.params.id);
      const { quantity } = z.object({ quantity: quantitySchema }).strict().parse(request.body);
      sendSuccess(response, await service.updateCartItem(request.identity.id, itemId, quantity));
    }),
  );
  router.delete(
    '/cart/items/:id',
    customerOnly,
    asyncHandler(async (request, response) => {
      const itemId = idSchema.parse(request.params.id);
      sendSuccess(response, await service.removeCartItem(request.identity.id, itemId));
    }),
  );
  router.post(
    '/shopping/merge',
    customerOnly,
    asyncHandler(async (request, response) => {
      const input = z
        .object({
          cartItems: shoppingItemsSchema.or(z.array(z.never()).max(0)),
          wishlistPlantIds: z.array(idSchema).max(100),
        })
        .strict()
        .parse(request.body);
      sendSuccess(
        response,
        await service.mergeGuestShopping(request.identity.id, input.cartItems, [
          ...new Set(input.wishlistPlantIds),
        ]),
      );
    }),
  );

  router.post(
    '/orders',
    customerOnly,
    asyncHandler(async (request, response) => {
      const input = deliverySchema.parse(request.body);
      sendSuccess(
        response,
        await service.checkout(request.identity.id, { ...input, paymentMethod: 'cod' }),
        201,
      );
    }),
  );
  router.post(
    '/orders/claim',
    customerOnly,
    asyncHandler(async (request, response) => {
      const input = trackingSchema.parse(request.body);
      sendSuccess(
        response,
        await service.claimGuestOrder(request.identity.id, input.orderNumber, input.trackingToken),
      );
    }),
  );
  router.get(
    '/orders',
    customerOnly,
    asyncHandler(async (request, response) => {
      const pagination = parsePagination(request.query);
      const filters = z
        .object({ status: z.enum(['delivered']).optional() })
        .passthrough()
        .parse(request.query);
      const result = await service.listOrders(request.identity.id, pagination, filters);
      sendSuccess(response, result.items, 200, result.meta);
    }),
  );
  router.get(
    '/orders/:id',
    customerOnly,
    asyncHandler(async (request, response) => {
      sendSuccess(
        response,
        await service.order(request.identity.id, idSchema.parse(request.params.id)),
      );
    }),
  );
  router.post(
    '/orders/:id/cancel',
    customerOnly,
    asyncHandler(async (request, response) => {
      sendSuccess(
        response,
        await service.cancelOrder(request.identity.id, idSchema.parse(request.params.id)),
      );
    }),
  );
  return router;
}
