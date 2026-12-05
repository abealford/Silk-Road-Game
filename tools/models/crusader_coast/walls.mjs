// Crusader coast kit: the Frankish wall kit (refs 18-31; basalt variant ref 22). CC0, by Claude.
// Wall runs along X, the outer (field) face is +Z, the base is y = 0. Module: 8 m of wall, 12 m to the wall walk (1.5x),
// 3 m thick. Towers project outward (+Z) and take wall pieces on their +X and -X sides at z = -1.5..1.5.
import { THREE, C, R, reseed, archPts } from './lib.mjs';

export const WH = 12,
  WT = 3,
  WL = 8;
const DARK = [0.08, 0.06, 0.05];
const DRESS = 'frankish_dressed';
const sv = () => C('#f2f2f2', 0.05);

// a battered base (talus) along local x on the face at z = z0, leaning out by `out` over height h
function talus(B, mat, x0, x1, z0, h, out, col) {
  const away = [(x0 + x1) / 2, 0.3, z0 - 0.5];
  B.poly(mat, [
    [x0, 0, z0 + out],
    [x1, 0, z0 + out],
    [x1, h, z0],
    [x0, h, z0],
  ], { col, away });
  B.poly(mat, [
    [x1, 0, z0],
    [x1, 0, z0 + out],
    [x1, h, z0],
  ], { col, away });
  B.poly(mat, [
    [x0, 0, z0 + out],
    [x0, 0, z0],
    [x0, h, z0],
  ], { col, away });
}
// merlons along local x from x0 to x1 standing on y, front face at z (thickness d, outward +z); slits on the front
function merlons(B, mat, x0, x1, y, z, o = {}) {
  if (B.lod > 1 && !o.far) return;
  const mw = o.w ?? 1.25,
    gap = o.gap ?? 0.75,
    mh = o.h ?? 1.5,
    d = o.d ?? 0.7;
  const L = x1 - x0;
  const n = Math.max(1, Math.round((L + gap) / (mw + gap)));
  const step = L / n;
  for (let i = 0; i < n; i++) {
    const x = x0 + step * (i + 0.5);
    const w = step - gap;
    if (o.skip && o.skip(i, n)) continue;
    B.box(mat, x, y, z - d / 2, w, mh * (o.hj ? R(0.94, 1.04) : 1), d, { c: o.c ?? 0.04, col: sv(), skip: B.lod ? ['-y', '-z'] : ['-y'] });
    if (o.slit !== false) B.decal(mat, x, y + 0.25, z, 0.11, 0.85, DARK);
  }
}
// one run of curtain wall, centred on x = 0, length L (no ends unless asked)
export function wallRun(B, mat, L, o = {}) {
  const h = o.h ?? WH,
    WT = o.t ?? 3;
  B.box(mat, 0, 0, 0, L, h, WT, { c: 0, skip: o.ends ? ['-y'] : ['-y', '+x', '-x'], col: sv() });
  if (B.lod > 1) {
    B.box(mat, 0, h, WT / 2 - 0.35, L, 1.9, 0.7, { skip: ['-y', '+x', '-x'], col: sv() });
    return;
  }
  talus(B, mat, -L / 2, L / 2, WT / 2, 2.6, 0.9, C('#e6e0d6'));
  // string course under the parapet, outer face
  B.box(DRESS, 0, h - 1.7, WT / 2 + 0.1, L, 0.24, 0.24, { c: 0.03, skip: ['+x', '-x'] });
  // outer breastwork and merlons
  B.box(mat, 0, h, WT / 2 - 0.35, L, 1.1, 0.7, { c: 0, skip: ['-y', '+x', '-x'], col: sv() });
  B.box(DRESS, 0, h + 1.1, WT / 2 - 0.35, L, 0.12, 0.8, { c: 0, skip: ['-y', '+x', '-x'] });
  merlons(B, mat, -L / 2, L / 2, h + 1.22, WT / 2, { hj: true });
  // low inner parapet
  B.box(mat, 0, h, -WT / 2 + 0.22, L, 0.7, 0.44, { c: 0, skip: ['-y', '+x', '-x'], col: sv() });
  // putlog holes (scaffold holes), outer and inner faces
  for (const y of [3.6, 7.2])
    for (let x = -L / 2 + 1.2; x < L / 2 - 0.5; x += 2.2) {
      B.decal(mat, x + R(-0.2, 0.2), y, WT / 2, 0.2, 0.2, DARK);
      B.at(0, 0, 0, Math.PI, () => B.decal(mat, x + R(-0.2, 0.2), y + 1.2, WT / 2, 0.2, 0.2, DARK));
    }
  // a drain spout from the wall walk
  B.box(DRESS, R(-L / 4, L / 4), h - 0.45, WT / 2 + 0.3, 0.26, 0.22, 0.6, { c: 0.02 });
}

