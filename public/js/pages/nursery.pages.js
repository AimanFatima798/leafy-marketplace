import { api } from '../api.js';
import {
  dashboardLayout,
  emptyView,
  escapeHtml,
  formatDate,
  formatMoney,
  safeImageUrl,
  statusChip,
} from '../ui.js';

const navigation = [
  ['/nursery', 'Overview'],
  ['/nursery/profile', 'Nursery profile'],
  ['/nursery/plants', 'Plants & stock'],
  ['/nursery/orders', 'Order fulfilment'],
  ['/nursery/reports', 'Reports'],
];

function layout(title, active, content) {
  return dashboardLayout({ title, eyebrow: 'Nursery workspace', navigation, active, content });
}

export async function nurseryOverviewPage() {
  const [{ data: profile }, reportResponse, plantsResponse, ordersResponse] = await Promise.all([
    api('/nursery/profile'),
    api('/nursery/reports?period=30').catch(() => null),
    api('/nursery/plants?pageSize=5'),
    api('/nursery/order-items?pageSize=5').catch(() => null),
  ]);
  if (profile.approval_status !== 'approved') {
    return {
      title: 'Nursery application',
      html: layout(
        'Application status',
        '/nursery',
        `<section class="dashboard-card approval-card">${statusChip(profile.approval_status)}<h2>${escapeHtml(profile.name)}</h2><p>${profile.approval_status === 'pending' ? 'Your application is waiting for admin review. You can review your profile, but publishing and fulfilment stay locked until approval.' : escapeHtml(profile.rejection_reason || 'Contact support for more information.')}</p></section>`,
      ),
    };
  }
  const report = reportResponse.data;
  return {
    title: 'Nursery overview',
    html: layout(
      'Nursery overview',
      '/nursery',
      `<div class="metric-grid"><article><small>Active listings</small><strong>${report.summary.activeListings}</strong><a href="/nursery/plants" data-link>Manage</a></article><article><small>Low stock</small><strong>${report.summary.lowStock}</strong><a href="/nursery/plants" data-link>Review</a></article><article><small>30-day items</small><strong>${report.summary.orderItems}</strong><a href="/nursery/orders" data-link>Fulfil</a></article><article><small>Delivered revenue</small><strong>${formatMoney(report.summary.deliveredRevenue)}</strong><a href="/nursery/reports" data-link>Report</a></article></div><div class="dashboard-grid"><section class="dashboard-card"><div class="card-heading"><h2>Recent listings</h2><a href="/nursery/plants" data-link>View all</a></div>${plantsResponse.data.length ? productRows(plantsResponse.data) : emptyView('No listings yet', 'Create your first plant listing.', '<a class="btn btn-primary" href="/nursery/plants/new" data-link>Add plant</a>')}</section><section class="dashboard-card"><div class="card-heading"><h2>Incoming items</h2><a href="/nursery/orders" data-link>View all</a></div>${ordersResponse?.data?.length ? fulfilmentRows(ordersResponse.data) : '<p class="text-secondary">No order items need attention.</p>'}</section></div>`,
    ),
  };
}

function productRows(products) {
  return `<div class="data-list">${products.map((plant) => `<div class="data-row"><div class="row-with-image"><img src="${safeImageUrl(plant.image_url)}" alt="" width="56" height="56"><div><strong>${escapeHtml(plant.name)}</strong><small>${escapeHtml(plant.category_name)} · ${formatMoney(plant.price, plant.currency)}</small></div></div><div>${statusChip(plant.status)}<small>${plant.stock_quantity} in stock</small></div></div>`).join('')}</div>`;
}

function fulfilmentRows(items) {
  return `<div class="data-list">${items.map((item) => `<div class="data-row"><div><strong>${escapeHtml(item.product_name_snapshot)}</strong><small>${escapeHtml(item.order_number)} · Qty ${item.quantity}</small></div><div>${statusChip(item.status)}<small>${formatDate(item.created_at)}</small></div></div>`).join('')}</div>`;
}

