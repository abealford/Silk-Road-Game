#!/usr/bin/env python3
"""Lodestone 0.1.2 (P2): a static-scene snapshot. NOT repeatable under SwiftShader: two runs of the same build differ by
a few percent (chunk streaming depends on timing), so it can't prove "no change". Use tools/terrain/world_hash.js and the
placement checker (tools/devmap/run_check.py) for that; this is only a rough look. Free Roam, the player is put at fixed spots
(near five cities and two passes), streaming is given 12 s, then two snapshots 4 s apart; objects that change between them are left out,
and the static rest is summarised: meshes, triangles, a hash of every position and geometry size. Two builds that behave
the same give the same numbers.

    python3 -u tools/modules/scenegraph.py OUT.json [path/to/index.html]"""
import json, os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'devmap'))
html = sys.argv[2] if len(sys.argv) > 2 else None
if html: os.environ['GAME_HTML'] = html
from harness import open_game, log, sync_playwright

SPOTS = ['city:acre', 'city:cairo', 'city:samarkand', 'city:damascus', 'city:khanbaliq', 'pass:0', 'pass:5']
JS_GO = """(spot) => {
  const G = __game, W = G.W; const [k, v] = spot.split(':'); let x, z;
  if (k === 'city') { const c = W.cities.find(c => c.id === v) || W.cities[0]; x = c.x + 40; z = c.z + 40; }
  else { const p = W.passes[+v]; x = p.x + 20; z = p.z + 20; }
  G.player.x = x; G.player.z = z; G.player.y = W.walkHeight(x, z) + 1.7; G.player.yaw = 0.7; G.player.pitch = -0.05;
  return [x, z];
}"""
JS_SUM = """(first) => {
  // per object: world position, geometry size, instance count, visibility. Objects that change between the two
  // snapshots (animals, fires, weather, anything animated) are left out, so only the static world is compared.
  const root = __game.scene; root.updateMatrixWorld(true); const v = new THREE.Vector3(); const cur = new Map();
  root.traverse(o => { if (!o.isMesh && !o.isPoints && !o.isLine) return;
    let on = true; for (let p = o; p; p = p.parent) if (!p.visible) { on = false; break; }
    const g = o.geometry; const n = g ? (g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0)) : 0;
    o.getWorldPosition(v); cur.set(o.id, [Math.round(v.x * 10), Math.round(v.y * 10), Math.round(v.z * 10), n, o.isInstancedMesh ? o.count : 1, on ? 1 : 0].join(',')); });
  if (first) { window.__sgPrev = cur; return null; }
  const prev = window.__sgPrev; const sigs = [];
  let meshes = cur.size, moving = 0, tris = 0;
  for (const [id, sg] of cur) { if (prev.get(id) !== sg) { moving++; continue; } sigs.push(sg); const a = sg.split(',').map(Number); if (a[5]) tris += a[3] / 3 * a[4]; }
  sigs.sort(); let h = 0; for (const s of sigs) for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return { meshes, static: sigs.length, moving, tris: Math.round(tris), hash: h };
}"""
out = {}
with sync_playwright() as pw:
    br, page, errs = open_game(pw, surfaces=False)
    page.set_default_timeout(600000)
    for s in SPOTS:
        page.evaluate(JS_GO, s)
        time.sleep(12); page.evaluate(JS_GO, s); page.evaluate(JS_SUM, True)
        time.sleep(4); page.evaluate(JS_GO, s); cur = page.evaluate(JS_SUM, False)
        out[s] = cur; log(s, cur)
    out['errors'] = errs; log('console errors', len(errs), errs[:5])
    json.dump(out, open(sys.argv[1], 'w'), indent=1)
    br.close()
