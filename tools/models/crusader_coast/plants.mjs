// Crusader coast kit, batch 2: plants. Every function is build(B, lod) for one model; budgets come from
// models/budgets.json (trees 3000 / 800 / 200, props 400 / 120). CC0, by Claude.
import { THREE, reseed, rnd, R } from './lib.mjs';
import {
  tube,
  grow,
  drawLimbs,
  countLimbs,
  leafPoints,
  crownOf,
  crownAO,
  cluster,
  card,
  tintJ,
  rUnit,
  UP,
  lin,
  emit,
  quad,
  cellUV,
} from './plantlib.mjs';

const V3 = THREE.Vector3;
const TREE = [3000, 800, 200],
  PROP = [400, 120];

// ---------- a broadleaf tree from a spec ----------
// S: { seed, trunk, levels, strip, barkCol, detail: [lod0, lod1, lod2], leaf: { sheet, cell, sz, per, col, ... }, trunkBump, twist }
function broadleaf(B, lod, S) {
  const bud = (S.budget || TREE)[lod] * 0.985;
  const sk = grow(S);
  if (S.post) S.post(sk);
  const det = S.detail[lod];
  const barkCol = lin(S.barkCol || '#ffffff');
  const bark = drawLimbs(B, sk, det, S.strip, { col: barkCol, trunkBump: S.trunkBump, twist: S.twist, stripFor: S.stripFor });
  const bark0 = countLimbs(sk, S.detail[0]);
  const L = S.leaf;
  const cards0 = Math.floor((((S.budget || TREE)[0] * 0.985 - bark0) / 2) * (S.fill ?? 1)) - (S.extra0 || 0);
  const cards = Math.floor(((bud - bark) / 2) * (S.fill ?? 1)) - (S.extra ? S.extra[lod] : 0);
  reseed((S.seed || 1) * 7 + 13);
  const pool = leafPoints(sk, Math.ceil(cards0 / L.per) + 8, { from: L.from, jit: L.pj, limbs: L.limbs ? L.limbs(sk) : null });
  const cr = S.crown ? S.crown(pool) : crownOf(pool);
  reseed((S.seed || 1) * 13 + lod);
  const ncl = Math.floor(cards / L.per);
  const g = Math.min(2.3, Math.sqrt(cards0 / Math.max(1, cards)));
  const sz = L.sz * g * (lod ? (L.lodK ?? 0.9) : 1);
  const ao = crownAO(cr, L.aoLo ?? 0.5, L.under ?? 0.3);
  const col = lin(L.col || '#ffffff');
  let n = 0;
  for (let i = 0; i < ncl && i < pool.length; i++) {
    const p = pool[i];
    const dir = new V3((p.x - cr.c.x) / cr.r.x, (p.y - cr.c.y) / cr.r.y + (L.dirUp ?? 0.25), (p.z - cr.c.z) / cr.r.z);
    if (dir.lengthSq() < 1e-6) dir.copy(UP);
    dir.normalize();
    const cell = Array.isArray(L.cell) ? L.cell[i % L.cell.length] : L.cell;
    // bigger cards further out sit further in, so the crown keeps its size
    const pc = p.clone().addScaledVector(dir, -(sz - L.sz) * 0.5);
    n += cluster(B, L.sheet || 'cc_leaves', cell, pc, dir, sz, L.per, cr, {
      col,
      tint: tintJ(L.tj ?? 0.08),
      ao,
      out: L.out,
      jit: L.jit,
      upBias: L.upBias,
      sink: L.sink,
      bend: L.bend,
      lift: L.lift,
      aspect: L.aspect,
    });
  }
  if (S.after) S.after(B, lod, sk, cr);
  return { sk, cr };
}
const D3 = (...a) => a;

