import { api } from '../api.js';
import {
  dashboardLayout,
  emptyView,
  escapeHtml,
  formatDate,
  formatMoney,
  plantCard,
  safeImageUrl,
  statusChip,
} from '../ui.js';

const navigation = [
  ['/customer', 'Overview'],
  ['/customer/orders', 'My orders'],
  ['/customer/wishlist', 'Wishlist'],
  ['/customer/cart', 'Cart'],
  ['/customer/garden', 'My Garden'],
  ['/customer/reminders', 'Reminders'],
  ['/customer/profile', 'Profile'],
];

function layout(title, active, content) {
  return dashboardLayout({ title, eyebrow: 'Customer dashboard', navigation, active, content });
}

export async function customerOverviewPage() {
  const [orders, wishlist, garden, reminders] = await Promise.all([
    api('/orders?pageSize=3'),
    api('/wishlist'),
    api('/garden'),
    api('/reminders'),
  ]);
  const due = reminders.data.filter((item) => new Date(item.next_due_at) <= new Date());
  return {
    title: 'Your Leafy overview',
    html: layout(
      'Welcome back',
      '/customer',
      `<div class="metric-grid"><article><small>Recent orders</small><strong>${orders.meta.total}</strong><a href="/customer/orders" data-link>View orders</a></article><article><small>Saved plants</small><strong>${wishlist.data.length}</strong><a href="/customer/wishlist" data-link>Open wishlist</a></article><article><small>Garden plants</small><strong>${garden.data.length}</strong><a href="/customer/garden" data-link>View garden</a></article><article><small>Due reminders</small><strong>${due.length}</strong><a href="/customer/reminders" data-link>Review reminders</a></article></div>
      <div class="dashboard-grid"><section class="dashboard-card"><div class="card-heading"><h2>Recent orders</h2><a href="/customer/orders" data-link>View all</a></div>${orders.data.length ? orderRows(orders.data) : emptyView('No orders yet', 'Your first order will appear here.', '<a class="btn btn-primary" href="/shop" data-link>Shop plants</a>')}</section><section class="dashboard-card"><div class="card-heading"><h2>Coming up</h2><a href="/customer/reminders" data-link>Manage</a></div>${reminders.data.length ? reminders.data.slice(0, 4).map(reminderRow).join('') : '<p class="text-secondary">No active reminders. Add one from My Garden whenever it helps.</p>'}</section></div>`,
    ),
  };
}

function orderRows(orders) {
  return `<div class="data-list">${orders.map((order) => `<a class="data-row" href="/customer/orders/${order.id}" data-link><div><strong>${escapeHtml(order.order_number)}</strong><small>${formatDate(order.created_at)} · ${order.item_count} items</small></div><div>${statusChip(order.status)}<strong>${formatMoney(order.total_amount, order.currency)}</strong></div></a>`).join('')}</div>`;
}

function reminderRow(reminder) {
  const due = new Date(reminder.next_due_at) <= new Date();
  return `<article class="reminder-row"><div><span class="reminder-type">${escapeHtml(reminder.type)}</span><strong>${escapeHtml(reminder.title)}</strong><small>${escapeHtml(reminder.nickname)}</small></div><time class="${due ? 'text-danger' : ''}">${formatDate(reminder.next_due_at)}</time></article>`;
}

export async function wishlistPage() {
  const { data } = await api('/wishlist');
  return {
    title: 'Your wishlist',
    html: layout(
      'Wishlist',
      '/customer/wishlist',
      data.length
        ? `<div class="plant-grid">${data.map((plant) => plantCard(plant)).join('')}</div>`
        : emptyView(
            'Nothing saved yet',
            'Save plants while you browse and they will wait here.',
            '<a class="btn btn-primary" href="/shop" data-link>Explore plants</a>',
          ),
    ),
  };
}

