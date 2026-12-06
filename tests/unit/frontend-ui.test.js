import fs from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  dashboardLayout,
  escapeHtml,
  plantCard,
  safeImageUrl,
  wishlistButton,
} from '../../public/js/ui.js';

describe('frontend output encoding', () => {
  it('reuses the installed PWA leaf icon for every website brand mark', async () => {
    const [index, ui, authPages, styles, manifest] = await Promise.all([
      fs.readFile(new URL('../../public/index.html', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/ui.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/pages/auth.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/css/styles.css', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/manifest.webmanifest', import.meta.url), 'utf8'),
    ]);
    const combinedMarkup = `${index}\n${ui}\n${authPages}`;

    expect(combinedMarkup.match(/class="brand-mark" aria-hidden="true"><\/span>/g)).toHaveLength(5);
    expect(combinedMarkup).not.toMatch(/class="brand-mark"[^>]*>\s*L\s*<\/span>/);
    expect(styles).toMatch(
      /\.brand-mark\s*{[^}]*background:\s*url\('\/images\/leafy-icon\.svg'\) center \/ contain no-repeat;[^}]*border-radius:\s*22%;/s,
    );
    expect(styles).not.toMatch(/\.brand-mark\s*{[^}]*transform:/s);
    expect(JSON.parse(manifest).icons[0].src).toBe('/images/leafy-icon.svg');
  });

  it('links the primary navigation to the existing help and contact page', async () => {
    const index = await fs.readFile(new URL('../../public/index.html', import.meta.url), 'utf8');

    expect(index).toMatch(/<a class="nav-link" href="\/contact" data-link>Help<\/a>/);
    expect(index).not.toContain('href="/shop?focus=search"');
    expect(index).toContain('<a href="/contact" data-link>Help & contact</a>');
  });

  it('keeps shopping, account, and menu actions visible in the mobile header', async () => {
    const [index, app, styles] = await Promise.all([
      fs.readFile(new URL('../../public/index.html', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/css/styles.css', import.meta.url), 'utf8'),
    ]);

    const mobileActions = index.slice(
      index.indexOf('<div class="mobile-header-actions"'),
      index.indexOf('<div class="collapse navbar-collapse"'),
    );
    const collapsedNavigation = index.slice(
      index.indexOf('<div class="collapse navbar-collapse"'),
      index.indexOf('<div class="storefront-actions desktop-storefront-actions"'),
    );

    expect(mobileActions).toContain('href="/wishlist"');
    expect(mobileActions).toContain('data-action="open-cart-drawer"');
    expect(mobileActions).toContain('id="mobile-account-action"');
    expect(mobileActions).toContain('class="navbar-toggler mobile-nav-action"');
    expect(mobileActions.match(/class="nav-svg-icon"/g)).toHaveLength(4);
    expect(collapsedNavigation).toContain('href="/"');
    expect(collapsedNavigation).toContain('href="/shop"');
    expect(collapsedNavigation).toContain('href="/contact"');
    expect(collapsedNavigation).not.toMatch(/Wishlist|Cart|Login/);
    expect(app).toContain('mobileAccountAction.innerHTML = `<a class="mobile-nav-action"');
    expect(app).toContain('document.querySelectorAll(selector).forEach((badge) =>');
    expect(styles).toMatch(/\.mobile-nav-action\s*{[^}]*width:\s*2\.75rem[^}]*height:\s*2\.75rem/s);
  });

  it('uses icon-only desktop shopping actions with accessible tooltips', async () => {
    const [index, app, styles] = await Promise.all([
      fs.readFile(new URL('../../public/index.html', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/css/styles.css', import.meta.url), 'utf8'),
    ]);
    const desktopActions = index.slice(
      index.indexOf('<div class="storefront-actions desktop-storefront-actions">'),
      index.indexOf(
        '</div>\n          </div>',
        index.indexOf('<div class="storefront-actions desktop-storefront-actions">'),
      ),
    );

    expect(desktopActions).toContain('data-tooltip="Wishlist"');
    expect(desktopActions).toContain('data-tooltip="Cart"');
    expect(desktopActions).toContain('data-tooltip="Login"');
    expect(desktopActions).not.toContain('nav-action-label">Wishlist');
    expect(desktopActions).not.toContain('nav-action-label">Cart');
    expect(desktopActions).not.toContain('nav-action-label">Login');
    expect(app).not.toContain('data-tooltip="Login" title="Login">${accountIcon}<span');
    expect(styles).toContain('.desktop-storefront-actions [data-tooltip]::after');
    expect(styles).toContain('content: attr(data-tooltip);');
  });

  it('resets account shopping state and guards against stale account responses', async () => {
    const app = await fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8');

    expect(app).toContain('function resetShoppingUi(user)');
    expect(app).toContain('state.shoppingRevision += 1');
    expect(app).toContain("expectedUserId !== String(state.user?.id ?? 'guest')");
    expect(app).toContain('clearGuestShopping();');
    expect(app).toContain('const guestSnapshot = {');
    expect(app).not.toMatch(/loadIdentity[\s\S]{0,500}mergeGuestShopping/);
  });

  it('escapes HTML metacharacters from database content', () => {
    expect(escapeHtml('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('rejects executable and untrusted image protocols', () => {
    expect(safeImageUrl('javascript:alert(1)')).toBe('/images/fern.webp');
    expect(safeImageUrl('data:text/html,evil')).toBe('/images/fern.webp');
  });

  it('encodes untrusted plant fields in card markup', () => {
    const markup = plantCard({
      id: '1',
      slug: 'safe-slug',
      name: '<script>alert(1)</script>',
      image_url: 'javascript:alert(2)',
      image_alt: '" onerror="alert(3)',
      nursery_name: '<b>Nursery</b>',
      price: '100.00',
      currency: 'PKR',
      stock_quantity: 1,
    });

    expect(markup).not.toContain('<script>');
    expect(markup).not.toContain('javascript:');
    expect(markup).not.toContain('<b>');
    expect(markup).toContain('&lt;script&gt;');
  });

  it('renders an accessible outline heart controlled by shared wishlist state', async () => {
    const markup = wishlistButton({ id: '7', name: 'Snake Plant' });
    const [app, styles, repository] = await Promise.all([
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/css/styles.css', import.meta.url), 'utf8'),
      fs.readFile(
        new URL('../../src/repositories/commerce.repository.js', import.meta.url),
        'utf8',
      ),
    ]);

    expect(markup).toContain('class="wishlist-heart"');
    expect(markup).toContain('aria-pressed="false"');
    expect(app).toContain('state.pendingWishlistPlantIds.has(plantId)');
    expect(app).toContain("method: wasSaved ? 'DELETE' : 'POST'");
    expect(styles).toMatch(
      /\.wishlist-button\.is-wishlisted \.wishlist-heart\s*{[^}]*fill:\s*var\(--leafy-green\)/s,
    );
    expect(styles).not.toMatch(/wishlist[^}]*red/i);
    expect(repository).toContain('ON DUPLICATE KEY UPDATE created_at = created_at');
  });

  it('provides a compact public COD-only checkout without payment controls', async () => {
    const [pages, app, styles, routes] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/shopping.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/css/styles.css', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../src/routes/commerce.routes.js', import.meta.url), 'utf8'),
    ]);
    expect(pages).toContain('Cash on Delivery');
    expect(pages).toContain('Pay when your order arrives.');
    expect(pages).toMatch(/Email Address<input[^>]*name="email"[^>]*required/);
    expect(pages).not.toContain('Email Address (Optional)');
    expect(pages).toContain('checkout-heading');
    expect(pages).not.toMatch(/Credit\/Debit Card|value=["']card["']|paymentMethod/i);
    expect(app).toContain('[/^\\/checkout$/');
    expect(app).toContain('[/^\\/track-order$/');
    expect(app).not.toContain('values.paymentMethod');
    expect(pages).not.toMatch(/page-hero[^>]*>[\s\S]{0,200}Delivery details/);
    expect(styles).toMatch(
      /\.checkout-heading\s*{[^}]*margin-bottom:\s*clamp\(1\.25rem,[^;]*2rem\)/s,
    );
    expect(routes).toContain("paymentMethod: 'cod'");
    expect(routes).not.toMatch(/z\.enum\(\[['"]cod['"],\s*['"]card['"]\]\)/);
  });

  it('shows a one-minute login countdown after five incorrect password attempts', async () => {
    const app = await fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8');

    expect(app).toContain("error.code === 'LOGIN_LOCKED'");
    expect(app).toContain('function startLoginLockout(form, retryAfterSeconds)');
    expect(app).toContain('Try again in ${loginCountdown(remaining)}');
    expect(app).toContain('window.setInterval(update, 1000)');
  });

  it('auto-updates nursery fulfilment from one accessible status dropdown', async () => {
    const [pages, app] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/nursery.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
    ]);

    expect(pages).toContain('class="inline-form fulfilment-status-form"');
    expect(pages).toContain('data-current-status=');
    expect(pages).toContain("packed: 'Processing'");
    expect(pages).toContain(
      "['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled']",
    );
    expect(pages).toContain('!allowedStatuses.has(value)');
    expect(pages).not.toContain('type="submit">Update</button>');
    expect(app).toContain('autoStatusSelect.form.requestSubmit()');
    expect(app).toContain('select.value = select.dataset.currentStatus');
  });

  it('adds the selected stock-aware product quantity to registered and guest carts', async () => {
    const [pages, app] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/public.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
    ]);

    expect(pages).toContain('data-product-quantity');
    expect(pages).toContain('<span>Qty</span>');
    expect(pages).toContain('<select id="${quantityInputId}" class="product-quantity-input"');
    expect(pages).toContain('const quantityOptions = Array.from(');
    expect(pages).not.toContain('class="product-cart-actions"');
    expect(pages).not.toContain('Maximum ${maximumCartQuantity} per cart addition');
    expect(pages).toContain('Math.min(stockQuantity, 100)');
    expect(app).toContain('function syncProductQuantity');
    expect(app).toContain('body: { plantId: button.dataset.plantId, quantity }');
    expect(app).toContain('addGuestCartItem(button.dataset.plantId, quantity)');
  });

  it('keeps wishlist and cart content directly below their shopping headings', async () => {
    const styles = await fs.readFile(
      new URL('../../public/css/styles.css', import.meta.url),
      'utf8',
    );

    expect(styles).toMatch(/\.shopping-page-heading\s*{[^}]*min-height:\s*auto/s);
    expect(styles).toMatch(
      /\.shopping-page-heading\s*\+\s*\.section\s*{[^}]*padding-top:\s*clamp\(1\.5rem,\s*3vw,\s*2\.5rem\)/s,
    );
  });

  it('uses a compact Shop filter with exactly the five catalogue categories', async () => {
    const [pages, styles, app] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/public.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/css/styles.css', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
    ]);

    expect(pages).toContain('const priceRange = meta.priceRange;');
    expect(pages).toContain('defaultMinPrice');
    expect(pages).toContain('defaultMaxPrice');
    expect(pages).toContain(
      "['Easy Care', 'Indoor Plants', 'Low Light', 'Outdoor Plants', 'Seeds']",
    );
    expect(pages).toContain('data-action="toggle-shop-filters"');
    expect(pages).toContain('id="shop-filter-panel" hidden');
    expect(pages).toContain('Apply filters');
    expect(pages).toContain('Clear filters');
    expect(pages).toContain("['name_desc', 'Name: Z to A']");
    expect(pages).not.toContain('Plant location');
    expect(pages).not.toContain('<label>Space');
    expect(styles).toMatch(/\.shop-results \.plant-grid\s*{[^}]*repeat\(4, minmax\(0, 1fr\)\)/s);
    expect(styles).toMatch(
      /@media \(min-width: 992px\) and \(max-width: 1199\.98px\)[\s\S]*?\.shop-results \.plant-grid\s*{[^}]*repeat\(3, minmax\(0, 1fr\)\)/,
    );
    expect(styles).toMatch(
      /@media \(min-width: 576px\) and \(max-width: 991\.98px\)[\s\S]*?\.shop-results \.plant-grid\s*{[^}]*repeat\(2, minmax\(0, 1fr\)\)/,
    );
    expect(app).toContain('function setShopFilters');
    expect(app).toContain(
      "if (!event.target.closest('[data-shop-filter-control]')) setShopFilters(false);",
    );
    expect(app).toContain('setShopFilters(false, { restoreFocus: true });');
  });

  it('uses a responsive botanical banner for the Shop hero', async () => {
    const [pages, styles] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/public.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/css/styles.css', import.meta.url), 'utf8'),
    ]);

    expect(pages).toContain('<section class="shop-header"><div class="container">');
    expect(styles).toMatch(
      /\.shop-header\s*{[^}]*min-height:\s*clamp\(15rem,\s*20vw,\s*17\.5rem\)[^}]*background-image:[\s\S]*url\('\/images\/hero-plants\.webp'\)[^}]*background-size:\s*cover/s,
    );
    expect(styles).toMatch(
      /@media \(max-width: 575\.98px\)[\s\S]*?\.shop-header\s*{[^}]*min-height:\s*clamp\(11\.25rem,\s*52vw,\s*13\.75rem\)/s,
    );
    expect(styles).toContain('color: rgb(255 255 255 / 90%);');
  });

  it('includes an idempotent, nursery-scoped twelve-plant sample catalogue seed', async () => {
    const [seed, build] = await Promise.all([
      fs.readFile(new URL('../../scripts/seed-sample-plants.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../scripts/build.js', import.meta.url), 'utf8'),
    ]);

    expect(seed).toContain("const DEMO_NURSERY_SLUG = 'verdant-corner-demo';");
    expect(seed).toContain("'snake-plant-demo'");
    expect(seed).toContain("'golden-pothos-demo'");
    expect(seed).toContain("'aloe-vera-demo'");
    expect(seed).toContain("'peace-lily-demo'");
    expect(seed).toContain("'zz-plant-demo'");
    expect(seed).toContain("'areca-palm-demo'");
    expect(seed).toContain("'hibiscus-demo'");
    expect(seed).toContain("'marigold-demo'");
    expect(seed).toContain("'basil-seeds-demo'");
    expect(seed).toContain('ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)');
    expect(seed).not.toMatch(/DELETE FROM plants|DELETE FROM nurseries/i);
    expect(build).toContain("process.env.SEED_SAMPLE_PLANTS_ON_BUILD === 'true'");
    expect(build).toContain("await runNodeScript('scripts/seed-sample-plants.js')");
    expect(build).toContain("process.env.RUN_DATABASE_MIGRATIONS_ON_BUILD === 'true'");
    expect(build).toContain("await runNodeScript('scripts/migrate.js')");
  });

  it('shows server-calculated delivery estimates on product details and checkout', async () => {
    const [
      publicPages,
      shoppingPages,
      nurseryPages,
      adminPages,
      ui,
      app,
      styles,
      migration,
      holidayMigration,
    ] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/public.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/pages/shopping.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/pages/nursery.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/pages/admin.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/ui.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/css/styles.css', import.meta.url), 'utf8'),
      fs.readFile(
        new URL('../../database/migrations/005_delivery_estimates.sql', import.meta.url),
        'utf8',
      ),
      fs.readFile(
        new URL('../../database/migrations/006_delivery_holiday_calendar.sql', import.meta.url),
        'utf8',
      ),
    ]);

    expect(publicPages).toContain('deliveryEstimateMarkup(plant.delivery_estimate)');
    expect(shoppingPages).toContain('deliveryEstimateMarkup(cart.deliveryEstimate');
    expect(shoppingPages).toContain('deliveryEstimateMarkup(confirmation.deliveryEstimate');
    expect(nurseryPages).toContain('name="deliveryMinDays"');
    expect(nurseryPages).toContain('name="deliveryMaxDays"');
    expect(styles).toContain('.delivery-estimate');
    expect(migration).toContain('delivery_min_days TINYINT UNSIGNED NOT NULL DEFAULT 3');
    expect(migration).toContain('estimated_delivery_start_date DATE NULL');
    expect(ui).toContain("working ${maximum === 1 ? 'day' : 'days'}");
    expect(ui).not.toMatch(/Sundays and public holidays excluded/);
    expect(adminPages).not.toMatch(/Delivery Holidays|delivery-holidays/);
    expect(adminPages).toContain('const { data, meta } = await loadAdminOrders(view)');
    expect(adminPages).toContain('if (error.status < 500) throw error');
    expect(app).not.toMatch(/admin\/delivery-holidays|delivery-holiday-status/);
    expect(holidayMigration).toContain("('Pakistan Day', 3, 23)");
    expect(holidayMigration).toContain("ENUM('calendar_days', 'working_days')");
  });

  it('keeps guest shopping data minimal and removes shopping from customer navigation', async () => {
    const [storage, customerPages, migration] = await Promise.all([
      fs.readFile(new URL('../../public/js/shopping.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/pages/customer.pages.js', import.meta.url), 'utf8'),
      fs.readFile(
        new URL('../../database/migrations/004_guest_commerce.sql', import.meta.url),
        'utf8',
      ),
    ]);
    const navigation = customerPages.slice(
      customerPages.indexOf('const navigation'),
      customerPages.indexOf('function layout'),
    );
    expect(navigation).toContain('Delivered orders');
    expect(navigation).not.toMatch(/Wishlist|Cart|Checkout|Shop/);
    expect(customerPages).toContain('Continue shopping');
    expect(storage).toContain('{ plantId, quantity }');
    expect(storage).not.toMatch(/localStorage[^\n]*(price|stock|email|phone)/i);
    expect(migration).toContain('tracking_token_hash BINARY(32)');
    expect(migration).toContain('idempotency_key CHAR(36)');
    expect(migration).not.toMatch(/card.?number|\bcvv\b/i);
  });

  it('renders a compact background-image homepage hero followed by search and featured plants', async () => {
    const [pages, styles, index] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/public.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/css/styles.css', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/index.html', import.meta.url), 'utf8'),
    ]);
    const homepage = pages.slice(
      pages.indexOf('export function homePage()'),
      pages.indexOf('export async function shopPage'),
    );
    const hero = homepage.slice(
      homepage.indexOf('<section class="home-hero"'),
      homepage.indexOf('</section>') + '</section>'.length,
    );

    expect(homepage).toContain('class="home-hero"');
    expect(homepage).toContain('class="btn hero-shop-button" href="/shop"');
    expect(hero).not.toContain('Plants from trusted local nurseries');
    expect(hero).not.toContain('class="eyebrow"');
    expect(homepage).not.toMatch(/Shop by collection|data-home-categories|class="hero-image"/i);
    expect(homepage.indexOf('home-search-section')).toBeLessThan(homepage.indexOf('home-featured'));
    expect(homepage).toContain('<h2>Featured Plants</h2>');
    expect(styles).toMatch(
      /\.home-hero\s*{[^}]*linear-gradient[\s\S]*?url\('\/images\/hero-plants\.webp'\)/,
    );
    expect(styles).toMatch(
      /@media \(max-width: 575\.98px\)[\s\S]*?\.home-hero\s*{[^}]*min-height:\s*clamp\(18\.75rem, 88vw, 21\.875rem\)/,
    );
    expect(index).toContain('rel="preload" href="/images/hero-plants.webp" as="image"');
  });

  it('stacks the homepage hero search controls with mobile-safe spacing', async () => {
    const styles = await fs.readFile(
      new URL('../../public/css/styles.css', import.meta.url),
      'utf8',
    );

    expect(styles).toMatch(
      /@media \(max-width: 575\.98px\)[\s\S]*?\.hero-search\s*{[^}]*flex-direction:\s*column;[^}]*gap:\s*0\.75rem;[^}]*padding:\s*0;/,
    );
    expect(styles).toMatch(
      /@media \(max-width: 575\.98px\)[\s\S]*?\.hero-search \.btn\s*{[^}]*width:\s*100%;/,
    );
  });

  it('uses the full mobile product gallery width without changing the image ratio', async () => {
    const [pages, styles, responsiveAudit] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/public.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/css/styles.css', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../scripts/responsive-audit.js', import.meta.url), 'utf8'),
    ]);

    expect(pages).toContain('class="product-main-image"');
    expect(styles).toMatch(/\.product-gallery > img\s*{[^}]*object-fit:\s*contain/s);
    expect(styles).toMatch(/\.product-gallery > img\s*{[^}]*object-position:\s*center/s);
    expect(styles).toMatch(
      /@media \(max-width: 991\.98px\)[\s\S]*?\.section\.product-detail\s*{[^}]*grid-template-columns:\s*1fr;[^}]*padding-top:\s*clamp\(0\.75rem, 2vw, 1\.5rem\);[^}]*}[\s\S]*?\.product-gallery > \.product-main-image\s*{[^}]*width:\s*100%;[^}]*height:\s*auto;[^}]*max-width:\s*100%;[^}]*max-height:\s*none;[^}]*aspect-ratio:\s*auto;/,
    );
    expect(styles).toMatch(
      /@media \(max-width: 767\.98px\)[\s\S]*?\.product-detail[\s\S]*?grid-template-columns:\s*1fr;/,
    );
    for (const width of [320, 360, 390, 414, 768]) {
      expect(responsiveAudit).toContain(`width: ${width}`);
    }
    expect(responsiveAudit).toContain('productImageLayout?.fillsGalleryWidth === false');
    expect(responsiveAudit).toContain('productImageLayout?.preservesAspectRatio === false');
    expect(responsiveAudit).toContain('productImageLayout?.compactTopSpacing === false');
    expect(responsiveAudit).toContain('productImageLayout?.copyBelowGallery === false');
  });

  it('renders the homepage shell before public catalogue requests complete', async () => {
    const [homePages, app] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/public.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
    ]);

    expect(homePages).toContain('export function homePage()');
    expect(homePages).toContain('afterRender()');
    expect(homePages).toContain('void hydrateHomeFeatured()');
    expect(homePages).toContain('data-home-featured');
    expect(app).toContain('const identityPromise = loadIdentity()');
    expect(app).toContain('page.afterRender?.();');
  });

  it('renders one reusable accessible mobile menu for every dashboard', () => {
    const markup = dashboardLayout({
      title: 'Overview',
      eyebrow: 'Customer dashboard',
      navigation: [['/customer', 'Overview']],
      active: '/customer',
      content: '<p>Dashboard content</p>',
    });

    expect(markup).toContain('data-action="toggle-dashboard-menu"');
    expect(markup).toContain('aria-controls="dashboard-sidebar"');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('data-action="close-dashboard-menu"');
    expect(markup).toContain('aria-label="Customer dashboard navigation"');
  });

  it('contains responsive guards for small screens, tables and media', async () => {
    const [styles, app] = await Promise.all([
      fs.readFile(new URL('../../public/css/styles.css', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
    ]);

    expect(styles).toMatch(
      /@media \(max-width: 575\.98px\)[\s\S]*?\.metric-grid\s*{\s*grid-template-columns:\s*1fr;/,
    );
    expect(styles).toMatch(/\.responsive-table\s*{[^}]*max-width:\s*100%[^}]*overflow-x:\s*auto/s);
    expect(styles).toMatch(/\.dashboard-sidebar\s*{[\s\S]*?transform:\s*translateX\(-105%\)/);
    expect(styles).toMatch(/\.thumbnail-row img\s*{[^}]*object-fit:\s*cover/s);
    expect(styles).toMatch(/\.modal-content\s*{[^}]*max-height:\s*calc\(100dvh - 2rem\)/s);
    expect(app).toContain('function closeSiteNavigation()');
    expect(app).toContain('setDashboardMenu(false, { restoreFocus: true })');
    expect(app).toMatch(
      /function setDashboardMenu[\s\S]*?document\.body\.classList\.toggle\('dashboard-menu-visible', shouldOpen\);[\s\S]*?if \(!shell\) return;/,
    );
    expect(app).toMatch(
      /export function navigate[\s\S]*?setDashboardMenu\(false\);[\s\S]*?setCartDrawer\(false\);/,
    );
  });

  it('keeps customer order cards compact and opens guest claiming in a responsive modal', async () => {
    const [pages, styles, app] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/customer.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/css/styles.css', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
    ]);
    const orderRowsSource = pages.slice(
      pages.indexOf('function orderRows'),
      pages.indexOf('function claimOrderModal'),
    );

    expect(orderRowsSource).toContain('order.product_names');
    expect(orderRowsSource).not.toMatch(/item_count|quantity|unit_price|<img/i);
    expect(pages).toContain('data-bs-target="#claim-order-modal"');
    expect(pages).toContain('class="modal fade" id="claim-order-modal"');
    expect(pages).toContain('data-form="claim-order"');
    expect(styles).toMatch(/\.claim-order-fields\s*{[^}]*grid-template-columns:\s*1fr/s);
    expect(app).toContain('function closeActiveModals()');
  });

  it('uses the reusable five-image upload UI for nursery add and edit forms', async () => {
    const [pages, imageModule, app] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/nursery.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/plant-images.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
    ]);

    expect(pages).toContain('Upload Plant Images');
    expect(pages).toContain('Choose Images');
    expect(pages).toContain('image/jpeg,image/png,image/webp');
    expect(pages).not.toMatch(/Image URL|name="imageUrl"/i);
    expect(imageModule).toContain('const MAX_IMAGES = 5');
    expect(imageModule).toContain('const MAX_SIZE_BYTES = 5 * 1024 * 1024');
    expect(imageModule).toContain('Main image');
    expect(imageModule).toContain('data-replace-image');
    expect(app).toContain('editPlantPage(match[1])');
    expect(app).toContain('uploadPlantImages(form)');
  });

  it('offers delivered purchases and a manual plant name in My Garden', async () => {
    const [pages, app] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/customer.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
    ]);

    expect(pages).toContain("api('/garden/eligible-purchases')");
    expect(pages).toContain('Choose from delivered plants');
    expect(pages).toContain('Plant name<input name="nickname"');
    expect(pages).not.toContain('Delivered order item ID');
    expect(app).toContain("event.target.matches('[data-garden-purchase]')");
  });

  it('reveals a writable reminder name when Custom is selected', async () => {
    const [pages, app] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/customer.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
    ]);

    expect(pages).toContain('select name="type" data-reminder-type');
    expect(pages).toContain('Custom reminder name<input name="customTitle"');
    expect(app).toContain("event.target.matches('[data-reminder-type]')");
    expect(app).toContain("title: values.type === 'custom' ? values.customTitle : values.title");
    expect(app).toContain('customInput.required = isCustom');
    expect(pages).toContain('Start date<input name="startDate"');
    expect(pages).toContain('Reminder time <small>Pakistan time</small>');
    expect(pages).toContain('Duration in days<input name="durationDays"');
    expect(pages).toContain('remaining_days');
    expect(app).toContain('updateReminderScheduleSummary');
    expect(app).toContain('Daily from ${startDate} at ${reminderTime} PKT for ${durationDays} day');
    expect(app).toContain("test.dataset.action = 'test-push'");
  });

  it('keeps reminder notifications automatic and manages controls from Profile', async () => {
    const [pages, app] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/customer.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
    ]);
    const reminders = pages.slice(
      pages.indexOf('export async function remindersV2Page'),
      pages.indexOf('export async function profilePage'),
    );
    const profile = pages.slice(pages.indexOf('export async function profilePage'));

    expect(reminders).not.toContain('data-push-settings');
    expect(reminders).not.toContain('Watering alerts when Leafy is closed');
    expect(reminders).toContain('data-first-reminder="${reminders.length === 0}"');
    expect(profile).toContain('data-push-settings');
    expect(profile).toContain('Notification settings');
    expect(profile).toContain('Care reminder notifications');
    expect(app).toContain("form.dataset.firstReminder === 'true'");
    expect(app).toContain('await window.Notification.requestPermission()');
    expect(app).toContain('await enablePushNotifications({ requestPermission: false })');
  });

  it('stores image URLs and metadata without binary image columns', async () => {
    const migration = await fs.readFile(
      new URL('../../database/migrations/003_plant_image_uploads.sql', import.meta.url),
      'utf8',
    );
    expect(migration).toContain('storage_provider');
    expect(migration).toContain('content_type');
    expect(migration).toContain('size_bytes');
    expect(migration).not.toMatch(/\b(BLOB|MEDIUMBLOB|LONGBLOB|VARBINARY)\b/);
  });

  it('exposes database-backed admin order sections and detail navigation', async () => {
    const [adminPages, app] = await Promise.all([
      fs.readFile(new URL('../../public/js/pages/admin.pages.js', import.meta.url), 'utf8'),
      fs.readFile(new URL('../../public/js/app.js', import.meta.url), 'utf8'),
    ]);

    expect(adminPages).toContain("['/admin/orders', 'Orders']");
    expect(adminPages).toContain("['/admin/orders/delivered', 'Delivered Orders']");
    expect(adminPages).toContain("['/admin/orders/cancelled', 'Cancelled Orders']");
    expect(adminPages).toContain('All Orders');
    expect(adminPages).toContain('Active Orders');
    expect(adminPages).toContain('View details');
    expect(app).toContain('adminOrderDetailPage(match[1])');
  });

  it('keeps Admin moderation to Active and Suspended products', async () => {
    const adminPages = await fs.readFile(
      new URL('../../public/js/pages/admin.pages.js', import.meta.url),
      'utf8',
    );
    const moderation = adminPages.slice(
      adminPages.indexOf('export async function adminPlantsPage'),
      adminPages.indexOf('export async function adminOrdersPage'),
    );

    expect(moderation).toContain('<option value="">All Statuses</option>');
    expect(moderation).toContain("['active', 'Active']");
    expect(moderation).toContain("['suspended', 'Suspended']");
    expect(moderation).not.toContain("'draft'");
    expect(moderation).not.toContain("'archived'");
    expect(moderation).toContain("plant.is_admin_suspended ? 'Reactivate' : 'Suspend'");
  });

  it('shows all owner lifecycle states while protecting Admin suspension', async () => {
    const nurseryPages = await fs.readFile(
      new URL('../../public/js/pages/nursery.pages.js', import.meta.url),
      'utf8',
    );

    expect(nurseryPages).toContain("option('draft', 'Draft'");
    expect(nurseryPages).toContain("option('active', 'Active'");
    expect(nurseryPages).toContain("option('inactive', 'Inactive'");
    expect(nurseryPages).toContain("option('archived', 'Archived'");
    expect(nurseryPages).toContain('Suspended by Admin');
    expect(nurseryPages).toContain('Out of Stock is applied automatically');
    expect(nurseryPages).toContain("value: 'out_of_stock'");
    expect(nurseryPages).toContain('data-form="plant-lifecycle"');
    expect(nurseryPages).toContain('data-auto-status');
    expect(nurseryPages).toContain('Admin control');
    expect(nurseryPages).toContain('plantStatusFilters(status)');
  });

  it('shows only the 30 percent platform earnings in admin revenue views', async () => {
    const adminPages = await fs.readFile(
      new URL('../../public/js/pages/admin.pages.js', import.meta.url),
      'utf8',
    );

    expect(adminPages).toContain('Platform earnings (${report.commissionRate}%)');
    expect(adminPages).toContain('Total platform earnings');
    expect(adminPages).toContain('Platform charges by nursery');
    expect(adminPages).not.toContain('platform charge from delivered, eligible plant sales');
    expect(adminPages).not.toContain('Delivery charges and nursery earnings are not included.');
    expect(adminPages).not.toContain('Delivered marketplace value');
    expect(adminPages).not.toContain('report.completedSales');
  });

  it('does not add sensitive card columns to the payment schema', async () => {
    const migration = await fs.readFile(
      new URL('../../database/migrations/002_real_card_payments.sql', import.meta.url),
      'utf8',
    );

    expect(migration).toContain('CREATE TABLE payment_transactions');
    expect(migration).toContain('gateway_transaction_reference');
    expect(migration).not.toMatch(/card.?number|\bcvv\b|security.?code/i);
  });
});
