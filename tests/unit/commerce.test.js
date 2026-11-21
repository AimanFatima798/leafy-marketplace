import { describe, expect, it, vi } from 'vitest';
import {
  calculateLineTotal,
  decimalToMinorUnits,
  minorUnitsToDecimal,
} from '../../src/lib/money.js';
import { assertOrderItemTransition, deriveOrderStatus } from '../../src/lib/order-status.js';
import { createCommerceService } from '../../src/services/commerce.service.js';

describe('money calculations', () => {
  it('calculates decimal totals without floating-point drift', () => {
    const total = calculateLineTotal('199.99', 3) + calculateLineTotal('0.10', 2);
    expect(minorUnitsToDecimal(total)).toBe('600.17');
    expect(decimalToMinorUnits('1000.05')).toBe(100005n);
  });

  it('rejects malformed money and invalid quantities', () => {
    expect(() => decimalToMinorUnits('12.345')).toThrow('Invalid decimal money value');
    expect(() => calculateLineTotal('12.00', 0)).toThrow('positive integer');
  });
});

describe('order state machine', () => {
  it.each([
    ['pending', 'confirmed'],
    ['pending', 'cancelled'],
    ['confirmed', 'packed'],
    ['packed', 'shipped'],
    ['shipped', 'delivered'],
  ])('allows %s to transition to %s', (current, next) => {
    expect(() => assertOrderItemTransition(current, next)).not.toThrow();
  });

  it.each([
    ['pending', 'delivered'],
    ['packed', 'cancelled'],
    ['delivered', 'shipped'],
    ['cancelled', 'confirmed'],
    ['confirmed', 'confirmed'],
  ])('rejects %s to %s', (current, next) => {
    expect(() => assertOrderItemTransition(current, next)).toThrow(
      expect.objectContaining({ code: 'INVALID_ORDER_STATUS_TRANSITION', status: 409 }),
    );
  });

  it('derives a useful overall order status from item states', () => {
    expect(deriveOrderStatus(['delivered', 'cancelled'])).toBe('delivered');
    expect(deriveOrderStatus(['packed', 'confirmed'])).toBe('packed');
    expect(deriveOrderStatus(['cancelled', 'cancelled'])).toBe('cancelled');
  });
});

describe('commerce service', () => {
  it('marks unavailable cart items and computes the server total', async () => {
    const repository = {
      getCart: vi.fn().mockResolvedValue([
        {
          id: 1,
          plant_id: 8,
          price: '250.50',
          quantity: 2,
          stock_quantity: 1,
          status: 'active',
          nursery_status: 'approved',
        },
      ]),
    };
    const result = await createCommerceService(repository).cart('4');

    expect(result.totalAmount).toBe('501.00');
    expect(result.items[0].available).toBe(false);
  });

  it('returns a conflict when checkout stock changed', async () => {
    const repository = {
      checkout: vi.fn().mockResolvedValue({ error: 'stock', plantName: 'Fern', available: 2 }),
    };

    await expect(createCommerceService(repository).checkout('4', {})).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      status: 409,
      details: { available: 2 },
    });
  });

  it('starts hosted checkout only after a card order is saved', async () => {
    const repository = {
      checkout: vi.fn().mockResolvedValue({
        id: 10,
        orderNumber: 'LFY-TEST',
        totalAmount: '500.00',
        currency: 'PKR',
        paymentMethod: 'card',
        paymentStatus: 'pending',
        phone: '+92 300 1234567',
        customerEmail: 'customer@example.com',
      }),
    };
    const paymentService = {
      assertConfigured: vi.fn(),
      initiate: vi.fn().mockResolvedValue({ provider: 'payfast', url: 'https://example.test' }),
    };

    const result = await createCommerceService(repository, paymentService).checkout('4', {
      paymentMethod: 'card',
    });

    expect(paymentService.assertConfigured).toHaveBeenCalledOnce();
    expect(repository.checkout.mock.invocationCallOrder[0]).toBeLessThan(
      paymentService.initiate.mock.invocationCallOrder[0],
    );
    expect(result.payment.provider).toBe('payfast');
    expect(result.paymentStatus).toBe('pending');
  });

  it('rejects card checkout before creating an order when PayFast is not configured', async () => {
    const repository = { checkout: vi.fn() };

    await expect(
      createCommerceService(repository).checkout('4', { paymentMethod: 'card' }),
    ).rejects.toMatchObject({ code: 'PAYFAST_NOT_CONFIGURED', status: 503 });
    expect(repository.checkout).not.toHaveBeenCalled();
  });

  it('uses the same not-found response for foreign and missing order items', async () => {
    const repository = { updateOrderItemStatus: vi.fn().mockResolvedValue(null) };

    await expect(
      createCommerceService(repository).updateOrderItemStatus({
        nurseryId: '2',
        itemId: '99',
        nextStatus: 'confirmed',
      }),
    ).rejects.toMatchObject({ code: 'ORDER_ITEM_NOT_FOUND', status: 404 });
  });

  it('rejects cancellation after fulfilment has started', async () => {
    const repository = { cancelOrder: vi.fn().mockResolvedValue({ error: 'not_cancellable' }) };

    await expect(createCommerceService(repository).cancelOrder('4', '10')).rejects.toMatchObject({
      code: 'ORDER_CANCELLATION_UNAVAILABLE',
      status: 409,
    });
  });

  it('requires support instead of silently cancelling a paid card order', async () => {
    const repository = { cancelOrder: vi.fn().mockResolvedValue({ error: 'refund_required' }) };

    await expect(createCommerceService(repository).cancelOrder('4', '10')).rejects.toMatchObject({
      code: 'PAID_ORDER_CANCELLATION_REQUIRES_SUPPORT',
      status: 409,
    });
  });
});
