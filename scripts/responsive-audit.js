import 'dotenv/config';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const primaryViewports = [
  { name: 'mobile-320', width: 320, height: 568 },
  { name: 'mobile-360', width: 360, height: 800 },
  { name: 'mobile-375', width: 375, height: 667 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-414', width: 414, height: 896 },
  { name: 'mobile-425', width: 425, height: 812 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'laptop-1366', width: 1366, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'desktop-1920', width: 1920, height: 1080 },
];

const orientationViewports = [
  { name: 'mobile-320-landscape', width: 568, height: 320 },
  { name: 'mobile-375-landscape', width: 667, height: 375 },
  { name: 'mobile-425-landscape', width: 812, height: 425 },
];

const routeGroups = {
  public: [
    '/',
    '/shop',
    '/wishlist',
    '/cart',
    '/checkout',
    '/track-order',
    '/about',
    '/contact',
    '/login',
    '/register',
  ],
  customer: [
    '/customer',
    '/customer/orders',
    '/customer/orders/delivered',
    '/customer/garden',
    '/customer/reminders',
    '/customer/profile',
  ],
  nursery_owner: [
    '/nursery',
    '/nursery/profile',
    '/nursery/plants',
    '/nursery/plants/new',
    '/nursery/orders',
    '/nursery/reports',
  ],
  admin: [
    '/admin',
    '/admin/users',
    '/admin/nurseries',
    '/admin/categories',
    '/admin/plants',
    '/admin/orders',
    '/admin/orders/all',
    '/admin/orders/delivered',
    '/admin/orders/cancelled',
    '/admin/reports',
  ],
};

const roleCredentials = {
  customer: { email: 'customer@example.com', password: process.env.SEED_CUSTOMER_PASSWORD },
  nursery_owner: { email: 'nursery@example.com', password: process.env.SEED_NURSERY_PASSWORD },
  admin: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD },
};

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    socket.addEventListener('message', ({ data }) => this.handleMessage(JSON.parse(data)));
  }

  handleMessage(message) {
    if (message.id) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
      return;
    }

    const listeners = this.listeners.get(message.method) ?? [];
    this.listeners.delete(message.method);
    for (const listener of listeners) listener(message.params);
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  once(method, timeoutMs = 15_000) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error(`Timed out waiting for ${method}`)),
        timeoutMs,
      );
      const listeners = this.listeners.get(method) ?? [];
      listeners.push((params) => {
        globalThis.clearTimeout(timeout);
        resolve(params);
      });
      this.listeners.set(method, listeners);
    });
  }
}

function browserCandidates() {
  return [
    process.env.BROWSER_PATH,
    process.platform === 'win32'
      ? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
      : null,
    process.platform === 'win32'
      ? 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
      : null,
    process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe')
      : null,
    process.platform === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : null,
    process.platform === 'linux' ? '/usr/bin/google-chrome' : null,
    process.platform === 'linux' ? '/usr/bin/chromium' : null,
  ].filter(Boolean);
}

async function firstExistingPath(candidates) {
  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // Continue through known browser locations.
    }
  }
  return null;
}

async function reservePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForJson(url, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return response.json();
    } catch {
      // The browser may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Browser debugging endpoint did not start: ${url}`);
}

async function connectClient(port) {
  const targets = await waitForJson(`http://127.0.0.1:${port}/json/list`);
  const page = targets.find((target) => target.type === 'page');
  if (!page) throw new Error('Chromium did not expose a page target.');

  const socket = new globalThis.WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('Could not connect to Chromium.')), {
      once: true,
    });
  });
  return new CdpClient(socket);
}

async function evaluate(client, expression) {
  const result = await client.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) throw new Error('Browser evaluation failed.');
  return result.result.value;
}

async function waitFor(client, expression, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await evaluate(client, expression)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('The page did not become ready before the audit timeout.');
}

async function navigate(client, url) {
  await client.send('Page.navigate', { url });
  await waitFor(client, `document.readyState !== 'loading'`, 30_000);
  await waitFor(
    client,
    `(() => {
      const main = document.querySelector('#main-content');
      return main && main.textContent.trim().length > 0 && !main.querySelector('.state-panel');
    })()`,
    30_000,
  );
}

