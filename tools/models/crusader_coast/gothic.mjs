// Crusader coast kit: Frankish Gothic (Our Lady of Tortosa, refs 32-34; the Hospitaller halls in Acre, refs 35-37;
// St John's, Byblos, ref 38). CC0, by Claude. Front faces +Z, origin at the base centre, metres.
import { THREE, C, R, reseed, archPts } from './lib.mjs';

const ST = 'frankish_limestone',
  DRESS = 'frankish_dressed',
  WOOD = 'coast_wood';
const DARK = [0.07, 0.05, 0.04];
const sv = () => C('#f2f2f2', 0.04);

// pointed vault profile: 1 at the crown (u = 0), 0 at the springing (u = 1); k = radius / span
function prof(u, k = 0.72) {
  const r = 2 * k;
  const top = Math.sqrt(r * r - (r - 1) * (r - 1));
  return Math.sqrt(Math.max(0, r * r - (u + r - 1) * (u + r - 1))) / top;
}
// a quadripartite (groin) vault over x in [-a, a], z in [-b, b], springing at ys, crown at H; seen from below
function vault(B, mat, a, b, ys, H, o = {}) {
  const ns = B.lod ? 2 : (o.ns ?? 5),
    nt = B.lod ? 2 : (o.nt ?? 6);
  const y = (u, k) => ys + (H - ys) * prof(Math.min(1, u), k);
  const cells = [
    [(s, t) => [s * a, y(s * Math.abs(t)), s * t * b]],
    [(s, t) => [-s * a, y(s * Math.abs(t)), s * t * b]],
    [(s, t) => [s * t * a, y(s * Math.abs(t)), s * b]],
    [(s, t) => [s * t * a, y(s * Math.abs(t)), -s * b]],
  ];
  for (const [f] of cells)
    for (let i = 0; i < ns; i++)
      for (let j = 0; j < nt; j++) {
        const s0 = i / ns,
          s1 = (i + 1) / ns,
          t0 = -1 + (2 * j) / nt,
          t1 = -1 + (2 * (j + 1)) / nt;
        const q = [f(s0, t0), f(s1, t0), f(s1, t1), f(s0, t1)];
        if (i === 0) B.poly(mat, [q[1], q[2], q[0]], { col: o.col, away: [0, H + 20, 0] });
        else B.poly(mat, q, { col: o.col, away: [0, H + 20, 0] });
      }
}
// a rib (square section) under a curve of points [x, y, z], hanging rd below it, rw wide
function rib(B, mat, pts, rw, rd, col) {
  const up = new THREE.Vector3(0, 1, 0);
  const P = pts.map(p => new THREE.Vector3(...p));
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i],
      b = P[i + 1];
    const t = b.clone().sub(a).normalize();
    let l = new THREE.Vector3().crossVectors(t, up);
    if (l.lengthSq() < 1e-6) l.set(1, 0, 0);
    l.normalize().multiplyScalar(rw / 2);
    const n = new THREE.Vector3().crossVectors(l, t).normalize().multiplyScalar(-rd); // downward from the surface
    if (n.y > 0) n.negate();
    const A = [a.clone().add(l), a.clone().sub(l), a.clone().sub(l).add(n), a.clone().add(l).add(n)];
    const Bq = [b.clone().add(l), b.clone().sub(l), b.clone().sub(l).add(n), b.clone().add(l).add(n)];
    const mid = a.clone().add(b).multiplyScalar(0.5).sub(n.clone().multiplyScalar(-0.5));
    const q = (x, y, z, w) => B.poly(mat, [x, y, z, w].map(v => [v.x, v.y, v.z]), { col, away: [mid.x, mid.y, mid.z] });
    q(A[2], Bq[2], Bq[3], A[3]); // underside
    q(A[0], Bq[0], Bq[3], A[3]); // side
    q(A[1], Bq[1], Bq[2], A[2]); // side
  }
}
function crease(a, b, ys, H, n, sx, sz) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const s = -1 + (2 * i) / n;
    pts.push([s * a * sx, ys + (H - ys) * prof(Math.abs(s)), s * b * sz]);
  }
  return pts;
}
function arcAlongX(a, z, ys, H, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const s = -1 + (2 * i) / n;
    pts.push([s * a, ys + (H - ys) * prof(Math.abs(s)), z]);
  }
  return pts;
}

