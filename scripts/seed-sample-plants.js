import 'dotenv/config';
import { closeDatabasePool, getDatabasePool } from '../src/config/database.js';
import { getEnvironment } from '../src/config/environment.js';

const DEMO_NURSERY_SLUG = 'verdant-corner-demo';

const categories = [
  ['Easy Care', 'easy-care', 'Forgiving plants for newer plant keepers.'],
  ['Indoor Plants', 'indoor-plants', 'Plants selected for indoor rooms and sheltered spaces.'],
  ['Low Light', 'low-light', 'Plants that tolerate lower-light indoor positions.'],
  ['Outdoor Plants', 'outdoor-plants', 'Plants suited to balconies, patios and gardens.'],
  ['Seeds', 'seeds', 'Seeds and starter packs for kitchen gardens and outdoor spaces.'],
];

const samplePlants = [
  {
    slug: 'snake-plant-demo',
    name: 'Snake Plant',
    category: 'indoor-plants',
    price: '1499.00',
    stock: 15,
    type: 'indoor',
    light: 'low',
    description:
      'An upright, architectural houseplant with patterned leaves for low-maintenance indoor greenery.',
    soil: 'Use a gritty, free-draining cactus or indoor mix in a pot with drainage.',
    care: 'Let the mix dry out well between waterings. Keep leaves clean and avoid overwatering.',
    image: '/images/snake-plant.png',
    alt: 'Snake plant with upright patterned leaves in a terracotta pot',
  },
  {
    slug: 'golden-pothos-demo',
    name: 'Golden Pothos',
    category: 'easy-care',
    price: '899.00',
    stock: 20,
    type: 'indoor',
    light: 'medium',
    description:
      'A cheerful trailing pothos with marbled green-and-gold foliage for shelves and hanging planters.',
    soil: 'Use an airy all-purpose potting mix that drains freely after watering.',
    care: 'Water when the upper soil feels dry. Trim longer vines to encourage fuller growth.',
    image: '/images/golden-pothos.png',
    alt: 'Golden pothos with variegated leaves in a cream ceramic pot',
  },
  {
    slug: 'aloe-vera-demo',
    name: 'Aloe Vera',
    category: 'easy-care',
    price: '699.00',
    stock: 25,
    type: 'indoor',
    light: 'direct',
    description:
      'A compact succulent with sculptural leaves that suits bright windowsills and simple routines.',
    soil: 'Choose a sandy succulent mix and a container with a reliable drainage hole.',
    care: 'Give bright light and water deeply only after the soil has dried completely.',
    image: '/images/aloe-vera.png',
    alt: 'Aloe vera succulent in a small terracotta pot',
  },
  {
    slug: 'peace-lily-demo',
    name: 'Peace Lily',
    category: 'low-light',
    price: '1799.00',
    stock: 12,
    type: 'indoor',
    light: 'low',
    description: 'A polished leafy plant with graceful white blooms for calm, lower-light rooms.',
    soil: 'Use a moisture-retentive but free-draining indoor mix and avoid compacted soil.',
    care: 'Keep soil lightly moist, water when the top layer begins to dry, and avoid harsh sun.',
    image: '/images/peace-lily.png',
    alt: 'Peace lily with a white bloom in a cream ceramic pot',
  },
  {
    slug: 'zz-plant-demo',
    name: 'ZZ Plant',
    category: 'low-light',
    price: '2299.00',
    stock: 10,
    type: 'indoor',
    light: 'low',
    description:
      'A resilient indoor plant with glossy upright leaflets and a tidy, architectural silhouette.',
    soil: 'Use a light, well-draining potting mix and a pot that does not hold excess water.',
    care: 'Allow soil to dry between waterings. It tolerates lower light and prefers a simple routine.',
    image: '/images/zz-plant.png',
    alt: 'ZZ plant with glossy green leaves in a sage ceramic pot',
  },
  {
    slug: 'areca-palm-demo',
    name: 'Areca Palm',
    category: 'indoor-plants',
    price: '2499.00',
    stock: 8,
    type: 'indoor',
    light: 'bright_indirect',
    description: 'A feathery palm that adds height and soft movement to bright indoor corners.',
    soil: 'Use a rich but draining houseplant mix and leave room for the root ball to grow.',
    care: 'Keep the mix evenly moist but never soggy. Rotate the pot for balanced growth.',
    image: '/images/areca-palm.png',
    alt: 'Areca palm with feathery fronds in a terracotta pot',
  },
  {
    slug: 'hibiscus-demo',
    name: 'Hibiscus',
    category: 'outdoor-plants',
    price: '1199.00',
    stock: 15,
    type: 'outdoor',
    light: 'direct',
    description:
      'A flowering patio shrub with bold blooms, suited to sunny balconies and garden containers.',
    soil: 'Use fertile, well-draining soil enriched with compost for steady flowering.',
    care: 'Give several hours of sun, water when the surface dries, and remove spent blooms.',
    image: '/images/hibiscus.png',
    alt: 'Red flowering hibiscus in a terracotta pot',
  },
  {
    slug: 'marigold-demo',
    name: 'Marigold',
    category: 'outdoor-plants',
    price: '499.00',
    stock: 30,
    type: 'outdoor',
    light: 'direct',
    description:
      'A bright flowering marigold for sunny borders, balconies, and cheerful container displays.',
    soil: 'Use a loose, well-draining potting mix and avoid leaving roots in standing water.',
    care: 'Place in full sun, deadhead faded flowers, and water when the soil surface dries.',
    image: '/images/marigold.png',
    alt: 'Orange and yellow marigolds in a terracotta pot',
  },
  {
    slug: 'basil-seeds-demo',
    name: 'Basil Seeds',
    category: 'seeds',
    price: '299.00',
    stock: 40,
    type: 'outdoor',
    light: 'direct',
    description:
      'A starter packet for fragrant kitchen-garden basil with a simple guide for fresh sowing.',
    soil: 'Sow into a fine, moist seed-starting mix and keep the surface evenly damp until germination.',
    care: 'Give warmth and bright light, then pinch young plants once established for bushier growth.',
    image: '/images/basil-seeds.png',
    alt: 'Basil seedlings beside an unlabelled seed packet',
  },
];

