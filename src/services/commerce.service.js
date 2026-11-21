import { ApplicationError } from '../lib/application-error.js';
import { calculateLineTotal, minorUnitsToDecimal } from '../lib/money.js';
import { deriveOrderStatus } from '../lib/order-status.js';
import { paginationMeta } from '../lib/pagination.js';

function identifiers(value) {
  const result = { ...value };
  for (const key of ['id', 'plant_id', 'nursery_id', 'order_id']) {
    if (result[key] !== undefined && result[key] !== null) result[key] = String(result[key]);
  }
  return result;
}

function cartResponse(items) {
  let total = 0n;
  const serialized = items.map((item) => {
    total += calculateLineTotal(item.price, Number(item.quantity));
    return {
      ...identifiers(item),
      price: String(item.price),
      quantity: Number(item.quantity),
      stock_quantity: Number(item.stock_quantity),
      available:
        item.status === 'active' &&
        item.nursery_status === 'approved' &&
        Number(item.stock_quantity) >= Number(item.quantity),
    };
  });
  return { items: serialized, totalAmount: minorUnitsToDecimal(total), currency: 'PKR' };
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

const unavailablePaymentService = {
  publicConfiguration: () => ({
    cardAvailable: false,
    gateway: 'PayFast',
    mode: 'sandbox',
    supportedCards: ['Visa', 'Mastercard'],
    message: 'Card checkout requires PayFast merchant onboarding and environment credentials.',
  }),
  assertConfigured() {
    throw new ApplicationError({
      code: 'PAYFAST_NOT_CONFIGURED',
      message:
        'Card checkout is unavailable until PayFast merchant credentials are configured by the site administrator.',
      status: 503,
    });
  },
};

export function createCommerceService(repository, paymentService = unavailablePaymentService) {
  return {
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
      return cartResponse(await repository.getCart(userId));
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
      if (delivery.paymentMethod === 'card') paymentService.assertConfigured();
      const result = await repository.checkout(userId, delivery);
      if (result.error === 'empty') {
        throw new ApplicationError({
          code: 'EMPTY_CART',
          message: 'Your cart is empty.',
          status: 409,
        });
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
          message: 'Your account is no longer available. Sign in again before checking out.',
          status: 403,
        });
      }
      const response = {
        id: String(result.id),
        orderNumber: result.orderNumber,
        totalAmount: result.totalAmount,
        paymentMethod: result.paymentMethod,
        paymentStatus: result.paymentStatus,
      };
      if (delivery.paymentMethod === 'card') {
        response.payment = await paymentService.initiate({
          id: result.id,
          orderNumber: result.orderNumber,
          totalAmount: result.totalAmount,
          currency: result.currency,
          phone: result.phone,
          customerEmail: result.customerEmail,
        });
      }
      return response;
    },
    paymentConfiguration() {
      return paymentService.publicConfiguration();
    },
    async retryPayment(userId, orderId) {
      return { payment: await paymentService.retry(userId, orderId) };
    },
    async cancelPayment(userId, orderId) {
      return paymentService.cancel(userId, orderId);
    },
    async listOrders(userId, pagination) {
      const result = await repository.listOrders(userId, pagination);
      return {
        items: result.items.map((order) => ({
          ...identifiers(order),
          total_amount: String(order.total_amount),
          item_count: Number(order.item_count),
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
            'This paid card order cannot be cancelled automatically. Contact support so the refund can be handled safely.',
          status: 409,
        });
      }
      return identifiers(result);
    },
    async listNurseryOrderItems(nurseryId, status, pagination) {
      const result = await repository.listNurseryOrderItems(nurseryId, status, pagination);
      return {
        items: result.items.map((item) => ({
          ...identifiers(item),
          unit_price_snapshot: String(item.unit_price_snapshot),
          quantity: Number(item.quantity),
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
