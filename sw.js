// sw.js — Network-First for app code/data, Cache-First for media assets
const CACHE_NAME = 'reboot-protocol-0-v4-6';
const CORE_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './manifest.json',
  './src/main.js',
  './src/state.js',
  './src/mutation.js',
  './src/abilities.js',
  './src/battle.js',
  './src/economy.js',
  './src/logs.js',
  './src/ui.js',
  './src/audio.js',
  './data/upgrades.json',
  './data/abilities.json',
  './data/reboot_protocols.json',
  './data/areas.json',
  './data/logs.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isCodeOrDoc =
    req.mode === 'navigate' ||
    /\.(html|css|js|mjs|json)$/i.test(url.pathname) ||
    url.pathname.endsWith('/');

  if (isCodeOrDoc) {
    // Network-First so GitHub Pages updates apply immediately without stale freeze bugs
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Cache-First for heavy images & audio
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
