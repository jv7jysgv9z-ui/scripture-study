#!/usr/bin/env python3
"""Build the satellite view for the Bible maps: cloud-free Sentinel-2 mosaics cut into Web Mercator tiles.

Usage:
  pip install rasterio mgrs numpy pillow scipy
  python3 -I scripts/data/build-satellite.py <ne_10m_ocean.geojson> [outDir=public/data/satellite] [workDir=/tmp/s2work]

Source: Copernicus Sentinel-2 Level-2A surface reflectance (red, green and blue bands), read straight from the free
"Sentinel-2 Cloud-Optimized GeoTIFFs" open data bucket on AWS (s3://sentinel-cogs, no account needed).
Copernicus Sentinel data are free for any use, including commercial, with the credit
"Contains modified Copernicus Sentinel data 2024".

For each 110 km Sentinel-2 grid square the script takes the clearest summer 2024 images (least cloud,
fewest empty pixels), reads only the low-resolution overview it needs, reprojects them to Web Mercator
and takes the per-pixel median, which removes most clouds and their shadows. Open sea fades to
transparent a few km offshore (Natural Earth ocean polygon), so the app's own sea colour shows there
instead of a patchwork of passes with different sun glint. Three nested areas are
built at increasing detail (see REGIONS), then cut into 256 px WebP tiles:

  <outDir>/<z>/<x>/<y>.webp      tiles, transparent where there is no image
  <outDir>/index.json            {"tiles": {"<z>": [[x, y], ...]}, "credit": ...}

Because the tiles are static files shipped with the app, the satellite view costs nothing per user.
"""
import json, math, os, re, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
os.environ.setdefault('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tif')
os.environ.setdefault('GDAL_HTTP_MAX_RETRY', '4')
os.environ.setdefault('GDAL_HTTP_RETRY_DELAY', '2')
import mgrs
import rasterio
from rasterio.warp import reproject, transform_bounds, Resampling
from rasterio.transform import from_origin
from rasterio.windows import from_bounds
from rasterio.features import rasterize
from scipy.ndimage import distance_transform_edt
import warnings
warnings.filterwarnings('ignore', 'All-NaN slice')

HERE = os.path.dirname(os.path.abspath(__file__))
OCEAN = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, '..', '..', 'public', 'data', 'satellite')
WORK = sys.argv[3] if len(sys.argv) > 3 else '/tmp/s2work'
os.makedirs(OUT, exist_ok=True)
os.makedirs(WORK, exist_ok=True)

BUCKET = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com'
YEAR, MONTHS = 2024, (7, 8, 6, 9, 5)  # clearest months first
SCENES = 3        # passes in each median
CANDIDATES = 8    # passes to fall back on where the best ones leave holes

# name, lon0, lat0, lon1, lat1, lowest zoom, highest zoom, TCI overview level (0 = 20 m, 1 = 40 m, 2 = 80 m, 3 = 160 m)
REGIONS = [
    ('lands', 11.5, 23.5, 49.5, 42.5, 5, 8, 3),    # Rome and Greece to the Persian Gulf, the Nile to the Black Sea
    ('levant', 31.5, 28.0, 39.0, 35.5, 9, 10, 2),  # Sinai, Canaan, Lebanon, Damascus, Transjordan
    ('israel', 34.0, 29.4, 36.5, 33.6, 11, 12, 1), # the land of Israel in detail
]

if os.environ.get('SAT_ONLY'):  # build one area only, for testing
    REGIONS = [r for r in REGIONS if r[0] == os.environ['SAT_ONLY']]

R = 6378137.0
def merc(lon, lat):
    return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
ORIGIN = math.pi * R  # Web Mercator half-width in metres
def res(z):
    return 2 * ORIGIN / (256 * 2 ** z)

