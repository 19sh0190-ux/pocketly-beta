const CACHE_NAME = "pocketly-v11";
const V = "?v=11";
const APP_SHELL = [
  "./",
  "./index.html",
  `./styles.css${V}`,
  `./finance.js${V}`,
  `./core.js${V}`,
  `./prices.js${V}`,
  `./ai-config.js${V}`,
  `./llm.js${V}`,
  `./decide.js${V}`,
  `./tools.js${V}`,
  `./assistant.js${V}`,
  `./decide-ui.js${V}`,
  `./app.js${V}`,
  "./manifest.json",
  "./icon.svg",
  "./fonts/inter-latin-variable.woff2",
  "./fonts/plus-jakarta-sans-latin-variable.woff2"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const requestUrl = new URL(event.request.url);
  const sameOrigin = requestUrl.origin === self.location.origin;
  if (!sameOrigin && requestUrl.protocol !== "https:") return;

  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request, { cache: "no-store" }).then((response) => {
      const copy = response.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
      return response;
    }).catch(async () => (await caches.match(event.request)) || (await caches.match("./index.html"))));
    return;
  }

  if (sameOrigin) {
    event.respondWith(fetch(event.request, { cache: "no-store" }).then((response) => {
      if (response.ok) caches.open(CACHE_NAME).then((cache) => cache.put(event.request, response.clone()));
      return response;
    }).catch(async () => {
      const cached = await caches.match(event.request);
      if (cached) return cached;
      throw new Error("This app asset is not available offline.");
    }));
    return;
  }

  event.respondWith(caches.match(event.request).then(async (cached) => {
    if (cached) return cached;
    try {
      const response = await fetch(event.request);
      if (response.ok || response.type === "opaque") {
        const cache = await caches.open(CACHE_NAME);
        cache.put(event.request, response.clone());
      }
      return response;
    } catch (error) {
      throw error;
    }
  }));
});
