/* منصّة تحليل الاختبارات v110 — يعمل دون إنترنت بعد أول فتح (عند الاستضافة على https) */
const C="exam-platform-v113";
const CORE=["./","./index.html","./manifest.json","./icon-192.png","./icon-512.png"];
const LIBS=["https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js","https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(CORE).catch(()=>{}).then(()=>Promise.all(LIBS.map(u=>fetch(u,{mode:"no-cors"}).then(r=>c.put(u,r)).catch(()=>{}))))).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{const q=e.request;if(q.method!=="GET")return;const u=q.url;
 if(/control\.json|raw\.githubusercontent|gist\.githubusercontent|pollinations|supabase\.co/.test(u))return;
 if(/cdnjs\.cloudflare|cdn\.jsdelivr|unpkg\.com|fonts\.(googleapis|gstatic)/.test(u)){e.respondWith(caches.open(C).then(c=>c.match(q).then(m=>m||fetch(q).then(r=>{c.put(q,r.clone()).catch(()=>{});return r}))));return}
 e.respondWith(fetch(q).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(q,cp)).catch(()=>{});return r}).catch(()=>caches.match(q).then(m=>m||caches.match("./index.html"))))});
