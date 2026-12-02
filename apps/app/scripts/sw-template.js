/* Aislo Service Worker – wird beim Build aus scripts/sw-template.js erzeugt. */
const VERSION = "__VERSION__";
const PRECACHE = __FILES__;
const APP_CACHE = `aislo-app-${VERSION}`;
const IMAGE_CACHE = "aislo-images";
const NAVIGATION_TIMEOUT_MS = 3000;

self.addEventListener("install", (event) => {
  // Alle Dateien dieser Version vorab laden, damit die App offline startet.
  // Kein skipWaiting: die neue Version übernimmt erst, wenn die App es sagt
  // (Knopf "Aktualisieren") oder alle Tabs geschlossen sind.
  event.waitUntil(caches.open(APP_CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith("aislo-app-") && k !== APP_CACHE).map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

/** Netz zuerst; hängt das Netz (Funkloch), nach kurzer Zeit die gespeicherte Seite. */
async function navigation(request) {
  const cache = await caches.open(APP_CACHE);
  const cached = await cache.match("/index.html");
  try {
    const network = fetch(request);
    const response = cached
      ? await Promise.race([
          network,
          new Promise((resolve) => setTimeout(() => resolve(cached), NAVIGATION_TIMEOUT_MS)),
        ])
      : await network;
    return response.ok || !cached ? response : cached;
  } catch {
    return cached ?? Response.error();
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = (await cache.match(request)) ?? (await caches.match(request));
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/api/uploads/")) {
    // Fotos ändern sich nie (neue ID je Foto): offline aus dem Speicher.
    event.respondWith(cacheFirst(request, IMAGE_CACHE));
    return;
  }
  // Daten nie zwischenspeichern: das macht die App selbst (inkl. Offline-Postausgang).
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(navigation(request));
    return;
  }
  event.respondWith(cacheFirst(request, APP_CACHE));
});
