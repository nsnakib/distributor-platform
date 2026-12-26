/*
 * Service worker of the driver's delivery app (FE-6.01).
 *
 * - Precaches the app shell and the JavaScript the delivery screens need (the list comes from
 *   /precache-manifest.json, written by the build), so the app opens with no network after the
 *   first visit.
 * - Static files: cache first, filled as they are used. Navigations: the cached index.html at
 *   once, refreshed in the background (the router handles the path).
 * - Never touches /api: trips, deliveries and the action queue live in IndexedDB (Dexie).
 *
 * `__BUILD_ID__` is replaced by the build, so every release is a new worker that re-precaches.
 */
const BUILD_ID = '__BUILD_ID__';
const CACHE = `dp-app-${BUILD_ID}`;
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png'];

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
        if (key.startsWith('dp-app-') && key !== CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

// Static files do not vary by request: `Vary: Origin` of the preview/CDN must not cause misses
// (the page sends an Origin header on module scripts and the precache request does not).
const MATCH = { ignoreVary: true };

const cacheFirst = async (request) => {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, MATCH);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
  return response;
};

const navigation = async (request) => {
  const cache = await caches.open(CACHE);
  const refresh = fetch('/', { cache: 'no-cache' })
    .then(async (response) => {
      if (response.ok) await cache.put('/', response.clone());
      return response;
    })
    .catch(() => undefined);
  const shell = await cache.match('/', MATCH);
  if (shell) return shell;
  // Nothing cached yet: this is the first visit; wait for the network.
  return (await refresh) ?? fetch(request);
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(request.mode === 'navigate' ? navigation(request) : cacheFirst(request));
});