export function wallStraight(B, mat) {
  reseed(11);
  wallRun(B, mat, WL, { ends: true });
}

// square tower: 9 x 9 m, 20 m, projecting 6 m in front of the wall
export function towerSquare(B, mat) {
  reseed(12);
  const TW = 9,
    TH = 20,
    z0 = -WT / 2,
    z1 = WT / 2 + 6,
    zc = (z0 + z1) / 2,
    TD = z1 - z0;
  B.box(mat, 0, 0, zc, TW, TH, TD, { c: 0.05, skip: ['-y'], col: sv() });
  B.at(0, 0, z1, 0, () => talus(B, mat, -TW / 2, TW / 2, 0, 3, 1.1, C('#e6e0d6')));
  for (const s of [1, -1]) B.at(s * TW / 2, 0, zc, (s * Math.PI) / 2, () => talus(B, mat, -TD / 2 + WT, TD / 2, 0, 3, 1.1, C('#e6e0d6')));
  for (const y of [WH - 1.7, TH - 1.9]) B.box(DRESS, 0, y, zc, TW + 0.3, 0.24, TD + 0.3, { c: 0 });
  // parapet and merlons on all four sides
  const y = TH;
  const sides = [
    [0, z1, 0, TW],
    [0, z0, Math.PI, TW],
    [TW / 2, zc, Math.PI / 2, TD],
    [-TW / 2, zc, -Math.PI / 2, TD],
  ];
  for (const [x, z, ry, L] of sides)
    B.at(x, 0, z, ry, () => {
      B.box(mat, 0, y, -0.35, L, 1.0, 0.7, { c: 0, skip: ['-y', '+x', '-x'], col: sv() });
      merlons(B, mat, -L / 2, L / 2, y + 1.0, 0, { w: 1.2, gap: 0.7, h: 1.55, c: ry === 0 ? 0.04 : 0, hj: true });
    });
  // arrow slits, three levels on the three outer faces
  for (const [x, z, ry, L] of sides.filter(s => s[1] !== z0))
    B.at(x, 0, z, ry, () => {
      for (const yy of [4.2, 9.5, 14.8]) for (const s of [-1, 1]) B.decal(mat, s * L * 0.22, yy, 0, 0.13, 1.7, DARK);
    });
  // doors from the wall walk on both sides, and a twin window on the field face
  for (const s of [1, -1])
    B.at(s * TW / 2, WH, 0, (s * Math.PI) / 2, () => {
      B.archFill(mat, 0, 0, 0, 1.1, 1.75, 0.72, DARK);
      B.archRing(DRESS, 1.1, 1.75, 0.72, 0.3, 0.08, { segs: 4, joints: 7 });
    });
  B.at(0, 15.6, z1, 0, () => {
    for (const s of [-1, 1]) B.archFill(mat, s * 0.36, 0, 0, 0.5, 1.1, 0.7, DARK);
    B.box(DRESS, 0, 0, 0.06, 0.12, 1.35, 0.12, { skip: ['-y'] });
    B.archRing(DRESS, 1.5, 1.1, 0.72, 0.28, 0.08, { segs: 4, joints: 7 });
  });
}

