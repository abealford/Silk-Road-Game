#!/usr/bin/env python3
"""Lodestone 0.1.2 (P2): a quick smoke test of the game's panels after a restructure.

    python3 -u tools/modules/smoke.py [OUT.json] [path/to/index.html]

Starts a journey in Acre, opens every vendor in the city (every tab of each), every journal tab, the caravan panel,
every admin tab, travels to Constantinople and Tabriz (harbour, quarters, the Scuola), passes a few days, then opens
Combat Practice and plays a wave for a few seconds. Writes the HTML text length of every panel (so two builds can be
compared) and every console error."""
import json, os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'devmap'))
out = sys.argv[1] if len(sys.argv) > 1 else '/tmp/smoke.json'
if len(sys.argv) > 2: os.environ['GAME_HTML'] = sys.argv[2]
from harness import log, ARGS, ROOT
from playwright.sync_api import sync_playwright

JS_PANELS = r"""async () => {
  const J = HOOKS.J, out = {}; const wait = ms => new Promise(r => setTimeout(r, ms));
  const panel = () => { const p = document.querySelector('.mx-ov.show .mx-panel'); return p ? p.innerText.replace(/\d+(\.\d+)?/g, '#').length : 0; };
  const tabsOf = attr => [...document.querySelectorAll('.mx-ov.show [data-act="' + attr + '"]')].map(b => b.dataset.t);
  // journal tabs
  J.openUI('journal'); await wait(300);
  for (const t of tabsOf('jtab')) { document.querySelector('.mx-ov.show [data-act="jtab"][data-t="' + t + '"]').click(); await wait(150); out['journal:' + t] = panel(); }
  J.closeUI();
  for (const n of ['caravan', 'restock']) { try { J.openUI(n); await wait(200); out[n] = panel(); J.closeUI(); } catch (e) { out['ERR ' + n] = String(e); } }
  return out;
}"""

JS_VENDORS = r"""async (id) => {
  const J = HOOKS.J, out = {}; const wait = ms => new Promise(r => setTimeout(r, ms));
  const panel = () => { const p = document.querySelector('.mx-ov.show .mx-panel'); return p ? p.innerText.replace(/\d+(\.\d+)?/g, '#').length : 0; };
  HOOKS.placeAtCity(id); await wait(2500); J.refreshVendors(); await wait(800);
  const vs = J.vendors(id); out.roles = vs.map(v => v.role).sort().join(',');
  for (const v of vs) {
    // walk up to the vendor and press E, the way a player opens the panel
    const p = __game.player; p.x = v.x + 1.0; p.z = v.z; await wait(400);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e', bubbles: true })); await wait(300);
    document.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE', key: 'e', bubbles: true }));
    const k = 'vendor:' + v.role; out[k] = panel();
    for (const attr of ['mtab', 'gtab', 'stab', 'vtab', 'otab', 'htab']) for (const b of [...document.querySelectorAll('.mx-ov.show [data-act="' + attr + '"]')]) { const t = b.dataset.t; const bb = document.querySelector('.mx-ov.show [data-act="' + attr + '"][data-t="' + t + '"]'); if (!bb) continue; bb.click(); await wait(150); out[k + ':' + t] = panel(); }
    J.closeUI(); await wait(150);
  }
  return out;
}"""

JS_ADMIN = r"""async () => {
  const out = {}; const wait = ms => new Promise(r => setTimeout(r, ms));
  __admin.setOn(true); __admin.show(); await wait(300);
  const root = document.querySelector('#admin, .adm, [id^=adm]') || document.body;
  for (const b of [...document.querySelectorAll('[data-a="tab"]')].map(b => b.dataset.t)) { const bb = document.querySelector('[data-a="tab"][data-t="' + b + '"]'); if (!bb) continue; bb.click(); await wait(200); out['admin:' + b] = 1; }
  __admin.close(); return out;
}"""

def main():
    res = {}
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)
        page = br.new_page(viewport={'width': 1280, 'height': 720})
        errs = []
        page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
        page.goto('file://' + os.environ.get('GAME_HTML', os.path.join(ROOT, 'dist', 'index.html')))
        page.evaluate("localStorage.clear(); localStorage.silkroad_quality = 'low'"); page.reload()
        t0 = time.time()
        while time.time() - t0 < 300 and not page.evaluate("!!document.querySelector('[data-mode=journey]') && !!window.__game && !!__game.W && __game.W.cities.every(c => c.gates)"): time.sleep(2)
        log('world ready', round(time.time() - t0), 's')
        page.evaluate("document.querySelector('[data-mode=journey]').click()"); time.sleep(2)
        page.evaluate("document.querySelector('.cc-ft [data-a=open]').click()"); time.sleep(4)
        page.evaluate("const b = document.querySelector('.mx-ov.show [data-act=close]'); if (b) b.click()"); time.sleep(1)
        st = page.evaluate("(() => { const S = HOOKS.J.S; return { mode: HOOKS.J.MODE, city: S.lastCity, coins: S.coins, cargo: S.cargo, pack: S.pack, camp: S.camp === undefined ? 'undefined' : S.camp } })()")
        log('journey', st); res['start'] = st
        res.update(page.evaluate(JS_PANELS)); log('panels done')
        for cid in ['acre', 'constantinople', 'tabriz', 'damascus']:
            try: r = page.evaluate(JS_VENDORS, cid); res.update({cid + ' ' + k: v for k, v in r.items()}); log(cid, r.get('roles'))
            except Exception as e: res['ERR ' + cid] = str(e)[:200]; log('ERR', cid, str(e)[:200])
        try: page.evaluate("HOOKS.J.passDays(3)"); res['passDays'] = 'ok'
        except Exception as e: res['ERR passDays'] = str(e)[:200]
        res.update(page.evaluate(JS_ADMIN)); log('admin done')
        # Combat Practice
        page.evaluate("HOOKS.J.closeUI && HOOKS.J.closeUI(); window.COMBAT.open()"); time.sleep(3)
        try:
            page.evaluate("__combat.act('w:sword')"); time.sleep(1)
            for _ in range(20): page.evaluate("__combat.tick(0.05)")
            res['combat'] = page.evaluate("({ state: __combat.state, wave: __combat.wave, enemies: __combat.enemies.length, queue: __combat.queue.length })")
            page.evaluate("__combat.act('menu')")
        except Exception as e: res['ERR combat'] = str(e)[:200]
        log('combat', res.get('combat'))
        res['errors'] = errs
        br.close()
    json.dump(res, open(out, 'w'), indent=1, sort_keys=True)
    log('errors:', len(errs)); [log(' ', e[:200]) for e in errs[:20]]

main()
