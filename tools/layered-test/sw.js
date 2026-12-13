// Increment the version whenever any application shell file changes.
const PREFIX = 'layered-test:' + self.registration.scope + ':';
const CACHE = PREFIX + 'v43';
const INDEX = new URL('index.html', self.registration.scope).href;
const SHELL = ['index.html', 'gamefactory-motion.mjs', 'gamefactory-storage.mjs', 'gamefactory-graphics.mjs', 'vendor/gamefactory/graphics.mjs', 'vendor/gamefactory/core.mjs', 'vendor/gamefactory/grid-physics.mjs', 'engine.mjs', 'trial-stages.mjs', 'trial-progress.mjs', 'trial-levels.mjs', 'hole-discovery.mjs', 'trial-aid-targets.mjs', 'trial-aids.mjs', 'ice-stages.mjs', 'initial-water-stages.mjs', 'certified-special-stages.mjs', 'natural-trial-stages.mjs', 'learning-trial-stages.mjs', 'learning-trial-b2.mjs', 'vendor/gamefactory/playtest-ledger.mjs', 'vendor/gamefactory/fixed-screen.mjs', 'natural-trial.mjs', 'natural-game.mjs', 'natural-physics.mjs', 'natural-move-resolution.mjs', 'manifest.webmanifest', 'icon.svg'].map(p => new URL(p, self.registration.scope).href);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL.map(url => new Request(url, {cache:'reload'})))));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;
  if (req.mode === 'navigate') {
    const u = new URL(req.url), base = new URL(self.registration.scope);
    if (u.pathname !== base.pathname && u.pathname !== new URL(INDEX).pathname) return;
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(INDEX)) || fetch(req)));
  } else if (SHELL.includes(req.url)) {
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(req)) || fetch(req)));
  }
});
