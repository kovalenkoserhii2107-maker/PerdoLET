// Keeps the whole app on the phone so it opens at once and without internet.
// tools/build-web.sh fills in the version and the list of files.
const BUILD = '__BUILD__';
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `perdolet-${VERSION}`;

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => Promise.all(FILES.map(async (f) => {
  const r = await fetch(`${f}?v=${BUILD}`, { cache: 'reload' });
  if (!r.ok) throw new Error(f);
  await c.put(f, r);
}))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('perdolet-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith('/app/') || url.pathname.endsWith('/version.json')) return;
  const build = url.searchParams.get('v');
  if (build && build !== BUILD) return; // a page of another version: the server still has its files
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, { ignoreSearch: true })).then((r) => r ?? fetch(e.request)));
});