_m = mgrs.MGRS()
def grid_squares(lon0, lat0, lon1, lat1, step=0.2):
    out = set()
    lat = lat0
    while lat <= lat1 + 1e-9:
        lon = lon0
        while lon <= lon1 + 1e-9:
            out.add(_m.toMGRS(lat, lon, MGRSPrecision=0))
            lon += step
        lat += step
    return sorted(out)

def get(url, timeout=60):
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return r.read()

def list_prefixes(prefix):
    xml = get(f'{BUCKET}/?list-type=2&delimiter=/&prefix={prefix}').decode()
    return re.findall(r'<Prefix>([^<]+/)</Prefix>', xml)[1:] if '<CommonPrefixes>' in xml else []

def scenes_for(sq):
    """Candidate summer passes for one grid square, best first, as [score, folder url, scale, offset]."""
    cache = os.path.join(WORK, f'cands2-{sq}.json')
    if os.path.exists(cache):
        return json.load(open(cache))
    zone, band, square = sq[:2], sq[2], sq[3:]
    zone = str(int(zone))
    found = []
    for mo in MONTHS:
        # Stop looking once there are plenty of near-cloudless, full passes to choose from.
        if sum(1 for f in found if f[0] < 10) >= CANDIDATES:
            break
        for p in list_prefixes(f'sentinel-s2-l2a-cogs/{zone}/{band}/{square}/{YEAR}/{mo}/'):
            sid = p.rstrip('/').split('/')[-1]
            try:
                item = json.loads(get(f'{BUCKET}/{p}{sid}.json'))
            except Exception:
                continue
            pr = item['properties']
            cloud = pr.get('eo:cloud_cover', 100)
            nodata = pr.get('s2:nodata_pixel_percentage', 100)
            if cloud > 20 or nodata > 90:
                continue
            rb = (item['assets'].get('red', {}).get('raster:bands') or [{}])[0]
            # Passes at the edge of a satellite's swath leave part of the square empty; prefer full ones.
            found.append([cloud * 3 + nodata * 0.5, f'{BUCKET}/{p}', rb.get('scale', 0.0001), rb.get('offset', 0), nodata])
    found.sort()
    # A square at the edge of two satellite tracks is only partly seen by each, and every pass on one track
    # misses the same wedge. Keep the best passes, plus the best few whose coverage differs (the other
    # track), so the wedge can be filled.
    best = found[:CANDIDATES - 3]
    other = [f for f in found[CANDIDATES - 3:] if best and abs(f[4] - best[0][4]) > 15][:3]
    found = best + other
    json.dump(found, open(cache, 'w'))
    return found

# Reflectance 0–0.45 mapped to 0–255 with a gentle curve: bright desert keeps its detail, dark
# fields and water aren't crushed.
def tone_refl(refl):
    return np.clip(np.clip(refl, 0, None) / 0.45, 0, 1) ** (1 / 2.3) * 255

def fill_holes(canvas, hole):
    """Pull-push fill: average the image down until the holes vanish, then take their colour from there."""
    rgb = canvas[:3].astype(np.float32)
    a = (canvas[3] > 0).astype(np.float32)
    levels = []
    while True:
        levels.append((rgb, a))
        if a.min() > 0 or min(a.shape) < 2:
            break
        h, w = a.shape[0] // 2 * 2, a.shape[1] // 2 * 2
        pr = (rgb[:, :h, :w] * a[:h, :w])
        pr = pr[:, 0::2, 0::2] + pr[:, 1::2, 0::2] + pr[:, 0::2, 1::2] + pr[:, 1::2, 1::2]
        pa = a[0:h:2, 0:w:2] + a[1:h:2, 0:w:2] + a[0:h:2, 1:w:2] + a[1:h:2, 1:w:2]
        rgb = np.where(pa > 0, pr / np.maximum(pa, 1e-6), 0)
        a = (pa > 0).astype(np.float32)
    # Push back up: every empty pixel takes its parent's colour.
    rgb, a = levels[-1]
    for frgb, fa in reversed(levels[:-1]):
        up = np.repeat(np.repeat(rgb, 2, axis=1), 2, axis=2)
        up = np.pad(up, ((0, 0), (0, max(0, fa.shape[0] - up.shape[1])), (0, max(0, fa.shape[1] - up.shape[2]))), mode='edge')[:, :fa.shape[0], :fa.shape[1]]
        rgb = np.where(fa > 0, frgb, up)
    return np.vstack([rgb[:, hole].astype(np.uint8), np.full((1, hole.sum()), 255, np.uint8)])

