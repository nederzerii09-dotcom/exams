/* عامل الخدمة · منصّة تحليل الاختبارات v128
   - الصفحة (index.html) تُجلب من الشبكة أولًا حتى يصل كل تحديث تنشره في GitHub، ومن النسخة المحفوظة عند انقطاع الإنترنت.
   - بقية ملفات التطبيق تُقدَّم من النسخة المحفوظة ثم تُحدَّث في الخلفية.
   - اسم الذاكرة يبدأ بـ exam-platform لأن التطبيق يحتفظ بهذه الذاكرة ويحذف غيرها. */
const CACHE = "exam-platform-v128";
const CORE = ["./", "./index.html", "./manifest.json", "./gap-engine.js", "./paper-gap.js", "./icon-192.png", "./icon-512.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^exam-platform/.test(k) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return;
  const page = r.mode === "navigate" || /\/(index\.html)?$/.test(u.pathname);
  if (page) {
    e.respondWith(fetch(r).then(res => { const c = res.clone(); caches.open(CACHE).then(x => x.put("./index.html", c)); return res; })
      .catch(() => caches.match("./index.html").then(m => m || caches.match("./"))));
    return;
  }
  e.respondWith(caches.match(r).then(m => {
    const net = fetch(r).then(res => { if (res && res.ok) { const c = res.clone(); caches.open(CACHE).then(x => x.put(r, c)); } return res; }).catch(() => m);
    return m || net;
  }));
});