// ---------- the nave bay (Tortosa style): 11 m nave, 6 m bay, vault crown 17 m, flat terrace roof ----------
export function naveBay(B) {
  reseed(41);
  const a = 5.5,
    b = 3,
    ys = 11.5,
    H = 16.8,
    t = 1.25,
    top = H + 1.4;
  const n = B.lod ? 4 : 12;
  vault(B, ST, a, b, ys, H, { col: C('#ece6dc') });
  if (!B.lod) {
    for (const sz of [1, -1]) rib(B, DRESS, crease(a, b, ys, H, n, 1, sz), 0.32, 0.26);
    for (const z of [b - 0.2, -b + 0.2]) rib(B, DRESS, arcAlongX(a, z, ys, H, n), 0.4, 0.34); // half transverse arches
  }
  // side walls: arcade arch to the aisle and a clerestory lancet, both real openings through the wall
  for (const side of [1, -1]) {
    const s = new THREE.Shape();
    s.moveTo(-b, 0);
    s.lineTo(b, 0);
    s.lineTo(b, top);
    s.lineTo(-b, top);
    s.closePath();
    const hole = (x, y0, w, hs, k, segs) => {
      const p = new THREE.Path();
      p.moveTo(x - w / 2, y0 + 0.001);
      for (const [u, v] of archPts(w, hs, k, segs)) p.lineTo(x + u, y0 + v);
      p.lineTo(x + w / 2, y0 + 0.001);
      p.closePath();
      s.holes.push(p);
    };
    const sg = B.lod ? 2 : 5;
    hole(0, 0, 4.0, 6.4, 0.72, sg);
    hole(0, 12.1, 1.05, 2.4, 0.75, B.lod ? 2 : 3);
    B.at(side > 0 ? a : -a - t, 0, 0, Math.PI / 2, () =>
      B.extrude(ST, s, t, { col: sv(), drop: tr => tr.every(q => Math.abs(Math.abs(q[0]) - b) < 1e-4) || tr.every(q => Math.abs(q[1]) < 1e-4) })
    );
    // the clerestory glass: dark, set in the middle of the wall
    B.at(side * (a + t / 2), 0, 0, (side * Math.PI) / 2, () => B.archFill(ST, 0, 12.1, 0, 1.05, 2.4, 0.75, DARK, { keep: 2 }));
    // arch ring on the nave face, responds (half piers at the bay ends) with capitals
    B.at(side * a, 0, 0, (-side * Math.PI) / 2, () => {
      B.archRing(DRESS, 4.0, 6.4, 0.72, 0.42, 0.12, { segs: sg, joints: 11, down: 6.4 });
      for (const e of [1, -1]) {
        B.box(DRESS, e * (b - 0.3), 0, 0.22, 0.6, ys - 0.45, 0.44, { skip: ['-y', '-z', e > 0 ? '+x' : '-x'] });
        B.box(DRESS, e * (b - 0.35), ys - 0.45, 0.3, 0.7, 0.45, 0.6, { skip: ['-z', e > 0 ? '+x' : '-x'] });
      }
    });
    // outside: buttresses (half at each bay end), a string course, the window's ring
    B.at(side * (a + t), 0, 0, (side * Math.PI) / 2, () => {
      for (const e of [1, -1]) {
        B.box(ST, e * (b - 0.4), 0, 0.6, 0.8, 9, 1.2, { skip: ['-y', '-z', e > 0 ? '+x' : '-x'], col: sv() });
        B.box(ST, e * (b - 0.3), 9, 0.4, 0.6, 6, 0.8, { skip: ['-y', '-z', e > 0 ? '+x' : '-x'], col: sv() });
      }
      B.box(DRESS, 0, 11.7, 0.08, 2 * b - 1.6, 0.18, 0.16, { skip: ['-z'] });
      B.archRing(DRESS, 1.05, 12.1 + 2.4, 0.75, 0.2, 0.08, { segs: 3, joints: 7, down: 2.4 });
    });
  }
  // the flat terrace roof with a low parapet
  B.poly('coast_plaster', [[-a - t, top, b], [a + t, top, b], [a + t, top, -b], [-a - t, top, -b]], { col: C('#e8e1d4'), away: [0, 0, 0] });
  for (const side of [1, -1]) {
    B.box(ST, side * (a + t - 0.2), top, 0, 0.4, 0.8, 2 * b, { skip: ['-y', '+z', '-z'], col: sv() });
    B.box(DRESS, side * (a + t + 0.05), top - 0.2, 0, 0.2, 0.2, 2 * b, { skip: ['+z', '-z'] });
  }
}

