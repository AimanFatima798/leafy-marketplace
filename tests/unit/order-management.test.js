import { describe, expect, it, vi } from 'vitest';
import { createAdminRepository } from '../../src/repositories/admin.repository.js';
import { createCommerceRepository } from '../../src/repositories/commerce.repository.js';
import { createAdminService } from '../../src/services/admin.service.js';

describe('admin order grouping', () => {
  it.each([
    ['active', "oi.status IN ('pending', 'confirmed', 'packed', 'shipped')"],
    ['delivered', "oi.status = 'delivered'"],
    ['cancelled', "oi.status <> 'cancelled'"],
  ])('filters the %s view with an indexed correlated condition', async (statusGroup, fragment) => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 0 }]]);

    await createAdminRepository({ execute }).listOrders({
      statusGroup,
      pageSize: 20,
      offset: 0,
    });

    expect(execute.mock.calls[0][0]).toContain('GROUP_CONCAT(DISTINCT item_nursery.name');
    expect(execute.mock.calls[0][0]).not.toContain('GROUP BY o.id');
    expect(execute.mock.calls[0][0]).toContain(
      'EXISTS (SELECT 1 FROM order_items list_oi WHERE list_oi.order_id = o.id)',
    );
    expect(execute.mock.calls[0][0]).not.toContain('guest_order_contacts');
    expect(execute.mock.calls[1][0]).not.toContain('guest_order_contacts');
    expect(execute.mock.calls[0][0]).toContain('status_oi.order_id = o.id');
    expect(execute.mock.calls[0][0]).toContain(fragment);
    expect(execute.mock.calls[1][0]).toContain('status_oi.order_id = o.id');
    expect(execute.mock.calls[1][0]).toContain(fragment);
  });

  it('returns a complete serialized order with its derived status', async () => {
    const repository = {
      getOrder: vi.fn().mockResolvedValue({
        id: 10,
        customer_id: 4,
        subtotal_amount: '500.00',
        delivery_amount: '0.00',
        total_amount: '500.00',
        items: [
          {
            id: 21,
            nursery_id: 7,
            status: 'delivered',
            unit_price_snapshot: '250.00',
            quantity: 1,
          },
          {
            id: 22,
            nursery_id: 8,
            status: 'cancelled',
            unit_price_snapshot: '250.00',
            quantity: 1,
          },
        ],
        history: [{ id: 31, order_item_id: 21, new_status: 'delivered' }],
      }),
    };

    const order = await createAdminService(repository).order('10');

    expect(order).toMatchObject({ id: '10', customer_id: '4', status: 'delivered' });
    expect(order.items[0]).toMatchObject({ id: '21', nursery_id: '7', quantity: 1 });
    expect(order.history[0].order_item_id).toBe('21');
  });

  it('returns a safe not-found error for missing admin order details', async () => {
    const service = createAdminService({ getOrder: vi.fn().mockResolvedValue(null) });

    await expect(service.order('999')).rejects.toMatchObject({
      code: 'ORDER_NOT_FOUND',
      status: 404,
    });
  });
});

describe('nursery fulfilment cancellation guards', () => {
  it('keeps cancelled items out of the default active queue', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 0 }]]);

    await createCommerceRepository({ execute }).listNurseryOrderItems(
      7,
      { view: 'active' },
      { pageSize: 20, offset: 0 },
    );

    expect(execute.mock.calls[0][0]).toContain(
      "oi.status IN ('pending', 'confirmed', 'packed', 'shipped')",
    );
    expect(execute.mock.calls[1][0]).toContain(
      "oi.status IN ('pending', 'confirmed', 'packed', 'shipped')",
    );
  });

  it('restocks once and closes payment when the final nursery item is cancelled', async () => {
    const connection = {
      beginTransaction: vi.fn(),
      execute: vi
        .fn()
        .mockResolvedValueOnce([
          [{ id: 19, order_id: 11, plant_id: 5, quantity: 2, status: 'pending', user_id: 4 }],
        ])
        .mockResolvedValueOnce([{}])
        .mockResolvedValueOnce([{}])
        .mockResolvedValueOnce([[{ active_count: 0 }]])
        .mockResolvedValueOnce([{}])
        .mockResolvedValueOnce([{}])
        .mockResolvedValueOnce([{}]),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
    };
    const repository = createCommerceRepository({
      getConnection: vi.fn().mockResolvedValue(connection),
    });

    const result = await repository.updateOrderItemStatus({
      nurseryId: 7,
      itemId: 19,
      nextStatus: 'cancelled',
      actorId: 3,
    });

    expect(result.status).toBe('cancelled');
    expect(
      connection.execute.mock.calls.filter(([sql]) => sql.includes('stock_quantity +')).length,
    ).toBe(1);
    expect(
      connection.execute.mock.calls.some(([sql]) => sql.includes("payment_status = 'cancelled'")),
    ).toBe(true);
    expect(connection.commit).toHaveBeenCalledOnce();
  });

  it('prevents a cancelled item from being processed or restocked again', async () => {
    const connection = {
      beginTransaction: vi.fn(),
      execute: vi
        .fn()
        .mockResolvedValueOnce([
          [{ id: 19, order_id: 11, plant_id: 5, quantity: 2, status: 'cancelled', user_id: 4 }],
        ]),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
    };
    const repository = createCommerceRepository({
      getConnection: vi.fn().mockResolvedValue(connection),
    });

    await expect(
      repository.updateOrderItemStatus({
        nurseryId: 7,
        itemId: 19,
        nextStatus: 'confirmed',
        actorId: 3,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_STATUS_TRANSITION', status: 409 });

    expect(connection.execute).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.rollback).toHaveBeenCalledOnce();
  });
});

describe('customer order summaries', () => {
  it('retrieves purchased plant names without exposing line pricing in the list query', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 0 }]]);

    await createCommerceRepository({ execute }).listOrders(4, { pageSize: 20, offset: 0 }, {});

    const query = execute.mock.calls[0][0];
    expect(query).toContain('JSON_ARRAYAGG(oi.product_name_snapshot) AS product_names');
    expect(query).not.toContain('oi.unit_price_snapshot');
  });
});
