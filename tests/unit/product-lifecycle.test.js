import fs from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import {
  deriveProductStatus,
  isProductPubliclyVisible,
  isProductPurchasable,
  ownerPublicationStatus,
} from '../../src/lib/product-status.js';
import { createAdminRepository } from '../../src/repositories/admin.repository.js';
import { createCatalogueRepository } from '../../src/repositories/catalogue.repository.js';
import { createNurseryRepository } from '../../src/repositories/nursery.repository.js';

describe('product lifecycle', () => {
  it('derives Out of Stock without overwriting the owner publication status', () => {
    const product = { status: 'active', stock_quantity: 0, is_admin_suspended: 0 };

    expect(deriveProductStatus(product)).toBe('out_of_stock');
    expect(isProductPubliclyVisible(product)).toBe(true);
    expect(isProductPurchasable(product)).toBe(false);
    expect(product.status).toBe('active');
  });

  it('gives Admin suspension priority over stock and owner status', () => {
    const product = { status: 'active', stock_quantity: 0, is_admin_suspended: 1 };

    expect(deriveProductStatus(product)).toBe('suspended');
    expect(isProductPubliclyVisible(product)).toBe(false);
    expect(isProductPurchasable(product)).toBe(false);
  });

  it('normalizes string database booleans safely', () => {
    expect(
      deriveProductStatus({ status: 'active', stock_quantity: 3, is_admin_suspended: '0' }),
    ).toBe('active');
    expect(
      deriveProductStatus({ status: 'active', stock_quantity: 3, is_admin_suspended: '1' }),
    ).toBe('suspended');
  });

  it('keeps legacy suspended rows compatible during the staged deployment', () => {
    const product = { status: 'suspended', stock_quantity: 3, is_admin_suspended: 1 };

    expect(ownerPublicationStatus(product)).toBe('active');
    expect(deriveProductStatus(product)).toBe('suspended');
    expect(isProductPubliclyVisible(product)).toBe(false);
  });

  it('automatically restores purchasability after active stock is replenished', () => {
    expect(
      isProductPurchasable({ status: 'active', stock_quantity: 4, is_admin_suspended: 0 }),
    ).toBe(true);
    expect(
      isProductPurchasable({ status: 'inactive', stock_quantity: 4, is_admin_suspended: 0 }),
    ).toBe(false);
  });

  it('limits Admin moderation queries to active and suspended published products', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 0 }]]);

    await createAdminRepository({ execute }).listPlants({
      status: 'suspended',
      pageSize: 20,
      offset: 0,
    });

    expect(execute.mock.calls[0][0]).toContain("p.status = 'active'");
    expect(execute.mock.calls[0][0]).toContain("p.status = 'suspended'");
    expect(execute.mock.calls[0][0]).toContain('p.is_admin_suspended = TRUE');
    expect(execute.mock.calls[0][0]).not.toContain("p.status = 'draft'");
    expect(execute.mock.calls[0][0]).not.toContain("p.status = 'archived'");
  });

  it('filters the nursery inventory by derived Out of Stock status', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 0 }]]);

    await createNurseryRepository({ execute }).listPlants(
      '3',
      { pageSize: 30, offset: 0 },
      { status: 'out_of_stock' },
    );

    expect(execute.mock.calls[0][0]).toContain("p.status = 'active'");
    expect(execute.mock.calls[0][0]).toContain('p.is_admin_suspended = FALSE');
    expect(execute.mock.calls[0][0]).toContain('p.stock_quantity = 0');
    expect(execute.mock.calls[0][1]).toEqual(['3', 30, 0]);
    expect(execute.mock.calls[1][1]).toEqual(['3']);
  });

  it('hides suspended products from all public catalogue queries but keeps zero stock visible', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 0 }]])
      .mockResolvedValueOnce([[{ minimum_price: null, maximum_price: null, currency: null }]]);

    await createCatalogueRepository({ execute }).list({}, { page: 1, pageSize: 12, offset: 0 });

    for (const call of execute.mock.calls) {
      expect(call[0]).toContain('p.is_admin_suspended = FALSE');
    }
    expect(execute.mock.calls[0][0]).not.toContain('p.stock_quantity > 0');
  });

  it('migrates legacy suspension safely without deleting product or order records', async () => {
    const [additiveMigration, cleanupMigration] = await Promise.all([
      fs.readFile(
        new URL('../../database/migrations/009_product_lifecycle.sql', import.meta.url),
        'utf8',
      ),
      fs.readFile(
        new URL(
          '../../database/migrations/010_normalize_legacy_product_suspensions.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    ]);

    expect(additiveMigration).toContain('is_admin_suspended');
    expect(additiveMigration).not.toContain('MODIFY COLUMN status');
    expect(additiveMigration).toContain("WHERE status = 'suspended'");
    expect(cleanupMigration).toContain(
      "MODIFY COLUMN status ENUM('draft', 'active', 'inactive', 'archived')",
    );
    expect(cleanupMigration).toContain('AND is_admin_suspended = TRUE');
    expect(`${additiveMigration}\n${cleanupMigration}`).not.toMatch(
      /^\s*(DROP|TRUNCATE|DELETE)\b/im,
    );
  });

  it('keeps inventory unsigned and uses an atomic checkout stock guard', async () => {
    const [schema, commerceRepository] = await Promise.all([
      fs.readFile(
        new URL('../../database/migrations/001_initial_schema.sql', import.meta.url),
        'utf8',
      ),
      fs.readFile(
        new URL('../../src/repositories/commerce.repository.js', import.meta.url),
        'utf8',
      ),
    ]);

    expect(schema).toMatch(/stock_quantity INT UNSIGNED NOT NULL/);
    expect(commerceRepository).toContain('stock_quantity >= ?');
    expect(commerceRepository).toContain("status = 'active' AND is_admin_suspended = FALSE");
  });
});
