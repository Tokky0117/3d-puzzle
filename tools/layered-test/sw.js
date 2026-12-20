// Increment the version whenever any application shell file changes.
const PREFIX = 'layered-test:' + self.registration.scope + ':';
const VERSION = 'v56';
const CACHE = PREFIX + VERSION;
const INDEX = new URL('index.html', self.registration.scope).href;
const SHELL = ['index.html', 'gamefactory-motion.mjs', 'gamefactory-storage.mjs', 'gamefactory-graphics.mjs', 'vendor/gamefactory/graphics.mjs', 'vendor/gamefactory/core.mjs', 'vendor/gamefactory/grid-physics.mjs', 'engine.mjs', 'trial-stages.mjs', 'trial-progress.mjs', 'trial-levels.mjs', 'hole-discovery.mjs', 'trial-aid-targets.mjs', 'trial-aids.mjs', 'ice-stages.mjs', 'initial-water-stages.mjs', 'certified-special-stages.mjs', 'natural-trial-stages.mjs', 'ordinary-selected-stages.mjs', 'learning-trial-stages.mjs', 'learning-trial-b2.mjs', 'learning-trial-b3.mjs', 'learning-trial-b4.mjs', 'learning-trial-b5.mjs', 'learning-trial-b6.mjs', 'learning-trial-b7.mjs', 'learning-trial-b8.mjs', 'learning-trial-b9.mjs', 'learning-trial-b10.mjs', 'learning-trial-b11.mjs', 'first-clear-feedback.mjs', 'vendor/gamefactory/playtest-ledger.mjs', 'vendor/gamefactory/fixed-screen.mjs', 'natural-trial.mjs', 'natural-game.mjs', 'natural-physics.mjs', 'natural-move-resolution.mjs', 'manifest.webmanifest', 'icon.svg'].map(p => new URL(p, self.registration.scope).href);
self.addEventListener('install', event => {
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    try{
      await cache.addAll(SHELL.map(url=>new Request(url,{cache:'reload'})));
      const index=await cache.match(INDEX);
      // Reject a partially deployed release rather than activating an old HTML
      // under the new worker version.
      if(!index||!(await index.text()).includes('data-pwa-cache="'+VERSION+'"'))throw Error('Release HTML/cache version mismatch');
    }catch(error){await caches.delete(CACHE);throw error;}
    await self.skipWaiting();
  })());
});
self.addEventListener('message', event=>{if(event.data?.type==='ACTIVATE_UPDATE')event.waitUntil(self.skipWaiting());});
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
