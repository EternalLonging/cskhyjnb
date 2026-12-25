const CACHE_NAME = 'quiz-v57';
const SHELL_ASSETS = [
  '.','index.html','practice.html','style.css','manifest.json','3.png',
  'questions_linux_review.js?v=1',
  'questions_python_2024.js?v=2',
  'assets/vendor/katex/katex.min.css','assets/vendor/katex/katex.min.js','assets/vendor/supabase.js','assets/vendor/mammoth.browser.min.js',
  'questions_computer_org_choice.js','questions_computer_org_fill.js','questions.js','questions_xi_jinping.js','questions_professional_english.js','questions_professional_english_matching.js?v=1','questions_professional_english_translation.js?v=1','cet6-data.js','cet6-transcripts.js','cet6.js','config.js','utils.js','data.js','sync.js','state.js','ui.js','question-pdf.js?v=4','topic-manager.js','local-ai.js','manual.js','app.js',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(SHELL_ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (e.request.mode === 'navigate' && url.origin === self.location.origin) {
    e.respondWith(networkFirst(e.request, { revalidate: true }));
    return;
  }
  if (url.hostname === 'cdn.jsdelivr.net') { e.respondWith(networkFirst(e.request)); return; }
  if (url.hostname.includes('supabase.co')) return;
  if (url.pathname.includes('/assets/vendor/')) { e.respondWith(cacheFirst(e.request)); return; }
  if (/\/assets\/cet6\/.*\.mp3$/i.test(url.pathname)) { e.respondWith(fetch(e.request)); return; }
  if (url.pathname.includes('/assets/')) { e.respondWith(staleWhileRevalidate(e.request)); return; }
  e.respondWith(cacheFirst(e.request));
});
async function cacheFirst(req) {
  const c = await caches.match(req); if (c) return c;
  try { const r = await fetch(req); if (r.ok) { const cache = await caches.open(CACHE_NAME); cache.put(req, r.clone()); } return r; }
  catch(_) { return new Response('', {status:408}); }
}
async function networkFirst(req, { revalidate = false } = {}) {
  let response;
  try {
    response = await fetch(req, revalidate ? { cache: 'no-cache' } : undefined);
  } catch (_) {
    const cached = await caches.match(req, { ignoreSearch: revalidate });
    return cached || new Response('', { status: 408 });
  }
  if (response.ok) {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(req, response.clone());
    } catch (_) {}
  }
  return response;
}
async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE_NAME); const c = await cache.match(req);
  fetch(req).then(r => { if (r.ok) cache.put(req, r.clone()); }).catch(()=>{});
  return c || fetch(req);
}
