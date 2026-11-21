export function nextReminderDate(completedAt, intervalDays) {
  const completed = new Date(completedAt);
  if (Number.isNaN(completed.getTime())) throw new TypeError('Invalid completion date');
  if (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 3650) {
    throw new TypeError('Interval must be between 1 and 3650 days');
  }
  const next = new Date(completed);
  next.setUTCDate(next.getUTCDate() + intervalDays);
  return next;
}
