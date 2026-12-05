// Lodestone 0.1.2: a sample model for the glTF pipeline, made by script (CC0, by Claude).
// A clay amphora with two handles, two levels of detail (the props budget), vertex colours, one material.
//
//     node tools/models/make_amphora.mjs        -> models/props/amphora.glb + amphora.json
import { Document, NodeIO } from '@gltf-transform/core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'models/props');

// the profile, bottom to top: [radius, height] in metres (about 0.75 m tall)
const PROFILE = [
  [0.0, 0.0],
  [0.06, 0.0],
  [0.09, 0.05],
  [0.17, 0.18],
  [0.2, 0.32],
  [0.18, 0.45],
  [0.11, 0.56],
  [0.065, 0.62],
  [0.06, 0.68],
  [0.085, 0.72],
  [0.075, 0.75],
  [0.0, 0.75],
];
const CLAY = [0.62, 0.36, 0.22],
  BAND = [0.35, 0.2, 0.13],
  LIGHT = [0.75, 0.5, 0.33];
const lin = c => c.map(v => Math.pow(v, 2.2)); // glTF vertex colours are linear

function lathe(seg, rows) {
  const pos = [],
    col = [],
    idx = [];
  const prof = rows.map(i => PROFILE[i]);
  for (let r = 0; r < prof.length; r++) {
    const [rad, y] = prof[r];
    const c = lin(y > 0.4 && y < 0.46 ? BAND : y > 0.6 ? LIGHT : CLAY);
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      pos.push(Math.sin(a) * rad, y, Math.cos(a) * rad);
      col.push(...c, 1);
    }
  }
  const w = seg + 1;
  for (let r = 0; r < prof.length - 1; r++)
    for (let s = 0; s < seg; s++) {
      const a = r * w + s,
        b = a + 1,
        c = a + w,
        d = c + 1;
      if (prof[r][0] > 0) idx.push(a, c, b);
      if (prof[r + 1][0] > 0) idx.push(b, c, d);
    }
  return { pos, col, idx };
}
// a handle: a bent box from the shoulder to the neck, on one side
function handle(side, segs, out) {
  const base = out.pos.length / 3;
  const c = lin(CLAY);
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs,
      a = t * Math.PI;
    pts.push([side * (0.16 + Math.sin(a) * 0.07 - t * 0.09), 0.46 + t * 0.22 + Math.sin(a) * 0.03]);
  }
  const hw = 0.018;
  for (const [x, y] of pts)
    for (const [dx, dz] of [
      [-hw, -hw],
      [hw, -hw],
      [hw, hw],
      [-hw, hw],
    ]) {
      out.pos.push(x + dx, y, dz);
      out.col.push(...c, 1);
    }
  for (let i = 0; i < segs; i++)
    for (let k = 0; k < 4; k++) {
      const a = base + i * 4 + k,
        b = base + i * 4 + ((k + 1) % 4),
        c2 = a + 4,
        d = b + 4;
      out.idx.push(a, b, c2, b, d, c2);
    }
}

const LODS = [
  { seg: 14, rows: PROFILE.map((_, i) => i), hseg: 5 },
  { seg: 7, rows: [0, 1, 3, 4, 5, 7, 9, 11], hseg: 1 },
];

const doc = new Document();
const buf = doc.createBuffer();
const mat = doc.createMaterial('clay').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.9).setMetallicFactor(0);
const scene = doc.createScene('amphora');
LODS.forEach((L, i) => {
  const g = lathe(L.seg, L.rows);
  if (L.hseg) {
    handle(1, L.hseg, g);
    handle(-1, L.hseg, g);
  }
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.pos)).setBuffer(buf))
    .setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(new Float32Array(g.col)).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(g.idx)).setBuffer(buf))
    .setMaterial(mat);
  const mesh = doc.createMesh('amphora_LOD' + i).addPrimitive(prim);
  scene.addChild(doc.createNode('amphora_LOD' + i).setMesh(mesh));
  console.log('LOD' + i, g.idx.length / 3, 'triangles');
});
fs.mkdirSync(OUT, { recursive: true });
await new NodeIO().write(path.join(OUT, 'amphora.glb'), doc);
fs.writeFileSync(
  path.join(OUT, 'amphora.json'),
  JSON.stringify(
    { author: 'Claude (scripted)', license: 'CC0', source: 'tools/models/make_amphora.mjs', notes: 'Sample for the glTF pipeline; flat-shaded in the game later' },
    null,
    2
  ) + '\n'
);
console.log('wrote models/props/amphora.glb');
