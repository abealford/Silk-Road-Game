// Crusader coast kit (region 7): the modelling library. Builds flat-shaded, low-poly meshes per material (one material per
// shared texture sheet, see models/textures/crusader_coast/sheets.json) with UVs in sheet tiles and vertex colours for tint
// and wear, then writes glTF Binary with levels of detail. CC0, by Claude.
import * as THREE from 'three';
import { Document, NodeIO } from '@gltf-transform/core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const SHEETS = JSON.parse(fs.readFileSync(path.join(ROOT, 'models/textures/crusader_coast/sheets.json'), 'utf8'));
export { THREE };

// seeded random (same model every run)
let seed = 1272;
export function reseed(s) {
  seed = s >>> 0;
}
export function rnd() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const R = (a, b) => a + (b - a) * rnd();

const lin = v => Math.pow(v, 2.2);
// a colour as linear RGB from hex, with a lightness jitter
export function C(hex, j = 0) {
  const c = new THREE.Color().setStyle(hex); // linear working space
  const k = 1 + (j ? R(-j, j) : 0);
  return [Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k)];
}
export const WHITE = [1, 1, 1];

// ---------- pointed arches ----------
// A two-centred pointed arch over a span w, springing at height hs. k = radius / span (0.5 round, 0.7 a gentle point,
// 1 equilateral). Returns points from the left springing over the apex to the right springing (x, y).
export function archPts(w, hs, k = 0.72, segs = 6) {
  const a = w / 2,
    r = Math.max(k * w, a);
  const cx = -a + r; // the left arc's centre (to the right of the springing)
  const th = Math.acos(Math.min(1, cx / r)); // angle at the apex for the left arc, measured from the centre
  const left = [];
  for (let i = 0; i <= segs; i++) {
    const t = Math.PI - (Math.PI - th) * (i / segs);
    left.push([cx + r * Math.cos(t), hs + r * Math.sin(t)]);
  }
  left[left.length - 1][0] = 0;
  const right = left
    .slice(0, -1)
    .reverse()
    .map(([x, y]) => [-x, y]);
  return left.concat(right);
}
export function archRise(w, k = 0.72) {
  const p = archPts(w, 0, k, 2);
  return p[2][1];
}
// a shape of an opening: square bottom at y0, pointed top
export function openingPath(x, y0, w, hs, k, segs, PathClass = THREE.Path) {
  const p = new PathClass();
  const pts = archPts(w, hs, k, segs).map(([u, v]) => [x + u, y0 + v]);
  p.moveTo(x - w / 2, y0);
  for (const q of pts) p.lineTo(q[0], q[1]);
  p.lineTo(x + w / 2, y0);
  p.closePath();
  return p;
}
export function rectPath(x, y0, w, h, PathClass = THREE.Path) {
  const p = new PathClass();
  p.moveTo(x - w / 2, y0);
  p.lineTo(x - w / 2, y0 + h);
  p.lineTo(x + w / 2, y0 + h);
  p.lineTo(x + w / 2, y0);
  p.closePath();
  return p;
}

