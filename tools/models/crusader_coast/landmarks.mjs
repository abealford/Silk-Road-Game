// Crusader coast kit: landmarks. The Sidon sea castle on its arched causeway (refs 4, 7, 12-14) and Baybars' bridge
// at Lod with its lions (refs 42-46); a terrace wall (refs 62-64) and a harbour mole with a tower stump (refs 15, 17).
// CC0, by Claude. Origin at the base centre (the sea bed for the sea pieces: the water line is given in the kit list).
import { THREE, C, R, reseed, archPts } from './lib.mjs';
import { wallRun } from './walls.mjs';

const ST = 'frankish_limestone',
  DRESS = 'frankish_dressed',
  RUB = 'frankish_rubble',
  WOOD = 'coast_wood';
const DARK = [0.07, 0.05, 0.04];
const sv = () => C('#f2f2f2', 0.04);

// an elevation (x along the run, y up) with pointed arch holes, extruded across z from -w/2 to w/2
function arcade(B, mat, L, Hd, w, arches, o = {}) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(L, 0);
  if (o.top) for (const [x, y] of o.top) s.lineTo(x, y);
  else {
    s.lineTo(L, Hd);
    s.lineTo(0, Hd);
  }
  s.closePath();
  const sg = B.lod > 1 ? 2 : B.lod ? 3 : 6;
  for (const a of arches) {
    const p = new THREE.Path();
    p.moveTo(a.x - a.w / 2, 0.001);
    for (const [u, v] of archPts(a.w, a.hs, a.k ?? 0.72, sg)) p.lineTo(a.x + u, v);
    p.lineTo(a.x + a.w / 2, 0.001);
    p.closePath();
    s.holes.push(p);
  }
  B.at(0, 0, -w / 2, 0, () => B.extrude(mat, s, w, { col: o.col || sv(), drop: tr => tr.every(q => Math.abs(q[1]) < 1e-4) }));
  // arch rings of dressed stone on both faces
  if (B.lod < 2)
    for (const a of arches)
      for (const sz of [1, -1])
        B.at(a.x, 0, (sz * w) / 2, sz > 0 ? 0 : Math.PI, () => B.archRing(DRESS, a.w, a.hs, a.k ?? 0.72, o.ring ?? 0.45, 0.1, { segs: sg, joints: B.lod ? false : 11, down: 0.6, keep: 1 }));
}
// a pier's cutwater: a pointed prism in front of a face (outward +z), from y 0 to h
function cutwater(B, mat, x, z, wide, out, h, sz) {
  const a = [x - wide / 2, z],
    b = [x + wide / 2, z],
    c = [x, z + sz * out];
  const away = [x, h / 2, z - sz];
  B.poly(mat, [[a[0], 0, a[1]], [c[0], 0, c[1]], [c[0], h, c[1]], [a[0], h, a[1]]], { col: sv(), away });
  B.poly(mat, [[c[0], 0, c[1]], [b[0], 0, b[1]], [b[0], h, b[1]], [c[0], h, c[1]]], { col: sv(), away });
  B.poly(mat, [[a[0], h, a[1]], [c[0], h + out * 0.7, c[1]], [b[0], h, b[1]]], { col: sv(), away: [x, -5, z] });
}

