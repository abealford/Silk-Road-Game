#!/usr/bin/env python3
"""Crusader coast (region 7), batch 2: the shared painted plant sheets.

    python3 tools/textures/crusader_coast_plants.py   -> models/textures/crusader_coast/cc_bark_*, cc_leaves_*, cc_ground_* (+ sheets.json)

Three sheets, 1024 px, painted by script (CC0, by Claude), each with a relief (normal) map (OpenGL, green up):
  cc_bark    8 bark strips, 128 px wide, each tiling upward and around its own column (olive, pine, cedar/fir, plane,
             smooth fig grey, palm leaf bases, oak/carob, cane)
  cc_leaves  4 x 4 cells of tree foliage with alpha (olive, carob, fig, pomegranate, bitter orange, Aleppo pine, evergreen
             oak, Tabor oak, cedar plate, fir, cypress, plane, sycamore fig, tamarisk, Christ's thorn, palm frond)
  cc_ground  4 x 4 cells of shrubs, ground and crops with alpha (grass, dry grass, giant reed, wheat, stubble, sugar cane,
             vine, oleander, mastic, rockrose, broom, thorny burnet, thyme and sage, anemone, sea squill, caper)
Leaves are painted one by one (shape, midrib, light tip, darker base, the far side of the fold darker, back leaves
darker), each a small dome in the height map, so the relief map bends light across every leaf. Cells are painted at 2x
and filtered down; colour bleeds into the transparent parts so mip levels don't show dark fringes.
"""
import json
import math
import os

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'models', 'textures', 'crusader_coast')
S = 1024
SS = 2  # supersampling
rng = np.random.default_rng(1272)
R = lambda a, b: float(rng.uniform(a, b))


