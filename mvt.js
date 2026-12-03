// =============================================================
// Seferi miyim? - küçük harita karosu (vektör karo, .pbf) okuyucu
// OpenFreeMap karolarındaki binaları ve yerleşim alanlarını okumak için.
// Sadece ihtiyacımız olanı okur: katman adı, özellik etiketleri, geometri.
// =============================================================

(function (kok) {
  // Protobuf okuyucu (en küçük hali)
  function Okuyucu(buf) { this.b = buf; this.i = 0; }
  Okuyucu.prototype.varint = function () {
    let sonuc = 0, kay = 0, bayt;
    do {
      bayt = this.b[this.i++];
      if (kay < 28) sonuc |= (bayt & 0x7f) << kay;
      else sonuc += (bayt & 0x7f) * Math.pow(2, kay);
      kay += 7;
    } while (bayt & 0x80);
    return sonuc >>> 0 === sonuc ? sonuc : sonuc; // pozitif sayı
  };
  Okuyucu.prototype.atla = function (tur) {
    if (tur === 0) this.varint();
    else if (tur === 1) this.i += 8;
    else if (tur === 2) { const u = this.varint(); this.i += u; }
    else if (tur === 5) this.i += 4;
    else throw new Error('Bilinmeyen protobuf türü ' + tur);
  };
  Okuyucu.prototype.parca = function () { const u = this.varint(); const s = this.i; this.i += u; return [s, this.i]; };
  const zigzag = n => (n >>> 1) ^ -(n & 1);
  const metin = (b, s, e) => {
    let t = '';
    for (let i = s; i < e; i++) t += String.fromCharCode(b[i]);
    try { return decodeURIComponent(escape(t)); } catch (x) { return t; }
  };

  function degerOku(b, s, e) {
    const o = new Okuyucu(b); o.i = s;
    let v = null;
    while (o.i < e) {
      const k = o.varint(), alan = k >> 3, tur = k & 7;
      if (alan === 1 && tur === 2) { const [a, z] = o.parca(); v = metin(b, a, z); }
      else if ((alan === 4 || alan === 5 || alan === 7) && tur === 0) v = o.varint();
      else if (alan === 6 && tur === 0) v = zigzag(o.varint());
      else o.atla(tur);
    }
    return v;
  }

  // Geometriyi halkalara çevir: [[x,y],...] listeleri (karo içi 0..extent)
  function geometri(b, s, e) {
    const o = new Okuyucu(b); o.i = s;
    const halkalar = [];
    let x = 0, y = 0, halka = null;
    while (o.i < e) {
      const komut = o.varint(), id = komut & 7, say = komut >> 3;
      if (id === 1 || id === 2) {
        for (let j = 0; j < say; j++) {
          x += zigzag(o.varint()); y += zigzag(o.varint());
          if (id === 1) { halka = []; halkalar.push(halka); }
          halka.push([x, y]);
        }
      } else if (id === 7) { if (halka && halka.length) halka.push(halka[0]); }
    }
    return halkalar;
  }

  // Karo oku: istenen katmanlar için { katmanAdi: { extent, ozellikler: [{ etiket, halkalar }] } }
  function karoOku(buf, istenen) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const o = new Okuyucu(b);
    const sonuc = {};
    while (o.i < b.length) {
      const k = o.varint(), alan = k >> 3, tur = k & 7;
      if (alan !== 3 || tur !== 2) { o.atla(tur); continue; }
      const [ls, le] = o.parca();
      // Katman
      const L = new Okuyucu(b); L.i = ls;
      let ad = null, extent = 4096;
      const anahtar = [], deger = [], ozHam = [];
      while (L.i < le) {
        const k2 = L.varint(), a2 = k2 >> 3, t2 = k2 & 7;
        if (a2 === 1 && t2 === 2) { const [a, z] = L.parca(); ad = metin(b, a, z); if (istenen && !istenen.includes(ad)) break; }
        else if (a2 === 2 && t2 === 2) ozHam.push(L.parca());
        else if (a2 === 3 && t2 === 2) { const [a, z] = L.parca(); anahtar.push(metin(b, a, z)); }
        else if (a2 === 4 && t2 === 2) { const [a, z] = L.parca(); deger.push(degerOku(b, a, z)); }
        else if (a2 === 5 && t2 === 0) extent = L.varint();
        else L.atla(t2);
      }
      if (!ad || (istenen && !istenen.includes(ad))) continue;
      const ozellikler = ozHam.map(([fs, fe]) => {
        const F = new Okuyucu(b); F.i = fs;
        const etiket = {}; let tip = 0, halkalar = [];
        while (F.i < fe) {
          const k3 = F.varint(), a3 = k3 >> 3, t3 = k3 & 7;
          if (a3 === 2 && t3 === 2) {
            const [a, z] = F.parca(); const T = new Okuyucu(b); T.i = a;
            while (T.i < z) { const ki = T.varint(), vi = T.varint(); etiket[anahtar[ki]] = deger[vi]; }
          } else if (a3 === 3 && t3 === 0) tip = F.varint();
          else if (a3 === 4 && t3 === 2) { const [a, z] = F.parca(); halkalar = geometri(b, a, z); }
          else F.atla(t3);
        }
        return { etiket, tip, halkalar };
      });
      sonuc[ad] = { extent, ozellikler };
    }
    return sonuc;
  }

  const disa = { karoOku };
  if (typeof module !== 'undefined' && module.exports) module.exports = disa;
  else kok.MVT = disa;
})(this);
