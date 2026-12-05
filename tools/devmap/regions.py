#!/usr/bin/env python3
"""W0 art regions on the game grid (data/world/regions.json), for the dev map.

    python3 tools/devmap/regions.py          # check: every city's region against the research doc, region sizes

Each land cell (0.1°, the GEO grid) takes the region whose anchors weigh most there: sum of exp(-d² / 2r²), d in degrees with
longitude × cos 38°, the same rule as the game's biome anchors (src/world.js bakeBiomes). A variant's anchors count for its
region; a cell is in a variant where that variant's weight passes 0.5. Also bakes the game's current dominant biome per cell
(same anchors and rule as bakeBiomes) so the map can compare the two."""
import json, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
COS = np.cos(np.radians(38))
J = lambda *p: json.load(open(os.path.join(ROOT, *p), encoding='utf-8'))


def land_mask(geo):
    g = geo['grid']; nx, ny = g['nx'], g['ny']
    m = np.zeros(nx * ny, bool); k = 0; L = geo['land']
    for i in range(0, len(L), 2):
        if L[i]: m[k:k + L[i + 1]] = True
        k += L[i + 1]
    return m.reshape(ny, nx)  # row 0 = southmost (lat0)


def weights(anchors, LON, LAT):
    w = np.zeros(LON.shape)
    for lon, lat, r in anchors:
        q = (((LON - lon) * COS) ** 2 + (LAT - lat) ** 2) / (2 * r * r)
        w += np.exp(-np.minimum(q, 700))
    return w


def bake():
    geo = J('data', 'geo', 'geo.json'); g = geo['grid']
    R = J('data', 'world', 'regions.json')
    nx, ny = g['nx'], g['ny']
    LON, LAT = np.meshgrid(g['lon0'] + (np.arange(nx) + .5) * g['d'], g['lat0'] + (np.arange(ny) + .5) * g['d'])
    land = land_mask(geo)
    regs = R['regions']; ids = [r['id'] for r in regs]
    W = np.zeros((len(regs), ny, nx))
    var_w = []  # (region index list, variant dict, weight)
    for i, r in enumerate(regs):
        W[i] = weights(r['anchors'], LON, LAT)
        for v in r.get('variants', []):
            vw = weights(v['anchors'], LON, LAT); W[i] += vw; var_w.append(([i], v, vw))
    for s in R.get('shared', []):
        var_w.append(([ids.index(x) for x in s['regions']], s, weights(s['anchors'], LON, LAT)))
    # log-domain argmax so far-away cells still pick their nearest region
    with np.errstate(divide='ignore'):
        reg = np.argmax(np.log(W + 1e-300), axis=0)
    reg_id = np.where(land, np.array(ids)[reg], 0).astype(np.int16)
    var = np.zeros((ny, nx), np.int16); vlist = []
    for k, (ris, v, vw) in enumerate(var_w, 1):
        inreg = np.isin(reg, ris) & land & (vw > 0.5)
        var[inreg] = k; vlist.append({'n': k, 'key': v['key'], 'name': v['name'], 'note': v.get('note', ''), 'edge': bool(v.get('edge')),
                                       'regions': [ids[i] for i in ris]})
    # the game's biomes today (src/world.js bakeBiomes: gaussian anchors, steppe fills the gaps)
    keys = list(J('data', 'world', 'biomes.json').keys())
    BW = np.zeros((len(keys), ny, nx))
    for lon, lat, k, s in J('data', 'world', 'biome_anchors.json'):
        q = (((LON - lon) * COS) ** 2 + (LAT - lat) ** 2) / (2 * s * s)
        BW[keys.index(k)] += np.where(q < 12, np.exp(-q), 0)
    tot = BW.sum(0); BW[keys.index('steppe')] += np.maximum(0, .02 - tot)
    biome = np.where(land, np.argmax(BW, 0) + 1, 0).astype(np.int16)  # 0 = sea, else keys[b-1]
    return dict(grid=g, land=land, region=reg_id, variant=var, variants=vlist, biome=biome, biome_keys=keys, R=R)


def cell(g, lon, lat):
    return int((lat - g['lat0']) / g['d']), int((lon - g['lon0']) / g['d'])