// ---------- 9. trees: groves and orchards ----------
export function oliveOld(B, lod) {
  broadleaf(B, lod, {
    seed: 76,
    trunk: { h: 1.8, r: 0.5, rTop: 0.62, gnarl: 0.13, segs: 7, lean: [0.12, 0.05], up: 0.0 },
    levels: [
      { n: 3, at: [0.72, 1], ang: 0.78, len: 1.45, rk: 0.62, rTop: 0.45, gnarl: 0.16, up: 0.04, segs: 6 },
      { n: [3, 4], at: [0.3, 1], ang: 0.62, len: 0.62, rk: 0.5, gnarl: 0.12, up: 0.08, segs: 3 },
      { n: [3, 4], at: [0.3, 1], ang: 0.55, len: 0.55, rk: 0.5, gnarl: 0.1, up: 0.04, droop: 0.06, segs: 2 },
    ],
    strip: 'olive',
    barkCol: '#f2efe6',
    trunkBump: (t, th, l) =>
      1 +
      (0.24 * Math.sin(3 * th + 2.4 * l) + 0.13 * Math.sin(7 * th - 4 * l) + 0.08 * Math.sin(11 * th + l)) * (1 - 0.35 * t) +
      (t < 0.12 ? 0.25 * (1 - t / 0.12) : 0),
    twist: 0.9,
    detail: [D3([10, 7], [6, 6], [4, 3], [3, 2]), D3([7, 4], [4, 3], [3, 2], null), D3([5, 2], [3, 2], null, null)],
    leaf: { cell: 'olive', sz: 1.15, per: 3, col: '#ffffff', aoLo: 0.6, pj: 0.5, under: 0.2 },
  });
}
export function oliveYoung(B, lod) {
  broadleaf(B, lod, {
    seed: 77,
    trunk: { h: 1.3, r: 0.13, rTop: 0.7, gnarl: 0.07, segs: 4, lean: [0.06, 0] },
    levels: [
      { n: 4, at: [0.7, 1], ang: 0.62, len: 1.5, rk: 0.7, gnarl: 0.1, up: 0.06, segs: 4 },
      { n: [3, 4], at: [0.3, 1], ang: 0.6, len: 0.55, rk: 0.55, gnarl: 0.1, up: 0.05, segs: 2 },
    ],
    strip: 'olive',
    barkCol: '#f7f4ec',
    trunkBump: (t, th) => 1 + 0.1 * Math.sin(3 * th + t * 5),
    twist: 0.6,
    detail: [D3([7, 4], [5, 4], [3, 2]), D3([5, 3], [3, 2], null), D3([4, 2], [3, 1], null)],
    leaf: { cell: 'olive', sz: 0.95, per: 3, col: '#ffffff', aoLo: 0.6, pj: 0.4, under: 0.2 },
  });
}
export function carob(B, lod) {
  broadleaf(B, lod, {
    seed: 80,
    trunk: { h: 1.7, r: 0.38, rTop: 0.7, gnarl: 0.08, segs: 5, lean: [0.05, 0.08] },
    levels: [
      { n: 6, at: [0.6, 1], ang: 1.08, len: 2.4, rk: 0.6, gnarl: 0.1, up: 0.07, segs: 5 },
      { n: 3, at: [0.35, 1], ang: 0.7, len: 0.6, rk: 0.55, gnarl: 0.1, up: 0.06, segs: 3 },
      { n: 3, at: [0.3, 1], ang: 0.6, len: 0.5, rk: 0.5, gnarl: 0.08, droop: 0.05, segs: 2 },
    ],
    strip: 'oak',
    barkCol: '#d8d0c6',
    trunkBump: (t, th, l) => 1 + 0.12 * Math.sin(4 * th + 2 * l),
    detail: [D3([9, 5], [6, 5], [4, 3], [3, 2]), D3([6, 3], [4, 3], [3, 2], null), D3([5, 2], [3, 2], null, null)],
    leaf: { cell: 'carob', sz: 1.45, per: 3, col: '#ffffff', aoLo: 0.45, pj: 0.7, under: 0.4, from: 0.2 },
  });
}
export function fig(B, lod) {
  broadleaf(B, lod, {
    seed: 82,
    trunk: { h: 1.1, r: 0.14, rTop: 0.75, gnarl: 0.08, segs: 3, stems: 3, spread: 0.55 },
    levels: [
      { n: 3, at: [0.6, 1], ang: 0.75, len: 1.5, rk: 0.7, gnarl: 0.09, up: 0.05, segs: 4 },
      { n: 3, at: [0.4, 1], ang: 0.6, len: 0.55, rk: 0.6, gnarl: 0.08, up: 0.06, segs: 2 },
    ],
    strip: 'smooth',
    barkCol: '#e8e6de',
    detail: [D3([7, 3], [5, 4], [3, 2]), D3([5, 2], [3, 2], null), D3([4, 1], [3, 1], null)],
    leaf: { cell: 'fig', sz: 1.25, per: 3, col: '#ffffff', aoLo: 0.5, pj: 0.4 },
  });
}
export function pomegranate(B, lod) {
  broadleaf(B, lod, {
    seed: 83,
    trunk: { h: 0.9, r: 0.075, rTop: 0.8, gnarl: 0.12, segs: 3, stems: 4, spread: 0.4 },
    levels: [
      { n: 3, at: [0.5, 1], ang: 0.5, len: 1.7, rk: 0.7, gnarl: 0.1, up: 0.08, droop: 0.04, segs: 4 },
      { n: 3, at: [0.4, 1], ang: 0.6, len: 0.5, rk: 0.6, gnarl: 0.1, droop: 0.08, segs: 2 },
    ],
    strip: 'oak',
    barkCol: '#c9c0b4',
    detail: [D3([6, 3], [4, 4], [3, 2]), D3([4, 2], [3, 2], null), D3([3, 1], [3, 1], null)],
    leaf: { cell: 'pomegranate', sz: 0.95, per: 3, col: '#ffffff', aoLo: 0.5, pj: 0.3 },
  });
}
export function bitterOrange(B, lod) {
  broadleaf(B, lod, {
    seed: 85,
    trunk: { h: 1.15, r: 0.13, rTop: 0.8, gnarl: 0.05, segs: 3 },
    levels: [
      { n: 5, at: [0.7, 1], ang: 0.78, len: 1.9, rk: 0.6, gnarl: 0.08, up: 0.1, segs: 4 },
      { n: 3, at: [0.35, 1], ang: 0.6, len: 0.55, rk: 0.55, gnarl: 0.08, up: 0.03, segs: 2 },
    ],
    strip: 'smooth',
    barkCol: '#a8a598',
    detail: [D3([7, 3], [5, 4], [3, 2]), D3([5, 2], [3, 2], null), D3([4, 1], [3, 1], null)],
    leaf: { cell: 'orange', sz: 1.05, per: 4, col: '#ffffff', aoLo: 0.42, pj: 0.5, under: 0.4 },
  });
}

// ---------- hill forest ----------
export function aleppoPine(B, lod) {
  broadleaf(B, lod, {
    seed: 86,
    trunk: { h: 10.5, r: 0.3, rTop: 0.35, gnarl: 0.05, segs: 9, lean: [0.2, 0.06], up: 0.012 },
    levels: [
      { n: [6, 7], at: [0.6, 1], ang: 1.2, len: 0.45, rk: 0.5, gnarl: 0.14, up: 0.035, segs: 4, shorterUp: 0.5 },
      { n: 3, at: [0.4, 1], ang: 0.7, len: 0.55, rk: 0.55, gnarl: 0.1, up: 0.1, segs: 2 },
    ],
    strip: 'pine',
    barkCol: '#ffffff',
    detail: [D3([8, 9], [5, 4], [3, 2]), D3([5, 5], [4, 2], null), D3([4, 3], [3, 1], null)],
    leaf: { cell: 'pine', sz: 1.5, per: 3, col: '#ffffff', aoLo: 0.6, pj: 0.35, upBias: 0.6, from: 0.45 },
    fill: 0.62,
  });
}
export function palestineOak(B, lod) {
  broadleaf(B, lod, {
    seed: 88,
    trunk: { h: 1.2, r: 0.13, rTop: 0.75, gnarl: 0.12, segs: 3, stems: 3, spread: 0.5 },
    levels: [
      { n: 4, at: [0.5, 1], ang: 0.7, len: 1.6, rk: 0.7, gnarl: 0.12, up: 0.06, segs: 4 },
      { n: 3, at: [0.3, 1], ang: 0.65, len: 0.55, rk: 0.6, gnarl: 0.1, up: 0.03, segs: 2 },
    ],
    strip: 'oak',
    barkCol: '#d0c8be',
    detail: [D3([7, 3], [5, 4], [3, 2]), D3([5, 2], [3, 2], null), D3([4, 1], [3, 1], null)],
    leaf: { cell: 'kermes', sz: 1.1, per: 3, col: '#ffffff', aoLo: 0.4, pj: 0.55, under: 0.4 },
  });
}
export function taborOak(B, lod) {
  broadleaf(B, lod, {
    seed: 90,
    trunk: { h: 3.0, r: 0.46, rTop: 0.7, gnarl: 0.06, segs: 5, lean: [0.05, -0.04] },
    levels: [
      { n: 5, at: [0.68, 1], ang: 0.98, len: 1.45, rk: 0.6, gnarl: 0.1, up: 0.07, droop: 0.02, segs: 6 },
      { n: 3, at: [0.3, 1], ang: 0.7, len: 0.55, rk: 0.55, gnarl: 0.1, up: 0.04, segs: 3 },
      { n: 3, at: [0.3, 1], ang: 0.6, len: 0.5, rk: 0.5, gnarl: 0.08, droop: 0.05, segs: 2 },
    ],
    strip: 'oak',
    barkCol: '#e6e0d6',
    trunkBump: (t, th, l) => 1 + 0.08 * Math.sin(5 * th + l),
    detail: [D3([9, 5], [6, 6], [4, 3], [3, 2]), D3([6, 3], [4, 3], [3, 2], null), D3([5, 2], [3, 2], null, null)],
    leaf: { cell: 'tabor', sz: 1.75, per: 3, col: '#ffffff', aoLo: 0.45, pj: 0.65 },
  });
}

