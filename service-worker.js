// Service Worker - Quran PWA v3
const CACHE = "quran-v3";
const STATIC = ["/", "/index.html", "/styles/main.css", "/js/app.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(STATIC).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names.filter((n) => n !== CACHE).map((n) => caches.delete(n)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);

  // Skip non-GET
  if (e.request.method !== "GET") return;

  // Cache-first for our static app files
  if (url.origin === location.origin) {
    e.respondWith(
      caches.match(e.request).then((cached) => {
        const network = fetch(e.request)
          .then((res) => {
            if (res.ok)
              caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
            return res;
          })
          .catch(() => cached || new Response("Offline", { status: 503 }));
        return cached || network;
      }),
    );
    return;
  }

  // Network-first with cache fallback for Quran API
  if (
    url.hostname.includes("alquran") ||
    url.hostname.includes("islamic.network")
  ) {
    e.respondWith(
      fetch(e.request, { signal: AbortSignal.timeout(12000) })
        .then((res) => {
          if (res.ok)
            caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
          return res;
        })
        .catch(() => caches.match(e.request)),
    );
  }
});
