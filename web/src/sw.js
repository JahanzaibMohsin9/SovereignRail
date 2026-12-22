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

/**
 * Keep the newest page, for the next visit without a connection. Its files have
 * to be stored too. If one is missing, the page belongs to a newer build, which
 * brings a worker and a complete cache of its own.
 */
async function renew(cache, page) {
  const files = (await page.clone().text()).match(/\/assets\/[\w.-]+/g) || [];
  const kept = await Promise.all(files.map((f) => cache.match(f)));
  if (kept.length && kept.every(Boolean)) await cache.put("/", page);
}
/**
 * The newest copy if the network answers in time, or else the stored one. Only
 * this build's cache will do: the previous one still holds an older page.
 */
async function fresh(e, stored) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(stored, { ignoreSearch: true });
  const answer = fetch(e.request);
  e.waitUntil(
    answer
      .then((res) => stored === "/" && res.ok && renew(cache, res.clone()))
      .catch(() => {}),
  );
  if (!kept) return answer;
  const late = new Promise((resolve) => setTimeout(resolve, PATIENCE, kept));
  return Promise.race([
    answer.then((res) => (res.ok ? res : kept)).catch(() => kept),
    late,
  ]);
}
self.addEventListener("fetch", (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  // Names under /assets/ change with their content, so any stored copy is right,
  // also one from the previous build for a page that was opened before.
  if (url.pathname.startsWith("/assets/"))
    e.respondWith(caches.match(request).then((kept) => kept || fetch(request)));
  else if (request.mode === "navigate" && url.pathname === "/")
    e.respondWith(fresh(e, "/"));
  else if (FILES.includes(url.pathname)) e.respondWith(fresh(e, url.pathname));
});