// round tower (Marqab donjon, ref 21): r 5.2, 19 m, projecting from the wall
export function towerRound(B, mat) {
  reseed(13);
  const r = 5.2,
    H = 19,
    zc = WT / 2 + 1.2;
  const seg = B.lod ? 12 : 20;
  B.at(0, 0, zc, 0, () => {
    B.cyl(mat, 0, 0, r + 1.0, r, 0, 3, seg, { col: C('#e6e0d6'), smooth: true });
    B.cyl(mat, 0, 0, r, r - 0.05, 3, H, seg, { col: sv(), smooth: true });
    for (const y of [WH - 1.7, H - 1.9]) {
      B.cyl(DRESS, 0, 0, r + 0.16, r + 0.16, y, y + 0.24, seg, { smooth: true });
      B.cyl(DRESS, 0, 0, r - 0.05, r + 0.16, y + 0.24, y + 0.24, seg);
      B.cyl(DRESS, 0, 0, r + 0.16, r - 0.05, y, y, seg);
    }
    // parapet ring and floor
    B.cyl(mat, 0, 0, r - 0.05, r - 0.05, H, H + 1.0, seg, { col: sv(), smooth: true });
    B.cyl(mat, 0, 0, r - 0.75, r - 0.75, H, H + 1.0, seg, { inside: true, col: sv() });
    B.cyl(DRESS, 0, 0, r - 0.05, r - 0.75, H + 1.0, H + 1.0, seg);
    B.cyl(mat, 0, 0, r - 0.75, r - 0.75, H, H, seg, { top: true });
    // merlons around
    const n = B.lod ? 10 : 14;
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      B.at(Math.sin(a) * (r - 0.4), 0, Math.cos(a) * (r - 0.4), a, () => {
        B.box(mat, 0, H + 1.0, 0, 1.3, 1.5 * R(0.95, 1.04), 0.7, { c: 0, skip: ['-y'], col: sv() });
        B.decal(mat, 0, H + 1.25, 0.35, 0.11, 0.85, DARK);
      });
    }
    // slits on the outer half, three levels
    for (const yy of [4.5, 9.8, 14.6])
      for (let i = -2; i <= 2; i++) {
        const a = i * 0.55 + (yy > 9 ? 0.27 : 0);
        B.at(Math.sin(a) * r, 0, Math.cos(a) * r, a, () => B.decal(mat, 0, yy, 0, 0.13, 1.7, DARK, { out: 0.03 }));
      }
  });
}

// corner: the wall turns 90 degrees; arms along -X and -Z (inside is the -X/-Z quarter), outer faces +Z and +X
export function wallCorner(B, mat) {
  reseed(14);
  const arm = 4,
    h = WH;
  // the square at the corner and two arms
  B.box(mat, 0, 0, 0, WT, h, WT, { c: 0, skip: ['-y', '-x', '-z'], col: sv() });
  B.at(-WT / 2 - arm / 2, 0, 0, 0, () => wallRun(B, mat, arm, {}));
  B.at(0, 0, -WT / 2 - arm / 2, Math.PI / 2, () => wallRun(B, mat, arm, {}));
  // corner square: talus, course, breastwork, a heavier corner merlon
  B.at(0, 0, WT / 2, 0, () => talus(B, mat, -WT / 2 - 0.9, WT / 2 + 0.9, 0, 2.6, 0.9, C('#e6e0d6')));
  B.at(WT / 2, 0, 0, Math.PI / 2, () => talus(B, mat, -WT / 2, WT / 2 + 0.9, 0, 2.6, 0.9, C('#e6e0d6')));
  B.box(DRESS, 0.1, h - 1.7, 0.1, WT + 0.2, 0.24, WT + 0.2, { c: 0.03, skip: ['-x', '-z'] });
  B.box(mat, WT / 2 - 0.35, h, 0, 0.7, 1.1, WT, { skip: ['-y', '-z'], col: sv() });
  B.box(mat, -0.35, h, WT / 2 - 0.35, WT - 0.7, 1.1, 0.7, { skip: ['-y', '-x', '+x'], col: sv() });
  B.box(DRESS, WT / 2 - 0.35, h + 1.1, 0, 0.8, 0.12, WT, { skip: ['-y', '-z'] });
  B.box(DRESS, -0.4, h + 1.1, WT / 2 - 0.35, WT - 0.8, 0.12, 0.8, { skip: ['-y', '-x', '+x'] });
  B.box(mat, WT / 2 - 0.55, h + 1.22, WT / 2 - 0.55, 1.1, 1.7, 1.1, { c: 0.04, skip: ['-y'], col: sv() });
  B.decal(mat, WT / 2 - 0.55, h + 1.45, WT / 2, 0.11, 0.85, DARK);
  B.box(mat, -WT / 2 + 0.22, h, -WT / 2 + 0.22, 0.44, 0.7, 0.44, { skip: ['-y'], col: sv() });
}