export async function nurseryProfilePage() {
  const { data: profile } = await api('/nursery/profile');
  return {
    title: 'Nursery profile',
    html: layout(
      'Nursery profile',
      '/nursery/profile',
      `<div class="dashboard-grid"><form class="dashboard-card surface-form" data-form="nursery-profile"><p class="eyebrow">Application status</p>${statusChip(profile.approval_status)}<label>Nursery name<input name="name" required minlength="2" maxlength="160" value="${escapeHtml(profile.name)}"></label><label>Description<textarea name="description" required minlength="30" maxlength="3000" rows="5">${escapeHtml(profile.description)}</textarea></label><div class="form-grid"><label>Contact phone<input name="contactPhone" required value="${escapeHtml(profile.contact_phone)}"></label><label>Service area<input name="serviceArea" required value="${escapeHtml(profile.service_area)}"></label></div><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Save nursery profile</button></form><aside class="dashboard-card"><h2>Account history</h2><dl><div><dt>Joined</dt><dd>${formatDate(profile.created_at)}</dd></div><div><dt>Last reviewed</dt><dd>${formatDate(profile.reviewed_at)}</dd></div></dl><p class="care-note">Material business changes may be reviewed by Leafy administrators.</p></aside></div>`,
    ),
  };
}

export async function nurseryPlantsPage() {
  const { data, meta } = await api('/nursery/plants?pageSize=30');
  return {
    title: 'Plants & stock',
    html: layout(
      'Plants & stock',
      '/nursery/plants',
      `<div class="card-heading"><p>${meta.total} listing${meta.total === 1 ? '' : 's'}</p><a class="btn btn-primary" href="/nursery/plants/new" data-link>Add plant</a></div>${data.length ? `<section class="dashboard-card responsive-table"><table><thead><tr><th>Plant</th><th>Price</th><th>Stock</th><th>Status</th><th>Updated</th></tr></thead><tbody>${data.map((plant) => `<tr><td><div class="row-with-image"><img src="${safeImageUrl(plant.image_url)}" alt="" width="52" height="52"><strong>${escapeHtml(plant.name)}</strong></div></td><td>${formatMoney(plant.price, plant.currency)}</td><td>${plant.stock_quantity}${plant.stock_quantity <= plant.low_stock_threshold ? '<small class="text-warning"> Low</small>' : ''}</td><td>${statusChip(plant.status)}</td><td>${formatDate(plant.updated_at)}</td></tr>`).join('')}</tbody></table></section>` : emptyView('No plant listings', 'Create a complete listing with care guidance and a clear image.', '<a class="btn btn-primary" href="/nursery/plants/new" data-link>Add your first plant</a>')}`,
    ),
  };
}

export async function newPlantPage() {
  const { data: categories } = await api('/plants/categories');
  return {
    title: 'Add plant',
    html: layout(
      'Add a plant',
      '/nursery/plants',
      `<form class="dashboard-card surface-form wide-form" data-form="plant"><div class="form-grid"><label>Plant name<input name="name" required maxlength="160"></label><label>Category<select name="categoryId" required><option value="">Choose</option>${categories.map((category) => `<option value="${category.id}">${escapeHtml(category.name)}</option>`).join('')}</select></label><label>Price (PKR)<input name="price" type="number" min="0" step="0.01" required></label><label>Stock quantity<input name="stockQuantity" type="number" min="0" required></label><label>Low-stock alert<input name="lowStockThreshold" type="number" min="0" value="5" required></label><label>Listing status<select name="status"><option value="draft">Draft</option><option value="active">Publish now</option></select></label><label>Plant type<select name="plantType"><option value="indoor">Indoor</option><option value="outdoor">Outdoor</option><option value="both">Both</option></select></label><label>Light level<select name="lightLevel"><option value="low">Low</option><option value="medium">Medium</option><option value="bright_indirect">Bright indirect</option><option value="direct">Direct</option></select></label></div><label>Description<textarea name="description" required minlength="20" maxlength="10000" rows="5"></textarea></label><label>Soil guidance<textarea name="soilInfo" required minlength="5" maxlength="1000" rows="3"></textarea></label><label>Care guidance<textarea name="careInfo" required minlength="10" maxlength="2000" rows="4"></textarea></label><div class="form-grid"><label>Image URL<input name="imageUrl" type="url" placeholder="https://…"></label><label>Image description<input name="imageAlt" maxlength="250" placeholder="Healthy fern in a terracotta pot"></label></div><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Save listing</button></form>`,
    ),
  };
}

