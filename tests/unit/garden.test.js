import { describe, expect, it, vi } from 'vitest';
import { nextReminderDate } from '../../src/lib/reminders.js';
import { createGardenRepository } from '../../src/repositories/garden.repository.js';
import { createGardenService } from '../../src/services/garden.service.js';

describe('reminder recurrence', () => {
  it('keeps the selected time across month and leap-year boundaries', () => {
    expect(nextReminderDate(new Date('2028-02-28T10:30:00.000Z'), 2).toISOString()).toBe(
      '2028-03-01T10:30:00.000Z',
    );
  });

  it('keeps a seven-day reminder on its original time when completed late', () => {
    expect(
      nextReminderDate('2026-11-28T08:49:00.000Z', 7, '2026-11-29T14:15:00.000Z').toISOString(),
    ).toBe('2026-12-05T08:49:00.000Z');
  });

  it('skips missed occurrences but preserves the original cadence and time', () => {
    expect(
      nextReminderDate('2026-11-01T08:49:00.000Z', 7, '2026-11-20T18:00:00.000Z').toISOString(),
    ).toBe('2026-11-22T08:49:00.000Z');
  });

  it('rejects unsafe recurrence intervals', () => {
    expect(() => nextReminderDate(new Date(), 0)).toThrow('between 1 and 3650');
    expect(() => nextReminderDate('invalid', 7)).toThrow('Invalid scheduled date');
    expect(() => nextReminderDate(new Date(), 7, 'invalid')).toThrow('Invalid completion date');
  });
});

describe('garden service', () => {
  it('lists durable daily schedule fields for only the current customer', async () => {
    const execute = vi.fn().mockResolvedValueOnce([[]]);

    await createGardenRepository({ execute }).listReminders('3', { includeInactive: false });

    expect(execute.mock.calls[0][0]).toContain('cr.start_date');
    expect(execute.mock.calls[0][0]).toContain('cr.reminder_time');
    expect(execute.mock.calls[0][0]).toContain('cr.duration_days');
    expect(execute.mock.calls[0][0]).toContain('cr.remaining_days');
    expect(execute.mock.calls[0][0]).toContain("cr.status = 'active'");
    expect(execute.mock.calls[0][0]).toContain('WHERE gp.user_id = ?');
    expect(execute.mock.calls[0][1]).toEqual(['3']);
  });

  it('reschedules from the previous due time instead of the completion time', async () => {
    const dueAt = new Date('2026-11-28T08:49:00.000Z');
    const completedAt = new Date('2026-11-29T14:15:00.000Z');
    const connection = {
      beginTransaction: vi.fn(),
      execute: vi
        .fn()
        .mockResolvedValueOnce([
          [{ id: 8, next_due_at: dueAt, is_active: true, remaining_days: 7 }],
        ])
        .mockResolvedValueOnce([{}]),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
    };

    await createGardenRepository({
      getConnection: vi.fn().mockResolvedValue(connection),
    }).completeReminder({
      userId: '3',
      reminderId: '8',
      expectedDueAt: dueAt,
      completedAt,
    });

    expect(connection.execute.mock.calls[1][1][1].toISOString()).toBe('2026-11-30T08:49:00.000Z');
    expect(connection.commit).toHaveBeenCalledOnce();
  });

  it('finishes a daily reminder after its final remaining day', async () => {
    const dueAt = new Date('2026-11-28T08:49:00.000Z');
    const completedAt = new Date('2026-11-28T09:00:00.000Z');
    const connection = {
      beginTransaction: vi.fn(),
      execute: vi
        .fn()
        .mockResolvedValueOnce([
          [{ id: 8, next_due_at: dueAt, is_active: true, remaining_days: 1 }],
        ])
        .mockResolvedValueOnce([{}]),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
    };

    const result = await createGardenRepository({
      getConnection: vi.fn().mockResolvedValue(connection),
    }).completeReminder({
      userId: '3',
      reminderId: '8',
      expectedDueAt: dueAt,
      completedAt,
    });

    expect(result).toMatchObject({ remainingDays: 0, isActive: false, nextDueAt: null });
    expect(connection.execute.mock.calls[1][0]).toContain('is_active = FALSE');
  });

  it('serializes delivered purchase identifiers for the garden dropdown', async () => {
    const repository = {
      listEligiblePurchases: vi.fn().mockResolvedValue([
        {
          source_order_item_id: 19,
          plant_id: 4,
          plant_name: 'Peace Lily',
          quantity: 1,
        },
      ]),
    };

    await expect(createGardenService(repository).eligiblePurchases('3')).resolves.toEqual([
      {
        source_order_item_id: '19',
        plant_id: '4',
        plant_name: 'Peace Lily',
        quantity: 1,
      },
    ]);
  });

  it('queries only unclaimed delivered items owned by the customer', async () => {
    const execute = vi.fn().mockResolvedValue([[]]);

    await createGardenRepository({ execute }).listEligiblePurchases('3');

    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining("o.user_id = ? AND oi.status = 'delivered' AND gp.id IS NULL"),
      ['3'],
    );
  });

  it('rejects order items not delivered to the current customer', async () => {
    const repository = {
      createGardenPlant: vi.fn().mockResolvedValue({ error: 'ineligible_purchase' }),
    };

    await expect(
      createGardenService(repository).addGardenPlant('3', { sourceOrderItemId: '19' }),
    ).rejects.toMatchObject({ code: 'INELIGIBLE_GARDEN_PURCHASE', status: 403 });
  });

  it('returns a conflict for stale reminder completion attempts', async () => {
    const repository = {
      completeReminder: vi.fn().mockResolvedValue({
        error: 'stale',
        nextDueAt: new Date('2026-12-10T00:00:00.000Z'),
      }),
    };
    const service = createGardenService(repository, () => new Date('2026-12-01T00:00:00.000Z'));

    await expect(
      service.completeReminder('3', '8', new Date('2026-12-03T00:00:00.000Z')),
    ).rejects.toMatchObject({ code: 'REMINDER_ALREADY_UPDATED', status: 409 });
  });

  it('resumes a paused reminder at the next Pakistan-time occurrence', async () => {
    const repository = {
      findReminder: vi.fn().mockResolvedValue({
        status: 'paused',
        reminder_time: '14:24:00',
        remaining_days: 6,
      }),
      updateReminder: vi.fn().mockResolvedValue(true),
    };
    const service = createGardenService(repository, () => new Date('2026-11-28T10:00:00Z'));

    await service.updateReminder('3', '8', { isActive: true });

    expect(repository.updateReminder).toHaveBeenCalledWith(
      '3',
      '8',
      expect.objectContaining({
        status: 'active',
        nextDueAt: new Date('2026-11-29T09:24:00.000Z'),
      }),
    );
  });
});
