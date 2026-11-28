const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const DEFAULT_REMINDER_TIME_ZONE = 'Asia/Karachi';

function localParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

export function localReminderDateTimeToUtc(
  dateText,
  timeText,
  timeZone = DEFAULT_REMINDER_TIME_ZONE,
) {
  const dateMatch = DATE_PATTERN.exec(dateText);
  const timeMatch = TIME_PATTERN.exec(timeText);
  if (!dateMatch || !timeMatch) throw new Error('Invalid reminder date or time');
  const desired = {
    year: Number(dateMatch[1]),
    month: Number(dateMatch[2]),
    day: Number(dateMatch[3]),
    hour: Number(timeMatch[1]),
    minute: Number(timeMatch[2]),
  };
  const validationDate = new Date(
    Date.UTC(desired.year, desired.month - 1, desired.day, desired.hour, desired.minute),
  );
  if (
    validationDate.getUTCFullYear() !== desired.year ||
    validationDate.getUTCMonth() !== desired.month - 1 ||
    validationDate.getUTCDate() !== desired.day
  ) {
    throw new Error('Invalid reminder date');
  }

  let timestamp = validationDate.getTime();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const actual = localParts(new Date(timestamp), timeZone);
    const actualAsUtc = Date.UTC(
      Number(actual.year),
      Number(actual.month) - 1,
      Number(actual.day),
      Number(actual.hour),
      Number(actual.minute),
    );
    const desiredAsUtc = Date.UTC(
      desired.year,
      desired.month - 1,
      desired.day,
      desired.hour,
      desired.minute,
    );
    const difference = desiredAsUtc - actualAsUtc;
    timestamp += difference;
    if (difference === 0) break;
  }
  return new Date(timestamp);
}

export function addLocalReminderDays(date, days, timeZone = DEFAULT_REMINDER_TIME_ZONE) {
  const parts = localParts(new Date(date), timeZone);
  const shifted = new Date(
    Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + days),
  );
  const dateText = `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
  return localReminderDateTimeToUtc(dateText, `${parts.hour}:${parts.minute}`, timeZone);
}

export function nextLocalReminderOccurrence(
  timeText,
  now = new Date(),
  timeZone = DEFAULT_REMINDER_TIME_ZONE,
) {
  const normalizedTime = String(timeText).slice(0, 5);
  if (!TIME_PATTERN.test(normalizedTime)) throw new Error('Invalid reminder time');
  const parts = localParts(now, timeZone);
  const dateText = `${parts.year}-${parts.month}-${parts.day}`;
  const today = localReminderDateTimeToUtc(dateText, normalizedTime, timeZone);
  return today > now ? today : addLocalReminderDays(today, 1, timeZone);
}

export function reminderScheduleInput(
  { startDate, reminderTime, durationDays },
  clock = () => new Date(),
) {
  const nextDueAt = localReminderDateTimeToUtc(startDate, reminderTime);
  if (nextDueAt.getTime() <= clock().getTime()) {
    throw new Error('The first reminder must be in the future');
  }
  return {
    startDate,
    reminderTime: `${reminderTime}:00`,
    durationDays,
    remainingDays: durationDays,
    timeZone: DEFAULT_REMINDER_TIME_ZONE,
    nextDueAt,
  };
}
