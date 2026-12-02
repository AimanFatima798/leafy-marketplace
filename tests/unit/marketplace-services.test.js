import { describe, expect, it, vi } from 'vitest';
import { createAdminService } from '../../src/services/admin.service.js';
import { createCatalogueService } from '../../src/services/catalogue.service.js';
import { createNurseryService } from '../../src/services/nursery.service.js';

describe('marketplace services', () => {
  it('returns published catalogue price bounds with list metadata', async () => {
    const repository = {
      list: vi.fn().mockResolvedValue({
        items: [],
        total: 0,
        priceRange: { minimum_price: '1200.00', maximum_price: '4500.00', currency: 'PKR' },
      }),
    };

    const result = await createCatalogueService(repository).list(
      {},
      { page: 1, pageSize: 12, offset: 0 },
    );

    expect(result.meta.priceRange).toEqual({ min: '1200.00', max: '4500.00', currency: 'PKR' });
  });

  it('returns a safe not-found error for unavailable public plants', async () => {
    const service = createCatalogueService({ findBySlug: vi.fn().mockResolvedValue(null) });

    await expect(service.detail('missing-plant')).rejects.toMatchObject({
      code: 'PLANT_NOT_FOUND',
      status: 404,
    });
  });

  it('does not reveal whether a missing plant belongs to another nursery', async () => {
    const service = createNurseryService({ getOwnedPlant: vi.fn().mockResolvedValue(null) });

    await expect(service.updatePlant('3', '99', { name: 'Changed' })).rejects.toMatchObject({
      code: 'PLANT_NOT_FOUND',
      status: 404,
    });
  });

  it('preserves selected images and deletes only explicitly removed Blob images after an edit', async () => {
    const existingImages = [
      { id: 10, storage_provider: 'static', storage_key: null },
      { id: 11, storage_provider: 'vercel_blob', storage_key: 'nurseries/3/old.webp' },
    ];
    const repository = {
      getOwnedPlant: vi.fn().mockResolvedValue({ id: 9, images: existingImages }),
      updatePlant: vi.fn().mockResolvedValue({
        plant: {
          id: 9,
          price: '100.00',
          stock_quantity: 2,
          low_stock_threshold: 1,
          images: [{ ...existingImages[0], alt_text: 'Kept plant', sort_order: 0 }],
        },
        removedImages: [existingImages[1]],
      }),
    };
    const imageStorage = { verifyAndFinalize: vi.fn(), delete: vi.fn() };
    const service = createNurseryService(repository, { imageStorage, logger: { error: vi.fn() } });

    const result = await service.updatePlant('3', '9', {
      images: [{ id: '10', altText: 'Kept plant' }],
    });

    expect(repository.updatePlant).toHaveBeenCalledWith('3', '9', {
      images: [{ id: '10', altText: 'Kept plant' }],
    });
    expect(imageStorage.verifyAndFinalize).not.toHaveBeenCalled();
    expect(imageStorage.delete).toHaveBeenCalledWith([existingImages[1]]);
    expect(result.images[0].id).toBe('10');
  });

  it('prevents administrators from suspending their own account', async () => {
    const repository = { updateUserStatus: vi.fn() };
    const service = createAdminService(repository);

    await expect(
      service.updateUserStatus({ userId: '8', actorId: '8', status: 'suspended' }),
    ).rejects.toMatchObject({ code: 'SELF_SUSPENSION_FORBIDDEN', status: 409 });
    expect(repository.updateUserStatus).not.toHaveBeenCalled();
  });

  it('prevents a nursery owner from changing an Admin-suspended listing status', async () => {
    const repository = {
      getOwnedPlant: vi.fn().mockResolvedValue({
        id: 9,
        status: 'active',
        is_admin_suspended: 1,
        images: [],
      }),
      updatePlant: vi.fn().mockResolvedValue({ adminSuspended: true }),
    };

    await expect(
      createNurseryService(repository).updatePlant('3', '9', { status: 'inactive' }),
    ).rejects.toMatchObject({ code: 'PLANT_ADMIN_SUSPENDED', status: 409 });
  });

  it('rejects invalid Admin moderation state transitions', async () => {
    const repository = {
      moderatePlant: vi.fn().mockResolvedValue({ invalidState: true, currentStatus: 'archived' }),
    };

    await expect(
      createAdminService(repository).moderatePlant({ plantId: '9', status: 'suspended' }),
    ).rejects.toMatchObject({ code: 'INVALID_PLANT_MODERATION', status: 409 });
  });

  it('returns only the 30 percent platform earnings with a nursery breakdown', async () => {
    const repository = {
      reports: vi.fn().mockResolvedValue({
        customers: 8,
        approved_nurseries: 2,
        active_products: 12,
        orders: 5,
        platform_revenue: '929.70',
        nursery_commissions: [
          {
            nursery_id: 4,
            nursery_name: 'Verdant Corner Nursery',
            delivered_orders: 2,
            delivered_units: 3,
            platform_charge: '929.70',
          },
        ],
      }),
    };

    await expect(createAdminService(repository).reports()).resolves.toEqual({
      customers: 8,
      approvedNurseries: 2,
      activeProducts: 12,
      orders: 5,
      commissionRate: 30,
      platformRevenue: '929.70',
      nurseryCommissions: [
        {
          nurseryId: '4',
          nurseryName: 'Verdant Corner Nursery',
          deliveredOrders: 2,
          deliveredUnits: 3,
          platformCharge: '929.70',
        },
      ],
    });
  });
});
