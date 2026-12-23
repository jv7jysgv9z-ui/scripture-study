/* Scripture Study service worker. Generated into dist/sw.js at build time by the plugin in vite.config.ts;
   the __PLACEHOLDERS__ below are filled in with the build's file lists. */
const VERSION = __VERSION__;
/** App shell files (hashed JS/CSS, index.html, icons). */
const SHELL = __SHELL__;
/** Every data file: path (relative to data/) -> content hash. */
const DATA = __DATA__;
/** Data files saved for offline use at install: the texts, books and cross references. */
const CORE = __CORE__;

const SHELL_CACHE = 'ss-shell-' + VERSION;
const DATA_CACHE = 'ss-data';
const scope = new URL(self.registration.scope);
const dataBase = new URL('data/', scope).pathname;
const abs = (p) => new URL(p, scope).toString();
/** Cache key for a data file: its URL plus its content hash, so a changed file is fetched again. */
const dataKey = (rel) => abs('data/' + rel) + '?v=' + DATA[rel];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL.map(abs));
    const data = await caches.open(DATA_CACHE);
    // Best effort: a failed download here is fetched again the first time it is needed.
    await Promise.allSettled(CORE.map(async (rel) => {
      if (await data.match(dataKey(rel), { ignoreVary: true })) return;
      const res = await fetch(abs('data/' + rel), { cache: 'no-cache' });
      if (res.ok) await data.put(dataKey(rel), res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('ss-shell-') && name !== SHELL_CACHE) await caches.delete(name);
    }
    // Drop data saved under an old content hash.
    const data = await caches.open(DATA_CACHE);
    const keep = new Set(Object.keys(DATA).map(dataKey));
    for (const req of await data.keys()) if (!keep.has(req.url)) await data.delete(req);
    await self.clients.claim();
  })());
});

async function fromData(rel, request) {
  const key = dataKey(rel);
  const cache = await caches.open(DATA_CACHE);
  const hit = await cache.match(key, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.status === 200) await cache.put(key, res.clone()).catch(() => {});
  return res;
}

async function fromShell(request) {
  const hit = await caches.match(request, { ignoreSearch: true, ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && new URL(request.url).pathname.includes('/assets/')) {
    const cache = await caches.open(SHELL_CACHE);
    await cache.put(request, res.clone()).catch(() => {});
  }
  return res;
}

async function page(request) {
  try {
    const res = await fetch(request);
    if (res.ok) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put(abs('index.html'), res.clone()).catch(() => {});
    }
    return res;
  } catch (e) {
    const hit = await caches.match(abs('index.html'), { ignoreVary: true });
    if (hit) return hit;
    throw e;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin) return;
  if (url.pathname.startsWith(new URL('api/', scope).pathname)) return;
  if (request.mode === 'navigate') return event.respondWith(page(request));
  if (url.pathname.startsWith(dataBase)) {
    const rel = decodeURIComponent(url.pathname.slice(dataBase.length));
    if (DATA[rel]) return event.respondWith(fromData(rel, request));
    return;
  }
  event.respondWith(fromShell(request));
});