// ---------- the Sidon sea castle (Templar in 1272), about 1.6x ----------
export function sidonCastle(B) {
  reseed(51);
  const G = 2.4; // top of the rock islet (the water line is at 1.6)
  // the rock islet: an irregular low mound
  const n = B.lod > 1 ? 10 : B.lod ? 16 : 26;
  const top = [],
    bot = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rx = 37,
      rz = 16;
    const k = 1 + 0.08 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 7) + R(-0.03, 0.03);
    top.push([-3 + Math.cos(a) * rx * k, Math.sin(a) * rz * k]);
    bot.push([-3 + Math.cos(a) * (rx + 4) * k, Math.sin(a) * (rz + 4) * k]);
  }
  const rock = C('#bdb3a0');
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const yt = G + R(-0.2, 0.25);
    B.poly(RUB, [[bot[i][0], 0, bot[i][1]], [bot[j][0], 0, bot[j][1]], [top[j][0], G, top[j][1]], [top[i][0], G, top[i][1]]], { col: rock, away: [-3, G, 0] });
  }
  const sh = new THREE.Shape();
  top.forEach(([x, z], i) => (i ? sh.lineTo(x, -z) : sh.moveTo(x, -z)));
  sh.closePath();
  B.at(0, G, 0, 0, () => B.geom(RUB, new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2), { col: C('#d2c8b4') }));
  // the west keep: 20 x 17 m, 22 m above the rock
  const kx = -20,
    kw = 20,
    kd = 17,
    kh = 22;
  B.at(kx, G, 0, 0, () => {
    B.box(ST, 0, 0, 0, kw, kh, kd, { c: B.lod ? 0 : 0.06, skip: ['-y'], col: sv() });
    if (B.lod < 2) {
      for (const [ry, L] of [[0, kw], [Math.PI, kw], [Math.PI / 2, kd], [-Math.PI / 2, kd]])
        B.at(0, 0, 0, ry, () => {
          const D = ry === 0 || ry === Math.PI ? kd : kw;
          // battered base
          B.poly(ST, [[-L / 2, 0, D / 2 + 1.3], [L / 2, 0, D / 2 + 1.3], [L / 2, 3.2, D / 2], [-L / 2, 3.2, D / 2]], { col: C('#e4ddd0'), away: [0, 1, 0] });
          B.box(DRESS, 0, kh - 2.2, D / 2 + 0.1, L + 0.2, 0.28, 0.28, { c: 0, skip: ['-z'] });
          // re-used Roman columns laid through the wall: their ends show in rows (the castle's signature)
          if (!B.lod)
            for (const y of [4.6, 8.8])
              for (let x = -L / 2 + 1.6; x < L / 2 - 1; x += R(1.3, 2.2))
                B.at(x, y, D / 2, 0, () => B.cyl(DRESS, 0, 0, 0.34, 0.34, -0.1, 0.22, 8, { top: true, smooth: true, col: C('#b9b4ac') }), { rx: Math.PI / 2 });
          // windows
          for (const x of ry === 0 ? [-4.5, 4.5] : [0]) {
            B.archFill(ST, x, 12.5, D / 2, 1.1, 1.8, 0.72, DARK, { keep: 1 });
            B.at(x, 0, D / 2, 0, () => B.archRing(DRESS, 1.1, 14.3, 0.72, 0.28, 0.1, { segs: 4, joints: 7, down: 1.8 }));
          }
          for (const x of [-L / 3, L / 3]) for (const y of [6.5, 17]) B.decal(ST, x, y, D / 2, 0.16, 1.8, DARK);
          B.box(ST, 0, kh, D / 2 - 0.35, L, 1.0, 0.7, { skip: ['-y', '+x', '-x'], col: sv() });
          const nm = Math.round(L / 2.0);
          for (let i = 0; i < nm; i++) B.box(ST, -L / 2 + (i + 0.5) * (L / nm), kh + 1.0, D / 2 - 0.35, (L / nm) * 0.6, 1.6, 0.7, { c: B.lod ? 0 : 0.04, skip: B.lod ? ['-y', '-z'] : ['-y'], col: sv() });
        });
      B.poly('coast_plaster', [[-kw / 2, kh + 0.01, kd / 2], [kw / 2, kh + 0.01, kd / 2], [kw / 2, kh + 0.01, -kd / 2], [-kw / 2, kh + 0.01, -kd / 2]], { col: C('#e0d8c8'), away: [0, 0, 0] });
    }
  });
  // the east ward: curtain walls 11 m, a hall inside, a gatehouse facing the causeway
  const x0 = -10,
    x1 = 17,
    zz = 9.5,
    wh = 11;
  B.at((x0 + x1) / 2, G, zz, 0, () => wallRun(B, ST, x1 - x0, { h: wh, t: 2.6 }));
  B.at((x0 + x1) / 2, G, -zz, Math.PI, () => wallRun(B, ST, x1 - x0, { h: wh, t: 2.6 }));
  // the hall inside the ward (vaulted halls under a terrace)
  B.at(1, G, 0, 0, () => {
    B.box(ST, 0, 0, 0, 16, 8.5, 12, { skip: ['-y'], col: sv(), c: B.lod ? 0 : 0.04 });
    if (B.lod < 2) for (const x of [-5.5, 0, 5.5]) for (const sz of [1, -1]) B.at(x, 0, sz * 6, sz > 0 ? 0 : Math.PI, () => B.archFill(ST, 0, 0, 0, 2.4, 2.8, 0.72, DARK, { keep: 1 }));
  });
  // the gatehouse on the east side: 10 x 12 m, 15 m, a pointed passage running east-west
  const gx = 19.5,
    gw = 5.6,
    gH = 15,
    gd = 12;
  const gs = new THREE.Shape();
  gs.moveTo(-gd / 2, 0);
  gs.lineTo(gd / 2, 0);
  gs.lineTo(gd / 2, gH);
  gs.lineTo(-gd / 2, gH);
  gs.closePath();
  const hp = new THREE.Path();
  const ap = archPts(3.6, 3.6, 0.72, B.lod > 1 ? 2 : 6);
  hp.moveTo(-1.8, 0.001);
  for (const [u, v] of ap) hp.lineTo(u, v);
  hp.lineTo(1.8, 0.001);
  hp.closePath();
  gs.holes.push(hp);
  B.at(gx - gw / 2, G, 0, Math.PI / 2, () => B.extrude(ST, gs, gw, { col: sv(), drop: tr => tr.every(q => Math.abs(q[1]) < 1e-4) }));
  // east and west curtain stubs closing the ward
  for (const sz of [1, -1]) B.box(ST, x1 + 0.5, G, sz * (gd / 2 + (zz + 1.3 - gd / 2) / 2), 2.6, wh, zz + 1.3 - gd / 2, { skip: ['-y'], col: sv() });
  if (B.lod < 2) {
    B.at(gx + gw / 2, G, 0, Math.PI / 2, () => {
      B.archRing(DRESS, 3.6, 3.6, 0.72, 0.5, 0.25, { segs: 6, joints: 11, down: 3.6 });
      B.box(DRESS, 0, gH - 1.8, 0.12, gd + 0.2, 0.26, 0.24, { skip: ['-z'] });
      for (const s of [-1, 1]) B.decal(ST, s * 3.2, 8.5, 0, 0.16, 1.8, DARK);
      const nm = 6;
      B.box(ST, 0, gH, -0.35, gd, 1.0, 0.7, { skip: ['-y'], col: sv() });
      for (let i = 0; i < nm; i++) B.box(ST, -gd / 2 + (i + 0.5) * (gd / nm), gH + 1.0, -0.35, (gd / nm) * 0.6, 1.6, 0.7, { c: B.lod ? 0 : 0.04, skip: ['-y'], col: sv() });
    });
    B.at(gx - gw / 2, G, 0, -Math.PI / 2, () => B.archRing(DRESS, 3.6, 3.6, 0.72, 0.4, 0.15, { segs: 6, joints: 9, down: 3.6 }));
    for (const sz of [1, -1])
      B.at(gx, G, sz * gd / 2, sz > 0 ? 0 : Math.PI, () => {
        B.box(ST, 0, gH, -0.35, gw, 1.0, 0.7, { skip: ['-y', '+x', '-x'], col: sv() });
        for (const x of [-1.6, 1.6]) B.box(ST, x, gH + 1.0, -0.35, 1.3, 1.6, 0.7, { c: B.lod ? 0 : 0.04, skip: ['-y'], col: sv() });
      });
  }
  B.poly('coast_plaster', [[gx - gw / 2, G + gH + 0.01, gd / 2], [gx + gw / 2, G + gH + 0.01, gd / 2], [gx + gw / 2, G + gH + 0.01, -gd / 2], [gx - gw / 2, G + gH + 0.01, -gd / 2]], { col: C('#e0d8c8'), away: [gx, 0, 0] });
  // the causeway: 9 pointed arches over the water, cutwaters on the piers, parapets
  const cx0 = gx + gw / 2,
    span = 6,
    pier = 4.2,
    na = 9,
    L = na * span + (na + 1) * pier,
    Hd = 6.6,
    cw = 6;
  const arches = [];
  for (let i = 0; i < na; i++) arches.push({ x: pier + span / 2 + i * (span + pier), w: span, hs: 0.9, k: 0.7 });
  B.at(cx0, 0, 0, 0, () => {
    arcade(B, ST, L, Hd, cw, arches, { ring: 0.5 });
    if (B.lod < 2)
      for (let i = 0; i <= na; i++) {
        const x = i * (span + pier) + pier / 2;
        for (const sz of [1, -1]) cutwater(B, ST, x, (sz * cw) / 2, pier, 2.0, 3.6, sz);
      }
    for (const sz of [1, -1]) {
      B.box(ST, L / 2, Hd, sz * (cw / 2 - 0.25), L, 1.05, 0.5, { skip: ['-y', '-x'], col: sv() });
      if (B.lod < 2) B.box(DRESS, L / 2, Hd + 1.05, sz * (cw / 2 - 0.25), L, 0.12, 0.62, { skip: ['-y', '-x'] });
    }
    B.poly(DRESS, [[0, Hd + 0.01, cw / 2], [L, Hd + 0.01, cw / 2], [L, Hd + 0.01, -cw / 2], [0, Hd + 0.01, -cw / 2]], { col: C('#d8cfbf'), away: [L / 2, 0, 0] });
    // the landward end: a low abutment
    B.box(ST, L + 3, 0, 0, 6, Hd, cw + 1, { skip: ['-y'], col: sv() });
  });
}

