#!/usr/bin/env python3
"""Lodestone 0.1.4: compare two drawprobe.py runs (draw calls and triangles per frame, all and in the shadow passes).

    python3 tools/bench/probe_compare.py OLD_DIR NEW_DIR [--kinds]

Prints one row per scene; --kinds adds the biggest kinds of draw (by calls) for each run."""
import json, os, sys

a = json.load(open(os.path.join(sys.argv[1], 'probe.json')))
b = json.load(open(os.path.join(sys.argv[2], 'probe.json')))
kinds = '--kinds' in sys.argv
print(f"{'scene':8} {'calls':>13} {'shadow calls':>14} {'triangles':>15} {'shadow tris':>15}")
for s in a['scenes']:
    if s not in b['scenes']:
        continue
    fa, fb = a['scenes'][s]['frame'], b['scenes'][s]['frame']
    m = lambda k, f=1: f"{fa[k] / f:>6.{2 if f > 1 else 0}f} > {fb[k] / f:<6.{2 if f > 1 else 0}f}"
    print(f"{s:8} {m('calls')} {m('shCalls')} {m('tris', 1e6)}M {m('shTris', 1e6)}M")
    if kinds:
        for nm, f in (('old', fa), ('new', fb)):
            d = sorted(f.get('draws', {}).items(), key=lambda kv: -kv[1]['calls'])[:10]
            print('   ', nm, ', '.join(f"{k} {v['calls']:g}/{v['tris'] / 1e3:.0f}k" for k, v in d))
print('errors', len(a.get('errors', [])), len(b.get('errors', [])))
