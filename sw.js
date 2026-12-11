const PREFIX = "suivi-sportif-shell-";
const CACHE = PREFIX + "2.1.0";
const SHELL = [
  "./", "./index.html", "./manifest.webmanifest", "./icons/app-192.png",
  "./icons/app-512.png", "./icons/maskable-512.png",
  "./app/main.mjs", "./app/data.mjs", "./app/training.mjs", "./app/timers.mjs",
  "./app/sync.mjs", "./app/styles.css", "./app/barlow-condensed-600.woff2",
  "./app/barlow-condensed-700.woff2", "./app/source-sans-3.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) =>
    cache.addAll(SHELL.map((url) => new Request(url, {cache:"reload"})))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(PREFIX) && key !== CACHE)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("message", (event) => {
  if (event.data === "activate-update") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  const scope = self.registration.scope;
  const shell = SHELL.find((item) => new URL(item, scope).href === url.origin + url.pathname);
  if (!shell) return;
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    return await cache.match(shell) ?? fetch(event.request);
  }));
});
