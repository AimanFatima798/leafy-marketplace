import { describe, expect, it, vi } from 'vitest';
import {
  createPayFastService,
  paymentStatus,
  responseHash,
} from '../../src/services/payfast.service.js';

const environment = {
  APP_ORIGIN: 'https://leafy.example.com',
  PAYFAST_MODE: 'sandbox',
  PAYFAST_MERCHANT_ID: 'merchant-123',
  PAYFAST_MERCHANT_NAME: 'Leafy',
  PAYFAST_SECURED_KEY: 'secured-key',
  PAYFAST_RESPONSE_SECRET: 'response-secret',
  PAYFAST_TIMEOUT_MS: 8000,
};

function repository(overrides = {}) {
  return {
    createAttempt: vi.fn().mockResolvedValue({ id: 9 }),
    markAwaitingCallback: vi.fn().mockResolvedValue(undefined),
    markInitiationFailed: vi.fn().mockResolvedValue(undefined),
    findVerificationContext: vi.fn(),
    finalizeCallback: vi.fn(),
    findCustomerOrderForPayment: vi.fn(),
    cancelActiveAttempt: vi.fn(),
    ...overrides,
  };
}

const order = {
  id: 42,
  orderNumber: 'LFY-20261121-ABC',
  totalAmount: '3499.00',
  currency: 'PKR',
  phone: '+92 300 1234567',
  customerEmail: 'customer@example.com',
};

