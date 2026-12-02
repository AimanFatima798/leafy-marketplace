export const OWNER_PRODUCT_STATUSES = ['draft', 'active', 'inactive', 'archived'];

export function isAdminSuspended(plant) {
  return Boolean(Number(plant.is_admin_suspended));
}

export function ownerPublicationStatus(plant) {
  return plant.status === 'suspended' ? 'active' : plant.status;
}

export function deriveProductStatus(plant) {
  if (isAdminSuspended(plant)) return 'suspended';
  if (plant.status === 'active' && Number(plant.stock_quantity) === 0) return 'out_of_stock';
  return plant.status;
}

export function isProductPubliclyVisible(plant) {
  return plant.status === 'active' && !isAdminSuspended(plant);
}

export function isProductPurchasable(plant) {
  return isProductPubliclyVisible(plant) && Number(plant.stock_quantity) > 0;
}
