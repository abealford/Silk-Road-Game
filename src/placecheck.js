import { GEO } from './geo.js';
// ============================================================
//  PLACEMENT CHECKER and DEV MAP EXPORT (Caravan 0.6 "Foundations")
//  window.__place.check()  -> every placed object tested against the ground you see (W.meshHeight):
//                             floating, buried, overlapping, in a road, in a river; city floors that are not flat.
//  window.__place.export() -> the map data for tools/devmap (cities, roads, passes, sites, villages, props, bugs).
//  Run headless by tools/devmap/run_check.py. Admin-free: it only reads plans and builds village layouts off-scene.
// ============================================================
(() => {
  const FLOAT = 0.3,
    BURY = 1.2,
    ROAD_HW = 2.2;
  const r1 = v => Math.round(v * 10) / 10;

  // sample points of a footprint (world coordinates): centre, corners and edge midpoints of a rectangle, or a ring
  function footPts(rec) {
    const pts = [[rec.x, rec.z]];
    if (rec.w) {
      const c = Math.cos(rec.ry || 0),
        s = Math.sin(rec.ry || 0);
      const hw = rec.w / 2,
        hd = rec.d / 2;
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ]) {
        const lx = u * hw,
          lz = v * hd;
        pts.push([rec.x + lx * c + lz * s, rec.z - lx * s + lz * c]);
      }
    } else {
      const rr = rec.r * 0.92;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        pts.push([rec.x + Math.cos(a) * rr, rec.z + Math.sin(a) * rr]);
      }
    }
    return pts;
  }
  const radius = rec => (rec.w ? Math.hypot(rec.w, rec.d) / 2 : rec.r);

  // every placed object, as footprint records
  function collect(opt) {
    const G = window.__game,
      W = G.W,
      A = G.place;
    const recs = [];
    for (const s of A.sites) {
      if (s.kind === 'village') {
        const v = s.v;
        if (!v.houses || v.base === undefined) {
          const g = A.buildVillage(v);
          g.traverse(o => {
            if (o.geometry) o.geometry.dispose();
          });
        }
        for (const hh of v.houses)
          recs.push({
            kind: hh[5],
            src: v.type,
            parent: 'v' + W.villages.indexOf(v),
            x: v.x + hh[0],
            z: v.z + hh[1],
            w: hh[2],
            d: hh[3],
            ry: hh[4],
            base: v.base,
            skirt: v.skirt || 0,
          });
        recs.push({ kind: 'pad', src: v.type, parent: 'v' + W.villages.indexOf(v), x: v.x, z: v.z, r: v.r, base: v.base, padOnly: true });
      } else if (s.kind === 'lm' && !s.label && s.lm) {
        const fp = Math.max(2, s.fp || 4);
        if (s.lm.type === 'gate') {
          for (const f of A.lmFootings(s))
            recs.push({
              kind: 'gate',
              src: 'landmark',
              name: s.lm.name,
              parent: 'lm' + A.sites.indexOf(s),
              x: f.x,
              z: f.z,
              w: f.w,
              d: f.d,
              ry: s.ry,
              base: f.base,
              skirt: f.foot,
              onRoad: true,
              buryOk: true,
            });
          continue;
        }
        recs.push({
          kind: s.lm.type,
          src: 'landmark',
          name: s.lm.name,
          parent: 'lm' + A.sites.indexOf(s),
          x: s.x,
          z: s.z,
          r: fp,
          base: A.lmBase(s),
          skirt: s.skirt || 0,
          onRoad: !!(s.res && s.res.onRoad),
        });
      }
    }
    const PR = { serai: 6.5, beacon: 2.4, pavilion: 2.8, yurts: 7, flags: 1.2, cairn: 1.2, milestone: 0.6, ovoo: 1.2, chorten: 1.2, hanwall: 2 };
    for (const [, arr] of A.propBuckets)
      for (const it of arr) {
        if (it.t === 'hanwall') {
          for (const sg of A.hanwallSegs(it))
            recs.push({
              kind: 'hanwall',
              src: 'prop',
              parent: 'p' + it.seed,
              x: sg.x,
              z: sg.z,
              w: 5,
              d: 1.4,
              ry: it.ry,
              base: sg.base,
              buryOk: true,
            });
          continue;
        }
        recs.push({
          kind: it.t,
          src: 'prop',
          parent: 'p' + it.seed,
          x: it.x,
          z: it.z,
          r: it.r || PR[it.t] || 1.2,
          base: A.propBase(it),
          skirt: it.skirt || 0,
          buryOk: it.r <= 1.5,
        });
      }
    return recs;
  }

  function check(opt) {
    opt = opt || {};
    const G = window.__game,
      W = G.W;
    const t0 = performance.now();
    const recs = collect(opt);
    const bugs = [];
    const stats = { objects: recs.length, float: 0, bury: 0, road: 0, river: 0, overlap: 0, cityFloor: 0 };
    const hash = new Map();
    const HC = 64;
    const hk = (x, z) => Math.floor(x / HC) * 100003 + Math.floor(z / HC);
    for (const rec of recs) {
      const pts = footPts(rec);
      let mn = 1e9,
        mx = -1e9,
        road = false,
        river = false,
        roadAt = null;
      for (const [x, z] of pts) {
        const g = W.meshHeight(x, z);
        mn = Math.min(mn, g);
        mx = Math.max(mx, g);
        W.height(x, z);
        const o = W.OUT;
        if (!rec.onRoad && !rec.padOnly && o.pd < ROAD_HW) {
          road = true;
          roadAt = [x, z];
        }
        if (o.rd < o.rhw && o.rhw > 0) river = true;
      }
      const fl = rec.base - mn - (rec.skirt || 0),
        bu = mx - rec.base;
      const base = { kind: rec.kind, src: rec.src, name: rec.name, x: r1(rec.x), z: r1(rec.z), parent: rec.parent };
      if (rec.padOnly) {
        // a pad is not an object; it is "wrong" if the ground inside it is not flat (another carve ran over it)
        if (mx - mn > 0.6) {
          bugs.push(Object.assign({ type: 'padNotFlat', dev: r1(mx - mn) }, base));
          stats.padNotFlat = (stats.padNotFlat || 0) + 1;
        }
        continue;
      }
      if (fl > FLOAT) {
        bugs.push(Object.assign({ type: 'float', gap: r1(fl) }, base));
        stats.float++;
      }
      if (bu > BURY && !rec.buryOk) {
        bugs.push(Object.assign({ type: 'buried', depth: r1(bu) }, base));
        stats.bury++;
      }
      if (road) {
        bugs.push(Object.assign({ type: 'road', at: roadAt.map(r1) }, base));
        stats.road++;
      }
      if (river) {
        bugs.push(Object.assign({ type: 'river' }, base));
        stats.river++;
      }
      const k = hk(rec.x, rec.z);
      let a = hash.get(k);
      if (!a) hash.set(k, (a = []));
      a.push(rec);
    }
    // overlaps between objects of different parents (a village's own houses are kept apart by its own grid)
    const seen = new Set();
    for (const rec of recs) {
      if (rec.padOnly) continue;
      const R = radius(rec) * 0.8;
      const cx = Math.floor(rec.x / HC),
        cz = Math.floor(rec.z / HC);
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++) {
          const arr = hash.get((cx + a) * 100003 + (cz + b));
          if (!arr) continue;
          for (const o of arr) {
            if (o === rec || o.parent === rec.parent) continue;
            const key = rec.parent < o.parent ? rec.parent + '|' + o.parent : o.parent + '|' + rec.parent;
            if (seen.has(key)) continue;
            const d = Math.hypot(o.x - rec.x, o.z - rec.z);
            if (d < R + radius(o) * 0.8) {
              seen.add(key);
              bugs.push({
                type: 'overlap',
                kind: rec.kind + ' / ' + o.kind,
                src: rec.src + ' / ' + o.src,
                x: r1((rec.x + o.x) / 2),
                z: r1((rec.z + o.z) / 2),
                parent: key,
              });
              stats.overlap++;
            }
          }
        }
    }
    // city floors: inside the walls the ground should be the city's level
    for (const c of W.cities) {
      let worst = 0,
        wx = 0,
        wz = 0;
      const st = Math.max(6, c.R / 12);
      for (let x = -c.R; x <= c.R; x += st)
        for (let z = -c.R; z <= c.R; z += st) {
          if (x * x + z * z > (c.R - 2) * (c.R - 2)) continue;
          W.height(c.x + x, c.z + z);
          const o = W.OUT;
          if (o.rhw > 0 && o.rd < o.rhw + 10) continue;
          if (o.sea > 0.05 || o.lake > 0.05) continue;
          const g = W.meshHeight(c.x + x, c.z + z);
          const dv = Math.abs(g - c.h);
          if (dv > worst) {
            worst = dv;
            wx = c.x + x;
            wz = c.z + z;
          }
        }
      if (worst > FLOAT) {
        bugs.push({ type: 'cityFloor', kind: 'city', src: 'city', name: c.name, x: r1(wx), z: r1(wz), dev: r1(worst), parent: 'c' + c.id });
        stats.cityFloor++;
      }
    }
    stats.bugs = bugs.length;
    stats.ms = Math.round(performance.now() - t0);
    const byKind = {};
    for (const b of bugs) {
      const k = b.type + ':' + b.src;
      byKind[k] = (byKind[k] || 0) + 1;
    }
    stats.byKind = byKind;
    return { stats, bugs };
  }

  // the dev map's data, straight from the running game
  function exportMap() {
    const G = window.__game,
      W = G.W,
      A = G.place,
      P = W.P;
    const ll = (x, z) => {
      const q = W.toLL(x, z);
      return [Math.round(q[0] * 1e4) / 1e4, Math.round(q[1] * 1e4) / 1e4];
    };
    const cities = W.cities.map(c => ({
      id: c.id,
      name: c.name,
      ll: ll(c.x, c.z),
      x: r1(c.x),
      z: r1(c.z),
      R: r1(c.R),
      tier: c.tier,
      culture: c.culture,
      polity: c.polity,
      h: r1(c.h),
    }));
    const roads = W.edges.map((e, k) => {
      const pts = [];
      for (let j = 0; j < e.n; j += 12) pts.push(ll(P.X[e.start + j], P.Z[e.start + j]));
      pts.push(ll(P.X[e.start + e.n - 1], P.Z[e.start + e.n - 1]));
      return {
        a: e.a,
        b: e.b,
        cls: e.cls || e.kind || 'main',
        main: W.mainRoute
          ? W.mainRoute.some(m => m === e || m === e.id || m === k || (m && m.id !== undefined && m.id === e.id) || (m && m.a === e.a && m.b === e.b))
          : false,
        len: Math.round(e.len),
        pts,
      };
    });
    const passes = (W.passes || []).map(p => ({
      ll: ll(p.x, p.z),
      name: p.name,
      h: r1(p.h || 0),
      grade: p.grade ? Math.round(p.grade * 1000) / 10 : null,
    }));
    const sites = A.sites
      .filter(s => s.kind === 'lm' && s.lm)
      .map(s => ({ type: s.lm.type, name: s.lm.name, ll: ll(s.x, s.z), x: r1(s.x), z: r1(s.z) }));
    const villages = W.villages.map(v => ({ type: v.type, ll: ll(v.x, v.z), x: r1(v.x), z: r1(v.z), n: v.n, walk: !!v.walk, culture: v.culture }));
    const props = [];
    for (const [, arr] of A.propBuckets) for (const it of arr) if (it.t !== 'hanwall') props.push({ t: it.t, ll: ll(it.x, it.z) });
    const rivers = (GEO.rivers || []).map(r => {
      const pts = [];
      for (let i = 0; i < r.pts.length; i += 2) pts.push([r.pts[i] / 100, r.pts[i + 1] / 100]);
      return { name: r.name, pts };
    });
    const lakes = (W.lakes || []).map(L => ({ name: L.name, ll: ll(L.x, L.z) }));
    const bridges = (W.bridges || []).filter(b => b.name).map(b => ({ name: b.name, ll: ll(b.x, b.z) }));
    return { cities, roads, passes, sites, villages, props, rivers, lakes, bridges, K: W.K };
  }

  window.__place = { check, collect, export: exportMap, footPts };
})();
