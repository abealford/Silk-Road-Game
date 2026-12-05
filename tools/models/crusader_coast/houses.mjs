// Crusader coast kit: coastal houses and the khan courtyard bay (refs 49-56, 52). CC0, by Claude.
// Front faces +Z, origin at the base centre, metres. Ground floor 3.6 m, upper storeys 3.1 m (art bible).
import { THREE, C, R, reseed, archPts } from './lib.mjs';

const DRESS = 'frankish_dressed',
  WOOD = 'coast_wood';
const DARK = [0.075, 0.055, 0.045];
const IRON = C('#3a3836');

// A façade panel with real recessed openings: the panel spans x in [-w/2, w/2], y in [0, h], z in [-re, 0] (front at
// z = 0). Openings: { x, y, w, hs, k, kind: 'door' | 'win' | 'twin' | 'shop' | 'arch', ring, sill, grille, shutters, key }
export function facade(B, mat, w, h, re, ops, o = {}) {
  const flatWins = B.lod > 0 ? ops.filter(op => op.kind === 'win' || op.kind === 'twin') : [];
  ops = ops.filter(op => !flatWins.includes(op));
  for (const op of flatWins) B.archFill(mat, op.x, op.y, 0, op.w, op.hs, op.k ?? 0.72, DARK, { keep: 1 });
  const segs = B.lod ? 2 : 4;
  const s = new THREE.Shape();
  s.moveTo(-w / 2, o.y0 ?? 0);
  s.lineTo(w / 2, o.y0 ?? 0);
  s.lineTo(w / 2, h);
  s.lineTo(-w / 2, h);
  s.closePath();
  const holes = [];
  for (const op of ops) {
    if (op.kind === 'twin') {
      const ww = (op.w - 0.14) / 2;
      holes.push({ ...op, x: op.x - ww / 2 - 0.07, w: ww, sub: true }, { ...op, x: op.x + ww / 2 + 0.07, w: ww, sub: true });
    } else holes.push(op);
  }
  for (const op of holes) {
    const p = new THREE.Path();
    const y0 = Math.max(op.y, (o.y0 ?? 0) + 0.002);
    p.moveTo(op.x - op.w / 2, y0);
    const pts = op.flat ? [[-op.w / 2, op.hs], [op.w / 2, op.hs]] : archPts(op.w, op.hs, op.k ?? 0.72, segs);
    for (const [u, v] of pts) p.lineTo(op.x + u, op.y + v);
    p.lineTo(op.x + op.w / 2, y0);
    p.closePath();
    s.holes.push(p);
  }
  const y0f = o.y0 ?? 0;
  B.at(0, 0, -re, 0, () => B.extrude(mat, s, re, { col: o.col, drop: t => t.every(q => Math.abs(q[2]) < 1e-4) || t.every(q => Math.abs(q[1] - y0f) < 1e-4) }));
  // the back of each opening: a door or a dark room
  for (const op of holes) {
    const z = -re;
    const isDoor = op.kind === 'door';
    if (op.flat) {
      B.poly(isDoor ? WOOD : mat, [[op.x - op.w / 2, op.y, z + 0.012], [op.x + op.w / 2, op.y, z + 0.012], [op.x + op.w / 2, op.y + op.hs, z + 0.012], [op.x - op.w / 2, op.y + op.hs, z + 0.012]], { col: isDoor ? C('#c9b6a0') : DARK });
    } else B.archFill(isDoor ? WOOD : mat, op.x, op.y, z, op.w, op.hs, op.k ?? 0.72, isDoor ? C('#c9b6a0') : DARK, { keep: 1 });
    if (isDoor && !B.lod) {
      for (const yy of [op.hs * 0.22, op.hs * 0.72]) B.decal(WOOD, op.x, op.y + yy, z + 0.012, op.w * 0.94, 0.07, IRON);
      B.decal(WOOD, op.x + op.w * 0.32, op.y + op.hs * 0.48, z + 0.012, 0.06, 0.06, C('#7a6a50'));
    }
    if (op.grille && !B.lod) {
      for (let i = 1; i < 4; i++) B.box(WOOD, op.x - op.w / 2 + (i * op.w) / 4, op.y, z + re * 0.45, 0.025, op.hs, 0.025, { skip: ['-y', '+y'], col: IRON });
      B.box(WOOD, op.x, op.y + op.hs * 0.6, z + re * 0.45, op.w, 0.025, 0.025, { skip: ['+x', '-x'], col: IRON });
    }
  }
  // surrounds (5-8 cm proud), sills, keystones, colonnettes, shutters
  for (const op of ops) {
    const t = op.kind === 'door' || op.kind === 'shop' || op.kind === 'arch' ? 0.2 : 0.12;
    if (op.ring !== false && !op.flat) B.at(op.x, 0, 0, 0, () => B.archRing(DRESS, op.w, op.y + op.hs, op.k ?? 0.72, t, 0.06, { segs: op.kind === 'win' || op.kind === 'twin' ? 3 : segs + 1, joints: op.kind === 'win' || op.kind === 'twin' ? false : 9, down: op.hs * (op.kind === 'win' || op.kind === 'twin' ? 0.25 : 1) }));
    if (op.key && !B.lod) B.box(DRESS, op.x, op.y + op.hs + archRiseOf(op) - 0.05, 0.05, t * 1.1, t * 1.5, 0.12, { c: 0.02, skip: ['-z'] });
    if (op.sill) B.box(DRESS, op.x, op.y - 0.1, 0.06, op.w + 0.3, 0.1, 0.18, { c: B.lod ? 0 : 0.015, skip: ['-z'] });
    if (op.kind === 'twin') B.box(DRESS, op.x, op.y, -re * 0.4, 0.12, op.hs + 0.1, 0.12, { skip: ['-y'] });
    if (op.shutters && !B.lod)
      for (const sd of [-1, 1])
        B.at(op.x + sd * (op.w / 2 + 0.02), op.y, 0.03, sd * R(0.9, 1.3), () => B.box(WOOD, (-sd * op.w) / 4, 0, 0, op.w / 2, op.hs + archRiseOf(op) * 0.5, 0.05, { col: C(o.shutterCol || '#a7c0c8') }));
  }
}
function archRiseOf(op) {
  if (op.flat) return 0;
  const p = archPts(op.w, 0, op.k ?? 0.72, 2);
  return p[2][1];
}
// two-step cornice and a roof parapet on a w x d roof at height h (front at z = d/2)
function roofTop(B, mat, w, d, h, o = {}) {
  B.box(DRESS, 0, h, 0, w + 0.1, 0.12, d + 0.1, { c: 0, skip: ['-y'] });
  B.box(DRESS, 0, h + 0.12, 0, w + 0.24, 0.14, d + 0.24, { c: B.lod ? 0 : 0.02 });
  const pH = o.pH ?? 0.8,
    y = h + 0.26;
  // the roof itself: lime plaster
  B.poly(o.roofMat || 'coast_plaster', [[-w / 2, y + 0.01, d / 2], [w / 2, y + 0.01, d / 2], [w / 2, y + 0.01, -d / 2], [-w / 2, y + 0.01, -d / 2]], { col: C('#e9e2d2') });
  for (const [x, z, ww, dd] of [
    [0, d / 2 - 0.13, w, 0.26],
    [0, -d / 2 + 0.13, w, 0.26],
    [w / 2 - 0.13, 0, 0.26, d - 0.52],
    [-w / 2 + 0.13, 0, 0.26, d - 0.52],
  ])
    B.box(mat, x, y, z, ww, pH, dd, { skip: ['-y'], col: o.col });
  B.box(DRESS, 0, y + pH, d / 2 - 0.13, w + 0.06, 0.08, 0.32, { skip: ['-y'] });
  // water spouts through the parapet
  if (!B.lod)
    for (const x of o.spouts || [-w / 3, w / 4]) {
      B.box(DRESS, x, y + 0.05, d / 2 + 0.22, 0.16, 0.14, 0.5, { skip: ['-z'] });
    }
}
// an external stone stair along a side: steps from the ground up to height H, running along -Z, against x = xw
function stair(B, mat, xw, z0, H, width, side) {
  const n = Math.round(H / 0.2),
    rise = H / n,
    run = 0.3;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  if (B.lod) s.lineTo(n * run, H);
  else
    for (let i = 0; i < n; i++) {
      s.lineTo(i * run, (i + 1) * rise);
      s.lineTo((i + 1) * run, (i + 1) * rise);
    }
  s.lineTo(n * run + 0.6, H);
  s.lineTo(n * run + 0.6, 0);
  s.closePath();
  // the profile runs along -Z against the wall (local x -> world -z), extruded `width` outward (+x) from x = xw
  const zin = side > 0 ? 0 : width;
  B.at(xw + (side < 0 ? -width : 0), 0, z0, Math.PI / 2, () => B.extrude(mat, s, width, { segs: 1, col: C('#ece6dc'), drop: t => t.every(q => Math.abs(q[2] - zin) < 1e-4) || t.every(q => Math.abs(q[1]) < 1e-4) }));
  return z0 - n * run - 0.3; // the landing's middle (world z)
}
// a door on a side wall at world z (side +1: the +X wall at x = xw, -1: the -X wall)
function sideDoor(B, xw, side, zd, y, w, hs, ring = true) {
  B.at(xw, 0, 0, (side * Math.PI) / 2, () => {
    const u = side > 0 ? -zd : zd;
    B.archFill(WOOD, u, y, 0, w, hs, 0.7, C('#c9b6a0'), { keep: 1 });
    if (ring) B.at(u, 0, 0, 0, () => B.archRing(DRESS, w, y + hs, 0.7, 0.14, 0.05, { down: hs }));
    else B.box(DRESS, u, y - 0.12, 0.04, w + 0.3, 0.12, 0.1, { skip: ['-z'] });
  });
}

