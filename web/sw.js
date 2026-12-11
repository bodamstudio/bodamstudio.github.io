// Bodam Studio 서비스 워커 — 인터넷 없이도 열리게 (클라우드·AI 는 인터넷 필요)
const VER = 'bodam-__VER__';
const LIB = 'bodam-lib-v1';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon192.png', './icon512.png', './favicon.svg'];
const LIB_HOSTS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VER).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VER && k !== LIB).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // 페이지는 항상 새 버전 먼저 (업데이트가 바로 보이게), 안 되면 저장본
    if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('index.html')) {
      e.respondWith(fetch(req).then(r => { if (r.ok) { const c = r.clone(); caches.open(VER).then(x => x.put('./index.html', c)); } return r; })
        .catch(() => caches.match('./index.html', { ignoreSearch: true })));
      return;
    }
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(m => m || fetch(req).then(r => { if (r.ok) { const c = r.clone(); caches.open(VER).then(x => x.put(req, c)); } return r; })));
    return;
  }
  // 버전이 고정된 라이브러리·글꼴: 한 번 받으면 저장본 사용
  if (LIB_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.open(LIB).then(c => c.match(req).then(m => m || fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }))));
  }
});
