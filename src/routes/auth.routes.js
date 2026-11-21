import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { sendSuccess } from '../lib/api-response.js';
import { SESSION_COOKIE_NAME, requireAuthentication } from '../middleware/authentication.js';
import { issueCsrfToken } from '../middleware/csrf.js';
import { authenticationRateLimit, passwordResetRateLimit } from '../middleware/rate-limits.js';

const emailSchema = z.string().trim().toLowerCase().email().max(254);
const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128)
  .regex(/[a-z]/, 'Include a lowercase letter')
  .regex(/[A-Z]/, 'Include an uppercase letter')
  .regex(/[0-9]/, 'Include a number');
const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9\s()-]{6,30}$/);

const registrationSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: emailSchema,
    password: passwordSchema,
    role: z.enum(['customer', 'nursery_owner']).default('customer'),
    nursery: z
      .object({
        name: z.string().trim().min(2).max(160),
        description: z.string().trim().min(30).max(3000),
        contactPhone: phoneSchema,
        serviceArea: z.string().trim().min(2).max(160),
      })
      .optional(),
  })
  .superRefine((value, context) => {
    if (value.role === 'nursery_owner' && !value.nursery) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Nursery details are required for nursery owners',
        path: ['nursery'],
      });
    }
  });

const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });
const forgotPasswordSchema = z.object({ email: emailSchema });
const resetPasswordSchema = z.object({
  token: z.string().min(32).max(200),
  password: passwordSchema,
});

function sessionCookieOptions(request, expiresAt) {
  return {
    httpOnly: true,
    secure: request.app.locals.environment.NODE_ENV === 'production',
    sameSite: 'lax',
    signed: true,
    path: '/',
    expires: expiresAt,
  };
}

export function createAuthRouter({ authService }) {
  const router = Router();

  router.get('/csrf', (request, response) => {
    sendSuccess(response, { csrfToken: issueCsrfToken(request, response) });
  });

  router.get('/me', requireAuthentication, (request, response) => {
    sendSuccess(response, { user: request.identity });
  });

  router.post(
    '/register',
    authenticationRateLimit,
    asyncHandler(async (request, response) => {
      const user = await authService.register(registrationSchema.parse(request.body));
      sendSuccess(response, { user }, 201);
    }),
  );

  router.post(
    '/login',
    authenticationRateLimit,
    asyncHandler(async (request, response) => {
      const credentials = loginSchema.parse(request.body);
      const result = await authService.login({
        ...credentials,
        ipAddress: request.ip,
        userAgent: request.get('user-agent'),
      });
      response.cookie(
        SESSION_COOKIE_NAME,
        result.token,
        sessionCookieOptions(request, result.expiresAt),
      );
      sendSuccess(response, { user: result.user });
    }),
  );

  router.post(
    '/logout',
    requireAuthentication,
    asyncHandler(async (request, response) => {
      await authService.logout(request.sessionToken);
      response.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
      sendSuccess(response, { message: 'You have been signed out.' });
    }),
  );

  router.post(
    '/forgot-password',
    passwordResetRateLimit,
    asyncHandler(async (request, response) => {
      const { email } = forgotPasswordSchema.parse(request.body);
      await authService.requestPasswordReset(email);
      sendSuccess(
        response,
        { message: 'If an eligible account exists, a reset link has been sent.' },
        202,
      );
    }),
  );

  router.post(
    '/reset-password',
    passwordResetRateLimit,
    asyncHandler(async (request, response) => {
      await authService.resetPassword(resetPasswordSchema.parse(request.body));
      response.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
      sendSuccess(response, { message: 'Your password has been changed. Please sign in.' });
    }),
  );

  return router;
}