async function login(client, baseUrl, credentials, dashboardPath) {
  await client.send('Network.clearBrowserCookies');
  await navigate(client, `${baseUrl}/login`);
  await evaluate(
    client,
    `(() => {
      const form = document.querySelector('form[data-form="login"]');
      if (!form) return false;
      form.elements.email.value = ${JSON.stringify(credentials.email)};
      form.elements.password.value = ${JSON.stringify(credentials.password)};
      form.requestSubmit();
      return true;
    })()`,
  );
  await waitFor(client, `location.pathname === ${JSON.stringify(dashboardPath)}`, 20_000);
}

const layoutAuditExpression = `(() => {
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;
  const isContained = (element) => {
    let ancestor = element.parentElement;
    while (ancestor && ancestor !== document.body) {
      const style = getComputedStyle(ancestor);
      const bounds = ancestor.getBoundingClientRect();
      if (['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowX) &&
          bounds.left >= -1 && bounds.right <= viewportWidth + 1) return true;
      ancestor = ancestor.parentElement;
    }
    return false;
  };
  const selector = (element) => {
    const id = element.id ? '#' + element.id : '';
    const classes = [...element.classList].slice(0, 2).map((name) => '.' + name).join('');
    return element.tagName.toLowerCase() + id + classes;
  };
  const overflowElements = [...document.body.querySelectorAll('*')]
    .filter((element) => {
      if (element.closest('.honeypot, [aria-hidden="true"]')) return false;
      const style = getComputedStyle(element);
      if (style.visibility === 'hidden' || style.display === 'none') return false;
      const bounds = element.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return false;
      return (bounds.left < -1 || bounds.right > viewportWidth + 1) && !isContained(element);
    })
    .slice(0, 12)
    .map(selector);
  const brokenImages = [...document.images]
    .filter((image) => {
      const bounds = image.getBoundingClientRect();
      const visible = bounds.width > 0 && bounds.bottom >= 0 && bounds.top <= viewportHeight;
      return visible && image.complete && image.naturalWidth === 0;
    })
    .map((image) => image.currentSrc || image.src);
  const tableContainers = [...document.querySelectorAll('.responsive-table')].map((container) => {
    const bounds = container.getBoundingClientRect();
    return {
      withinViewport: bounds.left >= -1 && bounds.right <= viewportWidth + 1,
      scrollable: container.scrollWidth <= container.clientWidth ||
        ['auto', 'scroll'].includes(getComputedStyle(container).overflowX),
    };
  });
  const menuToggle = document.querySelector('.dashboard-menu-toggle');
  const heroSearchInput = document.querySelector('.hero-search input');
  const heroSearchButton = document.querySelector('.hero-search button');
  const heroSearchLayout = heroSearchInput && heroSearchButton ? (() => {
    const inputBounds = heroSearchInput.getBoundingClientRect();
    const buttonBounds = heroSearchButton.getBoundingClientRect();
    const noOverlap =
      inputBounds.bottom <= buttonBounds.top ||
      buttonBounds.bottom <= inputBounds.top ||
      inputBounds.right <= buttonBounds.left ||
      buttonBounds.right <= inputBounds.left;
    const isMobile = viewportWidth < 576;
    const verticalWithSpacing =
      !isMobile ||
      (buttonBounds.top - inputBounds.bottom >= 11 &&
        Math.abs(inputBounds.width - buttonBounds.width) <= 1 &&
        Math.abs(inputBounds.left - buttonBounds.left) <= 1);

    return { noOverlap, verticalWithSpacing };
  })() : null;
  const checkoutHeading = document.querySelector('.checkout-heading');
  const checkoutForm = document.querySelector('.checkout-form');
  const checkoutLayout = checkoutHeading && checkoutForm ? (() => {
    const headingBounds = checkoutHeading.getBoundingClientRect();
    const formBounds = checkoutForm.getBoundingClientRect();
    const gap = Math.round(formBounds.top - headingBounds.bottom);
    return {
      headingFormGap: gap,
      spacingPassed: gap >= 19 && gap <= 33,
      hasPaymentRadio: Boolean(checkoutForm.querySelector('input[type="radio"]')),
      hasCodCard: Boolean(checkoutForm.querySelector('.cod-payment-card')),
    };
  })() : null;
  const deliveryEstimate = document.querySelector('.delivery-estimate');
  const deliveryEstimateLayout = deliveryEstimate ? (() => {
    const bounds = deliveryEstimate.getBoundingClientRect();
    const productActions = document.querySelector('.product-copy .product-actions');
    const actionBounds = productActions?.getBoundingClientRect();
    return {
      withinViewport: bounds.left >= -1 && bounds.right <= viewportWidth + 1,
      contentFits: deliveryEstimate.scrollWidth <= deliveryEstimate.clientWidth + 1,
      beforeProductActions: !actionBounds || bounds.bottom <= actionBounds.top + 1,
    };
  })() : null;
  const shopLayout = location.pathname === '/shop' ? (() => {
    const cards = [...document.querySelectorAll('.shop-results .plant-card')];
    const firstRowTop = cards.length ? Math.min(...cards.map((card) => card.getBoundingClientRect().top)) : null;
    const columns = firstRowTop === null ? 0 : cards.filter(
      (card) => Math.abs(card.getBoundingClientRect().top - firstRowTop) < 2,
    ).length;
    const filterToggle = document.querySelector('[data-action="toggle-shop-filters"]');
    const filterPanel = document.querySelector('#shop-filter-panel');
    const categories = [...document.querySelectorAll('#shop-filter-panel select[name="category"] option')]
      .map((option) => option.textContent.trim());
    return {
      columns,
      expectedColumns: viewportWidth >= 1200 ? 4 : viewportWidth >= 992 ? 3 : viewportWidth >= 576 ? 2 : 1,
      panelInitiallyClosed: Boolean(filterPanel?.hidden),
      hasToggle: Boolean(filterToggle),
      categories,
    };
  })() : null;
  const productImageLayout = location.pathname.startsWith('/plants/') ? (() => {
    const image = document.querySelector('.product-main-image');
    const gallery = document.querySelector('.product-gallery');
    const copy = document.querySelector('.product-copy');
    if (!image || !gallery || !copy) return null;
    const imageBounds = image.getBoundingClientRect();
    const galleryBounds = gallery.getBoundingClientRect();
    const copyBounds = copy.getBoundingClientRect();
    const imageStyles = getComputedStyle(image);
    const headerBounds = document.querySelector('.site-header')?.getBoundingClientRect();
    const naturalRatio = image.naturalWidth > 0 && image.naturalHeight > 0
      ? image.naturalWidth / image.naturalHeight
      : null;
    const renderedRatio = imageBounds.height > 0 ? imageBounds.width / imageBounds.height : null;
    return {
      height: Math.round(imageBounds.height),
      usesContain: imageStyles.objectFit === 'contain',
      fillsGalleryWidth: Math.abs(imageBounds.width - galleryBounds.width) <= 1,
      preservesAspectRatio: viewportWidth > 991 || naturalRatio === null || renderedRatio === null ||
        Math.abs(naturalRatio - renderedRatio) <= 0.02,
      compactTopSpacing: viewportWidth > 991 || !headerBounds ||
        imageBounds.top - headerBounds.bottom <= 25,
      copyBelowGallery: viewportWidth >= 768 || copyBounds.top >= galleryBounds.bottom - 1,
    };
  })() : null;
  const bodyOverflow = getComputedStyle(document.body).overflowX;
  const rootOverflow = getComputedStyle(document.documentElement).overflowX;
  return {
    title: document.title,
    path: location.pathname + location.search,
    viewport: { width: viewportWidth, height: viewportHeight },
    documentOverflow: document.documentElement.scrollWidth > innerWidth + 1 &&
      !['hidden', 'clip'].includes(bodyOverflow) && !['hidden', 'clip'].includes(rootOverflow),
    overflowElements,
    brokenImageCount: brokenImages.length,
    tableContainers,
    heroSearchLayout,
    checkoutLayout,
    deliveryEstimateLayout,
    shopLayout,
    productImageLayout,
    dashboardMenuVisible: menuToggle ? getComputedStyle(menuToggle).display !== 'none' : null,
    errorMessage: document.querySelector('.alert-danger')?.textContent.trim() || null,
  };
})()`;

