#!/usr/bin/env python3
"""Crusader coast (region 7): the shared painted texture sheets for the Frankish / coastal kit.

    python3 tools/textures/crusader_coast_sheets.py      -> models/textures/crusader_coast/<sheet>_col.jpg, <sheet>_nrm.jpg, sheets.json

Every sheet is tileable, 1024 x 1024, painted by script (CC0, by Claude): a colour map (dabbed colour, light top edges,
dark lower edges, chips, weathering streaks, lichen) and a relief map (normal map, OpenGL convention, +Y up) made from a
painted height map, so a low sun rakes across the stone (art bible, sections 3 and 5). Models refer to a sheet by their
material's name; UVs are in sheet tiles (see 'tile' in sheets.json, metres per repeat).
"""
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'models', 'textures', 'crusader_coast')
S = 1024
rng = np.random.default_rng(1272)


# ---------- helpers ----------
def noise(scale, octaves=1, seed=None):
    """Tileable smooth noise in 0..1 (blurred white noise, wrapped)."""
    r = rng if seed is None else np.random.default_rng(seed)
    out = np.zeros((S, S))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        n = ndimage.gaussian_filter(r.standard_normal((S, S)), scale / (2 ** o), mode='wrap')
        n = (n - n.mean()) / (n.std() + 1e-9)
        out += n * amp
        tot += amp
        amp *= 0.5
    out /= tot
    return np.clip(out * 0.22 + 0.5, 0, 1)


def hex2rgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def jitter(rgb, dl=0.05, ds=0.04, dh=0.01):
    """Jitter a colour a little in lightness, saturation and hue (cheap, in RGB)."""
    c = np.array(rgb, float)
    l = c.mean()
    c = l + (c - l) * (1 + rng.uniform(-ds, ds) * 6)
    c = c * (1 + rng.uniform(-dl, dl) * 2)
    c = c + np.array([1, 0, -1]) * rng.uniform(-dh, dh)
    return np.clip(c, 0, 1)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def warp(arrs, amp=4.0, scale=18):
    """Domain-warp maps by the same smooth field, so stone edges are irregular (wrapped)."""
    wx = (noise(scale, 2) - 0.5) * 2 * amp
    wy = (noise(scale, 2) - 0.5) * 2 * amp
    yy, xx = np.mgrid[0:S, 0:S].astype(float)
    co = [yy + wy, xx + wx]
    out = []
    for a in arrs:
        if a.ndim == 2:
            out.append(ndimage.map_coordinates(a, co, order=1, mode='grid-wrap'))
        else:
            out.append(np.stack([ndimage.map_coordinates(a[..., k], co, order=1, mode='grid-wrap') for k in range(a.shape[2])], -1))
    return out


def blots(col, cols, n, r0, r1, alpha):
    """Painted dabs: soft ellipses of a few colours, wrapped."""
    for _ in range(n):
        c = cols[rng.integers(len(cols))]
        r = rng.uniform(r0, r1)
        cx, cy = rng.uniform(0, S, 2)
        x0, x1 = int(cx - r * 1.2), int(cx + r * 1.2) + 1
        y0, y1 = int(cy - r), int(cy + r) + 1
        ys = np.arange(y0, y1)
        xs = np.arange(x0, x1)
        dy = (ys - cy)[:, None] / (r * rng.uniform(0.5, 0.9))
        dx = (xs - cx)[None, :] / r
        m = np.clip(1 - (dx * dx + dy * dy), 0, 1) ** 1.5 * alpha * rng.uniform(0.4, 1)
        iy, ix = np.ix_(ys % S, xs % S)
        col[iy, ix] = col[iy, ix] * (1 - m[..., None]) + c * m[..., None]


def streaks(col, n, alpha, colour='#46341f', length=(60, 260)):
    """Weathering streaks running down from ledges."""
    c = hex2rgb(colour)
    for _ in range(n):
        x = rng.uniform(0, S)
        y = rng.uniform(0, S)
        L = rng.uniform(*length)
        w = rng.uniform(2, 9)
        ys = np.arange(int(y), int(y + L))
        xs = np.arange(int(x - w * 2), int(x + w * 2) + 1)
        t = (ys - y) / L
        a = (1 - t)[:, None] * np.exp(-(((xs - x) / w) ** 2))[None, :] * alpha
        iy, ix = np.ix_(ys % S, xs % S)
        col[iy, ix] = col[iy, ix] * (1 - a[..., None]) + c * a[..., None]


