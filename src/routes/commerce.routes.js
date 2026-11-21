import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { sendSuccess } from '../lib/api-response.js';
import { parsePagination } from '../lib/pagination.js';
import { requireRole } from '../middleware/authentication.js';

const idSchema = z.string().regex(/^[1-9][0-9]*$/);
const quantitySchema = z.coerce.number().int().min(1).max(100);

export function createCommerceRouter({ service }) {
  const router = Router();
  router.use('/wishlist', requireRole('customer'));
  router.use('/cart', requireRole('customer'));
  router.use('/orders', requireRole('customer'));
  router.use('/payments', requireRole('customer'));

  router.get(
    '/payments/config',
    asyncHandler(async (_request, response) => {
      sendSuccess(response, service.paymentConfiguration());
    }),
  );

  router.get(
    '/wishlist',
    asyncHandler(async (request, response) => {
      sendSuccess(response, await service.wishlist(request.identity.id));
    }),
  );
  router.post(
    '/wishlist',
    asyncHandler(async (request, response) => {
      const { plantId } = z.object({ plantId: idSchema }).parse(request.body);
      sendSuccess(response, await service.addWishlist(request.identity.id, plantId), 201);
    }),
  );
  router.delete(
    '/wishlist/:plantId',
    asyncHandler(async (request, response) => {
      const plantId = idSchema.parse(request.params.plantId);
      sendSuccess(response, await service.removeWishlist(request.identity.id, plantId));
    }),
  );

  router.get(
    '/cart',
    asyncHandler(async (request, response) => {
      sendSuccess(response, await service.cart(request.identity.id));
    }),
  );
  router.post(
    '/cart/items',
    asyncHandler(async (request, response) => {
      const input = z.object({ plantId: idSchema, quantity: quantitySchema }).parse(request.body);
      sendSuccess(
        response,
        await service.addCartItem(request.identity.id, input.plantId, input.quantity),
        201,
      );
    }),
  );
  router.patch(
    '/cart/items/:id',
    asyncHandler(async (request, response) => {
      const itemId = idSchema.parse(request.params.id);
      const { quantity } = z.object({ quantity: quantitySchema }).parse(request.body);
      sendSuccess(response, await service.updateCartItem(request.identity.id, itemId, quantity));
    }),
  );
  router.delete(
    '/cart/items/:id',
    asyncHandler(async (request, response) => {
      const itemId = idSchema.parse(request.params.id);
      sendSuccess(response, await service.removeCartItem(request.identity.id, itemId));
    }),
  );

  router.post(
    '/orders',
    asyncHandler(async (request, response) => {
      const input = z
        .object({
          name: z.string().trim().min(2).max(120),
          phone: z
            .string()
            .trim()
            .regex(/^\+?[0-9][0-9\s()-]{6,30}$/),
          address: z.object({
            line1: z.string().trim().min(5).max(200),
            line2: z.string().trim().max(200).optional(),
            city: z.string().trim().min(2).max(100),
            region: z.string().trim().min(2).max(100),
            postalCode: z.string().trim().min(3).max(20),
          }),
          paymentMethod: z.enum(['cod', 'card'], {
            error:
              'Choose Cash on Delivery or Credit/Debit Card. Refresh the page if an old payment option is still visible.',
          }),
        })
        .parse(request.body);
      sendSuccess(response, await service.checkout(request.identity.id, input), 201);
    }),
  );
  router.get(
    '/orders',
    asyncHandler(async (request, response) => {
      const pagination = parsePagination(request.query);
      const result = await service.listOrders(request.identity.id, pagination);
      sendSuccess(response, result.items, 200, result.meta);
    }),
  );
  router.post(
    '/orders/:id/payment',
    asyncHandler(async (request, response) => {
      sendSuccess(
        response,
        await service.retryPayment(request.identity.id, idSchema.parse(request.params.id)),
      );
    }),
  );
  router.post(
    '/orders/:id/payment/cancel',
    asyncHandler(async (request, response) => {
      sendSuccess(
        response,
        await service.cancelPayment(request.identity.id, idSchema.parse(request.params.id)),
      );
    }),
  );
  router.get(
    '/orders/:id',
    asyncHandler(async (request, response) => {
      sendSuccess(
        response,
        await service.order(request.identity.id, idSchema.parse(request.params.id)),
      );
    }),
  );
  router.post(
    '/orders/:id/cancel',
    asyncHandler(async (request, response) => {
      sendSuccess(
        response,
        await service.cancelOrder(request.identity.id, idSchema.parse(request.params.id)),
      );
    }),
  );
  return router;
}
