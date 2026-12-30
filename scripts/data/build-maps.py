#!/usr/bin/env python3
"""Build the Bible maps data in public/data/maps/.

Usage:
  python3 -I scripts/data/build-maps.py <ancient.jsonl> <natural-earth-geojson-dir> <tile-cache-dir> [outDir]

Inputs (all free to redistribute; see public/data/SOURCES.md):
  * ancient.jsonl  OpenBible.info Bible Geocoding Data (CC BY 4.0)
                   https://raw.githubusercontent.com/openbibleinfo/Bible-Geocoding-Data/main/data/ancient.jsonl
  * Natural Earth  10m land, ocean, lakes, rivers_lake_centerlines GeoJSON (public domain)
                   https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/<name>.geojson
  * Terrain Tiles  Terrarium PNG elevation tiles on AWS Open Data (SRTM/GMTED2010 USGS, ETOPO1 NOAA, EU-DEM Copernicus),
                   https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png
                   downloaded into the tile cache on first run.

Outputs:
  places.json     {places: [[name, kind, x, y, conf, ident, alts, verses, type]], ...}
  base.json       SVG path strings for land, sea, lakes and rivers, in Web Mercator pixels at zoom 10
  relief-z5.webp, relief-z8.webp, relief-z10.webp   grey hillshade images (128 = flat) and their bounds in base.json

Everything is drawn from files shipped with the app, so the map needs no tile server or API key
and costs nothing however many people use it.
"""
import json, math, os, re, sys, urllib.request
import numpy as np
from PIL import Image

ANCIENT, NE_DIR, TILE_DIR = sys.argv[1:4]
OUT = sys.argv[4] if len(sys.argv) > 4 else os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'data', 'maps')
os.makedirs(OUT, exist_ok=True)
os.makedirs(TILE_DIR, exist_ok=True)

Z = 10                      # coordinate zoom: 1 unit = 1 Web Mercator pixel at zoom 10
WORLD = 256 * 2 ** Z
BOUNDS = (-10.0, 8.0, 70.0, 47.0)  # lon/lat box holding every located place (Tarshish in Spain to India)

def merc(lon, lat):
    lat = max(min(lat, 85.0), -85.0)
    x = (lon + 180) / 360 * WORLD
    s = math.sin(math.radians(lat))
    y = (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * WORLD
    return x, y

X0, Y1 = merc(BOUNDS[0], BOUNDS[1])
X1, Y0 = merc(BOUNDS[2], BOUNDS[3])

# ---------------------------------------------------------------- places
books = json.load(open(os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'data', 'books.json')))
by_osis = {b['osis']: b['id'] for b in books}
counts = json.load(open(os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'data', 'verse-counts.json')))

def strip_tags(s):
    return re.sub(r'<[^>]+>', '', s or '').strip()

def ref_key(osis):
    m = re.match(r'^([1-3]?[A-Za-z]+)\.(\d+)\.(\d+)$', osis)
    if not m or m.group(1) not in by_osis:
        return None
    return by_osis[m.group(1)] * 1_000_000 + int(m.group(2)) * 1000 + int(m.group(3))

KIND = {  # map OpenBible types to the four marker styles the app draws
    'settlement': 'city', 'district in settlement': 'city', 'structure': 'city', 'gate': 'city', 'hall': 'city',
    'room': 'city', 'fortification': 'city', 'altar': 'city', 'campsite': 'camp',
    'region': 'region', 'people group': 'region', 'natural area': 'region', 'field': 'region', 'forest': 'region',
}
def kind_of(types):
    for t in types:
        if t in KIND:
            return KIND[t]
    if any(t in ('river', 'body of water', 'spring', 'pool', 'well', 'wadi', 'canal', 'ford') for t in types):
        return 'water'
    return 'nature'  # mountains, hills, valleys, islands, trees, roads…

