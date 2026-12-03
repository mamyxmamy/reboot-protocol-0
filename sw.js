// sw.js
// Network-First for HTML/CSS/JS/JSON (so GitHub Pages updates apply immediately without stale cache freezes!)
// Cache-First for static media assets (images & MP3) for fast mobile loading and offline play.

const CACHE_NAME = 'reboot-protocol-0-v3-6';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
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
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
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
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isMedia = /\.(png|jpe?g|webp|mp3|ogg|wav)$/i.test(url.pathname);

  if (isMedia) {
    // Cache-First for heavy static images/audio
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
  } else {
    // Network-First for HTML/CSS/JS/JSON so updates deploy immediately!
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(event.request))
    );
  }
});