export async function cartPage() {
  const { data: cart } = await api('/cart');
  const content = cart.items.length
    ? `<div class="checkout-layout"><section class="dashboard-card"><div class="card-heading"><h2>${cart.items.length} cart item${cart.items.length === 1 ? '' : 's'}</h2></div><div class="cart-list">${cart.items.map((item) => `<article class="cart-item"><img src="${safeImageUrl(item.image_url)}" alt="${escapeHtml(item.name)}" width="120" height="120"><div class="cart-item-copy"><p class="eyebrow">${escapeHtml(item.nursery_name)}</p><h3><a href="/plants/${escapeHtml(item.slug)}" data-link>${escapeHtml(item.name)}</a></h3><p>${formatMoney(item.price, item.currency)}</p>${item.available ? '' : '<small class="text-danger">Quantity or availability changed. Update before checkout.</small>'}</div><form data-form="cart-quantity" data-item-id="${item.id}"><label>Quantity<input name="quantity" type="number" min="1" max="100" value="${item.quantity}"></label><button class="btn btn-sm btn-outline-dark" type="submit">Update</button><button class="btn btn-sm btn-link text-danger" type="button" data-action="remove-cart" data-item-id="${item.id}">Remove</button></form></article>`).join('')}</div></section><aside class="order-summary"><h2>Order summary</h2><div><span>Subtotal</span><strong>${formatMoney(cart.totalAmount, cart.currency)}</strong></div><div><span>Delivery</span><strong>Calculated at checkout</strong></div><hr><div class="summary-total"><span>Total</span><strong>${formatMoney(cart.totalAmount, cart.currency)}</strong></div><a class="btn btn-primary w-100 ${cart.items.every((item) => item.available) ? '' : 'disabled'}" href="/customer/checkout" data-link>Continue to checkout</a><small>Final price and stock are checked securely when you place the order.</small></aside></div>`
    : emptyView(
        'Your cart is ready for something green',
        'Add a plant from any approved nursery to get started.',
        '<a class="btn btn-primary" href="/shop" data-link>Shop plants</a>',
      );
  return { title: 'Your cart', html: layout('Shopping cart', '/customer/cart', content) };
}

function paymentOptions(paymentConfig) {
  const cardAvailable = paymentConfig.cardAvailable;
  const modeLabel = cardAvailable
    ? paymentConfig.mode === 'sandbox'
      ? 'Sandbox test mode'
      : 'Live payment'
    : 'Setup required';
  const configurationNotice = cardAvailable
    ? paymentConfig.mode === 'sandbox'
      ? '<div class="payment-notice payment-notice-test" role="status"><strong>Test payment</strong><span>No real charge will be made in PayFast sandbox.</span></div>'
      : '<div class="payment-notice" role="status"><strong>Secure live payment</strong><span>PayFast will process the card payment on its hosted checkout.</span></div>'
    : `<div class="payment-notice payment-notice-setup" role="status"><strong>Card payment is not configured</strong><span>${escapeHtml(paymentConfig.message)} The administrator must provide PAYFAST_MERCHANT_ID, PAYFAST_MERCHANT_NAME, PAYFAST_SECURED_KEY and PAYFAST_RESPONSE_SECRET.</span></div>`;

  return `<fieldset class="payment-options"><legend>Payment method</legend><label class="payment-choice payment-choice-selected" data-payment-choice><input type="radio" name="paymentMethod" value="cod" checked><span><strong>Cash on Delivery</strong><small>Pay when your order arrives. The payment remains pending until fulfilment.</small></span></label><label class="payment-choice" data-payment-choice><input type="radio" name="paymentMethod" value="card"><span><strong>Credit/Debit Card <span class="payment-mode">${escapeHtml(modeLabel)}</span></strong><small>Pay securely with Visa or Mastercard where enabled for the merchant.</small></span></label><section class="hosted-card-panel" data-card-panel hidden aria-labelledby="secure-card-title"><div class="hosted-card-heading"><div><p class="eyebrow">PCI-compliant hosted checkout</p><h3 id="secure-card-title">Your card details stay with PayFast</h3></div><span class="secure-payment-mark" aria-label="Secure payment">Secure</span></div><p>After you click Pay Now Securely, Leafy creates a pending order and redirects you to PayFast. The following details are entered only on PayFast's payment page—never into Leafy.</p><div class="hosted-field-grid" aria-label="Card details entered on PayFast"><div class="hosted-field-preview"><span>Cardholder Name</span><small>Entered securely on PayFast</small></div><div class="hosted-field-preview"><span>Card Number</span><small>•••• •••• •••• ••••</small></div><div class="hosted-field-preview"><span>Expiry Date</span><small>MM / YY</small></div><div class="hosted-field-preview"><span>CVV</span><small>Never stored by Leafy</small></div></div>${configurationNotice}</section></fieldset>`;
}

