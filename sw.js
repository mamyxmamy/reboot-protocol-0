// sw.js
// Fast-install offline-first Service Worker: precaches core shell + Area 1, caches later areas on demand.

const CACHE_NAME = 'reboot-protocol-0-v3-5';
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
  './assets/title_bg.jpg',
  './assets/bg_scrap.jpg',
  './assets/unit_scrap.png',
  './assets/unit_stage1.png',
  './assets/unit_stage2_heavy.png',
  './assets/unit_stage2_agile.png',
  './assets/unit_atk.png',
  './assets/unit_spd.png',
  './assets/unit_crit.png',
  './assets/unit_gain.png',
  './assets/unit_composite.png',
  './assets/unit_atk_spd.png',
  './assets/unit_atk_crit.png',
  './assets/unit_atk_gain.png',
  './assets/unit_spd_crit.png',
  './assets/unit_spd_gain.png',
  './assets/unit_crit_gain.png',
  './assets/mob_scrap.png'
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
