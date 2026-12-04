#!/usr/bin/env python3
"""Caravan 0.6 Foundations: build the development map (one self-contained HTML page) from the game's own data.

    python3 build.py && python3 tools/devmap/run_check.py && python3 tools/devmap/build_devmap.py

Inputs:  src/geo.js (land and lakes), tools/devmap/out/map.json and placement.json (written by run_check.py from the
         running game), tools/devmap/out/placement-baseline.json if present (the bugs before Foundations' fixes).
Output:  tools/devmap/out/devmap.html, published to the dev map artifact at every wrap-up."""
import base64, io, json, os, re, sys, time
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(HERE, 'out')


def load_geo():
    import subprocess  # geo.js is JavaScript (several statements); let Node evaluate it
    js = "const fs=require('fs'),vm=require('vm');const c={};vm.createContext(c);vm.runInContext(fs.readFileSync(process.argv[1],'utf8')+';this.GEO=GEO',c);process.stdout.write(JSON.stringify({grid:c.GEO.grid,land:c.GEO.land,lakes:c.GEO.lakes}))"
    return json.loads(subprocess.check_output(['node', '-e', js, os.path.join(ROOT, 'src', 'geo.js')]))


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
        'built': time.strftime('%Y-%m-%d %H:%M'), 'grid': grid, 'land': png,
        'cities': m['cities'], 'roads': m['roads'], 'passes': m['passes'], 'sites': m['sites'], 'villages': m['villages'],
        'props': m['props'], 'rivers': m['rivers'], 'lakes': lakes, 'bridges': m['bridges'],
        'bugs': bugs(pl), 'stats': pl['stats'],
        'baseline': bugs(baseline) if baseline else [], 'baseStats': baseline['stats'] if baseline else None,
        'version': sys.argv[1] if len(sys.argv) > 1 else '',
    }
    html = open(os.path.join(HERE, 'devmap_template.html'), encoding='utf-8').read()
    html = html.replace('/*DATA*/null', json.dumps(data, separators=(',', ':'), ensure_ascii=False))
    dst = os.path.join(OUT, 'devmap.html')
    open(dst, 'w', encoding='utf-8').write(html)
    print(f'{dst}  {os.path.getsize(dst):,} bytes')


if __name__ == '__main__':
    main()
