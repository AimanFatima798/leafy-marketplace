import bcrypt from 'bcryptjs';
import { ApplicationError } from '../lib/application-error.js';
import { createOpaqueToken, hashToken } from '../lib/security.js';
import { createUniqueSlug } from '../lib/slug.js';

const PASSWORD_HASH_ROUNDS = 12;
const RESET_TOKEN_TTL_MINUTES = 30;

function loginLockError(retryAfterSeconds) {
  return new ApplicationError({
    code: 'LOGIN_LOCKED',
    message: 'Too many incorrect password attempts. Please wait before trying again.',
    status: 429,
    details: { retryAfterSeconds: Math.max(1, Number(retryAfterSeconds) || 60) },
  });
}

function publicIdentity(identity) {
  return {
    id: String(identity.id),
    name: identity.name,
    email: identity.email,
    role: identity.role,
    status: identity.status,
    ...(identity.nursery_id || identity.nurseryId
      ? {
          nursery: {
            id: String(identity.nursery_id ?? identity.nurseryId),
            status: identity.nursery_status ?? identity.nurseryStatus,
          },
        }
      : {}),
  };
}

export function createAuthService({
  repository,
  mailService,
  environment,
  passwordSecurity = bcrypt,
}) {
  return {
    async register(input) {
      const passwordHash = await passwordSecurity.hash(input.password, PASSWORD_HASH_ROUNDS);
      try {
        const identity =
          input.role === 'nursery_owner'
            ? await repository.registerNurseryOwner({
                user: { name: input.name, email: input.email, passwordHash },
                nursery: {
                  name: input.nursery.name,
                  slug: createUniqueSlug(input.nursery.name),
                  description: input.nursery.description,
                  contactPhone: input.nursery.contactPhone,
                  serviceArea: input.nursery.serviceArea,
                },
              })
            : await repository.registerCustomer({
                name: input.name,
                email: input.email,
                passwordHash,
              });
        return publicIdentity(identity);
      } catch (error) {
        if (error?.code === 'ER_DUP_ENTRY') {
          throw new ApplicationError({
            code: 'ACCOUNT_ALREADY_EXISTS',
            message: 'An account with this email already exists.',
            status: 409,
          });
        }
        throw error;
      }
    },

    async login({ email, password, ipAddress, userAgent }) {
      const user = await repository.findUserByEmail(email);
      if (user?.login_locked_until) {
        const retryAfterSeconds = Math.ceil(
          (new Date(user.login_locked_until).getTime() - Date.now()) / 1000,
        );
        if (retryAfterSeconds > 0) throw loginLockError(retryAfterSeconds);
      }
      const passwordMatches = user
        ? await passwordSecurity.compare(password, user.password_hash)
        : await passwordSecurity.compare(
            password,
            '$2b$12$InvalidHashToEqualizeTiming0123456789012345678901234567890',
          );

      if (!user || !passwordMatches) {
        if (user) {
          const failure = await repository.recordFailedLogin(user.id);
          if (failure?.lockedUntil) throw loginLockError(failure.retryAfterSeconds);
        }
        throw new ApplicationError({
          code: 'INVALID_CREDENTIALS',
          message: 'The email or password is incorrect.',
          status: 401,
        });
      }
      if (user.status !== 'active') {
        throw new ApplicationError({
          code: 'ACCOUNT_UNAVAILABLE',
          message: 'This account is currently unavailable. Contact support for help.',
          status: 403,
        });
      }

      await repository.resetLoginFailures(user.id);

      const token = createOpaqueToken();
      const expiresAt = new Date(Date.now() + environment.SESSION_TTL_HOURS * 60 * 60 * 1000);
      await repository.createSession({
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt,
        ipAddress: ipAddress ?? null,
        userAgent: userAgent?.slice(0, 500) ?? null,
      });
      return { token, expiresAt, user: publicIdentity(user) };
    },

    async logout(token) {
      if (token) {
        await repository.revokeSession(hashToken(token));
      }
    },

    async requestPasswordReset(email) {
      if (!mailService.isConfigured) {
        throw new ApplicationError({
          code: 'EMAIL_SERVICE_UNAVAILABLE',
          message: 'Password reset email is not configured. Please contact support.',
          status: 503,
        });
      }

      const user = await repository.findUserByEmail(email);
      if (!user || user.status !== 'active') {
        return;
      }

      const token = createOpaqueToken();
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000);
      await repository.createPasswordResetToken({
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt,
      });
      const resetUrl = new URL('/reset-password', environment.APP_ORIGIN);
      resetUrl.searchParams.set('token', token);
      await mailService.sendPasswordReset({ recipient: user.email, resetUrl: resetUrl.toString() });
    },

    async resetPassword({ token, password }) {
      const passwordHash = await passwordSecurity.hash(password, PASSWORD_HASH_ROUNDS);
      const consumed = await repository.consumePasswordResetToken({
        tokenHash: hashToken(token),
        passwordHash,
      });
      if (!consumed) {
        throw new ApplicationError({
          code: 'INVALID_RESET_TOKEN',
          message: 'This password reset link is invalid or has expired.',
          status: 400,
        });
      }
    },
  };
}

export { publicIdentity };