// ---------- the three houses ----------
function body(B, mat, w, h, d, re, col) {
  B.box(mat, 0, 0, -re / 2, w, h, d - re, { skip: ['-y', '+z'], col });
}
function plinth(B, w, d, mat = DRESS) {
  B.box(mat, 0, 0, d / 2 + 0.03, w + 0.06, 0.5, 0.12, { skip: ['-y', '-z'], col: C('#b8ad9c') });
}
function beams(B, w, y, z, n) {
  if (B.lod) return;
  for (let i = 0; i < n; i++) B.box(WOOD, -w / 2 + ((i + 0.5) * w) / n, y, z + 0.12, 0.16, 0.16, 0.26, { skip: ['-z'], col: C('#b8a48c') });
}
function quoins(B, w, d, h, sides = [1, -1]) {
  if (B.lod) return;
  for (const s of sides)
    for (let y = 0.5, i = 0; y < h - 0.6; y += 0.5, i++) {
      const L = i % 2 ? 0.6 : 0.36;
      // front face and side face of each corner stone, 1.5 cm proud of the plaster
      const x0 = s * (w / 2 + 0.002);
      B.poly(DRESS, [[x0, y, d / 2 + 0.015], [x0 - s * L, y, d / 2 + 0.015], [x0 - s * L, y + 0.47, d / 2 + 0.015], [x0, y + 0.47, d / 2 + 0.015]], { away: [0, y, 0] });
      if (B.quoinSides) {
        const L2 = i % 2 ? 0.36 : 0.6;
        B.poly(DRESS, [[s * (w / 2 + 0.015), y, d / 2], [s * (w / 2 + 0.015), y, d / 2 - L2], [s * (w / 2 + 0.015), y + 0.47, d / 2 - L2], [s * (w / 2 + 0.015), y + 0.47, d / 2]], { away: [0, y, 0] });
      }
    }
}

