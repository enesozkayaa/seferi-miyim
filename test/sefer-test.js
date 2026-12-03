// Seferi miyim? hesap testi. Çalıştır:  node test/sefer-test.js
const S = require('../sefer-hesap.js');

let hata = 0;
function kontrol(ad, gercek, beklenen, pay) {
  const iyi = typeof beklenen === 'number' ? Math.abs(gercek - beklenen) <= pay : gercek === beklenen;
  if (!iyi) hata++;
  console.log(`${iyi ? 'TAMAM' : 'HATA '}  ${ad.padEnd(44)} ${String(typeof gercek === 'number' ? +gercek.toFixed(3) : gercek).padStart(10)}  (beklenen ${beklenen}${pay ? ' ±' + pay : ''})`);
}

// Mesafe: İstanbul (Sultanahmet) – Ankara (Kızılay) kuş uçuşu ≈ 350 km
kontrol('İstanbul–Ankara kuş uçuşu (km)', S.mesafe([28.9768, 41.0054], [32.8541, 39.9208]) / 1000, 350.5, 2);
// 1 derece enlem ≈ 111,2 km
kontrol('1° enlem (km)', S.mesafe([30, 40], [30, 41]) / 1000, 111.2, 0.2);

// Basit L şeklinde yol: 0,0 → 0,1 → 1,1 (ekvator yakınında)
const yol = [[0, 0], [0, 1], [1, 1]];
const bir = S.birikimli(yol);
kontrol('L yol toplam (km)', bir[2] / 1000, 222.4, 0.3);
const orta = S.noktaAt(yol, bir, bir[1] / 2);
kontrol('Yolun ilk yarısının ortası (enlem)', orta[1], 0.5, 1e-9);
const yy = S.yakinYer(yol, bir, [0.3, 1.2]);
kontrol('Yakın yer: köşeden sonra (boylam)', yy.nokta[0], 0.3, 1e-6);
kontrol('Yakın yer: yol boyu (km)', yy.s / 1000, 111.2 + 33.36, 0.3);

// Yerleşim sonu: 100 m adım, 600 m boşluk sınırı
const D = s => s.split('').map(c => c === '#');
kontrol('Sürekli şehir sonra boşluk', S.yerlesimSonu(D('#####.#..##.........#'), 100, 600), 1000, 0);
kontrol('Şehir içinde 500 m park, devam eder', S.yerlesimSonu(D('###.....###..........'), 100, 600), 1000, 0);
kontrol('700 m boşluktan sonraki köy sayılmaz', S.yerlesimSonu(D('###........###......'), 100, 600), 200, 0);
kontrol('Hiç ev yok', S.yerlesimSonu(D('............'), 100, 600), null);
kontrol('Başta 300 m evsiz, sonra şehir', S.yerlesimSonu(D('...#####.........'), 100, 600), 700, 0);

// Hüküm
kontrol('95 km, 10 gün: seferî', S.hukum(95, true).seferi, true);
kontrol('95 km, 20 gün: orada mukim', S.hukum(95, false).oradaSeferi, false);
kontrol('89,9 km: seferî değil', S.hukum(89.9, true).seferi, false);
kontrol('Tam 90 km: seferî', S.hukum(90, true).seferi, true);

console.log(hata ? `\n${hata} HATA var!` : '\nHepsi tamam ✔');
process.exit(hata ? 1 : 0);
