import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { ApplicationError } from '../../src/lib/application-error.js';

const environment = {
  NODE_ENV: 'test',
  APP_ORIGIN: 'http://localhost:3000',
  COOKIE_SECRET: 'a-different-cookie-secret-with-32-characters',
  SESSION_TTL_HOURS: 12,
  TRUST_PROXY: false,
};

function appWith(paymentService) {
  return createApp({
    environment,
    database: { query: vi.fn() },
    logger: pino({ level: 'silent' }),
    overrides: { paymentService },
  });
}

describe('PayFast callback route', () => {
  it('accepts a gateway form callback without session cookies, Origin or CSRF', async () => {
    const paymentService = {
      processCallback: vi.fn().mockResolvedValue({ received: true, orderId: '42', status: 'paid' }),
    };
    const response = await request(appWith(paymentService))
      .post('/api/v1/payments/payfast/callback')
      .type('form')
      .send({
        basket_id: 'LFY-BASKET-1',
        err_code: '000',
        transaction_id: 'PF-123',
        Response_Key: 'abcdef0123456789abcdef0123456789',
      });

    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('paid');
    expect(paymentService.processCallback).toHaveBeenCalledWith(
      expect.objectContaining({ basket_id: 'LFY-BASKET-1' }),
    );
  });

  it('rejects oversized callback fields before verification', async () => {
    const paymentService = { processCallback: vi.fn() };
    const response = await request(appWith(paymentService))
      .post('/api/v1/payments/payfast/callback')
      .type('form')
      .send({ basket_id: 'LFY-BASKET-1', err_msg: 'x'.repeat(501) });

    expect(response.status).toBe(422);
    expect(paymentService.processCallback).not.toHaveBeenCalled();
  });

  it('returns a safe client error when callback verification fails', async () => {
    const paymentService = {
      processCallback: vi.fn().mockRejectedValue(
        new ApplicationError({
          code: 'PAYMENT_VERIFICATION_FAILED',
          message: 'The payment callback signature could not be verified.',
          status: 400,
        }),
      ),
    };
    const response = await request(appWith(paymentService))
      .post('/api/v1/payments/payfast/callback')
      .type('form')
      .send({ basket_id: 'LFY-BASKET-1' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('PAYMENT_VERIFICATION_FAILED');
  });
});
