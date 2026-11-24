import { api } from '../api.js';
import {
  dashboardLayout,
  deliveryEstimateMarkup,
  emptyView,
  escapeHtml,
  formatDate,
  formatMoney,
  statusChip,
} from '../ui.js';

const navigation = [
  ['/admin', 'Overview'],
  ['/admin/nurseries', 'Nurseries'],
  ['/admin/categories', 'Categories'],
  ['/admin/delivery-holidays', 'Delivery Holidays'],
  ['/admin/plants', 'Plant moderation'],
  ['/admin/orders', 'Orders'],
  ['/admin/orders/delivered', 'Delivered Orders'],
  ['/admin/orders/cancelled', 'Cancelled Orders'],
  ['/admin/users', 'Users'],
  ['/admin/reports', 'Reports'],
];

function layout(title, active, content) {
  return dashboardLayout({ title, eyebrow: 'Admin console', navigation, active, content });
}

export async function adminOverviewPage() {
  const [{ data: report }, nurseries] = await Promise.all([
    api('/admin/reports'),
    api('/admin/nurseries?status=pending&pageSize=5'),
  ]);
  return {
    title: 'Admin overview',
    html: layout(
      'Platform overview',
      '/admin',
      `<div class="metric-grid"><article><small>Customers</small><strong>${report.customers}</strong></article><article><small>Approved nurseries</small><strong>${report.approvedNurseries}</strong></article><article><small>Active products</small><strong>${report.activeProducts}</strong></article><article><small>Completed sales</small><strong>${formatMoney(report.completedSales)}</strong></article></div><section class="dashboard-card"><div class="card-heading"><h2>Pending nursery applications</h2><a href="/admin/nurseries" data-link>Review all</a></div>${nurseries.data.length ? nurseryRows(nurseries.data) : '<p class="text-secondary">No applications are waiting.</p>'}</section>`,
    ),
  };
}

function nurseryRows(items) {
  return `<div class="data-list">${items.map((item) => `<div class="data-row"><div><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.owner_name)} · ${escapeHtml(item.service_area)}</small></div><div>${statusChip(item.approval_status)}<a class="btn btn-sm btn-outline-dark" href="/admin/nurseries?id=${item.id}" data-link>Review</a></div></div>`).join('')}</div>`;
}

export async function adminNurseriesPage(url) {
  const status = url.searchParams.get('status') || 'pending';
  const { data, meta } = await api(`/admin/nurseries?status=${status}&pageSize=30`);
  return {
    title: 'Nursery approvals',
    html: layout(
      'Nursery approvals',
      '/admin/nurseries',
      `<div class="results-toolbar"><p>${meta.total} ${escapeHtml(status)} application${meta.total === 1 ? '' : 's'}</p><form action="/admin/nurseries" data-navigation-form><label>Status<select name="status">${['pending', 'approved', 'rejected', 'suspended'].map((value) => `<option value="${value}" ${value === status ? 'selected' : ''}>${value}</option>`).join('')}</select></label></form></div>${data.length ? `<section class="application-grid">${data.map((item) => `<article class="dashboard-card application-card"><div>${statusChip(item.approval_status)}<h2>${escapeHtml(item.name)}</h2><p>${escapeHtml(item.description)}</p><dl><div><dt>Owner</dt><dd>${escapeHtml(item.owner_name)}<br>${escapeHtml(item.owner_email)}</dd></div><div><dt>Area</dt><dd>${escapeHtml(item.service_area)}</dd></div><div><dt>Applied</dt><dd>${formatDate(item.created_at)}</dd></div></dl></div>${item.approval_status === 'pending' ? `<form data-form="nursery-review" data-nursery-id="${item.id}"><label>Rejection reason <small>required only when rejecting</small><textarea name="reason" maxlength="500"></textarea></label><div class="form-feedback" aria-live="polite"></div><div class="button-row"><button class="btn btn-primary" name="decision" value="approved">Approve</button><button class="btn btn-outline-danger" name="decision" value="rejected">Reject</button></div></form>` : ''}</article>`).join('')}</section>` : emptyView('No nursery applications', `There are no ${status} applications right now.`)}`,
    ),
  };
}

