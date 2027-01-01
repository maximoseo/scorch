// The production build fills in both placeholders from Vite's emitted files.
const CACHE = 'scorch-__BUILD__';
const SHELL = /* precache */ [];
const urls = new Set(SHELL.map(path => new URL(path, self.location.href).href));

async function asset(request) {
  const response = await fetch(request);
  // Some SPA servers answer an absent asset with the HTML fallback and status 200.
  if (!response.ok || (!request.url.endsWith('/index.html') &&
      response.headers.get('content-type')?.includes('text/html'))) {
    throw Error('Missing asset');
  }
  return response;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    if (!urls.size) throw Error('Build the offline shell first');
    const cache = await caches.open(CACHE);
    await Promise.all([...urls].map(async url => {
      const req = new Request(url, { cache: 'reload' });
      await cache.put(req, await asset(req));
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('scorch-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function respond(req) {
  const cache = await caches.open(CACHE);
  if (req.mode === 'navigate') {
    try {
      const page = await fetch(req, { cache: 'no-store' });
      if (page.ok) return page;
    } catch { /* offline */ }
    return (await cache.match('./index.html')) || Response.error();
  }
  if (urls.has(req.url)) {
    const cached = await cache.match(req);
    if (cached) return cached;
  }
  try { return await asset(req); }
  catch { return new Response(null, { status: 503 }); }
}

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // Freshness checks must reach the network even while this worker controls the page.
  if (url.pathname.endsWith('/version.json') || url.pathname.endsWith('/sw.js')) return;
  event.respondWith(respond(req));
});
