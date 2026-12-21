// =============================================================
// Seferi miyim? - servis çalışanı (ana ekrana ekleme + çevrimdışı kopya)
// Uygulamayı güncelleyip yüklerken ONBELLEK numarasını 1 artır.
// Harita karoları ve yol bilgileri burada saklanmaz.
// =============================================================

const ONBELLEK = 'seferi-miyim-v5';
const DOSYALAR = [
  './', 'index.html', 'style.css', 'app.js', 'sefer-hesap.js', 'mvt.js', 'yerlesim.js',
  'manifest.webmanifest', 'ikonlar/ikon-192.png', 'ikonlar/ikon-512.png',
];
const KUTUPHANE = [
  'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css',
  'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js',
];

self.addEventListener('install', olay => {
  olay.waitUntil(caches.open(ONBELLEK).then(o => Promise.all([
    o.addAll(DOSYALAR.map(d => new Request(d, { cache: 'reload' }))),
    o.addAll(KUTUPHANE.map(d => new Request(d, { mode: 'cors' }))).catch(() => {}),
  ])));
  self.skipWaiting();
});
self.addEventListener('activate', olay => {
  olay.waitUntil(caches.keys().then(adlar => Promise.all(adlar.filter(a => a.startsWith('seferi-miyim-') && a !== ONBELLEK).map(a => caches.delete(a)))));
  self.clients.claim();
});
self.addEventListener('fetch', olay => {
  if (olay.request.method !== 'GET') return;
  const url = new URL(olay.request.url);
  // Harita kütüphanesi: sürümü sabit, önce kayıtlı kopya
  if (KUTUPHANE.includes(url.href)) {
    olay.respondWith(caches.match(url.href).then(k => k || fetch(olay.request)));
    return;
  }
  // Kendi dosyalarımız: önce internet (en yeni sürüm), olmazsa kayıtlı kopya
  const kapsam = new URL(self.registration.scope);
  if (url.origin !== kapsam.origin || !url.pathname.startsWith(kapsam.pathname)) return;
  olay.respondWith(
    fetch(olay.request.url, { cache: 'no-cache' })
      .then(cevap => { if (cevap.ok) { const k = cevap.clone(); caches.open(ONBELLEK).then(o => o.put(olay.request, k)); } return cevap; })
      .catch(() => caches.match(olay.request)),
  );
});
