import { api } from '../api.js';
import {
  dashboardLayout,
  deliveryEstimateMarkup,
  emptyView,
  escapeHtml,
  formatDate,
  formatMoney,
  safeImageUrl,
  statusChip,
} from '../ui.js';

const navigation = [
  ['/customer', 'Overview'],
  ['/customer/orders', 'My orders'],
  ['/customer/orders/delivered', 'Delivered orders'],
  ['/customer/garden', 'My Garden'],
  ['/customer/reminders', 'Care reminders'],
  ['/customer/profile', 'Profile'],
];

function layout(title, active, content) {
  return dashboardLayout({
    title,
    eyebrow: 'Customer dashboard',
    navigation,
    active,
    content: `<div class="dashboard-shopping-link"><a class="btn btn-outline-dark btn-sm" href="/shop" data-link>Continue shopping</a></div>${content}`,
  });
}

export async function customerOverviewPage() {
  const [orders, delivered, garden, reminders] = await Promise.all([
    api('/orders?pageSize=3'),
    api('/orders?status=delivered&pageSize=1'),
    api('/garden'),
    api('/reminders'),
  ]);
  const due = reminders.data.filter((item) => new Date(item.next_due_at) <= new Date());
  return {
    title: 'Your Leafy overview',
    html: layout(
      'Welcome back',
      '/customer',
      `<div class="metric-grid"><article><small>All orders</small><strong>${orders.meta.total}</strong><a href="/customer/orders" data-link>View orders</a></article><article><small>Delivered orders</small><strong>${delivered.meta.total}</strong><a href="/customer/orders/delivered" data-link>View delivered</a></article><article><small>Garden plants</small><strong>${garden.data.length}</strong><a href="/customer/garden" data-link>View garden</a></article><article><small>Due reminders</small><strong>${due.length}</strong><a href="/customer/reminders" data-link>Review reminders</a></article></div>
      <div class="dashboard-grid"><section class="dashboard-card"><div class="card-heading"><h2>Recent orders</h2><a href="/customer/orders" data-link>View all</a></div>${orders.data.length ? orderRows(orders.data) : emptyView('No orders yet', 'Your first order will appear here.', '<a class="btn btn-primary" href="/shop" data-link>Shop plants</a>')}</section><section class="dashboard-card"><div class="card-heading"><h2>Coming up</h2><a href="/customer/reminders" data-link>Manage</a></div>${reminders.data.length ? reminders.data.slice(0, 4).map(reminderRow).join('') : '<p class="text-secondary">No active reminders. Add one from My Garden whenever it helps.</p>'}</section></div>`,
    ),
  };
}

function orderRows(orders) {
  return `<div class="data-list order-list">${orders
    .map((order) => {
      const plantNames = Array.isArray(order.product_names) ? order.product_names : [];
      return `<a class="data-row order-card-row" href="/customer/orders/${order.id}" data-link>
        <div class="order-card-summary">
          <strong>${escapeHtml(order.order_number)}</strong>
          <span class="order-plant-names">${plantNames.map((name) => escapeHtml(name)).join(' · ')}</span>
          <small>${formatDate(order.created_at)}</small>
        </div>
        <div class="order-card-meta">${statusChip(order.status)}<strong>${formatMoney(order.total_amount, order.currency)}</strong></div>
      </a>`;
    })
    .join('')}</div>`;
}

function claimOrderModal() {
  return `<div class="modal fade" id="claim-order-modal" tabindex="-1" aria-labelledby="claim-order-title" aria-hidden="true">
    <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
      <form class="modal-content claim-order-form" data-form="claim-order">
        <div class="modal-header">
          <h2 class="modal-title" id="claim-order-title">Claim a Guest Order</h2>
          <button class="btn-close" type="button" data-bs-dismiss="modal" aria-label="Close"></button>
        </div>
        <div class="modal-body">
          <p class="text-secondary">Enter the order number and private tracking token shown after guest checkout. A matching email address alone is never enough.</p>
          <div class="form-grid claim-order-fields"><label>Order number<input name="orderNumber" required maxlength="40" autocomplete="off" placeholder="LFY-..."></label><label>Private tracking token<input name="trackingToken" required minlength="40" maxlength="120" autocomplete="off"></label></div>
          <div class="form-feedback" aria-live="polite"></div>
        </div>
        <div class="modal-footer"><button class="btn btn-outline-dark" type="button" data-bs-dismiss="modal">Cancel</button><button class="btn btn-primary" type="submit">Add to My Orders</button></div>
      </form>
    </div>
  </div>`;
}

