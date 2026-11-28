ALTER TABLE care_reminders
  ADD COLUMN start_date DATE NULL AFTER title,
  ADD COLUMN reminder_time TIME NULL AFTER start_date,
  ADD COLUMN timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Karachi' AFTER reminder_time,
  ADD COLUMN duration_days SMALLINT UNSIGNED NULL AFTER timezone,
  ADD COLUMN remaining_days SMALLINT UNSIGNED NULL AFTER duration_days,
  ADD COLUMN status ENUM('active', 'paused', 'completed', 'cancelled') NOT NULL DEFAULT 'active' AFTER remaining_days,
  ADD COLUMN last_notified_at TIMESTAMP(3) NULL AFTER last_completed_at,
  ADD KEY idx_reminders_dispatch (status, next_due_at);

UPDATE care_reminders
SET start_date = DATE(CONVERT_TZ(next_due_at, '+00:00', '+05:00')),
    reminder_time = TIME(CONVERT_TZ(next_due_at, '+00:00', '+05:00')),
    duration_days = interval_days,
    remaining_days = interval_days,
    status = IF(is_active = TRUE, 'active', 'paused')
WHERE duration_days IS NULL;

ALTER TABLE care_reminders
  MODIFY start_date DATE NOT NULL,
  MODIFY reminder_time TIME NOT NULL,
  MODIFY duration_days SMALLINT UNSIGNED NOT NULL,
  MODIFY remaining_days SMALLINT UNSIGNED NOT NULL,
  ADD CONSTRAINT chk_reminders_duration CHECK (duration_days BETWEEN 1 AND 3650),
  ADD CONSTRAINT chk_reminders_remaining CHECK (remaining_days BETWEEN 0 AND duration_days);

CREATE TABLE push_subscriptions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  endpoint_hash CHAR(64) NOT NULL,
  encrypted_subscription TEXT NOT NULL,
  user_agent VARCHAR(500) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  failure_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  last_success_at TIMESTAMP(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_push_endpoint (endpoint_hash),
  KEY idx_push_user_active (user_id, is_active),
  CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE reminder_push_deliveries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  reminder_id BIGINT UNSIGNED NOT NULL,
  subscription_id BIGINT UNSIGNED NOT NULL,
  scheduled_for TIMESTAMP(3) NOT NULL,
  status ENUM('pending', 'sending', 'sent', 'failed', 'skipped') NOT NULL DEFAULT 'pending',
  attempt_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  claimed_at TIMESTAMP(3) NULL,
  delivered_at TIMESTAMP(3) NULL,
  last_error VARCHAR(500) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_reminder_push_occurrence (reminder_id, subscription_id, scheduled_for),
  KEY idx_push_delivery_dispatch (status, next_attempt_at),
  CONSTRAINT fk_push_delivery_reminder FOREIGN KEY (reminder_id) REFERENCES care_reminders (id) ON DELETE CASCADE,
  CONSTRAINT fk_push_delivery_subscription FOREIGN KEY (subscription_id) REFERENCES push_subscriptions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
