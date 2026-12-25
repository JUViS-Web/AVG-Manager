const CACHE_NAME = "avg-manager-shell-v125";
const APP_FILES = [
  "./",
  "./index.html",
  "./css/styles.css",
  "./css/dispatch-agent.css",
  "./js/config.js",
  "./js/supabase-client.js",
  "./js/app.js",
  "./js/network.js",
  "./js/timetable.js",
  "./js/special-timetable.js",
  "./js/dispatch-timeline.js",
  "./js/statusboard.js",
  "./js/control.js",
  "./js/radio.js",
  "./js/notices.js",
  "./js/operations.js",
  "./js/inbox.js",
  "./js/construction.js",
  "./js/staff.js",
  "./js/dispatch-agent.js",
  "./js/reports.js",
  "./manifest.json"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith("avg-manager-shell-") && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request, { cache: "no-store" });
      if (response && response.ok) {
        await cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      const cached = await cache.match(request);
      if (cached) return cached;
      if (request.mode === "navigate") {
        const fallback = await cache.match("./index.html");
        if (fallback) return fallback;
      }
      throw error;
    }
  })());
});