places, dropped, refs = [], [], 0
for line in open(ANCIENT, encoding='utf8'):
    r = json.loads(line)
    verses = sorted({k for k in (ref_key(v['osis']) for v in r.get('verses', [])) if k})
    if not verses:
        continue
    # Each identification is a candidate modern location; take the best-scoring one with coordinates.
    cands = []
    for ident in r.get('identifications', []):
        for res in ident.get('resolutions', []):
            if res.get('lonlat'):
                lon, lat = map(float, res['lonlat'].split(','))
                cands.append((ident['score']['time_total'], lon, lat, strip_tags(ident.get('description')), res.get('lonlat_type') or ''))
                break
    if not cands:
        dropped.append(r['friendly_id'])
        continue
    cands.sort(key=lambda c: -c[0])
    best = cands[0]
    x, y = merc(best[1], best[2])
    alts = []
    for c in cands[1:4]:
        if c[0] < 50:
            continue
        ax, ay = merc(c[1], c[2])
        alts.append([round(ax), round(ay), c[0], c[3]])
    name = re.sub(r' \d+$', '', r['friendly_id'])
    places.append([name, kind_of(r.get('types', [])), round(x), round(y), best[0], best[3], alts, verses, (r.get('types') or [''])[0]])
    refs += len(verses)

