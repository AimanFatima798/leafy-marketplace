import { api, ApiError, clearCsrf } from './api.js';
import { errorView, escapeHtml, formError, loadingView } from './ui.js';
import { aboutPage, contactPage, homePage, plantPage, shopPage } from './pages/public.pages.js';
import {
  forgotPasswordPage,
  loginPage,
  registerPage,
  resetPasswordPage,
} from './pages/auth.pages.js';
import {
  cartPage,
  checkoutPage,
  customerOverviewPage,
  gardenPage,
  orderDetailPage,
  ordersPage,
  profilePage,
  remindersPage,
  wishlistPage,
} from './pages/customer.pages.js';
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
document.querySelector('#current-year').textContent = new Date().getFullYear();

const state = { user: null, identityLoaded: false };

function setDashboardMenu(open, { restoreFocus = false } = {}) {
  const shell = document.querySelector('.dashboard-shell');
  if (!shell) return;

  const isMobile = window.matchMedia('(max-width: 767.98px)').matches;
  const shouldOpen = Boolean(open && isMobile);
  const toggle = shell.querySelector('.dashboard-menu-toggle');
  const sidebar = shell.querySelector('.dashboard-sidebar');
  shell.classList.toggle('dashboard-menu-open', shouldOpen);
  document.body.classList.toggle('dashboard-menu-visible', shouldOpen);
  toggle?.setAttribute('aria-expanded', String(shouldOpen));

  if (isMobile) sidebar?.setAttribute('aria-hidden', String(!shouldOpen));
  else sidebar?.removeAttribute('aria-hidden');

  if (shouldOpen) shell.querySelector('.dashboard-sidebar-close')?.focus();
  else if (restoreFocus) toggle?.focus();
}

const routes = [
  [/^\/$/, () => homePage()],
  [/^\/shop$/, (url) => shopPage(url)],
  [/^\/plants\/([a-z0-9-]+)$/, (_url, match) => plantPage(match[1])],
  [/^\/about$/, () => aboutPage()],
  [/^\/contact$/, () => contactPage()],
  [/^\/login$/, (url) => loginPage(url)],
  [/^\/register$/, (url) => registerPage(url)],
  [/^\/forgot-password$/, () => forgotPasswordPage()],
  [/^\/reset-password$/, (url) => resetPasswordPage(url)],
  [/^\/customer$/, () => customerOverviewPage()],
  [/^\/customer\/wishlist$/, () => wishlistPage()],
  [/^\/customer\/cart$/, () => cartPage()],
  [/^\/customer\/checkout$/, () => checkoutPage()],
  [/^\/customer\/orders$/, () => ordersPage()],
  [/^\/customer\/orders\/([1-9][0-9]*)$/, (_url, match) => orderDetailPage(match[1])],
  [/^\/customer\/garden$/, () => gardenPage()],
  [/^\/customer\/reminders$/, () => remindersPage()],
  [/^\/customer\/profile$/, () => profilePage()],
  [/^\/nursery$/, () => nurseryOverviewPage()],
  [/^\/nursery\/profile$/, () => nurseryProfilePage()],
  [/^\/nursery\/plants$/, () => nurseryPlantsPage()],
  [/^\/nursery\/plants\/new$/, () => newPlantPage()],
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
  if (state.user) {
    accountActions.innerHTML = `<a class="btn btn-link text-decoration-none" href="${dashboardFor()}" data-link>${escapeHtml(state.user.name)}</a><button class="btn btn-outline-dark" type="button" data-action="logout">Sign out</button>`;
  } else {
    accountActions.innerHTML = `<a class="btn btn-link text-decoration-none" href="/login" data-link>Sign in</a><a class="btn btn-primary" href="/register" data-link>Join Leafy</a>`;
  }
}