export async function nurseryOrdersPage(url) {
  const requestedView = url.searchParams.get('view') || 'active';
  const view = ['all', 'active', 'delivered', 'cancelled'].includes(requestedView)
    ? requestedView
    : 'active';
  const { data, meta } = await api(`/nursery/order-items?pageSize=30&view=${view}`);
  return {
    title: 'Order fulfilment',
    html: layout(
      'Order fulfilment',
      '/nursery/orders',
      `${fulfilmentFilterNavigation(view)}<div class="results-toolbar"><p>${meta.total} ${view === 'all' ? '' : `${view} `}order item${meta.total === 1 ? '' : 's'}</p></div>${data.length ? `<section class="dashboard-card">${data.map((item) => `<article class="fulfilment-item"><div><p class="eyebrow">${escapeHtml(item.order_number)}</p><h2>${escapeHtml(item.product_name_snapshot)} × ${item.quantity}</h2><p>${escapeHtml(item.delivery_name)} · ${escapeHtml(item.address_snapshot.city)}</p><small>${formatDate(item.created_at, { time: true })}</small></div><div>${statusChip(item.status === 'packed' ? 'processing' : item.status)}${nextStatusControl(item)}</div></article>`).join('')}</section>` : emptyView(`No ${view === 'all' ? '' : `${view} `}order items`, 'Order items will move here automatically when their fulfilment status changes.')}`,
    ),
  };
}

function fulfilmentFilterNavigation(activeView) {
  const filters = [
    ['all', 'All Items'],
    ['active', 'Active'],
    ['delivered', 'Delivered'],
    ['cancelled', 'Cancelled'],
  ];
  return `<nav class="order-filter-nav" aria-label="Fulfilment filters">${filters.map(([view, label]) => `<a href="/nursery/orders?view=${view}" data-link ${view === activeView ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
}

function nextStatusControl(item) {
  const options = {
    pending: ['confirmed', 'cancelled'],
    confirmed: ['packed', 'cancelled'],
    packed: ['shipped'],
    shipped: ['delivered'],
  }[item.status];
  if (!options) return '';
  return `<form class="inline-form" data-form="fulfilment" data-item-id="${item.id}"><select name="status">${options.map((value) => `<option value="${value}">${value}</option>`).join('')}</select><button class="btn btn-sm btn-primary" type="submit">Update</button><div class="form-feedback" aria-live="polite"></div></form>`;
}

export async function nurseryReportsPage(url) {
  const period = url.searchParams.get('period') || '30';
  const { data } = await api(`/nursery/reports?period=${period}`);
  return {
    title: 'Nursery reports',
    html: layout(
      'Sales & inventory',
      '/nursery/reports',
      `<div class="results-toolbar"><p>Delivered revenue and inventory signals</p><form action="/nursery/reports" data-navigation-form><label>Period<select name="period">${['7', '30', '90', '365'].map((value) => `<option value="${value}" ${value === period ? 'selected' : ''}>${value} days</option>`).join('')}</select></label></form></div><div class="metric-grid"><article><small>Active listings</small><strong>${data.summary.activeListings}</strong></article><article><small>Low stock</small><strong>${data.summary.lowStock}</strong></article><article><small>Order items</small><strong>${data.summary.orderItems}</strong></article><article><small>Delivered revenue</small><strong>${formatMoney(data.summary.deliveredRevenue)}</strong></article></div><section class="dashboard-card responsive-table"><table><thead><tr><th>Date</th><th>Delivered items</th><th>Revenue</th></tr></thead><tbody>${data.daily.length ? data.daily.map((row) => `<tr><td>${formatDate(row.date)}</td><td>${row.deliveredItems}</td><td>${formatMoney(row.revenue)}</td></tr>`).join('') : '<tr><td colspan="3">No delivered sales in this period.</td></tr>'}</tbody></table></section>`,
    ),
  };
}
