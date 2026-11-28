UPDATE care_reminders
SET next_due_at = DATE_SUB(next_due_at, INTERVAL (interval_days - 1) DAY)
WHERE is_active = TRUE
  AND last_completed_at IS NOT NULL
  AND interval_days > 1
  AND next_due_at > DATE_ADD(last_completed_at, INTERVAL 1 DAY);

ALTER TABLE care_reminders
  DROP CHECK chk_reminders_interval;

ALTER TABLE care_reminders
  RENAME COLUMN interval_days TO remaining_days;

ALTER TABLE care_reminders
  ADD CONSTRAINT chk_reminders_remaining CHECK (remaining_days BETWEEN 1 AND 3650);