def build_region(name, lon0, lat0, lon1, lat1, zmin, zmax, level):
    r = res(zmax)
    block = 256 * 2 ** (zmax - zmin)  # align the canvas to whole tiles at the lowest zoom
    mx0, my0 = merc(lon0, lat0)
    mx1, my1 = merc(lon1, lat1)
    px0 = math.floor((mx0 + ORIGIN) / r / block) * block
    px1 = math.ceil((mx1 + ORIGIN) / r / block) * block
    py0 = math.floor((ORIGIN - my1) / r / block) * block
    py1 = math.ceil((ORIGIN - my0) / r / block) * block
    W, H = px1 - px0, py1 - py0
    left, top = px0 * r - ORIGIN, ORIGIN - py0 * r
    transform = from_origin(left, top, r, r)
    canvas = np.zeros((4, H, W), np.uint8)
    print(f'[{name}] canvas {W}x{H} at z{zmax}', flush=True)

    # Open sea, used to judge whether a square still has holes and to fade the sea out at the end.
    shapes = []
    for f in json.load(open(OCEAN))['features']:
        g = f['geometry']
        polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
        for poly in polys:
            shapes.append({'type': 'Polygon', 'coordinates': [[merc(max(min(lon, 180), -180), max(min(lat, 85), -85)) for lon, lat, *_ in ring] for ring in poly]})
    sea = rasterize(((sh, 1) for sh in shapes), out_shape=(H, W), transform=transform, fill=0, dtype='uint8')
    squares = grid_squares(lon0, lat0, lon1, lat1)
    with ThreadPoolExecutor(20) as ex:
        picks = dict(zip(squares, ex.map(scenes_for, squares)))
    todo = [(sq, p) for sq, p in picks.items() if p]
    print(f'[{name}] {len(squares)} grid squares, {len(todo)} with clear scenes', flush=True)

    def read_pass(cand, box):
        """One pass reprojected onto the canvas window box=(r0, r1, c0, c1): float reflectance, NaN where empty."""
        _, folder, scale, offset, _nd = cand
        r0, r1, c0, c1 = box
        out = np.full((3, r1 - r0, c1 - c0), np.nan, np.float32)
        dst_t = from_origin(left + c0 * r, top - r0 * r, r, r)
        for i, b in enumerate(('B04', 'B03', 'B02')):
            with rasterio.open('/vsicurl/' + folder + b + '.tif', overview_level=level) as src:
                bb = transform_bounds('EPSG:3857', src.crs, dst_t.c, dst_t.f - (r1 - r0) * r, dst_t.c + (c1 - c0) * r, dst_t.f)
                sb = src.bounds
                ib = (max(bb[0], sb.left), max(bb[1], sb.bottom), min(bb[2], sb.right), min(bb[3], sb.top))
                if ib[0] >= ib[2] or ib[1] >= ib[3]:
                    return None
                w = from_bounds(*ib, transform=src.transform).round_offsets().round_lengths()
                data = src.read(1, window=w)
                dst = np.zeros((r1 - r0, c1 - c0), np.uint16)
                reproject(data, dst, src_transform=src.window_transform(w), src_crs=src.crs, src_nodata=0,
                          dst_transform=dst_t, dst_crs='EPSG:3857', dst_nodata=0,
                          resampling=Resampling.average if level >= 2 else Resampling.bilinear)
                # The bucket's files carry the STAC "offset: -0.1" label, but their values are already
                # harmonised (open water reads ~0.03, not ~0.13), so only the scale is applied.
                out[i] = np.where(dst > 0, dst * scale, np.nan)
        return out

    def composite(job):
        sq, cands = job
        keep = os.path.join(WORK, f'{name}-{px0}-{py0}-{sq}.npz')  # tied to this canvas's position
        if os.path.exists(keep):  # composites are cached so the colours can be re-tuned without downloading again
            z_ = np.load(keep)
            return sq, tuple(int(v) for v in z_['box']), z_['med'].astype(np.float32)
        res_ = composite_fresh(sq, cands)
        if res_:
            np.savez(keep, box=np.array(res_[1]), med=res_[2].astype(np.float16))
        return res_

    def composite_fresh(sq, cands):
        # The square's footprint on the canvas, from its first pass's bounds.
        try:
            with rasterio.open('/vsicurl/' + cands[0][1] + 'B04.tif', overview_level=level) as src:
                mb = transform_bounds(src.crs, 'EPSG:3857', *src.bounds)
                sb, crs = src.bounds, src.crs
        except Exception as e:
            print(f'  {sq}: failed: {e}', flush=True)
            return None
        c0 = max(0, int((mb[0] - left) / r)); c1 = min(W, int(math.ceil((mb[2] - left) / r)))
        r0 = max(0, int((top - mb[3]) / r)); r1 = min(H, int(math.ceil((top - mb[1]) / r)))
        if c0 >= c1 or r0 >= r1:
            return None
        box = (r0, r1, c0, c1)
        # Land pixels inside the square's own (tilted) outline: these should end up with an image.
        from rasterio.warp import transform as warp_pts
        n = 20
        xs = [sb.left + (sb.right - sb.left) * i / n for i in range(n)] + [sb.right] * n + [sb.right - (sb.right - sb.left) * i / n for i in range(n)] + [sb.left] * n
        ys = [sb.bottom] * n + [sb.bottom + (sb.top - sb.bottom) * i / n for i in range(n)] + [sb.top] * n + [sb.top - (sb.top - sb.bottom) * i / n for i in range(n)]
        mx, my = warp_pts(crs, 'EPSG:3857', xs, ys)
        foot = rasterize([({'type': 'Polygon', 'coordinates': [list(zip(mx, my)) + [(mx[0], my[0])]]}, 1)], out_shape=(r1 - r0, c1 - c0),
                         transform=from_origin(left + c0 * r, top - r0 * r, r, r), fill=0, dtype='uint8').astype(bool)
        want = foot & (sea[r0:r1, c0:c1] == 0)
        stack, used = [], 0
        for cand in cands:
            if len(stack) >= SCENES:
                # Enough for a median: only keep reading while some pixels are still empty.
                have = np.isfinite(np.stack(stack)[:, 0]).any(axis=0)
                if not want.any() or (have & want).sum() >= 0.998 * want.sum():
                    break
            try:
                px = read_pass(cand, box)
            except Exception as e:
                print(f'  {sq}: {cand[1].split("/")[-2]} failed: {e}', flush=True)
                continue
            if px is None:
                continue
            stack.append(px)
            used += 1
        if not stack:
            return None
        s_ = np.stack(stack)
        # Clouds are bright and shadows dark, so the median of the clear passes drops both.
        # Passes beyond the first few only fill holes, because the median of all of them would
        # wash out where they overlap.
        main = s_[:SCENES]
        med = np.nanmedian(main, axis=0) if len(main) > 1 else main[0]
        for extra in s_[SCENES:]:
            hole = ~np.isfinite(med[0])
            for bnd in range(3):
                med[bnd][hole] = extra[bnd][hole]
        return sq, box, med

    done = 0
    # Sharper levels hold much bigger arrays per square, so fewer run at once.
    with ThreadPoolExecutor(6 if level >= 2 else 2) as ex:
        for res_ in ex.map(composite, todo):
            done += 1
            if not res_:
                continue
            sq, (r0, r1, c0, c1), med = res_
            ok = ~np.isnan(med[0])
            tgt = canvas[:, r0:r1, c0:c1]
            fill = ok & (tgt[3] == 0)
            for bnd in range(3):
                tgt[bnd][fill] = tone_refl(med[bnd][fill]).astype(np.uint8)
            tgt[3][fill] = 255
            if done % 20 == 0:
                print(f'  [{name}] {done}/{len(todo)}', flush=True)

    # Fill the last small gaps on land (slivers no clear pass covered) by smudging in the colours around them.
    bx0 = int((merc(lon0, lat0)[0] - left) / r); bx1 = int((merc(lon1, lat1)[0] - left) / r)
    by0 = int((top - merc(lon0, lat1)[1]) / r); by1 = int((top - merc(lon0, lat0)[1]) / r)
    inbox = np.zeros((H, W), bool)
    inbox[max(by0, 0):by1, max(bx0, 0):bx1] = True
    hole = (canvas[3] == 0) & (sea == 0) & inbox
    if hole.any():
        print(f'[{name}] filling {hole.sum()} empty land pixels', flush=True)
        canvas[:, hole] = fill_holes(canvas, hole)
        canvas[3][hole] = 255

    # Fade the open sea out between 1 and 4 km from the (approximate) coast.
    # (Measured on a quarter-size grid to keep memory down; a 4-pixel step is fine for a 3 km fade.)
    q = 4 if level < 2 else 1
    dist = distance_transform_edt(sea[::q, ::q]).astype(np.float32) * (r * q)
    keep = np.clip((4000 - dist) / 3000, 0, 1)
    if q > 1:
        keep = np.repeat(np.repeat(keep, q, axis=0), q, axis=1)[:H, :W]
    canvas[3] = (canvas[3] * keep).astype(np.uint8)
    del dist, keep
    return canvas, px0, py0, zmin, zmax

