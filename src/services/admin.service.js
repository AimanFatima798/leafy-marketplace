import { ApplicationError } from '../lib/application-error.js';
import { deliveryEstimateFromSnapshot } from '../lib/delivery-estimate.js';
import { paginationMeta } from '../lib/pagination.js';
import { createUniqueSlug } from '../lib/slug.js';
import { deriveOrderStatus } from '../lib/order-status.js';
import { PLATFORM_COMMISSION_PERCENT } from '../lib/platform-commission.js';
import {
  deriveProductStatus,
  isAdminSuspended,
  ownerPublicationStatus,
} from '../lib/product-status.js';

function serializeIds(value) {
  const result = { ...value };
  for (const key of [
    'id',
    'owner_id',
    'customer_id',
    'order_id',
    'order_item_id',
    'plant_id',
    'nursery_id',
  ]) {
    if (result[key] !== undefined) result[key] = String(result[key]);
  }
  if (result.plant_count !== undefined) result.plant_count = Number(result.plant_count);
  return result;
}

export function createAdminService(repository, { deliveryCalendarRepository } = {}) {
  return {
    async listNurseries(filters, pagination) {
      const result = await repository.listNurseries({ ...filters, ...pagination });
      return {
        items: result.items.map(serializeIds),
        meta: paginationMeta({ ...pagination, total: result.total }),
      };
    },
    async reviewNursery(input) {
      const result = await repository.reviewNursery(input);
      if (!result) {
        throw new ApplicationError({
          code: 'NURSERY_NOT_FOUND',
          message: 'Nursery application not found.',
          status: 404,
        });
      }
      return serializeIds(result);
    },
    async listCategories() {
      return (await repository.listCategories()).map(serializeIds);
    },
    async listDeliveryHolidays() {
      return ((await deliveryCalendarRepository?.listAll()) ?? []).map((holiday) => ({
        ...serializeIds(holiday),
        recurring_month: holiday.recurring_month === null ? null : Number(holiday.recurring_month),
        recurring_day: holiday.recurring_day === null ? null : Number(holiday.recurring_day),
        holiday_date:
          typeof holiday.holiday_date === 'string'
            ? holiday.holiday_date.slice(0, 10)
            : (holiday.holiday_date?.toISOString().slice(0, 10) ?? null),
        is_active: Boolean(holiday.is_active),
      }));
    },
    async createDeliveryHoliday(input) {
      try {
        return serializeIds(await deliveryCalendarRepository.create(input));
      } catch (error) {
        if (error?.code === 'ER_DUP_ENTRY') {
          throw new ApplicationError({
            code: 'DELIVERY_HOLIDAY_EXISTS',
            message: 'A delivery holiday already exists on that date.',
            status: 409,
          });
        }
        throw error;
      }
    },
    async setDeliveryHolidayActive(holidayId, isActive) {
      if (!(await deliveryCalendarRepository?.setActive(holidayId, isActive))) {
        throw new ApplicationError({
          code: 'DELIVERY_HOLIDAY_NOT_FOUND',
          message: 'Delivery holiday not found.',
          status: 404,
        });
      }
      return { id: String(holidayId), isActive };
    },
    async createCategory(input) {
      try {
        return serializeIds(
          await repository.createCategory({ ...input, slug: createUniqueSlug(input.name) }),
        );
      } catch (error) {
        if (error?.code === 'ER_DUP_ENTRY') {
          throw new ApplicationError({
            code: 'CATEGORY_EXISTS',
            message: 'A category with this name already exists.',
            status: 409,
          });
        }
        throw error;
      }
    },
    async updateCategory(categoryId, updates) {
      if (!(await repository.updateCategory(categoryId, updates))) {
        throw new ApplicationError({
          code: 'CATEGORY_NOT_FOUND',
          message: 'Category not found.',
          status: 404,
        });
      }
      return { id: String(categoryId), ...updates };
    },
    async listUsers(filters, pagination) {
      const result = await repository.listUsers({ ...filters, ...pagination });
      return {
        items: result.items.map(serializeIds),
        meta: paginationMeta({ ...pagination, total: result.total }),
      };
    },
    async updateUserStatus(input) {
      if (String(input.userId) === String(input.actorId)) {
        throw new ApplicationError({
          code: 'SELF_SUSPENSION_FORBIDDEN',
          message: 'You cannot change the status of your own admin account.',
          status: 409,
        });
      }
      const result = await repository.updateUserStatus(input);
      if (!result) {
        throw new ApplicationError({
          code: 'USER_NOT_FOUND',
          message: 'User not found.',
          status: 404,
        });
      }
      return serializeIds(result);
    },
    async moderatePlant(input) {
      const result = await repository.moderatePlant(input);
      if (!result) {
        throw new ApplicationError({
          code: 'PLANT_NOT_FOUND',
          message: 'Plant not found.',
          status: 404,
        });
      }
      if (result.invalidState) {
        throw new ApplicationError({
          code: 'INVALID_PLANT_MODERATION',
          message: `This product cannot be changed from ${result.currentStatus}.`,
          status: 409,
        });
      }
      return serializeIds(result);
    },
    async listPlants(filters, pagination) {
      const result = await repository.listPlants({ ...filters, ...pagination });
      return {
        items: result.items.map((plant) => ({
          ...serializeIds(plant),
          price: String(plant.price),
          stock_quantity: Number(plant.stock_quantity),
          publication_status: ownerPublicationStatus(plant),
          is_admin_suspended: isAdminSuspended(plant),
          status: deriveProductStatus(plant),
        })),
        meta: paginationMeta({ ...pagination, total: result.total }),
      };
    },
    async listOrders(filters, pagination) {
      const result = await repository.listOrders({ ...filters, ...pagination });
      return {
        items: result.items.map((order) => ({
          ...serializeIds(order),
          total_amount: String(order.total_amount),
          item_count: Number(order.item_count),
          status: deriveOrderStatus(order.item_statuses.split(',')),
          item_statuses: undefined,
        })),
        meta: paginationMeta({ ...pagination, total: result.total }),
      };
    },
    async order(orderId) {
      const order = await repository.getOrder(orderId);
      if (!order) {
        throw new ApplicationError({
          code: 'ORDER_NOT_FOUND',
          message: 'Order not found.',
          status: 404,
        });
      }
      return {
        ...serializeIds(order),
        subtotal_amount: String(order.subtotal_amount),
        delivery_amount: String(order.delivery_amount),
        total_amount: String(order.total_amount),
        delivery_estimate: deliveryEstimateFromSnapshot(order),
        status: deriveOrderStatus(order.items.map((item) => item.status)),
        items: order.items.map((item) => ({
          ...serializeIds(item),
          unit_price_snapshot: String(item.unit_price_snapshot),
          quantity: Number(item.quantity),
        })),
        history: order.history.map(serializeIds),
      };
    },
    async reports() {
      const result = await repository.reports();
      return {
        customers: Number(result.customers),
        approvedNurseries: Number(result.approved_nurseries),
        activeProducts: Number(result.active_products),
        orders: Number(result.orders),
        commissionRate: PLATFORM_COMMISSION_PERCENT,
        platformRevenue: String(result.platform_revenue),
        nurseryCommissions: result.nursery_commissions.map((row) => ({
          nurseryId: String(row.nursery_id),
          nurseryName: row.nursery_name,
          deliveredOrders: Number(row.delivered_orders),
          deliveredUnits: Number(row.delivered_units),
          platformCharge: String(row.platform_charge),
        })),
      };
    },
  };
}
