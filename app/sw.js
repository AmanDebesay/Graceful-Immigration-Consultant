// Practice Hub service worker: lets the dashboard be installed as a phone/desktop app and shows push notifications.
// It does not cache pages or data (the dashboard always loads fresh, so client information is never kept offline).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  // Shared from the phone (Share → Practice Hub): keep the files for AI Intake, then open it
  const u = new URL(e.request.url);
  if (e.request.method === 'POST' && u.pathname === '/app/share') {
    e.respondWith((async () => {
      const form = await e.request.formData(), cache = await caches.open('gi-share');
      for (const k of await cache.keys()) await cache.delete(k);
      let n = 0;
      for (const f of form.getAll('files')) if (f && f.size) await cache.put(`/share/${n++}`, new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Name': encodeURIComponent(f.name || `Shared ${n}`) } }));
      const text = [form.get('title'), form.get('text')].filter(Boolean).join('\n');
      if (text) await cache.put('/share/text', new Response(text));
      return Response.redirect(new URL('/app/#/intake?shared=1', self.location.origin).href, 303);
    })());
  }
});   // everything else: network only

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
