const CACHE = "ronen-v21";
const SHELL = ["./", "index.html", "styles.css", "app.js", "bases.js", "codes.js", "sky.js", "manifest.json",
  "simple.html", "simple.css", "simple.js",
  "img/hero.jpg", "icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== "ronen-share").map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Network first (fresh forecasts and app updates), cache as offline fallback.
// "no-cache" makes the browser check GitHub every time instead of reusing a copy for up to
// 10 minutes, so a new version reaches phones on the next open.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Android "share to app": the Excel file is kept for simple.html, which reads it on the phone
  if (e.request.method === "POST" && url.origin === location.origin && url.pathname.endsWith("simple.html")) {
    e.respondWith((async () => {
      const form = await e.request.formData();
      const f = form.get("file");
      if (f) {
        const c = await caches.open("ronen-share");
        await c.put("shared.xlsx", new Response(f, { headers: { "X-Name": encodeURIComponent((f.name || "").replace(/\.xlsx$/i, "")) } }));
      }
      return Response.redirect("simple.html?shared=1", 303);
    })());
    return;
  }
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const fresh = e.request.mode === "navigate" ? fetch(e.request.url, { cache: "no-cache" }) : fetch(e.request, { cache: "no-cache" });
  e.respondWith(
    fresh.then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