def summary(B):
    """Per region: cells, centroid label point, game biomes (% of cells), the cities in it with their culture kits."""
    g = B['grid']; reg = B['region']; out = {}
    cities = J('data', 'world', 'cities.json')
    keys = B['biome_keys']
    for r in B['R']['regions']:
        m = reg == r['id']; n = int(m.sum())
        bc = np.bincount(B['biome'][m], minlength=len(keys) + 1)[1:] if n else np.zeros(len(keys))
        bio = sorted([(keys[i], round(100 * c / max(n, 1))) for i, c in enumerate(bc) if c], key=lambda t: -t[1])
        out[r['id']] = {'cells': n, 'biomes': [b for b in bio if b[1] >= 3], 'cities': []}
        # label point: the cell deepest inside the region (distance transform by repeated erosion)
        if n:
            d = m.copy(); last = d
            while d.any():
                last = d
                e = d.copy(); e[1:] &= d[:-1]; e[:-1] &= d[1:]; e[:, 1:] &= d[:, :-1]; e[:, :-1] &= d[:, 1:]; d = e
            ys, xs = np.nonzero(last); k = len(ys) // 2
            out[r['id']]['label'] = [round(g['lon0'] + (xs[k] + .5) * g['d'], 2), round(g['lat0'] + (ys[k] + .5) * g['d'], 2)]
    for c in cities:
        y, x = cell(g, c['lon'], c['lat'])
        rid = int(reg[y, x]) if 0 <= y < reg.shape[0] and 0 <= x < reg.shape[1] else 0
        if rid == 0:  # a coastal city on a sea cell: take the nearest land cell's region
            ys, xs = np.nonzero(reg[max(0, y - 3):y + 4, max(0, x - 3):x + 4])
            if len(ys):
                k = np.argmin((ys - min(3, y)) ** 2 + (xs - min(3, x)) ** 2); rid = int(reg[max(0, y - 3) + ys[k], max(0, x - 3) + xs[k]])
        c['region'] = rid
        if rid: out[rid]['cities'].append([c['name'], c['culture']])
    return out, cities


# The research doc's key places, as game city ids, to check the shapes against.
EXPECT = {1: 'constantinople nicaea smyrna', 2: 'iconium caesarea sivas ancyra', 3: 'ayas', 4: 'trebizond sinope', 5: 'tiflis',
          6: 'ani erzurum erzincan', 7: 'acre', 8: 'damascus aleppo jerusalem gaza karak', 9: 'mosul', 10: 'baghdad', 11: 'cairo alexandria qus',
          12: 'aswan', 13: 'mecca medina taif ayla tabuk ula khaybar faid', 14: 'sanaa taizz aden shibam shihr zafar najran',
          15: 'tabriz baku derbent', 17: 'hamadan isfahan rayy', 18: 'yazd kerman', 19: 'hormuz', 20: 'nishapur merv herat zaranj kandahar',
          21: 'bukhara samarkand tashkent khujand osh', 22: 'urgench', 23: 'otrar taraz balasagun almaliq', 24: 'sarai caffa tana saraichik',
          27: 'balkh kabul', 28: 'badakhshan tashkurgan', 29: 'lhasa sakya ngari xining', 30: 'kashgar yarkand khotan aksu cherchen',
          31: 'qocho beshbalik kucha korla hami lop', 32: 'dunhuang jiuquan zhangye wuwei xingqing', 33: 'khanbaliq shangdu kaifeng zhending',
          34: 'jingzhao lanzhou luoyang datong', 35: 'chengdu', 36: 'quinsai yangzhou xiangyang ezhou tanzhou', 37: 'zaitun fuzhou guangzhou yongzhou',
          38: 'dali yachi yongchang jianchang', 39: 'lahore multan', 40: 'delhi kanauj varanasi mathura bihar kathmandu',
          41: 'lakhnauti sonargaon chittagong', 42: 'anhilwara cambay ajmer chittor', 43: 'devagiri pandharpur dvarasamudra thana',
          44: 'kanchipuram mylapore thanjavur madurai kayal', 45: 'pagan pegu martaban bhamo', 46: 'sukhothai', 47: 'angkor lavo',
          48: 'thanglong vijaya', 49: 'kedah tambralinga'}

if __name__ == '__main__':
    B = bake(); S, cities = summary(B)
    byid = {c['id']: c for c in cities}; bad = 0
    for rid, ids in EXPECT.items():
        for cid in ids.split():
            if byid[cid]['region'] != rid: bad += 1; print(f'  ✗ {cid} in {byid[cid]["region"]}, expected {rid}')
    print(f'{bad} cities off'); R = {r['id']: r for r in B['R']['regions']}
    for rid, s in S.items(): print(f"{rid:2} {R[rid]['name'][:34]:34} {s['cells']:6} cells  {s.get('label')}  {', '.join(f'{b}{p}' for b, p in s['biomes'][:4])}")
    print('variants', [(v['name'], int((B['variant'] == v['n']).sum())) for v in B['variants']])
