/* Scorch service worker: app-shell offline cache.
 * Navigations and freshness-critical files (version.json, manifest, sw.js) are
 * network-first so a new deployment is never masked by a stale cache. Hashed
 * build assets are immutable and served cache-first. */
const CACHE = 'scorch-v2';
const SHELL = ['./', './index.html', './manifest.webmanifest', './favicon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => null));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

function isFreshFirst(url) {
  const p = url.pathname;
  return p.endsWith('/version.json') || p.endsWith('/sw.js') || p.endsWith('/manifest.webmanifest');
}

function isHashedAsset(url) {
  return /\/assets\/.+-[A-Za-z0-9_-]{8,}\.(js|css|woff2?|png|svg|glb|webp)$/.test(url.pathname);
}

async function networkFirst(req) {
  try {
    const res = await fetch(req);
    if (res && res.status === 200) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => null);
    }
    return res;
  } catch {
    const cached = await caches.match(req);
    return cached || caches.match('./index.html');
  }
}

async function cacheFirst(req) {
  const cached = await caches.match(req);
  if (cached) return cached;
  const res = await fetch(req);
  if (res && res.status === 200) {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => null);
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate' || isFreshFirst(url)) {
    event.respondWith(networkFirst(req));
    return;
  }
  if (isHashedAsset(url)) {
    event.respondWith(cacheFirst(req));
    return;
  }
  event.respondWith(networkFirst(req));
});
