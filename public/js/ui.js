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
  }).format(new Date(value));
}

export function statusChip(status) {
  const label = String(status ?? 'unknown').replaceAll('_', ' ');
  return `<span class="status-chip status-${escapeHtml(status)}">${escapeHtml(label)}</span>`;
}

export function loadingView(message = 'Loading…') {
  return `<div class="state-panel" role="status"><span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>${escapeHtml(message)}</span></div>`;
}

export function emptyView(title, message, action = '') {
  return `<div class="empty-state"><span class="empty-icon" aria-hidden="true">⌁</span><h2>${escapeHtml(title)}</h2><p>${escapeHtml(message)}</p>${action}</div>`;
}

export function errorView(error) {
  return `<div class="alert alert-danger" role="alert"><strong>We couldn't complete that.</strong><p class="mb-0">${escapeHtml(error.message ?? 'Please try again.')}</p>${error.requestId ? `<small>Request ${escapeHtml(error.requestId)}</small>` : ''}</div>`;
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
                <button class="icon-button" type="button" data-action="wishlist" data-plant-id="${escapeHtml(plant.id)}" aria-label="Save ${escapeHtml(plant.name)} to wishlist">&#9825;</button>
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
