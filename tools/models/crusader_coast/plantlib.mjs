// Crusader coast kit, batch 2: the plant library. Branching skeletons as tapered bark tubes (smooth normals, UVs in the
// cc_bark strips) and foliage as leaf cards in clusters (UVs in the cells of cc_leaves / cc_ground), with the card normals
// bent outward from the crown so a crown shades as a mass. Vertex colours carry the inner-crown darkening and per-card
// tint. The same seeded skeleton feeds every level of detail; further levels use fewer tube sides, fewer limbs and
// fewer, bigger cards, sized to the kind's triangle budget. CC0, by Claude.
import { THREE, SHEETS, reseed, rnd, R } from './lib.mjs';

const V3 = THREE.Vector3;
export const UP = new V3(0, 1, 0);
const STRIPS = SHEETS.cc_bark.strips;
const lin = h => {
  const c = new THREE.Color().setStyle(h);
  return [c.r, c.g, c.b];
};
export { lin };

// ---------- low-level emit (positions, normals, uvs, colours) ----------
export function emit(B, mat, P, N, UV, COL) {
  const part = B.part(mat);
  for (let k = 0; k < 3; k++) {
    part.pos.push(P[k].x, P[k].y, P[k].z);
    part.nrm.push(N[k].x, N[k].y, N[k].z);
    part.uv.push(UV[k][0], UV[k][1]);
    const c = COL[k];
    part.col.push(c[0], c[1], c[2], 1);
  }
}
export function quad(B, mat, P, N, UV, COL) {
  emit(B, mat, [P[0], P[1], P[2]], [N[0], N[1], N[2]], [UV[0], UV[1], UV[2]], [COL[0], COL[1], COL[2]]);
  emit(B, mat, [P[0], P[2], P[3]], [N[0], N[2], N[3]], [UV[0], UV[2], UV[3]], [COL[0], COL[2], COL[3]]);
}

// a random unit vector
export function rUnit() {
  const z = R(-1, 1),
    a = R(0, Math.PI * 2),
    s = Math.sqrt(1 - z * z);
  return new V3(s * Math.cos(a), z, s * Math.sin(a));
}
// any unit vector perpendicular to d
function perp(d) {
  const a = Math.abs(d.y) < 0.9 ? UP : new V3(1, 0, 0);
  return new V3().crossVectors(d, a).normalize();
}

// ---------- bark tubes ----------
// pts: centre line (V3[]), rad: radius per point; sides; strip: bark strip name; o.bump(i, j, theta) radius factor;
// o.col: vertex colour (or o.colAt(p)); o.vrep: metres per bark repeat (default from the base radius)
export function tube(B, pts, rad, sides, strip, o = {}) {
  const n = pts.length;
  if (n < 2) return 0;
  const si = STRIPS.indexOf(strip);
  if (si < 0) throw new Error('unknown bark strip ' + strip);
  const u0 = si / 8 + 0.004,
    uw = 1 / 8 - 0.008;
  const T = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)],
      b = pts[Math.min(n - 1, i + 1)];
    T.push(new V3().subVectors(b, a).normalize());
  }
  // parallel-transported frames
  let nrm = o.n0 ? o.n0.clone() : perp(T[0]);
  const F = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const ax = new V3().crossVectors(T[i - 1], T[i]);
      const s = ax.length();
      if (s > 1e-6) nrm.applyAxisAngle(ax.normalize(), Math.asin(Math.min(1, s)));
    }
    nrm.sub(T[i].clone().multiplyScalar(nrm.dot(T[i]))).normalize();
    F.push([nrm.clone(), new V3().crossVectors(T[i], nrm).normalize()]);
  }
  const circ = 2 * Math.PI * rad[0];
  const vrep = o.vrep || Math.max(0.6, circ * 4.5);
  let len = 0;
  const ring = [];
  for (let i = 0; i < n; i++) {
    if (i) len += pts[i].distanceTo(pts[i - 1]);
    const r = [];
    for (let j = 0; j <= sides; j++) {
      const th = ((j % sides) / sides) * Math.PI * 2 + (o.twist ? o.twist * len : 0);
      const dir = F[i][0]
        .clone()
        .multiplyScalar(Math.cos(th))
        .add(F[i][1].clone().multiplyScalar(Math.sin(th)));
      const k = o.bump ? o.bump(i / (n - 1), th, len) : 1;
      const p = pts[i].clone().addScaledVector(dir, rad[i] * k);
      const col = o.colAt ? o.colAt(p, i / (n - 1)) : o.col || [1, 1, 1];
      r.push({ p, n: dir, uv: [u0 + (uw * j) / sides, len / vrep], col });
    }
    ring.push(r);
  }
  let tris = 0;
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < sides; j++) {
      const a = ring[i][j],
        b = ring[i][j + 1],
        c = ring[i + 1][j + 1],
        d = ring[i + 1][j];
      if (rad[i + 1] < 1e-4) {
        emit(B, 'cc_bark', [a.p, b.p, c.p], [a.n, b.n, c.n], [a.uv, b.uv, c.uv], [a.col, b.col, c.col]);
        tris += 1;
      } else {
        quad(B, 'cc_bark', [a.p, b.p, c.p, d.p], [a.n, b.n, c.n, d.n], [a.uv, b.uv, c.uv, d.uv], [a.col, b.col, c.col, d.col]);
        tris += 2;
      }
    }
  // a root flare / cap at the bottom is never seen; the top of a cut trunk gets a cap if asked
  return tris;
}