def cut(canvas, px0, py0, zmin, zmax, index):
    img = Image.fromarray(np.ascontiguousarray(canvas.transpose(1, 2, 0)), 'RGBA')
    x0, y0 = px0 // 256, py0 // 256
    for z in range(zmax, zmin - 1, -1):
        w, h = img.size
        n = 0
        for ty in range(h // 256):
            for tx in range(w // 256):
                t = img.crop((tx * 256, ty * 256, tx * 256 + 256, ty * 256 + 256))
                a = np.asarray(t)[..., 3]
                if a.max() == 0:
                    continue
                d = os.path.join(OUT, str(z), str(x0 + tx))
                os.makedirs(d, exist_ok=True)
                if a.min() == 255:
                    t.convert('RGB').save(os.path.join(d, f'{y0 + ty}.webp'), 'WEBP', quality=70, method=6)
                else:
                    t.save(os.path.join(d, f'{y0 + ty}.webp'), 'WEBP', quality=70, method=6, exact=False)
                index.setdefault(str(z), []).append([x0 + tx, y0 + ty])
                n += 1
        print(f'  z{z}: {n} tiles', flush=True)
        if z > zmin:
            img = img.convert('RGBa').resize((w // 2, h // 2), Image.LANCZOS).convert('RGBA')
            x0, y0 = x0 // 2, y0 // 2

index = {}
for reg in REGIONS:
    canvas, px0, py0, zmin, zmax = build_region(*reg)
    cut(canvas, px0, py0, zmin, zmax, index)
    del canvas
json.dump({
    'credit': f'Contains modified Copernicus Sentinel data {YEAR}',
    'maxZoom': max(r[6] for r in REGIONS),
    'tiles': index,
}, open(os.path.join(OUT, 'index.json'), 'w'), separators=(',', ':'))
total = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(OUT) for f in fs)
print(f'done: {sum(len(v) for v in index.values())} tiles, {total / 1e6:.1f} MB')