// ---------- high forest ----------
// horizontal plates: cards lying flat-ish, top-lit, plus a few tilted ones for thickness
function plates(B, lod, sk, cr, cell, sz, cards, tilt, o = {}) {
  const pool = leafPoints(sk, Math.ceil(cards / 2) + 8, { from: o.from ?? 0.2, jit: o.pj ?? 0.5 });
  const ao = crownAO(cr, 0.45, 0.2);
  let n = 0;
  for (let i = 0; i < pool.length && n < cards * 2; i++) {
    const p = pool[i];
    const out = new V3(p.x - cr.c.x, 0, p.z - cr.c.z);
    if (out.lengthSq() < 1e-4) out.set(1, 0, 0);
    out.normalize();
    const k = o.per ?? 2;
    for (let j = 0; j < k; j++) {
      const a = R(-0.9, 0.9);
      const u = out.clone().applyAxisAngle(UP, a);
      u.y = R(-tilt, tilt * 0.6) - (o.droop ?? 0);
      u.normalize();
      const side = new V3().crossVectors(u, UP).normalize();
      // the plate: side is horizontal, so the card lies nearly flat
      const s = sz * R(0.85, 1.15);
      const b = p.clone().addScaledVector(u, -s * 0.45);
      const sideT = side.clone().addScaledVector(UP, j === 1 ? R(0.4, 1.2) * (rnd() < 0.5 ? -1 : 1) : R(-0.15, 0.15));
      const tint = tintJ(0.07)();
      n += card(B, 'cc_leaves', cell, b, u, sideT, s, s, cr, { bend: 0.55, lift: 0.9, col: tint, ao, mirror: rnd() < 0.5 });
    }
  }
  return n;
}
// tiers: flat plates along every limb past depth 0, jittered sideways but not up or down, so the layers read with gaps
function tiers(B, sk, cr, cell, sz, cards, o = {}) {
  const ao = crownAO(cr, 0.5, 0.25);
  const limbs = sk.limbs.filter(L => L.depth >= 1);
  const pts = [];
  for (const L of limbs) {
    const m = Math.max(1, Math.round(L.len / (o.step ?? 1.4)));
    for (let k = 0; k < m; k++) {
      const t = (o.from ?? 0.3) + (1 - (o.from ?? 0.3)) * R(0, 1);
      const fi = t * (L.pts.length - 1);
      const i0 = Math.floor(fi),
        i1 = Math.min(L.pts.length - 1, i0 + 1);
      const p = L.pts[i0].clone().lerp(L.pts[i1], fi - i0);
      const j = rUnit();
      p.x += j.x * (o.hj ?? 1.2);
      p.z += j.z * (o.hj ?? 1.2);
      p.y += j.y * (o.vj ?? 0.25);
      pts.push(p);
    }
  }
  for (let i = pts.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pts[i], pts[j]] = [pts[j], pts[i]];
  }
  let n = 0;
  for (let i = 0; i < pts.length && n + 2 <= cards * 2; i++) {
    const p = pts[i];
    const out = new V3(p.x - cr.c.x, 0, p.z - cr.c.z);
    if (out.lengthSq() < 1e-4) out.set(1, 0, 0);
    out.normalize().applyAxisAngle(UP, R(-0.7, 0.7));
    const u = out.clone();
    u.y = -(o.droop ?? 0) + R(-0.06, 0.06);
    u.normalize();
    const side = new V3().crossVectors(u, UP).normalize();
    const s = sz * R(0.8, 1.2);
    const thick = rnd() < (o.thick ?? 0.3);
    const sd = thick ? side.clone().addScaledVector(UP, R(0.35, 0.8) * (rnd() < 0.5 ? -1 : 1)) : side.clone().addScaledVector(UP, R(-0.08, 0.08));
    n += card(B, 'cc_leaves', cell, p.clone().addScaledVector(u, -s * (o.sink ?? 0.5)), u, sd, s, s, cr, {
      bend: 0.5,
      lift: 1.1,
      col: tintJ(0.07)(),
      ao,
      mirror: rnd() < 0.5,
    });
  }
  return n;
}
export function lebanonCedar(B, lod) {
  // the old grove cedar, a bit heroic: 26 m, flat tiers, massive lower limbs, flat top
  const S = {
    seed: 92,
    trunk: { h: 23, r: 1.1, rTop: 0.25, gnarl: 0.04, segs: 9, lean: [0.03, 0.02], up: 0.005 },
    levels: [
      { n: [10, 11], at: [0.15, 0.96], ang: 1.3, len: 0.5, rk: 0.48, rTop: 0.3, gnarl: 0.07, up: 0.03, segs: 6, shorterUp: 0.68, flat: 0.4 },
      { n: 4, at: [0.25, 1], ang: 0.9, len: 0.42, rk: 0.5, gnarl: 0.08, up: 0.02, segs: 2, flat: 0.15 },
    ],
  };
  const sk = grow(S);
  const det = [D3([10, 9], [6, 5], [3, 2]), D3([6, 5], [4, 3], null), D3([5, 3], [3, 1], null)][lod];
  const bark = drawLimbs(B, sk, det, 'cedar', {
    col: lin('#efe9e2'),
    trunkBump: (t, th, l) => 1 + 0.1 * Math.sin(6 * th + l * 0.5) + (t < 0.08 ? 0.35 * (1 - t / 0.08) : 0),
  });
  const cards = Math.floor((TREE[lod] * 0.985 - bark) / 2);
  const cards0 = Math.floor((TREE[0] * 0.985 - countLimbs(sk, D3([10, 9], [6, 5], [3, 2]))) / 2);
  reseed(92 * 7);
  const cr = crownOf(leafPoints(sk, 400, { from: 0.15, jit: 0.6 }));
  reseed(92 + lod);
  const k = Math.min(2.2, Math.sqrt(cards0 / cards));
  tiers(B, sk, cr, 'cedar', 3.0 * k * (lod ? 0.95 : 1), cards, {
    sink: 0.5 + 0.15 * (k - 1),
    step: 0.2 * k * k,
    from: 0.2,
    hj: 1.6,
    vj: 0.35,
    thick: 0.25,
  });
}
export function cilicianFir(B, lod) {
  const S = {
    seed: 95,
    trunk: { h: 21, r: 0.38, rTop: 0.04, gnarl: 0.012, segs: 9, up: 0.0 },
    levels: [
      { n: [20, 22], at: [0.1, 0.97], ang: 1.42, len: 0.22, rk: 0.4, rTop: 0.3, gnarl: 0.05, up: -0.01, droop: 0.05, segs: 3, shorterUp: 0.85 },
      { n: 2, at: [0.3, 1], ang: 0.8, len: 0.45, rk: 0.5, gnarl: 0.06, segs: 1, flat: 0.3 },
    ],
  };
  const sk = grow(S);
  const D = [D3([8, 9], [4, 3], [3, 1]), D3([5, 6], [3, 2], null), D3([4, 4], null, null)];
  const bark = drawLimbs(B, sk, D[lod], 'cedar', { col: lin('#c8c0b8') });
  const cards = Math.floor((TREE[lod] * 0.985 - bark) / 2);
  const cards0 = Math.floor((TREE[0] * 0.985 - countLimbs(sk, D[0])) / 2);
  reseed(95 * 7);
  const cr = crownOf(leafPoints(sk, 300, { from: 0.1 }));
  reseed(95 + lod);
  const k = Math.min(2.2, Math.sqrt(cards0 / cards));
  tiers(B, sk, cr, 'fir', 1.9 * k * (lod ? 0.95 : 1), cards, {
    sink: 0.5 + 0.15 * (k - 1),
    step: 0.1 * k * k,
    from: 0.0,
    hj: 0.7,
    vj: 0.3,
    droop: 0.3,
    thick: 0.4,
  });
  // the leader at the top
  const top = sk.trunks[0].pts[sk.trunks[0].pts.length - 1];
  card(B, 'cc_leaves', 'fir', top.clone().add(new V3(0, -1.2, 0)), UP, new V3(1, 0, 0), 1.2, 2.2, null, { bend: 0.3, col: [0.9, 0.9, 0.9] });
}