// ---------- skeletons ----------
// A limb: a list of points and radii, its depth, and its children. grow() builds the whole tree from a spec:
//  trunk: { h, r, lean:[x,z], gnarl, segs, split:[n, at] } ; levels: [{ n, at:[a,b], ang, len, rk, gnarl, up, droop, segs }]
export function grow(spec) {
  reseed(spec.seed || 1);
  const limbs = [];
  function walk(start, dir, len, r0, r1, segs, gnarl, up, droop, depth) {
    const pts = [start.clone()],
      rad = [r0];
    let d = dir.clone().normalize();
    const step = len / segs;
    let p = start.clone();
    for (let i = 1; i <= segs; i++) {
      d.addScaledVector(rUnit(), gnarl)
        .addScaledVector(UP, up - droop * (i / segs))
        .normalize();
      p = p.clone().addScaledVector(d, step);
      pts.push(p);
      rad.push(r0 + (r1 - r0) * Math.pow(i / segs, 0.8));
    }
    const L = { pts, rad, depth, len, kids: [] };
    limbs.push(L);
    return L;
  }
  const t = spec.trunk;
  const lean = new V3(t.lean ? t.lean[0] : 0, 1, t.lean ? t.lean[1] : 0).normalize();
  const trunks = [];
  const nT = t.stems || 1;
  for (let s = 0; s < nT; s++) {
    const dir =
      nT > 1
        ? new V3(Math.cos((s / nT) * 6.283 + R(-0.3, 0.3)) * t.spread, 1, Math.sin((s / nT) * 6.283 + R(-0.3, 0.3)) * t.spread).add(lean).normalize()
        : lean;
    const base = nT > 1 ? new V3(Math.cos((s / nT) * 6.283) * t.r * 0.6, 0, Math.sin((s / nT) * 6.283) * t.r * 0.6) : new V3();
    trunks.push(
      walk(base, dir, t.h * R(0.85, 1.1), t.r * (nT > 1 ? R(0.75, 1) : 1), t.r * (t.rTop ?? 0.65), t.segs || 6, t.gnarl || 0.05, t.up ?? 0.02, 0, 0)
    );
  }
  let gen = trunks;
  spec.levels.forEach((lv, li) => {
    const next = [];
    for (const P of gen) {
      const n = Array.isArray(lv.n) ? Math.round(R(lv.n[0], lv.n[1])) : lv.n;
      for (let k = 0; k < n; k++) {
        const tt = lv.at[0] + ((lv.at[1] - lv.at[0]) * (k + R(0.1, 0.9))) / n;
        const fi = tt * (P.pts.length - 1);
        const i0 = Math.floor(fi),
          i1 = Math.min(P.pts.length - 1, i0 + 1),
          f = fi - i0;
        const start = P.pts[i0].clone().lerp(P.pts[i1], f);
        const pr = P.rad[i0] + (P.rad[i1] - P.rad[i0]) * f;
        const pdir = new V3().subVectors(P.pts[i1], P.pts[i0]).normalize();
        // spread around the parent: golden-angle roll, tilted away by ang
        const roll = (lv.roll0 || 0) + k * 2.39996 + R(-0.4, 0.4);
        const side = perp(pdir).applyAxisAngle(pdir, roll);
        const aj = lv.angJ ?? 0.15;
        const ang = lv.ang + R(-aj, aj);
        let dir = pdir.clone().multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang));
        if (lv.flat) dir.y *= lv.flat;
        dir.normalize();
        const len = P.len * lv.len * R(0.8, 1.15) * (lv.shorterUp ? 1 - lv.shorterUp * tt : 1);
        const r0 = Math.min(pr * (lv.rk ?? 0.7), pr * 0.95);
        const L = walk(start, dir, len, r0, r0 * (lv.rTop ?? 0.35), lv.segs || 4, lv.gnarl ?? 0.08, lv.up ?? 0.05, lv.droop ?? 0, li + 1);
        P.kids.push(L);
        next.push(L);
      }
    }
    gen = next;
  });
  return { limbs, tips: gen, trunks };
}

