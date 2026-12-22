// Service worker. It stores the whole app on the first visit, so every page
// opens without a connection. It never stores anything from the ledger.
const FILES = __FILES__;
const CACHE = "sovereignrail-__VERSION__";
// On a weak signal, the stored copy is shown after this long.
const PATIENCE = 4000;

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))),
      )
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      // A page opened before an update may still need the previous copy.
      const old = (await caches.keys()).filter((k) => k !== CACHE).slice(0, -1);
      await Promise.all(old.map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

/** The newest copy if the network answers in time, or else the stored one. */
async function fresh(request, stored) {
  const kept = await caches.match(stored, { ignoreSearch: true });
  if (!kept) return fetch(request);
  const late = new Promise((resolve) => setTimeout(resolve, PATIENCE, kept));
  return Promise.race([
    fetch(request)
      .then((res) => (res.ok ? res : kept))
      .catch(() => kept),
    late,
  ]);
}
self.addEventListener("fetch", (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  // Names under /assets/ change with their content, so a stored one is current.
  if (url.pathname.startsWith("/assets/"))
    e.respondWith(caches.match(request).then((kept) => kept || fetch(request)));
  else if (request.mode === "navigate" && url.pathname === "/")
    e.respondWith(fresh(request, "/"));
  else if (FILES.includes(url.pathname))
    e.respondWith(fresh(request, url.pathname));
});
