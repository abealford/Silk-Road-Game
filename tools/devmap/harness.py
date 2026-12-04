"""Headless-Chrome harness for the Foundations tools (placement checker, dev map).
Opens dist/index.html in Free Roam, waits until the world and every site plan exist, and hands back the page."""
import time, os, sys
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ARGS = ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox']

def log(*a):
    print(f'[{time.strftime("%H:%M:%S")}]', *a, flush=True)

def open_game(pw, quality='low', w=1280, h=720, timeout=400, surfaces=False):
    br = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)
    page = br.new_page(viewport={'width': w, 'height': h})
    errs = []
    page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
    page.goto('file://' + os.environ.get('GAME_HTML', os.path.join(ROOT, 'dist', 'index.html')))
    page.evaluate(f"localStorage.silkroad_quality = '{quality}'")
    page.reload()
    t0 = time.time()
    while time.time() - t0 < timeout:
        ok = page.evaluate("!!document.querySelector('[data-mode=free]') && !!window.__game && !!__game.W && !!__game.W.cities && __game.W.cities.every(c => c.gates)")
        if ok: break
        time.sleep(2)
    log('world ready', round(time.time() - t0), 's')
    page.evaluate("document.querySelector('[data-mode=free]').click()")
    time.sleep(3)
    if surfaces:  # the ground textures decode after the world; screenshots without them show the old procedural ground
        t1 = time.time()
        while time.time() - t1 < 240 and not page.evaluate("!!(window.__gfx && __gfx.surf && __gfx.surf.state.ready)"): time.sleep(3)
        log('surfaces ready' if page.evaluate("__gfx.surf.state.ready") else 'surfaces NOT ready', round(time.time() - t1), 's')
    return br, page, errs
