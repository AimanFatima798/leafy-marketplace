import { api, ApiError, clearCsrf } from './api.js';
import { errorView, escapeHtml, formError, loadingView } from './ui.js';
import { aboutPage, contactPage, homePage, plantPage, shopPage } from './pages/public.pages.js';
import {
  cartDrawerMarkup,
  loadShoppingCart,
  orderConfirmationPage,
  publicCartPage,
  publicCheckoutPage,
  publicWishlistPage,
  trackOrderPage,
  trackingResultMarkup,
} from './pages/shopping.pages.js';
import {
  forgotPasswordPage,
  loginPage,
  registerPage,
  resetPasswordPage,
} from './pages/auth.pages.js';
import {
  customerOverviewPage,
  deliveredOrdersPage,
  gardenPage,
  orderDetailPage,
  ordersPage,
  profilePage,
  remindersV2Page as remindersPage,
} from './pages/customer.pages.js';
import {
  addGuestCartItem,
  addGuestWishlistItem,
  clearGuestCart,
  clearGuestShopping,
  createGuestCheckoutAccess,
  guestCart,
  guestShoppingCounts,
  guestWishlist,
  removeGuestCartItem,
  removeGuestWishlistItem,
  setGuestCartQuantity,
} from './shopping.js';
import {
  editPlantPage,
  newPlantPage,
  nurseryOrdersPage,
  nurseryOverviewPage,
  nurseryPlantsPage,
  nurseryProfilePage,
  nurseryReportsPage,
} from './pages/nursery.pages.js';
import {
  handlePlantImageChange,
  handlePlantImageClick,
  initializePlantImageForms,
  uploadPlantImages,
} from './plant-images.js';
import {
  adminCategoriesPage,
  adminNurseriesPage,
  adminOrderDetailPage,
  adminOrdersPage,
  adminOverviewPage,
  adminPlantsPage,
  adminReportsPage,
  adminUsersPage,
} from './pages/admin.pages.js';

const main = document.querySelector('#main-content');
const accountActions = document.querySelector('#account-actions');
const mobileAccountAction = document.querySelector('#mobile-account-action');
const cartDrawer = document.querySelector('#cart-drawer');
const cartDrawerContent = document.querySelector('[data-cart-drawer-content]');
document.querySelector('#current-year').textContent = new Date().getFullYear();

const state = {
  user: null,
  identityLoaded: false,
  wishlistPlantIds: new Set(guestWishlist()),
  pendingWishlistPlantIds: new Set(),
  shoppingRevision: 0,
};
const PENDING_GUEST_CHECKOUT_KEY = 'leafy.pendingGuestCheckout.v1';
const AUTH_SYNC_KEY = 'leafy.authSync.v1';
const loginLockTimers = new WeakMap();

function pendingGuestCheckoutAccess(items) {
  const cartSignature = JSON.stringify(items);
  try {
    const pending = JSON.parse(window.sessionStorage.getItem(PENDING_GUEST_CHECKOUT_KEY));
    if (
      pending?.cartSignature === cartSignature &&
      typeof pending?.idempotencyKey === 'string' &&
      typeof pending?.trackingToken === 'string'
    )
      return pending;
  } catch {
    window.sessionStorage.removeItem(PENDING_GUEST_CHECKOUT_KEY);
  }
  const pending = { cartSignature, ...createGuestCheckoutAccess() };
  window.sessionStorage.setItem(PENDING_GUEST_CHECKOUT_KEY, JSON.stringify(pending));
  return pending;
}

function setDashboardMenu(open, { restoreFocus = false } = {}) {
  const shell = document.querySelector('.dashboard-shell');
  const isMobile = window.matchMedia('(max-width: 767.98px)').matches;
  const shouldOpen = Boolean(shell && open && isMobile);
  document.body.classList.toggle('dashboard-menu-visible', shouldOpen);
  if (!shell) return;

  const toggle = shell.querySelector('.dashboard-menu-toggle');
  const sidebar = shell.querySelector('.dashboard-sidebar');
  shell.classList.toggle('dashboard-menu-open', shouldOpen);
  toggle?.setAttribute('aria-expanded', String(shouldOpen));

  if (isMobile) sidebar?.setAttribute('aria-hidden', String(!shouldOpen));
  else sidebar?.removeAttribute('aria-hidden');

  if (shouldOpen) shell.querySelector('.dashboard-sidebar-close')?.focus();
  else if (restoreFocus) toggle?.focus();
}

function setShopFilters(open, { restoreFocus = false } = {}) {
  const control = document.querySelector('[data-shop-filter-control]');
  if (!control) return;
  const panel = control.querySelector('#shop-filter-panel');
  const toggle = control.querySelector('[data-action="toggle-shop-filters"]');
  if (!panel || !toggle) return;
  panel.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  if (open) panel.querySelector('input, select')?.focus();
  else if (restoreFocus) toggle.focus();
}

function setReminderTitleMode(select, { focus = false } = {}) {
  const form = select.form;
  const standardLabel = form?.querySelector('[data-standard-reminder-title]');
  const customLabel = form?.querySelector('[data-custom-reminder-title]');
  const standardInput = form?.elements.title;
  const customInput = form?.elements.customTitle;
  if (!standardLabel || !customLabel || !standardInput || !customInput) return;

  const isCustom = select.value === 'custom';
  standardLabel.hidden = isCustom;
  customLabel.hidden = !isCustom;
  standardInput.disabled = isCustom;
  standardInput.required = !isCustom;
  customInput.disabled = !isCustom;
  customInput.required = isCustom;
  if (isCustom && focus) customInput.focus();
}

