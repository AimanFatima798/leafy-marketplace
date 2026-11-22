import { calculateLineTotal, minorUnitsToDecimal } from '../lib/money.js';
import { assertOrderItemTransition } from '../lib/order-status.js';
import { createOpaqueToken } from '../lib/security.js';

function orderNumber() {
  const date = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  return `LFY-${date}-${createOpaqueToken(6).toUpperCase()}`;
}

const cartSelect = `
  SELECT ci.id, ci.quantity, p.id AS plant_id, p.slug, p.name, p.price, p.currency,
         p.stock_quantity, p.status, n.id AS nursery_id, n.name AS nursery_name,
         n.approval_status AS nursery_status,
         (SELECT pi.image_url FROM plant_images pi WHERE pi.plant_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image_url
  FROM carts c
  INNER JOIN cart_items ci ON ci.cart_id = c.id
  INNER JOIN plants p ON p.id = ci.plant_id
  INNER JOIN nurseries n ON n.id = p.nursery_id
  WHERE c.user_id = ?
  ORDER BY ci.created_at, ci.id`;

export function createCommerceRepository(database) {
  return {
    async listWishlist(userId) {
      const [rows] = await database.execute(
        `SELECT w.id, w.created_at, p.id AS plant_id, p.slug, p.name, p.price, p.currency,
                p.stock_quantity, n.name AS nursery_name,
                (SELECT pi.image_url FROM plant_images pi WHERE pi.plant_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image_url
         FROM wishlist_items w
         INNER JOIN plants p ON p.id = w.plant_id AND p.status = 'active'
         INNER JOIN nurseries n ON n.id = p.nursery_id AND n.approval_status = 'approved'
         WHERE w.user_id = ?
         ORDER BY w.created_at DESC`,
        [userId],
      );
      return rows;
    },

    async addWishlist(userId, plantId) {
      const [plants] = await database.execute(
        `SELECT p.id FROM plants p
         INNER JOIN nurseries n ON n.id = p.nursery_id
         WHERE p.id = ? AND p.status = 'active' AND n.approval_status = 'approved'
         LIMIT 1`,
        [plantId],
      );
      if (!plants[0]) return false;
      await database.execute(
        `INSERT INTO wishlist_items (user_id, plant_id) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE created_at = created_at`,
        [userId, plantId],
      );
      return true;
    },

    async removeWishlist(userId, plantId) {
      const [result] = await database.execute(
        'DELETE FROM wishlist_items WHERE user_id = ? AND plant_id = ?',
        [userId, plantId],
      );
      return result.affectedRows > 0;
    },

    async getCart(userId, connection = database) {
      const [rows] = await connection.execute(cartSelect, [userId]);
      return rows;
    },

    async addCartItem(userId, plantId, quantity) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [plantRows] = await connection.execute(
          `SELECT p.id, p.stock_quantity
           FROM plants p
           INNER JOIN nurseries n ON n.id = p.nursery_id
           WHERE p.id = ? AND p.status = 'active' AND n.approval_status = 'approved'
           LIMIT 1
           FOR UPDATE`,
          [plantId],
        );
        const plant = plantRows[0];
        if (!plant) {
          await connection.rollback();
          return { error: 'not_found' };
        }
        const [cartRows] = await connection.execute(
          'SELECT id FROM carts WHERE user_id = ? LIMIT 1',
          [userId],
        );
        let cartId = cartRows[0]?.id;
        if (!cartId) {
          const [cartResult] = await connection.execute('INSERT INTO carts (user_id) VALUES (?)', [
            userId,
          ]);
          cartId = cartResult.insertId;
        }
        const [itemRows] = await connection.execute(
          'SELECT id, quantity FROM cart_items WHERE cart_id = ? AND plant_id = ? LIMIT 1 FOR UPDATE',
          [cartId, plantId],
        );
        const nextQuantity = Number(itemRows[0]?.quantity ?? 0) + quantity;
        if (nextQuantity > Number(plant.stock_quantity)) {
          await connection.rollback();
          return { error: 'stock', available: Number(plant.stock_quantity) };
        }
        if (itemRows[0]) {
          await connection.execute('UPDATE cart_items SET quantity = ? WHERE id = ?', [
            nextQuantity,
            itemRows[0].id,
          ]);
        } else {
          await connection.execute(
            'INSERT INTO cart_items (cart_id, plant_id, quantity) VALUES (?, ?, ?)',
            [cartId, plantId, quantity],
          );
        }
        await connection.commit();
        return { quantity: nextQuantity };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async updateCartItem(userId, itemId, quantity) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT ci.id, p.stock_quantity
           FROM cart_items ci
           INNER JOIN carts c ON c.id = ci.cart_id
           INNER JOIN plants p ON p.id = ci.plant_id
           WHERE ci.id = ? AND c.user_id = ?
           LIMIT 1
           FOR UPDATE`,
          [itemId, userId],
        );
        const item = rows[0];
        if (!item) {
          await connection.rollback();
          return { error: 'not_found' };
        }
        if (quantity > Number(item.stock_quantity)) {
          await connection.rollback();
          return { error: 'stock', available: Number(item.stock_quantity) };
        }
        await connection.execute('UPDATE cart_items SET quantity = ? WHERE id = ?', [
          quantity,
          itemId,
        ]);
        await connection.commit();
        return { quantity };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async removeCartItem(userId, itemId) {
      const [result] = await database.execute(
        `DELETE ci FROM cart_items ci
         INNER JOIN carts c ON c.id = ci.cart_id
         WHERE ci.id = ? AND c.user_id = ?`,
        [itemId, userId],
      );
      return result.affectedRows > 0;
    },

    async checkout(userId, delivery) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [userRows] = await connection.execute(
          'SELECT id FROM users WHERE id = ? LIMIT 1 FOR UPDATE',
          [userId],
        );
        if (!userRows[0]) {
          await connection.rollback();
          return { error: 'user_not_found' };
        }
        const [items] = await connection.execute(`${cartSelect} FOR UPDATE`, [userId]);
        if (items.length === 0) {
          await connection.rollback();
          return { error: 'empty' };
        }
        let totalMinorUnits = 0n;
        for (const item of items) {
          if (item.status !== 'active' || item.nursery_status !== 'approved') {
            await connection.rollback();
            return { error: 'unavailable', plantName: item.name };
          }
          if (Number(item.quantity) > Number(item.stock_quantity)) {
            await connection.rollback();
            return {
              error: 'stock',
              plantName: item.name,
              available: Number(item.stock_quantity),
            };
          }
          totalMinorUnits += calculateLineTotal(item.price, Number(item.quantity));
        }
        const total = minorUnitsToDecimal(totalMinorUnits);
        const number = orderNumber();
        const [orderResult] = await connection.execute(
          `INSERT INTO orders
             (user_id, order_number, delivery_name, phone, address_snapshot,
              subtotal_amount, delivery_amount, total_amount, payment_method, payment_status)
           VALUES (?, ?, ?, ?, ?, ?, '0.00', ?, ?, ?)`,
          [
            userId,
            number,
            delivery.name,
            delivery.phone,
            JSON.stringify(delivery.address),
            total,
            total,
            'cod',
            'pending',
          ],
        );
        const nurseryIds = new Set();
        for (const item of items) {
          const [stockResult] = await connection.execute(
            `UPDATE plants
             SET stock_quantity = stock_quantity - ?
             WHERE id = ? AND stock_quantity >= ?`,
            [item.quantity, item.plant_id, item.quantity],
          );
          if (stockResult.affectedRows !== 1) {
            throw new Error('Concurrent stock update prevented checkout');
          }
          const [itemResult] = await connection.execute(
            `INSERT INTO order_items
               (order_id, plant_id, nursery_id, product_name_snapshot, unit_price_snapshot, quantity)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              orderResult.insertId,
              item.plant_id,
              item.nursery_id,
              item.name,
              item.price,
              item.quantity,
            ],
          );
          await connection.execute(
            `INSERT INTO order_item_status_history (order_item_id, old_status, new_status, changed_by)
             VALUES (?, NULL, 'pending', ?)`,
            [itemResult.insertId, userId],
          );
          nurseryIds.add(String(item.nursery_id));
        }
        await connection.execute(
          `INSERT INTO notifications (user_id, type, title, body, resource_type, resource_id)
           VALUES (?, 'order_placed', 'Order placed', ?, 'order', ?)`,
          [userId, `Your order ${number} has been placed.`, orderResult.insertId],
        );
        for (const nurseryId of nurseryIds) {
          await connection.execute(
            `INSERT INTO notifications (user_id, type, title, body, resource_type, resource_id)
             SELECT owner_user_id, 'new_order', 'New order received', ?, 'order', ?
             FROM nurseries WHERE id = ?`,
            [`Order ${number} includes items from your nursery.`, orderResult.insertId, nurseryId],
          );
        }
        await connection.execute(
          `DELETE ci FROM cart_items ci
           INNER JOIN carts c ON c.id = ci.cart_id
           WHERE c.user_id = ?`,
          [userId],
        );
        await connection.commit();
        return {
          id: orderResult.insertId,
          orderNumber: number,
          totalAmount: total,
          paymentMethod: 'cod',
          paymentStatus: 'pending',
        };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async listOrders(userId, pagination) {
      const [rows] = await database.execute(
        `SELECT o.id, o.order_number, o.total_amount, o.currency, o.payment_method,
                o.payment_status, o.created_at,
                GROUP_CONCAT(oi.status ORDER BY oi.id) AS item_statuses,
                SUM(oi.quantity) AS item_count
         FROM orders o
         INNER JOIN order_items oi ON oi.order_id = o.id
         WHERE o.user_id = ?
         GROUP BY o.id
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT ? OFFSET ?`,
        [userId, pagination.pageSize, pagination.offset],
      );
      const [countRows] = await database.execute(
        'SELECT COUNT(*) AS total FROM orders WHERE user_id = ?',
        [userId],
      );
      return { items: rows, total: Number(countRows[0].total) };
    },

    async getOrder(userId, orderId) {
      const [orders] = await database.execute(
        `SELECT id, order_number, delivery_name, phone, address_snapshot, subtotal_amount,
                delivery_amount, total_amount, currency, payment_method, payment_status, created_at,
                (
                  SELECT pt.gateway_transaction_reference
                  FROM payment_transactions pt
                  WHERE pt.order_id = orders.id AND pt.status = 'paid'
                  ORDER BY pt.verified_at DESC, pt.id DESC
                  LIMIT 1
                ) AS payment_reference
         FROM orders WHERE id = ? AND user_id = ? LIMIT 1`,
        [orderId, userId],
      );
      if (!orders[0]) return null;
      const [items] = await database.execute(
        `SELECT oi.id, oi.plant_id, oi.nursery_id, oi.product_name_snapshot,
                oi.unit_price_snapshot, oi.quantity, oi.status, n.name AS nursery_name
         FROM order_items oi
         INNER JOIN nurseries n ON n.id = oi.nursery_id
         WHERE oi.order_id = ?
         ORDER BY oi.id`,
        [orderId],
      );
      const [history] = await database.execute(
        `SELECT h.order_item_id, h.old_status, h.new_status, h.note, h.changed_at
         FROM order_item_status_history h
         INNER JOIN order_items oi ON oi.id = h.order_item_id
         WHERE oi.order_id = ?
         ORDER BY h.changed_at, h.id`,
        [orderId],
      );
      return { ...orders[0], items, history };
    },

    async cancelOrder(userId, orderId) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [orders] = await connection.execute(
          `SELECT id, order_number, payment_method, payment_status
           FROM orders
           WHERE id = ? AND user_id = ?
           LIMIT 1
           FOR UPDATE`,
          [orderId, userId],
        );
        if (!orders[0]) {
          await connection.rollback();
          return { error: 'not_found' };
        }
        if (orders[0].payment_method !== 'cod' && orders[0].payment_status === 'paid') {
          await connection.rollback();
          return { error: 'refund_required' };
        }
        const [items] = await connection.execute(
          `SELECT id, plant_id, nursery_id, quantity, status
           FROM order_items WHERE order_id = ? ORDER BY id FOR UPDATE`,
          [orderId],
        );
        if (items.some((item) => item.status !== 'pending')) {
          await connection.rollback();
          return { error: 'not_cancellable' };
        }
        for (const item of items) {
          await connection.execute("UPDATE order_items SET status = 'cancelled' WHERE id = ?", [
            item.id,
          ]);
          if (item.plant_id) {
            await connection.execute(
              'UPDATE plants SET stock_quantity = stock_quantity + ? WHERE id = ?',
              [item.quantity, item.plant_id],
            );
          }
          await connection.execute(
            `INSERT INTO order_item_status_history
               (order_item_id, old_status, new_status, changed_by, note)
             VALUES (?, 'pending', 'cancelled', ?, 'Cancelled by customer')`,
            [item.id, userId],
          );
          await connection.execute(
            `INSERT INTO notifications (user_id, type, title, body, resource_type, resource_id)
             SELECT owner_user_id, 'order_cancelled', 'Order item cancelled', ?, 'order', ?
             FROM nurseries WHERE id = ?`,
            [
              `A customer cancelled an item in order ${orders[0].order_number}.`,
              orderId,
              item.nursery_id,
            ],
          );
        }
        await connection.execute("UPDATE orders SET payment_status = 'cancelled' WHERE id = ?", [
          orderId,
        ]);
        await connection.commit();
        return { id: orderId, status: 'cancelled' };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async listNurseryOrderItems(nurseryId, { status, view }, pagination) {
      const viewConditions = {
        active: "AND oi.status IN ('pending', 'confirmed', 'packed', 'shipped')",
        delivered: "AND oi.status = 'delivered'",
        cancelled: "AND oi.status = 'cancelled'",
        all: '',
      };
      const statusCondition = status
        ? 'AND oi.status = ?'
        : (viewConditions[view] ?? viewConditions.active);
      const parameters = status ? [nurseryId, status] : [nurseryId];
      const [items] = await database.execute(
        `SELECT oi.id, oi.order_id, oi.product_name_snapshot, oi.unit_price_snapshot,
                oi.quantity, oi.status, oi.created_at, o.order_number,
                o.delivery_name, o.phone, o.address_snapshot
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE oi.nursery_id = ?
           AND (o.payment_method = 'cod' OR o.payment_status = 'paid')
           ${statusCondition}
         ORDER BY oi.created_at DESC, oi.id DESC
         LIMIT ? OFFSET ?`,
        [...parameters, pagination.pageSize, pagination.offset],
      );
      const [countRows] = await database.execute(
        `SELECT COUNT(*) AS total
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE oi.nursery_id = ?
           AND (o.payment_method = 'cod' OR o.payment_status = 'paid')
           ${statusCondition}`,
        parameters,
      );
      return { items, total: Number(countRows[0].total) };
    },

    async updateOrderItemStatus({ nurseryId, itemId, nextStatus, actorId, note }) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT oi.id, oi.order_id, oi.plant_id, oi.quantity, oi.status, o.user_id
           FROM order_items oi
           INNER JOIN orders o ON o.id = oi.order_id
           WHERE oi.id = ? AND oi.nursery_id = ?
             AND (o.payment_method = 'cod' OR o.payment_status = 'paid')
           LIMIT 1
           FOR UPDATE`,
          [itemId, nurseryId],
        );
        const item = rows[0];
        if (!item) {
          await connection.rollback();
          return null;
        }
        assertOrderItemTransition(item.status, nextStatus);
        await connection.execute('UPDATE order_items SET status = ? WHERE id = ?', [
          nextStatus,
          itemId,
        ]);
        if (nextStatus === 'cancelled') {
          if (item.plant_id) {
            await connection.execute(
              'UPDATE plants SET stock_quantity = stock_quantity + ? WHERE id = ?',
              [item.quantity, item.plant_id],
            );
          }
          const [remainingItems] = await connection.execute(
            `SELECT COUNT(*) AS active_count
             FROM order_items
             WHERE order_id = ? AND status <> 'cancelled'`,
            [item.order_id],
          );
          if (Number(remainingItems[0].active_count) === 0) {
            await connection.execute(
              "UPDATE orders SET payment_status = 'cancelled' WHERE id = ? AND payment_status = 'pending'",
              [item.order_id],
            );
          }
        }
        await connection.execute(
          `INSERT INTO order_item_status_history
             (order_item_id, old_status, new_status, changed_by, note)
           VALUES (?, ?, ?, ?, ?)`,
          [itemId, item.status, nextStatus, actorId, note ?? null],
        );
        await connection.execute(
          `INSERT INTO notifications (user_id, type, title, body, resource_type, resource_id)
           VALUES (?, 'order_update', 'Order update', ?, 'order', ?)`,
          [item.user_id, `An item in your order is now ${nextStatus}.`, item.order_id],
        );
        await connection.commit();
        return { id: itemId, oldStatus: item.status, status: nextStatus };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },
  };
}
