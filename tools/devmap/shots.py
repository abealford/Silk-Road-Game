#!/usr/bin/env python3
"""Caravan 0.6 Foundations: mountain screenshots for before / after comparisons.

    python3 build.py && python3 tools/devmap/shots.py LABEL [view ...]

Each view stands the player at a point near a pass (along the road and off to the side) looking at it, with the HUD hidden,
and writes tools/devmap/out/shots/LABEL-VIEW.png. Views: taurus, taurus_far, zagros, pamir, pamir_far, tanggula."""
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from harness import open_game, log, sync_playwright
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', 'shots')
os.makedirs(OUT, exist_ok=True)
# name: (pass name or index, metres back along the road, metres to the side, eye height above ground, pitch)
VIEWS = {
    'taurus': ('The Cilician Gates', 260, 0, 1.7, 0.08),
    'taurus_far': ('The Cilician Gates', 900, 0, 1.7, 0.12),
    'zagros': ('The Zagros Gates', 300, 60, 1.7, 0.05),
    'pamir': ('The Wakhjir Pass', 320, 0, 1.7, 0.1),
    'pamir_far': ('The Wakhjir Pass', 900, 0, 1.7, 0.12),
    'tanggula': ('The Tanggula Pass', 500, 0, 1.7, 0.08),
}
JS_PLACE = """([name, back, side, eye, pitch]) => {
  const G = __game, W = G.W, P = W.P; const ps = W.passes.find(p => p.name === name) || W.passes[0];
  let i = ps.i; const e = W.edges[ps.edge] || W.edges[P.E[i]]; const dir = (i - e.start) > e.n / 2 ? -1 : 1; // walk back toward the nearer end
  let d = 0, j = i; while (d < back && j - dir >= e.start && j - dir < e.start + e.n) { const k = j - dir; d += Math.hypot(P.X[k] - P.X[j], P.Z[k] - P.Z[j]); j = k; }
  const j1 = Math.min(e.start + e.n - 1, j + 1), j0 = Math.max(e.start, j - 1); let tx = P.X[j1] - P.X[j0], tz = P.Z[j1] - P.Z[j0]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
  const x = P.X[j] - tz * side, z = P.Z[j] + tx * side;
  G.player.x = x; G.player.z = z; G.player.y = W.walkHeight(x, z) + eye;
  G.player.yaw = Math.atan2(-(ps.x - x), -(ps.z - z)); G.player.pitch = pitch;
  return { x, z, px: ps.x, pz: ps.z, h: ps.h || P.H[i] };
}"""

def main():
    label = sys.argv[1] if len(sys.argv) > 1 else 'shot'
    names = sys.argv[2:] or list(VIEWS)
    with sync_playwright() as pw:
        br, page, errs = open_game(pw, quality=os.environ.get('Q', 'medium'), w=1280, h=720, surfaces=True)
        page.set_default_timeout(600000)
        page.add_style_tag(content='* {visibility:hidden !important} #c {visibility:visible !important}')
        for n in names:
            v = VIEWS[n]
            r = page.evaluate(JS_PLACE, list(v)); log(n, r)
            time.sleep(20)
            page.evaluate(JS_PLACE, list(v))  # the frame loop may have settled the player; place again
            time.sleep(12)
            p = os.path.join(OUT, f'{label}-{n}.png'); page.screenshot(path=p, timeout=180000); log('saved', p)
        if errs: log('console errors', errs[:6])
        br.close()

if __name__ == '__main__':
    main()
