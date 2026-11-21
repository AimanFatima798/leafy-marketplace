import bcrypt from 'bcryptjs';
import { ApplicationError } from '../lib/application-error.js';
import { hashToken } from '../lib/security.js';

export function createAccountService(repository) {
  return {
    async profile(userId) {
      const profile = await repository.getProfile(userId);
      if (!profile) {
        throw new ApplicationError({
          code: 'USER_NOT_FOUND',
          message: 'Account not found.',
          status: 404,
        });
      }
      return { ...profile, id: String(profile.id), address: profile.address ?? null };
    },
    async updateProfile(userId, updates) {
      await repository.updateProfile(userId, updates);
      return this.profile(userId);
    },
    async changePassword({ userId, currentPassword, newPassword, sessionToken }) {
      const credentials = await repository.passwordCredentials(userId);
      if (!credentials || !(await bcrypt.compare(currentPassword, credentials.password_hash))) {
        throw new ApplicationError({
          code: 'CURRENT_PASSWORD_INCORRECT',
          message: 'Your current password is incorrect.',
          status: 400,
        });
      }
      const passwordHash = await bcrypt.hash(newPassword, 12);
      await repository.changePassword({
        userId,
        passwordHash,
        currentSessionHash: hashToken(sessionToken),
      });
      return { message: 'Password updated. Other sessions have been signed out.' };
    },
    async contact(input) {
      const id = await repository.createContactMessage(input);
      return { id: String(id), message: 'Thanks. We received your message and will respond soon.' };
    },
  };
}
