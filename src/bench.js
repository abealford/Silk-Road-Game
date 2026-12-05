// ============================================================
//  P1 (Option B): BENCHMARK MODE
// ============================================================
// Admin → Benchmark. Flies the camera through the six heaviest scenes of the game, about 20 s each,
// and records frame rate, 1% lows, frame times, main-thread (CPU) time, draw calls, triangles, memory
// and load time. Each pass (Low, Medium, High, Deck = Low at 1280 x 800) runs on a fresh page load,
// so load time is measured too. The player's saves are set aside first and put back at the end.
// The report is plain text, ready to copy into a chat or a GitHub issue.
//
// This file is included FIRST in the page (before three.js), because it has to:
//   1. put the saves back if a run was cut short (before the game reads them), and
//   2. time every requestAnimationFrame callback (the game's main-thread work per frame).
// Everything else waits for the game to load.
(() => {
  const VERSION = 'Lodestone 0.1.2 (P2 restructure, in progress)';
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
  const CPU = { ts: -1, acc: 0, last: 0 };
  const rawRAF = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = cb =>
    rawRAF(ts => {
      if (ts !== CPU.ts) {
        CPU.last = CPU.acc;
        CPU.acc = 0;
        CPU.ts = ts;
      }
      const t0 = performance.now();
      try {
        cb(ts);
      } finally {
        CPU.acc += performance.now() - t0;
      }
    });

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
        if (cv && !cv.camp) {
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
  const M = { on: false, frames: [], last: 0, drive: null, t: 0, dur: 20, mem: { heap: 0 } };
  function tick() {
    rawRAF(tick); // not timed: the benchmark's own bookkeeping
    if (!M.on) return;
    const now = performance.now();
    const r = G() && G().renderer;
    if (r) r.info.autoReset = false;
    if (M.last) {
      const inf = r && r.info;
      M.frames.push([now - M.last, CPU.last, inf ? inf.render.calls : 0, inf ? inf.render.triangles : 0]);
    }
    if (r) r.info.reset();
    M.last = now;
    if (performance.memory) M.mem.heap = Math.max(M.mem.heap, performance.memory.usedJSHeapSize);
  }
  rawRAF(tick);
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
    low: { q: 'low', deck: false, name: 'Low' },
    medium: { q: 'medium', deck: false, name: 'Medium' },
    high: { q: 'high', deck: false, name: 'High' },
    deck: { q: 'low', deck: true, name: 'Deck (Low, 1280 x 800)' },
  };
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
    ls.set('silkroad_quality', ps.q);
    ls.set('silkroad_deckview', ps.deck ? '1' : '0');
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
        view: G().viewSize(),
        quality: G().quality,
        load: { world: LOAD.world / 1000, textures: LOAD.textures / 1000, journey: LOAD.journey / 1000 },
        scenes: [],
      };
      G().renderer.info.autoReset = false;
      const list = SCENES.filter(s => run.scenes.includes(s.id));
      for (let i = 0; i < list.length && !aborting; i++) {
        const sc = list[i];
        const st = `${tag} · scene ${i + 1}/${list.length}: <b>${sc.name}</b>`;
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
        if (!drive) {
          res.scenes.push({ id: sc.id, name: sc.name, error: err || 'setup failed' });
          continue;
        }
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
        M.last = 0;
        M.mem.heap = 0;
        M.on = true;
        const t0 = performance.now();
        const D = run.dur * 1000;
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
        const s = stats(M.frames);
        res.scenes.push(Object.assign({ id: sc.id, name: sc.name, where: sc.where, mem: memNow(), error: err }, s || { error: 'no frames' }));
      }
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
    // summary: avg FPS / 1% low per scene and pass
    if (r.results.length) {
      L.push('', 'SUMMARY  (average FPS / 1% low FPS)');
      const ids = [];
      for (const p of r.results) for (const s of p.scenes) if (!ids.find(x => x.id === s.id)) ids.push({ id: s.id, name: s.name });
      L.push(pad('', 20) + r.results.map(p => lp(p.name.split(' ')[0], 14)).join(''));
      for (const sc of ids)
        L.push(
          pad(sc.name, 20) +
            r.results
              .map(p => {
                const s = p.scenes.find(x => x.id === sc.id);
                return lp(!s ? '' : s.error && !s.fps ? 'failed' : `${fmt(s.fps)} / ${fmt(s.low1)}`, 14);
              })
              .join('')
        );
      L.push(pad('Load: ground ready', 20) + r.results.map(p => lp(fmt(p.load.textures, 1) + ' s', 14)).join(''));
    }
    for (const p of r.results) {
      L.push('', `== ${p.name} · quality ${p.quality} · render ${p.view.px} (${p.view.w} x ${p.view.h} at pixel ratio ${p.view.pr}) ==`);
      L.push(`Load: world ${fmt(p.load.world, 1)} s · ground textures ${fmt(p.load.textures, 1)} s · journey started ${fmt(p.load.journey, 1)} s`);
      L.push(
        pad('Scene', 20) +
          lp('avg FPS', 8) +
          lp('1% low', 8) +
          lp('ms med', 8) +
          lp('p95', 7) +
          lp('max', 7) +
          lp('>50ms', 7) +
          lp('CPU ms', 8) +
          lp('calls', 7) +
          lp('max', 7) +
          lp('tris', 9) +
          lp('heap MB', 9) +
          lp('geo', 6) +
          lp('tex', 5) +
          lp('prog', 6)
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
            lp(fmt(s.calls), 7) +
            lp(fmt(s.callsMax), 7) +
            lp((s.tris / 1e6).toFixed(2) + 'M', 9) +
            lp(fmt(s.mem.heap), 9) +
            lp(fmt(s.mem.geo), 6) +
            lp(fmt(s.mem.tex), 5) +
            lp(fmt(s.mem.prog), 6) +
            (s.error ? '  (' + s.error + ')' : '')
        );
      }
    }
    L.push(
      '',
      'Notes: FPS is capped by the display (120 on a ProMotion MacBook). "CPU ms" is the game\'s JavaScript per frame; if it is far below the frame time, the GPU is the limit.',
      '1% low = the average frame rate of the slowest 1% of frames. ">50ms" counts stutters. calls and tris are per frame, all passes (shadows, post, clouds) included.'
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
  const UI = { passes: { low: true, medium: true, high: true, deck: true }, dur: 20 };
  function adminHtml() {
    const all = jget(K_RES, []);
    const n = Object.values(UI.passes).filter(Boolean).length;
    const mins = Math.round(n * (1.2 + (SCENES.length * (UI.dur + 7)) / 60));
    let h = `<h4>Benchmark</h4><p class="note">Flies through the six heaviest scenes (${SCENES.map(s => s.name.toLowerCase()).join(', ')}), ${UI.dur} s each, and records frame rate, 1% lows, frame times, CPU time, draw calls, triangles, memory and load time. Each pass reloads the page. <b>Your journey save is set aside and put back at the end.</b> Keep the window the same size and in front; don't touch the mouse. Esc stops.</p>`;
    h += `<div class="row"><label>Passes</label>${Object.keys(PASSES)
      .map(k => `<button class="b ${UI.passes[k] ? 'on' : ''}" data-a="bench" data-k="pass" data-v="${k}">${PASSES[k].name}</button>`)
      .join('')}</div>`;
    h += `<div class="row"><label>Seconds per scene</label>${[10, 20, 30].map(v => `<button class="b ${UI.dur === v ? 'on' : ''}" data-a="bench" data-k="dur" data-v="${v}">${v}</button>`).join('')}</div>`;
    h += `<div class="row"><button class="b red" data-a="bench" data-k="run"${n ? '' : ' disabled'}>Run the benchmark</button><span class="note">About ${mins} minutes (the ground textures load again on every pass).</span></div>`;
    h += `<h4>Deck view</h4><div class="row"><label>Render at 1280 x 800</label><button class="b ${G() && G().deckView() ? 'on' : ''}" data-a="bench" data-k="deck">${G() && G().deckView() ? 'On' : 'Off'}</button><span class="note">The Steam Deck's screen size, letterboxed in the window, at the Deck's pixel ratio (1) and the chosen preset. Now rendering ${G() ? G().viewSize().px : '?'} pixels.</span></div>`;
    h +=
      `<h4>Results</h4>` +
      (all.length
        ? `<table>${all.map(r => `<tr><td>${new Date(r.date).toLocaleString()}</td><td class="dim">${r.results.map(p => p.name.split(' ')[0]).join(', ') || 'no passes'}${r.aborted ? ' · incomplete' : ''}</td><td><button class="b" data-a="bench" data-k="show" data-v="${r.id}">Report</button></td></tr>`).join('')}</table><div class="row"><button class="b" data-a="bench" data-k="clear">Clear results</button></div>`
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