async function seedSamplePlants() {
  const database = getDatabasePool(getEnvironment());
  const connection = await database.getConnection();
  try {
    await connection.beginTransaction();
    const [nurseryRows] = await connection.execute(
      'SELECT id FROM nurseries WHERE slug = ? LIMIT 1 FOR UPDATE',
      [DEMO_NURSERY_SLUG],
    );
    const nursery = nurseryRows[0];
    if (!nursery) {
      throw new Error(
        'The Verdant Corner demo nursery was not found. Run npm.cmd run db:seed first.',
      );
    }

    for (const category of categories) {
      await connection.execute(
        `INSERT INTO categories (name, slug, description, is_active)
         VALUES (?, ?, ?, TRUE)
         ON DUPLICATE KEY UPDATE slug = slug`,
        category,
      );
    }
    const [categoryRows] = await connection.execute('SELECT id, name FROM categories');
    const categoryIds = new Map(
      categoryRows.map((category) => [String(category.name).trim().toLowerCase(), category.id]),
    );
    const categoryNames = new Map(
      categories.map(([name, slug]) => [slug, name.trim().toLowerCase()]),
    );

    for (const plant of samplePlants) {
      const categoryId = categoryIds.get(categoryNames.get(plant.category));
      if (categoryId === undefined) {
        throw new Error(`Required category ${plant.category} was not found after seeding.`);
      }
      await connection.execute(
        `INSERT INTO plants
           (nursery_id, category_id, slug, name, price, stock_quantity, description,
            plant_type, light_level, soil_info, care_info, status, is_featured)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', FALSE)
         ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
        [
          nursery.id,
          categoryId,
          plant.slug,
          plant.name,
          plant.price,
          plant.stock,
          plant.description,
          plant.type,
          plant.light,
          plant.soil,
          plant.care,
        ],
      );
      const [plantRows] = await connection.execute('SELECT id FROM plants WHERE slug = ? LIMIT 1', [
        plant.slug,
      ]);
      const plantId = plantRows[0].id;
      const [imageRows] = await connection.execute(
        'SELECT id FROM plant_images WHERE plant_id = ? ORDER BY sort_order, id LIMIT 1',
        [plantId],
      );
      if (!imageRows[0]) {
        await connection.execute(
          `INSERT INTO plant_images (plant_id, image_url, alt_text, sort_order)
           VALUES (?, ?, ?, 0)`,
          [plantId, plant.image, plant.alt],
        );
      }
    }

    await connection.commit();
    process.stdout.write(
      `Verified ${samplePlants.length} sample plants for ${DEMO_NURSERY_SLUG}.\n`,
    );
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
    await closeDatabasePool();
  }
}

seedSamplePlants().catch((error) => {
  process.stderr.write(`Sample plant seed failed: ${error.message}\n`);
  process.exitCode = 1;
});
