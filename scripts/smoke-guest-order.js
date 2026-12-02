import 'dotenv/config';
import { randomUUID, randomBytes } from 'node:crypto';
import { closeDatabasePool, getDatabasePool } from '../src/config/database.js';
import { getEnvironment } from '../src/config/environment.js';
import { createCommerceRepository } from '../src/repositories/commerce.repository.js';
import { createCommerceService } from '../src/services/commerce.service.js';

if (process.env.CONFIRM_GUEST_ORDER_SMOKE !== 'true') {
  throw new Error('Set CONFIRM_GUEST_ORDER_SMOKE=true to create a reversible COD smoke order.');
}

const environment = getEnvironment();
const database = getDatabasePool(environment);
const service = createCommerceService(createCommerceRepository(database));

try {
  const [plants] = await database.execute(
    `SELECT p.id, p.stock_quantity, n.id AS nursery_id, n.owner_user_id
     FROM plants p
     INNER JOIN nurseries n ON n.id = p.nursery_id
     WHERE p.status = 'active' AND p.is_admin_suspended = FALSE
       AND p.stock_quantity > 0 AND n.approval_status = 'approved'
     ORDER BY p.id
     LIMIT 1`,
  );
  const plant = plants[0];
  if (!plant) throw new Error('No in-stock approved plant is available for the smoke test.');

  const trackingToken = randomBytes(32).toString('base64url');
  const order = await service.guestCheckout(
    {
      name: 'Leafy Checkout Test',
      phone: '+92 300 0000000',
      email: 'checkout-smoke@leafy.test',
      address: {
        line1: 'Smoke Test Address',
        city: 'Lahore',
        region: 'Punjab',
        postalCode: '54000',
      },
    },
    [{ plantId: String(plant.id), quantity: 1 }],
    { idempotencyKey: randomUUID(), trackingToken },
  );

  const tracked = await service.trackGuestOrder(order.orderNumber, trackingToken);
  if (tracked.payment_status !== 'pending' || tracked.items[0]?.status !== 'pending') {
    throw new Error('The guest order did not enter the expected pending state.');
  }
  if (!order.deliveryEstimate || !tracked.delivery_estimate) {
    throw new Error('The guest order did not persist its estimated delivery window.');
  }

  const [orderItems] = await database.execute(
    'SELECT id FROM order_items WHERE order_id = ? AND nursery_id = ? LIMIT 1',
    [order.id, plant.nursery_id],
  );
  await service.updateOrderItemStatus({
    nurseryId: String(plant.nursery_id),
    itemId: String(orderItems[0].id),
    nextStatus: 'cancelled',
    actorId: String(plant.owner_user_id),
    note: 'Automated guest checkout smoke test',
  });

  const [[verification]] = await database.execute(
    `SELECT p.stock_quantity, o.payment_status, oi.status AS item_status
     FROM orders o
     INNER JOIN order_items oi ON oi.order_id = o.id
     INNER JOIN plants p ON p.id = oi.plant_id
     WHERE o.id = ? AND oi.id = ?`,
    [order.id, orderItems[0].id],
  );
  if (
    Number(verification.stock_quantity) !== Number(plant.stock_quantity) ||
    verification.payment_status !== 'cancelled' ||
    verification.item_status !== 'cancelled'
  ) {
    throw new Error('Smoke-test cleanup did not restore inventory and cancellation state.');
  }

  process.stdout.write(
    `${JSON.stringify({
      orderNumber: order.orderNumber,
      guestTrackingVerified: true,
      deliveryEstimateVerified: true,
      nurseryFulfilmentVerified: true,
      inventoryRestored: true,
      finalStatus: 'cancelled',
    })}\n`,
  );
} finally {
  await closeDatabasePool();
}
