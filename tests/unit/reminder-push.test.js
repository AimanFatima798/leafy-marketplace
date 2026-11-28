import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  addLocalReminderDays,
  localReminderDateTimeToUtc,
  nextLocalReminderOccurrence,
  reminderScheduleInput,
} from '../../src/lib/reminder-schedule.js';
import {
  decryptPushSubscription,
  encryptPushSubscription,
  subscriptionEndpointHash,
} from '../../src/lib/push-subscription-crypto.js';
import { createPushRepository } from '../../src/repositories/push.repository.js';

describe('Pakistan daily reminder schedules', () => {
  it('converts Pakistan local time to UTC', () => {
    expect(localReminderDateTimeToUtc('2026-11-28', '14:24').toISOString()).toBe(
      '2026-11-28T09:24:00.000Z',
    );
  });

  it('keeps local time across month and year changes', () => {
    const december = localReminderDateTimeToUtc('2026-12-31', '23:45');
    expect(addLocalReminderDays(december, 1).toISOString()).toBe('2027-01-01T18:45:00.000Z');
  });

  it('resumes at the next selected local time without consuming paused days', () => {
    expect(
      nextLocalReminderOccurrence('14:24:00', new Date('2026-11-28T10:00:00Z')).toISOString(),
    ).toBe('2026-11-29T09:24:00.000Z');
  });

  it('creates the selected duration and rejects a past first occurrence', () => {
    const schedule = reminderScheduleInput(
      { startDate: '2026-12-01', reminderTime: '08:30', durationDays: 6 },
      () => new Date('2026-11-28T00:00:00.000Z'),
    );
    expect(schedule).toMatchObject({
      durationDays: 6,
      remainingDays: 6,
      reminderTime: '08:30:00',
      timeZone: 'Asia/Karachi',
    });
    expect(() =>
      reminderScheduleInput(
        { startDate: '2026-11-27', reminderTime: '08:30', durationDays: 6 },
        () => new Date('2026-11-28T00:00:00.000Z'),
      ),
    ).toThrow('future');
  });
});

describe('encrypted push subscriptions', () => {
  it('encrypts subscription secrets at rest and decrypts them for delivery', () => {
    const key = crypto.randomBytes(32).toString('base64url');
    const subscription = {
      endpoint: 'https://push.example.test/subscription/secret',
      keys: { p256dh: 'public-key', auth: 'auth-secret' },
    };
    const encrypted = encryptPushSubscription(subscription, key);
    expect(encrypted).not.toContain(subscription.endpoint);
    expect(decryptPushSubscription(encrypted, key)).toEqual(subscription);
    expect(subscriptionEndpointHash(subscription.endpoint)).toHaveLength(64);
  });

  it('accepts a cryptographically equivalent 64-character hex key', () => {
    const key = crypto.randomBytes(32).toString('hex');
    const subscription = {
      endpoint: 'https://push.example.test/device',
      keys: { p256dh: 'public-key', auth: 'auth-secret' },
    };
    const encrypted = encryptPushSubscription(subscription, key);
    expect(decryptPushSubscription(encrypted, key)).toEqual(subscription);
  });
});

describe('durable reminder dispatch queue', () => {
  it('queues one delivery per subscription and advances the daily schedule atomically', async () => {
    const dueAt = new Date('2026-11-28T09:24:00.000Z');
    const connection = {
      beginTransaction: vi.fn(),
      execute: vi
        .fn()
        .mockResolvedValueOnce([
          [
            {
              id: 8,
              next_due_at: dueAt,
              remaining_days: 2,
              timezone: 'Asia/Karachi',
              title: 'Water gently',
              nickname: 'Aloe Vera',
              user_id: 3,
            },
          ],
        ])
        .mockResolvedValueOnce([[{ id: 21 }]])
        .mockResolvedValueOnce([{ affectedRows: 1 }])
        .mockResolvedValueOnce([{ affectedRows: 1 }]),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
    };
    const repository = createPushRepository({
      getConnection: vi.fn().mockResolvedValue(connection),
    });

    const result = await repository.queueDueReminders(new Date('2026-11-28T09:24:30.000Z'));

    expect(result).toEqual({ reminders: 1, deliveries: 1 });
    expect(connection.execute.mock.calls[2][0]).toContain('INSERT IGNORE');
    expect(connection.execute.mock.calls[2][1]).toEqual([8, 21, dueAt]);
    expect(connection.execute.mock.calls[3][1]).toEqual([
      1,
      1,
      new Date('2026-11-29T09:24:00.000Z'),
      dueAt,
      'active',
      true,
      8,
    ]);
    expect(connection.commit).toHaveBeenCalledOnce();
  });
});