// small house: 5.4 x 6.5 m, two storeys (7.1 m), plastered, a stair up the side to the first-floor door
export function houseSmall(B) {
  reseed(31);
  const w = 5.4,
    d = 6.5,
    h = 7.1,
    re = 0.35,
    pl = 'coast_plaster',
    col = C('#f6eada');
  body(B, pl, w, h, d, re, col);
  B.at(0, 0, d / 2, 0, () =>
    facade(B, pl, w, h, re, [
      { kind: 'door', x: -0.9, y: 0, w: 1.1, hs: 2.0, k: 0.7, key: true },
      { kind: 'win', x: 1.4, y: 1.25, w: 0.6, hs: 0.8, sill: true, grille: true },
      { kind: 'win', x: -0.9, y: 4.5, w: 0.7, hs: 1.05, sill: true, shutters: true },
      { kind: 'win', x: 1.4, y: 4.5, w: 0.7, hs: 1.05, sill: true },
    ], { col })
  );
  plinth(B, w, d);
  B.quoinSides = true;
  quoins(B, w, d, h, [-1]);
  B.quoinSides = false;
  B.box(DRESS, 0, 3.55, d / 2 + 0.05, w + 0.04, 0.12, 0.12, { skip: ['-z'] });
  beams(B, w, h - 0.5, d / 2, 5);
  roofTop(B, pl, w, d, h, { col, spouts: [-1.6, 1.8] });
  // side stair to a first-floor door on the +X side
  const zl = stair(B, DRESS, w / 2, d / 2 - 0.4, 3.6, 0.95, 1);
  sideDoor(B, w / 2, 1, zl + 0.1, 3.6, 0.95, 1.95);
  // a vine on the front
  if (!B.lod) B.box(WOOD, -2.2, 0, d / 2 + 0.08, 0.06, 3.4, 0.06, { skip: ['-y'], col: C('#8a7050') });
}

