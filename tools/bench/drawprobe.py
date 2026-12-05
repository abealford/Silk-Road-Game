#!/usr/bin/env python3
"""Lodestone 0.1.4 (P4): what each benchmark scene draws, split into the main view and the shadow passes.

    python3 -u tools/bench/drawprobe.py OUT_DIR [quality=high] [html] [scenes=city,forest,pass,camp,storm,fight]

Starts a journey in headless Chrome (software rendering, so no real FPS), sets up each benchmark scene at its midpoint
(k = 0.5) at render scale 100%, waits for the chunks around it, then records per frame: draw calls and triangles in all,
in the shadow passes (sun and fire) and with the fire's shadow off; the shadow casters by kind; and a screenshot with
the HUD hidden. Writes OUT_DIR/probe.json and OUT_DIR/<scene>.png. Compare two builds' probe.json with
tools/bench/probe_compare.py."""
import json, os, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ARGS = ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox']
out = sys.argv[1]
quality = sys.argv[2] if len(sys.argv) > 2 else 'high'
html = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else os.path.join(ROOT, 'dist', 'index.html')
only = sys.argv[4].split(',') if len(sys.argv) > 4 else None
os.makedirs(out, exist_ok=True)
log = lambda *a: print(f'[{time.strftime("%H:%M:%S")}]', *a, flush=True)