// ---------- water's edge, villages and roadsides ----------
export function orientalPlane(B, lod) {
  // the old village plane, a bit heroic: 24 m, a massive mottled trunk
  broadleaf(B, lod, {
    seed: 97,
    trunk: { h: 6.8, r: 1.0, rTop: 0.68, gnarl: 0.04, segs: 6, lean: [0.03, 0.03] },
    levels: [
      { n: 5, at: [0.62, 1], ang: 0.68, len: 1.75, rk: 0.58, gnarl: 0.08, up: 0.06, segs: 7 },
      { n: 3, at: [0.3, 1], ang: 0.65, len: 0.55, rk: 0.55, gnarl: 0.09, up: 0.04, segs: 3 },
      { n: 3, at: [0.3, 1], ang: 0.6, len: 0.5, rk: 0.5, gnarl: 0.08, droop: 0.06, segs: 2 },
    ],
    strip: 'plane',
    barkCol: '#ffffff',
    trunkBump: (t, th, l) => 1 + 0.1 * Math.sin(5 * th + l * 0.6) + (t < 0.15 ? 0.3 * (1 - t / 0.15) * (0.7 + 0.3 * Math.sin(4 * th)) : 0),
    detail: [D3([10, 6], [6, 7], [4, 3], [3, 2]), D3([7, 3], [5, 4], [3, 2], null), D3([5, 2], [3, 2], null, null)],
    leaf: { cell: 'plane', sz: 2.4, per: 3, col: '#ffffff', aoLo: 0.45, pj: 0.9 },
  });
}
export function tamarisk(B, lod) {
  broadleaf(B, lod, {
    seed: 100,
    trunk: { h: 1.4, r: 0.14, rTop: 0.7, gnarl: 0.14, segs: 3, stems: 4, spread: 0.75 },
    levels: [
      { n: 4, at: [0.5, 1], ang: 0.6, len: 1.35, rk: 0.65, gnarl: 0.12, up: 0.04, droop: 0.1, segs: 4 },
      { n: 3, at: [0.4, 1], ang: 0.55, len: 0.6, rk: 0.6, gnarl: 0.1, droop: 0.18, segs: 2 },
    ],
    strip: 'oak',
    barkCol: '#c49a88',
    detail: [D3([6, 3], [4, 4], [3, 2]), D3([4, 2], [3, 2], null), D3([3, 1], [3, 1], null)],
    leaf: { cell: 'tamarisk', sz: 1.3, per: 3, col: '#ffffff', aoLo: 0.55, pj: 0.45 },
  });
}
export function sycamoreFig(B, lod) {
  broadleaf(B, lod, {
    seed: 103,
    trunk: { h: 2.3, r: 0.72, rTop: 0.7, gnarl: 0.06, segs: 4, lean: [0.06, 0] },
    levels: [
      { n: 5, at: [0.6, 1], ang: 1.08, len: 2.0, rk: 0.55, gnarl: 0.08, up: 0.06, segs: 6 },
      { n: 3, at: [0.3, 1], ang: 0.7, len: 0.55, rk: 0.55, gnarl: 0.08, up: 0.04, segs: 3 },
      { n: 3, at: [0.3, 1], ang: 0.6, len: 0.5, rk: 0.5, gnarl: 0.08, droop: 0.05, segs: 2 },
    ],
    strip: 'smooth',
    barkCol: '#efede4',
    trunkBump: (t, th) => 1 + 0.18 * Math.sin(5 * th) * (1 - t) + 0.06 * Math.sin(11 * th),
    detail: [D3([10, 4], [6, 6], [4, 3], [3, 2]), D3([7, 2], [4, 3], [3, 2], null), D3([5, 1], [3, 2], null, null)],
    leaf: { cell: 'sycamore', sz: 1.65, per: 3, col: '#ffffff', aoLo: 0.45, pj: 0.6 },
  });
}
export function christsThorn(B, lod) {
  broadleaf(B, lod, {
    seed: 108,
    trunk: { h: 1.9, r: 0.26, rTop: 0.7, gnarl: 0.08, segs: 4, lean: [-0.05, 0.05] },
    levels: [
      { n: 5, at: [0.6, 1], ang: 0.95, len: 1.55, rk: 0.6, gnarl: 0.12, up: 0.05, droop: 0.07, segs: 5 },
      { n: 3, at: [0.3, 1], ang: 0.7, len: 0.6, rk: 0.55, gnarl: 0.12, droop: 0.12, segs: 3 },
      { n: 3, at: [0.3, 1], ang: 0.6, len: 0.5, rk: 0.5, gnarl: 0.12, droop: 0.15, segs: 2 },
    ],
    strip: 'smooth',
    barkCol: '#cfc9bc',
    detail: [D3([8, 4], [5, 5], [4, 3], [3, 2]), D3([6, 2], [4, 3], [3, 2], null), D3([4, 1], [3, 2], null, null)],
    leaf: { cell: 'thorn', sz: 1.25, per: 3, col: '#ffffff', aoLo: 0.45, pj: 0.5, dirUp: 0.0 },
  });
}