async function discoverRoute(client, selector) {
  return evaluate(
    client,
    `document.querySelector(${JSON.stringify(selector)})?.getAttribute('href') || null`,
  );
}

async function discoverNumericOrderRoute(client) {
  return evaluate(
    client,
    `([...document.querySelectorAll('a[href^="/admin/orders/"]')]
      .map((link) => link.getAttribute('href'))
      .find((href) => /^\\/admin\\/orders\\/[1-9][0-9]*$/.test(href)) || null)`,
  );
}

async function testNavigationMenus(client, route, result) {
  if (result.dashboardMenuVisible) {
    try {
      await evaluate(client, `document.querySelector('.dashboard-menu-toggle')?.click(); true`);
      await waitFor(
        client,
        `document.querySelector('.dashboard-shell')?.classList.contains('dashboard-menu-open')`,
      );
      const opens = await evaluate(
        client,
        `document.querySelector('.dashboard-menu-toggle')?.getAttribute('aria-expanded') === 'true' &&
          document.querySelector('.dashboard-sidebar')?.getAttribute('aria-hidden') === 'false'`,
      );
      await evaluate(
        client,
        `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`,
      );
      await waitFor(
        client,
        `!document.querySelector('.dashboard-shell')?.classList.contains('dashboard-menu-open')`,
      );
      const closes = await evaluate(
        client,
        `document.querySelector('.dashboard-menu-toggle')?.getAttribute('aria-expanded') === 'false'`,
      );
      result.dashboardMenuInteraction = { opens, closes, passed: opens && closes };
    } catch {
      result.dashboardMenuInteraction = { opens: false, closes: false, passed: false };
    }
  }

  if (route === '/') {
    const navbarToggleVisible = await evaluate(
      client,
      `(() => {
        const toggle = document.querySelector('.navbar-toggler');
        return toggle && getComputedStyle(toggle).display !== 'none';
      })()`,
    );
    if (navbarToggleVisible) {
      try {
        await evaluate(client, `document.querySelector('.navbar-toggler').click(); true`);
        await waitFor(
          client,
          `document.querySelector('#main-navigation')?.classList.contains('show')`,
        );
        const opens = await evaluate(
          client,
          `document.querySelector('.navbar-toggler').getAttribute('aria-expanded') === 'true'`,
        );
        await evaluate(client, `document.querySelector('.navbar-toggler').click(); true`);
        await waitFor(
          client,
          `!document.querySelector('#main-navigation')?.classList.contains('show')`,
        );
        const closes = await evaluate(
          client,
          `document.querySelector('.navbar-toggler').getAttribute('aria-expanded') === 'false'`,
        );
        result.navbarInteraction = { opens, closes, passed: opens && closes };
      } catch {
        result.navbarInteraction = { opens: false, closes: false, passed: false };
      }
    }
  }

  if (route === '/shop' && result.shopLayout?.hasToggle) {
    try {
      await evaluate(
        client,
        `document.querySelector('[data-action="toggle-shop-filters"]')?.click(); true`,
      );
      await waitFor(client, `!document.querySelector('#shop-filter-panel')?.hidden`);
      const opens = await evaluate(
        client,
        `document.querySelector('[data-action="toggle-shop-filters"]')?.getAttribute('aria-expanded') === 'true'`,
      );
      await evaluate(
        client,
        `document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })); true`,
      );
      await waitFor(client, `document.querySelector('#shop-filter-panel')?.hidden`);
      const closes = await evaluate(
        client,
        `document.querySelector('[data-action="toggle-shop-filters"]')?.getAttribute('aria-expanded') === 'false'`,
      );
      result.shopFilterInteraction = { opens, closes, passed: opens && closes };
    } catch {
      result.shopFilterInteraction = { opens: false, closes: false, passed: false };
    }
  }

  if (route === '/shop') {
    try {
      await evaluate(
        client,
        `localStorage.removeItem('leafy.guestWishlist.v1');
         document.dispatchEvent(new CustomEvent('leafy:shopping-change')); true`,
      );
      await waitFor(
        client,
        `document.querySelector('[data-action="wishlist"][data-plant-id]')?.getAttribute('aria-pressed') === 'false'`,
      );
      await evaluate(
        client,
        `document.querySelector('[data-action="wishlist"][data-plant-id]')?.click(); true`,
      );
      await waitFor(
        client,
        `document.querySelector('[data-action="wishlist"][data-plant-id]')?.getAttribute('aria-pressed') === 'true'`,
      );
      const added = await evaluate(
        client,
        `(() => {
          const button = document.querySelector('[data-action="wishlist"][data-plant-id]');
          const heart = button?.querySelector('.wishlist-heart');
          const count = document.querySelector('[data-wishlist-count]');
          return Boolean(button?.classList.contains('is-wishlisted') &&
            heart && getComputedStyle(heart).fill !== 'none' &&
            count && !count.hidden && count.textContent === '1');
        })()`,
      );
      await evaluate(
        client,
        `document.querySelector('[data-action="wishlist"][data-plant-id]')?.click(); true`,
      );
      await waitFor(
        client,
        `document.querySelector('[data-action="wishlist"][data-plant-id]')?.getAttribute('aria-pressed') === 'false'`,
      );
      const removed = await evaluate(
        client,
        `(() => {
          const button = document.querySelector('[data-action="wishlist"][data-plant-id]');
          const count = document.querySelector('[data-wishlist-count]');
          return Boolean(button && !button.classList.contains('is-wishlisted') && count?.hidden);
        })()`,
      );
      result.wishlistInteraction = { added, removed, passed: added && removed };
    } catch {
      result.wishlistInteraction = { added: false, removed: false, passed: false };
    }
  }
}

