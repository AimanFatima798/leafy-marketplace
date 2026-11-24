CREATE TABLE delivery_holidays (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(160) NOT NULL,
  holiday_date DATE NULL,
  recurring_month TINYINT UNSIGNED NULL,
  recurring_day TINYINT UNSIGNED NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_delivery_holidays_date (holiday_date),
  UNIQUE KEY uq_delivery_holidays_recurring (recurring_month, recurring_day),
  KEY idx_delivery_holidays_active_date (is_active, holiday_date),
  CONSTRAINT fk_delivery_holidays_created_by
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_delivery_holiday_schedule
    CHECK (
      (holiday_date IS NOT NULL AND recurring_month IS NULL AND recurring_day IS NULL)
      OR
      (
        holiday_date IS NULL
        AND recurring_month BETWEEN 1 AND 12
        AND recurring_day BETWEEN 1 AND 31
      )
    )
) ENGINE=InnoDB;

INSERT INTO delivery_holidays (name, recurring_month, recurring_day)
VALUES
  ('Kashmir Day', 2, 5),
  ('Pakistan Day', 3, 23),
  ('Labour Day', 5, 1),
  ('Independence Day', 8, 14),
  ('Iqbal Day', 11, 9),
  ('Quaid-e-Azam Day / Christmas', 12, 25);

ALTER TABLE orders
  ADD COLUMN delivery_estimate_basis ENUM('calendar_days', 'working_days')
    NOT NULL DEFAULT 'calendar_days' AFTER estimated_delivery_end_date;
