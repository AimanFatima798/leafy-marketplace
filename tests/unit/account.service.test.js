import { describe, expect, it, vi } from 'vitest';
import { createAccountService } from '../../src/services/account.service.js';

describe('account service', () => {
  it('rejects an incorrect current password without changing credentials', async () => {
    const passwordSecurity = {
      compare: vi.fn().mockResolvedValue(false),
      hash: vi.fn(),
    };
    const repository = {
      passwordCredentials: vi.fn().mockResolvedValue({
        id: 1,
        password_hash: 'stored-password-hash',
      }),
      changePassword: vi.fn(),
    };

    await expect(
      createAccountService(repository, { passwordSecurity }).changePassword({
        userId: '1',
        currentPassword: 'WrongPassword123',
        newPassword: 'NewPassword123',
        sessionToken: 'session',
      }),
    ).rejects.toMatchObject({ code: 'CURRENT_PASSWORD_INCORRECT', status: 400 });
    expect(passwordSecurity.compare).toHaveBeenCalledWith(
      'WrongPassword123',
      'stored-password-hash',
    );
    expect(passwordSecurity.hash).not.toHaveBeenCalled();
    expect(repository.changePassword).not.toHaveBeenCalled();
  });

  it('hashes the new password and preserves only the current session', async () => {
    const passwordSecurity = {
      compare: vi.fn().mockResolvedValue(true),
      hash: vi.fn().mockResolvedValue('new-password-hash'),
    };
    const repository = {
      passwordCredentials: vi.fn().mockResolvedValue({
        id: 1,
        password_hash: 'stored-password-hash',
      }),
      changePassword: vi.fn(),
    };

    await createAccountService(repository, { passwordSecurity }).changePassword({
      userId: '1',
      currentPassword: 'CorrectPassword123',
      newPassword: 'NewPassword123',
      sessionToken: 'session',
    });

    const persisted = repository.changePassword.mock.calls[0][0];
    expect(passwordSecurity.compare).toHaveBeenCalledWith(
      'CorrectPassword123',
      'stored-password-hash',
    );
    expect(passwordSecurity.hash).toHaveBeenCalledWith('NewPassword123', 12);
    expect(persisted.passwordHash).toBe('new-password-hash');
    expect(persisted.currentSessionHash).toBeInstanceOf(Buffer);
  });
});