def normal_from(h, k):
    """Normal map from a height map (0..1), tileable, OpenGL (green up)."""
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    n = np.stack([-gx, gy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def save(name, col, h, k, tile, what):
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray((np.clip(col, 0, 1) ** (1 / 1.0) * 255).astype(np.uint8)).save(os.path.join(OUT, name + '_col.jpg'), quality=88)
    Image.fromarray((normal_from(h, k) * 255).astype(np.uint8)).save(os.path.join(OUT, name + '_nrm.jpg'), quality=92)
    SHEETS[name] = {'tile': tile, 'what': what, 'col': name + '_col.jpg', 'nrm': name + '_nrm.jpg'}
    print('wrote', name, flush=True)


SHEETS = {}


# ---------- coursed ashlar (limestone, dressed, basalt) ----------
def ashlar(base, mortar, rows_cm, len_cm, tile_m, *, edge=0.32, chips=0.3, lichen=0.6, streak=26, pits=0, tool=0.0, mortar_h=0.12):
    px = S / (tile_m * 100)  # pixels per cm
    hs = []
    tot = 0
    while S - tot > max(rows_cm) * px:
        h = rng.choice(rows_cm) * px
        hs.append(h)
        tot += h
    hs = [h * S / tot for h in hs]  # spread the remainder over every course
    col = np.zeros((S, S, 3))
    hgt = np.full((S, S), mortar_h)
    sid = np.zeros((S, S))
    col[:] = hex2rgb(mortar)
    m = 2.2 * px / 1.0  # mortar joint half width, ~1-1.5 cm
    m = max(1.6, min(m, 3.0))
    y = 0.0
    yy_full = np.arange(S)
    for h in hs:
        ws = []
        s = 0.0
        while S - s > len_cm[1] * px:
            w = rng.uniform(*len_cm) * px
            ws.append(w)
            s += w
        last = S - s
        if last < len_cm[0] * px * 0.6 and ws:
            ws[-1] += last
        else:
            ws.append(last)
        x = rng.uniform(0, S)
        y0, y1 = int(round(y)), int(round(y + h))
        for w in ws:
            x0, x1 = x, x + w
            xs = np.arange(int(np.floor(x0)), int(np.ceil(x1)))
            ys = np.arange(y0, y1)
            dx = np.minimum(xs - x0, x1 - xs)[None, :]
            dy = np.minimum(ys - y0, y1 - ys)[:, None]
            d = np.minimum(dx, dy)
            inside = d > m
            top = rng.uniform(0.72, 0.9)
            tilt = rng.uniform(-0.04, 0.04)
            prof = mortar_h + (top - mortar_h) * smooth(m, m + 5, d)
            prof = prof + tilt * (xs - x0)[None, :] / w
            c = jitter(base, 0.035, 0.03, 0.005)
            # top-lit within the stone: lighter top, darker bottom (painted)
            v = ((ys - y0) / max(1, (y1 - y0)))[:, None]
            shade = 1.06 - 0.12 * v
            cc = c[None, None, :] * shade[..., None]
            # edge highlight on top and left edges
            hl = (np.exp(-np.clip(ys - y0 - m, 0, None) / 2.5)[:, None] + np.exp(-np.clip(xs - x0 - m, 0, None) / 2.5)[None, :]) * edge
            cc = cc + (np.array([1.0, 0.97, 0.9]) - cc) * np.clip(hl, 0, 0.6)[..., None]
            iy, ix = np.ix_(ys % S, xs % S)
            sel = inside
            col[iy, ix] = np.where(sel[..., None], cc, col[iy, ix])
            hgt[iy, ix] = np.where(sel, prof, hgt[iy, ix])
            sid[iy, ix] = np.where(sel, rng.uniform(), sid[iy, ix])
            # a chipped corner now and then
            if rng.uniform() < chips:
                cx = x0 + m if rng.uniform() < 0.5 else x1 - m
                cy = y0 + m if rng.uniform() < 0.5 else y1 - m
                r = rng.uniform(5, 14) * px / 3
                yy2 = np.arange(int(cy - r), int(cy + r) + 1)
                xx2 = np.arange(int(cx - r), int(cx + r) + 1)
                mm = ((yy2[:, None] - cy) ** 2 + (xx2[None, :] - cx) ** 2) < r * r
                jy, jx = np.ix_(yy2 % S, xx2 % S)
                hgt[jy, jx] = np.where(mm, hgt[jy, jx] * 0.55, hgt[jy, jx])
                col[jy, jx] = np.where(mm[..., None], col[jy, jx] * 0.86, col[jy, jx])
            x += w
        y += h
    # face texture: pitting and tooling
    fine = noise(1.2, 2)
    mid = noise(6, 2)
    stone = hgt > mortar_h + 0.05
    hgt = hgt + stone * ((fine - 0.5) * 0.06 + (mid - 0.5) * 0.1)
    if tool:
        yy, xx = np.mgrid[0:S, 0:S]
        hgt = hgt + stone * np.sin((xx + yy) * 0.9) * tool * (noise(3) > 0.45)
    if pits:
        p = rng.uniform(size=(S, S)) < pits
        p = ndimage.binary_dilation(p, iterations=1)
        hgt = np.where(p & stone, hgt - 0.12, hgt)
        col = np.where((p & stone)[..., None], col * 0.7, col)
    col = col * (0.92 + 0.16 * noise(2.5, 2))[..., None]
    col = np.where(stone[..., None], col * (0.92 + 0.16 * noise(9, 2))[..., None], col)
    col, hgt = warp([col, hgt], 2.5, 20)
    # painted dabs across everything
    b = base
    blots(col, [b * 1.1, b * 0.88, b * np.array([1.06, 1.0, 0.9]), b * np.array([0.93, 0.95, 1.0])], 2600, 3, 16, 0.3)
    col *= (0.94 + 0.12 * noise(40, 3))[..., None]
    streaks(col, streak, 0.13)
    if lichen:
        blots(col, [hex2rgb('#c49a52'), hex2rgb('#8f9479'), hex2rgb('#b7a98a'), hex2rgb('#d1b36a')], int(240 * lichen), 2, 7, 0.35)
    return col, np.clip(hgt, 0, 1)


def rubble(base, mortar, tile_m):
    """Rough rubble masonry from wrapped Voronoi cells in loose courses."""
    pts = []
    y = 0
    while y < S:
        h = rng.uniform(70, 120)
        x = rng.uniform(0, 60)
        while x < S:
            w = rng.uniform(60, 160)
            pts.append((x + w / 2, y + h / 2 + rng.uniform(-12, 12)))
            x += w
        y += h
    pts = np.array(pts) % S
    allp = np.concatenate([pts + np.array([dx, dy]) for dx in (-S, 0, S) for dy in (-S, 0, S)])
    ids = np.tile(np.arange(len(pts)), 9)
    tree = cKDTree(allp)
    yy, xx = np.mgrid[0:S, 0:S]
    q = np.stack([xx.ravel() + 0.5, yy.ravel() + 0.5], -1)
    d, i = tree.query(q, k=2)
    edge = (d[:, 1] - d[:, 0]).reshape(S, S)
    cell = ids[i[:, 0]].reshape(S, S)
    cols = np.array([jitter(base, 0.09, 0.07, 0.012) for _ in pts])
    tops = rng.uniform(0.6, 0.95, len(pts))
    col = cols[cell]
    dist = d[:, 0].reshape(S, S)
    dome = 1 - np.clip(dist / 70, 0, 1) ** 2
    hgt = 0.12 + (tops[cell] - 0.12) * smooth(3, 16, edge) * (0.75 + 0.25 * dome)
    joint = edge < 5
    col = np.where(joint[..., None], hex2rgb(mortar) * (0.9 + 0.2 * noise(4))[..., None], col)
    col = col * (0.95 + 0.1 * dome)[..., None]
    hl = np.exp(-np.clip(edge - 5, 0, None) / 3) * (np.roll(cell, 6, 0) != cell)
    col = col + (np.array([1.0, 0.96, 0.88]) - col) * (hl * 0.3)[..., None]
    hgt = hgt + (noise(1.5, 2) - 0.5) * 0.08 + (noise(8, 2) - 0.5) * 0.12
    col, hgt = warp([col, hgt], 3, 16)
    blots(col, [base * 1.07, base * 0.9], 1200, 4, 18, 0.2)
    col *= (0.92 + 0.14 * noise(50, 3))[..., None]
    streaks(col, 20, 0.12)
    blots(col, [hex2rgb('#c49a52'), hex2rgb('#8f9479')], 160, 2, 6, 0.35)
    return col, np.clip(hgt, 0, 1)


def plaster(base):
    col = np.zeros((S, S, 3)) + hex2rgb(base)
    blots(col, [hex2rgb(base) * 1.04, hex2rgb(base) * 0.95, hex2rgb(base) * np.array([1.02, 0.99, 0.95])], 2200, 8, 40, 0.18)
    # brush marks: stretched noise
    br = ndimage.gaussian_filter(rng.standard_normal((S, S)), (1.2, 14), mode='wrap')
    br = br / br.std()
    col *= (1 + 0.025 * br)[..., None]
    col *= (0.93 + 0.12 * noise(60, 3))[..., None]
    hgt = 0.55 + (noise(10, 3) - 0.5) * 0.25 + br * 0.015
    # cracks
    for _ in range(7):
        x, y = rng.uniform(0, S, 2)
        for k in range(rng.integers(8, 20)):
            nx, ny = x + rng.uniform(-14, 14), y + rng.uniform(4, 18)
            n = int(max(abs(nx - x), abs(ny - y))) + 1
            for t in np.linspace(0, 1, n):
                cx, cy = int(x + (nx - x) * t) % S, int(y + (ny - y) * t) % S
                col[cy, cx] *= 0.72
                hgt[cy, cx] -= 0.15
            x, y = nx, ny
    # fallen patches showing rubble underneath
    rcol, rh = rubble(hex2rgb('#b9a07a'), '#7f6a50', 3)
    for _ in range(1):
        cx, cy = rng.uniform(0, S, 2)
        a, b = rng.uniform(70, 90), rng.uniform(40, 55)
        yy, xx = np.mgrid[0:S, 0:S]
        dx = (xx - cx + S / 2) % S - S / 2
        dy = (yy - cy + S / 2) % S - S / 2
        e = (dx / a) ** 2 + (dy / b) ** 2
        e = e + (noise(6) - 0.5) * 0.8
        hole = e < 1
        rim = (e >= 1) & (e < 1.25)
        col = np.where(hole[..., None], rcol * 0.8 + 0.12 * col, col)
        hgt = np.where(hole, rh * 0.35, hgt)
        col = np.where(rim[..., None], col * 0.9, col)
    streaks(col, 16, 0.08)
    return col, np.clip(hgt, 0, 1)


def wood(base):
    n = 6
    h = S / n
    col = np.zeros((S, S, 3))
    hgt = np.zeros((S, S))
    yy, xx = np.mgrid[0:S, 0:S]
    grain = ndimage.gaussian_filter(rng.standard_normal((S, S)), (0.8, 30), mode='wrap')
    grain /= grain.std()
    for i in range(n):
        y0, y1 = int(i * h), int((i + 1) * h)
        c = jitter(hex2rgb(base), 0.08, 0.05, 0.01)
        col[y0:y1] = c
        v = (np.arange(y0, y1) - y0) / (y1 - y0)
        prof = smooth(0, 0.06, v) * smooth(0, 0.06, 1 - v)
        hgt[y0:y1] = (0.35 + 0.5 * prof)[:, None]
        col[y0:y1] *= (0.75 + 0.3 * prof)[:, None, None]
        # butt joints
        for _ in range(2):
            jx = int(rng.uniform(0, S))
            col[y0:y1, jx % S] *= 0.5
            hgt[y0:y1, jx % S] = 0.2
    col *= (1 + 0.07 * grain)[..., None]
    hgt += grain * 0.03
    for _ in range(14):  # knots
        cx, cy = rng.uniform(0, S, 2)
        r = rng.uniform(5, 11)
        d = np.hypot(((xx - cx + S / 2) % S - S / 2) / 1.8, (yy - cy + S / 2) % S - S / 2)
        k = np.exp(-(d / r) ** 2)
        col *= (1 - 0.45 * k)[..., None]
        hgt -= 0.1 * k
    blots(col, [hex2rgb(base) * 1.15, hex2rgb('#8f8778')], 400, 4, 18, 0.18)  # silvering
    col *= (0.9 + 0.15 * noise(50, 2))[..., None]
    return col, np.clip(hgt, 0, 1)


def tiles(base):
    rows, per = 8, 8
    rh, tw = S / rows, S / per
    yy, xx = np.mgrid[0:S, 0:S].astype(float)
    col = np.zeros((S, S, 3))
    hgt = np.zeros((S, S))
    for r in range(rows):
        off = (r % 2) * tw / 2
        for t in range(per):
            c = jitter(hex2rgb(base), 0.08, 0.06, 0.015)
            x0 = t * tw + off
            y0 = r * rh
            u = ((xx - x0) % S) / tw
            v = (yy - y0) / rh
            m = (u < 1) & (v >= 0) & (v < 1.25)
            prof = np.sin(np.clip(u, 0, 1) * np.pi) ** 0.7 * (1 - 0.25 * np.clip(v, 0, 1))
            hh = 0.25 + 0.6 * prof + 0.12 * (1 - v)
            upd = m & (hh > hgt)
            hgt = np.where(upd, hh, hgt)
            cc = c * (0.72 + 0.35 * prof)[..., None]
            col = np.where(upd[..., None], cc, col)
    col, hgt = warp([col, hgt], 2, 24)
    blots(col, [hex2rgb('#8f7a5c'), hex2rgb('#d9b08a'), hex2rgb('#6e6a4f')], 700, 3, 16, 0.22)
    col *= (0.9 + 0.15 * noise(40, 3))[..., None]
    return col, np.clip(hgt, 0, 1)


if __name__ == '__main__':
    only = sys.argv[1:]

    def want(n):
        return not only or n in only

    if want('frankish_limestone'):
        c, h = ashlar(hex2rgb('#dcc6a0'), '#a8977a', [30, 34, 38, 44], (45, 120), 3)
        save('frankish_limestone', c, h, 7, 3, 'coursed Frankish ashlar, courses 30-44 cm')
    if want('frankish_dressed'):
        c, h = ashlar(hex2rgb('#e6d6b4'), '#b9a888', [40, 46, 52], (60, 140), 2, edge=0.25, chips=0.15, lichen=0.25, streak=12, tool=0.012, mortar_h=0.3)
        save('frankish_dressed', c, h, 5, 2, 'finer dressed stone for arches, cornices and carving')
    if want('frankish_basalt'):
        c, h = ashlar(hex2rgb('#3e4549'), '#8f8b82', [36, 42, 50], (55, 130), 3, edge=0.18, chips=0.35, lichen=0.15, streak=10, pits=0.004)
        save('frankish_basalt', c, h, 7, 3, 'black basalt ashlar with pale lime mortar (Marqab, ref 22)')
    if want('frankish_rubble'):
        c, h = rubble(hex2rgb('#c2a982'), '#8b7658', 3)
        save('frankish_rubble', c, h, 8, 3, 'rough rubble masonry: cores, ruins, terraces, plinths')
    if want('coast_plaster'):
        c, h = plaster('#ebe0c8')
        save('coast_plaster', c, h, 4, 6, 'lime plaster over rubble; tinted per house by vertex colour')
    if want('coast_wood'):
        c, h = wood('#6e4a2e')
        save('coast_wood', c, h, 5, 1.5, 'planks and beams, sun-silvered; planks run along U')
    if want('coast_tiles'):
        c, h = tiles('#b8643e')
        save('coast_tiles', c, h, 6, 2, 'terracotta roof tiles')
    path = os.path.join(OUT, 'sheets.json')
    old = json.load(open(path)) if os.path.exists(path) else {}
    old.update(SHEETS)
    with open(path, 'w') as f:
        json.dump(old, f, indent=1)
    print('sheets.json updated')