describe('PayFast hosted checkout service', () => {
  it('keeps card checkout unavailable when merchant credentials are absent', () => {
    const service = createPayFastService({
      repository: repository(),
      environment: { APP_ORIGIN: 'http://localhost:3000', PAYFAST_MODE: 'sandbox' },
      fetchImpl: vi.fn(),
    });

    expect(service.publicConfiguration()).toMatchObject({
      cardAvailable: false,
      mode: 'sandbox',
    });
    expect(() => service.assertConfigured()).toThrow(
      expect.objectContaining({ code: 'PAYFAST_NOT_CONFIGURED', status: 503 }),
    );
  });

  it('requests a backend token and returns only hosted-checkout fields to the browser', async () => {
    const paymentRepository = repository();
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ ACCESS_TOKEN: 'encrypted-access-token' }),
    });
    const service = createPayFastService({
      repository: paymentRepository,
      environment,
      fetchImpl,
    });

    const checkout = await service.initiate(order);

    expect(fetchImpl).toHaveBeenCalledWith(
      'https://ipguat.apps.net.pk/Ecommerce/api/Transaction/GetAccessToken',
      expect.objectContaining({ method: 'POST' }),
    );
    const tokenRequest = fetchImpl.mock.calls[0][1];
    expect(tokenRequest.body.get('MERCHANT_ID')).toBe(environment.PAYFAST_MERCHANT_ID);
    expect(tokenRequest.body.get('SECURED_KEY')).toBe(environment.PAYFAST_SECURED_KEY);
    expect(checkout.url).toBe(
      'https://ipguat.apps.net.pk/Ecommerce/api/Transaction/PostTransaction',
    );
    expect(checkout.fields).toMatchObject({
      TOKEN: 'encrypted-access-token',
      TXNAMT: '3499.00',
      CURRENCY_CODE: 'PKR',
      TRAN_TYPE: 'ECOMM_PURCHASE',
      RECURRING_TXN: '',
    });
    expect(checkout.fields).not.toHaveProperty('SECURED_KEY');
    expect(JSON.stringify(checkout.fields)).not.toContain(environment.PAYFAST_SECURED_KEY);
    expect(paymentRepository.markAwaitingCallback).toHaveBeenCalledWith(9);
  });

  it('keeps the order failed and retryable when token creation fails', async () => {
    const paymentRepository = repository();
    const service = createPayFastService({
      repository: paymentRepository,
      environment,
      fetchImpl: vi.fn().mockResolvedValue({ ok: false, status: 503 }),
    });

    await expect(service.initiate(order)).rejects.toMatchObject({
      code: 'PAYMENT_GATEWAY_UNAVAILABLE',
      status: 502,
      details: { orderId: '42', paymentStatus: 'failed' },
    });
    expect(paymentRepository.markInitiationFailed).toHaveBeenCalledWith(
      9,
      expect.not.stringContaining('secured-key'),
    );
  });

  it('marks paid only after a valid signed callback with a transaction reference', async () => {
    const payment = {
      id: 9,
      order_id: 42,
      basket_id: 'LFY-BASKET-1',
      amount: '3499.00',
      currency: 'PKR',
    };
    const paymentRepository = repository({
      findVerificationContext: vi.fn().mockResolvedValue(payment),
      finalizeCallback: vi.fn().mockResolvedValue({ orderId: 42, status: 'paid' }),
    });
    const service = createPayFastService({ repository: paymentRepository, environment });
    const signature = responseHash({
      merchantId: environment.PAYFAST_MERCHANT_ID,
      basketId: payment.basket_id,
      responseSecret: environment.PAYFAST_RESPONSE_SECRET,
      amount: payment.amount,
      errorCode: '000',
    });

    const result = await service.processCallback({
      basket_id: payment.basket_id,
      err_code: '000',
      err_msg: 'Approved',
      transaction_id: 'PF-VERIFIED-123',
      Response_Key: signature,
    });

    expect(result).toEqual({ received: true, orderId: '42', status: 'paid' });
    expect(paymentRepository.finalizeCallback).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentId: 9,
        status: 'paid',
        transactionReference: 'PF-VERIFIED-123',
      }),
    );
  });

  it('rejects forged callbacks without changing stored payment state', async () => {
    const paymentRepository = repository({
      findVerificationContext: vi.fn().mockResolvedValue({
        id: 9,
        basket_id: 'LFY-BASKET-1',
        amount: '3499.00',
      }),
    });
    const service = createPayFastService({ repository: paymentRepository, environment });

    await expect(
      service.processCallback({
        basket_id: 'LFY-BASKET-1',
        err_code: '000',
        transaction_id: 'FORGED',
        Response_Key: '00000000000000000000000000000000',
      }),
    ).rejects.toMatchObject({ code: 'PAYMENT_VERIFICATION_FAILED', status: 400 });
    expect(paymentRepository.finalizeCallback).not.toHaveBeenCalled();
  });

  it('rejects a signed success callback without a transaction reference', async () => {
    const payment = { id: 9, basket_id: 'LFY-BASKET-1', amount: '3499.00' };
    const paymentRepository = repository({
      findVerificationContext: vi.fn().mockResolvedValue(payment),
    });
    const service = createPayFastService({ repository: paymentRepository, environment });
    const signature = responseHash({
      merchantId: environment.PAYFAST_MERCHANT_ID,
      basketId: payment.basket_id,
      responseSecret: environment.PAYFAST_RESPONSE_SECRET,
      amount: payment.amount,
      errorCode: '000',
    });

    await expect(
      service.processCallback({
        basket_id: payment.basket_id,
        err_code: '000',
        Response_Key: signature,
      }),
    ).rejects.toMatchObject({ code: 'PAYMENT_VERIFICATION_FAILED', status: 400 });
    expect(paymentRepository.finalizeCallback).not.toHaveBeenCalled();
  });

  it('does not reopen an order whose payment is already verified', async () => {
    const paymentRepository = repository({
      findCustomerOrderForPayment: vi.fn().mockResolvedValue({
        id: 42,
        payment_method: 'card',
        payment_status: 'paid',
      }),
    });
    const service = createPayFastService({ repository: paymentRepository, environment });

    await expect(service.retry(5, 42)).rejects.toMatchObject({
      code: 'PAYMENT_ALREADY_COMPLETED',
      status: 409,
    });
    expect(paymentRepository.createAttempt).not.toHaveBeenCalled();
  });

  it('records an authenticated customer cancellation without claiming gateway verification', async () => {
    const paymentRepository = repository({
      cancelActiveAttempt: vi.fn().mockResolvedValue({ orderId: 42, status: 'cancelled' }),
    });
    const service = createPayFastService({ repository: paymentRepository, environment });

    await expect(service.cancel(5, 42)).resolves.toEqual({
      orderId: '42',
      status: 'cancelled',
    });
    expect(paymentRepository.cancelActiveAttempt).toHaveBeenCalledWith(5, 42);
  });

  it('maps signed non-success responses without treating them as paid', () => {
    expect(paymentStatus('000', 'Approved')).toBe('paid');
    expect(paymentStatus('101', 'Customer cancelled checkout')).toBe('cancelled');
    expect(paymentStatus('102', 'Payment processing')).toBe('pending');
    expect(paymentStatus('999', 'Declined')).toBe('failed');
  });
});