// gate tower: pointed arch passage with a portcullis, 11 x 12 m, 22 m (2x), projecting 6 m
export function gateTower(B, mat) {
  reseed(15);
  const GW = 11,
    GH = 22,
    z0 = -WT / 2 - 1.5,
    z1 = WT / 2 + 6,
    D = z1 - z0,
    zc = (z0 + z1) / 2;
  const pw = 4.2,
    phs = 4.4,
    pk = 0.72;
  const segs = B.lod ? 3 : 7;
  // the body: an elevation with the passage cut through, extruded front to back
  const s = new THREE.Shape();
  s.moveTo(-GW / 2, 0);
  s.lineTo(GW / 2, 0);
  s.lineTo(GW / 2, GH);
  s.lineTo(-GW / 2, GH);
  s.closePath();
  const hole = new THREE.Path();
  const ap = archPts(pw, phs, pk, segs);
  hole.moveTo(-pw / 2, 0.001);
  for (const p of ap) hole.lineTo(p[0], p[1]);
  hole.lineTo(pw / 2, 0.001);
  hole.closePath();
  s.holes.push(hole);
  B.at(0, 0, z0, 0, () => B.extrude(mat, s, D, { col: sv(), matFor: n => (n.y < -0.9 && false ? 'skip' : null) }));
  // talus on the field face and the sides
  B.at(0, 0, z1, 0, () => {
    talus(B, mat, -GW / 2, -pw / 2 - 0.6, 0, 3, 1.1, C('#e6e0d6'));
    talus(B, mat, pw / 2 + 0.6, GW / 2, 0, 3, 1.1, C('#e6e0d6'));
  });
  for (const sx of [1, -1]) B.at(sx * GW / 2, 0, (WT / 2 + z1) / 2, (sx * Math.PI) / 2, () => talus(B, mat, -(z1 - WT / 2) / 2, (z1 - WT / 2) / 2, 0, 3, 1.1, C('#e6e0d6')));
  // arch rings of dressed stone, front and back
  B.at(0, 0, z1, 0, () => B.archRing(DRESS, pw, phs, pk, 0.6, 0.3, { segs, joints: 11, down: phs }));
  B.at(0, 0, z0, Math.PI, () => B.archRing(DRESS, pw, phs, pk, 0.5, 0.2, { segs, joints: 9, down: phs }));
  // portcullis, half raised, in a slot 1 m inside the field face
  const IRON = C('#3a3836');
  const zp = z1 - 1.0,
    pb = 2.3;
  const top = x => {
    // arch height at x
    let y = phs;
    for (let i = 0; i < ap.length - 1; i++) {
      const [ax, ay] = ap[i],
        [bx, by] = ap[i + 1];
      if ((x - ax) * (x - bx) <= 0 && bx !== ax) y = ay + ((by - ay) * (x - ax)) / (bx - ax);
    }
    return y;
  };
  const nb = B.lod ? 0 : 9;
  for (let i = 0; i < nb; i++) {
    const x = -pw / 2 + 0.25 + ((pw - 0.5) * i) / (nb - 1);
    const yt = top(x) - 0.05;
    B.box('coast_wood', x, pb, zp, 0.13, yt - pb, 0.13, { skip: ['-y', '+y'], col: IRON });
    B.box('coast_wood', x, pb - 0.35, zp, 0.05, 0.35, 0.05, { skip: ['+y'], col: IRON });
  }
  for (const yy of [pb + 0.4, pb + 1.4, pb + 2.4, pb + 3.4]) if (yy < phs + 1.5 && !B.lod) B.box('coast_wood', 0, yy, zp, pw - 0.1, 0.12, 0.15, { skip: ['+x', '-x'], col: IRON });
  // the gate leaves, open against the passage walls, 3 m inside
  if (!B.lod) for (const sx of [1, -1])
    B.at(sx * (pw / 2 - 0.12), 0, z1 - 3.2 - 1.0, 0, () => B.box('coast_wood', 0, 0, 0, 0.14, phs + 0.6, 2.0, { c: 0.02, col: C('#d8c8b0') }));
  // string courses
  for (const y of [WH - 1.7, GH - 1.9]) B.box(DRESS, 0, y, zc, GW + 0.3, 0.24, D + 0.3, { c: 0 });
  // a machicolation box (bretache) over the gate on three corbels
  B.at(0, 0, z1, 0, () => {
    if (!B.lod) for (const x of [-1.2, 0, 1.2]) B.box(DRESS, x, phs + 6.0, 0.45, 0.45, 0.6, 0.9, { c: 0.02, skip: ['-z'] });
    B.box(mat, 0, phs + 6.6, 0.55, 3.4, 2.4, 1.1, { c: 0.04, skip: ['-z'], col: sv() });
    B.box(DRESS, 0, phs + 9.0, 0.55, 3.6, 0.14, 1.25, { c: 0.02, skip: ['-z'] });
    for (const x of [-0.8, 0.8]) B.decal(mat, x, phs + 7.2, 1.1, 0.14, 1.1, DARK);
  });
  // parapet and merlons on four sides
  const sides = [
    [0, z1, 0, GW],
    [0, z0, Math.PI, GW],
    [GW / 2, zc, Math.PI / 2, D],
    [-GW / 2, zc, -Math.PI / 2, D],
  ];
  for (const [x, z, ry, L] of sides)
    B.at(x, 0, z, ry, () => {
      B.box(mat, 0, GH, -0.35, L, 1.0, 0.7, { skip: ['-y', '+x', '-x'], col: sv() });
      merlons(B, mat, -L / 2, L / 2, GH + 1.0, 0, { w: 1.2, gap: 0.7, h: 1.55, c: ry === 0 ? 0.04 : 0, hj: true });
    });
  // slits
  B.at(0, 0, z1, 0, () => {
    for (const s of [-1, 1]) for (const yy of [9.5, 15]) B.decal(mat, s * 3.6, yy, 0, 0.13, 1.7, DARK);
  });
}

