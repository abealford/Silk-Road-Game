#!/usr/bin/env python3
"""Lodestone 0.1.2 (P2): fingerprint a build so a restructure can be checked for "no behaviour change".

    python3 -u tools/modules/fingerprint.py OUT_DIR [path/to/index.html]

Runs the benchmark's six scenes on Low for 3 s each in headless Chrome (software rendering, so no real FPS), then writes
OUT_DIR/bench.json (draw calls, triangles, geometries, textures, shader programs per scene; console errors) and a screenshot
per scene. Compare two runs with tools/modules/compare.py."""
import json, os, sys, time
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ARGS = ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox']
out = sys.argv[1]; html = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'dist', 'index.html')
os.makedirs(out, exist_ok=True)
log = lambda *a: print(f'[{time.strftime("%H:%M:%S")}]', *a, flush=True)
with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)
    page = br.new_page(viewport={'width': 1280, 'height': 720})
    errs = []
    page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
    page.goto('file://' + html)
    page.evaluate("localStorage.clear(); localStorage.silkroad_quality = 'low'")
    page.reload()
    t0 = time.time()
    while time.time() - t0 < 120 and not page.evaluate("!!(window.__bench && window.__game && __game.W)"): time.sleep(2)
    log('page ready', round(time.time() - t0), 's')
    page.evaluate("__bench.start({passes:['low'], dur:3})")
    t0 = time.time(); shot = set()
    while time.time() - t0 < 900:
        time.sleep(4)
        try:
            st = page.evaluate("(() => { const m = document.body.innerText.match(/scene (\\d+)\\/\\d+.*Esc stops/); return { n: __bench.results().length, run: !!localStorage.silkroad_bench_run, scene: m ? m[1] : null }; })()")
        except Exception as e:
            log('reload…', str(e)[:60]); continue
        sc = st['scene']
        if sc is not None and sc not in shot:
            shot.add(sc)
            try: page.screenshot(path=os.path.join(out, f'scene-{sc}.png'), timeout=90000)
            except Exception as e: log('no screenshot for scene', sc)
        if st['n'] and not st['run']: break
    res = page.evaluate("__bench.results()[0]")
    json.dump({'result': res, 'errors': errs}, open(os.path.join(out, 'bench.json'), 'w'), indent=1)
    for p in res['results']:
        for s in p['scenes']:
            log(s['id'], {k: s.get(k) for k in ('calls', 'tris', 'geometries', 'textures', 'programs', 'error')})
    log('console errors', len(errs), errs[:5])
    br.close()
