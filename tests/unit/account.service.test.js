import bcrypt from 'bcryptjs';
import { describe, expect, it, vi } from 'vitest';
import { createAccountService } from '../../src/services/account.service.js';

describe('account service', () => {
  it('rejects an incorrect current password without changing credentials', async () => {
    const repository = {
      passwordCredentials: vi.fn().mockResolvedValue({
        id: 1,
        password_hash: await bcrypt.hash('CorrectPassword123', 4),
      }),
      changePassword: vi.fn(),
    };

    await expect(
      createAccountService(repository).changePassword({
        userId: '1',
        currentPassword: 'WrongPassword123',
        newPassword: 'NewPassword123',
        sessionToken: 'session',
      }),
    ).rejects.toMatchObject({ code: 'CURRENT_PASSWORD_INCORRECT', status: 400 });
    expect(repository.changePassword).not.toHaveBeenCalled();
  });

  it('hashes the new password and preserves only the current session', async () => {
    const repository = {
      passwordCredentials: vi.fn().mockResolvedValue({
        id: 1,
        password_hash: await bcrypt.hash('CorrectPassword123', 4),
      }),
      changePassword: vi.fn(),
    };

    await createAccountService(repository).changePassword({
      userId: '1',
      currentPassword: 'CorrectPassword123',
      newPassword: 'NewPassword123',
      sessionToken: 'session',
    });

    const persisted = repository.changePassword.mock.calls[0][0];
    expect(await bcrypt.compare('NewPassword123', persisted.passwordHash)).toBe(true);
    expect(persisted.currentSessionHash).toBeInstanceOf(Buffer);
  });
});