# page-side helpers: count draw calls / triangles per frame, and how many of them the shadow passes drew
PROBE_JS = r"""
(() => {
  if (window.__probe) return;
  const r = __game.renderer, sm = r.shadowMap, origSh = sm.render.bind(sm), origR = r.render.bind(r);
  const P = (window.__probe = { on: false, f: 0, calls: 0, tris: 0, shC: 0, shT: 0 });
  const I = r.info.render;
  // count inside render() itself, so whoever resets renderer.info (the admin overlay, the benchmark) can't hide anything
  r.render = function (s, c) {
    r.info.autoReset = false;
    const c0 = I.calls, t0 = I.triangles;
    origR(s, c);
    if (P.on) { P.calls += I.calls - c0; P.tris += I.triangles - t0; }
  };
  // every draw, tallied by kind (P.kindOf) and pass (main view or shadow)
  const origRBD = r.renderBufferDirect.bind(r);
  let inShadow = false;
  P.draws = {};
  r.renderBufferDirect = function (cam, scene, geo, mat, obj, grp) {
    if (P.on && P.kindOf) {
      const k = (inShadow ? 'sh:' : '') + P.kindOf(obj);
      const d = (P.draws[k] = P.draws[k] || { calls: 0, tris: 0 });
      const c0 = I.calls, t0 = I.triangles;
      origRBD(cam, scene, geo, mat, obj, grp);
      d.calls += I.calls - c0; d.tris += I.triangles - t0;
      return;
    }
    return origRBD(cam, scene, geo, mat, obj, grp);
  };
  sm.render = function (...a) {
    const c0 = I.calls, t0 = I.triangles;
    inShadow = true;
    try { origSh(...a); } finally { inShadow = false; }
    if (P.on) { P.shC += I.calls - c0; P.shT += I.triangles - t0; }
  };
  const raf = window.requestAnimationFrame.bind(window);
  (function tick() { raf(tick); if (P.on) P.f++; })();
  P.measure = async (n) => {
    P.kindOf = P.makeKind();
    Object.assign(P, { f: 0, calls: 0, tris: 0, shC: 0, shT: 0, draws: {}, on: true });
    const t0 = performance.now();
    while (P.f < n && performance.now() - t0 < 60000) await new Promise(r => setTimeout(r, 50));
    P.on = false;
    const k = Math.max(1, P.f);
    const draws = {};
    for (const [kk, v] of Object.entries(P.draws)) draws[kk] = { calls: +(v.calls / k).toFixed(1), tris: Math.round(v.tris / k) };
    return { draws, frames: P.f, calls: Math.round(P.calls / k), tris: Math.round(P.tris / k), shCalls: Math.round(P.shC / k), shTris: Math.round(P.shT / k) };
  };
  // shadow casters (and everything drawn) by kind: a kind is the nearest named ancestor or the mesh's own label
  P.makeKind = () => {
    const CK = new Map();
    for (const c of __game.chunks.values()) { if (c.terrain) CK.set(c.terrain, 'terrain' + c.lod); if (c.veg) CK.set(c.veg, 'veg' + c.lod); if (c.props) CK.set(c.props, 'props'); if (c.low) CK.set(c.low, 'low' + c.lod); }
    const SG = new Map();
    for (const s of __game.sites || []) if (s.group) SG.set(s.group, s.city ? 'city' : 'site');
    return o => { if (!o) return '?'; if (CK.has(o)) return CK.get(o); let p = o; while (p) { if (SG.has(p)) return SG.get(p) + ':' + (o.isInstancedMesh ? 'inst' : o.material && o.material.type || '?'); p = p.parent; } p = o; while (p) { if (p.userData && p.userData.kind) return p.userData.kind; if (p.name) return p.name; p = p.parent; } const par = o.parent && o.parent !== __game.scene ? 'g/' : ''; return par + (o.isInstancedMesh ? 'inst:' : '') + (o.material && (o.material.type || (o.material[0] && o.material[0].type)) || '?') + (o.geometry && o.geometry.type !== 'BufferGeometry' ? ':' + o.geometry.type : ''); };
  };
  P.casters = () => {
    const sc = __game.scene, by = {}, all = {};
    const tri = o => { const g = o.geometry; if (!g) return 0; const n = g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0); const dr = g.drawRange && isFinite(g.drawRange.count) ? Math.min(n, g.drawRange.count) : n; return (dr / 3) * (o.isInstancedMesh ? o.count : 1); };
    const CK = new Map();
    for (const c of __game.chunks.values()) { if (c.terrain) CK.set(c.terrain, 'terrain' + c.lod); if (c.veg) CK.set(c.veg, 'veg' + c.lod); if (c.props) CK.set(c.props, 'props'); }
    const SG = new Map();
    for (const s of __game.sites || []) if (s.group) SG.set(s.group, s.city ? 'city' : 'site');
    const kind = o => { if (CK.has(o)) return CK.get(o); let p = o; while (p) { if (SG.has(p)) return SG.get(p) + ':' + (o.isInstancedMesh ? 'inst' : o.material && o.material.type || '?'); p = p.parent; } p = o; while (p) { if (p.userData && p.userData.kind) return p.userData.kind; if (p.name) return p.name; p = p.parent; } return (o.isInstancedMesh ? 'inst:' : '') + (o.material && o.material.type || '?'); };
    sc.traverseVisible(o => {
      if (!o.isMesh) return;
      const k = kind(o), t = tri(o);
      const a = (all[k] = all[k] || { n: 0, tris: 0, shadow: 0, shadowTris: 0 });
      a.n++; a.tris += t;
      if (o.castShadow) { a.shadow++; a.shadowTris += t; }
    });
    return all;
  };
})();
"""

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)
    page = br.new_page(viewport={'width': int(os.environ.get('PW', 854)), 'height': int(os.environ.get('PH', 480))})
    errs = []
    page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
    page.goto('file://' + html)
    page.evaluate(f"localStorage.clear(); localStorage.silkroad_quality = '{quality}'; localStorage.silkroad_render = JSON.stringify({{scale: 1, cap: 0}})")
    page.reload()
    t0 = time.time()
    while time.time() - t0 < 300 and not page.evaluate("!!(window.__game && __game.W && __game.W.cities && __game.W.cities.every(c => c.gates) && document.querySelector('[data-mode=journey]'))"):
        time.sleep(2)
    log('world ready', round(time.time() - t0), 's')
    page.evaluate("document.querySelector('[data-mode=journey]').click()")
    for sel in ['.cc-ft [data-a=open]', '.mx-ov.show [data-act=close]']:
        t1 = time.time()
        while time.time() - t1 < 60 and not page.evaluate(f"!!document.querySelector('{sel}')"): time.sleep(1)
        page.evaluate(f"document.querySelector('{sel}') && document.querySelector('{sel}').click()")
        time.sleep(2)
    t1 = time.time()
    while time.time() - t1 < 60 and not page.evaluate("!!(HOOKS.J && HOOKS.J.MODE === 'journey' && HOOKS.J.S)"): time.sleep(1)
    log('journey', page.evaluate("HOOKS.J && HOOKS.J.MODE"))
    t1 = time.time()
    while time.time() - t1 < 400 and not page.evaluate("!!(__gfx.surf && __gfx.surf.state.ready)"): time.sleep(3)
    log('surfaces', page.evaluate("!!(__gfx.surf && __gfx.surf.state.ready)"), round(time.time() - t1), 's')
    page.evaluate("try { __admin.F.noEvents = true } catch (e) {}")  # as the benchmark does: no world events
    page.evaluate(PROBE_JS)
    page.add_style_tag(content='* {visibility:hidden !important} #c {visibility:visible !important}')
    res = {'quality': quality, 'html': os.path.basename(html), 'scenes': {}}
    ids = page.evaluate("__bench.SCENES.map(s => s.id)")
    for sid in ids:
        if only and sid not in only: continue
        log('scene', sid)
        try:
            page.evaluate("""async (sid) => { HOOKS.drive = null; const d = await __bench.SCENES.find(s => s.id === sid).setup(); window.__pd = d; HOOKS.drive = dt => d(0.5, dt); }""", sid)
        except Exception as e:
            log('setup failed', str(e)[:200]); continue
        if sid == 'camp':  # light the fire even when the journey had no wood (0.1.4's benchmark does the same)
            page.evaluate("(async () => { if (!__cv.camp) { await __cv.startCamp({forced: true}); const d = await __bench.SCENES.find(s => s.id === 'camp').setup(); HOOKS.drive = dt => d(0.5, dt); } })()")
            page.evaluate("try { const c = __cv.camp; if (c && c.fire && !c.fire.userData.flame.visible) { c.st.fire = 'big'; c.fire.userData.flame.visible = true; } } catch (e) {}")
        # let the chunks, trees and cities around the scene build (the chunk budget is per frame and frames are slow here)
        t1 = time.time(); last = None; still = 0
        while time.time() - t1 < 150:
            time.sleep(4)
            n = page.evaluate("(() => { let n = 0; __game.scene.traverse(o => { if (o.isMesh) n++; }); return n + ':' + (__game.chunks ? __game.chunks.size : 0); })()")
            still = still + 1 if n == last else 0
            last = n
            if still >= 3: break
        page.evaluate("try { KITS.flush(__game.player) } catch (e) {}")
        time.sleep(3)
        m = page.evaluate("__probe.measure(4)")
        nofire = None
        if sid == 'camp':
            nofire = page.evaluate("(async () => { const n0 = __gfx.fireShadowN || 0; __gfx.atm.fireShadow = 0; await new Promise(r => setTimeout(r, 12000)); const m = await __probe.measure(3); __gfx.atm.fireShadow = 1; m.fireDrawsBefore = n0; return m; })()")
            m['fireDraws'] = page.evaluate("__gfx.fireShadowN || 0")
        cas = page.evaluate("__probe.casters()")
        try: page.screenshot(path=os.path.join(out, f'{sid}.png'), timeout=180000)
        except Exception as e: log('no screenshot', str(e)[:80])
        res['scenes'][sid] = {'frame': m, 'noFireShadow': nofire, 'kinds': cas, 'player': page.evaluate("[__game.player.x, __game.player.z, __game.player.yaw]")}
        top = sorted(cas.items(), key=lambda kv: -kv[1]['shadowTris'])[:8]
        topn = sorted(cas.items(), key=lambda kv: -kv[1]['n'])[:8]
        log(' ', m, 'nofire', nofire)
        topd = sorted(m['draws'].items(), key=lambda kv: -kv[1]['calls'])[:14]
        log('  draws', [(k, v['calls'], round(v['tris'] / 1e3)) for k, v in topd])
        log('  most meshes', [(k, v['n'], round(v['tris'] / 1e3)) for k, v in topn])
        log('  top casters', [(k, v['shadow'], round(v['shadowTris'] / 1e3)) for k, v in top])
        json.dump(res, open(os.path.join(out, 'probe.json'), 'w'), indent=1)
    page.evaluate("HOOKS.drive = null")
    res['errors'] = errs
    json.dump(res, open(os.path.join(out, 'probe.json'), 'w'), indent=1)
    log('console errors', len(errs), errs[:5])
    br.close()