async function loadIdentity() {
  try {
    state.user = (await api('/auth/me')).data.user;
  } catch (error) {
    if (error.status !== 401) throw error;
    state.user = null;
  } finally {
    state.identityLoaded = true;
    updateNavigation();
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
  const requiresIdentity = /^(\/customer|\/nursery|\/admin)/.test(url.pathname);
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
    initializePlantImageForms(main);
    setDashboardMenu(false);
    setCurrentNavigation(url.pathname);
    main.focus({ preventScroll: true });
    page.afterRender?.();
  } catch (error) {
    if (error.status === 401) {
      state.user = null;
      updateNavigation();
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

export function navigate(href, replace = false) {
  const url = new URL(href, window.location.origin);
  if (url.origin !== window.location.origin) return;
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

function setSubmitting(form, submitting) {
  form.querySelectorAll('button[type="submit"], button:not([type])').forEach((button) => {
    button.disabled = submitting;
  });
}

async function handleForm(event) {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  if (!form.reportValidity()) return;
  setSubmitting(form, true);
  feedback(form, '');
  const values = formValues(form);
  try {
    switch (form.dataset.form) {
      case 'login': {
        const { data } = await api('/auth/login', {
          method: 'POST',
          body: { email: values.email, password: values.password },
        });
        state.user = data.user;
        updateNavigation();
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
      case 'checkout': {
        if (values.paymentMethod !== 'cod')
          throw new Error('Cash on Delivery is the only available payment method.');
        const { data } = await api('/orders', {
          method: 'POST',
          body: {
            name: values.name,
            phone: values.phone,
            address: {
              line1: values.line1,
              ...(values.line2 ? { line2: values.line2 } : {}),
              city: values.city,
              region: values.region,
              postalCode: values.postalCode,
            },
            paymentMethod: 'cod',
          },
        });
        toast(`Order ${data.orderNumber} placed with cash on delivery.`);
        return navigate(`/customer/orders/${data.id}`, true);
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
      case 'reminder':
        await api('/reminders', {
          method: 'POST',
          body: {
            gardenPlantId: values.gardenPlantId,
            type: values.type,
            title: values.title,
            intervalDays: Number(values.intervalDays),
            nextDueAt: new Date(values.nextDueAt).toISOString(),
          },
        });
        toast('Reminder created.');
        return render();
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
    feedback(form, formError(error));
  } finally {
    setSubmitting(form, false);
  }
}

async function handleAction(event) {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  try {
    if (action === 'toggle-dashboard-menu') {
      const isOpen = document
        .querySelector('.dashboard-shell')
        ?.classList.contains('dashboard-menu-open');
      setDashboardMenu(!isOpen, { restoreFocus: isOpen });
      return;
    }
    if (action === 'close-dashboard-menu') {
      setDashboardMenu(false, { restoreFocus: true });
      return;
    }
    if (action === 'logout') {
      await api('/auth/logout', { method: 'POST' });
      state.user = null;
      clearCsrf();
      updateNavigation();
      toast('You have been signed out.');
      return navigate('/', true);
    }
    if (action === 'toggle-panel') {
      document.querySelector(`#${CSS.escape(button.dataset.target)}`)?.classList.toggle('open');
      return;
    }
    if (['cart', 'wishlist'].includes(action)) {
      if (!state.user) return navigate(`/login?next=${encodeURIComponent(location.pathname)}`);
      if (state.user.role !== 'customer')
        return toast('Customer accounts can use shopping tools.', 'error');
      await api(action === 'cart' ? '/cart/items' : '/wishlist', {
        method: 'POST',
        body: { plantId: button.dataset.plantId, ...(action === 'cart' ? { quantity: 1 } : {}) },
      });
      toast(action === 'cart' ? 'Added to your cart.' : 'Saved to your wishlist.');
      return;
    }
    if (action === 'remove-cart') {
      await api(`/cart/items/${button.dataset.itemId}`, { method: 'DELETE' });
      toast('Item removed.');
      return render();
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
    if (action === 'toggle-reminder') {
      await api(`/reminders/${button.dataset.reminderId}`, {
        method: 'PATCH',
        body: { isActive: button.dataset.active !== 'true' },
      });
      return render();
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
  const form = event.target.closest('form[data-navigation-form]');
  if (form && event.target.matches('select')) form.requestSubmit();
});

window.addEventListener('popstate', render);
window.addEventListener('resize', () => setDashboardMenu(false));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setDashboardMenu(false, { restoreFocus: true });
});

const identityPromise = loadIdentity().catch((error) => {
  main.innerHTML = `<section class="container section">${errorView(error)}</section>`;
});

render();

export { ApiError, state };