def hexc(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def jit(c, d=0.08, h=0.03):
    c = np.array(c, float) * (1 + R(-d, d))
    c = c + np.array([1, 0, -1]) * R(-h, h) * c.mean()
    return np.clip(c, 0, 1)


def mix(a, b, t):
    return np.array(a) * (1 - t) + np.array(b) * t


def normal_from(h, k, wrap=True):
    mode = 'wrap' if wrap else 'nearest'
    gx = ndimage.correlate1d(h, [-0.5, 0, 0.5], axis=1, mode=mode) * k
    gy = ndimage.correlate1d(h, [-0.5, 0, 0.5], axis=0, mode=mode) * k
    n = np.stack([-gx, gy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


# =====================================================================================================================
# Foliage cells: a Cell is a canvas (colour, height, alpha, depth) on which leaves, twigs, needles and fruit are painted
# =====================================================================================================================
class Cell:
    def __init__(self, n):
        self.n = n
        self.col = np.zeros((n, n, 3))
        self.h = np.zeros((n, n))
        self.a = np.zeros((n, n))

    def _box(self, x0, y0, x1, y1):
        n = self.n
        i0, i1 = max(0, int(math.floor(min(y0, y1))) - 1), min(n, int(math.ceil(max(y0, y1))) + 2)
        j0, j1 = max(0, int(math.floor(min(x0, x1))) - 1), min(n, int(math.ceil(max(x0, x1))) + 2)
        if i0 >= i1 or j0 >= j1:
            return None
        yy, xx = np.mgrid[i0:i1, j0:j1].astype(float)
        return i0, i1, j0, j1, xx + 0.5, yy + 0.5

    def put(self, sl, m, col, hgt, lift=0.0):
        """Paint mask m (0..1) with colour col (HxWx3) and height hgt over what is there (a leaf in front)."""
        i0, i1, j0, j1 = sl
        mm = m[..., None]
        self.col[i0:i1, j0:j1] = self.col[i0:i1, j0:j1] * (1 - mm) + col * mm
        hh = self.h[i0:i1, j0:j1]
        self.h[i0:i1, j0:j1] = np.where(m > 0.5, np.maximum(hh * 0.6 + lift, hgt + lift), hh)
        self.a[i0:i1, j0:j1] = np.maximum(self.a[i0:i1, j0:j1], m)

    # a leaf: petiole base at (x, y), pointing at angle ang (radians, 0 = up the cell), length L, half-width W (px)
    def leaf(self, x, y, ang, L, W, col, shape='lance', shade=1.0, vein=1.12, lobes=0, fold=0.12, spec=0.0):
        ca, sa = math.sin(ang), -math.cos(ang)  # direction along the leaf in image coords (y down)
        ex, ey = x + ca * L, y + sa * L
        r = max(L, W) + 2
        b = self._box(min(x, ex) - W - 2, min(y, ey) - W - 2, max(x, ex) + W + 2, max(y, ey) + W + 2)
        if b is None:
            return
        i0, i1, j0, j1, xx, yy = b
        dx, dy = xx - x, yy - y
        u = (dx * ca + dy * sa) / L  # along, 0 at the base
        v = (-dx * sa + dy * ca) / max(W, 0.5)  # across, -1..1
        uc = np.clip(u, 0, 1)
        if shape == 'lance':
            hw = np.sin(np.pi * uc) ** 0.75 * (1 - 0.25 * uc)
        elif shape == 'ovate':
            hw = np.sqrt(np.clip(np.sin(np.pi * uc ** 0.85), 0, 1))
        elif shape == 'round':
            hw = np.sqrt(np.clip(1 - (2 * uc - 1) ** 2, 0, 1))
        elif shape == 'holly':
            hw = np.sqrt(np.clip(np.sin(np.pi * uc ** 0.9), 0, 1)) * (0.86 + 0.14 * np.abs(np.sin(uc * np.pi * 5)))
        elif shape == 'oaklobe':
            hw = np.sqrt(np.clip(np.sin(np.pi * uc ** 0.8), 0, 1)) * (0.7 + 0.3 * np.abs(np.sin(uc * np.pi * (lobes or 5))))
        elif shape == 'blade':
            hw = np.clip(1 - uc, 0, 1) ** 0.6 * np.clip(uc * 8, 0, 1)
        elif shape == 'needle':
            hw = np.ones_like(uc) * np.clip((1 - uc) * 6, 0, 1)
        else:
            hw = np.sin(np.pi * uc)
        d = np.abs(v) - hw
        # anti-aliased edge, in pixels
        m = np.clip(0.5 - d * max(W, 0.5) / 1.0, 0, 1) * np.clip(u * L + 0.5, 0, 1) * np.clip((1 - u) * L + 0.5, 0, 1)
        if m.max() <= 0:
            return
        col = np.array(col, float)
        t = (0.8 + 0.28 * uc) * shade
        side = np.where(v > 0, 1 - fold, 1.0)
        edge = 1 - 0.18 * np.clip(1 - (hw - np.abs(v)) * 4, 0, 1)
        c = col[None, None, :] * (t * side * edge)[..., None]
        if vein:
            vm = np.clip(1 - np.abs(v) / 0.09, 0, 1) * (uc < 0.92)
            c = c * (1 + (vein - 1) * vm)[..., None]
        if spec:
            c = c + spec * np.clip(1 - np.abs(v + 0.35) / 0.3, 0, 1)[..., None] * uc[..., None]
        noise = rng.normal(0, 0.025, m.shape)[..., None]
        c = np.clip(c * (1 + noise), 0, 1)
        hgt = np.sqrt(np.clip(1 - (v / np.maximum(hw, 0.05)) ** 2, 0, 1)) * 0.55 + 0.25 * uc - (0.12 if vein else 0) * (np.abs(v) < 0.06)
        self.put((i0, i1, j0, j1), m, c, hgt * 0.6)

    # a palmate (lobed) leaf: fig, plane, vine; centre (petiole tip) at (x, y), radius Rr, facing ang
    def palm_leaf(self, x, y, ang, Rr, col, lobes=5, depth=0.45, shade=1.0, sharp=1.0):
        b = self._box(x - Rr - 2, y - Rr - 2, x + Rr + 2, y + Rr + 2)
        if b is None:
            return
        i0, i1, j0, j1, xx, yy = b
        dx, dy = xx - x, yy - y
        rr = np.hypot(dx, dy) / Rr
        th = np.arctan2(dx, -dy) - ang  # 0 = along ang
        th = (th + np.pi) % (2 * np.pi) - np.pi
        spread = np.pi * 0.8
        # lobes: pointed fingers around the centre (the middle lobe longest), over a round core
        rmax = np.full(th.shape, 0.42 - 0.12 * depth)
        for k in range(lobes):
            phi = (k - (lobes - 1) / 2) / max(1, (lobes - 1) / 2) * spread * 0.78
            Lk = 1.0 - 0.32 * abs(phi) / spread
            wk = spread / lobes * (1.15 + 0.6 * (1 - depth))
            dth = np.abs(th - phi)
            prof = np.clip(1 - dth / wk, 0, 1) ** (0.55 * sharp)
            rmax = np.maximum(rmax, Lk * prof * (1 + 0.06 * np.sin(rr * 40 + k)) )
        rmax = rmax * (np.abs(th) < spread * 1.05)
        d = rr - rmax
        m = np.clip(0.5 - d * Rr, 0, 1)
        if m.max() <= 0:
            return
        col = np.array(col, float)
        # veins radiate from the centre to each lobe tip
        step = 2 * spread * 0.78 / max(1, lobes - 1)
        off = (lobes - 1) / 2 * step
        phi = np.clip(np.round((th + off) / step), 0, lobes - 1) * step - off
        veinm = np.clip(1 - np.abs(th - phi) * rr * Rr / 1.4, 0, 1) * (rr < 0.85)
        t = (0.82 + 0.25 * rr) * shade * (1 - 0.1 * (th > 0))
        c = col[None, None, :] * t[..., None] * (1 + 0.12 * veinm)[..., None]
        c = np.clip(c * (1 + rng.normal(0, 0.02, m.shape))[..., None], 0, 1)
        hgt = (0.45 + 0.35 * rr - 0.1 * veinm) * 0.6
        self.put((i0, i1, j0, j1), m, c, hgt)

    # a stroke (twig, stem, needle, rachis): from p0 to p1, widths w0 -> w1
    def stroke(self, p0, p1, w0, w1, col, hgt=0.3, shade=True):
        x0, y0 = p0
        x1, y1 = p1
        wm = max(w0, w1)
        b = self._box(min(x0, x1) - wm - 1, min(y0, y1) - wm - 1, max(x0, x1) + wm + 1, max(y0, y1) + wm + 1)
        if b is None:
            return
        i0, i1, j0, j1, xx, yy = b
        vx, vy = x1 - x0, y1 - y0
        L2 = vx * vx + vy * vy + 1e-9
        t = np.clip(((xx - x0) * vx + (yy - y0) * vy) / L2, 0, 1)
        px, py = x0 + t * vx, y0 + t * vy
        dist = np.hypot(xx - px, yy - py)
        w = w0 + (w1 - w0) * t
        m = np.clip(w - dist + 0.5, 0, 1)
        if m.max() <= 0:
            return
        across = np.clip(dist / np.maximum(w, 0.3), 0, 1)
        sgn = np.sign((xx - px) * (-vy) + (yy - py) * vx)
        c = np.array(col, float)[None, None, :] * ((1 - 0.35 * across * (sgn > 0)) if shade else 1)[..., None]
        self.put((i0, i1, j0, j1), m, c, hgt * np.sqrt(1 - across ** 2) * 0.6 + 0.05)

    def curve(self, pts, w0, w1, col, hgt=0.3):
        n = len(pts) - 1
        for i in range(n):
            self.stroke(pts[i], pts[i + 1], w0 + (w1 - w0) * i / n, w0 + (w1 - w0) * (i + 1) / n, col, hgt)

    def ball(self, x, y, r, col, hl=0.35):
        b = self._box(x - r - 1, y - r - 1, x + r + 1, y + r + 1)
        if b is None:
            return
        i0, i1, j0, j1, xx, yy = b
        dx, dy = (xx - x) / r, (yy - y) / r
        rr = np.hypot(dx, dy)
        m = np.clip((1 - rr) * r + 0.5, 0, 1)
        z = np.sqrt(np.clip(1 - rr ** 2, 0, 1))
        lit = np.clip(0.55 + 0.45 * (-dx * 0.4 - dy * 0.7 + z * 0.6), 0, 1.3)
        c = np.array(col, float)[None, None, :] * lit[..., None]
        c = c + hl * np.clip(1 - np.hypot(dx + 0.35, dy + 0.4) / 0.35, 0, 1)[..., None]
        self.put((i0, i1, j0, j1), m, np.clip(c, 0, 1), z * 0.8)

    def petals(self, x, y, r, n, col, centre, ang0=0.0, cup=0.0, pw=0.5):
        for k in range(n):
            a = ang0 + 2 * math.pi * k / n
            self.leaf(x, y, a, r, r * pw, jit(col, 0.05), shape='ovate', vein=1.04, fold=0.06 + cup)
        if centre is not None:
            self.ball(x, y, r * 0.28, centre, 0.1)

    def done(self, bleed=True):
        """Filter down by SS and return (rgba uint8, height)."""
        n = self.n // SS
        col = self.col.reshape(n, SS, n, SS, 3)
        a = self.a.reshape(n, SS, n, SS)
        h = self.h.reshape(n, SS, n, SS).mean(axis=(1, 3))
        aw = a.sum(axis=(1, 3))
        cw = (col * a[..., None]).sum(axis=(1, 3)) / np.maximum(aw, 1e-6)[..., None]
        al = a.mean(axis=(1, 3))
        if bleed:
            inside = al > 0.35
            if inside.any():
                _, (iy, ix) = ndimage.distance_transform_edt(~inside, return_indices=True)
                cw = np.where(inside[..., None], cw, cw[iy, ix])
        return cw, al, h


# --------------------------------------------------- tree foliage ---------------------------------------------------
N = S // 4 * SS  # cell size at 2x (512)
C = N / 2


def spray(cell, base, tip, twig_col, leaf_fn, n_leaves, twig_w=2.2, sub=0, curl=0.0):
    """A twig from base to tip with leaves along it (leaf_fn(x, y, ang, t, side))."""
    (x0, y0), (x1, y1) = base, tip
    mx, my = (x0 + x1) / 2 + curl * (y1 - y0) * 0.15, (y0 + y1) / 2 - curl * (x1 - x0) * 0.15
    pts = [(x0 + (mx - x0) * t * 2, y0 + (my - y0) * t * 2) if t <= 0.5 else (mx + (x1 - mx) * (t - 0.5) * 2, my + (y1 - my) * (t - 0.5) * 2) for t in np.linspace(0, 1, 7)]
    cell.curve(pts, twig_w, twig_w * 0.4, twig_col)
    ang = math.atan2(x1 - x0, -(y1 - y0))
    for i in range(n_leaves):
        t = 0.15 + 0.85 * (i + R(-0.3, 0.3)) / max(1, n_leaves - 1) if n_leaves > 1 else 1.0
        t = min(1, max(0.05, t))
        px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        side = 1 if i % 2 else -1
        leaf_fn(px, py, ang, t, side)


def foliage_cluster(cell, leaf_fn, twig_col, n_twigs=7, n_leaves=9, spread=1.15, reach=(0.62, 0.92), base=(0.5, 0.97), twig_w=3.0, depth_dark=0.6):
    """Twigs from the bottom centre fanning up and out, painted back to front (back ones darker)."""
    order = sorted(range(n_twigs), key=lambda k: R(0, 1))
    for rank, k in enumerate(order):
        sh = depth_dark + (1 - depth_dark) * rank / max(1, n_twigs - 1)
        a = -spread / 2 + spread * (k + R(-0.3, 0.3)) / max(1, n_twigs - 1)
        L = N * R(*reach) * (1 - 0.25 * abs(a) / spread)
        bx, by = base[0] * N + R(-8, 8), base[1] * N
        tip = (bx + math.sin(a) * L, by - math.cos(a) * L)
        spray(cell, (bx, by), tip, jit(twig_col) * sh, lambda x, y, ang, t, side: leaf_fn(x, y, ang, t, side, sh), n_leaves, twig_w=twig_w, curl=R(-1, 1))


def paint_leaves():
    cells = {}

    def olive():
        c = Cell(N)
        g = hexc('#7d8a62')
        silver = hexc('#b4b89a')

        def lf(x, y, ang, t, side, sh):
            a = ang + side * R(0.35, 0.75)
            col = mix(g, silver, 0.55) if rng.random() < 0.3 else jit(g, 0.1)
            c.leaf(x, y, a, R(34, 46), R(4.2, 5.6), col, 'lance', shade=sh, vein=1.08)
            if t > 0.95:
                c.leaf(x, y, ang + R(-0.15, 0.15), R(34, 42), 5, jit(g), 'lance', shade=sh)
        foliage_cluster(c, lf, hexc('#6e6a5a'), n_twigs=15, n_leaves=16, reach=(0.6, 0.92), twig_w=2.4, spread=1.5)
        for _ in range(9):  # a few olives
            c.ball(R(0.25, 0.75) * N, R(0.2, 0.7) * N, R(5, 7), jit(hexc('#3c3a2a'), 0.15), 0.25)
        return c

    def carob():
        c = Cell(N)
        g = hexc('#3f5a2c')

        def lf(x, y, ang, t, side, sh):  # pinnate: paired round glossy leaflets
            a = ang + side * R(0.9, 1.25)
            c.leaf(x, y, a, R(30, 38), R(13, 16), jit(g, 0.1), 'ovate', shade=sh, vein=1.06, spec=0.07)
        foliage_cluster(c, lf, hexc('#5a4632'), n_twigs=9, n_leaves=10, reach=(0.6, 0.92), twig_w=2.8)
        for _ in range(5):  # a few pods
            x, y = R(0.25, 0.75) * N, R(0.35, 0.75) * N
            c.stroke((x, y), (x + R(-10, 10), y + R(55, 80)), 5.5, 4, hexc('#5b3a22'), 0.4)
        return c

    def fig():
        c = Cell(N)
        g = hexc('#6f8f3a')
        for k in range(14):
            sh = 0.62 + 0.38 * k / 13
            x, y = R(0.22, 0.78) * N, R(0.25, 0.8) * N
            ang = math.atan2(x - C, -(y - N)) + R(-0.4, 0.4)
            c.stroke((C + R(-15, 15), N * 0.98), (x, y), 4, 3, hexc('#8a8576') * sh)
            c.palm_leaf(x, y, ang, R(62, 82), jit(g, 0.1) * 1.0, lobes=5, depth=0.5, shade=sh)
        for _ in range(6):
            c.ball(R(0.3, 0.7) * N, R(0.3, 0.75) * N, R(9, 12), jit(hexc('#6a6e3a')), 0.2)
        return c

    def pomegranate():
        c = Cell(N)
        g = hexc('#5d7a32')

        def lf(x, y, ang, t, side, sh):
            c.leaf(x, y, ang + side * R(0.3, 0.8), R(26, 36), R(6, 8), jit(g, 0.1), 'lance', shade=sh, spec=0.05)
        foliage_cluster(c, lf, hexc('#6b5a44'), n_twigs=10, n_leaves=12, reach=(0.6, 0.95), twig_w=2.2)
        for _ in range(2):
            x, y = R(0.25, 0.75) * N, R(0.3, 0.75) * N
            c.ball(x, y, R(17, 22), jit(hexc('#b8402c'), 0.08), 0.3)
            c.petals(x, y - R(17, 20), 7, 6, hexc('#a43a28'), None)
        for _ in range(3):  # flowers
            x, y = R(0.2, 0.8) * N, R(0.15, 0.6) * N
            c.petals(x, y, R(9, 12), 6, hexc('#d8452c'), hexc('#e8b34a'), R(0, 1))
        return c

    def orange():
        c = Cell(N)
        g = hexc('#3d5f2a')

        def lf(x, y, ang, t, side, sh):
            c.leaf(x, y, ang + side * R(0.4, 0.9), R(40, 52), R(12, 15), jit(g, 0.08), 'ovate', shade=sh, spec=0.1)
        foliage_cluster(c, lf, hexc('#5a5236'), n_twigs=9, n_leaves=9, reach=(0.6, 0.92), twig_w=2.6)
        for _ in range(6):
            c.ball(R(0.22, 0.78) * N, R(0.25, 0.78) * N, R(17, 21), jit(hexc('#e08a2a'), 0.08), 0.35)
        return c

    def pine():
        c = Cell(N)
        g = hexc('#6c7d4d')
        # twigs ending in tufts of long needles (Aleppo pine: grey-green, airy)
        for k in range(9):
            sh = 0.6 + 0.4 * k / 8
            a = R(-0.65, 0.65)
            bx, by = C + R(-10, 10), N * 0.98
            L = N * R(0.35, 0.6)
            tx, ty = bx + math.sin(a) * L, by - math.cos(a) * L
            c.curve([(bx, by), ((bx + tx) / 2 + R(-10, 10), (by + ty) / 2), (tx, ty)], 4, 2.5, hexc('#7a6250') * sh)
            for j in range(38):
                aa = a + R(-1.4, 1.4)
                tt = R(0.55, 1.0)
                px, py = bx + (tx - bx) * tt, by + (ty - by) * tt
                c.leaf(px, py, aa, R(60, 95), 1.6, jit(g, 0.12) * sh, 'needle', vein=0, fold=0)
        for _ in range(2):
            c.ball(R(0.3, 0.7) * N, R(0.45, 0.7) * N, 16, hexc('#7a5a3a'), 0.12)
        return c

    def kermes():
        c = Cell(N)
        g = hexc('#46582f')

        def lf(x, y, ang, t, side, sh):
            c.leaf(x, y, ang + side * R(0.5, 1.0), R(20, 26), R(9, 11), jit(g, 0.1), 'holly', shade=sh, spec=0.08)
        foliage_cluster(c, lf, hexc('#5e5246'), n_twigs=14, n_leaves=16, reach=(0.55, 0.95), twig_w=2.0, depth_dark=0.5)
        for _ in range(5):
            x, y = R(0.25, 0.75) * N, R(0.3, 0.75) * N
            c.ball(x, y, 9, hexc('#8a6a3a'), 0.2)
            c.ball(x, y + 6, 9.5, hexc('#6b5a3a'), 0.05)
        return c

    def tabor():
        c = Cell(N)
        g = hexc('#6a8440')

        def lf(x, y, ang, t, side, sh):
            c.leaf(x, y, ang + side * R(0.3, 0.85), R(50, 62), R(16, 19), jit(g, 0.1), 'holly', shade=sh, vein=1.1)
        foliage_cluster(c, lf, hexc('#5e5246'), n_twigs=9, n_leaves=8, reach=(0.62, 0.95), twig_w=2.6)
        for _ in range(3):  # big acorn cups
            x, y = R(0.3, 0.7) * N, R(0.4, 0.7) * N
            c.ball(x, y, 15, hexc('#9a8a5a'), 0.1)
            c.ball(x, y - 9, 10, hexc('#7a6a3a'), 0.25)
        return c

    def cedar():
        c = Cell(N)
        g = hexc('#55705a')
        # a flat plate seen from above: an elliptical mass of needle rosettes on fine twigs
        for k in range(12):
            a = R(-1.3, 1.3)
            c.curve([(C, N * 0.97), (C + math.sin(a) * N * 0.25, N * 0.97 - math.cos(a) * N * 0.25), (C + math.sin(a) * N * 0.45, N * 0.97 - math.cos(a) * N * 0.55)], 3, 1.5, hexc('#5a4a3e'))
        pts = []
        for _ in range(520):
            ang = R(0, 2 * math.pi)
            r = math.sqrt(R(0, 1))
            x = C + math.sin(ang) * r * N * 0.47
            y = N * 0.52 + math.cos(ang) * r * N * 0.4
            pts.append((y + R(-30, 30), x, y, r))
        for _, x, y, r in sorted(pts):
            sh = 0.62 + 0.38 * (1 - r) * 0.5 + 0.38 * (y / N) * 0.5
            col = jit(g, 0.1) * (1.08 if rng.random() < 0.3 else 1)
            for j in range(9):
                c.leaf(x, y, R(0, 6.3), R(10, 15), 1.3, col * sh, 'needle', vein=0, fold=0)
        for _ in range(3):  # upright barrel cones
            x, y = R(0.3, 0.7) * N, R(0.35, 0.55) * N
            c.stroke((x, y + 14), (x, y - 18), 10, 8, hexc('#8a8a68'), 0.6)
        return c

    def fir():
        c = Cell(N)
        g = hexc('#2f4a33')
        # a flat comb: a main twig with side twigs, short dark needles both sides
        for k in range(7):
            a = R(-0.5, 0.5)
            bx, by = C + R(-20, 20), N * 0.98
            L = N * R(0.6, 0.92)
            tx, ty = bx + math.sin(a) * L, by - math.cos(a) * L
            sh = 0.6 + 0.4 * k / 6
            c.stroke((bx, by), (tx, ty), 3, 1.8, hexc('#6a5a48') * sh)
            for t in np.linspace(0.05, 1, 22):
                px, py = bx + (tx - bx) * t, by + (ty - by) * t
                for side in (-1, 1):
                    c.leaf(px, py, a + side * R(1.0, 1.4), R(16, 22), 2.2, jit(g, 0.1) * sh * (1.15 if side > 0 else 1), 'needle', vein=0, fold=0)
                if rng.random() < 0.3:
                    sa = a + rng.choice([-1, 1]) * R(0.5, 0.9)
                    ll = R(40, 80)
                    qx, qy = px + math.sin(sa) * ll, py - math.cos(sa) * ll
                    c.stroke((px, py), (qx, qy), 1.6, 1, hexc('#6a5a48') * sh)
                    for tt in np.linspace(0.1, 1, 7):
                        for side in (-1, 1):
                            c.leaf(px + (qx - px) * tt, py + (qy - py) * tt, sa + side * 1.2, R(13, 17), 2, jit(g, 0.1) * sh, 'needle', vein=0, fold=0)
        return c

    def cypress():
        c = Cell(N)
        g = hexc('#40552f')

        # dense upright scale sprays: fine branching, tiny overlapping scales
        def br(x, y, a, L, w, d):
            if d == 0 or L < 10:
                return
            tx, ty = x + math.sin(a) * L, y - math.cos(a) * L
            for t in np.linspace(0, 1, max(3, int(L / 5))):
                px, py = x + (tx - x) * t, y + (ty - y) * t
                c.ball(px + R(-1.5, 1.5), py, w * (1.2 - 0.5 * t), jit(g, 0.15) * (0.75 + 0.35 * (d / 4)), 0.06)
            for t in (0.35, 0.6, 0.85):
                px, py = x + (tx - x) * t, y + (ty - y) * t
                br(px, py, a + rng.choice([-1, 1]) * R(0.35, 0.6), L * 0.5, w * 0.8, d - 1)
        for k in range(10):
            a = R(-0.3, 0.3)
            br(C + R(-0.22, 0.22) * N, N * R(0.93, 0.97), a, N * R(0.45, 0.6), R(4.5, 5.5), 4)
        return c

    def plane():
        c = Cell(N)
        g = hexc('#6d8c3c')
        for k in range(13):
            sh = 0.6 + 0.4 * k / 12
            x, y = R(0.2, 0.8) * N, R(0.22, 0.78) * N
            ang = math.atan2(x - C, -(y - N)) + R(-0.4, 0.4)
            c.stroke((C + R(-20, 20), N * 0.98), (x, y), 3, 2.2, hexc('#8a7a5a') * sh)
            c.palm_leaf(x, y, ang, R(66, 84), jit(g, 0.1), lobes=5, depth=0.42, shade=sh, sharp=0.6)
        for _ in range(4):  # seed balls on long stalks
            x, y = R(0.25, 0.75) * N, R(0.45, 0.8) * N
            c.stroke((x, y - 40), (x, y), 1.5, 1.5, hexc('#7a6a4a'))
            c.ball(x, y, 11, hexc('#8a7a50'), 0.12)
        return c

    def sycamore():
        c = Cell(N)
        g = hexc('#5f7f34')

        def lf(x, y, ang, t, side, sh):
            c.leaf(x, y, ang + side * R(0.6, 1.1), R(42, 54), R(17, 21), jit(g, 0.1), 'round', shade=sh, spec=0.04)
        foliage_cluster(c, lf, hexc('#a29f92'), n_twigs=9, n_leaves=8, reach=(0.6, 0.95), twig_w=3.2)
        return c

    def tamarisk():
        c = Cell(N)
        g = hexc('#95a07a')
        # feathery: arching branchlets covered in tiny scales, pink plumes at the ends
        for k in range(26):
            sh = 0.6 + 0.4 * k / 25
            a = R(-1.0, 1.0)
            bx, by = C + R(-25, 25), N * 0.98
            L = N * R(0.5, 0.92)
            pts = []
            for t in np.linspace(0, 1, 12):
                aa = a + t * t * R(0.2, 0.6) * np.sign(a)
                pts.append((bx + math.sin(a) * L * t + math.sin(aa) * 10 * t, by - math.cos(a) * L * t + t * t * L * 0.12))
            c.curve(pts, 2, 1, hexc('#7a5a4a') * sh)
            for i, (px, py) in enumerate(pts[2:]):
                for j in range(7):
                    c.leaf(px, py, a + R(-1.3, 1.3), R(14, 26), 2.6, jit(g, 0.12) * sh, 'lance', vein=0, fold=0)
            if rng.random() < 0.55:
                px, py = pts[-1]
                for j in range(14):
                    c.ball(px + R(-6, 6), py + R(-24, 4), R(3, 4.5), jit(hexc('#d9a3b2'), 0.08) * sh, 0.15)
        return c

    def thorn():
        c = Cell(N)
        g = hexc('#8a9870')

        # zigzag twigs with small oval three-veined leaves and thorns
        for k in range(18):
            sh = 0.6 + 0.4 * k / 17
            x, y = C + R(-30, 30), N * 0.98
            a = R(-1.0, 1.0)
            for s in range(9):
                a2 = a + (0.35 if s % 2 else -0.35)
                L = R(28, 44)
                nx, ny = x + math.sin(a2) * L, y - math.cos(a2) * L
                c.stroke((x, y), (nx, ny), 2.2, 1.8, hexc('#8a7a68') * sh)
                c.stroke((nx, ny), (nx + math.sin(a2 + 1.2) * 9, ny - math.cos(a2 + 1.2) * 9), 1.3, 0.3, hexc('#c4b49a') * sh)
                for side in (-1, 1):
                    if rng.random() < 0.8:
                        c.leaf(nx, ny, a2 + side * R(0.7, 1.2), R(26, 32), R(10, 12), jit(g, 0.1) * sh, 'ovate', vein=1.1)
                x, y = nx, ny
            if rng.random() < 0.5:
                c.ball(x, y, 7, hexc('#c49a42'), 0.25)
        return c

    def frond():
        c = Cell(N)
        g = hexc('#5f7a3c')
        # one date palm frond, base at the bottom: a curved rachis with stiff leaflets in two planes
        pts = [(C + 0.06 * N * math.sin(t * 2.2) , N * 0.99 - t * N * 0.97) for t in np.linspace(0, 1, 30)]
        c.curve(pts, 9, 1.5, hexc('#b8a46a'))
        for i, (px, py) in enumerate(pts[3:], 3):
            t = i / len(pts)
            for side in (-1, 1):
                for layer in (0, 1):
                    L = N * 0.42 * (math.sin(math.pi * min(1, t * 1.15)) ** 0.6) * R(0.85, 1.05) * (0.8 if layer else 1)
                    if L < 12:
                        continue
                    a = side * (R(0.45, 0.7) + 0.25 * t) + (0.0 if layer else side * 0.18)
                    c.leaf(px, py, a, L, R(4.5, 6), jit(g, 0.1) * (0.82 if layer else 1.0) * (0.92 if side > 0 else 1), 'lance', vein=1.15, fold=0.2)
        return c

    order = [('olive', olive), ('carob', carob), ('fig', fig), ('pomegranate', pomegranate),
             ('orange', orange), ('pine', pine), ('kermes', kermes), ('tabor', tabor),
             ('cedar', cedar), ('fir', fir), ('cypress', cypress), ('plane', plane),
             ('sycamore', sycamore), ('tamarisk', tamarisk), ('thorn', thorn), ('frond', frond)]
    return order


def paint_ground():
    def grass(dry=False, stubble=False):
        def f():
            c = Cell(N)
            g = hexc('#c9aa63') if dry else hexc('#7f9446')
            g2 = hexc('#dcc58c') if dry else hexc('#9aa85a')
            nb = 90 if not stubble else 140
            for k in range(nb):
                sh = 0.55 + 0.45 * k / nb
                bx = C + R(-0.42, 0.42) * N
                by = N * 0.99
                if stubble:
                    L = N * R(0.12, 0.3)
                    a = R(-0.25, 0.25)
                    c.stroke((bx, by), (bx + math.sin(a) * L, by - math.cos(a) * L), 3, 2.4, jit(hexc('#c8ae78'), 0.12) * sh, 0.5)
                    continue
                L = N * R(0.4, 0.86)
                a = R(-0.4, 0.4)
                bend = R(-0.6, 0.6) * (1.6 if dry else 1)
                pts = [(bx + math.sin(a) * L * t + bend * L * 0.3 * t * t, by - math.cos(a) * L * t * (1 - 0.15 * t * t * abs(bend))) for t in np.linspace(0, 1, 8)]
                col = jit(mix(g, g2, R(0, 1)), 0.1) * sh
                c.curve(pts, R(3, 5), 0.6, col, 0.5)
                if dry and rng.random() < 0.35:  # seed heads
                    px, py = pts[-1]
                    for j in range(7):
                        c.leaf(px, py, a + bend * 0.5 + R(-0.4, 0.4), R(10, 18), 2.5, jit(hexc('#e2cd96'), 0.1) * sh, 'lance', vein=0)
            if stubble:
                for k in range(40):  # straw on the ground
                    x, y = R(0.1, 0.9) * N, R(0.8, 0.99) * N
                    a = R(0, 6.3)
                    c.stroke((x, y), (x + math.sin(a) * 30, y - math.cos(a) * 8), 1.6, 1.6, jit(hexc('#dcc58c'), 0.1), 0.2)
            return c
        return f

    def reed():
        c = Cell(N)
        g = hexc('#6f8a4a')
        # the top of a giant reed cane: a stalk with broad drooping blades in two ranks
        pts = [(C + R(-3, 3), N * (0.99 - t * 0.97)) for t in np.linspace(0, 1, 10)]
        c.curve(pts, 7, 3.5, hexc('#a8a066'), 0.7)
        for i, t in enumerate(np.linspace(0.08, 0.95, 11)):
            px, py = C, N * (0.99 - t * 0.97)
            side = 1 if i % 2 else -1
            L = N * R(0.4, 0.62) * (1 - 0.35 * t)
            a = side * R(0.35, 1.1)
            # a drooping blade: a chain of short lance pieces bending down
            x, y, aa = px, py, a
            for s in range(6):
                l = L / 6
                nx, ny = x + math.sin(aa) * l, y - math.cos(aa) * l
                w = 11 * (1 - s / 6) ** 0.6 + 1.2
                c.stroke((x, y), (nx, ny), w, w * 0.85, jit(g, 0.06) * (1 - 0.05 * s) * (1.08 if s % 2 else 1), 0.5)
                x, y = nx, ny
                aa += side * R(0.12, 0.32)
        return c

    def wheat():
        c = Cell(N)
        for k in range(70):
            sh = 0.55 + 0.45 * k / 69
            bx = C + R(-0.42, 0.42) * N
            L = N * R(0.6, 0.85)
            a = R(-0.12, 0.12)
            tx, ty = bx + math.sin(a) * L, N * 0.99 - math.cos(a) * L
            c.stroke((bx, N * 0.99), (tx, ty), 2.2, 1.8, jit(hexc('#cfb070'), 0.08) * sh, 0.4)
            if rng.random() < 0.4:
                c.leaf(bx + (tx - bx) * 0.4, N * 0.99 - L * 0.4, a + rng.choice([-1, 1]) * R(0.3, 0.7), R(50, 80), 4, jit(hexc('#c8ad6c'), 0.1) * sh, 'blade', vein=0)
            # the ear: two rows of grains with awns
            ea = a + R(-0.25, 0.25)
            for j in range(9):
                t = j / 8
                px, py = tx + math.sin(ea) * 46 * t, ty - math.cos(ea) * 46 * t
                for side in (-1, 1):
                    c.leaf(px, py, ea + side * 0.45, 13, 4.5, jit(hexc('#d7b465'), 0.06) * sh, 'ovate', vein=1.05)
                    c.stroke((px, py), (px + math.sin(ea + side * 0.25) * 30, py - math.cos(ea + side * 0.25) * 30), 0.6, 0.4, hexc('#e5cf96') * sh, 0.2)
        return c

    def cane():
        c = Cell(N)
        g = hexc('#6a8a3a')
        # sugar cane top: long arching ribbon leaves from a point
        for k in range(22):
            sh = 0.6 + 0.4 * k / 21
            x, y = C + R(-12, 12), N * R(0.85, 0.99)
            a = R(-1.1, 1.1)
            side = np.sign(a) or 1
            L = N * R(0.7, 1.15)
            aa = a * 0.5
            for s in range(10):
                l = L / 10
                nx, ny = x + math.sin(aa) * l, y - math.cos(aa) * l
                w = 9 * (1 - s / 10) ** 0.7 + 0.8
                c.stroke((x, y), (nx, ny), w, w * 0.9, jit(g, 0.06) * sh * (1.06 if s % 2 else 1), 0.5)
                x, y = nx, ny
                aa += side * R(0.08, 0.22)
        return c

    def vine():
        c = Cell(N)
        g = hexc('#79933f')
        c.curve([(C, N * 0.99), (C - 40, N * 0.6), (C + 30, N * 0.3), (C - 10, N * 0.05)], 5, 2, hexc('#6a5038'))
        for k in range(9):
            sh = 0.62 + 0.38 * k / 8
            x, y = R(0.18, 0.82) * N, R(0.15, 0.7) * N
            ang = math.atan2(x - C, -(y - N * 0.5)) + R(-0.5, 0.5)
            c.palm_leaf(x, y, ang, R(66, 86), jit(g, 0.1), lobes=5, depth=0.3, shade=sh, sharp=1.4)
        for _ in range(3):  # bunches
            x, y = R(0.28, 0.72) * N, R(0.5, 0.8) * N
            for j in range(26):
                t = j / 25
                c.ball(x + R(-1, 1) * 22 * (1 - t), y + t * 70 - 20, 8.5, jit(hexc('#4c2f4c'), 0.12), 0.3)
        for _ in range(4):  # tendrils
            x, y = R(0.2, 0.8) * N, R(0.1, 0.8) * N
            pts = [(x + 14 * math.cos(t * 3) * (1 - t / 6), y + 14 * math.sin(t * 3) * (1 - t / 6) - t * 5) for t in np.linspace(0, 5, 20)]
            c.curve(pts, 1.4, 0.8, hexc('#8aa04a'))
        return c

    def oleander():
        c = Cell(N)
        g = hexc('#4f6a36')

        def lf(x, y, ang, t, side, sh):
            c.leaf(x, y, ang + side * R(0.25, 0.6), R(56, 72), R(6, 8), jit(g, 0.08), 'lance', shade=sh, spec=0.05)
        foliage_cluster(c, lf, hexc('#6a7050'), n_twigs=9, n_leaves=9, reach=(0.6, 0.85), twig_w=2.6)
        for _ in range(9):
            x, y = R(0.2, 0.8) * N, R(0.1, 0.45) * N
            for j in range(4):
                c.petals(x + R(-14, 14), y + R(-14, 14), R(11, 14), 5, jit(hexc('#e27ba0'), 0.08), hexc('#f2c6d0'), R(0, 1.3))
        return c

    def mastic():
        c = Cell(N)
        g = hexc('#46582f')

        def lf(x, y, ang, t, side, sh):
            c.leaf(x, y, ang + side * R(0.8, 1.2), R(18, 24), R(6, 7.5), jit(g, 0.1), 'ovate', shade=sh, spec=0.06)
        foliage_cluster(c, lf, hexc('#6a3e34'), n_twigs=16, n_leaves=14, reach=(0.5, 0.92), twig_w=2.0, spread=1.6, depth_dark=0.5)
        for _ in range(14):
            c.ball(R(0.2, 0.8) * N, R(0.25, 0.75) * N, 4.5, jit(hexc('#a8342a'), 0.1), 0.2)
        return c

    def rockrose():
        c = Cell(N)
        g = hexc('#8a9a6a')

        def lf(x, y, ang, t, side, sh):
            c.leaf(x, y, ang + side * R(0.4, 0.9), R(26, 34), R(9, 11), jit(g, 0.08), 'ovate', shade=sh, vein=1.12)
        foliage_cluster(c, lf, hexc('#7a6a58'), n_twigs=12, n_leaves=9, reach=(0.45, 0.8), twig_w=2.0, spread=1.7)
        for _ in range(8):
            x, y = R(0.18, 0.82) * N, R(0.2, 0.6) * N
            col = hexc('#d98fb0') if rng.random() < 0.75 else hexc('#efe6e2')
            c.petals(x, y, R(18, 22), 5, jit(col, 0.06), hexc('#e8c23a'), R(0, 1.2), pw=0.75)
        return c

    def broom():
        c = Cell(N)
        for k in range(36):
            sh = 0.6 + 0.4 * k / 35
            bx = C + R(-30, 30)
            a = R(-0.6, 0.6)
            L = N * R(0.55, 0.95)
            tx, ty = bx + math.sin(a) * L, N * 0.99 - math.cos(a) * L
            c.curve([(bx, N * 0.99), ((bx + tx) / 2 + R(-8, 8), (N * 0.99 + ty) / 2), (tx, ty)], 3, 1.6, jit(hexc('#5f7a38'), 0.1) * sh, 0.4)
            for t in np.linspace(0.55, 1, 6):
                if rng.random() < 0.85:
                    px, py = bx + (tx - bx) * t, N * 0.99 + (ty - N * 0.99) * t
                    c.leaf(px, py, a + rng.choice([-1, 1]) * R(0.6, 1.1), R(13, 17), R(6, 8), jit(hexc('#e8c23a'), 0.06) * (0.8 + 0.2 * sh), 'ovate', vein=1.0, fold=0.2)
        return c

    def burnet():
        c = Cell(N)
        # a grey thorny cushion: tangled twigs, thorns, tiny leaves; reddish fruit
        for k in range(150):
            sh = 0.5 + 0.5 * k / 149
            r_ = math.sqrt(R(0, 1))
            aa_ = R(-1.5, 1.5)
            x, y = C + math.sin(aa_) * r_ * N * 0.4, N * 0.97 - abs(math.cos(aa_)) * r_ * N * 0.5
            a = R(-1.4, 1.4)
            for s in range(4):
                a += R(-0.7, 0.7)
                L = R(12, 22)
                nx, ny = x + math.sin(a) * L, y - math.cos(a) * L
                c.stroke((x, y), (nx, ny), 1.8, 1.2, jit(hexc('#9a9488'), 0.1) * sh, 0.4)
                if rng.random() < 0.8:
                    c.leaf(nx, ny, a + R(-1.5, 1.5), R(9, 13), R(3.5, 4.5), jit(hexc('#8f9378'), 0.12) * sh, 'ovate', vein=0)
                x, y = nx, ny
        for _ in range(10):
            c.ball(R(0.2, 0.8) * N, R(0.45, 0.8) * N, 4, hexc('#a8503a'), 0.2)
        return c

    def thyme():
        c = Cell(N)
        for k in range(50):
            sh = 0.55 + 0.45 * k / 49
            bx = C + R(-0.38, 0.38) * N
            a = R(-0.6, 0.6)
            L = N * R(0.35, 0.75)
            tx, ty = bx + math.sin(a) * L, N * 0.99 - math.cos(a) * L
            c.stroke((bx, N * 0.99), (tx, ty), 1.6, 1.0, hexc('#8a7a68') * sh, 0.3)
            for t in np.linspace(0.2, 1, 9):
                px, py = bx + (tx - bx) * t, N * 0.99 + (ty - N * 0.99) * t
                for side in (-1, 1):
                    c.leaf(px, py, a + side * R(0.6, 1.0), R(8, 13), 3, jit(hexc('#8f9a76'), 0.1) * sh, 'lance', vein=0)
            if rng.random() < 0.5:
                for j in range(6):
                    c.ball(tx + R(-5, 5), ty + R(-12, 4), 3.5, jit(hexc('#b48ab8'), 0.1), 0.2)
        return c

    def anemone():
        c = Cell(N)
        # cut leaves at the bottom, stalks, red cup flowers with dark centres
        for k in range(40):
            x = C + R(-0.42, 0.42) * N
            a = R(-1.2, 1.2)
            c.leaf(x, N * 0.99, a, R(30, 50), R(9, 12), jit(hexc('#5f7a3a'), 0.1), 'oaklobe', lobes=4)
        for k in range(9):
            x = C + R(-0.38, 0.38) * N
            top = N * R(0.12, 0.5)
            c.curve([(x, N * 0.98), (x + R(-10, 10), (N + top) / 2), (x + R(-10, 10), top)], 2.4, 2, hexc('#6a8240'), 0.4)
            px = x
            col = hexc('#c8241e') if rng.random() < 0.8 else rng.choice([hexc('#7a3a8a'), hexc('#efe6e2')])
            for j in range(6):
                c.leaf(px, top, -1.1 + 2.2 * j / 5 + R(-0.1, 0.1), R(26, 34), R(13, 16), jit(col, 0.06), 'ovate', vein=1.0, fold=0.12)
            c.ball(px, top - 6, 7, hexc('#221a22'), 0.1)
        return c

    def squill():
        c = Cell(N)
        # a tall white spike of small star flowers on a bare stalk (leaves come later, after the rains)
        for k, x in enumerate([C - 70, C + 10, C + 80]):
            top = N * R(0.03, 0.15)
            base = N * 0.99
            c.stroke((x, base), (x + R(-6, 6), top + 60), 7, 5, hexc('#7a5a6a'), 0.5)
            for j in range(60):
                t = j / 59
                y = top + 60 + (base - top - 60) * (0.0 + 0.0) - (0) + 0
                y = top + t * (N * 0.42)
                w = 22 * (0.4 + 0.6 * t)
                px = x + R(-w, w)
                col = hexc('#f0ead8') if t > 0.15 else hexc('#c8b89a')
                c.petals(px, y, R(7, 9), 6, jit(col, 0.04), hexc('#c8a84a'), R(0, 1))
        return c

    def caper():
        c = Cell(N)
        g = hexc('#5f7f44')
        # arching stems hanging down from the top (it grows out of a wall joint), round leaves, white flowers
        for k in range(12):
            sh = 0.62 + 0.38 * k / 11
            x, y = C + R(-20, 20), N * 0.02
            a = R(-2.6, 2.6)
            pts = []
            for t in np.linspace(0, 1, 10):
                aa = a * (1 - 0.6 * t)
                pts.append((x + math.sin(a) * N * 0.38 * t, y + N * 0.85 * t ** 1.3 * (0.6 + 0.4 * abs(math.cos(a)))))
            c.curve(pts, 2.6, 1.4, hexc('#8a6a5a') * sh, 0.4)
            for i, (px, py) in enumerate(pts[1:]):
                side = 1 if i % 2 else -1
                c.leaf(px, py, math.pi + side * R(0.6, 1.2), R(20, 26), R(10, 13), jit(g, 0.08) * sh, 'round', vein=1.08)
            if rng.random() < 0.6:
                px, py = pts[-2]
                c.petals(px, py, 17, 4, hexc('#f4f0ea'), None, R(0, 1), pw=0.8)
                for j in range(14):
                    aa = R(-0.8, 0.8)
                    c.stroke((px, py), (px + math.sin(aa) * 26, py + math.cos(aa) * 26), 0.8, 0.6, hexc('#b07ab8'), 0.3)
                    c.ball(px + math.sin(aa) * 26, py + math.cos(aa) * 26, 1.6, hexc('#d8b84a'), 0.1)
        return c

    order = [('grass', grass()), ('drygrass', grass(True)), ('reed', reed), ('wheat', wheat),
             ('stubble', grass(True, True)), ('cane', cane), ('vine', vine), ('oleander', oleander),
             ('mastic', mastic), ('rockrose', rockrose), ('broom', broom), ('burnet', burnet),
             ('thyme', thyme), ('anemone', anemone), ('squill', squill), ('caper', caper)]
    return order


def atlas(name, order, what):
    cs = S // 4
    col = np.zeros((S, S, 3))
    al = np.zeros((S, S))
    hh = np.zeros((S, S))
    names = []
    for i, (cn, fn) in enumerate(order):
        cell = fn()
        # keep a 3 px clear margin around each cell so mip levels don't bleed between cells
        m = np.zeros((cell.n, cell.n))
        g = 3 * SS
        m[g:-g, g:-g] = 1
        cell.a *= m
        c, a, h = cell.done()
        r, q = divmod(i, 4)
        col[r * cs:(r + 1) * cs, q * cs:(q + 1) * cs] = c
        al[r * cs:(r + 1) * cs, q * cs:(q + 1) * cs] = a
        hh[r * cs:(r + 1) * cs, q * cs:(q + 1) * cs] = h
        names.append(cn)
        print(' ', name, cn, flush=True)
    rgba = np.concatenate([np.clip(col, 0, 1), al[..., None]], -1)
    Image.fromarray((rgba * 255 + 0.5).astype(np.uint8), 'RGBA').save(os.path.join(OUT, name + '_col.png'), optimize=True)
    nrm = normal_from(ndimage.gaussian_filter(hh, 0.6), 6.0, wrap=False)
    nrm[al < 0.02] = [0.5, 0.5, 1.0]
    Image.fromarray((nrm * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, name + '_nrm.jpg'), quality=92)
    SHEETS[name] = {'tile': 1, 'what': what, 'col': name + '_col.png', 'nrm': name + '_nrm.jpg', 'alpha': True, 'grid': 4, 'cells': names}
    print('wrote', name, flush=True)


# =====================================================================================================================
# Bark: 8 strips 128 px wide, each tiling up and around itself
# =====================================================================================================================
BW = S // 8


def tnoise(h, w, sy, sx, oct=3, seed=None):
    r = rng if seed is None else np.random.default_rng(seed)
    out = np.zeros((h, w))
    amp = 1.0
    tot = 0
    for o in range(oct):
        n = ndimage.gaussian_filter(r.standard_normal((h, w)), (sy / 2 ** o, sx / 2 ** o), mode='wrap')
        out += amp * (n - n.mean()) / (n.std() + 1e-9)
        tot += amp
        amp *= 0.5
    return out / tot


def voronoi_ridges(h, w, n, stretch):
    """Distance to the nearest cell border of a wrapped, stretched Voronoi field (0 at cracks)."""
    pts = np.stack([rng.uniform(0, h, n), rng.uniform(0, w, n)], 1)
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    d1 = np.full((h, w), 1e9)
    d2 = np.full((h, w), 1e9)
    idx = np.zeros((h, w), int)
    for k, (py, px) in enumerate(pts):
        dy = np.abs(yy - py)
        dy = np.minimum(dy, h - dy) / stretch
        dx = np.abs(xx - px)
        dx = np.minimum(dx, w - dx)
        d = np.hypot(dx, dy)
        closer = d < d1
        d2 = np.where(closer, d1, np.minimum(d2, d))
        idx = np.where(closer, k, idx)
        d1 = np.where(closer, d, d1)
    return d2 - d1, idx


def bark_strip(kind):
    h, w = S, BW
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    if kind == 'olive':  # twisted ridges and deep fissures, grey with lichen
        tw = xx + yy * 0.18 + tnoise(h, w, 40, 6) * 10
        rid = np.abs(np.sin(tw / w * 2 * np.pi * 4 + tnoise(h, w, 30, 4) * 1.5))
        hgt = rid ** 0.6 + 0.25 * tnoise(h, w, 4, 2)
        base = hexc('#8a8576')
        col = base[None, None] * (0.55 + 0.55 * hgt[..., None])
        lich = np.clip(tnoise(h, w, 8, 8) - 0.9, 0, 1)
        col = mix(col, hexc('#a8ab8a')[None, None], lich[..., None] * 0.6)
    elif kind == 'pine':  # silver-grey plates, red-brown cracks
        d, idx = voronoi_ridges(h, w, 70, 2.6)
        crack = np.clip(d / 6, 0, 1)
        hgt = crack ** 0.5 * (0.8 + 0.2 * (idx % 5) / 4) + 0.12 * tnoise(h, w, 3, 3)
        col = mix(hexc('#7a4a34')[None, None], hexc('#8b8780')[None, None], crack[..., None]) * (0.85 + 0.25 * ((idx % 7) / 6))[..., None]
    elif kind == 'cedar':  # dark grey-brown, deep vertical fissures, scaly
        d, idx = voronoi_ridges(h, w, 110, 5.0)
        crack = np.clip(d / 5, 0, 1)
        hgt = crack ** 0.7 + 0.15 * tnoise(h, w, 2, 2)
        col = hexc('#5a5048')[None, None] * (0.45 + 0.65 * crack[..., None]) * (0.9 + 0.2 * ((idx % 5) / 4))[..., None]
    elif kind == 'plane':  # mottled patches, smooth
        n1 = tnoise(h, w, 22, 14, 3)
        n2 = tnoise(h, w, 18, 12, 3)
        cream, olive, khaki = hexc('#d8cfb2'), hexc('#9a9a7c'), hexc('#b8a878')
        a = (n1 > 0.15).astype(float)
        b = (n2 > 0.35).astype(float)
        a = ndimage.gaussian_filter(a, 1.2)
        b = ndimage.gaussian_filter(b, 1.2)
        col = mix(mix(olive[None, None], cream[None, None], a[..., None]), khaki[None, None], b[..., None] * 0.8)
        hgt = 0.4 + 0.15 * a - 0.1 * b + 0.05 * tnoise(h, w, 3, 3)
    elif kind == 'smooth':  # fig grey, wrinkles and faint rings
        hgt = 0.5 + 0.12 * tnoise(h, w, 30, 10) + 0.08 * np.sin(yy / h * 2 * np.pi * 34 + tnoise(h, w, 10, 10) * 3) * (tnoise(h, w, 20, 20) > 0.3)
        col = hexc('#a29f92')[None, None] * (0.85 + 0.3 * (hgt[..., None] - 0.5) + 0.06 * tnoise(h, w, 12, 12)[..., None])
    elif kind == 'palm':  # leaf bases: a diamond grid with fibre
        rows = 16
        u = xx / w * 4
        v = yy / h * rows
        s = (v + (np.floor(u) % 2) * 0.5) % 1
        t = u % 1
        dia = 1 - np.abs(s - 0.5) * 2 - np.abs(t - 0.5) * 0.6
        fib = 0.15 * np.abs(np.sin(xx * 1.7 + tnoise(h, w, 4, 1) * 3))
        hgt = np.clip(dia, 0, 1) ** 0.7 + fib
        col = mix(hexc('#4a3a2a')[None, None], hexc('#8a6f4e')[None, None], np.clip(dia, 0, 1)[..., None] ** 0.6) * (0.9 + fib[..., None])
    elif kind == 'oak':  # rough dark blocky fissures (carob, oaks, vine)
        d, idx = voronoi_ridges(h, w, 90, 3.4)
        crack = np.clip(d / 5, 0, 1)
        hgt = crack ** 0.6 + 0.2 * tnoise(h, w, 2, 2)
        col = hexc('#5e5246')[None, None] * (0.5 + 0.6 * crack[..., None]) * (0.9 + 0.2 * tnoise(h, w, 20, 20)[..., None])
    elif kind == 'cane':  # cane / reed stalk: nodes every 1/8 of the strip
        v = (yy / h * 8) % 1
        node = np.exp(-((v - 0.02) / 0.025) ** 2) + np.exp(-((v - 0.98) / 0.025) ** 2)
        hgt = 0.5 + 0.35 * node + 0.03 * np.sin(xx * 0.9)
        col = mix(hexc('#a8a066')[None, None], hexc('#7a7a4a')[None, None], node[..., None] * 0.7) * (0.95 + 0.08 * tnoise(h, w, 40, 2)[..., None])
    return np.clip(col, 0, 1), hgt


def paint_bark():
    kinds = ['olive', 'pine', 'cedar', 'plane', 'smooth', 'palm', 'oak', 'cane']
    col = np.zeros((S, S, 3))
    hh = np.zeros((S, S))
    for i, k in enumerate(kinds):
        c, h = bark_strip(k)
        col[:, i * BW:(i + 1) * BW] = c
        # each strip wraps on itself: build its normal map alone
        hh[:, i * BW:(i + 1) * BW] = h
        print('  bark', k, flush=True)
    nrm = np.zeros((S, S, 3))
    for i in range(8):
        nrm[:, i * BW:(i + 1) * BW] = normal_from(hh[:, i * BW:(i + 1) * BW], 5.0)
    Image.fromarray((col * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, 'cc_bark_col.jpg'), quality=90)
    Image.fromarray((nrm * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, 'cc_bark_nrm.jpg'), quality=92)
    SHEETS['cc_bark'] = {'tile': 1, 'what': 'bark strips; u = strip (1/8 each, wraps around the branch), v tiles upward', 'col': 'cc_bark_col.jpg', 'nrm': 'cc_bark_nrm.jpg', 'strips': kinds}
    print('wrote cc_bark', flush=True)


SHEETS = {}
if __name__ == '__main__':
    import sys
    only = sys.argv[1:]
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, 'sheets.json')
    old = json.load(open(path))
    if not only or 'bark' in only:
        paint_bark()
    if not only or 'leaves' in only:
        atlas('cc_leaves', paint_leaves(), 'tree foliage cells with alpha (4 x 4)')
    if not only or 'ground' in only:
        atlas('cc_ground', paint_ground(), 'shrubs, ground and crops with alpha (4 x 4)')
    old.update(SHEETS)
    json.dump(old, open(path, 'w'), indent=1)
    print('sheets.json updated')
