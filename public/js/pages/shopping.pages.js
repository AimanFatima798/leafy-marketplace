import { api } from '../api.js';
import { guestCart, guestWishlist } from '../shopping.js';
import {
  emptyView,
  escapeHtml,
  formatDate,
  formatMoney,
  plantCard,
  safeImageUrl,
  statusChip,
} from '../ui.js';

function isCustomer(user) {
  return user?.role === 'customer';
}

function emptyCart() {
  return {
    items: [],
    subtotalAmount: '0.00',
    deliveryAmount: '0.00',
    totalAmount: '0.00',
    currency: 'PKR',
  };
}

export async function loadShoppingCart(user) {
  if (isCustomer(user)) return (await api('/cart')).data;
  const items = guestCart();
  if (!items.length) return emptyCart();
  return (await api('/shopping/quote', { method: 'POST', body: { items } })).data;
}

async function loadShoppingWishlist(user) {
  if (isCustomer(user)) {
    return (await api('/wishlist')).data.map((item) => ({ ...item, id: item.plant_id }));
  }
  const plantIds = guestWishlist();
  if (!plantIds.length) return [];
  const quote = await api('/shopping/quote', {
    method: 'POST',
    body: { items: plantIds.map((plantId) => ({ plantId, quantity: 1 })) },
  });
  return quote.data.items.map((item) => ({ ...item, id: item.plant_id }));
}

function quantityControls(item, user, compact = false) {
  const plantId = item.plant_id ?? item.id;
  const cartItemId = isCustomer(user) ? item.id : '';
  return `<div class="quantity-control ${compact ? 'quantity-control-compact' : ''}" aria-label="Quantity for ${escapeHtml(item.name)}">
    <button type="button" data-action="cart-decrease" data-plant-id="${escapeHtml(plantId)}" data-item-id="${escapeHtml(cartItemId)}" aria-label="Decrease quantity">−</button>
    <span>${item.quantity}</span>
    <button type="button" data-action="cart-increase" data-plant-id="${escapeHtml(plantId)}" data-item-id="${escapeHtml(cartItemId)}" aria-label="Increase quantity" ${item.quantity >= 100 ? 'disabled' : ''}>+</button>
  </div>`;
}

function cartItemsMarkup(cart, user, { compact = false } = {}) {
  return cart.items
    .map(
      (item) => `<article class="${compact ? 'cart-drawer-item' : 'cart-item'}">
        <img src="${safeImageUrl(item.image_url)}" alt="${escapeHtml(item.name)}" width="${compact ? 72 : 120}" height="${compact ? 72 : 120}">
        <div class="cart-item-copy">
          <small>${escapeHtml(item.nursery_name)}</small>
          <h3><a href="/plants/${escapeHtml(item.slug)}" data-link>${escapeHtml(item.name)}</a></h3>
          <strong>${formatMoney(item.price, item.currency)}</strong>
          ${item.available ? '' : '<small class="text-danger">Stock or availability changed.</small>'}
          ${quantityControls(item, user, compact)}
        </div>
        <button class="icon-button remove-cart-button" type="button" data-action="remove-cart" data-plant-id="${escapeHtml(item.plant_id)}" data-item-id="${escapeHtml(isCustomer(user) ? item.id : '')}" aria-label="Remove ${escapeHtml(item.name)}">×</button>
      </article>`,
    )
    .join('');
}

function totalsMarkup(cart) {
  return `<div><span>Products subtotal</span><strong>${formatMoney(cart.subtotalAmount, cart.currency)}</strong></div>
    <div><span>Delivery charges</span><strong>${formatMoney(cart.deliveryAmount, cart.currency)}</strong></div>
    <hr>
    <div class="summary-total"><span>Grand total</span><strong>${formatMoney(cart.totalAmount, cart.currency)}</strong></div>`;
}

export function cartDrawerMarkup(cart, user) {
  if (!cart.items.length) {
    return `<div class="cart-drawer-empty"><p>Your cart is ready for something green.</p><a class="btn btn-primary" href="/shop" data-link>Shop plants</a></div>`;
  }
  return `<div class="cart-drawer-list">${cartItemsMarkup(cart, user, { compact: true })}</div>
    <div class="cart-drawer-summary">${totalsMarkup(cart)}
      <a class="btn btn-primary w-100" href="/checkout" data-link>Checkout</a>
      <a class="btn btn-link w-100" href="/cart" data-link>View full cart</a>
    </div>`;
}

