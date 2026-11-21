import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { sendSuccess } from '../lib/api-response.js';
import { paymentCallbackRateLimit } from '../middleware/rate-limits.js';

const callbackSchema = z
  .object({
    basket_id: z.string().trim().min(1).max(64).optional(),
    BASKET_ID: z.string().trim().min(1).max(64).optional(),
    err_code: z.string().trim().min(1).max(32).optional(),
    ERR_CODE: z.string().trim().min(1).max(32).optional(),
    err_msg: z.string().trim().max(500).optional(),
    ERR_MSG: z.string().trim().max(500).optional(),
    Response_Key: z.string().trim().max(128).optional(),
    response_key: z.string().trim().max(128).optional(),
    RESPONSE_KEY: z.string().trim().max(128).optional(),
    transaction_id: z.string().trim().max(128).optional(),
    TRANSACTION_ID: z.string().trim().max(128).optional(),
    transactionId: z.string().trim().max(128).optional(),
    PaymentName: z.string().trim().max(100).optional(),
    order_date: z.string().trim().max(100).optional(),
  })
  .catchall(z.string().trim().max(500));

export function createPaymentCallbackRouter({ paymentService }) {
  const router = Router();
  router.post(
    '/callback',
    paymentCallbackRateLimit,
    asyncHandler(async (request, response) => {
      sendSuccess(
        response,
        await paymentService.processCallback(callbackSchema.parse(request.body)),
      );
    }),
  );
  return router;
}
