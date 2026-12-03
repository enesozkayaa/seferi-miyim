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
  harita.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Yol: OSRM · Adres: Nominatim' }), 'bottom-left');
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

    harita.addSource('rotalar', { type: 'geojson', data: bos });
    harita.addSource('secili', { type: 'geojson', data: bos });
    harita.addSource('seferParca', { type: 'geojson', data: bos });
    const yuvarlak = { 'line-cap': 'round', 'line-join': 'round' };
    harita.addLayer({ id: 'rota-diger', type: 'line', source: 'rotalar', layout: yuvarlak, paint: { 'line-color': '#7d8aa0', 'line-width': 7, 'line-opacity': 0.85 } });
    harita.addLayer({ id: 'rota-golge', type: 'line', source: 'secili', layout: yuvarlak, paint: { 'line-color': '#0b1a2e', 'line-width': 11, 'line-opacity': 0.5 } });
    harita.addLayer({ id: 'rota-secili', type: 'line', source: 'secili', layout: yuvarlak, paint: { 'line-color': '#2f80ff', 'line-width': 7 } });
    harita.addLayer({ id: 'sefer-parca', type: 'line', source: 'seferParca', layout: yuvarlak, paint: { 'line-color': '#ffc83d', 'line-width': 7 } });
    hazir = true;
    ciz();
  });

  // ---------- Durum ----------
  // Her bacak (gidiş / dönüş) kendi yollarını ve işaretlerini tutar
  const yeniBacak = () => ({ bas: null, son: null, araNoktalar: [], rotalar: [], secili: 0, istek: 0 });
  const bacaklar = { gidis: yeniBacak(), donus: yeniBacak() };
  let aktif = 'gidis';
  const B = () => bacaklar[aktif];
  const yerAdi = { bas: '', son: '' };

  // ---------- İşaretler ----------
  const elem = (sinif, html) => { const d = document.createElement('div'); d.className = sinif; d.innerHTML = html; return d; };
  const isBas = new maplibregl.Marker({ element: elem('isaret bas', '🏠'), draggable: true });
  const isSon = new maplibregl.Marker({ element: elem('isaret son', '🏁'), draggable: true });
  const isSonEv = new maplibregl.Marker({ element: elem('ev-isaret', '<span>Son ev</span>'), draggable: true, anchor: 'bottom' });
  const isIlkEv = new maplibregl.Marker({ element: elem('ev-isaret', '<span>İlk ev</span>'), draggable: true, anchor: 'bottom' });
  let araIsaretleri = [];
  const eklenmis = new Set();
  const goster = (m, lngLat) => { m.setLngLat(lngLat); if (!eklenmis.has(m)) { m.addTo(harita); eklenmis.add(m); } };
  const gizle = m => { if (eklenmis.has(m)) { m.remove(); eklenmis.delete(m); } };

  // Başlangıç ve varış sürüklenince yol yeniden hesaplanır
  // (🏠 hep evinde, 🏁 hep varacağın yerde durur; dönüşte de)
  isBas.on('dragend', () => { const p = isBas.getLngLat(); noktaAyarla('bas', [p.lng, p.lat], null); });
  isSon.on('dragend', () => { const p = isSon.getLngLat(); noktaAyarla('son', [p.lng, p.lat], null); });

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
    araIsaretleri.forEach(m => m.remove());
    araIsaretleri = b.araNoktalar.map((p, i) => {
      const m = new maplibregl.Marker({ element: elem('ara-nokta', ''), draggable: true }).setLngLat(p).addTo(harita);
      m.on('dragend', () => { const q = m.getLngLat(); B().araNoktalar[i] = [q.lng, q.lat]; yolHesapla(aktif); });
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
      rotalar = await osrm([b.bas, ...b.araNoktalar, b.son], b.araNoktalar.length === 0);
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
    b.rotalar = rotalar.slice(0, 3).map(r => {
      const yol = r.geometry.coordinates;
      const bir = S.birikimli(yol);
      return { yol, bir, toplam: bir[bir.length - 1], sonEv: null, ilkEv: null, tahmin: 'bekliyor', elle: false };
    });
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
    // Yeni noktayı, mevcut ara noktalar arasında doğru sıraya koy
    const sira = b.araNoktalar.map(q => S.yakinYer(r.yol, r.bir, q).s);
    let yer = sira.findIndex(s => s > c.s);
    if (yer < 0) yer = b.araNoktalar.length;
    b.araNoktalar.splice(yer, 0, [p.lng, p.lat]);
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
        '<small>' + (m == null ? km(r.toplam) + ' km (evden eve)' : km(m) + ' km') + '</small>' + durum;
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
    if (h.seferi) satirlar.push('Öğle, ikindi ve yatsının farzını 2 rekât kılarsın. Yola çıkarken o yere gitmeye niyet etmiş olmalısın.');
    if (r.elle) satirlar.push('✋ Son ev / ilk ev elle ayarlandı.');
    else if (r.tahmin === 'tamam') satirlar.push('🔶 Son ev / ilk ev haritadaki binalara göre tahmin edildi. Doğru değilse turuncu işaretleri kaydır.');
    else if (r.tahmin === 'kismen') satirlar.push('⚠️ ' + (!r.basBulundu ? 'Başlangıçta' : 'Varışta') + ' haritada ev bulunamadı; o uç evin kendisi alındı. Uyduya geçip turuncu işareti doğru yere kaydır.');
    else if (r.tahmin === 'hata') satirlar.push('⚠️ Bina bilgisi indirilemedi; evden eve mesafe kullanıldı. Turuncu işaretleri elle yerleştir.');
    detay.innerHTML = satirlar.map(s => '<p>' + s + '</p>').join('');
  }

  // ---------- Noktalar ----------
  function noktaAyarla(alan, p, ad) {
    const g = bacaklar.gidis, d = bacaklar.donus;
    g[alan] = p;
    g.araNoktalar = []; d.araNoktalar = [];
    // Dönüş: varıştan başlangıca
    d.bas = g.son; d.son = g.bas;
    if (ad != null) yerAdi[alan] = ad;
    const girdi = alan === 'bas' ? $('girNereden') : $('girNereye');
    if (ad != null) girdi.value = ad;
    else { girdi.value = '📌 Haritadan seçildi'; tersAdres(p).then(a => { if (a && g[alan] === p) girdi.value = a; }); }
    bacaklar.gidis.rotalar = []; bacaklar.donus.rotalar = [];
    ciz();
    if (g.bas && g.son) {
      yolHesapla('gidis').then(() => { if (aktif === 'gidis') tumunuGoster(); });
      if ($('kutuDonus').checked) yolHesapla('donus');
    } else {
      harita.flyTo({ center: p, zoom: Math.max(harita.getZoom(), 13) });
    }
  }

  function tumunuGoster() {
    const b = B();
    const noktalar = [];
    b.rotalar.forEach(r => r.yol.forEach(p => noktalar.push(p)));
    if (b.bas) noktalar.push(b.bas);
    if (b.son) noktalar.push(b.son);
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
  async function ara(alan) {
    const girdi = alan === 'bas' ? $('girNereden') : $('girNereye');
    const liste = alan === 'bas' ? $('sonNereden') : $('sonNereye');
    const q = girdi.value.trim();
    if (q.length < 2) return;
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
          noktaAyarla(alan, [+s.lon, +s.lat], kisa);
          girdi.blur();
        };
        li.append(b); liste.append(li);
      });
    } catch (x) {
      liste.innerHTML = '<li class="bilgi">Adres servisine ulaşılamadı. İnterneti kontrol et ya da haritadan seç.</li>';
    }
  }
  [['girNereden', 'bas'], ['girNereye', 'son']].forEach(([id, alan]) => {
    $(id).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ara(alan); } });
    $(id).addEventListener('search', () => ara(alan));
    $(id).addEventListener('focus', () => { if ($(id).value.startsWith('📌')) $(id).select(); });
  });
  document.addEventListener('click', e => { if (!e.target.closest('#ust')) { $('sonNereden').hidden = true; $('sonNereye').hidden = true; } });

  // ---------- Haritadan seçme ----------
  let secimModu = null;
  document.querySelectorAll('.secHarita').forEach(b => {
    b.onclick = () => {
      secimModu = b.dataset.hedef;
      document.body.classList.add('secim');
      ipucu(secimModu === 'bas' ? '🏠 Haritada başlangıç noktasına dokun (evin).' : '🏁 Haritada gideceğin yere dokun.', 8000);
    };
  });
  harita.on('click', e => {
    if (!secimModu) return;
    const alan = secimModu; secimModu = null;
    document.body.classList.remove('secim');
    $('ipucu').hidden = true;
    noktaAyarla(alan, [e.lngLat.lng, e.lngLat.lat], null);
  });

  // ---------- Konumum ----------
  $('btnKonum').onclick = () => {
    if (!navigator.geolocation) { ipucu('Bu tarayıcı konum veremiyor. Haritadan seç.'); return; }
    ipucu('📡 Konum aranıyor…', 8000);
    navigator.geolocation.getCurrentPosition(k => {
      $('ipucu').hidden = true;
      noktaAyarla('bas', [k.coords.longitude, k.coords.latitude], null);
    }, h => ipucu(h.code === 1 ? 'Konum izni verilmedi. Adres yaz ya da haritadan seç.' : 'Konum bulunamadı. Adres yaz ya da haritadan seç.', 6000),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  };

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
  $('btnUydu').onclick = () => {
    const ac = $('btnUydu').getAttribute('aria-pressed') !== 'true';
    $('btnUydu').setAttribute('aria-pressed', String(ac));
    if (hazir) harita.setLayoutProperty('uydu', 'visibility', ac ? 'visible' : 'none');
  };
  document.querySelectorAll('.perde .kapat').forEach(b => { b.onclick = () => { b.closest('.perde').hidden = true; }; });
  document.querySelectorAll('.perde').forEach(p => p.addEventListener('click', e => { if (e.target === p && p.id !== 'acilis') p.hidden = true; }));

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
