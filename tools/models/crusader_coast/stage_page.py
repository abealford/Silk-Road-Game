#!/usr/bin/env python3
"""Stage the Crusader coast kit preview page: dist/crusader-coast-kit/ (index.html, kit.json, glb/, tex/).
Publish every file in that folder with publish_files (paths as served). --local also writes index.local.html that loads
three.js from node_modules (the CDN is blocked in the sandbox) for headless checks."""
import json, os, shutil, sys
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
OUT = os.path.join(ROOT, 'dist', 'crusader-coast-kit')
shutil.rmtree(OUT, ignore_errors=True)
os.makedirs(os.path.join(OUT, 'glb')); os.makedirs(os.path.join(OUT, 'tex'))
kit = json.load(open(os.path.join(ROOT, 'models', 'crusader_coast_kit.json')))
import base64
# the artifact host doesn't serve .glb, so each model ships as JSON holding the exact .glb bytes in base64
for m in kit['models']:
    raw = open(os.path.join(ROOT, 'models', m['kind'], m['name'] + '.glb'), 'rb').read()
    json.dump({'name': m['name'], 'format': 'glb-base64', 'bytes': len(raw), 'glb': base64.b64encode(raw).decode()}, open(os.path.join(OUT, 'glb', m['name'] + '.json'), 'w'))
shutil.copy(os.path.join(ROOT, 'models', 'crusader_coast_kit.json'), os.path.join(OUT, 'kit.json'))
T = os.path.join(ROOT, 'models', 'textures', 'crusader_coast')
for f in os.listdir(T): shutil.copy(os.path.join(T, f), os.path.join(OUT, 'tex'))
html = open(os.path.join(ROOT, 'prototypes', 'crusader-coast-kit', 'index.html')).read()
open(os.path.join(OUT, 'index.html'), 'w').write(html)
if '--local' in sys.argv:
    os.symlink(os.path.join(ROOT, 'node_modules', 'three'), os.path.join(OUT, '_three'))
    open(os.path.join(OUT, 'index.local.html'), 'w').write(html.replace('https://cdn.jsdelivr.net/npm/three@0.165.0/', './_three/').replace('<link rel="stylesheet" href="https://fonts.googleapis.com', '<link rel="x" href="https://fonts.googleapis.com'))
n = sum(len(fs) for _, _, fs in os.walk(OUT))
print('staged', OUT, n, 'files')
