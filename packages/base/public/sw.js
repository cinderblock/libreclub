/**
 * Shows notifications, and a page for when there's no connection. Nothing else is stored, so nobody ever sees
 * an old schedule. Served as is, so it must stay plain JavaScript.
 */
const OFFLINE = '/offline.html';
const CACHE = 'offline-1';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.add(new Request(OFFLINE, { cache: 'reload' }))));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(names => Promise.all(names.filter(name => name !== CACHE).map(name => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(async () => (await caches.match(OFFLINE)) ?? Response.error()));
});

self.addEventListener('push', event => {
  const { title, body, path } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, { body, data: { path }, icon: '/app-icon' }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data.path, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(async windows => {
      const open = windows[0];
      if (!open) return self.clients.openWindow(url);
      await open.focus();
      // Refused for a page this worker doesn't control yet, so that one gets a new window.
      return open.navigate(url).catch(() => self.clients.openWindow(url));
    }),
  );
});
