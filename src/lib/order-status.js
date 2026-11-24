import { ApplicationError } from './application-error.js';

const ALLOWED_TRANSITIONS = {
  pending: new Set(['confirmed', 'packed', 'shipped', 'delivered', 'cancelled']),
  confirmed: new Set(['packed', 'shipped', 'delivered', 'cancelled']),
  packed: new Set(['shipped', 'delivered']),
  shipped: new Set(['delivered']),
  delivered: new Set(),
  cancelled: new Set(),
};

export function allowedOrderItemTransitions(currentStatus) {
  return [...(ALLOWED_TRANSITIONS[currentStatus] ?? [])];
}

export function assertOrderItemTransition(currentStatus, nextStatus) {
  if (!ALLOWED_TRANSITIONS[currentStatus]?.has(nextStatus)) {
    throw new ApplicationError({
      code: 'INVALID_ORDER_STATUS_TRANSITION',
      message: `An item cannot move from ${currentStatus} to ${nextStatus}.`,
      status: 409,
    });
  }
}

export function deriveOrderStatus(statuses) {
  if (statuses.length === 0) return 'pending';
  if (statuses.every((status) => status === 'cancelled')) return 'cancelled';
  if (statuses.every((status) => ['delivered', 'cancelled'].includes(status))) return 'delivered';
  if (statuses.some((status) => status === 'shipped')) return 'shipped';
  if (statuses.some((status) => status === 'packed')) return 'packed';
  if (statuses.some((status) => status === 'confirmed')) return 'confirmed';
  return 'pending';
}