// ---------- the builder ----------
export class Builder {
  constructor() {
    this.parts = new Map();
    this.M = new THREE.Matrix4();
    this.stack = [];
    this.tint = [1, 1, 1];
    this.wob = 0; // hand-made wobble amplitude in metres (one-off pieces only; kit pieces must join exactly)
    this.lod = 0;
  }
  part(mat) {
    if (!SHEETS[mat]) throw new Error('unknown sheet ' + mat);
    if (!this.parts.has(mat)) this.parts.set(mat, { pos: [], nrm: [], uv: [], col: [] });
    return this.parts.get(mat);
  }
  tris() {
    let n = 0;
    for (const p of this.parts.values()) n += p.pos.length / 9;
    return n;
  }
  // transforms: everything inside fn is placed at (x, y, z), turned ry about Y (and optional rx, rz, scale)
  at(x, y, z, ry, fn, o = {}) {
    this.stack.push(this.M.clone());
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx || 0, ry || 0, o.rz || 0, 'YXZ')),
      new THREE.Vector3(o.sx ?? o.s ?? 1, o.sy ?? o.s ?? 1, o.sz ?? o.s ?? 1)
    );
    this.M.multiply(m);
    fn();
    this.M = this.stack.pop();
  }
  wobbleAt(v) {
    if (!this.wob) return v;
    const a = this.wob;
    return new THREE.Vector3(
      v.x + a * Math.sin(v.y * 0.9 + v.z * 0.7) * Math.cos(v.z * 0.5 + 1.3),
      v.y,
      v.z + a * Math.sin(v.y * 0.8 + v.x * 0.6 + 2.1) * Math.cos(v.x * 0.4)
    );
  }
  // one triangle in world (model) space, flat normal, box-projected or given UVs (metres), colour per vertex
  tri(mat, a, b, c, o = {}) {
    const P = this.part(mat);
    const ab = new THREE.Vector3().subVectors(b, a),
      ac = new THREE.Vector3().subVectors(c, a);
    const n = new THREE.Vector3().crossVectors(ab, ac);
    if (n.lengthSq() < 1e-12) return;
    n.normalize();
    const tile = SHEETS[mat].tile;
    const vs = [a, b, c];
    const uvs = o.uvs || vs.map(v => boxUV(v, o.uvN || n, o.uvOff));
    const cols = o.cols || [o.col || WHITE, o.col || WHITE, o.col || WHITE];
    for (let i = 0; i < 3; i++) {
      const v = vs[i],
        cl = cols[i];
      P.pos.push(v.x, v.y, v.z);
      P.nrm.push(n.x, n.y, n.z);
      P.uv.push(uvs[i][0] / tile, uvs[i][1] / tile);
      P.col.push(cl[0] * this.tint[0], cl[1] * this.tint[1], cl[2] * this.tint[2], 1);
    }
  }
  // a convex polygon (local points [x, y, z] in order, counter-clockwise seen from the front)
  poly(mat, pts, o = {}) {
    const W = pts.map(p => this.wobbleAt(new THREE.Vector3(...p).applyMatrix4(this.M)));
    let uvsW = null;
    if (o.uvs) uvsW = o.uvs;
    let colsW = o.cols || null;
    // a fixed projection normal for the whole polygon (so neighbouring triangles share UVs)
    const n = new THREE.Vector3();
    for (let i = 0; i < W.length; i++) {
      const a = W[i],
        b = W[(i + 1) % W.length];
      n.x += (a.y - b.y) * (a.z + b.z);
      n.y += (a.z - b.z) * (a.x + b.x);
      n.z += (a.x - b.x) * (a.y + b.y);
    }
    if (n.lengthSq() < 1e-14) return;
    n.normalize();
    if (o.away) {
      const A = new THREE.Vector3(...o.away).applyMatrix4(this.M);
      const cen = W.reduce((s, v) => s.add(v), new THREE.Vector3()).multiplyScalar(1 / W.length);
      if (n.dot(cen.sub(A)) < 0) {
        W.reverse();
        if (uvsW) uvsW = uvsW.slice().reverse();
        if (colsW) colsW = colsW.slice().reverse();
        n.negate();
      }
    }
    for (let i = 1; i < W.length - 1; i++)
      this.tri(mat, W[0], W[i], W[i + 1], {
        col: o.col,
        cols: colsW ? [colsW[0], colsW[i], colsW[i + 1]] : null,
        uvs: uvsW ? [uvsW[0], uvsW[i], uvsW[i + 1]] : null,
        uvN: n,
        uvOff: o.uvOff,
      });
  }
  // a flat decal (dark slit, putlog hole) 1 cm in front of a surface: quad in local x/y at z
  decal(mat, x, y, z, w, h, col, o = {}) {
    if (this.lod > (o.keep ?? 0)) return;
    const d = o.out ?? 0.012;
    this.poly(
      mat,
      [
        [x - w / 2, y, z + d],
        [x + w / 2, y, z + d],
        [x + w / 2, y + h, z + d],
        [x - w / 2, y + h, z + d],
      ],
      { col }
    );
  }
  // the dark (or door) fill of a pointed opening, facing +z at z (1 cm proud)
  archFill(mat, x, y, z, w, hs, k, col, o = {}) {
    if (this.lod > (o.keep ?? 1)) return;
    const segs = this.lod ? 2 : (o.segs ?? 4);
    const pts = [
      [x - w / 2, y],
      [x + w / 2, y],
      ...archPts(w, hs, k, segs)
        .reverse()
        .map(([u, v]) => [x + u, y + v]),
    ];
    this.poly(
      mat,
      pts.map(([u, v]) => [u, v, z + (o.out ?? 0.012)]),
      { col, away: [x, y + hs / 2, z - 1] }
    );
  }
  // a three.js geometry (any), placed with the current transform; flat-shaded unless o.smooth
  geom(mat, g, o = {}) {
    const gg = g.index ? g.toNonIndexed() : g;
    const p = gg.attributes.position;
    const nA = gg.attributes.normal;
    const uvA = o.keepUV ? gg.attributes.uv : null;
    const N3 = new THREE.Matrix3().getNormalMatrix(this.M);
    for (let i = 0; i < p.count; i += 3) {
      if (o.drop && o.drop([0, 1, 2].map(k => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)]))) continue;
      const v = [0, 1, 2].map(k => this.wobbleAt(new THREE.Vector3(p.getX(i + k), p.getY(i + k), p.getZ(i + k)).applyMatrix4(this.M)));
      const uvs = uvA ? [0, 1, 2].map(k => [uvA.getX(i + k) * (o.uvScale || 1), uvA.getY(i + k) * (o.uvScale || 1)]) : null;
      if (o.smooth && nA) {
        // smooth normals: emit with per-vertex normals (round towers, domes, columns)
        const P = this.part(mat);
        const tile = SHEETS[mat].tile;
        const fn = new THREE.Vector3().crossVectors(new THREE.Vector3().subVectors(v[1], v[0]), new THREE.Vector3().subVectors(v[2], v[0]));
        if (fn.lengthSq() < 1e-12) continue;
        fn.normalize();
        for (let k = 0; k < 3; k++) {
          const nn = new THREE.Vector3(nA.getX(i + k), nA.getY(i + k), nA.getZ(i + k)).applyMatrix3(N3).normalize();
          const uv = uvs ? uvs[k] : boxUV(v[k], fn, o.uvOff);
          const cl = o.colAt ? o.colAt(v[k]) : o.col || WHITE;
          P.pos.push(v[k].x, v[k].y, v[k].z);
          P.nrm.push(nn.x, nn.y, nn.z);
          P.uv.push(uv[0] / tile, uv[1] / tile);
          P.col.push(cl[0] * this.tint[0], cl[1] * this.tint[1], cl[2] * this.tint[2], 1);
        }
      } else {
        const cl = o.colAt ? [o.colAt(v[0]), o.colAt(v[1]), o.colAt(v[2])] : null;
        let m = mat;
        if (o.matFor) {
          const fn = new THREE.Vector3().crossVectors(new THREE.Vector3().subVectors(v[1], v[0]), new THREE.Vector3().subVectors(v[2], v[0]));
          if (fn.lengthSq() < 1e-12) continue;
          const cen = v[0]
            .clone()
            .add(v[1])
            .add(v[2])
            .multiplyScalar(1 / 3);
          m = o.matFor(fn.normalize(), cen) || mat;
          if (m === 'skip') continue;
        }
        this.tri(m, v[0], v[1], v[2], { col: o.col, cols: cl, uvs });
      }
    }
  }
  // a box standing on y, centred on x/z; c = chamfer (worn edge) width; skip: faces to leave out ('-y', '+z', ...)
  box(mat, x, y, z, w, h, d, o = {}) {
    const c = this.lod > 0 ? 0 : (o.c ?? 0);
    const col = o.col || WHITE;
    const skip = new Set(o.skip || []);
    this.at(x, y + h / 2, z, o.ry || 0, () => {
      const hx = w / 2,
        hy = h / 2,
        hz = d / 2;
      if (!c) {
        const F = [
          [
            '+x',
            [
              [hx, -hy, hz],
              [hx, -hy, -hz],
              [hx, hy, -hz],
              [hx, hy, hz],
            ],
          ],
          [
            '-x',
            [
              [-hx, -hy, -hz],
              [-hx, -hy, hz],
              [-hx, hy, hz],
              [-hx, hy, -hz],
            ],
          ],
          [
            '+y',
            [
              [-hx, hy, hz],
              [hx, hy, hz],
              [hx, hy, -hz],
              [-hx, hy, -hz],
            ],
          ],
          [
            '-y',
            [
              [-hx, -hy, -hz],
              [hx, -hy, -hz],
              [hx, -hy, hz],
              [-hx, -hy, hz],
            ],
          ],
          [
            '+z',
            [
              [-hx, -hy, hz],
              [hx, -hy, hz],
              [hx, hy, hz],
              [-hx, hy, hz],
            ],
          ],
          [
            '-z',
            [
              [hx, -hy, -hz],
              [-hx, -hy, -hz],
              [-hx, hy, -hz],
              [hx, hy, -hz],
            ],
          ],
        ];
        for (const [k, f] of F) if (!skip.has(k)) this.poly(mat, f, { col: k === '+y' ? lighten(col, o.topLight ?? 1.05) : col, away: [0, 0, 0] });
        return;
      }
      // chamfered box: 6 inset faces, 12 edge strips, 8 corner triangles (44 triangles)
      const X = (sx, sy, sz) => [sx * hx, sy * (hy - c), sz * (hz - c)];
      const Y = (sx, sy, sz) => [sx * (hx - c), sy * hy, sz * (hz - c)];
      const Z = (sx, sy, sz) => [sx * (hx - c), sy * (hy - c), sz * hz];
      const out = (pts, key) => {
        if (key && skip.has(key)) return;
        // orient outward
        const a = new THREE.Vector3(...pts[0]),
          b = new THREE.Vector3(...pts[1]),
          cc = new THREE.Vector3(...pts[2]);
        const n = new THREE.Vector3().crossVectors(b.clone().sub(a), cc.clone().sub(a));
        const cen = pts.reduce((s, p) => s.add(new THREE.Vector3(...p)), new THREE.Vector3()).multiplyScalar(1 / pts.length);
        if (n.dot(cen) < 0) pts = pts.slice().reverse();
        const up = key === '+y' || (!key && cen.y > hy - c * 1.5);
        this.poly(mat, pts, { col: up ? lighten(col, o.topLight ?? 1.05) : key ? col : lighten(col, 1.06) });
      };
      for (const s of [1, -1]) {
        out([X(s, -1, -1), X(s, 1, -1), X(s, 1, 1), X(s, -1, 1)], s > 0 ? '+x' : '-x');
        out([Y(-1, s, -1), Y(1, s, -1), Y(1, s, 1), Y(-1, s, 1)], s > 0 ? '+y' : '-y');
        out([Z(-1, -1, s), Z(1, -1, s), Z(1, 1, s), Z(-1, 1, s)], s > 0 ? '+z' : '-z');
      }
      for (const a of [1, -1])
        for (const b of [1, -1]) {
          if (!(skip.has('-y') && b < 0)) out([X(a, b, -1), X(a, b, 1), Y(a, b, 1), Y(a, b, -1)]); // edges along z
          out([X(a, -1, b), X(a, 1, b), Z(a, 1, b), Z(a, -1, b)]); // along y
          if (!(skip.has('-y') && a < 0)) out([Y(-1, a, b), Y(1, a, b), Z(1, a, b), Z(-1, a, b)]); // along x
        }
      for (const sx of [1, -1])
        for (const sy of [1, -1]) for (const sz of [1, -1]) if (!(skip.has('-y') && sy < 0)) out([X(sx, sy, sz), Y(sx, sy, sz), Z(sx, sy, sz)]);
    });
  }
  // a tapered prism / cylinder (round tower, column, talus), uv wrapped around (metres)
  cyl(mat, x, z, r0, r1, y0, y1, segs, o = {}) {
    const col = o.col || WHITE;
    const a0 = o.a0 ?? 0,
      a1 = o.a1 ?? Math.PI * 2;
    const full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6;
    this.at(x, 0, z, 0, () => {
      for (let i = 0; i < segs; i++) {
        const t0 = a0 + ((a1 - a0) * i) / segs,
          t1 = a0 + ((a1 - a0) * (i + 1)) / segs;
        const p = (t, r, y) => [Math.sin(t) * r, y, Math.cos(t) * r];
        const pts = [p(t0, r0, y0), p(t1, r0, y0), p(t1, r1, y1), p(t0, r1, y1)];
        const um = (r0 + r1) / 2;
        const uvs = [
          [t0 * um, y0],
          [t1 * um, y0],
          [t1 * um, y1],
          [t0 * um, y1],
        ];
        if (o.inside) {
          pts.reverse();
          uvs.reverse();
        }
        if (o.smooth) this.quadSmooth(mat, pts, uvs, col, o.inside);
        else this.poly(mat, pts, { col, uvs });
      }
      if (o.top && full) {
        const pts = [];
        for (let i = segs; i > 0; i--) {
          const t = (Math.PI * 2 * i) / segs;
          pts.push([Math.sin(t) * r1, y1, Math.cos(t) * r1]);
        }
        this.poly(mat, pts.reverse(), { col: lighten(col, 1.05) });
      }
    });
  }
  // quad with normals pointing out from the y axis (for smooth round surfaces)
  quadSmooth(mat, pts, uvs, col, inside) {
    const P = this.part(mat);
    const tile = SHEETS[mat].tile;
    const W = pts.map(p => this.wobbleAt(new THREE.Vector3(...p).applyMatrix4(this.M)));
    const L = pts.map(p => new THREE.Vector3(...p));
    const N3 = new THREE.Matrix3().getNormalMatrix(this.M);
    const nn = L.map(v =>
      new THREE.Vector3(v.x, 0, v.z)
        .normalize()
        .multiplyScalar(inside ? -1 : 1)
        .applyMatrix3(N3)
        .normalize()
    );
    for (const [i, j, k] of [
      [0, 1, 2],
      [0, 2, 3],
    ])
      for (const q of [i, j, k]) {
        P.pos.push(W[q].x, W[q].y, W[q].z);
        P.nrm.push(nn[q].x, nn[q].y, nn[q].z);
        P.uv.push(uvs[q][0] / tile, uvs[q][1] / tile);
        P.col.push(col[0] * this.tint[0], col[1] * this.tint[1], col[2] * this.tint[2], 1);
      }
  }
  // an extruded shape (THREE.Shape with holes) in the local x/y plane, from z = 0 to z = depth (front at z = depth)
  extrude(mat, shape, depth, o = {}) {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: o.segs ?? 6 });
    if (o.noBack) {
      // drop the back cap (faces at z = 0 pointing -z)
    }
    this.geom(mat, g, { col: o.col, colAt: o.colAt, matFor: o.matFor, drop: o.drop });
  }
  // a pointed arch ring (voussoirs) in the x/y plane, front face at z = depth
  archRing(mat, w, hs, k, t, depth, o = {}) {
    if (this.lod > (o.keep ?? 0)) return;
    const segs = this.lod > 0 ? Math.max(2, (o.segs ?? 6) >> 1) : (o.segs ?? 6);
    const inner = archPts(w, hs, k, segs);
    const outer = archPts(w + 2 * t, hs, k, segs).map(([x, y]) => [x, y + t * 0.15]);
    const s = new THREE.Shape();
    s.moveTo(outer[0][0], hs - (o.down ?? 0));
    for (const p of outer) s.lineTo(p[0], p[1]);
    s.lineTo(outer[outer.length - 1][0], hs - (o.down ?? 0));
    s.lineTo(inner[inner.length - 1][0], hs - (o.down ?? 0));
    for (let i = inner.length - 1; i >= 0; i--) s.lineTo(inner[i][0], inner[i][1]);
    s.lineTo(inner[0][0], hs - (o.down ?? 0));
    s.closePath();
    this.extrude(mat, s, depth, { col: o.col, segs: 1, drop: t => t.every(q => Math.abs(q[2]) < 1e-4) });
    // joints between voussoirs, painted as thin dark decals on the face
    if (this.lod === 0 && o.joints !== false) {
      const n = o.joints || 9;
      const inn = archPts(w, hs, k, 24),
        out = archPts(w + 2 * t, hs, k, 24).map(([x, y]) => [x, y + t * 0.15]);
      for (let i = 1; i < n; i++) {
        const f = i / n,
          j = Math.round(f * 48);
        const a = inn[j],
          b = out[j];
        const dx = b[0] - a[0],
          dy = b[1] - a[1],
          L = Math.hypot(dx, dy);
        const px = (-dy / L) * 0.012,
          py = (dx / L) * 0.012;
        this.poly(
          mat,
          [
            [a[0] - px, a[1] - py, depth + 0.006],
            [a[0] + px, a[1] + py, depth + 0.006],
            [b[0] + px, b[1] + py, depth + 0.006],
            [b[0] - px, b[1] - py, depth + 0.006],
          ],
          { col: [0.42, 0.36, 0.28] }
        );
      }
    }
  }
}
export function lighten(c, k) {
  return [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
}
function boxUV(v, n, off) {
  const ax = Math.abs(n.x),
    ay = Math.abs(n.y),
    az = Math.abs(n.z);
  const ox = off ? off[0] : 0,
    oy = off ? off[1] : 0;
  if (ax >= ay && ax >= az) return [(n.x > 0 ? -v.z : v.z) + ox, v.y + oy];
  if (ay >= az) return [v.x + ox, v.z + oy];
  return [(n.z > 0 ? v.x : -v.x) + ox, v.y + oy];
}

// ---------- writing glTF ----------
// lods: array of Builders (nearest first). Writes models/<kind>/<name>.glb and the CC0 sidecar.
export async function writeModel(kind, name, lods, meta) {
  const doc = new Document();
  const buf = doc.createBuffer();
  const mats = new Map();
  const scene = doc.createScene(name);
  const counts = [];
  lods.forEach((B, i) => {
    const mesh = doc.createMesh(name + '_LOD' + i);
    let n = 0;
    for (const [mat, P] of B.parts) {
      if (!P.pos.length) continue;
      if (!mats.has(mat))
        mats.set(
          mat,
          doc
            .createMaterial(mat)
            .setBaseColorFactor([1, 1, 1, 1])
            .setRoughnessFactor(0.92)
            .setMetallicFactor(0)
            .setExtras({ sheet: 'crusader_coast/' + mat, tile: SHEETS[mat].tile })
        );
      if (SHEETS[mat].alpha) mats.get(mat).setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true);
      const cnt = P.pos.length / 3;
      const idx = cnt > 65535 ? new Uint32Array(cnt) : new Uint16Array(cnt);
      for (let k = 0; k < cnt; k++) idx[k] = k;
      const prim = doc
        .createPrimitive()
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(P.pos)).setBuffer(buf))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(P.nrm)).setBuffer(buf))
        .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(P.uv)).setBuffer(buf))
        .setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(new Float32Array(P.col)).setBuffer(buf))
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buf))
        .setMaterial(mats.get(mat));
      mesh.addPrimitive(prim);
      n += cnt / 3;
    }
    counts.push(n);
    scene.addChild(doc.createNode(name + '_LOD' + i).setMesh(mesh));
  });
  const dir = path.join(ROOT, 'models', kind);
  fs.mkdirSync(dir, { recursive: true });
  await new NodeIO().write(path.join(dir, name + '.glb'), doc);
  fs.writeFileSync(
    path.join(dir, name + '.json'),
    JSON.stringify(
      {
        author: 'Claude (scripted)',
        license: 'CC0',
        source: 'tools/models/crusader_coast/make.mjs',
        region: 'crusader_coast',
        title: meta.title,
        refs: meta.refs,
        group: meta.group,
        sheets: [...mats.keys()],
        notes: meta.notes || '',
      },
      null,
      2
    ) + '\n'
  );
  return counts;
}
