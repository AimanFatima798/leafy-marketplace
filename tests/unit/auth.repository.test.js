import { describe, expect, it, vi } from 'vitest';
import { createAuthRepository } from '../../src/repositories/auth.repository.js';

describe('authentication repository login lockout', () => {
  it('atomically locks the account for one minute on the fifth failure', async () => {
    const databaseNow = new Date('2026-11-30T12:00:00.000Z');
    const connection = {
      beginTransaction: vi.fn(),
      execute: vi
        .fn()
        .mockResolvedValueOnce([
          [
            {
              login_failed_attempts: 4,
              login_locked_until: null,
              database_now: databaseNow,
            },
          ],
        ])
        .mockResolvedValueOnce([{}]),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
    };
    const database = { getConnection: vi.fn().mockResolvedValue(connection) };

    const result = await createAuthRepository(database).recordFailedLogin(8);

    expect(connection.beginTransaction).toHaveBeenCalledOnce();
    expect(connection.execute.mock.calls[0][0]).toContain('FOR UPDATE');
    expect(connection.execute.mock.calls[1][1]).toEqual([
      5,
      new Date('2026-11-30T12:01:00.000Z'),
      8,
    ]);
    expect(result).toMatchObject({
      failedAttempts: 5,
      remainingAttempts: 0,
      retryAfterSeconds: 60,
    });
    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.release).toHaveBeenCalledOnce();
  });

  it('starts a fresh count after an expired lock', async () => {
    const connection = {
      beginTransaction: vi.fn(),
      execute: vi
        .fn()
        .mockResolvedValueOnce([
          [
            {
              login_failed_attempts: 5,
              login_locked_until: new Date('2026-11-30T11:59:00.000Z'),
              database_now: new Date('2026-11-30T12:00:00.000Z'),
            },
          ],
        ])
        .mockResolvedValueOnce([{}]),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
    };
    const database = { getConnection: vi.fn().mockResolvedValue(connection) };

    const result = await createAuthRepository(database).recordFailedLogin(8);

    expect(connection.execute.mock.calls[1][1]).toEqual([1, null, 8]);
    expect(result).toMatchObject({ failedAttempts: 1, remainingAttempts: 4, lockedUntil: null });
  });
});
