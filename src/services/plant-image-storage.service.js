import { del, head, setTtl } from '@vercel/blob';
import { handleUpload } from '@vercel/blob/client';
import { ApplicationError } from '../lib/application-error.js';

export const MAX_PLANT_IMAGES = 5;
export const MAX_PLANT_IMAGE_SIZE = 5 * 1024 * 1024;
export const PLANT_IMAGE_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const CONTENT_SIGNATURES = {
  'image/jpeg': (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  'image/png': (bytes) =>
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
      (value, index) => bytes[index] === value,
    ),
  'image/webp': (bytes) =>
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP',
};

function configurationError() {
  return new ApplicationError({
    code: 'IMAGE_STORAGE_NOT_CONFIGURED',
    message:
      'Plant image uploads require a Vercel Blob store and the BLOB_READ_WRITE_TOKEN environment variable.',
    status: 503,
  });
}

function invalidImage(message) {
  return new ApplicationError({ code: 'INVALID_PLANT_IMAGE', message, status: 422 });
}

function expectedPathPrefix(nurseryId) {
  return `nurseries/${nurseryId}/plant-images/`;
}

function validateUploadPath(pathname, nurseryId) {
  const prefix = expectedPathPrefix(nurseryId).replaceAll('/', '\\/');
  const pattern = new RegExp(
    `^${prefix}[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9._-]{0,119}\\.(?:jpe?g|png|webp)$`,
    'i',
  );
  if (!pattern.test(pathname)) {
    throw invalidImage('The image upload path is invalid. Choose the image again and retry.');
  }
}

async function hasValidSignature(blobUrl, contentType, fetchImplementation) {
  const response = await fetchImplementation(blobUrl, {
    headers: { Range: 'bytes=0-15' },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) return false;
  const bytes = new Uint8Array(await response.arrayBuffer());
  return CONTENT_SIGNATURES[contentType]?.(bytes) ?? false;
}

export function createPlantImageStorage({
  environment,
  logger,
  blobClient = { del, head, setTtl, handleUpload },
  fetchImplementation = globalThis.fetch,
}) {
  const token = environment.BLOB_READ_WRITE_TOKEN;

  return {
    configuration() {
      return {
        configured: Boolean(token),
        maxImages: MAX_PLANT_IMAGES,
        maxSizeBytes: MAX_PLANT_IMAGE_SIZE,
        allowedContentTypes: PLANT_IMAGE_CONTENT_TYPES,
        ...(token
          ? {}
          : {
              message:
                'Connect a public Vercel Blob store and set BLOB_READ_WRITE_TOKEN to enable image uploads.',
            }),
      };
    },

    async createClientUpload(request, nurseryId) {
      if (!token) throw configurationError();
      return blobClient.handleUpload({
        token,
        request,
        body: request.body,
        onBeforeGenerateToken: async (pathname) => {
          validateUploadPath(pathname, nurseryId);
          return {
            allowedContentTypes: PLANT_IMAGE_CONTENT_TYPES,
            maximumSizeInBytes: MAX_PLANT_IMAGE_SIZE,
            validUntil: Date.now() + 10 * 60 * 1000,
            addRandomSuffix: true,
            cacheControlMaxAge: 31_536_000,
            ttlDays: 1,
          };
        },
      });
    },

    async verifyAndFinalize(nurseryId, images) {
      if (images.length === 0) return [];
      if (!token) throw configurationError();

      const verifiedImages = await Promise.all(
        images.map(async (image) => {
          validateUploadPath(image.pathname, nurseryId);
          let blob;
          try {
            blob = await blobClient.head(image.url, { token });
          } catch (error) {
            logger.warn({ err: error, nurseryId }, 'Could not verify uploaded plant image');
            throw invalidImage(
              'One of the uploaded images could not be verified. Upload it again.',
            );
          }
          if (blob.pathname !== image.pathname || !blob.url.startsWith('https://')) {
            throw invalidImage('The uploaded image reference does not match the stored file.');
          }
          if (
            !PLANT_IMAGE_CONTENT_TYPES.includes(blob.contentType) ||
            blob.size < 1 ||
            blob.size > MAX_PLANT_IMAGE_SIZE
          ) {
            throw invalidImage('Images must be JPG, PNG or WebP and no larger than 5 MB.');
          }
          if (!(await hasValidSignature(blob.url, blob.contentType, fetchImplementation))) {
            throw invalidImage('The uploaded file content is not a valid JPG, PNG or WebP image.');
          }
          return {
            url: blob.url,
            altText: image.altText,
            storageProvider: 'vercel_blob',
            storageKey: blob.pathname,
            originalFilename: image.originalFilename,
            contentType: blob.contentType,
            sizeBytes: blob.size,
          };
        }),
      );
      const ttlResults = await blobClient.setTtl(
        verifiedImages.map((image) => image.storageKey),
        { token, ttlDays: null },
      );
      if (Array.isArray(ttlResults) && ttlResults.some((result) => result.error)) {
        try {
          await blobClient.del(
            verifiedImages.map((image) => image.storageKey),
            { token },
          );
        } catch (error) {
          logger.error({ err: error, nurseryId }, 'Could not clean up failed plant image uploads');
        }
        throw new ApplicationError({
          code: 'IMAGE_FINALIZATION_FAILED',
          message: 'The uploaded images could not be finalized. Choose them again and retry.',
          status: 503,
        });
      }
      return verifiedImages;
    },

    async delete(images) {
      if (!token) return;
      const keys = images
        .filter((image) => image.storage_provider === 'vercel_blob' && image.storage_key)
        .map((image) => image.storage_key);
      if (keys.length === 0) return;
      await blobClient.del(keys, { token });
    },
  };
}
