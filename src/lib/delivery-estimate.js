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

function holidayCalendar(holidays) {
  const dated = new Set();
  const recurring = new Set();
  for (const holiday of holidays ?? []) {
    if (typeof holiday === 'string') dated.add(holiday.slice(0, 10));
    else if (holiday?.holiday_date) dated.add(storedDateOnly(holiday.holiday_date));
    else if (holiday?.recurring_month && holiday?.recurring_day) {
      recurring.add(`${Number(holiday.recurring_month)}-${Number(holiday.recurring_day)}`);
    }
  }
  return { dated, recurring };
}

function isNonDeliveryDay(date, calendar) {
  return (
    date.getUTCDay() === 0 ||
    calendar.dated.has(toDateOnly(date)) ||
    calendar.recurring.has(`${date.getUTCMonth() + 1}-${date.getUTCDate()}`)
  );
}

function addWorkingDays(date, workingDays, holidays) {
  const result = new Date(date);
  const calendar = holidayCalendar(holidays);
  let remaining = workingDays;
  while (remaining > 0) {
    result.setUTCDate(result.getUTCDate() + 1);
    if (!isNonDeliveryDay(result, calendar)) remaining -= 1;
  }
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
  holidays = [],
} = {}) {
  const normalized = normalizeDeliveryDays(minDays, maxDays);
  const currentDate = dateInTimeZone(now, timeZone);
  return {
    ...normalized,
    startDate: toDateOnly(addWorkingDays(currentDate, normalized.minDays, holidays)),
    endDate: toDateOnly(addWorkingDays(currentDate, normalized.maxDays, holidays)),
    workingDays: true,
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
    workingDays: order.delivery_estimate_basis === 'working_days',
  };
}
