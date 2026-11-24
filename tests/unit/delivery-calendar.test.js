import { describe, expect, it, vi } from 'vitest';
import { createDeliveryCalendarRepository } from '../../src/repositories/delivery-calendar.repository.js';
import { createAdminService } from '../../src/services/admin.service.js';

describe('delivery holiday calendar', () => {
  it('reads only active holidays for delivery calculations', async () => {
    const execute = vi.fn().mockResolvedValue([[{ id: 1, name: 'Pakistan Day' }]]);
    const repository = createDeliveryCalendarRepository({ execute });

    await expect(repository.listActive()).resolves.toEqual([{ id: 1, name: 'Pakistan Day' }]);
    expect(execute.mock.calls[0][0]).toContain('WHERE is_active = TRUE');
  });

  it('creates one-time holidays with parameterized SQL', async () => {
    const execute = vi.fn().mockResolvedValue([{ insertId: 9 }]);
    const repository = createDeliveryCalendarRepository({ execute });

    await expect(
      repository.create({ name: 'Eid holiday', holidayDate: '2027-03-09', createdBy: '2' }),
    ).resolves.toMatchObject({ id: 9, is_active: true });
    expect(execute.mock.calls[0][1]).toEqual(['Eid holiday', '2027-03-09', null, null, '2']);
  });

  it('returns a safe conflict when an admin adds a duplicate holiday', async () => {
    const deliveryCalendarRepository = {
      create: vi.fn().mockRejectedValue({ code: 'ER_DUP_ENTRY' }),
    };
    const service = createAdminService({}, { deliveryCalendarRepository });

    await expect(
      service.createDeliveryHoliday({ name: 'Pakistan Day', recurringMonth: 3, recurringDay: 23 }),
    ).rejects.toMatchObject({ code: 'DELIVERY_HOLIDAY_EXISTS', status: 409 });
  });

  it('does not claim that a missing holiday was updated', async () => {
    const deliveryCalendarRepository = { setActive: vi.fn().mockResolvedValue(false) };
    const service = createAdminService({}, { deliveryCalendarRepository });

    await expect(service.setDeliveryHolidayActive('99', false)).rejects.toMatchObject({
      code: 'DELIVERY_HOLIDAY_NOT_FOUND',
      status: 404,
    });
  });
});
