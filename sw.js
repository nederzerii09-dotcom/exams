/* v154 — التطبيق من ذاكرة الجهاز أولًا (يفتح فورًا ويوفّر حصة الاستضافة)، والتحديث يصل عبر version.json:
   عند صدور إصدار جديد يمسح التطبيق الذاكرة ويحمّل النسخة الجديدة مرة واحدة. */
const C="app-v167.1224-0617";
self.addEventListener("install",e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(["./","./index.html"]).catch(()=>{})))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{const q=e.request;let u;try{u=new URL(q.url)}catch(_){return}
 if(q.method!=="GET"||u.origin!==self.location.origin||/(control|version)\.json$/.test(u.pathname))return;
 const nav=q.mode==="navigate"||/\.html$|\/$/.test(u.pathname);
 const net=()=>fetch(q,nav?{cache:"no-store"}:undefined).then(r=>{if(r&&r.ok){const cp=r.clone();caches.open(C).then(c=>{c.put(q,cp.clone());if(nav)c.put("./index.html",cp)}).catch(()=>{})}return r});
 if(nav&&!u.searchParams.has("v")){e.respondWith(caches.match("./index.html").then(r=>r||net()).catch(()=>net()));return}
 e.respondWith(net().catch(()=>caches.match(q).then(r=>r||caches.match("./index.html"))))});
