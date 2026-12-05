#!/usr/bin/env python3
"""Caravan 0.6 Foundations: build the development map (one self-contained HTML page) from the game's own data.

    python3 build.py && python3 tools/devmap/run_check.py && python3 tools/devmap/build_devmap.py

Inputs:  data/geo/geo.json (land and lakes), data/world/regions.json (W0 art regions, via regions.py), tools/devmap/out/map.json and placement.json (written by run_check.py from the
         running game), tools/devmap/out/placement-baseline.json if present (the bugs before Foundations' fixes).
Output:  tools/devmap/out/devmap.html, published to the dev map artifact at every wrap-up."""
import base64, io, json, os, re, sys, time
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import regions as REG

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(HERE, 'out')


def load_geo():  # Lodestone 0.1.2: the grid lives in data/geo/geo.json
    g = json.load(open(os.path.join(ROOT, 'data', 'geo', 'geo.json')))
    return {'grid': g['grid'], 'land': g['land'], 'lakes': g['lakes']}


def land_png(geo):
    g = geo['grid']; nx, ny = g['nx'], g['ny']
    img = Image.new('RGBA', (nx, ny), (0, 0, 0, 0)); px = img.load()
    k = 0; land = geo['land']
    for i in range(0, len(land), 2):
        v, n = land[i], land[i + 1]
        if v:
            for q in range(k, k + n):
                x, y = q % nx, q // nx
                px[x, ny - 1 - y] = (214, 201, 168, 255)
        k += n
    buf = io.BytesIO(); img.save(buf, 'PNG', optimize=True)
    return base64.b64encode(buf.getvalue()).decode(), g


def rle(a):  # row-major from the south row, as the land grid: [value, count, value, count, …]
    f = a.ravel(); out = []; i = 0; n = len(f)
    idx = np.flatnonzero(np.diff(f)) + 1; starts = np.r_[0, idx]; ends = np.r_[idx, n]
    for s0, e0 in zip(starts, ends): out += [int(f[s0]), int(e0 - s0)]
    return out


def shade(hexc, f):
    c = [int(hexc[i:i + 2], 16) for i in (1, 3, 5)]
    if f >= 1: c = [round(v + (255 - v) * (f - 1)) for v in c]
    else: c = [round(v * f) for v in c]
    return '#%02x%02x%02x' % tuple(c)


def art_regions():
    B = REG.bake(); S, _ = REG.summary(B); R = B['R']; g = B['grid']
    zc = {z['id']: z['color'] for z in R['zones']}
    regs = []
    for r in R['regions']:
        same = [x['id'] for x in R['regions'] if x['zone'] == r['zone']]; k = same.index(r['id'])
        f = 0.72 + 0.56 * k / max(1, len(same) - 1)  # darker → lighter shades of the zone colour
        s = S[r['id']]
        regs.append({**{k2: v for k2, v in r.items() if k2 not in ('anchors', 'variants')}, 'color': shade(zc[r['zone']], f),
                     'label': r.get('label', s.get('label')), 'cells': s['cells'], 'biomes': s['biomes'], 'cities': s['cities'],
                     'variants': [v['name'] for v in r.get('variants', [])]})
    zones = []
    for z in R['zones']:
        lab = max(((S[r['id']]['cells'], S[r['id']]['label']) for r in R['regions'] if r['zone'] == z['id'] and 'label' in S[r['id']]))[1]
        zones.append({**z, 'label': lab, 'regions': [r['id'] for r in R['regions'] if r['zone'] == z['id']]})
    return {'zones': zones, 'regions': regs, 'variants': B['variants'], 'grid': rle(B['region']), 'vgrid': rle(B['variant']),
            'bgrid': rle(B['biome']), 'biomes': B['biome_keys'], 'about': R['about']}


def main():
    geo = load_geo()
    png, grid = land_png(geo)
    m = json.load(open(os.path.join(OUT, 'map.json')))
    pl = json.load(open(os.path.join(OUT, 'placement.json')))
    base_p = os.path.join(OUT, 'placement-baseline.json')
    baseline = json.load(open(base_p)) if os.path.exists(base_p) else None
    K = m['K']; COS = __import__('math').cos(38 * 3.141592653589793 / 180)
    def w2ll(x, z): return [round(x / K / COS + 75, 4), round(-z / K + 38, 4)]
    def bugs(p):
        out = []
        for b in p['bugs']:
            b = dict(b); b['ll'] = w2ll(b['x'], b['z']); out.append(b)
        return out
    lakes = []
    for L in geo.get('lakes', []):
        pts = L['poly']; lakes.append({'name': L['name'], 'pts': [[pts[i] / 100, pts[i + 1] / 100] for i in range(0, len(pts), 2)]})
    data = {
        'built': time.strftime('%Y-%m-%d %H:%M'), 'grid': grid, 'K': K, 'land': png,
        'cities': m['cities'], 'roads': m['roads'], 'passes': m['passes'], 'sites': m['sites'], 'villages': m['villages'],
        'props': m['props'], 'rivers': m['rivers'], 'lakes': lakes, 'bridges': m['bridges'],
        'bugs': bugs(pl), 'stats': pl['stats'],
        'baseline': bugs(baseline) if baseline else [], 'baseStats': baseline['stats'] if baseline else None,
        'art': art_regions(),
        'version': sys.argv[1] if len(sys.argv) > 1 else '',
    }
    html = open(os.path.join(HERE, 'devmap_template.html'), encoding='utf-8').read()
    html = html.replace('/*DATA*/null', json.dumps(data, separators=(',', ':'), ensure_ascii=False))
    dst = os.path.join(OUT, 'devmap.html')
    open(dst, 'w', encoding='utf-8').write(html)
    print(f'{dst}  {os.path.getsize(dst):,} bytes')


if __name__ == '__main__':
    main()