// medium house: 7.2 x 8 m, three storeys (10.2 m), coursed limestone, a shop arch, twin window, a projecting
// wooden screen and a rooftop room set back
export function houseMedium(B) {
  reseed(32);
  const w = 7.2,
    d = 8,
    h = 10.2,
    re = 0.38,
    st = 'frankish_limestone',
    col = C('#f4f4f4');
  body(B, st, w, h, d, re, col);
  B.at(0, 0, d / 2, 0, () =>
    facade(B, st, w, h, re, [
      { kind: 'shop', x: -1.3, y: 0, w: 3.0, hs: 1.9, k: 0.72, key: true },
      { kind: 'door', x: 2.2, y: 0, w: 1.15, hs: 2.05, k: 0.7 },
      { kind: 'twin', x: -1.6, y: 4.6, w: 1.3, hs: 1.0, sill: true },
      { kind: 'win', x: 2.1, y: 4.6, w: 0.72, hs: 1.05, sill: true, shutters: true },
      { kind: 'win', x: 1.9, y: 7.7, w: 0.72, hs: 1.05, sill: true },
    ], { col })
  );
  // the shop arch: a counter and the dark room behind
  B.box(DRESS, -1.3, 0, d / 2 - re + 0.3, 2.9, 0.75, 0.55, { c: B.lod ? 0 : 0.02 });
  plinth(B, w, d, st);
  for (const y of [3.55, 6.75]) B.box(DRESS, 0, y, d / 2 + 0.05, w + 0.04, 0.12, 0.12, { skip: ['-z'] });
  // a mashrabiya-like wooden screen on the second floor, on two brackets
  B.at(-1.6, 7.3, d / 2, 0, () => {
    B.box(WOOD, 0, 0, 0.36, 1.7, 0.14, 0.75, { c: B.lod ? 0 : 0.02 });
    B.box(WOOD, 0, 1.9, 0.38, 1.85, 0.12, 0.85, { c: B.lod ? 0 : 0.02 });
    B.box(WOOD, 0, 0.14, 0.7, 1.6, 1.76, 0.06, { skip: ['-y', '+y'], col: C('#a08a72') });
    for (const s of [-1, 1]) B.box(WOOD, s * 0.8, 0.14, 0.36, 0.06, 1.76, 0.7, { skip: ['-y', '+y'], col: C('#a08a72') });
    if (!B.lod) {
      for (let i = 1; i < 8; i++) B.decal(WOOD, -0.8 + i * 0.2, 0.2, 0.73, 0.03, 1.62, C('#3c2a1c'));
      for (let j = 1; j < 9; j++) B.decal(WOOD, 0, 0.14 + j * 0.19, 0.735, 1.56, 0.03, C('#3c2a1c'));
      for (const s of [-1, 1]) B.at(s * 0.55, -0.75, 0.05, 0, () => B.box(WOOD, 0, 0, 0.25, 0.1, 0.75, 0.1, { col: C('#8a7258') }), { rx: 0.6 });
    }
  });
  roofTop(B, st, w, d, h, { col, spouts: [-2.6, 0.6], roofMat: st });
  // rooftop room set back, with its own door and cornice
  const w2 = 3.6,
    d2 = 3.4,
    h2 = 3.0,
    y2 = h + 0.26,
    z2 = -d / 2 + d2 / 2 + 0.3,
    x2 = 1.3;
  B.at(x2, y2, z2, 0, () => {
    B.box(st, 0, 0, 0, w2, h2, d2, { skip: ['-y'], col, c: B.lod ? 0 : 0.03 });
    B.box(DRESS, 0, h2, 0, w2 + 0.16, 0.14, d2 + 0.16, { skip: ['-y'] });
    B.archFill(WOOD, -0.6, 0, d2 / 2, 0.9, 1.85, 0.7, C('#c9b6a0'), { keep: 1 });
    B.archRing(DRESS, 0.9, 1.85, 0.7, 0.14, 0.06, { down: 1.85 });
    B.archFill(st, 0.9, 1.0, d2 / 2, 0.5, 0.65, 0.7, DARK, { keep: 1 });
  });
  // a pergola of poles beside it
  if (!B.lod) {
    for (const [x, z] of [[-3.0, 0.3], [-0.6, 0.3], [-3.0, 2.8], [-0.6, 2.8]]) B.box(WOOD, x, y2, z, 0.09, 2.2, 0.09, { skip: ['-y'], col: C('#9a8268') });
    for (const z of [0.3, 1.15, 2.0, 2.8]) B.box(WOOD, -1.8, y2 + 2.2, z, 2.7, 0.08, 0.08, { col: C('#9a8268') });
  }
}

