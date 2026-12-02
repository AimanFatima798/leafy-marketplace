UPDATE plants
SET status = 'active'
WHERE status = 'suspended'
  AND is_admin_suspended = TRUE;

ALTER TABLE plants
  MODIFY COLUMN status ENUM('draft', 'active', 'inactive', 'archived') NOT NULL DEFAULT 'draft';
