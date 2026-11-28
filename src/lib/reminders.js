export function nextReminderDate(scheduledAt, intervalDays, completedAt = scheduledAt) {
  const scheduled = new Date(scheduledAt);
  const completed = new Date(completedAt);
  if (Number.isNaN(scheduled.getTime())) throw new TypeError('Invalid scheduled date');
  if (Number.isNaN(completed.getTime())) throw new TypeError('Invalid completion date');
  if (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 3650) {
    throw new TypeError('Interval must be between 1 and 3650 days');
  }

  const intervalMilliseconds = intervalDays * 24 * 60 * 60 * 1000;
  const elapsedMilliseconds = completed.getTime() - scheduled.getTime();
  const elapsedIntervals = Math.max(0, Math.floor(elapsedMilliseconds / intervalMilliseconds));
  return new Date(scheduled.getTime() + (elapsedIntervals + 1) * intervalMilliseconds);
}
