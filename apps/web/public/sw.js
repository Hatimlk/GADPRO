/* Service worker PROGAD.
 *
 * Règles volontairement prudentes pour un ERP :
 * - /api n'est JAMAIS intercepté ni mis en cache (données financières toujours fraîches,
 *   cookies de session gérés par le navigateur comme sans service worker) ;
 * - les pages (navigations) passent toujours par le réseau : un déploiement est visible
 *   immédiatement. Hors connexion seulement, on affiche /offline.html ;
 * - /assets/* (fichiers Vite hashés, immuables) sont servis depuis le cache après le
 *   premier chargement, ce qui accélère l'appli installée et garde les anciens chunks
 *   disponibles pour un onglet resté ouvert pendant un déploiement.
 */
const VERSION = 'v1';
const SHELL_CACHE = `progad-shell-${VERSION}`;
const ASSET_CACHE = `progad-assets-${VERSION}`;
const MAX_ASSETS = 200;
const SHELL_FILES = [
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/progad.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, ASSET_CACHE]);
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('progad-') && !keep.has(name)).map((name) => caches.delete(name)));
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

async function trimAssets() {
  const cache = await caches.open(ASSET_CACHE);
  const keys = await cache.keys();
  // Cache.keys() renvoie les entrées dans l'ordre d'insertion : on retire les plus anciennes.
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_ASSETS)).map((request) => cache.delete(request)));
}

async function handleNavigation(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch {
    const offline = await caches.match('/offline.html');
    return offline || Response.error();
  }
}

async function handleAsset(event) {
  const cached = await caches.match(event.request);
  if (cached) return cached;
  const response = await fetch(event.request);
  if (response.ok && response.type === 'basic') {
    const copy = response.clone();
    event.waitUntil(caches.open(ASSET_CACHE).then((cache) => cache.put(event.request, copy)).then(trimAssets));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/api') return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(handleAsset(event));
    return;
  }
  if (SHELL_FILES.includes(url.pathname)) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
  }
});
