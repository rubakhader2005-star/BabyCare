"use strict";

// Only static app files and local fonts are cached. Care data stays in localStorage.
const scope = self.registration.scope;
const prefix = "babycare-shell:" + scope + ":";
const cacheName = prefix + "v5";
const files = [
  "index.html", "style.css", "script.js",
  "fonts/IBMPlexSansArabic-Regular.ttf", "fonts/IBMPlexSansArabic-SemiBold.ttf",
  "fonts/IBMPlexSansArabic-Bold.ttf"
].map(file => new URL(file, scope).href);

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  url.search = "";
  const file = url.href === scope ? files[0] : url.href;
  if (!files.includes(file)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(file) || fetch(event.request);
  })());
});