function reminderRow(reminder) {
  const due = new Date(reminder.next_due_at) <= new Date();
  return `<article class="reminder-row"><div><span class="reminder-type">${escapeHtml(reminder.type)}</span><strong>${escapeHtml(reminder.title)}</strong><small>${escapeHtml(reminder.nickname)}</small></div><time class="${due ? 'text-danger' : ''}">${formatDate(reminder.next_due_at)}</time></article>`;
}

export async function ordersPage() {
  const { data, meta } = await api('/orders?pageSize=20');
  return {
    title: 'My orders',
    html: layout(
      'My orders',
      '/customer/orders',
      `<div class="orders-page-actions"><button class="btn btn-outline-dark" type="button" data-bs-toggle="modal" data-bs-target="#claim-order-modal">Claim a Guest Order</button></div>
      ${
        data.length
          ? `<section class="dashboard-card"><div class="card-heading"><h2>${meta.total} order${meta.total === 1 ? '' : 's'}</h2></div>${orderRows(data)}</section>`
          : emptyView(
              'No orders yet',
              'Once you check out, order progress will appear here.',
              '<a class="btn btn-primary" href="/shop" data-link>Find a plant</a>',
            )
      }
      ${claimOrderModal()}`,
    ),
  };
}

export async function deliveredOrdersPage() {
  const { data, meta } = await api('/orders?status=delivered&pageSize=20');
  return {
    title: 'Delivered orders',
    html: layout(
      'Delivered orders',
      '/customer/orders/delivered',
      data.length
        ? `<section class="dashboard-card"><div class="card-heading"><h2>${meta.total} delivered order${meta.total === 1 ? '' : 's'}</h2></div>${orderRows(data)}</section>`
        : emptyView('No delivered orders yet', 'Completed deliveries will remain available here.'),
    ),
  };
}

export async function orderDetailPage(id) {
  const { data: order } = await api(`/orders/${id}`);
  const isHistoricalOnlinePayment = order.payment_method !== 'cod';
  const paymentMethod =
    order.payment_provider === 'simulation'
      ? 'Simulated card payment (test only)'
      : isHistoricalOnlinePayment
        ? 'Previous online payment'
        : 'Cash on Delivery';
  const paymentNotice =
    isHistoricalOnlinePayment && order.payment_status === 'paid'
      ? '<div class="alert alert-success">This order has a previously verified online payment.</div>'
      : isHistoricalOnlinePayment
        ? '<div class="alert alert-warning">Online payment is no longer available. Contact support if you need help with this earlier order.</div>'
        : '';
  const canCancelOrder =
    order.status === 'pending' && !(isHistoricalOnlinePayment && order.payment_status === 'paid');
  return {
    title: `Order ${order.order_number}`,
    html: layout(
      `Order ${order.order_number}`,
      '/customer/orders',
      `${paymentNotice}<div class="detail-heading"><div>${statusChip(order.status)}<p>Placed ${formatDate(order.created_at)}</p></div><div><strong>${formatMoney(order.total_amount, order.currency)}</strong>${canCancelOrder ? `<button class="btn btn-sm btn-outline-danger ms-3" data-action="cancel-order" data-order-id="${order.id}">Cancel order</button>` : ''}</div></div><div class="dashboard-grid"><section class="dashboard-card"><h2>Items</h2>${order.items.map((item) => `<article class="order-item"><div><strong>${escapeHtml(item.product_name_snapshot)}</strong><small>${escapeHtml(item.nursery_name)} · Qty ${item.quantity}</small></div><div>${statusChip(item.status)}<strong>${formatMoney(Number(item.unit_price_snapshot) * item.quantity, order.currency)}</strong></div></article>`).join('')}</section><aside class="dashboard-card"><h2>Delivery</h2><p><strong>${escapeHtml(order.delivery_name)}</strong><br>${escapeHtml(order.address_snapshot.line1)}<br>${escapeHtml(order.address_snapshot.city)}, ${escapeHtml(order.address_snapshot.region)} ${escapeHtml(order.address_snapshot.postalCode)}<br>${escapeHtml(order.phone)}</p>${deliveryEstimateMarkup(order.delivery_estimate, { compact: true })}<h2>Payment</h2><p>${escapeHtml(paymentMethod)} · ${statusChip(order.payment_status)}</p>${order.payment_reference ? `<small>Verified reference: ${escapeHtml(order.payment_reference)}</small>` : ''}<dl class="order-total-breakdown"><div><dt>Products subtotal</dt><dd>${formatMoney(order.subtotal_amount, order.currency)}</dd></div><div><dt>Delivery charges</dt><dd>${formatMoney(order.delivery_amount, order.currency)}</dd></div><div><dt>Grand total</dt><dd><strong>${formatMoney(order.total_amount, order.currency)}</strong></dd></div></dl></aside></div>`,
    ),
  };
}

