const CART_KEY = 'leafy.guestCart.v1';
const WISHLIST_KEY = 'leafy.guestWishlist.v1';
const MAX_CART_ITEMS = 50;
const MAX_WISHLIST_ITEMS = 100;

function validPlantId(value) {
  return typeof value === 'string' && /^[1-9][0-9]*$/.test(value);
}

function readStorage(key, fallback) {
  try {
    const value = JSON.parse(window.localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    window.localStorage.removeItem(key);
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    throw new Error('Shopping data could not be saved on this device.');
  }
  document.dispatchEvent(new window.CustomEvent('leafy:shopping-change'));
}

export function guestCart() {
  const items = readStorage(CART_KEY, []);
  if (!Array.isArray(items)) return [];
  const sanitized = [];
  const seen = new Set();
  for (const item of items) {
    const plantId = String(item?.plantId ?? '');
    const quantity = Number(item?.quantity);
    if (
      !validPlantId(plantId) ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 100 ||
      seen.has(plantId)
    )
      continue;
    seen.add(plantId);
    sanitized.push({ plantId, quantity });
    if (sanitized.length === MAX_CART_ITEMS) break;
  }
  return sanitized;
}

export function setGuestCartQuantity(plantIdValue, quantityValue) {
  const plantId = String(plantIdValue);
  const quantity = Number(quantityValue);
  if (!validPlantId(plantId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    throw new Error('Choose a quantity between 1 and 100.');
  }
  const items = guestCart();
  const existing = items.find((item) => item.plantId === plantId);
  if (existing) existing.quantity = quantity;
  else {
    if (items.length >= MAX_CART_ITEMS) throw new Error('Your cart can contain up to 50 plants.');
    items.push({ plantId, quantity });
  }
  writeStorage(CART_KEY, items);
}

export function addGuestCartItem(plantIdValue, quantity = 1) {
  const plantId = String(plantIdValue);
  const current = guestCart().find((item) => item.plantId === plantId)?.quantity ?? 0;
  setGuestCartQuantity(plantId, Math.min(100, current + quantity));
}

export function removeGuestCartItem(plantIdValue) {
  const plantId = String(plantIdValue);
  writeStorage(
    CART_KEY,
    guestCart().filter((item) => item.plantId !== plantId),
  );
}

export function clearGuestCart() {
  window.localStorage.removeItem(CART_KEY);
  document.dispatchEvent(new window.CustomEvent('leafy:shopping-change'));
}

export function guestWishlist() {
  const values = readStorage(WISHLIST_KEY, []);
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map(String).filter(validPlantId))].slice(0, MAX_WISHLIST_ITEMS);
}

export function addGuestWishlistItem(plantIdValue) {
  const plantId = String(plantIdValue);
  if (!validPlantId(plantId)) throw new Error('This plant cannot be saved.');
  const items = guestWishlist();
  if (!items.includes(plantId)) {
    if (items.length >= MAX_WISHLIST_ITEMS)
      throw new Error('Your wishlist can contain up to 100 plants.');
    items.unshift(plantId);
  }
  writeStorage(WISHLIST_KEY, items);
}

export function removeGuestWishlistItem(plantIdValue) {
  const plantId = String(plantIdValue);
  writeStorage(
    WISHLIST_KEY,
    guestWishlist().filter((item) => item !== plantId),
  );
}

export function clearGuestWishlist() {
  window.localStorage.removeItem(WISHLIST_KEY);
  document.dispatchEvent(new window.CustomEvent('leafy:shopping-change'));
}

export function guestShoppingCounts() {
  return {
    cart: guestCart().reduce((total, item) => total + item.quantity, 0),
    wishlist: guestWishlist().length,
  };
}

export function hasGuestShopping() {
  return guestCart().length > 0 || guestWishlist().length > 0;
}

export function createGuestCheckoutAccess() {
  const bytes = window.crypto.getRandomValues(new Uint8Array(32));
  const trackingToken = window
    .btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
  return { idempotencyKey: window.crypto.randomUUID(), trackingToken };
}