function updateReminderScheduleSummary(form) {
  const summary = form?.querySelector('[data-reminder-schedule-summary]');
  const durationDays = Number(form?.elements.durationDays?.value);
  const startDate = form?.elements.startDate?.value;
  const reminderTime = form?.elements.reminderTime?.value;
  if (!summary) return;
  if (!Number.isInteger(durationDays) || durationDays < 1 || !startDate || !reminderTime) {
    summary.textContent = 'Choose a start date, time and duration.';
    return;
  }
  summary.textContent = `Daily from ${startDate} at ${reminderTime} PKT for ${durationDays} day${durationDays === 1 ? '' : 's'}.`;
}

function urlBase64ToBytes(value) {
  const padded = `${value}${'='.repeat((4 - (value.length % 4)) % 4)}`;
  const binary = window.atob(padded.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function currentPushSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const registration = await navigator.serviceWorker.register('/service-worker.js');
  return registration.pushManager.getSubscription();
}

function supportsPushNotifications() {
  return 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
}

async function enablePushNotifications({ requestPermission = true } = {}) {
  if (!supportsPushNotifications()) {
    throw new Error('Push notifications are not supported by this browser.');
  }
  let permission = window.Notification.permission;
  if (permission === 'default' && requestPermission) {
    permission = await window.Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new Error('Notification permission was not granted.');
  }

  const { data: configuration } = await api('/push/config');
  if (!configuration.configured) throw new Error('Web Push is not configured on the server.');
  const registration = await navigator.serviceWorker.register('/service-worker.js');
  let subscription = await registration.pushManager.getSubscription();
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToBytes(configuration.publicKey),
  });
  await api('/push/subscriptions', { method: 'POST', body: subscription.toJSON() });
  return subscription;
}

async function syncPushSettings() {
  const settings = document.querySelector('[data-push-settings]');
  if (!settings) return;
  const enable = settings.querySelector('[data-action="enable-push"]');
  const disable = settings.querySelector('[data-action="disable-push"]');
  let test = settings.querySelector('[data-action="test-push"]');
  if (!test) {
    test = document.createElement('button');
    test.type = 'button';
    test.className = 'btn btn-outline-dark';
    test.dataset.action = 'test-push';
    test.textContent = 'Send test notification';
    disable.before(test);
  }
  const feedbackElement = settings.querySelector('[data-push-feedback]');
  if (!supportsPushNotifications()) {
    enable.disabled = true;
    feedbackElement.textContent = 'Push notifications are not supported by this browser.';
    return;
  }
  const subscription = await currentPushSubscription();
  enable.hidden = Boolean(subscription);
  disable.hidden = !subscription;
  test.hidden = !subscription;
  feedbackElement.textContent = subscription
    ? 'Notifications are enabled on this device.'
    : window.Notification.permission === 'denied'
      ? 'Notifications are blocked in your browser settings.'
      : 'Notifications are not enabled on this device.';
}

const routes = [
  [/^\/$/, () => homePage()],
  [/^\/shop$/, (url) => shopPage(url)],
  [/^\/plants\/([a-z0-9-]+)$/, (_url, match) => plantPage(match[1])],
  [/^\/wishlist$/, () => publicWishlistPage(state.user)],
  [/^\/cart$/, () => publicCartPage(state.user)],
  [/^\/checkout$/, () => publicCheckoutPage(state.user)],
  [/^\/order-confirmation$/, () => orderConfirmationPage()],
  [/^\/track-order$/, () => trackOrderPage()],
  [/^\/about$/, () => aboutPage()],
  [/^\/contact$/, () => contactPage()],
  [/^\/login$/, (url) => loginPage(url)],
  [/^\/register$/, (url) => registerPage(url)],
  [/^\/forgot-password$/, () => forgotPasswordPage()],
  [/^\/reset-password$/, (url) => resetPasswordPage(url)],
  [/^\/customer$/, () => customerOverviewPage()],
  [/^\/customer\/orders$/, () => ordersPage()],
  [/^\/customer\/orders\/delivered$/, () => deliveredOrdersPage()],
  [/^\/customer\/orders\/([1-9][0-9]*)$/, (_url, match) => orderDetailPage(match[1])],
  [/^\/customer\/garden$/, () => gardenPage()],
  [/^\/customer\/reminders$/, () => remindersPage()],
  [/^\/customer\/profile$/, () => profilePage()],
  [/^\/nursery$/, () => nurseryOverviewPage()],
  [/^\/nursery\/profile$/, () => nurseryProfilePage()],
  [/^\/nursery\/plants$/, (url) => nurseryPlantsPage(url)],
  [/^\/nursery\/plants\/new$/, (url) => newPlantPage(url)],
  [/^\/nursery\/plants\/([1-9][0-9]*)\/edit$/, (_url, match) => editPlantPage(match[1])],
  [/^\/nursery\/orders$/, (url) => nurseryOrdersPage(url)],
  [/^\/nursery\/reports$/, (url) => nurseryReportsPage(url)],
  [/^\/admin$/, () => adminOverviewPage()],
  [/^\/admin\/nurseries$/, (url) => adminNurseriesPage(url)],
  [/^\/admin\/categories$/, () => adminCategoriesPage()],
  [/^\/admin\/plants$/, (url) => adminPlantsPage(url)],
  [/^\/admin\/orders$/, (url) => adminOrdersPage(url)],
  [/^\/admin\/orders\/(all|delivered|cancelled)$/, (url) => adminOrdersPage(url)],
  [/^\/admin\/orders\/([1-9][0-9]*)$/, (_url, match) => adminOrderDetailPage(match[1])],
  [/^\/admin\/users$/, (url) => adminUsersPage(url)],
  [/^\/admin\/reports$/, () => adminReportsPage()],
];

function dashboardFor(user = state.user) {
  return user?.role === 'admin'
    ? '/admin'
    : user?.role === 'nursery_owner'
      ? '/nursery'
      : '/customer';
}

