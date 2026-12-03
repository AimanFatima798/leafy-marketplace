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

const nurseryPlantStatusFilters = [
  {
    value: '',
    label: 'All',
    canAdd: true,
    emptyMessage: 'Create a complete listing with care guidance and a clear image.',
  },
  {
    value: 'draft',
    label: 'Draft',
    canAdd: true,
    emptyMessage: 'New draft listings will appear here.',
  },
  {
    value: 'active',
    label: 'Active',
    canAdd: true,
    emptyMessage: 'Published plants with available stock will appear here.',
  },
  {
    value: 'inactive',
    label: 'Inactive',
    canAdd: false,
    emptyMessage: 'Products you temporarily deactivate will appear here.',
  },
  {
    value: 'out_of_stock',
    label: 'Out of Stock',
    canAdd: false,
    emptyMessage: 'Active products with zero stock will appear here automatically.',
  },
  {
    value: 'archived',
    label: 'Archived',
    canAdd: false,
    emptyMessage: 'Products you archive will remain available here for restoration.',
  },
  {
    value: 'suspended',
    label: 'Suspended',
    canAdd: false,
    emptyMessage: 'Products restricted by an administrator will appear here.',
  },
];

function plantStatusFilters(activeStatus) {
  return `<nav class="order-filter-nav plant-status-filters" aria-label="Plant status filters">${nurseryPlantStatusFilters.map(({ value, label }) => `<a href="/nursery/plants${value ? `?status=${value}` : ''}" data-link ${value === activeStatus ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
}

function addPlantButton(tab) {
  if (!tab.canAdd) return '';
  const statusQuery = tab.value ? `?status=${tab.value}` : '';
  return `<a class="btn btn-primary" href="/nursery/plants/new${statusQuery}" data-link>Add plant</a>`;
}

function plantLifecycleControl(plant) {
  if (plant.is_admin_suspended) {
    return '<span class="text-secondary">Admin control</span>';
  }
  const selectId = `plant-status-${plant.id}`;
  return `<form class="inline-form plant-status-form" data-form="plant-lifecycle" data-auto-status data-plant-id="${plant.id}"><label class="visually-hidden" for="${selectId}">Change status for ${escapeHtml(plant.name)}</label><select id="${selectId}" name="status" data-current-status="${escapeHtml(plant.publication_status)}">${option('draft', 'Draft', plant.publication_status)}${option('active', 'Active', plant.publication_status)}${option('inactive', 'Inactive', plant.publication_status)}${option('archived', 'Archived', plant.publication_status)}</select><div class="form-feedback" aria-live="polite"></div></form>`;
}

export async function nurseryPlantsPage(url = new URL(window.location.href)) {
  const requestedStatus = url.searchParams.get('status') || '';
  const tab =
    nurseryPlantStatusFilters.find(({ value }) => value === requestedStatus) ??
    nurseryPlantStatusFilters[0];
  const status = tab.value;
  const { data, meta } = await api(
    `/nursery/plants?pageSize=30${status ? `&status=${status}` : ''}`,
  );
  return {
    title: 'Plants & stock',
    html: layout(
      'Plants & stock',
      '/nursery/plants',
      `<div class="card-heading"><p>${meta.total} ${status ? `${tab.label} ` : ''}listing${meta.total === 1 ? '' : 's'}</p>${addPlantButton(tab)}</div>${plantStatusFilters(status)}${data.length ? `<section class="dashboard-card responsive-table"><table><thead><tr><th>Plant</th><th>Price</th><th>Stock</th><th>Status</th><th>Change status</th><th>Updated</th><th><span class="visually-hidden">Actions</span></th></tr></thead><tbody>${data.map((plant) => `<tr><td><div class="row-with-image"><img src="${safeImageUrl(plant.image_url)}" alt="" width="52" height="52"><strong>${escapeHtml(plant.name)}</strong></div></td><td>${formatMoney(plant.price, plant.currency)}</td><td>${plant.stock_quantity}${plant.stock_quantity <= plant.low_stock_threshold ? '<small class="text-warning"> Low</small>' : ''}</td><td>${statusChip(plant.status)}</td><td>${plantLifecycleControl(plant)}</td><td>${formatDate(plant.updated_at)}</td><td><a class="btn btn-sm btn-outline-dark" href="/nursery/plants/${plant.id}/edit" data-link>${status === 'out_of_stock' ? 'Restock' : 'Edit'}</a></td></tr>`).join('')}</tbody></table></section>` : emptyView(`No ${status ? `${tab.label.toLowerCase()} ` : ''}plant listings`, tab.emptyMessage, addPlantButton(tab))}`,
    ),
  };
}

function option(value, label, selectedValue) {
  return `<option value="${value}" ${value === selectedValue ? 'selected' : ''}>${label}</option>`;
}

function imageUploadSection(configuration) {
  const configured = configuration.configured;
  return `<section class="plant-image-upload" aria-labelledby="plant-images-heading">
    <div class="plant-image-upload-heading">
      <div><p class="eyebrow">Product gallery</p><h2 id="plant-images-heading">Upload Plant Images</h2><p>Choose up to 5 JPG, PNG or WebP images. Each image can be up to 5 MB. The first image is the main product thumbnail.</p></div>
      <span data-image-count>0 / 5 selected</span>
    </div>
    ${configured ? '' : `<div class="configuration-notice" role="status">${escapeHtml(configuration.message)}</div>`}
    <input class="visually-hidden" id="plant-image-picker" data-plant-image-input name="plantImages" type="file" accept="image/jpeg,image/png,image/webp" multiple ${configured ? '' : 'disabled'}>
    <label class="btn btn-outline-dark choose-images-button ${configured ? '' : 'disabled'}" for="plant-image-picker">Choose Images</label>
    <span class="image-format-hint">JPG, PNG or WebP · 5 MB max each</span>
    <div class="image-upload-feedback" data-image-feedback aria-live="polite"></div>
    <div class="plant-image-preview-grid" data-image-previews></div>
  </section>`;
}

function plantForm({ categories, configuration, plant, initialStatus = 'draft' }) {
  const editing = Boolean(plant);
  const value = (key, fallback = '') => escapeHtml(plant?.[key] ?? fallback);
  const currentStatus = plant?.publication_status ?? initialStatus;
  const suspended = Boolean(plant?.is_admin_suspended);
  return `<form class="dashboard-card surface-form wide-form" data-form="plant" data-plant-image-form data-plant-id="${plant?.id ?? ''}" data-upload-configured="${configuration.configured}" data-upload-prefix="${configuration.uploadPrefix ?? ''}" data-existing-images="${escapeHtml(JSON.stringify(plant?.images ?? []))}">
    <div class="form-grid">
      <label>Plant name<input name="name" required maxlength="160" value="${value('name')}"></label>
      <label>Category<select name="categoryId" required><option value="">Choose</option>${categories.map((category) => option(String(category.id), escapeHtml(category.name), String(plant?.category_id ?? ''))).join('')}</select></label>
      <label>Price (PKR)<input name="price" type="number" min="0" step="0.01" required value="${value('price')}"></label>
      <label>Stock quantity<input name="stockQuantity" type="number" min="0" required value="${value('stock_quantity')}"></label>
      <label>Low-stock alert<input name="lowStockThreshold" type="number" min="0" required value="${value('low_stock_threshold', 5)}"></label>
      <label>Minimum delivery days<input name="deliveryMinDays" type="number" min="1" max="60" required value="${value('delivery_min_days', 3)}"><small>Used to calculate the estimated delivery range</small></label>
      <label>Maximum delivery days<input name="deliveryMaxDays" type="number" min="1" max="60" required value="${value('delivery_max_days', 5)}"><small>Must be equal to or greater than minimum</small></label>
      <label>Listing status<select name="status" ${suspended ? 'disabled' : ''}>${option('draft', 'Draft', currentStatus)}${option('active', 'Active', currentStatus)}${option('inactive', 'Inactive', currentStatus)}${option('archived', 'Archived', currentStatus)}</select>${suspended ? '<small class="text-danger">Suspended by Admin. You can edit product details, but only an Admin can reactivate this listing.</small>' : '<small>Out of Stock is applied automatically when stock reaches zero.</small>'}</label>
      <label>Plant type<select name="plantType">${option('indoor', 'Indoor', plant?.plant_type ?? 'indoor')}${option('outdoor', 'Outdoor', plant?.plant_type)}${option('both', 'Both', plant?.plant_type)}</select></label>
      <label>Light level<select name="lightLevel">${option('low', 'Low', plant?.light_level ?? 'low')}${option('medium', 'Medium', plant?.light_level)}${option('bright_indirect', 'Bright indirect', plant?.light_level)}${option('direct', 'Direct', plant?.light_level)}</select></label>
    </div>
    <label>Description<textarea name="description" required minlength="20" maxlength="10000" rows="5">${value('description')}</textarea></label>
    <label>Soil guidance<textarea name="soilInfo" required minlength="5" maxlength="1000" rows="3">${value('soil_info')}</textarea></label>
    <label>Care guidance<textarea name="careInfo" required minlength="10" maxlength="2000" rows="4">${value('care_info')}</textarea></label>
    ${imageUploadSection(configuration)}
    <div class="form-feedback" aria-live="polite"></div>
    <div class="form-actions"><button class="btn btn-primary" type="submit">${editing ? 'Save changes' : 'Save listing'}</button><a class="btn btn-link" href="/nursery/plants" data-link>Cancel</a></div>
  </form>`;
}

export async function newPlantPage(url = new URL(window.location.href)) {
  const requestedStatus = url.searchParams.get('status');
  const initialStatus = ['draft', 'active'].includes(requestedStatus) ? requestedStatus : 'draft';
  const [{ data: categories }, { data: configuration }] = await Promise.all([
    api('/plants/categories'),
    api('/nursery/plant-images/configuration'),
  ]);
  return {
    title: 'Add plant',
    html: layout(
      'Add a plant',
      '/nursery/plants',
      plantForm({ categories, configuration, initialStatus }),
    ),
  };
}

export async function editPlantPage(plantId) {
  const [{ data: categories }, { data: configuration }, { data: plant }] = await Promise.all([
    api('/plants/categories'),
    api('/nursery/plant-images/configuration'),
    api(`/nursery/plants/${plantId}`),
  ]);
  return {
    title: `Edit ${plant.name}`,
    html: layout('Edit plant', '/nursery/plants', plantForm({ categories, configuration, plant })),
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
      `${fulfilmentFilterNavigation(view)}<div class="results-toolbar"><p>${meta.total} ${view === 'all' ? '' : `${view} `}order item${meta.total === 1 ? '' : 's'}</p></div>${data.length ? `<section class="dashboard-card">${data.map((item) => `<article class="fulfilment-item"><div><p class="eyebrow">${escapeHtml(item.order_number)}</p><h2>${escapeHtml(item.product_name_snapshot)} × ${item.quantity}</h2><p>${escapeHtml(item.delivery_name)} · ${escapeHtml(item.address_snapshot.city)}</p><small>${formatDate(item.created_at, { time: true })}</small>${deliveryEstimateMarkup(item.delivery_estimate, { compact: true })}<dl class="fulfilment-totals"><div><dt>Products subtotal</dt><dd>${formatMoney(item.subtotal_amount, item.currency)}</dd></div><div><dt>Delivery charges</dt><dd>${formatMoney(item.delivery_amount, item.currency)}</dd></div><div><dt>Grand total</dt><dd>${formatMoney(item.total_amount, item.currency)}</dd></div></dl></div><div>${fulfilmentStatusControl(item)}</div></article>`).join('')}</section>` : emptyView(`No ${view === 'all' ? '' : `${view} `}order items`, 'Order items will move here automatically when their fulfilment status changes.')}`,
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

function fulfilmentStatusControl(item) {
  const labels = {
    pending: 'Pending',
    confirmed: 'Confirmed',
    packed: 'Processing',
    shipped: 'Shipped',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
  };
  const selectId = `fulfilment-status-${item.id}`;
  const feedbackId = `${selectId}-feedback`;
  const statuses = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'];
  const allowedStatuses = new Set(item.allowed_statuses ?? []);

  return `<form class="inline-form fulfilment-status-form" data-form="fulfilment" data-auto-status data-item-id="${item.id}"><label class="visually-hidden" for="${selectId}">Status for ${escapeHtml(item.order_number)}</label><select id="${selectId}" name="status" data-current-status="${escapeHtml(item.status)}" aria-describedby="${feedbackId}">${statuses.map((value) => `<option value="${value}" ${value === item.status ? 'selected' : ''} ${value !== item.status && !allowedStatuses.has(value) ? 'disabled' : ''}>${labels[value]}</option>`).join('')}</select><div class="form-feedback" id="${feedbackId}" aria-live="polite"></div></form>`;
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
