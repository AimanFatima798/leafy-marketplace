import { describe, expect, it, vi } from 'vitest';
import { createAdminRepository } from '../../src/repositories/admin.repository.js';
import { createCommerceRepository } from '../../src/repositories/commerce.repository.js';
import { createOperationsRepository } from '../../src/repositories/operations.repository.js';

const verifiedOrCod = "(o.payment_method = 'cod' OR o.payment_status = 'paid')";

describe('unpaid card order fulfilment guards', () => {
  it('excludes unpaid card orders from nursery reporting', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([[{ active_listings: 0, low_stock: 0, order_items: 0 }]])
      .mockResolvedValueOnce([[]]);

    await createOperationsRepository({ execute }).nurseryReport(7, 30);

    expect(execute.mock.calls[0][0]).toContain(verifiedOrCod);
    expect(execute.mock.calls[1][0]).toContain(verifiedOrCod);
  });

  it('does not count unpaid card orders as completed platform sales', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([[{ platform_revenue: '0.00' }]])
      .mockResolvedValueOnce([[]]);

    await createAdminRepository({ query }).reports();

    expect(query.mock.calls[0][0]).toContain(verifiedOrCod);
    expect(query.mock.calls[1][0]).toContain(verifiedOrCod);
    expect(query.mock.calls[0][1]).toEqual([0.3]);
    expect(query.mock.calls[1][1]).toEqual([0.3]);
    expect(query.mock.calls[0][0]).not.toContain('delivery_amount');
    expect(query.mock.calls[1][0]).not.toContain('delivery_amount');
  });

  it('prevents a direct nursery status update for an unpaid card item', async () => {
    const connection = {
      beginTransaction: vi.fn(),
      execute: vi.fn().mockResolvedValueOnce([[]]),
      rollback: vi.fn(),
      release: vi.fn(),
    };
    const database = { getConnection: vi.fn().mockResolvedValue(connection) };

    const result = await createCommerceRepository(database).updateOrderItemStatus({
      nurseryId: 7,
      itemId: 19,
      nextStatus: 'confirmed',
      actorId: 3,
    });

    expect(result).toBeNull();
    expect(connection.execute.mock.calls[0][0]).toContain(verifiedOrCod);
    expect(connection.rollback).toHaveBeenCalledOnce();
  });
});