export async function gardenPage() {
  const [{ data }, { data: eligiblePurchases }] = await Promise.all([
    api('/garden'),
    api('/garden/eligible-purchases'),
  ]);
  return {
    title: 'My Garden',
    html: layout(
      'My Garden',
      '/customer/garden',
      `<div class="card-heading"><p>Keep notes for plants you own. Care needs change with seasons and conditions.</p><button class="btn btn-primary" type="button" data-action="toggle-panel" data-target="garden-form">Add a plant</button></div><form id="garden-form" class="dashboard-card surface-form collapsible" data-form="garden"><h2>Add to your garden</h2><div class="form-grid"><label>Delivered plant <small>optional</small><select name="sourceOrderItemId" data-garden-purchase><option value="">Choose from delivered plants</option>${eligiblePurchases.map((purchase) => `<option value="${purchase.source_order_item_id}" data-plant-name="${escapeHtml(purchase.plant_name)}" data-delivered-date="${new Date(purchase.delivered_at).toISOString().slice(0, 10)}">${escapeHtml(purchase.plant_name)}${purchase.quantity > 1 ? ` × ${purchase.quantity}` : ''}</option>`).join('')}</select><small>${eligiblePurchases.length ? 'Selecting a purchase fills the plant name automatically.' : 'Delivered purchases not already in your garden will appear here.'}</small></label><label>Plant name<input name="nickname" required maxlength="120" placeholder="e.g. Snake Plant" autocomplete="off"></label></div><div class="form-grid"><label>Acquired date<input name="acquiredAt" type="date" max="${new Date().toISOString().slice(0, 10)}"></label></div><label>Notes<textarea name="notes" maxlength="5000" rows="3"></textarea></label><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Save plant</button></form>${data.length ? `<div class="garden-grid">${data.map((plant) => `<article class="garden-card"><div class="garden-image">${plant.image_url ? `<img src="${safeImageUrl(plant.image_url)}" alt="${escapeHtml(plant.nickname)}">` : '<span aria-hidden="true">🌱</span>'}</div><div><p class="eyebrow">${escapeHtml(plant.plant_name || 'Personal plant')}</p><h2>${escapeHtml(plant.nickname)}</h2><p>${escapeHtml(plant.notes || 'No notes yet.')}</p><small>${plant.next_reminder_at ? `Next reminder ${formatDate(plant.next_reminder_at)}` : 'No active reminders'}</small></div></article>`).join('')}</div>` : emptyView('Your garden is empty', 'Add a delivered purchase or a plant you already own.')}`,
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
      `<div class="card-heading"><p>Schedules are yours to adapt as light, weather and seasons change.</p><button class="btn btn-primary" data-action="toggle-panel" data-target="reminder-form">New reminder</button></div><form id="reminder-form" class="dashboard-card surface-form collapsible" data-form="reminder"><div class="form-grid"><label>Garden plant<select name="gardenPlantId" required><option value="">Choose a plant</option>${garden.map((plant) => `<option value="${plant.id}">${escapeHtml(plant.nickname)}</option>`).join('')}</select></label><label>Type<select name="type" data-reminder-type><option value="watering">Watering</option><option value="fertilizing">Fertilizing</option><option value="inspection">Inspection</option><option value="custom">Custom</option></select></label></div><label data-standard-reminder-title>Reminder title<input name="title" required maxlength="120" placeholder="Check soil moisture"></label><label data-custom-reminder-title hidden>Custom reminder name<input name="customTitle" disabled maxlength="120" placeholder="e.g. Rotate the pot"></label><div class="form-grid"><label>Remind me daily for how many days?<input name="durationDays" type="number" min="1" max="3650" required data-reminder-duration></label><label>First reminder date and time<input name="nextDueAt" type="datetime-local" required data-reminder-due></label></div><p class="text-secondary" data-reminder-schedule-summary>Choose how many days you need the reminder and the first reminder time.</p><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Save reminder</button></form>${reminders.length ? `<div class="dashboard-card">${reminders.map((reminder) => `<article class="reminder-manage"><div><span class="reminder-type">${escapeHtml(reminder.type)}</span><h2>${escapeHtml(reminder.title)}</h2><p>${escapeHtml(reminder.nickname)} · daily at ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(reminder.next_due_at))} · ${reminder.remaining_days} day${reminder.remaining_days === 1 ? '' : 's'} remaining</p><small>Due ${formatDate(reminder.next_due_at, { time: true })}</small></div><div>${reminder.is_active ? statusChip('active') : statusChip('paused')}<button class="btn btn-sm btn-primary" data-action="complete-reminder" data-reminder-id="${reminder.id}" data-due="${escapeHtml(new Date(reminder.next_due_at).toISOString())}" ${reminder.is_active ? '' : 'disabled'}>Mark done</button><button class="btn btn-sm btn-outline-dark" data-action="toggle-reminder" data-reminder-id="${reminder.id}" data-active="${reminder.is_active}">${reminder.is_active ? 'Pause' : 'Resume'}</button></div></article>`).join('')}</div>` : emptyView('No reminders yet', 'Create reminders only when they are useful for your routine.')}`,
    ),
  };
}

