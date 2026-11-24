export const DEFAULT_DELIVERY_MIN_DAYS = 3;
export const DEFAULT_DELIVERY_MAX_DAYS = 5;
export const MAX_DELIVERY_DAYS = 60;
export const DELIVERY_TIME_ZONE = 'Asia/Karachi';

function validDay(value, fallback) {
  const day = Number(value);
  return Number.isInteger(day) && day >= 1 && day <= MAX_DELIVERY_DAYS ? day : fallback;
}

function dateInTimeZone(now, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)));
}

function addDays(date, days) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

function toDateOnly(date) {
  return date.toISOString().slice(0, 10);
}

function storedDateOnly(value) {
  if (!value) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  return toDateOnly(value);
}

export function normalizeDeliveryDays(minDays, maxDays) {
  const minimum = validDay(minDays, DEFAULT_DELIVERY_MIN_DAYS);
  const maximum = validDay(maxDays, DEFAULT_DELIVERY_MAX_DAYS);
  return maximum >= minimum
    ? { minDays: minimum, maxDays: maximum }
    : { minDays: DEFAULT_DELIVERY_MIN_DAYS, maxDays: DEFAULT_DELIVERY_MAX_DAYS };
}

export function calculateDeliveryEstimate({
  minDays,
  maxDays,
  now = new Date(),
  timeZone = DELIVERY_TIME_ZONE,
} = {}) {
  const normalized = normalizeDeliveryDays(minDays, maxDays);
  const currentDate = dateInTimeZone(now, timeZone);
  return {
    ...normalized,
    startDate: toDateOnly(addDays(currentDate, normalized.minDays)),
    endDate: toDateOnly(addDays(currentDate, normalized.maxDays)),
  };
}

export function calculateOrderDeliveryEstimate(items, options = {}) {
  if (!items.length) return null;
  const deliveryDays = items.map((item) =>
    normalizeDeliveryDays(item.delivery_min_days, item.delivery_max_days),
  );
  return calculateDeliveryEstimate({
    minDays: Math.max(...deliveryDays.map(({ minDays }) => minDays)),
    maxDays: Math.max(...deliveryDays.map(({ maxDays }) => maxDays)),
    ...options,
  });
}

export function deliveryEstimateFromSnapshot(order) {
  if (!order.estimated_delivery_start_date || !order.estimated_delivery_end_date) return null;
  return {
    minDays: Number(order.delivery_min_days_snapshot),
    maxDays: Number(order.delivery_max_days_snapshot),
    startDate: storedDateOnly(order.estimated_delivery_start_date),
    endDate: storedDateOnly(order.estimated_delivery_end_date),
  };
}
