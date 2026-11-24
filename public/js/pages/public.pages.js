import { api } from '../api.js';
import {
  deliveryEstimateMarkup,
  emptyView,
  errorView,
  escapeHtml,
  formatMoney,
  plantCard,
  safeImageUrl,
  wishlistButton,
} from '../ui.js';

const homeCategoryFallback = ['Indoor plants', 'Outdoor plants', 'Low-light plants', 'Easy care'];
const SHOP_CATEGORIES = ['Easy Care', 'Indoor Plants', 'Low Light', 'Outdoor Plants', 'Seeds'];
const SHOP_SORT_OPTIONS = [
  ['newest', 'Newest'],
  ['price_asc', 'Price: Low to High'],
  ['price_desc', 'Price: High to Low'],
  ['name_asc', 'Name: A to Z'],
  ['name_desc', 'Name: Z to A'],
];

function shopCategoryOptions(categories) {
  const categoriesByName = new Map(
    categories.map((category) => [String(category.name).trim().toLowerCase(), category]),
  );
  return SHOP_CATEGORIES.map((name) => ({
    name,
    category: categoriesByName.get(name.toLowerCase()),
  }))
    .filter(({ category }) => Boolean(category))
    .map(({ name, category }) => ({ ...category, name }));
}

function activeShopFilterCount(query, priceRange) {
  const priceFilterIsActive = (parameter, bound) => {
    const value = query.get(parameter);
    return value !== null && value !== String(bound ?? '');
  };
  return [
    Boolean(query.get('search')),
    Boolean(query.get('category')),
    priceFilterIsActive('minPrice', priceRange?.min),
    priceFilterIsActive('maxPrice', priceRange?.max),
  ].filter(Boolean).length;
}

function homeCategoryLinks(categories = []) {
  const source = categories.length ? categories.slice(0, 6) : homeCategoryFallback;
  return source
    .map((category) => {
      if (typeof category === 'string') {
        return `<a class="category-pill" href="/shop?search=${encodeURIComponent(category)}" data-link><span>${category}</span><small>Explore</small></a>`;
      }
      return `<a class="category-pill" href="/shop?category=${escapeHtml(category.slug)}" data-link><span>${escapeHtml(category.name)}</span><small>${category.plant_count} plants</small></a>`;
    })
    .join('');
}

function homePlantPlaceholders() {
  return `<div class="plant-grid" aria-hidden="true">${Array.from(
    { length: 3 },
    () =>
      '<article class="plant-card plant-card-placeholder"><div class="plant-card-image"></div><div class="plant-card-body"><span></span><span></span><span></span></div></article>',
  ).join('')}</div>`;
}

async function hydrateHomeCollections() {
  try {
    const [plants, categoryResponse] = await Promise.all([
      api('/plants?featured=true&pageSize=3'),
      api('/plants/categories'),
    ]);
    const categories = document.querySelector('[data-home-categories]');
    const featured = document.querySelector('[data-home-featured]');
    if (categories) categories.innerHTML = homeCategoryLinks(categoryResponse.data);
    if (featured) {
      featured.innerHTML = plants.data.length
        ? `<div class="plant-grid">${plants.data.map((plant) => plantCard(plant)).join('')}</div>`
        : emptyView(
            'The greenhouse is being prepared',
            'Connect and seed MySQL to see featured plants here.',
            '<a class="btn btn-primary" href="/shop" data-link>Open the shop</a>',
          );
      featured.removeAttribute('aria-busy');
      document.dispatchEvent(new window.CustomEvent('leafy:content-updated'));
    }
  } catch {
    // Keep the useful default collections when the catalogue is temporarily unavailable.
  }
}

export function homePage() {
  return {
    title: 'Grow Green, Live Better',
    html: `<section class="hero-section">
      <div class="container hero-grid">
        <div class="hero-copy">
          <p class="eyebrow">Plants from trusted local nurseries</p>
          <h1>Bring home something <em>alive.</em></h1>
          <p>Discover plants chosen for real homes and outdoor spaces, with honest stock details and practical care guidance.</p>
          <form class="hero-search" action="/shop" data-navigation-form>
            <label class="visually-hidden" for="hero-search">Search plants</label>
            <input id="hero-search" name="search" type="search" placeholder="What are you looking for?" maxlength="100">
            <button class="btn btn-primary" type="submit">Search plants</button>
          </form>
          <div class="hero-trust"><span>Approved nurseries</span><span>Clear stock</span><span>COD available</span></div>
        </div>
        <div class="hero-image"><img src="/images/hero-plants.webp" alt="A sunlit collection of monstera, fern, rubber plant and pothos" width="1600" height="914" fetchpriority="high"></div>
      </div>
    </section>
    <section class="section container">
      <div class="section-heading"><div><p class="eyebrow">Find your fit</p><h2>Shop by collection</h2></div><a href="/shop" data-link>View all plants</a></div>
      <div class="category-row" data-home-categories>${homeCategoryLinks()}</div>
    </section>
    <section class="section section-soft"><div class="container">
      <div class="section-heading"><div><p class="eyebrow">Fresh from our nurseries</p><h2>Plants worth meeting</h2></div><a href="/shop" data-link>Shop the collection</a></div>
      <div data-home-featured aria-live="polite" aria-busy="true">${homePlantPlaceholders()}</div>
    </div></section>
    <section class="section container why-grid">
      <div><p class="eyebrow">Why Leafy</p><h2>Good plants. Clear choices. Local growers.</h2><p>We keep the marketplace simple: useful filters, seller transparency and care notes you can adapt to your space.</p></div>
      <div class="benefit-list">
        <article><span>01</span><div><h3>Shop with context</h3><p>Compare light, space, price and stock before buying.</p></div></article>
        <article><span>02</span><div><h3>Support nurseries</h3><p>Every live listing comes from an approved local seller.</p></div></article>
        <article><span>03</span><div><h3>Remember your routine</h3><p>Add delivered plants to your garden and create your own gentle reminders.</p></div></article>
      </div>
    </section>`,
    afterRender() {
      void hydrateHomeCollections();
    },
  };
}