// ---------- Baybars' bridge at Lod (Jisr Jindas, 1273), about 1.2x ----------
// The lion: a striding lion with a raised forepaw over a rat, as an outline (x forward, y up, metres)
const LION = [[0, 0], [0.12, 0], [0.14, 0.18], [0.22, 0.2], [0.28, 0], [0.4, 0], [0.38, 0.22], [0.62, 0.22], [0.66, 0], [0.78, 0], [0.76, 0.24], [0.82, 0.32], [0.95, 0.2], [1.02, 0.26], [0.9, 0.4], [0.98, 0.46], [1.08, 0.44], [1.12, 0.52], [1.06, 0.62], [0.96, 0.66], [0.86, 0.7], [0.78, 0.62], [0.7, 0.52], [0.3, 0.5], [0.16, 0.56], [0.08, 0.72], [-0.06, 0.8], [-0.12, 0.72], [-0.02, 0.66], [0.04, 0.5], [0.02, 0.3]];
const RAT = [[0.86, 0], [1.14, 0], [1.2, 0.05], [1.14, 0.1], [0.98, 0.11], [0.9, 0.08], [0.8, 0.03]];
function relief(B, mat, pts, x, y, z, s, flip, depth, col) {
  const sh = new THREE.Shape();
  pts.forEach(([u, v], i) => {
    const px = x + (flip ? -u : u) * s,
      py = y + v * s;
    if (i) sh.lineTo(px, py);
    else sh.moveTo(px, py);
  });
  sh.closePath();
  B.at(0, 0, z, 0, () => B.extrude(mat, sh, depth, { col, segs: 1 }));
}
export function baybarsBridge(B) {
  reseed(52);
  const ab = 4.5,
    s1 = 6,
    s2 = 8,
    pier = 3.4,
    L = 2 * ab + 2 * s1 + s2 + 2 * pier,
    Hd = 8.4,
    w = 7;
  const x0 = -L / 2;
  const arches = [
    { x: ab + s1 / 2, w: s1, hs: 1.6, k: 0.72 },
    { x: ab + s1 + pier + s2 / 2, w: s2, hs: 1.6, k: 0.72 },
    { x: ab + s1 + pier + s2 + pier + s1 / 2, w: s1, hs: 1.6, k: 0.72 },
  ];
  B.at(x0, 0, 0, 0, () => {
    arcade(B, ST, L, Hd, w, arches, { ring: 0.55 });
    // cutwaters upstream (-z), flat buttresses downstream (+z)
    for (const px of [ab + s1 + pier / 2, ab + s1 + pier + s2 + pier / 2]) {
      cutwater(B, ST, px, -w / 2, pier, 2.6, 5.0, -1);
      B.box(ST, px, 0, w / 2 + 0.6, pier - 0.6, 5.2, 1.2, { c: B.lod ? 0 : 0.04, skip: ['-y', '-z'], col: sv() });
    }
    // parapets with coping
    for (const sz of [1, -1]) {
      B.box(ST, L / 2, Hd, sz * (w / 2 - 0.3), L, 1.15, 0.6, { skip: ['-y'], col: sv() });
      if (B.lod < 2) B.box(DRESS, L / 2, Hd + 1.15, sz * (w / 2 - 0.3), L + 0.1, 0.14, 0.74, { c: B.lod ? 0 : 0.02 });
      if (B.lod < 2) B.box(DRESS, L / 2, Hd - 0.3, sz * (w / 2 + 0.06), L, 0.22, 0.14, { skip: ['-z', '+z'].filter(k => (sz > 0 ? k === '-z' : k === '+z')) });
    }
    B.poly(DRESS, [[0, Hd + 0.01, w / 2], [L, Hd + 0.01, w / 2], [L, Hd + 0.01, -w / 2], [0, Hd + 0.01, -w / 2]], { col: C('#d6cdbd'), away: [L / 2, 0, 0] });
    // approach ramps down to the ground at both ends
    for (const e of [0, 1]) {
      const sh = new THREE.Shape();
      const len = 9;
      if (e === 0) {
        sh.moveTo(-len, 0);
        sh.lineTo(0, 0);
        sh.lineTo(0, Hd);
      } else {
        sh.moveTo(L, 0);
        sh.lineTo(L + len, 0);
        sh.lineTo(L, Hd);
      }
      sh.closePath();
      B.at(0, 0, -w / 2, 0, () => B.extrude(ST, sh, w, { col: sv(), drop: tr => tr.every(q => Math.abs(q[1]) < 1e-4) }));
    }
  });
  // the inscription panel with a lion either side, on both faces of the parapet (refs 44, 45)
  if (B.lod < 2)
    for (const sz of [1, -1])
      B.at(0, Hd - 1.35, sz * (w / 2), sz > 0 ? 0 : Math.PI, () => {
        B.box(DRESS, 0, 0, 0.06, 3.6, 1.15, 0.12, { c: B.lod ? 0 : 0.015, skip: ['-z'] });
        if (!B.lod)
          for (let r = 0; r < 3; r++) {
            let x = -1.62;
            while (x < 1.55) {
              const ww = R(0.06, 0.28);
              B.decal(DRESS, x + ww / 2, 0.18 + r * 0.32, 0.12, ww, R(0.05, 0.11), C('#5a4a38'));
              x += ww + R(0.03, 0.08);
            }
          }
        for (const sx of [-1, 1]) {
          B.box(DRESS, sx * 2.55, 0, 0.05, 1.4, 1.15, 0.1, { c: B.lod ? 0 : 0.015, skip: ['-z'] });
          relief(B, DRESS, LION, sx * 2.55 - sx * 0.56, 0.18, 0.1, 0.92, sx < 0, 0.07, C('#ece4d4'));
          if (!B.lod) relief(B, DRESS, RAT, sx * 2.55 - sx * 0.56, 0.18, 0.1, 0.92, sx < 0, 0.05, C('#ddd3c2'));
          // a round boss below each lion (ref 44)
          if (!B.lod) B.at(sx * 2.55, -0.45, 0.02, 0, () => B.cyl(DRESS, 0, 0, 0.24, 0.24, -0.02, 0.09, 10, { top: true, smooth: true }), { rx: Math.PI / 2 });
        }
      });
}

