// =============================================================
// Seferi miyim? - mesafe ve hüküm hesapları (tarayıcıda da, Node testinde de çalışır)
// Noktalar [boylam, enlem] sırasındadır (harita kütüphanesiyle aynı).
// Hanefî mezhebi, Diyanet'in kabul ettiği sınır: yaklaşık 90 km.
// =============================================================

(function (kok) {
  const SINIR_KM = 90;
  const R = 6371008.8; // dünya yarıçapı (m)
  const rad = d => d * Math.PI / 180;

  // İki nokta arası büyük daire mesafesi (metre)
  function mesafe(a, b) {
    const f1 = rad(a[1]), f2 = rad(b[1]);
    const df = f2 - f1, dl = rad(b[0] - a[0]);
    const x = Math.sin(df / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }

  // Yol boyunca birikimli mesafe: bir[i] = başlangıçtan i. noktaya kadar metre
  function birikimli(yol) {
    const bir = [0];
    for (let i = 1; i < yol.length; i++) bir.push(bir[i - 1] + mesafe(yol[i - 1], yol[i]));
    return bir;
  }

  // Yolun başından s metre sonraki nokta
  function noktaAt(yol, bir, s) {
    if (s <= 0) return yol[0].slice();
    const son = bir[bir.length - 1];
    if (s >= son) return yol[yol.length - 1].slice();
    let lo = 0, hi = bir.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (bir[m] <= s) lo = m; else hi = m; }
    const p = (s - bir[lo]) / ((bir[hi] - bir[lo]) || 1);
    return [yol[lo][0] + (yol[hi][0] - yol[lo][0]) * p, yol[lo][1] + (yol[hi][1] - yol[lo][1]) * p];
  }

  // Bir noktaya yol üzerindeki en yakın yer: { s (yol boyunca metre), nokta, uzaklik (m) }
  function yakinYer(yol, bir, p) {
    let en = { s: 0, nokta: yol[0].slice(), uzaklik: Infinity };
    const kx = Math.cos(rad(p[1])) * 111320, ky = 110540; // yerel düz ölçek (m/derece)
    for (let i = 1; i < yol.length; i++) {
      const a = yol[i - 1], b = yol[i];
      const ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * ky;
      const bx = (b[0] - p[0]) * kx, by = (b[1] - p[1]) * ky;
      const dx = bx - ax, dy = by - ay;
      const uzun2 = dx * dx + dy * dy;
      let t = uzun2 ? -(ax * dx + ay * dy) / uzun2 : 0;
      t = Math.max(0, Math.min(1, t));
      const x = ax + dx * t, y = ay + dy * t;
      const d = Math.hypot(x, y);
      if (d < en.uzaklik) {
        en = { s: bir[i - 1] + (bir[i] - bir[i - 1]) * t, nokta: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], uzaklik: d };
      }
    }
    return en;
  }

  // Yerleşim sonu: yol boyunca "ev var mı" listesine bakar (adim metre arayla).
  // Baştan yürür; 'bosluk' metreden uzun evsiz bir parça gelince durur.
  // Döner: son evin yol boyunca konumu (metre) ya da hiç ev yoksa null.
  function yerlesimSonu(dolu, adim, bosluk) {
    let sonDolu = -1;
    for (let i = 0; i < dolu.length; i++) {
      if (dolu[i]) sonDolu = i;
      else if ((i - Math.max(sonDolu, 0)) * adim > bosluk && (sonDolu >= 0 || i * adim > bosluk)) break;
    }
    return sonDolu < 0 ? null : sonDolu * adim;
  }

  // Hüküm: km (son evden ilk eve) ve kalış süresi (15 günden az mı)
  function hukum(km, onbesGundenAz) {
    const seferi = km >= SINIR_KM;
    return {
      seferi,
      yoldaSeferi: seferi,
      oradaSeferi: seferi && onbesGundenAz,
      eksik: seferi ? 0 : SINIR_KM - km,
    };
  }

  const disa = { SINIR_KM, mesafe, birikimli, noktaAt, yakinYer, yerlesimSonu, hukum };
  if (typeof module !== 'undefined' && module.exports) module.exports = disa;
  else kok.Sefer = disa;
})(this);
