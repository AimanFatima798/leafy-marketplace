ALTER TABLE plants
  ADD COLUMN is_admin_suspended BOOLEAN NOT NULL DEFAULT FALSE AFTER status,
  ADD COLUMN admin_suspended_at TIMESTAMP(3) NULL AFTER is_admin_suspended,
  ADD COLUMN admin_suspended_by BIGINT UNSIGNED NULL AFTER admin_suspended_at,
  ADD KEY idx_plants_moderation (status, is_admin_suspended, created_at),
  ADD CONSTRAINT fk_plants_admin_suspender
    FOREIGN KEY (admin_suspended_by) REFERENCES users (id) ON DELETE SET NULL;

UPDATE plants
SET is_admin_suspended = TRUE,
    admin_suspended_at = COALESCE(updated_at, CURRENT_TIMESTAMP(3))
WHERE status = 'suspended';
