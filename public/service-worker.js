const CACHE_NAME = 'leafy-shell-v1';
const worker = globalThis;
const cacheStorage = globalThis.caches;

worker.addEventListener('install', (event) => {
  event.waitUntil(
    cacheStorage
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(['/manifest.webmanifest', '/images/leafy-icon.svg'])),
  );
  worker.skipWaiting();
});

worker.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      worker.clients.claim(),
      cacheStorage
        .keys()
        .then((keys) =>
          Promise.all(
            keys.filter((key) => key !== CACHE_NAME).map((key) => cacheStorage.delete(key)),
          ),
        ),
    ]),
  );
});

worker.addEventListener('push', (event) => {
  let parsedPayload;
  try {
    parsedPayload = event.data?.json();
  } catch {
    parsedPayload = null;
  }
  const payload = parsedPayload && typeof parsedPayload === 'object' ? parsedPayload : {};
  const title = typeof payload.title === 'string' ? payload.title : 'Leafy reminder';
  const body =
    typeof payload.body === 'string' ? payload.body : 'It is time to care for your plant.';
  const tag = typeof payload.tag === 'string' ? payload.tag : 'leafy-care-reminder';
  const url =
    typeof payload.url === 'string' && payload.url.startsWith('/')
      ? payload.url
      : '/customer/reminders';
  event.waitUntil(
    worker.registration.showNotification(title, {
      body,
      tag,
      renotify: false,
      icon: '/images/leafy-icon.svg',
      badge: '/images/leafy-icon.svg',
      vibrate: [200, 100, 200],
      silent: false,
      data: { url },
    }),
  );
});

worker.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = new URL(
    event.notification.data?.url ?? '/customer/reminders',
    worker.location.origin,
  ).href;
  event.waitUntil(
    worker.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const client = clients.find((item) => item.url === targetUrl);
      if (client) return client.focus();
      return worker.clients.openWindow(targetUrl);
    }),
  );
});
