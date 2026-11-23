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

    expect(result.subtotalAmount).toBe('501.00');
    expect(result.deliveryAmount).toBe('250.00');
    expect(result.totalAmount).toBe('751.00');
    expect(result.items[0].available).toBe(false);
  });

  it('returns a conflict when checkout stock changed', async () => {
    const repository = {
      checkout: vi.fn().mockResolvedValue({ error: 'stock', plantName: 'Fern', available: 2 }),
    };

    await expect(
      createCommerceService(repository).checkout('4', { paymentMethod: 'cod' }),
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      status: 409,
      details: { available: 2 },
    });
  });

  it('places cash-on-delivery orders with a pending payment', async () => {
    const repository = {
      checkout: vi.fn().mockResolvedValue({
        id: 10,
        orderNumber: 'LFY-TEST',
        subtotalAmount: '500.00',
        deliveryAmount: '250.00',
        totalAmount: '750.00',
        currency: 'PKR',
        paymentMethod: 'cod',
        paymentStatus: 'pending',
      }),
    };
    const delivery = {
      paymentMethod: 'cod',
    };
    const result = await createCommerceService(repository).checkout('4', delivery);

    expect(repository.checkout).toHaveBeenCalledWith('4', delivery, {
      simulatedCardPayment: false,
    });
    expect(result.paymentMethod).toBe('cod');
    expect(result.paymentStatus).toBe('pending');
  });

  it.each(['card', 'demo', '', undefined])(
    'rejects unsupported payment method %s before creating an order',
    async (paymentMethod) => {
      const repository = { checkout: vi.fn() };

      await expect(
        createCommerceService(repository).checkout('4', { paymentMethod }),
      ).rejects.toMatchObject({ code: 'SIMULATED_CARD_PAYMENT_DISABLED', status: 422 });
      expect(repository.checkout).not.toHaveBeenCalled();
    },
  );

  it('allows the explicit test-only simulated card flow without card details', async () => {
    const repository = {
      checkout: vi.fn().mockResolvedValue({
        id: 10,
        orderNumber: 'LFY-TEST',
        subtotalAmount: '500.00',
        deliveryAmount: '250.00',
        totalAmount: '750.00',
        paymentMethod: 'card',
        paymentStatus: 'paid',
        simulatedPayment: true,
      }),
    };
    const service = createCommerceService(repository, { simulatedCardPaymentsEnabled: true });

    const result = await service.checkout('4', { paymentMethod: 'card' });

    expect(repository.checkout).toHaveBeenCalledWith(
      '4',
      { paymentMethod: 'card' },
      { simulatedCardPayment: true },
    );
    expect(result).toMatchObject({ paymentStatus: 'paid', simulatedPayment: true });
  });

  it('hashes guest tracking credentials before repository access', async () => {
    const repository = {
      guestCheckout: vi.fn().mockResolvedValue({
        id: 11,
        orderNumber: 'LFY-20261123-ABC123',
        subtotalAmount: '500.00',
        deliveryAmount: '250.00',
        totalAmount: '750.00',
        paymentMethod: 'cod',
        paymentStatus: 'pending',
      }),
    };
    const trackingToken = 'a'.repeat(43);

    await createCommerceService(repository).guestCheckout(
      { paymentMethod: 'cod' },
      [{ plantId: '1', quantity: 1 }],
      { idempotencyKey: '123e4567-e89b-42d3-a456-426614174000', trackingToken },
    );

    const access = repository.guestCheckout.mock.calls[0][2];
    expect(access.trackingTokenHash).toBeInstanceOf(Buffer);
    expect(access).not.toHaveProperty('trackingToken');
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

  it('requires support instead of silently cancelling a historical paid online order', async () => {
    const repository = { cancelOrder: vi.fn().mockResolvedValue({ error: 'refund_required' }) };

    await expect(createCommerceService(repository).cancelOrder('4', '10')).rejects.toMatchObject({
      code: 'PAID_ORDER_CANCELLATION_REQUIRES_SUPPORT',
      status: 409,
    });
  });
});