// cypress: a dark spire of upright cards around a short-limbed trunk
function cypressOf(B, lod, H, R0, seed) {
  reseed(seed);
  const S = {
    seed,
    trunk: { h: H * 0.92, r: R0 * 0.09, rTop: 0.12, gnarl: 0.01, segs: 6 },
    levels: [{ n: 10, at: [0.08, 0.95], ang: 0.32, len: 0.12, rk: 0.4, up: 0.2, segs: 1 }],
  };
  const sk = grow(S);
  const D = [D3([6, 6], [3, 1]), D3([4, 3], null), D3([3, 2], null)];
  const bark = drawLimbs(B, sk, D[lod], 'cedar', { col: lin('#b8a894') });
  const cards = Math.floor((TREE[lod] * 0.985 - bark) / 2);
  const cards0 = Math.floor((TREE[0] * 0.985 - countLimbs(sk, D[0])) / 2);
  reseed(seed * 3);
  // points in a spindle: widest at ~35% of the height, a sharp point
  const prof = y => R0 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(y / H, 0.75))), 0.85) * (y < H * 0.06 ? y / (H * 0.06) : 1);
  const pts = [];
  for (let i = 0; i < 2000; i++) {
    const y = H * (0.04 + 0.94 * Math.pow(R(0, 1), 0.9));
    const a = R(0, Math.PI * 2);
    const r = prof(y) * Math.sqrt(R(0.35, 1));
    pts.push(new V3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  const cr = { c: new V3(0, H * 0.45, 0), r: new V3(R0, H * 0.55, R0) };
  const ao = crownAO(cr, 0.45, 0.15);
  reseed(seed * 5 + lod);
  const per = 2;
  const ncl = Math.floor(cards / per);
  const sz = 1.05 * Math.min(2.2, Math.sqrt(cards0 / cards)) * (lod ? 0.92 : 1) * (H / 17) ** 0.5;
  for (let i = 0; i < ncl; i++) {
    const p = pts[i];
    const out = new V3(p.x, 0, p.z).normalize();
    for (let j = 0; j < per; j++) {
      const u = UP.clone().addScaledVector(out, R(0.15, 0.45)).addScaledVector(rUnit(), 0.15).normalize();
      const s = sz * R(0.85, 1.15);
      const b = p.clone().addScaledVector(u, -s * 0.55);
      card(B, 'cc_leaves', 'cypress', b, u, rUnit(), s * 0.85, s * 1.25, cr, { bend: 0.75, col: tintJ(0.07)(), ao, lift: 0.1, mirror: rnd() < 0.5 });
    }
  }
}
export const cypressTall = (B, lod) => cypressOf(B, lod, 17, 1.35, 105);
export const cypressYoung = (B, lod) => cypressOf(B, lod, 8, 0.75, 106);

// date palm: a curved trunk of leaf bases, a crown of V-shaped drooping fronds, date bunches, a skirt of dry fronds
function palmOf(B, lod, H, seed) {
  reseed(seed);
  const segs = [10, 6, 3][lod];
  const lean = new V3(R(-1, 1), 0, R(-1, 1)).normalize().multiplyScalar(0.06);
  const pts = [],
    rad = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    pts.push(new V3(lean.x * H * t * t * 1.4, H * t, lean.z * H * t * t * 1.4));
    rad.push(0.33 * (1 - 0.18 * t) * (i === 0 ? 1.25 : 1));
  }
  tube(B, pts, rad, [9, 6, 4][lod], 'palm', { col: [1, 1, 1], vrep: 1.6 });
  const top = pts[segs].clone();
  const nF = [38, 18, 9][lod];
  const fl = 4.6 * Math.min(1, H / 13) ** 0.5;
  const uv = cellUV('cc_leaves', 'frond');
  const crr = { c: top.clone(), r: new V3(fl, fl * 0.7, fl) };
  for (let f = 0; f < nF; f++) {
    const az = f * 2.39996 + R(-0.2, 0.2);
    const t = f / nF; // young (up) to old (down)
    const el = 1.15 - 1.75 * t + R(-0.12, 0.12);
    const dry = t > 0.86 && lod === 0;
    const L = fl * R(0.85, 1.05) * (t < 0.12 ? 0.75 : 1);
    const W = L * 0.42;
    const dirH = new V3(Math.cos(az), 0, Math.sin(az));
    const side = new V3(-dirH.z, 0, dirH.x);
    const nSeg = lod === 0 ? 3 : 2;
    const planes = lod === 0 ? [-0.42, 0.42] : [0];
    for (const pl of planes) {
      let p = top.clone().add(new V3(0, -0.3, 0));
      let a = el;
      const col = dry ? lin('#c9a26a') : tintJ(0.06)();
      for (let s = 0; s < nSeg; s++) {
        const l = L / nSeg;
        const d = dirH
          .clone()
          .multiplyScalar(Math.cos(a))
          .add(new V3(0, Math.sin(a), 0));
        const q = p.clone().addScaledVector(d, l);
        const sd = side
          .clone()
          .multiplyScalar(Math.cos(pl))
          .add(new V3(0, Math.sin(pl), 0))
          .multiplyScalar(W / 2);
        const w0 = s === 0 ? 0.35 : 1,
          w1 = 1;
        const v0 = uv.vBot - ((uv.vBot - uv.vTop) * s) / nSeg,
          v1 = uv.vBot - ((uv.vBot - uv.vTop) * (s + 1)) / nSeg;
        const P = [
          p.clone().addScaledVector(sd, -w0),
          p.clone().addScaledVector(sd, w0),
          q.clone().addScaledVector(sd, w1),
          q.clone().addScaledVector(sd, -w1),
        ];
        const um = (uv.u0 + uv.u1) / 2,
          uh = (uv.u1 - uv.u0) / 2;
        const UV = [
          [um - uh * w0, v0],
          [um + uh * w0, v0],
          [um + uh * w1, v1],
          [um - uh * w1, v1],
        ];
        const fn = new V3().crossVectors(sd, d).normalize();
        const N = P.map(pp => {
          const o = pp.clone().sub(crr.c);
          o.y = o.y * 0.6 + fl * 0.5;
          o.normalize();
          const ff = fn.dot(o) < 0 ? fn.clone().negate() : fn.clone();
          return ff.multiplyScalar(0.35).addScaledVector(o, 0.65).normalize();
        });
        const k = 0.75 + 0.25 * Math.min(1, (s + 1) / nSeg);
        const C4 = P.map(() => [col[0] * k, col[1] * k, col[2] * k]);
        quad(B, 'cc_leaves', P, N, UV, C4);
        p = q;
        a -= 0.32 + 0.25 * t;
      }
    }
  }
  // date bunches hanging under the crown (bark sheet, tinted)
  if (lod < 2) {
    const nb = lod === 0 ? 5 : 3;
    for (let b = 0; b < nb; b++) {
      const az = b * 1.9 + 0.4;
      const p0 = top.clone().add(new V3(Math.cos(az) * 0.35, -0.5, Math.sin(az) * 0.35));
      const p1 = p0.clone().add(new V3(Math.cos(az) * 0.5, -1.0, Math.sin(az) * 0.5));
      tube(B, [p0, p1.clone().lerp(p0, 0.35), p1], [0.16, 0.22, 0.02], lod ? 4 : 6, 'palm', { col: lin(lod ? '#c87a2a' : '#d9862e'), vrep: 0.5 });
    }
  }
}
export const datePalm = (B, lod) => palmOf(B, lod, 14, 107);
export const datePalmYoung = (B, lod) => palmOf(B, lod, 6.5, 108);