function updateNavigation() {
  const accountIcon = `<svg class="nav-svg-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z" /></svg>`;
  if (state.user) {
    const dashboard = dashboardFor();
    accountActions.innerHTML = `<a class="nav-icon-button" href="${dashboard}" data-link aria-label="Open account dashboard" data-tooltip="Account dashboard" title="Account dashboard">${accountIcon}<span class="nav-action-label">${escapeHtml(state.user.name)}</span></a><button class="nav-signout" type="button" data-action="logout">Sign out</button>`;
    mobileAccountAction.innerHTML = `<a class="mobile-nav-action" href="${dashboard}" data-link aria-label="Open account dashboard">${accountIcon}</a>`;
  } else {
    accountActions.innerHTML = `<a class="nav-icon-button" href="/login" data-link aria-label="Login" data-tooltip="Login" title="Login">${accountIcon}</a>`;
    mobileAccountAction.innerHTML = `<a class="mobile-nav-action" href="/login" data-link aria-label="Login">${accountIcon}</a>`;
  }
}

function usesAccountShopping() {
  return state.user?.role === 'customer';
}

function resetShoppingUi(user) {
  state.shoppingRevision += 1;
  state.user = user;
  state.pendingWishlistPlantIds.clear();
  state.wishlistPlantIds = new Set(user?.role === 'customer' ? [] : guestWishlist());
  setCartDrawer(false);
  if (cartDrawerContent) cartDrawerContent.innerHTML = '';
  setCount('[data-cart-count]', 0);
  syncWishlistButtons();
  updateNavigation();
  return state.shoppingRevision;
}

function announceAuthenticationChange() {
  try {
    window.localStorage.setItem(
      AUTH_SYNC_KEY,
      JSON.stringify({ id: window.crypto.randomUUID(), changedAt: Date.now() }),
    );
  } catch {
    // The current tab is already synchronized when storage is unavailable.
  }
}

async function mergeGuestShopping(snapshot) {
  if (!usesAccountShopping() || (!snapshot.cartItems.length && !snapshot.wishlistPlantIds.length))
    return;
  await api('/shopping/merge', {
    method: 'POST',
    body: snapshot,
  });
  clearGuestShopping();
}

function setCount(selector, count) {
  document.querySelectorAll(selector).forEach((badge) => {
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.hidden = count < 1;
  });
}

function syncWishlistButtons({ animatePlantId } = {}) {
  document.querySelectorAll('[data-action="wishlist"][data-plant-id]').forEach((button) => {
    const plantId = String(button.dataset.plantId);
    const saved = state.wishlistPlantIds.has(plantId);
    const pending = state.pendingWishlistPlantIds.has(plantId);
    const plantName = button.dataset.plantName || 'this plant';
    button.classList.toggle('is-wishlisted', saved);
    button.classList.toggle('wishlist-pop', plantId === String(animatePlantId ?? ''));
    button.setAttribute('aria-pressed', String(saved));
    button.setAttribute(
      'aria-label',
      `${saved ? 'Remove' : 'Save'} ${plantName} ${saved ? 'from' : 'to'} wishlist`,
    );
    button.disabled = pending;
    const label = button.querySelector('[data-wishlist-label]');
    if (label) label.textContent = saved ? 'Remove from wishlist' : 'Save to wishlist';
    if (plantId === String(animatePlantId ?? '')) {
      window.setTimeout(() => button.classList.remove('wishlist-pop'), 300);
    }
  });
  setCount('[data-wishlist-count]', state.wishlistPlantIds.size);
}

function replaceWishlistState(plantIds) {
  state.wishlistPlantIds = new Set(plantIds.map(String));
  syncWishlistButtons();
}

async function updateShoppingBadges(revision = state.shoppingRevision) {
  const expectedUserId = String(state.user?.id ?? 'guest');
  try {
    if (usesAccountShopping()) {
      const [cartResponse, wishlistResponse] = await Promise.all([api('/cart'), api('/wishlist')]);
      if (
        revision !== state.shoppingRevision ||
        expectedUserId !== String(state.user?.id ?? 'guest')
      )
        return;
      setCount(
        '[data-cart-count]',
        cartResponse.data.items.reduce((total, item) => total + item.quantity, 0),
      );
      replaceWishlistState(wishlistResponse.data.map((item) => item.plant_id));
    } else {
      if (revision !== state.shoppingRevision || expectedUserId !== 'guest') return;
      const counts = guestShoppingCounts();
      setCount('[data-cart-count]', counts.cart);
      replaceWishlistState(guestWishlist());
    }
  } catch {
    if (revision !== state.shoppingRevision) return;
    setCount('[data-cart-count]', 0);
    syncWishlistButtons();
  }
}

async function refreshCartDrawer() {
  if (!cartDrawerContent) return;
  if (!state.identityLoaded) await identityPromise;
  const revision = state.shoppingRevision;
  const expectedUserId = String(state.user?.id ?? 'guest');
  cartDrawerContent.innerHTML = loadingView('Checking your cart…');
  try {
    const cart = await loadShoppingCart(state.user);
    if (revision !== state.shoppingRevision || expectedUserId !== String(state.user?.id ?? 'guest'))
      return;
    cartDrawerContent.innerHTML = cartDrawerMarkup(cart, state.user);
  } catch (error) {
    if (revision !== state.shoppingRevision) return;
    cartDrawerContent.innerHTML = errorView(error);
  }
}

function setCartDrawer(open) {
  const shouldOpen = Boolean(open);
  cartDrawer?.classList.toggle('open', shouldOpen);
  cartDrawer?.setAttribute('aria-hidden', String(!shouldOpen));
  document.body.classList.toggle('cart-drawer-open', shouldOpen);
  document.querySelectorAll('[data-action="open-cart-drawer"]').forEach((button) => {
    button.setAttribute('aria-expanded', String(shouldOpen));
  });
  if (shouldOpen) {
    void refreshCartDrawer();
    cartDrawer?.querySelector('[data-action="close-cart-drawer"]')?.focus();
  }
}

