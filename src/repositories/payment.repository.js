export function createPaymentRepository(database) {
  return {
    async createAttempt({ orderId, basketId, amount, currency }) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [orderRows] = await connection.execute(
          `SELECT id, payment_method, payment_status
           FROM orders
           WHERE id = ?
           LIMIT 1
           FOR UPDATE`,
          [orderId],
        );
        const order = orderRows[0];
        if (!order || order.payment_method !== 'card') {
          await connection.rollback();
          return { error: 'not_found' };
        }
        if (order.payment_status === 'paid') {
          await connection.rollback();
          return { error: 'paid' };
        }
        const [activeRows] = await connection.execute(
          `SELECT id
           FROM payment_transactions
           WHERE order_id = ? AND status IN ('initiated', 'pending')
           LIMIT 1
           FOR UPDATE`,
          [orderId],
        );
        if (activeRows[0]) {
          await connection.rollback();
          return { error: 'active' };
        }
        const [result] = await connection.execute(
          `INSERT INTO payment_transactions
             (order_id, provider, basket_id, amount, currency, status)
           VALUES (?, 'payfast', ?, ?, ?, 'initiated')`,
          [orderId, basketId, amount, currency],
        );
        await connection.execute("UPDATE orders SET payment_status = 'pending' WHERE id = ?", [
          orderId,
        ]);
        await connection.commit();
        return { id: result.insertId, basketId };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async markInitiationFailed(paymentId, reason) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT id, order_id, status
           FROM payment_transactions
           WHERE id = ?
           LIMIT 1
           FOR UPDATE`,
          [paymentId],
        );
        const payment = rows[0];
        if (payment?.status === 'initiated') {
          await connection.execute(
            `UPDATE payment_transactions
             SET status = 'failed', failure_reason = ?
             WHERE id = ?`,
            [reason, paymentId],
          );
          await connection.execute(
            `UPDATE orders
             SET payment_status = 'failed'
             WHERE id = ? AND payment_status <> 'paid'`,
            [payment.order_id],
          );
        }
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async markAwaitingCallback(paymentId) {
      await database.execute(
        `UPDATE payment_transactions
         SET status = 'pending'
         WHERE id = ? AND status = 'initiated'`,
        [paymentId],
      );
    },

    async findVerificationContext(basketId) {
      const [rows] = await database.execute(
        `SELECT pt.id, pt.order_id, pt.basket_id, pt.amount, pt.currency, pt.status,
                pt.gateway_transaction_reference, o.order_number, o.payment_status, o.user_id
         FROM payment_transactions pt
         INNER JOIN orders o ON o.id = pt.order_id
         WHERE pt.basket_id = ? AND pt.provider = 'payfast'
         LIMIT 1`,
        [basketId],
      );
      return rows[0] ?? null;
    },

    async finalizeCallback({ paymentId, status, transactionReference, responseCode, reason }) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT pt.id, pt.order_id, pt.status, pt.gateway_transaction_reference,
                  o.order_number, o.payment_status, o.user_id
           FROM payment_transactions pt
           INNER JOIN orders o ON o.id = pt.order_id
           WHERE pt.id = ?
           LIMIT 1
           FOR UPDATE`,
          [paymentId],
        );
        const payment = rows[0];
        if (!payment) {
          await connection.rollback();
          return null;
        }

        const orderWasPaid = payment.payment_status === 'paid';
        await connection.execute(
          `UPDATE payment_transactions
           SET status = ?, gateway_transaction_reference = COALESCE(?, gateway_transaction_reference),
               gateway_response_code = ?, failure_reason = ?, verified_at = CURRENT_TIMESTAMP(3)
           WHERE id = ?`,
          [status, transactionReference, responseCode, reason, paymentId],
        );

        if (status === 'paid') {
          await connection.execute("UPDATE orders SET payment_status = 'paid' WHERE id = ?", [
            payment.order_id,
          ]);
          if (!orderWasPaid) {
            await connection.execute(
              `INSERT INTO notifications (user_id, type, title, body, resource_type, resource_id)
               VALUES (?, 'payment_update', 'Payment confirmed', ?, 'order', ?)`,
              [
                payment.user_id,
                `Your payment for order ${payment.order_number} has been verified.`,
                payment.order_id,
              ],
            );
            await connection.execute(
              `INSERT INTO notifications (user_id, type, title, body, resource_type, resource_id)
               SELECT DISTINCT n.owner_user_id, 'new_order', 'New paid order received', ?, 'order', ?
               FROM order_items oi
               INNER JOIN nurseries n ON n.id = oi.nursery_id
               WHERE oi.order_id = ?`,
              [
                `Order ${payment.order_number} has a verified card payment.`,
                payment.order_id,
                payment.order_id,
              ],
            );
          }
        } else if (!orderWasPaid) {
          await connection.execute('UPDATE orders SET payment_status = ? WHERE id = ?', [
            status,
            payment.order_id,
          ]);
          if (['failed', 'cancelled'].includes(status)) {
            await connection.execute(
              `INSERT INTO notifications (user_id, type, title, body, resource_type, resource_id)
               VALUES (?, 'payment_update', 'Card payment update', ?, 'order', ?)`,
              [
                payment.user_id,
                `The card payment for order ${payment.order_number} was ${status}. You can retry securely from the order page.`,
                payment.order_id,
              ],
            );
          }
        }

        await connection.commit();
        return {
          orderId: payment.order_id,
          orderNumber: payment.order_number,
          status: status === 'paid' || !orderWasPaid ? status : 'paid',
        };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },

    async findCustomerOrderForPayment(userId, orderId) {
      const [rows] = await database.execute(
        `SELECT o.id, o.order_number, o.total_amount, o.currency, o.payment_method,
                o.payment_status, o.phone, o.user_id, u.email AS customer_email,
                SUM(oi.status <> 'pending') AS progressed_items,
                (
                  SELECT pt.status
                  FROM payment_transactions pt
                  WHERE pt.order_id = o.id
                  ORDER BY pt.created_at DESC, pt.id DESC
                  LIMIT 1
                ) AS latest_payment_status
         FROM orders o
         INNER JOIN users u ON u.id = o.user_id
         INNER JOIN order_items oi ON oi.order_id = o.id
         WHERE o.id = ? AND o.user_id = ?
         GROUP BY o.id
         LIMIT 1`,
        [orderId, userId],
      );
      return rows[0] ?? null;
    },

    async cancelActiveAttempt(userId, orderId) {
      const connection = await database.getConnection();
      try {
        await connection.beginTransaction();
        const [orderRows] = await connection.execute(
          `SELECT id, payment_method, payment_status
           FROM orders
           WHERE id = ? AND user_id = ?
           LIMIT 1
           FOR UPDATE`,
          [orderId, userId],
        );
        const order = orderRows[0];
        if (!order || order.payment_method !== 'card') {
          await connection.rollback();
          return { error: 'not_found' };
        }
        if (order.payment_status === 'paid') {
          await connection.rollback();
          return { error: 'paid' };
        }
        const [result] = await connection.execute(
          `UPDATE payment_transactions
           SET status = 'cancelled', failure_reason = 'Customer returned from cancelled checkout'
           WHERE order_id = ? AND status IN ('initiated', 'pending')`,
          [orderId],
        );
        if (result.affectedRows > 0) {
          await connection.execute(
            "UPDATE orders SET payment_status = 'cancelled' WHERE id = ? AND payment_status <> 'paid'",
            [orderId],
          );
        }
        await connection.commit();
        return { orderId, status: result.affectedRows > 0 ? 'cancelled' : order.payment_status };
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },
  };
}