// draw a skeleton's limbs for a level of detail: per depth [sides, maxSegs] or null to skip; returns triangles
export function drawLimbs(B, sk, detail, strip, o = {}) {
  let tris = 0;
  for (const L of sk.limbs) {
    const d = detail[Math.min(L.depth, detail.length - 1)];
    if (!d) continue;
    const [sides, maxSegs] = d;
    let pts = L.pts,
      rad = L.rad;
    if (pts.length - 1 > maxSegs) {
      const idx = [];
      for (let i = 0; i <= maxSegs; i++) idx.push(Math.round((i / maxSegs) * (pts.length - 1)));
      pts = idx.map(i => L.pts[i]);
      rad = idx.map(i => L.rad[i]);
    }
    // sink the start of each limb a little into its parent so the joint is closed
    tris += tube(B, pts, rad, sides, (o.stripFor && o.stripFor(L)) || strip, {
      col: o.col,
      colAt: o.colAt,
      bump: L.depth === 0 ? o.trunkBump : null,
      twist: L.depth === 0 ? o.twist : 0,
      vrep: o.vrep,
    });
  }
  return tris;
}

// triangles drawLimbs would make (to size the foliage before drawing)
export function countLimbs(sk, detail) {
  let n = 0;
  for (const L of sk.limbs) {
    const d = detail[Math.min(L.depth, detail.length - 1)];
    if (d) n += d[0] * Math.min(d[1], L.pts.length - 1) * 2;
  }
  return n;
}

// ---------- foliage ----------
export function cellUV(sheet, name) {
  const s = SHEETS[sheet];
  const i = s.cells.indexOf(name);
  if (i < 0) throw new Error('no cell ' + name + ' in ' + sheet);
  const r = Math.floor(i / s.grid),
    q = i % s.grid,
    w = 1 / s.grid,
    e = 0.004;
  // glTF uv: v grows downward in the image; the cell's bottom edge is where the twig starts
  return { u0: q * w + e, u1: (q + 1) * w - e, vTop: r * w + e, vBot: (r + 1) * w - e };
}

// A crown: positions where clusters sit, an ellipsoid (centre, radii) for bending normals and shading.
export function crownOf(points) {
  const c = new V3();
  for (const p of points) c.add(p);
  c.multiplyScalar(1 / points.length);
  const r = new V3(0.5, 0.5, 0.5);
  for (const p of points) {
    r.x = Math.max(r.x, Math.abs(p.x - c.x));
    r.y = Math.max(r.y, Math.abs(p.y - c.y));
    r.z = Math.max(r.z, Math.abs(p.z - c.z));
  }
  return { c, r };
}
const ell = (p, cr) => new V3((p.x - cr.c.x) / cr.r.x, (p.y - cr.c.y) / cr.r.y, (p.z - cr.c.z) / cr.r.z);

// One card: base point b (where the twig starts), up direction u, facing roll; size w x h (metres).
// cr: crown for bent normals; bend 0..1; col: base colour [r,g,b]; ao(p) gives a shade factor.
export function card(B, sheet, cell, b, u, side, w, h, cr, o = {}) {
  const uv = cellUV(sheet, cell);
  const up = u.clone().normalize();
  const sd = side
    .clone()
    .sub(up.clone().multiplyScalar(side.dot(up)))
    .normalize();
  const fn = new V3().crossVectors(sd, up).normalize();
  const P = [
    b.clone().addScaledVector(sd, -w / 2),
    b.clone().addScaledVector(sd, w / 2),
    b
      .clone()
      .addScaledVector(sd, w / 2)
      .addScaledVector(up, h),
    b
      .clone()
      .addScaledVector(sd, -w / 2)
      .addScaledVector(up, h),
  ];
  // never below the ground: lift the card if a corner dips under y = 0
  const minY = Math.min(...P.map(q => q.y));
  if (minY < 0 && !o.free) for (const q of P) q.y -= minY;
  if (o.curl) {
    // tips droop: lift the base corners, drop the top ones along -Y (fronds, reed blades)
    P[2].y -= o.curl * h;
    P[3].y -= o.curl * h;
  }
  const flip = o.mirror ? -1 : 1;
  const UV =
    flip > 0
      ? [
          [uv.u0, uv.vBot],
          [uv.u1, uv.vBot],
          [uv.u1, uv.vTop],
          [uv.u0, uv.vTop],
        ]
      : [
          [uv.u1, uv.vBot],
          [uv.u0, uv.vBot],
          [uv.u0, uv.vTop],
          [uv.u1, uv.vTop],
        ];
  const bend = o.bend ?? 0.72;
  const N = P.map(p => {
    let out;
    if (cr) {
      const e = ell(p, cr);
      out = new V3(e.x / cr.r.x, e.y / cr.r.y + (o.lift ?? 0.15), e.z / cr.r.z);
      if (out.lengthSq() < 1e-6) out = UP.clone();
      out.normalize();
    } else out = o.out ? o.out.clone() : UP.clone();
    const f = fn.dot(out) < 0 ? fn.clone().negate() : fn.clone();
    return f
      .multiplyScalar(1 - bend)
      .addScaledVector(out, bend)
      .normalize();
  });
  const base = o.col || [1, 1, 1];
  const COL = P.map(p => {
    const k = o.ao ? o.ao(p) : 1;
    return [base[0] * k, base[1] * k, base[2] * k];
  });
  quad(B, sheet, P, N, UV, COL);
  return 2;
}

