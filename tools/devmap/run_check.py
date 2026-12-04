#!/usr/bin/env python3
"""Caravan 0.6 Foundations: run the placement checker and export the dev map's data from the real game.

    python3 build.py && python3 tools/devmap/run_check.py [label]

Writes tools/devmap/out/placement[-label].json (stats + every bug) and tools/devmap/out/map.json (the map layers).
Then: python3 tools/devmap/build_devmap.py  ->  tools/devmap/out/devmap.html"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import open_game, log, sync_playwright
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
os.makedirs(OUT, exist_ok=True)
label = sys.argv[1] if len(sys.argv) > 1 else ''
with sync_playwright() as pw:
    br, page, errs = open_game(pw)
    page.set_default_timeout(900000)
    log('checking placement…')
    res = page.evaluate('__place.check()')
    log('stats', json.dumps(res['stats']))
    json.dump(res, open(os.path.join(OUT, 'placement.json'), 'w'), indent=0)
    if label: json.dump(res, open(os.path.join(OUT, f'placement-{label}.json'), 'w'), indent=0)
    m = page.evaluate('__place.export()')
    json.dump(m, open(os.path.join(OUT, 'map.json'), 'w'))
    log('map layers', {k: len(v) if isinstance(v, list) else v for k, v in m.items()})
    if errs: log('console errors:', errs[:8])
    br.close()
