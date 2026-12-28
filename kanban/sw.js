// Minimal offline cache for the Reid Kanban app shell.
// Strategy: network-first for API calls AND for the HTML document itself
// (so a new deploy is picked up on the very next load instead of being
// stuck behind a stale cached index.html that points at old JS/CSS hashes).
// Cache-first with background refresh for everything else (hashed JS/CSS
// bundles, card images) — safe because Vite content-hashes those filenames,
// so a fresh index.html always points at genuinely new files.
// Bump this version whenever you want to force a hard cache reset for
// already-installed devices.
// v3: network-first HTML navigation, so link/data fixes reach devices
// immediately instead of waiting on a stale cached app shell.
const CACHE_NAME = "reid-kanban-v9";

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Never cache API calls — the order queue must always reflect live data.
  if (url.pathname.includes("/api/")) {
    return;
  }

  // The navigation request (the HTML document, e.g. "/") decides which
  // hashed JS/CSS bundle loads next — always go to the network for it so a
  // fresh deploy is visible on the very next load. Fall back to the cached
  // shell only when offline.
  if (request.mode === "navigate" || request.destination === "document") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()));
          }
          return response;
        })
        .catch(() => caches.open(CACHE_NAME).then((cache) => cache.match(request)))
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request).then((cached) => {
        const fetchPromise = fetch(request)
          .then((response) => {
            if (response && response.status === 200) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached);
        return cached || fetchPromise;
      })
    )
  );
});