async function loadIdentity() {
  let user = null;
  try {
    user = (await api('/auth/me')).data.user;
  } catch (error) {
    if (error.status !== 401) throw error;
  } finally {
    state.identityLoaded = true;
    const revision = resetShoppingUi(user);
    await updateShoppingBadges(revision);
  }
}

function guard(pathname) {
  const section = pathname.split('/')[1];
  const requiredRole = { customer: 'customer', nursery: 'nursery_owner', admin: 'admin' }[section];
  if (!requiredRole) return null;
  if (!state.user) return `/login?next=${encodeURIComponent(pathname)}`;
  if (state.user.role !== requiredRole) return dashboardFor();
  return null;
}

async function render() {
  const url = new URL(window.location.href);
  const requiresIdentity = /^(\/customer|\/nursery|\/admin|\/wishlist$|\/cart$|\/checkout$)/.test(
    url.pathname,
  );
  if (requiresIdentity && !state.identityLoaded) {
    await identityPromise;
    return render();
  }
  const redirect = guard(url.pathname);
  if (redirect) return navigate(redirect, true);
  const route = routes.find(([pattern]) => pattern.test(url.pathname));
  document.body.classList.toggle(
    'dashboard-view',
    /^(\/customer|\/nursery|\/admin)/.test(url.pathname),
  );
  main.innerHTML = loadingView('Growing this page…');
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (!route) {
    document.title = 'Page not found · Leafy';
    main.innerHTML = `<section class="container section"><div class="empty-state"><h1>Page not found</h1><p>The page may have moved or never existed.</p><a class="btn btn-primary" href="/" data-link>Return home</a></div></section>`;
    return;
  }
  try {
    const match = url.pathname.match(route[0]);
    const page = await route[1](url, match);
    document.title = `${page.title} · Leafy`;
    main.innerHTML = page.html;
    syncWishlistButtons();
    initializePlantImageForms(main);
    setDashboardMenu(false);
    setCurrentNavigation(url.pathname);
    main.focus({ preventScroll: true });
    page.afterRender?.();
    void syncPushSettings();
  } catch (error) {
    if (error.status === 401) {
      resetShoppingUi(null);
      return navigate(`/login?next=${encodeURIComponent(url.pathname)}`, true);
    }
    main.innerHTML = `<section class="container section">${errorView(error)}</section>`;
  }
}

