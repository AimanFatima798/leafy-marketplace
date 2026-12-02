import { PLATFORM_COMMISSION_RATE } from '../lib/platform-commission.js';
import { isAdminSuspended, ownerPublicationStatus } from '../lib/product-status.js';

const orderStatusConditions = {
  active: `EXISTS (
    SELECT 1 FROM order_items status_oi
    WHERE status_oi.order_id = o.id
      AND status_oi.status IN ('pending', 'confirmed', 'packed', 'shipped')
  )`,
  delivered: `NOT EXISTS (
    SELECT 1 FROM order_items status_oi
    WHERE status_oi.order_id = o.id
      AND status_oi.status IN ('pending', 'confirmed', 'packed', 'shipped')
  ) AND EXISTS (
    SELECT 1 FROM order_items delivered_oi
    WHERE delivered_oi.order_id = o.id AND delivered_oi.status = 'delivered'
  )`,
  cancelled: `NOT EXISTS (
    SELECT 1 FROM order_items status_oi
    WHERE status_oi.order_id = o.id AND status_oi.status <> 'cancelled'
  )`,
};

const qualifyingDeliveredSale = `oi.status = 'delivered'
  AND (o.payment_method = 'cod' OR o.payment_status = 'paid')
  AND NOT EXISTS (
    SELECT 1 FROM payment_transactions pt
    WHERE pt.order_id = o.id AND pt.provider = 'simulation'
  )`;