// ---------- the Hospitaller hall bay (Acre, refs 35-37): 7.2 m square, round piers, rib vault ----------
export function hallBay(B) {
  reseed(42);
  const a = 3.6,
    b = 3.6,
    ys = 4.4,
    H = 8.6;
  const n = B.lod ? 4 : 10;
  vault(B, ST, a, b, ys, H, { col: C('#e4dccd'), ns: 5, nt: 6 });
  if (!B.lod) {
    for (const sz of [1, -1]) rib(B, DRESS, crease(a, b, ys, H, n, 1, sz), 0.42, 0.32);
    for (const z of [b, -b]) rib(B, DRESS, arcAlongX(a, z, ys, H, n), 0.7, 0.45);
    for (const x of [a, -a]) rib(B, DRESS, arcAlongX(b, 0, ys, H, n).map(([u, y]) => [x, y, u]), 0.7, 0.45);
  }
  // four piers (round, heavy) with square bases and capitals
  const seg = B.lod ? 6 : 12;
  for (const [x, z] of [[a, b], [-a, b], [a, -b], [-a, -b]]) {
    B.box(DRESS, x, 0, z, 2.1, 0.5, 2.1, { c: B.lod ? 0 : 0.04, skip: ['-y'] });
    B.cyl(ST, x, z, 0.82, 0.8, 0.5, ys - 0.55, seg, { smooth: true, col: sv() });
    B.box(DRESS, x, ys - 0.55, z, 2.0, 0.55, 2.0, { c: B.lod ? 0 : 0.04 });
  }
  // the vault's mass: spandrel walls on the four sides between the arches and the roof
  for (const [ry] of [[0], [Math.PI / 2], [Math.PI], [-Math.PI / 2]])
    B.at(0, 0, 0, ry, () => {
      const sp = new THREE.Shape();
      const pts = arcAlongX(a, 0, ys, H, B.lod ? 4 : 10);
      sp.moveTo(-a - 1.0, ys - 0.55);
      for (const [x, y] of pts) sp.lineTo(x, y);
      sp.lineTo(a + 1.0, ys - 0.55);
      sp.lineTo(a + 1.0, H + 0.9);
      sp.lineTo(-a - 1.0, H + 0.9);
      sp.closePath();
      B.at(0, 0, b - 0.35, 0, () => B.extrude(ST, sp, 1.0, { col: sv(), drop: tr => tr.every(q => Math.abs(q[2]) < 1e-4) }));
    });
  // a flagstone floor tile under the bay (shows the plan) and the vault's outer shell as a flat roof
  B.poly('frankish_dressed', [[-a, 0.02, b], [a, 0.02, b], [a, 0.02, -b], [-a, 0.02, -b]], { col: C('#cfc4b2'), away: [0, -5, 0] });
  B.poly('coast_plaster', [[-a - 0.65, H + 0.9, b + 0.65], [a + 0.65, H + 0.9, b + 0.65], [a + 0.65, H + 0.9, -b - 0.65], [-a - 0.65, H + 0.9, -b - 0.65]], { col: C('#e8e1d4'), away: [0, 0, 0] });
}

