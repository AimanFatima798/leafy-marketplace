import { ApplicationError } from '../lib/application-error.js';
import { calculateDeliveryEstimate } from '../lib/delivery-estimate.js';
import { paginationMeta } from '../lib/pagination.js';

function serializePlant(plant) {
  return {
    ...plant,
    id: String(plant.id),
    price: String(plant.price),
    stock_quantity: Number(plant.stock_quantity),
    delivery_min_days: Number(plant.delivery_min_days),
    delivery_max_days: Number(plant.delivery_max_days),
    ...(plant.category_id ? { category_id: String(plant.category_id) } : {}),
    ...(plant.nursery_id ? { nursery_id: String(plant.nursery_id) } : {}),
    ...(plant.plant_count !== undefined ? { plant_count: Number(plant.plant_count) } : {}),
  };
}

export function createCatalogueService(repository, { deliveryCalendarRepository } = {}) {
  return {
    async list(filters, pagination) {
      const result = await repository.list(filters, pagination);
      const priceRange =
        result.priceRange?.minimum_price === null || !result.priceRange
          ? null
          : {
              min: String(result.priceRange.minimum_price),
              max: String(result.priceRange.maximum_price),
              currency: result.priceRange.currency ?? 'PKR',
            };
      return {
        items: result.items.map(serializePlant),
        meta: { ...paginationMeta({ ...pagination, total: result.total }), priceRange },
      };
    },
    async detail(slug) {
      const plant = await repository.findBySlug(slug);
      if (!plant) {
        throw new ApplicationError({
          code: 'PLANT_NOT_FOUND',
          message: 'This plant is unavailable or no longer listed.',
          status: 404,
        });
      }
      const serialized = serializePlant(plant);
      const holidays = (await deliveryCalendarRepository?.listActive()) ?? [];
      return {
        ...serialized,
        delivery_estimate: calculateDeliveryEstimate({
          minDays: serialized.delivery_min_days,
          maxDays: serialized.delivery_max_days,
          holidays,
        }),
      };
    },
    async categories() {
      const categories = await repository.listCategories();
      return categories.map((category) => ({
        ...category,
        id: String(category.id),
        plant_count: Number(category.plant_count),
      }));
    },
  };
}
