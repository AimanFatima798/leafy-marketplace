import { mutationHeaders } from './api.js';
import { escapeHtml, safeImageUrl } from './ui.js';
import { upload } from '../vendor/vercel-blob-client.js';

const MAX_IMAGES = 5;
const MAX_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);
const uploadStates = new WeakMap();

function uploadFeedback(form, message = '', type = 'error') {
  const element = form.querySelector('[data-image-feedback]');
  if (!element) return;
  element.textContent = message;
  element.className = `image-upload-feedback ${message ? type : ''}`;
}

function safeFilename(file) {
  const base = file.name
    .replace(/\.[^.]+$/, '')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[^A-Za-z0-9]+/, '')
    .slice(0, 90);
  return `${base || 'plant-image'}.${ALLOWED_TYPES.get(file.type)}`;
}

function validateFile(file) {
  if (!ALLOWED_TYPES.has(file.type)) return 'Choose only JPG, PNG or WebP images.';
  if (file.size < 1 || file.size > MAX_SIZE_BYTES) return `${file.name} must be smaller than 5 MB.`;
  return null;
}

function releasePreview(image) {
  if (image.previewUrl) URL.revokeObjectURL(image.previewUrl);
}

function syncAltText(form) {
  const state = uploadStates.get(form);
  form.querySelectorAll('[data-image-alt]').forEach((input) => {
    const index = Number(input.dataset.imageAlt);
    if (state?.images[index]) state.images[index].altText = input.value.trim();
  });
}

function renderPreviews(form) {
  const state = uploadStates.get(form);
  const container = form.querySelector('[data-image-previews]');
  if (!state || !container) return;
  container.innerHTML = state.images
    .map((image, index) => {
      const source = image.previewUrl || safeImageUrl(image.image_url);
      return `<article class="plant-image-preview">
        <div class="plant-image-preview-media">
          <img src="${source}" alt="" width="180" height="180">
          ${index === 0 ? '<span class="main-image-badge">Main image</span>' : ''}
        </div>
        <label>Image description
          <input data-image-alt="${index}" maxlength="250" minlength="3" required value="${escapeHtml(image.altText || '')}">
        </label>
        <div class="plant-image-actions">
          <button class="btn btn-sm btn-outline-dark" type="button" data-replace-image="${index}">Replace</button>
          <button class="btn btn-sm btn-link text-danger" type="button" data-remove-image="${index}">Remove</button>
        </div>
      </article>`;
    })
    .join('');
  form.querySelector('[data-image-count]').textContent =
    `${state.images.length} / ${MAX_IMAGES} selected`;
}

function addFiles(form, files) {
  syncAltText(form);
  const state = uploadStates.get(form);
  const available = MAX_IMAGES - state.images.length;
  if (files.length > available) {
    uploadFeedback(form, `A plant can have up to ${MAX_IMAGES} images.`);
    return;
  }
  for (const file of files) {
    const error = validateFile(file);
    if (error) {
      uploadFeedback(form, error);
      return;
    }
  }
  state.images.push(
    ...files.map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
      altText: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
    })),
  );
  uploadFeedback(form);
  renderPreviews(form);
}

function replaceImage(form, index, file) {
  const error = validateFile(file);
  if (error) return uploadFeedback(form, error);
  syncAltText(form);
  const state = uploadStates.get(form);
  releasePreview(state.images[index]);
  state.images[index] = {
    file,
    previewUrl: URL.createObjectURL(file),
    altText: state.images[index]?.altText || file.name.replace(/\.[^.]+$/, ''),
  };
  uploadFeedback(form);
  renderPreviews(form);
}

export function initializePlantImageForms(root = document) {
  root.querySelectorAll('form[data-plant-image-form]').forEach((form) => {
    let existingImages = [];
    try {
      existingImages = JSON.parse(form.dataset.existingImages || '[]');
    } catch {
      uploadFeedback(form, 'Existing images could not be loaded. Refresh the page and try again.');
    }
    uploadStates.set(form, {
      images: existingImages.map((image) => ({
        id: image.id,
        image_url: image.image_url,
        altText: image.alt_text,
      })),
    });
    renderPreviews(form);
  });
}

export function handlePlantImageChange(event) {
  const input = event.target.closest('[data-plant-image-input]');
  if (!input) return false;
  addFiles(input.form, [...input.files]);
  input.value = '';
  return true;
}

export function handlePlantImageClick(event) {
  const removeButton = event.target.closest('[data-remove-image]');
  const replaceButton = event.target.closest('[data-replace-image]');
  const button = removeButton || replaceButton;
  if (!button) return false;
  const form = button.closest('form');
  const index = Number(removeButton?.dataset.removeImage ?? replaceButton.dataset.replaceImage);
  if (removeButton) {
    syncAltText(form);
    const [removed] = uploadStates.get(form).images.splice(index, 1);
    releasePreview(removed);
    renderPreviews(form);
    return true;
  }
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = 'image/jpeg,image/png,image/webp';
  picker.addEventListener('change', () => {
    if (picker.files[0]) replaceImage(form, index, picker.files[0]);
  });
  picker.click();
  return true;
}

export async function uploadPlantImages(form) {
  syncAltText(form);
  const state = uploadStates.get(form);
  if (!state) return [];
  const plantName = form.elements.name.value.trim();
  for (const image of state.images) {
    image.altText = image.altText || plantName;
    if (image.altText.length < 3) throw new Error('Add a short description for every image.');
  }
  const pending = state.images.filter((image) => image.file);
  if (pending.length > 0 && form.dataset.uploadConfigured !== 'true') {
    throw new Error(
      'Image uploads are not configured. Add BLOB_READ_WRITE_TOKEN in the server environment.',
    );
  }
  if (pending.length > 0) uploadFeedback(form, 'Uploading images securely…', 'progress');
  const headers = pending.length > 0 ? await mutationHeaders() : {};
  const images = await Promise.all(
    state.images.map(async (image) => {
      if (!image.file) return { id: image.id, altText: image.altText };
      const pathname = `${form.dataset.uploadPrefix}/${window.crypto.randomUUID()}/${safeFilename(image.file)}`;
      const blob = await upload(pathname, image.file, {
        access: 'public',
        handleUploadUrl: '/api/v1/nursery/plant-images/upload',
        headers,
      });
      return {
        url: blob.url,
        pathname: blob.pathname,
        originalFilename: image.file.name,
        altText: image.altText,
      };
    }),
  );
  if (pending.length > 0) uploadFeedback(form, 'Images uploaded. Saving listing…', 'progress');
  return images;
}