export function createAdminRepository(database) {
  return {
    async listNurseries({ status, search, pageSize, offset }) {
      const conditions = [];
      const parameters = [];
      if (status) {
        conditions.push('n.approval_status = ?');
        parameters.push(status);
      }
      if (search) {
        conditions.push('(n.name LIKE ? OR u.email LIKE ?)');
        parameters.push(`%${search}%`, `%${search}%`);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const [items] = await database.execute(
        `SELECT n.id, n.name, n.slug, n.description, n.contact_phone, n.service_area,
                n.approval_status, n.rejection_reason, n.reviewed_at, n.created_at,
                u.id AS owner_id, u.name AS owner_name, u.email AS owner_email
         FROM nurseries n
         INNER JOIN users u ON u.id = n.owner_user_id
         ${where}
         ORDER BY n.created_at DESC, n.id DESC
         LIMIT ? OFFSET ?`,
        [...parameters, pageSize, offset],
      );
      const [countRows] = await database.execute(
        `SELECT COUNT(*) AS total
         FROM nurseries n
         INNER JOIN users u ON u.id = n.owner_user_id
         ${where}`,
        parameters,
      );
      return { items, total: Number(countRows[0].total) };
    },

    async reviewNursery({ nurseryId, decision, reason, reviewerId, ipAddress }) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT n.id, n.owner_user_id, n.approval_status, n.name
           FROM nurseries n
           WHERE n.id = ?
           LIMIT 1
           FOR UPDATE`,
          [nurseryId],
        );
        const nursery = rows[0];
        if (!nursery) {
          await connection.rollback();
          return null;
        }
        await connection.execute(
          `UPDATE nurseries
           SET approval_status = ?, rejection_reason = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP(3)
           WHERE id = ?`,
          [decision, reason ?? null, reviewerId, nurseryId],
        );
        await connection.execute(
          `INSERT INTO notifications (user_id, type, title, body, resource_type, resource_id)
           VALUES (?, 'nursery_review', ?, ?, 'nursery', ?)`,
          [
            nursery.owner_user_id,
            decision === 'approved' ? 'Your nursery was approved' : 'Nursery application update',
            decision === 'approved'
              ? `${nursery.name} can now publish plant listings.`
              : `Your application for ${nursery.name} was not approved. ${reason}`,
            nurseryId,
          ],
        );
        await connection.execute(
          `INSERT INTO audit_logs
             (actor_user_id, action, entity_type, entity_id, metadata, ip_address)
           VALUES (?, 'nursery.review', 'nursery', ?, ?, ?)`,
          [
            reviewerId,
            nurseryId,
            JSON.stringify({ from: nursery.approval_status, to: decision }),
            ipAddress,
          ],
        );
        await connection.commit();
        return { id: nurseryId, status: decision };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async listCategories() {
      const [rows] = await database.execute(
        `SELECT c.id, c.name, c.slug, c.description, c.is_active, c.created_at,
                COUNT(p.id) AS plant_count
         FROM categories c
         LEFT JOIN plants p ON p.category_id = c.id
         GROUP BY c.id
         ORDER BY c.name`,
      );
      return rows;
    },

    async createCategory({ name, slug, description }) {
      const [result] = await database.execute(
        'INSERT INTO categories (name, slug, description) VALUES (?, ?, ?)',
        [name, slug, description ?? null],
      );
      return { id: result.insertId, name, slug, description: description ?? null, is_active: 1 };
    },

    async updateCategory(categoryId, updates) {
      const columns = { name: 'name', description: 'description', isActive: 'is_active' };
      const entries = Object.entries(updates).filter(([key]) => columns[key]);
      const [result] = await database.execute(
        `UPDATE categories SET ${entries.map(([key]) => `${columns[key]} = ?`).join(', ')} WHERE id = ?`,
        [...entries.map(([, value]) => value), categoryId],
      );
      return result.affectedRows > 0;
    },

    async listUsers({ role, status, search, pageSize, offset }) {
      const conditions = [];
      const parameters = [];
      if (role) {
        conditions.push('role = ?');
        parameters.push(role);
      }
      if (status) {
        conditions.push('status = ?');
        parameters.push(status);
      }
      if (search) {
        conditions.push('(name LIKE ? OR email LIKE ?)');
        parameters.push(`%${search}%`, `%${search}%`);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const [items] = await database.execute(
        `SELECT id, name, email, role, status, created_at
         FROM users ${where}
         ORDER BY created_at DESC, id DESC
         LIMIT ? OFFSET ?`,
        [...parameters, pageSize, offset],
      );
      const [countRows] = await database.execute(
        `SELECT COUNT(*) AS total FROM users ${where}`,
        parameters,
      );
      return { items, total: Number(countRows[0].total) };
    },

    async updateUserStatus({ userId, status, actorId, ipAddress }) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          'SELECT id, status FROM users WHERE id = ? LIMIT 1 FOR UPDATE',
          [userId],
        );
        const user = rows[0];
        if (!user) {
          await connection.rollback();
          return null;
        }
        await connection.execute('UPDATE users SET status = ? WHERE id = ?', [status, userId]);
        if (status === 'suspended') {
          await connection.execute(
            `UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP(3)
             WHERE user_id = ? AND revoked_at IS NULL`,
            [userId],
          );
        }
        await connection.execute(
          `INSERT INTO audit_logs
             (actor_user_id, action, entity_type, entity_id, metadata, ip_address)
           VALUES (?, 'user.status_changed', 'user', ?, ?, ?)`,
          [actorId, userId, JSON.stringify({ from: user.status, to: status }), ipAddress],
        );
        await connection.commit();
        return { id: userId, status };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async moderatePlant({ plantId, status, actorId, ipAddress }) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT id, status, is_admin_suspended, nursery_id
           FROM plants WHERE id = ? LIMIT 1 FOR UPDATE`,
          [plantId],
        );
        const plant = rows[0];
        if (!plant) {
          await connection.rollback();
          return null;
        }
        const shouldSuspend = status === 'suspended';
        const currentlySuspended = isAdminSuspended(plant);
        const publicationStatus = ownerPublicationStatus(plant);
        if (publicationStatus !== 'active' || shouldSuspend === currentlySuspended) {
          await connection.rollback();
          return {
            invalidState: true,
            currentStatus: currentlySuspended ? 'suspended' : plant.status,
          };
        }
        await connection.execute(
          `UPDATE plants
           SET status = ?,
               is_admin_suspended = ?,
               admin_suspended_at = ?,
               admin_suspended_by = ?
           WHERE id = ?`,
          [
            publicationStatus,
            shouldSuspend,
            shouldSuspend ? new Date() : null,
            shouldSuspend ? actorId : null,
            plantId,
          ],
        );
        await connection.execute(
          `INSERT INTO audit_logs
             (actor_user_id, action, entity_type, entity_id, metadata, ip_address)
           VALUES (?, 'plant.moderated', 'plant', ?, ?, ?)`,
          [
            actorId,
            plantId,
            JSON.stringify({ from: currentlySuspended ? 'suspended' : 'active', to: status }),
            ipAddress,
          ],
        );
        await connection.commit();
        return { id: plantId, status };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async listPlants({ status, search, pageSize, offset }) {
      const conditions = [
        "(p.status = 'active' OR (p.status = 'suspended' AND p.is_admin_suspended = TRUE))",
      ];
      const parameters = [];
      if (status === 'active') conditions.push('p.is_admin_suspended = FALSE');
      if (status === 'suspended') conditions.push('p.is_admin_suspended = TRUE');
      if (search) {
        conditions.push('(p.name LIKE ? OR n.name LIKE ?)');
        parameters.push(`%${search}%`, `%${search}%`);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const [items] = await database.execute(
        `SELECT p.id, p.name, p.slug, p.price, p.currency, p.stock_quantity, p.status,
                p.is_admin_suspended, p.admin_suspended_at,
                p.created_at, n.name AS nursery_name, c.name AS category_name
         FROM plants p
         INNER JOIN nurseries n ON n.id = p.nursery_id
         INNER JOIN categories c ON c.id = p.category_id
         ${where}
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT ? OFFSET ?`,
        [...parameters, pageSize, offset],
      );
      const [countRows] = await database.execute(
        `SELECT COUNT(*) AS total FROM plants p
         INNER JOIN nurseries n ON n.id = p.nursery_id ${where}`,
        parameters,
      );
      return { items, total: Number(countRows[0].total) };
    },

    async listOrders({ statusGroup, paymentStatus, search, pageSize, offset }) {
      const conditions = [
        'EXISTS (SELECT 1 FROM order_items list_oi WHERE list_oi.order_id = o.id)',
      ];
      const parameters = [];
      if (orderStatusConditions[statusGroup]) {
        conditions.push(orderStatusConditions[statusGroup]);
      }
      if (paymentStatus) {
        conditions.push('o.payment_status = ?');
        parameters.push(paymentStatus);
      }
      if (search) {
        conditions.push(`(
          o.order_number LIKE ? OR COALESCE(u.name, o.delivery_name) LIKE ? OR
          COALESCE(u.email, '') LIKE ? OR
          EXISTS (
            SELECT 1 FROM order_items search_oi
            INNER JOIN nurseries search_n ON search_n.id = search_oi.nursery_id
            WHERE search_oi.order_id = o.id AND search_n.name LIKE ?
          )
        )`);
        parameters.push(...Array(4).fill(`%${search}%`));
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const [items] = await database.execute(
        `SELECT o.id, o.order_number, o.total_amount, o.currency, o.payment_method,
                o.payment_status, o.created_at,
                COALESCE(u.name, o.delivery_name, 'Guest customer') AS customer_name,
                COALESCE(u.email, 'Guest checkout') AS customer_email,
                (
                  SELECT GROUP_CONCAT(DISTINCT item_nursery.name ORDER BY item_nursery.name SEPARATOR ', ')
                  FROM order_items nursery_item
                  INNER JOIN nurseries item_nursery ON item_nursery.id = nursery_item.nursery_id
                  WHERE nursery_item.order_id = o.id
                ) AS nursery_names,
                (
                  SELECT GROUP_CONCAT(status_item.status ORDER BY status_item.id)
                  FROM order_items status_item
                  WHERE status_item.order_id = o.id
                ) AS item_statuses,
                (
                  SELECT SUM(quantity_item.quantity)
                  FROM order_items quantity_item
                  WHERE quantity_item.order_id = o.id
                ) AS item_count
         FROM orders o
         LEFT JOIN users u ON u.id = o.user_id
         ${where}
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT ? OFFSET ?`,
        [...parameters, pageSize, offset],
      );
      const [countRows] = await database.execute(
        `SELECT COUNT(*) AS total
         FROM orders o
         LEFT JOIN users u ON u.id = o.user_id
         ${where}`,
        parameters,
      );
      return { items, total: Number(countRows[0].total) };
    },

    async getOrder(orderId) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [orders] = await connection.execute(
          `SELECT o.id, o.order_number, o.delivery_name, o.phone, o.address_snapshot,
                  o.subtotal_amount, o.delivery_amount, o.total_amount, o.currency,
                  o.payment_method, o.payment_status, o.delivery_min_days_snapshot,
                  o.delivery_max_days_snapshot, o.estimated_delivery_start_date,
                  o.estimated_delivery_end_date, o.delivery_estimate_basis,
                  o.created_at, o.updated_at,
                  (
                    SELECT pt.provider FROM payment_transactions pt
                    WHERE pt.order_id = o.id AND pt.status = 'paid'
                    ORDER BY pt.verified_at DESC, pt.id DESC LIMIT 1
                  ) AS payment_provider,
                  u.id AS customer_id,
                  COALESCE(u.name, o.delivery_name, 'Guest customer') AS customer_name,
                  COALESCE(u.email, 'Guest checkout') AS customer_email
           FROM orders o
           LEFT JOIN users u ON u.id = o.user_id
           WHERE o.id = ? LIMIT 1`,
          [orderId],
        );
        if (!orders[0]) {
          await connection.rollback();
          return null;
        }
        const [items] = await connection.execute(
          `SELECT oi.id, oi.plant_id, oi.nursery_id, oi.product_name_snapshot,
                  oi.unit_price_snapshot, oi.quantity, oi.status, oi.created_at, oi.updated_at,
                  n.name AS nursery_name
           FROM order_items oi
           INNER JOIN nurseries n ON n.id = oi.nursery_id
           WHERE oi.order_id = ?
           ORDER BY oi.id`,
          [orderId],
        );
        const [history] = await connection.execute(
          `SELECT h.id, h.order_item_id, h.old_status, h.new_status, h.note, h.changed_at,
                  oi.product_name_snapshot,
                  COALESCE(u.name, 'Guest checkout') AS changed_by_name
           FROM order_item_status_history h
           INNER JOIN order_items oi ON oi.id = h.order_item_id
           LEFT JOIN users u ON u.id = h.changed_by
           WHERE oi.order_id = ?
           ORDER BY h.changed_at, h.id`,
          [orderId],
        );
        await connection.commit();
        return { ...orders[0], items, history };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async reports() {
      const [rows] = await database.query(
        `SELECT
           (SELECT COUNT(*) FROM users WHERE role = 'customer' AND status = 'active') AS customers,
           (SELECT COUNT(*) FROM nurseries WHERE approval_status = 'approved') AS approved_nurseries,
           (SELECT COUNT(*) FROM plants
              WHERE status = 'active' AND is_admin_suspended = FALSE) AS active_products,
           (SELECT COUNT(*) FROM orders) AS orders,
           (SELECT COALESCE(SUM(ROUND(oi.unit_price_snapshot * oi.quantity * ?, 2)), 0)
              FROM order_items oi
              INNER JOIN orders o ON o.id = oi.order_id
              WHERE ${qualifyingDeliveredSale}) AS platform_revenue`,
        [PLATFORM_COMMISSION_RATE],
      );
      const [nurseryCommissions] = await database.query(
        `SELECT n.id AS nursery_id, n.name AS nursery_name,
                COUNT(DISTINCT oi.order_id) AS delivered_orders,
                SUM(oi.quantity) AS delivered_units,
                SUM(ROUND(oi.unit_price_snapshot * oi.quantity * ?, 2)) AS platform_charge
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         INNER JOIN nurseries n ON n.id = oi.nursery_id
         WHERE ${qualifyingDeliveredSale}
         GROUP BY n.id, n.name
         ORDER BY platform_charge DESC, n.name ASC`,
        [PLATFORM_COMMISSION_RATE],
      );
      return { ...rows[0], nursery_commissions: nurseryCommissions };
    },
  };
}