async function auditRoute(client, baseUrl, route, viewport, screenshotDirectory, takeScreenshot) {
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: viewport.width < 768,
    screenOrientation: {
      type: viewport.width > viewport.height ? 'landscapePrimary' : 'portraitPrimary',
      angle: viewport.width > viewport.height ? 90 : 0,
    },
  });
  await navigate(client, `${baseUrl}${route}`);
  try {
    await waitFor(
      client,
      `([...document.images].filter((image) => {
        const bounds = image.getBoundingClientRect();
        return bounds.width > 0 && bounds.bottom >= 0 && bounds.top <= innerHeight;
      }).every((image) => image.complete))`,
      10_000,
    );
  } catch {
    // The audit below reports any image that remains incomplete.
  }
  const result = await evaluate(client, layoutAuditExpression);
  result.requestedPath = route;
  result.viewportName = viewport.name;
  await testNavigationMenus(client, route, result);

  const hasIssue =
    result.documentOverflow ||
    result.overflowElements.length > 0 ||
    result.brokenImageCount > 0 ||
    result.tableContainers.some((table) => !table.withinViewport || !table.scrollable) ||
    result.heroSearchLayout?.noOverlap === false ||
    result.heroSearchLayout?.verticalWithSpacing === false ||
    result.checkoutLayout?.spacingPassed === false ||
    result.checkoutLayout?.hasPaymentRadio === true ||
    result.checkoutLayout?.hasCodCard === false ||
    result.deliveryEstimateLayout?.withinViewport === false ||
    result.deliveryEstimateLayout?.contentFits === false ||
    result.deliveryEstimateLayout?.beforeProductActions === false ||
    result.productImageLayout?.usesContain === false ||
    result.productImageLayout?.fillsGalleryWidth === false ||
    result.productImageLayout?.preservesAspectRatio === false ||
    result.productImageLayout?.compactTopSpacing === false ||
    result.productImageLayout?.copyBelowGallery === false ||
    (result.shopLayout &&
      (result.shopLayout.columns !== result.shopLayout.expectedColumns ||
        !result.shopLayout.panelInitiallyClosed ||
        JSON.stringify(result.shopLayout.categories) !==
          JSON.stringify([
            'All Categories',
            'Easy Care',
            'Indoor Plants',
            'Low Light',
            'Outdoor Plants',
            'Seeds',
          ]))) ||
    result.shopFilterInteraction?.passed === false ||
    result.wishlistInteraction?.passed === false ||
    result.dashboardMenuInteraction?.passed === false ||
    result.navbarInteraction?.passed === false;
  if (takeScreenshot || hasIssue) {
    const screenshot = await client.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 70,
      captureBeyondViewport: false,
    });
    const routeName = route === '/' ? 'home' : route.replaceAll('/', '-').replace(/^-/, '');
    const filename = `${viewport.name}__${routeName || 'page'}.jpg`;
    await fs.writeFile(path.join(screenshotDirectory, filename), screenshot.data, 'base64');
    result.screenshot = filename;
  }
  return result;
}

