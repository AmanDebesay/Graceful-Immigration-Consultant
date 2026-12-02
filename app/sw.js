// Practice Hub service worker: lets the dashboard be installed as a phone/desktop app and shows push notifications.
// It does not cache pages or data (the dashboard always loads fresh, so client information is never kept offline).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});   // network only; present so browsers offer "Install"

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Graceful Practice Hub', body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Graceful Practice Hub', {
    body: d.body || '', icon: 'img/icon-192.png', badge: 'img/icon-192.png', data: { link: d.link || '#/' }, tag: d.link || undefined, renotify: true,
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL('/app/' + (e.notification.data?.link || '#/'), self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find((c) => c.url.includes('/app/'));
    if (w) { await w.focus(); return w.navigate ? w.navigate(url) : null; }
    return self.clients.openWindow(url);
  })());
});
