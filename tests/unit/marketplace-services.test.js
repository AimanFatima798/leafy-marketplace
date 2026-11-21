import { describe, expect, it, vi } from 'vitest';
import { createAdminService } from '../../src/services/admin.service.js';
import { createCatalogueService } from '../../src/services/catalogue.service.js';
import { createNurseryService } from '../../src/services/nursery.service.js';

describe('marketplace services', () => {
  it('returns a safe not-found error for unavailable public plants', async () => {
    const service = createCatalogueService({ findBySlug: vi.fn().mockResolvedValue(null) });

    await expect(service.detail('missing-plant')).rejects.toMatchObject({
      code: 'PLANT_NOT_FOUND',
      status: 404,
    });
  });

  it('does not reveal whether a missing plant belongs to another nursery', async () => {
    const service = createNurseryService({ updatePlant: vi.fn().mockResolvedValue(null) });

    await expect(service.updatePlant('3', '99', { name: 'Changed' })).rejects.toMatchObject({
      code: 'PLANT_NOT_FOUND',
      status: 404,
    });
  });

  it('prevents administrators from suspending their own account', async () => {
    const repository = { updateUserStatus: vi.fn() };
    const service = createAdminService(repository);

    await expect(
      service.updateUserStatus({ userId: '8', actorId: '8', status: 'suspended' }),
    ).rejects.toMatchObject({ code: 'SELF_SUSPENSION_FORBIDDEN', status: 409 });
    expect(repository.updateUserStatus).not.toHaveBeenCalled();
  });
});
