const escapeMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };

export function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => escapeMap[character]);
}

export function safeImageUrl(value) {
  const url = String(value ?? '');
  return url.startsWith('/images/') || url.startsWith('https://')
    ? escapeHtml(url)
    : '/images/fern.webp';
}

export function formatMoney(value, currency = 'PKR') {
  return new Intl.NumberFormat('en-PK', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

export function formatDate(value, options = {}) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-PK', {
    dateStyle: options.dateStyle ?? 'medium',
    ...(options.time ? { timeStyle: 'short' } : {}),
    timeZone: options.timeZone ?? 'Asia/Karachi',
  }).format(new Date(value));
}

function deliveryDate(value) {
  return new Date(`${String(value).slice(0, 10)}T00:00:00.000Z`);
}

export function formatDeliveryDateRange(startDate, endDate) {
  if (!startDate || !endDate) return '';
  const start = deliveryDate(startDate);
  const end = deliveryDate(endDate);
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  const sameMonth = sameYear && start.getUTCMonth() === end.getUTCMonth();
  if (sameMonth) {
    const month = new Intl.DateTimeFormat('en-PK', { month: 'long', timeZone: 'UTC' }).format(end);
    return `${start.getUTCDate()}–${end.getUTCDate()} ${month}`;
  }
  const startOptions = {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  };
  const endOptions = {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  };
  const startLabel = new Intl.DateTimeFormat('en-PK', startOptions).format(start);
  const endLabel = new Intl.DateTimeFormat('en-PK', endOptions).format(end);
  return `${startLabel}–${endLabel}`;
}

export function deliveryEstimateMarkup(estimate, { compact = false } = {}) {
  if (!estimate?.startDate || !estimate?.endDate) return '';
  const maximum = Number(estimate.maxDays);
  const duration = `${maximum} working ${maximum === 1 ? 'day' : 'days'}`;
  return `<section class="delivery-estimate ${compact ? 'delivery-estimate-compact' : ''}" aria-label="Estimated delivery information">
    <svg class="delivery-estimate-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5h11v10H3zM14 10h3.5l3.5 3.5v3H14zM6.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"/></svg>
    <div><strong>Estimated delivery: ${escapeHtml(formatDeliveryDateRange(estimate.startDate, estimate.endDate))}</strong><span>Standard delivery · Within ${escapeHtml(duration)}</span></div>
  </section>`;
}

export function statusChip(status) {
  const label = String(status ?? 'unknown')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());
  return `<span class="status-chip status-${escapeHtml(status)}">${escapeHtml(label)}</span>`;
}

export function wishlistButton(plant, { withLabel = false } = {}) {
  const plantId = escapeHtml(plant.id ?? plant.plant_id);
  const plantName = escapeHtml(plant.name);
  return `<button class="${withLabel ? 'btn btn-outline-dark btn-lg wishlist-button-with-label' : 'icon-button'} wishlist-button" type="button" data-action="wishlist" data-plant-id="${plantId}" data-plant-name="${plantName}" aria-label="Save ${plantName} to wishlist" aria-pressed="false">
    <svg class="wishlist-heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z"/></svg>
    ${withLabel ? '<span data-wishlist-label>Save to wishlist</span>' : ''}
  </button>`;
}

export function loadingView(message = 'Loading…') {
  return `<div class="state-panel" role="status"><span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>${escapeHtml(message)}</span></div>`;
}

export function emptyView(title, message, action = '') {
  return `<div class="empty-state"><span class="empty-icon" aria-hidden="true">⌁</span><h2>${escapeHtml(title)}</h2><p>${escapeHtml(message)}</p>${action}</div>`;
}

export function errorView(error) {
  const technicalCode = error.details?.technicalCode;
  return `<div class="alert alert-danger" role="alert"><strong>We couldn't complete that.</strong><p class="mb-0">${escapeHtml(error.message ?? 'Please try again.')}</p>${technicalCode ? `<small class="d-block">Technical code: ${escapeHtml(technicalCode)}</small>` : ''}${error.requestId ? `<small class="d-block">Request ${escapeHtml(error.requestId)}</small>` : ''}</div>`;
}

export function plantCard(plant, options = {}) {
  const image = safeImageUrl(plant.image_url);
  const outOfStock = Number(plant.stock_quantity) === 0;
  return `<article class="plant-card">
    <a class="plant-card-image" href="/plants/${escapeHtml(plant.slug)}" data-link>
      <img src="${image}" alt="${escapeHtml(plant.image_alt || plant.name)}" loading="lazy" width="600" height="600">
      ${outOfStock ? '<span class="stock-badge">Out of stock</span>' : ''}
    </a>
    <div class="plant-card-body">
      <p class="eyebrow">${escapeHtml(plant.category_name || plant.plant_type || 'Plant')}</p>
      <h3><a href="/plants/${escapeHtml(plant.slug)}" data-link>${escapeHtml(plant.name)}</a></h3>
      <p class="plant-seller">${escapeHtml(plant.nursery_name || '')}</p>
      <div class="plant-card-footer">
        <strong>${formatMoney(plant.price, plant.currency)}</strong>
        ${
          options.actions === false
            ? ''
            : `<div class="card-actions">
                ${wishlistButton(plant)}
                <button class="btn btn-sm btn-primary" type="button" data-action="cart" data-plant-id="${escapeHtml(plant.id)}" ${outOfStock ? 'disabled' : ''}>Add</button>
              </div>`
        }
      </div>
    </div>
  </article>`;
}

export function dashboardLayout({ title, eyebrow, navigation, active, content }) {
  return `<div class="dashboard-shell container-fluid">
    <div class="dashboard-sidebar-backdrop" data-action="close-dashboard-menu" aria-hidden="true"></div>
    <aside class="dashboard-sidebar" id="dashboard-sidebar" aria-label="${escapeHtml(eyebrow)} navigation">
      <div class="dashboard-sidebar-header">
        <a class="brand dashboard-brand" href="/" data-link><span class="brand-mark" aria-hidden="true">L</span><span>Leafy</span></a>
        <button class="dashboard-sidebar-close" type="button" data-action="close-dashboard-menu" aria-label="Close dashboard menu"><span aria-hidden="true">&times;</span></button>
      </div>
      <p class="sidebar-eyebrow">${escapeHtml(eyebrow)}</p>
      <nav aria-label="Dashboard navigation">${navigation
        .map(
          ([href, label]) =>
            `<a href="${href}" data-link ${active === href ? 'aria-current="page"' : ''}>${escapeHtml(label)}</a>`,
        )
        .join(
          '',
        )}<button class="sidebar-action" type="button" data-action="logout">Sign out</button></nav>
      <a class="sidebar-shop" href="/shop" data-link>Browse the shop</a>
    </aside>
    <section class="dashboard-main">
      <div class="dashboard-mobile-bar">
        <a class="brand" href="/" data-link aria-label="Leafy home"><span class="brand-mark" aria-hidden="true">L</span><span>Leafy</span></a>
        <button class="dashboard-menu-toggle" type="button" data-action="toggle-dashboard-menu" aria-controls="dashboard-sidebar" aria-expanded="false"><span class="dashboard-menu-icon" aria-hidden="true"></span><span>Menu</span></button>
      </div>
      <div class="dashboard-heading"><p class="eyebrow">${escapeHtml(eyebrow)}</p><h1>${escapeHtml(title)}</h1></div>${content}
    </section>
  </div>`;
}

export function formError(error) {
  if (error.details?.length) {
    return error.details.map((detail) => `${detail.field}: ${detail.message}`).join(' · ');
  }
  return error.message;
}
