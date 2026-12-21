# =============================================================
# Seferi miyim? - fabrika / depo binası listesi üretir
# OpenStreetMap Türkiye verisinden (Geofabrik turkey-latest.osm.pbf) fabrika, depo,
# atölye binalarını ayıklar ve uygulamanın indireceği küçük parçalara böler.
# Uygulama bu binaları "ev" saymaz (son ev / ilk ev tahmini).
#
# Kullanım (yılda bir yenilemek yeterli):
#   pip install --user osmium
#   python araclar/fabrika-cikar.py turkey-latest.osm.pbf
# Çıktı: fabrika/<x>_<y>.json  (z11 harita karesi başına, ~20 km)
#   { "o": [batı, güney], "b": [x0, y0, x1, y1, ...] }  (o'ya göre 1/100000 derece, bina kutuları)
# =============================================================
import json, math, os, sys, time, collections
import osmium

Z = 11
BINA = {'industrial', 'warehouse', 'factory', 'manufacture', 'hangar', 'storage_tank', 'silo', 'service'}
KOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fabrika')


def kare(lon, lat):
    n = 2 ** Z
    r = math.radians(lat)
    return int((lon + 180) / 360 * n), int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n)


def kare_kose(x, y):  # karenin batı-güney köşesi
    n = 2 ** Z
    bati = x / n * 360 - 180
    guney = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1) / n))))
    return bati, guney


def main(pbf):
    bas = time.time()
    kareler = collections.defaultdict(list)
    sayi = 0
    isle = osmium.FileProcessor(pbf, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.KeyFilter('building'))
    for w in isle:
        if not w.is_way():
            continue
        t = w.tags
        if t.get('building') not in BINA and t.get('man_made') != 'works':
            continue
        try:
            pts = [(n.lon, n.lat) for n in w.nodes if n.location.valid()]
        except osmium.InvalidLocationError:
            continue
        if len(pts) < 3:
            continue
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        kx, ky = kare((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2)
        kareler[(kx, ky)].append((min(xs), min(ys), max(xs), max(ys)))
        sayi += 1
    os.makedirs(KOK, exist_ok=True)
    for f in os.listdir(KOK):
        if f.endswith('.json'):
            os.remove(os.path.join(KOK, f))
    toplam = 0
    for (x, y), liste in kareler.items():
        bati, guney = kare_kose(x, y)
        o = [round(bati, 5), round(guney, 5)]
        b = []
        for a, c, e, f in liste:
            b += [round((a - o[0]) * 1e5), round((c - o[1]) * 1e5), round((e - o[0]) * 1e5), round((f - o[1]) * 1e5)]
        yol = os.path.join(KOK, f'{x}_{y}.json')
        with open(yol, 'w', encoding='utf-8') as d:
            json.dump({'o': o, 'b': b}, d, separators=(',', ':'))
        toplam += os.path.getsize(yol)
    with open(os.path.join(KOK, 'bilgi.json'), 'w', encoding='utf-8') as d:
        json.dump({'tarih': time.strftime('%Y-%m-%d'), 'bina': sayi, 'kare': len(kareler), 'z': Z}, d)
    print(f'{sayi} bina, {len(kareler)} kare, {toplam / 1e6:.1f} MB, {time.time() - bas:.0f} sn')


if __name__ == '__main__':
    main(sys.argv[1])
