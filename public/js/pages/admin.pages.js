import { api } from '../api.js';
import {
  dashboardLayout,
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
  ['/admin/plants', 'Plant moderation'],
  ['/admin/orders', 'Orders'],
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
  const paymentStatus = url.searchParams.get('paymentStatus') || '';
  const { data, meta } = await api(
    `/admin/orders?pageSize=50${paymentStatus ? `&paymentStatus=${paymentStatus}` : ''}`,
  );
  return {
    title: 'Order monitoring',
    html: layout(
      'Order monitoring',
      '/admin/orders',
      `<div class="results-toolbar"><p>${meta.total} order${meta.total === 1 ? '' : 's'}</p><form action="/admin/orders" data-navigation-form><label>Payment status<select name="paymentStatus"><option value="">All payment states</option>${['pending', 'paid', 'failed', 'cancelled'].map((value) => `<option value="${value}" ${value === paymentStatus ? 'selected' : ''}>${value.replace('_', ' ')}</option>`).join('')}</select></label></form></div><section class="dashboard-card responsive-table"><table><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Fulfilment</th><th>Payment</th><th>Total</th><th>Placed</th></tr></thead><tbody>${data.map((order) => `<tr><td><strong>${escapeHtml(order.order_number)}</strong></td><td>${escapeHtml(order.customer_name)}<small>${escapeHtml(order.customer_email)}</small></td><td>${order.item_count}</td><td>${statusChip(order.status)}</td><td>${statusChip(order.payment_status)}<small>${escapeHtml(order.payment_method === 'cod' ? 'COD' : 'ONLINE (historical)')}</small></td><td>${formatMoney(order.total_amount, order.currency)}</td><td>${formatDate(order.created_at)}</td></tr>`).join('')}</tbody></table></section>`,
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
