// Lodestone 0.1.2: the glTF import pipeline.
//
//     node tools/models/build_models.mjs [--warn]
//
// For every models/<kind>/<name>.glb (see models/README.md):
//   - checks it: a CC0 sidecar <name>.json, the kind's budget in models/budgets.json (triangles per level of detail,
//     texture size, materials), _LOD node names, sensible size (metres) and base (origin at the bottom);
//   - cleans it (prune unused data, dedup, weld) and writes data/gen/models/<name>.glb;
//   - writes the manifest data/gen/models.json and src/models_data.js (imports every model; esbuild inlines them).
// Any broken rule stops the build with a list (exit 1); --warn builds anyway and only lists them.
import { NodeIO, ImageUtils } from '@gltf-transform/core';
import { prune, dedup, weld } from '@gltf-transform/functions';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, 'models'),
  OUT = path.join(ROOT, 'data/gen/models');
const WARN = process.argv.includes('--warn');
const BUD = JSON.parse(fs.readFileSync(path.join(SRC, 'budgets.json'), 'utf8')).kinds;
const io = new NodeIO();

// triangles under a node (its whole subtree)
function tris(node) {
  let n = 0;
  const m = node.getMesh();
  if (m)
    for (const p of m.listPrimitives()) {
      const mode = p.getMode();
      const cnt = p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount();
      n += mode === 4 ? cnt / 3 : mode === 5 || mode === 6 ? Math.max(0, cnt - 2) : 0;
    }
  for (const c of node.listChildren()) n += tris(c);
  return Math.round(n);
}
function bounds(doc) {
  const mn = [Infinity, Infinity, Infinity],
    mx = [-Infinity, -Infinity, -Infinity];
  const walk = (node, M) => {
    const W = mul(M, node.getMatrix());
    const m = node.getMesh();
    if (m)
      for (const p of m.listPrimitives()) {
        const a = p.getAttribute('POSITION');
        const v = [0, 0, 0];
        for (let i = 0; i < a.getCount(); i++) {
          a.getElement(i, v);
          for (let k = 0; k < 3; k++) {
            const w = W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k];
            mn[k] = Math.min(mn[k], w);
            mx[k] = Math.max(mx[k], w);
          }
        }
      }
    for (const c of node.listChildren()) walk(c, W);
  };
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const s of doc.getRoot().listScenes()) for (const n of s.listChildren()) walk(n, I);
  return { min: mn.map(r3), max: mx.map(r3), size: mx.map((v, k) => r3(v - mn[k])) };
}
const r3 = v => Math.round(v * 1000) / 1000;
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

const files = [];
for (const kind of fs.readdirSync(SRC)) {
  const dir = path.join(SRC, kind);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.glb')) files.push({ kind, name: f.slice(0, -4), file: path.join(dir, f) });
}
const problems = [],
  manifest = {};
