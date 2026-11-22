import 'dotenv/config';
import crypto from 'node:crypto';
import mysql from 'mysql2/promise';
import { getEnvironment } from '../src/config/environment.js';

const environment = getEnvironment();
if (!environment.TEST_DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL is required for the plant-image database verification');
}
if (environment.TEST_DATABASE_URL === environment.DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL must not point to the development database');
}

const database = await mysql.createConnection({
  uri: environment.TEST_DATABASE_URL,
  timezone: 'Z',
  charset: 'utf8mb4',
});

try {
  await database.beginTransaction();
  let [[nursery]] = await database.execute(
    "SELECT id FROM nurseries WHERE approval_status = 'approved' ORDER BY id LIMIT 1",
  );
  let [[category]] = await database.execute(
    'SELECT id FROM categories WHERE is_active = TRUE ORDER BY id LIMIT 1',
  );
  const fixtureKey = crypto.randomUUID();
  if (!category) {
    const [categoryResult] = await database.execute(
      'INSERT INTO categories (name, slug, description) VALUES (?, ?, ?)',
      [`Image verification ${fixtureKey}`, `image-verification-${fixtureKey}`, 'Test fixture'],
    );
    category = { id: categoryResult.insertId };
  }
  if (!nursery) {
    const [userResult] = await database.execute(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ('Image Verification Owner', ?, 'transaction-only-not-a-login-credential', 'nursery_owner')`,
      [`image-verification-${fixtureKey}@example.test`],
    );
    const [nurseryResult] = await database.execute(
      `INSERT INTO nurseries
         (owner_user_id, name, slug, description, contact_phone, service_area, approval_status)
       VALUES (?, 'Image Verification Nursery', ?, ?, '+920000000000', 'Test area', 'approved')`,
      [
        userResult.insertId,
        `image-verification-${fixtureKey}`,
        'A transaction-scoped nursery used only for database verification.',
      ],
    );
    nursery = { id: nurseryResult.insertId };
  }

  const slug = `image-verification-${crypto.randomUUID()}`;
  const [plantResult] = await database.execute(
    `INSERT INTO plants
       (nursery_id, category_id, slug, name, price, currency, stock_quantity,
        low_stock_threshold, description, plant_type, light_level, soil_info, care_info, status)
     VALUES (?, ?, ?, 'Image verification plant', 100, 'PKR', 1, 1, ?, 'indoor', 'low', ?, ?, 'draft')`,
    [
      nursery.id,
      category.id,
      slug,
      'A transaction-scoped listing used to verify plant image persistence.',
      'Well-draining test soil',
      'Water only during this isolated database verification.',
    ],
  );
  const plantId = plantResult.insertId;
  await database.execute(
    `INSERT INTO plant_images
       (plant_id, image_url, storage_provider, storage_key, original_filename,
        content_type, size_bytes, alt_text, sort_order)
     VALUES
       (?, ?, 'vercel_blob', ?, 'main.webp', 'image/webp', 1024, 'Main plant image', 0),
       (?, ?, 'vercel_blob', ?, 'detail.png', 'image/png', 2048, 'Plant detail image', 1)`,
    [
      plantId,
      'https://example.public.blob.vercel-storage.com/main.webp',
      `nurseries/${nursery.id}/plant-images/main.webp`,
      plantId,
      'https://example.public.blob.vercel-storage.com/detail.png',
      `nurseries/${nursery.id}/plant-images/detail.png`,
    ],
  );

  const [[thumbnail]] = await database.execute(
    `SELECT image_url FROM plant_images
     WHERE plant_id = ? ORDER BY sort_order, id LIMIT 1`,
    [plantId],
  );
  if (!thumbnail?.image_url.endsWith('/main.webp')) {
    throw new Error('The first image was not selected as the product thumbnail');
  }

  const [[detailImage]] = await database.execute(
    "SELECT id FROM plant_images WHERE plant_id = ? AND original_filename = 'detail.png'",
    [plantId],
  );
  await database.execute(
    "UPDATE plant_images SET alt_text = 'Updated detail image', sort_order = 0 WHERE id = ? AND plant_id = ?",
    [detailImage.id, plantId],
  );
  await database.execute(
    "DELETE FROM plant_images WHERE plant_id = ? AND original_filename = 'main.webp'",
    [plantId],
  );
  const [[remaining]] = await database.execute(
    'SELECT COUNT(*) AS total, MAX(alt_text) AS alt_text FROM plant_images WHERE plant_id = ?',
    [plantId],
  );
  if (Number(remaining.total) !== 1 || remaining.alt_text !== 'Updated detail image') {
    throw new Error('Image edit/remove persistence verification failed');
  }

  process.stdout.write('Plant image add, thumbnail, edit and remove database checks passed.\n');
} finally {
  await database.rollback();
  await database.end();
}
