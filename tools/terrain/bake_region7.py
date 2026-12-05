# Region 7 terrain test (art/region7-terrain): real heights for the Crusader coast and Mount Lebanon from ETOPO 2022.
# Reads the 15" tile ETOPO_2022_v1_15s_N45E030_surface.tif (NOAA NCEI; lat 30-45 N, lon 30-45 E), cuts the region's box,
# resamples it to a 1/120 deg grid, smooths the small relief (the game squeezes distance ~220x but height only ~25x, so
# unsmoothed real slopes would turn into cliffs), and writes data/gen/region7.json:
#   elev  : metres above the sea, int16, base64 (smoothed; sea floor kept so the coast comes from the data)
#   mask  : 0-255, how much region 7's new terrain applies (region 7 by the W0 rule, eased out over ~0.2 deg)
#   relief: 0-255, the local roughness of the real ground (unsmoothed minus smoothed), so the game's detail noise is
#           strong on rugged ground (the Lebanon gorges) and quiet on the plains
# Usage: python3 tools/terrain/bake_region7.py ETOPO.tif [regions.json]
import sys, json, base64, os
import numpy as np
from PIL import Image
from scipy import ndimage

TIF = sys.argv[1]
REG = sys.argv[2] if len(sys.argv) > 2 else 'data/world/regions.json'
LON0, LON1, LAT0, LAT1, D = 32.0, 39.6, 30.8, 36.9, 1 / 120
REGIONS = (7, 8)  # the user, 5 Dec: Inland Syria too, on the same art card as region 7

im = np.array(Image.open(TIF), dtype=np.float32)  # 3600 x 3600, row 0 = 45 N, col 0 = 30 E
nx = int(round((LON1 - LON0) / D)) + 1
ny = int(round((LAT1 - LAT0) / D)) + 1
lons = LON0 + np.arange(nx) * D
lats = LAT0 + np.arange(ny) * D
# pixel centres at 30 + (c + .5)/240, 45 - (r + .5)/240
cc = (lons - 30) * 240 - 0.5
rr = (45 - lats) * 240 - 0.5
R, C = np.meshgrid(rr, cc, indexing='ij')
# area-average 2x2 source pixels (15" -> 30") before sampling, then bilinear
src = ndimage.uniform_filter(im, 2)
e = ndimage.map_coordinates(src, [R, C], order=1)
# smoothing: sigma ~ 1.6 km on land; the sea floor more (only the shelf matters)
# sea = below 0 and joined to the open Mediterranean (the Dead Sea and the Jordan rift stay land; the game's lakes fill them)
lab, _ = ndimage.label(e < 0)
land = ~np.isin(lab, np.unique(lab[:, 0][lab[:, 0] > 0]))
es = ndimage.gaussian_filter(e, 1.9)
relief = np.clip(np.abs(e - es) / 160.0, 0, 1)
relief = ndimage.gaussian_filter(relief, 2.5)
es = np.where(land, np.maximum(es, 1.0), np.minimum(es, -2.0))  # land below the sea (Dead Sea rift) lifts to 1 m; the game deepens it with its lakes  # keep the real coastline
elev = np.clip(np.round(es), -3000, 4000).astype(np.int16)

# region 7 mask, the W0 rule: the region whose anchors (and its variants' anchors) weigh most
reg = json.load(open(REG))
COS = np.cos(np.radians(38))
LA, LO = np.meshgrid(lats, lons, indexing='ij')
best = np.zeros_like(LA)
w7 = np.zeros_like(LA)
for r in reg['regions']:
    anc = list(r.get('anchors', []))
    for v in r.get('variants', []) or []:
        if not v.get('shared'):
            anc += v.get('anchors', [])
    w = np.zeros_like(LA)
    for lo, la, rad in anc:
        d2 = ((LO - lo) * COS) ** 2 + (LA - la) ** 2
        w += np.exp(-d2 / (2 * rad * rad))
    if r['id'] in REGIONS:
        w7 = np.maximum(w7, w)
    else:
        best = np.maximum(best, w)
m = ((w7 >= best) & (w7 > 0.02)).astype(np.float32)
m = ndimage.gaussian_filter(m, 7)  # ~0.06 deg ease
m = np.clip((m - 0.15) / 0.7, 0, 1)
m = m * m * (3 - 2 * m)
# ease to nothing at the box's edges (Antioch and Aleppo reach the north edge)
edge = np.minimum.reduce([LO - LON0, LON1 - LO, LA - LAT0, LAT1 - LA])
m *= np.clip(edge / 0.2, 0, 1) ** 2

b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
out = {
    'about': 'Regions 7 and 8 terrain test: ETOPO 2022 15" (NOAA NCEI), smoothed, 1/120 deg; written by tools/terrain/bake_region7.py. Row 0 = lat0, little-endian.',
    'lon0': LON0, 'lat0': LAT0, 'd': D, 'nx': nx, 'ny': ny,
    'elev': b64(elev.astype('<i2')),
    'mask': b64(np.round(m * 255).astype(np.uint8)),
    'relief': b64(np.round(relief * 255).astype(np.uint8)),
}
os.makedirs('data/gen', exist_ok=True)
json.dump(out, open('data/gen/region7.json', 'w'))
print('grid', nx, ny, 'max elev', int(elev.max()), 'mask cells', int((m > 0.5).sum()), 'size', os.path.getsize('data/gen/region7.json'))
# preview: elevation shaded, mask outlined
if os.environ.get('PREVIEW'):
    g = np.clip(es / 3000, -0.05, 1)
    img = np.zeros((ny, nx, 3))
    img[..., 0] = np.where(es > 0, 0.3 + 0.7 * g, 0.1)
    img[..., 1] = np.where(es > 0, 0.4 + 0.5 * g, 0.2)
    img[..., 2] = np.where(es > 0, 0.2 + 0.6 * g, 0.5)
    edge = (np.abs(ndimage.sobel(m > 0.5)) > 0)
    img[edge] = [1, 0, 0]
    Image.fromarray((img[::-1] * 255).astype(np.uint8)).resize((nx * 2, ny * 2)).save(os.environ['PREVIEW'])