function setCurrentNavigation(pathname) {
  document.querySelectorAll('.site-header .nav-link').forEach((link) => {
    if (
      new URL(link.href).pathname === pathname ||
      (pathname.startsWith('/plants/') && link.pathname === '/shop')
    ) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
}

function closeSiteNavigation() {
  const navigation = document.querySelector('#main-navigation');
  const toggle = document.querySelector('.navbar-toggler');
  if (!navigation?.classList.contains('show')) return;

  const collapse = globalThis.bootstrap?.Collapse.getInstance(navigation);
  if (collapse) collapse.hide();
  else navigation.classList.remove('show');
  toggle?.classList.add('collapsed');
  toggle?.setAttribute('aria-expanded', 'false');
}

function closeActiveModals() {
  document.querySelectorAll('.modal.show').forEach((element) => {
    globalThis.bootstrap?.Modal.getInstance(element)?.hide();
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => backdrop.remove());
  document.body.classList.remove('modal-open');
  document.body.style.removeProperty('overflow');
  document.body.style.removeProperty('padding-right');
}

export function navigate(href, replace = false) {
  const url = new URL(href, window.location.origin);
  if (url.origin !== window.location.origin) return;
  setDashboardMenu(false);
  setCartDrawer(false);
  closeActiveModals();
  closeSiteNavigation();
  window.history[replace ? 'replaceState' : 'pushState']({}, '', `${url.pathname}${url.search}`);
  render();
}

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function feedback(form, message, type = 'error') {
  const region = form.querySelector('.form-feedback');
  if (!region) return;
  region.textContent = message;
  region.className = `form-feedback ${type}`;
}

function loginCountdown(seconds) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

function startLoginLockout(form, retryAfterSeconds) {
  const existingTimer = loginLockTimers.get(form);
  if (existingTimer) window.clearInterval(existingTimer);
  const submit = form.querySelector('button[type="submit"]');
  if (!submit) return;
  submit.dataset.defaultLabel ||= submit.textContent;
  const lockedUntil = Date.now() + Math.max(1, retryAfterSeconds) * 1000;
  form.dataset.loginLockedUntil = String(lockedUntil);

  const update = () => {
    if (!form.isConnected) {
      window.clearInterval(loginLockTimers.get(form));
      loginLockTimers.delete(form);
      return;
    }
    const remaining = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
    if (remaining === 0) {
      window.clearInterval(loginLockTimers.get(form));
      loginLockTimers.delete(form);
      delete form.dataset.loginLockedUntil;
      submit.disabled = false;
      submit.textContent = submit.dataset.defaultLabel;
      feedback(form, 'You can try signing in again.', 'success');
      return;
    }
    submit.disabled = true;
    submit.textContent = `Try again in ${loginCountdown(remaining)}`;
    feedback(
      form,
      `Too many incorrect password attempts. Try again in ${loginCountdown(remaining)}.`,
    );
  };

  update();
  loginLockTimers.set(form, window.setInterval(update, 1000));
}

function setSubmitting(form, submitting) {
  const loginLocked = Number(form.dataset.loginLockedUntil || 0) > Date.now();
  form.querySelectorAll('button[type="submit"], button:not([type])').forEach((button) => {
    button.disabled = submitting || loginLocked;
  });
  if (['fulfilment', 'plant-lifecycle'].includes(form.dataset.form)) {
    const select = form.querySelector('select[name="status"]');
    if (select) select.disabled = submitting;
    form.toggleAttribute('aria-busy', submitting);
  }
}

function syncProductQuantity(input, requestedValue = input?.value) {
  if (!input) return 1;
  const maximum = Number(input.max || input.dataset.max) || 100;
  const parsedValue = Number(requestedValue);
  const quantity = Math.min(maximum, Math.max(1, Number.isInteger(parsedValue) ? parsedValue : 1));
  input.value = String(quantity);
  return quantity;
}

async function handleForm(event) {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  if (!form.reportValidity()) return;
  const values = formValues(form);
  setSubmitting(form, true);
  feedback(form, '');
  try {
    switch (form.dataset.form) {
      case 'login': {
        const shouldMergeGuestShopping = !state.user;
        const guestSnapshot = {
          cartItems: shouldMergeGuestShopping ? guestCart() : [],
          wishlistPlantIds: shouldMergeGuestShopping ? guestWishlist() : [],
        };
        const { data } = await api('/auth/login', {
          method: 'POST',
          body: { email: values.email, password: values.password },
        });
        const revision = resetShoppingUi(data.user);
        if (usesAccountShopping() && shouldMergeGuestShopping) {
          try {
            await mergeGuestShopping(guestSnapshot);
          } catch {
            toast('Signed in. Your guest items could not be merged, so they remain saved locally.');
          }
        }
        await updateShoppingBadges(revision);
        announceAuthenticationChange();
        toast('Welcome back to Leafy.');
        const next = values.next?.startsWith('/') ? values.next : dashboardFor();
        return navigate(next, true);
      }
      case 'register': {
        const body = {
          name: values.name,
          email: values.email,
          password: values.password,
          role: values.role,
        };
        if (values.role === 'nursery_owner') {
          body.nursery = {
            name: values.nurseryName,
            description: values.description,
            contactPhone: values.contactPhone,
            serviceArea: values.serviceArea,
          };
        }
        await api('/auth/register', { method: 'POST', body });
        toast(
          values.role === 'nursery_owner'
            ? 'Application submitted. Sign in to track review.'
            : 'Account created. You can sign in now.',
        );
        return navigate('/login', true);
      }
      case 'forgot-password':
        await api('/auth/forgot-password', { method: 'POST', body: { email: values.email } });
        feedback(form, 'If an eligible account exists, a reset link has been sent.', 'success');
        break;
      case 'reset-password':
        await api('/auth/reset-password', {
          method: 'POST',
          body: { token: values.token, password: values.password },
        });
        toast('Password updated. Please sign in.');
        return navigate('/login', true);
      case 'contact':
        await api('/contact', { method: 'POST', body: values });
        form.reset();
        feedback(form, 'Thanks. We received your message.', 'success');
        break;
      case 'cart-quantity':
        await api(`/cart/items/${form.dataset.itemId}`, {
          method: 'PATCH',
          body: { quantity: Number(values.quantity) },
        });
        toast('Cart updated.');
        return render();
      case 'public-checkout': {
        const delivery = {
          name: values.name,
          phone: values.phone,
          email: values.email,
          address: {
            line1: values.line1,
            ...(values.line2 ? { line2: values.line2 } : {}),
            city: values.city,
            region: values.region,
            postalCode: values.postalCode,
          },
        };
        let response;
        let trackingToken;
        if (usesAccountShopping()) {
          response = await api('/orders', { method: 'POST', body: delivery });
        } else {
          const items = guestCart();
          const access = pendingGuestCheckoutAccess(items);
          trackingToken = access.trackingToken;
          response = await api('/guest/orders', {
            method: 'POST',
            body: {
              delivery,
              items,
              idempotencyKey: access.idempotencyKey,
              trackingToken: access.trackingToken,
            },
          });
          clearGuestCart();
          window.sessionStorage.removeItem(PENDING_GUEST_CHECKOUT_KEY);
        }
        const confirmation = { ...response.data, ...(trackingToken ? { trackingToken } : {}) };
        window.sessionStorage.setItem('leafy.orderConfirmation', JSON.stringify(confirmation));
        await updateShoppingBadges();
        toast(`Order ${response.data.orderNumber} placed.`);
        return navigate('/order-confirmation', true);
      }
      case 'track-order': {
        const { data } = await api('/guest/orders/track', {
          method: 'POST',
          body: { orderNumber: values.orderNumber, trackingToken: values.trackingToken },
        });
        const result = document.querySelector('[data-tracking-result]');
        if (result) result.innerHTML = trackingResultMarkup(data);
        feedback(form, 'Order found securely.', 'success');
        break;
      }
      case 'claim-order': {
        const { data } = await api('/orders/claim', {
          method: 'POST',
          body: { orderNumber: values.orderNumber, trackingToken: values.trackingToken },
        });
        toast('Guest order linked to your account.');
        return navigate(`/customer/orders/${data.id}`);
      }
      case 'garden':
        await api('/garden', {
          method: 'POST',
          body: {
            nickname: values.nickname,
            ...(values.sourceOrderItemId ? { sourceOrderItemId: values.sourceOrderItemId } : {}),
            ...(values.acquiredAt ? { acquiredAt: values.acquiredAt } : {}),
            ...(values.notes ? { notes: values.notes } : {}),
          },
        });
        toast('Plant added to your garden.');
        return render();
      case 'reminder': {
        const isNewReminder = !values.reminderId;
        const isFirstReminder = isNewReminder && form.dataset.firstReminder === 'true';
        let permission = supportsPushNotifications()
          ? window.Notification.permission
          : 'unsupported';
        if (isFirstReminder && permission === 'default') {
          try {
            permission = await window.Notification.requestPermission();
          } catch {
            permission = 'default';
          }
        }
        await api(values.reminderId ? `/reminders/${values.reminderId}` : '/reminders', {
          method: values.reminderId ? 'PATCH' : 'POST',
          body: {
            ...(values.reminderId ? {} : { gardenPlantId: values.gardenPlantId }),
            type: values.type,
            title: values.type === 'custom' ? values.customTitle : values.title,
            durationDays: Number(values.durationDays),
            startDate: values.startDate,
            reminderTime: values.reminderTime,
          },
        });
        if (isFirstReminder && permission === 'granted') {
          try {
            await enablePushNotifications({ requestPermission: false });
          } catch {
            toast(
              'Reminder created, but background notifications could not be enabled. Check Profile settings.',
              'error',
            );
            return render();
          }
        }
        if (isFirstReminder && permission === 'denied') {
          toast('Reminder created. Notifications can be enabled later from Profile.', 'error');
          return render();
        }
        toast(values.reminderId ? 'Reminder updated.' : 'Reminder created.');
        return render();
      }
      case 'profile': {
        const hasAddress = values.line1 || values.city || values.region || values.postalCode;
        const body = {
          name: values.name,
          phone: values.phone || null,
          ...(hasAddress
            ? {
                address: {
                  line1: values.line1,
                  city: values.city,
                  region: values.region,
                  postalCode: values.postalCode,
                },
              }
            : {}),
        };
        const { data } = await api('/profile', { method: 'PATCH', body });
        state.user.name = data.name;
        updateNavigation();
        feedback(form, 'Profile saved.', 'success');
        break;
      }
      case 'password':
        await api('/profile/password', {
          method: 'PATCH',
          body: { currentPassword: values.currentPassword, newPassword: values.newPassword },
        });
        form.reset();
        feedback(form, 'Password updated. Other sessions were signed out.', 'success');
        break;
      case 'plant': {
        const images = await uploadPlantImages(form);
        const plantId = form.dataset.plantId;
        await api(plantId ? `/nursery/plants/${plantId}` : '/nursery/plants', {
          method: plantId ? 'PATCH' : 'POST',
          body: {
            categoryId: values.categoryId,
            name: values.name,
            price: Number(values.price),
            currency: 'PKR',
            stockQuantity: Number(values.stockQuantity),
            lowStockThreshold: Number(values.lowStockThreshold),
            deliveryMinDays: Number(values.deliveryMinDays),
            deliveryMaxDays: Number(values.deliveryMaxDays),
            description: values.description,
            plantType: values.plantType,
            lightLevel: values.lightLevel,
            soilInfo: values.soilInfo,
            careInfo: values.careInfo,
            ...(values.status ? { status: values.status } : {}),
            images,
          },
        });
        toast(plantId ? 'Plant listing updated.' : 'Plant listing saved.');
        return navigate('/nursery/plants', true);
      }
      case 'plant-lifecycle':
        await api(`/nursery/plants/${form.dataset.plantId}`, {
          method: 'PATCH',
          body: { status: values.status },
        });
        toast('Plant status updated.');
        return render();
      case 'nursery-profile':
        await api('/nursery/profile', {
          method: 'PATCH',
          body: {
            name: values.name,
            description: values.description,
            contactPhone: values.contactPhone,
            serviceArea: values.serviceArea,
          },
        });
        feedback(form, 'Nursery profile saved.', 'success');
        break;
      case 'fulfilment':
        await api(`/nursery/order-items/${form.dataset.itemId}`, {
          method: 'PATCH',
          body: { status: values.status },
        });
        toast('Order item updated.');
        return render();
      case 'nursery-review': {
        const decision = event.submitter?.value;
        await api(`/admin/nurseries/${form.dataset.nurseryId}`, {
          method: 'PATCH',
          body: { decision, ...(values.reason ? { reason: values.reason } : {}) },
        });
        toast(`Nursery ${decision}.`);
        return render();
      }
      case 'category':
        await api('/admin/categories', {
          method: 'POST',
          body: {
            name: values.name,
            ...(values.description ? { description: values.description } : {}),
          },
        });
        toast('Category created.');
        return render();
      default:
        break;
    }
  } catch (error) {
    if (['fulfilment', 'plant-lifecycle'].includes(form.dataset.form)) {
      const select = form.querySelector('select[name="status"]');
      if (select?.dataset.currentStatus) select.value = select.dataset.currentStatus;
    }
    if (form.dataset.form === 'login' && error.code === 'LOGIN_LOCKED') {
      startLoginLockout(form, Number(error.details?.retryAfterSeconds) || 60);
    } else {
      feedback(form, formError(error));
    }
  } finally {
    setSubmitting(form, false);
  }
}

async function handleAction(event) {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  try {
    if (!state.identityLoaded && ['cart', 'wishlist', 'open-cart-drawer'].includes(action)) {
      await identityPromise;
    }
    if (action === 'toggle-dashboard-menu') {
      const isOpen = document
        .querySelector('.dashboard-shell')
        ?.classList.contains('dashboard-menu-open');
      setDashboardMenu(!isOpen, { restoreFocus: isOpen });
      return;
    }
    if (action === 'toggle-shop-filters') {
      const isOpen = button.getAttribute('aria-expanded') === 'true';
      setShopFilters(!isOpen, { restoreFocus: isOpen });
      return;
    }
    if (action === 'close-dashboard-menu') {
      setDashboardMenu(false, { restoreFocus: true });
      return;
    }
    if (action === 'logout') {
      await api('/auth/logout', { method: 'POST' });
      clearCsrf();
      const revision = resetShoppingUi(null);
      clearGuestShopping();
      window.sessionStorage.removeItem(PENDING_GUEST_CHECKOUT_KEY);
      await updateShoppingBadges(revision);
      announceAuthenticationChange();
      toast('You have been signed out.');
      return navigate('/', true);
    }
    if (action === 'toggle-panel') {
      document.querySelector(`#${CSS.escape(button.dataset.target)}`)?.classList.toggle('open');
      return;
    }
    if (action === 'new-reminder') {
      const form = document.querySelector('#reminder-form');
      form?.reset();
      if (form) {
        form.elements.reminderId.value = '';
        form.classList.add('open');
        form.querySelector('[data-action="cancel-reminder-edit"]')?.setAttribute('hidden', '');
        setReminderTitleMode(form.elements.type);
        updateReminderScheduleSummary(form);
        form.elements.gardenPlantId.focus();
      }
      return;
    }
    if (action === 'open-cart-drawer') {
      setCartDrawer(true);
      return;
    }
    if (action === 'close-cart-drawer') {
      setCartDrawer(false);
      return;
    }
    if (action === 'cart') {
      const quantityInput = button.dataset.quantityInput
        ? document.getElementById(button.dataset.quantityInput)
        : null;
      const quantity = syncProductQuantity(quantityInput);
      if (usesAccountShopping()) {
        await api('/cart/items', {
          method: 'POST',
          body: { plantId: button.dataset.plantId, quantity },
        });
      } else addGuestCartItem(button.dataset.plantId, quantity);
      await updateShoppingBadges();
      if (cartDrawer?.classList.contains('open')) await refreshCartDrawer();
      toast(`${quantity} ${quantity === 1 ? 'plant' : 'plants'} added to your cart.`);
      return;
    }
    if (action === 'wishlist') {
      const plantId = String(button.dataset.plantId);
      if (state.pendingWishlistPlantIds.has(plantId)) return;
      const wasSaved = state.wishlistPlantIds.has(plantId);
      state.pendingWishlistPlantIds.add(plantId);
      if (wasSaved) state.wishlistPlantIds.delete(plantId);
      else state.wishlistPlantIds.add(plantId);
      syncWishlistButtons({ animatePlantId: plantId });
      try {
        if (usesAccountShopping()) {
          await api(wasSaved ? `/wishlist/${plantId}` : '/wishlist', {
            method: wasSaved ? 'DELETE' : 'POST',
            ...(wasSaved ? {} : { body: { plantId } }),
          });
        } else if (wasSaved) removeGuestWishlistItem(plantId);
        else addGuestWishlistItem(plantId);
        toast(wasSaved ? 'Removed from your wishlist.' : 'Saved to your wishlist.');
        if (wasSaved && location.pathname === '/wishlist') return render();
      } catch (error) {
        if (wasSaved) state.wishlistPlantIds.add(plantId);
        else state.wishlistPlantIds.delete(plantId);
        syncWishlistButtons();
        throw error;
      } finally {
        state.pendingWishlistPlantIds.delete(plantId);
        syncWishlistButtons();
      }
      return;
    }
    if (action === 'remove-cart') {
      if (usesAccountShopping())
        await api(`/cart/items/${button.dataset.itemId}`, { method: 'DELETE' });
      else removeGuestCartItem(button.dataset.plantId);
      await updateShoppingBadges();
      toast('Item removed.');
      if (cartDrawer?.classList.contains('open')) await refreshCartDrawer();
      if (location.pathname === '/cart') return render();
      return;
    }
    if (['cart-increase', 'cart-decrease'].includes(action)) {
      const currentQuantity = Number(button.parentElement?.querySelector('span')?.textContent);
      const nextQuantity = currentQuantity + (action === 'cart-increase' ? 1 : -1);
      if (nextQuantity < 1) {
        if (usesAccountShopping())
          await api(`/cart/items/${button.dataset.itemId}`, { method: 'DELETE' });
        else removeGuestCartItem(button.dataset.plantId);
      } else if (usesAccountShopping()) {
        await api(`/cart/items/${button.dataset.itemId}`, {
          method: 'PATCH',
          body: { quantity: nextQuantity },
        });
      } else setGuestCartQuantity(button.dataset.plantId, nextQuantity);
      await updateShoppingBadges();
      if (cartDrawer?.classList.contains('open')) await refreshCartDrawer();
      if (location.pathname === '/cart') return render();
      return;
    }
    if (action === 'remove-wishlist') {
      if (usesAccountShopping())
        await api(`/wishlist/${button.dataset.plantId}`, { method: 'DELETE' });
      else removeGuestWishlistItem(button.dataset.plantId);
      await updateShoppingBadges();
      toast('Removed from your wishlist.');
      if (location.pathname === '/wishlist') return render();
      return;
    }
    if (action === 'cancel-order') {
      if (!window.confirm('Cancel this order and return all items to stock?')) return;
      await api(`/orders/${button.dataset.orderId}/cancel`, { method: 'POST' });
      toast('Order cancelled.');
      return render();
    }
    if (action === 'complete-reminder') {
      await api(`/reminders/${button.dataset.reminderId}/complete`, {
        method: 'POST',
        body: { expectedDueAt: button.dataset.due },
      });
      toast('Reminder completed and moved forward.');
      return render();
    }
    if (action === 'edit-reminder') {
      const form = document.querySelector('#reminder-form');
      if (!form) return;
      form.elements.reminderId.value = button.dataset.reminderId;
      form.elements.gardenPlantId.value = button.dataset.gardenPlantId;
      form.elements.type.value = button.dataset.reminderType;
      form.elements.startDate.value = button.dataset.startDate;
      form.elements.reminderTime.value = button.dataset.reminderTime;
      form.elements.durationDays.value = button.dataset.durationDays;
      setReminderTitleMode(form.elements.type);
      const titleInput =
        button.dataset.reminderType === 'custom' ? form.elements.customTitle : form.elements.title;
      titleInput.value = button.dataset.reminderTitle;
      form.classList.add('open');
      form.querySelector('[data-action="cancel-reminder-edit"]')?.removeAttribute('hidden');
      updateReminderScheduleSummary(form);
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (action === 'cancel-reminder-edit') {
      const form = button.form;
      form.reset();
      form.elements.reminderId.value = '';
      form.classList.remove('open');
      button.setAttribute('hidden', '');
      return;
    }
    if (action === 'cancel-reminder') {
      if (!window.confirm('Cancel this reminder? Its history will be preserved.')) return;
      await api(`/reminders/${button.dataset.reminderId}`, { method: 'DELETE' });
      toast('Reminder cancelled.');
      return render();
    }
    if (action === 'toggle-reminder') {
      await api(`/reminders/${button.dataset.reminderId}`, {
        method: 'PATCH',
        body: { isActive: button.dataset.active !== 'true' },
      });
      return render();
    }
    if (action === 'enable-push') {
      await enablePushNotifications();
      await syncPushSettings();
      toast('Background reminders enabled on this device.');
      return;
    }
    if (action === 'disable-push') {
      const subscription = await currentPushSubscription();
      if (subscription) {
        await api('/push/subscriptions', {
          method: 'DELETE',
          body: { endpoint: subscription.endpoint },
        });
        await subscription.unsubscribe();
      }
      await syncPushSettings();
      toast('Background reminders disabled on this device.');
      return;
    }
    if (action === 'test-push') {
      button.disabled = true;
      try {
        const subscription = await currentPushSubscription();
        if (!subscription) throw new Error('Enable notifications on this device first.');
        const { data } = await api('/push/test', {
          method: 'POST',
          body: { endpoint: subscription.endpoint },
        });
        if (!data.sent) {
          throw new Error('No active notification subscription was available for this device.');
        }
        toast('Test notification sent. Check this device.');
      } finally {
        button.disabled = false;
      }
      return;
    }
    if (action === 'category-status') {
      await api(`/admin/categories/${button.dataset.categoryId}`, {
        method: 'PATCH',
        body: { isActive: button.dataset.active !== 'true' },
      });
      return render();
    }
    if (action === 'user-status') {
      await api(`/admin/users/${button.dataset.userId}`, {
        method: 'PATCH',
        body: { status: button.dataset.status === 'active' ? 'suspended' : 'active' },
      });
      return render();
    }
    if (action === 'plant-status') {
      await api(`/admin/plants/${button.dataset.plantId}`, {
        method: 'PATCH',
        body: { status: button.dataset.status === 'suspended' ? 'active' : 'suspended' },
      });
      return render();
    }
  } catch (error) {
    toast(error.message, 'error');
  }
}

function toast(message, type = 'success') {
  const region = document.querySelector('#toast-region');
  const element = document.createElement('div');
  element.className = `app-toast ${type}`;
  element.textContent = message;
  region.append(element);
  setTimeout(() => element.remove(), 4500);
}

document.addEventListener('click', (event) => {
  if (handlePlantImageClick(event)) return;
  if (!event.target.closest('[data-shop-filter-control]')) setShopFilters(false);
  const link = event.target.closest('a[data-link]');
  if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && link.target !== '_blank') {
    event.preventDefault();
    navigate(link.href);
    return;
  }
  handleAction(event);
});

document.addEventListener('submit', (event) => {
  const navigationForm = event.target.closest('form[data-navigation-form]');
  if (navigationForm) {
    event.preventDefault();
    const url = new URL(navigationForm.action, window.location.origin);
    const params = navigationForm.dataset.preserveQuery
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
    for (const [key, value] of new FormData(navigationForm)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    navigate(`${url.pathname}?${params}`);
    return;
  }
  handleForm(event);
});

document.addEventListener('change', (event) => {
  if (handlePlantImageChange(event)) return;
  if (event.target.matches('[data-reminder-type]')) {
    setReminderTitleMode(event.target, { focus: true });
    return;
  }
  if (event.target.matches('[data-garden-purchase]')) {
    const select = event.target;
    const option = select.selectedOptions[0];
    const nameInput = select.form?.elements.nickname;
    const acquiredAtInput = select.form?.elements.acquiredAt;
    const previousAutofill = nameInput?.dataset.autofilledName ?? '';
    if (nameInput && option?.dataset.plantName) {
      if (!nameInput.value.trim() || nameInput.value === previousAutofill) {
        nameInput.value = option.dataset.plantName;
        nameInput.dataset.autofilledName = option.dataset.plantName;
      }
      if (acquiredAtInput && !acquiredAtInput.value && option.dataset.deliveredDate) {
        acquiredAtInput.value = option.dataset.deliveredDate;
      }
    }
    return;
  }
  if (event.target.matches('.product-quantity-input')) {
    syncProductQuantity(event.target);
    return;
  }
  const autoStatusSelect = event.target.closest('form[data-auto-status] select[name="status"]');
  if (autoStatusSelect) {
    if (autoStatusSelect.value !== autoStatusSelect.dataset.currentStatus) {
      autoStatusSelect.form.requestSubmit();
    }
    return;
  }
  const form = event.target.closest('form[data-navigation-form]');
  if (form && form.dataset.shopFilterForm === undefined && event.target.matches('select')) {
    form.requestSubmit();
  }
});

document.addEventListener('input', (event) => {
  if (
    event.target.matches('[data-reminder-duration], [data-reminder-start], [data-reminder-time]')
  ) {
    updateReminderScheduleSummary(event.target.form);
  }
});

document.addEventListener('leafy:shopping-change', () => {
  void updateShoppingBadges();
  if (cartDrawer?.classList.contains('open')) void refreshCartDrawer();
});
document.addEventListener('leafy:content-updated', () => {
  syncWishlistButtons();
  void syncPushSettings();
});

window.addEventListener('popstate', render);
window.addEventListener('resize', () => setDashboardMenu(false));
window.addEventListener('storage', (event) => {
  if (event.key === AUTH_SYNC_KEY) {
    void loadIdentity()
      .then(() => render())
      .catch((error) => {
        main.innerHTML = `<section class="container section">${errorView(error)}</section>`;
      });
    return;
  }
  if (event.key?.startsWith('leafy.guest') && !usesAccountShopping()) {
    state.wishlistPlantIds = new Set(guestWishlist());
    void updateShoppingBadges();
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    setDashboardMenu(false, { restoreFocus: true });
    setShopFilters(false, { restoreFocus: true });
    setCartDrawer(false);
  }
});

const identityPromise = loadIdentity().catch((error) => {
  main.innerHTML = `<section class="container section">${errorView(error)}</section>`;
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(() => {
      // PWA installation is optional; application navigation remains available.
    });
  });
}

render();

export { ApiError, state };