// large house: 9.6 x 9 m, three storeys (10.6 m), plaster with stone quoins, a portal with a bench, a row of
// windows, a rooftop loggia with two arches and a small dome, a stone stair up the side
export function houseLarge(B) {
  reseed(33);
  const w = 9.6,
    d = 9,
    h = 8.0,
    re = 0.38,
    pl = 'coast_plaster',
    col = C('#faf0ec');
  body(B, pl, w, h, d, re, col);
  B.at(0, 0, d / 2, 0, () =>
    facade(B, pl, w, h, re, [
      { kind: 'door', x: 0, y: 0, w: 1.5, hs: 2.4, k: 0.72, key: true },
      { kind: 'win', x: -3.0, y: 1.3, w: 0.65, hs: 0.85, sill: true, grille: true, ring: false },
      { kind: 'win', x: 3.0, y: 1.3, w: 0.65, hs: 0.85, sill: true, grille: true, ring: false },
      { kind: 'twin', x: 0, y: 5.0, w: 1.5, hs: 1.15, sill: true },
      { kind: 'win', x: -3.0, y: 5.0, w: 0.8, hs: 1.2, sill: true },
      { kind: 'win', x: 3.0, y: 5.0, w: 0.8, hs: 1.2, sill: true, shutters: true },
    ], { col, shutterCol: '#6f8f6a' })
  );
  plinth(B, w, d);
  quoins(B, w, d, h);
  // benches (mastabas) either side of the portal and a step
  if (!B.lod) for (const s of [-1, 1]) B.box(DRESS, s * 1.55, 0, d / 2 + 0.24, 1.1, 0.46, 0.48, { skip: ['-y', '-z'] });
  B.box(DRESS, 0, 0, d / 2 + 0.25, 1.9, 0.16, 0.5, { skip: ['-y', '-z'] });
  for (const y of [3.75]) B.box(DRESS, 0, y, d / 2 + 0.05, w + 0.04, 0.12, 0.12, { skip: ['-z'] });
  roofTop(B, pl, w, d, h, { col, spouts: [-3.8, 3.6] });
  // rooftop loggia: a room open at the front with two arches, and a small dome
  const y2 = h + 0.26,
    w2 = 4.8,
    d2 = 3.8,
    h2 = 3.2,
    z2 = -d / 2 + d2 / 2 + 0.4,
    x2 = -1.6;
  B.at(x2, y2, z2, 0, () => {
    B.box(pl, 0, 0, -0.2, w2, h2, d2 - 0.4, { skip: ['-y', '+z'], col });
    B.at(0, 0, d2 / 2, 0, () =>
      facade(B, pl, w2, h2, 0.4, [
        { kind: 'arch', x: -1.15, y: 0, w: 1.7, hs: 1.6, k: 0.7, ring: false },
        { kind: 'arch', x: 1.15, y: 0, w: 1.7, hs: 1.6, k: 0.7, ring: false },
      ], { col })
    );
    B.box(DRESS, 0, h2, 0, w2 + 0.18, 0.14, d2 + 0.18, { skip: ['-y'] });
    const seg = B.lod ? 6 : 10;
    const dome = new THREE.SphereGeometry(1.3, seg, B.lod ? 3 : 4, 0, Math.PI * 2, 0, Math.PI / 2);
    B.cyl(pl, 0.6, -0.2, 1.35, 1.35, h2 + 0.14, h2 + 0.6, seg, { col, smooth: true });
    B.at(0.6, h2 + 0.6, -0.2, 0, () => B.geom(pl, dome, { col, smooth: true }));
  });
  // side stair up to the first floor on -X
  const zl = stair(B, DRESS, -w / 2, d / 2 - 0.5, 3.8, 1.0, -1);
  sideDoor(B, -w / 2, -1, zl + 0.1, 3.8, 0.95, 1.95, false);
}