// ---------- terrace wall: dry rubble retaining wall with coping and flying steps (Shuf, refs 62-64) ----------
export function terraceWall(B) {
  reseed(53);
  const L = 8,
    H = 1.9;
  // battered face (leans back 0.25 m), top fill
  B.poly(RUB, [[-L / 2, 0, 0.25], [L / 2, 0, 0.25], [L / 2, H, 0], [-L / 2, H, 0]], { col: sv(), away: [0, 0, -2] });
  for (const sx of [-1, 1]) B.poly(RUB, [[sx * L / 2, 0, 0.25], [sx * L / 2, 0, -1.2], [sx * L / 2, H, -1.2], [sx * L / 2, H, 0]], { col: sv(), away: [0, H / 2, -0.5] });
  // coping: a row of rough flat stones
  let x = -L / 2;
  while (x < L / 2 - 0.2) {
    const w = Math.min(R(0.5, 0.9), L / 2 - x);
    B.at(x + w / 2, H, R(-0.05, 0.05), R(-0.05, 0.05), () => B.box(ST, 0, 0, -0.2, w - 0.03, R(0.14, 0.22), R(0.6, 0.75), { c: B.lod ? 0 : 0.03, skip: ['-y'], col: sv() }));
    x += w;
  }
  // flying steps: slabs set into the wall, rising to the right
  if (true)
    for (let i = 0; i < 6; i++) {
      const sx = -1.2 + i * 0.42,
        y = 0.15 + i * 0.3;
      B.box(ST, sx, y, 0.45, 0.42, 0.13, 0.55, { c: B.lod ? 0 : 0.02, col: sv() });
    }
  // the terrace soil on top
  B.poly(RUB, [[-L / 2, H + 0.12, -0.5], [L / 2, H + 0.12, -0.5], [L / 2, H + 0.12, -3], [-L / 2, H + 0.12, -3]], { col: C('#a08460'), away: [0, 0, -1.5] });
}

