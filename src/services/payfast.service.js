import crypto from 'node:crypto';
import { ApplicationError } from '../lib/application-error.js';
import { createOpaqueToken, safelyEqual } from '../lib/security.js';

const PAYFAST_ENDPOINTS = {
  sandbox: {
    token: 'https://ipguat.apps.net.pk/Ecommerce/api/Transaction/GetAccessToken',
    checkout: 'https://ipguat.apps.net.pk/Ecommerce/api/Transaction/PostTransaction',
  },
  live: {
    token: 'https://ipg1.apps.net.pk/Ecommerce/api/Transaction/GetAccessToken',
    checkout: 'https://ipg1.apps.net.pk/Ecommerce/api/Transaction/PostTransaction',
  },
};

const SUCCESS_CODES = new Set(['00', '000']);

function textField(payload, ...names) {
  for (const name of names) {
    const value = payload[name];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

function paymentStatus(errorCode, message = '') {
  if (SUCCESS_CODES.has(errorCode)) return 'paid';
  if (/cancel/i.test(message)) return 'cancelled';
  if (/pending|processing|in progress/i.test(message)) return 'pending';
  return 'failed';
}

function responseHash({ merchantId, basketId, responseSecret, amount, errorCode }) {
  return crypto
    .createHash('md5')
    .update(`${merchantId}${basketId}${responseSecret}${amount}${errorCode}`)
    .digest('hex');
}

function configuration(environment) {
  const configured = Boolean(
    environment.PAYFAST_MERCHANT_ID &&
    environment.PAYFAST_MERCHANT_NAME &&
    environment.PAYFAST_SECURED_KEY &&
    environment.PAYFAST_RESPONSE_SECRET,
  );
  const mode = environment.PAYFAST_MODE ?? 'sandbox';
  return {
    configured,
    mode,
    merchantId: environment.PAYFAST_MERCHANT_ID,
    merchantName: environment.PAYFAST_MERCHANT_NAME,
    securedKey: environment.PAYFAST_SECURED_KEY,
    responseSecret: environment.PAYFAST_RESPONSE_SECRET,
    storeId: environment.PAYFAST_STORE_ID,
    timeoutMs: environment.PAYFAST_TIMEOUT_MS ?? 8000,
    ...PAYFAST_ENDPOINTS[mode],
  };
}

function gatewayUnavailable(details, cause) {
  return new ApplicationError({
    code: 'PAYMENT_GATEWAY_UNAVAILABLE',
    message:
      'Your order was saved, but secure card checkout could not be opened. Retry from the order page.',
    status: 502,
    details,
    cause,
  });
}

export function createPayFastService({ repository, environment, fetchImpl = globalThis.fetch }) {
  const config = configuration(environment);

  function assertConfigured() {
    if (!config.configured) {
      throw new ApplicationError({
        code: 'PAYFAST_NOT_CONFIGURED',
        message:
          'Card checkout is unavailable until PayFast merchant credentials are configured by the site administrator.',
        status: 503,
      });
    }
  }

  async function requestAccessToken({ basketId, amount, currency }) {
    const body = new URLSearchParams({
      MERCHANT_ID: config.merchantId,
      SECURED_KEY: config.securedKey,
      BASKET_ID: basketId,
      TXNAMT: amount,
      CURRENCY_CODE: currency,
    });
    const response = await fetchImpl(config.token, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'Leafy-PayFast/1.0',
      },
      body,
      signal: globalThis.AbortSignal.timeout(config.timeoutMs),
    });
    if (!response.ok) {
      throw new Error(`PayFast token endpoint returned HTTP ${response.status}`);
    }
    const payload = await response.json();
    const token = payload?.ACCESS_TOKEN;
    if (typeof token !== 'string' || token.length < 10 || token.length > 1000) {
      throw new Error('PayFast token endpoint returned an invalid access token');
    }
    return token;
  }

  async function initiate(order) {
    assertConfigured();
    const basketId = `${order.orderNumber}-${createOpaqueToken(6)}`.slice(0, 64);
    const attempt = await repository.createAttempt({
      orderId: order.id,
      basketId,
      amount: order.totalAmount,
      currency: order.currency,
    });
    if (attempt.error === 'active') {
      throw new ApplicationError({
        code: 'PAYMENT_ALREADY_PENDING',
        message:
          'A card payment is already awaiting verification. Refresh the order before retrying.',
        status: 409,
      });
    }
    if (attempt.error === 'paid') {
      throw new ApplicationError({
        code: 'PAYMENT_ALREADY_COMPLETED',
        message: 'This order is already paid.',
        status: 409,
      });
    }
    if (attempt.error) {
      throw new ApplicationError({
        code: 'ORDER_NOT_FOUND',
        message: 'This card order is no longer available.',
        status: 404,
      });
    }

    let token;
    try {
      token = await requestAccessToken({
        basketId,
        amount: order.totalAmount,
        currency: order.currency,
      });
      await repository.markAwaitingCallback(attempt.id);
    } catch (error) {
      await repository.markInitiationFailed(
        attempt.id,
        'Secure checkout initialization failed. Retry is available.',
      );
      throw gatewayUnavailable(
        {
          orderId: String(order.id),
          orderNumber: order.orderNumber,
          paymentStatus: 'failed',
        },
        error,
      );
    }

    const successUrl = new URL(`/customer/orders/${order.id}`, environment.APP_ORIGIN);
    successUrl.searchParams.set('payment', 'return');
    const failureUrl = new URL(`/customer/orders/${order.id}`, environment.APP_ORIGIN);
    failureUrl.searchParams.set('payment', 'cancelled');
    const callbackUrl = new URL('/api/v1/payments/payfast/callback', environment.APP_ORIGIN);
    const fields = {
      MERCHANT_ID: config.merchantId,
      MERCHANT_NAME: config.merchantName,
      TOKEN: token,
      PROCCODE: '00',
      TXNAMT: order.totalAmount,
      CUSTOMER_MOBILE_NO: order.phone,
      CUSTOMER_EMAIL_ADDRESS: order.customerEmail,
      SIGNATURE: createOpaqueToken(18),
      VERSION: 'LEAFY-1.0',
      TXNDESC: `Leafy order ${order.orderNumber}`,
      SUCCESS_URL: successUrl.toString(),
      FAILURE_URL: failureUrl.toString(),
      CHECKOUT_URL: callbackUrl.toString(),
      BASKET_ID: basketId,
      ORDER_DATE: new Date().toISOString().slice(0, 10),
      CURRENCY_CODE: order.currency,
      TRAN_TYPE: 'ECOMM_PURCHASE',
      RECURRING_TXN: '',
      ...(config.storeId ? { STORE_ID: config.storeId } : {}),
    };
    return { provider: 'payfast', mode: config.mode, url: config.checkout, fields };
  }

  return {
    publicConfiguration() {
      return {
        cardAvailable: config.configured,
        gateway: 'PayFast',
        mode: config.mode,
        supportedCards: ['Visa', 'Mastercard'],
        message: config.configured
          ? `Secure hosted card checkout is enabled in ${config.mode} mode.`
          : 'Card checkout requires PayFast merchant onboarding and environment credentials.',
      };
    },

    assertConfigured,
    initiate,

    async retry(userId, orderId) {
      assertConfigured();
      const order = await repository.findCustomerOrderForPayment(userId, orderId);
      if (!order || order.payment_method !== 'card') {
        throw new ApplicationError({
          code: 'ORDER_NOT_FOUND',
          message: 'Card order not found.',
          status: 404,
        });
      }
      if (order.payment_status === 'paid') {
        throw new ApplicationError({
          code: 'PAYMENT_ALREADY_COMPLETED',
          message: 'This order is already paid.',
          status: 409,
        });
      }
      if (Number(order.progressed_items) > 0) {
        throw new ApplicationError({
          code: 'PAYMENT_RETRY_UNAVAILABLE',
          message: 'Payment cannot be retried after order fulfilment has started.',
          status: 409,
        });
      }
      return initiate({
        id: order.id,
        orderNumber: order.order_number,
        totalAmount: String(order.total_amount),
        currency: order.currency,
        phone: order.phone,
        customerEmail: order.customer_email,
      });
    },

    async cancel(userId, orderId) {
      const result = await repository.cancelActiveAttempt(userId, orderId);
      if (result.error === 'not_found') {
        throw new ApplicationError({
          code: 'ORDER_NOT_FOUND',
          message: 'Card order not found.',
          status: 404,
        });
      }
      if (result.error === 'paid') {
        throw new ApplicationError({
          code: 'PAYMENT_ALREADY_COMPLETED',
          message: 'This payment has already been verified.',
          status: 409,
        });
      }
      return { orderId: String(result.orderId), status: result.status };
    },

    async processCallback(payload) {
      assertConfigured();
      const basketId = textField(payload, 'basket_id', 'BASKET_ID');
      const errorCode = textField(payload, 'err_code', 'ERR_CODE');
      const responseKey = textField(payload, 'Response_Key', 'response_key', 'RESPONSE_KEY');
      if (!basketId || !errorCode || !responseKey || !/^[a-f0-9]{32}$/i.test(responseKey)) {
        throw new ApplicationError({
          code: 'INVALID_PAYMENT_CALLBACK',
          message: 'The payment callback is incomplete.',
          status: 400,
        });
      }
      const payment = await repository.findVerificationContext(basketId);
      if (!payment) {
        throw new ApplicationError({
          code: 'PAYMENT_NOT_FOUND',
          message: 'The payment reference was not recognized.',
          status: 404,
        });
      }
      const expectedKey = responseHash({
        merchantId: config.merchantId,
        basketId: payment.basket_id,
        responseSecret: config.responseSecret,
        amount: String(payment.amount),
        errorCode,
      });
      if (!safelyEqual(expectedKey.toLowerCase(), responseKey.toLowerCase())) {
        throw new ApplicationError({
          code: 'PAYMENT_VERIFICATION_FAILED',
          message: 'The payment callback signature could not be verified.',
          status: 400,
        });
      }

      const message = textField(payload, 'err_msg', 'ERR_MSG') ?? '';
      const status = paymentStatus(errorCode, message);
      const transactionReference = textField(
        payload,
        'transaction_id',
        'TRANSACTION_ID',
        'transactionId',
      );
      if (status === 'paid' && !transactionReference) {
        throw new ApplicationError({
          code: 'PAYMENT_VERIFICATION_FAILED',
          message: 'A successful callback did not include a transaction reference.',
          status: 400,
        });
      }
      const result = await repository.finalizeCallback({
        paymentId: payment.id,
        status,
        transactionReference: transactionReference ?? null,
        responseCode: errorCode,
        reason:
          status === 'paid' ? null : (message || 'Gateway declined the transaction').slice(0, 255),
      });
      return { received: true, orderId: String(result.orderId), status: result.status };
    },
  };
}

export { paymentStatus, responseHash };