places.sort(key=lambda p: (p[0], p[7][0]))
json.dump({
    'source': 'OpenBible.info Bible Geocoding Data (CC BY 4.0)',
    'zoom': Z,
    'places': places,
}, open(os.path.join(OUT, 'places.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
print(f'places: {len(places)} located, {refs} verse mentions; no location: {len(dropped)} {dropped}')

# ---------------------------------------------------------------- vector base map
def clip_poly(ring, x0, y0, x1, y1):
    """Sutherland–Hodgman clip of one ring to a rectangle (good enough for filled shapes)."""
    def clip(pts, inside, inter):
        out = []
        for i in range(len(pts)):
            a, b = pts[i - 1], pts[i]
            ia, ib = inside(a), inside(b)
            if ib:
                if not ia: out.append(inter(a, b))
                out.append(b)
            elif ia:
                out.append(inter(a, b))
        return out
    def ix(xv):
        return lambda a, b: (xv, a[1] + (b[1] - a[1]) * (xv - a[0]) / (b[0] - a[0]))
    def iy(yv):
        return lambda a, b: (a[0] + (b[0] - a[0]) * (yv - a[1]) / (b[1] - a[1]), yv)
    pts = ring
    for inside, inter in ((lambda p: p[0] >= x0, ix(x0)), (lambda p: p[0] <= x1, ix(x1)),
                          (lambda p: p[1] >= y0, iy(y0)), (lambda p: p[1] <= y1, iy(y1))):
        if not pts: break
        pts = clip(pts, inside, inter)
    return pts

def clip_line(line, x0, y0, x1, y1):
    parts, cur = [], []
    for p in line:
        if x0 <= p[0] <= x1 and y0 <= p[1] <= y1:
            cur.append(p)
        elif cur:
            parts.append(cur); cur = []
    if cur: parts.append(cur)
    return [p for p in parts if len(p) > 1]

def simplify(pts, tol):
    """Douglas–Peucker."""
    if len(pts) < 3: return pts
    a = np.array(pts)
    keep = np.zeros(len(a), bool); keep[0] = keep[-1] = True
    stack = [(0, len(a) - 1)]
    while stack:
        s, e = stack.pop()
        if e - s < 2: continue
        p, q = a[s], a[e]
        seg = a[s + 1:e]
        d = q - p
        n = math.hypot(*d)
        dist = np.abs(d[0] * (seg[:, 1] - p[1]) - d[1] * (seg[:, 0] - p[0])) / n if n else np.hypot(*(seg - p).T)
        i = int(np.argmax(dist))
        if dist[i] > tol:
            keep[s + 1 + i] = True
            stack += [(s, s + 1 + i), (s + 1 + i, e)]
    return a[keep].tolist()

def to_path(rings, closed, tol, min_area=0):
    out = []
    for ring in rings:
        ring = simplify(ring, tol)
        if closed and len(ring) < 4: continue
        if closed and min_area:
            xs, ys = zip(*ring)
            area = abs(sum(xs[i] * ys[i - 1] - xs[i - 1] * ys[i] for i in range(len(ring)))) / 2
            if area < min_area: continue
        pts = [(round(x), round(y)) for x, y in ring]
        d = 'M' + str(pts[0][0]) + ' ' + str(pts[0][1])
        px, py = pts[0]
        for x, y in pts[1:]:
            if (x, y) == (px, py): continue
            d += 'l' + str(x - px) + ' ' + str(y - py)
            px, py = x, y
        out.append(d + ('z' if closed else ''))
    return ''.join(out)

def geoms(name, keep=lambda p: True):
    g = json.load(open(os.path.join(NE_DIR, name + '.geojson')))
    for f in g['features']:
        if not keep(f['properties']): continue
        geom = f['geometry']
        if geom is None: continue
        polys = geom['coordinates']
        if geom['type'] in ('Polygon', 'MultiLineString'): polys = [polys]
        if geom['type'] == 'LineString': polys = [[polys]]
        for poly in polys:
            yield f['properties'], [[merc(lon, lat) for lon, lat, *_ in ring] for ring in poly]

PAD = 4000
box = (X0 - PAD, Y0 - PAD, X1 + PAD, Y1 + PAD)

def polys_layer(name, tol, keep=lambda p: True, min_area=0):
    rings = []
    for _, poly in geoms(name, keep):
        for ring in poly:
            xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
            if max(xs) < box[0] or min(xs) > box[2] or max(ys) < box[1] or min(ys) > box[3]: continue
            c = clip_poly(ring, *box)
            if len(c) >= 3: rings.append(c)
    return to_path(rings, True, tol, min_area)

# Reservoirs and other modern lakes didn't exist in Bible times.
MODERN = {'Lake Razazah', 'Aydar Ko‘l', 'Sarygamysh Köli', 'Great Bitter Lake'}
base = {
    'zoom': Z,
    'bounds': [round(X0), round(Y0), round(X1), round(Y1)],
    'sea': polys_layer('ne_10m_ocean', 0.6),
    'lakes': polys_layer('ne_10m_lakes', 0.6, lambda p: p.get('featurecla') != 'Reservoir' and p.get('name') not in MODERN, 20),
}
rivers = []
for props, poly in geoms('ne_10m_rivers_lake_centerlines', lambda p: (p.get('featurecla') or '').startswith('River') and (p.get('scalerank') or 99) <= 9):
    for line in poly:
        rivers += clip_line(line, *box)
base['rivers'] = to_path(rivers, False, 0.8)

# ---------------------------------------------------------------- relief (hillshade) images
def tile(z, x, y):
    path = os.path.join(TILE_DIR, f'{z}-{x}-{y}.png')
    if not os.path.exists(path):
        url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
        with urllib.request.urlopen(url, timeout=60) as r, open(path, 'wb') as f:
            f.write(r.read())
    a = np.asarray(Image.open(path).convert('RGB'), dtype=np.float64)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768

def relief(z, lon0, lat0, lon1, lat1, quality):
    s = 2 ** (Z - z)
    ax, ay = merc(lon0, lat1); bx, by = merc(lon1, lat0)
    tx0, ty0, tx1, ty1 = int(ax / s // 256), int(ay / s // 256), int(bx / s // 256), int(by / s // 256)
    elev = np.vstack([np.hstack([tile(z, x, y) for x in range(tx0, tx1 + 1)]) for y in range(ty0, ty1 + 1)])
    # Hillshade: light from the north-west, 45° up. Exaggerate low zooms so mountains still show.
    lat_mid = (lat0 + lat1) / 2
    m_per_px = 156543.034 * math.cos(math.radians(lat_mid)) / 2 ** z
    exag = {5: 6.0, 8: 2.5, 10: 1.6}.get(z, 2.0)
    e = np.maximum(elev, -500)  # keep the Dead Sea basin, flatten deep sea floor (drawn over by the sea anyway)
    gy, gx = np.gradient(e * exag, m_per_px)
    slope = np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gx, gy)
    az, alt = math.radians(315), math.radians(45)
    shade = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    flat = math.sin(alt)
    img = np.clip(128 + (shade - flat) * 150, 0, 255).astype(np.uint8)
    out = f'relief-z{z}.webp'
    Image.fromarray(img, 'L').save(os.path.join(OUT, out), 'WEBP', quality=quality, method=6)
    return {'src': out, 'x': tx0 * 256 * s, 'y': ty0 * 256 * s, 'w': img.shape[1] * s, 'h': img.shape[0] * s}

base['relief'] = [
    relief(5, *BOUNDS, 70),
    relief(8, 29.0, 26.5, 41.0, 37.5, 62),    # Egypt's delta, Sinai, Canaan, Syria
    relief(10, 34.1, 30.5, 36.3, 33.6, 58),   # the land of Israel in detail
]
json.dump(base, open(os.path.join(OUT, 'base.json'), 'w'), separators=(',', ':'))
for f in sorted(os.listdir(OUT)):
    print(f, os.path.getsize(os.path.join(OUT, f)))