async function addDiscoveredRoutes(client, baseUrl, report) {
  await navigate(client, `${baseUrl}/shop`);
  const plantRoute = await discoverRoute(client, 'a.plant-card-image');
  if (plantRoute) routeGroups.public.push(plantRoute);
  else report.untested.push({ route: '/plants/:slug', reason: 'No product route was available.' });
}

async function seedGuestCart(client, baseUrl, report) {
  await navigate(client, `${baseUrl}/shop`);
  const plantId = await evaluate(
    client,
    `document.querySelector('[data-action="cart"][data-plant-id]:not([disabled])')?.dataset.plantId || null`,
  );
  if (!plantId) {
    report.untested.push({ route: '/checkout', reason: 'No in-stock plant was available.' });
    return;
  }
  await evaluate(
    client,
    `localStorage.setItem('leafy.guestCart.v1', JSON.stringify([{ plantId: ${JSON.stringify(plantId)}, quantity: 1 }])); true`,
  );
}

async function addRoleRoutes(client, baseUrl, role, routes, report) {
  if (role === 'nursery_owner') {
    await navigate(client, `${baseUrl}/nursery/plants`);
    const editRoute = await discoverRoute(client, 'a[href^="/nursery/plants/"][href$="/edit"]');
    if (editRoute) routes.push(editRoute);
    else
      report.untested.push({
        route: '/nursery/plants/:id/edit',
        reason: 'No editable listing was available.',
      });
  }
  if (role === 'admin') {
    await navigate(client, `${baseUrl}/admin/orders`);
    const detailRoute = await discoverNumericOrderRoute(client);
    if (detailRoute) routes.push(detailRoute);
    else
      report.untested.push({
        route: '/admin/orders/:id',
        reason: 'No order detail route was available.',
      });
  }
}