export async function publicWishlistPage(user) {
  const plants = await loadShoppingWishlist(user);
  return {
    title: 'Wishlist',
    html: `<section class="page-hero container shopping-page-heading"><p class="eyebrow">Saved for later</p><h1>Your wishlist.</h1><p>Keep favourite plants close while you compare your options.</p></section>
      <section class="container section">${
        plants.length
          ? `<div class="plant-grid">${plants.map((plant) => `<div class="wishlist-card-wrap">${plantCard(plant)}<button class="btn btn-sm btn-outline-dark" type="button" data-action="remove-wishlist" data-plant-id="${escapeHtml(plant.id)}">Remove from wishlist</button></div>`).join('')}</div>`
          : emptyView(
              'Nothing saved yet',
              'Tap the heart on a plant and it will wait here.',
              '<a class="btn btn-primary" href="/shop" data-link>Explore plants</a>',
            )
      }</section>`,
  };
}

export async function publicCartPage(user) {
  const cart = await loadShoppingCart(user);
  return {
    title: 'Shopping cart',
    html: `<section class="page-hero container shopping-page-heading"><p class="eyebrow">Your selection</p><h1>Shopping cart.</h1><p>Prices and stock are checked directly with our nurseries.</p></section>
      <section class="container section">${
        cart.items.length
          ? `<div class="checkout-layout"><section class="shopping-surface"><div class="card-heading"><h2>${cart.items.length} cart item${cart.items.length === 1 ? '' : 's'}</h2></div><div class="cart-list">${cartItemsMarkup(cart, user)}</div></section><aside class="order-summary"><h2>Order summary</h2>${totalsMarkup(cart)}<a class="btn btn-primary w-100 ${cart.items.every((item) => item.available) ? '' : 'disabled'}" href="/checkout" data-link>Continue to checkout</a><small>Final prices and inventory are revalidated securely when the order is placed.</small></aside></div>`
          : emptyView(
              'Your cart is ready for something green',
              'Add a plant from any approved nursery to get started.',
              '<a class="btn btn-primary" href="/shop" data-link>Shop plants</a>',
            )
      }</section>`,
  };
}

export async function publicCheckoutPage(user) {
  const [cart, configuration, profileResponse] = await Promise.all([
    loadShoppingCart(user),
    api('/shopping/config'),
    isCustomer(user) ? api('/profile') : Promise.resolve({ data: {} }),
  ]);
  if (!cart.items.length) {
    return {
      title: 'Checkout',
      html: `<section class="container section">${emptyView(
        'Your cart is empty',
        'Add a plant before checking out.',
        '<a class="btn btn-primary" href="/shop" data-link>Shop plants</a>',
      )}</section>`,
    };
  }
  const profile = profileResponse.data;
  const address = profile.address ?? {};
  const simulationEnabled = configuration.data.simulatedCardPaymentsEnabled;
  return {
    title: 'Checkout',
    html: `<section class="page-hero container shopping-page-heading"><p class="eyebrow">Secure checkout</p><h1>Delivery details.</h1><p>No account is required. Your totals are recalculated on the server.</p></section>
      <section class="container section checkout-layout"><form class="shopping-surface surface-form checkout-form" data-form="public-checkout"><h2>Contact and delivery</h2>
        <div class="form-grid"><label>Full name<input name="name" autocomplete="name" required minlength="2" maxlength="120" value="${escapeHtml(profile.name || '')}"></label><label>Phone number<input name="phone" type="tel" autocomplete="tel" required maxlength="32" value="${escapeHtml(profile.phone || '')}"></label></div>
        <label>Email address <small>optional</small><input name="email" type="email" autocomplete="email" maxlength="254" value="${escapeHtml(profile.email || '')}"></label>
        <label>Delivery address<input name="line1" autocomplete="address-line1" required minlength="5" maxlength="200" value="${escapeHtml(address.line1 || '')}"></label>
        <label>Address line 2 <small>optional</small><input name="line2" autocomplete="address-line2" maxlength="200" value="${escapeHtml(address.line2 || '')}"></label>
        <div class="form-grid"><label>City<input name="city" autocomplete="address-level2" required minlength="2" maxlength="100" value="${escapeHtml(address.city || '')}"></label><label>Province<input name="region" autocomplete="address-level1" required minlength="2" maxlength="100" value="${escapeHtml(address.region || '')}"></label><label>Postal code<input name="postalCode" autocomplete="postal-code" required minlength="3" maxlength="20" value="${escapeHtml(address.postalCode || '')}"></label></div>
        <fieldset class="payment-options"><legend>Payment method</legend>
          <label class="payment-choice"><input type="radio" name="paymentMethod" value="cod" checked><span><strong>Cash on Delivery</strong><small>Pay when your order arrives.</small></span></label>
          <label class="payment-choice ${simulationEnabled ? '' : 'payment-choice-disabled'}"><input type="radio" name="paymentMethod" value="card" ${simulationEnabled ? '' : 'disabled'}><span><strong>Credit/Debit Card — Simulation</strong><small>${simulationEnabled ? 'University-project test flow. No real card details or money are used.' : 'Test-only card simulation is not enabled in this environment.'}</small></span></label>
        </fieldset>
        <div class="alert alert-info simulation-notice" hidden data-simulation-notice>No card number, expiry date or CVV will be requested. This is a clearly labelled test payment.</div>
        <div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary btn-lg" type="submit">Place order</button>
      </form><aside class="order-summary"><h2>Your order</h2>${cart.items.map((item) => `<div><span>${escapeHtml(item.name)} × ${item.quantity}</span><strong>${formatMoney(Number(item.price) * item.quantity, item.currency)}</strong></div>`).join('')}${totalsMarkup(cart)}</aside></section>`,
  };
}