// the default inner-crown shade: darker toward the centre and the underside
export function crownAO(cr, lo = 0.5, under = 0.25) {
  return p => {
    const e = ell(p, cr);
    const r = Math.min(1.3, e.length());
    const t = Math.min(1, Math.max(0, (r - 0.2) / 0.8));
    const s = lo + (1 - lo) * t * t * (3 - 2 * t);
    return s * (1 - under * Math.max(0, -e.y) * 0.8) * (1 + 0.06 * Math.max(0, e.y));
  };
}

// A cluster of k cards around point p, facing out along dir (from the crown centre), card size sz.
export function cluster(B, sheet, cell, p, dir, sz, k, cr, o = {}) {
  let n = 0;
  for (let i = 0; i < k; i++) {
    const u = dir
      .clone()
      .multiplyScalar(o.out ?? 0.75)
      .addScaledVector(rUnit(), o.jit ?? 0.55)
      .addScaledVector(UP, o.upBias ?? 0.3)
      .normalize();
    const s = sz * R(0.85, 1.15);
    const b = p.clone().addScaledVector(u, -s * (o.sink ?? 0.4));
    const tint = o.tint ? o.tint() : [1, 1, 1];
    const col = [(o.col || [1, 1, 1])[0] * tint[0], (o.col || [1, 1, 1])[1] * tint[1], (o.col || [1, 1, 1])[2] * tint[2]];
    n += card(B, sheet, cell, b, u, rUnit(), s, s * (o.aspect ?? 1), cr, {
      bend: o.bend,
      col,
      ao: o.ao,
      lift: o.lift,
      mirror: rnd() < 0.5,
      curl: o.curl,
    });
  }
  return n;
}
export const tintJ =
  (j = 0.08, h = 0.04) =>
  () => {
    const k = 1 + R(-j, j),
      hh = R(-h, h);
    return [k * (1 + hh), k, k * (1 - hh)];
  };

// points along the far part of the terminal limbs (where leaves grow), shuffled
export function leafPoints(sk, n, o = {}) {
  const tips = o.limbs || sk.tips;
  const pool = [];
  const lenTot = tips.reduce((s, L) => s + L.len, 0);
  for (const L of tips) {
    const m = Math.max(1, Math.round((n * L.len) / lenTot));
    for (let k = 0; k < m; k++) {
      const t = (o.from ?? 0.35) + (1 - (o.from ?? 0.35)) * R(0, 1);
      const fi = t * (L.pts.length - 1);
      const i0 = Math.floor(fi),
        i1 = Math.min(L.pts.length - 1, i0 + 1);
      const p = L.pts[i0].clone().lerp(L.pts[i1], fi - i0);
      p.add(rUnit().multiplyScalar(o.jit ?? 0.4));
      pool.push(p);
    }
  }
  // shuffle (seeded) so any prefix is spread over the whole crown
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

// fill a crown: given the leaf point pool, a budget of cards, cards per cluster and the LOD0 card size, place clusters.
// Cards grow with the LOD so the crown keeps its cover: size = sz * sqrt(n0 / n).
export function fillCrown(B, sheet, cell, pool, cards, perCl, sz, n0, cr, o = {}) {
  const ncl = Math.max(1, Math.floor(cards / perCl));
  const k = Math.min(1.0, ncl / Math.max(1, Math.floor(n0 / perCl)));
  const s = sz * Math.min(3.2, Math.sqrt(1 / k)) * (k < 1 ? (o.lodShrink ?? 0.9) : 1);
  let n = 0;
  for (let i = 0; i < ncl && i < pool.length; i++) {
    const p = pool[i];
    const dir = ell(p, cr);
    dir.y += o.dirUp ?? 0.2;
    if (dir.lengthSq() < 1e-6) dir.copy(UP);
    dir.normalize();
    n += cluster(B, sheet, Array.isArray(cell) ? cell[i % cell.length] : cell, p, dir, s, perCl, cr, o);
    if (n + perCl * 2 > cards * 2) break;
  }
  return n;
}

export { reseed, rnd, R };
