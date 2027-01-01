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
})))));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('perdolet-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
// The app asks for this when the person agrees to update.
self.addEventListener('message', (e) => { if (e.data === 'take over') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith('/app/') || url.pathname.endsWith('/version.json')) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, { ignoreSearch: true })).then((r) => r ?? fetch(e.request)));
});
