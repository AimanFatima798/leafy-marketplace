import { describe, expect, it } from 'vitest';
import {
  calculateDeliveryEstimate,
  calculateOrderDeliveryEstimate,
  deliveryEstimateFromSnapshot,
  normalizeDeliveryDays,
} from '../../src/lib/delivery-estimate.js';
import { formatDeliveryDateRange } from '../../public/js/ui.js';

describe('delivery estimates', () => {
  it('calculates the default Pakistan delivery window from the current calendar date', () => {
    expect(calculateDeliveryEstimate({ now: new Date('2026-11-24T12:00:00.000Z') })).toEqual({
      minDays: 3,
      maxDays: 5,
      startDate: '2026-11-27',
      endDate: '2026-11-30',
      workingDays: true,
    });
  });

  it.each([
    ['2026-01-29T12:00:00.000Z', '2026-02-02', '2026-02-04'],
    ['2028-02-27T12:00:00.000Z', '2028-03-01', '2028-03-03'],
    ['2026-12-29T12:00:00.000Z', '2027-01-01', '2027-01-04'],
  ])('crosses month and year boundaries safely from %s', (now, startDate, endDate) => {
    expect(calculateDeliveryEstimate({ now: new Date(now) })).toMatchObject({ startDate, endDate });
  });

  it('uses the Pakistan calendar date around the UTC day boundary', () => {
    expect(calculateDeliveryEstimate({ now: new Date('2026-12-31T20:30:00.000Z') })).toMatchObject({
      startDate: '2027-01-05',
      endDate: '2027-01-07',
    });
  });

  it('uses safe defaults for missing or invalid persisted settings', () => {
    expect(normalizeDeliveryDays(undefined, undefined)).toEqual({ minDays: 3, maxDays: 5 });
    expect(normalizeDeliveryDays(9, 4)).toEqual({ minDays: 3, maxDays: 5 });
    expect(normalizeDeliveryDays(0, 90)).toEqual({ minDays: 3, maxDays: 5 });
  });

  it('uses the slowest product window for a multi-product order', () => {
    expect(
      calculateOrderDeliveryEstimate(
        [
          { delivery_min_days: 2, delivery_max_days: 4 },
          { delivery_min_days: 5, delivery_max_days: 8 },
        ],
        { now: new Date('2026-11-24T12:00:00.000Z') },
      ),
    ).toEqual({
      minDays: 5,
      maxDays: 8,
      startDate: '2026-11-30',
      endDate: '2026-12-03',
      workingDays: true,
    });
  });

  it('skips Sundays and recurring Pakistan public holidays', () => {
    expect(
      calculateDeliveryEstimate({
        minDays: 3,
        maxDays: 5,
        now: new Date('2026-03-20T12:00:00.000Z'),
        holidays: [{ recurring_month: 3, recurring_day: 23 }],
      }),
    ).toEqual({
      minDays: 3,
      maxDays: 5,
      startDate: '2026-03-25',
      endDate: '2026-03-27',
      workingDays: true,
    });
  });

  it('skips one-time dated holidays such as Eid dates configured by an admin', () => {
    expect(
      calculateDeliveryEstimate({
        minDays: 1,
        maxDays: 2,
        now: new Date('2027-03-08T12:00:00.000Z'),
        holidays: [{ holiday_date: '2027-03-09' }],
      }),
    ).toMatchObject({ startDate: '2027-03-10', endDate: '2027-03-11' });
  });

  it('normalizes stored MySQL date snapshots for API responses', () => {
    expect(
      deliveryEstimateFromSnapshot({
        delivery_min_days_snapshot: 3,
        delivery_max_days_snapshot: 5,
        estimated_delivery_start_date: new Date('2026-11-27T00:00:00.000Z'),
        estimated_delivery_end_date: '2026-11-29',
        delivery_estimate_basis: 'working_days',
      }),
    ).toEqual({
      minDays: 3,
      maxDays: 5,
      startDate: '2026-11-27',
      endDate: '2026-11-29',
      workingDays: true,
    });
  });

  it('formats same-month, cross-month, and cross-year ranges clearly', () => {
    expect(formatDeliveryDateRange('2026-11-27', '2026-11-29')).toBe('27–29 November');
    expect(formatDeliveryDateRange('2026-11-29', '2026-12-02')).toBe('29 November–2 December');
    expect(formatDeliveryDateRange('2026-12-30', '2027-01-03')).toBe(
      '30 December 2026–3 January 2027',
    );
  });
});
