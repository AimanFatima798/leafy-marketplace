import { ApplicationError } from '../lib/application-error.js';
import { paginationMeta } from '../lib/pagination.js';

export function createOperationsService(repository) {
  return {
    async notifications(userId, pagination) {
      const result = await repository.listNotifications(userId, pagination);
      return {
        items: result.items.map((item) => ({
          ...item,
          id: String(item.id),
          resource_id: item.resource_id ? String(item.resource_id) : null,
          is_read: Boolean(item.is_read),
        })),
        meta: { ...paginationMeta({ ...pagination, total: result.total }), unread: result.unread },
      };
    },
    async markNotificationRead(userId, id) {
      if (!(await repository.markNotificationRead(userId, id))) {
        throw new ApplicationError({
          code: 'NOTIFICATION_NOT_FOUND',
          message: 'Notification not found.',
          status: 404,
        });
      }
      return { id: String(id), isRead: true };
    },
    async markAllNotificationsRead(userId) {
      return { updated: Number(await repository.markAllNotificationsRead(userId)) };
    },
    async nurseryReport(nurseryId, periodDays) {
      const report = await repository.nurseryReport(nurseryId, periodDays);
      return {
        periodDays,
        summary: {
          activeListings: Number(report.summary.active_listings),
          lowStock: Number(report.summary.low_stock),
          orderItems: Number(report.summary.order_items),
          deliveredRevenue: String(report.summary.delivered_revenue),
        },
        daily: report.daily.map((row) => ({
          date: row.date,
          deliveredItems: Number(row.delivered_items),
          revenue: String(row.revenue),
        })),
      };
    },
  };
}