export async function checkoutPage() {
  const [{ data: cart }, { data: profile }, { data: paymentConfig }] = await Promise.all([
    api('/cart'),
    api('/profile'),
    api('/payments/config'),
  ]);
  if (!cart.items.length)
    return {
      title: 'Checkout',
      html: layout(
        'Checkout',
        '/customer/cart',
        emptyView(
          'Your cart is empty',
          'Add a plant before checking out.',
          '<a class="btn btn-primary" href="/shop" data-link>Shop plants</a>',
        ),
      ),
    };
  const address = profile.address ?? {};
  return {
    title: 'Checkout',
    html: layout(
      'Checkout',
      '/customer/cart',
      `<div class="checkout-layout"><form class="dashboard-card surface-form" data-form="checkout" data-card-available="${paymentConfig.cardAvailable}"><h2>Delivery details</h2><div class="form-grid"><label>Delivery name<input name="name" required maxlength="120" value="${escapeHtml(profile.name)}"></label><label>Phone<input name="phone" type="tel" required value="${escapeHtml(profile.phone || '')}"></label></div><label>Address line<input name="line1" required minlength="5" maxlength="200" value="${escapeHtml(address.line1 || '')}"></label><label>Address line 2 <small>optional</small><input name="line2" maxlength="200" value="${escapeHtml(address.line2 || '')}"></label><div class="form-grid"><label>City<input name="city" required value="${escapeHtml(address.city || '')}"></label><label>Region<input name="region" required value="${escapeHtml(address.region || '')}"></label><label>Postal code<input name="postalCode" required value="${escapeHtml(address.postalCode || '')}"></label></div>${paymentOptions(paymentConfig)}<div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary btn-lg" type="submit" data-checkout-submit>Place Order</button></form><aside class="order-summary"><h2>Your plants</h2>${cart.items.map((item) => `<div><span>${escapeHtml(item.name)} × ${item.quantity}</span><strong>${formatMoney(Number(item.price) * item.quantity, item.currency)}</strong></div>`).join('')}<hr><div class="summary-total"><span>Total</span><strong>${formatMoney(cart.totalAmount, cart.currency)}</strong></div></aside></div>`,
    ),
  };
}

export async function ordersPage() {
  const { data, meta } = await api('/orders?pageSize=20');
  return {
    title: 'My orders',
    html: layout(
      'My orders',
      '/customer/orders',
      data.length
        ? `<section class="dashboard-card"><div class="card-heading"><h2>${meta.total} order${meta.total === 1 ? '' : 's'}</h2></div>${orderRows(data)}</section>`
        : emptyView(
            'No orders yet',
            'Once you check out, order progress will appear here.',
            '<a class="btn btn-primary" href="/shop" data-link>Find a plant</a>',
          ),
    ),
  };
}

