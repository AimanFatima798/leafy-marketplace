import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { closeDatabasePool, getDatabasePool } from '../src/config/database.js';
import { getEnvironment } from '../src/config/environment.js';

const seedSchema = z.object({
  ADMIN_EMAIL: z.string().trim().toLowerCase().email(),
  SEED_CUSTOMER_PASSWORD: z.string().min(10).max(128),
  SEED_NURSERY_PASSWORD: z.string().min(10).max(128),
});

const categories = [
  ['Indoor Plants', 'indoor-plants', 'Plants selected for indoor rooms and sheltered spaces.'],
  ['Outdoor Plants', 'outdoor-plants', 'Plants suited to balconies, patios and gardens.'],
  ['Low Light', 'low-light', 'Plants that tolerate lower-light indoor positions.'],
  ['Easy Care', 'easy-care', 'Forgiving plants for newer plant keepers.'],
];

const plants = [
  {
    slug: 'swiss-cheese-monstera-demo',
    name: 'Swiss Cheese Monstera',
    category: 'indoor-plants',
    price: '3499.00',
    stock: 18,
    type: 'indoor',
    light: 'bright_indirect',
    description:
      'A characterful climbing plant with naturally fenestrated leaves, grown in a compact nursery pot for an easy start at home.',
    soil: 'Use an airy, free-draining indoor mix with bark and perlite. Never leave the pot standing in water.',
    care: 'Check the upper soil before watering and adjust for light, warmth and season. Give the plant support as it matures.',
    image: '/images/monstera.webp',
    alt: 'Healthy Swiss cheese monstera in a speckled cream ceramic pot',
    featured: true,
  },
  {
    slug: 'birds-nest-fern-demo',
    name: "Bird's-nest Fern",
    category: 'low-light',
    price: '2199.00',
    stock: 12,
    type: 'indoor',
    light: 'medium',
    description:
      'A lush rosette fern with fresh, gently waved leaves that brings soft texture to desks, shelves and shaded corners.',
    soil: 'Choose a moisture-retentive but draining mix. Keep the crown above the soil and avoid compacted media.',
    care: 'Keep away from harsh afternoon sun. Water the soil rather than the centre rosette and adapt frequency to humidity.',
    image: '/images/fern.webp',
    alt: "Lush bird's-nest fern in a low terracotta planter",
    featured: true,
  },
  {
    slug: 'burgundy-rubber-plant-demo',
    name: 'Burgundy Rubber Plant',
    category: 'easy-care',
    price: '2899.00',
    stock: 7,
    type: 'indoor',
    light: 'bright_indirect',
    description:
      'A compact rubber plant with deep glossy foliage and warm burgundy new growth, suited to bright living spaces.',
    soil: 'Use a chunky, well-draining potting mix and a container with a clear drainage hole.',
    care: 'Let part of the mix dry before watering. Rotate occasionally for even growth and wipe leaves gently when dusty.',
    image: '/images/rubber-plant.webp',
    alt: 'Compact burgundy rubber plant in a sage green ceramic pot',
    featured: true,
  },
];

