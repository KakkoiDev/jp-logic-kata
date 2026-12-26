// Network first, so an update shows at once; the cache answers when offline or on a weak signal.
const CACHE = "jp-logic-kata-v13";
const FILES = ["./", "index.html", "styles.css", "app.js", "boot.js", "ai.js", "drill.js", "cards.js", "opinions.js", "furigana.js", "manifest.webmanifest", "icon.svg", "icon-180.png", "icon-192.png", "icon-512.png"];

self.addEventListener("install", (e) =>
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("jp-logic-kata-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())));
const PATIENCE = { navigate: 3000, other: 8000 }; // ms
let weakUntil = 0; // after one slow answer, the rest of the page comes from the cache too

const fromNetwork = (e) => fetch(e.request, { cache: "no-cache" }).then((res) => {
  if (res.ok) {
    const copy = res.clone();
    e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
  }
  return res;
});
const fromCache = (e) => caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true }));

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const kept = Date.now() < weakUntil && await fromCache(e);
    if (kept) return kept;
    const network = fromNetwork(e);
    network.catch(() => {}); // it may fail after the cache has answered
    const wait = e.request.mode === "navigate" ? PATIENCE.navigate : PATIENCE.other;
    const first = await Promise.race([network.catch(() => null), new Promise((done) => setTimeout(done, wait, null))]);
    if (first) return first;
    const hit = await fromCache(e);
    if (hit) weakUntil = Date.now() + 15000;
    return hit ?? network.catch(() => Response.error());
  })());
});
