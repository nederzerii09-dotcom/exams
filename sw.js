/* v153 — الشبكة أولًا: يصل كل تحديث فورًا، ويعمل التطبيق بلا إنترنت من آخر نسخة محفوظة */
const C="app-v153.1220-0123";
self.addEventListener("install",e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(["./","./index.html"]).catch(()=>{})))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{const q=e.request;let u;try{u=new URL(q.url)}catch(_){return}
 if(q.method!=="GET"||u.origin!==self.location.origin||/(control|version)\.json$/.test(u.pathname))return;
 e.respondWith(fetch(q,q.mode==="navigate"||/\.html$|\/$/.test(u.pathname)?{cache:"no-store"}:undefined).then(r=>{if(r&&r.ok){const cp=r.clone();caches.open(C).then(c=>c.put(q,cp)).catch(()=>{})}return r}).catch(()=>caches.match(q).then(r=>r||caches.match("./index.html"))))});
