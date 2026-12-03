// sw.js
// Lightweight offline-first Service Worker (relative paths for GitHub Pages subdirectory support)

const CACHE_NAME = 'reboot-protocol-0-v2-2';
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
  './data/logs.json',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/boss_scrap.png',
  './assets/boss_sentry.png',
  './assets/boss_aegis.png',
  './assets/boss_valkyrie.png',
  './assets/boss_seraph.png',
  './assets/bgm_main.mp3',
  './assets/bgm_boss.mp3'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        if (!res || res.status !== 200 || res.type !== 'basic') return res;
        const copy = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
        return res;
      });
    })
  );
});
