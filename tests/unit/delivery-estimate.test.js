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
      endDate: '2026-11-29',
    });
  });

  it.each([
    ['2026-01-29T12:00:00.000Z', '2026-02-01', '2026-02-03'],
    ['2028-02-27T12:00:00.000Z', '2028-03-01', '2028-03-03'],
    ['2026-12-29T12:00:00.000Z', '2027-01-01', '2027-01-03'],
  ])('crosses month and year boundaries safely from %s', (now, startDate, endDate) => {
    expect(calculateDeliveryEstimate({ now: new Date(now) })).toMatchObject({ startDate, endDate });
  });

  it('uses the Pakistan calendar date around the UTC day boundary', () => {
    expect(calculateDeliveryEstimate({ now: new Date('2026-12-31T20:30:00.000Z') })).toMatchObject({
      startDate: '2027-01-04',
      endDate: '2027-01-06',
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
    ).toEqual({ minDays: 5, maxDays: 8, startDate: '2026-11-29', endDate: '2026-12-02' });
  });

  it('normalizes stored MySQL date snapshots for API responses', () => {
    expect(
      deliveryEstimateFromSnapshot({
        delivery_min_days_snapshot: 3,
        delivery_max_days_snapshot: 5,
        estimated_delivery_start_date: new Date('2026-11-27T00:00:00.000Z'),
        estimated_delivery_end_date: '2026-11-29',
      }),
    ).toEqual({ minDays: 3, maxDays: 5, startDate: '2026-11-27', endDate: '2026-11-29' });
  });

  it('formats same-month, cross-month, and cross-year ranges clearly', () => {
    expect(formatDeliveryDateRange('2026-11-27', '2026-11-29')).toBe('27–29 November');
    expect(formatDeliveryDateRange('2026-11-29', '2026-12-02')).toBe('29 November–2 December');
    expect(formatDeliveryDateRange('2026-12-30', '2027-01-03')).toBe(
      '30 December 2026–3 January 2027',
    );
  });
});
