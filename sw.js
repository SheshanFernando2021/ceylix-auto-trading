// Ceylix Auto Trading service worker: offline app shell ONLY. Financial data (/api/*) is never cached,
// so nothing stale can ever be shown as live. Offline => the app shows an "offline, no live data" banner.
const VERSION = 'ceylix-shell-v4';
const SHELL = ['./', './index.html', './css/app.css', './js/app.js', './js/ui.js', './js/chart.js', './js/network.js', './js/data.js',
  './js/config.js', './vendor/lightweight-charts.standalone.production.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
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
