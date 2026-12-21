// =============================================================
// Seferi miyim? - "son ev" ve "ilk ev" tahmini
// Yolun başından (ya da sonundan) yürür, yolun 200 m yakınında bina ya da
// yerleşim alanı var mı diye OpenFreeMap harita karolarına bakar.
// 1 km'den uzun evsiz bir parça gelince yerleşim bitmiş sayılır.
// Sanayi bölgesi / taş ocağı içindeki binalar (fabrika, depo) ev sayılmaz:
// yoksa şehirden çıkan yol boyunca fabrikalar komşu kasabaları birbirine bağlar.
// OSM'de fabrika / depo diye etiketli binalar da (önceden ayıklanmış liste: fabrika/) ev sayılmaz.
// Bu bir TAHMİNDİR: haritada olmayan evler olabilir, kullanıcı işaretleri kaydırabilir.
// =============================================================

(function (kok) {
  const S = kok.Sefer, M = kok.MVT;
  const Z = 14;               // bina bilgisi bu yakınlıkta var
  const ADIM = 50;            // yol boyunca her 50 m'de bir bak
  const YAKIN = 200;          // yola 200 m'den yakın bina "yol kenarında ev" sayılır
  const BOSLUK = 1000;        // 1 km'den uzun evsiz parça = yerleşim bitti
  const EN_UZUN = 35000;      // en fazla 35 km içeri bak
  const HUCRE = 40;           // bina haritası ızgara boyu (m)
  const EV_DEGIL = ['industrial', 'quarry']; // bu alanlardaki binalar ev sayılmaz

  let karoAdresi = null;
  const karoOnbellek = new Map(); // "x/y" -> Promise<{ binalar: [[lng,lat]...], yerlesim: [[halka lnglat]...] }>

  async function adresAl() {
    if (karoAdresi) return karoAdresi;
    const c = await fetch('https://tiles.openfreemap.org/planet').then(r => r.json());
    karoAdresi = c.tiles[0];
    return karoAdresi;
  }

  const karoXY = (lng, lat) => {
    const n = 2 ** Z, r = lat * Math.PI / 180;
    return [Math.floor((lng + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)];
  };
  const pikseldenKonum = (tx, ty, px, py, extent) => {
    const n = 2 ** Z, x = (tx + px / extent) / n, y = (ty + py / extent) / n;
    return [x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI];
  };

  function karoGetir(tx, ty) {
    const anahtar = tx + '/' + ty;
    if (karoOnbellek.has(anahtar)) return karoOnbellek.get(anahtar);
    const is = (async () => {
      const sablon = await adresAl();
      const url = sablon.replace('{z}', Z).replace('{x}', tx).replace('{y}', ty);
      const cevap = await fetch(url);
      if (cevap.status === 204 || cevap.status === 404) return { binalar: [], yerlesim: [] };
      if (!cevap.ok) throw new Error('karo ' + cevap.status);
      const veri = M.karoOku(new Uint8Array(await cevap.arrayBuffer()), ['building', 'landuse']);
      const binalar = [], yerlesim = [];
      const sanayi = []; // karo içi koordinatlarda sanayi alanları: { h: halka, k: [minx, miny, maxx, maxy] }
      if (veri.landuse) {
        const e = veri.landuse.extent;
        veri.landuse.ozellikler.forEach(f => {
          const sinif = f.etiket.class;
          if (EV_DEGIL.includes(sinif)) {
            f.halkalar.forEach(h => {
              if (h.length < 3) return;
              const xs = h.map(p => p[0]), ys = h.map(p => p[1]);
              sanayi.push({ h, k: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
            });
            return;
          }
          if (!['residential', 'suburb', 'neighbourhood', 'quarter'].includes(sinif)) return;
          f.halkalar.forEach(h => yerlesim.push(h.map(([x, y]) => pikseldenKonum(tx, ty, x, y, e))));
        });
      }
      const sanayide = ([x, y]) => sanayi.some(a => x >= a.k[0] && x <= a.k[2] && y >= a.k[1] && y <= a.k[3] && icinde([x, y], a.h));
      if (veri.building) {
        const e = veri.building.extent;
        veri.building.ozellikler.forEach(f => {
          const dis = f.halkalar[0];
          if (!dis || !dis.length) return;
          let sx = 0, sy = 0; dis.forEach(([x, y]) => { sx += x; sy += y; });
          if (sanayi.length && sanayide([sx / dis.length, sy / dis.length])) return; // fabrika / depo
          const n = [];
          f.halkalar.forEach(h => h.forEach(([x, y]) => n.push(pikseldenKonum(tx, ty, x, y, e))));
          binalar.push({ c: pikseldenKonum(tx, ty, sx / dis.length, sy / dis.length, e), n }); // c: binanın ortası
        });
      }
      return { binalar, yerlesim };
    })();
    is.catch(() => karoOnbellek.delete(anahtar)); // hata olursa sonra yeniden denensin
    karoOnbellek.set(anahtar, is);
    return is;
  }

  function icinde(p, halka) {
    let ic = false;
    for (let i = 0, j = halka.length - 1; i < halka.length; j = i++) {
      const [xi, yi] = halka[i], [xj, yj] = halka[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) ic = !ic;
    }
    return ic;
  }

  // ---------- Fabrika / depo binaları ----------
  // Harita karolarında binanın türü yok. OpenStreetMap'te "building=industrial / warehouse",
  // "man_made=works" gibi etiketli binaları önceden ayıkladık (araclar/fabrika-cikar.py):
  // fabrika/<x>_<y>.json, ~20 km'lik kare başına bina kutuları. Sadece yolun geçtiği kareler indirilir.
  const FZ = 11;
  const fabrikaOnbellek = new Map();
  function fabrikaKaresi(x, y) {
    const anahtar = x + '_' + y;
    if (!fabrikaOnbellek.has(anahtar)) {
      const is = fetch('fabrika/' + anahtar + '.json')
        .then(c => (c.ok ? c.json() : { o: [0, 0], b: [] }))
        .then(v => {
          const k = [];
          for (let i = 0; i < v.b.length; i += 4) k.push([v.o[0] + v.b[i] / 1e5, v.o[1] + v.b[i + 1] / 1e5, v.o[0] + v.b[i + 2] / 1e5, v.o[1] + v.b[i + 3] / 1e5]);
          return k;
        });
      is.catch(() => fabrikaOnbellek.delete(anahtar));
      fabrikaOnbellek.set(anahtar, is);
    }
    return fabrikaOnbellek.get(anahtar).catch(() => []);
  }
  async function fabrikaGetir(noktalar, kx, ky) {
    const n = 2 ** FZ, kareler = new Map();
    noktalar.forEach(p => {
      for (const [dx, dy] of [[0, 0], [300, 0], [-300, 0], [0, 300], [0, -300]]) {
        const lng = p[0] + dx / kx, lat = p[1] + dy / ky, r = lat * Math.PI / 180;
        const x = Math.floor((lng + 180) / 360 * n), y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
        kareler.set(x + '_' + y, [x, y]);
      }
    });
    const listeler = await Promise.all([...kareler.values()].map(([x, y]) => fabrikaKaresi(x, y)));
    return listeler.flat();
  }

  // Aynı anda en fazla 6 karo indir
  async function sirayla(isler, ayni) {
    const sonuc = new Array(isler.length);
    let i = 0;
    await Promise.all(Array.from({ length: ayni }, async () => {
      while (i < isler.length) { const k = i++; try { sonuc[k] = await isler[k](); } catch (x) { sonuc[k] = null; } }
    }));
    return sonuc;
  }

  // yol: [[lng,lat]...], bir: birikimli; tersten: true ise yolun sonundan geriye bakar
  // Döner: { s: yol boyunca metre (yolun başından), bulundu: bool, eksikKaro: sayı }
  async function kenarBul(yol, bir, tersten) {
    const toplam = bir[bir.length - 1];
    const uzunluk = Math.min(EN_UZUN, toplam / 2);
    const ornek = [];
    for (let d = 0; d <= uzunluk; d += ADIM) ornek.push(S.noktaAt(yol, bir, tersten ? toplam - d : d));

    // Gerekli karolar (yol kenarına 100 m taşan komşular dahil)
    const kx = 111320 * Math.cos(ornek[0][1] * Math.PI / 180), ky = 110540;
    const karolar = new Map();
    ornek.forEach(p => {
      for (const [dx, dy] of [[0, 0], [220, 0], [-220, 0], [0, 220], [0, -220]]) {
        const [x, y] = karoXY(p[0] + dx / kx, p[1] + dy / ky);
        karolar.set(x + '/' + y, [x, y]);
      }
    });
    const liste = [...karolar.values()];
    const [veriler, fabrikalar] = await Promise.all([
      sirayla(liste.map(([x, y]) => () => karoGetir(x, y)), 6),
      fabrikaGetir(ornek.filter((p, i) => i % 4 === 0), kx, ky), // her 200 m'de bir nokta
    ]);
    // Binanın ortası bir fabrika kutusunun içindeyse fabrika sayılır (2 m pay)
    const fabrika = c => fabrikalar.some(f => c[0] >= f[0] - 2e-5 && c[0] <= f[2] + 2e-5 && c[1] >= f[1] - 2e-5 && c[1] <= f[3] + 2e-5);

    // Binaları ızgaraya koy
    const izgara = new Set();
    const hucre = (lng, lat) => Math.floor(lat * ky / HUCRE) + ':' + Math.floor(lng * kx / HUCRE);
    const yerlesim = [];
    let eksik = 0;
    veriler.forEach(v => {
      if (!v) { eksik++; return; }
      v.binalar.forEach(b => {
        if (fabrikalar.length && fabrika(b.c)) return; // fabrika / depo: ev değil
        b.n.forEach(([lng, lat]) => izgara.add(hucre(lng, lat)));
      });
      v.yerlesim.forEach(h => yerlesim.push(h));
    });

    const r = Math.ceil(YAKIN / HUCRE);
    const dolu = ornek.map(p => {
      const cy = Math.floor(p[1] * ky / HUCRE), cx = Math.floor(p[0] * kx / HUCRE);
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (izgara.has((cy + a) + ':' + (cx + b))) return true;
      return yerlesim.some(h => icinde(p, h));
    });

    const d = S.yerlesimSonu(dolu, ADIM, BOSLUK);
    if (d === null) return { s: tersten ? toplam : 0, bulundu: false, eksikKaro: eksik };
    return { s: tersten ? toplam - d : d, bulundu: true, eksikKaro: eksik };
  }

  kok.Yerlesim = { kenarBul };
})(this);