export async function orderDetailPage(id) {
  const paymentReturn = new URL(window.location.href).searchParams.get('payment');
  if (paymentReturn === 'cancelled') {
    try {
      await api(`/orders/${id}/payment/cancel`, { method: 'POST' });
    } catch (error) {
      if (error.code !== 'PAYMENT_ALREADY_COMPLETED') throw error;
    }
    window.history.replaceState({}, '', `/customer/orders/${id}`);
  }
  const { data: order } = await api(`/orders/${id}`);
  const paymentMethod = order.payment_method === 'card' ? 'Credit/Debit Card' : 'Cash on Delivery';
  const paymentNotice =
    order.payment_method === 'card' && order.payment_status === 'paid'
      ? '<div class="alert alert-success"><strong>Payment Successful!</strong> PayFast verified your transaction and your order is confirmed.</div>'
      : order.payment_method === 'card' && order.payment_status === 'failed'
        ? '<div class="alert alert-danger"><strong>Payment Failed. Please try again.</strong> Your order is saved and has not been marked paid.</div>'
        : paymentReturn === 'return'
          ? '<div class="alert alert-warning">PayFast returned you to Leafy, but backend verification is still pending. This page will never show paid until the signed gateway callback is verified.</div>'
          : order.payment_method === 'card' &&
              (paymentReturn === 'cancelled' || order.payment_status === 'cancelled')
            ? '<div class="alert alert-warning">Card checkout was cancelled. Your order is saved and you can retry below.</div>'
            : '';
  const canRetryPayment =
    order.payment_method === 'card' && ['failed', 'cancelled'].includes(order.payment_status);
  const canCancelOrder =
    order.status === 'pending' &&
    !(order.payment_method === 'card' && order.payment_status === 'paid');
  return {
    title: `Order ${order.order_number}`,
    html: layout(
      `Order ${order.order_number}`,
      '/customer/orders',
      `${paymentNotice}<div class="detail-heading"><div>${statusChip(order.status)}<p>Placed ${formatDate(order.created_at)}</p></div><div><strong>${formatMoney(order.total_amount, order.currency)}</strong>${canCancelOrder ? `<button class="btn btn-sm btn-outline-danger ms-3" data-action="cancel-order" data-order-id="${order.id}">Cancel order</button>` : ''}</div></div><div class="dashboard-grid"><section class="dashboard-card"><h2>Items</h2>${order.items.map((item) => `<article class="order-item"><div><strong>${escapeHtml(item.product_name_snapshot)}</strong><small>${escapeHtml(item.nursery_name)} · Qty ${item.quantity}</small></div><div>${statusChip(item.status)}<strong>${formatMoney(Number(item.unit_price_snapshot) * item.quantity, order.currency)}</strong></div></article>`).join('')}</section><aside class="dashboard-card"><h2>Delivery</h2><p><strong>${escapeHtml(order.delivery_name)}</strong><br>${escapeHtml(order.address_snapshot.line1)}<br>${escapeHtml(order.address_snapshot.city)}, ${escapeHtml(order.address_snapshot.region)} ${escapeHtml(order.address_snapshot.postalCode)}<br>${escapeHtml(order.phone)}</p><h2>Payment</h2><p>${escapeHtml(paymentMethod)} · ${statusChip(order.payment_status)}</p>${order.payment_reference ? `<small>Verified reference: ${escapeHtml(order.payment_reference)}</small>` : ''}${order.payment_method === 'card' && order.payment_status === 'pending' ? `<p><small>Awaiting signed gateway verification. <a href="/customer/orders/${order.id}" data-link>Refresh status</a></small></p>` : ''}${canRetryPayment ? `<button class="btn btn-primary w-100" type="button" data-action="retry-payment" data-order-id="${order.id}">Retry secure card payment</button>` : ''}</aside></div>`,
    ),
  };
}

export async function gardenPage() {
  const { data } = await api('/garden');
  return {
    title: 'My Garden',
    html: layout(
      'My Garden',
      '/customer/garden',
      `<div class="card-heading"><p>Keep notes for plants you own. Care needs change with seasons and conditions.</p><button class="btn btn-primary" type="button" data-action="toggle-panel" data-target="garden-form">Add a plant</button></div><form id="garden-form" class="dashboard-card surface-form collapsible" data-form="garden"><h2>Add to your garden</h2><label>Nickname<input name="nickname" required maxlength="120" placeholder="e.g. Sunny"></label><div class="form-grid"><label>Delivered order item ID <small>optional</small><input name="sourceOrderItemId" inputmode="numeric"></label><label>Acquired date<input name="acquiredAt" type="date" max="${new Date().toISOString().slice(0, 10)}"></label></div><label>Notes<textarea name="notes" maxlength="5000" rows="3"></textarea></label><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Save plant</button></form>${data.length ? `<div class="garden-grid">${data.map((plant) => `<article class="garden-card"><div class="garden-image">${plant.image_url ? `<img src="${safeImageUrl(plant.image_url)}" alt="${escapeHtml(plant.nickname)}">` : '<span aria-hidden="true">🌱</span>'}</div><div><p class="eyebrow">${escapeHtml(plant.plant_name || 'Personal plant')}</p><h2>${escapeHtml(plant.nickname)}</h2><p>${escapeHtml(plant.notes || 'No notes yet.')}</p><small>${plant.next_reminder_at ? `Next reminder ${formatDate(plant.next_reminder_at)}` : 'No active reminders'}</small></div></article>`).join('')}</div>` : emptyView('Your garden is empty', 'Add a delivered purchase or a plant you already own.')}`,
    ),
  };
}