export async function adminCategoriesPage() {
  const { data } = await api('/admin/categories');
  return {
    title: 'Categories',
    html: layout(
      'Plant categories',
      '/admin/categories',
      `<div class="dashboard-grid"><form class="dashboard-card surface-form" data-form="category"><h2>Add category</h2><label>Name<input name="name" required maxlength="100"></label><label>Description<textarea name="description" maxlength="500" rows="4"></textarea></label><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Add category</button></form><section class="dashboard-card"><h2>Existing categories</h2><div class="data-list">${data.map((item) => `<div class="data-row"><div><strong>${escapeHtml(item.name)}</strong><small>${item.plant_count} listings</small></div><div>${statusChip(item.is_active ? 'active' : 'inactive')}<button class="btn btn-sm btn-outline-dark" data-action="category-status" data-category-id="${item.id}" data-active="${item.is_active}">${item.is_active ? 'Deactivate' : 'Activate'}</button></div></div>`).join('')}</div></section></div>`,
    ),
  };
}

export async function adminDeliveryHolidaysPage() {
  const { data } = await api('/admin/delivery-holidays');
  const monthOptions = Array.from({ length: 12 }, (_, index) => {
    const value = index + 1;
    const label = new Intl.DateTimeFormat('en-PK', { month: 'long', timeZone: 'UTC' }).format(
      new Date(Date.UTC(2024, index, 1)),
    );
    return `<option value="${value}">${label}</option>`;
  }).join('');
  return {
    title: 'Delivery holidays',
    html: layout(
      'Delivery holiday calendar',
      '/admin/delivery-holidays',
      `<p class="text-secondary">Delivery estimates skip every Sunday and each active holiday below. Add changing holidays such as Eid and Ashura for their confirmed dates each year.</p><div class="dashboard-grid"><form class="dashboard-card surface-form" data-form="delivery-holiday"><h2>Add one-time holiday</h2><label>Name<input name="name" required minlength="2" maxlength="160" placeholder="Eid-ul-Fitr"></label><label>Date<input name="holidayDate" type="date" required></label><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Add holiday</button></form><form class="dashboard-card surface-form" data-form="delivery-holiday"><h2>Add annual holiday</h2><label>Name<input name="name" required minlength="2" maxlength="160" placeholder="Pakistan Day"></label><div class="form-grid"><label>Month<select name="recurringMonth" required>${monthOptions}</select></label><label>Day<input name="recurringDay" type="number" min="1" max="31" required></label></div><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Add annual holiday</button></form></div><section class="dashboard-card responsive-table"><h2>Configured holidays</h2><table><thead><tr><th>Holiday</th><th>Schedule</th><th>Status</th><th>Action</th></tr></thead><tbody>${data.map((holiday) => `<tr><td><strong>${escapeHtml(holiday.name)}</strong></td><td>${holiday.holiday_date ? formatDate(holiday.holiday_date, { dateStyle: 'long' }) : `Every year · ${escapeHtml(String(holiday.recurring_day))}/${escapeHtml(String(holiday.recurring_month))}`}</td><td>${statusChip(holiday.is_active ? 'active' : 'inactive')}</td><td><button class="btn btn-sm btn-outline-dark" data-action="delivery-holiday-status" data-holiday-id="${holiday.id}" data-active="${holiday.is_active}">${holiday.is_active ? 'Disable' : 'Enable'}</button></td></tr>`).join('')}</tbody></table></section>`,
    ),
  };
}

export async function adminUsersPage(url) {
  const role = url.searchParams.get('role') || '';
  const { data, meta } = await api(`/admin/users?pageSize=50${role ? `&role=${role}` : ''}`);
  return {
    title: 'Users',
    html: layout(
      'User management',
      '/admin/users',
      `<div class="results-toolbar"><p>${meta.total} account${meta.total === 1 ? '' : 's'}</p><form action="/admin/users" data-navigation-form><label>Role<select name="role"><option value="">All roles</option>${['customer', 'nursery_owner', 'admin'].map((value) => `<option value="${value}" ${value === role ? 'selected' : ''}>${value.replace('_', ' ')}</option>`).join('')}</select></label></form></div><section class="dashboard-card responsive-table"><table><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Joined</th><th>Action</th></tr></thead><tbody>${data.map((user) => `<tr><td><strong>${escapeHtml(user.name)}</strong><small>${escapeHtml(user.email)}</small></td><td>${escapeHtml(user.role.replace('_', ' '))}</td><td>${statusChip(user.status)}</td><td>${formatDate(user.created_at)}</td><td>${user.role === 'admin' ? 'Protected' : `<button class="btn btn-sm btn-outline-dark" data-action="user-status" data-user-id="${user.id}" data-status="${user.status}">${user.status === 'active' ? 'Suspend' : 'Reactivate'}</button>`}</td></tr>`).join('')}</tbody></table></section>`,
    ),
  };
}