export async function shopPage(url) {
  const query = url.searchParams;
  try {
    const [plantsResponse, categoriesResponse] = await Promise.all([
      api(`/plants?${query.toString()}`),
      api('/plants/categories'),
    ]);
    const plants = plantsResponse.data;
    const meta = plantsResponse.meta;
    const categories = categoriesResponse.data;
    const priceRange = meta.priceRange;
    const categoryOptions = shopCategoryOptions(categories);
    const defaultMinPrice = query.get('minPrice') ?? priceRange?.min ?? '';
    const defaultMaxPrice = query.get('maxPrice') ?? priceRange?.max ?? '';
    const activeFilterCount = activeShopFilterCount(query, priceRange);
    const priceInputAttributes = priceRange
      ? `min="${escapeHtml(priceRange.min)}" max="${escapeHtml(priceRange.max)}" step="0.01"`
      : 'min="0" step="0.01" disabled';
    const sort = query.get('sort') ?? 'newest';
    return {
      title: 'Shop plants',
      html: `<section class="shop-header"><div class="container"><p class="eyebrow">The Leafy collection</p><h1>Shop plants.</h1><p>Plants from approved nurseries, selected for real spaces.</p></div></section>
      <section class="container shop-layout">
        <div class="shop-results"><div class="shop-toolbar"><div class="shop-filter-control" data-shop-filter-control><button class="filter-toggle" type="button" data-action="toggle-shop-filters" aria-controls="shop-filter-panel" aria-expanded="false"><span class="filter-toggle-icon" aria-hidden="true">&#9776;</span><span>Filter</span>${activeFilterCount ? `<span class="filter-count" aria-label="${activeFilterCount} active filters">${activeFilterCount}</span>` : ''}<span class="filter-toggle-arrow" aria-hidden="true">&#8964;</span></button><div class="shop-filter-popover" id="shop-filter-panel" hidden><form method="get" action="/shop" data-navigation-form data-shop-filter-form><div class="shop-filter-heading"><h2>Filter plants</h2><p>Refine the collection to suit your space.</p></div><label>Search by plant name<input id="shop-search" name="search" type="search" maxlength="100" value="${escapeHtml(query.get('search') || '')}" placeholder="Plant name"></label><label>Category<select name="category"><option value="">All Categories</option>${categoryOptions.map((category) => `<option value="${escapeHtml(category.slug)}" ${query.get('category') === category.slug ? 'selected' : ''}>${escapeHtml(category.name)}</option>`).join('')}</select></label><div class="price-fields"><label>Minimum price<input name="minPrice" type="number" ${priceInputAttributes} value="${escapeHtml(defaultMinPrice)}"></label><label>Maximum price<input name="maxPrice" type="number" ${priceInputAttributes} value="${escapeHtml(defaultMaxPrice)}"></label></div><div class="shop-filter-actions"><button class="btn btn-primary" type="submit">Apply filters</button><a class="btn btn-link" href="/shop" data-link>Clear filters</a></div></form></div></div><form class="shop-sort-control" action="/shop" data-navigation-form data-preserve-query><label>Sort <select name="sort">${SHOP_SORT_OPTIONS.map(([value, label]) => `<option value="${value}" ${sort === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label></form></div><p class="shop-product-count">Showing ${plants.length} of ${meta.total}</p>
        ${plants.length ? `<div class="plant-grid">${plants.map((plant) => plantCard(plant)).join('')}</div>` : emptyView('No plants match yet', 'Try clearing a filter or searching for a different plant.')}
        ${pagination(meta, query)}</div>
      </section>`,
      afterRender() {
        if (query.get('focus') === 'search') document.querySelector('#shop-search')?.focus();
      },
    };
  } catch (error) {
    return {
      title: 'Shop plants',
      html: `<section class="container section">${errorView(error)}</section>`,
    };
  }
}

function pagination(meta, query) {
  if (meta.totalPages <= 1) return '';
  const links = [];
  for (let page = 1; page <= meta.totalPages; page += 1) {
    const params = new URLSearchParams(query);
    params.set('page', page);
    links.push(
      `<a href="/shop?${params}" data-link ${page === meta.page ? 'aria-current="page"' : ''}>${page}</a>`,
    );
  }
  return `<nav class="pagination-nav" aria-label="Plant catalogue pages">${links.join('')}</nav>`;
}

export async function plantPage(slug) {
  try {
    const { data: plant } = await api(`/plants/${encodeURIComponent(slug)}`);
    const stockQuantity = Number(plant.stock_quantity);
    const maximumCartQuantity = Math.min(stockQuantity, 100);
    const quantityInputId = `product-quantity-${plant.id}`;
    const images = plant.images?.length
      ? plant.images
      : [{ image_url: '/images/fern.webp', alt_text: plant.name }];
    return {
      title: plant.name,
      html: `<section class="container section product-detail">
        <div class="product-gallery"><img src="${safeImageUrl(images[0].image_url)}" alt="${escapeHtml(images[0].alt_text)}" width="800" height="800">${images.length > 1 ? `<div class="thumbnail-row">${images.map((image) => `<img src="${safeImageUrl(image.image_url)}" alt="${escapeHtml(image.alt_text)}" loading="lazy">`).join('')}</div>` : ''}</div>
        <div class="product-copy"><p class="eyebrow">${escapeHtml(plant.category_name)} · ${escapeHtml(plant.nursery_name)}</p><h1>${escapeHtml(plant.name)}</h1><p class="product-price">${formatMoney(plant.price, plant.currency)}</p><p class="lead">${escapeHtml(plant.description)}</p>
          <div class="attribute-grid"><div><small>Space</small><strong>${escapeHtml(plant.plant_type)}</strong></div><div><small>Light</small><strong>${escapeHtml(plant.light_level.replaceAll('_', ' '))}</strong></div><div><small>Availability</small><strong>${stockQuantity ? `${plant.stock_quantity} in stock` : 'Out of stock'}</strong></div><div><small>Service area</small><strong>${escapeHtml(plant.service_area)}</strong></div></div>
          ${deliveryEstimateMarkup(plant.delivery_estimate)}
          <div class="product-purchase">${stockQuantity ? `<div class="product-quantity"><label for="${quantityInputId}">Quantity</label><div class="quantity-control" data-product-quantity><button type="button" data-action="product-quantity-decrease" aria-label="Decrease quantity" aria-controls="${quantityInputId}" disabled>−</button><input id="${quantityInputId}" class="product-quantity-input" type="number" min="1" max="${maximumCartQuantity}" step="1" value="1" inputmode="numeric" aria-describedby="${quantityInputId}-hint"><button type="button" data-action="product-quantity-increase" aria-label="Increase quantity" aria-controls="${quantityInputId}" ${maximumCartQuantity === 1 ? 'disabled' : ''}>+</button></div><small id="${quantityInputId}-hint">Maximum ${maximumCartQuantity} per cart addition</small></div>` : ''}<div class="product-actions"><button class="btn btn-primary btn-lg" type="button" data-action="cart" data-plant-id="${escapeHtml(plant.id)}" ${stockQuantity ? `data-quantity-input="${quantityInputId}"` : 'disabled'}>Add to cart</button>${wishlistButton(plant, { withLabel: true })}</div></div>
          <div class="care-panels"><details open><summary>Care guidance</summary><p>${escapeHtml(plant.care_info)}</p></details><details><summary>Soil guidance</summary><p>${escapeHtml(plant.soil_info)}</p></details><p class="care-note">Care needs vary by species, climate, season and your home conditions.</p></div>
        </div>
      </section>`,
    };
  } catch (error) {
    return {
      title: 'Plant unavailable',
      html: `<section class="container section">${errorView(error)}</section>`,
    };
  }
}

export function aboutPage() {
  return {
    title: 'About Leafy',
    html: `<section class="page-hero container"><p class="eyebrow">Our story</p><h1>Growing better connections between people and plants.</h1><p>Leafy brings independent nurseries into one clear, welcoming marketplace—then gives customers a simple place to remember the plants they bring home.</p></section><section class="section section-soft"><div class="container story-grid"><div><h2>Shopping comes first</h2><p>Leafy is designed around discovery, transparent availability and trustworthy sellers. Garden notes and reminders are intentionally optional.</p></div><div><h2>Built for local growers</h2><p>Approved nurseries manage their own listings, stock and fulfilment without losing control of their customer relationships.</p></div><div><h2>Care without certainty theatre</h2><p>Plant care changes with species, light, climate and seasons. We offer flexible tools—not universal guarantees.</p></div></div></section>`,
  };
}

export function contactPage() {
  return {
    title: 'Help & contact',
    html: `<section class="container narrow-page section"><p class="eyebrow">We're here to help</p><h1>What can we help with?</h1><p>Send a message about an order, nursery application or your Leafy account.</p><form class="surface-form" data-form="contact"><div class="form-grid"><label>Name<input name="name" required minlength="2" maxlength="120"></label><label>Email<input name="email" type="email" required maxlength="254"></label></div><label>Subject<input name="subject" required minlength="3" maxlength="160"></label><label>Message<textarea name="message" required minlength="20" maxlength="5000" rows="6"></textarea></label><label class="honeypot" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Send message</button></form></section>`,
  };
}
