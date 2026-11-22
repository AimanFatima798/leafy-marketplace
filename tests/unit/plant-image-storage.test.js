import { describe, expect, it, vi } from 'vitest';
import {
  MAX_PLANT_IMAGE_SIZE,
  createPlantImageStorage,
} from '../../src/services/plant-image-storage.service.js';

const logger = { warn: vi.fn(), error: vi.fn() };
const validPath = 'nurseries/3/plant-images/123e4567-e89b-42d3-a456-426614174000/fern.jpg';

function createStorage(overrides = {}) {
  const blobClient = {
    handleUpload: vi.fn().mockResolvedValue({ clientToken: 'scoped-token' }),
    head: vi.fn().mockResolvedValue({
      url: 'https://store.public.blob.vercel-storage.com/fern.jpg',
      pathname: validPath,
      contentType: 'image/jpeg',
      size: 1024,
    }),
    setTtl: vi.fn().mockResolvedValue([{ pathname: validPath, ttlDays: null }]),
    del: vi.fn().mockResolvedValue(undefined),
    ...overrides.blobClient,
  };
  const storage = createPlantImageStorage({
    environment: { BLOB_READ_WRITE_TOKEN: overrides.token ?? 'vercel_blob_rw_test' },
    logger,
    blobClient,
    fetchImplementation:
      overrides.fetchImplementation ??
      vi.fn().mockResolvedValue({
        ok: true,
        arrayBuffer: async () => Uint8Array.from([0xff, 0xd8, 0xff, 0x00]).buffer,
      }),
  });
  return { storage, blobClient };
}

describe('plant image storage', () => {
  it('reports missing credentials without exposing a secret', () => {
    const { storage } = createStorage({ token: '' });
    expect(storage.configuration()).toMatchObject({ configured: false, maxImages: 5 });
    expect(storage.configuration().message).toContain('BLOB_READ_WRITE_TOKEN');
  });

  it('issues a short-lived, constrained token only for the nursery prefix', async () => {
    const { storage, blobClient } = createStorage();
    const request = { body: { type: 'blob.generate-client-token' } };
    await storage.createClientUpload(request, '3');
    const options = blobClient.handleUpload.mock.calls[0][0];
    const constraints = await options.onBeforeGenerateToken(validPath);

    expect(constraints).toMatchObject({
      allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maximumSizeInBytes: MAX_PLANT_IMAGE_SIZE,
      addRandomSuffix: true,
      ttlDays: 1,
    });
    await expect(
      options.onBeforeGenerateToken(validPath.replace('nurseries/3/', 'nurseries/4/')),
    ).rejects.toMatchObject({ code: 'INVALID_PLANT_IMAGE', status: 422 });
  });

  it('verifies file bytes and canonical Blob metadata before removing the temporary TTL', async () => {
    const { storage, blobClient } = createStorage();
    const [image] = await storage.verifyAndFinalize('3', [
      {
        url: 'https://store.public.blob.vercel-storage.com/fern.jpg',
        pathname: validPath,
        originalFilename: 'fern.jpg',
        altText: 'Healthy fern',
      },
    ]);

    expect(image).toMatchObject({
      storageProvider: 'vercel_blob',
      storageKey: validPath,
      contentType: 'image/jpeg',
      sizeBytes: 1024,
    });
    expect(blobClient.setTtl).toHaveBeenCalledWith([validPath], {
      token: 'vercel_blob_rw_test',
      ttlDays: null,
    });
  });

  it('rejects a file whose bytes do not match its claimed image type', async () => {
    const { storage, blobClient } = createStorage({
      fetchImplementation: vi.fn().mockResolvedValue({
        ok: true,
        arrayBuffer: async () => Uint8Array.from([0x3c, 0x73, 0x76, 0x67]).buffer,
      }),
    });

    await expect(
      storage.verifyAndFinalize('3', [
        {
          url: 'https://store.public.blob.vercel-storage.com/fern.jpg',
          pathname: validPath,
          originalFilename: 'fern.jpg',
          altText: 'Fake fern',
        },
      ]),
    ).rejects.toMatchObject({ code: 'INVALID_PLANT_IMAGE', status: 422 });
    expect(blobClient.setTtl).not.toHaveBeenCalled();
  });

  it('deletes only Vercel Blob records when images are removed', async () => {
    const { storage, blobClient } = createStorage();
    await storage.delete([
      { storage_provider: 'static', storage_key: null },
      { storage_provider: 'vercel_blob', storage_key: validPath },
    ]);
    expect(blobClient.del).toHaveBeenCalledWith([validPath], {
      token: 'vercel_blob_rw_test',
    });
  });
});