export async function adminPlantsPage(url) {
  const status = url.searchParams.get('status') || '';
  const { data, meta } = await api(`/admin/plants?pageSize=50${status ? `&status=${status}` : ''}`);
  return {
    title: 'Plant moderation',
    html: layout(
      'Plant moderation',
      '/admin/plants',
      `<div class="results-toolbar"><p>${meta.total} listing${meta.total === 1 ? '' : 's'}</p><form action="/admin/plants" data-navigation-form><label>Status<select name="status"><option value="">All statuses</option>${['draft', 'active', 'archived', 'suspended'].map((value) => `<option value="${value}" ${value === status ? 'selected' : ''}>${value}</option>`).join('')}</select></label></form></div><section class="dashboard-card responsive-table"><table><thead><tr><th>Plant</th><th>Nursery</th><th>Price</th><th>Stock</th><th>Status</th><th>Moderate</th></tr></thead><tbody>${data.map((plant) => `<tr><td><strong>${escapeHtml(plant.name)}</strong><small>${escapeHtml(plant.category_name)}</small></td><td>${escapeHtml(plant.nursery_name)}</td><td>${formatMoney(plant.price, plant.currency)}</td><td>${plant.stock_quantity}</td><td>${statusChip(plant.status)}</td><td><button class="btn btn-sm btn-outline-dark" data-action="plant-status" data-plant-id="${plant.id}" data-status="${plant.status}">${plant.status === 'suspended' ? 'Restore' : 'Suspend'}</button></td></tr>`).join('')}</tbody></table></section>`,
    ),
  };
}

export async function adminOrdersPage(url) {
  const requestedView = url.pathname.split('/').at(-1);
  const view = ['all', 'delivered', 'cancelled'].includes(requestedView) ? requestedView : 'active';
  const { data, meta } = await api(`/admin/orders?pageSize=50&statusGroup=${view}`);
  const viewDetails = {
    all: { title: 'All orders', active: '/admin/orders' },
    active: { title: 'Active orders', active: '/admin/orders' },
    delivered: { title: 'Delivered orders', active: '/admin/orders/delivered' },
    cancelled: { title: 'Cancelled orders', active: '/admin/orders/cancelled' },
  }[view];
  return {
    title: viewDetails.title,
    html: layout(
      viewDetails.title,
      viewDetails.active,
      `${orderFilterNavigation(view)}<div class="results-toolbar"><p>${meta.total} ${view === 'all' ? '' : `${view} `}order${meta.total === 1 ? '' : 's'}</p></div>${data.length ? `<section class="dashboard-card responsive-table"><table><thead><tr><th>Order ID</th><th>Customer</th><th>Nursery</th><th>Amount</th><th>Date</th><th>Status</th><th>Details</th></tr></thead><tbody>${data.map((order) => `<tr><td><strong>${escapeHtml(order.order_number)}</strong><small>Database ID: ${escapeHtml(order.id)}</small></td><td>${escapeHtml(order.customer_name)}<small>${escapeHtml(order.customer_email)}</small></td><td>${escapeHtml(order.nursery_names)}</td><td>${formatMoney(order.total_amount, order.currency)}</td><td>${formatDate(order.created_at)}</td><td>${orderStatusChip(order.status)}</td><td><a class="btn btn-sm btn-outline-dark" href="/admin/orders/${order.id}" data-link>View details</a></td></tr>`).join('')}</tbody></table></section>` : emptyView(`No ${view === 'all' ? '' : `${view} `}orders`, 'Orders will appear here automatically when their fulfilment status matches this section.')}`,
    ),
  };
}

