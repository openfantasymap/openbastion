// Copied from OpenDorf (https://github.com/sirmmo/opendorf, sw.js, GPL-3.0-or-later); the game's name and its files changed.
// Service worker: makes OpenBastion installable and playable offline: building, running a bastion,
// printing its sheet, importing rules. Online rooms and Tabula tables need the Lilienstern game server, and a connection.
//
// Code and data are fetched from the network first, so a new deploy shows up on the next load,
// and fall back to the cache when offline. Models, textures and sounds rarely change and are
// served from the cache first. Other sites (Google Fonts, the Lilienstern game server, Badge
// Collector, Wavedash, OpenRouter for the paste box's optional language model) and non-GET
// requests are never touched.
// The page lists, once the game has loaded, every file it fetched before this worker took over
// (js/install.js), and they are kept too: after one visit the whole game is here.

const BUILD = '__BUILD__';            // replaced with the commit id when deploying
const CACHE = `openbastion-${BUILD}`;
const CORE = [
  './', 'index.html', 'style.css', 'manifest.webmanifest', 'achievements.json',
  'js/main.js', 'js/views.js', 'js/loadmodel.js', 'js/retry.js', 'js/engine.js', 'js/package.js', 'js/places.js', 'js/script.js', 'js/schema.js', 'js/dice.js',
  'js/party.js', 'js/saves.js', 'js/sheet.js', 'js/text.js', 'js/i18n.js', 'js/realtime.js', 'js/wavedash.js', 'js/install.js',
  'js/blueprint.js', 'js/building/view.js', 'js/building/editor.js', 'js/building/furnish.js', 'js/building/dwellings.js', 'data/furnishing.json', 'js/foundry.js', 'js/ofm-scene.js',
  'js/book.js', 'js/editor.js', 'js/library.js', 'js/plan.js', 'js/paste.js', 'js/pastebox.js', 'js/extract.js', 'js/openrouter.js', 'openrouter-callback.html',
  'js/tabula.js', 'js/replay.js', 'js/storeyplan.js', 'js/oidc.js', 'oidc-callback.html', 'vendor/tabula/lilienstern.js', 'vendor/tabula/client.js', 'vendor/tabula/envelope.js', 'vendor/tabula/table.js',
  'vendor/tabula/patch.js', 'vendor/tabula/projection.js', 'vendor/tabula/seal.js', 'vendor/tabula/canonical.js', 'vendor/tabula/calendar.js', 'vendor/tabula/holding.js',
  'vendor/tabula/vendor/glassbox/glassbox.js', 'vendor/tabula/vendor/glassbox/rng.js', 'vendor/tabula/vendor/glassbox/fingerprint.js', 'vendor/tabula/models/dnd-5.2/model.json', 'vendor/tabula/models/blades/model.json',
  'rules/templates/example/package.toml', 'rules/templates/example/params.toml', 'rules/templates/example/book.toml', 'rules/templates/example/book.gbx',
  'js/crew.js', 'js/crewtext.js', 'js/crewui.js', 'rules/forged/package.toml', 'rules/forged/params.toml', 'rules/forged/book.toml', 'rules/forged/book.gbx', 'rules/forged/crew.toml',
  'js/crewedit.js', 'js/crewreport.js', 'rules/templates/forged/package.toml', 'rules/templates/forged/params.toml', 'rules/templates/forged/book.toml', 'rules/templates/forged/crew.toml', 'rules/templates/forged/book.gbx',
  'js/glassbox/glassbox.js', 'js/glassbox/toml.js', 'js/glassbox/params.js', 'js/glassbox/rng.js', 'js/glassbox/fingerprint.js',
  'js/dorf/tiles.js', 'js/dorf/rules.js', 'js/dorf/view.js', 'js/dorf/shore.js',
  'js/delve/pieces.js', 'js/delve/rules.js', 'js/delve/rooms.js', 'js/delve/ruins.js', 'js/delve/view.js', 'js/delve/opd.js',
  'rules/schema/package.schema.json',
  'rules/srd52-lite/package.toml', 'rules/srd52-lite/params.toml', 'rules/srd52-lite/hirelings.gbx', 'rules/srd52-lite/creatures.toml', 'rules/srd52-lite/items.toml',
  'rules/openbastion/package.toml', 'rules/openbastion/params.toml', 'rules/openbastion/lands.gbx', 'rules/openbastion/economy.gbx',
  'rules/openbastion/events.bst', 'rules/openbastion/surroundings.gbx', 'rules/openbastion/facilities.toml',
  'vendor/three.module.min.js', 'vendor/jsm/loaders/GLTFLoader.js', 'vendor/jsm/utils/BufferGeometryUtils.js', 'vendor/jsm/utils/SkeletonUtils.js',
  'vendor/openachievements/openachievements.js', 'vendor/openachievements/openachievements.wasm',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
];
const STATIC = /\.(glb|gltf|bin|png|jpe?g|webp|ogg|mp3|wav|ttf|woff2?)$/;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('openbastion-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

const inScope = (url) => {
  const scope = new URL(self.registration.scope);
  return url.origin === scope.origin && url.pathname.startsWith(scope.pathname);
};

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || !inScope(url)) return;
  event.respondWith(STATIC.test(url.pathname) ? cacheFirst(req) : networkFirst(req));
});

// The files the page loaded before this worker controlled it (see js/install.js).
self.addEventListener('message', (event) => {
  const urls = event.data && event.data.keep;
  if (!Array.isArray(urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const todo = urls.filter((u) => typeof u === 'string' && inScope(new URL(u)));
    const next = async () => {
      for (let u = todo.pop(); u; u = todo.pop()) {
        try {
          if (await cache.match(u)) continue;
          const res = await fetch(u);
          if (res.ok && res.type === 'basic') await cache.put(u, res);
        } catch { /* it will be cached when it is next used */ }
      }
    };
    await Promise.all([next(), next(), next(), next(), next(), next()]);
  })());
});

async function cacheFirst(req) {
  const hit = await caches.match(req);
  return hit || refresh(req);
}

async function networkFirst(req) {
  try {
    return await refresh(req);
  } catch (err) {
    // Pages are opened with query strings (?seed=…, ?join=…, ?mode=…); any copy of the page will do.
    const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (hit) return hit;
    throw err;
  }
}

async function refresh(req) {
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
}
