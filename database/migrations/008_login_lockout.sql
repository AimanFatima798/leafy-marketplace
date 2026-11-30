ALTER TABLE users
  ADD COLUMN login_failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER email_verified_at,
  ADD COLUMN login_locked_until TIMESTAMP(3) NULL AFTER login_failed_attempts,
  ADD KEY idx_users_login_locked_until (login_locked_until);