async function seed() {
  const environment = getEnvironment();
  const seedEnvironment = seedSchema.parse(process.env);
  const database = getDatabasePool(environment);
  const connection = await database.getConnection();
  try {
    await connection.beginTransaction();
    const [adminRows] = await connection.execute(
      "SELECT id FROM users WHERE email = ? AND role = 'admin' LIMIT 1",
      [seedEnvironment.ADMIN_EMAIL],
    );
    if (!adminRows[0]) {
      throw new Error('Provision the admin account before seeding demo data.');
    }

    const customerHash = await bcrypt.hash(seedEnvironment.SEED_CUSTOMER_PASSWORD, 12);
    const nurseryHash = await bcrypt.hash(seedEnvironment.SEED_NURSERY_PASSWORD, 12);
    await connection.execute(
      `INSERT INTO users (name, email, password_hash, role, email_verified_at)
       VALUES ('Ayesha Khan', 'customer@example.com', ?, 'customer', CURRENT_TIMESTAMP(3))
       ON DUPLICATE KEY UPDATE name = VALUES(name)`,
      [customerHash],
    );
    await connection.execute(
      `INSERT INTO users (name, email, password_hash, role, email_verified_at)
       VALUES ('Hassan Ali', 'nursery@example.com', ?, 'nursery_owner', CURRENT_TIMESTAMP(3))
       ON DUPLICATE KEY UPDATE name = VALUES(name)`,
      [nurseryHash],
    );
    const [customerRows] = await connection.execute(
      "SELECT id FROM users WHERE email = 'customer@example.com' LIMIT 1",
    );
    const [ownerRows] = await connection.execute(
      "SELECT id FROM users WHERE email = 'nursery@example.com' LIMIT 1",
    );
    await connection.execute('INSERT IGNORE INTO carts (user_id) VALUES (?)', [customerRows[0].id]);
    await connection.execute(
      `INSERT INTO nurseries
         (owner_user_id, name, slug, description, contact_phone, service_area,
          approval_status, reviewed_by, reviewed_at)
       VALUES (?, 'Verdant Corner Nursery', 'verdant-corner-demo',
         'A small Lahore nursery focused on healthy indoor foliage and practical guidance for real homes.',
         '+92 300 5550101', 'Lahore', 'approved', ?, CURRENT_TIMESTAMP(3))
       ON DUPLICATE KEY UPDATE approval_status = 'approved', reviewed_by = VALUES(reviewed_by),
         reviewed_at = CURRENT_TIMESTAMP(3)`,
      [ownerRows[0].id, adminRows[0].id],
    );
    const [nurseryRows] = await connection.execute(
      "SELECT id FROM nurseries WHERE slug = 'verdant-corner-demo' LIMIT 1",
    );

    for (const category of categories) {
      await connection.execute(
        `INSERT INTO categories (name, slug, description)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description), is_active = TRUE`,
        category,
      );
    }
    const [categoryRows] = await connection.execute('SELECT id, slug FROM categories');
    const categoryIds = new Map(categoryRows.map((category) => [category.slug, category.id]));

    for (const plant of plants) {
      await connection.execute(
        `INSERT INTO plants
           (nursery_id, category_id, slug, name, price, stock_quantity, description,
            plant_type, light_level, soil_info, care_info, status, is_featured)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
         ON DUPLICATE KEY UPDATE category_id = VALUES(category_id), name = VALUES(name),
           price = VALUES(price), stock_quantity = VALUES(stock_quantity), description = VALUES(description),
           plant_type = VALUES(plant_type), light_level = VALUES(light_level),
           soil_info = VALUES(soil_info), care_info = VALUES(care_info), status = 'active',
           is_featured = VALUES(is_featured)`,
        [
          nurseryRows[0].id,
          categoryIds.get(plant.category),
          plant.slug,
          plant.name,
          plant.price,
          plant.stock,
          plant.description,
          plant.type,
          plant.light,
          plant.soil,
          plant.care,
          plant.featured,
        ],
      );
      const [plantRows] = await connection.execute('SELECT id FROM plants WHERE slug = ? LIMIT 1', [
        plant.slug,
      ]);
      await connection.execute('DELETE FROM plant_images WHERE plant_id = ?', [plantRows[0].id]);
      await connection.execute(
        `INSERT INTO plant_images (plant_id, image_url, alt_text, sort_order)
         VALUES (?, ?, ?, 0)`,
        [plantRows[0].id, plant.image, plant.alt],
      );
    }
    await connection.commit();
    process.stdout.write('Seeded Leafy demo accounts, categories, nursery and plants.\n');
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
    await closeDatabasePool();
  }
}

seed().catch((error) => {
  process.stderr.write(`Seed failed: ${error.message}\n`);
  process.exitCode = 1;
});