function orderFilterNavigation(activeView) {
  const filters = [
    ['all', '/admin/orders/all', 'All Orders'],
    ['active', '/admin/orders', 'Active Orders'],
    ['delivered', '/admin/orders/delivered', 'Delivered'],
    ['cancelled', '/admin/orders/cancelled', 'Cancelled'],
  ];
  return `<nav class="order-filter-nav" aria-label="Order filters">${filters.map(([view, href, label]) => `<a href="${href}" data-link ${view === activeView ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
}

function orderStatusChip(status) {
  return statusChip(status === 'packed' ? 'processing' : status);
}

export async function adminOrderDetailPage(id) {
  const { data: order } = await api(`/admin/orders/${id}`);
  const activeSection =
    order.status === 'cancelled'
      ? '/admin/orders/cancelled'
      : order.status === 'delivered'
        ? '/admin/orders/delivered'
        : '/admin/orders';
  const address = order.address_snapshot ?? {};
  return {
    title: `Order ${order.order_number}`,
    html: layout(
      `Order ${order.order_number}`,
      activeSection,
      `<div class="detail-heading"><div>${orderStatusChip(order.status)}<p>Placed ${formatDate(order.created_at, { time: true })}</p></div><a class="btn btn-outline-dark" href="${activeSection}" data-link>Back to orders</a></div><div class="dashboard-grid"><section class="dashboard-card"><h2>Order items</h2>${order.items.map((item) => `<article class="order-item"><div><strong>${escapeHtml(item.product_name_snapshot)}</strong><small>${escapeHtml(item.nursery_name)} · Qty ${item.quantity} · Item ID ${escapeHtml(item.id)}</small></div><div>${orderStatusChip(item.status)}<strong>${formatMoney(Number(item.unit_price_snapshot) * item.quantity, order.currency)}</strong></div></article>`).join('')}</section><aside class="dashboard-card"><h2>Customer & delivery</h2><p><strong>${escapeHtml(order.customer_name)}</strong><br>${escapeHtml(order.customer_email)}<br>${escapeHtml(order.phone)}</p><p>${escapeHtml(order.delivery_name)}<br>${escapeHtml(address.line1)}${address.line2 ? `<br>${escapeHtml(address.line2)}` : ''}<br>${escapeHtml(address.city)}, ${escapeHtml(address.region)} ${escapeHtml(address.postalCode)}</p>${deliveryEstimateMarkup(order.delivery_estimate, { compact: true })}<h2>Payment</h2><p>${escapeHtml(order.payment_method === 'cod' ? 'Cash on Delivery' : order.payment_provider === 'simulation' ? 'Simulated card payment (test only)' : 'Previous online payment')} · ${statusChip(order.payment_status)}</p><dl><div><dt>Subtotal</dt><dd>${formatMoney(order.subtotal_amount, order.currency)}</dd></div><div><dt>Delivery</dt><dd>${formatMoney(order.delivery_amount, order.currency)}</dd></div><div><dt>Total</dt><dd><strong>${formatMoney(order.total_amount, order.currency)}</strong></dd></div></dl></aside></div><section class="dashboard-card order-history"><h2>Status history</h2>${order.history.length ? `<div class="data-list">${order.history.map((entry) => `<div class="data-row"><div><strong>${escapeHtml(entry.product_name_snapshot || `Item ${entry.order_item_id}`)}</strong><small>${escapeHtml(entry.changed_by_name)} · ${formatDate(entry.changed_at, { time: true })}</small></div><div>${orderStatusChip(entry.new_status)}${entry.note ? `<small>${escapeHtml(entry.note)}</small>` : ''}</div></div>`).join('')}</div>` : '<p class="text-secondary">No status changes have been recorded.</p>'}</section>`,
    ),
  };
}

export async function adminReportsPage() {
  const { data } = await api('/admin/reports');
  return {
    title: 'Marketplace reports',
    html: layout(
      'Marketplace reports',
      '/admin/reports',
      `<div class="metric-grid"><article><small>Customers</small><strong>${data.customers}</strong></article><article><small>Approved nurseries</small><strong>${data.approvedNurseries}</strong></article><article><small>Active products</small><strong>${data.activeProducts}</strong></article><article><small>Orders</small><strong>${data.orders}</strong></article></div><section class="dashboard-card report-callout"><p class="eyebrow">Delivered marketplace value</p><strong>${formatMoney(data.completedSales)}</strong><p>Calculated from delivered order-item price snapshots, not mutable product prices.</p></section>`,
    ),
  };
}
