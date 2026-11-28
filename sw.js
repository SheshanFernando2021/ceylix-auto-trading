// Ceylix Auto Trading service worker: offline app shell ONLY. Financial data (/api/*) is never cached,
// so nothing stale can ever be shown as live. Offline => the app shows an "offline, no live data" banner.
const VERSION = 'ceylix-shell-v7';
const SHELL = ['./', './index.html', './css/app.css', './js/app.js', './js/ui.js', './js/chart.js', './js/network.js', './js/data.js',
  './js/config.js', './js/push.js', './js/trade_tile.js', './vendor/lightweight-charts.standalone.production.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
// The public (Supabase) build appends its vendored supabase-js here.
const EXTRA = ['./vendor/supabase-js-2.119.2.umd.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.concat(EXTRA))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  if (u.pathname.includes('/api/')) return;            // network only, never cached
  // network-first for the shell so updates land immediately; cache fallback when offline
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && r.type === 'basic') { const cp = r.clone(); caches.open(VERSION).then(c => c.put(e.request, cp)); }
    return r;
  }).catch(() => caches.match(e.request).then(m => m || (e.request.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});

// ---- Web Push: trade notifications (payload = {title, body, tag, url, test}); only trade facts, no secrets.
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = {title: 'Ceylix', body: e.data ? e.data.text() : ''}; }
  e.waitUntil(self.registration.showNotification(d.title || 'Ceylix Auto Trading', {
    body: d.body || '', tag: d.tag || 'ceylix', renotify: true, icon: './icons/icon-192.png', badge: './icons/icon-192.png',
    vibrate: [120, 60, 120], requireInteraction: d.type === 'position_opened', data: {url: d.url || './#/live'}}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './#/live', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(cs => {
    for (const c of cs) if (c.url.startsWith(self.registration.scope) && 'focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
