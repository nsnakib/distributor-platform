/*
 * Service worker of the retailer portal (FE-8.04).
 *
 * - Precaches the app shell and every built JavaScript/CSS file (the list comes from
 *   /precache-manifest.json, written by the build), so the portal opens with no network after the
 *   first visit.
 * - Static files: cache first, filled as they are used.
 * - Navigations: network first (a fresh shell when online); when the network fails, the cached
 *   shell, and if there is none, the offline page.
 * - Never touches /api: orders, prices and balances are always live (never stale, never cached).
 *
 * `__BUILD_ID__` is replaced by the build, so every release is a new worker that re-precaches.
 */
const BUILD_ID = '__BUILD_ID__';
const CACHE = `portal-app-${BUILD_ID}`;
const SHELL = ['/', '/offline.html', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png'];
const NAVIGATION_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      let urls = [];
      try {
        const response = await fetch('/precache-manifest.json', { cache: 'no-store' });
        if (response.ok) urls = (await response.json()).urls ?? [];
      } catch {
        // Offline while installing: the shell below and the runtime cache still work later.
      }
      await Promise.all([...SHELL, ...urls].map((url) => cache.add(url).catch(() => undefined)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('portal-app-') && key !== CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

// Static files do not vary by request: `Vary: Origin` of the preview/CDN must not cause misses.
const MATCH = { ignoreVary: true };

const cacheFirst = async (request) => {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, MATCH);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
  return response;
};

const withTimeout = (promise, ms) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

const navigation = async (request) => {
  const cache = await caches.open(CACHE);
  try {
    const response = await withTimeout(fetch(request), NAVIGATION_TIMEOUT_MS);
    // Every path is the same single-page shell; keep the latest copy for offline starts.
    if (response.ok && response.type === 'basic') await cache.put('/', response.clone());
    return response;
  } catch {
    return (
      (await cache.match('/', MATCH)) ??
      (await cache.match('/offline.html', MATCH)) ??
      Response.error()
    );
  }
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(request.mode === 'navigate' ? navigation(request) : cacheFirst(request));
});
