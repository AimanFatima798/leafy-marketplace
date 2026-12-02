import 'dotenv/config';
import { closeDatabasePool, getDatabasePool } from '../src/config/database.js';
import { getEnvironment } from '../src/config/environment.js';

const DEMO_NURSERY_SLUG = 'verdant-corner-demo';
const EXPECTED_SAMPLE_NAMES = [
  'Snake Plant',
  'Golden Pothos',
  'Aloe Vera',
  'Peace Lily',
  'ZZ Plant',
  'Areca Palm',
  'Hibiscus',
  'Marigold',
  'Basil Seeds',
];

const database = getDatabasePool(getEnvironment());

try {
  const [rows] = await database.execute(
    `SELECT p.name, c.name AS category_name, p.price, p.stock_quantity, pi.image_url
     FROM plants p
     INNER JOIN nurseries n ON n.id = p.nursery_id
     INNER JOIN categories c ON c.id = p.category_id
     LEFT JOIN plant_images pi ON pi.plant_id = p.id AND pi.sort_order = 0
     WHERE n.slug = ? AND p.status = 'active' AND p.is_admin_suspended = FALSE
     ORDER BY p.name`,
    [DEMO_NURSERY_SLUG],
  );
  const names = new Set(rows.map((row) => row.name));
  const missing = EXPECTED_SAMPLE_NAMES.filter((name) => !names.has(name));
  if (rows.length !== 12 || missing.length || rows.some((row) => !row.image_url)) {
    throw new Error(
      `Expected 12 active demo plants with images. Found ${rows.length}; missing: ${missing.join(', ') || 'none'}.`,
    );
  }
  process.stdout.write(`${JSON.stringify({ plantCount: rows.length, plants: rows })}\n`);
} finally {
  await closeDatabasePool();
}
