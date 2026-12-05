// ============================================================
//  P1 (Option B): BENCHMARK MODE
// ============================================================
// Admin → Benchmark. Flies the camera through the six heaviest scenes of the game, about 20 s each,
// and records frame rate, 1% lows, frame times, main-thread (CPU) time, draw calls, triangles, memory
// and load time. Each pass (Low, Medium, High, Deck = Low at 1280 x 800) runs on a fresh page load,
// so load time is measured too. The player's saves are set aside first and put back at the end.
// The report is plain text, ready to copy into a chat or a GitHub issue.
// Since Lodestone 0.1.2 it also has:
//   - an Effects pass (High, two scenes, each run again with clouds, shadows, AO, reflections and sun rays switched off
//     one at a time, then all five off), to see what each effect costs;
//   - a stutter log: for every frame over 50 ms, what ran in it (the parts of the game loop, chunk and city builds,
//     new shaders compiled, a drop in the JS heap = garbage collection likely, or none of the game's JS = GPU or browser);
//   - GPU time per frame, when the browser exposes EXT_disjoint_timer_query_webgl2;
//   - a note when the window isn't full screen (runs are only comparable at the same size).
// Since Lodestone 0.1.3: each pass sets the render scale (silkroad_render): High runs at 100%, 75% and auto (dynamic
// resolution), the others at 100%, never with a frame cap; the report shows the internal render size, the canvas size
// and the average render scale per scene.
//
// This file is included FIRST in the page (before three.js), because it has to:
//   1. put the saves back if a run was cut short (before the game reads them), and
//   2. time every requestAnimationFrame callback (the game's main-thread work per frame).
// Everything else waits for the game to load.
(() => {
  const VERSION = 'Lodestone 0.1.4 + regions 7-8 terrain test 1';
  const K_BACKUP = 'silkroad_bench_backup',
    K_RUN = 'silkroad_bench_run',
    K_RES = 'silkroad_bench_results';
  const BENCH_KEYS = [K_BACKUP, K_RUN, K_RES];
  const ls = {
    get: k => {
      try {
        return localStorage.getItem(k);
      } catch (e) {
        return null;
      }
    },
    set: (k, v) => {
      try {
        localStorage.setItem(k, v);
      } catch (e) {}
    },
    del: k => {
      try {
        localStorage.removeItem(k);
      } catch (e) {}
    },
  };
  const jget = (k, d) => {
    try {
      return JSON.parse(ls.get(k)) || d;
    } catch (e) {
      return d;
    }
  };
  const gameKeys = () => {
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('silkroad_') && !BENCH_KEYS.includes(k)) out.push(k);
      }
    } catch (e) {}
    return out;
  };
  function backup() {
    const o = {};
    for (const k of gameKeys()) o[k] = ls.get(k);
    ls.set(K_BACKUP, JSON.stringify(o));
  }
  function restore() {
    const o = jget(K_BACKUP, null);
    if (!o) return false;
    for (const k of gameKeys()) ls.del(k);
    for (const k in o) ls.set(k, o[k]);
    ls.del(K_BACKUP);
    return true;
  }

  // ---- 1. a run that was cut short more than 10 minutes ago (tab closed, crash): put the saves back
  let RUN = jget(K_RUN, null);
  if (RUN && Date.now() - (RUN.beat || 0) > 10 * 60 * 1000) {
    RUN.aborted = 'the page was closed during the run';
    finishRun(RUN, false);
    RUN = null;
  }
  if (!RUN && ls.get(K_BACKUP)) restore();

  // ---- 2. main-thread time per frame: every animation-frame callback is timed and summed per frame
  //         (and, while measuring, its GPU time, when the browser has a GPU timer)
  const CPU = { ts: -1, acc: 0, last: 0 };
  const GPU = { on: false, gl: null, ext: null, free: [], pending: [], frames: new Map(), disjoint: 0, why: '' };
  const rawRAF = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = cb =>
    rawRAF(ts => {
      if (ts !== CPU.ts) {
        CPU.last = CPU.acc;
        CPU.acc = 0;
        CPU.ts = ts;
      }
      const q = GPU.on && M.on ? gpuBegin(ts) : null;
      const t0 = performance.now();
      try {
        cb(ts);
      } finally {
        CPU.acc += performance.now() - t0;
        if (q) gpuEnd(q);
      }
    });

  // ---- 3. the parts of each frame (game.js calls PROF.add(part, ms) and PROF.n(thing) while it works; the benchmark reads them once a frame)
  const PROF = {
    cur: {},
    cnt: {},
    add(k, ms) {
      this.cur[k] = (this.cur[k] || 0) + ms;
    },
    n(k) {
      this.cnt[k] = (this.cnt[k] || 0) + 1;
    },
    take() {
      const o = { t: this.cur, n: this.cnt };
      this.cur = {};
      this.cnt = {};
      return o;
    },
  };
  window.PROF = PROF;

  // ---- 4. GPU time per frame (EXT_disjoint_timer_query_webgl2; Chrome may not expose it)
  function gpuInit(gl) {
    GPU.gl = gl;
    try {
      GPU.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    } catch (e) {}
    if (!GPU.ext) GPU.why = 'the browser does not expose a GPU timer (EXT_disjoint_timer_query_webgl2)';
    return !!GPU.ext;
  }
  function gpuBegin(ts) {
    const gl = GPU.gl;
    if (GPU.pending.length > 240) return null; // results stopped coming back: don't pile up queries
    const q = GPU.free.pop() || gl.createQuery();
    try {
      gl.beginQuery(GPU.ext.TIME_ELAPSED_EXT, q);
    } catch (e) {
      GPU.free.push(q);
      return null;
    }
    return { q, ts };
  }
  function gpuEnd(o) {
    try {
      GPU.gl.endQuery(GPU.ext.TIME_ELAPSED_EXT);
    } catch (e) {}
    GPU.pending.push(o);
  }
  function gpuPoll() {
    const gl = GPU.gl;
    if (!gl || !GPU.pending.length) return;
    let dis = false;
    try {
      dis = gl.getParameter(GPU.ext.GPU_DISJOINT_EXT);
    } catch (e) {}
    while (GPU.pending.length) {
      const o = GPU.pending[0];
      if (!gl.getQueryParameter(o.q, gl.QUERY_RESULT_AVAILABLE)) break;
      GPU.pending.shift();
      const ns = gl.getQueryParameter(o.q, gl.QUERY_RESULT);
      GPU.free.push(o.q);
      if (dis) {
        GPU.disjoint++;
        continue;
      }
      GPU.frames.set(o.ts, (GPU.frames.get(o.ts) || 0) + ns / 1e6);
    }
  }

  // ---- load timing (from the start of navigation)
  const LOAD = { world: null, textures: null, journey: null };
  const H = () => window.HOOKS || {};
  const G = () => window.__game;
  const worldReady = () => {
    try {
      return !!(G() && G().W && G().W.cities.every(c => c.gates));
    } catch (e) {
      return false;
    }
  };
  const texReady = () => {
    try {
      return !!(window.__gfx && __gfx.surf && __gfx.surf.state && __gfx.surf.state.ready);
    } catch (e) {
      return false;
    }
  };
  (function watchLoad() {
    if (LOAD.world === null && worldReady()) LOAD.world = performance.now();
    if (LOAD.textures === null && texReady()) LOAD.textures = performance.now();
    if (LOAD.world === null || LOAD.textures === null) setTimeout(watchLoad, 100);
  })();

  // ---------------------------------------------------------------- helpers
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function until(fn, ms, step) {
    const t0 = performance.now();
    while (performance.now() - t0 < (ms || 30000)) {
      try {
        if (fn()) return true;
      } catch (e) {}
      await sleep(step || 100);
    }
    return false;
  }
  const $ = s => document.querySelector(s);
  const click = s => {
    const e = $(s);
    if (e) e.click();
    return !!e;
  };
  const fmt = (n, d) =>
    n === null || n === undefined || isNaN(n)
      ? '-'
      : Number(n).toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  const mb = b => (b ? Math.round(b / 1048576) : null);
  const EYE = 1.62;
  // a smooth deterministic random for lightning spots
  let seed = 1;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // points along a road, starting a fraction t along the edge a→b, for a distance in world units (negative: backwards)
  function roadPts(a, b, t, back, ahead) {
    const W = G().W,
      P = W.P;
    const e = W.edges.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a));
    if (!e) throw new Error('no road ' + a + '–' + b);
    const dir = e.a === a ? 1 : -1;
    const tt = dir > 0 ? t : 1 - t;
    const j0 = e.start + Math.round(tt * (e.n - 1));
    const walk = (d, s) => {
      const out = [];
      let j = j0,
        acc = 0;
      while (acc < d) {
        const k = j + s;
        if (k < e.start || k > e.start + e.n - 1) break;
        acc += Math.hypot(P.X[k] - P.X[j], P.Z[k] - P.Z[j]);
        j = k;
        out.push([P.X[j], P.Z[j]]);
      }
      return out;
    };
    const before = walk(back, -dir).reverse(),
      after = walk(ahead, dir);
    return [...before, [P.X[j0], P.Z[j0]], ...after];
  }
  function pathOf(pts) {
    const L = [0];
    for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts, L, len: L[L.length - 1] };
  }
  function at(path, s) {
    const { pts, L } = path;
    const n = pts.length;
    if (s > path.len && n > 1) {
      const a = pts[n - 2],
        b = pts[n - 1],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        e = s - path.len;
      return [b[0] + ((b[0] - a[0]) / l) * e, b[1] + ((b[1] - a[1]) / l) * e];
    } // past the end: keep going straight
    s = Math.max(0, Math.min(path.len, s));
    let i = 1;
    while (i < L.length - 1 && L[i] < s) i++;
    const k = (s - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1]);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
  }
  // put the camera on a path: constant speed, looking a little ahead, at eye height
  let yawS = null;
  function fly(path, k, pitch) {
    const W = G().W,
      p = H().player;
    const s = k * path.len;
    const [x, z] = at(path, s);
    const [lx, lz] = at(path, s + 14);
    const want = Math.atan2(-(lx - x), -(lz - z));
    if (yawS === null) yawS = want;
    let d = want - yawS;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    yawS += d * 0.08;
    p.x = x;
    p.z = z;
    p.y = W.walkHeight(x, z) + EYE;
    p.yaw = yawS;
    p.pitch = pitch || 0;
  }
  function orbit(cx, cz, r, k, turns, a0, lookIn) {
    const W = G().W,
      p = H().player;
    const a = (a0 || 0) + k * Math.PI * 2 * (turns || 1);
    const x = cx + Math.sin(a) * r,
      z = cz + Math.cos(a) * r;
    p.x = x;
    p.z = z;
    p.y = W.walkHeight(x, z) + EYE;
    p.yaw = lookIn ? Math.atan2(-(cx - x), -(cz - z)) : a;
    p.pitch = lookIn ? -0.08 : 0;
  }
  const CV = () => window.__cv,
    EN = () => window.__enc;
  const setClock = t => {
    if (CV() && CV().setT) CV().setT(t);
  };
  const weather = w => {
    if (window.__gfx && __gfx.setWeather) __gfx.setWeather(w, 'here');
  };

  // ---------------------------------------------------------------- the six scenes
  // Each scene: setup() places the player and the world state, returns a drive(k, dt) for k = 0..1 over the scene.
  const SCENES = [
    {
      id: 'city',
      name: 'Big city by day',
      where:
        'Cairo (largest tier): in through a gate, along the main street and the covered bazaar to the square, then a look around the square; noon, clear sky',
      setup: async () => {
        H().placeAtCity('cairo');
        const c = G().W.cityById.cairo;
        const L = (c.corrLines || []).filter(l => l.length > 3).map(l => l.map(p => [p[0] + c.x, p[1] + c.z]));
        let pts;
        if (L.length) {
          const A = L[0].slice().reverse();
          const a0 = A[0],
            a1 = A[1];
          const dx = a0[0] - a1[0],
            dz = a0[1] - a1[1],
            dl = Math.hypot(dx, dz) || 1;
          pts = [[a0[0] + (dx / dl) * 60, a0[1] + (dz / dl) * 60], ...A];
        } else {
          const g = c.gates[0];
          pts = [
            [g.gx, g.gz],
            [c.x, c.z],
          ];
        }
        const path = pathOf(pts);
        weather('clear');
        let y0 = null;
        return k => {
          setClock(45);
          if (k < 0.75) {
            fly(path, k / 0.75);
            return;
          }
          const p = H().player;
          if (y0 === null) y0 = p.yaw;
          p.yaw = y0 + ((k - 0.75) / 0.25) * Math.PI * 1.25;
          p.pitch = 0.04;
        };
      },
    },
    {
      id: 'forest',
      name: 'Dense forest',
      where: 'Jungle on the road from Pagan to Pegu (the thickest forest on any road), morning',
      setup: async () => {
        G().placeOnEdge('pagan', 'pegu', 0.45);
        const path = pathOf(roadPts('pagan', 'pegu', 0.45, 0, 240));
        weather('clear');
        return k => {
          setClock(25);
          fly(path, k);
        };
      },
    },
    {
      id: 'pass',
      name: 'High pass',
      where: 'Over the Wakhjir Pass (Badakhshan–Tashkurgan), long views, late morning',
      setup: async () => {
        const t = 0.809;
        G().placeOnEdge('badakhshan', 'tashkurgan', t);
        const path = pathOf(roadPts('badakhshan', 'tashkurgan', t, 150, 150));
        weather('clear');
        return k => {
          setClock(35);
          fly(path, k, 0.02);
        };
      },
    },
    {
      id: 'camp',
      name: 'Campfire at night',
      where: 'A wild camp with a big fire on the Acre–Damascus road; the camera circles the camp',
      setup: async () => {
        G().placeOnEdge('acre', 'damascus', 0.5);
        weather('clear');
        setClock(112);
        const cv = CV();
        // Lodestone 0.1.4: a second try if the first was turned away (a fade still running on a slow machine)
        for (let i = 0; i < 2 && cv && !cv.camp; i++) {
          await cv.startCamp({ forced: true });
          await until(() => cv.camp, 8000);
        }
        try {
          cv.act('gather');
        } catch (e) {}
        try {
          cv.act('fire', 'big');
        } catch (e) {}
        try {
          cv.act('fire');
        } catch (e) {}
        // Lodestone 0.1.4: if there was no wood to light it (it depends on the journey's start), light it anyway
        try {
          if (cv.camp && cv.camp.fire && !cv.camp.fire.userData.flame.visible) {
            cv.camp.st.fire = 'big';
            cv.camp.fire.userData.flame.visible = true;
          }
        } catch (e) {}
        const p = H().player;
        const cx = p.x,
          cz = p.z;
        let f = null;
        try {
          const cg = cv.camp && cv.camp.group;
          if (cg) {
            cg.updateMatrixWorld(true);
            cg.traverse(o => {
              if (!f && o.isPointLight) {
                const v = o.getWorldPosition(new THREE.Vector3());
                f = [v.x, v.z];
              }
            });
          }
        } catch (e) {}
        const [fx, fz] = f || [cx, cz];
        return k => {
          setClock(112);
          orbit(fx, fz, 9, k, 1, 0, true);
        };
      },
    },
    {
      id: 'storm',
      name: 'Storm',
      where: 'A thunderstorm with rain and lightning on the Erzurum–Tabriz road, afternoon',
      setup: async () => {
        G().placeOnEdge('erzurum', 'tabriz', 0.3);
        const path = pathOf(roadPts('erzurum', 'tabriz', 0.3, 0, 200));
        weather('storm');
        seed = 7;
        let bolt = 2;
        return (k, dt) => {
          setClock(60);
          fly(path, k);
          bolt -= dt;
          if (bolt < 0) {
            bolt = 3.5;
            try {
              const p = H().player;
              __gfx.sky.strikeNow(p.x + (rnd() - 0.5) * 600, p.z - 200 - rnd() * 400);
            } catch (e) {}
          }
        };
      },
    },
    {
      id: 'fight',
      name: 'Big fight',
      where: 'Six Mongol raiders against you and six hired men on the Damascus–Aleppo road; the camera turns slowly',
      setup: async () => {
        G().placeOnEdge('damascus', 'aleppo', 0.45);
        weather('clear');
        setClock(40);
        const J = H().J,
          s = J && J.S;
        if (s) {
          s.hires = Object.assign({}, s.hires, { guard: 4, bowman: 2 });
          try {
            J.rebuildCaravan();
          } catch (e) {}
        }
        const en = EN();
        if (en) {
          en.meetNow('mongol_raid');
          await sleep(300);
          try {
            en.fight();
          } catch (e) {}
        }
        const p = H().player;
        const cx = p.x,
          cz = p.z,
          y0 = p.yaw;
        return k => {
          setClock(40);
          const en = EN();
          const F = en && en.F;
          // a fight that lasts the whole scene: you can't be hurt, nobody falls, and the raiders never lose heart
          if (F) {
            F.inv = 5;
            F.courage = 100;
            F.broke = false;
            for (const f of F.foes) if (!f.gone && f.hp !== undefined) f.hp = Math.max(f.hp, 9);
            for (const a of F.allies) if (!a.out) a.hp = Math.max(a.hp, 9);
          }
          p.x = cx;
          p.z = cz;
          p.y = G().W.walkHeight(cx, cz) + EYE;
          p.yaw = y0 + k * Math.PI * 2;
          p.pitch = -0.05;
        };
      },
    },
  ];
  async function cleanup() {
    try {
      const en = EN();
      if (en && en.F && en.F.on) {
        en.killAll();
        await sleep(500);
      }
      if (en) en.despawn();
    } catch (e) {}
    try {
      const cv = CV();
      if (cv && cv.camp) {
        await cv.breakCamp();
        await until(() => !cv.camp, 5000);
      }
    } catch (e) {}
    // close any panel the game opened
    for (let i = 0; i < 3; i++) {
      document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
      await sleep(50);
    }
    try {
      if (window.__admin && __admin.open) __admin.close();
    } catch (e) {}
  }

  // ---------------------------------------------------------------- measuring
  const M = { on: false, frames: [], stut: [], last: 0, t0: 0, drive: null, t: 0, dur: 20, mem: { heap: 0 }, heapLast: 0, prog: 0 };
  // other long tasks (timers, input, the browser's own work) that land between frames
  const LONG = [];
  try {
    new PerformanceObserver(l => {
      if (!M.on) return;
      for (const e of l.getEntries()) LONG.push([e.startTime, e.duration]);
      if (LONG.length > 400) LONG.splice(0, LONG.length - 400);
    }).observe({ type: 'longtask', buffered: false });
  } catch (e) {}
  function tick(ts) {
    rawRAF(tick); // not timed: the benchmark's own bookkeeping
    if (GPU.on) gpuPoll();
    const pf = PROF.take(); // the parts of the frame that just ended (this callback runs before the game's loop)
    if (!M.on) return;
    const now = performance.now();
    const r = G() && G().renderer;
    if (r) r.info.autoReset = false;
    // the game's JS in the frame that just ended (0.1.1 read the frame before it: same averages, now lined up with the frame time)
    const cpu = CPU.ts === ts ? CPU.last : CPU.acc;
    const heap = performance.memory ? performance.memory.usedJSHeapSize : 0;
    const prog = r && r.info.programs ? r.info.programs.length : 0;
    if (M.last) {
      const inf = r && r.info;
      const ft = now - M.last;
      const g = G();
      M.frames.push([ft, cpu, inf ? inf.render.calls : 0, inf ? inf.render.triangles : 0, g && g.render ? g.render.scaleNow() : 1]);
      if (ft > 50) M.stut.push(stutterOf(ft, cpu, pf, heap, prog, M.last, now));
    }
    if (r) r.info.reset();
    M.last = now;
    M.heapLast = heap;
    M.prog = prog;
    if (heap) M.mem.heap = Math.max(M.mem.heap, heap);
  }
  rawRAF(tick);
  // what ran in a frame over 50 ms
  function stutterOf(ft, cpu, pf, heap, prog, t0, t1) {
    const parts = Object.entries(pf.t)
      .filter(([, v]) => v >= 2)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => [k, Math.round(v)]);
    let other = 0;
    for (const [st, d] of LONG) if (st + d > t0 && st < t1) other += Math.min(st + d, t1) - Math.max(st, t0);
    const o = {
      t: +((t1 - M.t0) / 1000).toFixed(2),
      ms: Math.round(ft),
      cpu: Math.round(cpu),
      parts,
      chunks: pf.n.chunk || 0,
      sites: (pf.n.site || 0) + (pf.n.sitePart ? 1 : 0),
      shaders: Math.max(0, prog - M.prog),
      heapDrop: M.heapLast && heap ? Math.round((M.heapLast - heap) / 1048576) : 0,
      longTask: Math.round(other),
    };
    const why = [];
    if (o.shaders) why.push(`${o.shaders} new shader${o.shaders > 1 ? 's' : ''} compiled`);
    if (o.chunks) why.push(`${o.chunks} terrain chunk${o.chunks > 1 ? 's' : ''} built`);
    if (o.sites) why.push('a city or village being built');
    if (o.heapDrop >= 8) why.push(`JS heap fell ${o.heapDrop} MB (garbage collection likely)`);
    if (o.cpu < ft * 0.35 && o.longTask < ft * 0.35) why.push("little of the game's JS (GPU or browser)");
    else if (o.longTask > o.cpu + 15) why.push(`other work outside the frame (${o.longTask} ms long task)`);
    o.why = why.join('; ') || (parts.length ? 'mostly ' + parts[0][0] : '?');
    return o;
  }
  function stats(F) {
    const n = F.length;
    if (!n) return null;
    const ft = F.map(f => f[0]);
    const tot = ft.reduce((a, b) => a + b, 0);
    const srt = ft.slice().sort((a, b) => a - b);
    const q = p => srt[Math.min(n - 1, Math.floor(p * (n - 1)))];
    const worst = srt.slice(Math.floor(n * 0.99));
    const w1 = worst.reduce((a, b) => a + b, 0) / Math.max(1, worst.length);
    const avg = i => F.reduce((a, f) => a + f[i], 0) / n;
    const mx = i => F.reduce((a, f) => Math.max(a, f[i]), 0);
    return {
      frames: n,
      secs: tot / 1000,
      fps: (n * 1000) / tot,
      low1: 1000 / w1,
      med: q(0.5),
      p95: q(0.95),
      max: srt[n - 1],
      cpu: avg(1),
      cpuMax: mx(1),
      calls: avg(2),
      callsMax: mx(2),
      tris: avg(3),
      trisMax: mx(3),
      stutter: ft.filter(t => t > 50).length,
      scale: avg(4) || 1,
      scaleMin: F.reduce((a, f) => Math.min(a, f[4] || 1), 1),
      scaleMax: mx(4) || 1,
    };
  }
  // GPU ms per frame from the timer queries of one measured scene
  function gpuStats() {
    const v = [...GPU.frames.values()];
    GPU.frames = new Map();
    if (!v.length) return null;
    v.sort((a, b) => a - b);
    return { avg: v.reduce((a, b) => a + b, 0) / v.length, p95: v[Math.min(v.length - 1, Math.floor(0.95 * (v.length - 1)))], n: v.length };
  }
  // a short summary of a scene's stutters: the worst eight, and how often each cause came up
  function stutterSummary(list) {
    const c = { shaders: 0, chunks: 0, sites: 0, gc: 0, gpu: 0, other: 0 };
    for (const s of list) {
      if (s.shaders) c.shaders++;
      if (s.chunks) c.chunks++;
      if (s.sites) c.sites++;
      if (s.heapDrop >= 8) c.gc++;
      if (/GPU or browser/.test(s.why)) c.gpu++;
      if (/outside the frame/.test(s.why)) c.other++;
    }
    return {
      n: list.length,
      causes: c,
      worst: list
        .slice()
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 8),
    };
  }
  function memNow() {
    const r = G().renderer;
    const i = r.info;
    return {
      heap: mb(M.mem.heap || (performance.memory && performance.memory.usedJSHeapSize)),
      geo: i.memory.geometries,
      tex: i.memory.textures,
      prog: i.programs ? i.programs.length : null,
    };
  }

  // ---------------------------------------------------------------- the run
  function hud(t) {
    let e = $('#bench-hud');
    if (!e) {
      e = document.createElement('div');
      e.id = 'bench-hud';
      document.body.appendChild(e);
    }
    e.innerHTML = t;
  }
  const css = document.createElement('style');
  css.textContent = `body.bench * { visibility:hidden !important; cursor:none !important } body.bench #c, body.bench #bench-hud, body.bench #bench-hud * { visibility:visible !important }
    #bench-hud { position:fixed; left:12px; top:10px; z-index:200; padding:6px 12px; font:13px/1.45 Georgia, serif; color:#fff3dc; background:rgba(20,12,6,.72); border:1px solid #b89a62; border-radius:2px; pointer-events:none; display:none } body.bench #bench-hud { display:block }
    #bench-rep { position:fixed; inset:0; z-index:300; display:flex; align-items:center; justify-content:center; background:rgba(20,12,6,.55) } #bench-rep .bx { width:min(1000px,94vw); max-height:90vh; display:flex; flex-direction:column; background:linear-gradient(#f6ecd2,#ecdcb4); color:#2e1e10; border:2px solid #7a1f12; box-shadow:0 12px 40px #000a; font:15px/1.4 Georgia, serif }
    #bench-rep h3 { margin:0; padding:10px 16px; font:bold 20px Cinzel, Georgia, serif; color:#7a1f12; border-bottom:1px solid #b89a62 } #bench-rep pre { margin:0; padding:12px 16px; overflow:auto; flex:1; font:12px/1.4 ui-monospace, Menlo, monospace; white-space:pre; user-select:text }
    #bench-rep .ft { display:flex; gap:8px; padding:10px 16px; border-top:1px solid #b89a62 } #bench-rep button { font:14px Georgia, serif; padding:5px 14px; border:1px solid #8a6a3a; background:#f8eed6; cursor:pointer } #bench-rep button.p { background:#7a1f12; color:#fff3dc }`;
  document.head.appendChild(css);
  const PASSES = {
    // rs = the render scale for the pass (0.1.3): a number = fixed, 'auto' = dynamic resolution
    low: { q: 'low', deck: false, name: 'Low', short: 'Low', rs: 1 },
    medium: { q: 'medium', deck: false, name: 'Medium', short: 'Medium', rs: 1 },
    high100: { q: 'high', deck: false, name: 'High 100%', short: 'High 100%', rs: 1 },
    high: { q: 'high', deck: false, name: 'High 75%', short: 'High 75%', rs: 0.75 },
    highauto: { q: 'high', deck: false, name: 'High auto', short: 'High auto', rs: 'auto' },
    deck: { q: 'low', deck: true, name: 'Deck (Low, 1280 x 800)', short: 'Deck', rs: 1 },
    effects: { q: 'high', deck: false, name: 'Effects (High 100%)', short: 'Effects', effects: true, rs: 1 },
  };
  // the Effects pass: two scenes on High, each run with all effects, then with one switched off at a time, then all five off
  const FX_SCENES = ['forest', 'pass'];
  const FX_KEYS = ['clouds', 'shadows', 'ao', 'ssr', 'rays'];
  const FX = [
    { id: 'all', name: 'All on', off: [] },
    { id: 'clouds', name: 'No clouds', off: ['clouds'] },
    { id: 'shadows', name: 'No shadows', off: ['shadows'] },
    { id: 'ao', name: 'No AO', off: ['ao'] },
    { id: 'ssr', name: 'No reflections', off: ['ssr'] },
    { id: 'rays', name: 'No sun rays', off: ['rays'] },
    { id: 'none', name: 'All five off', off: FX_KEYS },
    { id: 'all2', name: 'All on again', off: [] }, // the same as the first run: the gap between the two is the noise
  ];
  function setFx(off) {
    const A = window.__gfx && __gfx.atm;
    if (!A) return;
    for (const k of FX_KEYS) A[k] = off.includes(k) ? 0 : 1;
  }
  const isFull = () => !!document.fullscreenElement || (Math.abs(innerWidth - screen.width) <= 2 && innerHeight >= screen.height - 40); // macOS full screen may leave the notch strip
  let aborting = false;
  window.addEventListener(
    'keydown',
    e => {
      if (!document.body.classList.contains('bench') || e.code !== 'Escape' || !e.isTrusted) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      aborting = true;
      hud('Stopping the benchmark…');
    },
    true
  );

  function start(opt) {
    const passes = (opt.passes || ['low', 'medium', 'high', 'deck']).filter(p => PASSES[p]);
    if (!passes.length) return;
    backup();
    const run = {
      id: Date.now(),
      date: new Date().toISOString(),
      passes,
      idx: 0,
      dur: opt.dur || 20,
      scenes: opt.scenes || SCENES.map(s => s.id),
      results: [],
      beat: Date.now(),
      quality: opt.quality || null, // sandbox tests only: run every pass at this preset (software rendering can't do High)
      prevQuality: ls.get('silkroad_quality'),
      prevDeck: ls.get('silkroad_deckview'),
    };
    ls.set(K_RUN, JSON.stringify(run));
    nextPage(run);
  }
  function nextPage(run) {
    // a clean slate for each pass: no journey save, so the journey starts fresh in Acre; the pass's settings
    for (const k of ['silkroad_caravan_v1', 'silkroad_chapters_v2']) ls.del(k);
    const ps = PASSES[run.passes[run.idx]];
    ls.set('silkroad_quality', run.quality || ps.q);
    ls.set('silkroad_deckview', ps.deck ? '1' : '0');
    ls.set('silkroad_render', JSON.stringify({ scale: ps.rs === undefined ? 1 : ps.rs, cap: 0, sharp: 0.5 }));
    run.beat = Date.now();
    ls.set(K_RUN, JSON.stringify(run));
    location.reload();
  }
  function finishRun(run, reload) {
    const all = jget(K_RES, []);
    all.unshift({ id: run.id, date: run.date, dur: run.dur, results: run.results, aborted: run.aborted || null, env: run.env || null });
    ls.set(K_RES, JSON.stringify(all.slice(0, 12)));
    ls.del(K_RUN);
    restore();
    ls.set('silkroad_bench_show', String(run.id));
    if (reload) location.reload();
  }
  function envInfo() {
    const r = G().renderer,
      gl = r.getContext();
    let gpu = '';
    try {
      const x = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } catch (e) {}
    const ua = navigator.userAgent;
    const chrome = (ua.match(/Chrome\/([\d.]+)/) || [])[1];
    const os = /Mac OS X ([\d_]+)/.test(ua)
      ? 'macOS ' + RegExp.$1.replace(/_/g, '.')
      : /Windows/.test(ua)
        ? 'Windows'
        : /Linux/.test(ua)
          ? 'Linux'
          : '';
    return {
      gpu,
      browser: chrome ? 'Chrome ' + chrome : ua.slice(0, 80),
      os,
      screen: `${screen.width} x ${screen.height} @${window.devicePixelRatio}x`,
      win: `${innerWidth} x ${innerHeight}`,
      full: isFull(),
      cores: navigator.hardwareConcurrency || null,
      mem: navigator.deviceMemory || null,
      webgl2: r.capabilities.isWebGL2,
    };
  }
  async function startJourney() {
    const J = () => H().J;
    if (J() && J().MODE === 'journey' && J().S) return true;
    click('[data-mode=journey]');
    await until(() => $('.cc-ft [data-a=open]'), 15000);
    click('.cc-ft [data-a=open]');
    await until(() => $('.mx-ov.show [data-act=close]') || (J() && J().MODE === 'journey'), 20000);
    click('.mx-ov.show [data-act=close]');
    return until(() => J() && J().MODE === 'journey' && J().S, 20000);
  }
  // set up one scene, warm up 4 s, measure for dur seconds
  async function measureScene(sc, st, dur) {
    let drive = null,
      err = null;
    hud(st + ' · setting up…');
    yawS = null;
    try {
      await cleanup();
      drive = await sc.setup();
    } catch (e) {
      err = e.message || String(e);
    }
    if (!drive) return { id: sc.id, name: sc.name, error: err || 'setup failed' };
    // warm up: 4 s at the start of the path while chunks, kits and grass stream in
    let k = 0;
    H().drive = dt => {
      try {
        drive(k, dt);
      } catch (e) {
        err = e.message;
      }
    };
    const w0 = performance.now();
    while (performance.now() - w0 < 4000 && !aborting) {
      hud(st + ` · warming up ${Math.ceil(4 - (performance.now() - w0) / 1000)} s`);
      await sleep(250);
    }
    M.frames = [];
    M.stut = [];
    M.last = 0;
    M.mem.heap = 0;
    LONG.length = 0;
    GPU.frames = new Map();
    const t0 = performance.now();
    M.t0 = t0;
    const rs0 = G().render ? G().render.get() : null; // Lodestone 0.1.4: dynamic resolution's steps during the scene
    M.on = true;
    const D = dur * 1000;
    H().drive = dt => {
      k = Math.min(1, (performance.now() - t0) / D);
      try {
        drive(k, dt);
      } catch (e) {
        err = e.message;
      }
    };
    while (performance.now() - t0 < D && !aborting) {
      hud(st + ` · ${Math.ceil((D - (performance.now() - t0)) / 1000)} s · Esc stops`);
      await sleep(250);
    }
    M.on = false;
    H().drive = null;
    if (GPU.on) {
      await sleep(250); // the last GPU timings come back a few frames late
      gpuPoll();
    }
    const s = stats(M.frames);
    const rs1 = G().render ? G().render.get() : null;
    const rsSteps =
      rs0 && rs1 && rs1.mode === 'auto'
        ? { changes: rs1.changes - rs0.changes, probes: (rs1.probes || 0) - (rs0.probes || 0), fails: (rs1.fails || 0) - (rs0.fails || 0) }
        : null;
    return Object.assign(
      {
        id: sc.id,
        name: sc.name,
        where: sc.where,
        mem: memNow(),
        error: err,
        gpu: GPU.on ? gpuStats() : null,
        stutters: stutterSummary(M.stut),
        rsSteps,
      },
      s || { error: 'no frames' }
    );
  }
  async function runPass(run) {
    const ps = PASSES[run.passes[run.idx]];
    const tag = `<b>Benchmark</b> · pass ${run.idx + 1}/${run.passes.length}: ${ps.name}`;
    document.body.classList.add('bench');
    hud(tag + ' · loading the world…');
    const beat = setInterval(() => {
      run.beat = Date.now();
      ls.set(K_RUN, JSON.stringify(run));
    }, 5000);
    try {
      await until(worldReady, 120000);
      hud(tag + ' · waiting for the ground textures…');
      await until(texReady, 240000);
      if (LOAD.world === null) LOAD.world = performance.now(); // watchLoad polls every 100 ms and can lag on a busy page
      if (LOAD.textures === null && texReady()) LOAD.textures = performance.now();
      hud(tag + ' · starting a journey…');
      if (!(await startJourney())) throw new Error('the journey did not start');
      LOAD.journey = performance.now();
      if (window.__admin) {
        __admin.F.overlay = false;
        __admin.F.noEvents = true;
      }
      if (!run.env) run.env = envInfo();
      const res = {
        pass: run.passes[run.idx],
        name: ps.name,
        short: ps.short,
        rs: ps.rs,
        view: G().viewSize(),
        quality: G().quality,
        win: `${innerWidth} x ${innerHeight}`,
        full: isFull(),
        effects: !!ps.effects,
        load: { world: LOAD.world / 1000, textures: LOAD.textures / 1000, journey: LOAD.journey / 1000 },
        scenes: [],
      };
      G().renderer.info.autoReset = false;
      GPU.on = !!(GPU.ext || (!GPU.gl && gpuInit(G().renderer.getContext())));
      res.gpuTimer = GPU.on ? 'on' : GPU.why;
      const list = SCENES.filter(s => (ps.effects ? FX_SCENES : run.scenes).includes(s.id));
      const jobs = [];
      for (const sc of list) for (const fx of ps.effects ? FX : [null]) jobs.push([sc, fx]);
      for (let i = 0; i < jobs.length && !aborting; i++) {
        const [sc, fx] = jobs[i];
        const st = `${tag} · ${ps.effects ? 'run' : 'scene'} ${i + 1}/${jobs.length}: <b>${sc.name}</b>${fx ? ' · ' + fx.name : ''}`;
        setFx(fx ? fx.off : []);
        const out = await measureScene(sc, st, run.dur);
        if (fx) Object.assign(out, { id: sc.id + ':' + fx.id, scene: sc.id, fx: fx.id, fxName: fx.name });
        res.scenes.push(out);
      }
      setFx([]);
      run.results.push(res);
    } catch (e) {
      run.aborted = 'error: ' + (e.message || e);
    } finally {
      clearInterval(beat);
      H().drive = null;
    }
    if (aborting) run.aborted = run.aborted || 'stopped with Esc';
    if (!run.aborted && run.idx + 1 < run.passes.length) {
      run.idx++;
      hud(`<b>Benchmark</b> · reloading for the next pass…`);
      await sleep(300);
      nextPage(run);
    } else {
      hud('<b>Benchmark</b> · done, putting your save back…');
      await sleep(300);
      finishRun(run, true);
    }
  }

  // ---------------------------------------------------------------- the report
  const pad = (t, n) => String(t).padEnd(n),
    lp = (t, n) => String(t).padStart(n);
  function report(r) {
    if (!r) return 'No benchmark results yet.';
    const env = r.env || {};
    const L = [];
    L.push(
      `SILK ROAD BENCHMARK · ${VERSION}`,
      `${new Date(r.date).toLocaleString()} · ${r.dur} s per scene${r.aborted ? ' · INCOMPLETE: ' + r.aborted : ''}`
    );
    L.push(
      `GPU: ${env.gpu || '?'}`,
      `${env.browser || ''} · ${env.os || ''} · screen ${env.screen || '?'} · window ${env.win || '?'} · ${env.cores || '?'} cores${env.mem ? ' · ' + env.mem + ' GB+' : ''}${env.webgl2 === false ? ' · NO WEBGL2' : ''}`
    );
    const normal = r.results.filter(p => !p.effects);
    const fxp = r.results.filter(p => p.effects);
    const notFull = r.results.filter(p => p.full === false);
    if (notFull.length)
      L.push(
        `NOT FULL SCREEN: ${notFull.map(p => (p.short || p.name.split(' ')[0]) + ' ran in a ' + p.win + ' window').join(', ')} (screen ${env.screen || '?'}). Only runs at the same window size compare; full screen is the standard since 0.1.2.`
      );
    // summary: avg FPS / 1% low per scene and pass
    if (normal.length) {
      L.push('', 'SUMMARY  (average FPS / 1% low FPS)');
      const ids = [];
      for (const p of normal) for (const s of p.scenes) if (!ids.find(x => x.id === s.id)) ids.push({ id: s.id, name: s.name });
      L.push(pad('', 20) + normal.map(p => lp(p.short || p.name.split(' ')[0], 16)).join(''));
      for (const sc of ids)
        L.push(
          pad(sc.name, 20) +
            normal
              .map(p => {
                const s = p.scenes.find(x => x.id === sc.id);
                return lp(
                  !s
                    ? ''
                    : s.error && !s.fps
                      ? 'failed'
                      : `${fmt(s.fps)} / ${fmt(s.low1)}` + (p.rs === 'auto' ? ` ${Math.round(s.scale * 100)}%` : ''),
                  16
                );
              })
              .join('')
        );
      L.push(pad('Render size (start)', 20) + normal.map(p => lp(p.view.px || '', 16)).join(''));
      L.push(pad('Load: ground ready', 20) + normal.map(p => lp(fmt(p.load.textures, 1) + ' s', 16)).join(''));
      if (normal.some(p => p.rs === 'auto'))
        L.push('(auto: the average render scale over the scene is after the FPS; it starts at 75% on High and follows the frame time)');
    }
    const head = p =>
      L.push(
        '',
        `== ${p.name} · quality ${p.quality} · render ${p.view.px} (${p.view.w} x ${p.view.h} at pixel ratio ${p.view.pr})${p.view.out ? ' → canvas ' + p.view.out + ' · render scale ' + (p.view.mode === 'auto' ? 'auto, started at ' : '') + Math.round((p.view.scale || 1) * 100) + '%' : ''}${p.win ? ' · window ' + p.win + (p.full ? ' (full screen)' : ' (NOT full screen)') : ''} ==`,
        `Load: world ${fmt(p.load.world, 1)} s · ground textures ${fmt(p.load.textures, 1)} s · journey started ${fmt(p.load.journey, 1)} s` +
          (p.gpuTimer ? ' · GPU timer: ' + p.gpuTimer : '')
      );
    for (const p of normal) {
      head(p);
      L.push(
        pad('Scene', 20) +
          lp('avg FPS', 8) +
          lp('1% low', 8) +
          lp('ms med', 8) +
          lp('p95', 7) +
          lp('max', 7) +
          lp('>50ms', 7) +
          lp('CPU ms', 8) +
          lp('GPU ms', 8) +
          lp('calls', 7) +
          lp('max', 7) +
          lp('tris', 9) +
          lp('heap MB', 9) +
          lp('geo', 6) +
          lp('tex', 5) +
          lp('prog', 6) +
          lp('scale', 7)
      );
      for (const s of p.scenes) {
        if (!s.fps) {
          L.push(pad(s.name, 20) + '  failed: ' + (s.error || '?'));
          continue;
        }
        L.push(
          pad(s.name, 20) +
            lp(fmt(s.fps, 1), 8) +
            lp(fmt(s.low1, 1), 8) +
            lp(fmt(s.med, 1), 8) +
            lp(fmt(s.p95, 1), 7) +
            lp(fmt(s.max), 7) +
            lp(s.stutter, 7) +
            lp(fmt(s.cpu, 1), 8) +
            lp(s.gpu ? fmt(s.gpu.avg, 1) : '-', 8) +
            lp(fmt(s.calls), 7) +
            lp(fmt(s.callsMax), 7) +
            lp((s.tris / 1e6).toFixed(2) + 'M', 9) +
            lp(fmt(s.mem.heap), 9) +
            lp(fmt(s.mem.geo), 6) +
            lp(fmt(s.mem.tex), 5) +
            lp(fmt(s.mem.prog), 6) +
            lp(s.scale ? Math.round(s.scale * 100) + '%' : '-', 7) +
            (s.error ? '  (' + s.error + ')' : '')
        );
      }
      // Lodestone 0.1.4: dynamic resolution's steps per scene (auto passes)
      const rsx = p.scenes.filter(s => s.rsSteps);
      if (rsx.length)
        L.push(
          'Render scale steps (auto): ' +
            rsx.map(s => `${s.name.toLowerCase()} ${s.rsSteps.changes} (${s.rsSteps.probes} tries up, ${s.rsSteps.fails} stepped back)`).join(' · ')
        );
      // the stutter log
      const st = p.scenes.filter(s => s.stutters && s.stutters.n);
      if (st.length) {
        L.push('Stutters (frames over 50 ms; "parts" = the game loop\'s own timings in ms):');
        for (const s of st) {
          const c = s.stutters.causes;
          const cs = [
            c.chunks && `${c.chunks} with chunk builds`,
            c.sites && `${c.sites} with a city or village build`,
            c.shaders && `${c.shaders} with shader compiles`,
            c.gc && `${c.gc} with garbage collection likely`,
            c.gpu && `${c.gpu} with little game JS (GPU or browser)`,
            c.other && `${c.other} with work outside the frame`,
          ].filter(Boolean);
          L.push(`  ${s.name}: ${s.stutters.n}${cs.length ? ' · ' + cs.join(' · ') : ''}`);
          for (const w of s.stutters.worst)
            L.push(
              `    ${lp(w.t.toFixed(1) + ' s', 7)} ${lp(w.ms + ' ms', 7)}  CPU ${w.cpu} ms${w.parts.length ? ' (' + w.parts.map(([k, v]) => k + ' ' + v).join(', ') + ')' : ''} · ${w.why}`
            );
        }
      } else if (p.scenes.some(s => s.stutters)) L.push('Stutters: none over 50 ms.');
    }
    for (const p of fxp) {
      head(p);
      L.push(
        'What each effect costs: the same scene run again with one effect off. "saves" = average frame time saved against All on (the first run). All on again shows the noise.'
      );
      L.push(
        pad('Scene / run', 32) +
          lp('avg FPS', 8) +
          lp('1% low', 8) +
          lp('frame ms', 9) +
          lp('saves', 8) +
          lp('GPU ms', 8) +
          lp('CPU ms', 8) +
          lp('calls', 7) +
          lp('tris', 9)
      );
      for (const id of FX_SCENES) {
        const rows = p.scenes.filter(s => s.scene === id);
        if (!rows.length) continue;
        const base = rows.find(s => s.fx === 'all' && s.fps);
        const bms = base ? 1000 / base.fps : null;
        L.push(rows[0].name);
        for (const s of rows) {
          if (!s.fps) {
            L.push(pad('  ' + (s.fxName || s.name), 32) + '  failed: ' + (s.error || '?'));
            continue;
          }
          const ms = 1000 / s.fps;
          L.push(
            pad('  ' + s.fxName, 32) +
              lp(fmt(s.fps, 1), 8) +
              lp(fmt(s.low1, 1), 8) +
              lp(fmt(ms, 1), 9) +
              lp(bms && s.fx !== 'all' ? fmt(bms - ms, 1) : '', 8) +
              lp(s.gpu ? fmt(s.gpu.avg, 1) : '-', 8) +
              lp(fmt(s.cpu, 1), 8) +
              lp(fmt(s.calls), 7) +
              lp((s.tris / 1e6).toFixed(2) + 'M', 9)
          );
        }
      }
    }
    L.push(
      '',
      'Notes: FPS is capped by the display (120 on a ProMotion MacBook). "CPU ms" is the game\'s JavaScript per frame; if it is far below the frame time, the GPU is the limit.',
      '1% low = the average frame rate of the slowest 1% of frames. ">50ms" counts stutters. calls and tris are per frame, all passes (shadows, post, clouds) included.',
      '"GPU ms" is measured by the GPU timer when the browser has one ("-" when not). Garbage collection is a guess from a drop in the JS heap.',
      '"scale" is the average render scale (0.1.3): the scene is drawn at that share of the canvas width and height, then upscaled and sharpened. With auto, it moves with the frame time.'
    );
    if (/ANGLE.*(Metal|Apple)|Apple M\d/i.test(env.gpu || ''))
      L.push(
        'GPU ms on this Mac (Chrome on ANGLE Metal) is not trustworthy: it reads higher than the frame time itself (the timer seems to include queued work). Compare it only between scenes of one run, never with frame times.'
      );
    const scenes = SCENES.map(s => `  ${s.name}: ${s.where}`);
    L.push('Scenes:', ...scenes);
    return L.join('\n');
  }
  function showReport(id) {
    const all = jget(K_RES, []);
    const r = id ? all.find(x => String(x.id) === String(id)) : all[0];
    const txt = report(r);
    let el = $('#bench-rep');
    if (el) el.remove();
    el = document.createElement('div');
    el.id = 'bench-rep';
    el.innerHTML =
      '<div class="bx"><h3>Benchmark report</h3><pre></pre><div class="ft"><button class="p" data-b="copy">Copy report</button><button data-b="json">Copy raw data (JSON)</button><span style="flex:1"></span><button data-b="close">Close</button></div></div>';
    el.querySelector('pre').textContent = txt;
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-b]');
      if (!b) return;
      if (b.dataset.b === 'close') el.remove();
      else copy(b.dataset.b === 'json' ? JSON.stringify(r) : txt, b);
    });
    if (document.pointerLockElement) document.exitPointerLock();
  }
  function copy(t, btn) {
    const ok = () => {
      if (btn) {
        const o = btn.textContent;
        btn.textContent = 'Copied';
        setTimeout(() => {
          btn.textContent = o;
        }, 1500);
      }
    };
    try {
      navigator.clipboard.writeText(t).then(ok, fb);
    } catch (e) {
      fb();
    }
    function fb() {
      const ta = document.createElement('textarea');
      ta.value = t;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        ok();
      } catch (e) {}
      ta.remove();
    }
  }

  // ---------------------------------------------------------------- admin tab (Admin → Benchmark)
  const UI = { passes: { low: false, medium: true, high100: true, high: true, highauto: true, deck: false, effects: false }, dur: 10 }; // 0.1.2: Low and Deck sit at the Mac's 120 FPS cap, so they're off by default
  function adminHtml() {
    const all = jget(K_RES, []);
    const n = Object.values(UI.passes).filter(Boolean).length;
    const mins = Math.round(
      Object.keys(UI.passes)
        .filter(k => UI.passes[k])
        .reduce((a, k) => a + 1.2 + ((PASSES[k].effects ? FX_SCENES.length * FX.length : SCENES.length) * (UI.dur + 7)) / 60, 0)
    );
    const full = isFull();
    let h = `<h4>Benchmark</h4><p class="note">Flies through the six heaviest scenes (${SCENES.map(s => s.name.toLowerCase()).join(', ')}), ${UI.dur} s each, and records frame rate, 1% lows, frame times, CPU time, draw calls, triangles, memory and load time. Each pass reloads the page. <b>Your journey save is set aside and put back at the end.</b> Keep the window the same size and in front; don't touch the mouse. Esc stops.</p><p class="note"><b>High 100% / 75% / auto</b> run High at full resolution, at a fixed 75% render scale, and with dynamic resolution (0.1.3), so one run shows what render scale gains. <b>Effects (High 100%)</b> runs the forest and the pass ${FX.length} times each: with everything on, then with clouds, shadows, AO, reflections and sun rays switched off one at a time, then all five off, then everything on again (the gap between the two all-on runs is the noise), to show what each costs. Every pass also logs what ran in each frame over 50 ms (the stutter log), and GPU time per frame if the browser allows it.</p>`;
    h += `<p class="note">${full ? `Full screen (${innerWidth} x ${innerHeight}): good.` : `<b>Not full screen</b> (window ${innerWidth} x ${innerHeight}, screen ${screen.width} x ${screen.height}). Runs are compared full screen: press the green button or Ctrl+Cmd+F first.`}</p>`;
    h += `<div class="row"><label>Passes</label>${Object.keys(PASSES)
      .map(k => `<button class="b ${UI.passes[k] ? 'on' : ''}" data-a="bench" data-k="pass" data-v="${k}">${PASSES[k].name}</button>`)
      .join('')}</div>`;
    h += `<div class="row"><label>Seconds per scene</label>${[10, 20, 30].map(v => `<button class="b ${UI.dur === v ? 'on' : ''}" data-a="bench" data-k="dur" data-v="${v}">${v}</button>`).join('')}</div>`;
    h += `<div class="row"><button class="b red" data-a="bench" data-k="run"${n ? '' : ' disabled'}>Run the benchmark</button><span class="note">About ${mins} minutes (the ground textures load again on every pass).</span></div>`;
    h += `<h4>Deck view</h4><div class="row"><label>Render at 1280 x 800</label><button class="b ${G() && G().deckView() ? 'on' : ''}" data-a="bench" data-k="deck">${G() && G().deckView() ? 'On' : 'Off'}</button><span class="note">The Steam Deck's screen size, letterboxed in the window, at the Deck's pixel ratio (1) and the chosen preset. Now rendering ${G() ? G().viewSize().px : '?'} pixels.</span></div>`;
    h +=
      `<h4>Results</h4>` +
      (all.length
        ? `<table>${all.map(r => `<tr><td>${new Date(r.date).toLocaleString()}</td><td class="dim">${r.results.map(p => p.short || p.name.split(' ')[0]).join(', ') || 'no passes'}${r.aborted ? ' · incomplete' : ''}</td><td><button class="b" data-a="bench" data-k="show" data-v="${r.id}">Report</button></td></tr>`).join('')}</table><div class="row"><button class="b" data-a="bench" data-k="clear">Clear results</button></div>`
        : '<p class="note">None yet.</p>');
    return h;
  }
  function act(k, v) {
    // returns true when the admin panel should close
    if (k === 'pass') UI.passes[v] = !UI.passes[v];
    if (k === 'dur') UI.dur = +v;
    if (k === 'deck') G().deckView(!G().deckView());
    if (k === 'clear') ls.del(K_RES);
    if (k === 'show') {
      showReport(v);
      return true;
    }
    if (k === 'run') {
      start({ passes: Object.keys(UI.passes).filter(p => UI.passes[p]), dur: UI.dur });
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- on load: continue a run, or show the last report
  window.addEventListener('load', () => {
    if (RUN) {
      runPass(RUN);
      return;
    }
    const sh = ls.get('silkroad_bench_show');
    if (sh) {
      ls.del('silkroad_bench_show');
      until(worldReady, 120000).then(() => showReport(sh));
    }
  });
  window.__bench = {
    start,
    report: id => report(id ? jget(K_RES, []).find(x => String(x.id) === String(id)) : jget(K_RES, [])[0]),
    showReport,
    results: () => jget(K_RES, []),
    adminHtml,
    act,
    SCENES,
    LOAD,
    CPU,
    get running() {
      return !!RUN;
    },
    get measuring() {
      return M.on;
    },
    stats,
  };
})();
