import bcrypt from 'bcryptjs';
import { describe, expect, it, vi } from 'vitest';
import { createAuthService } from '../../src/services/auth.service.js';

const environment = {
  APP_ORIGIN: 'http://localhost:3000',
  SESSION_TTL_HOURS: 12,
};

function createService(overrides = {}) {
  const repository = {
    registerCustomer: vi.fn(),
    registerNurseryOwner: vi.fn(),
    findUserByEmail: vi.fn(),
    createSession: vi.fn(),
    revokeSession: vi.fn(),
    createPasswordResetToken: vi.fn(),
    consumePasswordResetToken: vi.fn(),
    ...overrides.repository,
  };
  const mailService = {
    isConfigured: true,
    sendPasswordReset: vi.fn(),
    ...overrides.mailService,
  };
  return {
    repository,
    mailService,
    service: createAuthService({ repository, mailService, environment }),
  };
}

describe('authentication service', () => {
  it('hashes customer passwords before persistence', async () => {
    const { service, repository } = createService();
    repository.registerCustomer.mockImplementation(async (user) => ({
      id: 1,
      name: user.name,
      email: user.email,
      role: 'customer',
      status: 'active',
      persistedHash: user.passwordHash,
    }));

    await service.register({
      name: 'Ayesha Khan',
      email: 'ayesha@example.com',
      password: 'StrongPassword123',
      role: 'customer',
    });

    const persisted = repository.registerCustomer.mock.calls[0][0];
    expect(persisted.passwordHash).not.toBe('StrongPassword123');
    expect(await bcrypt.compare('StrongPassword123', persisted.passwordHash)).toBe(true);
  });

  it('uses a generic error for an unknown login', async () => {
    const { service, repository } = createService();
    repository.findUserByEmail.mockResolvedValue(null);

    await expect(
      service.login({ email: 'unknown@example.com', password: 'WrongPassword1' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
    expect(repository.createSession).not.toHaveBeenCalled();
  });

  it('creates an opaque hashed session for a valid login', async () => {
    const { service, repository } = createService();
    repository.findUserByEmail.mockResolvedValue({
      id: 8,
      name: 'Ayesha Khan',
      email: 'ayesha@example.com',
      password_hash: await bcrypt.hash('StrongPassword123', 4),
      role: 'customer',
      status: 'active',
    });

    const result = await service.login({
      email: 'ayesha@example.com',
      password: 'StrongPassword123',
      ipAddress: '127.0.0.1',
      userAgent: 'test',
    });

    expect(result.token).toHaveLength(43);
    expect(repository.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 8, tokenHash: expect.any(Buffer) }),
    );
    expect(repository.createSession.mock.calls[0][0].tokenHash.toString('hex')).not.toContain(
      result.token,
    );
  });

  it('stores missing optional session metadata as SQL-safe null values', async () => {
    const { service, repository } = createService();
    repository.findUserByEmail.mockResolvedValue({
      id: 8,
      name: 'Ayesha Khan',
      email: 'ayesha@example.com',
      password_hash: await bcrypt.hash('StrongPassword123', 4),
      role: 'customer',
      status: 'active',
    });

    await service.login({
      email: 'ayesha@example.com',
      password: 'StrongPassword123',
    });

    expect(repository.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ ipAddress: null, userAgent: null }),
    );
  });

  it('does not create reset tokens for unknown accounts', async () => {
    const { service, repository, mailService } = createService();
    repository.findUserByEmail.mockResolvedValue(null);

    await service.requestPasswordReset('unknown@example.com');

    expect(repository.createPasswordResetToken).not.toHaveBeenCalled();
    expect(mailService.sendPasswordReset).not.toHaveBeenCalled();
  });

  it('rejects expired or reused reset tokens', async () => {
    const { service, repository } = createService();
    repository.consumePasswordResetToken.mockResolvedValue(false);

    await expect(
      service.resetPassword({ token: 'opaque-token', password: 'NewStrongPassword123' }),
    ).rejects.toMatchObject({ code: 'INVALID_RESET_TOKEN', status: 400 });
  });
});
