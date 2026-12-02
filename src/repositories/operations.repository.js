export function createOperationsRepository(database) {
  return {
    async listNotifications(userId, pagination) {
      const [items] = await database.execute(
        `SELECT id, type, title, body, resource_type, resource_id, is_read, created_at
         FROM notifications
         WHERE user_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT ? OFFSET ?`,
        [userId, pagination.pageSize, pagination.offset],
      );
      const [counts] = await database.execute(
        `SELECT COUNT(*) AS total, SUM(CASE WHEN is_read = FALSE THEN 1 ELSE 0 END) AS unread
         FROM notifications WHERE user_id = ?`,
        [userId],
      );
      return {
        items,
        total: Number(counts[0].total),
        unread: Number(counts[0].unread ?? 0),
      };
    },

    async markNotificationRead(userId, notificationId) {
      const [result] = await database.execute(
        'UPDATE notifications SET is_read = TRUE WHERE id = ? AND user_id = ?',
        [notificationId, userId],
      );
      return result.affectedRows > 0;
    },

    async markAllNotificationsRead(userId) {
      const [result] = await database.execute(
        'UPDATE notifications SET is_read = TRUE WHERE user_id = ? AND is_read = FALSE',
        [userId],
      );
      return result.affectedRows;
    },

    async nurseryReport(nurseryId, periodDays) {
      const [summaryRows] = await database.execute(
        `SELECT
           (SELECT COUNT(*) FROM plants
             WHERE nursery_id = ? AND status = 'active' AND is_admin_suspended = FALSE) AS active_listings,
           (SELECT COUNT(*) FROM plants
             WHERE nursery_id = ? AND status = 'active' AND is_admin_suspended = FALSE
               AND stock_quantity <= low_stock_threshold) AS low_stock,
           (SELECT COUNT(*) FROM order_items oi
             INNER JOIN orders o ON o.id = oi.order_id
             WHERE oi.nursery_id = ?
               AND (o.payment_method = 'cod' OR o.payment_status = 'paid')
               AND oi.created_at >= DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL ? DAY)) AS order_items,
           (SELECT COALESCE(SUM(oi.unit_price_snapshot * oi.quantity), 0) FROM order_items oi
             INNER JOIN orders o ON o.id = oi.order_id
             WHERE oi.nursery_id = ? AND oi.status = 'delivered'
               AND (o.payment_method = 'cod' OR o.payment_status = 'paid')
               AND oi.created_at >= DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL ? DAY)) AS delivered_revenue`,
        [nurseryId, nurseryId, nurseryId, periodDays, nurseryId, periodDays],
      );
      const [dailyRows] = await database.execute(
        `SELECT DATE(oi.updated_at) AS date,
                COUNT(*) AS delivered_items,
                SUM(unit_price_snapshot * quantity) AS revenue
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE oi.nursery_id = ? AND oi.status = 'delivered'
           AND (o.payment_method = 'cod' OR o.payment_status = 'paid')
           AND oi.updated_at >= DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL ? DAY)
         GROUP BY DATE(oi.updated_at)
         ORDER BY date`,
        [nurseryId, periodDays],
      );
      return { summary: summaryRows[0], daily: dailyRows };
    },
  };
}