export function orderConfirmationPage() {
  let confirmation;
  try {
    confirmation = JSON.parse(window.sessionStorage.getItem('leafy.orderConfirmation'));
  } catch {
    confirmation = null;
  }
  if (!confirmation) {
    return {
      title: 'Order confirmation',
      html: `<section class="container section">${emptyView(
        'No recent order found',
        'Track a guest order with its order number and private token.',
        '<a class="btn btn-primary" href="/track-order" data-link>Track an order</a>',
      )}</section>`,
    };
  }
  const guestAccess = confirmation.trackingToken
    ? `<div class="tracking-token-card"><p>Save this private tracking token. It is required to view or claim this guest order later.</p><code>${escapeHtml(confirmation.trackingToken)}</code></div><a class="btn btn-outline-dark" href="/track-order" data-link>Track guest order</a>`
    : `<a class="btn btn-outline-dark" href="/customer/orders/${escapeHtml(confirmation.id)}" data-link>View in My Orders</a>`;
  return {
    title: 'Order confirmed',
    html: `<section class="container narrow-page section order-confirmation"><div class="confirmation-mark" aria-hidden="true">✓</div><p class="eyebrow">Order confirmed</p><h1>Thank you. Your plants are reserved.</h1><p>Order <strong>${escapeHtml(confirmation.orderNumber)}</strong> has been placed.</p><dl><div><dt>Payment</dt><dd>${escapeHtml(confirmation.paymentMethod === 'card' ? 'Simulated card payment' : 'Cash on Delivery')}</dd></div><div><dt>Total</dt><dd>${formatMoney(confirmation.totalAmount, 'PKR')}</dd></div></dl>${guestAccess}<a class="btn btn-link" href="/shop" data-link>Continue shopping</a></section>`,
  };
}

export function trackingResultMarkup(order) {
  return `<article class="tracking-result"><div class="detail-heading"><div><p class="eyebrow">${escapeHtml(order.order_number)}</p><h2>${statusChip(order.status)} Order update</h2><p>Placed ${formatDate(order.created_at)}</p></div><strong>${formatMoney(order.total_amount, order.currency)}</strong></div><div class="data-list">${order.items.map((item) => `<div class="data-row"><div><strong>${escapeHtml(item.product_name_snapshot)}</strong><small>${escapeHtml(item.nursery_name)} · Qty ${item.quantity}</small></div>${statusChip(item.status)}</div>`).join('')}</div></article>`;
}

export function trackOrderPage() {
  return {
    title: 'Track guest order',
    html: `<section class="page-hero container shopping-page-heading"><p class="eyebrow">Guest order tracking</p><h1>Track your order securely.</h1><p>Use the order number and private tracking token shown after checkout.</p></section><section class="container narrow-page section"><form class="shopping-surface surface-form" data-form="track-order"><label>Order number<input name="orderNumber" required maxlength="32" placeholder="LFY-20261123-ABC123"></label><label>Private tracking token<input name="trackingToken" required minlength="43" maxlength="128" autocomplete="off"></label><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary" type="submit">Track order</button></form><div data-tracking-result aria-live="polite"></div></section>`,
  };
}
