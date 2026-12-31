/* Glorious Anchor service worker: app shell cached for offline use, data network-first. */
const VERSION = '__BUILD__';
const SHELL_CACHE = `ga-shell-${VERSION}`;
const DATA_CACHE = 'ga-data';
const SHELL = ['./', 'index.html', '__STYLES__', 'app.js', 'assets/anchor.svg', 'assets/icon-192.png', 'assets/icon-512.png', 'assets/site.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('ga-shell-') && k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never cache third-party images/feeds
  if (url.pathname.includes('/admin/')) return; // the admin always loads fresh and talks to GitHub directly
  if (/^\/s\//.test(url.pathname)) return; // share pages just forward to the article; nothing to keep
  if (url.pathname.startsWith('/__/')) return; // Firebase's sign-in helper pages always load fresh
  if (url.pathname.startsWith('/members/')) return; // the members' area needs the network anyway, and must never run stale code

  // Headlines: fresh when online, last copy when offline.
  if (url.pathname.includes('/data/')) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(DATA_CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => caches.match(req)),
    );
    return;
  }

  // Pages other than the front page: fresh when the network answers in time, the last copy when it does not. The front page
  // comes from the cache at once and offers "A new version is available".
  const keep = (res) => { if (res.ok) { const copy = res.clone(); caches.open(SHELL_CACHE).then((c) => c.put(req, copy)); } return res; };
  if (req.mode === 'navigate' && url.href !== self.registration.scope) {
    const network = fetch(req).then(keep);
    const last = () => caches.match(req, { ignoreSearch: true });
    event.respondWith(Promise.race([network, new Promise((resolve) => setTimeout(resolve, 4000)).then(last).then((c) => c || network)]).catch(async () => (await last()) || Response.error()));
    return;
  }

  // A stylesheet or script with a version belongs to the page that names it: never another version, except offline.
  if (url.searchParams.has('v')) {
    event.respondWith(caches.match(req).then((exact) => exact || fetch(req).then(keep).catch(async () => (await caches.match(req, { ignoreSearch: true })) || Response.error())));
    return;
  }

  // App shell: cache first, refresh in the background.
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const network = fetch(req).then((res) => {
        return keep(res);
      }).catch(() => cached);
      return cached || network;
    }),
  );
});

// Reminders for members (sent by bridge/altar.js, encrypted for this browser).
self.addEventListener('push', (event) => {
  let m = {};
  try { m = event.data.json(); } catch { /* an empty or unreadable message still has to show something */ }
  event.waitUntil(self.registration.showNotification(String(m.title || 'Glorious Anchor'), {
    body: String(m.body || 'Open the members\' area for news of your prayer watch.'), tag: String(m.tag || 'news'),
    icon: new URL('assets/icon-192.png', self.registration.scope).href, badge: new URL('assets/icon-192.png', self.registration.scope).href,
    data: { url: String(m.url || '/members/') },
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let to = new URL('/members/', self.location.origin);
  try { const u = new URL(event.notification.data.url, self.location.origin); if (u.origin === self.location.origin) to = u; } catch { /* the members' area */ }
  event.waitUntil(self.clients.openWindow(to.href));
});