// ---------- 2. water's edge and shrubs ----------
export function oleander(B, lod) {
  broadleaf(B, lod, {
    seed: 99,
    trunk: { h: 1.5, r: 0.045, rTop: 0.7, gnarl: 0.06, segs: 3, stems: 8, spread: 0.85 },
    levels: [{ n: 3, at: [0.5, 1], ang: 0.4, len: 0.9, rk: 0.8, gnarl: 0.08, up: 0.05, droop: 0.06, segs: 3 }],
    strip: 'smooth',
    barkCol: '#a8ae98',
    detail: [D3([5, 3], [3, 3]), D3([3, 2], null), D3([3, 1], null)],
    leaf: { sheet: 'cc_ground', cell: 'oleander', sz: 1.0, per: 3, col: '#ffffff', aoLo: 0.5, pj: 0.3, from: 0.3 },
  });
}
export function mastic(B, lod) {
  broadleaf(B, lod, {
    seed: 110,
    trunk: { h: 0.35, r: 0.06, rTop: 0.8, gnarl: 0.15, segs: 2, stems: 8, spread: 1.6 },
    levels: [{ n: 3, at: [0.5, 1], ang: 0.6, len: 3.0, rk: 0.7, gnarl: 0.12, up: 0.08, segs: 3 }],
    strip: 'oak',
    barkCol: '#9a7a6a',
    detail: [D3([4, 2], [3, 2]), D3([3, 1], null), D3([3, 1], null)],
    leaf: { sheet: 'cc_ground', cell: 'mastic', sz: 0.95, per: 3, col: '#ffffff', aoLo: 0.52, pj: 0.4, from: 0.15, under: 0.5 },
  });
}
export function broom(B, lod) {
  broadleaf(B, lod, {
    seed: 113,
    trunk: { h: 0.4, r: 0.04, rTop: 0.8, gnarl: 0.1, segs: 2, stems: 6, spread: 0.6 },
    levels: [{ n: 3, at: [0.6, 1], ang: 0.35, len: 3.2, rk: 0.7, gnarl: 0.06, up: 0.1, segs: 3 }],
    strip: 'cane',
    barkCol: '#9aa87a',
    detail: [D3([4, 2], [3, 2]), D3([3, 1], null), D3([3, 1], null)],
    leaf: { sheet: 'cc_ground', cell: 'broom', sz: 1.0, per: 3, col: '#ffffff', aoLo: 0.55, pj: 0.25, from: 0.3, upBias: 0.9, out: 0.4 },
  });
}
// giant reed: a clump of canes with two ranks of drooping blades
export function giantReed(B, lod) {
  reseed(101);
  const n = [26, 12, 6][lod];
  const sides = [4, 3, 3][lod],
    segs = [3, 2, 1][lod];
  const canes = [];
  for (let i = 0; i < 26; i++) {
    const a = R(0, 6.28),
      r = Math.sqrt(R(0, 1)) * 0.9;
    const base = new V3(Math.cos(a) * r, 0, Math.sin(a) * r);
    const h = R(3.6, 5.0);
    const lean = new V3(base.x, 0, base.z).multiplyScalar(R(0.05, 0.12)).add(new V3(R(-0.05, 0.05), 0, R(-0.05, 0.05)));
    canes.push({ base, h, lean });
  }
  const cr = { c: new V3(0, 3, 0), r: new V3(1.8, 2.2, 1.8) };
  const ao = crownAO(cr, 0.55, 0.2);
  let tris = 0;
  for (let i = 0; i < n; i++) {
    const { base, h, lean } = canes[i];
    const pts = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      pts.push(base.clone().add(new V3(lean.x * h * t * t * 2, h * t, lean.z * h * t * t * 2)));
    }
    tris += tube(
      B,
      pts,
      pts.map((_, s) => 0.022 * (1 - 0.5 * (s / segs))),
      sides,
      'cane',
      { col: [1, 1, 1], vrep: 2 }
    );
  }
  const cards = Math.floor((TREE[lod] * 0.985 - tris) / 2);
  reseed(102 + lod);
  const perCane = Math.max(1, Math.floor(cards / n));
  const k = lod ? Math.sqrt((26 * 9) / (n * perCane)) * 0.85 : 1;
  for (let i = 0; i < n; i++) {
    const { base, h, lean } = canes[i];
    for (let j = 0; j < perCane; j++) {
      const t = 0.3 + 0.7 * ((j + R(0, 1)) / perCane);
      const p = base.clone().add(new V3(lean.x * h * t * t * 2, h * t, lean.z * h * t * t * 2));
      const sz = 1.05 * k * (1.1 - 0.4 * t);
      const u = UP.clone().addScaledVector(rUnit(), 0.25).normalize();
      card(B, 'cc_ground', 'reed', p.clone().addScaledVector(u, -sz * 0.5), u, rUnit(), sz * 0.9, sz * 1.1, cr, {
        bend: 0.6,
        col: tintJ(0.06)(),
        ao,
        mirror: rnd() < 0.5,
      });
    }
  }
}

// small plants (props budget): card mounds and clumps
function mound(B, lod, o) {
  reseed(o.seed);
  const n = Math.floor(((o.budget || PROP)[lod] * 0.97 - (o.bark ? o.bark(B, lod) : 0)) / 2);
  const cr = { c: new V3(0, o.h * 0.4, 0), r: new V3(o.w / 2, o.h * 0.6, o.w / 2) };
  const ao = crownAO(cr, o.aoLo ?? 0.5, 0.2);
  const n0 = Math.floor(((o.budget || PROP)[0] * 0.97) / 2);
  const k = Math.min(1.8, Math.sqrt(n0 / n)) * (lod ? 0.9 : 1);
  for (let i = 0; i < n; i++) {
    const cell = Array.isArray(o.cell) ? o.cell[i % o.cell.length] : o.cell;
    let p, u;
    if (o.vertical) {
      // a clump: bases near the middle, cards standing and leaning out
      const a = R(0, 6.283),
        r = Math.sqrt(R(0, 1)) * o.w * 0.35;
      p = new V3(Math.cos(a) * r, 0, Math.sin(a) * r);
      u = UP.clone()
        .addScaledVector(new V3(Math.cos(a), 0, Math.sin(a)), R(0.1, o.lean ?? 0.4))
        .normalize();
    } else {
      // a mound: cards over a dome, facing out
      const a = R(0, 6.283),
        el = Math.asin(R(0.05, 1));
      const e = new V3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
      p = new V3(e.x * o.w * 0.5 * R(0.55, 0.95), e.y * o.h * R(0.5, 0.9), e.z * o.w * 0.5 * R(0.55, 0.95));
      u = e.clone().addScaledVector(UP, 0.6).addScaledVector(rUnit(), 0.3).normalize();
    }
    const s = o.sz * k * R(0.85, 1.15);
    const b = o.vertical ? p : p.clone().addScaledVector(u, -s * 0.5);
    if (b.y < 0) b.y = 0;
    card(B, o.sheet || 'cc_ground', cell, b, u, rUnit(), s * (o.wk ?? 1), s * (o.hk ?? 1), cr, {
      bend: o.bend ?? 0.65,
      col: tintJ(0.07)(),
      ao,
      mirror: rnd() < 0.5,
      lift: 0.4,
    });
  }
}
export const rockrose = (B, lod) => mound(B, lod, { seed: 112, w: 1.0, h: 0.8, sz: 0.55, cell: 'rockrose' });
export const thornyBurnet = (B, lod) => mound(B, lod, { seed: 114, w: 0.8, h: 0.5, sz: 0.42, cell: 'burnet', aoLo: 0.6 });
export const garrigue = (B, lod) =>
  mound(B, lod, { seed: 111, w: 1.6, h: 0.6, sz: 0.5, cell: ['burnet', 'thyme', 'burnet', 'rockrose', 'thyme'], aoLo: 0.55 });
