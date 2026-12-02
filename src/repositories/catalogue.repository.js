const SORT_SQL = {
  newest: 'p.created_at DESC, p.id DESC',
  price_asc: 'p.price ASC, p.id ASC',
  price_desc: 'p.price DESC, p.id DESC',
  name_asc: 'p.name ASC, p.id ASC',
  name_desc: 'p.name DESC, p.id DESC',
};

const PUBLIC_CATALOGUE_CONDITIONS = [
  "p.status = 'active'",
  'p.is_admin_suspended = FALSE',
  'c.is_active = TRUE',
  "n.approval_status = 'approved'",
];

function buildFilters(filters) {
  const conditions = [...PUBLIC_CATALOGUE_CONDITIONS];
  const parameters = [];

  if (filters.search) {
    conditions.push('MATCH(p.name, p.description) AGAINST (? IN BOOLEAN MODE)');
    const searchTerms = filters.search
      .split(/\s+/)
      .filter(Boolean)
      .map((term) => `+${term.replace(/[^a-zA-Z0-9]/g, '')}*`)
      .filter((term) => term.length > 2)
      .join(' ');
    parameters.push(searchTerms || filters.search);
  }
  if (filters.category) {
    conditions.push('c.slug = ?');
    parameters.push(filters.category);
  }
  if (filters.plantType) {
    conditions.push("(p.plant_type = ? OR p.plant_type = 'both')");
    parameters.push(filters.plantType);
  }
  if (filters.lightLevel) {
    conditions.push('p.light_level = ?');
    parameters.push(filters.lightLevel);
  }
  if (filters.minPrice !== undefined) {
    conditions.push('p.price >= ?');
    parameters.push(filters.minPrice);
  }
  if (filters.maxPrice !== undefined) {
    conditions.push('p.price <= ?');
    parameters.push(filters.maxPrice);
  }
  if (filters.inStock) {
    conditions.push('p.stock_quantity > 0');
  }
  if (filters.serviceArea) {
    conditions.push('n.service_area LIKE ?');
    parameters.push(`%${filters.serviceArea}%`);
  }
  if (filters.featured) {
    conditions.push('p.is_featured = TRUE');
  }
  return { where: conditions.join(' AND '), parameters };
}

export function createCatalogueRepository(database) {
  return {
    async list(filters, pagination) {
      const { where, parameters } = buildFilters(filters);
      const sort = SORT_SQL[filters.sort] ?? SORT_SQL.newest;
      const [rows] = await database.execute(
        `SELECT
           p.id,
           p.slug,
           p.name,
           p.price,
           p.currency,
           p.stock_quantity,
           p.delivery_min_days,
           p.delivery_max_days,
           p.plant_type,
           p.light_level,
           p.description,
           p.is_featured,
           c.name AS category_name,
           c.slug AS category_slug,
           n.name AS nursery_name,
           n.slug AS nursery_slug,
           (SELECT pi.image_url FROM plant_images pi WHERE pi.plant_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image_url,
           (SELECT pi.alt_text FROM plant_images pi WHERE pi.plant_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image_alt
         FROM plants p
         INNER JOIN categories c ON c.id = p.category_id
         INNER JOIN nurseries n ON n.id = p.nursery_id
         WHERE ${where}
         ORDER BY ${sort}
         LIMIT ? OFFSET ?`,
        [...parameters, pagination.pageSize, pagination.offset],
      );
      const [countRows] = await database.execute(
        `SELECT COUNT(*) AS total
         FROM plants p
         INNER JOIN categories c ON c.id = p.category_id
         INNER JOIN nurseries n ON n.id = p.nursery_id
         WHERE ${where}`,
        parameters,
      );
      const [priceRangeRows] = await database.execute(
        `SELECT MIN(p.price) AS minimum_price, MAX(p.price) AS maximum_price, MIN(p.currency) AS currency
         FROM plants p
         INNER JOIN categories c ON c.id = p.category_id
         INNER JOIN nurseries n ON n.id = p.nursery_id
         WHERE ${PUBLIC_CATALOGUE_CONDITIONS.join(' AND ')}`,
      );
      return { items: rows, total: Number(countRows[0].total), priceRange: priceRangeRows[0] };
    },

    async findBySlug(slug) {
      const [rows] = await database.execute(
        `SELECT
           p.id, p.slug, p.name, p.price, p.currency, p.stock_quantity, p.description,
           p.plant_type, p.light_level, p.soil_info, p.care_info,
           p.delivery_min_days, p.delivery_max_days,
           c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
           n.id AS nursery_id, n.name AS nursery_name, n.slug AS nursery_slug,
           n.description AS nursery_description, n.service_area
         FROM plants p
         INNER JOIN categories c ON c.id = p.category_id AND c.is_active = TRUE
         INNER JOIN nurseries n ON n.id = p.nursery_id AND n.approval_status = 'approved'
         WHERE p.slug = ? AND p.status = 'active' AND p.is_admin_suspended = FALSE
         LIMIT 1`,
        [slug],
      );
      const plant = rows[0];
      if (!plant) return null;
      const [images] = await database.execute(
        `SELECT image_url, alt_text, sort_order
         FROM plant_images
         WHERE plant_id = ?
         ORDER BY sort_order, id`,
        [plant.id],
      );
      return { ...plant, images };
    },

    async listCategories() {
      const [rows] = await database.execute(
        `SELECT c.id, c.name, c.slug, c.description, COUNT(p.id) AS plant_count
         FROM categories c
         LEFT JOIN plants p ON p.category_id = c.id
           AND p.status = 'active' AND p.is_admin_suspended = FALSE
         WHERE c.is_active = TRUE
         GROUP BY c.id
         ORDER BY c.name`,
      );
      return rows;
    },
  };
}