fs.mkdirSync(OUT, { recursive: true });
for (const { kind, name, file } of files) {
  const bad = t => problems.push(`${kind}/${name}: ${t}`);
  if (!/^[a-z0-9_]+$/.test(name)) bad('name must be lower case letters, digits and _');
  if (manifest[name]) bad('the name is used twice (names are unique across kinds)');
  const B = BUD[kind];
  if (!B) {
    bad(`unknown kind folder "${kind}" (one of ${Object.keys(BUD).join(', ')})`);
    continue;
  }
  let meta = null;
  try {
    meta = JSON.parse(fs.readFileSync(file.replace(/\.glb$/, '.json'), 'utf8'));
  } catch (e) {
    bad('no sidecar ' + name + '.json (author, license, source)');
  }
  if (meta && String(meta.license).toUpperCase() !== 'CC0') bad(`license "${meta.license}": only CC0 goes in this public repo`);
  const doc = await io.read(file);
  const root = doc.getRoot();
  // levels of detail: top nodes named *_LOD<n>; none = one level
  const top = root.listScenes().flatMap(s => s.listChildren());
  const lods = [];
  for (const n of top) {
    const m = /_LOD(\d)$/.exec(n.getName() || '');
    if (m) lods[+m[1]] = (lods[+m[1]] || 0) + tris(n);
  }
  if (!lods.length) lods.push(top.reduce((a, n) => a + tris(n), 0));
  if (lods.some(v => v === undefined)) bad('LOD numbers have a gap');
  lods.forEach((t, i) => {
    const lim = B.tris[Math.min(i, B.tris.length - 1)];
    if (t > lim) bad(`LOD${i} has ${t} triangles, the ${kind} budget is ${lim}`);
  });
  if (lods.length > B.tris.length) bad(`${lods.length} levels of detail, ${kind} has ${B.tris.length}`);
  const mats = root.listMaterials().length;
  if (mats > B.mats) bad(`${mats} materials, the ${kind} budget is ${B.mats}`);
  const tex = root.listTextures().map(t => {
    const s = ImageUtils.getSize(t.getImage(), t.getMimeType()) || [0, 0];
    if (Math.max(...s) > B.tex) bad(`texture ${t.getName() || t.getURI()} is ${s[0]} x ${s[1]}, the ${kind} limit is ${B.tex}`);
    if (s.some(v => v & (v - 1))) bad(`texture ${t.getName() || t.getURI()} is ${s[0]} x ${s[1]}, not a power of two`);
    return s;
  });
  if (root.listAnimations().length && kind !== 'people' && kind !== 'animals') bad('animations only on people and animals');
  const bb = bounds(doc);
  if (Math.max(...bb.size) > 400 || Math.max(...bb.size) < 0.02) bad(`size ${bb.size.join(' x ')} m: is it in metres?`);
  if (Math.abs(bb.min[1]) > 0.05 * Math.max(0.5, bb.size[1])) bad(`the base is at y = ${bb.min[1]} m: put the origin at the bottom`);
  await doc.transform(prune(), dedup(), weld());
  const out = path.join(OUT, name + '.glb');
  await io.write(out, doc);
  manifest[name] = {
    kind,
    lods,
    lodAt: B.lodAt.slice(0, lods.length),
    mats,
    tex,
    size: bb.size,
    bytes: fs.statSync(out).size,
    author: meta && meta.author,
    license: meta && meta.license,
  };
  console.log(
    `${kind}/${name}: ${lods.map((t, i) => `LOD${i} ${t}`).join(', ')} triangles · ${mats} material(s) · ${tex.length} texture(s) · ${bb.size.join(' x ')} m · ${manifest[name].bytes} bytes`
  );
}
if (problems.length) {
  console.log('\n' + problems.length + ' problem(s):\n  ' + problems.join('\n  '));
  if (!WARN) {
    console.log('Nothing written to the manifest. Fix them, or run with --warn to build anyway.');
    process.exit(1);
  }
}
// drop outputs of models that were removed
for (const f of fs.readdirSync(OUT)) if (f.endsWith('.glb') && !manifest[f.slice(0, -4)]) fs.unlinkSync(path.join(OUT, f));
const names = Object.keys(manifest).sort();
fs.writeFileSync(path.join(ROOT, 'data/gen/models.json'), '{\n' + names.map(n => `  ${JSON.stringify(n)}: ${JSON.stringify(manifest[n])}`).join(',\n') + '\n}\n');
const id = n => 'm_' + n;
fs.writeFileSync(
  path.join(ROOT, 'src/models_data.js'),
  `// Generated by tools/models/build_models.mjs; don't edit. Every model in data/gen/models/, inlined by esbuild as bytes.\n` +
    names.map(n => `import ${id(n)} from '../data/gen/models/${n}.glb';\n`).join('') +
    `import MANIFEST from '../data/gen/models.json';\n\nexport const MODEL_FILES = { ${names.map(n => `${n}: ${id(n)}`).join(', ')} };\nexport { MANIFEST };\n`
);
console.log(`${names.length} model(s) → data/gen/models/, data/gen/models.json, src/models_data.js`);
