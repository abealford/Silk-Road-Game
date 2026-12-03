#!/usr/bin/env python3
"""Caravan 0.1 (Phase 0): measure every road hop in the running game.

Builds nothing: run `python3 build.py` first. Then `python3 tools/hops/measure_hops.py`
boots dist/index.html in headless Chrome (Free Roam), walks each edge's path, and writes
hops_raw.json, hops.json and hops.csv next to this script, then prints the summary.
Lengths are world units along the road, counted only outside city walls (the clock stops
inside walls in the new design). Phase 1 uses these to set the caravan pace and day length.
"""
import os, sys, time, json
HERE = os.path.dirname(os.path.abspath(__file__))
from playwright.sync_api import sync_playwright
def boot(p, mode='free'):
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':1280,'height':720})
    errs=[]
    pg.on('console', lambda m: errs.append(m.text) if m.type in ('error',) else None)
    pg.on('pageerror', lambda e: errs.append('PAGEERROR '+str(e)))
    pg.goto('file://' + os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'dist', 'index.html')), timeout=180000)
    for _ in range(120):
        if pg.evaluate("!!document.querySelector('[data-mode=free]')"): break
        time.sleep(1)
    return b, pg, errs
def wait_ready(pg, t=240):
    for _ in range(t):
        try:
            if pg.evaluate("!!(window.__game && __game.W && __game.W.cities.every(c => c.gates) && window.__gfx && __gfx.surf && __gfx.surf.state.ready)"): return True
        except Exception: pass
        time.sleep(1)
    return False

JS = r"""
(() => {
  const W = __game.W, P = W.P, out = [];
  for (const e of W.edges) {
    const A = W.cityById[e.a], B = W.cityById[e.b];
    let tot = 0, outside = 0, hmax = -1e9, hmin = 1e9; const bio = {};
    for (let k = 1; k < e.n; k++) {
      const i = e.start + k, j = i - 1; const d = Math.hypot(P.X[i] - P.X[j], P.Z[i] - P.Z[j]); tot += d;
      const x = P.X[i], z = P.Z[i];
      const inside = Math.hypot(x - A.x, z - A.z) < A.R + 3 || Math.hypot(x - B.x, z - B.z) < B.R + 3;
      if (!inside) { outside += d; const h = W.walkHeight(x, z); hmax = Math.max(hmax, h); hmin = Math.min(hmin, h);
        const ll = W.toLL(x, z); const dom = W.BIOME_KEYS[W.bio.dom[W.bioIndex(ll[0], ll[1])]]; bio[dom] = (bio[dom] || 0) + d; }
    }
    out.push({ id: e.id, a: e.a, b: e.b, group: e.group, km: e.km, len: e.len, tot, outside, hmax, hmin, bio, ta: A.tier, tb: B.tier, ra: A.R, rb: B.R });
  }
  return JSON.stringify({ edges: out, WALK: W.WALK, SPRINT: W.SPRINT, K: W.K, journeyMul: 1.35 });
})()
"""
with sync_playwright() as p:
    b,pg,errs=boot(p)
    pg.evaluate("document.querySelector('[data-mode=free]').click()")
    print('ready', wait_ready(pg))
    open(os.path.join(HERE, 'hops_raw.json'), 'w').write(pg.evaluate(JS))
    print(errs[:5]); b.close()

# ---------------- analysis ----------------
import json, statistics as st, heapq, collections, csv
d=json.load(open(HERE + '/hops_raw.json')); E=d['edges']
DES={'sand','gobi','flaming','nafud','thar'}; MTN={'tibet','alpine'}
for e in E:
    tot=sum(e['bio'].values()) or 1
    dom=max(e['bio'],key=e['bio'].get) if e['bio'] else '-'
    e['dom']=dom; e['desert']=sum(v for k,v in e['bio'].items() if k in DES)/tot; e['mtn']=sum(v for k,v in e['bio'].items() if k in MTN)/tot
    e['rise']=e['hmax']-e['hmin'] if e['bio'] else 0
groups=collections.Counter(e['group'] for e in E); print('groups',groups)
o=sorted(e['outside'] for e in E)
q=lambda p:o[int(p*(len(o)-1))]
print('outside-walls length (world units): min %.0f p10 %.0f p25 %.0f median %.0f p75 %.0f p90 %.0f max %.0f'%(o[0],q(.1),q(.25),q(.5),q(.75),q(.9),o[-1]))
print('sum all hops %.0f'%sum(o))
# heights
print('rise p50 %.0f p90 %.0f max %.0f'%(st.median([e['rise'] for e in E]), sorted(e['rise'] for e in E)[int(.9*175)], max(e['rise'] for e in E)))
# graph shortest paths by outside length
G=collections.defaultdict(list)
for e in E: G[e['a']].append((e['b'],e)); G[e['b']].append((e['a'],e))
def path(s,t):
    D={s:0};prev={};pq=[(0,s)]
    while pq:
        dd,u=heapq.heappop(pq)
        if u==t:break
        if dd>D[u]:continue
        for v,e in G[u]:
            nd=dd+e['outside']
            if nd<D.get(v,1e18): D[v]=nd;prev[v]=(u,e);heapq.heappush(pq,(nd,v))
    p=[];u=t
    while u!=s: u0,e=prev[u];p.append(e);u=u0
    return D[t],p[::-1]
for s,t in [('acre','khanbaliq'),('constantinople','khanbaliq'),('acre','damascus'),('damascus','aleppo'),('acre','aleppo'),('aleppo','constantinople'),('tabriz','merv'),('herat','delhi'),('acre','delhi')]:
    try:
        L,p=path(s,t); print(f'{s}->{t}: {L:.0f} u outside walls, {len(p)} hops, longest hop {max(e["outside"] for e in p):.0f}')
    except Exception as ex: print(s,t,'no path',ex)
json.dump(E,open(HERE + '/hops.json', 'w'))
# CSV
with open(HERE + '/hops.csv', 'w', newline='') as f:
    w=csv.writer(f); w.writerow(['id','from','to','group','km','road_len','outside_walls','dominant_biome','desert_share','mountain_share','height_rise','tier_from','tier_to'])
    for e in sorted(E,key=lambda e:e['id']): w.writerow([e['id'],e['a'],e['b'],e['group'],e['km'],round(e['len']),round(e['outside']),e['dom'],round(e['desert'],2),round(e['mtn'],2),round(e['rise'],1),e['ta'],e['tb']])
