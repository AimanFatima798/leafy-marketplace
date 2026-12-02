import { calculateLineTotal, minorUnitsToDecimal } from '../lib/money.js';
import {
  calculateOrderDeliveryEstimate,
  deliveryEstimateFromSnapshot,
} from '../lib/delivery-estimate.js';
import { assertOrderItemTransition } from '../lib/order-status.js';
import { createOpaqueToken } from '../lib/security.js';
import { isAdminSuspended } from '../lib/product-status.js';

function orderNumber() {
  const date = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  return `LFY-${date}-${createOpaqueToken(6).toUpperCase()}`;
}

const cartSelect = `
  SELECT ci.id, ci.quantity, p.id AS plant_id, p.slug, p.name, p.price, p.currency,
         p.stock_quantity, p.delivery_min_days, p.delivery_max_days, p.status,
         p.is_admin_suspended,
         n.id AS nursery_id, n.name AS nursery_name,
         n.approval_status AS nursery_status,
         (SELECT pi.image_url FROM plant_images pi WHERE pi.plant_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image_url
  FROM carts c
  INNER JOIN cart_items ci ON ci.cart_id = c.id
  INNER JOIN plants p ON p.id = ci.plant_id
  INNER JOIN nurseries n ON n.id = p.nursery_id
  WHERE c.user_id = ?
  ORDER BY ci.created_at, ci.id`;

const DELIVERY_MINOR_UNITS = 25000n;

function placeholders(values) {
  return values.map(() => '?').join(', ');
}

async function loadRequestedItems(connection, requestedItems, { lock = false } = {}) {
  const plantIds = requestedItems.map((item) => item.plantId);
  const [plants] = await connection.execute(
    `SELECT p.id AS plant_id, p.slug, p.name, p.price, p.currency, p.stock_quantity,
            p.delivery_min_days, p.delivery_max_days, p.status, p.is_admin_suspended,
            n.id AS nursery_id, n.name AS nursery_name,
            n.approval_status AS nursery_status,
            (SELECT pi.image_url FROM plant_images pi WHERE pi.plant_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image_url
     FROM plants p
     INNER JOIN nurseries n ON n.id = p.nursery_id
     WHERE p.id IN (${placeholders(plantIds)})
     ${lock ? 'FOR UPDATE' : ''}`,
    plantIds,
  );
  const plantsById = new Map(plants.map((plant) => [String(plant.plant_id), plant]));
  return requestedItems.map((requested) => ({
    ...plantsById.get(String(requested.plantId)),
    requestedPlantId: String(requested.plantId),
    quantity: requested.quantity,
  }));
}

