import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { isIP } from 'node:net';

function headerValues(value) {
  if (Array.isArray(value)) return value;
  return typeof value === 'string' ? value.split(',') : [];
}

export function clientRateLimitKey(request) {
  const candidates = [
    request.ip,
    ...headerValues(request.headers?.['x-vercel-forwarded-for']),
    ...headerValues(request.headers?.['x-forwarded-for']),
    request.headers?.['x-real-ip'],
    request.socket?.remoteAddress,
  ];
  const address = candidates
    .map((candidate) => (typeof candidate === 'string' ? candidate.trim() : ''))
    .find((candidate) => isIP(candidate));

  return address ? ipKeyGenerator(address) : 'unidentified-client';
}

function createLimiter({ windowMs, limit, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: false,
    keyGenerator(request) {
      return clientRateLimitKey(request);
    },
    handler(request, response) {
      response.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message,
          requestId: request.id,
        },
      });
    },
  });
}

export const authenticationRateLimit = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: 'Too many authentication attempts. Please wait and try again.',
});

export const passwordResetRateLimit = createLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  message: 'Too many password reset requests. Please wait and try again.',
});

export const contactRateLimit = createLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  message: 'Too many contact requests. Please wait and try again.',
});

export const imageUploadRateLimit = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  message: 'Too many image upload requests. Please wait and try again.',
});

export const guestCheckoutRateLimit = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: 'Too many checkout attempts. Please wait and try again.',
});

export const guestOrderTrackingRateLimit = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: 'Too many order tracking attempts. Please wait and try again.',
});