// ---------- the west front of a cathedral (Our Lady of Tortosa, refs 32-34), at about 1.6x ----------
export function westFront(B) {
  reseed(43);
  const W = 24,
    Hf = 26,
    T = 2.6,
    tw = 5.4,
    tH = 31;
  const sg = B.lod > 1 ? 1 : B.lod ? 3 : 7;
  // the façade wall with its openings (portal, window group, side doors, side lancets)
  const s = new THREE.Shape();
  s.moveTo(-W / 2, 0);
  s.lineTo(W / 2, 0);
  s.lineTo(W / 2, Hf);
  s.lineTo(-W / 2, Hf);
  s.closePath();
  const holes = [];
  const hole = (x, y0, w, hs, k) => {
    holes.push({ x, y0, w, hs, k });
    const p = new THREE.Path();
    p.moveTo(x - w / 2, y0 + 0.001);
    for (const [u, v] of archPts(w, hs, k, sg)) p.lineTo(x + u, y0 + v);
    p.lineTo(x + w / 2, y0 + 0.001);
    p.closePath();
    s.holes.push(p);
  };
  const PW = 5.6,
    PH = 6.2; // portal (outer order)
  hole(0, 0, PW, PH, 0.72);
  hole(-1.0, 12.6, 1.35, 3.6, 0.75);
  hole(1.0, 12.6, 1.35, 3.6, 0.75);
  hole(0, 20.0, 1.0, 2.2, 0.75);
  for (const sx of [-1, 1]) {
    hole(sx * 8.2, 0, 2.2, 3.4, 0.72);
    hole(sx * 8.2, 12.0, 0.95, 3.0, 0.75);
  }
  B.at(0, 0, -T, 0, () => B.extrude(ST, s, T, { col: sv(), drop: tr => tr.every(q => Math.abs(q[1]) < 1e-4) }));
  // returns of the nave and aisles behind the front, so it reads as a building
  for (const sx of [-1, 1]) B.box(ST, sx * (W / 2 - 0.6), 0, -T - 4, 1.2, Hf - 2, 8, { skip: ['-y', '+z'], col: sv() });
  B.poly('coast_plaster', [[-W / 2, Hf - 2, -T], [W / 2, Hf - 2, -T], [W / 2, Hf - 2, -T - 8], [-W / 2, Hf - 2, -T - 8]], { col: C('#e8e1d4'), away: [0, 0, -T - 4] });
  // the portal: four receding orders with colonnettes, a lintel and a plain tympanum, a studded door
  const orders = B.lod > 1 ? 1 : 4;
  for (let i = 0; i < orders; i++) {
    const w = PW - 0.7 * (i + 1),
      z = -0.55 * (i + 1);
    B.at(0, 0, z, 0, () => B.archRing(DRESS, w, PH, 0.72, 0.35, 0.55, { segs: sg, joints: B.lod ? false : 13, down: PH, keep: 1 }));
    if (!B.lod)
      for (const sx of [-1, 1]) {
        B.cyl(DRESS, sx * (w / 2 + 0.17), z + 0.3, 0.13, 0.13, 0.5, PH - 0.4, 8, { smooth: true });
        B.box(DRESS, sx * (w / 2 + 0.17), PH - 0.4, z + 0.3, 0.4, 0.4, 0.4, { c: 0.03 });
        B.box(DRESS, sx * (w / 2 + 0.17), 0, z + 0.3, 0.4, 0.5, 0.4, { c: 0.03 });
      }
  }
  const dw = PW - 0.7 * orders,
    dz = -0.55 * orders;
  B.box(DRESS, 0, 4.2, dz - 0.1, dw + 0.2, 0.55, 0.5, { c: B.lod ? 0 : 0.03, skip: ['-z'] });
  B.archFill(DRESS, 0, 4.75, dz - 0.3, dw, PH - 4.75, 0.72, C('#e9e0d0'), { keep: 2, segs: sg });
  B.poly(WOOD, [[-dw / 2 + 0.1, 0, dz - 0.3], [dw / 2 - 0.1, 0, dz - 0.3], [dw / 2 - 0.1, 4.2, dz - 0.3], [-dw / 2 + 0.1, 4.2, dz - 0.3]], { col: C('#c8b49c'), away: [0, 2, dz - 2] });
  if (!B.lod) for (const y of [0.9, 2.1, 3.3]) B.decal(WOOD, 0, y, dz - 0.3, dw - 0.3, 0.08, C('#3a3836'));
  // the window group: two lancets with a colonnette, an enclosing arch, a roundel, and a high lancet
  const back = -T + 0.5;
  for (const x of [-1.0, 1.0]) B.archFill(ST, x, 12.6, back, 1.35, 3.6, 0.75, DARK, { keep: 2, segs: sg });
  B.archFill(ST, 0, 20.0, back, 1.0, 2.2, 0.75, DARK, { keep: 2, segs: sg });
  if (B.lod < 2) {
    B.archRing(DRESS, 4.0, 12.6 + 3.6, 0.72, 0.4, 0.14, { segs: sg, joints: 13, down: 3.7 });
    for (const x of [-1.0, 1.0]) B.at(x, 0, 0, 0, () => B.archRing(DRESS, 1.35, 12.6 + 3.6, 0.75, 0.18, 0.1, { segs: sg, joints: 7, down: 3.6 }));
    B.box(DRESS, 0, 12.5, -0.2, 0.3, 4.4, 0.3, { skip: ['-z'] });
    B.at(0, 0, 0, 0, () => B.archRing(DRESS, 1.0, 20.0 + 2.2, 0.75, 0.18, 0.1, { segs: sg, joints: 7, down: 2.2 }));
    // the roundel between the lancet heads
    const rs = B.lod ? 8 : 16;
    B.at(0, 17.95, 0.02, 0, () => {
      B.geom(DRESS, new THREE.RingGeometry(0.42, 0.62, rs).translate(0, 0, 0.06), {});
      B.geom(ST, new THREE.CircleGeometry(0.42, rs), { col: DARK });
    });
  }
  // side portals (two orders) and side lancets
  for (const sx of [-1, 1]) {
    B.at(sx * 8.2, 0, 0, 0, () => B.archRing(DRESS, 2.2, 3.4, 0.72, 0.3, 0.12, { segs: sg, joints: 9, down: 3.4, keep: 1 }));
    B.at(sx * 8.2, 0, -0.6, 0, () => B.archRing(DRESS, 1.6, 3.4, 0.72, 0.3, 0.6, { segs: sg, joints: false, down: 3.4, keep: 1 }));
    B.archFill(WOOD, sx * 8.2, 0, -1.2, 1.6, 3.4, 0.72, C('#c8b49c'), { keep: 2, segs: sg });
    B.archFill(ST, sx * 8.2, 12.0, back, 0.95, 3.0, 0.75, DARK, { keep: 2, segs: sg });
    B.at(sx * 8.2, 0, 0, 0, () => B.archRing(DRESS, 0.95, 15.0, 0.75, 0.18, 0.1, { segs: sg, joints: 7, down: 3.0 }));
  }
  // pilaster buttresses between the bays, string courses, a crenellated parapet (Tortosa was a fortified church)
  for (const sx of [-1, 1]) {
    B.box(ST, sx * 5.2, 0, 0.6, 1.6, Hf - 1.5, 1.2, { c: B.lod ? 0 : 0.04, skip: ['-y', '-z'], col: sv() });
    B.box(ST, sx * 5.2, Hf - 1.5, 0.3, 1.6, 1.5, 0.6, { c: B.lod ? 0 : 0.04, skip: ['-y', '-z'], col: sv() });
  }
  for (const y of [9.6, 17.8]) B.box(DRESS, 0, y, 0.12, W, 0.26, 0.24, { c: B.lod ? 0 : 0.03, skip: ['-z', '+x', '-x'] });
  B.box(DRESS, 0, Hf, -T / 2, W + 0.3, 0.3, T + 0.3, { c: B.lod ? 0 : 0.03 });
  const nm = B.lod > 1 ? 6 : 11;
  for (let i = 0; i < nm; i++) {
    const x = -W / 2 + ((i + 0.5) * W) / nm;
    B.box(ST, x, Hf + 0.3, -0.35, (W / nm) * 0.58, 1.6, 0.7, { c: B.lod ? 0 : 0.04, skip: ['-y'], col: sv() });
  }
  // corner towers, a little taller than the front, with merlons and slits
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 + tw / 2 - 0.2);
    B.box(ST, x, 0, -1.0, tw, tH, 6.0, { c: B.lod ? 0 : 0.05, skip: ['-y'], col: sv() });
    B.box(ST, x, 0, -1.0, tw + 1.2, 2.2, 7.2, { c: B.lod ? 0 : 0.04, skip: ['-y'], col: C('#e2dccf') });
    for (const y of [9.6, 17.8]) B.box(DRESS, x, y, -1.0, tw + 0.24, 0.26, 6.24, { c: 0, skip: ['-y'] });
    B.box(DRESS, x, tH, -1.0, tw + 0.4, 0.3, 6.4, { c: B.lod ? 0 : 0.03 });
    for (const [mx, mz] of [[-1, 1], [1, 1], [0, 1], [-1, -1], [1, -1], [0, -1], [-1, 0], [1, 0]]) {
      if (B.lod > 1 && mx === 0) continue;
      B.box(ST, x + mx * (tw / 2 - 0.3), tH + 0.3, -1.0 + mz * 2.7, mx ? 0.6 : 1.4, 1.6, mz ? 0.6 : 1.4, { c: B.lod ? 0 : 0.03, skip: ['-y'], col: sv() });
    }
    for (const y of [6, 14, 22]) B.decal(ST, x, y, 2.0, 0.16, 2.0, DARK);
    B.at(x + sx * tw / 2, 0, -1.0, (sx * Math.PI) / 2, () => {
      for (const y of [10, 20]) B.decal(ST, 0, y, 0, 0.16, 2.0, DARK);
    });
  }
  // a carved cross block over the portal (ref 34)
  if (!B.lod) {
    B.box(DRESS, 0, 10.4, 0.05, 0.9, 0.9, 0.2, { c: 0.02, skip: ['-z'] });
    B.box(DRESS, 0, 10.55, 0.2, 0.18, 0.6, 0.08, { skip: ['-z'] });
    B.box(DRESS, 0, 10.75, 0.2, 0.55, 0.16, 0.08, { skip: ['-z'] });
  }
}