async function createOrderFromItems(
  connection,
  { userId, items, delivery, guestAccess, holidays = [] },
) {
  let subtotalMinorUnits = 0n;
  for (const item of items) {
    if (
      !item.plant_id ||
      item.status !== 'active' ||
      isAdminSuspended(item) ||
      item.nursery_status !== 'approved'
    ) {
      return { error: 'unavailable', plantName: item.name ?? 'A selected plant' };
    }
    if (Number(item.quantity) > Number(item.stock_quantity)) {
      return {
        error: 'stock',
        plantName: item.name,
        available: Number(item.stock_quantity),
      };
    }
    subtotalMinorUnits += calculateLineTotal(item.price, Number(item.quantity));
  }

  const subtotal = minorUnitsToDecimal(subtotalMinorUnits);
  const deliveryAmount = minorUnitsToDecimal(DELIVERY_MINOR_UNITS);
  const total = minorUnitsToDecimal(subtotalMinorUnits + DELIVERY_MINOR_UNITS);
  const deliveryEstimate = calculateOrderDeliveryEstimate(items, { holidays });
  const number = orderNumber();
  const paymentMethod = 'cod';
  const paymentStatus = 'pending';
  const [orderResult] = await connection.execute(
    `INSERT INTO orders
       (user_id, order_number, delivery_name, phone, address_snapshot,
        delivery_min_days_snapshot, delivery_max_days_snapshot,
        estimated_delivery_start_date, estimated_delivery_end_date, delivery_estimate_basis,
        subtotal_amount, delivery_amount, total_amount, payment_method, payment_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'working_days', ?, ?, ?, ?, ?)`,
    [
      userId ?? null,
      number,
      delivery.name,
      delivery.phone,
      JSON.stringify(delivery.address),
      deliveryEstimate.minDays,
      deliveryEstimate.maxDays,
      deliveryEstimate.startDate,
      deliveryEstimate.endDate,
      subtotal,
      deliveryAmount,
      total,
      paymentMethod,
      paymentStatus,
    ],
  );

  if (guestAccess) {
    await connection.execute(
      `INSERT INTO guest_order_contacts (order_id, full_name, phone, email)
       VALUES (?, ?, ?, ?)`,
      [orderResult.insertId, delivery.name, delivery.phone, delivery.email ?? null],
    );
    await connection.execute(
      `INSERT INTO guest_order_access (order_id, tracking_token_hash, idempotency_key)
       VALUES (?, ?, ?)`,
      [orderResult.insertId, guestAccess.trackingTokenHash, guestAccess.idempotencyKey],
    );
  }

  const nurseryIds = new Set();
  for (const item of items) {
    const [stockResult] = await connection.execute(
      `UPDATE plants
       SET stock_quantity = stock_quantity - ?
       WHERE id = ? AND status = 'active' AND is_admin_suspended = FALSE
         AND stock_quantity >= ?`,
      [item.quantity, item.plant_id, item.quantity],
    );
    if (stockResult.affectedRows !== 1) {
      throw new Error('Concurrent stock update prevented checkout');
    }
    const [itemResult] = await connection.execute(
      `INSERT INTO order_items
         (order_id, plant_id, nursery_id, product_name_snapshot, unit_price_snapshot, quantity)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [orderResult.insertId, item.plant_id, item.nursery_id, item.name, item.price, item.quantity],
    );
    await connection.execute(
      `INSERT INTO order_item_status_history (order_item_id, old_status, new_status, changed_by)
       VALUES (?, NULL, 'pending', ?)`,
      [itemResult.insertId, userId ?? null],
    );
    nurseryIds.add(String(item.nursery_id));
  }

  if (userId) {
    await connection.execute(
      `INSERT INTO notifications (user_id, type, title, body, resource_type, resource_id)
       VALUES (?, 'order_placed', 'Order placed', ?, 'order', ?)`,
      [userId, `Your order ${number} has been placed.`, orderResult.insertId],
    );
  }
  for (const nurseryId of nurseryIds) {
    await connection.execute(
      `INSERT INTO notifications (user_id, type, title, body, resource_type, resource_id)
       SELECT owner_user_id, 'new_order', 'New order received', ?, 'order', ?
       FROM nurseries WHERE id = ?`,
      [`Order ${number} includes items from your nursery.`, orderResult.insertId, nurseryId],
    );
  }

  return {
    id: orderResult.insertId,
    orderNumber: number,
    subtotalAmount: subtotal,
    deliveryAmount,
    totalAmount: total,
    paymentMethod,
    paymentStatus,
    deliveryEstimate,
  };
}

export function createCommerceRepository(database) {
  return {
    async listWishlist(userId) {
      const [rows] = await database.execute(
        `SELECT w.id, w.created_at, p.id AS plant_id, p.slug, p.name, p.price, p.currency,
                p.stock_quantity, p.delivery_min_days, p.delivery_max_days, n.name AS nursery_name,
                (SELECT pi.image_url FROM plant_images pi WHERE pi.plant_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image_url
         FROM wishlist_items w
         INNER JOIN plants p ON p.id = w.plant_id
           AND p.status = 'active' AND p.is_admin_suspended = FALSE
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
         WHERE p.id = ? AND p.status = 'active' AND p.is_admin_suspended = FALSE
           AND n.approval_status = 'approved'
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
           WHERE p.id = ? AND p.status = 'active' AND p.is_admin_suspended = FALSE
             AND n.approval_status = 'approved'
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
          `SELECT ci.id, p.stock_quantity, p.status, p.is_admin_suspended,
                  n.approval_status AS nursery_status
           FROM cart_items ci
           INNER JOIN carts c ON c.id = ci.cart_id
           INNER JOIN plants p ON p.id = ci.plant_id
           INNER JOIN nurseries n ON n.id = p.nursery_id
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
        if (
          item.status !== 'active' ||
          isAdminSuspended(item) ||
          item.nursery_status !== 'approved'
        ) {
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

    async quoteItems(requestedItems) {
      return (await loadRequestedItems(database, requestedItems)).filter((item) => item.plant_id);
    },

    async checkout(userId, delivery, holidays = []) {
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
        const result = await createOrderFromItems(connection, {
          userId,
          items,
          delivery,
          holidays,
        });
        if (result.error) {
          await connection.rollback();
          return result;
        }
        await connection.execute(
          `DELETE ci FROM cart_items ci
           INNER JOIN carts c ON c.id = ci.cart_id
           WHERE c.user_id = ?`,
          [userId],
        );
        await connection.commit();
        return result;
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async guestCheckout(delivery, requestedItems, guestAccess, holidays = []) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [existingRows] = await connection.execute(
          `SELECT o.id, o.order_number, o.subtotal_amount, o.delivery_amount, o.total_amount,
                  o.payment_method, o.payment_status, o.delivery_min_days_snapshot,
                  o.delivery_max_days_snapshot, o.estimated_delivery_start_date,
                  o.estimated_delivery_end_date, o.delivery_estimate_basis,
                  goa.tracking_token_hash
           FROM guest_order_access goa
           INNER JOIN orders o ON o.id = goa.order_id
           WHERE goa.idempotency_key = ? LIMIT 1 FOR UPDATE`,
          [guestAccess.idempotencyKey],
        );
        if (existingRows[0]) {
          const existing = existingRows[0];
          if (!existing.tracking_token_hash.equals(guestAccess.trackingTokenHash)) {
            await connection.rollback();
            return { error: 'idempotency_conflict' };
          }
          await connection.commit();
          return {
            id: existing.id,
            orderNumber: existing.order_number,
            subtotalAmount: String(existing.subtotal_amount),
            deliveryAmount: String(existing.delivery_amount),
            totalAmount: String(existing.total_amount),
            paymentMethod: existing.payment_method,
            paymentStatus: existing.payment_status,
            deliveryEstimate: deliveryEstimateFromSnapshot(existing),
            duplicate: true,
          };
        }

        const items = await loadRequestedItems(connection, requestedItems, { lock: true });
        const result = await createOrderFromItems(connection, {
          userId: null,
          items,
          delivery,
          guestAccess,
          holidays,
        });
        if (result.error) {
          await connection.rollback();
          return result;
        }
        await connection.commit();
        return result;
      } catch (error) {
        await connection.rollback();
        if (error.code === 'ER_DUP_ENTRY') {
          const [rows] = await database.execute(
            `SELECT o.id, o.order_number, o.subtotal_amount, o.delivery_amount, o.total_amount,
                    o.payment_method, o.payment_status, o.delivery_min_days_snapshot,
                    o.delivery_max_days_snapshot, o.estimated_delivery_start_date,
                    o.estimated_delivery_end_date, o.delivery_estimate_basis
             FROM guest_order_access goa
             INNER JOIN orders o ON o.id = goa.order_id
             WHERE goa.idempotency_key = ? AND goa.tracking_token_hash = ? LIMIT 1`,
            [guestAccess.idempotencyKey, guestAccess.trackingTokenHash],
          );
          if (rows[0]) {
            return {
              id: rows[0].id,
              orderNumber: rows[0].order_number,
              subtotalAmount: String(rows[0].subtotal_amount),
              deliveryAmount: String(rows[0].delivery_amount),
              totalAmount: String(rows[0].total_amount),
              paymentMethod: rows[0].payment_method,
              paymentStatus: rows[0].payment_status,
              deliveryEstimate: deliveryEstimateFromSnapshot(rows[0]),
              duplicate: true,
            };
          }
        }
        throw error;
      } finally {
        connection.release();
      }
    },

    async trackGuestOrder(orderNumberValue, trackingTokenHash) {
      const [orders] = await database.execute(
        `SELECT o.id, o.order_number, o.subtotal_amount, o.delivery_amount, o.total_amount,
                o.currency, o.payment_method, o.payment_status, o.delivery_min_days_snapshot,
                o.delivery_max_days_snapshot, o.estimated_delivery_start_date,
                o.estimated_delivery_end_date, o.delivery_estimate_basis, o.created_at
         FROM guest_order_access goa
         INNER JOIN orders o ON o.id = goa.order_id
         WHERE o.order_number = ? AND goa.tracking_token_hash = ?
         LIMIT 1`,
        [orderNumberValue, trackingTokenHash],
      );
      if (!orders[0]) return null;
      const [items] = await database.execute(
        `SELECT oi.product_name_snapshot, oi.quantity, oi.status, n.name AS nursery_name
         FROM order_items oi
         INNER JOIN nurseries n ON n.id = oi.nursery_id
         WHERE oi.order_id = ? ORDER BY oi.id`,
        [orders[0].id],
      );
      return {
        ...orders[0],
        delivery_estimate: deliveryEstimateFromSnapshot(orders[0]),
        items,
      };
    },

    async claimGuestOrder(userId, orderNumberValue, trackingTokenHash) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT o.id, o.user_id, goa.claimed_by
           FROM guest_order_access goa
           INNER JOIN orders o ON o.id = goa.order_id
           WHERE o.order_number = ? AND goa.tracking_token_hash = ?
           LIMIT 1 FOR UPDATE`,
          [orderNumberValue, trackingTokenHash],
        );
        const order = rows[0];
        if (!order) {
          await connection.rollback();
          return { error: 'not_found' };
        }
        if (order.user_id && String(order.user_id) !== String(userId)) {
          await connection.rollback();
          return { error: 'already_claimed' };
        }
        await connection.execute('UPDATE orders SET user_id = ? WHERE id = ?', [userId, order.id]);
        await connection.execute(
          `UPDATE guest_order_access
           SET claimed_by = ?, claimed_at = COALESCE(claimed_at, CURRENT_TIMESTAMP(3))
           WHERE order_id = ?`,
          [userId, order.id],
        );
        await connection.commit();
        return { id: order.id, claimed: true };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async mergeGuestShopping(userId, cartItems, wishlistPlantIds) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [users] = await connection.execute(
          'SELECT id FROM users WHERE id = ? LIMIT 1 FOR UPDATE',
          [userId],
        );
        if (!users[0]) {
          await connection.rollback();
          return { error: 'user_not_found' };
        }

        const requested = new Map();
        for (const item of cartItems) requested.set(String(item.plantId), item.quantity);
        for (const plantId of wishlistPlantIds) {
          if (!requested.has(String(plantId))) requested.set(String(plantId), 1);
        }
        const requestedItems = [...requested].map(([plantId, quantity]) => ({ plantId, quantity }));
        const plants = requestedItems.length
          ? await loadRequestedItems(connection, requestedItems, { lock: true })
          : [];
        const availableById = new Map(
          plants
            .filter(
              (plant) =>
                plant.plant_id &&
                plant.status === 'active' &&
                !isAdminSuspended(plant) &&
                plant.nursery_status === 'approved',
            )
            .map((plant) => [String(plant.plant_id), plant]),
        );

        let cartId;
        if (cartItems.length) {
          const [carts] = await connection.execute(
            'SELECT id FROM carts WHERE user_id = ? LIMIT 1 FOR UPDATE',
            [userId],
          );
          cartId = carts[0]?.id;
          if (!cartId) {
            const [cartResult] = await connection.execute(
              'INSERT INTO carts (user_id) VALUES (?)',
              [userId],
            );
            cartId = cartResult.insertId;
          }
        }

        let mergedCartItems = 0;
        for (const item of cartItems) {
          const plant = availableById.get(String(item.plantId));
          if (!plant || Number(plant.stock_quantity) < 1) continue;
          const maximumQuantity = Math.min(100, Number(plant.stock_quantity));
          await connection.execute(
            `INSERT INTO cart_items (cart_id, plant_id, quantity) VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE quantity = LEAST(?, cart_items.quantity + ?)`,
            [
              cartId,
              item.plantId,
              Math.min(item.quantity, maximumQuantity),
              maximumQuantity,
              item.quantity,
            ],
          );
          mergedCartItems += 1;
        }

        let mergedWishlistItems = 0;
        for (const plantId of wishlistPlantIds) {
          if (!availableById.has(String(plantId))) continue;
          await connection.execute(
            `INSERT INTO wishlist_items (user_id, plant_id) VALUES (?, ?)
             ON DUPLICATE KEY UPDATE created_at = created_at`,
            [userId, plantId],
          );
          mergedWishlistItems += 1;
        }
        await connection.commit();
        return { mergedCartItems, mergedWishlistItems };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async listOrders(userId, pagination, { status } = {}) {
      const statusCondition =
        status === 'delivered'
          ? `AND EXISTS (SELECT 1 FROM order_items delivered_oi WHERE delivered_oi.order_id = o.id)
             AND NOT EXISTS (
               SELECT 1 FROM order_items incomplete_oi
               WHERE incomplete_oi.order_id = o.id AND incomplete_oi.status NOT IN ('delivered', 'cancelled')
             )
             AND EXISTS (
               SELECT 1 FROM order_items completed_oi
               WHERE completed_oi.order_id = o.id AND completed_oi.status = 'delivered'
             )`
          : '';
      const [rows] = await database.execute(
        `SELECT o.id, o.order_number, o.total_amount, o.currency, o.payment_method,
                o.payment_status, o.estimated_delivery_start_date,
                o.estimated_delivery_end_date, o.created_at,
                GROUP_CONCAT(oi.status ORDER BY oi.id) AS item_statuses,
                JSON_ARRAYAGG(oi.product_name_snapshot) AS product_names,
                SUM(oi.quantity) AS item_count
         FROM orders o
         INNER JOIN order_items oi ON oi.order_id = o.id
         WHERE o.user_id = ?
         ${statusCondition}
         GROUP BY o.id
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT ? OFFSET ?`,
        [userId, pagination.pageSize, pagination.offset],
      );
      const [countRows] = await database.execute(
        `SELECT COUNT(*) AS total FROM orders o WHERE o.user_id = ? ${statusCondition}`,
        [userId],
      );
      return { items: rows, total: Number(countRows[0].total) };
    },

    async getOrder(userId, orderId) {
      const [orders] = await database.execute(
        `SELECT id, order_number, delivery_name, phone, address_snapshot, subtotal_amount,
                delivery_amount, total_amount, currency, payment_method, payment_status,
                delivery_min_days_snapshot, delivery_max_days_snapshot,
                estimated_delivery_start_date, estimated_delivery_end_date,
                delivery_estimate_basis, created_at,
                (
                  SELECT pt.gateway_transaction_reference
                  FROM payment_transactions pt
                  WHERE pt.order_id = orders.id AND pt.status = 'paid'
                  ORDER BY pt.verified_at DESC, pt.id DESC
                  LIMIT 1
                ) AS payment_reference
                ,(
                  SELECT pt.provider
                  FROM payment_transactions pt
                  WHERE pt.order_id = orders.id AND pt.status = 'paid'
                  ORDER BY pt.verified_at DESC, pt.id DESC
                  LIMIT 1
                ) AS payment_provider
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
      return {
        ...orders[0],
        delivery_estimate: deliveryEstimateFromSnapshot(orders[0]),
        items,
        history,
      };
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
                o.delivery_name, o.phone, o.address_snapshot,
                o.subtotal_amount, o.delivery_amount, o.total_amount, o.currency,
                o.delivery_min_days_snapshot, o.delivery_max_days_snapshot,
                o.estimated_delivery_start_date, o.estimated_delivery_end_date,
                o.delivery_estimate_basis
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
        if (item.user_id) {
          await connection.execute(
            `INSERT INTO notifications (user_id, type, title, body, resource_type, resource_id)
             VALUES (?, 'order_update', 'Order update', ?, 'order', ?)`,
            [item.user_id, `An item in your order is now ${nextStatus}.`, item.order_id],
          );
        }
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