export async function remindersV2Page() {
  const [{ data: reminders }, { data: garden }] = await Promise.all([
    api('/reminders?includeInactive=true'),
    api('/garden'),
  ]);
  const gardenOptions = garden
    .map((plant) => `<option value="${plant.id}">${escapeHtml(plant.nickname)}</option>`)
    .join('');
  const reminderCards = reminders
    .map((reminder) => {
      const active = reminder.status === 'active';
      const editable = ['active', 'paused'].includes(reminder.status);
      const startDate = String(reminder.start_date).slice(0, 10);
      const reminderTime = String(reminder.reminder_time).slice(0, 5);
      return `<article class="reminder-manage"><div><span class="reminder-type">${escapeHtml(reminder.type)}</span><h2>${escapeHtml(reminder.title)}</h2><p>${escapeHtml(reminder.nickname)} · daily at ${escapeHtml(reminderTime)} PKT · ${reminder.remaining_days} day${reminder.remaining_days === 1 ? '' : 's'} remaining</p><small>${active ? `Next reminder ${formatDate(reminder.next_due_at, { time: true })}` : `Started ${escapeHtml(startDate)}`}</small></div><div>${statusChip(reminder.status)}${editable ? `<button class="btn btn-sm btn-outline-dark" data-action="edit-reminder" data-reminder-id="${reminder.id}" data-garden-plant-id="${reminder.garden_plant_id}" data-reminder-type="${escapeHtml(reminder.type)}" data-reminder-title="${escapeHtml(reminder.title)}" data-start-date="${escapeHtml(startDate)}" data-reminder-time="${escapeHtml(reminderTime)}" data-duration-days="${reminder.duration_days}">Edit</button><button class="btn btn-sm btn-outline-dark" data-action="toggle-reminder" data-reminder-id="${reminder.id}" data-active="${active}">${active ? 'Pause' : 'Resume'}</button><button class="btn btn-sm btn-outline-danger" data-action="cancel-reminder" data-reminder-id="${reminder.id}">Cancel</button>` : ''}</div></article>`;
    })
    .join('');
  const content = `<div class="card-heading"><p>Reminders run daily in Pakistan Standard Time for the duration you choose.</p><button class="btn btn-primary" data-action="new-reminder">New reminder</button></div><form id="reminder-form" class="dashboard-card surface-form collapsible" data-form="reminder" data-first-reminder="${reminders.length === 0}"><input name="reminderId" type="hidden"><div class="form-grid"><label>Garden plant<select name="gardenPlantId" required><option value="">Choose a plant</option>${gardenOptions}</select></label><label>Type<select name="type" data-reminder-type><option value="watering">Watering</option><option value="fertilizing">Fertilizing</option><option value="inspection">Inspection</option><option value="custom">Custom</option></select></label></div><label data-standard-reminder-title>Reminder title<input name="title" required maxlength="120" placeholder="Water the plant"></label><label data-custom-reminder-title hidden>Custom reminder name<input name="customTitle" disabled maxlength="120" placeholder="e.g. Rotate the pot"></label><div class="form-grid reminder-schedule-grid"><label>Start date<input name="startDate" type="date" required data-reminder-start></label><label>Reminder time <small>Pakistan time</small><input name="reminderTime" type="time" required data-reminder-time></label><label>Duration in days<input name="durationDays" type="number" min="1" max="3650" required data-reminder-duration></label></div><p class="text-secondary" data-reminder-schedule-summary>Choose a start date, time and duration.</p><div class="form-feedback" aria-live="polite"></div><div class="button-row"><button class="btn btn-primary" type="submit">Save reminder</button><button class="btn btn-outline-dark" type="button" data-action="cancel-reminder-edit" hidden>Cancel edit</button></div></form>${reminders.length ? `<div class="dashboard-card">${reminderCards}</div>` : emptyView('No reminders yet', 'Create a daily watering reminder for a plant in your garden.')}`;
  return {
    title: 'Care reminders',
    html: layout('Care reminders', '/customer/reminders', content),
  };
}