// ruined wall end: a fresh ruin (Montfort, taken 1271, refs 28-29): facings broken at different heights, rubble core,
// a heap of fallen blocks. Intact end at -X joins a straight wall.
export function wallRuin(B, mat) {
  reseed(16);
  const L = WL,
    RUB = 'frankish_rubble';
  const prof = (pts, z0, d, m) => {
    const s = new THREE.Shape();
    s.moveTo(-L / 2, 0);
    for (const p of pts) s.lineTo(p[0], p[1]);
    s.lineTo(L / 2, 0);
    s.closePath();
    B.at(0, 0, z0, 0, () =>
      B.extrude(m, s, d, {
        col: m === RUB ? C('#e9e4da') : sv(),
        matFor: (n, c) => (Math.abs(n.z) > 0.9 || c.x < -L / 2 + 0.01 ? m : n.y < -0.9 ? 'skip' : RUB),
      })
    );
  };
  const H = WH;
  // outer facing (0.6 m), core, inner facing (0.5 m)
  prof([[-L / 2, H], [-0.6, H], [-0.1, H - 0.9], [0.7, H - 1.1], [1.0, H - 2.9], [1.9, H - 3.3], [2.2, H - 5.6], [3.0, H - 6.0], [3.4, H - 8.4], [4.0, H - 9.0]], WT / 2 - 0.6, 0.6, mat);
  prof([[-L / 2, H], [0.3, H], [0.6, H - 1.6], [1.6, H - 2.0], [1.9, H - 4.0], [2.8, H - 4.6], [3.3, H - 7.0], [4.0, H - 7.8]], -WT / 2 + 0.5, WT - 1.1, RUB);
  prof([[-L / 2, H], [-1.4, H], [-1.0, H - 1.4], [0.2, H - 1.6], [0.6, H - 3.6], [1.6, H - 4.0], [2.0, H - 6.6], [3.0, H - 7.2], [3.5, H - 9.6], [4.0, H - 10.0]], -WT / 2, 0.5, mat);
  B.at(0, 0, WT / 2, 0, () => talus(B, mat, -L / 2, L / 2 - 0.6, 0, 2.6, 0.9, C('#e6e0d6')));
  B.box(DRESS, -L / 2 + 1.8, H - 1.7, WT / 2 + 0.1, 3.6, 0.24, 0.24, { c: 0.03, skip: ['-x'] });
  // what's left of the parapet on the intact end
  B.box(mat, -L / 2 + 1.6, H, WT / 2 - 0.35, 3.2, 1.1, 0.7, { skip: ['-y', '-x'], col: sv() });
  B.box(mat, -L / 2 + 0.9, H + 1.1, WT / 2 - 0.35, 1.25, 1.5, 0.7, { c: 0.04, skip: ['-y'], col: sv() });
  B.box(mat, -L / 2 + 2.8, H + 1.1, WT / 2 - 0.35, 1.25, 0.9, 0.7, { c: 0.04, skip: ['-y'], col: sv() });
  B.box(mat, -L / 2 + 1.0, H, -WT / 2 + 0.22, 2.0, 0.7, 0.44, { skip: ['-y', '-x'], col: sv() });
  // fallen blocks and a rubble mound at the foot of the break, on the field side
  const nb = B.lod ? 6 : 16;
  for (let i = 0; i < nb; i++) {
    const x = R(0.5, 5.5),
      z = WT / 2 + R(0.4, 4.2);
    B.at(x, 0, z, R(0, 3), () => B.box(i % 3 ? mat : DRESS, 0, R(-0.15, 0.25), 0, R(0.6, 1.1), R(0.32, 0.45), R(0.45, 0.7), { c: 0.035, skip: ['-y'], col: sv() }), {
      rx: R(-0.35, 0.35),
      rz: R(-0.35, 0.35),
    });
  }
  const seg = B.lod ? 7 : 12;
  const pts = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    pts.push([3.0 + Math.cos(a) * 3.2 * R(0.8, 1.15), WT / 2 + 1.2 + Math.sin(a) * 2.4 * R(0.8, 1.15)]);
  }
  const top = [3.2, 1.3, WT / 2 + 0.9];
  for (let i = 0; i < seg; i++) {
    const a = pts[i],
      b = pts[(i + 1) % seg];
    B.poly(RUB, [[b[0], 0, b[1]], [a[0], 0, a[1]], top], { col: C('#d8d2c4'), away: [3.0, -2, WT / 2 + 1.2] });
  }
}