// ---------- harbour mole with the stump of a tower (Acre's Tower of Flies, Byblos, refs 15, 17) ----------
export function harbourMole(B) {
  reseed(54);
  const L = 54,
    w = 9,
    Hm = 2.8;
  // the mole: big blocks, a slightly uneven top
  B.box(ST, 0, 0, 0, L, Hm, w, { skip: ['-y'], col: C('#e8e2d6') });
  if (B.lod < 2) {
    for (let x = -L / 2 + 1; x < L / 2 - 1; x += R(1.4, 2.4))
      for (const sz of [1, -1]) B.at(x, 0, sz * (w / 2 + 0.6), R(-0.3, 0.3), () => B.box(ST, 0, 0, 0, R(1.2, 2), R(1.0, 1.9), R(1, 1.6), { c: B.lod ? 0 : 0.04, skip: ['-y'], col: sv() }), { rx: R(-0.15, 0.15), rz: R(-0.15, 0.15) });
    // bollard stones
    for (let x = -L / 2 + 5; x < L / 2 - 14; x += 9) B.cyl(DRESS, x, w / 2 - 0.8, 0.3, 0.26, Hm, Hm + 0.7, 8, { top: true, smooth: true });
  }
  // the tower stump at the end: 14 x 14 m, broken at 10-13 m
  const tx = L / 2 - 6,
    tw = 14;
  B.at(tx, 0, 0, 0, () => {
    B.box(ST, 0, 0, 0, tw + 1.6, Hm + 1.6, tw + 1.6, { skip: ['-y'], col: C('#e4ddd0') });
    const prof = [[-tw / 2, 13], [-3, 13.4], [-1.5, 12], [1, 12.4], [2.6, 10.6], [5, 10.9], [tw / 2, 9.6]];
    for (const ry of [0, Math.PI / 2, Math.PI, -Math.PI / 2])
      B.at(0, 0, 0, ry, () => {
        const sh = new THREE.Shape();
        sh.moveTo(-tw / 2, 0);
        sh.lineTo(tw / 2, 0);
        for (let i = prof.length - 1; i >= 0; i--) sh.lineTo(prof[i][0], prof[i][1] + R(-0.4, 0.4));
        sh.closePath();
        B.at(0, 0, tw / 2 - 1.6, 0, () => B.extrude(ST, sh, 1.6, { col: sv(), matFor: (n, c) => (Math.abs(n.y) > 0.6 && c.y > 8 ? RUB : null), drop: tr => tr.every(q => Math.abs(q[1]) < 1e-4) }));
      });
    if (B.lod < 2) {
      for (const sz of [1, -1]) B.decal(ST, 0, 5, sz * tw / 2, 0.18, 2.0, DARK);
      B.poly(RUB, [[-tw / 2 + 1.6, 9.0, tw / 2 - 1.6], [tw / 2 - 1.6, 9.0, tw / 2 - 1.6], [tw / 2 - 1.6, 9.0, -tw / 2 + 1.6], [-tw / 2 + 1.6, 9.0, -tw / 2 + 1.6]], { col: C('#cfc5b2'), away: [0, 0, 0] });
      // fallen blocks at its foot
      for (let i = 0; i < (B.lod ? 4 : 10); i++)
        B.at(R(-tw / 2, tw / 2), Hm + 1.6, R(-tw / 2 - 2, -tw / 2 - 0.4), R(0, 3), () => B.box(ST, 0, 0, 0, R(0.8, 1.4), R(0.4, 0.6), R(0.6, 0.9), { c: B.lod ? 0 : 0.03, skip: ['-y'], col: sv() }), { rx: R(-0.3, 0.3), rz: R(-0.3, 0.3) });
    }
  });
}