export async function profilePage() {
  const [{ data: profile }, { data: pushConfiguration }] = await Promise.all([
    api('/profile'),
    api('/push/config'),
  ]);
  const address = profile.address ?? {};
  return {
    title: 'Profile',
    html: layout(
      'Profile & security',
      '/customer/profile',
      `<section class="dashboard-card push-settings" data-push-settings data-configured="${pushConfiguration.configured}"><div><p class="eyebrow">Notification settings</p><h2>Care reminder notifications</h2><p class="text-secondary">Manage background reminders for this browser and device.</p><p class="form-feedback" data-push-feedback aria-live="polite"></p></div><div class="button-row"><button class="btn btn-primary" type="button" data-action="enable-push" ${pushConfiguration.configured ? '' : 'disabled'}>Enable notifications</button><button class="btn btn-outline-dark" type="button" data-action="disable-push" hidden>Disable</button></div>${pushConfiguration.configured ? '' : '<small>Web Push credentials are not configured on the server yet.</small>'}</section><div class="dashboard-grid"><form class="dashboard-card surface-form" data-form="profile"><h2>Personal information</h2><label>Name<input name="name" value="${escapeHtml(profile.name)}" required></label><label>Email<input value="${escapeHtml(profile.email)}" disabled><small>Email changes require support.</small></label><label>Phone<input name="phone" type="tel" value="${escapeHtml(profile.phone || '')}"></label><h3>Default delivery address</h3><label>Address line<input name="line1" value="${escapeHtml(address.line1 || '')}"></label><div class="form-grid"><label>City<input name="city" value="${escapeHtml(address.city || '')}"></label><label>Region<input name="region" value="${escapeHtml(address.region || '')}"></label><label>Postal code<input name="postalCode" value="${escapeHtml(address.postalCode || '')}"></label></div><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Save profile</button></form><form class="dashboard-card surface-form" data-form="password"><h2>Change password</h2><label>Current password<input name="currentPassword" type="password" autocomplete="current-password" required></label><label>New password<input name="newPassword" type="password" autocomplete="new-password" required minlength="10"></label><div class="form-feedback" aria-live="polite"></div><button class="btn btn-outline-dark" type="submit">Update password</button></form></div>`,
    ),
  };
}