export async function remindersPage() {
  const [{ data: reminders }, { data: garden }] = await Promise.all([
    api('/reminders?includeInactive=true'),
    api('/garden'),
  ]);
  return {
    title: 'Care reminders',
    html: layout(
      'Care reminders',
      '/customer/reminders',
      `<div class="card-heading"><p>Schedules are yours to adapt as light, weather and seasons change.</p><button class="btn btn-primary" data-action="toggle-panel" data-target="reminder-form">New reminder</button></div><form id="reminder-form" class="dashboard-card surface-form collapsible" data-form="reminder"><div class="form-grid"><label>Garden plant<select name="gardenPlantId" required><option value="">Choose a plant</option>${garden.map((plant) => `<option value="${plant.id}">${escapeHtml(plant.nickname)}</option>`).join('')}</select></label><label>Type<select name="type"><option value="watering">Watering</option><option value="fertilizing">Fertilizing</option><option value="inspection">Inspection</option><option value="custom">Custom</option></select></label></div><label>Reminder title<input name="title" required maxlength="120" placeholder="Check soil moisture"></label><div class="form-grid"><label>Every how many days?<input name="intervalDays" type="number" min="1" max="3650" required></label><label>First due date<input name="nextDueAt" type="datetime-local" required></label></div><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Save reminder</button></form>${reminders.length ? `<div class="dashboard-card">${reminders.map((reminder) => `<article class="reminder-manage"><div><span class="reminder-type">${escapeHtml(reminder.type)}</span><h2>${escapeHtml(reminder.title)}</h2><p>${escapeHtml(reminder.nickname)} · every ${reminder.interval_days} days</p><small>Due ${formatDate(reminder.next_due_at, { time: true })}</small></div><div>${reminder.is_active ? statusChip('active') : statusChip('paused')}<button class="btn btn-sm btn-primary" data-action="complete-reminder" data-reminder-id="${reminder.id}" data-due="${escapeHtml(new Date(reminder.next_due_at).toISOString())}" ${reminder.is_active ? '' : 'disabled'}>Mark done</button><button class="btn btn-sm btn-outline-dark" data-action="toggle-reminder" data-reminder-id="${reminder.id}" data-active="${reminder.is_active}">${reminder.is_active ? 'Pause' : 'Resume'}</button></div></article>`).join('')}</div>` : emptyView('No reminders yet', 'Create reminders only when they are useful for your routine.')}`,
    ),
  };
}

export async function profilePage() {
  const { data: profile } = await api('/profile');
  const address = profile.address ?? {};
  return {
    title: 'Profile',
    html: layout(
      'Profile & security',
      '/customer/profile',
      `<div class="dashboard-grid"><form class="dashboard-card surface-form" data-form="profile"><h2>Personal information</h2><label>Name<input name="name" value="${escapeHtml(profile.name)}" required></label><label>Email<input value="${escapeHtml(profile.email)}" disabled><small>Email changes require support.</small></label><label>Phone<input name="phone" type="tel" value="${escapeHtml(profile.phone || '')}"></label><h3>Default delivery address</h3><label>Address line<input name="line1" value="${escapeHtml(address.line1 || '')}"></label><div class="form-grid"><label>City<input name="city" value="${escapeHtml(address.city || '')}"></label><label>Region<input name="region" value="${escapeHtml(address.region || '')}"></label><label>Postal code<input name="postalCode" value="${escapeHtml(address.postalCode || '')}"></label></div><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Save profile</button></form><form class="dashboard-card surface-form" data-form="password"><h2>Change password</h2><label>Current password<input name="currentPassword" type="password" autocomplete="current-password" required></label><label>New password<input name="newPassword" type="password" autocomplete="new-password" required minlength="10"></label><div class="form-feedback" aria-live="polite"></div><button class="btn btn-outline-dark" type="submit">Update password</button></form></div>`,
    ),
  };
}
