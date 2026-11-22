export class ApiError extends Error {
  constructor(error, status) {
    super(error.message);
    this.name = 'ApiError';
    this.code = error.code;
    this.details = error.details;
    this.requestId = error.requestId;
    this.status = status;
  }
}

let csrfToken;

async function refreshCsrf() {
  const response = await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
  const body = await response.json();
  if (!response.ok) throw new ApiError(body.error, response.status);
  csrfToken = body.data.csrfToken;
  return csrfToken;
}

export async function mutationHeaders() {
  return { 'X-CSRF-Token': csrfToken ?? (await refreshCsrf()) };
}

export async function api(path, options = {}, retried = false) {
  const method = options.method ?? 'GET';
  const headers = new Headers(options.headers);
  let body = options.body;
  if (body && !(body instanceof FormData) && typeof body !== 'string') {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(body);
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
    headers.set('X-CSRF-Token', csrfToken ?? (await refreshCsrf()));
  }
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    method,
    headers,
    body,
    credentials: 'same-origin',
  });
  const contentType = response.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json') ? await response.json() : null;
  if (!response.ok) {
    if (payload?.error?.code === 'CSRF_VALIDATION_FAILED' && !retried) {
      await refreshCsrf();
      return api(path, options, true);
    }
    throw new ApiError(
      payload?.error ?? { code: 'NETWORK_ERROR', message: 'The request could not be completed.' },
      response.status,
    );
  }
  return payload;
}

export function clearCsrf() {
  csrfToken = undefined;
}
