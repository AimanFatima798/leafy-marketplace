import { createOpaqueToken } from './security.js';

export function createUniqueSlug(value) {
  const base = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 170);
  return `${base || 'item'}-${createOpaqueToken(5).toLowerCase()}`;
}