export function caper(B, lod) {
  // a tuft growing out of a wall joint (place its back against the wall, origin under the tuft): stems arch out and droop
  reseed(119);
  const n = Math.floor((PROP[lod] * 0.97) / 2);
  const ctr = new V3(0, 0.75, 0.1);
  const cr = { c: ctr.clone(), r: new V3(0.8, 0.7, 0.5) };
  const ao = crownAO(cr, 0.55, 0.3);
  const k = Math.min(1.8, Math.sqrt(Math.floor((PROP[0] * 0.97) / 2) / n)) * (lod ? 0.9 : 1);
  for (let i = 0; i < n; i++) {
    const a = R(-1.4, 1.4),
      el = R(-0.9, 1.0);
    const e = new V3(Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el));
    const s = 0.55 * k * R(0.85, 1.15);
    const b = ctr.clone().addScaledVector(e, R(0.05, 0.25));
    // the cell hangs from its top edge: the card's up runs from the tip back to the joint
    const u = e.clone().multiplyScalar(-1).addScaledVector(UP, 0.9).normalize();
    const base = b.clone().addScaledVector(u, -s);
    if (base.y < 0) base.y = 0;
    card(B, 'cc_ground', 'caper', base, u, rUnit(), s, s, cr, { bend: 0.7, col: tintJ(0.06)(), ao, mirror: rnd() < 0.5, lift: 0.3 });
  }
}
export const grassClump = (B, lod) =>
  mound(B, lod, { seed: 116, w: 0.9, h: 0.6, sz: 0.62, cell: 'grass', vertical: true, lean: 0.5, bend: 0.5, aoLo: 0.65 });
export const dryGrassClump = (B, lod) =>
  mound(B, lod, { seed: 121, w: 0.9, h: 0.6, sz: 0.66, cell: 'drygrass', vertical: true, lean: 0.6, bend: 0.5, aoLo: 0.7 });
export const anemonePatch = (B, lod) =>
  mound(B, lod, { seed: 117, w: 2.6, h: 0.35, sz: 0.38, cell: ['anemone', 'grass', 'anemone'], vertical: true, lean: 0.25, bend: 0.5, aoLo: 0.7 });
export const seaSquill = (B, lod) =>
  mound(B, lod, {
    seed: 118,
    w: 0.7,
    h: 1.2,
    sz: 1.1,
    cell: ['squill', 'squill', 'drygrass'],
    vertical: true,
    lean: 0.12,
    bend: 0.4,
    aoLo: 0.75,
    wk: 0.8,
  });

