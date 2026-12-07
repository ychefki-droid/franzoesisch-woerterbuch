/* Service Worker: haelt die App-Huelle offline bereit.
   Uebersetzungs- und Wiktionary-Anfragen laufen immer uebers Netz
   und werden nie zwischengespeichert. */
const CACHE = 'franz-v3';
const SHELL = ['./', 'index.html', 'style.css', 'app.js',
               'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  // cache: 'reload' umgeht den HTTP-Cache des Browsers. Ohne das legt ein frisch
  // installierter Worker unter Umstaenden die alten Dateien ab, die der Browser
  // noch vorhaelt - und die Aktualisierung kommt beim Nutzer nie an.
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== location.origin) return;     // APIs: direkt ans Netz

  // Seitenaufruf: erst das Netz fragen, damit Aktualisierungen sofort ankommen.
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(req);
        if (res && res.ok) cache.put('index.html', res.clone());
        return res;
      } catch (_) {
        return (await cache.match(req)) || (await cache.match('index.html')) || Response.error();
      }
    })());
    return;
  }

  // Dateien: aus dem Cache ausliefern und im Hintergrund auffrischen.
  // Kein ignoreSearch - sonst beantwortet der Cache auch "app.js?v=2" mit der alten Fassung.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    const net = fetch(req).then(res => {
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    return hit || (await net) || Response.error();
  })());
});
