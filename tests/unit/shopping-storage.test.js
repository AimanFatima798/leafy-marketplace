import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addGuestCartItem,
  addGuestWishlistItem,
  clearGuestShopping,
  guestCart,
  guestWishlist,
} from '../../public/js/shopping.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: vi.fn((key) => values.get(key) ?? null),
    setItem: vi.fn((key, value) => values.set(key, String(value))),
    removeItem: vi.fn((key) => values.delete(key)),
  };
}

describe('guest shopping storage', () => {
  beforeEach(() => {
    globalThis.window = {
      localStorage: memoryStorage(),
      CustomEvent: class CustomEvent {
        constructor(type) {
          this.type = type;
        }
      },
    };
    globalThis.document = { dispatchEvent: vi.fn() };
  });

  afterEach(() => {
    delete globalThis.window;
    delete globalThis.document;
  });

  it('clears both guest collections at an account boundary without a database request', () => {
    addGuestCartItem('11', 2);
    addGuestWishlistItem('12');

    clearGuestShopping();

    expect(guestCart()).toEqual([]);
    expect(guestWishlist()).toEqual([]);
    expect(document.dispatchEvent).toHaveBeenCalledTimes(3);
  });
});
