import { ApplicationError } from '../lib/application-error.js';
import {
  calculateOrderDeliveryEstimate,
  deliveryEstimateFromSnapshot,
} from '../lib/delivery-estimate.js';
import { calculateLineTotal, decimalToMinorUnits, minorUnitsToDecimal } from '../lib/money.js';
import { allowedOrderItemTransitions, deriveOrderStatus } from '../lib/order-status.js';
import { paginationMeta } from '../lib/pagination.js';
import { hashToken } from '../lib/security.js';
import { isProductPurchasable } from '../lib/product-status.js';

const DELIVERY_AMOUNT = '250.00';

function identifiers(value) {
  const result = { ...value };
  for (const key of ['id', 'plant_id', 'nursery_id', 'order_id']) {
    if (result[key] !== undefined && result[key] !== null) result[key] = String(result[key]);
  }
  return result;
}

function productNames(value) {
  if (Array.isArray(value)) return value.map(String);
  if (Buffer.isBuffer(value)) value = value.toString('utf8');
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function cartResponse(items, holidays = []) {
  let subtotal = 0n;
  const serialized = items.map((item) => {
    subtotal += calculateLineTotal(item.price, Number(item.quantity));
    return {
      ...identifiers(item),
      price: String(item.price),
      quantity: Number(item.quantity),
      stock_quantity: Number(item.stock_quantity),
      delivery_min_days: Number(item.delivery_min_days),
      delivery_max_days: Number(item.delivery_max_days),
      available:
        isProductPurchasable(item) &&
        item.nursery_status === 'approved' &&
        Number(item.stock_quantity) >= Number(item.quantity),
    };
  });
  const delivery = items.length ? decimalToMinorUnits(DELIVERY_AMOUNT) : 0n;
  return {
    items: serialized,
    subtotalAmount: minorUnitsToDecimal(subtotal),
    deliveryAmount: minorUnitsToDecimal(delivery),
    totalAmount: minorUnitsToDecimal(subtotal + delivery),
    currency: 'PKR',
    deliveryEstimate: calculateOrderDeliveryEstimate(serialized, { holidays }),
  };
}

function cartMutationError(result) {
  if (result.error === 'not_found') {
    throw new ApplicationError({
      code: 'CART_ITEM_NOT_FOUND',
      message: 'This cart item or plant is no longer available.',
      status: 404,
    });
  }
  if (result.error === 'stock') {
    throw new ApplicationError({
      code: 'INSUFFICIENT_STOCK',
      message: `Only ${result.available} item(s) are currently available.`,
      status: 409,
      details: { available: result.available },
    });
  }
}

function checkoutError(result) {
  if (result.error === 'empty') {
    throw new ApplicationError({ code: 'EMPTY_CART', message: 'Your cart is empty.', status: 409 });
  }
  if (result.error === 'unavailable') {
    throw new ApplicationError({
      code: 'PLANT_UNAVAILABLE',
      message: `${result.plantName} is no longer available. Update your cart to continue.`,
      status: 409,
    });
  }
  if (result.error === 'stock') {
    throw new ApplicationError({
      code: 'INSUFFICIENT_STOCK',
      message: `Only ${result.available} of ${result.plantName} remain. Update your cart to continue.`,
      status: 409,
      details: { available: result.available },
    });
  }
  if (result.error === 'user_not_found') {
    throw new ApplicationError({
      code: 'ACCOUNT_UNAVAILABLE',
      message: 'Your account is no longer available. Sign in again before continuing.',
      status: 403,
    });
  }
  if (result.error === 'idempotency_conflict') {
    throw new ApplicationError({
      code: 'CHECKOUT_REQUEST_CONFLICT',
      message: 'This checkout request could not be verified. Refresh the checkout and try again.',
      status: 409,
    });
  }
}

function orderResult(result) {
  return {
    id: String(result.id),
    orderNumber: result.orderNumber,
    subtotalAmount: result.subtotalAmount,
    deliveryAmount: result.deliveryAmount,
    totalAmount: result.totalAmount,
    paymentMethod: result.paymentMethod,
    paymentStatus: result.paymentStatus,
    deliveryEstimate: result.deliveryEstimate,
    duplicate: Boolean(result.duplicate),
  };
}

export function createCommerceService(repository, { deliveryCalendarRepository } = {}) {
  async function activeHolidays() {
    return (await deliveryCalendarRepository?.listActive()) ?? [];
  }

  return {
    configuration() {
      return { deliveryAmount: DELIVERY_AMOUNT, currency: 'PKR', paymentMethod: 'cod' };
    },
    async quote(requestedItems) {
      const items = await repository.quoteItems(requestedItems);
      if (items.length !== requestedItems.length) {
        throw new ApplicationError({
          code: 'PLANT_UNAVAILABLE',
          message: 'A saved plant is no longer available. Remove it from your cart to continue.',
          status: 409,
        });
      }
      return cartResponse(items, await activeHolidays());
    },
    async wishlist(userId) {
      return (await repository.listWishlist(userId)).map((item) => ({
        ...identifiers(item),
        price: String(item.price),
        stock_quantity: Number(item.stock_quantity),
      }));
    },
    async addWishlist(userId, plantId) {
      if (!(await repository.addWishlist(userId, plantId))) {
        throw new ApplicationError({
          code: 'PLANT_NOT_FOUND',
          message: 'This plant is unavailable or no longer listed.',
          status: 404,
        });
      }
      return { plantId: String(plantId), saved: true };
    },
    async removeWishlist(userId, plantId) {
      await repository.removeWishlist(userId, plantId);
      return { plantId: String(plantId), saved: false };
    },
    async cart(userId) {
      return cartResponse(await repository.getCart(userId), await activeHolidays());
    },
    async addCartItem(userId, plantId, quantity) {
      const result = await repository.addCartItem(userId, plantId, quantity);
      if (result.error) cartMutationError(result);
      return { plantId: String(plantId), quantity: result.quantity };
    },
    async updateCartItem(userId, itemId, quantity) {
      const result = await repository.updateCartItem(userId, itemId, quantity);
      if (result.error) cartMutationError(result);
      return { id: String(itemId), quantity: result.quantity };
    },
    async removeCartItem(userId, itemId) {
      await repository.removeCartItem(userId, itemId);
      return { id: String(itemId), removed: true };
    },
    async checkout(userId, delivery) {
      const result = await repository.checkout(userId, delivery, await activeHolidays());
      if (result.error) checkoutError(result);
      return orderResult(result);
    },
    async guestCheckout(delivery, requestedItems, access) {
      const result = await repository.guestCheckout(
        delivery,
        requestedItems,
        {
          idempotencyKey: access.idempotencyKey,
          trackingTokenHash: hashToken(access.trackingToken),
        },
        await activeHolidays(),
      );
      if (result.error) checkoutError(result);
      return orderResult(result);
    },
    async trackGuestOrder(orderNumberValue, trackingToken) {
      const order = await repository.trackGuestOrder(orderNumberValue, hashToken(trackingToken));
      if (!order) {
        throw new ApplicationError({
          code: 'ORDER_NOT_FOUND',
          message: 'The order number or tracking token is incorrect.',
          status: 404,
        });
      }
      return {
        ...identifiers(order),
        subtotal_amount: String(order.subtotal_amount),
        delivery_amount: String(order.delivery_amount),
        total_amount: String(order.total_amount),
        status: deriveOrderStatus(order.items.map((item) => item.status)),
        items: order.items.map((item) => ({ ...item, quantity: Number(item.quantity) })),
      };
    },
    async claimGuestOrder(userId, orderNumberValue, trackingToken) {
      const result = await repository.claimGuestOrder(
        userId,
        orderNumberValue,
        hashToken(trackingToken),
      );
      if (result.error === 'not_found') {
        throw new ApplicationError({
          code: 'ORDER_NOT_FOUND',
          message: 'The order number or tracking token is incorrect.',
          status: 404,
        });
      }
      if (result.error === 'already_claimed') {
        throw new ApplicationError({
          code: 'ORDER_ALREADY_CLAIMED',
          message: 'This guest order is already linked to another account.',
          status: 409,
        });
      }
      return { id: String(result.id), claimed: true };
    },
    async mergeGuestShopping(userId, cartItems, wishlistPlantIds) {
      const result = await repository.mergeGuestShopping(userId, cartItems, wishlistPlantIds);
      if (result.error) checkoutError(result);
      return result;
    },
    async listOrders(userId, pagination, filters) {
      const result = await repository.listOrders(userId, pagination, filters);
      return {
        items: result.items.map((order) => ({
          ...identifiers(order),
          total_amount: String(order.total_amount),
          item_count: Number(order.item_count),
          product_names: productNames(order.product_names),
          status: deriveOrderStatus(order.item_statuses.split(',')),
          item_statuses: undefined,
        })),
        meta: paginationMeta({ ...pagination, total: result.total }),
      };
    },
    async order(userId, orderId) {
      const order = await repository.getOrder(userId, orderId);
      if (!order) {
        throw new ApplicationError({
          code: 'ORDER_NOT_FOUND',
          message: 'Order not found.',
          status: 404,
        });
      }
      return {
        ...identifiers(order),
        subtotal_amount: String(order.subtotal_amount),
        delivery_amount: String(order.delivery_amount),
        total_amount: String(order.total_amount),
        status: deriveOrderStatus(order.items.map((item) => item.status)),
        items: order.items.map((item) => ({
          ...identifiers(item),
          unit_price_snapshot: String(item.unit_price_snapshot),
          subtotal_amount: String(item.subtotal_amount),
          delivery_amount: String(item.delivery_amount),
          total_amount: String(item.total_amount),
          quantity: Number(item.quantity),
        })),
        history: order.history.map(identifiers),
      };
    },
    async cancelOrder(userId, orderId) {
      const result = await repository.cancelOrder(userId, orderId);
      if (result.error === 'not_found') {
        throw new ApplicationError({
          code: 'ORDER_NOT_FOUND',
          message: 'Order not found.',
          status: 404,
        });
      }
      if (result.error === 'not_cancellable') {
        throw new ApplicationError({
          code: 'ORDER_CANCELLATION_UNAVAILABLE',
          message: 'This order is already being processed and can no longer be cancelled online.',
          status: 409,
        });
      }
      if (result.error === 'refund_required') {
        throw new ApplicationError({
          code: 'PAID_ORDER_CANCELLATION_REQUIRES_SUPPORT',
          message:
            'This previously paid online order cannot be cancelled automatically. Contact support so the refund can be handled safely.',
          status: 409,
        });
      }
      return identifiers(result);
    },
    async listNurseryOrderItems(nurseryId, filters, pagination) {
      const result = await repository.listNurseryOrderItems(nurseryId, filters, pagination);
      return {
        items: result.items.map((item) => ({
          ...identifiers(item),
          unit_price_snapshot: String(item.unit_price_snapshot),
          quantity: Number(item.quantity),
          allowed_statuses: allowedOrderItemTransitions(item.status),
          delivery_estimate: deliveryEstimateFromSnapshot(item),
        })),
        meta: paginationMeta({ ...pagination, total: result.total }),
      };
    },
    async updateOrderItemStatus(input) {
      const result = await repository.updateOrderItemStatus(input);
      if (!result) {
        throw new ApplicationError({
          code: 'ORDER_ITEM_NOT_FOUND',
          message: 'Order item not found or it belongs to another nursery.',
          status: 404,
        });
      }
      return identifiers(result);
    },
  };
}
