import bcrypt from 'bcryptjs';
import { ApplicationError } from '../lib/application-error.js';
import { createOpaqueToken, hashToken } from '../lib/security.js';

const PASSWORD_HASH_ROUNDS = 12;
const RESET_TOKEN_TTL_MINUTES = 30;

function createSlug(value) {
  const base = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 150);
  return `${base || 'nursery'}-${createOpaqueToken(6).toLowerCase()}`;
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

export function createAuthService({ repository, mailService, environment }) {
  return {
    async register(input) {
      const passwordHash = await bcrypt.hash(input.password, PASSWORD_HASH_ROUNDS);
      try {
        const identity =
          input.role === 'nursery_owner'
            ? await repository.registerNurseryOwner({
                user: { name: input.name, email: input.email, passwordHash },
                nursery: {
                  name: input.nursery.name,
                  slug: createSlug(input.nursery.name),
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
      const passwordMatches = user
        ? await bcrypt.compare(password, user.password_hash)
        : await bcrypt.compare(
            password,
            '$2b$12$InvalidHashToEqualizeTiming0123456789012345678901234567890',
          );

      if (!user || !passwordMatches) {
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

      const token = createOpaqueToken();
      const expiresAt = new Date(Date.now() + environment.SESSION_TTL_HOURS * 60 * 60 * 1000);
      await repository.createSession({
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt,
        ipAddress,
        userAgent: userAgent?.slice(0, 500),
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
      const passwordHash = await bcrypt.hash(password, PASSWORD_HASH_ROUNDS);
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