// ---------- 4. crops ----------
// a field patch: crossed cards on a jittered grid
function field(B, lod, o) {
  reseed(o.seed);
  const n = Math.floor(((o.budget || TREE)[lod] * 0.97) / 2);
  const pairs = Math.floor(n / 2);
  const side = Math.max(1, Math.round(Math.sqrt(pairs)));
  const step = o.w / side;
  const cr = { c: new V3(0, o.h * 0.4, 0), r: new V3(o.w, o.h, o.w) };
  for (let i = 0; i < side; i++)
    for (let j = 0; j < side; j++) {
      const p = new V3(-o.w / 2 + (i + 0.5 + R(-0.3, 0.3)) * step, 0, -o.w / 2 + (j + 0.5 + R(-0.3, 0.3)) * step);
      const a = R(0, 3.14);
      const w = Math.max(step * 1.5, o.minW || 0),
        h = o.h * R(0.85, 1.1);
      for (const da of [0, Math.PI / 2]) {
        const sd = new V3(Math.cos(a + da), 0, Math.sin(a + da));
        const u = UP.clone()
          .addScaledVector(rUnit(), o.lean ?? 0.05)
          .normalize();
        card(B, 'cc_ground', o.cell, p, u, sd, w, h, null, {
          bend: 0.55,
          out: UP,
          col: tintJ(0.06)(),
          ao: q => 0.72 + 0.28 * Math.min(1, q.y / o.h),
          mirror: rnd() < 0.5,
        });
      }
    }
}
export const wheatField = (B, lod) => field(B, lod, { seed: 128, w: 4, h: 1.0, cell: 'wheat' });
export const stubbleField = (B, lod) => field(B, lod, { seed: 129, w: 4, h: 0.32, cell: 'stubble', budget: PROP });
export function sugarCane(B, lod) {
  // an irrigated stand, 4 x 3 m: clumps of canes in rows, long arching leaves at the tops
  reseed(126);
  const clumps = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) clumps.push(new V3(-1.5 + c + R(-0.15, 0.15), 0, -1 + r + R(-0.15, 0.15)));
  const cr = { c: new V3(0, 2.2, 0), r: new V3(2.4, 2, 2) };
  const ao = crownAO(cr, 0.5, 0.2);
  let tris = 0;
  const canes = [];
  for (const cp of clumps)
    for (let k = 0; k < 5; k++) {
      const base = cp.clone().add(new V3(R(-0.18, 0.18), 0, R(-0.18, 0.18)));
      const h = R(2.6, 3.4);
      const lean = new V3(R(-0.08, 0.08), 0, R(-0.08, 0.08));
      canes.push({ base, h, lean });
    }
  const nC = [60, 24, 12][lod];
  for (let i = 0; i < nC && lod < 2; i++) {
    const { base, h, lean } = canes[i];
    const pts = [base, base.clone().add(new V3(lean.x * h * 0.5, h * 0.5, lean.z * h * 0.5)), base.clone().add(new V3(lean.x * h, h, lean.z * h))];
    tris += tube(B, lod ? [pts[0], pts[2]] : pts, lod ? [0.025, 0.02] : [0.028, 0.025, 0.02], 3, 'cane', { col: lin('#c8c890'), vrep: 1.6 });
  }
  const cards = Math.floor((TREE[lod] * 0.985 - tris) / 2);
  reseed(127 + lod);
  const per = Math.floor(cards / nC);
  const k = lod ? Math.sqrt((60 * 8) / (nC * per)) * 0.85 : 1;
  for (let i = 0; i < nC; i++) {
    const { base, h, lean } = canes[i];
    for (let j = 0; j < per; j++) {
      const t = j < per * 0.6 ? R(0.75, 1.0) : R(0.25, 0.75);
      const p = base.clone().add(new V3(lean.x * h * t, h * t, lean.z * h * t));
      const sz = 1.2 * k * (t > 0.7 ? 1 : 0.8);
      const u = UP.clone().addScaledVector(rUnit(), 0.35).normalize();
      card(B, 'cc_ground', 'cane', p.clone().addScaledVector(u, -sz * 0.3), u, rUnit(), sz, sz, cr, {
        bend: 0.6,
        col: tintJ(0.06)(),
        ao,
        mirror: rnd() < 0.5,
      });
    }
  }
}
// a bush vine: a gnarled low stock with arms and a mound of leaves and grapes
function vineAt(B, lod, at, seed, budget) {
  const S = {
    seed,
    trunk: { h: 0.55, r: 0.06, rTop: 0.8, gnarl: 0.25, segs: 3, lean: [R(-0.2, 0.2), R(-0.2, 0.2)] },
    levels: [{ n: [3, 4], at: [0.75, 1], ang: 1.0, len: 1.0, rk: 0.7, gnarl: 0.25, up: 0.1, segs: 2 }],
  };
  const sk = grow(S);
  for (const L of sk.limbs) for (const p of L.pts) p.add(at);
  const D = [D3([5, 3], [3, 2]), D3([3, 2], [3, 1]), D3([3, 1], null)];
  const bark = drawLimbs(B, sk, D[lod], 'oak', { col: lin('#b8a090') });
  const cards = Math.floor((budget - bark) / 2);
  const cr = { c: at.clone().add(new V3(0, 0.75, 0)), r: new V3(0.8, 0.6, 0.8) };
  const ao = crownAO(cr, 0.5, 0.35);
  for (let i = 0; i < cards; i++) {
    const a = R(0, 6.283),
      el = Math.asin(R(-0.2, 1));
    const e = new V3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
    const p = cr.c.clone().add(new V3(e.x * cr.r.x * R(0.4, 0.95), e.y * cr.r.y * R(0.4, 0.95), e.z * cr.r.z * R(0.4, 0.95)));
    const s = 0.55 * Math.sqrt(Math.max(1, (budget > 300 ? 150 : 150) / cards)) * R(0.85, 1.15);
    const u = e.clone().addScaledVector(UP, 0.5).normalize();
    card(B, 'cc_ground', 'vine', p.clone().addScaledVector(u, -s * 0.5), u, rUnit(), s, s, cr, {
      bend: 0.65,
      col: tintJ(0.07)(),
      ao,
      mirror: rnd() < 0.5,
    });
  }
}
export const bushVine = (B, lod) => vineAt(B, lod, new V3(), 123, PROP[lod] * 0.97);
export function vineyardRow(B, lod) {
  // 8 m of bush vines, 1.35 m apart (a terrace row)
  for (let i = 0; i < 6; i++) {
    reseed(125 + i * 11);
    vineAt(B, lod, new V3(-3.4 + i * 1.35 + R(-0.1, 0.1), 0, R(-0.08, 0.08)), 125 + i * 11, (TREE[lod] * 0.97) / 6);
  }
}
export function pergolaVine(B, lod) {
  // a courtyard pergola of rough poles (3 x 2.6 m, 2.4 m high) with an old vine climbing one post and spreading over the top
  reseed(124);
  const H = 2.45;
  let tris = 0;
  const posts = [new V3(-1.5, 0, -1.3), new V3(1.5, 0, -1.3), new V3(-1.5, 0, 1.3), new V3(1.5, 0, 1.3)];
  const ps = lod === 2 ? 3 : 5;
  for (const p of posts)
    tris += tube(B, [p, p.clone().add(new V3(R(-0.04, 0.04), H, R(-0.04, 0.04)))], [0.07, 0.06], ps, 'oak', { col: lin('#c8b8a8') });
  for (const z of [-1.3, 1.3]) tris += tube(B, [new V3(-1.75, H, z), new V3(1.75, H + 0.02, z)], [0.065, 0.06], ps, 'oak', { col: lin('#c8b8a8') });
  if (lod < 2)
    for (let i = 0; i < 6; i++)
      tris += tube(
        B,
        [new V3(-1.5 + i * 0.6, H + 0.1, -1.55), new V3(-1.5 + i * 0.6 + R(-0.05, 0.05), H + 0.1, 1.55)],
        [0.035, 0.03],
        lod ? 3 : 4,
        'oak',
        { col: lin('#bba898') }
      );
  // the vine: a twisting stock up the front-left post, then arms along the top
  const vp = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    vp.push(new V3(-1.5 + 0.12 * Math.cos(t * 9), H * t + 0.02, 1.3 + 0.12 * Math.sin(t * 9)));
  }
  tris += tube(
    B,
    lod ? vp.filter((_, i) => i % 2 === 0) : vp,
    (lod ? vp.filter((_, i) => i % 2 === 0) : vp).map((_, i, a) => 0.08 - 0.03 * (i / (a.length - 1))),
    lod ? 4 : 6,
    'oak',
    { col: lin('#a89080') }
  );
  if (lod < 2)
    for (const end of [new V3(1.3, H + 0.18, 1.0), new V3(0.6, H + 0.18, -1.1), new V3(-1.2, H + 0.18, -1.0)])
      tris += tube(
        B,
        [
          vp[8],
          vp[8]
            .clone()
            .lerp(end, 0.5)
            .add(new V3(0, 0.1, 0)),
          end,
        ],
        [0.05, 0.035, 0.02],
        lod ? 3 : 4,
        'oak',
        { col: lin('#a89080') }
      );
  const cards = Math.floor((TREE[lod] * 0.985 - tris) / 2);
  const cr = { c: new V3(0, H, 0), r: new V3(1.9, 0.6, 1.6) };
  const ao = crownAO(cr, 0.55, 0.5);
  reseed(124 + lod);
  const k = Math.sqrt(1200 / cards) * (lod ? 0.9 : 1);
  for (let i = 0; i < cards; i++) {
    let p, u;
    if (i % 9 === 8) {
      // hanging shoots with bunches along the edges and down the stock
      const t = R(0, 1);
      p =
        rnd() < 0.5
          ? vp[Math.floor(t * 8)].clone().add(new V3(R(-0.2, 0.2), 0, R(-0.2, 0.2)))
          : new V3(R(-1.7, 1.7), H - R(0, 0.5), rnd() < 0.5 ? -1.4 : 1.4);
      u = UP.clone().addScaledVector(rUnit(), 0.4).normalize();
    } else {
      p = new V3(R(-1.75, 1.75), H + R(0.05, 0.4), R(-1.5, 1.5));
      u = new V3(R(-1, 1), R(0.1, 0.6), R(-1, 1)).normalize();
    }
    const s = 0.62 * k * R(0.85, 1.15);
    card(B, 'cc_ground', 'vine', p.clone().addScaledVector(u, -s * 0.5), u, rUnit(), s, s, cr, {
      bend: 0.6,
      col: tintJ(0.07)(),
      ao,
      mirror: rnd() < 0.5,
      lift: 0.6,
    });
  }
}
