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
    recordFailedLogin: vi.fn(),
    resetLoginFailures: vi.fn(),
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
  const passwordSecurity = {
    hash: vi.fn().mockResolvedValue('secure-password-hash'),
    compare: vi.fn().mockResolvedValue(false),
    ...overrides.passwordSecurity,
  };
  return {
    repository,
    mailService,
    passwordSecurity,
    service: createAuthService({ repository, mailService, environment, passwordSecurity }),
  };
}

describe('authentication service', () => {
  it('hashes customer passwords before persistence', async () => {
    const { service, repository, passwordSecurity } = createService();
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
    expect(passwordSecurity.hash).toHaveBeenCalledWith('StrongPassword123', 12);
    expect(persisted.passwordHash).toBe('secure-password-hash');
  });

  it('uses a generic error for an unknown login', async () => {
    const { service, repository, passwordSecurity } = createService();
    repository.findUserByEmail.mockResolvedValue(null);

    await expect(
      service.login({ email: 'unknown@example.com', password: 'WrongPassword1' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
    expect(repository.createSession).not.toHaveBeenCalled();
    expect(passwordSecurity.compare).toHaveBeenCalledWith(
      'WrongPassword1',
      expect.stringContaining('InvalidHashToEqualizeTiming'),
    );
  });

  it('locks an account for one minute after the fifth incorrect password', async () => {
    const { service, repository } = createService();
    repository.findUserByEmail.mockResolvedValue({
      id: 8,
      password_hash: 'stored-password-hash',
      status: 'active',
    });
    repository.recordFailedLogin.mockResolvedValue({
      failedAttempts: 5,
      remainingAttempts: 0,
      lockedUntil: new Date(Date.now() + 60_000),
      retryAfterSeconds: 60,
    });

    await expect(
      service.login({ email: 'ayesha@example.com', password: 'WrongPassword1' }),
    ).rejects.toMatchObject({
      code: 'LOGIN_LOCKED',
      status: 429,
      details: { retryAfterSeconds: 60 },
    });
    expect(repository.recordFailedLogin).toHaveBeenCalledWith(8);
    expect(repository.createSession).not.toHaveBeenCalled();
  });

  it('rejects attempts during an active lock without checking the password again', async () => {
    const { service, repository, passwordSecurity } = createService();
    repository.findUserByEmail.mockResolvedValue({
      id: 8,
      password_hash: 'stored-password-hash',
      status: 'active',
      login_locked_until: new Date(Date.now() + 30_000),
    });

    await expect(
      service.login({ email: 'ayesha@example.com', password: 'StrongPassword123' }),
    ).rejects.toMatchObject({ code: 'LOGIN_LOCKED', status: 429 });
    expect(passwordSecurity.compare).not.toHaveBeenCalled();
    expect(repository.createSession).not.toHaveBeenCalled();
  });

  it('creates an opaque hashed session for a valid login', async () => {
    const { service, repository } = createService({
      passwordSecurity: { compare: vi.fn().mockResolvedValue(true) },
    });
    repository.findUserByEmail.mockResolvedValue({
      id: 8,
      name: 'Ayesha Khan',
      email: 'ayesha@example.com',
      password_hash: 'stored-password-hash',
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
    expect(repository.resetLoginFailures).toHaveBeenCalledWith(8);
  });

  it('stores missing optional session metadata as SQL-safe null values', async () => {
    const { service, repository } = createService({
      passwordSecurity: { compare: vi.fn().mockResolvedValue(true) },
    });
    repository.findUserByEmail.mockResolvedValue({
      id: 8,
      name: 'Ayesha Khan',
      email: 'ayesha@example.com',
      password_hash: 'stored-password-hash',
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
