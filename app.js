// =============================================================
// Seferi miyim? - harita ve ekran
// Yollar: OSRM (OpenStreetMap yol tarifi). Adres: Nominatim (OpenStreetMap).
// Harita: OpenFreeMap sokak haritası + isteğe bağlı Esri uydu görüntüsü.
// =============================================================

(function () {
  const S = window.Sefer, Y = window.Yerlesim;
  const $ = id => document.getElementById(id);
  const sayi = (x, b) => x.toLocaleString('tr-TR', { minimumFractionDigits: b, maximumFractionDigits: b });
  const km = m => sayi(m / 1000, m < 10000 ? 1 : 1);

  // ---------- Harita ----------
  const harita = new maplibregl.Map({
    container: 'harita',
    style: 'https://tiles.openfreemap.org/styles/liberty',
    center: [32.5, 39.5], zoom: 5, maxPitch: 0, pitchWithRotate: false, touchPitch: false,
    attributionControl: false,
  });
  harita.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Yol: Valhalla · OSRM · Adres: Nominatim' }), 'bottom-left');
  harita.touchZoomRotate.disableRotation();
  harita.dragRotate.disable();

  let hazir = false;
  const bos = { type: 'FeatureCollection', features: [] };
  harita.on('load', () => {
    const k = document.querySelector('.maplibregl-ctrl-attrib');
    if (k) k.classList.remove('maplibregl-compact-show');
    // Uydu katmanı, yazıların altında
    const ilkYazi = (harita.getStyle().layers.find(l => l.type === 'symbol') || {}).id;
    harita.addSource('uydu', {
      type: 'raster', tileSize: 256, maxzoom: 19,
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      attribution: 'Uydu: Esri, Maxar, Earthstar Geographics',
    });
    harita.addLayer({ id: 'uydu', type: 'raster', source: 'uydu', layout: { visibility: 'none' } }, ilkYazi);
    // İl / ilçe sınırları: sadece bilgi için ince kesik çizgi (hesaba katılmaz; fıkhen ölçü son evlerdir)
    const sinir = lv => ['all', ['==', ['get', 'admin_level'], lv], ['!=', ['get', 'maritime'], 1]];
    harita.addLayer({ id: 'ilce-sinir', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary', minzoom: 8, filter: sinir(6),
      layout: { 'line-join': 'round' }, paint: { 'line-color': '#a43cff', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.4, 14, 3], 'line-dasharray': [3, 2], 'line-opacity': 1 } }, ilkYazi);
    harita.addLayer({ id: 'il-sinir', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary', minzoom: 5, filter: sinir(4),
      layout: { 'line-join': 'round' }, paint: { 'line-color': '#8a2be2', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1, 14, 3], 'line-dasharray': [4, 2], 'line-opacity': 0.9 } }, ilkYazi);

    harita.addSource('rotalar', { type: 'geojson', data: bos });
    harita.addSource('secili', { type: 'geojson', data: bos });
    harita.addSource('seferParca', { type: 'geojson', data: bos });
    const yuvarlak = { 'line-cap': 'round', 'line-join': 'round' };
    harita.addLayer({ id: 'rota-diger', type: 'line', source: 'rotalar', layout: yuvarlak, paint: { 'line-color': '#9aa7bd', 'line-width': 7, 'line-opacity': 0.5 } });
    harita.addLayer({ id: 'rota-golge', type: 'line', source: 'secili', layout: yuvarlak, paint: { 'line-color': '#0b1a2e', 'line-width': 11, 'line-opacity': 0.5 } });
    harita.addLayer({ id: 'rota-secili', type: 'line', source: 'secili', layout: yuvarlak, paint: { 'line-color': '#2f80ff', 'line-width': 7 } });
    harita.addLayer({ id: 'sefer-parca', type: 'line', source: 'seferParca', layout: yuvarlak, paint: { 'line-color': '#ffc83d', 'line-width': 7 } });
    hazir = true;
    ciz();
  });

  // ---------- Durum ----------
  // Her bacak (gidiş / dönüş) kendi yollarını ve işaretlerini tutar
  // araNoktalar: yolu çekerek eklenen noktalar { p, bolum } (bolum = kaçıncı uğrak yerinden sonra)
  const yeniBacak = () => ({ bas: null, son: null, duraklar: [], araNoktalar: [], rotalar: [], secili: 0, istek: 0 });
  const bacaklar = { gidis: yeniBacak(), donus: yeniBacak() };
  let aktif = 'gidis';
  const B = () => bacaklar[aktif];
  // Ekrandaki yer listesi: ilki başlangıç (🏠), sonuncusu varış (🏁), aradakiler uğrak yerleri
  const yerler = [{ p: null, ad: '' }, { p: null, ad: '' }];
  const EN_COK_DURAK = 8;

  // ---------- İşaretler ----------
  const elem = (sinif, html) => { const d = document.createElement('div'); d.className = sinif; d.innerHTML = html; return d; };
  const isBas = new maplibregl.Marker({ element: elem('isaret bas', '🏠'), draggable: true });
  const isSon = new maplibregl.Marker({ element: elem('isaret son', '🏁'), draggable: true });
  const isSonEv = new maplibregl.Marker({ element: elem('ev-isaret', '<span>Son ev</span>'), draggable: true, anchor: 'bottom' });
  const isIlkEv = new maplibregl.Marker({ element: elem('ev-isaret', '<span>İlk ev</span>'), draggable: true, anchor: 'bottom' });
  let araIsaretleri = [], durakIsaretleri = [];
  const eklenmis = new Set();
  const goster = (m, lngLat) => { m.setLngLat(lngLat); if (!eklenmis.has(m)) { m.addTo(harita); eklenmis.add(m); } };
  const gizle = m => { if (eklenmis.has(m)) { m.remove(); eklenmis.delete(m); } };

  // Başlangıç ve varış sürüklenince yol yeniden hesaplanır
  // (🏠 hep evinde, 🏁 hep varacağın yerde durur; dönüşte de)
  isBas.on('dragend', () => { const p = isBas.getLngLat(); noktaAyarla(0, [p.lng, p.lat], null); });
  isSon.on('dragend', () => { const p = isSon.getLngLat(); noktaAyarla(yerler.length - 1, [p.lng, p.lat], null); });

  // Son ev / ilk ev işaretleri yolun üstünde kayar
  function evSurukle(isaret, alan) {
    isaret.on('drag', () => {
      const r = B().rotalar[B().secili]; if (!r) return;
      const p = isaret.getLngLat();
      const y = S.yakinYer(r.yol, r.bir, [p.lng, p.lat]);
      let s = y.s;
      if (alan === 'sonEv') s = Math.min(s, r.ilkEv - 50); else s = Math.max(s, r.sonEv + 50);
      r[alan] = s; r.elle = true;
      isaret.setLngLat(S.noktaAt(r.yol, r.bir, s));
      seferParcaCiz(); sonucYaz(); yollariYaz();
    });
  }
  evSurukle(isSonEv, 'sonEv');
  evSurukle(isIlkEv, 'ilkEv');

  // ---------- Çizim ----------
  function ciz() {
    if (!hazir) return;
    const b = B(), g = bacaklar.gidis;
    if (g.bas) goster(isBas, g.bas); else gizle(isBas);
    if (g.son) goster(isSon, g.son); else gizle(isSon);
    harita.getSource('rotalar').setData({
      type: 'FeatureCollection',
      features: b.rotalar.map((r, i) => ({ type: 'Feature', properties: { i }, geometry: { type: 'LineString', coordinates: r.yol } })).filter(f => f.properties.i !== b.secili),
    });
    const r = b.rotalar[b.secili];
    harita.getSource('secili').setData(r ? { type: 'Feature', geometry: { type: 'LineString', coordinates: r.yol } } : bos);
    seferParcaCiz();
    // Uğrak yerleri: numaralı işaretler, sürüklenebilir
    durakIsaretleri.forEach(m => m.remove());
    durakIsaretleri = [];
    yerler.forEach((y, i) => {
      if (i === 0 || i === yerler.length - 1 || !y.p) return;
      const m = new maplibregl.Marker({ element: elem('isaret durak', String(i)), draggable: true }).setLngLat(y.p).addTo(harita);
      m.on('dragend', () => { const q = m.getLngLat(); noktaAyarla(yerler.indexOf(y), [q.lng, q.lat], null); });
      durakIsaretleri.push(m);
    });
    araIsaretleri.forEach(m => m.remove());
    araIsaretleri = b.araNoktalar.map((a, i) => {
      const m = new maplibregl.Marker({ element: elem('ara-nokta', ''), draggable: true }).setLngLat(a.p).addTo(harita);
      m.on('dragend', () => { const q = m.getLngLat(); B().araNoktalar[i].p = [q.lng, q.lat]; yolHesapla(aktif); });
      m.getElement().addEventListener('click', e => { e.stopPropagation(); B().araNoktalar.splice(i, 1); yolHesapla(aktif); });
      return m;
    });
    $('btnSifirla').hidden = !b.araNoktalar.length;
  }

  function seferParcaCiz() {
    if (!hazir) return;
    const r = B().rotalar[B().secili];
    if (!r || r.sonEv == null) { harita.getSource('seferParca').setData(bos); gizle(isSonEv); gizle(isIlkEv); return; }
    const parca = [S.noktaAt(r.yol, r.bir, r.sonEv)];
    r.yol.forEach((p, i) => { if (r.bir[i] > r.sonEv && r.bir[i] < r.ilkEv) parca.push(p); });
    parca.push(S.noktaAt(r.yol, r.bir, r.ilkEv));
    harita.getSource('seferParca').setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: parca } });
    goster(isSonEv, parca[0]);
    goster(isIlkEv, parca[parca.length - 1]);
  }

  // ---------- Yol tarifi (OSRM) ----------
  const YOL_SUNUCU = ['https://routing.openstreetmap.de/routed-car/route/v1/driving/', 'https://router.project-osrm.org/route/v1/driving/'];
  async function osrm(noktalar, alternatif) {
    const yol = noktalar.map(p => p[0].toFixed(6) + ',' + p[1].toFixed(6)).join(';');
    const ek = '?overview=full&geometries=geojson' + (alternatif ? '&alternatives=3' : '');
    let son = null;
    for (const s of YOL_SUNUCU) {
      try {
        const c = await fetch(s + yol + ek);
        const j = await c.json();
        if (j.code === 'Ok') return j.routes;
        son = j.code;
        if (j.code === 'NoRoute') break;
      } catch (x) { son = x.message; }
    }
    throw new Error(son || 'yol bulunamadı');
  }

  // ---------- Yol seçenekleri (Valhalla): paralı ve parasız yollar ayrı ayrı ----------
  const VALHALLA = 'https://valhalla1.openstreetmap.de/route';
  function polylineAc(yazi) { // Valhalla 'polyline6' çizgisini [boylam, enlem] listesine açar
    const yol = []; let i = 0, en = 0, boy = 0;
    const sayi = () => { let s = 0, k = 0, b; do { b = yazi.charCodeAt(i++) - 63; s |= (b & 31) << k; k += 5; } while (b >= 32); return s & 1 ? ~(s >> 1) : s >> 1; };
    while (i < yazi.length) { en += sayi(); boy += sayi(); yol.push([boy / 1e6, en / 1e6]); }
    return yol;
  }
  // Büyük paralı köprüler (açıklığın ortası, [boylam, enlem]); "köprüsüz" yol bunları atlar
  const KOPRULER = [
    { ad: 'Osmangazi Köprüsü', p: [29.5152, 40.7465] },
    { ad: '15 Temmuz Şehitler Köprüsü', p: [29.0345, 41.0454] },
    { ad: 'Fatih Sultan Mehmet Köprüsü', p: [29.0610, 41.0910] },
    { ad: 'Yavuz Sultan Selim Köprüsü', p: [29.1123, 41.2027] },
    { ad: '1915 Çanakkale Köprüsü', p: [26.6410, 40.3420] },
  ];
  const koprudeMi = (k, q) => Math.abs(q[0] - k.p[0]) < 0.006 && Math.abs(q[1] - k.p[1]) < 0.004;
  const kutu = k => { const [x, y] = k.p; return [[x - 0.006, y - 0.004], [x + 0.006, y - 0.004], [x + 0.006, y + 0.004], [x - 0.006, y + 0.004], [x - 0.006, y - 0.004]]; };

  async function valhalla(noktalar, parasiz, atla) {
    const ikili = noktalar.length === 2;
    const istek = {
      locations: noktalar.map(p => ({ lat: p[1], lon: p[0] })),
      costing: 'auto', costing_options: { auto: { use_tolls: parasiz ? 0 : 0.5 } },
      directions_type: 'none', units: 'kilometers',
    };
    if (atla) { istek.exclude_polygons = atla.map(kutu); istek.costing_options.auto.use_ferry = 0; } // köprüsüz (feribotsuz)
    if (ikili) istek.alternates = parasiz || atla ? 1 : 2;
    const ks = new AbortController(); const sure = setTimeout(() => ks.abort(), 15000);
    try {
      const c = await fetch(VALHALLA + '?json=' + encodeURIComponent(JSON.stringify(istek)), { signal: ks.signal });
      const j = await c.json();
      if (!j.trip) throw new Error(j.error || 'yol yok');
      return [j.trip, ...(j.alternates || []).map(a => a.trip)].map(t => ({
        yol: t.legs.flatMap((l, k) => { const y = polylineAc(l.shape); return k ? y.slice(1) : y; }),
        paralı: !!t.summary.has_toll, feribot: !!t.summary.has_ferry, sure: t.summary.time, koprusuz: !!atla,
      }));
    } finally { clearTimeout(sure); }
  }
  // Önce Valhalla (paralı/parasız bilgisiyle), olmazsa OSRM
  async function yolSecenekleri(liste, cekili) {
    if (!cekili) {
      const [normal, parasiz] = await Promise.allSettled([valhalla(liste, false), valhalla(liste, true)]);
      const hepsi = [...(normal.value || []), ...(parasiz.value || [])];
      hepsi.forEach(r => { r.kopru = KOPRULER.filter(k => r.yol.some(q => koprudeMi(k, q))).map(k => k.ad); });
      // Yol büyük bir köprüden geçiyorsa: otobanı da kullanan ama köprüden geçmeyen bir yol daha iste
      const gecilen = KOPRULER.filter(k => hepsi.some(r => r.kopru.includes(k.ad)));
      if (gecilen.length) {
        try {
          const ks = await valhalla(liste, false, gecilen);
          ks.forEach(r => { r.kopru = KOPRULER.filter(k => r.yol.some(q => koprudeMi(k, q))).map(k => k.ad); });
          hepsi.push(...ks.filter(r => !r.kopru.length));
        } catch (x) { /* köprüsüz yol bulunamadı, önemli değil */ }
      }
      const secilen = [];
      for (const r of hepsi) {
        r.bir = S.birikimli(r.yol); r.toplam = r.bir[r.bir.length - 1];
        // Aynı yol iki kez gelmesin: uzunluk %1,5 içinde ve paralılığı aynıysa aynı sayılır
        if (secilen.some(x => x.paralı === r.paralı && Math.abs(x.toplam - r.toplam) < x.toplam * 0.015)) continue;
        secilen.push(r);
      }
      // En çok 5 yol; köprüsüz yol varsa listeden düşmesin
      const ks = secilen.find(r => r.koprusuz);
      let son = secilen.slice(0, 5);
      if (ks && !son.includes(ks)) son = [...son.slice(0, 4), ks];
      if (son.length) return son;
    }
    const os = await osrm(liste, liste.length === 2);
    return os.slice(0, 3).map(r => { const yol = r.geometry.coordinates; const bir = S.birikimli(yol); return { yol, bir, toplam: bir[bir.length - 1], paralı: null, sure: r.duration }; });
  }

  // Yolun geçeceği noktalar sırayla: başlangıç, (çekme noktaları, uğrak yeri)..., varış
  function yolNoktalari(b) {
    const liste = [b.bas];
    for (let k = 0; k <= b.duraklar.length; k++) {
      b.araNoktalar.filter(a => a.bolum === k).forEach(a => liste.push(a.p));
      if (k < b.duraklar.length) liste.push(b.duraklar[k]);
    }
    liste.push(b.son);
    return liste;
  }

  async function yolHesapla(ad) {
    const b = bacaklar[ad];
    if (!b.bas || !b.son) { ciz(); sonucYaz(); return; }
    const no = ++b.istek;
    $('alt').hidden = false;
    if (ad === aktif) {
      $('hukumBaslik').textContent = '🛣️ Yol hesaplanıyor…';
      $('hukumDetay').textContent = '';
      $('hukum').className = '';
      $('yollar').replaceChildren();
    }
    let rotalar;
    try {
      const liste = yolNoktalari(b);
      rotalar = await yolSecenekleri(liste, b.araNoktalar.length > 0);
    } catch (x) {
      if (no !== b.istek) return;
      b.rotalar = [];
      if (ad !== aktif) return;
      ciz();
      $('hukumBaslik').textContent = '😕 Yol bulunamadı';
      $('hukumDetay').textContent = 'Bu iki nokta arasında araba yolu bulunamadı ya da yol servisine ulaşılamadı. Noktaları değiştirip tekrar dene.';
      return;
    }
    if (no !== b.istek) return;
    b.rotalar = rotalar.map(r => ({ ...r, sonEv: null, ilkEv: null, tahmin: 'bekliyor', elle: false }));
    b.secili = 0;
    if (ad === aktif) { ciz(); yollariYaz(); sonucYaz(); }
    // Son ev / ilk ev tahmini, her yol için sırayla
    for (const r of b.rotalar) {
      if (no !== b.istek) return;
      r.tahmin = 'hesaplaniyor';
      if (ad === aktif) { yollariYaz(); sonucYaz(); }
      try {
        const [bas, son] = await Promise.all([Y.kenarBul(r.yol, r.bir, false), Y.kenarBul(r.yol, r.bir, true)]);
        if (no !== b.istek) return;
        if (!r.elle) {
          r.sonEv = bas.s; r.ilkEv = Math.max(son.s, bas.s + 50);
          r.tahmin = bas.bulundu && son.bulundu ? 'tamam' : 'kismen';
          r.basBulundu = bas.bulundu; r.sonBulundu = son.bulundu;
        }
      } catch (x) {
        if (!r.elle) { r.sonEv = 0; r.ilkEv = r.toplam; r.tahmin = 'hata'; }
      }
      if (ad === aktif) { seferParcaCiz(); yollariYaz(); sonucYaz(); }
    }
  }

  // ---------- Yol seçimi ve yolu sürükleme ----------
  harita.on('click', 'rota-diger', e => {
    if (secimModu) return;
    const i = e.features[0].properties.i;
    B().secili = i;
    ciz(); yollariYaz(); sonucYaz();
  });
  harita.on('mouseenter', 'rota-secili', () => { harita.getCanvas().style.cursor = 'grab'; });
  harita.on('mouseleave', 'rota-secili', () => { harita.getCanvas().style.cursor = ''; });

  // Seçili yolun üstüne bas ve çek: ara nokta ekler, yol oradan geçer
  let cekme = null;
  function cekmeBasla(e) {
    if (secimModu || (e.points && e.points.length > 1) || (e.originalEvent.touches && e.originalEvent.touches.length > 1)) return;
    const r = B().rotalar[B().secili]; if (!r) return;
    e.preventDefault();
    const y = S.yakinYer(r.yol, r.bir, [e.lngLat.lng, e.lngLat.lat]);
    cekme = { s: y.s, isaret: new maplibregl.Marker({ element: elem('ara-nokta cekiliyor', '') }).setLngLat(e.lngLat).addTo(harita), oynadi: false };
  }
  function cekmeHareket(e) {
    if (!cekme) return;
    cekme.isaret.setLngLat(e.lngLat);
    cekme.oynadi = true;
  }
  function cekmeBitir(e) {
    if (!cekme) return;
    const c = cekme; cekme = null;
    c.isaret.remove();
    if (!c.oynadi) return;
    const p = c.isaret.getLngLat();
    const b = B(), r = b.rotalar[b.secili];
    // Yeni nokta hangi iki uğrak yeri arasında? Sonra o parçadaki noktalar arasında doğru sıraya koy
    const bolum = b.duraklar.filter(q => S.yakinYer(r.yol, r.bir, q).s < c.s).length;
    let yer = b.araNoktalar.findIndex(a => a.bolum > bolum || (a.bolum === bolum && S.yakinYer(r.yol, r.bir, a.p).s > c.s));
    if (yer < 0) yer = b.araNoktalar.length;
    b.araNoktalar.splice(yer, 0, { p: [p.lng, p.lat], bolum });
    ipucu('Yol yeni noktadan geçecek şekilde hesaplanıyor. Beyaz noktaya dokunursan silinir.', 5000);
    yolHesapla(aktif);
  }
  harita.on('mousedown', 'rota-secili', cekmeBasla);
  harita.on('touchstart', 'rota-secili', cekmeBasla);
  harita.on('mousemove', cekmeHareket);
  harita.on('touchmove', cekmeHareket);
  harita.on('mouseup', cekmeBitir);
  harita.on('touchend', cekmeBitir);

  // ---------- Yazılar ----------
  function rotaKm(r) { return r.sonEv == null ? null : (r.ilkEv - r.sonEv); }

  function sureYaz(sn) { const d = Math.round(sn / 60); return d < 60 ? d + ' dk' : Math.floor(d / 60) + ' sa ' + (d % 60) + ' dk'; }

  function yollariYaz() {
    const b = B(), kutu = $('yollar');
    kutu.replaceChildren();
    b.rotalar.forEach((r, i) => {
      const d = document.createElement('button');
      d.className = 'yol' + (i === b.secili ? ' secili' : '');
      const m = rotaKm(r);
      let durum;
      if (m == null) durum = '<span class="bekle">…</span>';
      else durum = m >= S.SINIR_KM * 1000 ? '<span class="evet">✔ Seferî</span>' : '<span class="hayir">✖ Değil</span>';
      d.innerHTML = '<b>' + (b.araNoktalar.length ? 'Senin yolun' : 'Yol ' + (i + 1)) + '</b>' +
        '<small>' + (m == null ? km(r.toplam) + ' km (evden eve)' : km(m) + ' km') + (r.sure ? ' · ' + sureYaz(r.sure) : '') + '</small>' +
        (r.paralı == null ? '' : r.paralı ? '<span class="ucret parali">💰 Paralı yol var</span>' : '<span class="ucret">🆓 Parasız</span>') +
        (r.feribot ? '<span class="ucret">⛴️ Feribot</span>' : '') +
        (r.kopru && r.kopru.length ? '<span class="ucret">🌉 ' + r.kopru.join(', ').replace(/ Köprüsü/g, '') + '</span>' : r.koprusuz ? '<span class="ucret">🚫🌉 Köprüsüz</span>' : '') + durum;
      d.onclick = () => { b.secili = i; ciz(); yollariYaz(); sonucYaz(); };
      kutu.append(d);
    });
  }

  function sonucYaz() {
    const b = B(), r = b.rotalar[b.secili];
    const baslik = $('hukumBaslik'), detay = $('hukumDetay'), kutu = $('hukum');
    if (!b.bas || !b.son) { $('alt').hidden = !b.rotalar.length; return; }
    if (!r) return;
    const m = rotaKm(r);
    if (m == null) {
      kutu.className = '';
      baslik.textContent = '🏘️ Son ev / ilk ev aranıyor…';
      detay.textContent = 'Evden eve ' + km(r.toplam) + ' km. Şehrin evlerinin nerede bittiğine haritadan bakılıyor.';
      return;
    }
    const kalisAz = $('secKalis').value === 'az';
    const h = S.hukum(m / 1000, aktif === 'donus' ? true : kalisAz);
    kutu.className = h.seferi ? 'evet' : 'hayir';
    if (aktif === 'gidis') {
      if (!h.seferi) baslik.textContent = '✖ Bu yoldan seferî değilsin';
      else if (h.oradaSeferi) baslik.textContent = '✔ Bu yoldan gidersen SEFERÎSİN';
      else baslik.textContent = '✔ Yolda seferîsin, varınca mukimsin';
    } else {
      baslik.textContent = h.seferi ? '✔ Dönüşte bu yoldan SEFERÎSİN' : '✖ Dönüşte bu yoldan seferî değilsin';
    }
    const satirlar = [];
    satirlar.push('Son evden ilk eve: <b>' + km(m) + ' km</b> (sınır 90 km)' + (h.seferi ? '' : ' · <b>' + km(S.SINIR_KM * 1000 - m) + ' km eksik</b>'));
    satirlar.push('Evden eve: ' + km(r.toplam) + ' km');
    if (h.seferi && aktif === 'gidis' && !kalisAz) satirlar.push('Orada 15 gün ya da fazla kalacağın için, vardığında namazlarını tam kılarsın.');
    if (aktif === 'gidis' && b.duraklar.length) satirlar.push('📍 ' + b.duraklar.length + ' uğrak yeri dahil, yolun tamamı sayıldı. Bir uğrak yerinde 15 gün ya da fazla kalırsan orada mukim olursun.');
    if (aktif === 'donus' && bacaklar.gidis.duraklar.length) satirlar.push('Dönüş, uğrak yerlerine girmeden doğrudan evine giden yol olarak hesaplandı.');
    if (h.seferi) satirlar.push('Öğle, ikindi ve yatsının farzını 2 rekât kılarsın. Yola çıkarken o yere gitmeye niyet etmiş olmalısın.');
    if (r.elle) satirlar.push('✋ Son ev / ilk ev elle ayarlandı.');
    else if (r.tahmin === 'tamam') satirlar.push('🔶 Son ev / ilk ev haritadaki binalara göre tahmin edildi. Doğru değilse turuncu işaretleri kaydır.');
    else if (r.tahmin === 'kismen') satirlar.push('⚠️ ' + (!r.basBulundu ? 'Başlangıçta' : 'Varışta') + ' haritada ev bulunamadı; o uç evin kendisi alındı. Uyduya geçip turuncu işareti doğru yere kaydır.');
    else if (r.tahmin === 'hata') satirlar.push('⚠️ Bina bilgisi indirilemedi; evden eve mesafe kullanıldı. Turuncu işaretleri elle yerleştir.');
    detay.innerHTML = satirlar.map(s => '<p>' + s + '</p>').join('');
  }

  // ---------- Noktalar ----------
  // i: yerler listesindeki sıra (0 = başlangıç, son = varış)
  function noktaAyarla(i, p, ad) {
    const y = yerler[i]; if (!y) return;
    y.p = p;
    if (ad != null) y.ad = ad;
    else {
      y.ad = '📌 Haritadan seçildi';
      tersAdres(p).then(a => { if (a && y.p === p) { y.ad = a; if (y.girdi) y.girdi.value = a; } });
    }
    if (y.girdi) y.girdi.value = y.ad;
    yerlerDegisti(p);
  }

  // Yer listesi değişti: gidiş/dönüşü yeniden kur, yolu yeniden hesapla
  function yerlerDegisti(odak) {
    const g = bacaklar.gidis, d = bacaklar.donus;
    g.bas = yerler[0].p; g.son = yerler[yerler.length - 1].p;
    g.duraklar = yerler.slice(1, -1).map(y => y.p).filter(Boolean);
    // Dönüş: varıştan doğrudan eve
    d.bas = g.son; d.son = g.bas; d.duraklar = [];
    g.araNoktalar = []; d.araNoktalar = [];
    g.rotalar = []; d.rotalar = [];
    g.istek++; d.istek++;
    yerleriYaz();
    ciz();
    if (g.bas && g.son) {
      yolHesapla('gidis').then(() => { if (aktif === 'gidis') tumunuGoster(); });
      if ($('kutuDonus').checked) yolHesapla('donus');
    } else {
      $('alt').hidden = true;
      if (odak) harita.flyTo({ center: odak, zoom: Math.max(harita.getZoom(), 13) });
    }
  }

  // ---------- Yer satırları (🏠, uğrak yerleri, 🏁) ----------
  const dugme = (yazi, baslik, sinif) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = yazi; b.title = baslik; b.setAttribute('aria-label', baslik);
    if (sinif) b.className = sinif;
    return b;
  };
  const sonucListesi = $('sonuclar');
  function yerleriYaz() {
    const kutu = $('yerler'), n = yerler.length;
    sonucListesi.hidden = true;
    kutu.after(sonucListesi); // satırların içindeyse silinmesin
    kutu.replaceChildren();
    yerler.forEach((y, i) => {
      const ilk = i === 0, son = i === n - 1;
      const satir = document.createElement('div');
      satir.className = 'satir yer' + (ilk || son ? '' : ' durak-satir');
      const etiket = document.createElement('span');
      etiket.className = 'yer-etiket';
      etiket.textContent = ilk ? '🏠' : son ? '🏁' : String(i);
      const girdi = document.createElement('input');
      girdi.type = 'search'; girdi.autocomplete = 'off'; girdi.setAttribute('enterkeyhint', 'search');
      girdi.placeholder = ilk ? 'Nereden? (adres, şehir, köy)' : son ? 'Nereye? (adres, şehir, köy)' : 'Uğrak yeri ' + i + ' (adres, şehir)';
      girdi.value = y.ad;
      y.girdi = girdi;
      girdi.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ara(y, satir); } });
      girdi.addEventListener('search', () => ara(y, satir));
      girdi.addEventListener('focus', () => { if (girdi.value.startsWith('📌')) girdi.select(); });
      satir.append(etiket, girdi);
      if (ilk) { const k = dugme('📍', 'Konumumu kullan'); k.onclick = konumBul; satir.append(k); }
      const h = dugme('🗺️', 'Haritadan seç');
      h.onclick = () => {
        secimModu = y;
        document.body.classList.add('secim');
        ipucu(ilk ? '🏠 Haritada başlangıç noktasına dokun (evin).' : son ? '🏁 Haritada gideceğin yere dokun.' : '📍 Haritada uğrayacağın yere dokun.', 8000);
      };
      satir.append(h);
      // Sıra değiştirme: yukarı / aşağı
      const sira = document.createElement('div');
      sira.className = 'sira';
      const yuk = dugme('▲', 'Yukarı taşı'), asa = dugme('▼', 'Aşağı taşı');
      yuk.disabled = ilk; asa.disabled = son;
      yuk.onclick = () => tasi(i, -1); asa.onclick = () => tasi(i, 1);
      sira.append(yuk, asa);
      satir.append(sira);
      if (!ilk && !son) {
        const sil = dugme('✕', 'Uğrak yerini sil', 'sil');
        sil.onclick = () => { yerler.splice(i, 1); yerlerDegisti(); };
        satir.append(sil);
      }
      kutu.append(satir);
    });
    $('btnDurakEkle').hidden = n - 2 >= EN_COK_DURAK;
    yerlesimiDuzelt();
  }
  function tasi(i, yon) {
    const j = i + yon;
    if (j < 0 || j >= yerler.length) return;
    [yerler[i], yerler[j]] = [yerler[j], yerler[i]];
    yerlerDegisti();
  }
  $('btnDurakEkle').onclick = () => {
    if (yerler.length - 2 >= EN_COK_DURAK) return;
    yerler.splice(yerler.length - 1, 0, { p: null, ad: '' });
    yerleriYaz();
    yerler[yerler.length - 2].girdi.focus();
  };
  // Üst panel uzayınca Uydu düğmesi altında kalsın
  function yerlesimiDuzelt() {
    const ust = document.body.classList.contains('yazisiz') ? 0 : $('ust').getBoundingClientRect().bottom;
    const tepe = Math.max(ust, 0) + 8;
    $('btnUydu').style.top = tepe + 'px';
    $('btnGizle').style.top = (tepe + 46) + 'px';
  }
  window.addEventListener('resize', yerlesimiDuzelt);

  function tumunuGoster() {
    const b = B();
    const noktalar = [];
    b.rotalar.forEach(r => r.yol.forEach(p => noktalar.push(p)));
    [b.bas, b.son, ...b.duraklar].forEach(p => { if (p) noktalar.push(p); });
    if (noktalar.length < 2) return;
    let a = Infinity, c = Infinity, e = -Infinity, f = -Infinity;
    noktalar.forEach(([x, y]) => { a = Math.min(a, x); c = Math.min(c, y); e = Math.max(e, x); f = Math.max(f, y); });
    const ust = $('ust').getBoundingClientRect().bottom + 10;
    const alt = $('alt').hidden ? 30 : window.innerHeight - $('alt').getBoundingClientRect().top + 10;
    harita.fitBounds([[a, c], [e, f]], { padding: { top: ust, bottom: alt, left: 30, right: 30 }, duration: 700, maxZoom: 15 });
  }

  // ---------- Adres arama (Nominatim) ----------
  let sonIstek = 0;
  async function nominatim(yol) {
    const bekle = 1100 - (Date.now() - sonIstek); // en fazla saniyede 1 istek
    if (bekle > 0) await new Promise(r => setTimeout(r, bekle));
    sonIstek = Date.now();
    const c = await fetch('https://nominatim.openstreetmap.org/' + yol + (yol.includes('?') ? '&' : '?') + 'format=jsonv2&accept-language=tr');
    if (!c.ok) throw new Error('adres ' + c.status);
    return c.json();
  }
  // Sonuç türleri: il/ilçe "alan"dır, noktası şehir merkezi değil; onları sona koy
  const TUR_ADI = {
    city: 'Şehir', town: 'İlçe merkezi / kasaba', village: 'Köy', hamlet: 'Mezra', suburb: 'Semt', quarter: 'Mahalle',
    neighbourhood: 'Mahalle', road: 'Cadde / sokak', house: 'Bina', building: 'Bina', amenity: 'Yer',
    municipality: 'Belde', county: 'İlçe (bölge geneli)', province: 'İl (bölge geneli)', state: 'Bölge', region: 'Bölge', country: 'Ülke',
  };
  const GENIS = ['county', 'province', 'state', 'region', 'country'];
  const siralaSonuclar = j => j.map((s, i) => ({ s, i, genis: GENIS.includes(s.addresstype) ? 1 : 0 }))
    .sort((a, b) => a.genis - b.genis || a.i - b.i).map(x => x.s);

  async function tersAdres(p) {
    try {
      const j = await nominatim('reverse?zoom=16&lat=' + p[1] + '&lon=' + p[0]);
      if (!j || !j.address) return null;
      const a = j.address;
      const parca = [a.road || a.neighbourhood || a.suburb || a.village, a.town || a.city_district || a.county, a.province || a.city || a.state].filter(Boolean);
      return [...new Set(parca)].join(', ') || j.display_name;
    } catch (x) { return null; }
  }
  async function ara(y, satir) {
    const girdi = y.girdi, liste = sonucListesi;
    const q = girdi.value.trim();
    if (q.length < 2) return;
    satir.after(liste); // sonuçlar o satırın hemen altında açılsın
    liste.hidden = false;
    liste.innerHTML = '<li class="bilgi">🔎 Aranıyor…</li>';
    try {
      const j = siralaSonuclar(await nominatim('search?limit=6&q=' + encodeURIComponent(q)));
      liste.replaceChildren();
      if (!j.length) { liste.innerHTML = '<li class="bilgi">Bulunamadı. Başka şekilde yaz ya da 🗺️ ile haritadan seç.</li>'; return; }
      j.forEach(s => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        const tur = TUR_ADI[s.addresstype] || '';
        b.innerHTML = '';
        b.append(s.display_name);
        if (tur) { const k = document.createElement('small'); k.textContent = tur + (GENIS.includes(s.addresstype) ? ' · nokta merkez olmayabilir' : ''); b.append(k); }
        b.onclick = () => {
          liste.hidden = true;
          const kisa = s.display_name.split(',').slice(0, 3).join(',');
          noktaAyarla(yerler.indexOf(y), [+s.lon, +s.lat], kisa);
          girdi.blur();
        };
        li.append(b); liste.append(li);
      });
    } catch (x) {
      liste.innerHTML = '<li class="bilgi">Adres servisine ulaşılamadı. İnterneti kontrol et ya da haritadan seç.</li>';
    }
  }
  document.addEventListener('click', e => { if (!e.target.closest('#ust')) sonucListesi.hidden = true; });

  // ---------- Haritadan seçme ----------
  // secimModu: seçilecek yer (yerler listesindeki nesne) ya da null
  let secimModu = null;
  harita.on('click', e => {
    if (!secimModu) return;
    const i = yerler.indexOf(secimModu); secimModu = null;
    document.body.classList.remove('secim');
    $('ipucu').hidden = true;
    if (i >= 0) noktaAyarla(i, [e.lngLat.lng, e.lngLat.lat], null);
  });

  // ---------- Konumum ----------
  function konumBul() {
    if (!navigator.geolocation) { ipucu('Bu tarayıcı konum veremiyor. Haritadan seç.'); return; }
    ipucu('📡 Konum aranıyor…', 8000);
    navigator.geolocation.getCurrentPosition(k => {
      $('ipucu').hidden = true;
      noktaAyarla(0, [k.coords.longitude, k.coords.latitude], null);
    }, h => ipucu(h.code === 1 ? 'Konum izni verilmedi. Adres yaz ya da haritadan seç.' : 'Konum bulunamadı. Adres yaz ya da haritadan seç.', 6000),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  }

  // ---------- Diğer düğmeler ----------
  $('secKalis').onchange = sonucYaz;
  $('kutuDonus').onchange = () => {
    const ac = $('kutuDonus').checked;
    $('sekmeler').hidden = !ac;
    if (!ac && aktif === 'donus') sekmeSec('gidis');
    if (ac && bacaklar.donus.bas && bacaklar.donus.son && !bacaklar.donus.rotalar.length) yolHesapla('donus');
  };
  function sekmeSec(ad) {
    aktif = ad;
    document.querySelectorAll('#sekmeler button').forEach(b => b.classList.toggle('secili', b.dataset.bacak === ad));
    ciz(); yollariYaz(); sonucYaz();
  }
  document.querySelectorAll('#sekmeler button').forEach(b => { b.onclick = () => sekmeSec(b.dataset.bacak); });
  $('btnSifirla').onclick = () => { B().araNoktalar = []; yolHesapla(aktif); };
  $('btnTumu').onclick = tumunuGoster;
  $('btnKurallar').onclick = () => { $('kurallarPerde').hidden = false; };
  $('btnBasla').onclick = () => { $('acilis').hidden = true; try { localStorage.setItem('seferiAcilisGoruldu', '1'); } catch (x) { /* önemli değil */ } };
  try { if (localStorage.getItem('seferiAcilisGoruldu') === '1') $('acilis').hidden = true; } catch (x) { /* önemli değil */ }
  // Yazıları gizle: üst ve alt kutular kalkar, harita tam görünür; altta kısa sonuç kalır, dokununca geri gelir
  function yazilariGizle(gizle) {
    document.body.classList.toggle('yazisiz', gizle);
    $('btnGizle').setAttribute('aria-pressed', String(gizle));
    $('btnGizle').textContent = gizle ? '📋 Yazıları göster' : '🙈 Yazıları gizle';
    const cip = $('ozetCip');
    const baslik = $('hukumBaslik').textContent.trim();
    cip.hidden = !gizle;
    cip.textContent = baslik && !$('alt').hidden ? baslik + '  ·  👆 göster' : '📋 Yazıları göster';
    cip.className = $('hukum').classList.contains('evet') ? 'evet' : $('hukum').classList.contains('hayir') ? 'hayir' : '';
    yerlesimiDuzelt();
  }
  // Yol listesi: fareyle tutup sağa sola çekilebilir, fare tekerleği de sağa sola kaydırır
  (function () {
    const k = $('yollar');
    let basX = null, basKaydir = 0, cekti = false;
    k.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') return; basX = e.clientX; basKaydir = k.scrollLeft; cekti = false; });
    window.addEventListener('pointermove', e => {
      if (basX === null) return;
      const d = e.clientX - basX;
      if (Math.abs(d) > 5) { cekti = true; k.classList.add('surukle'); }
      if (cekti) k.scrollLeft = basKaydir - d;
    });
    window.addEventListener('pointerup', () => { basX = null; k.classList.remove('surukle'); });
    k.addEventListener('click', e => { if (cekti) { e.stopPropagation(); e.preventDefault(); cekti = false; } }, true); // çekince yol seçilmesin
    k.addEventListener('wheel', e => {
      if (k.scrollWidth <= k.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault(); k.scrollLeft += e.deltaY;
    }, { passive: false });
  })();
  $('btnGizle').onclick = () => yazilariGizle(!document.body.classList.contains('yazisiz'));
  $('ozetCip').onclick = () => yazilariGizle(false);
  $('btnUydu').onclick = () => {
    const ac = $('btnUydu').getAttribute('aria-pressed') !== 'true';
    $('btnUydu').setAttribute('aria-pressed', String(ac));
    if (hazir) harita.setLayoutProperty('uydu', 'visibility', ac ? 'visible' : 'none');
  };
  document.querySelectorAll('.perde .kapat').forEach(b => { b.onclick = () => { b.closest('.perde').hidden = true; }; });
  document.querySelectorAll('.perde').forEach(p => p.addEventListener('click', e => { if (e.target === p && p.id !== 'acilis') p.hidden = true; }));

  yerleriYaz();

  // ---------- İpucu ----------
  let ipucuZaman = null;
  function ipucu(yazi, sure) {
    const d = $('ipucu');
    d.textContent = yazi;
    d.style.top = ($('ust').getBoundingClientRect().bottom + 10) + 'px';
    d.hidden = false;
    clearTimeout(ipucuZaman);
    ipucuZaman = setTimeout(() => { d.hidden = true; }, sure || 4000);
  }
})();