// khan courtyard bay (Khan al-Umdan, ref 52; a 13th-century funduq form): 4.6 m wide, two storeys. The arcade faces
// +Z (the courtyard). Bays repeat along X.
export function khanBay(B) {
  reseed(34);
  const w = 4.6,
    H1 = 5.2,
    H2 = 4.2,
    H = H1 + H2,
    st = 'frankish_limestone',
    col = C('#f4f4f4');
  const pd = 0.9; // pier depth (the arcade face)
  const gal = 2.6; // gallery depth behind the arcade
  // arcade wall with a big ground arch and a smaller gallery arch
  B.at(0, 0, 0, 0, () =>
    facade(B, st, w, H, pd, [
      { kind: 'arch', x: 0, y: 0, w: 3.4, hs: 2.9, k: 0.72, key: true },
      { kind: 'arch', x: 0, y: H1 + 0.1, w: 2.8, hs: 2.0, k: 0.72 },
    ], { col })
  );
  // the ground gallery: a pointed barrel vault running along X, a floor slab above, back walls with shop doors
  const segs = B.lod ? 3 : 8;
  const ap = archPts(gal + 0.0, 0, 0.72, segs).map(([u, v]) => [u, v]);
  const zc = -pd - gal / 2,
    ys = 3.0;
  for (let i = 0; i < ap.length - 1; i++) {
    const [u0, v0] = ap[i],
      [u1, v1] = ap[i + 1];
    B.poly(st, [[-w / 2, ys + v0, zc + u0], [w / 2, ys + v0, zc + u0], [w / 2, ys + v1, zc + u1], [-w / 2, ys + v1, zc + u1]], { col: C('#d6cfc4'), away: [0, 9, zc] });
  }
  B.box(st, 0, 0, zc - gal / 2 - 0.3, w, H1, 0.6, { skip: ['-y', '+x', '-x', '-z'], col });
  B.archFill(WOOD, 0, 0, zc - gal / 2, 1.3, 2.2, 0.72, C('#c9b6a0'), { keep: 1 });
  B.archRing(DRESS, 1.3, 2.2, 0.72, 0.18, 0.06, { down: 2.2 });
  B.archFill(st, 1.5, 1.4, zc - gal / 2, 0.5, 0.7, 0.72, DARK, { keep: 1 });
  // upper gallery: floor, a parapet in the arch, back wall with a door
  B.box(st, 0, H1, zc, w, 0.2, gal, { skip: ['+x', '-x'], col: C('#e0d8cc') });
  B.box(DRESS, 0, H1 + 0.1, -pd + 0.05, 2.8, 0.95, 0.3, { c: B.lod ? 0 : 0.02, skip: ['+x', '-x'] });
  B.box(st, 0, H1 + 0.2, zc - gal / 2 - 0.3, w, H2 - 0.2, 0.6, { skip: ['-y', '+x', '-x', '-z'], col });
  B.archFill(WOOD, -0.7, H1 + 0.2, zc - gal / 2, 1.0, 1.9, 0.72, C('#c9b6a0'), { keep: 1 });
  B.archRing(DRESS, 1.0, H1 + 0.2 + 1.9, 0.72, 0.14, 0.05, { down: 1.9 });
  B.archFill(st, 0.9, H1 + 1.4, zc - gal / 2, 0.5, 0.7, 0.72, DARK, { keep: 1 });
  // upper gallery ceiling (wooden beams) and roof
  B.poly(WOOD, [[-w / 2, H - 0.25, zc + gal / 2], [-w / 2, H - 0.25, zc - gal / 2], [w / 2, H - 0.25, zc - gal / 2], [w / 2, H - 0.25, zc + gal / 2]], { col: C('#b8a48c'), away: [0, H + 1, zc] });
  if (!B.lod) for (let i = 0; i < 5; i++) B.box(WOOD, -w / 2 + (i + 0.5) * (w / 5), H - 0.45, zc, 0.16, 0.2, gal, { skip: ['+y', '-z', '+z'], col: C('#a38c72') });
  B.box(st, 0, H - 0.25, zc - 0.3, w, 0.25, gal + 0.6 + pd, { skip: ['-x', '+x', '-y'], col });
  B.box(DRESS, 0, H, -pd / 2, w, 0.14, pd + 0.24, { skip: ['-x', '+x', '-y'] });
  B.box(st, 0, H + 0.14, -0.15, w, 0.75, 0.3, { skip: ['-x', '+x', '-y'], col });
  B.box(DRESS, 0, H1 - 0.05, 0.05, w, 0.14, 0.12, { skip: ['-x', '+x', '-z'] });
  // a hitching ring and a bench in the ground arcade
  if (!B.lod) B.box(DRESS, 1.4, 0, -pd - 0.5, 1.2, 0.45, 0.5, { c: 0.03 });
}
