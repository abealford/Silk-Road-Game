#!/usr/bin/env python3
"""Build the single self-contained game page from a template.

    python3 build.py                                   -> dist/index.html (the main game)
    python3 build.py prototypes/combat-practice        -> dist/combat-practice.html

Each <!--#include TAG ATTRS|PATH[+PATH...] --> marker in the template is
replaced by <TAG ATTRS>contents</TAG>; several paths joined with + are
concatenated. Paths are relative to the repo root. dist/index.html is the
file that gets published as the playable artifact.

Lodestone 0.1.2: a <!--#bundle TAG ATTRS|ENTRY --> marker is replaced by the ES module ENTRY and everything it imports,
bundled by esbuild into one classic script (format iife, no minifying, no tree shaking, so the code stays as written).
glTF models (.glb) are inlined as bytes, and 'three' in vendored three.js example code resolves to
src/three_global.js (window.THREE). esbuild comes from npm: `npm install` in the repo root once (build.py runs it if node_modules is missing)."""
import re, os, sys, hashlib, subprocess
ROOT = os.path.dirname(os.path.abspath(__file__))

def read(p):
    return open(os.path.join(ROOT, p), encoding='utf-8', newline='').read()

def inline(m):
    head, paths = m.group(1), m.group(2)
    tag = head.split()[0]
    return f'<{head}>' + ''.join(read(p) for p in paths.split('+')) + f'</{tag}>'

def esbuild(entry):
    exe = os.path.join(ROOT, 'node_modules', '.bin', 'esbuild')
    if not os.path.exists(exe):
        subprocess.run(['npm', 'install', '--no-audit', '--no-fund'], cwd=ROOT, check=True)
    r = subprocess.run([exe, entry, '--bundle', '--format=iife', '--tree-shaking=false', '--charset=utf8',
                        '--legal-comments=inline', '--log-level=warning',
                        # 0.1.2: glTF models are inlined as bytes; the vendored three.js examples import 'three', which is window.THREE
                        '--loader:.glb=binary', '--alias:three=./src/three_global.js'], cwd=ROOT, capture_output=True)
    if r.returncode: sys.exit(r.stderr.decode())
    if r.stderr: print(r.stderr.decode(), file=sys.stderr)
    return r.stdout.decode('utf-8')

def bundle(m):
    head, entry = m.group(1), m.group(2)
    return f'<{head}>' + esbuild(entry).replace('</script', '<\\/script') + f'</{head.split()[0]}>'

def build(src_dir=''):
    tpl = os.path.join(src_dir, 'index.template.html')
    html = re.sub(r'<!--#include (.+?)\|(\S+) -->', inline, read(tpl))
    html = re.sub(r'<!--#bundle (.+?)\|(\S+) -->', bundle, html)
    name = (os.path.basename(src_dir.rstrip('/')) + '.html') if src_dir else 'index.html'
    os.makedirs(os.path.join(ROOT, 'dist'), exist_ok=True)
    out = os.path.join(ROOT, 'dist', name)
    data = html.encode('utf-8')
    open(out, 'wb').write(data)
    print(f'dist/{name}  {len(data):,} bytes  sha256 {hashlib.sha256(data).hexdigest()}')

if __name__ == '__main__':
    build(sys.argv[1] if len(sys.argv) > 1 else '')
