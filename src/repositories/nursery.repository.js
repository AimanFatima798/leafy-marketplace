import { isAdminSuspended } from '../lib/product-status.js';

export function createNurseryRepository(database) {
  async function listPlantImages(plantId, connection = database) {
    const [rows] = await connection.execute(
      `SELECT id, image_url, alt_text, sort_order, storage_provider, storage_key,
              original_filename, content_type, size_bytes, created_at
       FROM plant_images
       WHERE plant_id = ?
       ORDER BY sort_order, id`,
      [plantId],
    );
    return rows;
  }

  async function insertPlantImage(connection, plantId, image, sortOrder) {
    await connection.execute(
      `INSERT INTO plant_images
         (plant_id, image_url, alt_text, sort_order, storage_provider, storage_key,
          original_filename, content_type, size_bytes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        plantId,
        image.url,
        image.altText,
        sortOrder,
        image.storageProvider,
        image.storageKey,
        image.originalFilename,
        image.contentType,
        image.sizeBytes,
      ],
    );
  }

  return {
    async getProfile(nurseryId) {
      const [rows] = await database.execute(
        `SELECT id, name, slug, description, contact_phone, service_area, approval_status,
                rejection_reason, reviewed_at, created_at
         FROM nurseries
         WHERE id = ?
         LIMIT 1`,
        [nurseryId],
      );
      return rows[0] ?? null;
    },

    async updateProfile(nurseryId, updates) {
      const columns = {
        name: 'name',
        description: 'description',
        contactPhone: 'contact_phone',
        serviceArea: 'service_area',
      };
      const entries = Object.entries(updates).filter(([key]) => columns[key]);
      const [result] = await database.execute(
        `UPDATE nurseries SET ${entries.map(([key]) => `${columns[key]} = ?`).join(', ')} WHERE id = ?`,
        [...entries.map(([, value]) => value), nurseryId],
      );
      return result.affectedRows > 0;
    },

    async listPlants(nurseryId, pagination, { status } = {}) {
      const conditions = ['p.nursery_id = ?'];
      const parameters = [nurseryId];
      if (status === 'suspended') {
        conditions.push('p.is_admin_suspended = TRUE');
      } else if (status === 'out_of_stock') {
        conditions.push(
          "p.status = 'active' AND p.is_admin_suspended = FALSE AND p.stock_quantity = 0",
        );
      } else if (status === 'active') {
        conditions.push(
          "p.status = 'active' AND p.is_admin_suspended = FALSE AND p.stock_quantity > 0",
        );
      } else if (status) {
        conditions.push('p.status = ? AND p.is_admin_suspended = FALSE');
        parameters.push(status);
      }
      const where = `WHERE ${conditions.join(' AND ')}`;
      const [rows] = await database.execute(
        `SELECT p.id, p.slug, p.name, p.price, p.currency, p.stock_quantity,
                p.low_stock_threshold, p.delivery_min_days, p.delivery_max_days,
                p.plant_type, p.light_level, p.status, p.is_admin_suspended,
                p.admin_suspended_at,
                p.is_featured, p.created_at, p.updated_at,
                c.id AS category_id, c.name AS category_name,
                (SELECT pi.image_url FROM plant_images pi WHERE pi.plant_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image_url
         FROM plants p
         INNER JOIN categories c ON c.id = p.category_id
         ${where}
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT ? OFFSET ?`,
        [...parameters, pagination.pageSize, pagination.offset],
      );
      const [countRows] = await database.execute(
        `SELECT COUNT(*) AS total FROM plants p ${where}`,
        parameters,
      );
      return { items: rows, total: Number(countRows[0].total) };
    },

    async findOwnedPlant(nurseryId, plantId, connection = database, lock = false) {
      const [rows] = await connection.execute(
        `SELECT id, nursery_id, category_id, slug, name, price, currency, stock_quantity,
                low_stock_threshold, delivery_min_days, delivery_max_days,
                description, plant_type, light_level, soil_info,
                care_info, status, is_admin_suspended, admin_suspended_at,
                is_featured, created_at, updated_at
         FROM plants
         WHERE id = ? AND nursery_id = ?
         LIMIT 1
         ${lock ? 'FOR UPDATE' : ''}`,
        [plantId, nurseryId],
      );
      return rows[0] ?? null;
    },

    async getOwnedPlant(nurseryId, plantId, connection = database) {
      const plant = await this.findOwnedPlant(nurseryId, plantId, connection);
      if (!plant) return null;
      return { ...plant, images: await listPlantImages(plantId, connection) };
    },

    async createPlant(nurseryId, plant) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [categoryRows] = await connection.execute(
          'SELECT id FROM categories WHERE id = ? AND is_active = TRUE LIMIT 1',
          [plant.categoryId],
        );
        if (!categoryRows[0]) {
          await connection.rollback();
          return null;
        }
        const [result] = await connection.execute(
          `INSERT INTO plants
             (nursery_id, category_id, slug, name, price, currency, stock_quantity,
              low_stock_threshold, delivery_min_days, delivery_max_days, description,
              plant_type, light_level, soil_info, care_info, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            nurseryId,
            plant.categoryId,
            plant.slug,
            plant.name,
            plant.price,
            plant.currency,
            plant.stockQuantity,
            plant.lowStockThreshold,
            plant.deliveryMinDays,
            plant.deliveryMaxDays,
            plant.description,
            plant.plantType,
            plant.lightLevel,
            plant.soilInfo,
            plant.careInfo,
            plant.status,
          ],
        );
        for (const [index, image] of plant.images.entries()) {
          await insertPlantImage(connection, result.insertId, image, index);
        }
        const createdPlant = await this.getOwnedPlant(nurseryId, result.insertId, connection);
        await connection.commit();
        return createdPlant;
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async updatePlant(nurseryId, plantId, updates) {
      const columns = {
        categoryId: 'category_id',
        name: 'name',
        price: 'price',
        stockQuantity: 'stock_quantity',
        lowStockThreshold: 'low_stock_threshold',
        deliveryMinDays: 'delivery_min_days',
        deliveryMaxDays: 'delivery_max_days',
        description: 'description',
        plantType: 'plant_type',
        lightLevel: 'light_level',
        soilInfo: 'soil_info',
        careInfo: 'care_info',
        status: 'status',
      };
      const entries = Object.entries(updates).filter(([key]) => columns[key]);
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const existing = await this.findOwnedPlant(nurseryId, plantId, connection, true);
        if (!existing) {
          await connection.rollback();
          return null;
        }
        if (isAdminSuspended(existing) && updates.status !== undefined) {
          await connection.rollback();
          return { adminSuspended: true };
        }
        if (updates.categoryId) {
          const [categoryRows] = await connection.execute(
            'SELECT id FROM categories WHERE id = ? AND is_active = TRUE LIMIT 1',
            [updates.categoryId],
          );
          if (!categoryRows[0]) {
            await connection.rollback();
            return { invalidCategory: true };
          }
        }
        if (entries.length > 0) {
          await connection.execute(
            `UPDATE plants SET ${entries.map(([key]) => `${columns[key]} = ?`).join(', ')}
             WHERE id = ? AND nursery_id = ?`,
            [...entries.map(([, value]) => value), plantId, nurseryId],
          );
        }
        let removedImages = [];
        if (updates.images) {
          const existingImages = await listPlantImages(plantId, connection);
          const existingById = new Map(existingImages.map((image) => [String(image.id), image]));
          const retainedIds = updates.images.filter((image) => image.id).map((image) => image.id);
          if (retainedIds.some((id) => !existingById.has(String(id)))) {
            await connection.rollback();
            return { invalidImages: true };
          }
          const retainedIdSet = new Set(retainedIds.map(String));
          removedImages = existingImages.filter((image) => !retainedIdSet.has(String(image.id)));

          if (retainedIds.length > 0) {
            await connection.execute(
              `DELETE FROM plant_images
               WHERE plant_id = ? AND id NOT IN (${retainedIds.map(() => '?').join(', ')})`,
              [plantId, ...retainedIds],
            );
          } else {
            await connection.execute('DELETE FROM plant_images WHERE plant_id = ?', [plantId]);
          }
          for (const [index, image] of updates.images.entries()) {
            if (image.id) {
              await connection.execute(
                `UPDATE plant_images SET alt_text = ?, sort_order = ?
                 WHERE id = ? AND plant_id = ?`,
                [image.altText, index, image.id, plantId],
              );
            } else {
              await insertPlantImage(connection, plantId, image, index);
            }
          }
        }
        const updatedPlant = await this.getOwnedPlant(nurseryId, plantId, connection);
        await connection.commit();
        return { plant: updatedPlant, removedImages };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },
  };
}
