ALTER TABLE plant_images
  ADD COLUMN storage_provider ENUM('static', 'external', 'vercel_blob') NOT NULL DEFAULT 'external' AFTER image_url,
  ADD COLUMN storage_key VARCHAR(1024) NULL AFTER storage_provider,
  ADD COLUMN original_filename VARCHAR(255) NULL AFTER storage_key,
  ADD COLUMN content_type VARCHAR(100) NULL AFTER original_filename,
  ADD COLUMN size_bytes INT UNSIGNED NULL AFTER content_type;

UPDATE plant_images
SET storage_provider = 'static'
WHERE image_url LIKE '/images/%';
