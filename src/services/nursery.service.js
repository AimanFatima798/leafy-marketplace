import { ApplicationError } from '../lib/application-error.js';
import { paginationMeta } from '../lib/pagination.js';
import { createUniqueSlug } from '../lib/slug.js';

function serializePlant(plant) {
  return {
    ...plant,
    id: String(plant.id),
    nursery_id: plant.nursery_id ? String(plant.nursery_id) : undefined,
    category_id: plant.category_id ? String(plant.category_id) : undefined,
    price: String(plant.price),
    stock_quantity: Number(plant.stock_quantity),
    low_stock_threshold: Number(plant.low_stock_threshold),
  };
}

export function createNurseryService(repository) {
  return {
    async profile(nurseryId) {
      const profile = await repository.getProfile(nurseryId);
      if (!profile) {
        throw new ApplicationError({
          code: 'NURSERY_NOT_FOUND',
          message: 'Nursery profile not found.',
          status: 404,
        });
      }
      return { ...profile, id: String(profile.id) };
    },
    async updateProfile(nurseryId, updates) {
      if (!(await repository.updateProfile(nurseryId, updates))) {
        throw new ApplicationError({
          code: 'NURSERY_NOT_FOUND',
          message: 'Nursery profile not found.',
          status: 404,
        });
      }
      return this.profile(nurseryId);
    },
    async listPlants(nurseryId, pagination) {
      const result = await repository.listPlants(nurseryId, pagination);
      return {
        items: result.items.map(serializePlant),
        meta: paginationMeta({ ...pagination, total: result.total }),
      };
    },
    async createPlant(nurseryId, input) {
      const plant = await repository.createPlant(nurseryId, {
        ...input,
        slug: createUniqueSlug(input.name),
      });
      if (!plant) {
        throw new ApplicationError({
          code: 'INVALID_CATEGORY',
          message: 'Select an active plant category.',
          status: 422,
        });
      }
      return serializePlant(plant);
    },
    async updatePlant(nurseryId, plantId, updates) {
      const plant = await repository.updatePlant(nurseryId, plantId, updates);
      if (!plant) {
        throw new ApplicationError({
          code: 'PLANT_NOT_FOUND',
          message: 'Plant not found or it belongs to another nursery.',
          status: 404,
        });
      }
      if (plant.invalidCategory) {
        throw new ApplicationError({
          code: 'INVALID_CATEGORY',
          message: 'Select an active plant category.',
          status: 422,
        });
      }
      return serializePlant(plant);
    },
  };
}