async function main() {
  const baseUrl = new URL(process.env.RESPONSIVE_AUDIT_URL ?? 'http://localhost:3000');
  const homepageOnly = process.env.RESPONSIVE_AUDIT_HOME_ONLY === 'true';
  const primaryViewportsOnly = process.env.RESPONSIVE_AUDIT_PRIMARY_VIEWPORTS_ONLY === 'true';
  const takeScreenshots = process.env.RESPONSIVE_AUDIT_SCREENSHOTS !== 'false';
  const seedCheckout = process.env.RESPONSIVE_AUDIT_SEED_GUEST_CART === 'true';
  const requestedViewportNames = (process.env.RESPONSIVE_AUDIT_VIEWPORTS ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const requestedRoutes = (process.env.RESPONSIVE_AUDIT_ROUTES ?? '')
    .split(',')
    .map((route) => route.trim())
    .filter(Boolean);
  if (requestedRoutes.length) {
    const knownRoutes = new Set(Object.values(routeGroups).flat());
    for (const [role, routes] of Object.entries(routeGroups)) {
      routeGroups[role] = routes.filter((route) => requestedRoutes.includes(route));
    }
    routeGroups.public.push(
      ...requestedRoutes.filter(
        (route) =>
          route.startsWith('/') &&
          !knownRoutes.has(route) &&
          !/^\/(?:customer|nursery|admin)(?:\/|$)/.test(route),
      ),
    );
  }
  if (!['http:', 'https:'].includes(baseUrl.protocol))
    throw new Error('Invalid audit URL protocol.');
  const browserPath = await firstExistingPath(browserCandidates());
  if (!browserPath) throw new Error('No Chromium browser found. Set BROWSER_PATH and try again.');

  const outputDirectory = path.resolve(
    process.env.RESPONSIVE_AUDIT_OUTPUT ?? 'test-results/responsive',
  );
  const screenshotDirectory = path.join(outputDirectory, 'screenshots');
  await fs.mkdir(screenshotDirectory, { recursive: true });

  const profileDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'leafy-responsive-audit-'));
  const port = await reservePort();
  const browser = spawn(
    browserPath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDirectory}`,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let browserErrorOutput = '';
  browser.stderr.on('data', (chunk) => {
    browserErrorOutput += chunk.toString();
  });

  const availableViewports = primaryViewportsOnly
    ? primaryViewports
    : [...primaryViewports, ...orientationViewports];
  const allViewports = requestedViewportNames.length
    ? availableViewports.filter((viewport) => requestedViewportNames.includes(viewport.name))
    : availableViewports;
  if (!allViewports.length) throw new Error('No requested responsive audit viewports were found.');
  const report = {
    baseUrl: baseUrl.origin,
    viewports: allViewports,
    results: [],
    untested: [],
  };
  try {
    let client;
    try {
      client = await connectClient(port);
    } catch (error) {
      const browserDetail = browserErrorOutput.trim();
      throw new Error(browserDetail ? `${error.message}: ${browserDetail}` : error.message, {
        cause: error,
      });
    }
    await Promise.all([
      client.send('Page.enable'),
      client.send('Runtime.enable'),
      client.send('Network.enable'),
    ]);
    if (!homepageOnly && !requestedRoutes.length)
      await addDiscoveredRoutes(client, baseUrl.origin, report);
    if (!homepageOnly && seedCheckout) await seedGuestCart(client, baseUrl.origin, report);

    for (const viewport of allViewports) {
      for (const route of homepageOnly ? ['/'] : routeGroups.public) {
        report.results.push(
          await auditRoute(
            client,
            baseUrl.origin,
            route,
            viewport,
            screenshotDirectory,
            takeScreenshots && route === '/',
          ),
        );
      }
    }

    for (const [role, routes] of homepageOnly ? [] : Object.entries(routeGroups)) {
      if (role === 'public') continue;
      if (!routes.length) continue;
      const credentials = roleCredentials[role];
      const dashboardPath = role === 'nursery_owner' ? '/nursery' : `/${role}`;
      if (!credentials?.email || !credentials?.password) {
        report.untested.push({
          role,
          routes,
          reason: 'Required local audit credentials are missing.',
        });
        continue;
      }

      try {
        await login(client, baseUrl.origin, credentials, dashboardPath);
      } catch {
        const feedback = await evaluate(
          client,
          `document.querySelector('.form-feedback')?.textContent.trim() || null`,
        );
        report.untested.push({
          role,
          routes,
          reason: feedback || 'The configured audit account could not sign in.',
        });
        continue;
      }

      await addRoleRoutes(client, baseUrl.origin, role, routes, report);
      for (const viewport of allViewports) {
        for (const route of routes) {
          report.results.push(
            await auditRoute(
              client,
              baseUrl.origin,
              route,
              viewport,
              screenshotDirectory,
              takeScreenshots && route === dashboardPath,
            ),
          );
        }
      }
    }

    const failures = report.results.filter(
      (result) =>
        result.documentOverflow ||
        result.overflowElements.length ||
        result.brokenImageCount ||
        result.errorMessage ||
        result.tableContainers.some((table) => !table.withinViewport || !table.scrollable) ||
        result.heroSearchLayout?.noOverlap === false ||
        result.heroSearchLayout?.verticalWithSpacing === false ||
        result.checkoutLayout?.spacingPassed === false ||
        result.checkoutLayout?.hasPaymentRadio === true ||
        result.checkoutLayout?.hasCodCard === false ||
        result.deliveryEstimateLayout?.withinViewport === false ||
        result.deliveryEstimateLayout?.contentFits === false ||
        result.deliveryEstimateLayout?.beforeProductActions === false ||
        result.productImageLayout?.usesContain === false ||
        result.productImageLayout?.fillsGalleryWidth === false ||
        result.productImageLayout?.preservesAspectRatio === false ||
        result.productImageLayout?.compactTopSpacing === false ||
        result.productImageLayout?.copyBelowGallery === false ||
        (result.shopLayout &&
          (result.shopLayout.columns !== result.shopLayout.expectedColumns ||
            !result.shopLayout.panelInitiallyClosed ||
            JSON.stringify(result.shopLayout.categories) !==
              JSON.stringify([
                'All Categories',
                'Easy Care',
                'Indoor Plants',
                'Low Light',
                'Outdoor Plants',
                'Seeds',
              ]))) ||
        result.shopFilterInteraction?.passed === false ||
        result.wishlistInteraction?.passed === false ||
        result.dashboardMenuInteraction?.passed === false ||
        result.navbarInteraction?.passed === false,
    );
    report.summary = {
      checks: report.results.length,
      failures: failures.length,
      untested: report.untested.length,
    };
    await fs.writeFile(
      path.join(outputDirectory, 'report.json'),
      `${JSON.stringify(report, null, 2)}\n`,
    );
    process.stdout.write(`${JSON.stringify(report.summary)}\n`);
    if (failures.length) process.exitCode = 1;
  } finally {
    browser.kill();
    await new Promise((resolve) => {
      const timeout = setTimeout(resolve, 2_000);
      browser.once('exit', () => {
        globalThis.clearTimeout(timeout);
        resolve();
      });
    });
    await fs.rm(profileDirectory, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 250,
    });
  }
}

main().catch((error) => {
  process.stderr.write(`Responsive audit failed: ${error.message}\n`);
  process.exitCode = 1;
});
