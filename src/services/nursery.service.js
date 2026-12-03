import { ApplicationError } from '../lib/application-error.js';
import { paginationMeta } from '../lib/pagination.js';
import { createUniqueSlug } from '../lib/slug.js';
import {
  deriveProductStatus,
  isAdminSuspended,
  ownerPublicationStatus,
} from '../lib/product-status.js';

function serializePlant(plant) {
  return {
    ...plant,
    id: String(plant.id),
    nursery_id: plant.nursery_id ? String(plant.nursery_id) : undefined,
    category_id: plant.category_id ? String(plant.category_id) : undefined,
    price: String(plant.price),
    stock_quantity: Number(plant.stock_quantity),
    low_stock_threshold: Number(plant.low_stock_threshold),
    delivery_min_days: Number(plant.delivery_min_days),
    delivery_max_days: Number(plant.delivery_max_days),
    publication_status: ownerPublicationStatus(plant),
    is_admin_suspended: isAdminSuspended(plant),
    status: deriveProductStatus(plant),
    ...(plant.images
      ? {
          images: plant.images.map((image) => ({
            ...image,
            id: String(image.id),
            sort_order: Number(image.sort_order),
            size_bytes: image.size_bytes === null ? null : Number(image.size_bytes),
          })),
        }
      : {}),
  };
}

export function createNurseryService(repository, { imageStorage, logger } = {}) {
  async function prepareImages(nurseryId, images, existingImages = []) {
    const existingById = new Map(existingImages.map((image) => [String(image.id), image]));
    const retained = [];
    const uploads = [];
    for (const image of images) {
      if (image.id) {
        if (!existingById.has(String(image.id))) {
          throw new ApplicationError({
            code: 'INVALID_PLANT_IMAGE',
            message: 'One of the selected images does not belong to this plant.',
            status: 422,
          });
        }
        retained.push({ id: String(image.id), altText: image.altText });
      } else {
        uploads.push(image);
      }
    }
    const verified = uploads.length ? await imageStorage.verifyAndFinalize(nurseryId, uploads) : [];
    let verifiedIndex = 0;
    return {
      images: images.map((image) => (image.id ? retained.shift() : verified[verifiedIndex++])),
      uploaded: verified,
    };
  }

  async function removeStoredImages(images) {
    if (!images?.length || !imageStorage) return;
    try {
      await imageStorage.delete(images);
    } catch (error) {
      logger?.error({ err: error }, 'Could not remove obsolete plant images from blob storage');
    }
  }

  function uploadedStorageRecords(prepared) {
    return prepared?.uploaded.map((image) => ({
      storage_provider: image.storageProvider,
      storage_key: image.storageKey,
    }));
  }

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
    async listPlants(nurseryId, pagination, filters = {}) {
      const result = await repository.listPlants(nurseryId, pagination, filters);
      return {
        items: result.items.map(serializePlant),
        meta: paginationMeta({ ...pagination, total: result.total }),
      };
    },
    async plant(nurseryId, plantId) {
      const plant = await repository.getOwnedPlant(nurseryId, plantId);
      if (!plant) {
        throw new ApplicationError({
          code: 'PLANT_NOT_FOUND',
          message: 'Plant not found or it belongs to another nursery.',
          status: 404,
        });
      }
      return serializePlant(plant);
    },
    async createPlant(nurseryId, input) {
      const prepared = await prepareImages(nurseryId, input.images);
      let plant;
      try {
        plant = await repository.createPlant(nurseryId, {
          ...input,
          images: prepared.images,
          slug: createUniqueSlug(input.name),
        });
      } catch (error) {
        await removeStoredImages(uploadedStorageRecords(prepared));
        throw error;
      }
      if (!plant) {
        await removeStoredImages(uploadedStorageRecords(prepared));
        throw new ApplicationError({
          code: 'INVALID_CATEGORY',
          message: 'Select an active plant category.',
          status: 422,
        });
      }
      return serializePlant(plant);
    },
    async updatePlant(nurseryId, plantId, updates) {
      const existing = await repository.getOwnedPlant(nurseryId, plantId);
      if (!existing) {
        throw new ApplicationError({
          code: 'PLANT_NOT_FOUND',
          message: 'Plant not found or it belongs to another nursery.',
          status: 404,
        });
      }
      let prepared;
      if (updates.images) {
        prepared = await prepareImages(nurseryId, updates.images, existing.images);
      }
      let result;
      try {
        result = await repository.updatePlant(nurseryId, plantId, {
          ...updates,
          ...(prepared ? { images: prepared.images } : {}),
        });
      } catch (error) {
        await removeStoredImages(uploadedStorageRecords(prepared));
        throw error;
      }
      if (!result) {
        await removeStoredImages(uploadedStorageRecords(prepared));
        throw new ApplicationError({
          code: 'PLANT_NOT_FOUND',
          message: 'Plant not found or it belongs to another nursery.',
          status: 404,
        });
      }
      if (result.invalidCategory) {
        await removeStoredImages(uploadedStorageRecords(prepared));
        throw new ApplicationError({
          code: 'INVALID_CATEGORY',
          message: 'Select an active plant category.',
          status: 422,
        });
      }
      if (result.invalidImages) {
        await removeStoredImages(uploadedStorageRecords(prepared));
        throw new ApplicationError({
          code: 'INVALID_PLANT_IMAGE',
          message: 'One of the selected images no longer exists.',
          status: 409,
        });
      }
      if (result.adminSuspended) {
        await removeStoredImages(uploadedStorageRecords(prepared));
        throw new ApplicationError({
          code: 'PLANT_ADMIN_SUSPENDED',
          message:
            'This product is suspended by an administrator. Its listing status cannot be changed.',
          status: 409,
        });
      }
      await removeStoredImages(result.removedImages);
      return serializePlant(result.plant);
    },
  };
}
