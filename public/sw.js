const scope = self.registration.scope;
const prefix = "yield-shell:" + scope + ":";
const cacheKey = prefix + "__REVISION__";
const files = __PRECACHE__;
const urls = new Set(files.map(file => new URL(file, scope).href));
const index = new URL("index.html",scope).href;
// Publish a complete shell only. Never store cross-origin responses or user data.
self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open(cacheKey);
  try {
    await cache.addAll([...urls].map(url=>new Request(url,{cache:"reload"})));
    const html = await (await cache.match(index)).text();
    for(const file of files.filter(f=>/^assets\/index-[^/]+\.css$/.test(f))) {
      if(!html.includes(file)) throw new Error("Inconsistent release");
    }
    if(!files.some(f=>f.endsWith(".js") && html.includes(f))) throw new Error("Missing entry");
    await self.skipWaiting();
  } catch (error) {
    await caches.delete(cacheKey);
    throw error;
  }
})()));
self.addEventListener("activate", event => event.waitUntil((async () => {
  const old = (await caches.keys()).filter(k=>k.startsWith(prefix) && k!==cacheKey);
  await Promise.all(old.slice(0,-1).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener("fetch", event => {
  const req=event.request;
  if(req.method!=="GET" || !req.url.startsWith(scope)) return;
  const path = req.url.split("?")[0];
  const key = req.mode==="navigate" && (path===scope || path===index) ? index : path;
  if(!urls.has(key) && !key.startsWith(scope+"assets/")) return;
  event.respondWith((async () => {
    const hit=await (await caches.open(cacheKey)).match(key);
    if(hit) return hit;
    if(key.startsWith(scope+"assets/")){
      for(const name of (await caches.keys()).filter(k=>k.startsWith(prefix))){
        const cached=await (await caches.open(name)).match(key);
        if(cached) return cached;
      }
    }
    return fetch(req);
  })());
});
