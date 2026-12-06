import { describe, expect, it, vi } from 'vitest';
import { createCommerceRepository } from '../../src/repositories/commerce.repository.js';

describe('commerce repository ownership', () => {
  it('scopes cart and wishlist reads to the authenticated user ID', async () => {
    const database = {
      execute: vi.fn(async (sql, parameters) => {
        if (sql.includes('FROM wishlist_items')) {
          return [[{ plant_id: parameters[0] === '101' ? 7 : 9 }]];
        }
        if (sql.includes('FROM carts c')) {
          return [[{ plant_id: parameters[0] === '101' ? 8 : 10 }]];
        }
        return [[]];
      }),
    };
    const repository = createCommerceRepository(database);

    await expect(repository.listWishlist('101')).resolves.toEqual([{ plant_id: 7 }]);
    await expect(repository.listWishlist('202')).resolves.toEqual([{ plant_id: 9 }]);
    await expect(repository.getCart('101')).resolves.toEqual([{ plant_id: 8 }]);
    await expect(repository.getCart('202')).resolves.toEqual([{ plant_id: 10 }]);

    for (const [sql, parameters] of database.execute.mock.calls) {
      expect(sql).toContain('user_id = ?');
      expect(['101', '202']).toContain(parameters[0]);
    }
  });

  it('cannot delete another customer cart or wishlist item', async () => {
    const database = {
      execute: vi.fn(async (sql, parameters) => {
        const ownsRecord = parameters.includes('101');
        return [{ affectedRows: ownsRecord ? 1 : 0 }];
      }),
    };
    const repository = createCommerceRepository(database);

    await expect(repository.removeCartItem('202', '55')).resolves.toBe(false);
    await expect(repository.removeWishlist('202', '77')).resolves.toBe(false);

    expect(database.execute.mock.calls[0][0]).toContain('c.user_id = ?');
    expect(database.execute.mock.calls[0][1]).toEqual(['55', '202']);
    expect(database.execute.mock.calls[1][0]).toContain('user_id = ? AND plant_id = ?');
    expect(database.execute.mock.calls[1][1]).toEqual(['202', '77']);
  });
});
