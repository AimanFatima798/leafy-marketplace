import { describe, expect, it, vi } from 'vitest';
import { nextReminderDate } from '../../src/lib/reminders.js';
import { createGardenService } from '../../src/services/garden.service.js';

describe('reminder recurrence', () => {
  it('uses UTC calendar days across month and leap-year boundaries', () => {
    expect(nextReminderDate(new Date('2028-02-28T10:30:00.000Z'), 2).toISOString()).toBe(
      '2028-03-01T10:30:00.000Z',
    );
  });

  it('rejects unsafe recurrence intervals', () => {
    expect(() => nextReminderDate(new Date(), 0)).toThrow('between 1 and 3650');
    expect(() => nextReminderDate('invalid', 7)).toThrow('Invalid completion date');
  });
});

describe('garden service', () => {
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
});
