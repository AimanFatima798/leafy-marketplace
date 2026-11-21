import { escapeHtml } from '../ui.js';

function authShell(title, intro, form) {
  return `<section class="auth-page"><div class="auth-visual"><div><p class="eyebrow">Leafy marketplace</p><h2>Find plants that fit your life.</h2><p>Shop trusted nurseries, follow every order and keep an optional garden of your own.</p></div></div><div class="auth-panel"><a class="brand mb-4" href="/" data-link><span class="brand-mark" aria-hidden="true">L</span><span>Leafy</span></a><p class="eyebrow">Welcome</p><h1>${title}</h1><p>${intro}</p>${form}</div></section>`;
}

export function loginPage(url) {
  const next = url.searchParams.get('next') || '';
  return {
    title: 'Sign in',
    html: authShell(
      'Sign in to Leafy',
      'Access your orders, saved plants and dashboard.',
      `<form data-form="login"><input type="hidden" name="next" value="${escapeHtml(next)}"><label>Email address<input name="email" type="email" autocomplete="email" required maxlength="254"></label><label>Password<input name="password" type="password" autocomplete="current-password" required maxlength="128"></label><div class="form-row-between"><label class="check-label"><input type="checkbox" name="remember"> Keep me signed in</label><a href="/forgot-password" data-link>Forgot password?</a></div><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary w-100" type="submit">Sign in</button></form><p class="auth-switch">New to Leafy? <a href="/register" data-link>Create an account</a></p>`,
    ),
  };
}

export function registerPage(url) {
  const nursery = url.searchParams.get('role') === 'nursery_owner';
  return {
    title: nursery ? 'Register your nursery' : 'Create an account',
    html: authShell(
      nursery ? 'Grow your nursery with Leafy' : 'Create your Leafy account',
      nursery
        ? 'Tell us about your business. An admin will review your application before listings can go live.'
        : 'Save favourites, place orders and keep your personal garden in one place.',
      `<div class="role-toggle"><a href="/register" data-link ${!nursery ? 'aria-current="page"' : ''}>Customer</a><a href="/register?role=nursery_owner" data-link ${nursery ? 'aria-current="page"' : ''}>Nursery owner</a></div><form data-form="register"><input type="hidden" name="role" value="${nursery ? 'nursery_owner' : 'customer'}"><label>Your name<input name="name" autocomplete="name" required minlength="2" maxlength="120"></label><label>Email address<input name="email" type="email" autocomplete="email" required maxlength="254"></label><label>Password<input name="password" type="password" autocomplete="new-password" required minlength="10" maxlength="128" aria-describedby="password-help"></label><small id="password-help">At least 10 characters with uppercase, lowercase and a number.</small>${
        nursery
          ? `<fieldset><legend>Nursery details</legend><label>Nursery name<input name="nurseryName" required minlength="2" maxlength="160"></label><label>Business description<textarea name="description" required minlength="30" maxlength="3000" rows="4"></textarea></label><div class="form-grid"><label>Contact phone<input name="contactPhone" type="tel" required></label><label>Service area<input name="serviceArea" required maxlength="160" placeholder="e.g. Lahore"></label></div></fieldset>`
          : ''
      }<div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary w-100" type="submit">${nursery ? 'Submit application' : 'Create account'}</button></form><p class="auth-switch">Already registered? <a href="/login" data-link>Sign in</a></p>`,
    ),
  };
}

export function forgotPasswordPage() {
  return {
    title: 'Forgot password',
    html: authShell(
      'Reset your password',
      'Enter your email and we’ll send a time-limited reset link if the account is eligible.',
      `<form data-form="forgot-password"><label>Email address<input name="email" type="email" autocomplete="email" required maxlength="254"></label><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary w-100" type="submit">Send reset link</button></form><p class="auth-switch"><a href="/login" data-link>Back to sign in</a></p>`,
    ),
  };
}

export function resetPasswordPage(url) {
  return {
    title: 'Choose a new password',
    html: authShell(
      'Choose a new password',
      'This will sign out your existing sessions.',
      `<form data-form="reset-password"><input type="hidden" name="token" value="${escapeHtml(url.searchParams.get('token') || '')}"><label>New password<input name="password" type="password" autocomplete="new-password" required minlength="10" maxlength="128"></label><div class="form-feedback" aria-live="polite"></div><button class="btn btn-primary w-100" type="submit">Update password</button></form>`,
    ),
  };
}
