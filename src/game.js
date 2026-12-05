import { GEO, MAPX } from './geo.js';
import { BIOMES, LANDMARKS, ROUTE_GROUPS, mi } from './data.js';
import { WORLD } from './world.js';
import { SURF } from './surfaces.js';
import { BLD } from './builders.js';
import { KITS } from './kits.js';
import { TK } from './trees.js';
import { R7 } from './region7.js';
import { GOOD } from './econ.js';
import { MARKETS_DATA } from './markets_data.js';
import { MARKET, MARKETS } from './markets.js';
import { MARKET_LAYER } from './markets_layer.js';

// ============================================================
//  GAME: rendering, streaming terrain, sites, player, HUD, map
// ============================================================
(() => {
  const W = WORLD,
    B = BLD;
  const HK = (window.HOOKS = window.HOOKS || {}); // set by mech.js
  // Lodestone 0.1.2: the benchmark's stutter log times the parts of each frame and counts chunk and site builds (PROF comes from bench.js; a no-op without it)
  const PROF = window.PROF || { add() {}, n() {} };
  const $ = id => document.getElementById(id);
  const smooth = W.smooth,
    lerp = W.lerp,
    clamp = W.clamp;
  const lin = c => Math.pow(c, 2.2);
  const CULTURE_GROUND = {
    byz: [0.74, 0.69, 0.6],
    armenian: [0.66, 0.58, 0.52],
    georgian: [0.7, 0.66, 0.58],
    rum: [0.78, 0.7, 0.58],
    arab: [0.82, 0.74, 0.6],
    persian: [0.82, 0.7, 0.53],
    central: [0.8, 0.69, 0.52],
    tarim: [0.8, 0.68, 0.5],
    chinese: [0.62, 0.6, 0.55],
    song: [0.6, 0.6, 0.56],
    tibet: [0.7, 0.66, 0.57],
    mongol: [0.62, 0.64, 0.42],
    steppe: [0.62, 0.64, 0.42],
    yemen: [0.74, 0.66, 0.54],
    indian: [0.74, 0.62, 0.5],
    sea: [0.68, 0.56, 0.44],
  };

  // ---------- renderer ----------
  const canvas = $('c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const QUALITY = {
    low: {
      pr: 0.75,
      rs0: 1,
      rsMin: 0.8,
      shadow: 0,
      view: 900,
      veg: 0.55,
      clutter: 0.3,
      msaa: 0,
      bloom: 0.5,
      shafts: 12,
      ssr: 12,
      ao: 0,
      motes: 260,
      fsh: 0,
      life: 0.45,
      grass: 0.35,
      wx: 1400,
      imp: 0.35,
      birds: 40,
      plights: 2,
      rocks: 0.5,
      clouds: 60,
      stars: 1200,
      vc: [3.5, 18, 2],
    },
    medium: {
      pr: 1,
      rs0: 1,
      rsMin: 0.75,
      shadow: 1024,
      view: 1100,
      veg: 0.8,
      clutter: 0.65,
      msaa: 2,
      bloom: 1,
      shafts: 20,
      ssr: 20,
      ao: 8,
      motes: 600,
      fsh: 0,
      life: 0.75,
      grass: 0.65,
      wx: 2800,
      imp: 0.7,
      birds: 80,
      plights: 6,
      rocks: 0.8,
      clouds: 100,
      stars: 2200,
      vc: [2.6, 30, 3],
    },
    high: {
      pr: 1.5,
      rs0: 0.75,
      rsMin: 0.6,
      shadow: 2048,
      view: 1300,
      veg: 1,
      clutter: 1,
      msaa: 4,
      bloom: 1,
      shafts: 28,
      ssr: 32,
      ao: 12,
      motes: 1000,
      fsh: 512,
      life: 1,
      grass: 1,
      wx: 4500,
      imp: 1,
      birds: 130,
      plights: 8,
      rocks: 1,
      clouds: 140,
      stars: 3200,
      vc: [2, 44, 3],
    },
  };
  let qName = 'high';
  try {
    qName = localStorage.getItem('silkroad_quality') || 'high';
  } catch (e) {}
  if (!QUALITY[qName]) qName = 'high';
  let Q = QUALITY[qName];
  // P1: "Deck view" renders at the Steam Deck's 1280 x 800 (device pixel ratio 1), letterboxed in the window; vW / vH / vPR are the render size everywhere
  const VIEWO = { deck: false };
  try {
    VIEWO.deck = localStorage.getItem('silkroad_deckview') === '1';
  } catch (e) {}
  const vW = () => (VIEWO.deck ? 1280 : window.innerWidth),
    vH = () => (VIEWO.deck ? 800 : window.innerHeight),
    vPR = () => (VIEWO.deck ? Math.min(1, Q.pr) : Math.min(window.devicePixelRatio || 1, Q.pr));
  // Lodestone 0.1.3 (P3): render scale. The canvas keeps the preset's pixel ratio (vPR, the output); the 3D scene and every
  // post pass draw at vPR x RS.scale (the internal size), then one cheap pass upscales to the canvas and sharpens (AMD's
  // contrast-adaptive sharpening, simplified). RS.mode 'auto' = dynamic resolution: the scale follows the frame time,
  // between the preset's floor (rsMin) and 100%, in 5% steps. RS.cap = a frame cap (0 = none). Saved as silkroad_render.
  const RS = { mode: 'auto', fixed: 1, scale: 1, cap: 0, sharp: 0.5 };
  {
    let o = null;
    try {
      o = JSON.parse(localStorage.getItem('silkroad_render') || 'null');
    } catch (e) {}
    if (o) {
      if (o.scale === 'auto') RS.mode = 'auto';
      else if (typeof o.scale === 'number' && o.scale >= 0.5 && o.scale <= 1) {
        RS.mode = 'fixed';
        RS.fixed = o.scale;
      }
      if ([0, 30, 40, 60].includes(o.cap)) RS.cap = o.cap;
      if (typeof o.sharp === 'number') RS.sharp = Math.max(0, Math.min(1, o.sharp));
    }
    RS.scale = RS.mode === 'auto' ? Q.rs0 : RS.fixed;
  }
  const iPR = () => vPR() * RS.scale;
  function fitCanvas() {
    renderer.setSize(vW(), vH(), !VIEWO.deck);
    const st = canvas.style;
    if (VIEWO.deck) {
      const k = Math.min(1, window.innerWidth / 1280, window.innerHeight / 800);
      const w = Math.round(1280 * k),
        h = Math.round(800 * k);
      Object.assign(st, {
        width: w + 'px',
        height: h + 'px',
        position: 'fixed',
        left: Math.round((window.innerWidth - w) / 2) + 'px',
        top: Math.round((window.innerHeight - h) / 2) + 'px',
      });
      document.body.style.background = '#000';
    } else {
      st.position = st.left = st.top = '';
      document.body.style.background = '';
    }
  }
  renderer.setPixelRatio(vPR());
  fitCanvas();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // v22.2: ground and building textures (normal maps from Medium up)
  {
    let on = true;
    try {
      on = localStorage.getItem('silkroad_surf') !== '0';
    } catch (e) {}
    SURF.set(on, qName !== 'low');
  }
  SURF.load(renderer, { aniso: qName === 'low' ? 2 : qName === 'medium' ? 4 : 8 });
  const scene = new THREE.Scene();
  // gfx-skies: volumetric clouds and the weather field (src/skies.js); off without WebGL2
  let SK = null;
  // ---- post-processing: filmic tone mapping, grading, vignette (WebGL2 + MSAA) ----
  const POST = renderer.capabilities.isWebGL2;
  let rt = null;
  const postScene = new THREE.Scene(),
    postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  // gfx-light: the final pass also does ambient occlusion, screen-space water reflections, far-scenery blur, a sky rim light, sun rays through real silhouettes and a regional colour grade (most from v22.4)
  const postMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      tDepth: { value: null },
      tBloomA: { value: null },
      tBloomB: { value: null },
      tSun: { value: null },
      tFar: { value: null },
      tAO: { value: null },
      uBloom: { value: 0 },
      uShaft: { value: 0 },
      uSteps: { value: 0 },
      uSun: { value: new THREE.Vector3(0.5, 0.5, 0) },
      uShaftCol: { value: new THREE.Color(1, 0.86, 0.62) },
      uAspect: { value: 1 },
      uExposure: { value: 0.92 },
      uVal: { value: 1 },
      uNight: { value: 0 },
      uWarm: { value: new THREE.Vector3(1, 1, 1) },
      uProj: { value: new THREE.Matrix4() },
      uInvProj: { value: new THREE.Matrix4() },
      uCamW: { value: new THREE.Matrix4() },
      uNF: { value: new THREE.Vector2(0.12, 3400) },
      uTexel: { value: new THREE.Vector2() },
      uTime: { value: 0 },
      uSSR: { value: 0 },
      uDof: { value: 0 },
      uDofR: { value: new THREE.Vector2(450, 1250) },
      uRim: { value: new THREE.Vector4(1, 0.9, 0.7, 0) },
      uAO: { value: 0 },
      uDbg: { value: 0 },
      uGain: { value: new THREE.Vector3(1, 1, 1) },
      uLift: { value: new THREE.Vector3(0, 0, 0) },
      uSat: { value: 1 },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform sampler2D tBloomA; uniform sampler2D tBloomB; uniform sampler2D tSun; uniform sampler2D tFar; uniform sampler2D tAO;
      uniform float uBloom; uniform float uShaft; uniform int uSteps; uniform vec3 uSun; uniform vec3 uShaftCol; uniform float uAspect; uniform float uExposure; uniform float uNight; uniform float uVal;
      uniform mat4 uProj; uniform mat4 uInvProj; uniform mat4 uCamW; uniform vec2 uNF; uniform vec2 uTexel; uniform float uTime; uniform int uSSR; uniform float uDof; uniform vec2 uDofR; uniform vec4 uRim; uniform float uAO;
      uniform vec3 uGain; uniform vec3 uLift; uniform float uSat; uniform int uDbg; varying vec2 vUv;
      vec3 aces(vec3 x){ const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14; return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0); }
      float linD(float d){ float z = d * 2.0 - 1.0; return 2.0 * uNF.x * uNF.y / (uNF.y + uNF.x - z * (uNF.y - uNF.x)); }
      vec3 viewPos(vec2 uv, float d){ vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
      vec2 toUV(vec3 p){ vec4 c = uProj * vec4(p, 1.0); return c.xy / c.w * 0.5 + 0.5; }
      float skyAt(vec2 uv){ float d = texture2D(tDepth, uv).r; return (d >= 0.99999 || linD(d) > 2900.0) ? 1.0 : 0.0; }
      ${window.SKIES ? SKIES.POST_DECL : ''}
      void main(){
        vec2 uv0 = ${window.SKIES ? 'skShimmer(vUv)' : 'vUv'};
        vec4 src = texture2D(tDiffuse, uv0); vec3 col = src.rgb;
        float dRaw = texture2D(tDepth, vUv).r; float ld = linD(dRaw); float sky = (dRaw >= 0.99999 || ld > 2900.0) ? 1.0 : 0.0;
        // shading in corners: where walls meet the ground, under eaves, in doorways and between trees
        if (uAO > 0.0 && sky < 0.5) { float ao = texture2D(tAO, vUv).r; col *= mix(1.0, ao, uAO); if (uDbg == 2) { gl_FragColor = vec4(vec3(ao), 1.0); return; } }
        // water and puddles mark themselves with alpha 0.1-0.4 (opaque things write 1): reflect the shore, trees and buildings in screen space
        if (uSSR > 0 && src.a < 0.45 && sky < 0.5) {
          float w = clamp((src.a - 0.1) / 0.3, 0.0, 1.0) * (1.0 - smoothstep(600.0, 1300.0, ld));
          vec3 P = viewPos(vUv, dRaw); vec3 wp = (uCamW * vec4(P, 1.0)).xyz;
          vec3 Nw = normalize(vec3(sin(wp.x * 0.9 + uTime * 1.3) * 0.5 + sin((wp.x + wp.z) * 0.37 + uTime) * 0.5, 45.0, sin(wp.z * 0.8 - uTime * 1.1) * 0.5 + sin((wp.x - wp.z) * 0.29 - uTime * 0.7) * 0.5));
          vec3 N = normalize(transpose(mat3(uCamW)) * Nw); vec3 R = reflect(normalize(P), N);
          float t = 0.35 + length(P) * 0.012; vec2 hit = vec2(0.0); float conf = 0.0;
          for (int i = 0; i < 40; i++) { if (i >= uSSR) break;
            vec3 Q = P + R * t; vec2 uv = toUV(Q);
            if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || -Q.z < uNF.x) break;
            float sd = linD(texture2D(tDepth, uv).r);
            if (-Q.z > sd + 0.05) {
              if (-Q.z - sd < t * 0.4 + 1.5 && sd < 2900.0) {
                float t0 = t / 1.3, t1 = t;
                for (int j = 0; j < 5; j++) { float tm = (t0 + t1) * 0.5; vec3 Qm = P + R * tm; if (-Qm.z > linD(texture2D(tDepth, toUV(Qm)).r)) t1 = tm; else t0 = tm; }
                hit = toUV(P + R * t1); vec2 e = smoothstep(0.0, 0.07, hit) * smoothstep(0.0, 0.07, 1.0 - hit);
                conf = e.x * e.y * (1.0 - float(i) / float(uSSR) * 0.6);
              }
              break;
            }
            t *= 1.3;
          }
          vec3 rc = texture2D(tDiffuse, hit).rgb; if (uAO > 0.0) rc *= mix(1.0, texture2D(tAO, hit).r, uAO);
          if (conf > 0.0) col = mix(col, rc * vec3(0.86, 0.93, 0.95), w * conf * 0.9);
          if (uDbg == 1) { gl_FragColor = vec4(w, conf, R.y, 1.0); return; }
        }
        // depth of field on far scenery only (tFar is premultiplied by farness, so near things never bleed into it)
        if (uDof > 0.0 && sky < 0.5) {
          float fr = smoothstep(uDofR.x, uDofR.y, ld) * (1.0 - smoothstep(140.0, 260.0, (mat3(uCamW) * viewPos(vUv, dRaw)).y));
          if (fr > 0.0) { vec4 fb = texture2D(tFar, vUv); col = mix(col, fb.rgb / max(fb.a, 1e-3), fr * uDof * clamp(fb.a * 2.0, 0.0, 1.0)); }
        }
        ${window.SKIES ? 'col = skComposite(col, vUv);' : ''}
        // a thin bright rim where near silhouettes meet the sky, strongest toward the sun
        if (uRim.w > 0.0 && sky < 0.5 && ld < 650.0) {
          vec2 toS = (uSun.xy - vUv) * vec2(uAspect, 1.0); vec2 dS = toS / max(length(toS), 1e-4) / vec2(uAspect, 1.0);
          float e = max(max(skyAt(vUv + vec2(0.0, uTexel.y * 2.0)) * 0.55, skyAt(vUv + dS * uTexel * 2.5)), skyAt(vUv + dS * uTexel * 1.2));
          col += uRim.rgb * e * uRim.w * (1.0 - smoothstep(250.0, 650.0, ld));
        }
        if (uBloom > 0.0) col += (texture2D(tBloomA, vUv).rgb * 0.5 + texture2D(tBloomB, vUv).rgb * 0.8) * uBloom;
        // sun rays: a radial blur of the clear sky around the sun, so trees, gates, walls and clouds cut them into shafts
        if (uShaft > 0.0 && uSun.z > 0.0) {
          float fs = float(uSteps); vec2 dlt = (vUv - uSun.xy) / fs; vec2 p = vUv - dlt * fract(sin(dot(vUv, vec2(12.9898, 78.233))) * 43758.5453); float dec = 1.0; vec3 acc = vec3(0.0);
          for (int i = 0; i < 28; i++) { if (i >= uSteps) break; p -= dlt; acc += texture2D(tSun, clamp(p, 0.001, 0.999)).rgb * dec; dec *= 1.0 - 1.7 / fs; }
          float fall = 1.0 - smoothstep(0.0, 0.9, length((vUv - uSun.xy) * vec2(uAspect, 1.0)));
          col += acc / fs * uShaft * uSun.z * fall * uShaftCol;
        }
        col *= uExposure;
        col = mix(col, col * vec3(0.82, 0.94, 1.22), uNight * 0.55);
        col = aces(col);
        // colour grade by region and time of day (gain, lift, saturation), applied gently
        col = col * uGain + uLift * (1.0 - col);
        float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(l), col, (1.08 - uVal * 0.14 * (1.0 - uNight) - uNight * 0.18) * uSat);
        col = mix(col, col * col * (3.0 - 2.0 * col), 0.3 + uVal * 0.12);
        col += uVal * (1.0 - uNight) * (vec3(0.02, 0.012, -0.01) * smoothstep(0.55, 1.0, l) + vec3(-0.015, 0.006, 0.018) * (1.0 - smoothstep(0.05, 0.4, l)));
        col += vec3(0.025, 0.012, -0.012) * smoothstep(0.45, 1.0, l) + vec3(-0.012, 0.004, 0.022) * (1.0 - smoothstep(0.0, 0.35, l));
        vec2 q = vUv - 0.5; col *= 1.0 - dot(q, q) * (0.6 + uNight * 0.5);
        col = pow(max(col, 0.0), vec3(1.0 / 2.2));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat));
  if (POST && window.SKIES) {
    SK = SKIES.create({ W, renderer, scene, seasonWeights });
    Object.assign(postMat.uniforms, SK.POST_U);
  }
  // Lodestone 0.1.3: the final pass draws into outRT at the internal size when it's smaller than the canvas; upMat upscales and sharpens it
  let outRT = null;
  const upMat = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uSharp: { value: 0.5 } },
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D tSrc; uniform vec2 uPx; uniform float uSharp; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(tSrc, vUv).rgb;
        if (uSharp <= 0.0) { gl_FragColor = vec4(c, 1.0); return; }
        vec3 n = texture2D(tSrc, vUv + vec2(0.0, uPx.y)).rgb; vec3 s = texture2D(tSrc, vUv - vec2(0.0, uPx.y)).rgb;
        vec3 e = texture2D(tSrc, vUv + vec2(uPx.x, 0.0)).rgb; vec3 w = texture2D(tSrc, vUv - vec2(uPx.x, 0.0)).rgb;
        vec3 mn = min(c, min(min(n, s), min(e, w))); vec3 mx = max(c, max(max(n, s), max(e, w)));
        vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
        vec3 k = -amp * mix(0.125, 0.2, uSharp);
        gl_FragColor = vec4(clamp((c + (n + s + e + w) * k) / (1.0 + 4.0 * k), 0.0, 1.0), 1.0);
      }`,
  });
  const upScene = new THREE.Scene();
  upScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), upMat));
  // Lodestone 0.1.4: the scene's targets are kept for the last two sizes, so dynamic resolution's step up and its step
  // back (a failed probe) reuse them instead of allocating new ones each time (allocations cost a long frame)
  const RT_CACHE = [];
  function makeRT() {
    if (!POST) return;
    const dpr = iPR();
    const w = Math.max(1, Math.floor(vW() * dpr)),
      h = Math.max(1, Math.floor(vH() * dpr));
    const ow = Math.floor(vW() * renderer.getPixelRatio()),
      oh = Math.floor(vH() * renderer.getPixelRatio());
    const key = w + 'x' + h + ':' + Q.msaa + ':' + ow + 'x' + oh;
    let set = null;
    for (let i = 0; i < RT_CACHE.length; i++)
      if (RT_CACHE[i].key === key) {
        set = RT_CACHE.splice(i, 1)[0];
        break;
      }
    if (!set) {
      const up = w < ow - 1 || h < oh - 1;
      set = {
        key,
        rt: new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: Q.msaa }),
        outRT: up ? new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }) : null,
      };
      set.rt.depthTexture = new THREE.DepthTexture(w, h);
      set.rt.depthTexture.type = THREE.UnsignedIntType;
    }
    RT_CACHE.unshift(set);
    while (RT_CACHE.length > 2) {
      const old = RT_CACHE.pop();
      old.rt.depthTexture.dispose();
      old.rt.dispose();
      if (old.outRT) old.outRT.dispose();
    }
    rt = set.rt;
    outRT = set.outRT;
    if (outRT) {
      upMat.uniforms.tSrc.value = outRT.texture;
      upMat.uniforms.uPx.value.set(1 / w, 1 / h);
    }
    postMat.uniforms.tDiffuse.value = rt.texture;
    postMat.uniforms.tDepth.value = rt.depthTexture;
    postMat.uniforms.uTexel.value.set(1 / w, 1 / h); // gfx-skies: clouds, rain and the final pass read the scene's depth
    if (typeof SK !== 'undefined' && SK) {
      SK.resize(vW(), vH(), Q.vc[0]);
      SK.POST_U.tSkDepth.value = rt.depthTexture;
    }
  }
  makeRT();
  // ---------- Lodestone 0.1.3: dynamic resolution, frame cap, render settings ----------
  // Every 30 rendered frames, the controller looks at the frame times: if the slower quarter runs over the target
  // (the frame cap, or 60 FPS without one) by more than 12%, it lowers the scale by about what the extra time needs
  // (frame time ~ pixels ~ scale squared), 5-20% at a time, never below the preset's floor. With clear headroom
  // (median under 80% of the target) it raises it 5%. Behind a cap or vsync the headroom can't be seen, so after a few
  // steady seconds it tries one step up and keeps it if frames stay on time; if not, it goes back and waits twice as long
  // before trying again (4 s, then 8, 16, up to 60 s).
  const DYN = { win: [], prevAt: 0, stable: 0, probe: null, backoff: 6, hold: 0, changes: 0, probes: 0, fails: 0, fpsN: 0, fpsT: 0, fps: 0 };
  const STEP = 0.05;
  const DYN_AIM = 1000 / 66;
  function setScale(s, why) {
    s = Math.round(clamp(s, 0.5, 1) * 20) / 20;
    if (Math.abs(s - RS.scale) < 0.001) return false;
    RS.scale = s;
    makeRT();
    DYN.win.length = 0;
    DYN.hold = 0.35; // the new targets cost a frame or two: don't count them
    DYN.changes++;
    if (window.SOUND) SOUND.emit('gfx.renderScale', { scale: s, why: why || '' });
    return true;
  }
  function saveRS() {
    try {
      localStorage.setItem('silkroad_render', JSON.stringify({ scale: RS.mode === 'auto' ? 'auto' : RS.fixed, cap: RS.cap, sharp: RS.sharp }));
    } catch (e) {}
  }
  function dynStep(fi) {
    if (RS.mode !== 'auto' || !POST || !rt) return;
    if (!started || mapOpen || document.hidden || fi > 250) {
      DYN.win.length = 0; // a pause, the map, a hidden tab or a hitch says nothing about the GPU
      return;
    }
    if (DYN.hold > 0) {
      DYN.hold -= fi / 1000;
      return;
    }
    DYN.win.push(fi);
    if (DYN.win.length < 30) return;
    const a = DYN.win.sort((x, y) => x - y);
    const med = a[15],
      q75 = a[22];
    const span = a.reduce((s, v) => s + v, 0) / 1000;
    DYN.win = [];
    // Lodestone 0.1.4: without a cap, aim at about 66 FPS (10% above 60), so the slow frames still land near 60 and the
    // 1% lows have room; "slow" is the slower quarter running over the aim by 5% (0.1.3: over 60 FPS by 12%, ~53 FPS)
    const T = RS.cap ? 1000 / RS.cap : DYN_AIM;
    if (q75 > T * (RS.cap ? 1.12 : 1.05)) {
      if (DYN.probe !== null) {
        // the last step up didn't hold: go back, and wait longer before the next try
        setScale(DYN.probe, 'probe failed');
        DYN.probe = null;
        DYN.backoff = Math.min(60, DYN.backoff * 2);
        DYN.fails++;
      } else if (RS.scale > Q.rsMin + 0.001) {
        const want = RS.scale * Math.sqrt((T * 0.95) / q75);
        setScale(Math.max(Q.rsMin, Math.min(RS.scale - STEP, Math.max(want, RS.scale - 0.2))), 'slow');
      }
      DYN.stable = 0;
      return;
    }
    if (DYN.probe !== null) {
      DYN.probe = null; // the step up held
      DYN.backoff = Math.max(6, DYN.backoff * 0.75);
    }
    if (RS.scale >= 1 - 0.001) {
      DYN.stable = 0;
      return;
    }
    if (med < T * 0.8 && q75 < T * 0.9) {
      setScale(RS.scale + STEP, 'headroom');
      DYN.stable = 0;
      return;
    }
    DYN.stable += span;
    // without a cap, a slower quarter already within 3% of the aim means a step up would fail: don't spend frames on it
    if (DYN.stable >= DYN.backoff && (RS.cap || q75 < T * 0.97)) {
      DYN.probe = RS.scale;
      DYN.probes++;
      setScale(RS.scale + STEP, 'probe');
      DYN.stable = 0;
    }
  }
  const RENDER = {
    scaleNow: () => RS.scale,
    _step: fi => dynStep(fi), // test hook: feed the controller a frame time (ms)
    _dyn: DYN,
    // scale: 'auto' or 0.5-1 (fixed); cap: 0, 30, 40 or 60; sharp: 0-1
    set(o, save = true) {
      if (o.scale !== undefined) {
        if (o.scale === 'auto') {
          RS.mode = 'auto';
          DYN.probe = null;
          DYN.backoff = 6;
          DYN.stable = 0;
          setScale(Q.rs0, 'setting') || makeRT();
        } else {
          RS.mode = 'fixed';
          RS.fixed = clamp(+o.scale || 1, 0.5, 1);
          RS.scale = -1; // force the rebuild
          setScale(RS.fixed, 'setting');
        }
      }
      if (o.cap !== undefined) RS.cap = [30, 40, 60].includes(+o.cap) ? +o.cap : 0;
      if (o.sharp !== undefined) RS.sharp = clamp(+o.sharp || 0, 0, 1);
      if (save) saveRS();
      syncRenderUI();
      return RENDER.get();
    },
    get() {
      const pr = vPR();
      return {
        mode: RS.mode,
        scale: RS.scale,
        fixed: RS.fixed,
        cap: RS.cap,
        sharp: RS.sharp,
        floor: Q.rsMin,
        outPR: pr,
        pr: +(pr * RS.scale).toFixed(3),
        out: Math.round(vW() * pr) + ' x ' + Math.round(vH() * pr),
        px: rt ? rt.width + ' x ' + rt.height : Math.round(vW() * pr * RS.scale) + ' x ' + Math.round(vH() * pr * RS.scale),
        fps: DYN.fps,
        changes: DYN.changes,
        probes: DYN.probes,
        fails: DYN.fails,
        backoff: DYN.backoff,
      };
    },
  };
  function syncRenderUI() {
    const sc = RS.mode === 'auto' ? 'auto' : String(RS.fixed);
    document.querySelectorAll('#pm-rs button').forEach(b => b.classList.toggle('on', b.dataset.rs === sc));
    document.querySelectorAll('#pm-cap button').forEach(b => b.classList.toggle('on', +b.dataset.cap === RS.cap));
  }
  document
    .querySelectorAll('#pm-rs button')
    .forEach(b => (b.onclick = () => RENDER.set({ scale: b.dataset.rs === 'auto' ? 'auto' : +b.dataset.rs })));
  document.querySelectorAll('#pm-cap button').forEach(b => (b.onclick = () => RENDER.set({ cap: +b.dataset.cap })));
  syncRenderUI();
  let capAt = 0;
  const camera = new THREE.PerspectiveCamera(68, vW() / vH(), 0.12, 3400);
  scene.fog = new THREE.Fog(0xe8d3b0, 70, 760);
  function applyView() {
    renderer.setPixelRatio(vPR());
    fitCanvas();
    makeRT();
    camera.aspect = vW() / vH();
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', () => {
    applyView();
    if (mapOpen) drawMap();
  });

  const hemi = new THREE.HemisphereLight(0xbcd4e6, 0xb98a5a, 1.75);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe2b0, 3.0);
  scene.add(sun);
  scene.add(sun.target);
  // Lodestone 0.1.4: the sun's shadow box is 128 m wide instead of 160 and sits 24 m ahead of the player along the view, so
  // shadows reach 88 m ahead (was 80), 64 m to the sides and 40 m behind (were 80): far fewer casters behind the camera. The map
  // shrinks with the box (High 2048 -> 1640, Medium 1024 -> 820), so a shadow texel stays 7.8 cm and the shadows look the same.
  // The box moves in whole texels (in the light's own axes), so shadow edges don't crawl as you walk or turn.
  const SUN_BOX = { half: 64, ahead: 24 };
  const shSize = q => Math.round(((q || 1024) * (2 * SUN_BOX.half)) / 160 / 8) * 8;
  sun.castShadow = Q.shadow > 0;
  sun.shadow.mapSize.set(shSize(Q.shadow), shSize(Q.shadow));
  const sc = sun.shadow.camera;
  sc.left = -SUN_BOX.half;
  sc.right = SUN_BOX.half;
  sc.top = SUN_BOX.half;
  sc.bottom = -SUN_BOX.half;
  sc.near = 1;
  sc.far = 1800;
  const _sbT = new THREE.Vector3(),
    _sbX = new THREE.Vector3(),
    _sbY = new THREE.Vector3(),
    _sbUp = new THREE.Vector3(0, 1, 0);
  function placeSunBox() {
    const L = GFX.lightDir;
    _sbT.set(player.x - Math.sin(player.yaw) * SUN_BOX.ahead, player.y, player.z - Math.cos(player.yaw) * SUN_BOX.ahead);
    // snap the box centre to whole shadow texels across the light's view (its depth axis needs no snapping)
    _sbX.crossVectors(_sbUp, L);
    if (_sbX.lengthSq() < 1e-6) _sbX.set(1, 0, 0);
    _sbX.normalize();
    _sbY.crossVectors(L, _sbX).normalize();
    const tx = (2 * SUN_BOX.half) / sun.shadow.mapSize.x;
    const a = _sbT.dot(_sbX),
      b = _sbT.dot(_sbY);
    _sbT.addScaledVector(_sbX, Math.round(a / tx) * tx - a).addScaledVector(_sbY, Math.round(b / tx) * tx - b);
    sun.target.position.copy(_sbT);
    sun.position.set(_sbT.x + L.x * 800, _sbT.y + L.y * 800, _sbT.z + L.z * 800);
  }
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.5;
  const SUN_DIR = new THREE.Vector3(-0.62, 0.52, 0.58).normalize();

  // ---------- sky ----------
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      zen: { value: new THREE.Color(0x5b8fc9) },
      hor: { value: new THREE.Color(0xf3d9b0) },
      sunc: { value: new THREE.Color(0xfff0d0) },
      sdir: { value: SUN_DIR.clone() },
      mdir: { value: new THREE.Vector3(0, -1, 0) },
      setc: { value: new THREE.Color(0xf09a5a) },
      twi: { value: 0 },
      sunVis: { value: 1 },
      moonVis: { value: 0 },
      overcast: { value: 0 },
      wxc: { value: new THREE.Color(0x888888) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `uniform vec3 zen; uniform vec3 hor; uniform vec3 sunc; uniform vec3 sdir; uniform vec3 mdir; uniform vec3 setc; uniform float twi; uniform float sunVis; uniform float moonVis; uniform float overcast; uniform vec3 wxc; varying vec3 vP;
      void main(){ float h = vP.y; float t = pow(clamp(h,0.0,1.0), 0.55);
        vec3 c = mix(hor, zen, t); c = mix(c, hor*0.92, smoothstep(0.0,-0.25,h));
        vec2 az = normalize(vP.xz + 1e-4), saz = normalize(sdir.xz + 1e-4); float toward = dot(az, saz) * 0.5 + 0.5;
        float band = exp(-max(h + 0.04, 0.0) * 5.0) * (0.3 + 0.7 * toward * toward);
        c = mix(c, setc, clamp(band * twi, 0.0, 1.0));
        c = mix(c, setc * 0.55 + zen * 0.3, twi * 0.25 * smoothstep(0.1, 0.6, h) * toward);
        float s = max(dot(vP, sdir), 0.0); c += sunc * sunVis * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.22 + pow(s, 3.0) * 0.08);
        float m = max(dot(vP, mdir), 0.0); c += vec3(0.55, 0.65, 0.9) * moonVis * (pow(m, 80.0) * 0.22 + pow(m, 8.0) * 0.06);
        c = mix(c, wxc * (0.85 + 0.25 * t), overcast);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3100, 32, 16), skyMat);
  sky.renderOrder = -1;
  scene.add(sky);

  // regional palettes
  const PAL = [
    {
      lon: 30,
      lat: 40,
      s: 7,
      zen: 0x5d93cc,
      hor: 0xf2dcb6,
      fog: 0xe6d6b8,
      sun: 0xffe3b5,
      hs: 0xbdd5e8,
      hg: 0x9c9384,
      far: 760,
      gr: [1.01, 1.0, 0.98],
      sat: 1.0,
    },
    {
      lon: 47,
      lat: 35,
      s: 7,
      zen: 0x6a8fc4,
      hor: 0xf6d0a0,
      fog: 0xefcc9e,
      sun: 0xffdca8,
      hs: 0xc4d2e0,
      hg: 0x9c9384,
      far: 760,
      gr: [1.04, 1.0, 0.93],
      sat: 0.96,
    },
    {
      lon: 65,
      lat: 39,
      s: 7,
      zen: 0x4f86c6,
      hor: 0xf2d9ae,
      fog: 0xead3aa,
      sun: 0xffe1b0,
      hs: 0xbad2e8,
      hg: 0x9c9384,
      far: 780,
      gr: [1.02, 1.0, 0.95],
      sat: 0.98,
    },
    {
      lon: 88,
      lat: 41,
      s: 8,
      zen: 0x6c8bbb,
      hor: 0xf4c792,
      fog: 0xecc293,
      sun: 0xffd39c,
      hs: 0xc8cfd8,
      hg: 0x9c9384,
      far: 700,
      gr: [1.05, 0.99, 0.9],
      sat: 0.93,
    },
    {
      lon: 110,
      lat: 34,
      s: 9,
      zen: 0x7ba4c6,
      hor: 0xe7e1c9,
      fog: 0xdcdac6,
      sun: 0xfff0d2,
      hs: 0xc5d8e0,
      hg: 0x9c9384,
      far: 600,
      gr: [0.98, 1.0, 1.02],
      sat: 0.95,
    },
    {
      lon: 60,
      lat: 47,
      s: 7,
      zen: 0x5d95d1,
      hor: 0xeae6c3,
      fog: 0xe2e0c0,
      sun: 0xffeac0,
      hs: 0xc2d8ec,
      hg: 0x9c9384,
      far: 800,
      gr: [0.99, 1.01, 0.98],
      sat: 1.03,
    },
    {
      lon: 32,
      lat: 27,
      s: 6,
      zen: 0x5a95d6,
      hor: 0xf7dcae,
      fog: 0xf0d8ae,
      sun: 0xffe6b8,
      hs: 0xc0d8ee,
      hg: 0xa49880,
      far: 820,
      gr: [1.04, 1.0, 0.92],
      sat: 0.97,
    },
    {
      lon: 44,
      lat: 20,
      s: 7,
      zen: 0x5f90cc,
      hor: 0xf8d39e,
      fog: 0xf2cf9c,
      sun: 0xffdca4,
      hs: 0xc8d6e2,
      hg: 0xa49880,
      far: 800,
      gr: [1.06, 0.99, 0.9],
      sat: 0.95,
    },
    {
      lon: 78,
      lat: 22,
      s: 8,
      zen: 0x6d95c0,
      hor: 0xf0d8b0,
      fog: 0xe6d4b2,
      sun: 0xffe2b0,
      hs: 0xc6d4dc,
      hg: 0x9a9480,
      far: 680,
      gr: [1.03, 1.0, 0.95],
      sat: 1.04,
    },
    {
      lon: 100,
      lat: 16,
      s: 8,
      zen: 0x5d8fc2,
      hor: 0xe6e6cc,
      fog: 0xd8dcc4,
      sun: 0xfff0cc,
      hs: 0xc2d8e2,
      hg: 0x8f9a7e,
      far: 620,
      gr: [0.99, 1.02, 0.97],
      sat: 1.05,
    },
    {
      lon: 88,
      lat: 31,
      s: 7,
      zen: 0x3a6dbf,
      hor: 0xd9e6ee,
      fog: 0xd2dde2,
      sun: 0xfff6e6,
      hs: 0xcfe0f2,
      hg: 0x9c9384,
      far: 950,
      gr: [0.97, 1.0, 1.04],
      sat: 1.02,
    },
  ].map(p => ({
    ...p,
    X: W.degX(p.lon),
    Y: W.degY(p.lat),
    c: ['zen', 'hor', 'fog', 'sun', 'hs', 'hg', 'gr'].reduce(
      (o, k) => ((o[k] = k === 'gr' ? new THREE.Color(p.gr[0], p.gr[1], p.gr[2]) : new THREE.Color(p[k])), o),
      {}
    ),
  }));
  const palCur = {
    zen: new THREE.Color(),
    hor: new THREE.Color(),
    fog: new THREE.Color(),
    sun: new THREE.Color(),
    hs: new THREE.Color(),
    hg: new THREE.Color(),
    gr: new THREE.Color(1, 1, 1),
    far: 760,
    sat: 1,
  };
  let palInit = false;
  function updatePalette(x, z, dt) {
    const X = x / W.K,
      Y = -z / W.K;
    let tot = 0;
    const acc = { zen: [0, 0, 0], hor: [0, 0, 0], fog: [0, 0, 0], sun: [0, 0, 0], hs: [0, 0, 0], hg: [0, 0, 0], gr: [0, 0, 0] };
    let far = 0,
      sat = 0;
    for (const p of PAL) {
      const d2 = ((X - p.X) ** 2 + (Y - p.Y) ** 2) / (p.s * p.s);
      const w = Math.exp(-d2 * 2);
      tot += w;
      far += p.far * w;
      sat += p.sat * w;
      for (const k in acc) {
        acc[k][0] += p.c[k].r * w;
        acc[k][1] += p.c[k].g * w;
        acc[k][2] += p.c[k].b * w;
      }
    }
    const k = palInit ? 1 - Math.exp(-dt * 0.8) : 1;
    palInit = true;
    for (const key in acc) {
      const t = new THREE.Color(acc[key][0] / tot, acc[key][1] / tot, acc[key][2] / tot);
      palCur[key].lerp(t, k);
    }
    palCur.far = lerp(palCur.far, far / tot, k);
    palCur.sat = lerp(palCur.sat, sat / tot, k);
  }

  // ---------- materials ----------
  const waterUniforms = { time: { value: 0 } };
  const GLSL_NOISE = `
    float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(h21(i), h21(i+vec2(1.0,0.0)), f.x), mix(h21(i+vec2(0.0,1.0)), h21(i+vec2(1.0,1.0)), f.x), f.y); }
`;
  function withWorldVaryings(sh) {
    sh.vertexShader =
      'varying vec3 vWPos; varying vec3 vWNorm;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNorm = normalize(mat3(modelMatrix) * objectNormal);'
      );
    sh.fragmentShader = 'varying vec3 vWPos; varying vec3 vWNorm;\n' + GLSL_NOISE + sh.fragmentShader;
  }
  // ---------- seasons (v11): shared uniforms driven by the journey calendar ----------
  const SEASON_U = {
    uWinter: { value: 0 },
    uSummer: { value: 1 },
    uAutumn: { value: 0 },
    uSpring: { value: 0 },
    uK: { value: 1 },
    uWet: { value: 0 },
    uSnowWx: { value: 0 },
    uWetSky: { value: new THREE.Color(0.6, 0.7, 0.8) },
    uTreeWind: { value: 1 },
  };
  const SEASON_GLSL =
    'uniform float uWinter; uniform float uSummer; uniform float uAutumn; uniform float uSpring; uniform float uK; uniform float uWet; uniform float uSnowWx; uniform vec3 uWetSky; uniform float uTreeWind;\n';
  function seasonWeights(m) {
    const bump = (c, w) => {
      let d = Math.abs(m - c);
      d = Math.min(d, 12 - d);
      return Math.max(0, 1 - d / w);
    };
    return {
      w: Math.min(1, bump(0.6, 2.6) * 1.35),
      s: Math.min(1, bump(6.8, 2.6) * 1.3),
      a: Math.min(1, bump(9.6, 1.9) * 1.3),
      sp: Math.min(1, bump(3.8, 1.8) * 1.3),
    };
  }
  // ---------- v13 shared lighting: layered haze, rim light, night ----------
  const HAZE_U = {
    uHazeFar: { value: new THREE.Color(0xb0b8c8) },
    uMist: { value: 0 },
    uMistY: { value: 0 },
    uValley: { value: 0 },
    uVFog: { value: new THREE.Vector2(0, -9999) },
    uVFogC: { value: new THREE.Color(0.8, 0.82, 0.85) },
  };
  const RIM_U = { uRimCol: { value: new THREE.Color(0xffd9a0) }, uLDir: { value: SUN_DIR.clone() }, uNight: { value: 0 } };
  // ---- v22 test: the Valheim look (STYLE_U.uVal 1 = Valheim, 0 = the classic v13 look) ----
  let LOOK = 'valheim';
  try {
    LOOK = localStorage.getItem('silkroad_look') || 'valheim';
  } catch (e) {}
  if (LOOK !== 'classic') LOOK = 'valheim';
  const STYLE_U = { uVal: { value: LOOK === 'valheim' ? 1 : 0 } };
  function declVal(sh) {
    sh.uniforms.uVal = STYLE_U.uVal;
    if (sh.fragmentShader.indexOf('uniform float uVal;') < 0) sh.fragmentShader = 'uniform float uVal;\n' + sh.fragmentShader;
  }
  // low-res "pixel" texture: world-space texels of tpm per metre, nearest-neighbour, faded out with distance to avoid shimmer; plus a saturation lift
  function withStyle(sh, tpm, amp, sat) {
    declVal(sh);
    if (sh.fragmentShader.indexOf('float h21(') < 0) sh.fragmentShader = GLSL_NOISE + sh.fragmentShader;
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <alphamap_fragment>',
      `
      if (uVal > 0.0) {
        float sdist = length(vWPos - cameraPosition); float pf = (1.0 - smoothstep(35.0, 150.0, sdist)) * uVal;
        vec3 san = abs(vWNorm); vec2 suv = san.y > 0.6 ? vWPos.xz : (san.x > san.z ? vWPos.zy : vWPos.xy);
        vec2 sq = floor(suv * ${tpm.toFixed(1)});
        float px = h21(sq) * 0.75 + vn(sq * 0.31) * 0.25;
        diffuseColor.rgb *= 1.0 + (px - 0.5) * ${amp.toFixed(2)} * pf;
        float gq = clamp((diffuseColor.g - diffuseColor.b) * 4.0, 0.0, 1.0) * clamp((diffuseColor.g - diffuseColor.r * 0.8) * 6.0, 0.0, 1.0);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.86, 1.0, 0.88), gq * uVal); // olive and mustard greens become true greens
        float sl = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = max(mix(vec3(sl), diffuseColor.rgb, 1.0 + ${sat.toFixed(2)} * uVal), 0.0);
      }
      #include <alphamap_fragment>`
    );
  }
  postMat.uniforms.uVal = STYLE_U.uVal;
  function withHaze(sh, wp) {
    Object.assign(sh.uniforms, HAZE_U);
    sh.fragmentShader =
      'uniform vec3 uHazeFar; uniform float uMist; uniform float uMistY; uniform float uValley; uniform vec2 uVFog; uniform vec3 uVFogC;\n' +
      sh.fragmentShader.replace(
        '#include <fog_fragment>',
        `
      #ifdef USE_FOG
        float ffog = smoothstep(fogNear, fogFar, vFogDepth);
        vec3 fogC = mix(fogColor, uHazeFar, smoothstep(0.25, 1.0, ffog) * 0.7);
        float lowM = 1.0 - smoothstep(uMistY, uMistY + 10.0, ${wp}.y);
        ffog = max(ffog, uMist * lowM * smoothstep(3.0, 80.0, vFogDepth) * 0.9);
        float belowV = clamp((cameraPosition.y - ${wp}.y - 25.0) / 200.0, 0.0, 1.0); // Caravan 0.2: haze lies in the valleys below a high road
        ffog = max(ffog, uValley * belowV * smoothstep(90.0, 650.0, vFogDepth) * 0.6);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogC, ffog);
        if (uVFog.x > 0.0) { // gfx-light: valley fog, cold air pooling in the low ground at night and in the early morning
          float vfH = 1.0 - smoothstep(uVFog.y - 24.0, uVFog.y + 3.0, ${wp}.y);
          float camIn = 1.0 - smoothstep(uVFog.y - 4.0, uVFog.y + 6.0, cameraPosition.y);
          float vf = uVFog.x * vfH * smoothstep(6.0 + 30.0 * (1.0 - camIn), mix(420.0, 160.0, camIn), vFogDepth) * 0.93;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uVFogC, vf);
        }
      #endif`
      );
  }
  function withRim(sh, k) {
    // painterly rim light: strongest on silhouettes facing away from the sun/moon (mostly off in the Valheim look)
    declVal(sh);
    Object.assign(sh.uniforms, RIM_U);
    sh.fragmentShader =
      'uniform vec3 uRimCol; uniform vec3 uLDir; uniform float uNight;\n' +
      sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        `

      { vec3 Vd = normalize(cameraPosition - vWPos); vec3 Nw = normalize(vWNorm); float fr = pow(1.0 - abs(dot(Nw, Vd)), 3.0);
        float back = 0.3 + 0.7 * max(dot(-Vd, uLDir), 0.0); outgoingLight += uRimCol * fr * back * ${k.toFixed(2)} * (1.0 - 0.8 * uVal) * diffuseColor.rgb * 2.0; }
      #include <opaque_fragment>`
      );
  }
  const NIGHT_GLSL = 'uniform float uNight; uniform float time;\n';
  const terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  terrainMat.onBeforeCompile = sh => {
    withWorldVaryings(sh);
    Object.assign(sh.uniforms, SEASON_U);
    sh.fragmentShader = SEASON_GLSL + sh.fragmentShader;
    declVal(sh);
    SURF.inject(sh);
    sh.vertexShader =
      'attribute vec4 aGW; varying vec4 vGW; attribute vec4 aGW2; varying vec4 vGW2; attribute vec4 aRK; varying vec4 vRK;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vGW = aGW; vGW2 = aGW2; vRK = aRK;');
    sh.fragmentShader =
      'varying vec4 vGW; varying vec4 vGW2; varying vec4 vRK;\n' +
      sh.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
      if (gtv > 0.0 && surfN.y > -2.0) normal = normalize((viewMatrix * vec4(surfN, 0.0)).xyz);`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
      float gtv = uGT * uVal; vec3 surfN = vec3(0.0, -9.0, 0.0); float wxPud = 0.0;
      {
        vec2 wp = vWPos.xz; float dist = length(vWPos - cameraPosition);
        float fade = 1.0 - smoothstep(50.0, 240.0, dist);
        float n3 = vn(wp * 0.07) * 0.6 + vn(wp * 0.21) * 0.4;
        float n1 = vn(wp * 0.9), n2 = vn(wp * 3.7);
        float slope = 1.0 - clamp(vWNorm.y, 0.0, 1.0);
        vec3 c = diffuseColor.rgb;
        // v22.2: real ground textures (see src/surfaces.js), blended by the per-vertex weights, rock by slope
        vec2 gdx = dFdx(wp), gdy = dFdy(wp); vec2 rdxa = dFdx(vWPos.zy), rdya = dFdy(vWPos.zy), rdxb = dFdx(vWPos.xy), rdyb = dFdy(vWPos.xy);
        if (gtv > 0.0) {
          float rockW = max(smoothstep(0.12, 0.34, slope), smoothstep(0.05, 0.2, slope) * smoothstep(160.0, 280.0, vWPos.y)); // Caravan 0.6: bare rock on gentler slopes high up
          float wE = max(0.0, 1.0 - vGW.x - vGW.y - vGW.z - vGW.w - vGW2.x - vGW2.y - vGW2.z - vGW2.w);
          float ws[10]; ws[0] = vGW.x; ws[1] = vGW.y; ws[2] = vGW.z; ws[3] = wE; ws[4] = vGW.w;
          ws[5] = vGW2.x; ws[6] = vGW2.y; ws[7] = vGW2.z; ws[8] = vGW2.w;   // v22.2b: cracked, scree, steppe, loess (layers 10-13)
          for (int i = 0; i < 9; i++) ws[i] *= 1.0 - rockW;
          ws[9] = rockW;
          float mk = smoothstep(0.3, 0.7, vn(wp * 0.045)) * 0.55;  // a second, larger and turned sample hides the tiling
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          float nf = (1.0 - smoothstep(35.0, 150.0, dist)) * uSN;
          // v22.2d: borders wander (noise on the weights where layers mix), then each layer's height decides who wins
          // (grass in the cracks of paving first, sand in the hollows); the normal map's blue channel is the height
          float hbF = 1.0 - smoothstep(110.0, 240.0, dist);
          float wsum = 0.0;
          for (int i = 0; i < 10; i++) { if (ws[i] > 0.0 && ws[i] < 0.999) ws[i] *= 0.45 + 1.1 * vn(wp * 0.33 + float(i) * 17.31) * (0.7 + 0.6 * vn(wp * 1.1 + float(i) * 5.7)); wsum += ws[i]; }
          for (int i = 0; i < 10; i++) ws[i] /= max(wsum, 1e-4);
          vec3 cols[10]; vec3 nrms[10]; float sc[10]; float mx = -9.0;
          for (int i = 0; i < 9; i++) {
            sc[i] = -9.0; if (ws[i] < 0.015) continue;
            int li = i < 5 ? i : i + 5;
            vec4 P = uGP[li]; vec2 uv = wp * P.x; vec2 dx = gdx * P.x, dy = gdy * P.x; float Li = float(li);
            vec3 t = textureGrad(tGround, vec3(uv, Li), dx, dy).rgb;
            vec3 t2 = textureGrad(tGround, vec3(rot * uv * 0.37 + 0.31, Li), rot * dx * 0.37, rot * dy * 0.37).rgb;
            t = mix(t, t2, mk);
            cols[i] = surfDet(c, t, uGM[li], P);
            vec3 nt = textureGrad(tGroundN, vec3(uv, Li), dx, dy).xyz;
            nrms[i] = vec3(nt.x * 2.0 - 1.0, 0.0, 1.0 - nt.y * 2.0);
            sc[i] = ws[i] + 0.9 * hbF * (nt.z - 0.5); mx = max(mx, sc[i]);
          }
          sc[9] = -9.0;
          if (ws[9] > 0.015) {
            // Caravan 0.6 Foundations: regional rock (grey, red, ochre, pale limestone; weights in vRK) with full triplanar
            // mapping. The old rock used only the two side projections, so the texture smeared into streaks on moderate slopes.
            vec3 an = abs(vWNorm); vec3 bw = an * an * an * an; bw /= max(bw.x + bw.y + bw.z, 1e-4);
            vec3 rc = vec3(0.0), rn = vec3(0.0); float rh = 0.0, rs = 0.0;
            for (int k = 0; k < 4; k++) {
              float w = k == 0 ? vRK.x : k == 1 ? vRK.y : k == 2 ? vRK.z : vRK.w; if (w < 0.03) continue;
              int li = k == 0 ? 5 : 13 + k; float Li = float(li); vec4 P = uGP[li];
              vec3 t = vec3(0.0), nn = vec3(0.0); float hh = 0.0;
              if (bw.x > 0.02) { vec3 ta = textureGrad(tGround, vec3(vWPos.zy * P.x, Li), rdxa * P.x, rdya * P.x).rgb; vec3 na = textureGrad(tGroundN, vec3(vWPos.zy * P.x, Li), rdxa * P.x, rdya * P.x).xyz * 2.0 - 1.0; t += ta * bw.x; nn += vec3(0.0, -na.y, na.x) * bw.x; hh += (na.z * 0.5 + 0.5) * bw.x; }
              if (bw.z > 0.02) { vec3 tb = textureGrad(tGround, vec3(vWPos.xy * P.x, Li), rdxb * P.x, rdyb * P.x).rgb; vec3 nb = textureGrad(tGroundN, vec3(vWPos.xy * P.x, Li), rdxb * P.x, rdyb * P.x).xyz * 2.0 - 1.0; t += tb * bw.z; nn += vec3(nb.x, -nb.y, 0.0) * bw.z; hh += (nb.z * 0.5 + 0.5) * bw.z; }
              if (bw.y > 0.02) { vec3 tt = textureGrad(tGround, vec3(wp * P.x * 0.8, Li), gdx * P.x * 0.8, gdy * P.x * 0.8).rgb; vec3 nt = textureGrad(tGroundN, vec3(wp * P.x * 0.8, Li), gdx * P.x * 0.8, gdy * P.x * 0.8).xyz; t += tt * bw.y; nn += vec3(nt.x * 2.0 - 1.0, 0.0, 1.0 - nt.y * 2.0) * bw.y; hh += nt.z * bw.y; }
              rc += surfDet(c, t, uGM[li], P) * w; rn += nn * w; rh += hh * w; rs += w;
            }
            rs = max(rs, 1e-4); cols[9] = rc / rs; nrms[9] = rn / rs * 1.6;
            sc[9] = ws[9] + 0.9 * hbF * (rh / rs - 0.5); mx = max(mx, sc[9]);
          }
          vec3 acc = vec3(0.0), nOff = vec3(0.0); float tot = 0.0;
          for (int i = 0; i < 10; i++) {
            if (sc[i] < -8.0) continue;
            float w = mix(ws[i], max(sc[i] - (mx - 0.16), 0.0) / 0.16, hbF);
            acc += cols[i] * w; tot += w; nOff += nrms[i] * w;
          }
          nOff /= max(tot, 1e-4); if (nf <= 0.0) nOff = vec3(0.0);
          c = mix(c, acc / max(tot, 1e-4), gtv);
          vec3 Nw = normalize(vWNorm); surfN = normalize(Nw + (nOff - Nw * dot(Nw, nOff)) * nf * 1.3);
        }
        float pg = 1.0 - gtv; // the old procedural detail steps aside where the textures are on
        c *= 0.88 + 0.24 * n3;
        c *= mix(1.0, 0.84 + 0.3 * (n2 * 0.6 + n1 * 0.4), fade * mix(1.0, 0.35, gtv));
        float strata = sin(vWPos.y * 0.9 + vn(wp * 0.08) * 9.0) * 0.5 + 0.5;
        float cracks = smoothstep(0.08, 0.0, abs(vn(vec2(wp.x * 0.35 + vWPos.y * 0.5, wp.y * 0.35)) - 0.5));
        float steep = smoothstep(0.22, 0.5, slope);
        c *= mix(1.0, (0.9 + 0.13 * strata) * (1.0 - 0.2 * cracks * pg), steep);
        float green = clamp((c.g - max(c.r, c.b)) * 10.0, 0.0, 1.0);
        float blade = step(0.68, vn(wp * 7.5)) * fade * (1.0 - steep) * pg;
        c = mix(c, c * vec3(0.72, 0.88, 0.66), green * blade);
        c = mix(c, c * 1.12, (1.0 - green) * step(0.82, vn(wp * 5.3)) * fade * 0.6 * pg);
        // seasons
        float lat = 38.0 - vWPos.z / uK; float north = smoothstep(30.0, 46.0, lat);
        float greenS = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * 6.0, 0.0, 1.0);
        c = mix(c, c * vec3(1.14, 1.02, 0.72), greenS * uSummer * 0.55 * smoothstep(22.0, 40.0, lat));
        c = mix(c, c * vec3(1.28, 0.9, 0.58), greenS * uAutumn * 0.75 * north);
        c = mix(c, c * vec3(0.9, 1.12, 0.86), greenS * uSpring * 0.45);
        float flat2 = smoothstep(0.55, 0.85, vWNorm.y);
        float snowLow = uWinter * smoothstep(33.0, 43.0, lat) * smoothstep(0.35, 0.65, vn(wp * 0.035) * 0.6 + vn(wp * 0.21) * 0.4 + uWinter * 0.25);
        float snowHigh = uWinter * smoothstep(48.0 - 22.0 * smoothstep(28.0, 45.0, lat), 70.0, vWPos.y);
        float snow = clamp(max(snowLow, snowHigh) * flat2, 0.0, 1.0);
        // gfx-skies: snow settles during snowfall and blizzards, patchy first, then everywhere flat
        snow = max(snow, uSnowWx * flat2 * smoothstep(0.25, 0.55, vn(wp * 0.05) * 0.5 + vn(wp * 0.3) * 0.3 + uSnowWx * 0.55));
        // v22.2b: snow texture for seasonal snow and for the white vertex colour of the snowline
        vec3 snowC = vec3(0.92, 0.94, 0.98);
        float snowS = smoothstep(0.6, 0.78, min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b)) * gtv;
        if (gtv > 0.0 && max(snow, snowS) > 0.01) { vec4 P = uGP[9]; snowC = surfDet(snowC, textureGrad(tGround, vec3(wp * P.x, 9.0), gdx * P.x, gdy * P.x).rgb, uGM[9], P); }
        c = mix(c, snowC, max(snow, snowS));
        // v13 close-up ground detail: sand ripples, cracked earth, pebbles
        float near2 = (1.0 - smoothstep(25.0, 110.0, dist)) * (1.0 - gtv);
        if (near2 > 0.0 && snow < 0.5) {
          vec3 b0 = diffuseColor.rgb; float lum = dot(b0, vec3(0.33));
          float sandy = clamp((b0.r - b0.b) * 5.0 - 0.6, 0.0, 1.0) * clamp((b0.r - b0.g) * 9.0 + 0.3, 0.0, 1.0) * (1.0 - green) * (1.0 - steep) * smoothstep(0.25, 0.42, lum);
          float rip = sin(dot(wp, vec2(0.82, 0.57)) * 2.6 + vn(wp * 0.18) * 7.0 + vn(wp * 0.9) * 1.4);
          c *= 1.0 + sandy * near2 * (0.07 * rip - 0.02);
          float dry = (1.0 - green) * (1.0 - sandy) * (1.0 - steep) * clamp((b0.r - b0.b - 0.16) * 6.0, 0.0, 1.0) * clamp((b0.r * 0.92 - b0.g) * 12.0, 0.0, 1.0) * (1.0 - smoothstep(20.0, 60.0, dist));
          vec2 cp = wp * 0.8; vec2 ci = floor(cp), cf = fract(cp); float m1 = 9.0, m2 = 9.0;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = vec2(float(i), float(j)); vec2 r = o + vec2(h21(ci + o), h21(ci + o + 17.0)) - cf; float dd = dot(r, r); if (dd < m1) { m2 = m1; m1 = dd; } else if (dd < m2) m2 = dd; }
          float crack = 1.0 - smoothstep(0.0, 0.09, sqrt(m2) - sqrt(m1));
          c *= 1.0 - crack * dry * 0.2 * step(0.45, vn(wp * 0.05));
          vec2 pg = wp * 2.2; vec2 pi = floor(pg); float pr = h21(pi); vec2 pc = fract(pg) - 0.5 - (vec2(h21(pi + 3.1), h21(pi + 7.7)) - 0.5) * 0.5;
          float peb = step(0.86, pr) * (1.0 - smoothstep(0.1, 0.2, length(pc))) * (1.0 - sandy * 0.7);
          c = mix(c, c * (0.75 + 0.5 * h21(pi + 1.3)) + vec3(0.03), peb * near2 * 0.8);
        }
        // gfx-skies: rain darkens the ground and leaves puddles in the flat, bare places
        if (uWet > 0.001) {
          float wetK = uWet * (1.0 - snow);
          c *= 1.0 - wetK * (0.26 + 0.14 * (1.0 - green));
          float pn = vn(wp * 0.16) * 0.55 + vn(wp * 0.6) * 0.45;
          wxPud = smoothstep(0.69 - 0.06 * uWet, 0.74 - 0.06 * uWet, pn) * flat2 * smoothstep(0.35, 0.85, uWet) * (1.0 - snow) * (1.0 - green * 0.75) * (1.0 - smoothstep(0.015, 0.08, slope)) * (1.0 - smoothstep(120.0, 400.0, dist));
          c *= 1.0 - wxPud * 0.4;
        }
        diffuseColor.rgb = c;
      }`
        );
    sh.uniforms.time = waterUniforms.time;
    sh.fragmentShader =
      'uniform float time;\n' +
      sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      if (uWet > 0.001) { vec3 Vd = normalize(cameraPosition - vWPos); float fr = pow(1.0 - clamp(Vd.y, 0.0, 1.0), 3.0);
        vec2 rp = vWPos.xz * 1.3; vec2 ri = floor(rp); float rr = length(fract(rp) - 0.5 - (vec2(h21(ri), h21(ri + 5.0)) - 0.5) * 0.4);
        float ring = smoothstep(0.06, 0.0, abs(rr - fract(time * 0.9 + h21(ri + 2.0)) * 0.5)) * (1.0 - fract(time * 0.9 + h21(ri + 2.0)));
        vec3 refl = uWetSky * (0.55 + 0.45 * fr) * (1.0 + ring * 0.35 * uWet);
        outgoingLight = mix(outgoingLight, refl, wxPud * (0.3 + 0.55 * fr));
        outgoingLight += uWetSky * uWet * (1.0 - wxPud) * fr * 0.08; }
      #include <opaque_fragment>
      if (wxPud > 0.02) gl_FragColor.a = 0.1 + 0.3 * clamp(wxPud * 0.85, 0.0, 1.0); // gfx-light: puddles get screen-space reflections too`
      );
    withStyle(sh, 5.0, 0.0, -0.06);
    withHaze(sh, 'vWPos');
    withRim(sh, 0.12);
  };
  function makeObjMat(windows) {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    m.onBeforeCompile = sh => {
      withWorldVaryings(sh);
      declVal(sh);
      SURF.inject(sh);
      sh.vertexShader =
        'attribute vec3 aSurf; varying vec3 vSurf;\n' +
        sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSurf = aSurf;');
      sh.fragmentShader =
        'varying vec3 vSurf;\n' +
        sh.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
      if (btx > 0.0) { vec3 sv = normalize((viewMatrix * vec4(surfN, 0.0)).xyz); normal = dot(sv, normal) < 0.0 ? -sv : sv; }`
        );
      if (windows) {
        sh.vertexShader =
          'varying float vLocY;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vLocY = position.y;');
        sh.uniforms.time = waterUniforms.time;
      }
      sh.fragmentShader =
        (windows ? 'varying float vLocY; uniform float time;\n' : '') +
        sh.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
      float btx = 0.0; vec3 surfN = vec3(0.0);
      {
        float dist = length(vWPos - cameraPosition); float fade = 1.0 - smoothstep(30.0, 160.0, dist);
        vec3 an = abs(vWNorm);
        // v22.2: building textures (see src/surfaces.js): per face (u, v, layer + 1) in metres
        vec2 bdx = dFdx(vSurf.xy), bdy = dFdy(vSurf.xy); float L = floor(vSurf.z + 0.5) - 1.0;
        if (uBT * uVal > 0.0 && L >= 0.0) {
          btx = 1.0; int li = int(L); vec4 P = uBP[li]; vec2 uv = vSurf.xy * P.x;
          vec3 t = textureGrad(tBuild, vec3(uv, L), bdx * P.x, bdy * P.x).rgb;
          diffuseColor.rgb = surfDet(diffuseColor.rgb, t, uBM[li], P);
          if (uSN > 1.5) diffuseColor.rgb = 0.5 + 0.5 * cos(6.2832 * (L / ${SURF.BN}.0 + vec3(0.0, 0.33, 0.67))); // debug: __gfx.surf.U.uSN.value = 2 paints layers
          vec3 Nw = normalize(vWNorm); bool fl = abs(Nw.y) >= 0.97;
          vec3 T = fl ? vec3(1.0, 0.0, 0.0) : normalize(vec3(Nw.z, 0.0, -Nw.x)); vec3 Bt = fl ? vec3(0.0, 0.0, -1.0) : cross(Nw, T);
          float nf = (1.0 - smoothstep(25.0, 110.0, dist)) * uSN;
          vec3 nt = textureGrad(tBuildN, vec3(uv, L), bdx * P.x, bdy * P.x).xyz * 2.0 - 1.0;
          surfN = normalize(Nw + (T * nt.x + Bt * nt.y) * nf * 1.2);
        }
        vec2 uv = an.y > 0.6 ? vWPos.xz : (an.x > an.z ? vWPos.zy : vWPos.xy);
        float g = vn(uv * 3.0) * 0.5 + vn(uv * 11.0) * 0.5;
        float course = an.y < 0.6 ? smoothstep(0.06, 0.0, abs(fract(vWPos.y * 2.2) - 0.5) - 0.44) : 0.0;
        diffuseColor.rgb *= mix(1.0, (0.9 + 0.18 * g) * (1.0 - 0.08 * course * (1.0 - btx)), fade * (1.0 - 0.6 * btx));
      }`
        );
      withStyle(sh, 8.0, 0.0, -0.06);
      withRim(sh, 0.16);
      if (windows)
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
      if (uNight > 0.01) { vec3 an2 = abs(vWNorm);
        if (an2.y < 0.2) { float u = an2.x > an2.z ? vWPos.z : vWPos.x; float yy = (vLocY - 0.7) / 2.8;
          vec2 cell = vec2(floor(u / 1.8), floor(yy)); vec2 f = vec2(fract(u / 1.8), fract(yy));
          float win = step(0.4, f.x) * step(f.x, 0.6) * step(0.3, f.y) * step(f.y, 0.6);
          float on = step(0.6, h21(cell + floor(vWPos.xz / 9.0) * 3.17));
          float lvl = step(0.7, vLocY) * step(vLocY, 11.0);
          float flick = 0.8 + 0.2 * sin(time * 2.7 + cell.x * 7.0 + cell.y * 3.0);
          totalEmissiveRadiance += vec3(1.9, 1.05, 0.4) * win * on * lvl * uNight * flick;
        } }`
        );
      withHaze(sh, 'vWPos');
    };
    if (windows) m.customProgramCacheKey = () => 'objWin';
    return m;
  }
  const objMat = makeObjMat(false),
    bldMat = makeObjMat(true);
  // v22.1: vegetation samples the atlas in src/veg_atlas.js. Each vertex carries its atlas cell (aCell: u0, v0, du, dv) and a local UV
  // that wraps inside the cell (bark tiles along trunks); geometry without UVs lands on the white corner texel and stays vertex-coloured.
  // Normals are real attributes (leaf cards get a soft outward normal so crowns shade like volumes) and are not flipped on back faces.
  const vegMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const VEG_SWAY_GLSL = `
      float ph = time * 1.4 + position.x * 0.21 + position.z * 0.17;
      float gust = (0.6 + 0.8 * sin(time * (0.35 + 0.1 * uTreeWind) + position.x * 0.013 + position.z * 0.009)) * uTreeWind;
      transformed.x += sin(ph * (0.85 + 0.15 * uTreeWind)) * 0.045 * aSway * gust + 0.02 * aSway * (uTreeWind - 1.0); transformed.z += cos(ph * 0.83) * 0.034 * aSway * gust;`;
  const VEG_MAPFRAG = `
    #ifdef USE_MAP
    {
      vec2 lu = vMapUv; vec2 gx = dFdx(lu) * vCell.zw; vec2 gy = dFdy(lu) * vCell.zw; vec2 tuv = vCell.xy + fract(lu) * vCell.zw;
      #if __VERSION__ >= 300
        vec4 sampledDiffuseColor = textureGrad(map, tuv, gx, gy);
      #else
        vec4 sampledDiffuseColor = texture2D(map, tuv);
      #endif
      diffuseColor *= sampledDiffuseColor;
    }
    #endif`;
  vegMat.onBeforeCompile = sh => {
    withWorldVaryings(sh);
    Object.assign(sh.uniforms, SEASON_U);
    sh.fragmentShader =
      'varying vec4 vCell;\n' +
      SEASON_GLSL +
      sh.fragmentShader
        .replace('#include <map_fragment>', VEG_MAPFRAG)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n      normal = normalize(vNormal);')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
      {
        float lat = 38.0 - vWPos.z / uK; vec3 c = diffuseColor.rgb;
        float leaf = clamp((c.g - max(c.r, c.b)) * 5.0, 0.0, 1.0);
        float pick = step(0.45, fract(sin(dot(floor(vWPos.xz * 0.35), vec2(12.9898, 78.233))) * 43758.5453));
        c = mix(c, c * vec3(1.65, 1.0, 0.45), leaf * uAutumn * smoothstep(30.0, 42.0, lat) * mix(0.55, 1.0, pick));
        c = mix(c, c * vec3(1.15, 1.05, 0.75), leaf * uSummer * 0.35 * smoothstep(24.0, 40.0, lat));
        c = mix(c, mix(c, vec3(0.5, 0.46, 0.4), 0.7), leaf * uWinter * smoothstep(34.0, 42.0, lat) * mix(0.6, 1.0, pick));
        c = mix(c, vec3(0.93, 0.95, 0.99), uWinter * smoothstep(34.0, 42.0, lat) * smoothstep(0.2, 0.8, vWNorm.y) * 0.9);
        c *= 1.0 - uWet * 0.18; c = mix(c, vec3(0.93, 0.95, 0.99), uSnowWx * smoothstep(0.3, 0.85, vWNorm.y) * 0.85); // gfx-skies
        diffuseColor.rgb = c;
      }`
        );
    sh.uniforms.time = waterUniforms.time;
    sh.vertexShader =
      'uniform float time; uniform float uTreeWind; attribute float aSway; attribute vec4 aCell; varying vec4 vCell;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCell = aCell;' + VEG_SWAY_GLSL);
    withStyle(sh, 6.0, 0.0, -0.06);
    withRim(sh, 0.22);
    withHaze(sh, 'vWPos');
  };
  // shadows: the same alpha-cut atlas lookup and sway, so leaf cards cast leaf-shaped shadows that move with the tree
  const vegDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  vegDepth.onBeforeCompile = sh => {
    sh.uniforms.time = waterUniforms.time;
    sh.uniforms.uTreeWind = SEASON_U.uTreeWind;
    sh.vertexShader =
      'uniform float time; uniform float uTreeWind; attribute float aSway; attribute vec4 aCell; varying vec4 vCell;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCell = aCell;' + VEG_SWAY_GLSL);
    sh.fragmentShader = 'varying vec4 vCell;\n' + sh.fragmentShader.replace('#include <map_fragment>', VEG_MAPFRAG);
  };
  // Lodestone 0.1.4: flat "impostor" trees for the far chunks (past 540 m). Once the leaf atlas is in, one side view of
  // each kind of tree (its level-1 model) is drawn into an atlas of its own (IMPB); far trees are then two crossed cards
  // with that picture (4 triangles), lit and tinted like the near trees, instead of the old 8-triangle coloured diamonds.
  const IMPB = { ready: false, rt: null, cells: {} };
  const impMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  impMat.onBeforeCompile = vegMat.onBeforeCompile;
  function bakeImpostors() {
    const types = new Set();
    for (const b of Object.values(BIOMES)) for (const t in b.trees || {}) if (TK.has(t) && t !== 'rock' && t !== 'fern') types.add(t);
    const list = [...types];
    if (!list.length) return;
    const CW = 128,
      CHH = 256,
      COLS = 16,
      rows = Math.ceil(list.length / COLS);
    const rt = new THREE.WebGLRenderTarget(COLS * CW, rows * CHH, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
    });
    const bm = new THREE.ShaderMaterial({
      uniforms: { map: { value: TK.state.tex } },
      vertexColors: true,
      side: THREE.DoubleSide,
      vertexShader: `attribute vec4 aCell; varying vec4 vCell; varying vec2 vUv; varying vec3 vC;
        void main(){ vCell = aCell; vUv = uv; vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vCell; varying vec2 vUv; varying vec3 vC;
        void main(){ vec2 tuv = vCell.xy + fract(vUv) * vCell.zw; vec4 t = textureGrad(map, tuv, dFdx(vUv) * vCell.zw, dFdy(vUv) * vCell.zw);
          if (t.a < 0.5) discard; gl_FragColor = vec4(vC * t.rgb, 1.0); }`,
    });
    const sc = new THREE.Scene(),
      cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100);
    const oldRT = renderer.getRenderTarget(),
      oldCC = renderer.getClearColor(new THREE.Color()),
      oldCA = renderer.getClearAlpha(),
      oldAC = renderer.autoClear;
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    renderer.autoClear = false;
    list.forEach((type, i) => {
      const v = TK.variants(type, 1)[0];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(v.pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(v.col, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(v.uv, 2));
      g.setAttribute('aCell', new THREE.BufferAttribute(v.cell, 4));
      let x0 = 1e9,
        x1 = -1e9,
        y0 = 1e9,
        y1 = -1e9;
      for (let j = 0; j < v.pos.length; j += 3) {
        x0 = Math.min(x0, v.pos[j]);
        x1 = Math.max(x1, v.pos[j]);
        y0 = Math.min(y0, v.pos[j + 1]);
        y1 = Math.max(y1, v.pos[j + 1]);
      }
      const ex = Math.max(Math.abs(x0), Math.abs(x1));
      cam.left = -ex;
      cam.right = ex;
      cam.bottom = y0;
      cam.top = y1;
      cam.position.set(0, 0, 50);
      cam.updateProjectionMatrix();
      const m = new THREE.Mesh(g, bm);
      sc.add(m);
      const cx = (i % COLS) * CW,
        cy = Math.floor(i / COLS) * CHH;
      rt.viewport.set(cx, cy, CW, CHH);
      rt.scissor.set(cx, cy, CW, CHH);
      rt.scissorTest = true;
      renderer.setRenderTarget(rt);
      renderer.render(sc, cam);
      sc.remove(m);
      g.dispose();
      IMPB.cells[type] = { u: cx / rt.width, v: cy / rt.height, w: CW / rt.width, h: CHH / rt.height, ex, y0, y1 };
    });
    rt.scissorTest = false;
    rt.viewport.set(0, 0, rt.width, rt.height);
    rt.scissor.set(0, 0, rt.width, rt.height);
    renderer.setRenderTarget(oldRT);
    renderer.setClearColor(oldCC, oldCA);
    renderer.autoClear = oldAC;
    bm.dispose();
    impMat.map = rt.texture;
    impMat.alphaTest = 0.5;
    impMat.alphaToCoverage = true;
    impMat.needsUpdate = true;
    IMPB.rt = rt;
    IMPB.ready = true;
  }
  TK.attach(vegMat, () => {
    vegDepth.map = vegMat.map;
    vegDepth.alphaTest = 0.5;
    vegDepth.needsUpdate = true;
    try {
      bakeImpostors();
    } catch (e) {
      console.warn('impostor trees not baked', e);
    }
    if (GFX.vegReady) GFX.vegReady();
  });
  // one geometry from the old vertex-coloured pieces (pos, col, sway) plus the new textured trees T (or null)
  function vegGeo(pos, col, sway, T) {
    const n0 = pos.length / 3,
      n1 = T ? T.n : 0,
      N = n0 + n1;
    const P = new Float32Array(N * 3),
      C = new Float32Array(N * 3),
      S = new Float32Array(N),
      UV = new Float32Array(N * 2),
      CE = new Float32Array(N * 4);
    P.set(pos);
    C.set(col);
    S.set(sway);
    let NR = null;
    if (n1) {
      // the textured trees: each placement is (variant, x, base y, z, scale, cos, sin, red tint, tint)
      NR = new Float32Array(n1 * 3);
      const L = T.list;
      let o = n0;
      for (let q = 0; q < L.length; q += 9) {
        const v = L[q],
          x = L[q + 1],
          yb = L[q + 2],
          z = L[q + 3],
          s = L[q + 4],
          c = L[q + 5],
          sn = L[q + 6],
          tr = L[q + 7],
          tint = L[q + 8];
        const vp = v.pos,
          vn = v.nrm,
          vc = v.col,
          vs = v.sw,
          vu = v.uv,
          ve = v.cell,
          n = vp.length / 3;
        for (let i = 0, j = 0; i < n; i++, j += 3, o++) {
          const lx = vp[j],
            ly = vp[j + 1],
            lz = vp[j + 2],
            o3 = o * 3,
            r3 = (o - n0) * 3;
          P[o3] = x + (lx * c + lz * sn) * s;
          P[o3 + 1] = yb + ly * s;
          P[o3 + 2] = z + (-lx * sn + lz * c) * s;
          NR[r3] = vn[j] * c + vn[j + 2] * sn;
          NR[r3 + 1] = vn[j + 1];
          NR[r3 + 2] = -vn[j] * sn + vn[j + 2] * c;
          C[o3] = vc[j] * tr;
          C[o3 + 1] = vc[j + 1] * tint;
          C[o3 + 2] = vc[j + 2] * tint;
          S[o] = vs[i] * s;
          UV[o * 2] = vu[i * 2];
          UV[o * 2 + 1] = vu[i * 2 + 1];
          CE[o * 4] = ve[i * 4];
          CE[o * 4 + 1] = ve[i * 4 + 1];
          CE[o * 4 + 2] = ve[i * 4 + 2];
          CE[o * 4 + 3] = ve[i * 4 + 3];
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    g.setAttribute('aSway', new THREE.BufferAttribute(S, 1));
    g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
    g.setAttribute('aCell', new THREE.BufferAttribute(CE, 4));
    // flat normals for the old vertex-coloured pieces (as computeVertexNormals gives them); the trees bring their own
    const NA = new Float32Array(N * 3);
    for (let a = 0; a + 8 < n0 * 3; a += 9) {
      const abx = P[a] - P[a + 3],
        aby = P[a + 1] - P[a + 4],
        abz = P[a + 2] - P[a + 5],
        cbx = P[a + 6] - P[a + 3],
        cby = P[a + 7] - P[a + 4],
        cbz = P[a + 8] - P[a + 5];
      let nx = cby * abz - cbz * aby,
        ny = cbz * abx - cbx * abz,
        nz = cbx * aby - cby * abx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      NA[a] = NA[a + 3] = NA[a + 6] = nx;
      NA[a + 1] = NA[a + 4] = NA[a + 7] = ny;
      NA[a + 2] = NA[a + 5] = NA[a + 8] = nz;
    }
    if (n1) NA.set(NR, n0 * 3);
    g.setAttribute('normal', new THREE.BufferAttribute(NA, 3));
    g.computeBoundingSphere();
    return g;
  }
  const roadMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -6,
  });
  roadMat.onBeforeCompile = sh => {
    sh.vertexShader =
      'attribute vec2 aRoad; varying vec2 vRoad; varying vec3 vWPos2;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vRoad = aRoad; vWPos2 = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    declVal(sh);
    SURF.inject(sh);
    sh.fragmentShader =
      'varying vec2 vRoad; varying vec3 vWPos2;\n' +
      GLSL_NOISE +
      sh.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
      if (gtv > 0.0) normal = normalize(normal + (viewMatrix * vec4(surfN, 0.0)).xyz);`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
      float gtv = uGT * uVal; vec3 surfN = vec3(0.0);
      {
        float u = vRoad.x; float ptype = floor(vRoad.y + 0.5); float paved = min(ptype, 1.0); vec2 wp = vWPos2.xz; vec3 c = diffuseColor.rgb;
        vec2 gdx = dFdx(wp), gdy = dFdy(wp);
        float ruts = smoothstep(0.13, 0.0, abs(abs(u) - 0.4)) * (0.7 + 0.3 * vn(wp * 0.6));
        float peb = vn(wp * 4.0), peb2 = step(0.8, vn(wp * 9.0));
        vec3 dirt = c * (1.0 - 0.2 * ruts + (peb - 0.5) * 0.14 - peb2 * 0.12);
        vec2 g = wp * 1.25; float row = mod(floor(g.y), 2.0); vec2 f = vec2(fract(g.x + row * 0.5), fract(g.y));
        float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
        vec3 cob = c * (0.74 + 0.24 * smoothstep(0.03, 0.13, edge)) * (0.9 + 0.2 * h21(floor(vec2(g.x + row * 0.5, g.y))));
        c = mix(dirt, cob, paved);
        if (gtv > 0.0) { // v22.2: dry earth for dirt roads; setts (1), flagstones (2) or fan cobbles (3) for paving
          float L = ptype < 0.5 ? 3.0 : 5.0 + ptype; int li = int(L); vec4 P = uGP[li]; vec2 uv = wp * P.x;
          vec3 t = textureGrad(tGround, vec3(uv, L), gdx * P.x, gdy * P.x).rgb;
          vec3 tc = surfDet(diffuseColor.rgb, t, uGM[li], P) * (1.0 - 0.22 * ruts * (1.0 - paved));
          float nf = (1.0 - smoothstep(30.0, 130.0, length(vWPos2 - cameraPosition))) * uSN;
          vec3 nt = textureGrad(tGroundN, vec3(uv, L), gdx * P.x, gdy * P.x).xyz * 2.0 - 1.0;
          // v22.2d: a ragged edge instead of a straight cut (noise, plus the paving's own height so whole stones stay),
          // and worn earth creeping between the stones along paved edges
          float au = abs(u), en = vn(wp * 1.3) * 0.6 + vn(wp * 5.0) * 0.4;
          if (au + (en - 0.5) * 0.4 - paved * nt.z * 0.12 > 0.97) discard;
          if (paved > 0.0) {
            vec4 PE = uGP[3]; vec2 ue = wp * PE.x;
            vec3 te = textureGrad(tGround, vec3(ue, 3.0), gdx * PE.x, gdy * PE.x).rgb;
            float he = textureGrad(tGroundN, vec3(ue, 3.0), gdx * PE.x, gdy * PE.x).z;
            float wE = smoothstep(0.55, 0.95, au + (en - 0.5) * 0.35);
            float scE = wE + 0.9 * (he - 0.5), scP = (1.0 - wE) + 0.9 * nt.z * 0.5;
            float e = smoothstep(-0.15, 0.15, scE - scP) * step(0.02, wE);
            tc = mix(tc, surfDet(diffuseColor.rgb * vec3(1.02, 0.97, 0.9), te, uGM[3], PE), e);
            nt.xy *= 1.0 - 0.6 * e;
          }
          c = mix(c, tc, gtv);
          surfN = vec3(nt.x, 0.0, -nt.y) * nf * (0.8 + 0.6 * paved);
        }
        c *= 1.0 - 0.14 * smoothstep(0.7, 1.0, abs(u));
        diffuseColor.rgb = c;
      }`
        );
    withHaze(sh, 'vWPos2');
  };
  // v13 water: sky reflections with fresnel, sun glitter, flowing rivers with bank and bridge foam, shore waves on the sea
  const WATER_U = {
    uZen: { value: new THREE.Color(0x5b8fc9) },
    uHor: { value: new THREE.Color(0xf3d9b0) },
    uSunW: { value: SUN_DIR.clone() },
    uSunC: { value: new THREE.Color(0xffe2b0) },
    uSeaTex: { value: null },
    uSeaG: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  function makeWaterMat(color, amp, kind) {
    const m = new THREE.MeshPhongMaterial({ color, specular: 0x9fc4cc, shininess: 60, flatShading: kind === 'sea', side: THREE.DoubleSide });
    m.onBeforeCompile = sh => {
      sh.uniforms.time = waterUniforms.time;
      Object.assign(sh.uniforms, WATER_U);
      sh.vertexShader =
        'uniform float time; varying vec3 vWP;' +
        (kind === 'river' ? ' attribute vec3 aRiv; varying vec3 vRiv;' : '') +
        '\n' +
        sh.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
         vec4 wp = modelMatrix * vec4(position, 1.0);
         transformed.y += (sin(wp.x*0.21 + time*1.1) * 0.5 + sin(wp.z*0.17 - time*0.9) * 0.4 + sin((wp.x+wp.z)*0.37 + time*1.7)*0.2) * ${amp.toFixed(2)};
         vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;` + (kind === 'river' ? '\n vRiv = aRiv;' : '')
        );
      sh.fragmentShader =
        'uniform float time; varying vec3 vWP; uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uSunW; uniform vec3 uSunC; uniform sampler2D uSeaTex; uniform vec4 uSeaG;' +
        (kind === 'river' ? ' varying vec3 vRiv;' : '') +
        '\n' +
        GLSL_NOISE +
        sh.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
        float atmRefl = 0.0;
        {
          vec3 Vd = normalize(cameraPosition - vWP); float dist = length(cameraPosition - vWP); vec2 q = vWP.xz;
          ${
            kind === 'river'
              ? `vec2 fl = vec2(vRiv.x * 3.0, vRiv.y * 0.22 - time * 0.55);
          float n1 = vn(fl * vec2(1.0, 1.0)) - 0.5, n2 = vn(fl * 2.7 + 9.0) - 0.5;`
              : `float n1 = vn(q * 0.23 + vec2(time * 0.07, time * 0.05)) - 0.5, n2 = vn(q * 0.61 - vec2(time * 0.11, -time * 0.06)) - 0.5;`
          }
          float rk = ${kind === 'lake' ? '0.10' : kind === 'river' ? '0.22' : '0.3'} * (1.0 - smoothstep(60.0, 600.0, dist));
          vec3 Nw = normalize(vec3((n1 + n2 * 0.5) * rk, 1.0, (n2 - n1 * 0.4) * rk));
          float fres = 0.03 + 0.97 * pow(1.0 - max(dot(Nw, Vd), 0.0), 5.0);
          vec3 Rr = reflect(-Vd, Nw); float ty = pow(clamp(Rr.y, 0.0, 1.0), 0.55); vec3 skyR = mix(uHor, uZen, ty);
          vec3 irr = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, vec3(0.04));
          float refl = ${kind === 'lake' ? '0.85' : kind === 'river' ? '0.6' : '0.7'};
          atmRefl = clamp(fres * refl + ${kind === 'lake' ? '0.18' : '0.08'}, 0.0, ${kind === 'lake' ? '0.8' : kind === 'river' ? '0.45' : '0.6'});
          outgoingLight = mix(outgoingLight, skyR * ${kind === 'lake' ? '0.95' : '0.85'}, atmRefl);
          outgoingLight += uSunC * pow(max(dot(Rr, uSunW), 0.0), ${kind === 'lake' ? '600.0' : '260.0'}) * ${kind === 'lake' ? '4.0' : '2.2'};
          ${
            kind === 'river'
              ? `float bank = smoothstep(0.62, 0.98, abs(vRiv.x));
          float fn = vn(vec2(vRiv.x * 6.0, vRiv.y * 0.6 - time * 1.4)) * 0.6 + vn(vec2(vRiv.x * 15.0, vRiv.y * 1.7 - time * 2.2)) * 0.4;
          float foam = smoothstep(0.42, 0.75, fn * (bank * 0.9 + vRiv.z * 1.2)) * (1.0 - smoothstep(80.0, 260.0, dist));
          float streak = smoothstep(0.64, 0.75, vn(vec2(vRiv.x * 9.0, vRiv.y * 0.08 - time * 0.4))) * 0.07 * (1.0 - smoothstep(30.0, 150.0, dist));
          outgoingLight = mix(outgoingLight, irr * vec3(0.86, 0.9, 0.92), clamp(foam * 0.8 + streak, 0.0, 1.0));
          atmRefl *= 1.0 - clamp(foam * 0.8 + streak, 0.0, 1.0);`
              : ''
          }
          ${
            kind === 'sea'
              ? `vec2 suv = vec2(vWP.x * uSeaG.x + uSeaG.y, -vWP.z * uSeaG.z + uSeaG.w); float sg = texture2D(uSeaTex, suv).r;
          float shore = 1.0 - smoothstep(0.5, 0.95, sg);
          outgoingLight = mix(outgoingLight, irr * vec3(0.28, 0.62, 0.6), shore * 0.45);
          float wv = sin(sg * 46.0 - time * 1.3 + vn(q * 0.04) * 8.0);
          float sfoam = smoothstep(0.82, 1.0, wv) * shore * (0.6 + 0.4 * vn(q * 0.5 + time * 0.2)) + (1.0 - smoothstep(0.42, 0.56, sg)) * (0.55 + 0.45 * vn(q * 0.8 - time * 0.3));
          outgoingLight = mix(outgoingLight, irr * vec3(0.9, 0.93, 0.95), clamp(sfoam, 0.0, 1.0) * 0.8 * (1.0 - smoothstep(150.0, 700.0, dist)));
          atmRefl *= 1.0 - clamp(sfoam, 0.0, 1.0) * 0.8;`
              : ''
          }
        }
        #include <opaque_fragment>
        gl_FragColor.a = 0.1 + 0.3 * atmRefl; // gfx-light (v22.4): tells the final pass where, and how much, to add screen-space reflections`
        );
      withHaze(sh, 'vWP');
    };
    m.customProgramCacheKey = () => 'water' + kind;
    return m;
  }
  const seaMat = makeWaterMat(0x3f8f9c, 0.35, 'sea');
  const riverMat = makeWaterMat(0x4a9aa0, 0.08, 'river');
  riverMat.shininess = 18;
  riverMat.specular = new THREE.Color(0x3a5a60);
  const lakeMat = makeWaterMat(0x3d93a8, 0.06, 'lake');
  lakeMat.shininess = 90;
  function buildSeaTex() {
    const G = W.G,
      n = G.NX * G.NY,
      d = new Uint8Array(n);
    for (let i = 0; i < n; i++) d[i] = Math.max(0, Math.min(255, W.seaG[i] * 255)) | 0;
    const t = new THREE.DataTexture(d, G.NX, G.NY, THREE.RedFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    const ll = W.toLL(0, 0);
    const LON0 = ll[0],
      LAT0 = ll[1];
    WATER_U.uSeaTex.value = t;
    WATER_U.uSeaG.value.set(
      1 / (W.K * W.COS * G.d * G.NX),
      (LON0 - G.lon0) / (G.d * G.NX) + 0.5 / G.NX,
      1 / (W.K * G.d * G.NY),
      (LAT0 - G.lat0) / (G.d * G.NY) + 0.5 / G.NY
    );
  }

  // ---------- loading ----------
  const loadBar = $('loadbar'),
    loadTxt = $('loadtxt');
  function setLoad(t, f) {
    loadTxt.textContent = t;
    loadBar.style.width = Math.round(f * 100) + '%';
  }
  const steps = W.init();
  let si = 0;
  function runStep() {
    if (si < steps.length) {
      setLoad(steps[si][0] + '…', si / (steps.length + 2));
      setTimeout(() => {
        try {
          steps[si][1]();
        } catch (e) {
          console.error(e);
          loadTxt.textContent = 'Error: ' + e.message;
          throw e;
        }
        si++;
        runStep();
      }, 30);
    } else {
      setLoad('Building the world…', steps.length / (steps.length + 2));
      setTimeout(() => {
        postInit();
      }, 30);
    }
  }
  runStep();

  // ---------- static meshes: roads, rivers, lakes, bridges ----------
  function buildRoads() {
    const P = W.P;
    for (const e of W.edges)
      for (let j0 = 0; j0 < e.n - 1; j0 += 150) {
        const pos = [],
          colA = [],
          idx = [],
          aRoad = [];
        let prevIn = false;
        for (let j = j0; j <= Math.min(e.n - 1, j0 + 150); j++) {
          const i = e.start + j;
          const i0 = Math.max(e.start, i - 1),
            i1 = Math.min(e.start + e.n - 1, i + 1);
          let tx = P.X[i1] - P.X[i0],
            tz = P.Z[i1] - P.Z[i0];
          const tl = Math.hypot(tx, tz) || 1;
          tx /= tl;
          tz /= tl;
          const nx = -tz,
            nz = tx;
          const y = P.H[i] + 0.08;
          const ll = W.toLL(P.X[i], P.Z[i]);
          const bi = W.bioIndex(ll[0], ll[1]);
          const dom = W.BIOME_KEYS[W.bio.dom[bi]];
          let c = [0.8, 0.71, 0.55];
          if (dom === 'southchina' || dom === 'northchina') c = [0.7, 0.66, 0.57];
          else if (dom === 'tibet' || dom === 'alpine') c = [0.77, 0.72, 0.62];
          else if (dom === 'sand' || dom === 'gobi') c = [0.86, 0.76, 0.6];
          else if (dom === 'steppe' || dom === 'pontic' || dom === 'caucasus') c = [0.72, 0.64, 0.5];
          const nc = W.nearestCity(P.X[i], P.Z[i]);
          if (nc.d < nc.c.R) c = [0.74, 0.7, 0.62];
          const v = (N => N * 0.04)(W.noise(P.X[i] * 0.1, P.Z[i] * 0.1));
          const paved = nc.d < nc.c.R - 1 ? 1 : 0;
          const hw = paved ? 2.3 : 1.9;
          const inCity = nc.d < nc.c.R - 3;
          for (const s of [-1, -0.5, 0.5, 1]) {
            pos.push(P.X[i] + nx * s * hw, y - (Math.abs(s) > 0.9 ? 0.02 : 0), P.Z[i] + nz * s * hw);
            const k = Math.abs(s) > 0.9 ? 0.93 : 1.0;
            colA.push(lin(c[0] * k + v), lin(c[1] * k + v), lin(c[2] * k + v));
            aRoad.push(s, paved);
          }
          if (j > j0 && !(inCity && prevIn)) {
            const b = pos.length / 3 - 8;
            for (let s = 0; s < 3; s++) {
              const a0 = b + s,
                a1 = b + s + 1,
                c0 = b + 4 + s,
                c1 = b + 5 + s;
              idx.push(a0, c0, a1, a1, c0, c1);
            }
          }
          prevIn = inCity;
        }
        if (!idx.length) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(colA, 3));
        g.setAttribute('aRoad', new THREE.Float32BufferAttribute(aRoad, 2));
        g.setIndex(idx);
        g.computeVertexNormals();
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, roadMat);
        m.receiveShadow = true;
        scene.add(m);
      }
  }
  function buildRivers() {
    const R = W.R;
    for (const r of W.rivers)
      for (let j0 = 0; j0 < r.n - 1; j0 += 120) {
        const pos = [],
          idx = [],
          riv = [];
        let prevInCity = false;
        for (let j = j0; j <= Math.min(r.n - 1, j0 + 120); j++) {
          const i = r.start + j;
          const i0 = Math.max(r.start, i - 1),
            i1 = Math.min(r.start + r.n - 1, i + 1);
          let tx = R.X[i1] - R.X[i0],
            tz = R.Z[i1] - R.Z[i0];
          const tl = Math.hypot(tx, tz) || 1;
          tx /= tl;
          tz /= tl;
          const hw = R.W[i] + 1.6;
          let bf = 0;
          for (const br of W.bridges) {
            const dd = Math.hypot(br.x - R.X[i], br.z - R.Z[i]);
            if (dd < 16) bf = Math.max(bf, 1 - dd / 16);
          }
          for (const s of [-1, -0.33, 0.33, 1]) {
            pos.push(R.X[i] - tz * hw * s, R.H[i], R.Z[i] + tx * hw * s);
            riv.push(s, j * 2.5, bf);
          }
          const ncR = W.nearestCity(R.X[i], R.Z[i]);
          const inCity = ncR.d < ncR.c.R + 4; // Caravan 0.6: no water over city streets
          if (j > j0 && !inCity && !prevInCity) {
            const b = pos.length / 3 - 8;
            for (let s = 0; s < 3; s++) {
              const a0 = b + s,
                a1 = b + s + 1,
                c0 = b + 4 + s,
                c1 = b + 5 + s;
              idx.push(a0, c0, a1, a1, c0, c1);
            }
          }
          prevInCity = inCity;
        }
        if (!idx.length) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('aRiv', new THREE.Float32BufferAttribute(riv, 3));
        g.setIndex(idx);
        g.setAttribute(
          'normal',
          new THREE.Float32BufferAttribute(
            new Float32Array(pos.length).map((_, k) => (k % 3 === 1 ? 1 : 0)),
            3
          )
        );
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, riverMat);
        m.receiveShadow = true;
        scene.add(m);
      }
  }
  function polarDisc(rx, rz, rings, segs) {
    const pos = [],
      idx = [];
    pos.push(0, 0, 0);
    for (let r = 1; r <= rings; r++)
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        pos.push((Math.cos(a) * rx * r) / rings, 0, (Math.sin(a) * rz * r) / rings);
      }
    for (let s = 0; s < segs; s++) idx.push(0, 1 + ((s + 1) % segs), 1 + s);
    for (let r = 1; r < rings; r++)
      for (let s = 0; s < segs; s++) {
        const a = 1 + (r - 1) * segs + s,
          b = 1 + (r - 1) * segs + ((s + 1) % segs),
          c = 1 + r * segs + s,
          d = 1 + r * segs + ((s + 1) % segs);
        idx.push(a, b, c, b, d, c);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  function buildLakes() {
    const G = W.G;
    const pos = [],
      idx = [];
    // one quad per 0.1-degree cell (dilated) at the lake's own level, subdivided 2x2 for waves
    for (let iy = 0; iy < G.NY - 1; iy++)
      for (let ix = 0; ix < G.NX - 1; ix++) {
        const id = W.lakeIdD[iy * G.NX + ix];
        if (!id) continue;
        const L = W.lakes[id - 1];
        const lon = G.lon0 + ix * G.d,
          lat = G.lat0 + iy * G.d;
        const base = pos.length / 3;
        for (let b = 0; b <= 2; b++)
          for (let a = 0; a <= 2; a++) {
            const w = W.toWorld(lon + (a - 1) * G.d * 0.5, lat + (b - 1) * G.d * 0.5);
            pos.push(w[0], L.level, w[1]);
          }
        for (let b = 0; b < 2; b++)
          for (let a = 0; a < 2; a++) {
            const i0 = base + b * 3 + a;
            idx.push(i0, i0 + 3, i0 + 1, i0 + 1, i0 + 3, i0 + 4);
          }
      }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, lakeMat);
    m.receiveShadow = true;
    m.frustumCulled = false;
    scene.add(m);
  }
  let sea;
  function buildSea() {
    const g = new THREE.PlaneGeometry(3200, 3200, 140, 140);
    g.rotateX(-Math.PI / 2);
    sea = new THREE.Mesh(g, seaMat);
    sea.receiveShadow = true;
    scene.add(sea);
  }
  function cultureAt(x, z) {
    const nc = W.nearestCity(x, z);
    return nc.c.culture;
  }
  function buildBridges() {
    const b = new B.Builder();
    const P = W.P;
    b.setSurf('ashlar');
    for (const br of W.bridges) {
      const cul = cultureAt(br.x, br.z);
      const ry = Math.atan2(br.tx, br.tz);
      const style = br.style || (cul === 'mongol' || cul === 'steppe' || cul === 'tibet' ? 'wood' : 'stone');
      const sc = style === 'lugou' ? 0xe6e1d6 : style === 'wood' ? 0x8a5a36 : cul === 'chinese' || cul === 'song' ? 0xb3aa9a : 0xcdb994;
      const sd = style === 'lugou' ? 0xcfc9bc : style === 'wood' ? 0x5e3d26 : cul === 'chinese' || cul === 'song' ? 0x9c958a : 0xb8a37e;
      b.push(br.x, 0, br.z, ry);
      const loc = k => {
        const dx = P.X[k] - br.x,
          dz = P.Z[k] - br.z;
        return [dx * br.tz - dz * br.tx, dx * br.tx + dz * br.tz];
      }; // [lateral(x), along(z)]
      const lat = [],
        al = [],
        hh = [];
      for (let k = br.i0; k <= br.i1; k++) {
        const [x, z] = loc(k);
        lat.push(x);
        al.push(z);
        hh.push(P.H[k]);
      }
      const n = lat.length;
      // deck & parapets, segment by segment so they follow the hump exactly
      for (let k = 0; k < n - 1; k++) {
        const x = (lat[k] + lat[k + 1]) / 2,
          z = (al[k] + al[k + 1]) / 2,
          h0 = hh[k],
          h1 = hh[k + 1];
        const len = Math.hypot(al[k + 1] - al[k], lat[k + 1] - lat[k]) + 0.12;
        const pitch = -Math.atan2(h1 - h0, len),
          yaw = Math.atan2(lat[k + 1] - lat[k], al[k + 1] - al[k]);
        const hm = (h0 + h1) / 2;
        b.box(x, hm - 0.9, z, 6.2, 0.9, len, style === 'wood' ? 0x7a5236 : sc, yaw, pitch);
        if (style === 'wood') {
          for (const sx of [-1, 1]) {
            b.box(x + sx * 2.9, hm + 0.95, z, 0.14, 0.14, len, sd, yaw, pitch);
            if (k % 2 === 0) b.box(x + sx * 2.9, hm - 0.1, z, 0.16, 1.1, 0.16, sd, yaw);
          }
        } else for (const sx of [-1, 1]) b.box(x + sx * 2.85, hm - 0.05, z, 0.5, 1.0, len, sc, yaw, pitch);
        if (style === 'lugou' && k % 2 === 0)
          for (const sx of [-1, 1]) {
            b.box(x + sx * 2.85, hm + 0.9, z, 0.55, 0.5, 0.55, sc);
            b.sphere(x + sx * 2.85, hm + 1.55, z, 0.34, 0xd9d2c2, 5, 1.1);
          }
      }
      // piers and arches across the river channel
      const span = br.hw + 6;
      const nP = Math.max(1, Math.round((2 * span) / (style === 'wood' ? 6 : 9)));
      const hAt = z => {
        for (let k = 0; k < n - 1; k++)
          if ((al[k] - z) * (al[k + 1] - z) <= 0) {
            const t = (z - al[k]) / (al[k + 1] - al[k] || 1);
            return hh[k] + (hh[k + 1] - hh[k]) * t;
          }
        return hh[n >> 1];
      };
      const latAt = z => {
        let best = 0,
          bd = 1e9;
        for (let k = 0; k < n; k++) {
          const d = Math.abs(al[k] - z);
          if (d < bd) {
            bd = d;
            best = lat[k];
          }
        }
        return best;
      };
      const base = br.waterH - 3;
      for (let k = 0; k <= nP; k++) {
        const z = -span + (k * 2 * span) / nP;
        const top = hAt(z) - 0.9;
        const x = latAt(z);
        if (style === 'wood') {
          for (const sx of [-1, 1]) b.cyl(x + sx * 2.3, base, z, 0.22, 0.26, top - base, sd, 6);
          b.box(x, top - 0.6, z, 5.4, 0.3, 0.3, sd);
        } else {
          b.box(x, base, z, 6.6, top - base, 1.8, sd);
          b.box(x, base, z, 7.4, br.waterH - base + 0.6, 2.6, sd);
        }
      }
      if (style !== 'wood')
        for (let k = 0; k < nP; k++) {
          const z0 = -span + (k * 2 * span) / nP,
            z1 = z0 + (2 * span) / nP,
            zm = (z0 + z1) / 2;
          const dTop = Math.min(hAt(z0), hAt(z1)) - 0.9;
          const r = Math.max(0.8, (z1 - z0) / 2 - 0.85);
          const x = latAt(zm);
          {
            const wx = br.x + x * br.tz + zm * br.tx,
              wz = br.z - x * br.tx + zm * br.tz;
            if (W.height(wx, wz) > dTop - r * 0.4) continue;
          }
          b.arch(x, dTop - r, zm, r, 6.3, 0x6e665a);
          for (const sx of [-1, 1]) {
            b.box(x + sx * 3.05, dTop - r * 0.45, z0 + 0.6, 0.3, r * 0.45 + 0.05, (z1 - z0) * 0.22, sd);
            b.box(x + sx * 3.05, dTop - r * 0.45, z1 - 0.6 - (z1 - z0) * 0.22, 0.3, r * 0.45 + 0.05, (z1 - z0) * 0.22, sd);
          }
          b.box(x, dTop - r - 0.02, z0 + 0.9, 6.3, 0.06 + 0, 0.01, sd);
        }
      // abutments where the bridge meets the banks
      for (const s2 of [-1, 1]) {
        const z = s2 * (span + 2.5);
        const top = hAt(z) - 0.9;
        const x = latAt(z);
        b.box(x, base, z, 7.2, top - base, 5, sd);
      }
      b.pop();
      // keep walkers on the deck
      for (const sx of [-1, 1]) {
        const pts = [];
        for (let k = 0; k < n; k++) {
          const lx = lat[k] + sx * 2.85,
            lz = al[k];
          if (Math.abs(lz) > span + 2) continue;
          pts.push([br.x + lx * br.tz + lz * br.tx, br.z - lx * br.tx + lz * br.tz]);
        }
        for (let k = 0; k < pts.length - 1; k++) addCollider({ seg: [pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]], r: 0.3 });
      }
    }
    if (b.empty) return;
    // Lodestone 0.1.4: every bridge in the world was one mesh drawn every frame (67,000 triangles, in the view, the sun's
    // shadow and all six of the fire's): now one mesh per 512 m square, so only the bridges in view (or in a shadow) draw
    for (const g of splitGeo(b.geometry(), 512)) {
      const m = new THREE.Mesh(g, objMat);
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
    }
  }
  // a non-indexed geometry cut into squares of `cell` metres (each triangle goes where its first corner is)
  function splitGeo(geo, cell) {
    const P = geo.attributes.position.array,
      names = Object.keys(geo.attributes),
      buckets = new Map();
    for (let t = 0; t < P.length / 9; t++) {
      const k = Math.floor(P[t * 9] / cell) + ',' + Math.floor(P[t * 9 + 2] / cell);
      let a = buckets.get(k);
      if (!a) buckets.set(k, (a = []));
      a.push(t);
    }
    const out = [];
    for (const tris of buckets.values()) {
      const g = new THREE.BufferGeometry();
      for (const nm of names) {
        const src = geo.attributes[nm],
          sz = src.itemSize,
          A = new Float32Array(tris.length * 3 * sz);
        let o = 0;
        for (const t of tris) {
          A.set(src.array.subarray(t * 3 * sz, (t + 1) * 3 * sz), o);
          o += 3 * sz;
        }
        g.setAttribute(nm, new THREE.BufferAttribute(A, sz));
      }
      g.computeBoundingSphere();
      out.push(g);
    }
    geo.dispose();
    return out;
  }

  // ---------- colliders ----------
  const colHash = new Map();
  const ckey = (ix, iz) => (ix + 2000) * 5000 + (iz + 2000);
  function addCollider(c) {
    let x0, x1, z0, z1;
    if (c.rect) {
      const [cx, cz, hw, hd] = c.rect;
      const r = Math.hypot(hw, hd);
      x0 = cx - r;
      x1 = cx + r;
      z0 = cz - r;
      z1 = cz + r;
    } else if (c.seg) {
      x0 = Math.min(c.seg[0], c.seg[2]) - c.r;
      x1 = Math.max(c.seg[0], c.seg[2]) + c.r;
      z0 = Math.min(c.seg[1], c.seg[3]) - c.r;
      z1 = Math.max(c.seg[1], c.seg[3]) + c.r;
    } else {
      x0 = c.x - c.r;
      x1 = c.x + c.r;
      z0 = c.z - c.r;
      z1 = c.z + c.r;
    }
    for (let ix = Math.floor(x0 / 32); ix <= Math.floor(x1 / 32); ix++)
      for (let iz = Math.floor(z0 / 32); iz <= Math.floor(z1 / 32); iz++) {
        const k = ckey(ix, iz);
        let a = colHash.get(k);
        if (!a) {
          a = [];
          colHash.set(k, a);
        }
        a.push(c);
      }
  }
  function addLocalColliders(res, ox, oz, ry, scale = 1) {
    const cs = Math.cos(ry),
      sn = Math.sin(ry);
    const tr = (x, z) => [ox + (x * cs + z * sn) * scale, oz + (-x * sn + z * cs) * scale];
    if (res.colliders)
      for (const c of res.colliders) {
        if (c.seg) {
          const a = tr(c.seg[0], c.seg[1]),
            b = tr(c.seg[2], c.seg[3]);
          addCollider({ seg: [a[0], a[1], b[0], b[1]], r: c.r * scale });
        } else {
          const p = tr(c.c[0], c.c[1]);
          addCollider({ x: p[0], z: p[1], r: c.r * scale });
        }
      }
    else if (res.r > 0) addCollider({ x: ox, z: oz, r: res.r * scale });
  }
  function resolveCollisions(p) {
    const ix = Math.floor(p.x / 32),
      iz = Math.floor(p.z / 32);
    const PR = 0.45;
    for (let it = 0; it < 2; it++)
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++) {
          const arr = colHash.get(ckey(ix + a, iz + b));
          if (!arr) continue;
          for (const c of arr) {
            if (c.rect) {
              const [rx, rz, hw, hd, ry] = c.rect;
              const cs = Math.cos(ry),
                sn = Math.sin(ry);
              const dx = p.x - rx,
                dz = p.z - rz;
              const lx = dx * cs - dz * sn,
                lz = dx * sn + dz * cs;
              const ex = hw + PR,
                ez = hd + PR;
              if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
                const px = ex - Math.abs(lx),
                  pz = ez - Math.abs(lz);
                let nx = lx,
                  nz = lz;
                if (px < pz) nx = Math.sign(lx || 1) * ex;
                else nz = Math.sign(lz || 1) * ez;
                p.x = rx + nx * cs + nz * sn;
                p.z = rz - nx * sn + nz * cs;
              }
              continue;
            }
            let cx, cz;
            if (c.seg) {
              const [x1, z1, x2, z2] = c.seg;
              const dx = x2 - x1,
                dz = z2 - z1;
              let t = ((p.x - x1) * dx + (p.z - z1) * dz) / (dx * dx + dz * dz || 1);
              t = clamp(t, 0, 1);
              cx = x1 + dx * t;
              cz = z1 + dz * t;
            } else {
              cx = c.x;
              cz = c.z;
            }
            const ex = p.x - cx,
              ez = p.z - cz;
            const d = Math.hypot(ex, ez);
            const need = c.r + PR;
            if (d < need) {
              if (d < 1e-4) {
                p.x += need;
                continue;
              }
              p.x = cx + (ex / d) * need;
              p.z = cz + (ez / d) * need;
            }
          }
        }
  }

  // ---------- road props ----------
  const propBuckets = new Map();
  const CH = 128;
  const chKey = (cx, cz) => (cx + 2000) * 5000 + (cz + 2000);
  const PROP_R = { serai: 6.5, beacon: 2.4, pavilion: 2.8, yurts: 7.5, flags: 1.2, cairn: 1.2, milestone: 0.6, ovoo: 1.2, chorten: 1.2 };
  // Caravan 0.6: small props (cairns, milestones, cairn-like markers) sit at the LOWEST ground under them, so they never float;
  // the uphill side just beds into the slope. Bigger props stand on their pads.
  function minGround(x, z, r) {
    let mn = W.meshHeight(x, z);
    for (let a = 0; a < 8; a++) {
      const an = (a / 8) * Math.PI * 2;
      mn = Math.min(mn, W.meshHeight(x + Math.cos(an) * r, z + Math.sin(an) * r));
    }
    return mn;
  }
  function propBase(it) {
    if (it.base === undefined)
      it.base =
        it.r <= 1.5 ? minGround(it.x, it.z, it.r) - 0.1 : (it.flat ? Math.min(it.flat.h, minGround(it.x, it.z, it.r)) : W.height(it.x, it.z)) - 0.25;
    return it.base;
  }
  // the Han wall prop is four rammed-earth segments along the road; each one beds into the ground on its own
  function hanwallSegs(it) {
    if (it.segs) return it.segs;
    const cs = Math.cos(it.ry),
      sn = Math.sin(it.ry);
    it.segs = [];
    for (let k = 0; k < 4; k++) {
      const lx = k * 5.2;
      const x = it.x + lx * cs,
        z = it.z - lx * sn;
      let mn = 1e9;
      for (const u of [-2.5, 0, 2.5]) for (const v of [-0.7, 0.7]) mn = Math.min(mn, W.meshHeight(x + u * cs + v * sn, z - u * sn + v * cs));
      it.segs.push({ x, z, base: mn - 0.3, lx });
    }
    return it.segs;
  }
  function planProps() {
    const P = W.P;
    const hexi = new Set(['dunhuang', 'jiuquan', 'zhangye', 'wuwei', 'hami', 'lop']);
    for (const e of W.edges) {
      const A = W.cityById[e.a],
        Bc = W.cityById[e.b];
      const isHexi = hexi.has(e.a) && hexi.has(e.b);
      for (let j = 0; j < e.n; j += 5) {
        const i = e.start + j;
        const x = P.X[i],
          z = P.Z[i];
        const dA = Math.hypot(x - A.x, z - A.z),
          dB = Math.hypot(x - Bc.x, z - Bc.z);
        if (dA < A.R + 14 || dB < Bc.R + 14) continue;
        const cul = (dA < dB ? A : Bc).culture;
        const i1 = Math.min(e.start + e.n - 1, i + 1),
          i0 = Math.max(e.start, i - 1);
        let tx = P.X[i1] - P.X[i0],
          tz = P.Z[i1] - P.Z[i0];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        const plan = [];
        if (j % 70 === 35)
          plan.push({
            t:
              cul === 'chinese' || cul === 'song'
                ? 'milestone'
                : cul === 'tibet'
                  ? 'chorten'
                  : cul === 'mongol' || cul === 'steppe'
                    ? 'ovoo'
                    : 'cairn',
            off: 3.4,
            side: ((j / 70) | 0) % 2 ? 1 : -1,
          });
        if (j % 230 === 115) {
          const big =
            {
              persian: 'serai',
              rum: 'serai',
              central: 'serai',
              arab: 'serai',
              armenian: 'serai',
              georgian: 'cairn',
              byz: 'cairn',
              tarim: 'beacon',
              chinese: 'pavilion',
              song: 'pavilion',
              tibet: 'flags',
              mongol: 'yurts',
              steppe: 'yurts',
              yemen: 'serai',
              indian: 'serai',
              sea: 'pavilion',
            }[cul] || 'cairn';
          const off = { serai: 15.5, beacon: 10, pavilion: 8.5, flags: 6, yurts: 17, cairn: 4 }[big]; // Caravan 0.6: pads clear of the road shoulder
          plan.push({
            t: big,
            off,
            side: ((j / 230) | 0) % 2 ? -1 : 1,
            r: { serai: 6.5, beacon: 2.4, pavilion: 2.8, yurts: 0, flags: 0.5, cairn: 1.2 }[big],
          });
        }
        if (isHexi && j % 30 === 0) plan.push({ t: 'hanwall', off: 17, side: 1, along: true });
        if (isHexi && j % 90 === 45) plan.push({ t: 'beacon', off: 11, side: -1, r: 2.4 });
        for (const pl of plan) {
          const px = x - tz * pl.off * pl.side,
            pz = z + tx * pl.off * pl.side;
          const q = W.pathQuery(px, pz);
          if (q.d < pl.off - 2.5) continue;
          const rq = W.riverQuery(px, pz);
          if (rq.i >= 0 && rq.d < rq.hw + 5) continue;
          const nc = W.nearestCity(px, pz);
          if (nc.d < nc.c.R + 6) continue;
          let ry = Math.atan2(-tz * pl.side * -1, tx * pl.side * -1); // face road
          ry = Math.atan2(x - px, z - pz);
          if (pl.along) ry = Math.atan2(tz, -tx) + Math.PI / 2;
          const item = { t: pl.t, x: px, z: pz, ry, seed: i, r: pl.t === 'hanwall' ? 2 : pl.r || PROP_R[pl.t] || 1.2, cols: [] };
          // Caravan 0.6: ask the shared placement map first (villages are already placed by WORLD.init)
          if (W.blockers(px, pz, item.r + 1.5, W.PRIO.prop, 2).length) continue;
          if (item.r <= 1.5 ? q.d < 2.6 + item.r * 0.5 : pl.t !== 'hanwall' && !W.groundOk(px, pz, item.r + 1.5)) continue;
          const k = chKey(Math.floor(px / CH), Math.floor(pz / CH));
          let a = propBuckets.get(k);
          if (!a) {
            a = [];
            propBuckets.set(k, a);
          }
          a.push(item);
          item.bucket = a;
          if (pl.r) {
            const c = { x: px, z: pz, r: pl.r };
            addCollider(c);
            item.cols.push(c);
          }
          if (pl.t !== 'hanwall') item.flat = W.addFlat(px, pz, item.r + 1.5, 8); // every roadside prop gets a pad (yurts and cairns had none)
          item.occ = W.reserve(px, pz, item.r, W.PRIO.prop, 'prop', item);
          if (pl.t === 'yurts') {
            const cs = Math.cos(ry),
              sn = Math.sin(ry);
            for (let k2 = 0; k2 < 3; k2++) {
              const lx = k2 * 5 - 5;
              const c = { x: px + lx * cs, z: pz - lx * sn, r: 2.0 };
              addCollider(c);
              item.cols.push(c);
            }
          }
        }
      }
    }
  }

  // ---------- terrain chunks ----------
  const chunks = new Map();
  let VIEW = Q.view;
  const ALT = { k: 0, band: '', pass: null }; // Caravan 0.2 altitude state
  const LODSEG = [64, 32, 12];
  const tmpH = new Float32Array(67 * 67);
  function chunkCities(x0, z0) {
    const pad = 160;
    return W.cities.filter(c => c.x > x0 - pad && c.x < x0 + CH + pad && c.z > z0 - pad && c.z < z0 + CH + pad);
  }
  function buildTerrain(cx, cz, lod) {
    const seg = LODSEG[lod],
      step = CH / seg,
      n = seg + 1,
      N = n + 2;
    const x0 = cx * CH,
      z0 = cz * CH;
    const cand = chunkCities(x0, z0);
    W.cityCand = cand.length ? cand : null;
    const hs = tmpH;
    const info = new Array(n * n);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const x = x0 + (i - 1) * step,
          z = z0 + (j - 1) * step;
        hs[j * N + i] = W.height(x, z);
        if (i >= 1 && j >= 1 && i <= n && j <= n) {
          const o = W.OUT;
          info[(j - 1) * n + (i - 1)] = [o.pd, o.cd, o.city, o.rd, o.rhw, o.sea, o.lake, o.lakeLevel, o.vil, o.vd];
        }
      }
    W.cityCand = null;
    const skirt = lod === 0 ? 4 : lod === 1 ? 8 : 18;
    const nv = n * n + 4 * n;
    const pos = new Float32Array(nv * 3),
      nor = new Float32Array(nv * 3),
      col = new Float32Array(nv * 3),
      gw = new Float32Array(nv * 4),
      gw2 = new Float32Array(nv * 4),
      rk = new Float32Array(nv * 4);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const v = j * n + i;
        const x = x0 + i * step,
          z = z0 + j * step;
        const h = hs[(j + 1) * N + i + 1];
        pos[v * 3] = x;
        pos[v * 3 + 1] = h;
        pos[v * 3 + 2] = z;
        let nx = hs[(j + 1) * N + i] - hs[(j + 1) * N + i + 2],
          ny = 2 * step,
          nz = hs[j * N + i + 1] - hs[(j + 2) * N + i + 1];
        const nl = Math.hypot(nx, ny, nz);
        nx /= nl;
        ny /= nl;
        nz /= nl;
        nor[v * 3] = nx;
        nor[v * 3 + 1] = ny;
        nor[v * 3 + 2] = nz;
        const c = terrainColor(x, z, h, ny, info[v]);
        const cav = (hs[(j + 1) * N + i] + hs[(j + 1) * N + i + 2] + hs[j * N + i + 1] + hs[(j + 2) * N + i + 1]) * 0.25 - h;
        const ao = 1 - clamp((cav / step) * 0.45, -0.08, 0.28);
        col[v * 3] = c[0] * ao;
        col[v * 3 + 1] = c[1] * ao;
        col[v * 3 + 2] = c[2] * ao;
        gw[v * 4] = TW[0];
        gw[v * 4 + 1] = TW[1];
        gw[v * 4 + 2] = TW[2];
        gw[v * 4 + 3] = TW[3];
        gw2[v * 4] = TW2[0];
        gw2[v * 4 + 1] = TW2[1];
        gw2[v * 4 + 2] = TW2[2];
        gw2[v * 4 + 3] = TW2[3];
        rk[v * 4] = RK[0];
        rk[v * 4 + 1] = RK[1];
        rk[v * 4 + 2] = RK[2];
        rk[v * 4 + 3] = RK[3];
      }
    // skirts
    const edgesIdx = [[], [], [], []];
    for (let k = 0; k < n; k++) {
      edgesIdx[0].push(k);
      edgesIdx[1].push((n - 1) * n + k);
      edgesIdx[2].push(k * n);
      edgesIdx[3].push(k * n + n - 1);
    }
    let sv = n * n;
    const idx = [];
    for (let j = 0; j < seg; j++)
      for (let i = 0; i < seg; i++) {
        const a = j * n + i,
          b = a + 1,
          c = a + n,
          d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    edgesIdx.forEach((list, ei) => {
      const base = sv;
      for (const v of list) {
        pos[sv * 3] = pos[v * 3];
        pos[sv * 3 + 1] = pos[v * 3 + 1] - skirt;
        pos[sv * 3 + 2] = pos[v * 3 + 2];
        nor.copyWithin(sv * 3, v * 3, v * 3 + 3);
        col.copyWithin(sv * 3, v * 3, v * 3 + 3);
        gw.copyWithin(sv * 4, v * 4, v * 4 + 4);
        gw2.copyWithin(sv * 4, v * 4, v * 4 + 4);
        rk.copyWithin(sv * 4, v * 4, v * 4 + 4);
        sv++;
      }
      for (let k = 0; k < n - 1; k++) {
        const a = list[k],
          b = list[k + 1],
          c = base + k,
          d = base + k + 1;
        idx.push(a, b, c, b, d, c, a, c, b, b, c, d);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aGW', new THREE.BufferAttribute(gw, 4));
    g.setAttribute('aGW2', new THREE.BufferAttribute(gw2, 4));
    g.setAttribute('aRK', new THREE.BufferAttribute(rk, 4));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, terrainMat);
    m.receiveShadow = true;
    m.castShadow = lod === 0;
    return m;
  }
  // ---- farmland & orchards: one plot system shared by terrain colour and vegetation ----
  const PI = { fm: 0, orch: false, kind: '', col: null, ang: 0 };
  function regionAngle(x, z) {
    return W.noise3(x * 0.0007, z * 0.0007) * 1.4;
  }
  function orchardKind(lon, lat, ph) {
    if (lon < 44 && lat < 41.6 && lat > 33) return 'olive';
    if (lat < 34.5 && lon < 62) return 'date';
    if (lon < 103) return ph < 0.5 ? 'vine' : 'fruit';
    if (lat < 28.5) return 'tea';
    if (lat < 33) return 'mulberry';
    return 'fruit';
  }
  function plotInfo(x, z, ny, pd, sea, lake, city, cd, vil, vd) {
    PI.fm = 0;
    PI.orch = false;
    if (city && cd < city.R + 4) return PI; // no fields or orchards inside the walls (fix found in the square demo)
    let fm = 0;
    if (city && cd > city.R + 4 && cd < city.R + 120 && city.culture !== 'mongol' && city.culture !== 'tibet')
      fm = smooth(city.R + 120, city.R + 50, cd) * smooth(city.R + 4, city.R + 12, cd);
    if (vil && vil.type !== 'nomad' && vd > vil.r - 1 && vd < vil.r + 65) fm = Math.max(fm, smooth(vil.r + 65, vil.r + 24, vd));
    fm = Math.max(fm, smooth(0.3, 0.72, W.settleAt(x, z)) * 0.95);
    if (fm <= 0 || ny < 0.9 || pd < 4.5 || sea > 0.05 || lake > 0.05) return PI;
    if (W.noise(x * 0.0055 + 11, z * 0.0055) < -0.5) return PI;
    fm *= smooth(4.5, 8, pd) * smooth(0.9, 0.95, ny);
    const ang = regionAngle(x, z);
    const ca = Math.cos(ang),
      sa = Math.sin(ang);
    const u = x * ca + z * sa,
      v = -x * sa + z * ca;
    const pu = Math.floor(u / 17),
      pv = Math.floor(v / 25);
    const ph = ((((pu * 73856093) ^ (pv * 19349663)) >>> 0) % 10007) / 10007;
    const ll = W.toLL(x, z);
    const lon = ll[0],
      lat = ll[1];
    PI.fm = fm;
    PI.ang = ang;
    PI.u = u;
    PI.v = v;
    PI.orch = ph < 0.17;
    PI.kind = PI.orch ? orchardKind(lon, lat, (ph * 7) % 1) : '';
    const rice = lon > 103 && lat < 33.2;
    const FC = rice
      ? [
          [0.36, 0.62, 0.28],
          [0.5, 0.72, 0.34],
          [0.52, 0.68, 0.62],
          [0.42, 0.66, 0.3],
          [0.6, 0.74, 0.66],
        ]
      : lat > 45
        ? [
            [0.7, 0.72, 0.4],
            [0.6, 0.68, 0.34],
          ]
        : lon > 103
          ? [
              [0.76, 0.7, 0.38],
              [0.58, 0.66, 0.32],
              [0.66, 0.58, 0.36],
              [0.82, 0.74, 0.42],
            ]
          : [
              [0.8, 0.68, 0.34],
              [0.56, 0.66, 0.3],
              [0.62, 0.5, 0.33],
              [0.86, 0.76, 0.42],
              [0.5, 0.62, 0.3],
            ];
    let c = FC[Math.floor(ph * 97) % FC.length];
    if (PI.orch)
      c =
        PI.kind === 'olive' ? [0.72, 0.66, 0.44] : PI.kind === 'date' ? [0.78, 0.7, 0.5] : PI.kind === 'tea' ? [0.4, 0.56, 0.3] : [0.56, 0.62, 0.36];
    const furrow = Math.sin(u * (rice ? 1.2 : 2.6)) > 0.35 ? 0.93 : 1;
    const fu = u / 17 - pu,
      fv = v / 25 - pv;
    const border = fu < 0.035 || fu > 0.965 || fv < 0.025 || fv > 0.975 ? (rice ? 1.12 : 0.86) : 1;
    PI.col = [c[0] * furrow * border, c[1] * furrow * border, c[2] * furrow * border];
    return PI;
  }
  const TC = [0, 0, 0];
  // Caravan 0.6 Foundations: which stone a region's mountains are made of (weights grey, red, ochre, pale; layers rock,
  // rockRed, rockOchre, rockPale). Four samples a quarter-degree apart soften the biome grid's borders.
  const RK = [1, 0, 0, 0],
    ROCK_COL = [
      [0.6, 0.58, 0.55],
      [0.66, 0.37, 0.25],
      [0.67, 0.53, 0.37],
      [0.74, 0.7, 0.62],
    ];
  const ROCK_OF = { flaming: 1, hejaz: 1, nafud: 1, sand: 2, thar: 2, loess: 2, gobi: 2, nile: 2, mesopotamia: 2, iran: 2, levant: 3, anatolia: 3 };
  function rockKinds(x, z, ll) {
    RK[0] = RK[1] = RK[2] = RK[3] = 0;
    for (const [a, b] of [
      [-0.13, -0.09],
      [0.13, 0.09],
      [-0.09, 0.13],
      [0.09, -0.13],
    ]) {
      const bi = W.bioIndex(ll[0] + a, ll[1] + b);
      RK[ROCK_OF[W.BIOME_KEYS[W.bio.dom[bi]]] || 0] += 0.25;
    }
    return RK;
  }
  function terrainColor(x, z, h, ny, inf) {
    const [pd, cd, city, rd, rhw, sea, lake, lakeLevel, vil, vd] = inf;
    const ll = W.toLL(x, z);
    const bi = W.bioIndex(ll[0], ll[1]);
    const bio = W.bio;
    const n = W.noise(x * 0.018, z * 0.018) * 0.5 + 0.5,
      n2 = W.noise3(x * 0.09, z * 0.09);
    const t = clamp(n * 1.3 - 0.15, 0, 1);
    let r = lerp(bio.gr[bi], bio.ar[bi], t) + n2 * 0.035,
      g = lerp(bio.gg[bi], bio.ag[bi], t) + n2 * 0.035,
      b = lerp(bio.gb[bi], bio.ab[bi], t) + n2 * 0.025;
    const dom = W.BIOME_KEYS[bio.dom[bi]];
    // regions 7 and 8 (art/region7-terrain): the Crusader coast card's ground palette, by height, rain and the real data
    const q7 = W.r7At(ll[0], ll[1]);
    const m7 = q7.m;
    let wet7 = 0;
    if (m7 > 0) {
      const e = q7.e;
      // rain falls on the seaward slopes; the Beqaa and everything east of the Anti-Lebanon lie in its shadow; the south dries out
      wet7 = (1 - smooth(35.75, 36.55, ll[0] - (ll[1] - 33.6) * 0.28)) * smooth(31.0, 31.9, ll[1]);
      const hi = smooth(1500, 2300, e);
      const pn = W.noise(x * 0.011 + 40, z * 0.011) * 0.5 + 0.5; // patches
      // wet: spring grass and fields on the plain, dark maquis and red terra rossa on the hills
      let wr = lerp(0.5, 0.36, smooth(80, 500, e)),
        wg = lerp(0.58, 0.42, smooth(80, 500, e)),
        wb = lerp(0.28, 0.22, smooth(80, 500, e));
      const terra = smooth(0.55, 0.8, pn) * smooth(60, 300, e) * 0.7;
      wr = lerp(wr, 0.6, terra);
      wg = lerp(wg, 0.36, terra);
      wb = lerp(wb, 0.24, terra);
      // dry: summer straw and ochre steppe, paler desert to the east and south
      const des = smooth(36.9, 38.2, ll[0]) + smooth(31.6, 30.9, ll[1]);
      let dr = lerp(0.76, 0.84, Math.min(1, des)),
        dg = lerp(0.66, 0.74, Math.min(1, des)),
        db = lerp(0.42, 0.55, Math.min(1, des));
      dr += (pn - 0.5) * 0.08;
      dg += (pn - 0.5) * 0.06;
      // high: pale limestone, thin grey-green cushions
      const k = m7;
      let r7 = lerp(dr, wr, wet7),
        g7 = lerp(dg, wg, wet7),
        b7 = lerp(db, wb, wet7);
      r7 = lerp(r7, 0.74, hi * 0.8);
      g7 = lerp(g7, 0.71, hi * 0.8);
      b7 = lerp(b7, 0.62, hi * 0.8);
      r = lerp(r, r7 + n2 * 0.03, k);
      g = lerp(g, g7 + n2 * 0.03, k);
      b = lerp(b, b7 + n2 * 0.025, k);
    }
    W.wet7 = wet7;
    // slope -> rock
    const rock = smooth(0.88, 0.66, ny);
    rockKinds(x, z, ll);
    if (rock > 0) {
      // Caravan 0.6: rock colour by the region's stone (rockKinds): grey granite, red sandstone, ochre, pale limestone
      let rc = [0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const c0 = ROCK_COL[k];
        rc[0] += c0[0] * RK[k];
        rc[1] += c0[1] * RK[k];
        rc[2] += c0[2] * RK[k];
      }
      if (dom === 'southchina' || dom === 'pontic') rc = [0.45, 0.48, 0.4];
      if (m7 > 0) {
        // pale limestone cliffs; black basalt in the Hauran and the Golan
        const bas = smooth(0.25, 0.05, Math.hypot((ll[0] - 36.35) * 1.4, ll[1] - 32.85) - 0.45);
        const lr = lerp(0.8, 0.3, bas),
          lg = lerp(0.74, 0.3, bas),
          lb = lerp(0.63, 0.31, bas);
        rc = [lerp(rc[0], lr, m7), lerp(rc[1], lg, m7), lerp(rc[2], lb, m7)];
      }
      r = lerp(r, rc[0], rock * 0.85);
      g = lerp(g, rc[1], rock * 0.85);
      b = lerp(b, rc[2], rock * 0.85);
    }
    // altitude tint
    const alt = smooth(30 * W.VR, 140 * W.VR, h) * 0.12;
    r = lerp(r, 0.62, alt);
    g = lerp(g, 0.6, alt);
    b = lerp(b, 0.58, alt);
    // snow
    const sl = bio.snow[bi] + W.noise(x * 0.03, z * 0.03) * 9;
    if (h > sl - 10) {
      const s = smooth(sl - 4, sl + 6, h) * smooth(0.45, 0.7, ny);
      r = lerp(r, 0.95, s);
      g = lerp(g, 0.96, s);
      b = lerp(b, 0.99, s);
    }
    // water edges
    if (sea > 0.02 || lake > 0.02) {
      const lvl = lake > sea ? lakeLevel : 0;
      const bt = smooth(lvl + 2.6, lvl + 0.6, h) * smooth(0.6, 0.85, ny);
      r = lerp(r, 0.87, bt);
      g = lerp(g, 0.8, bt);
      b = lerp(b, 0.62, bt);
      if (h < lvl - 0.5) {
        r = 0.5;
        g = 0.58;
        b = 0.5;
      }
    }
    // rivers: lush banks
    if (rd < rhw + 16) {
      const gt = smooth(rhw + 16, rhw + 2, rd) * 0.55;
      r = lerp(r, 0.44, gt);
      g = lerp(g, 0.6, gt);
      b = lerp(b, 0.31, gt);
      if (rd < rhw + 1) {
        r = 0.5;
        g = 0.52;
        b = 0.42;
      }
    }
    // farmland, rice paddies, orchards and vineyards
    {
      const pl = plotInfo(x, z, ny, pd, sea, lake, city, cd, vil, vd);
      if (pl.fm > 0) {
        r = lerp(r, pl.col[0], pl.fm * 0.85);
        g = lerp(g, pl.col[1], pl.fm * 0.85);
        b = lerp(b, pl.col[2], pl.fm * 0.85);
      }
    }
    if (vil && vd < vil.r + 2) {
      const t2 = smooth(vil.r + 2, vil.r - 3, vd) * 0.6;
      const cg = CULTURE_GROUND[vil.culture] || [0.75, 0.68, 0.55];
      r = lerp(r, cg[0], t2);
      g = lerp(g, cg[1], t2);
      b = lerp(b, cg[2], t2);
    }
    // road dust
    if (pd < 5.5) {
      const dt = smooth(5.5, 1.8, pd) * 0.7;
      r = lerp(r, 0.8, dt);
      g = lerp(g, 0.71, dt);
      b = lerp(b, 0.55, dt);
    }
    // city ground
    if (city && cd < city.R + 2) {
      const ct = smooth(city.R + 2, city.R - 5, cd) * 0.82;
      const cg = CULTURE_GROUND[city.culture] || [0.78, 0.7, 0.58];
      r = lerp(r, cg[0] + n2 * 0.03, ct);
      g = lerp(g, cg[1] + n2 * 0.03, ct);
      b = lerp(b, cg[2] + n2 * 0.03, ct);
    }
    TC[0] = lin(clamp(r, 0, 1));
    TC[1] = lin(clamp(g, 0, 1));
    TC[2] = lin(clamp(b, 0, 1));
    groundWeights(x, z, r, g, b, dom, bio.dens[bi], pd, city && cd < city.R + 2, rd < rhw + 16, h, ny, ll);
    return TC;
  }
  // v22.2: which ground textures blend here (meadow, patchy grass, sand, forest floor; dry earth takes the rest).
  // Read from the final colour, so farmland, road dust, city ground, banks and every region fall out of the tuned palette.
  const TW = [0, 0, 0, 0],
    TW2 = [0, 0, 0, 0];
  // v22.2b: regional ground (cracked mud, scree, dry steppe grass, loess) by biome, sampled at five points so borders fade
  const REG_GROUND = [
    { mesopotamia: 1, iran: 0.7, sand: 0.6, gobi: 0.8, oasis: 0.25 }, // cracked mud
    { alpine: 1, tibet: 1, iran: 0.5, anatolia: 0.45, caucasus: 0.5, gobi: 0.4 }, // scree
    { steppe: 1, tibet: 0.6, anatolia: 0.35, gobi: 0.3 }, // dry steppe grass
    { loess: 1, northchina: 0.35 }, // loess
  ];
  const RA = [0, 0, 0, 0],
    RO = [
      [0, 0],
      [0.22, 0.12],
      [-0.22, -0.12],
      [0.12, -0.2],
      [-0.12, 0.2],
    ];
  function regAff(ll) {
    RA[0] = RA[1] = RA[2] = RA[3] = 0;
    for (const o of RO) {
      const d = W.BIOME_KEYS[W.bio.dom[W.bioIndex(ll[0] + o[0], ll[1] + o[1])]];
      for (let k = 0; k < 4; k++) RA[k] += (REG_GROUND[k][d] || 0) * 0.2;
    }
    return RA;
  }
  function groundWeights(x, z, r, g, b, dom, dens, pd, inCity, bank, h, ny, ll) {
    const lum = r * 0.3 + g * 0.55 + b * 0.15,
      gr = g - r;
    let meadow = smooth(0.0, 0.09, gr) * smooth(0.02, 0.1, g - b);
    let patchy = (1 - meadow) * smooth(-0.12, -0.01, gr) * smooth(0.12, 0.24, g - b);
    const rest = Math.max(0, 1 - meadow - patchy);
    let sand = rest * smooth(0.6, 0.74, lum) * smooth(0.26, 0.4, r - b) * smooth(-0.04, 0.06, r - g - 0.08);
    sand = Math.max(sand, rest * smooth(0.7, 0.8, lum));
    let forest = 0;
    const fd = FOREST_DOM[dom];
    if (fd && !inCity && pd > 6) forest = meadow * fd * smooth(0.45, 0.8, dens) * smooth(-0.25, 0.2, W.noise(x * 0.012 + 3, z * 0.012 - 7));
    if (bank) {
      forest *= 0.3;
    }
    meadow -= forest;
    TW2[0] = TW2[1] = TW2[2] = TW2[3] = 0;
    if (!inCity && pd > 6 && Math.min(r, g, b) < 0.84) {
      const ra = regAff(ll);
      let earth = Math.max(0, 1 - meadow - patchy - sand - forest);
      if (ra[2] > 0) {
        const k = ra[2] * 0.85;
        const st = (meadow + patchy) * k + earth * ra[2] * 0.5;
        meadow *= 1 - k;
        patchy *= 1 - k;
        earth *= 1 - ra[2] * 0.5;
        TW2[2] = st;
      }
      if (ra[3] > 0) {
        const k = ra[3] * 0.8;
        const lo = (earth + sand * 0.6 + patchy * 0.4) * k;
        earth *= 1 - k;
        sand *= 1 - 0.6 * k;
        patchy *= 1 - 0.4 * k;
        TW2[3] = lo;
      }
      if (ra[1] > 0) {
        const k = ra[1] * Math.max(smooth(25 * W.VR, 70 * W.VR, h), smooth(0.97, 0.86, ny)) * 0.9;
        TW2[1] = earth * k;
        earth *= 1 - k;
      }
      if (ra[0] > 0 && !bank) {
        const k = ra[0] * smooth(0.96, 0.99, ny) * smooth(-0.1, 0.25, W.noise(x * 0.02 - 11, z * 0.02 + 5)) * 0.9;
        TW2[0] = earth * k + sand * k * 0.3;
        sand *= 1 - k * 0.3;
      }
    }
    TW[0] = meadow;
    TW[1] = patchy;
    TW[2] = sand;
    TW[3] = forest;
  }
  // vegetation
  const TREE_SET = ['conifer', 'pine', 'broad', 'olive', 'willow', 'poplar', 'cypress', 'palm', 'bamboo', 'shrub', 'saxaul', 'tuft', 'rock'];
  // far-distance tree impostors: one low double-pyramid per tree, coloured like its canopy
  const IMP = {};
  function impShape(type) {
    if (IMP[type] !== undefined) return IMP[type];
    if (TK.state.ready && TK.has(type)) {
      // v22.1: size and colour come from the new tree, so the far billboard matches the near one
      const v = TK.variants(type, 1)[0];
      const tall = v.h / Math.max(0.5, v.r) > 2.2;
      const rr = tall ? v.r * 0.95 : v.r * 0.8;
      return (IMP[type] = { h: v.h, r: Math.min(rr, v.h * 0.6), base: tall ? 0.1 : 0.3, mid: tall ? 0.36 : 0.6, c: v.c.slice() });
    }
    const tg = B.treeGeoLow(type) || B.treeGeo(type);
    if (!tg) return (IMP[type] = null);
    const P = tg.pos,
      C = tg.col;
    let ymax = 0,
      rmax = 0,
      cr = 0,
      cg = 0,
      cb = 0,
      cn = 0;
    for (let v = 0; v < P.length; v += 3) {
      ymax = Math.max(ymax, P[v + 1]);
      rmax = Math.max(rmax, Math.hypot(P[v], P[v + 2]));
    }
    for (let v = 0; v < P.length; v += 3)
      if (P[v + 1] > ymax * 0.4) {
        cr += C[v];
        cg += C[v + 1];
        cb += C[v + 2];
        cn++;
      }
    if (!cn || ymax < 0.6) return (IMP[type] = null);
    const tall = ymax / Math.max(0.5, rmax) > 2.2;
    const res = { h: ymax, r: Math.min(rmax, ymax * 0.6), base: tall ? 0.12 : 0.32, mid: tall ? 0.38 : 0.6, c: [cr / cn, cg / cn, cb / cn] };
    if (TK.has(type) && !TK.state.ready) return res;
    return (IMP[type] = res);
  }
  function buildImpostors(cx, cz, rng) {
    if (!Q.imp) return null;
    const x0 = cx * CH,
      z0 = cz * CH;
    const pos = [],
      col = [],
      sway = [];
    const B2 = { pos: [], col: [], uv: [], cell: [], nrm: [] };
    const tries = Math.round(150 * Q.imp);
    for (let k = 0; k < tries; k++) {
      const x = x0 + rng() * CH,
        z = z0 + rng() * CH;
      const ll = W.toLL(x, z);
      if (R7.covers(ll[0], ll[1]) > 0.5) continue;
      const bi = W.bioIndex(ll[0], ll[1]);
      const dens = W.bio.dens[bi];
      if (rng() > dens * 0.85) continue;
      const dom = W.BIOME_KEYS[W.bio.dom[bi]];
      const weights = BIOMES[dom].trees;
      let tot = 0;
      for (const t in weights) tot += weights[t];
      if (tot <= 0) continue;
      let type,
        pr = rng() * tot;
      for (const t in weights) {
        pr -= weights[t];
        if (pr <= 0) {
          type = t;
          break;
        }
      }
      if (!type || type === 'rock' || type === 'tuft') continue;
      const bc = IMPB.ready ? IMPB.cells[type] : null;
      const sh = bc ? null : impShape(type);
      if (!bc && !sh) continue;
      const h = W.height(x, z);
      const o = W.OUT;
      if (o.pd < 5 || (o.city && o.cd < o.city.R + 3) || o.sea > 0.3 || o.lake > 0.3 || h < 0.6 || o.rd < o.rhw + 2 || h > W.bio.snow[bi] - 6)
        continue;
      if (bc) {
        // two crossed cards with the tree's picture (same random draws as a diamond, so the woods stand where they did)
        const s = 0.8 + rng() * 0.5,
          a0 = rng() * 1.57,
          t = 0.86 + rng() * 0.24;
        const ex = bc.ex * s,
          yb = h - 0.15 + bc.y0 * s,
          yt = h - 0.15 + bc.y1 * s;
        for (let q = 0; q < 2; q++) {
          const a = a0 + (q * Math.PI) / 2,
            dx = Math.cos(a),
            dz = Math.sin(a);
          // corners: left-bottom, right-bottom, right-top, left-top
          const X = [x - dx * ex, x + dx * ex, x + dx * ex, x - dx * ex],
            Y = [yb, yb, yt, yt],
            Z = [z - dz * ex, z + dz * ex, z + dz * ex, z - dz * ex],
            U = [0.002, 0.998, 0.998, 0.002],
            V = [0.002, 0.002, 0.998, 0.998];
          for (const k of [0, 1, 2, 0, 2, 3]) {
            B2.pos.push(X[k], Y[k], Z[k]);
            B2.col.push(t, t, t);
            B2.uv.push(U[k], V[k]);
            B2.cell.push(bc.u, bc.v, bc.w, bc.h);
            // lit like a canopy: up at the top, out to the side at the edges
            const side = k === 1 || k === 2 ? 1 : -1,
              up = Y[k] === yt ? 0.85 : 0.35;
            const nx = dx * side * 0.6,
              nz = dz * side * 0.6,
              nl = Math.hypot(nx, up, nz);
            B2.nrm.push(nx / nl, up / nl, nz / nl);
          }
        }
        continue;
      }
      const s = 0.8 + rng() * 0.5,
        H = sh.h * s,
        R = sh.r * s * 1.1,
        y0 = h + H * sh.base,
        ym = h + H * sh.mid,
        y1 = h + H;
      const a0 = rng() * 1.57;
      const t = 0.86 + rng() * 0.24;
      const ring = [];
      for (let q = 0; q < 4; q++) {
        const a = a0 + (q * Math.PI) / 2;
        ring.push([x + Math.cos(a) * R, ym, z + Math.sin(a) * R]);
      }
      const top = [x, y1, z],
        bot = [x, y0, z];
      const cT = [sh.c[0] * t * 1.08, sh.c[1] * t * 1.08, sh.c[2] * t * 1.08],
        cM = [sh.c[0] * t, sh.c[1] * t, sh.c[2] * t],
        cB = [sh.c[0] * t * 0.62, sh.c[1] * t * 0.62, sh.c[2] * t * 0.62];
      for (let q = 0; q < 4; q++) {
        const A = ring[q],
          Bq = ring[(q + 1) % 4];
        pos.push(...top, ...Bq, ...A);
        col.push(...cT, ...cM, ...cM);
        pos.push(...bot, ...A, ...Bq);
        col.push(...cB, ...cM, ...cM);
        for (let i = 0; i < 6; i++) sway.push(0);
      }
    }
    let m = null,
      bb = null;
    if (pos.length) {
      m = new THREE.Mesh(vegGeo(pos, col, sway, null), vegMat);
      m.receiveShadow = false;
    }
    if (B2.pos.length) {
      const n = B2.pos.length / 3,
        g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(B2.pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(B2.col, 3));
      g.setAttribute('aSway', new THREE.BufferAttribute(new Float32Array(n), 1));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(B2.uv, 2));
      g.setAttribute('aCell', new THREE.Float32BufferAttribute(B2.cell, 4));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(B2.nrm, 3));
      g.computeBoundingSphere();
      bb = new THREE.Mesh(g, impMat);
      bb.receiveShadow = false;
    }
    return [m, bb];
  }
  // thickly wooded biomes: more tries per chunk and a higher chance that a try becomes a tree (1 = full forest)
  const FOREST_DOM = { pontic: 1, caucasus: 1, hyrcanian: 1, southchina: 1, tropical: 1, alpine: 0.7, thrace: 0.5 };
  function buildVeg(cx, cz, lod) {
    const x0 = cx * CH,
      z0 = cz * CH;
    const rng = W.rng(cx * 7919 + cz * 104729 + 13);
    const cand = chunkCities(x0, z0);
    W.cityCand = cand.length ? cand : null;
    const pos = [],
      col = [],
      sway = [];
    if (lod === 2) {
      const im = buildImpostors(cx, cz, rng);
      W.cityCand = null;
      return im ? [im[0], null, im[1]] : [null, null, null];
    }
    // v22.1 textured trees (trunks, branches, alpha-cut leaf cards) go in their own arrays and join the chunk mesh at the end
    const T = { list: [], n: 0 };
    const TT = T;
    // Lodestone 0.1.4: on LOD 0 the low growth (undergrowth, grass tufts, flowers, pebbles) goes in its own mesh that
    // casts no shadow; only the trees (and orchards) throw shadows. Farther chunks keep one mesh (no shadows there anyway).
    const lowSplit = lod === 0;
    const LT = lowSplit ? { list: [], n: 0 } : T;
    const lpos = lowSplit ? [] : pos,
      lcol = lowSplit ? [] : col,
      lsway = lowSplit ? [] : sway;
    function placeTK(type, x, h, z, s, ry, tint, tr, vi, T = TT) {
      if (!TK.state.ready) return false;
      const vs = TK.variants(type, lod === 0 ? 0 : 1);
      if (!vs) return false;
      const v = vs[vi === undefined ? (rng() * vs.length) | 0 : vi % vs.length];
      // Lodestone 0.1.4: only the placement is recorded here; vegGeo writes the vertices straight into the typed arrays
      // (same numbers as before, without growing six JS arrays vertex by vertex: forest chunks build much faster)
      T.list.push(v, x, h - 0.15, z, s, Math.cos(ry), Math.sin(ry), tr, tint);
      T.n += v.pos.length / 3;
      return true;
    }
    // forests are denser: where the biome is thickly wooded the chunk gets more tries
    const forestK = (() => {
      const ll = W.toLL(x0 + CH / 2, z0 + CH / 2);
      const bi = W.bioIndex(ll[0], ll[1]);
      const f = FOREST_DOM[W.BIOME_KEYS[W.bio.dom[bi]]];
      return f && W.bio.dens[bi] >= 0.45 ? 1 + (lod === 0 ? 0.3 : 0.12) * f : 1;
    })();
    const tries = Math.round((lod === 0 ? 540 : 290) * Q.veg * forestK);
    for (let k = 0; k < tries; k++) {
      const x = x0 + rng() * CH,
        z = z0 + rng() * CH;
      const ll = W.toLL(x, z);
      const m7 = R7.covers(ll[0], ll[1]); // region 7 test: the kit's plants grow here instead
      if (m7 > 0 && rng() < m7 * 1.1) continue;
      const bi = W.bioIndex(ll[0], ll[1]);
      let dens = W.bio.dens[bi];
      const dom = W.BIOME_KEYS[W.bio.dom[bi]];
      if (FOREST_DOM[dom] && dens > 0.45) dens = Math.min(1, dens * (1 + 0.35 * FOREST_DOM[dom]));
      const rq = W.riverQuery(x, z);
      const nearRiver = rq.i >= 0 && rq.d < rq.hw + 20;
      if (nearRiver) dens = Math.max(dens, 0.5);
      const nc0 = W.nearestCity(x, z);
      if (nc0.d < nc0.c.R + 30 && nc0.d > nc0.c.R + 3 && ['sand', 'gobi', 'iran', 'mesopotamia', 'tibet', 'steppe', 'loess'].includes(dom))
        dens = Math.max(dens, 0.55);
      if (rng() > dens) continue;
      const h = W.height(x, z);
      const o = W.OUT;
      {
        const pl = plotInfo(x, z, 0.97, o.pd, o.sea, o.lake, o.city, o.cd, o.vil, o.vd);
        if (pl.fm > 0.15 && rng() < pl.fm * 0.9) continue;
      }
      if (o.pd < 4.5 || (o.city && o.cd < o.city.R + 2.5) || (o.vil && o.vd < o.vil.r + 2) || o.flat || o.sea > 0.3 || o.lake > 0.3 || h < 0.6)
        continue;
      if (o.rd < o.rhw + 1.8) continue;
      const sl = W.bio.snow[bi];
      if (h > sl - 6) continue;
      {
        const tl = sl - 95 * W.VR;
        if (h > tl && rng() < smooth(tl, sl - 6, h)) continue;
      } // Caravan 0.2: trees thin out to a treeline below the snow
      const h2 = W.height(x + 2, z);
      if (Math.abs(h2 - h) > 1.6) {
        if (rng() < 0.7) continue;
      }
      // choose type
      let type;
      const weights =
        (nearRiver || nc0.d < nc0.c.R + 30) && ['sand', 'gobi', 'iran', 'mesopotamia', 'loess', 'steppe', 'oasis', 'tibet'].includes(dom)
          ? ll[0] > 103
            ? { willow: 0.5, poplar: 0.3, sophora: 0.2 }
            : ll[0] > 76 && ll[0] <= 103
              ? { poplar: 0.45, tograk: 0.35, tamarisk: 0.2 }
              : ll[1] < 34 && ll[0] < 62
                ? { date: 0.7, tamarisk: 0.3 }
                : dom === 'tibet'
                  ? { poplar: 0.5, shrub: 0.5 }
                  : { poplar: 0.45, plane: 0.25, mulberry: 0.3 }
          : BIOMES[dom].trees;
      let tot = 0;
      for (const t in weights) tot += weights[t];
      if (tot <= 0) continue;
      let pr = rng() * tot;
      for (const t in weights) {
        pr -= weights[t];
        if (pr <= 0) {
          type = t;
          break;
        }
      }
      if (!type) continue;
      const s = type === 'rock' ? 0.5 + rng() * 2.2 : 0.75 + rng() * 0.6;
      const ry = rng() * Math.PI * 2;
      const tint = 0.86 + rng() * 0.26,
        tr = tint * (0.96 + rng() * 0.08);
      // rocks wear moss only in damp country; dry country gets bare rock (variant 0)
      const damp = type === 'rock' ? (FOREST_DOM[dom] || W.bio.gg[bi] > W.bio.gr[bi] + 0.02 ? (rng() * 3) | 0 : 0) : undefined;
      if (!placeTK(type, x, h, z, s, ry, tint, tr, damp)) {
        const tg = lod === 0 ? B.treeGeo(type) : B.treeGeoLow(type);
        if (!tg) continue;
        const cs = Math.cos(ry) * s,
          sn = Math.sin(ry) * s;
        const P = tg.pos,
          Cc = tg.col;
        const yb = h - 0.15;
        const sw = type === 'rock' ? 0 : 1;
        for (let v = 0; v < P.length; v += 3) {
          const lx = P[v],
            ly = P[v + 1],
            lz = P[v + 2];
          pos.push(x + lx * cs + lz * sn, yb + ly * s, z - lx * sn + lz * cs);
          col.push(Cc[v] * tr, Cc[v + 1] * tint, Cc[v + 2] * tint);
          sway.push(ly * s * sw);
        }
      }
      // undergrowth: ferns, bushes and saplings around trees in wooded country
      if (type !== 'rock' && dens > 0.3 && rng() < 0.5 * Q.veg * (dens >= 0.75 ? 1.4 : 1)) {
        const lushDom = ['pontic', 'caucasus', 'hyrcanian', 'southchina', 'tropical', 'thrace', 'alpine', 'oasis'].includes(dom);
        for (let q = 0, qn = 1 + ((rng() * (lushDom ? 3 : 2)) | 0); q < qn; q++) {
          const a = rng() * 6.28,
            rr = 1.4 + rng() * 3.0;
          const ux = x + Math.cos(a) * rr,
            uz = z + Math.sin(a) * rr;
          const uh = W.height(ux, uz);
          const uo = W.OUT;
          if (uo.pd < 4 || uo.rd < uo.rhw + 1.5) continue;
          const ut = 0.85 + rng() * 0.25,
            ur = rng() * 6.28;
          const useFern = lushDom && rng() < 0.65;
          if (lod !== 0 && useFern) continue;
          if (placeTK(useFern ? 'fern' : 'shrub', ux, uh + 0.1, uz, useFern ? 0.8 + rng() * 0.7 : 0.5 + rng() * 0.45, ur, ut, ut, undefined, LT))
            continue;
          const ug = lod === 0 ? B.treeGeo('shrub') : B.treeGeoLow('shrub');
          if (!ug) continue;
          const us = 0.5 + rng() * 0.45,
            uc = Math.cos(ur) * us,
            un = Math.sin(ur) * us;
          const UP = ug.pos,
            UC = ug.col;
          for (let v = 0; v < UP.length; v += 3) {
            const lx = UP[v],
              ly = UP[v + 1],
              lz = UP[v + 2];
            lpos.push(ux + lx * uc + lz * un, uh - 0.1 + ly * us, uz - lx * un + lz * uc);
            lcol.push(UC[v] * ut, UC[v + 1] * ut, UC[v + 2] * ut);
            lsway.push(ly * us);
          }
        }
      }
    }
    // orchards, olive groves, vineyards and tea gardens in neat rows
    {
      const ang = regionAngle(x0 + CH / 2, z0 + CH / 2);
      const ca = Math.cos(ang),
        sa = Math.sin(ang);
      const sp = lod === 0 ? 5.5 : 7;
      const cx0 = x0 + CH / 2,
        cz0 = z0 + CH / 2;
      const ext = CH * 0.75;
      const u0 = cx0 * ca + cz0 * sa,
        v0 = -cx0 * sa + cz0 * ca;
      for (let uu = Math.floor((u0 - ext) / sp) * sp; uu < u0 + ext; uu += sp)
        for (let vv = Math.floor((v0 - ext) / sp) * sp; vv < v0 + ext; vv += sp) {
          const x = uu * ca - vv * sa,
            z = uu * sa + vv * ca;
          if (x < x0 || x >= x0 + CH || z < z0 || z >= z0 + CH) continue;
          const h = W.height(x, z);
          const o = W.OUT;
          const h2 = W.height(x + 1.5, z);
          const ny = 1.5 / Math.hypot(1.5, h2 - h);
          const pl = plotInfo(x, z, ny, o.pd, o.sea, o.lake, o.city, o.cd, o.vil, o.vd);
          if (!pl.orch || pl.fm < 0.45 || o.rd < o.rhw + 2) continue;
          const fu = pl.u / 17 - Math.floor(pl.u / 17),
            fv = pl.v / 25 - Math.floor(pl.v / 25);
          if (fu < 0.08 || fu > 0.92 || fv < 0.06 || fv > 0.94) continue;
          const type = pl.kind;
          const s = (type === 'vine' || type === 'tea' ? 0.9 : 0.7) + rng() * 0.2;
          const ry = type === 'vine' ? -ang : rng() * 6.28;
          const tint = 0.9 + rng() * 0.15;
          if (placeTK(type, x, h + 0.05, z, s, ry, tint, tint)) continue;
          const tg = lod === 0 ? B.treeGeo(type) : B.treeGeoLow(type);
          if (!tg) continue;
          const cs = Math.cos(ry) * s,
            sn = Math.sin(ry) * s;
          const P = tg.pos,
            Cc = tg.col;
          for (let v = 0; v < P.length; v += 3) {
            const lx = P[v],
              ly = P[v + 1],
              lz = P[v + 2];
            pos.push(x + lx * cs + lz * sn, h - 0.1 + ly * s, z - lx * sn + lz * cs);
            col.push(Cc[v] * tint, Cc[v + 1] * tint, Cc[v + 2] * tint);
            sway.push(ly * s * 0.6);
          }
        }
    }
    // ground clutter: grass tufts, flowers, pebbles (only close to the player)
    if (lod === 0) {
      for (let k = 0, kn = Math.round(900 * Q.clutter); k < kn; k++) {
        const x = x0 + rng() * CH,
          z = z0 + rng() * CH;
        const ll = W.toLL(x, z);
        const bi = W.bioIndex(ll[0], ll[1]);
        const dom = W.BIOME_KEYS[W.bio.dom[bi]];
        const gr = W.bio.gr[bi],
          gg = W.bio.gg[bi];
        const lush = gg > gr + 0.02;
        if (dom === 'sand' && rng() < 0.75) continue;
        const h = W.height(x, z);
        const o = W.OUT;
        if (
          o.pd < 2.6 ||
          (o.city && o.cd < o.city.R - 1) ||
          (o.vil && o.vd < o.vil.r) ||
          o.flat ||
          o.sea > 0.2 ||
          o.lake > 0.2 ||
          o.rd < o.rhw + 1 ||
          h > W.bio.snow[bi] - 8
        )
          continue;
        const nearRiver = o.rd < o.rhw + 14;
        let type;
        const rr = rng();
        if (dom === 'steppe') type = rr < 0.3 ? 'feather' : rr < 0.36 ? 'tulip' : rr < 0.4 ? 'pebbles' : 'grass';
        else if (lush || nearRiver)
          type = rr < 0.09 ? ['flowerR', 'flowerY', 'flowerW', 'flowerB'][(rng() * 4) | 0] : rr < 0.15 ? 'pebbles' : 'grass';
        else type = rr < 0.45 ? 'pebbles' : 'dry';
        if (dom === 'tibet' && rr < 0.5) type = 'grass';
        const tg = B.treeGeo(type);
        const s = 0.8 + rng() * 0.8;
        const ry = rng() * 6.28;
        const cs = Math.cos(ry) * s,
          sn = Math.sin(ry) * s;
        const base = type === 'grass' || type === 'dry' ? [lin(gr * 0.8), lin(gg * 0.85), lin(W.bio.gb[bi] * 0.7)] : null;
        const P = tg.pos,
          Cc = tg.col;
        for (let v = 0; v < P.length; v += 3) {
          const lx = P[v],
            ly = P[v + 1],
            lz = P[v + 2];
          lpos.push(x + lx * cs + lz * sn, h - 0.04 + ly * s, z - lx * sn + lz * cs);
          if (base && type === 'grass') {
            const t = ly > 0.1 ? 1.35 : 0.8;
            lcol.push(base[0] * t, base[1] * t, base[2] * t);
          } else lcol.push(Cc[v], Cc[v + 1], Cc[v + 2]);
          lsway.push(type === 'pebbles' ? 0 : ly * 3);
        }
      }
    }
    // props
    const props = propBuckets.get(chKey(cx, cz));
    let pm = null;
    if (props) {
      const b = new B.Builder();
      b.setSurf('rubble');
      for (const it of props) {
        b.rng = W.rng(it.seed);
        if (it.t === 'hanwall') {
          for (const sg of hanwallSegs(it)) b.box(sg.x, sg.base, sg.z, 5, 1.8 + b.rng() * 2.5, 1.4, 0xc4a271, it.ry);
          continue;
        }
        const h = propBase(it);
        b.push(it.x, h, it.z, it.ry);
        B.PROP[it.t](b, b.rng);
        b.pop();
      }
      if (!b.empty) {
        pm = new THREE.Mesh(b.geometry(), objMat);
        pm.castShadow = lod === 0; // Lodestone 0.1.4: beyond LOD 0 they're outside the sun's shadow box anyway
        pm.receiveShadow = true;
      }
    }
    W.cityCand = null;
    let vm = null;
    if (pos.length || T.n) {
      vm = new THREE.Mesh(vegGeo(pos, col, sway, T.n ? T : null), vegMat);
      vm.castShadow = lod === 0;
      vm.receiveShadow = true;
      vm.customDepthMaterial = vegDepth;
    }
    let lm = null;
    if (lowSplit && (lpos.length || LT.n)) {
      lm = new THREE.Mesh(vegGeo(lpos, lcol, lsway, LT.n ? LT : null), vegMat);
      lm.castShadow = false;
      lm.receiveShadow = true;
    }
    return [vm, pm, lm];
  }
  // far chunks (flat impostor trees, coarse ground) from 540 m (0.1.4 tried 420: the coarser ground showed on hills)
  const LOD2_AT = 540;
  function desiredLod(d) {
    return d < 140 ? 0 : d < LOD2_AT ? 1 : 2;
  }
  function chunkDist(cx, cz, px, pz) {
    const dx = clamp(px, cx * CH, cx * CH + CH) - px,
      dz = clamp(pz, cz * CH, cz * CH + CH) - pz;
    return Math.hypot(dx, dz);
  }
  // Lodestone 0.1.4: far chunks (LOD 2, past 540 m) aren't drawn one by one: their ground and their far trees are joined
  // into blocks of 4 x 4 chunks (512 m), two draws per block instead of two per chunk (the pass drew ~600 far chunks)
  const FB = 4;
  const fblocks = new Map();
  function mergeGeos(geos) {
    const g0 = geos[0];
    const names = Object.keys(g0.attributes);
    const out = new THREE.BufferGeometry();
    let nv = 0;
    for (const g of geos) nv += g.attributes.position.count;
    for (const nm of names) {
      const sz = g0.attributes[nm].itemSize;
      const A = new Float32Array(nv * sz);
      let o = 0;
      for (const g of geos) {
        A.set(g.attributes[nm].array, o);
        o += g.attributes[nm].count * sz;
      }
      out.setAttribute(nm, new THREE.BufferAttribute(A, sz));
    }
    if (g0.index) {
      let ni = 0;
      for (const g of geos) ni += g.index.count;
      const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let o = 0,
        base = 0;
      for (const g of geos) {
        const src = g.index.array;
        for (let i = 0; i < src.length; i++) I[o + i] = src[i] + base;
        o += src.length;
        base += g.attributes.position.count;
      }
      out.setIndex(new THREE.BufferAttribute(I, 1));
    }
    out.computeBoundingSphere();
    return out;
  }
  function fbFlush() {
    for (const [k, b] of fblocks) {
      if (!b.dirty) continue;
      b.dirty = false;
      for (const m of [b.terrain, b.imp, b.bill])
        if (m) {
          scene.remove(m);
          m.geometry.dispose();
        }
      b.terrain = b.imp = b.bill = null;
      if (!b.chunks.size) {
        fblocks.delete(k);
        continue;
      }
      const tg = [],
        ig = [],
        bg = [];
      for (const c of b.chunks) {
        if (c.terrain) tg.push(c.terrain.geometry);
        if (c.veg) ig.push(c.veg.geometry);
        if (c.low) bg.push(c.low.geometry);
      }
      if (bg.length) {
        b.bill = new THREE.Mesh(mergeGeos(bg), impMat);
        b.bill.receiveShadow = false;
        scene.add(b.bill);
      }
      if (tg.length) {
        b.terrain = new THREE.Mesh(mergeGeos(tg), terrainMat);
        b.terrain.receiveShadow = true;
        b.terrain.castShadow = false;
        scene.add(b.terrain);
      }
      if (ig.length) {
        b.imp = new THREE.Mesh(mergeGeos(ig), vegMat);
        b.imp.receiveShadow = false;
        scene.add(b.imp);
      }
    }
  }
  function buildChunk(cx, cz, lod) {
    const key = chKey(cx, cz);
    let c = chunks.get(key);
    const terrain = buildTerrain(cx, cz, lod);
    let veg = null,
      props = null,
      low = null;
    if (lod <= 1 || Q.imp) [veg, props, low] = buildVeg(cx, cz, lod);
    if (c) disposeChunk(c);
    PROF.n('chunk');
    c = { cx, cz, lod, terrain, veg, props, low, block: null };
    if (lod === 2) {
      const bk = chKey(Math.floor(cx / FB), Math.floor(cz / FB));
      let b = fblocks.get(bk);
      if (!b) fblocks.set(bk, (b = { chunks: new Set(), dirty: true, terrain: null, imp: null, bill: null }));
      b.chunks.add(c);
      b.dirty = true;
      c.block = b;
      chunks.set(key, c);
      return;
    }
    scene.add(terrain);
    if (veg) scene.add(veg);
    if (props) scene.add(props);
    if (low) scene.add(low);
    chunks.set(key, c);
  }
  function disposeChunk(c) {
    if (c.block) {
      c.block.chunks.delete(c);
      c.block.dirty = true;
      c.block = null;
    }
    for (const m of [c.terrain, c.veg, c.props, c.low])
      if (m) {
        scene.remove(m);
        m.geometry.dispose();
      }
  }
  function updateChunks(px, pz, budgetMs, force) {
    const t0 = performance.now();
    const pcx = Math.floor(px / CH),
      pcz = Math.floor(pz / CH);
    const R = Math.ceil(VIEW / CH);
    const need = [];
    for (let a = -R; a <= R; a++)
      for (let b = -R; b <= R; b++) {
        const cx = pcx + a,
          cz = pcz + b;
        const d = chunkDist(cx, cz, px, pz);
        if (d > VIEW) continue;
        const lod = desiredLod(d);
        const c = chunks.get(chKey(cx, cz));
        if (!c) need.push([d, cx, cz, lod]);
        else if (c.lod !== lod) {
          if (lod < c.lod || Math.abs(d - [140, LOD2_AT][Math.min(lod, c.lod)]) > 30) need.push([d + (lod < c.lod ? 0 : 400), cx, cz, lod]);
        }
      }
    need.sort((a, b) => a[0] - b[0]);
    for (const [d, cx, cz, lod] of need) {
      if (!force && performance.now() - t0 > budgetMs) break;
      if (force && d > force) break;
      buildChunk(cx, cz, lod);
    }
    for (const [k, c] of chunks) {
      if (chunkDist(c.cx, c.cz, px, pz) > VIEW + 200) {
        disposeChunk(c);
        chunks.delete(k);
      }
    }
    fbFlush();
    return need.length;
  }

  // ---------- sites (cities & landmarks) ----------
  const sites = []; // {x,z, build(), group, built, r}
  const poiList = []; // for proximity toasts: {x,z,r,name,blurb,shown}
  function edgeSamplesFrom(city, e) {
    const P = W.P;
    const fromA = e.a === city.id;
    const arr = [];
    for (let j = 0; j < e.n; j++) {
      const i = e.start + (fromA ? j : e.n - 1 - j);
      arr.push(i);
    }
    return arr;
  }
  function bearing(a, b) {
    const ang = (Math.atan2(b.lat - a.lat, (b.lon - a.lon) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180)) * 180) / Math.PI;
    const dirs = ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'];
    return dirs[((Math.round(ang / 45) % 8) + 8) % 8];
  }
  function planCity(city, ci) {
    const P = W.P;
    city.gates = [];
    for (const ei of city.edges) {
      const e = W.edges[ei];
      const s = edgeSamplesFrom(city, e);
      const other = W.cityById[e.a === city.id ? e.b : e.a];
      let gi = s.find(i => Math.hypot(P.X[i] - city.x, P.Z[i] - city.z) > city.R - 1.5) ?? s[s.length - 1];
      let si = s.find(i => Math.hypot(P.X[i] - city.x, P.Z[i] - city.z) > city.R + 4) ?? s[s.length - 1];
      const exitI = s.find(i => Math.hypot(P.X[i] - city.x, P.Z[i] - city.z) > city.R + 8) ?? s[s.length - 1];
      city.gates.push({
        edge: ei,
        other: other.id,
        ang: Math.atan2(P.Z[gi] - city.z, P.X[gi] - city.x),
        gx: P.X[gi],
        gz: P.Z[gi],
        sign: si,
        exitI,
        km: e.km,
        dir: bearing(city, other),
        group: e.group,
      });
    }
    // road corridor points inside city
    city.corr = [];
    city.corrLines = [];
    for (const ei of city.edges) {
      const e = W.edges[ei];
      const line = [];
      for (const i of edgeSamplesFrom(city, e)) {
        const d = Math.hypot(P.X[i] - city.x, P.Z[i] - city.z);
        if (d > city.R + 6) break;
        city.corr.push([P.X[i] - city.x, P.Z[i] - city.z]);
        line.push([P.X[i] - city.x, P.Z[i] - city.z]);
      }
      if (line.length > 1) city.corrLines.push(line);
    }
    // also other roads passing through
    for (const e of W.edges) {
      if (e.a === city.id || e.b === city.id) continue;
      let line = [];
      for (let j = 0; j < e.n; j++) {
        const i = e.start + j;
        const dx = P.X[i] - city.x,
          dz = P.Z[i] - city.z;
        if (dx * dx + dz * dz < (city.R + 6) ** 2) {
          city.corr.push([dx, dz]);
          line.push([dx, dz]);
        } else if (line.length) {
          if (line.length > 1) city.corrLines.push(line);
          line = [];
        }
      }
      if (line.length > 1) city.corrLines.push(line);
    }
    sites.push({ x: city.x, z: city.z, kind: 'city', city, built: false, group: null });
  }

  // ================= CITY GENERATOR (v3): streets, walls, houses along streets =================
  function OccGrid(R) {
    const n = Math.ceil(2 * R + 24);
    const o = -(R + 12);
    const cells = new Uint8Array(n * n);
    const idx = (x, z) => {
      const i = Math.floor(x - o),
        j = Math.floor(z - o);
      return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i;
    };
    return {
      n,
      o,
      cells,
      get: (x, z) => {
        const k = idx(x, z);
        return k < 0 ? 255 : cells[k];
      },
      rect(cx, cz, w, d, ry, val, test) {
        // test mode returns true if all free
        const c = Math.cos(ry),
          s = Math.sin(ry);
        const ex = (Math.abs(c) * w) / 2 + (Math.abs(s) * d) / 2,
          ez = (Math.abs(s) * w) / 2 + (Math.abs(c) * d) / 2;
        for (let z = Math.floor(cz - ez); z <= cz + ez; z++)
          for (let x = Math.floor(cx - ex); x <= cx + ex; x++) {
            const px = x + 0.5 - cx,
              pz = z + 0.5 - cz;
            const lx = px * c - pz * s,
              lz = px * s + pz * c;
            if (Math.abs(lx) > w / 2 || Math.abs(lz) > d / 2) continue;
            const k = idx(x + 0.5, z + 0.5);
            if (test) {
              if (k < 0 || cells[k]) return false;
            } else if (k >= 0 && cells[k] < val) cells[k] = val;
          }
        return true;
      },
      circle(cx, cz, r, val, test) {
        for (let z = Math.floor(cz - r); z <= cz + r; z++)
          for (let x = Math.floor(cx - r); x <= cx + r; x++) {
            if ((x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2 > r * r) continue;
            const k = idx(x + 0.5, z + 0.5);
            if (test) {
              if (k < 0 || cells[k]) return false;
            } else if (k >= 0 && cells[k] < val) cells[k] = val;
          }
        return true;
      },
      polyline(pts, hw, val) {
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, az] = pts[i],
            [bx, bz] = pts[i + 1];
          const L = Math.hypot(bx - ax, bz - az);
          const n2 = Math.ceil(L / 0.7);
          for (let k = 0; k <= n2; k++) {
            const t = k / n2;
            this.circle(ax + (bx - ax) * t, az + (bz - az) * t, hw, val);
          }
        }
      },
    };
  }
  // v22.2 paving: 0 packed earth, 1 setts, 2 flagstones, 3 fan cobbles
  function paveType(cul, kind) {
    const big = kind === 'main' || kind === 'avenue' || kind === 'plaza';
    if (cul === 'byz' || cul === 'rum') return kind === 'plaza' ? 3 : big ? 2 : kind === 'lane' || kind === 'alley' ? 1 : 1;
    if (cul === 'armenian' || cul === 'georgian') return kind === 'plaza' ? 3 : big ? 1 : kind === 'street' ? 1 : 0;
    if (cul === 'arab' || cul === 'yemen') return big ? 2 : kind === 'street' ? 2 : 0;
    if (cul === 'persian' || cul === 'central' || cul === 'tarim' || cul === 'indian') return big ? 2 : 0;
    if (cul === 'chinese' || cul === 'song') return big ? 2 : kind === 'street' ? 1 : 0;
    return 0; // tibet, mongol, steppe, sea: packed earth
  }
  function streetRibbon(streets, cg, cul) {
    const pos = [],
      ar = [],
      cc = [],
      idx = [];
    const pave = k => paveType(cul, k);
    const col = [lin(cg[0] * 0.95), lin(cg[1] * 0.93), lin(cg[2] * 0.9)];
    for (const st of streets) {
      const P = st.pts;
      if (P.length < 2) continue;
      for (let i = 0; i < P.length; i++) {
        const a = P[Math.max(0, i - 1)],
          b2 = P[Math.min(P.length - 1, i + 1)];
        let tx = b2[0] - a[0],
          tz = b2[1] - a[1];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        const k2 = st.kind === 'lane' || st.kind === 'alley' ? 0.93 : 1;
        const yy = st.kind === 'main' || st.kind === 'avenue' ? 0.11 : 0.1;
        for (const s of [-1, 1]) {
          pos.push(P[i][0] - tz * st.hw * s, yy, P[i][1] + tx * st.hw * s);
          ar.push(s, pave(st.kind));
          cc.push(col[0] * k2, col[1] * k2, col[2] * k2);
        }
        if (i > 0) {
          const k = pos.length / 3 - 4;
          idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
        }
      }
    }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aRoad', new THREE.Float32BufferAttribute(ar, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, roadMat);
    m.receiveShadow = true;
    return m;
  }
  function buildCitySite(site) {
    const gen = cityGen(site);
    let r;
    do {
      r = gen.next();
    } while (!r.done);
    return r.value;
  }
  // ================= CITY GENERATOR v4: planned layouts by region =================
  //  grid    – Chinese/Song/Shangdu: square walls, cardinal gates, axial avenues, ward grid, hutong alleys, siheyuan compounds facing south, canals in the south
  //  islamic – Persia, Central Asia, Arab lands, Seljuk Anatolia, Tarim: irregular walls, bazaar spines gate→centre, maidan + Friday mosque, cul-de-sac quarters of courtyard houses
  //  byz     – Byzantine, Armenian, Georgian: Mese with colonnades to a forum, Roman-style street grid, terraced row houses, churches
  //  tibet   – unwalled, Barkhor circuit around the main temple
  //  camp    – Golden Horde / Chagatai towns: open grid of wide streets with yurt compounds and brick houses
  function polyPIP(x, z, P) {
    let ins = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [xi, zi] = P[i],
        [xj, zj] = P[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
    }
    return ins;
  }
  function polyEdgeDist(x, z, P) {
    let m = 1e9;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [ax, az] = P[j],
        [bx, bz] = P[i];
      const dx = bx - ax,
        dz = bz - az;
      let t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
      t = clamp(t, 0, 1);
      m = Math.min(m, Math.hypot(ax + dx * t - x, az + dz * t - z));
    }
    return m;
  }
  function* cityGen(site) {
    const city = site.city;
    const rng = W.rng(W.cities.indexOf(city) * 31 + 7);
    const group = new THREE.Group();
    group.position.set(city.x, city.h, city.z);
    const b = new B.Builder();
    b.rng = rng;
    const bd = new B.Builder();
    bd.rng = rng;
    const firstBuild = !city.collidersDone;
    const cul = city.culture;
    const scul = SURF.look(city);
    b.setSurf(SURF.CITYWALL[scul] || 'stoneWarm');
    bd.setSurf(SURF.WALL[scul] || 'plaster');
    const R = city.R;
    const tier = city.tier;
    const CH = cul === 'indian' ? 'haveli' : cul === 'yemen' ? 'towerHouse' : 'courtyardHouse';
    const style = W.isSquare(city)
      ? 'grid'
      : cul === 'byz' || cul === 'armenian' || cul === 'georgian'
        ? 'byz'
        : cul === 'tibet'
          ? 'tibet'
          : cul === 'mongol'
            ? 'camp'
            : 'islamic';
    const ws =
      style === 'grid'
        ? B.wallStyle(cul === 'mongol' ? 'chinese' : cul, city.id)
        : style === 'tibet' || style === 'camp'
          ? null
          : B.wallStyle(cul, city.id);
    const half = R * 0.7,
      rad = R - 2.5;
    // wall outline
    let poly = null;
    if (style === 'grid')
      poly = [
        [-half, -half],
        [half, -half],
        [half, half],
        [-half, half],
      ];
    else if (ws) {
      const n = 12 + tier * 3;
      const ph = rng() * 6;
      poly = [];
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const rr = rad * (0.93 + 0.07 * Math.sin(a * 3 + ph) + 0.03 * Math.sin(a * 7 + ph * 2));
        poly.push([Math.cos(a) * rr, Math.sin(a) * rr]);
      }
    }
    const inside = (x, z, m) => (poly ? polyPIP(x, z, poly) && polyEdgeDist(x, z, poly) > m : Math.hypot(x, z) < R - 3 - m);
    const occ = OccGrid(R);
    const streets = [];
    const addStreet = (pts, hw, kind, cut = true) => {
      if (!cut) {
        streets.push({ pts, hw, kind });
        occ.polyline(pts, hw, 1);
        return;
      }
      let cur = [];
      const P = W.resample(pts, 1.2);
      const flush = () => {
        if (cur.length >= 3) {
          streets.push({ pts: cur, hw, kind });
          occ.polyline(cur, kind === 'lane' ? hw * 0.75 : hw, 1);
        }
        cur = [];
      };
      for (const p of P) {
        if (inside(p[0], p[1], hw + 0.8) && occ.get(p[0], p[1]) !== 2) cur.push(p);
        else flush();
      }
      flush();
    };
    const mainLines = city.corrLines;
    const theta = mainLines.length
      ? Math.atan2(mainLines[0][Math.min(mainLines[0].length - 1, 8)][1], mainLines[0][Math.min(mainLines[0].length - 1, 8)][0])
      : 0;
    // v22.3: the town square (src/square_kit.js), every city and town
    const KIT = window.SQUARE_KIT && window.SQUARE_KIT.has(city) ? window.SQUARE_KIT : null;
    const KL = KIT ? KIT.layout(city) : null; // which way the square faces: away from the roads, inside the walls
    // towns: planned now, before the landmarks. Cities: planned after the landmarks, so the rest of the city stays as it was
    const early = !!(KIT && KL.town);
    const kitLines = () =>
      mainLines
        .map(pts => ({ pts: pts.filter(p => Math.hypot(p[0], p[1]) < R + 6), hw: style === 'grid' ? 3.6 : 3.0 }))
        .concat(
          style === 'grid'
            ? [
                {
                  pts: [
                    [0, -half - 4],
                    [0, half + 4],
                  ],
                  hw: 3.6,
                },
                {
                  pts: [
                    [-half - 4, 0],
                    [half + 4, 0],
                  ],
                  hw: 3.6,
                },
              ]
            : []
        );
    let kTh = early ? KIT.plan(KL, theta, kitLines(), inside, style === 'grid') : theta;
    const kitUV = (x, z) => [x * Math.cos(kTh) + z * Math.sin(kTh), -x * Math.sin(kTh) + z * Math.cos(kTh)];
    const kitXZ = (u, v) => [u * Math.cos(kTh) - v * Math.sin(kTh), u * Math.sin(kTh) + v * Math.cos(kTh)];
    const kitSplit = pts => (early ? KIT.split(pts, KL, kitUV) : [pts]);
    // 1. caravan roads become the main streets
    for (const l of mainLines)
      for (const sg of kitSplit(l.filter(p => Math.hypot(p[0], p[1]) < R + 6))) addStreet(sg, style === 'grid' ? 3.6 : 3.0, 'main', false);
    // 2. primary civic spaces
    const paved = []; // {x,z,w,d,ry}
    const plaza = (x, z, w, d, ry) => {
      paved.push({ x, z, w, d, ry });
      occ.rect(x, z, w, d, ry, 1);
    };
    const snap1 = KIT && !early ? occ.cells.slice() : null;
    if (early) {
      if (style === 'grid')
        for (const [ax, az, bx, bz] of [
          [0, -half - 4, 0, half + 4],
          [-half - 4, 0, half + 4, 0],
        ])
          for (const sg of kitSplit([
            [ax, az],
            [bx, bz],
          ]))
            addStreet(sg, 3.6, 'avenue', false);
      plaza(0, 0, KL.SQ.u1 - KL.SQ.u0, KL.SQ.v1 - KL.SQ.v0, -kTh);
      for (const Q of KL.PAVE) plaza(...kitXZ(Q.cu, Q.cv), Q.w, Q.d, -kTh + Q.r);
      for (const Q of KL.RESERVE) occ.rect(...kitXZ(Q.cu, Q.cv), Q.w, Q.d, -kTh + Q.r, 2);
    } else if (style === 'grid') {
      for (const [ax, az, bx, bz] of [
        [0, -half - 4, 0, half + 4],
        [-half - 4, 0, half + 4, 0],
      ])
        addStreet(
          [
            [ax, az],
            [bx, bz],
          ],
          3.6,
          'avenue',
          false
        );
      plaza(0, 0, 16, 16, 0);
    } else if (style === 'islamic') {
      const s = tier >= 3 ? [30, 20] : tier >= 2 ? [20, 14] : [12, 10];
      plaza(0, 0, s[0], s[1], -theta);
    } else if (style === 'byz') {
      const s = tier >= 3 ? 26 : 16;
      plaza(0, 0, s, s, -theta);
    } else plaza(0, 0, 14, 14, 0);
    if (early)
      KIT.build({
        city,
        group,
        theta: kTh,
        L: KL,
        scul,
        wallSurf: SURF.WALL[scul],
        firstBuild,
        addCollider,
        B,
        objMat,
        bldMat,
        rng: W.rng(1272 + W.cities.indexOf(city)),
      });
    else occ.circle(0, 0, 8, 1);
    const snap2 = snap1 ? occ.cells.slice() : null;
    yield;
    // 3. landmarks
    const gateAngs = city.gates.map(g => g.ang);
    const angGap = a => {
      let m = 9;
      for (const g of gateAngs) {
        const d = Math.abs(((a - g + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        m = Math.min(m, d);
      }
      return m;
    };
    const extras = [];
    let mainLm = null;
    const lmsAll = LANDMARKS.filter(l => l.city === city.id);
    for (const lm of lmsAll) {
      const p = lm.p || {};
      if (lm.type === 'harbor') {
        extras.push(lm);
        continue;
      }
      const scratch = new B.Builder();
      const res = B.LM[lm.type](scratch, p, W.rng(5), cul);
      let fp = res.r || 0;
      if (res.colliders)
        for (const c of res.colliders)
          fp = Math.max(
            fp,
            c.seg ? Math.max(Math.hypot(c.seg[0], c.seg[1]), Math.hypot(c.seg[2], c.seg[3])) + c.r : Math.hypot(c.c[0], c.c[1]) + c.r
          );
      if (lm.type === 'lake') fp = p.r + 2;
      const outside = lm.type === 'siege' || lm.type === 'mountainRock';
      const isFirst = lmsAll.indexOf(lm) === 0;
      const edgeLoving = lm.type === 'citadel' || lm.type === 'aqueduct';
      let best = null;
      if (!outside)
        for (let tries = 0; tries < 3 && !best; tries++) {
          const scale = [1, 0.85, 0.72][tries];
          const r = fp * scale;
          let bestScore = -1e9;
          for (let ai = 0; ai < 72; ai++) {
            const a = (ai / 72) * Math.PI * 2;
            for (let rr = 6; rr < R; rr += 2) {
              const x = Math.cos(a) * rr,
                z = Math.sin(a) * rr;
              if (!inside(x, z, r * 0.9 + 1.5)) break;
              if (occ.circle(x, z, r * 0.92 + 1.4, 0, true)) {
                const sc = angGap(a) * 2 + (isFirst ? -rr * 0.03 : edgeLoving ? rr * 0.03 : -Math.abs(rr - R * 0.45) * 0.01) + rng() * 0.05;
                if (sc > bestScore) {
                  bestScore = sc;
                  best = { x, z, scale };
                }
                break;
              }
            }
          }
        }
      if (!best) {
        let ba = 0,
          bs = -1;
        for (let ai = 0; ai < 36; ai++) {
          const a = (ai / 36) * Math.PI * 2;
          const s2 = angGap(a);
          if (s2 > bs) {
            bs = s2;
            ba = a;
          }
        }
        const rr = R + fp + 5;
        best = { x: Math.cos(ba) * rr, z: Math.sin(ba) * rr, scale: 1, outside: true };
      }
      const ry =
        style === 'grid'
          ? Math.abs(best.x) > Math.abs(best.z)
            ? best.x > 0
              ? -Math.PI / 2
              : Math.PI / 2
            : best.z > 0
              ? Math.PI
              : 0
          : Math.atan2(-best.x, -best.z);
      occ.circle(best.x, best.z, fp * best.scale * 0.92 + 0.5, 2);
      const gh = best.outside ? W.height(city.x + best.x, city.z + best.z) - city.h : 0;
      if (lm.type === 'lake') buildCityLake(group, b, best.x, best.z, p, city);
      else {
        b.push(best.x, gh - 0.1, best.z, ry, best.scale);
        B.LM[lm.type](b, p, W.rng(9 + lmsAll.indexOf(lm)), cul);
        b.pop();
      }
      if (lm.type === 'canalbridge') {
        const wg = new THREE.PlaneGeometry(36, 6.2);
        wg.rotateX(-Math.PI / 2);
        const wm = new THREE.Mesh(wg, riverMat);
        wm.position.set(best.x, -1.2, best.z);
        wm.rotation.y = ry;
        group.add(wm);
      }
      if (firstBuild && lm.type !== 'lake') addLocalColliders(res, city.x + best.x, city.z + best.z, ry, best.scale);
      lm._pos = [city.x + best.x, city.z + best.z];
      if (firstBuild)
        poiList.push({ x: city.x + best.x, z: city.z + best.z, r: fp * best.scale + 14, name: lm.name, blurb: lm.blurb, city: city.name });
      if (!mainLm && !best.outside) mainLm = { x: best.x, z: best.z, r: fp * best.scale };
      yield;
    }
    // processional way to the main monument
    if (KIT && !early) {
      // the city's own plaza only kept the landmarks off the middle: give that space back to the houses, then lay the compact centre
      const C = occ.cells;
      for (let i = 0; i < C.length; i++) if (snap1[i] === 0 && snap2[i] === 1 && C[i] === 1) C[i] = 0;
      paved.length = 0;
      const lines = kitLines();
      if (mainLm) {
        const dl = Math.hypot(mainLm.x, mainLm.z);
        if (dl > mainLm.r + 6) {
          const e2 = (dl - mainLm.r - 1.5) / dl;
          lines.push({
            pts: [
              [0, 0],
              [mainLm.x * e2, mainLm.z * e2],
            ],
            hw: 2.8,
          });
        }
      }
      kTh = KIT.plan(KL, theta, lines, inside, style === 'grid', (x, z) => occ.get(x, z) !== 2);
      plaza(0, 0, KL.SQ.u1 - KL.SQ.u0, KL.SQ.v1 - KL.SQ.v0, -kTh);
      for (const Q of KL.PAVE) plaza(...kitXZ(Q.cu, Q.cv), Q.w, Q.d, -kTh + Q.r);
      for (const Q of KL.RESERVE) occ.rect(...kitXZ(Q.cu, Q.cv), Q.w, Q.d, -kTh + Q.r, 2);
      KIT.build({
        city,
        group,
        theta: kTh,
        L: KL,
        scul,
        wallSurf: SURF.WALL[scul],
        firstBuild,
        addCollider,
        B,
        objMat,
        bldMat,
        rng: W.rng(1272 + W.cities.indexOf(city)),
      });
    }
    if (mainLm && !early) {
      const dl = Math.hypot(mainLm.x, mainLm.z);
      if (dl > mainLm.r + 6) {
        const e2 = (dl - mainLm.r - 1.5) / dl;
        addStreet(
          [
            [0, 0],
            [mainLm.x * e2, mainLm.z * e2],
          ],
          2.8,
          'avenue',
          false
        );
      }
    }
    // 4. street networks
    let canalX = null;
    if (style === 'grid') {
      const sp = tier >= 5 ? 30 : tier >= 4 ? 28 : tier >= 3 ? 26 : tier >= 2 ? 22 : 18;
      for (let k = -Math.floor(half / sp); k <= Math.floor(half / sp); k++) {
        const c = k * sp;
        if (k === 0 || Math.abs(c) > half - 6) continue;
        addStreet(
          [
            [c, -half + 2],
            [c, half - 2],
          ],
          2.2,
          'street'
        );
        addStreet(
          [
            [-half + 2, c],
            [half - 2, c],
          ],
          2.2,
          'street'
        );
      }
      if (tier >= 2)
        for (let k = -Math.floor(half / sp) - 1; k <= Math.floor(half / sp); k++) {
          const c = k * sp + sp / 2;
          if (Math.abs(c) > half - 4) continue;
          addStreet(
            [
              [-half + 2, c],
              [half - 2, c],
            ],
            1.2,
            'alley'
          );
        }
      if (cul === 'song' && tier >= 2) {
        canalX = sp / 2;
        occ.polyline(
          [
            [canalX, -half + 2],
            [canalX, half - 2],
          ],
          2.6,
          1
        );
      }
    } else if (style === 'islamic') {
      // intervallum lane inside the walls
      if (tier >= 3 && poly) {
        const ring = poly.map(([x, z]) => {
          const d = Math.hypot(x, z);
          return [(x * (d - 6)) / d, (z * (d - 6)) / d];
        });
        ring.push(ring[0]);
        addStreet(ring, 1.5, 'street');
      }
      // secondary radial streets between the gates
      if (tier >= 4) {
        const nRad = Math.round(R / 30);
        for (let k = 0; k < nRad; k++) {
          const a = (k / nRad) * Math.PI * 2 + 0.3;
          if (angGap(a) < 0.45) continue;
          const pts = [];
          for (let t = 0; t <= 6; t++) {
            const rr = 14 + (t / 6) * (rad - 20);
            const aa = a + Math.sin(t * 1.3 + k) * 0.05;
            pts.push([Math.cos(aa) * rr, Math.sin(aa) * rr]);
          }
          addStreet(pts, 2.0, 'street');
        }
      }
      // cul-de-sac lanes branching off every street
      const trunks = streets.slice();
      for (const st of trunks) {
        const P = W.resample(st.pts, 1);
        let next = 10 + rng() * 10;
        for (let i = 1; i < P.length - 1; i++) {
          const r0 = Math.hypot(P[i][0], P[i][1]);
          if (r0 < 16) continue;
          if (--next > 0) continue;
          next = 22 + rng() * 14;
          let tx = P[i + 1][0] - P[i - 1][0],
            tz = P[i + 1][1] - P[i - 1][1];
          const tl = Math.hypot(tx, tz) || 1;
          tx /= tl;
          tz /= tl;
          for (const side of [-1, 1]) {
            if (rng() < 0.4) continue;
            const nx = -tz * side,
              nz = tx * side;
            const L1 = 10 + rng() * 20,
              L2 = 6 + rng() * 12;
            const turn = rng() < 0.5 ? 1 : -1;
            const s0 = [P[i][0] + nx * (st.hw + 0.5), P[i][1] + nz * (st.hw + 0.5)],
              s1 = [s0[0] + nx * L1, s0[1] + nz * L1];
            const s2 = rng() < 0.7 ? [s1[0] - nz * turn * L2, s1[1] + nx * turn * L2] : null;
            addStreet(s2 ? [s0, s1, s2] : [s0, s1], 1.1, 'lane');
          }
        }
        if (streets.length > 400) break;
      }
    } else if (style === 'byz') {
      const sp = tier >= 4 ? 24 : tier >= 3 ? 22 : 18;
      const ca = Math.cos(theta),
        sa = Math.sin(theta);
      for (let k = -Math.ceil(R / sp); k <= Math.ceil(R / sp); k++) {
        if (k === 0) continue;
        const c = k * sp;
        addStreet(
          [
            [c * ca - -R * sa, c * sa + -R * ca],
            [c * ca - R * sa, c * sa + R * ca],
          ],
          2.0,
          'street'
        );
        addStreet(
          [
            [-R * ca - c * sa, -R * sa + c * ca],
            [R * ca - c * sa, R * sa + c * ca],
          ],
          2.0,
          'street'
        );
      }
      bd.setSurf(SURF.WALL[scul] || 'plaster');
    } else if (style === 'tibet') {
      const cx = mainLm ? mainLm.x : 0,
        cz = mainLm ? mainLm.z : 0,
        rr = (mainLm ? mainLm.r : 6) + 5;
      const ring = [];
      for (let k = 0; k <= 40; k++) {
        const a = (k / 40) * Math.PI * 2;
        ring.push([cx + Math.cos(a) * rr, cz + Math.sin(a) * rr]);
      }
      addStreet(ring, 2.4, 'street');
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.4;
        addStreet(
          [
            [cx + Math.cos(a) * (rr + 2.4), cz + Math.sin(a) * (rr + 2.4)],
            [cx + Math.cos(a) * (R - 4), cz + Math.sin(a) * (R - 4)],
          ],
          1.6,
          'lane'
        );
      }
    } else if (style === 'camp') {
      const sp = 26;
      const ca = Math.cos(theta),
        sa = Math.sin(theta);
      for (let k = -Math.ceil(R / sp); k <= Math.ceil(R / sp); k++) {
        if (k === 0) continue;
        const c = k * sp;
        addStreet(
          [
            [c * ca + R * sa, c * sa - R * ca],
            [c * ca - R * sa, c * sa + R * ca],
          ],
          2.8,
          'street'
        );
        addStreet(
          [
            [-R * ca - c * sa, -R * sa + c * ca],
            [R * ca - c * sa, R * sa + c * ca],
          ],
          2.8,
          'street'
        );
      }
    }
    yield;
    // 5. walls & gates
    if (ws && poly) {
      const segs = [];
      for (let k = 0; k < poly.length; k++) {
        const [ax, az] = poly[k],
          [bx, bz] = poly[(k + 1) % poly.length];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4.2));
        for (let m = 0; m < n; m++)
          segs.push([ax + ((bx - ax) * m) / n, az + ((bz - az) * m) / n, ax + ((bx - ax) * (m + 1)) / n, az + ((bz - az) * (m + 1)) / n, m === 0]);
      }
      const gatePts = [];
      for (const st of streets) if (st.kind === 'main' || st.kind === 'avenue') for (const p of st.pts) gatePts.push(p);
      const isGap = sg => {
        const mx = (sg[0] + sg[2]) / 2,
          mz = (sg[1] + sg[3]) / 2;
        for (const p of gatePts) if (Math.hypot(p[0] - mx, p[1] - mz) < 4.8) return true;
        return false;
      };
      const gap = segs.map(isGap);
      segs.forEach((sg, k) => {
        if (gap[k]) return;
        const mx = (sg[0] + sg[2]) / 2,
          mz = (sg[1] + sg[3]) / 2;
        const len = Math.hypot(sg[2] - sg[0], sg[3] - sg[1]) + 0.3;
        const am = Math.atan2(sg[3] - sg[1], sg[2] - sg[0]);
        const gy = Math.min(0, W.height(city.x + mx, city.z + mz) - city.h);
        b.box(mx, gy - 0.6, mz, len, ws.h + 0.6 - gy, ws.t, ws.c, -am);
        if (ws.merl)
          for (let m = -1; m <= 1; m++) b.box(mx + (Math.cos(am) * m * len) / 3, ws.h, mz + (Math.sin(am) * m * len) / 3, 0.6, 0.75, ws.t, ws.c, -am);
        if (ws.double) b.box(mx * 1.05, gy - 0.6, mz * 1.05, len * 1.05, ws.h * 0.6 - gy, 1, ws.c, -am);
        if (sg[4] || k % 4 === 0) {
          if (ws.tower === 'round') {
            b.cyl(sg[0], gy - 0.6, sg[1], 1.7, 1.8, ws.th - gy + 0.6, ws.c, 10);
            for (let m = 0; m < 7; m++) {
              const a = (m / 7) * Math.PI * 2;
              b.box(sg[0] + Math.cos(a) * 1.55, ws.th, sg[1] + Math.sin(a) * 1.55, 0.5, 0.65, 0.5, ws.c);
            }
          } else {
            b.box(sg[0], gy - 0.6, sg[1], 3.2, ws.th - gy + 0.6, 3.2, ws.c, -am);
            for (const sx of [-1, 1])
              for (const sz of [-1, 1])
                b.box(
                  sg[0] + (sx * Math.cos(am) - sz * Math.sin(am)) * 1.35,
                  ws.th,
                  sg[1] + (sx * Math.sin(am) + sz * Math.cos(am)) * 1.35,
                  0.55,
                  0.65,
                  0.55,
                  ws.c,
                  -am
                );
            if (ws.gate === 'chinese' && sg[4]) {
              b.box(sg[0], ws.th, sg[1], 2.6, 1.6, 2.6, 0xa8352a, -am);
              b.hip(sg[0], ws.th + 1.6, sg[1], 4, 1.4, 4, 0x4b4f55, -am, 0.3);
            }
          }
          if (k % 8 === 0) {
            b.cyl(sg[0], ws.th, sg[1], 0.05, 0.06, 3.4, 0x4a3426, 4);
            b.box(sg[0], ws.th + 2.3, sg[1], 0.05, 0.9, 1.5, polityColor(city), -am);
          }
        }
        if (firstBuild) addCollider({ seg: [city.x + sg[0], city.z + sg[1], city.x + sg[2], city.z + sg[3]], r: ws.t * 0.6 });
      });
      segs.forEach((sg, k) => {
        const nk = (k + 1) % segs.length;
        if (gap[k] === gap[nk]) return;
        const x = sg[2],
          z = sg[3];
        const am = Math.atan2(sg[3] - sg[1], sg[2] - sg[0]);
        if (ws.tower === 'round') b.cyl(x, -0.6, z, 2.2, 2.3, ws.th + 2, ws.c, 10);
        else b.box(x, -0.6, z, 3.8, ws.th + 2, 3.8, ws.c, -am);
        if (firstBuild) addCollider({ x: city.x + x, z: city.z + z, r: 2.3 });
      });
      // gatehouses spanning the main gates
      for (const st of streets)
        if (st.kind === 'main' || st.kind === 'avenue') {
          const P = st.pts;
          for (let i = 1; i < P.length; i++) {
            const a0 = polyPIP(P[i - 1][0], P[i - 1][1], poly),
              a1 = polyPIP(P[i][0], P[i][1], poly);
            if (a0 !== a1) {
              const a = Math.atan2(P[i][1] - P[i - 1][1], P[i][0] - P[i - 1][0]);
              const mx = (P[i][0] + P[i - 1][0]) / 2,
                mz = (P[i][1] + P[i - 1][1]) / 2;
              b.push(mx, 0, mz, -a + Math.PI / 2);
              b.box(0, ws.h + 0.3, 0, 9.6, 2, ws.t + 2, ws.c);
              b.box(0, ws.h + 2.3, 0, 9.6, 0.5, ws.t + 2.4, ws.c);
              if (ws.gate === 'chinese') {
                b.box(0, ws.h + 2.8, 0, 8, 3, ws.t + 1.6, 0xa8352a);
                for (let m = -2; m <= 2; m++) b.cyl(m * 1.8, ws.h + 2.8, ws.t / 2 + 0.9, 0.16, 0.16, 3, 0x8e2a20, 6);
                b.hip(0, ws.h + 5.6, 0, 11, 2.4, ws.t + 4.4, 0x4b4f55, 0, 0.32);
                b.box(0, ws.h + 7.9, 0, 4, 0.25, 0.3, 0x3a3e44);
              } else if (
                cul === 'persian' ||
                cul === 'central' ||
                cul === 'tarim' ||
                cul === 'arab' ||
                cul === 'rum' ||
                cul === 'yemen' ||
                cul === 'indian'
              ) {
                b.box(0, ws.h + 2.8, 0, 4.8, 1.2, ws.t + 1, ws.c);
                for (const sx of [-1, 1]) {
                  b.cyl(sx * 4.3, -0.6, 0, 1.9, 2.1, ws.h + 4.2, ws.c, 10);
                }
                b.box(0, ws.h + 1.2, ws.t / 2 + 1.02, 6, 0.9, 0.08, cul === 'persian' || cul === 'central' ? C_TURQ : 0xb8a07a);
              } else {
                for (const sx of [-1, 1]) b.box(sx * 4.4, -0.6, 0, 3.2, ws.th + 2.4, 3.6, ws.c);
              }
              b.pop();
              break;
            }
          }
        }
    }
    yield;
    // 6. buildings
    let count = 0;
    const houses = [];
    const civicKinds =
      {
        byz: ['church'],
        armenian: ['church'],
        georgian: ['church'],
        rum: ['mosque', 'hammam'],
        arab: ['mosque', 'hammam'],
        persian: ['mosque', 'hammam'],
        central: ['mosque', 'hammam'],
        tarim: city.lon > 86 ? ['stupa', 'temple'] : ['mosque'],
        chinese: ['temple'],
        song: ['temple'],
        tibet: ['chorten'],
        mongol: ['mosque'],
        yemen: ['mosque'],
        indian:
          city.polity.includes('Delhi') || city.polity.includes('Bengal') ? ['mosque', 'hinduTemple'] : ['hinduTemple', 'hinduTemple', 'mandapa'],
        sea: ['wat', 'zedi'],
      }[cul] || [];
    const CIV_SIZE = {
      hinduTemple: [8, 10],
      mandapa: [8, 8],
      wat: [9, 12],
      zedi: [6, 6],
      mosque: [9, 9],
      church: [8, 9],
      temple: [10, 12],
      hammam: [8.5, 6.5],
      serai: [10, 10],
      stupa: [5.5, 5.5],
      chorten: [3, 3],
    };
    const kitCells = new Map();
    const kitCell = (x, z, lot) => {
      const key = KITS.cellKey(x, z);
      let c = kitCells.get(key);
      if (!c) {
        const cb = new B.Builder();
        cb.rng = rng;
        c = { key, b: cb, lots: [], cx: 0, cz: 0 };
        kitCells.set(key, c);
      }
      c.lots.push(lot);
      c.cx += x;
      c.cz += z;
      return c.b;
    };
    const place = (x, z, ry, w, d, type) => {
      if (!inside(x, z, Math.max(w, d) / 2 + 0.4)) return false;
      if (!occ.rect(x, z, Math.max(1, w - 0.7), Math.max(1, d - 0.7), ry, 0, true)) return false;
      occ.rect(x, z, w - 0.2, d - 0.2, ry, 2);
      // v22.3: houses with a building kit go into a near cell (today's mesh far away, the kit up close); same rng order as before
      const tb =
        !type.startsWith('civic:') && window.KITS && KITS.lotKind(type, cul) ? kitCell(x, z, { x, z, ry, w, d, type, seed: KITS.seedAt(x, z) }) : bd;
      tb.push(x, -0.05, z, ry);
      houses.push([x, z, w, d, ry, type]);
      {
        const hh = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
        tb.setSurf(type === 'yurt' || type === 'yurtCompound' ? 'felt' : SURF.houseWall(scul, () => hh));
      }
      if (type.startsWith('civic:')) B.CIVIC[type.slice(6)](tb, rng, cul);
      else if (type === 'house') B.house(tb, cul === 'mongol' ? 'central' : cul, rng, city.id, w, d);
      else if (type === 'yurt') B.yurt(tb, 0, 0, 1.9, rng() < 0.1 ? B.C.gold : null);
      else B.CB[type](tb, w, d, rng, cul);
      tb.pop();
      tb.setSurf(SURF.WALL[scul] || 'plaster');
      if (firstBuild) addCollider({ rect: [city.x + x, city.z + z, w / 2, d / 2, ry] });
      count++;
      return true;
    };
    const frontage = function* (st, side, o) {
      const P = W.resample(st.pts, 0.5);
      let i = Math.floor(rng() * 3);
      while (i < P.length - 2) {
        const w = o.w[0] + rng() * (o.w[1] - o.w[0]),
          d = o.d[0] + rng() * (o.d[1] - o.d[0]);
        const ib = Math.min(P.length - 1, i + Math.max(2, Math.round(w / 0.5)));
        const pa = P[i],
          pb = P[ib];
        let tx = pb[0] - pa[0],
          tz = pb[1] - pa[1];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        const mx = (pa[0] + pb[0]) / 2,
          mz = (pa[1] + pb[1]) / 2;
        const off = st.hw + o.set + d / 2;
        const x = mx - tz * off * side,
          z = mz + tx * off * side;
        const ry = Math.atan2(tz * side, -tx * side);
        const rr = Math.hypot(mx, mz);
        let type = o.type;
        let ww = w,
          dd = d;
        if (o.civic && civicKinds.length && rng() < o.civic) {
          const k2 = B.pick(rng, civicKinds);
          type = 'civic:' + k2;
          [ww, dd] = CIV_SIZE[k2];
        }
        const ok =
          rr >= (o.r0 || 0) &&
          rr <= (o.r1 || 1e9) &&
          place(mx - tz * (st.hw + o.set + dd / 2) * side, mz + tx * (st.hw + o.set + dd / 2) * side, ry, ww, dd, type);
        i = ok ? i + Math.max(2, Math.round((ww + (o.gap || 0)) / 0.5)) : i + 2;
        if (count % 50 === 49) yield;
      }
    };
    const run = function* (it) {
      yield* it;
    };
    const byKind = k => streets.filter(s => s.kind === k);
    if (style === 'grid') {
      // trees along the avenues, then shops facing them
      bd.setSurf(null);
      const tg = B.treeGeo(cul === 'song' ? 'willow' : cul === 'sea' ? 'coconut' : 'sophora');
      for (const st of byKind('avenue').concat(byKind('main'))) {
        const P = W.resample(st.pts, 9);
        for (let i = 1; i < P.length - 1; i++) {
          const r0 = Math.hypot(P[i][0], P[i][1]);
          if (r0 < 12) continue;
          let tx = P[i + 1][0] - P[i - 1][0],
            tz = P[i + 1][1] - P[i - 1][1];
          const tl = Math.hypot(tx, tz) || 1;
          tx /= tl;
          tz /= tl;
          for (const side of [-1, 1]) {
            const x = P[i][0] - tz * (st.hw + 1.1) * side,
              z = P[i][1] + tx * (st.hw + 1.1) * side;
            if (!inside(x, z, 2) || !occ.circle(x, z, 0.8, 0, true)) continue;
            occ.circle(x, z, 0.9, 2);
            const s = 0.55;
            for (let v = 0; v < tg.pos.length; v += 3) {
              bd.pos.push(x + tg.pos[v] * s, tg.pos[v + 1] * s - 0.1, z + tg.pos[v + 2] * s);
              bd.col.push(tg.col[v], tg.col[v + 1], tg.col[v + 2]);
            }
          }
        }
      }
      bd.setSurf(SURF.WALL[scul] || 'plaster');
      for (const st of byKind('avenue').concat(byKind('main')))
        for (const side of [-1, 1])
          yield* frontage(st, side, { type: cul === 'sea' ? 'stiltHouse' : 'shophouse', w: [4, 5.6], d: [5.5, 6.5], set: 2.2, gap: 0.05, r0: 9 });
      // canal with bridges and willows
      if (canalX !== null) {
        const g2 = new THREE.PlaneGeometry(4.6, 2 * half - 4);
        g2.rotateX(-Math.PI / 2);
        const wm = new THREE.Mesh(g2, riverMat);
        wm.position.set(canalX, -0.35, 0);
        group.add(wm);
        for (const sx of [-1, 1]) b.box(canalX + sx * 2.5, -0.9, 0, 0.6, 1.1, 2 * half - 4, 0xa8a294);
        for (const st of streets) {
          if (st.kind === 'lane') continue;
          const P = st.pts;
          const horiz = Math.abs(P[P.length - 1][1] - P[0][1]) < 1;
          if (!horiz) continue;
          const z = P[0][1];
          for (let t = 0; t < 7; t++) {
            const u = t / 6;
            b.box(canalX - 2.9 + u * 5.8, Math.sin(u * Math.PI) * 0.9 - 0.2, z, 1.0, 0.35, st.hw * 2 + 0.4, 0xb3ab9a);
          }
        }
        bd.setSurf(null);
        const wl = B.treeGeo('willow');
        for (let z = -half + 6; z < half - 6; z += 11)
          for (const sx of [-1, 1]) {
            const x = canalX + sx * 3.7;
            if (!occ.circle(x, z, 0.8, 0, true)) continue;
            occ.circle(x, z, 0.9, 2);
            for (let v = 0; v < wl.pos.length; v += 3) {
              bd.pos.push(x + wl.pos[v] * 0.6, wl.pos[v + 1] * 0.6 - 0.1, z + wl.pos[v + 2] * 0.6);
              bd.col.push(wl.col[v], wl.col[v + 1], wl.col[v + 2]);
            }
          }
      }
      bd.setSurf(SURF.WALL[scul] || 'plaster');
      // wards: courtyard compounds facing south, packed along each block
      const xs = [-half, half],
        zs = [-half, half];
      for (const st of streets) {
        const P = st.pts;
        if (P.length < 2) continue;
        const vert = Math.abs(P[P.length - 1][0] - P[0][0]) < 1,
          horiz = Math.abs(P[P.length - 1][1] - P[0][1]) < 1;
        if (vert) xs.push(P[0][0]);
        if (horiz) zs.push(P[0][1]);
      }
      if (canalX !== null) xs.push(canalX);
      const ux = [...new Set(xs.map(v => Math.round(v * 2) / 2))].sort((a, b2) => a - b2),
        uz = [...new Set(zs.map(v => Math.round(v * 2) / 2))].sort((a, b2) => a - b2);
      for (let iz = 0; iz < uz.length - 1; iz++)
        for (let ix = 0; ix < ux.length - 1; ix++) {
          const x0 = ux[ix] + 3,
            x1 = ux[ix + 1] - 3,
            z0 = uz[iz] + 2.2,
            z1 = uz[iz + 1] - 2.2;
          if (x1 - x0 < 6 || z1 - z0 < 6) continue;
          const depth = Math.min(z1 - z0, tier >= 4 ? 18 : 15);
          const zc = z1 - depth / 2;
          let x = x0;
          while (x < x1 - 6) {
            const w = Math.min(x1 - x, (tier >= 4 ? 11 : 9) + rng() * 5);
            if (w < 6) break;
            const cx = x + w / 2;
            const type =
              cul === 'mongol' && rng() < 0.45
                ? 'yurtCompound'
                : cul === 'sea'
                  ? w < 8
                    ? 'stiltHouse'
                    : 'stiltCompound'
                  : w < 8
                    ? 'house'
                    : 'siheyuan';
            if (!place(cx, zc, 0, w, depth, type)) {
              // shrink to fit behind shopfronts
              let ok = false;
              for (let dd = depth - 2; dd >= 7 && !ok; dd -= 2) ok = place(cx, z1 - dd / 2, 0, w, dd, type);
            }
            x += w + 0.15;
          }
          if (count % 40 === 0) yield;
        }
    } else if (style === 'islamic') {
      for (const st of byKind('main'))
        for (const side of [-1, 1])
          yield* frontage(st, side, { type: 'shopBay', w: [3, 3.6], d: [4, 4.4], set: 0.2, gap: 0, r0: 12, r1: tier >= 2 ? R * 0.6 : R * 0.4 });
      // covered bazaar vaults over the busiest stretch
      if ((cul === 'persian' || cul === 'central' || cul === 'arab') && tier >= 3)
        for (const st of byKind('main')) {
          const P = W.resample(st.pts, 4);
          for (let i = 1; i < P.length - 1; i++) {
            const r0 = Math.hypot(P[i][0], P[i][1]);
            if (r0 < 14 || r0 > Math.min(R * 0.5, 60)) continue;
            let tx = P[i + 1][0] - P[i - 1][0],
              tz = P[i + 1][1] - P[i - 1][1];
            const tl = Math.hypot(tx, tz) || 1;
            tx /= tl;
            tz /= tl;
            const ry = Math.atan2(-tz, tx);
            bd.arch(P[i][0], 3.7, P[i][1], st.hw + 0.7, 4.1, 0xd6b486, ry);
            for (const sd of [-1, 1]) bd.box(P[i][0] - tz * sd * (st.hw + 0.9), 3.6, P[i][1] + tx * sd * (st.hw + 0.9), 4.1, 1.2, 1.2, 0xc9a274, ry);
            if (i % 3 === 0) {
              bd.cyl(P[i][0], 3.7 + st.hw + 0.5, P[i][1], 0.6, 0.7, 0.5, 0xc9a274, 8);
              bd.dome(P[i][0], 3.7 + st.hw + 1, P[i][1], 0.7, 0xc4996a, 8, 0.8);
            }
          }
        }
      for (const st of byKind('main'))
        for (const side of [-1, 1])
          yield* frontage(st, side, { type: CH, w: [8, 11], d: [8, 10], set: 0.3, gap: 0.1, r0: tier >= 2 ? R * 0.6 : R * 0.4, civic: 0.05 });
      for (const st of byKind('street').concat(byKind('avenue')))
        for (const side of [-1, 1]) yield* frontage(st, side, { type: CH, w: [8, 11], d: [8, 10], set: 0.2, gap: 0.1, civic: 0.06 });
      for (const st of byKind('lane'))
        for (const side of [-1, 1]) yield* frontage(st, side, { type: CH, w: [6.5, 9], d: [6.5, 8.5], set: 0.1, gap: 0.05, civic: 0.03 });
      // caravanserais just inside the gates
      for (const st of byKind('main')) {
        const P = st.pts;
        const p = P.find(q => Math.hypot(q[0], q[1]) > rad * 0.75);
        if (p) {
          const a = Math.atan2(p[1], p[0]);
          const x = p[0] - Math.sin(a) * 9.5,
            z = p[1] + Math.cos(a) * 9.5;
          place(x, z, Math.atan2(Math.sin(a) * -1, Math.cos(a)), 10, 10, 'civic:serai');
        }
      }
    } else if (style === 'byz') {
      // colonnaded Mese from the forum
      const mese = byKind('main')[0];
      if (mese) {
        const P = W.resample(mese.pts, 1);
        for (let i = 1; i < P.length - 11; i += 11) {
          const r0 = Math.hypot(P[i][0], P[i][1]);
          if (r0 < 14 || r0 > R * 0.6) continue;
          let tx = P[i + 10][0] - P[i][0],
            tz = P[i + 10][1] - P[i][1];
          const tl = Math.hypot(tx, tz) || 1;
          tx /= tl;
          tz /= tl;
          const mx = (P[i][0] + P[i + 10][0]) / 2,
            mz = (P[i][1] + P[i + 10][1]) / 2;
          for (const side of [-1, 1]) {
            const off = mese.hw + 1.0;
            const x = mx - tz * off * side,
              z = mz + tx * off * side;
            const ry = Math.atan2(tz * side, -tx * side);
            if (!occ.rect(x, z, 10, 1.2, ry, 0, true)) continue;
            occ.rect(x, z, 10, 3, ry, 1);
            bd.push(x, -0.05, z, ry);
            B.CB.colonnade(bd, 10);
            bd.pop();
          }
        }
      }
      for (const st of byKind('main').concat(byKind('avenue')))
        for (const side of [-1, 1])
          yield* frontage(st, side, { type: 'rowHouse', w: [4.4, 6.4], d: [7, 9], set: st === mese ? 3.4 : 0.3, gap: 0.02, r0: 9, civic: 0.04 });
      for (const st of byKind('street'))
        for (const side of [-1, 1]) yield* frontage(st, side, { type: 'rowHouse', w: [4.2, 6.2], d: [7, 9], set: 0.3, gap: 0.02, civic: 0.04 });
      yield;
      // fill block interiors with smaller houses
      for (let t = 0; t < R * R * 0.03; t++) {
        const a = rng() * Math.PI * 2,
          rr = Math.sqrt(rng()) * rad;
        const x = Math.cos(a) * rr,
          z = Math.sin(a) * rr;
        place(x, z, -theta + (Math.round(rng() * 3) * Math.PI) / 2, 4 + rng() * 2, 5 + rng() * 2, 'house');
      }
      bd.setSurf(null);
      const cy = B.treeGeo('cypress');
      for (let t = 0, k = 0; t < 400 && k < R * 0.3; t++) {
        const a = rng() * 6.28,
          rr = rng() * rad;
        const x = Math.cos(a) * rr,
          z = Math.sin(a) * rr;
        if (!inside(x, z, 2) || !occ.circle(x, z, 1.1, 0, true)) continue;
        occ.circle(x, z, 1, 2);
        const s = 0.6 + rng() * 0.2;
        for (let v = 0; v < cy.pos.length; v += 3) {
          bd.pos.push(x + cy.pos[v] * s, cy.pos[v + 1] * s - 0.1, z + cy.pos[v + 2] * s);
          bd.col.push(cy.col[v], cy.col[v + 1], cy.col[v + 2]);
        }
        k++;
      }
    } else if (style === 'tibet') {
      for (const st of streets)
        for (const side of [-1, 1]) yield* frontage(st, side, { type: 'house', w: [4.5, 6.5], d: [4.5, 6], set: 0.4, gap: 0.6, civic: 0.05 });
      for (let k = 0; k < 4; k++) {
        const a = rng() * 6.28,
          rr = 8 + rng() * R * 0.6;
        const x = Math.cos(a) * rr,
          z = Math.sin(a) * rr;
        if (!occ.circle(x, z, 2, 0, true)) continue;
        occ.circle(x, z, 2, 2);
        bd.push(x, 0, z, rng() * 6);
        B.PROP.flags(bd, rng);
        bd.pop();
      }
    } else if (style === 'camp') {
      for (const st of streets)
        for (const side of [-1, 1]) yield* frontage(st, side, { type: 'yurtCompound', w: [10, 13], d: [10, 12], set: 0.6, gap: 1.5, civic: 0.04 });
      for (const st of byKind('main'))
        for (const side of [-1, 1]) yield* frontage(st, side, { type: CH, w: [9, 12], d: [9, 11], set: 0.3, gap: 0.3, r0: 10, r1: R * 0.5 });
    }
    // generic infill for any leftover space
    yield;
    const fillType =
      style === 'grid' ? 'house' : style === 'islamic' ? CH : style === 'camp' ? 'yurtCompound' : style === 'byz' ? 'rowHouse' : 'house';
    const DBG = { t: 0, i: 0, f: 0, ok: 0 };
    {
      // systematic infill on a lattice aligned with the city
      const ang = style === 'grid' ? 0 : -theta;
      const ca = Math.cos(ang),
        sa = Math.sin(ang);
      const step = fillType === CH ? 6 : 5;
      const lim = style === 'grid' ? half : rad;
      for (let u = -lim; u <= lim; u += step)
        for (let v = -lim; v <= lim; v += step) {
          const x = u * ca - v * sa + (rng() - 0.5) * 2,
            z = u * sa + v * ca + (rng() - 0.5) * 2;
          DBG.t++;
          if (!inside(x, z, 3)) continue;
          DBG.i++;
          if (occ.get(x, z) !== 0) continue;
          DBG.f++;
          const c0 = count;
          const ry = style === 'grid' ? 0 : ang + (Math.round(rng() * 3) * Math.PI) / 2;
          if (fillType === CH) {
            if (!place(x, z, ry, 8 + rng() * 2, 7.5 + rng() * 2, CH) && !place(x, z, ry, 6.5, 6.5, CH))
              place(x, z, ry, 4.2 + rng() * 1.2, 4.2 + rng() * 1.2, 'house');
          } else if (fillType === 'rowHouse') {
            if (!place(x, z, ry, 5 + rng() * 1.5, 7 + rng(), 'rowHouse')) place(x, z, ry, 4, 4.5, 'house');
          } else place(x, z, ry, 4.5 + rng() * 2, 4.5 + rng() * 2, fillType);
          if (count > c0) DBG.ok++;
          else if (count % 60 === 0) yield;
        }
    }
    if (style !== 'grid' && style !== 'camp') {
      // pack the remaining pockets with small houses
      const ang = -theta;
      const ca = Math.cos(ang),
        sa = Math.sin(ang);
      for (let u = -rad; u <= rad; u += 4.2)
        for (let v = -rad; v <= rad; v += 4.2) {
          const x = u * ca - v * sa,
            z = u * sa + v * ca;
          if (!inside(x, z, 2.5) || occ.get(x, z) !== 0) continue;
          const ry = ang + (Math.round(rng() * 3) * Math.PI) / 2;
          place(x, z, ry, 3.6 + rng() * 1.4, 3.6 + rng() * 1.4, style === 'tibet' ? 'house' : 'house');
        }
      yield;
    }
    // a few wells at street corners
    for (let t = 0, k = 0; t < 120 && k < tier + 1; t++) {
      const a = rng() * 6.28,
        rr = 10 + rng() * R * 0.5;
      const x = Math.cos(a) * rr,
        z = Math.sin(a) * rr;
      if (!inside(x, z, 2) || occ.get(x, z) !== 0 || !occ.circle(x, z, 1.6, 0, true)) continue;
      bd.push(x, -0.05, z, 0);
      B.FURN.well(bd);
      bd.pop();
      occ.circle(x, z, 1.5, 2);
      if (firstBuild) addCollider({ x: city.x + x, z: city.z + z, r: 1.1 });
      k++;
    }
    yield;
    for (const lm of extras) buildHarbor(group, b, city, lm, firstBuild);
    const mesh = new THREE.Mesh(b.geometry(), objMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (!bd.empty) {
      const dm = new THREE.Mesh(bd.geometry(), bldMat);
      dm.castShadow = true;
      dm.receiveShadow = true;
      dm.userData.detail = 820;
      group.add(dm);
    }
    if (kitCells.size) {
      // v22.3: today's houses per near cell, swapped for the building kit within about 100 m (src/kits.js)
      const tg = new THREE.Group();
      tg.userData.detail = 820;
      group.add(tg);
      const cells = [];
      for (const c of kitCells.values()) {
        const m = new THREE.Mesh(c.b.geometry(), bldMat);
        m.castShadow = true;
        m.receiveShadow = true;
        tg.add(m);
        cells.push({ cx: c.cx / c.lots.length, cz: c.cz / c.lots.length, lots: c.lots, today: m });
      }
      KITS.register(city, group, cells, cul, scul, objMat);
    }
    const sm = streetRibbon(streets, CULTURE_GROUND[cul] || [0.75, 0.7, 0.62], cul);
    if (sm) group.add(sm);
    {
      const cg = CULTURE_GROUND[cul] || [0.75, 0.7, 0.62];
      for (const pv of paved) {
        const pg = new THREE.PlaneGeometry(pv.w, pv.d);
        pg.rotateX(-Math.PI / 2);
        const n = pg.attributes.position.count;
        const ar = new Float32Array(n * 2),
          cc = new Float32Array(n * 3);
        const pt = Math.max(1, paveType(cul, 'plaza'));
        for (let i = 0; i < n; i++) {
          ar[i * 2] = 0;
          ar[i * 2 + 1] = pt;
          cc[i * 3] = lin(cg[0] * 0.97);
          cc[i * 3 + 1] = lin(cg[1] * 0.95);
          cc[i * 3 + 2] = lin(cg[2] * 0.92);
        }
        pg.setAttribute('aRoad', new THREE.BufferAttribute(ar, 2));
        pg.setAttribute('color', new THREE.BufferAttribute(cc, 3));
        const pm = new THREE.Mesh(pg, roadMat);
        pm.position.set(pv.x, 0.12, pv.z);
        pm.rotation.y = pv.ry;
        pm.receiveShadow = true;
        group.add(pm);
      }
    }
    for (const g of city.gates) addSignpost(group, city, g);
    city.streetsCache = streets;
    city.houses = houses;
    city.wallPoly = poly;
    city.layoutStyle = style;
    city.occ = occ;
    city.mainLmLocal = mainLm;
    city.collidersDone = true;
    if (window.__dbgOcc) {
      const h = [0, 0, 0, 0];
      for (let z = -R; z < R; z++) for (let x = -R; x < R; x++) if (inside(x, z, 0)) h[Math.min(3, occ.get(x, z))]++;
      window.__dbgOcc[city.id] = {
        DBG,
        h,
        streets: streets.length,
        kinds: streets.reduce((o, s2) => ((o[s2.kind] = (o[s2.kind] || 0) + 1), o), {}),
        count,
      };
    }
    return group;
  }
  // ================= VILLAGES =================
  function buildVillage(v) {
    if (v.r7) {
      // region 7 test: the village is rebuilt from the Crusader coast kit (region7.js)
      v.houses = [];
      return new THREE.Group();
    }
    const rng = W.rng(v.seed);
    const b = new B.Builder();
    b.rng = rng;
    b.setSurf(SURF.WALL[v.culture] || 'plaster');
    const g = new THREE.Group();
    const f = W.flats.find(f => f.ref === v);
    const h = f ? f.h : W.height(v.x, v.z);
    g.position.set(v.x, h, v.z);
    const occ = OccGrid(v.r + 4);
    const cul = v.culture;
    const first = !v.collidersDone;
    const faceRoad = Math.atan2(v.faceX - v.x, v.faceZ - v.z);
    const vh = [];
    v.houses = vh;
    if (v.type === 'nomad') {
      for (let k = 0; k < v.n; k++) {
        const a = (k / v.n) * Math.PI * 2 + rng(),
          rr = 4 + rng() * (v.r - 6);
        const x = Math.cos(a) * rr,
          z = Math.sin(a) * rr;
        if (!occ.circle(x, z, 3, 0, true)) continue;
        occ.circle(x, z, 2.6, 2);
        vh.push([x, z, 3.4, 3.4, 0, 'yurt']);
        B.yurt(b, x, z, 1.7 + rng() * 0.4, null);
        if (first) addCollider({ x: v.x + x, z: v.z + z, r: 2 });
      }
      b.push(0, 0, 0, rng() * 6);
      B.PROP.ovoo(b, rng);
      b.pop();
      b.push(v.r * 0.5, 0, -v.r * 0.3, rng());
      B.FURN.cart(b, rng);
      b.pop();
    } else {
      const lane = [];
      for (let t = -1; t <= 1; t += 0.25) lane.push([Math.sin(faceRoad) * t * v.r, Math.cos(faceRoad) * t * v.r]);
      if (v.type !== 'farm') occ.polyline(lane, 1.6, 1); // Caravan 0.6: the lane left no room for a farmstead's one house
      let n = 0;
      if (v.n >= 8) {
        const kinds =
          {
            byz: 'church',
            armenian: 'church',
            georgian: 'church',
            chinese: 'temple',
            song: 'temple',
            tibet: 'chorten',
            tarim: 'mosque',
            indian: 'hinduTemple',
            sea: 'wat',
          }[cul] || 'mosque';
        const x = Math.cos(faceRoad) * 6,
          z = -Math.sin(faceRoad) * 6;
        const sz = kinds === 'temple' ? [10, 12] : kinds === 'wat' ? [9, 12] : [9, 9];
        if (occ.rect(x, z, sz[0], sz[1], faceRoad, 0, true)) {
          occ.rect(x, z, sz[0], sz[1], faceRoad, 2);
          b.push(x, -0.05, z, faceRoad + Math.PI / 2);
          B.CIVIC[kinds](b, rng, cul);
          b.pop();
          vh.push([x, z, sz[0], sz[1], faceRoad, 'civic']);
          if (first) addCollider({ x: v.x + x, z: v.z + z, r: 5 });
        }
      }
      for (let t = 0; t < v.n * 12 && n < v.n; t++) {
        const a = rng() * Math.PI * 2,
          rr = (v.type === 'farm' ? 0 : 3) + rng() * (v.r - 4);
        const x = Math.cos(a) * rr,
          z = Math.sin(a) * rr;
        const w = 3.4 + rng() * 2.4,
          d = 3.4 + rng() * 2;
        const ry = faceRoad + (Math.round(rng() * 4) * Math.PI) / 2 + (rng() - 0.5) * 0.2;
        if (!occ.rect(x, z, w + 1.2, d + 1.2, ry, 0, true)) continue;
        occ.rect(x, z, w + 0.6, d + 0.6, ry, 2);
        b.push(x, -0.05, z, ry);
        B.house(b, cul, rng, '', w, d);
        b.pop();
        n++;
        vh.push([x, z, w, d, ry, 'house']);
        if (rng() < 0.5) {
          const fx = x + Math.sin(ry) * (d / 2 + 1.4),
            fz = z + Math.cos(ry) * (d / 2 + 1.4);
          if (occ.circle(fx, fz, 1.2, 0, true)) {
            b.push(fx, -0.05, fz, ry);
            B.FURN[B.pick(rng, ['hay', 'sacks', 'cart', 'crates'])](b, rng);
            b.pop();
            occ.circle(fx, fz, 1.2, 2);
          }
        }
      }
      const treeT =
        {
          byz: 'cypress',
          armenian: 'broad',
          georgian: 'broad',
          rum: 'poplar',
          arab: 'palm',
          persian: 'poplar',
          central: 'poplar',
          tarim: 'poplar',
          chinese: 'willow',
          song: 'bamboo',
          tibet: 'poplar',
          yemen: 'acacia',
          indian: v.lat < 20 ? 'coconut' : 'banyan',
          sea: 'coconut',
        }[cul] || 'broad';
      b.setSurf(null);
      const tg = B.treeGeo(v.lat < 33.5 && v.lat > 0 && (cul === 'arab' || cul === 'persian') ? 'palm' : treeT);
      for (let t = 0, k = 0; t < 60 && k < 3 + v.n / 2; t++) {
        const a = rng() * 6.28,
          rr = rng() * (v.r + 3);
        const x = Math.cos(a) * rr,
          z = Math.sin(a) * rr;
        if (!occ.circle(x, z, 1.3, 0, true)) continue;
        occ.circle(x, z, 1, 2);
        const s = 0.65 + rng() * 0.3;
        for (let q = 0; q < tg.pos.length; q += 3) {
          b.pos.push(x + tg.pos[q] * s, tg.pos[q + 1] * s - 0.1, z + tg.pos[q + 2] * s);
          b.col.push(tg.col[q], tg.col[q + 1], tg.col[q + 2]);
        }
        k++;
      }
    }
    if (v.walk && first) for (const hh of vh) addCollider({ x: v.x + hh[0], z: v.z + hh[1], r: Math.min(hh[2], hh[3]) / 2 + 0.35 }); // Caravan 0.3b: roadside villages can be walked into
    v.collidersDone = true;
    v.base = h - 0.05;
    if (b.empty) return g;
    const m = new THREE.Mesh(b.geometry(), bldMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.detail = 820;
    g.add(m);
    return g;
  }
  const C_DARK = 0x2a211c,
    C_TURQ = 0x2fa7a0;
  function polityColor(city) {
    const p = city.polity;
    const M = [
      ['Byzantine', 0x7a2a8a],
      ['Trebizond', 0x8a2a5a],
      ['Rûm', 0xb03a2a],
      ['Mamluk', 0xd8b04a],
      ['Golden Horde', 0xd8a82a],
      ['Chagatai', 0x3f8f4f],
      ['Yuan', 0xb02a1e],
      ['Song', 0x2a7a6a],
      ['Georgia', 0xe8e0d0],
      ['Cilicia', 0xc07a2a],
      ['Uyghur', 0x3a6a8a],
      ['Sakya', 0xa8352a],
      ['Contested', 0x8a7a5a],
    ];
    for (const [k, c] of M) if (p.includes(k)) return c;
    return 0x2c5fa8;
  }
  function buildCityLake(group, b, x, z, p, city) {
    let geo;
    if (p.crescent) {
      const sh = new THREE.Shape();
      sh.absarc(0, 0, p.r, Math.PI * 0.15, Math.PI * 1.85, false);
      sh.absarc(p.r * 0.45, 0, p.r * 0.72, Math.PI * 1.7, Math.PI * 0.3, true);
      geo = new THREE.ShapeGeometry(sh, 24);
      geo.rotateX(-Math.PI / 2);
    } else geo = polarDisc(p.r, p.r * 0.7, 6, 40);
    const m = new THREE.Mesh(geo, lakeMat);
    m.position.set(x, 0.12, z);
    group.add(m);
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      b.box(
        x + Math.cos(a) * p.r * (p.crescent ? 1.02 : 1.02),
        -0.2,
        z + Math.sin(a) * p.r * (p.crescent ? 1.02 : 0.72),
        1.4,
        0.45,
        0.7,
        0xb9b0a0,
        -a
      );
    }
    if (!p.crescent) {
      b.push(x + p.r * 0.2, 0, z, 0);
      B.PROP.pavilion(b, Math.random);
      b.pop();
      const tg = B.treeGeo('willow');
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        const tx = x + Math.cos(a) * (p.r + 2),
          tz = z + Math.sin(a) * (p.r * 0.7 + 2);
        for (let v = 0; v < tg.pos.length; v += 3) {
          b.pos.push(tx + tg.pos[v], tg.pos[v + 1], tz + tg.pos[v + 2]);
          b.col.push(tg.col[v], tg.col[v + 1], tg.col[v + 2]);
        }
      }
    }
    if (!city.collidersDone) addCollider({ x: city.x + x, z: city.z + z, r: p.r * 0.7 });
  }
  function buildHarbor(group, b, city, lm, firstBuild) {
    let ba = null,
      bh = 1e9;
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      const h = W.rawHeight(city.x + Math.cos(a) * (city.R + 16), city.z + Math.sin(a) * (city.R + 16));
      if (h < bh) {
        bh = h;
        ba = a;
      }
    }
    if (bh > -0.5) return;
    const cs = Math.cos(ba),
      sn = Math.sin(ba);
    const y0 = 1.0 - city.h;
    for (let d = city.R - 4; d < city.R + 22; d += 2) b.box(cs * d, y0 - 0.4 + Math.min(0, 0), sn * d, 3.2, 0.4, 2.1, 0x8a6a48, -ba + Math.PI / 2);
    for (let d = city.R + 2; d < city.R + 22; d += 4)
      for (const s of [-1, 1]) b.cyl(cs * d - sn * s * 1.6, -city.h - 2, sn * d + cs * s * 1.6, 0.18, 0.2, city.h + 2.6, 0x5e3d26, 5);
    const sb = new B.Builder();
    for (let k = 0; k < 3; k++) {
      const d = city.R + 9 + k * 8,
        side = k % 2 ? 1 : -1;
      sb.push(cs * d - sn * side * 6, -city.h + 0.1, sn * d + cs * side * 6, -ba + (side > 0 ? 0.15 : -0.15));
      B.ship(sb, lm.p.ship);
      sb.pop();
    }
    const sm = new THREE.Mesh(sb.geometry(), objMat);
    sm.castShadow = true;
    group.add(sm);
    if (firstBuild)
      poiList.push({ x: city.x + cs * (city.R + 10), z: city.z + sn * (city.R + 10), r: 20, name: lm.name, blurb: lm.blurb, city: city.name });
  }
  function textTexture(lines, w, h, bg) {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const g = cv.getContext('2d');
    g.fillStyle = bg || '#7a5534';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(40,24,12,.6)';
    g.lineWidth = 6;
    g.strokeRect(3, 3, w - 6, h - 6);
    for (let k = 0; k < 6; k++) {
      g.fillStyle = 'rgba(0,0,0,.06)';
      g.fillRect(0, (k * h) / 6 + 4, w, 2);
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach((ln, i) => {
      g.fillStyle = ln.c || '#f6ead2';
      g.font = ln.f;
      g.fillText(ln.t, w / 2, ln.y * h);
    });
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }
  const postGeo = new THREE.CylinderGeometry(0.12, 0.14, 3.2, 6).translate(0, 1.6, 0);
  const signPostMat = new THREE.MeshLambertMaterial({ color: 0x5e3d26 });
  function addSignpost(group, city, g) {
    const P = W.P;
    const i = g.sign;
    const e = W.edges[g.edge];
    const i1 = Math.min(e.start + e.n - 1, i + 1),
      i0 = Math.max(e.start, i - 1);
    let tx = P.X[i1] - P.X[i0],
      tz = P.Z[i1] - P.Z[i0];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    const awayX = P.X[i] - city.x,
      awayZ = P.Z[i] - city.z;
    if (tx * awayX + tz * awayZ < 0) {
      tx = -tx;
      tz = -tz;
    }
    const sx = P.X[i] + tz * 3.8,
      sz = P.Z[i] - tx * 3.8;
    const h = W.walkHeight(sx, sz);
    const other = W.cityById[g.other];
    const holder = new THREE.Group();
    holder.position.set(sx - city.x, h - city.h, sz - city.z);
    holder.rotation.y = Math.atan2(tx, tz);
    const post = new THREE.Mesh(postGeo, signPostMat);
    post.castShadow = true;
    holder.add(post);
    const front = textTexture(
      [
        { t: '\u2191 ' + other.name.replace(/ \(.*\)/, ''), f: 'bold 46px Georgia, serif', y: 0.36 },
        { t: `${mi(g.km)} mi ${g.dir}`, f: 'italic 30px Georgia, serif', y: 0.74, c: '#e9d6ad' },
      ],
      512,
      160
    );
    const back = textTexture(
      [
        { t: city.name, f: 'bold 46px Georgia, serif', y: 0.42 },
        { t: city.polity.split('(')[0].trim(), f: 'italic 26px Georgia, serif', y: 0.78, c: '#e9d6ad' },
      ],
      512,
      160,
      '#6b4a2e'
    );
    const pg = new THREE.PlaneGeometry(3.2, 1.0);
    const mf = new THREE.Mesh(pg, new THREE.MeshLambertMaterial({ map: front }));
    mf.position.set(0, 2.75, -0.05);
    mf.rotation.y = Math.PI;
    holder.add(mf);
    const mb = new THREE.Mesh(pg, new THREE.MeshLambertMaterial({ map: back }));
    mb.position.set(0, 2.75, 0.05);
    holder.add(mb);
    group.add(holder);
    if (!city.collidersDone) addCollider({ x: sx, z: sz, r: 0.4 });
  }
  // Caravan 0.6: remove a lower-priority placement that a landmark needs the ground for
  function evict(o) {
    W.unreserve(o);
    const it = o.ref;
    if (o.kind === 'prop') {
      const j = it.bucket.indexOf(it);
      if (j >= 0) it.bucket.splice(j, 1);
      W.removeFlat(it.flat);
      for (const c of it.cols) removeCol(c);
    } else if (o.prio === W.PRIO.village && !o.ref.walk) {
      const v = it;
      v.dead = true;
      W.removeFlat(v.flat);
      const j = sites.findIndex(s => s.v === v);
      if (j >= 0) sites.splice(j, 1);
      const k = W.villages.indexOf(v);
      if (k >= 0) W.villages.splice(k, 1);
    }
  }
  function planRouteLandmarks() {
    HK.evict = evict;
    const P = W.P;
    const extra = HK.extraLandmarks ? HK.extraLandmarks() : []; // Caravan 0.3: caravanserais along the roads (with their road sample already chosen)
    for (const lm of LANDMARKS.concat(extra)) {
      if (lm.city) continue;
      const [tx, tz] = lm.pi !== undefined ? [P.X[lm.pi], P.Z[lm.pi]] : W.toWorld(lm.lon, lm.lat);
      let bi = 0,
        bd = 1e18;
      if (lm.pi !== undefined) bi = lm.pi;
      else
        for (let i = 0; i < P.n; i++) {
          const d = (P.X[i] - tx) ** 2 + (P.Z[i] - tz) ** 2;
          if (d < bd) {
            bd = d;
            bi = i;
          }
        }
      const e = W.edges[P.E[bi]];
      // slide out of city zones
      const inCity = i => W.cities.some(c => Math.hypot(P.X[i] - c.x, P.Z[i] - c.z) < c.R + 34);
      let i = bi,
        guard = 0;
      if (inCity(i)) {
        const A = W.cityById[e.a],
          Bc = W.cityById[e.b];
        const dirSign = Math.hypot(P.X[i] - A.x, P.Z[i] - A.z) < Math.hypot(P.X[i] - Bc.x, P.Z[i] - Bc.z) ? 1 : -1;
        while (inCity(i) && guard++ < 400) {
          const ni = i + dirSign;
          if (ni < e.start || ni >= e.start + e.n) break;
          i = ni;
        }
      }
      const i1 = Math.min(e.start + e.n - 1, i + 1),
        i0 = Math.max(e.start, i - 1);
      let ux = P.X[i1] - P.X[i0],
        uz = P.Z[i1] - P.Z[i0];
      const ul = Math.hypot(ux, uz) || 1;
      ux /= ul;
      uz /= ul;
      const scratch = new B.Builder();
      const res = B.LM[lm.type](scratch, lm.p || {}, W.rng(3), 'central');
      let fp = res.r || 0;
      if (res.colliders) for (const c of res.colliders) fp = Math.max(fp, c.seg ? 6 : Math.hypot(c.c[0], c.c[1]) + c.r);
      if (res.fp) fp = res.fp;
      let site;
      if (res.onRoad) {
        site = { x: P.X[i], z: P.Z[i], ry: Math.atan2(ux, uz) + Math.PI / 2, lm, res };
        // gate builder spans local x across the road: rotate so local x is perpendicular to road
        site.ry = Math.atan2(ux, uz);
      } else if (res.none) {
        site = { x: P.X[i], z: P.Z[i], ry: 0, lm, res, label: true };
      } else {
        let side = (tx - P.X[i]) * -uz + (tz - P.Z[i]) * ux >= 0 ? 1 : -1;
        if (lm.side) side = lm.side;
        const isCliff = lm.type === 'caves' || lm.type === 'bamiyan';
        const off = isCliff ? 30 : fp + 11; // Caravan 0.6: was fp + 8, the pad now reaches the road shoulder
        // Caravan 0.6: also keep the footprint out of river channels (Giza and Karnak sat in the Nile's carve); try further out
        let first = null;
        for (let tries = 0; tries < 4; tries++) {
          const o2 = tries < 2 ? off : off + fp * 0.8;
          const sx = P.X[i] + -uz * side * o2,
            sz = P.Z[i] + ux * side * o2;
          const q = W.pathQuery(sx, sz);
          const rq = W.riverQuery(sx, sz);
          const cand = { x: sx, z: sz, ry: Math.atan2(P.X[i] - sx, P.Z[i] - sz), lm, res };
          if (!first) first = cand;
          if (q.d > o2 - 4 && !(rq.i >= 0 && rq.d < rq.hw + fp + 3)) {
            site = cand;
            break;
          }
          side = -side;
        }
        if (!site) site = first;
      }
      site.kind = 'lm';
      site.built = false;
      site.group = null;
      site.fp = fp;
      // Caravan 0.6: the shared placement map. A landmark that would sit on another landmark is skipped; props and villages
      // under its footprint give way to it (landmarks outrank them).
      if (!res.none && !res.onRoad) {
        const bl = W.blockers(site.x, site.z, fp, W.PRIO.landmark, 2);
        if (bl.length && !lm.hist && lm.type === 'caravanserai') {
          (W.skipped = W.skipped || []).push({
            name: lm.name,
            by: bl.map(o => o.kind + ':' + (o.ref.lm ? o.ref.lm.name : '')),
            d: Math.round(Math.hypot(bl[0].x - site.x, bl[0].z - site.z)),
          });
          continue;
        }
      }
      if (!res.none) {
        site.occ = W.reserve(site.x, site.z, fp, W.PRIO.landmark, lm.type, site);
        for (const o of W.blockers(site.x, site.z, fp, 0, 3)) if (o.prio < W.PRIO.landmark) evict(o);
      }
      sites.push(site);
      if (lm.type === 'caravanserai' && HK.onSerai) HK.onSerai(site, i);
      poiList.push({ x: site.x, z: site.z, r: Math.max(30, fp + 22), name: lm.name, blurb: lm.blurb });
      if (!res.none) addLocalColliders(res, site.x, site.z, site.ry);
      if (!res.none && !res.onRoad) {
        // Caravan 0.6: the pad covers the whole footprint (was 0.85 fp + 2, max 40)
        const pr = Math.min(fp + 1.5, 60),
          f = W.addFlat(site.x, site.z, pr, 18);
        const nc = W.nearestCity(site.x, site.z);
        if (nc.d < nc.c.R + pr + 18) f.h = nc.c.h; // a landmark beside its city (Angkor Wat, the Plain of Pagan) stands on the city's level
      }
    }
    for (const br of W.bridges) if (br.name) poiList.push({ x: br.x, z: br.z, r: 26, name: br.name, blurb: br.blurb });
    for (const L of W.lakes) poiList.push({ x: L.x, z: L.z, r: Math.max(L.rxw, L.ryw) + 30, name: L.name, blurb: 'A lake on the road.', soft: true });
  }
  // Caravan 0.6: the stone parts of a road gate (piers and wing walls) stand on the road's level; where the ground beside the
  // road drops away they get footings down to it.
  function lmFootings(site) {
    if (site.footings) return site.footings;
    site.footings = [];
    if (site.lm.type !== 'gate') return site.footings;
    const base = lmBase(site),
      cs = Math.cos(site.ry),
      sn = Math.sin(site.ry);
    const parts =
      site.lm.p && site.lm.p.faces
        ? [
            [-10, 0, 14, 2.6],
            [10, 0, 14, 2.6],
          ]
        : [
            [-3.4, 0, 2, 3],
            [3.4, 0, 2, 3],
            [-6.5, 0, 4.5, 2.2],
            [6.5, 0, 4.5, 2.2],
          ];
    for (const [lx, lz, w, d] of parts) {
      const x = site.x + lx * cs + lz * sn,
        z = site.z - lx * sn + lz * cs;
      let mn = 1e9;
      for (const u of [-0.5, 0, 0.5])
        for (const v of [-0.5, 0.5]) {
          const px = lx + u * w,
            pz = lz + v * d;
          mn = Math.min(mn, W.meshHeight(site.x + px * cs + pz * sn, site.z - px * sn + pz * cs));
        }
      site.footings.push({ lx, lz, w, d, x, z, base, foot: Math.max(0, base - mn + 0.2) });
    }
    return site.footings;
  }
  function lmBase(site) {
    return W.height(site.x, site.z) - 0.2;
  }
  function buildLmSite(site) {
    if (site.label) return null;
    const g = new THREE.Group();
    g.position.set(site.x, lmBase(site), site.z);
    const b = new B.Builder();
    b.rng = W.rng(17);
    b.setSurf('stoneWarm');
    b.push(0, 0, 0, site.ry);
    B.LM[site.lm.type](b, site.lm.p || {}, W.rng(11), 'central');
    for (const pt of lmFootings(site)) if (pt.foot > 0.05) b.box(pt.lx, -pt.foot, pt.lz, pt.w + 0.3, pt.foot + 0.25, pt.d + 0.3, 0x8f8270); // Caravan 0.6: footings down to the ground
    b.pop();
    // ground skirt for cliffs on slopes
    const m = new THREE.Mesh(b.geometry(), bldMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.detail = 820;
    g.add(m);
    return g;
  }
  function buildSiteSync(s) {
    PROF.n('site');
    s.group = s.kind === 'city' ? buildCitySite(s) : s.kind === 'village' ? buildVillage(s.v) : buildLmSite(s);
    s.gen = null;
    s.built = true;
    if (s.group) {
      scene.add(s.group);
      GFX.siteBuilt(s);
    }
  }
  function updateSites(px, pz) {
    const t0 = performance.now();
    for (const s of sites)
      if (s.gen) {
        // continue a city being built across frames
        let r;
        do {
          r = s.gen.next();
        } while (!r.done && performance.now() - t0 < 6);
        PROF.n('sitePart');
        if (r.done) {
          s.group = r.value;
          s.gen = null;
          s.built = true;
          scene.add(s.group);
          GFX.siteBuilt(s);
        }
        return;
      }
    for (const s of sites) {
      const d = Math.hypot(s.x - px, s.z - pz);
      if (!s.built && d < (s.kind === 'village' ? 900 : 1500)) {
        if (s.kind === 'city') {
          s.gen = cityGen(s);
          return;
        }
        buildSiteSync(s);
        if (performance.now() - t0 > 4) return;
      } else if (s.built && d > (s.kind === 'village' ? 1050 : 1750)) {
        if (s.group) {
          GFX.siteGone(s);
          scene.remove(s.group);
          s.group.traverse(o => {
            if (o.geometry && o.geometry !== postGeo && !o.geometry.userData.shared) o.geometry.dispose();
            if (o.material && o.material.map) {
              o.material.map.dispose();
              o.material.dispose();
            }
          });
        }
        s.group = null;
        s.built = false;
      }
    }
  }

  // ---------- clouds ----------
  const clouds = [];
  function buildClouds() {
    const mat = GFX.cloudMat;
    const sph = new THREE.SphereGeometry(1, 12, 8);
    const geos = [];
    for (let v = 0; v < 5; v++) {
      const rng = W.rng(v + 50);
      const parts = [];
      const n = 5 + v;
      for (let k = 0; k < n; k++) {
        const r = 8 + rng() * 7;
        const g = sph.clone();
        g.scale(r * 1.3, r * 0.7, r);
        const cx = (k - n / 2) * 9 + rng() * 5;
        g.translate(cx, r * 0.25 - Math.abs(cx) * 0.08, (rng() - 0.5) * 10);
        parts.push(g);
      }
      // flat bottom
      const pos = [];
      const nor = [];
      for (const g of parts) {
        const p = g.attributes.position.array,
          nn = g.attributes.normal.array;
        for (let i = 0; i < p.length; i += 3) {
          pos.push(p[i], Math.max(p[i + 1], -1), p[i + 2]);
          nor.push(nn[i], nn[i + 1], nn[i + 2]);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      let off = 0;
      const idx = [];
      for (const g of parts) {
        for (const i of g.index.array) idx.push(i + off);
        off += g.attributes.position.count;
      }
      geo.setIndex(idx);
      geos.push(geo);
    }
    for (let k = 0; k < 140; k++) {
      const m = new THREE.Mesh(geos[k % 5], mat);
      const a = Math.random() * Math.PI * 2,
        r = 250 + Math.sqrt(Math.random()) * 1350;
      const low = k % 3 === 2;
      m.userData = { ox: Math.cos(a) * r, oz: Math.sin(a) * r, cov: Math.random(), sp: low ? 1.5 : 1 };
      m.position.y = low ? 330 + Math.random() * 120 : 560 + Math.random() * 320;
      const sc = low ? 1.2 + Math.random() * 1.1 : 2.2 + Math.random() * 2.2;
      m.scale.set(sc * (1 + Math.random() * 0.5), sc * (0.8 + Math.random() * 0.4), sc);
      m.rotation.y = Math.random() * 6;
      scene.add(m);
      clouds.push(m);
    }
  }
  let cloudDrift = 0;
  function updateClouds(px, pz, dt) {
    if (!clouds.length) return;
    cloudDrift += dt * 2.2;
    const cov = GFX.cloudCover === undefined ? 0.55 : GFX.cloudCover;
    for (let k = 0; k < clouds.length; k++) {
      const c = clouds[k];
      c.visible = k < Q.clouds && c.userData.cov < cov;
      if (!c.visible) continue;
      let x = c.userData.ox + cloudDrift * c.userData.sp,
        z = c.userData.oz;
      x = ((((x + 1500) % 3000) + 3000) % 3000) - 1500;
      c.position.x = px + x;
      c.position.z = pz + z;
    }
  }

  function setQuality(name) {
    if (!QUALITY[name]) return;
    qName = name;
    Q = QUALITY[name];
    SURF.set(undefined, name !== 'low');
    try {
      localStorage.setItem('silkroad_quality', name);
    } catch (e) {}
    if (RS.mode === 'auto') RS.scale = Q.rs0; // 0.1.3: dynamic resolution starts again from the preset's own scale
    applyView();
    sun.castShadow = Q.shadow > 0;
    if (Q.shadow) {
      sun.shadow.mapSize.set(shSize(Q.shadow), shSize(Q.shadow));
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
    VIEW = Q.view;
    if (GFX.setQuality) GFX.setQuality();
    for (const [k, c] of chunks) {
      disposeChunk(c);
      chunks.delete(k);
    }
    updateChunks(player.x, player.z, 0, 400);
    document.querySelectorAll('#pm-gfx button').forEach(b => b.classList.toggle('on', b.dataset.q === name));
  }
  // ---------- player ----------
  const player = { x: 0, z: 0, y: 5, yaw: 0, pitch: 0, vy: 0, jy: 0, bob: 0, auto: false, autoTarget: null, moving: false };
  const keys = {};
  let started = false,
    mapOpen = false,
    paused = true;
  let EYE = 1.62;
  HK.setEye = v => {
    EYE = v;
  };
  function placeAtCity(id) {
    const c = W.cityById[id];
    player.x = c.x;
    player.z = c.z;
    const g = c.gates[0];
    player.yaw = g ? Math.atan2(-(g.gx - c.x), -(g.gz - c.z)) : 0;
    player.pitch = 0;
    player.y = W.walkHeight(player.x, player.z) + EYE;
  }
  function allowed(x, z) {
    if (HK.noclip) return true; // v20 admin
    const q = W.pathQuery(x, z);
    let ok = q.i >= 0 && q.d <= 21;
    if (!ok) {
      const nc = W.nearestCity(x, z);
      ok = nc.d <= nc.c.R + 3;
    }
    if (!ok && HK.allowExtra && HK.allowExtra(x, z)) ok = true; // Caravan 0.3: caravanserai courtyards and the camp
    if (!ok) return false;
    if (HK.allowed && !HK.allowed(x, z)) return false;
    if (W.bridgeAt(x, z) > -1e8) return true;
    const h = W.height(x, z);
    const o = W.OUT;
    if (o.sea > 0.5 && h < -0.4) return false;
    if (o.lake > 0.5 && h < o.lakeLevel - 0.6) return false;
    return true;
  }
  function updatePlayer(dt) {
    let mx = 0,
      mz = 0;
    if (keys.KeyW || keys.ArrowUp) mz += 1;
    if (keys.KeyS || keys.ArrowDown) mz -= 1;
    if (keys.KeyA) mx -= 1;
    if (keys.KeyD) mx += 1;
    if (keys.ArrowLeft) player.yaw += dt * 1.8;
    if (keys.ArrowRight) player.yaw -= dt * 1.8;
    if ((HK.frozen && HK.frozen()) || pauseOpen()) {
      player.moving = false;
      setCam(dt);
      return;
    }
    const sp = ((keys.ShiftLeft || keys.ShiftRight) && !HK.noSprint ? W.SPRINT : W.WALK) * (HK.speedMul ? HK.speedMul() : 1);
    let dx = 0,
      dz = 0;
    const fx = -Math.sin(player.yaw),
      fz = -Math.cos(player.yaw),
      rx = Math.cos(player.yaw),
      rz = -Math.sin(player.yaw);
    if (mx || mz) {
      player.auto = false;
      dx = fx * mz + rx * mx;
      dz = fz * mz + rz * mx;
      const l = Math.hypot(dx, dz);
      dx /= l;
      dz /= l;
    } else if (player.auto) {
      const d = autoDir();
      if (d) {
        dx = d[0];
        dz = d[1];
      } else player.auto = false;
    }
    const moving = dx || dz;
    player.moving = !!moving;
    if (moving) {
      const step = sp * dt;
      let nx = player.x + dx * step,
        nz = player.z + dz * step;
      if (allowed(nx, nz)) {
        player.x = nx;
        player.z = nz;
      } else if (allowed(nx, player.z)) player.x = nx;
      else if (allowed(player.x, nz)) player.z = nz;
      resolveCollisions(player);
      player.bob += step * 1.1;
      if (HK.moved) HK.moved(step);
    }
    // v20: jumping (Space)
    if (player.jy > 0 || player.vy > 0) {
      player.vy -= 17 * dt;
      player.jy += player.vy * dt;
      if (player.jy <= 0) {
        player.jy = 0;
        player.vy = 0;
        if (HK.landed) HK.landed();
      }
    }
    const gy = W.walkHeight(player.x, player.z) + EYE + (moving && !player.jy ? Math.sin(player.bob) * 0.06 : 0) + player.jy;
    player.y = player.jy > 0 ? gy : lerp(player.y, gy, 1 - Math.exp(-dt * 14));
    if (player.y < gy - 1.5) player.y = gy - 1.5;
    setCam(dt);
  }
  // v20: the camera; HK.viewFrame may move it behind the player (third person)
  function setCam(dt) {
    camera.position.set(player.x, player.y, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    if (HK.viewFrame) HK.viewFrame(dt || 0);
    if (window.SQUARE_KIT) window.SQUARE_KIT.frame(player, dt || 0);
    if (window.KITS) KITS.frame(player, dt || 0, RIM_U.uNight.value);
  }
  function jump() {
    if (player.jy > 0 || player.vy > 0 || (HK.frozen && HK.frozen()) || pauseOpen() || (HK.canJump && !HK.canJump())) return;
    player.vy = 5.6;
    player.jy = 0.001;
  }
  function autoDir() {
    const P = W.P;
    const t = player.autoTarget;
    if (!t) return null;
    const tc = W.cityById[t.city];
    if (Math.hypot(tc.x - player.x, tc.z - player.z) < 4) {
      player.autoTarget = null;
      selected = null;
      updateTarget();
      renderCross();
      return null;
    }
    const q = W.pathQuery(player.x, player.z);
    const inStart = t.from && Math.hypot(W.cityById[t.from].x - player.x, W.cityById[t.from].z - player.z) < W.cityById[t.from].R + 6;
    let gx, gz;
    const e = W.edges[t.edge];
    if (q.i >= 0 && P.E[q.i] === t.edge && !inStart) {
      const dir = e.b === t.city ? 1 : -1;
      let j = q.i + dir * 5;
      j = clamp(j, e.start, e.start + e.n - 1);
      gx = P.X[j];
      gz = P.Z[j];
    } else {
      // head to the nearest point of the edge, a bit along toward target
      let bi = e.start,
        bd = 1e18;
      for (let j = e.start; j < e.start + e.n; j += 2) {
        const d = (P.X[j] - player.x) ** 2 + (P.Z[j] - player.z) ** 2;
        if (d < bd) {
          bd = d;
          bi = j;
        }
      }
      const dir = e.b === t.city ? 1 : -1;
      const j = clamp(bi + dir * 6, e.start, e.start + e.n - 1);
      gx = P.X[j];
      gz = P.Z[j];
    }
    const dx = gx - player.x,
      dz = gz - player.z;
    const l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }

  // ---------- input ----------
  document.addEventListener('keydown', e => {
    if (!started || window.__combatOn) return;
    if (pauseOpen()) {
      if (e.code === 'KeyP' || e.code === 'Escape') closePause();
      return;
    }
    if (HK.keydown && HK.keydown(e)) {
      e.preventDefault();
      return;
    }
    if (e.code === 'KeyP' && !mapOpen) {
      openPause();
      return;
    }
    if (e.code === 'KeyL' && started) {
      GFX.setTime(GFX.getTime() + 0.125);
      showToast('Time of day', GFX.timeName());
      return;
    }
    if (HK.adminKey && HK.adminKey(e)) {
      e.preventDefault();
      return;
    }
    if (e.code === 'KeyN') {
      mmZoom = (mmZoom + 1) % 4;
      $('minimap').classList.toggle('off', mmZoom === 3);
      return;
    }
    keys[e.code] = true;
    if (e.code === 'KeyM') {
      toggleMap();
      e.preventDefault();
    }
    if (e.code === 'Escape' && mapOpen) toggleMap(false);
    if (mapOpen) return;
    if (e.code === 'KeyF') startAuto();
    if (e.code === 'KeyH') $('help').classList.toggle('show');
    if (/^Digit[1-9]$/.test(e.code)) chooseRoad(+e.code.slice(5) - 1);
    if (e.code === 'Space') jump();
    if (e.code === 'KeyV' && HK.toggleView) HK.toggleView();
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  });
  document.addEventListener('keyup', e => {
    keys[e.code] = false;
  });
  window.addEventListener('blur', () => {
    for (const k in keys) keys[k] = false;
  });
  let dragLook = false,
    lastMX = 0,
    lastMY = 0;
  canvas.addEventListener('mousedown', e => {
    if (!started || mapOpen || pauseOpen() || (HK.frozen && HK.frozen())) return;
    if (document.pointerLockElement !== canvas) {
      tryLock();
      dragLook = true;
      lastMX = e.clientX;
      lastMY = e.clientY;
    }
  });
  window.addEventListener('mouseup', () => {
    dragLook = false;
  });
  document.addEventListener('mousemove', e => {
    if (!started || mapOpen || window.__combatOn || (HK.uiOpen && HK.uiOpen())) return;
    let dx = 0,
      dy = 0;
    if (document.pointerLockElement === canvas) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (dragLook) {
      dx = e.clientX - lastMX;
      dy = e.clientY - lastMY;
      lastMX = e.clientX;
      lastMY = e.clientY;
    } else return;
    player.yaw -= dx * 0.0022;
    player.pitch = clamp(player.pitch - dy * 0.0022, -1.35, 1.35);
  });
  function tryLock() {
    try {
      const p = canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
  }
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    if (locked) {
      $('pause').classList.remove('show');
      pauseDismissed = false;
    } else if (started && !mapOpen && pauseWanted && !pauseDismissed && !window.__combatOn && !(HK.uiOpen && HK.uiOpen())) openPause();
  });
  let pauseWanted = false,
    pauseDismissed = false;
  const pauseOpen = () => $('pause').classList.contains('show');
  function openPause() {
    if (window.SOUND) SOUND.emit('pause.open');
    if (document.pointerLockElement) document.exitPointerLock();
    for (const k in keys) keys[k] = false;
    player.auto = false;
    $('pm-confirm').classList.remove('show');
    $('pause').classList.add('show');
    document.querySelectorAll('#pm-gfx button').forEach(b => b.classList.toggle('on', b.dataset.q === qName));
  }
  function closePause() {
    if (window.SOUND) SOUND.emit('pause.close');
    $('pause').classList.remove('show');
    pauseDismissed = true;
    tryLock();
  }

  // ---------- HUD ----------
  let currentCity = null,
    selected = null;
  const visited = new Set();
  const bannerEl = $('banner'),
    toastEl = $('toast'),
    crossEl = $('cross'),
    locEl = $('loc'),
    compEl = $('compass');
  let bannerTimer = 0,
    toastTimer = 0;
  function showBanner(c) {
    $('b-name').textContent = c.name;
    $('b-polity').textContent = c.polity + ' · 1272';
    $('b-modern').textContent = 'Today: ' + c.modern;
    $('b-blurb').textContent = c.blurb;
    bannerEl.classList.add('show');
    bannerTimer = 9;
  }
  function showToast(name, blurb, sub) {
    $('t-name').textContent = name;
    $('t-blurb').textContent = (blurb || '').replace(/<[^>]+>/g, '');
    $('t-sub').textContent = sub || 'Landmark';
    toastEl.classList.add('show');
    toastTimer = 9;
  }
  function renderCross() {
    if (!currentCity) {
      crossEl.classList.remove('show');
      return;
    }
    const c = currentCity;
    let html = `<div class="ct">Crossroads of ${c.name}</div><div class="cs">Choose your next road</div>`;
    c.gates.forEach((g, k) => {
      const o = W.cityById[g.other];
      const sel = selected && selected.edge === g.edge;
      const secs = Math.round(W.edges[g.edge].len / W.WALK);
      const extra = HK.roadInfo ? HK.roadInfo(c, g) : null;
      html += `<div class="road${sel ? ' sel' : ''}" data-k="${k}"><span class="key">${k + 1}</span><span class="dot" style="background:${ROUTE_GROUPS[g.group].color}"></span><span class="rn">${o.name}${visited.has(o.id) ? ' <i>✓</i>' : ''}</span><span class="rd">${extra || `${mi(g.km)} mi ${g.dir} · ~${Math.max(1, Math.round(g.km / 30))} days by caravan · ${secs}s walk`}</span></div>`;
    });
    html += `<div class="hint">${selected ? 'Press <b>F</b> to follow the road, or walk out through the gate' : 'Press a number to choose a road'}</div>`;
    crossEl.innerHTML = html;
    crossEl.classList.add('show');
    crossEl.querySelectorAll('.road').forEach(el => (el.onclick = () => chooseRoad(+el.dataset.k)));
  }
  function chooseRoad(k) {
    if (!currentCity) return;
    const g = currentCity.gates[k];
    if (!g) return;
    selected = { edge: g.edge, city: g.other, from: currentCity.id };
    renderCross();
    updateTarget();
  }
  function startAuto() {
    if (selected) {
      player.autoTarget = selected;
      player.auto = true;
      return;
    }
    // on a road: pick the endpoint we're facing
    const q = W.pathQuery(player.x, player.z);
    if (q.i < 0) return;
    const e = W.edges[W.P.E[q.i]];
    const fx = -Math.sin(player.yaw),
      fz = -Math.cos(player.yaw);
    const A = W.cityById[e.a],
      Bc = W.cityById[e.b];
    const dA = (A.x - player.x) * fx + (A.z - player.z) * fz,
      dB = (Bc.x - player.x) * fx + (Bc.z - player.z) * fz;
    const tgt = dB > dA ? Bc : A;
    selected = { edge: e.id, city: tgt.id, from: null };
    player.autoTarget = selected;
    player.auto = true;
    updateTarget();
  }
  function updateTarget() {
    const el = $('target');
    if (!selected) {
      el.classList.remove('show');
      return;
    }
    el.innerHTML = `Heading to <b>${W.cityById[selected.city].name}</b>${player.auto ? ' · following the road' : ''}`;
    el.classList.add('show');
  }
  let hudTimer = 0,
    lastEdge = -1;
  function updateHUD(dt) {
    bannerTimer -= dt;
    if (bannerTimer < 0) bannerEl.classList.remove('show');
    toastTimer -= dt;
    if (toastTimer < 0) toastEl.classList.remove('show');
    hudTimer -= dt;
    // compass
    const yawDeg = ((-player.yaw * 180) / Math.PI) % 360;
    let html = '';
    const marks = [
      ['N', 0],
      ['NE', 45],
      ['E', 90],
      ['SE', 135],
      ['S', 180],
      ['SW', 225],
      ['W', 270],
      ['NW', 315],
    ];
    for (const [l, a] of marks) {
      let d = ((a - yawDeg + 540) % 360) - 180;
      if (Math.abs(d) < 75) html += `<span class="cm${l.length === 1 ? ' big' : ''}" style="left:${50 + (d / 75) * 50}%">${l}</span>`;
    }
    if (selected) {
      const tc = W.cityById[selected.city];
      let tx = tc.x,
        tz = tc.z;
      const q = W.pathQuery(player.x, player.z);
      if (currentCity && currentCity.id === selected.from) {
        const g = currentCity.gates.find(g => g.edge === selected.edge);
        if (g) {
          tx = W.P.X[g.exitI];
          tz = W.P.Z[g.exitI];
        }
      } else if (q.i >= 0 && W.P.E[q.i] === selected.edge) {
        const e = W.edges[selected.edge];
        const dir = e.b === selected.city ? 1 : -1;
        const j = clamp(q.i + dir * 30, e.start, e.start + e.n - 1);
        tx = W.P.X[j];
        tz = W.P.Z[j];
      }
      const ang = (Math.atan2(tx - player.x, -(tz - player.z)) * 180) / Math.PI;
      let d = ((ang - yawDeg + 540) % 360) - 180;
      html += `<span class="tgt" style="left:${50 + (clamp(d, -75, 75) / 75) * 50}%">◆</span>`;
    }
    if (HK.compassMarks)
      for (const m of HK.compassMarks()) {
        const ang = (Math.atan2(m.x - player.x, -(m.z - player.z)) * 180) / Math.PI;
        const d = ((ang - yawDeg + 540) % 360) - 180;
        html += `<span class="tgt" style="left:${50 + (clamp(d, -75, 75) / 75) * 50}%;color:${m.c}">${m.t}</span>`;
      }
    compEl.innerHTML = html;
    if (hudTimer > 0) return;
    hudTimer = 0.25;
    // location
    const nc = W.nearestCity(player.x, player.z);
    const inCity = nc.d < nc.c.R + 3 ? nc.c : null;
    if (inCity !== currentCity) {
      if (inCity) {
        visited.add(inCity.id);
        showBanner(inCity);
        if (selected && selected.city === inCity.id && !player.auto) {
          selected = null;
          updateTarget();
        }
      }
      if (currentCity && window.SOUND) SOUND.emit('city.leave:' + currentCity.culture, { id: currentCity.id });
      if (inCity && window.SOUND) SOUND.emit('city.enter:' + inCity.culture, { id: inCity.id }); // Caravan 0.1 sound hooks
      currentCity = inCity;
      renderCross();
      if (HK.onCity) HK.onCity(inCity);
    }
    if (inCity) locEl.innerHTML = `<b>${inCity.name}</b><span>${inCity.polity}</span>`;
    else {
      const q = W.pathQuery(player.x, player.z);
      if (q.i >= 0) {
        const e = W.edges[W.P.E[q.i]];
        const t = W.P.T[q.i];
        const A = W.cityById[e.a],
          Bc = W.cityById[e.b];
        locEl.innerHTML = `<b>${ROUTE_GROUPS[e.group].name}</b><span>${A.name} ${mi(e.km * t)} mi · ${Bc.name} ${mi(e.km * (1 - t))} mi</span><span class="pol">${(t < 0.5 ? A : Bc).polity}</span>`;
        if (e.id !== lastEdge) {
          lastEdge = e.id;
        }
      }
    }
    $('visited').textContent = `Cities visited: ${visited.size} / ${W.cities.length}`;
    // points of interest
    for (const p of poiList) {
      const d = Math.hypot(p.x - player.x, p.z - player.z);
      if (!p.shown && d < p.r) {
        p.shown = true;
        if (!p.soft || !inCity) showToast(p.name, p.blurb, p.soft ? 'Lake' : p.city ? 'Landmark · ' + p.city : 'Landmark');
        break;
      }
    }
    // Caravan 0.2: altitude bands and passes (sound hooks; a toast at the top of a pass)
    {
      const gy = player.y - EYE;
      const band = gy < 60 ? 'lowland' : gy < 150 ? 'upland' : gy < 250 ? 'highland' : 'high';
      if (band !== ALT.band) {
        if (ALT.band && window.SOUND) SOUND.emit('terrain.altitude:' + band, { y: Math.round(gy) });
        ALT.band = band;
      }
      if (!inCity)
        for (const ps of W.passes) {
          const d = Math.hypot(ps.x - player.x, ps.z - player.z);
          if (d < 45 && ALT.pass !== ps) {
            ALT.pass = ps;
            const A = W.cityById[ps.a],
              Bc = W.cityById[ps.b];
            if (window.SOUND) SOUND.emit('road.pass:' + (ps.name || ps.a + '-' + ps.b), { rise: ps.rise });
            if (!ps.shown) {
              ps.shown = true;
              showToast(
                ps.name || 'The top of the pass',
                (ps.blurb ? ps.blurb + ' ' : '') +
                  `The highest point of the road between ${A.name} and ${Bc.name}, high above ${W.cityById[ps.low].name}.`,
                'Pass'
              );
            }
            break;
          }
          if (ALT.pass === ps && d > 120) ALT.pass = null;
        }
    }
    // crossing a river bridge
    const bh = W.bridgeAt(player.x, player.z);
    if (bh > -1e8) {
      const br = W.bridges.find(b => Math.hypot(b.x - player.x, b.z - player.z) < b.half + 2);
      if (br && !br.name && !br.shown) {
        br.shown = true;
        showToast('Crossing the ' + br.river, 'A bridge carries the caravan road over the river.', 'River');
      }
    }
  }

  // ---------- map ----------
  const mapEl = $('map'),
    mcv = $('mapc'),
    mctx = mcv.getContext('2d');
  let mapImg = null;
  const mv = { cx: 0, cy: 0, z: 10 };
  let hoverCity = null,
    mapSel = null;
  let mapLayer = '1272';
  const MP = {}; // cached Path2D in map space (x = degX, y = -degY)
  const toPath = (flat, close) => {
    const p = new Path2D();
    for (let i = 0; i < flat.length; i += 2) {
      const x = W.degX(flat[i] / 100),
        y = -W.degY(flat[i + 1] / 100);
      i ? p.lineTo(x, y) : p.moveTo(x, y);
    }
    if (close) p.closePath();
    return p;
  };
  function buildMapImage() {
    const G = W.G;
    const cv = document.createElement('canvas');
    cv.width = G.NX;
    cv.height = G.NY;
    const g = cv.getContext('2d');
    const img = g.createImageData(G.NX, G.NY);
    const d = img.data;
    const hAt = (ix, iy) => W.baseG[iy * G.NX + ix] + W.mtnG[iy * G.NX + ix];
    for (let iy = 0; iy < G.NY; iy++)
      for (let ix = 0; ix < G.NX; ix++) {
        const lon = G.lon0 + ix * G.d,
          lat = G.lat0 + iy * G.d;
        const bi = W.bioIndex(lon, lat);
        let r = W.bio.gr[bi] * 0.8 + 0.2 * 0.93,
          gg = W.bio.gg[bi] * 0.8 + 0.2 * 0.88,
          b = W.bio.gb[bi] * 0.8 + 0.2 * 0.74;
        const h = hAt(ix, iy);
        const sx = ix > 0 && ix < G.NX - 1 ? hAt(ix + 1, iy) - hAt(ix - 1, iy) : 0,
          sy = iy > 0 && iy < G.NY - 1 ? hAt(ix, iy + 1) - hAt(ix, iy - 1) : 0;
        const shade = clamp(1 + (-sx * 0.5 + sy * 0.5) * 0.018, 0.62, 1.28);
        r *= shade;
        gg *= shade;
        b *= shade;
        const snow = 95 * W.HS;
        if (h > snow) {
          const s = smooth(snow, snow + 50, h);
          r = lerp(r, 0.96, s);
          gg = lerp(gg, 0.96, s);
          b = lerp(b, 0.97, s);
        }
        const o = ((G.NY - 1 - iy) * G.NX + ix) * 4;
        d[o] = clamp(r, 0, 1) * 255;
        d[o + 1] = clamp(gg, 0, 1) * 255;
        d[o + 2] = clamp(b, 0, 1) * 255;
        d[o + 3] = 255;
      }
    g.putImageData(img, 0, 0);
    mapImg = cv;
    buildMapX();
    const M = GEO.map;
    MP.land = new Path2D();
    for (const r of M.land) MP.land.addPath(toPath(r, true));
    MP.lakes = new Path2D();
    for (const L of GEO.lakes) MP.lakes.addPath(toPath(L.poly, true));
    MP.rivers = new Path2D();
    for (const r of M.rivers) MP.rivers.addPath(toPath(r, false));
    for (const rv of W.RIVER_DEFS) {
      const p = new Path2D();
      rv[2].forEach((q, i) => {
        const x = W.degX(q[0]),
          y = -W.degY(q[1]);
        i ? p.lineTo(x, y) : p.moveTo(x, y);
      });
      MP.rivers.addPath(p);
    }
    MP.states = M.states.map(st => {
      const p = new Path2D();
      for (const r of st.polys) p.addPath(toPath(r, true));
      return { p, st };
    });
    MP.modern = M.modern.map(c => {
      const p = new Path2D();
      for (const r of c.polys) p.addPath(toPath(r, true));
      return { p, c };
    });
    MP.routes = W.edges.map(e => {
      const p = new Path2D();
      const step = Math.max(1, Math.floor(e.deg.length / 300));
      for (let i = 0; i < e.deg.length; i += step) {
        const q = e.deg[i];
        i ? p.lineTo(q[0], -q[1]) : p.moveTo(q[0], -q[1]);
      }
      const l = e.deg[e.deg.length - 1];
      p.lineTo(l[0], -l[1]);
      return { p, e };
    });
  }
  const m2s = (X, Y) => [(X - mv.cx) * mv.z + mcv.width / 2, (mv.cy - Y) * mv.z + mcv.height / 2];
  const s2m = (sx, sy) => [(sx - mcv.width / 2) / mv.z + mv.cx, mv.cy - (sy - mcv.height / 2) / mv.z];
  const MODERN_TINT = ['#e9d9b3', '#e4cfa4', '#ead9ad', '#dccba0', '#e6d2a8', '#ddd0aa', '#e8d4a6'];
  // ================= v15 map: terrain raster, vector contours, clean realm borders, the world 1,500 miles around =================
  const MX = { ok: false };
  const GAMEBOX = typeof MAPX !== 'undefined' ? MAPX.game : [23, 126, -1, 52.5];
  function buildMapX() {
    if (typeof MAPX === 'undefined') return;
    const D = MAPX;
    MX.img = new Image();
    MX.img.onload = () => {
      MX.ok = true;
      if (mapOpen) drawMap();
    };
    MX.img.src = D.raster;
    MX.x0 = W.degX(D.ext[0]);
    MX.x1 = W.degX(D.ext[1]);
    MX.y0 = W.degY(D.ext[2]);
    MX.y1 = W.degY(D.ext[3]);
    MX.land = new Path2D();
    for (const r of D.land) MX.land.addPath(toPath(r, true));
    MX.lakes = new Path2D();
    for (const r of D.lakes) MX.lakes.addPath(toPath(r, true));
    MX.riv = [new Path2D(), new Path2D()];
    for (const r of D.rivers) MX.riv[r[0]].addPath(toPath(r.slice(1), false));
    for (const rv of W.RIVER_DEFS) {
      const p = new Path2D();
      rv[2].forEach((q, i) => {
        const x = W.degX(q[0]),
          y = -W.degY(q[1]);
        i ? p.lineTo(x, y) : p.moveTo(x, y);
      });
      MX.riv[1].addPath(p);
    }
    MX.cont = [new Path2D(), new Path2D()];
    for (const c of D.contours) MX.cont[c[0]].addPath(toPath(c.slice(1), true));
    MX.states = D.states.map(st => {
      const p = new Path2D();
      for (const r of st.polys) p.addPath(toPath(r, true));
      return { p, st };
    });
    MX.modern = D.modern.map(c => {
      const p = new Path2D();
      for (const r of c.polys) p.addPath(toPath(r, true));
      return { p, c };
    });
    if (typeof MARKET_LAYER !== 'undefined') {
      MX.mk = new Image();
      MX.mk.onload = () => {
        MX.mkOk = true;
        if (mapOpen && mapLayer === 'markets') drawMap();
      };
      MX.mk.src = MARKET_LAYER.img;
    }
  }
  const inGame = (lon, lat) => lon >= GAMEBOX[0] && lon <= GAMEBOX[1] && lat >= GAMEBOX[2] && lat <= GAMEBOX[3];
  function mapMinZoom() {
    if (!MX.x1) return 5;
    return Math.max(mcv.width / (MX.x1 - MX.x0), mcv.height / (MX.y1 - MX.y0));
  }
  function clampView() {
    if (!MX.x1) return;
    const zMin = mapMinZoom();
    mv.z = clamp(mv.z, zMin, 140);
    const hw = mcv.width / 2 / mv.z,
      hh = mcv.height / 2 / mv.z;
    mv.cx = clamp(mv.cx, MX.x0 + hw, Math.max(MX.x0 + hw, MX.x1 - hw));
    mv.cy = clamp(mv.cy, MX.y0 + hh, Math.max(MX.y0 + hh, MX.y1 - hh));
    const zo = $('zout');
    if (zo) zo.classList.toggle('dis', mv.z <= zMin * 1.001);
  }
  function spaced(t) {
    return t.split('').join(String.fromCharCode(8202));
  }
  function drawMap() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    mcv.width = mcv.clientWidth * dpr;
    mcv.height = mcv.clientHeight * dpr;
    clampView();
    const g = mctx;
    const z = mv.z;
    const D = typeof MAPX !== 'undefined' ? MAPX : null;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#a7bfbf';
    g.fillRect(0, 0, mcv.width, mcv.height);
    const T = () => g.setTransform(z, 0, 0, z, mcv.width / 2 - mv.cx * z, mcv.height / 2 + mv.cy * z);
    const land = MX.land || MP.land;
    T();
    if (MX.ok) {
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(MX.img, MX.x0, -MX.y1, MX.x1 - MX.x0, MX.y1 - MX.y0);
    } else {
      g.fillStyle = '#eadfbd';
      g.fill(land);
    }
    // contours: thin at every step, stronger index lines; fade out when zoomed far out
    if (MX.cont) {
      const a = clamp((z / dpr - 8) / 14, 0.35, 1);
      g.strokeStyle = `rgba(61,42,24,${0.3 * a})`;
      g.lineWidth = (0.55 * dpr) / z;
      g.stroke(MX.cont[0]);
      g.strokeStyle = `rgba(61,42,24,${0.45 * a})`;
      g.lineWidth = (0.95 * dpr) / z;
      g.stroke(MX.cont[1]);
    }
    // realms: soft fill, an inner band of their colour, a crisp ink border
    const states = MX.states || MP.states;
    if (mapLayer === '1272') {
      g.save();
      g.clip(land);
      for (const { p, st } of states) {
        g.fillStyle = (st.col || '#888') + '24';
        g.fill(p);
      }
      for (const { p, st } of states) {
        g.save();
        g.clip(p);
        g.strokeStyle = (st.col || '#888') + '70';
        g.lineWidth = (7 * dpr) / z;
        g.stroke(p);
        g.restore();
      }
      g.strokeStyle = 'rgba(74,50,32,.82)';
      g.lineWidth = (1.15 * dpr) / z;
      g.lineJoin = 'round';
      for (const { p } of states) g.stroke(p);
      g.restore();
    } else if (mapLayer === 'markets') {
      if (MX.mkOk) {
        const E = MARKET_LAYER.ext;
        g.save();
        g.clip(land);
        g.globalAlpha = 0.42;
        g.imageSmoothingEnabled = true;
        g.drawImage(MX.mk, W.degX(E[0]), -W.degY(E[3]), W.degX(E[1]) - W.degX(E[0]), W.degY(E[3]) - W.degY(E[2]));
        g.restore();
      }
    } else if (mapLayer === 'modern') {
      const mod = MX.modern || MP.modern;
      g.save();
      g.clip(land);
      mod.forEach(({ p, c }) => {
        g.fillStyle = MODERN_TINT[(c.c || 1) % MODERN_TINT.length] + '55';
        g.fill(p);
      });
      g.strokeStyle = 'rgba(110,60,90,.8)';
      g.lineWidth = (1.1 * dpr) / z;
      for (const { p } of mod) g.stroke(p);
      g.restore();
    }
    // water
    g.fillStyle = '#a7bfbf';
    g.fill(MX.lakes || MP.lakes);
    g.strokeStyle = 'rgba(74,106,120,.8)';
    g.lineWidth = (0.8 * dpr) / z;
    g.stroke(MX.lakes || MP.lakes);
    if (MX.riv) {
      g.strokeStyle = 'rgba(90,138,160,.85)';
      g.lineWidth = (0.7 * dpr) / z;
      g.stroke(MX.riv[0]);
      g.lineWidth = (1.15 * dpr) / z;
      g.stroke(MX.riv[1]);
    } else {
      g.lineWidth = (1.1 * dpr) / z;
      g.strokeStyle = 'rgba(70,115,145,.75)';
      g.stroke(MP.rivers);
    }
    g.lineWidth = (1.25 * dpr) / z;
    g.strokeStyle = 'rgba(61,42,24,.9)';
    g.stroke(land);
    // graticule
    g.strokeStyle = 'rgba(61,42,24,.12)';
    g.lineWidth = (0.6 * dpr) / z;
    g.beginPath();
    if (D) {
      for (let lo = -10; lo <= 160; lo += 10) {
        g.moveTo(W.degX(lo), -MX.y1);
        g.lineTo(W.degX(lo), -MX.y0);
      }
      for (let la = -20; la <= 80; la += 10) {
        g.moveTo(MX.x0, -W.degY(la));
        g.lineTo(MX.x1, -W.degY(la));
      }
    }
    g.stroke();
    // routes
    if (mapLayer !== 'terrain') {
      g.lineJoin = 'round';
      g.lineCap = 'round';
      for (const { p } of MP.routes) {
        g.strokeStyle = 'rgba(61,42,24,.42)';
        g.lineWidth = (4.4 * dpr) / z;
        g.stroke(p);
      }
      for (const { p, e } of MP.routes) {
        g.strokeStyle = ROUTE_GROUPS[e.group].color;
        g.lineWidth = ((selected && selected.edge === e.id ? 4.8 : 2.5) * dpr) / z;
        g.stroke(p);
      }
      if (HK.mapExtra) HK.mapExtra(g, z, dpr);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    const zs = z / dpr; // pixels per degree, in CSS px
    const text = (t, lon, lat, px, col, rot, font, alpha, align) => {
      const [sx, sy] = m2s(W.degX(lon), W.degY(lat));
      if (sx < -200 || sy < -60 || sx > mcv.width + 200 || sy > mcv.height + 60) return;
      g.save();
      g.translate(sx, sy);
      if (rot) g.rotate((-rot * Math.PI) / 180);
      g.font = font.replace('#', Math.round(px * dpr) + 'px');
      g.textAlign = align || 'center';
      g.textBaseline = 'middle';
      g.globalAlpha = alpha;
      g.lineWidth = 3 * dpr;
      g.strokeStyle = 'rgba(244,234,210,.85)';
      g.strokeText(t, 0, 0);
      g.fillStyle = col;
      g.fillText(t, 0, 0);
      g.restore();
    };
    const lk = clamp(zs / 14, 0.75, 1.7);
    if (D) {
      for (const L of D.labels) {
        if (L.k === 'sea' && L.s * lk >= 0.55)
          text(spaced(L.t), L.lon, L.lat, 11 * L.s * lk, '#3e6470', L.r, 'italic # Bonum, "EB Garamond", Georgia, serif', 0.85);
        if (L.k === 'range' && L.s * lk >= 0.6 && mapLayer !== 'modern')
          text(spaced(L.t), L.lon, L.lat, 9.5 * L.s * lk, '#6a4a2e', L.r, '# Cinzel, Georgia, serif', 0.75);
        if (L.k === 'realm' && mapLayer === '1272' && L.s * lk >= 0.6)
          text(
            spaced(L.t.toUpperCase()),
            L.lon,
            L.lat,
            11 * L.s * lk,
            inGame(L.lon, L.lat) ? '#5a2a1a' : '#6a5a4a',
            L.r,
            'italic # Bonum, "EB Garamond", Georgia, serif',
            0.78
          );
      }
      if (mapLayer === '1272')
        for (const { st } of states) {
          if (!st.lab) continue;
          const [lo, la, sz, r] = st.lab;
          if (sz * lk < 0.55) continue;
          text(
            spaced(st.name.toUpperCase()),
            lo,
            la,
            11.5 * sz * lk,
            inGame(lo, la) ? '#5a2a1a' : '#6a5a4a',
            r,
            'italic # Bonum, "EB Garamond", Georgia, serif',
            inGame(lo, la) ? 0.82 : 0.72
          );
        }
      if (mapLayer === 'markets' && typeof MARKETS_DATA !== 'undefined')
        for (const m of MARKETS_DATA) {
          const [lo, la] = m.lab;
          text(
            spaced(m.name.toUpperCase()),
            lo,
            la,
            12.5 * clamp(lk, 0.8, 1.4),
            m.color,
            0,
            'bold italic # Bonum, "EB Garamond", Georgia, serif',
            0.9
          );
        }
      if (mapLayer === 'modern')
        for (const { c } of MX.modern || MP.modern)
          text(
            c.name.toUpperCase(),
            c.lab[0],
            c.lab[1],
            11 * clamp(lk, 0.8, 1.3),
            'rgba(90,40,70,.9)',
            0,
            '# Bonum, "EB Garamond", Georgia, serif',
            0.8
          );
      // cities beyond the caravan roads
      for (const c of D.cities) {
        if (!c.big && zs < 16) continue;
        const [sx, sy] = m2s(W.degX(c.lon), W.degY(c.lat));
        const r = 3 * dpr * clamp(lk, 0.8, 1.3);
        g.fillStyle = '#f4ead2';
        g.strokeStyle = '#6a5a4a';
        g.lineWidth = 1.2 * dpr;
        g.fillRect(sx - r, sy - r, 2 * r, 2 * r);
        g.strokeRect(sx - r, sy - r, 2 * r, 2 * r);
        text(c.n, c.lon + 4.5 / zs, c.lat, 11.5 * clamp(lk, 0.85, 1.25), '#5a4a3a', 0, 'italic # Bonum, "EB Garamond", Georgia, serif', 0.9, 'left');
      }
    }
    // caravan cities
    const fs = clamp(z / (20 * dpr), 0.8, 1.5);
    for (const c of W.cities) {
      const [sx, sy] = m2s(c.X, c.Y);
      const r = (2.6 + c.size * 1.3) * dpr * fs;
      if (sx < -50 || sy < -50 || sx > mcv.width + 50 || sy > mcv.height + 50) continue;
      const mk = mapLayer === 'markets' && typeof MARKET !== 'undefined' ? MARKETS[MARKET.of(c.id)] : null;
      if (mk) {
        const kind = MARKET.kind(c.id);
        const R = (kind === 'market' ? 8.5 : kind === 'city' ? 5 : 3.6) * dpr * fs;
        if (MARKET.isHub(c.id)) {
          g.beginPath();
          g.arc(sx, sy, R + 4.5 * dpr, 0, Math.PI * 2);
          g.strokeStyle = '#c9930a';
          g.lineWidth = 2.6 * dpr;
          g.stroke();
        }
        if (MARKET.isSpecialty(c.id)) {
          const q = R + 4 * dpr;
          g.beginPath();
          g.moveTo(sx, sy - q);
          g.lineTo(sx + q, sy);
          g.lineTo(sx, sy + q);
          g.lineTo(sx - q, sy);
          g.closePath();
          g.fillStyle = mk.color + '66';
          g.fill();
          g.strokeStyle = '#2b1d10';
          g.lineWidth = 1.4 * dpr;
          g.stroke();
        }
        g.beginPath();
        if (kind === 'market') {
          for (let i = 0; i < 10; i++) {
            const a = (Math.PI / 5) * i - Math.PI / 2,
              rr = i % 2 ? R * 0.45 : R;
            const x = sx + Math.cos(a) * rr,
              y = sy + Math.sin(a) * rr;
            i ? g.lineTo(x, y) : g.moveTo(x, y);
          }
          g.closePath();
        } else g.arc(sx, sy, R, 0, Math.PI * 2);
        g.fillStyle = mk.color;
        g.fill();
        g.lineWidth = 1.6 * dpr;
        g.strokeStyle = visited.has(c.id) ? '#fff6dc' : '#2b1d10';
        g.stroke();
      } else {
        g.beginPath();
        g.arc(sx, sy, r, 0, Math.PI * 2);
        g.fillStyle = visited.has(c.id) ? '#3d2a18' : '#f7efdc';
        g.fill();
        g.lineWidth = 1.6 * dpr;
        g.strokeStyle = '#3d2a18';
        g.stroke();
      }
      if (c === hoverCity || c === mapSel) {
        g.beginPath();
        g.arc(sx, sy, r + 4 * dpr, 0, Math.PI * 2);
        g.strokeStyle = '#b23a1e';
        g.lineWidth = 2 * dpr;
        g.stroke();
      }
      if (z > 16 * dpr || c.size >= 3 || (c.size >= 2 && z > 9 * dpr) || c === hoverCity || c === mapSel) {
        g.font = `${c.size >= 3 ? 'bold ' : ''}${Math.round((c.size >= 2 ? 13 : 11) * dpr * fs)}px Bonum, "EB Garamond", Georgia, serif`;
        g.lineWidth = 3 * dpr;
        g.strokeStyle = 'rgba(244,234,210,.9)';
        g.fillStyle = '#2b1d10';
        g.textAlign = 'left';
        g.textBaseline = 'alphabetic';
        const nm = c.name.replace(/ \(.*\)/, '');
        g.strokeText(nm, sx + r + 3 * dpr, sy + 4 * dpr);
        g.fillText(nm, sx + r + 3 * dpr, sy + 4 * dpr);
      }
    }
    // v20: quest pins
    if (HK.questPins && mapQuests) {
      const pins = HK.questPins();
      const byC = {};
      for (const q of pins) (byC[q.city] = byC[q.city] || []).push(q);
      for (const id in byC) {
        const c = W.cityById[id];
        if (!c) continue;
        const [sx, sy] = m2s(c.X, c.Y);
        byC[id].forEach((q, i) => drawPin(g, sx + i * 19 * dpr, sy, q, dpr, 1.3));
      }
    }
    // player
    const [px, py] = m2s(player.x / W.K, -player.z / W.K);
    g.save();
    g.translate(px, py);
    g.rotate(-player.yaw);
    g.beginPath();
    g.moveTo(0, -11 * dpr);
    g.lineTo(7 * dpr, 8 * dpr);
    g.lineTo(0, 4 * dpr);
    g.lineTo(-7 * dpr, 8 * dpr);
    g.closePath();
    g.fillStyle = '#c0281b';
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5 * dpr;
    g.stroke();
    g.restore();
    // compass rose
    g.save();
    g.translate(mcv.width - 60 * dpr, mcv.height - 110 * dpr);
    g.fillStyle = 'rgba(60,40,20,.75)';
    g.font = `bold ${14 * dpr}px Cinzel, serif`;
    g.textAlign = 'center';
    g.beginPath();
    g.moveTo(0, -26 * dpr);
    g.lineTo(6 * dpr, 0);
    g.lineTo(0, 26 * dpr);
    g.lineTo(-6 * dpr, 0);
    g.closePath();
    g.fill();
    g.fillText('N', 0, -32 * dpr);
    g.restore();
    // scale bar in miles (1 degree of latitude = 69 miles)
    {
      const pxPerMi = z / 69;
      const nice = [25, 50, 100, 200, 250, 500, 1000, 2000];
      let mi = nice[0];
      for (const n of nice) if (n * pxPerMi <= 170 * dpr) mi = n;
      const L = mi * pxPerMi,
        x0 = mcv.width - 40 * dpr - L,
        y0 = mcv.height - 46 * dpr;
      g.fillStyle = 'rgba(245,234,208,.92)';
      g.fillRect(x0 - 10 * dpr, y0 - 22 * dpr, L + 20 * dpr, 36 * dpr);
      g.fillStyle = '#2b1d10';
      g.fillRect(x0, y0, L / 2, 5 * dpr);
      g.strokeStyle = '#2b1d10';
      g.lineWidth = 1 * dpr;
      g.strokeRect(x0, y0, L, 5 * dpr);
      g.font = `${11 * dpr}px Bonum, "EB Garamond", Georgia, serif`;
      g.textAlign = 'center';
      g.fillText('0', x0, y0 - 6 * dpr);
      g.fillText(fmtN(mi / 2), x0 + L / 2, y0 - 6 * dpr);
      g.fillText(fmtN(mi) + ' mi', x0 + L, y0 - 6 * dpr);
    }
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    const zo = $('zoutnote');
    if (zo) zo.classList.toggle('show', !!MX.x1 && mv.z <= mapMinZoom() * 1.001);
  }
  const fmtN = n => n.toLocaleString('en-US');
  // v20: a map pin for contracts and quests (tip at sx, sy)
  let mapQuests = true;
  function drawPin(g, sx, sy, q, dpr, s) {
    const r = 8 * dpr * s,
      h = 22 * dpr * s;
    g.save();
    g.translate(sx, sy);
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(-r * 0.9, -h * 0.45, -r, -h + r * 0.2, 0, -h);
    g.bezierCurveTo(r, -h + r * 0.2, r * 0.9, -h * 0.45, 0, 0);
    g.closePath();
    g.fillStyle = q.color;
    g.fill();
    g.lineWidth = 1.5 * dpr;
    g.strokeStyle = '#fff6dc';
    g.stroke();
    g.fillStyle = '#fff6dc';
    g.font = `bold ${Math.round(10 * dpr * s)}px Georgia, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(q.icon || '!', 0, -h + r * 0.95);
    g.restore();
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
  }
  // ---------- minimap ----------
  let mmZoom = 0;
  let mmT = 0;
  const MM_SCALE = [2.2, 1.0, 4.5]; // degrees across the minimap
  function drawMinimap(dt) {
    mmT -= dt;
    if (mmT > 0 || mmZoom === 3 || !mapImg) return;
    mmT = 0.12;
    const cv = $('minimap');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const S0 = cv.clientWidth * dpr;
    if (S0 < 20) return;
    if (cv.width !== S0) {
      cv.width = S0;
      cv.height = S0;
    }
    const g = cv.getContext('2d');
    const span = MM_SCALE[mmZoom];
    const z = S0 / span;
    const px = player.x / W.K,
      py = player.z / W.K;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, S0, S0);
    g.save();
    g.beginPath();
    g.arc(S0 / 2, S0 / 2, S0 / 2 - 2, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#9fb6b6';
    g.fillRect(0, 0, S0, S0);
    g.setTransform(z, 0, 0, z, S0 / 2 - px * z, S0 / 2 - py * z);
    if (MX.ok) {
      g.drawImage(MX.img, MX.x0, -MX.y1, MX.x1 - MX.x0, MX.y1 - MX.y0);
      if (MX.cont) {
        g.strokeStyle = 'rgba(61,42,24,.3)';
        g.lineWidth = (0.6 * dpr) / z;
        g.stroke(MX.cont[0]);
        g.stroke(MX.cont[1]);
      }
      g.lineWidth = (1.1 * dpr) / z;
      g.strokeStyle = 'rgba(61,42,24,.85)';
      g.stroke(MX.land);
    } else {
      g.fillStyle = '#e3d2aa';
      g.fill(MP.land);
      g.save();
      g.clip(MP.land);
      const G = W.G;
      g.drawImage(mapImg, W.degX(G.lon0), -W.degY(G.lat0 + (G.NY - 1) * G.d), W.degX(G.lon0 + (G.NX - 1) * G.d) - W.degX(G.lon0), (G.NY - 1) * G.d);
      g.restore();
    }
    g.fillStyle = '#9dbcc4';
    g.fill(MP.lakes);
    g.lineWidth = (1.2 * dpr) / z;
    g.strokeStyle = 'rgba(70,115,145,.8)';
    g.stroke(MP.rivers);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    for (const { p, e } of MP.routes) {
      const sel = selected && selected.edge === e.id;
      g.strokeStyle = sel ? '#fff4c8' : 'rgba(60,40,20,.5)';
      g.lineWidth = ((sel ? 6 : 4) * dpr) / z;
      g.stroke(p);
      g.strokeStyle = ROUTE_GROUPS[e.group].color;
      g.lineWidth = ((sel ? 3.4 : 2.4) * dpr) / z;
      g.stroke(p);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    const toS = (X, Y) => [(X - px) * z + S0 / 2, (Y - py) * z + S0 / 2];
    if (HK.minimapDots)
      for (const d of HK.minimapDots()) {
        const [sx, sy] = toS(d.x / W.K, d.z / W.K);
        if (d.big) {
          g.beginPath();
          g.arc(sx, sy, 8 * dpr, 0, Math.PI * 2);
          g.fillStyle = '#f4ead2';
          g.fill();
          g.lineWidth = 1.5 * dpr;
          g.strokeStyle = d.c;
          g.stroke();
          g.fillStyle = d.c;
          g.font = `bold ${Math.round(11 * dpr)}px Georgia, serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText('⚓', sx, sy + 0.5 * dpr);
          g.textBaseline = 'alphabetic';
          continue;
        }
        g.fillStyle = d.c;
        g.beginPath();
        g.arc(sx, sy, 2.6 * dpr, 0, Math.PI * 2);
        g.fill();
      }
    g.font = `${Math.round(11 * dpr)}px Bonum, "EB Garamond", Georgia, serif`;
    g.textAlign = 'center';
    for (const c of W.cities) {
      const [sx, sy] = toS(c.x / W.K, c.z / W.K);
      if (sx < -40 || sy < -40 || sx > S0 + 40 || sy > S0 + 40) continue;
      g.beginPath();
      g.arc(sx, sy, (2.5 + c.size) * dpr, 0, Math.PI * 2);
      g.fillStyle = visited.has(c.id) ? '#3d2a18' : '#f7efdc';
      g.fill();
      g.lineWidth = 1.4 * dpr;
      g.strokeStyle = '#3d2a18';
      g.stroke();
      g.lineWidth = 3 * dpr;
      g.strokeStyle = 'rgba(244,234,210,.9)';
      g.fillStyle = '#2b1d10';
      const nm = c.name.replace(/ \(.*\)/, '');
      g.strokeText(nm, sx, sy - 7 * dpr);
      g.fillText(nm, sx, sy - 7 * dpr);
    }
    if (HK.questPins) {
      const R0 = S0 / 2 - 12 * dpr;
      const seen = {};
      for (const q of HK.questPins()) {
        const c = W.cityById[q.city];
        if (!c || seen[q.city]) continue;
        seen[q.city] = 1;
        let [sx, sy] = toS(c.x / W.K, c.z / W.K);
        const dx = sx - S0 / 2,
          dy = sy - S0 / 2,
          d = Math.hypot(dx, dy);
        if (d > R0) {
          const a = Math.atan2(dy, dx);
          sx = S0 / 2 + Math.cos(a) * R0;
          sy = S0 / 2 + Math.sin(a) * R0;
          g.save();
          g.translate(sx, sy);
          g.rotate(a);
          g.beginPath();
          g.moveTo(8 * dpr, 0);
          g.lineTo(-3 * dpr, -6 * dpr);
          g.lineTo(-3 * dpr, 6 * dpr);
          g.closePath();
          g.fillStyle = q.color;
          g.fill();
          g.strokeStyle = '#fff';
          g.lineWidth = 1.2 * dpr;
          g.stroke();
          g.restore();
        } else drawPin(g, sx, sy, q, dpr, 0.75);
      }
    }
    g.save();
    g.translate(S0 / 2, S0 / 2);
    g.rotate(-player.yaw);
    g.beginPath();
    g.moveTo(0, -9 * dpr);
    g.lineTo(6 * dpr, 7 * dpr);
    g.lineTo(0, 3.5 * dpr);
    g.lineTo(-6 * dpr, 7 * dpr);
    g.closePath();
    g.fillStyle = '#c0281b';
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 1.4 * dpr;
    g.stroke();
    g.restore();
    g.restore();
    g.beginPath();
    g.arc(S0 / 2, S0 / 2, S0 / 2 - 2, 0, Math.PI * 2);
    g.lineWidth = 3 * dpr;
    g.strokeStyle = 'rgba(60,40,20,.85)';
    g.stroke();
    g.fillStyle = '#3d2a18';
    g.font = `bold ${Math.round(12 * dpr)}px Cinzel, serif`;
    g.fillText('N', S0 / 2, 14 * dpr);
  }
  HK.toggleMap = f => toggleMap(f); // test hook (v19)
  function toggleMap(force) {
    {
      const was = mapOpen;
      mapOpen = force === undefined ? !mapOpen : force;
      if (was !== mapOpen && window.SOUND) SOUND.emit(mapOpen ? 'map.open' : 'map.close');
    }
    mapEl.classList.toggle('show', mapOpen);
    if (mapOpen) {
      pauseWanted = false;
      if (document.pointerLockElement) document.exitPointerLock();
      mv.cx = player.x / W.K;
      mv.cy = -player.z / W.K;
      mv.z = Math.max(mv.z, 22 * Math.min(2, window.devicePixelRatio || 1));
      mapSel = null;
      renderMapCard();
      drawMap();
      $('pause').classList.remove('show');
    } else {
      tryLock();
      pauseWanted = true;
    }
  }
  function renderMapCard() {
    const el = $('mapcard');
    if (!mapSel) {
      el.classList.remove('show');
      return;
    }
    const c = mapSel;
    const mkC = typeof MARKET !== 'undefined' ? MARKETS[MARKET.of(c.id)] : null;
    const mkK = mkC ? MARKET.kind(c.id) : '';
    const mkMakes = mkC
      ? MARKET.makes(c.id)
          .map(id => `<span class="${MARKET.rarClass(id)}">${GOOD[id].name}</span>`)
          .join(', ')
      : '';
    el.innerHTML = `<div class="mn">${c.name}</div><div class="mp">${c.polity}</div>${mkC ? `<div class="mmk" style="--mk:${mkC.color}"><b>${mkC.name}</b> market · ${MARKET.kindName[mkK]} (${MARKET.slotsText[mkK]})${MARKET.isHub(c.id) ? ' · market capital' : ''}${MARKET.isSpecialty(c.id) ? ' · specialty town' : ''}${mkMakes ? `<br>Makes: ${mkMakes}` : ''}</div>` : ''}<div class="mm">Today: ${c.modern}</div><p>${c.blurb}</p>
      <div class="ml">${LANDMARKS.filter(l => l.city === c.id)
        .map(l => '◆ ' + l.name)
        .join('<br>')}</div>
      ${HK.noTeleport ? `<div class="mm">${HK.mapCityInfo ? HK.mapCityInfo(c) : ''}</div>` : ''}${!HK.noTeleport || (HK.adminTeleport && HK.adminTeleport()) ? `<button id="tp">${HK.noTeleport ? 'Admin: travel' : 'Travel'} to ${c.name.replace(/ \(.*\)/, '')}</button>` : ''}`;
    el.classList.add('show');
    if ($('tp')) $('tp').onclick = () => teleport(c.id);
    if (HK.decorate) HK.decorate(el);
  }
  function cityAtScreen(sx, sy) {
    let best = null,
      bd = 18 * Math.min(2, window.devicePixelRatio || 1);
    for (const c of W.cities) {
      const s = m2s(c.X, c.Y);
      const d = Math.hypot(s[0] - sx, s[1] - sy);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }
  let mDrag = null;
  mcv.addEventListener('mousedown', e => {
    const dpr = mcv.width / mcv.clientWidth;
    mDrag = { x: e.clientX, y: e.clientY, cx: mv.cx, cy: mv.cy, moved: false, dpr };
  });
  window.addEventListener('mousemove', e => {
    if (!mapOpen) return;
    const dpr = mcv.width / mcv.clientWidth;
    if (mDrag) {
      const dx = e.clientX - mDrag.x,
        dy = e.clientY - mDrag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) mDrag.moved = true;
      mv.cx = mDrag.cx - (dx * dpr) / mv.z;
      mv.cy = mDrag.cy + (dy * dpr) / mv.z;
      drawMap();
      return;
    }
    const r = mcv.getBoundingClientRect();
    const hc = cityAtScreen((e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr);
    if (hc !== hoverCity) {
      hoverCity = hc;
      mcv.style.cursor = hc ? 'pointer' : 'grab';
      drawMap();
    }
  });
  window.addEventListener('mouseup', e => {
    if (!mapOpen || !mDrag) {
      mDrag = null;
      return;
    }
    if (!mDrag.moved) {
      const r = mcv.getBoundingClientRect();
      const dpr = mDrag.dpr;
      const c = cityAtScreen((e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr);
      mapSel = c;
      renderMapCard();
      drawMap();
    }
    mDrag = null;
  });
  mcv.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      const dpr = mcv.width / mcv.clientWidth;
      const r = mcv.getBoundingClientRect();
      const sx = (e.clientX - r.left) * dpr,
        sy = (e.clientY - r.top) * dpr;
      const before = s2m(sx, sy);
      mv.z = clamp(mv.z * Math.exp(-e.deltaY * 0.0015), mapMinZoom(), 140);
      const after = s2m(sx, sy);
      mv.cx += before[0] - after[0];
      mv.cy += before[1] - after[1];
      drawMap();
    },
    { passive: false }
  );
  $('zin').onclick = () => {
    mv.z = clamp(mv.z * 1.4, mapMinZoom(), 140);
    drawMap();
  };
  $('zout').onclick = () => {
    mv.z = clamp(mv.z / 1.4, mapMinZoom(), 140);
    drawMap();
  };
  $('mclose').onclick = () => toggleMap(false);
  {
    const qb = document.createElement('button');
    qb.id = 'mquests';
    qb.className = 'on';
    qb.textContent = 'Quests';
    qb.title = 'Show your contracts and errands on the map';
    const zi = $('zin');
    zi.parentNode.insertBefore(qb, zi);
    qb.onclick = () => {
      mapQuests = !mapQuests;
      qb.classList.toggle('on', mapQuests);
      drawMap();
    };
  }
  document.querySelectorAll('.layer').forEach(
    bt =>
      (bt.onclick = () => {
        mapLayer = bt.dataset.l;
        document.querySelectorAll('.layer').forEach(x => x.classList.toggle('on', x === bt));
        buildLegend();
        drawMap();
      })
  );
  function buildLegend() {
    const D = typeof MAPX !== 'undefined' ? MAPX : null;
    if (mapLayer === 'markets' && typeof MARKETS_DATA !== 'undefined') {
      $('legend').innerHTML =
        MARKETS_DATA.map(m => `<div><span style="background:${m.color}"></span>${m.name}</div>`).join('') +
        '<div class="lg2">★ Market city, 10 goods · ● City, 5–7 · • Town, 3–4<br>◆ Specialty town (epic and legendary goods) · ◯ gold ring: market capital</div>';
      return;
    }
    $('legend').innerHTML =
      Object.values(ROUTE_GROUPS)
        .map(g => `<div><span style="background:${g.color}"></span>${g.name}</div>`)
        .join('') +
      '<div class="lg2"><i class="o"></i>City on the road · <i class="f"></i>Visited · <i class="sq"></i>Beyond the roads</div>' +
      (D
        ? `<div class="lgh">Elevation</div><div class="ramp">${D.hcol.map(c => `<b style="background:${c}"></b>`).join('')}</div><div class="rampl"><span>0</span><span>1,200</span><span>3,000</span><span>5,400 m</span></div>`
        : '');
  }
  function teleport(id) {
    const fade = $('fade');
    fade.classList.add('show');
    setTimeout(() => {
      toggleMap(false);
      placeAtCity(id);
      selected = null;
      player.auto = false;
      updateTarget();
      toastTimer = 0;
      bannerTimer = 0;
      for (const s of sites)
        if (Math.hypot(s.x - player.x, s.z - player.z) < 500 && !s.built) {
          if (s.gen) s.gen = null;
          buildSiteSync(s);
        }
      updateChunks(player.x, player.z, 0, 480);
      player.y = W.walkHeight(player.x, player.z) + EYE;
      currentCity = null;
      hudTimer = 0;
      player.jy = 0;
      player.vy = 0;
      if (HK.teleported) HK.teleported(id);
      setTimeout(() => fade.classList.remove('show'), 150);
    }, 350);
  }

  // ---------- post init ----------
  function postInit() {
    try {
      R7.plan(W, addCollider); // region 7 terrain test: town pads, castles, kit villages (before any ground is built)
      R7.start(scene);
      buildRoads();
      buildRivers();
      buildLakes();
      buildSea();
      buildBridges();
      buildSeaTex();
      planProps();
      W.cities.forEach((c, i) => planCity(c, i));
      for (const v of W.villages) sites.push({ x: v.x, z: v.z, kind: 'village', v, built: false, group: null });
      planRouteLandmarks();
      if (!SK) buildClouds();
      buildMapImage();
      buildLegend();
      placeAtCity('constantinople');
      // look toward Hagia Sophia
      const hs = LANDMARKS.find(l => l.type === 'hagiaSophia');
      setLoad('Growing the forests…', (steps.length + 1) / (steps.length + 2));
      setTimeout(() => {
        for (const s of sites) if (Math.hypot(s.x - player.x, s.z - player.z) < 500) buildSiteSync(s);
        if (hs && hs._pos) {
          const c = W.cityById.constantinople;
          const dx = hs._pos[0] - c.x,
            dz = hs._pos[1] - c.z,
            dl = Math.hypot(dx, dz);
          player.x = c.x - (dx / dl) * 3;
          player.z = c.z - (dz / dl) * 3;
          player.yaw = Math.atan2(-dx, -dz);
          player.pitch = 0.1;
        }
        updateChunks(player.x, player.z, 0, 480);
        updatePalette(player.x, player.z, 1);
        player.y = W.walkHeight(player.x, player.z) + EYE;
        setLoad('Ready', 1);
        $('loading').classList.add('done');
        $('modes').classList.add('show');
        window.__ready = true;
        loop();
      }, 30);
    } catch (e) {
      console.error(e);
      loadTxt.textContent = 'Error: ' + e.message;
    }
  }
  function startGame(mode) {
    started = true;
    pauseWanted = true;
    $('intro').classList.add('hide');
    $('hud').classList.add('show');
    tryLock();
    hudTimer = 0;
    if (HK.start) HK.start(mode);
    if (window.SOUND) SOUND.emit('game.start:' + mode);
  }
  $('startbtn').onclick = () => startGame('free');
  document.querySelectorAll('.modebtn').forEach(
    bt =>
      (bt.onclick = () => {
        if (bt.dataset.mode === 'combat') {
          window.COMBAT.open();
          return;
        }
        if (bt.dataset.mode === 'journey' && window.openCharSel)
          window.openCharSel((cid, o) => {
            HK.charId = cid;
            HK.campOpts = o || {};
            startGame('journey');
          });
        else startGame(bt.dataset.mode);
      })
  );
  $('pm-resume').onclick = closePause;
  $('pm-menu').onclick = () => {
    if (HK.save) HK.save();
    location.reload();
  };
  $('pm-save').onclick = () => {
    if (HK.save) HK.save();
    $('pm-save').textContent = 'Saved ✓';
    setTimeout(() => ($('pm-save').textContent = 'Save the journey'), 1500);
  };
  $('pm-restart').onclick = () => $('pm-confirm').classList.add('show');
  $('pm-no').onclick = () => $('pm-confirm').classList.remove('show');
  $('pm-yes').onclick = () => {
    $('pm-confirm').classList.remove('show');
    if (HK.restart) HK.restart();
    closePause();
  };
  document.querySelectorAll('#pm-gfx button').forEach(b => (b.onclick = () => setQuality(b.dataset.q)));
  document.querySelectorAll('#pm-look button').forEach(b => {
    b.onclick = () => GFX.setLook(b.dataset.look);
    b.classList.toggle('on', b.dataset.look === LOOK);
  });
  {
    const sync = () =>
      document.querySelectorAll('#pm-surf button').forEach(b => b.classList.toggle('on', (b.dataset.surf === '1') === SURF.state.on));
    document.querySelectorAll('#pm-surf button').forEach(b => {
      b.onclick = () => {
        SURF.set(b.dataset.surf === '1');
        try {
          localStorage.setItem('silkroad_surf', b.dataset.surf);
        } catch (e) {}
        sync();
      };
    });
    sync();
  }
  Object.assign(HK, {
    scene,
    camera,
    renderer,
    player,
    keys,
    sites,
    poiList,
    W,
    B,
    objMat,
    vegMat,
    addCollider,
    resolveCollisions,
    showToast,
    showBanner,
    renderCross,
    updateTarget,
    tryLock,
    placeAtCity: id => {
      placeAtCity(id);
      currentCity = null;
      hudTimer = 0;
      for (const s of sites)
        if (Math.hypot(s.x - player.x, s.z - player.z) < 500 && !s.built) {
          if (s.gen) s.gen = null;
          buildSiteSync(s);
        }
      updateChunks(player.x, player.z, 0, 480);
      player.y = W.walkHeight(player.x, player.z) + EYE;
    },
    getCity: () => currentCity,
    getSelected: () => selected,
    clearSelected: () => {
      selected = null;
      player.auto = false;
      updateTarget();
    },
    visited,
    lin,
    CULTURE_GROUND,
    colliderRemove: c => {
      for (const a of colHash.values()) {
        const i = a.indexOf(c);
        if (i >= 0) a.splice(i, 1);
      }
    },
    setPauseWanted: v => {
      pauseWanted = v;
    },
    isMapOpen: () => mapOpen,
    toggleMap,
    openPause,
    setQuality,
    setTime: v => GFX.setTime(v),
    getTime: () => GFX.getTime(),
    updateChunks: () => updateChunks(player.x, player.z, 0, 480),
    buildNear: r => {
      for (const s of sites)
        if (Math.hypot(s.x - player.x, s.z - player.z) < (r || 500) && !s.built) {
          if (s.gen) s.gen = null;
          buildSiteSync(s);
        }
    },
  });
  window.__game = {
    place: { sites, propBuckets, buildVillage, propBase, lmBase, hanwallSegs, lmFootings },
    camera,
    // test hook: build one chunk's vegetation (as buildChunk does) and return the time it took, in ms
    vegBuildMs: (x, z, lod = 0, n = 3) => {
      const cx = Math.floor(x / CH),
        cz = Math.floor(z / CH);
      let best = 1e9;
      for (let i = 0; i < n; i++) {
        const t = performance.now();
        const r = buildVeg(cx, cz, lod);
        best = Math.min(best, performance.now() - t);
        for (const m of r) if (m) m.geometry.dispose();
      }
      return best;
    },
    buildCityTest: id => {
      const s = sites.find(s => s.city && s.city.id === id);
      const t0 = performance.now();
      const g = buildCitySite(s);
      let tris = 0;
      const surf = {};
      g.traverse(o => {
        if (o.geometry) {
          tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
          const A = o.geometry.attributes.aSurf;
          if (A)
            for (let i = 2; i < A.array.length; i += 9) {
              const k = A.array[i] ? SURF.D.build[A.array[i] - 1].name : 'none';
              surf[k] = (surf[k] || 0) + 1;
            }
        }
      });
      return { ms: performance.now() - t0, tris, surf };
    },
    rendererInfo: () => renderer.info.render,
    scene,
    sim: (n, dt) => {
      for (let i = 0; i < n; i++) {
        updatePlayer(dt);
        updateHUD(dt);
      }
    },
    state: () => ({ city: currentCity && currentCity.id, selected, auto: player.auto, visited: visited.size }),
    chooseRoad,
    startAuto,
    player,
    W,
    teleport,
    toggleMap,
    chunks,
    sites,
    keys,
    placeOnEdge: (a, b, t, look) => {
      const e = W.edges.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a));
      const j = e.start + Math.round(t * (e.n - 1));
      const P = W.P;
      player.x = P.X[j];
      player.z = P.Z[j];
      const k = Math.min(e.start + e.n - 1, j + 3);
      player.yaw = Math.atan2(-(P.X[k] - P.X[j]), -(P.Z[k] - P.Z[j])) + (look || 0);
      for (const s of sites)
        if (Math.hypot(s.x - player.x, s.z - player.z) < 600 && !s.built) {
          if (s.gen) s.gen = null;
          buildSiteSync(s);
        }
      updateChunks(player.x, player.z, 0, 480);
      player.y = W.walkHeight(player.x, player.z) + EYE;
    },
    setStarted: () => {
      started = true;
      $('intro').classList.add('hide');
      $('hud').classList.add('show');
    },
  };

  // ================= v13 GRAPHICS: day/night, sky, stars, moon, clouds, weather, bloom =================
  const GFX = { lightDir: SUN_DIR.clone(), night: 0, day: 1 };
  const DN = { t: 0.14, len: 600, sun: new THREE.Vector3(0, 1, 0), moon: new THREE.Vector3(0, -1, 0), night: 0, twi: 0, day: 1 };
  const _C = h => new THREE.Color(h);
  const NIGHTP = { zen: _C(0x0a1634), hor: _C(0x24345a), fog: _C(0x1b2846), moon: _C(0x9fb6ff), hs: _C(0x56699a), hg: _C(0x262838) };
  const SETC = _C(0xf2925a),
    SETC2 = _C(0xb05f86),
    SETSUN = _C(0xff8f4a);
  const tC1 = new THREE.Color(),
    tC2 = new THREE.Color(),
    tC3 = new THREE.Color(),
    tV = new THREE.Vector3();
  const smoothJ = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  function dirAt(th, south) {
    return new THREE.Vector3(Math.cos(th), Math.sin(th) * 0.9, south).normalize();
  }

  // ---- stars ----
  const starGeo = new THREE.BufferGeometry();
  {
    const N = 3200,
      pos = new Float32Array(N * 3),
      mag = new Float32Array(N);
    const r = W.rng(4242);
    for (let i = 0; i < N; i++) {
      let x, y, z, l;
      do {
        x = r() * 2 - 1;
        y = r() * 2 - 1;
        z = r() * 2 - 1;
        l = Math.hypot(x, y, z);
      } while (l > 1 || l < 0.1);
      // a faint band of extra stars (the Milky Way)
      if (i % 3 === 0) {
        const a = r() * Math.PI * 2;
        x = Math.cos(a);
        z = Math.sin(a) * 0.35;
        y = Math.sin(a) * 0.9 + (r() - 0.5) * 0.25;
        l = Math.hypot(x, y, z);
      }
      pos[i * 3] = (x / l) * 2700;
      pos[i * 3 + 1] = (y / l) * 2700;
      pos[i * 3 + 2] = (z / l) * 2700;
      mag[i] = Math.pow(r(), 3.5);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    starGeo.setAttribute('aMag', new THREE.BufferAttribute(mag, 1));
  }
  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uNight: { value: 0 }, uTime: { value: 0 }, uPx: { value: 1 } },
    vertexShader: `attribute float aMag; uniform float uNight; uniform float uTime; uniform float uPx; varying float vA;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = (1.3 + aMag * 2.6) * uPx; vec3 wp = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
        vA = uNight * (0.35 + 0.65 * aMag) * (0.75 + 0.25 * sin(uTime * (1.3 + aMag * 4.0) + position.x * 0.1)) * smoothstep(0.0, 0.15, wp.y); }`,
    fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vec3(1.0, 0.95, 0.86) * 1.5, vA * (1.0 - smoothstep(0.1, 0.5, d))); }`,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  stars.renderOrder = 0;
  scene.add(stars);
  // ---- moon ----
  const moonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { uVis: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader:
      GLSL_NOISE +
      `uniform float uVis; varying vec2 vUv;
      void main(){ vec2 p = (vUv - 0.5) * 2.0; float r = length(p);
        float disc = 1.0 - smoothstep(0.30, 0.32, r);
        float cr = vn(p * 7.0) * 0.6 + vn(p * 17.0) * 0.4; vec3 mc = vec3(0.95, 0.94, 0.88) * (0.78 + 0.3 * cr) - vec3(0.12) * smoothstep(0.55, 0.7, vn(p * 3.5 + 2.0));
        float sh = smoothstep(-0.05, 0.12, dot(p, normalize(vec2(-0.8, 0.35))) + 0.18);
        mc *= 0.3 + 0.7 * sh; float glow = exp(-r * 4.5) * 0.45 * (1.0 - disc);
        gl_FragColor = vec4(mc * disc * 1.6 + vec3(0.6, 0.7, 0.95) * glow, (disc + glow) * uVis); }`,
  });
  const moon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), moonMat);
  moon.renderOrder = 0;
  moon.frustumCulled = false;
  scene.add(moon);

  // ---- painted clouds (toon-banded, Firewatch style) ----
  GFX.cloudMat = new THREE.ShaderMaterial({
    fog: false,
    uniforms: {
      uL: { value: SUN_DIR.clone() },
      uLit: { value: new THREE.Color(1, 1, 1) },
      uMid: { value: new THREE.Color(0.9, 0.88, 0.86) },
      uShade: { value: new THREE.Color(0.6, 0.65, 0.75) },
      uRim: { value: new THREE.Color(1, 0.9, 0.7) },
      uFar: { value: new THREE.Color(0.9, 0.85, 0.8) },
    },
    vertexShader:
      'varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uL; uniform vec3 uLit; uniform vec3 uMid; uniform vec3 uShade; uniform vec3 uRim; uniform vec3 uFar; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 N = normalize(vN); float l = dot(N, uL) * 0.5 + 0.5; l += (vW.y - 700.0) * 0.0006;
        vec3 c = mix(uShade, uMid, smoothstep(0.36, 0.42, l)); c = mix(c, uLit, smoothstep(0.66, 0.72, l));
        vec3 V = normalize(cameraPosition - vW); float rim = pow(1.0 - abs(dot(N, V)), 4.0) * (0.4 + 0.6 * max(dot(-V, uL), 0.0)); c += uRim * rim * 0.55;
        float d = length(vW.xz - cameraPosition.xz); c = mix(c, uFar, smoothstep(700.0, 2500.0, d) * 0.8);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });

  // ---- weather ----
  // gfx-skies: thirteen weather types (src/skies.js); the old six without WebGL2
  const WX = window.SKIES
    ? SKIES.TYPES
    : {
        clear: { n: 0 },
        rain: {
          n: 1,
          col: [0.62, 0.68, 0.78],
          a: 0.5,
          size: 0.9,
          vel: [1.6, -24, 0.9],
          box: 48,
          streak: 1,
          wob: 0,
          fogMul: 0.5,
          fog: 0x8a95a2,
          sun: 0.3,
          cover: 1,
          over: 0.75,
          sky: 0x7d8796,
        },
        snow: {
          n: 1,
          col: [1, 1, 1],
          a: 0.9,
          size: 0.075,
          vel: [0.9, -2.1, 0.4],
          box: 44,
          streak: 0,
          wob: 0.9,
          fogMul: 0.45,
          fog: 0xdde3ea,
          sun: 0.5,
          cover: 1,
          over: 0.7,
          sky: 0xc8ced8,
        },
        sand: {
          n: 1.4,
          col: [0.9, 0.68, 0.42],
          a: 0.9,
          size: 0.16,
          vel: [15, -0.5, 5],
          box: 50,
          streak: 0,
          wob: 1.5,
          fogMul: 0.065,
          fog: 0xc8945a,
          sun: 0.45,
          cover: 0.3,
          over: 0.65,
          sky: 0xd0a070,
        },
        dust: {
          n: 0.45,
          col: [0.86, 0.76, 0.58],
          a: 0.35,
          size: 0.06,
          vel: [6, 0.3, 2],
          box: 56,
          streak: 0,
          wob: 1.2,
          fogMul: 0.68,
          fog: 0xd8c39a,
          sun: 0.85,
          cover: 0.45,
          over: 0.25,
          sky: 0xd9c9a6,
        },
        fog: { n: 0, fogMul: 0.62, fog: 0xdfe3e2, sun: 0.8, cover: 0.5, over: 0.2, sky: 0xd5dadc, mist: 1 },
      };
  const wxState = { type: 'clear', k: 0, target: 'clear', period: -1, force: null, timer: 0 };
  const wxGeo = new THREE.BufferGeometry();
  {
    const N = 6000,
      seed = new Float32Array(N * 3);
    for (let i = 0; i < N * 3; i++) seed[i] = Math.random();
    wxGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    wxGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  }
  const wxMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uVel: { value: new THREE.Vector3() },
      uBox: { value: 48 },
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uSize: { value: 1 },
      uScale: { value: 600 },
      uCol: { value: new THREE.Color() },
      uAlpha: { value: 0 },
      uStreak: { value: 0 },
      uWob: { value: 0 },
      uLight: { value: 1 },
      tDepth: { value: null },
      uNF: { value: new THREE.Vector2(0.12, 3400) },
      uRes: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: `attribute vec3 aSeed; uniform vec3 uVel; uniform float uBox; uniform float uTime; uniform vec3 uCam; uniform float uSize; uniform float uScale; uniform float uAlpha; uniform float uWob; varying float vA; varying float vZ;
      void main(){ vec3 p = aSeed * uBox + uVel * uTime;
        p.x += sin(uTime * 0.9 + aSeed.y * 40.0) * uWob; p.z += cos(uTime * 0.7 + aSeed.x * 40.0) * uWob; p.y += sin(uTime * 1.3 + aSeed.z * 30.0) * uWob * 0.3;
        p = mod(p - uCam, uBox) - uBox * 0.5 + uCam;
        vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; float d = -mv.z; vZ = d;
        gl_PointSize = min(uSize * uScale / max(d, 0.4), 90.0);
        vA = uAlpha * (1.0 - smoothstep(uBox * 0.3, uBox * 0.5, length(p - uCam))) * smoothstep(0.4, 1.6, d); }`,
    fragmentShader: `uniform vec3 uCol; uniform float uStreak; uniform float uLight; varying float vA; varying float vZ; uniform sampler2D tDepth; uniform vec2 uNF; uniform vec2 uRes;
      void main(){ ${window.SKIES ? `{ float dz = texture2D(tDepth, gl_FragCoord.xy / uRes).r; float z = dz * 2.0 - 1.0; float sd = 2.0 * uNF.x * uNF.y / (uNF.y + uNF.x - z * (uNF.y - uNF.x)); if (dz < 0.99999 && vZ > sd) discard; }` : ''} vec2 pc = gl_PointCoord - 0.5; float m = uStreak > 0.5 ? (1.0 - smoothstep(0.012, 0.03, abs(pc.x))) * (1.0 - smoothstep(0.25, 0.5, abs(pc.y))) : 1.0 - smoothstep(0.12, 0.5, length(pc));
        if (m * vA < 0.01) discard; gl_FragColor = vec4(uCol * uLight, vA * m); }`,
  });
  const wxPts = new THREE.Points(wxGeo, wxMat);
  wxPts.frustumCulled = false;
  wxPts.renderOrder = 5;
  // gfx-skies: the particles render to their own target, depth-tested by hand against the scene, and go on top of the clouds in the final pass
  if (SK) {
    wxMat.blending = THREE.CustomBlending;
    wxMat.blendSrc = THREE.SrcAlphaFactor;
    wxMat.blendDst = THREE.OneMinusSrcAlphaFactor;
    wxMat.blendSrcAlpha = THREE.OneFactor;
    wxMat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    wxMat.depthTest = false;
    SK.partScene.add(wxPts);
  } else scene.add(wxPts);
  const DESERTS = ['sand', 'nafud', 'thar', 'gobi', 'flaming'],
    DUSTY = ['steppe', 'iran', 'mesopotamia', 'loess', 'hejaz', 'gobi', 'yemen'],
    WETWEST = ['thrace', 'anatolia', 'pontic', 'caucasus', 'hyrcanian', 'levant'],
    MONS = ['indoplain', 'tropical', 'deccan', 'dryzone', 'southchina'];
  function hash2(a, b) {
    let h = (a * 374761393 + b * 668265263) | 0;
    h = ((h ^ (h >>> 13)) * 1274126177) | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function weatherOdds() {
    const ll = W.toLL(player.x, player.z),
      lon = ll[0],
      lat = ll[1];
    const dom = W.BIOME_KEYS[W.bio.dom[W.bioIndex(lon, lat)]];
    const m = HK.seasonMonth ? HK.seasonMonth() : 6.3;
    const sw = seasonWeights(m);
    const o = { rain: 0, snow: 0, sand: 0, dust: 0, fog: 0 };
    const summerish = sw.s + sw.sp * 0.6;
    if (MONS.includes(dom) || (lon > 73 && lat < 29 && lon < 123)) o.rain += m >= 5.2 && m <= 9.2 ? 0.55 : dom === 'southchina' ? 0.18 : 0.04;
    if (WETWEST.includes(dom) || dom === 'northchina' || dom === 'alpine')
      o.rain += 0.06 + (sw.w + sw.sp + sw.a) * 0.16 + (dom === 'northchina' ? sw.s * 0.25 : 0);
    if (sw.w > 0.3 && (lat > 33 || dom === 'tibet' || dom === 'alpine' || dom === 'caucasus')) {
      o.snow += sw.w * (dom === 'tibet' || dom === 'alpine' ? 0.6 : 0.42);
      o.rain *= 0.3;
    }
    if (player.y > 75) o.snow += 0.12;
    if (DESERTS.includes(dom) || (dom === 'nile' && Math.abs(W.riverQuery(player.x, player.z).d) > 60)) o.sand += 0.1 + summerish * 0.14;
    if (DUSTY.includes(dom)) o.dust += 0.07 + (sw.s + sw.a) * 0.15;
    const rq = W.riverQuery(player.x, player.z);
    const wet = (rq.i >= 0 && rq.d < rq.hw + 90) || W.OUT.lake > 0.05;
    if (DN.t > 0.97 || DN.t < 0.13)
      o.fog += wet ? 0.75 : WETWEST.includes(dom) || MONS.includes(dom) || dom === 'southchina' || dom === 'hyrcanian' ? 0.3 : 0.05;
    return o;
  }
  function pickWeather() {
    const period = Math.floor(performance.now() / 80000);
    const ll = W.toLL(player.x, player.z);
    const o = weatherOdds();
    if (wxState.force) return wxState.force;
    let u = hash2(period * 13 + 7, Math.floor(ll[0] / 3) * 101 + Math.floor(ll[1] / 3));
    for (const k of ['fog', 'snow', 'rain', 'sand', 'dust']) {
      if (u < o[k]) return k;
      u -= o[k];
    }
    return 'clear';
  }
  function updateWeather(dt) {
    if (SK) {
      // gfx-skies: the weather field decides; transitions fade the particles, fog and light as before
      const gy = player.y - EYE;
      const wetSpot = () => {
        const rq = W.riverQuery(player.x, player.z);
        return (rq.i >= 0 && rq.d < rq.hw + 90) || W.OUT.lake > 0.05;
      };
      SK.update({ px: player.x, pz: player.z, gy, dt, month: HK.seasonMonth ? HK.seasonMonth() : 6.3, tod: DN.t, wetSpot });
      wxState.target = started ? SK.localType() : 'fair';
    } else {
      wxState.timer -= dt;
      if (wxState.timer < 0) {
        wxState.timer = 3;
        wxState.target = started ? pickWeather() : 'clear';
        if (wxState.force) wxState.target = wxState.force;
      }
    }
    if (wxState.type !== wxState.target) {
      wxState.k -= dt / 7;
      if (wxState.k <= 0) {
        wxState.k = 0;
        wxState.type = wxState.target;
      }
    } else wxState.k = Math.min(1, wxState.k + dt / 9);
    const d = WX[wxState.type],
      k = wxState.k;
    const u = wxMat.uniforms;
    const n = d.n ? Math.round(Q.wx * d.n * k) : 0;
    wxGeo.setDrawRange(0, Math.min(6000, n));
    wxPts.visible = n > 0;
    if (n > 0) {
      u.uVel.value.set(d.vel[0], d.vel[1], d.vel[2]);
      u.uBox.value = d.box;
      u.uSize.value = d.size;
      u.uCol.value.setRGB(d.col[0], d.col[1], d.col[2]);
      u.uAlpha.value = d.a * Math.min(1, k * 1.5);
      u.uStreak.value = d.streak;
      u.uWob.value = d.wob;
      u.uTime.value = (performance.now() / 1000) % 600;
      u.uCam.value.copy(camera.position);
      u.uScale.value = renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
      u.uLight.value = (0.25 + 0.75 * DN.day) * (d.streak ? 0.75 - 0.3 * (d.over || 0) : 1) * (1 + (SK ? SK.S.flash * 2 : 0));
    }
  }
  // ---- bloom + light shafts ----
  let bl = null;
  const blScene = new THREE.Scene();
  const blQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  blScene.add(blQuad);
  const VQ = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const brightMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { tSrc: { value: null }, uTex: { value: new THREE.Vector2() }, uThr: { value: 1.2 }, tCloud: { value: null }, uCloudOn: { value: 0 } },
    vertexShader: VQ,
    fragmentShader: `uniform sampler2D tSrc; uniform vec2 uTex; uniform float uThr; uniform sampler2D tCloud; uniform float uCloudOn; varying vec2 vUv;
      void main(){ vec3 c = (texture2D(tSrc, vUv + uTex * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTex * vec2(1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTex * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTex * vec2(1.0, 1.0)).rgb) * 0.25;
        if (uCloudOn > 0.0) c *= 1.0 - texture2D(tCloud, vUv).a * 0.97; // gfx-skies: the sun's glow and rays stay behind the clouds
        float l = max(c.r, max(c.g, c.b)); float k = max(l - uThr, 0.0); k = k * k / (k + 0.6); gl_FragColor = vec4(min(c / max(l, 1e-4) * k, vec3(6.0)), 1.0); }`,
  });
  const blurMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } },
    vertexShader: VQ,
    fragmentShader: `uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
      void main(){ vec4 c = texture2D(tSrc, vUv) * 0.227; c += (texture2D(tSrc, vUv + uDir * 1.385) + texture2D(tSrc, vUv - uDir * 1.385)) * 0.316; c += (texture2D(tSrc, vUv + uDir * 3.23) + texture2D(tSrc, vUv - uDir * 3.23)) * 0.07; gl_FragColor = c; }`,
  });
  const copyMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { tSrc: { value: null }, uTex: { value: new THREE.Vector2() } },
    vertexShader: VQ,
    fragmentShader: `uniform sampler2D tSrc; uniform vec2 uTex; varying vec2 vUv; void main(){ gl_FragColor = vec4((texture2D(tSrc, vUv + uTex * vec2(-1.0,-1.0)).rgb + texture2D(tSrc, vUv + uTex * vec2(1.0,-1.0)).rgb + texture2D(tSrc, vUv + uTex * vec2(-1.0,1.0)).rgb + texture2D(tSrc, vUv + uTex * vec2(1.0,1.0)).rgb) * 0.25, 1.0); }`,
  });
  // gfx-light: the clear sky around the sun (for rays, with clouds masked out) and the far scenery premultiplied by farness (for depth of field), both at low resolution
  const DEPTH_GLSL = `uniform sampler2D tDepth; uniform vec2 uNF; float linD(float d){ float z = d * 2.0 - 1.0; return 2.0 * uNF.x * uNF.y / (uNF.y + uNF.x - z * (uNF.y - uNF.x)); }`;
  const sunMaskMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tSrc: { value: null },
      tDepth: { value: null },
      tCloud: { value: null },
      uCloudOn: { value: 0 },
      uNF: postMat.uniforms.uNF,
      uSun: postMat.uniforms.uSun,
      uAspect: postMat.uniforms.uAspect,
    },
    vertexShader: VQ,
    fragmentShader:
      DEPTH_GLSL +
      `uniform sampler2D tSrc; uniform sampler2D tCloud; uniform float uCloudOn; uniform vec3 uSun; uniform float uAspect; varying vec2 vUv;
      void main(){ float d = texture2D(tDepth, vUv).r; float sky = (d >= 0.99999 || linD(d) > 2900.0) ? 1.0 : 0.0; float r = length((vUv - uSun.xy) * vec2(uAspect, 1.0));
        if (uCloudOn > 0.0) sky *= 1.0 - texture2D(tCloud, vUv).a;
        vec3 c = min(texture2D(tSrc, vUv).rgb, vec3(3.0)); float l = dot(c, vec3(0.3, 0.5, 0.2));
        gl_FragColor = vec4(c * sky * (0.12 + exp(-r * 5.5) * 0.9) * smoothstep(0.35, 1.1, l), 1.0); }`,
  });
  const farMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tSrc: { value: null },
      tDepth: { value: null },
      uNF: postMat.uniforms.uNF,
      uDofR: postMat.uniforms.uDofR,
      uInvProj: postMat.uniforms.uInvProj,
      uCamW: postMat.uniforms.uCamW,
      uTex: { value: new THREE.Vector2() },
    },
    vertexShader: VQ,
    fragmentShader:
      DEPTH_GLSL +
      `uniform sampler2D tSrc; uniform vec2 uDofR; uniform vec2 uTex; uniform mat4 uInvProj; uniform mat4 uCamW; varying vec2 vUv;
      vec4 tap(vec2 o){ vec2 uv = vUv + uTex * o; float d = texture2D(tDepth, uv).r; float ld = linD(d);
        vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); float hy = (mat3(uCamW) * (p.xyz / p.w)).y;
        float f = (d >= 0.99999 || ld > 2900.0) ? 0.0 : smoothstep(uDofR.x * 0.8, uDofR.y, ld) * (1.0 - smoothstep(140.0, 260.0, hy)); return vec4(min(texture2D(tSrc, uv).rgb, vec3(8.0)) * f, f); }
      void main(){ gl_FragColor = (tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.25; }`,
  });
  // gfx-light: ambient occlusion from the depth buffer (scalable, half resolution), then an edge-aware blur that keeps it from bleeding across silhouettes
  const ssaoMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDepth: { value: null },
      uNF: postMat.uniforms.uNF,
      uInvProj: postMat.uniforms.uInvProj,
      uProj: postMat.uniforms.uProj,
      uTex: { value: new THREE.Vector2() },
      uN: { value: 8 },
      uR: { value: 1.3 },
      uK: { value: 1.0 },
    },
    vertexShader: VQ,
    fragmentShader:
      DEPTH_GLSL +
      `uniform mat4 uInvProj; uniform mat4 uProj; uniform vec2 uTex; uniform int uN; uniform float uR; uniform float uK; varying vec2 vUv;
      vec3 vp(vec2 uv){ float d = texture2D(tDepth, uv).r; vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
      void main(){
        float d0 = texture2D(tDepth, vUv).r; if (d0 >= 0.99999) { gl_FragColor = vec4(1.0, 4000.0, 0.0, 1.0); return; }
        vec3 P = vp(vUv); float dist = -P.z; if (dist > 230.0) { gl_FragColor = vec4(1.0, dist, 0.0, 1.0); return; }
        vec3 pr = vp(vUv + vec2(uTex.x, 0.0)), pl = vp(vUv - vec2(uTex.x, 0.0)), pu = vp(vUv + vec2(0.0, uTex.y)), pd = vp(vUv - vec2(0.0, uTex.y));
        vec3 dx = abs(pr.z - P.z) < abs(P.z - pl.z) ? pr - P : P - pl; vec3 dy = abs(pu.z - P.z) < abs(P.z - pd.z) ? pu - P : P - pd;
        vec3 N = normalize(cross(dx, dy)); if (dot(N, -P) < 0.0) N = -N;
        float R = uR + dist * 0.008; float rs = min(R * uProj[1][1] * 0.5 / dist, 0.12); float asp = uProj[0][0] / uProj[1][1];
        float rnd = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
        float occ = 0.0; float fn = float(uN);
        for (int i = 0; i < 16; i++) { if (i >= uN) break;
          float a = (float(i) + 0.5) / fn; float th = a * fn * 2.39996 + rnd; vec2 uv = vUv + vec2(cos(th) * asp, sin(th)) * rs * a;
          vec3 v = vp(uv) - P; float vv = dot(v, v); float f = max(R * R - vv, 0.0) / (R * R);
          occ += f * f * max(dot(v, N) - 0.02 - dist * 0.0015, 0.0) / (vv + 0.05 + dist * 0.002);
        }
        float ao = clamp(1.0 - occ * uK * 2.2 / fn, 0.0, 1.0); ao = mix(ao, 1.0, smoothstep(140.0, 230.0, dist));
        gl_FragColor = vec4(ao, dist, 0.0, 1.0); }`,
  });
  const aoBlurMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } },
    vertexShader: VQ,
    fragmentShader: `uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
      void main(){ vec4 c = texture2D(tSrc, vUv); float s = c.r, ws = 1.0;
        for (int k = -3; k <= 3; k++) { if (k == 0) continue; vec4 o = texture2D(tSrc, vUv + uDir * float(k)); float w = exp(-float(k * k) * 0.18) * exp(-abs(o.g - c.g) / (c.g * 0.04 + 0.08)); s += o.r * w; ws += w; }
        gl_FragColor = vec4(s / ws, c.g, 0.0, 1.0); }`,
  });
  function ensureBloom() {
    const w = rt.width,
      h = rt.height,
      sh = Q.bloom < 1 ? 3 : 2,
      ao = Q.ao ? 1 : 0;
    if (bl && bl.w === w && bl.h === h && bl.sh === sh && bl.ao === ao) return;
    // Lodestone 0.1.4: the last two sizes are kept (dynamic resolution steps back and forth between them)
    const old = BL_CACHE.findIndex(b => b.w === w && b.h === h && b.sh === sh && b.ao === ao);
    if (old >= 0) bl = BL_CACHE.splice(old, 1)[0];
    else {
      const mk = d => new THREE.WebGLRenderTarget(Math.max(1, w >> d), Math.max(1, h >> d), { type: THREE.HalfFloatType, depthBuffer: false });
      bl = { w, h, sh, ao, t: [mk(sh), mk(sh), mk(sh + 1), mk(sh + 1), mk(sh), mk(sh), mk(sh)].concat(ao ? [mk(1), mk(1)] : []) };
    }
    BL_CACHE.unshift(bl);
    while (BL_CACHE.length > 2) for (const t of BL_CACHE.pop().t) t.dispose();
  }
  const BL_CACHE = [];
  function pass(mat, target) {
    blQuad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(blScene, postCam);
  }
  function bloomPasses() {
    const [A, B2, C2, D] = bl.t;
    brightMat.uniforms.tSrc.value = rt.texture;
    brightMat.uniforms.uTex.value.set(1 / rt.width, 1 / rt.height);
    brightMat.uniforms.uThr.value = 1.2 - 0.25 * DN.night;
    pass(brightMat, A);
    blurMat.uniforms.tSrc.value = A.texture;
    blurMat.uniforms.uDir.value.set(1 / A.width, 0);
    pass(blurMat, B2);
    blurMat.uniforms.tSrc.value = B2.texture;
    blurMat.uniforms.uDir.value.set(0, 1 / A.height);
    pass(blurMat, A);
    copyMat.uniforms.tSrc.value = A.texture;
    copyMat.uniforms.uTex.value.set(0.5 / A.width, 0.5 / A.height);
    pass(copyMat, C2);
    blurMat.uniforms.tSrc.value = C2.texture;
    blurMat.uniforms.uDir.value.set(1.5 / C2.width, 0);
    pass(blurMat, D);
    blurMat.uniforms.tSrc.value = D.texture;
    blurMat.uniforms.uDir.value.set(0, 1.5 / C2.height);
    pass(blurMat, C2);
    postMat.uniforms.tBloomA.value = A.texture;
    postMat.uniforms.tBloomB.value = C2.texture;
  }
  function farPasses() {
    const F = bl.t[4],
      G = bl.t[5];
    farMat.uniforms.tSrc.value = rt.texture;
    farMat.uniforms.tDepth.value = rt.depthTexture;
    farMat.uniforms.uTex.value.set(1 / rt.width, 1 / rt.height);
    pass(farMat, F);
    for (const k of [0.8, 1.4]) {
      blurMat.uniforms.tSrc.value = F.texture;
      blurMat.uniforms.uDir.value.set(k / F.width, 0);
      pass(blurMat, G);
      blurMat.uniforms.tSrc.value = G.texture;
      blurMat.uniforms.uDir.value.set(0, k / F.height);
      pass(blurMat, F);
    }
    postMat.uniforms.tFar.value = F.texture;
  }
  function aoPasses() {
    const A1 = bl.t[7],
      A2 = bl.t[8];
    const su = ssaoMat.uniforms;
    su.tDepth.value = rt.depthTexture;
    su.uTex.value.set(1 / A1.width, 1 / A1.height);
    su.uN.value = Q.ao;
    su.uR.value = AOK.radius;
    su.uK.value = AOK.strength;
    pass(ssaoMat, A1);
    aoBlurMat.uniforms.tSrc.value = A1.texture;
    aoBlurMat.uniforms.uDir.value.set(1 / A1.width, 0);
    pass(aoBlurMat, A2);
    aoBlurMat.uniforms.tSrc.value = A2.texture;
    aoBlurMat.uniforms.uDir.value.set(0, 1 / A1.height);
    pass(aoBlurMat, A1);
    postMat.uniforms.tAO.value = A1.texture;
  }
  // the knobs of the Light pass (admin / tuning): set ATM.x = 0 to switch a part off
  GFX.post = postMat.uniforms;
  const ATM = (GFX.atm = {
    bloom: 1,
    rays: 1,
    dof: 1,
    ssr: 1,
    rim: 1,
    grade: 1,
    soft: 1,
    ao: 1,
    valleyFog: 1,
    motes: 1,
    fireShadow: 1,
    dust: 1,
    clouds: 1,
    shadows: 1,
  });
  const AOK = (GFX.aoK = { radius: 1.7, strength: 2.4, mix: 0.8 });
  const sunScr = new THREE.Vector3();
  const SK_BLANK = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  SK_BLANK.needsUpdate = true;
  // Lodestone 0.1.4: the fire's cube shadow (6 views) is drawn here, at most 20 times a second, with only what can throw a
  // shadow in firelight 26 m across: the ground chunks, the trees of far chunks and the scattered boulders are left out
  // (in 0.1.3 every one of them was drawn six times a frame: 1.25 M triangles on Medium became 4.1 M on High)
  const _fsOff = [];
  // it runs inside the renderer's own shadow step (three.js can only draw shadows while a frame is being rendered)
  const shadowRender = renderer.shadowMap.render.bind(renderer.shadowMap);
  renderer.shadowMap.render = (lights, scn, cam) => {
    if (fireL && fireL.userData.redraw && scn === scene) {
      fireL.userData.redraw = false;
      if (fireL.visible && fireL.intensity > 0 && fireL.castShadow && lights.includes(fireL)) {
        for (const c of chunks.values()) {
          if (c.terrain && c.terrain.castShadow) _fsOff.push(c.terrain);
          if (c.veg && c.veg.castShadow && chunkDist(c.cx, c.cz, fireL.position.x, fireL.position.z) > 30) _fsOff.push(c.veg);
        }
        for (const k in rmesh) if (rmesh[k].castShadow) _fsOff.push(rmesh[k]);
        for (const m of _fsOff) m.castShadow = false;
        fireL.shadow.needsUpdate = true;
        GFX.fireShadowN = (GFX.fireShadowN || 0) + 1; // test hook: how often the fire's shadow was drawn
        try {
          shadowRender([fireL], scn, cam);
        } finally {
          for (const m of _fsOff) m.castShadow = true;
          _fsOff.length = 0;
        }
      }
    }
    shadowRender(lights, scn, cam); // the sun (the fire's map is only redrawn above)
  };
  GFX.render = () => {
    {
      // Lodestone 0.1.2: the sun's shadows can be switched off for the benchmark's effects pass (a change recompiles the shaders once)
      const sh = Q.shadow > 0 && !!ATM.shadows;
      if (sun.castShadow !== sh) sun.castShadow = sh;
    }
    if (POST && rt) {
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      if (SK) {
        // gfx-skies: clouds at low resolution, then the weather particles, both read the scene's depth
        const P = SK.POST_U;
        const cl = !!ATM.clouds; // Lodestone 0.1.2: clouds can be switched off (admin, benchmark effects pass)
        P.uSkL.value.z = cl ? 1 : 0;
        P.tSkCloud.value = cl ? SK.renderClouds(camera, rt.depthTexture, rt.width, rt.height) : SK_BLANK;
        const wu = wxMat.uniforms;
        wu.tDepth.value = rt.depthTexture;
        wu.uNF.value.set(camera.near, camera.far);
        wu.uRes.value.set(rt.width, rt.height);
        P.tSkPart.value = wxPts.visible ? SK.renderParticles(camera, rt.width, rt.height) : SK_BLANK;
        brightMat.uniforms.tCloud.value = P.tSkCloud.value;
        brightMat.uniforms.uCloudOn.value = cl ? 1 : 0;
        sunMaskMat.uniforms.tCloud.value = P.tSkCloud.value;
        sunMaskMat.uniforms.uCloudOn.value = cl ? 1 : 0;
      }
      const pu = postMat.uniforms;
      ensureBloom();
      pu.uProj.value.copy(camera.projectionMatrix);
      pu.uInvProj.value.copy(camera.projectionMatrixInverse);
      pu.uCamW.value.copy(camera.matrixWorld);
      pu.uNF.value.set(camera.near, camera.far);
      pu.uAspect.value = camera.aspect;
      pu.uTime.value = (performance.now() / 1000) % 1000;
      // the sun on screen (also drives the rim light's direction)
      sunScr.copy(DN.sun).multiplyScalar(1000).add(camera.position).project(camera);
      camera.getWorldDirection(tV);
      const facing = smoothJ(0.2, 0.7, tV.dot(DN.sun)),
        ov = 1 - (WX[wxState.type].over || 0) * wxState.k;
      pu.uSun.value.set(sunScr.x * 0.5 + 0.5, sunScr.y * 0.5 + 0.5, sunScr.z < 1 ? facing * DN.day * ov : 0);
      if (Q.bloom && ATM.bloom) {
        bloomPasses();
        pu.uBloom.value = (0.55 + DN.night * 0.35) * (Q.bloom < 1 ? 0.85 : 1);
      } else pu.uBloom.value = 0;
      if (Q.shafts && ATM.rays && DN.day > 0.05 && pu.uSun.value.z > 0.01) {
        sunMaskMat.uniforms.tSrc.value = rt.texture;
        sunMaskMat.uniforms.tDepth.value = rt.depthTexture;
        pass(sunMaskMat, bl.t[6]);
        pu.tSun.value = bl.t[6].texture;
        pu.uShaft.value = 0.75;
        pu.uSteps.value = Q.shafts;
      } else pu.uShaft.value = 0;
      if (ATM.dof) {
        farPasses();
        pu.uDof.value = 0.6 * (1 - 0.4 * (WX[wxState.type].over || 0) * wxState.k);
      } else pu.uDof.value = 0;
      if (Q.ao && ATM.ao && bl.ao) {
        aoPasses();
        pu.uAO.value = AOK.mix * (1 - 0.35 * DN.night);
      } else pu.uAO.value = 0;
      pu.uSSR.value = ATM.ssr ? Q.ssr | 0 : 0;
      {
        const back = 0.35 + 0.65 * smoothJ(-0.2, 0.8, tV.dot(DN.sun));
        pu.uRim.value.set(sun.color.r, sun.color.g, sun.color.b, ATM.rim ? sun.intensity * 0.16 * back * (0.4 + 0.6 * DN.day) * ov : 0);
      }
      if (outRT) {
        // Lodestone 0.1.3: below 100% render scale, finish at the internal size, then upscale and sharpen to the canvas
        renderer.setRenderTarget(outRT);
        renderer.render(postScene, postCam);
        upMat.uniforms.uSharp.value = RS.sharp;
        renderer.setRenderTarget(null);
        renderer.render(upScene, postCam);
      } else {
        renderer.setRenderTarget(null);
        renderer.render(postScene, postCam);
      }
    } else renderer.render(scene, camera);
  };

  // ---- the clock and the light ----
  GFX.setTime = t => {
    DN.t = ((t % 1) + 1) % 1;
  };
  GFX.getTime = () => DN.t;
  GFX.timeName = () => {
    const t = DN.t;
    return t < 0.04
      ? 'Dawn'
      : t < 0.17
        ? 'Morning'
        : t < 0.33
          ? 'Midday'
          : t < 0.46
            ? 'Afternoon'
            : t < 0.53
              ? 'Dusk'
              : t < 0.7
                ? 'Evening'
                : t < 0.92
                  ? 'Deep night'
                  : 'Before dawn';
  };
  GFX.sky = SK;
  // gfx-skies: setWeather(type, 'here' | 'front'); null returns to the weather field
  GFX.setWeather = (w, mode) => {
    if (SK) {
      if (w && !WX[w]) w = null;
      SK.setForce(w, mode || 'here', player.x, player.z);
      if (w && mode !== 'front') {
        wxState.type = w;
        wxState.target = w;
        wxState.k = 1;
        SK.S.local = SK.S.localRaw = w;
      }
      return;
    }
    GFX._setWeatherOld(w);
  };
  GFX.weatherNow = () => ({
    type: wxState.type,
    k: wxState.k,
    label: (WX[wxState.type] || {}).label,
    wet: SK ? SK.S.wet : 0,
    snow: SK ? SK.S.snow : 0,
    base: SK ? Math.round(SK.S.base) : 0,
    ground: SK ? Math.round(SK.S.ground) : 0,
    force: SK && SK.S.force ? SK.S.force.type + ' (' + SK.S.force.mode + ')' : null,
    storms: SK ? SK.S.storms.length / 2 : 0,
  });
  GFX._setWeatherOld = w => {
    wxState.force = w && WX[w] ? w : null;
    wxState.timer = 0;
    if (w && WX[w]) {
      wxState.type = w;
      wxState.target = w;
      wxState.k = 1;
    }
  };
  GFX.weather = () => wxState.type;
  const DUSTMEM = { k: 0 }; // gfx-light: dust in the air lingers after a dust day or sandstorm, for redder sunsets
  function applyLight(dt) {
    {
      const dz = wxState.type === 'dust' || wxState.type === 'sand' ? wxState.k : 0;
      DUSTMEM.k = dz > DUSTMEM.k ? DUSTMEM.k + (dz - DUSTMEM.k) * Math.min(1, dt * 0.2) : DUSTMEM.k * Math.exp(-dt / 240);
    }
    const th = DN.t * Math.PI * 2;
    DN.sun.copy(dirAt(th, 0.42));
    DN.moon.copy(dirAt(th + Math.PI + 0.3, 0.5));
    const sy = DN.sun.y,
      my = DN.moon.y;
    DN.day = smoothJ(-0.07, 0.1, sy);
    DN.night = 1 - smoothJ(-0.2, 0.0, sy);
    DN.twi = Math.max(0, 1 - Math.abs(sy - 0.03) / 0.26);
    GFX.night = DN.night;
    GFX.day = DN.day;
    const wd = WX[wxState.type],
      wk = wxState.k;
    const over = (wd.over || 0) * wk,
      twi = DN.twi * (1 - over * 0.8),
      night = DN.night;
    // sky
    const su = skyMat.uniforms;
    su.zen.value.copy(palCur.zen).lerp(NIGHTP.zen, night);
    su.zen.value.multiplyScalar(1 - twi * 0.18 * (1 - night));
    su.hor.value.copy(palCur.hor).lerp(NIGHTP.hor, night);
    su.sunc.value.copy(palCur.sun).lerp(SETSUN, twi * 0.7);
    su.sdir.value.copy(DN.sun);
    su.mdir.value.copy(DN.moon);
    su.setc.value.copy(SETC).lerp(SETC2, smoothJ(0.05, -0.15, sy));
    su.twi.value = twi * 0.85;
    su.sunVis.value = smoothJ(-0.06, 0.02, sy) * (1 - over * 0.9);
    su.moonVis.value = night * smoothJ(-0.05, 0.1, my) * (1 - over * 0.8);
    su.overcast.value = over;
    su.wxc.value.set(wd.sky || 0x888888).lerp(NIGHTP.hor, night * 0.85);
    // fog + haze
    scene.fog.color.copy(palCur.fog).lerp(NIGHTP.fog, night);
    tC1.copy(SETC).multiplyScalar(0.9);
    scene.fog.color.lerp(tC1, twi * 0.3);
    if (wk > 0 && wd.fog) {
      tC2.set(wd.fog).lerp(NIGHTP.fog, night * 0.8);
      scene.fog.color.lerp(tC2, wk * 0.85);
    }
    const fm = 1 + ((wd.fogMul || 1) - 1) * wk;
    scene.fog.far = palCur.far * 1.45 * fm * (1 - night * 0.12);
    scene.fog.near = 90 * Math.max(0.15, fm * fm);
    HAZE_U.uHazeFar.value
      .copy(su.hor.value)
      .lerp(su.zen.value, 0.4)
      .lerp(scene.fog.color, 0.35 + over * 0.5);
    let mist = wd.mist ? wk : 0;
    HAZE_U.uMist.value += (mist - HAZE_U.uMist.value) * Math.min(1, dt * 0.5);
    {
      const rq = W.riverQuery(player.x, player.z);
      const gy = player.y - EYE;
      HAZE_U.uMistY.value = rq.i >= 0 && rq.d < rq.hw + 120 ? Math.min(gy, rq.h + 3) : gy - 2;
      // Caravan 0.2: high up the air clears and you see farther, with haze lying in the valleys below
      const altK = smoothJ(60, 260, gy);
      ALT.k += (altK - ALT.k) * Math.min(1, dt * 0.5);
      scene.fog.far *= 1 + 0.6 * ALT.k;
      scene.fog.near *= 1 + 0.8 * ALT.k;
      VIEW = Q.view * (1 + 0.4 * ALT.k);
      HAZE_U.uValley.value = ALT.k * (1 - night * 0.5) * (1 - over * 0.5);
    }
    // sun / moon light
    const sunMul = 1 + ((wd.sun || 1) - 1) * wk;
    if (sy > -0.04) {
      GFX.lightDir.copy(DN.sun);
      sun.color.copy(palCur.sun).lerp(SETSUN, twi * 0.75);
      sun.intensity = 3.0 * smoothJ(-0.04, 0.16, sy) * sunMul;
    } else {
      GFX.lightDir.copy(DN.moon);
      sun.color.copy(NIGHTP.moon);
      sun.intensity = 0.95 * smoothJ(-0.04, -0.2, sy) * smoothJ(0.0, 0.25, my) * (1 - over * 0.6);
    }
    if (GFX.lightDir.y < 0.08) {
      GFX.lightDir.y = 0.08;
      GFX.lightDir.normalize();
    }
    hemi.color.copy(palCur.hs).lerp(NIGHTP.hs, night);
    hemi.groundColor.copy(palCur.hg).lerp(NIGHTP.hg, night);
    if (twi > 0) {
      tC3.copy(SETC);
      hemi.color.lerp(tC3, twi * 0.25 * (1 - night));
    }
    hemi.intensity = (1.75 - 0.95 * night) * (1 - twi * 0.15) * (1 + over * 0.15);
    if (SK && wd.precip) hemi.intensity *= 1 - 0.3 * over; // gfx-skies: rain and storms dim the whole sky's light
    {
      const V = STYLE_U.uVal.value,
        dayV = V * (1 - night);
      if (V > 0) {
        // stronger sun against a dimmer, cooler sky fill: deeper, bluer shadows
        if (sy > -0.04) sun.intensity *= 1 + 0.15 * V;
        hemi.intensity *= 1 - 0.14 * dayV; // gfx-light (v22.4): slightly softer than +22% / -22%, since AO now darkens the corners
        tC3.copy(su.zen.value);
        hemi.color.lerp(tC3, 0.12 * dayV);
        // a teal-blue sky and blue atmospheric haze that starts nearer, so distant hills layer into the sky
        tC3.setRGB(0.26, 0.52, 0.8);
        su.zen.value.lerp(tC3, 0.35 * dayV * (1 - over));
        tC3.setRGB(0.7, 0.85, 0.95);
        su.hor.value.lerp(tC3, 0.45 * dayV * (1 - over) * (1 - twi));
        tC3.copy(su.zen.value).lerp(su.hor.value, 0.55);
        scene.fog.color.lerp(tC3, 0.45 * dayV * (1 - over * 0.6) * (1 - (wd.fog ? wk * 0.85 : 0)));
        scene.fog.near *= 1 - 0.45 * V;
        scene.fog.far *= 1 - 0.15 * V;
        HAZE_U.uHazeFar.value
          .copy(su.hor.value)
          .lerp(su.zen.value, 0.5)
          .lerp(scene.fog.color, 0.3 + over * 0.5);
      }
    }
    if (wk > 0 && wd.fog && SK) HAZE_U.uHazeFar.value.lerp(scene.fog.color, wk * Math.min(1, 0.3 + (wd.over || 0))); // gfx-skies: far haze takes the weather's colour
    // post, rim, water, stars, moon, clouds
    postMat.uniforms.uExposure.value = (0.92 + night * 0.48) * (1 + 0.05 * STYLE_U.uVal.value * (1 - night));
    postMat.uniforms.uNight.value = night;
    RIM_U.uRimCol.value.copy(sun.color).multiplyScalar(Math.min(1.2, sun.intensity * 0.42));
    RIM_U.uLDir.value.copy(GFX.lightDir);
    RIM_U.uNight.value = night;
    WATER_U.uZen.value.copy(su.zen.value).lerp(su.wxc.value, over);
    WATER_U.uHor.value.copy(su.hor.value).lerp(scene.fog.color, 0.3 + over * 0.5);
    WATER_U.uSunW.value.copy(GFX.lightDir);
    WATER_U.uSunC.value.copy(sun.color).multiplyScalar(sun.intensity * 0.5);
    starGeo.setDrawRange(0, Q.stars);
    starMat.uniforms.uNight.value = night * (1 - over);
    starMat.uniforms.uTime.value = performance.now() / 1000;
    starMat.uniforms.uPx.value = iPR(); // 0.1.3: stars are drawn at the internal size
    stars.position.copy(camera.position);
    stars.rotation.set(0.66, 0, 0);
    stars.rotateY(th * 0.5);
    moon.position.copy(DN.moon).multiplyScalar(2500).add(camera.position);
    moon.scale.setScalar(260);
    moon.lookAt(camera.position);
    moonMat.uniforms.uVis.value = smoothJ(-0.02, 0.06, my) * (0.35 + 0.65 * night) * (1 - over * 0.85);
    const cu = GFX.cloudMat.uniforms;
    cu.uL.value.copy(sy > -0.05 ? DN.sun : DN.moon);
    tC1
      .setRGB(1, 1, 1)
      .lerp(sun.color, 0.35 + twi * 0.4)
      .multiplyScalar(1.05 * DN.day + 0.1 * night);
    cu.uLit.value.copy(tC1).lerp(su.wxc.value, over * 0.8);
    cu.uMid.value
      .copy(su.hor.value)
      .lerp(tC1, 0.55)
      .lerp(su.wxc.value, over * 0.5);
    cu.uShade.value
      .copy(su.zen.value)
      .lerp(su.hor.value, 0.45)
      .multiplyScalar(0.85 - over * 0.15)
      .lerp(su.wxc.value, over * 0.5)
      .multiplyScalar(1 - over * 0.3);
    cu.uRim.value.copy(sun.color).multiplyScalar(0.6 * DN.day + 0.08 * night);
    cu.uFar.value.copy(su.hor.value).lerp(scene.fog.color, 0.3);
    GFX.cloudCover = Math.min(1, 0.55 + ((wd.cover || 0.55) - 0.55) * wk);
    // gfx-light colour grade: the region's tint, warmer and richer at golden hour, a touch cooler and paler under a high sun, flatter under cloud, dustier in dust
    {
      const pu = postMat.uniforms,
        gk = ATM.grade ? 1 : 0,
        gold = twi * (1 - night),
        noon = smoothJ(0.45, 0.9, sy) * (1 - over),
        dusty = (wxState.type === 'dust' || wxState.type === 'sand' ? wk : 0) + DUSTMEM.k * 0.6; // DUSTMEM: red sunsets for a while after dust
      tC3.copy(palCur.gr);
      tC3.r *= 1 + 0.05 * gold - 0.01 * noon + 0.03 * dusty + 0.07 * gold * Math.min(1, dusty);
      tC3.g *= 1 + 0.005 * gold;
      tC3.b *= 1 - 0.07 * gold + 0.012 * noon - 0.05 * dusty;
      pu.uGain.value.set(1 + (tC3.r - 1) * gk, 1 + (tC3.g - 1) * gk, 1 + (tC3.b - 1) * gk);
      pu.uLift.value.set(0.004, 0.008, 0.02).multiplyScalar(gk * (0.6 + night * 0.8));
      pu.uSat.value = 1 + (palCur.sat * (1 + 0.06 * gold - 0.03 * noon - 0.08 * over) - 1) * gk;
      ATMOS.soft[0] = ATM.soft ? 0.07 : 0;
      ATMOS.soft[2] = SUN_BOX.half * 2;
      ATMOS.soft[3] = 1799;
    } // soft shadows: the main shadow box (sc)
    if (SK) {
      // gfx-skies: light the volumetric clouds, their shadows, the low layer, rainbow and heat shimmer
      const S = SK.S,
        cu2 = SK.cloudMat.uniforms,
        P = SK.POST_U;
      const sunUp = sy > -0.05;
      const lit = Math.max(0, sun.intensity / Math.max(0.2, sunMul));
      cu2.uSun.value.copy(sunUp ? DN.sun : DN.moon);
      if (cu2.uSun.value.y < 0.03) {
        cu2.uSun.value.y = 0.03;
        cu2.uSun.value.normalize();
      }
      cu2.uSunC.value.copy(sun.color).multiplyScalar(lit * 0.5);
      cu2.uAmbTop.value.copy(hemi.color).multiplyScalar(hemi.intensity * 0.34);
      cu2.uAmbBot.value
        .copy(hemi.groundColor)
        .lerp(scene.fog.color, 0.5)
        .multiplyScalar(hemi.intensity * 0.24);
      cu2.uHaze.value.copy(su.hor.value).lerp(su.wxc.value, over).lerp(scene.fog.color, 0.35);
      cu2.uCirrus.value = 0.6 * (1 - over) * (0.12 + 0.88 * DN.day + 0.5 * twi);
      cu2.uCirC.value
        .copy(sun.color)
        .multiplyScalar(lit * 0.32 + 0.05)
        .add(tC1.copy(cu2.uAmbTop.value).multiplyScalar(1.3));
      cu2.uSteps.value = Q.vc[1];
      cu2.uLSteps.value = Q.vc[2];
      cu2.uFade.value.set(2600, 12500);
      SK.SH_U.uSkSun.value.copy(DN.sun);
      SK.SH_U.uSkSh.value.z = DN.day * Math.max(0, 0.7 - over * 0.65);
      P.uSkL.value.set(S.base, S.ground, 1, 1);
      P.uSkFogFar.value = scene.fog.far;
      const lowL = hemi.intensity * 0.3 + lit * 0.12;
      P.uSkDustC.value.setRGB(0.86, 0.63, 0.4).multiplyScalar(lowL);
      if (wd.snow) P.uSkRainC.value.setRGB(0.82, 0.85, 0.9).multiplyScalar(lowL * 1.1);
      else P.uSkRainC.value.setRGB(0.5, 0.55, 0.62).multiplyScalar(lowL * 0.9);
      const bow =
        S.bowT > 0
          ? Math.min(1, S.bowT / 20) *
            Math.min(1, (150 - S.bowT) / 10) *
            smoothJ(0.02, 0.08, sy) *
            (1 - smoothJ(0.45, 0.6, sy)) *
            Math.max(0, 1 - over * 1.4)
          : 0;
      P.uSkBow.value.set(-DN.sun.x, -DN.sun.y, -DN.sun.z, bow);
      {
        const ll = W.toLL(player.x, player.z);
        const dom = W.BIOME_KEYS[W.bio.dom[W.bioIndex(ll[0], ll[1])]];
        const m = HK.seasonMonth ? HK.seasonMonth() : 6.3;
        const sw = seasonWeights(m);
        const hot =
          (DESERTS.includes(dom) || dom === 'nile' || dom === 'hejaz' || dom === 'incense') && (wxState.type === 'clear' || wxState.type === 'fair')
            ? DN.day * (0.35 + 0.65 * (sw.s + sw.sp * 0.4)) * wk
            : 0;
        P.uSkShim.value += (hot - P.uSkShim.value) * Math.min(1, dt * 0.3);
      }
      P.uSkTime.value = performance.now() / 1000;
      if (S.flash > 0) {
        const f = S.flash * (S.flashK || 1);
        hemi.intensity += f * 2.2;
        tC2.setRGB(0.75, 0.8, 1).multiplyScalar(f * 0.5);
        su.zen.value.add(tC2);
        su.hor.value.add(tC2);
      }
      SEASON_U.uWet.value = S.wet;
      SEASON_U.uSnowWx.value = S.snow;
      SEASON_U.uWetSky.value.copy(su.zen.value).lerp(su.hor.value, 0.6).lerp(su.wxc.value, over);
    }
  }
  GFX.update = (dt, now) => {
    {
      const ct = HK.clockT ? HK.clockT() : null;
      DN.t = ct === null || ct === undefined ? (DN.t + dt / DN.len) % 1 : ct;
    } // Caravan 0.3: the journey's day clock drives the sun
    updateWeather(dt);
    applyLight(dt);
    if (GFX.lifeUpdate) GFX.lifeUpdate(dt, now);
    if (GFX.groundUpdate) GFX.groundUpdate(dt, now);
  };
  GFX.siteBuilt = s => {
    if (GFX.onSite) GFX.onSite(s, true);
  };
  GFX.siteGone = s => {
    if (GFX.onSite) GFX.onSite(s, false);
  };
  GFX.look = () => LOOK;
  GFX.setSurf = (on, normals) => SURF.set(on, normals);
  GFX.surf = SURF;
  GFX.setLook = name => {
    LOOK = name === 'classic' ? 'classic' : 'valheim';
    STYLE_U.uVal.value = LOOK === 'valheim' ? 1 : 0;
    try {
      localStorage.setItem('silkroad_look', LOOK);
    } catch (e) {}
    if (GFX.regrowGrass) GFX.regrowGrass();
    document.querySelectorAll('#pm-look button').forEach(b => b.classList.toggle('on', b.dataset.look === LOOK));
  };
  window.__gfx = GFX;
  GFX.renderSettings = RENDER; // 0.1.3

  // ================= v13 LIFE: birds, herds, people at work, smoke, flags, lanterns, wheels, windmills, boats =================
  // One animated material drives everything that moves on the GPU: legs (1), wings (2), flags (3), awnings (4), glowing (5), swinging glowing lanterns (6), swinging (7)
  const animMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  animMat.onBeforeCompile = sh => {
    sh.uniforms.time = waterUniforms.time;
    Object.assign(sh.uniforms, RIM_U);
    sh.vertexShader =
      'attribute vec4 aPart; attribute vec2 aAnim; uniform float time; varying float vGlow; varying vec3 vWPos; varying vec3 vWNorm;\n' +
      sh.vertexShader
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        vGlow = 0.0; int ty = int(aPart.x + 0.5);
        if (ty == 1) { float a = sin(aAnim.x) * aAnim.y * aPart.y; vec3 q = transformed - vec3(0.0, aPart.z, 0.0); transformed = vec3(q.x, aPart.z + q.y * cos(a) - q.z * sin(a), q.y * sin(a) + q.z * cos(a)); }
        else if (ty == 2) { float a = (sin(aAnim.x) * 0.85 + 0.15) * aAnim.y * aPart.y; float c = cos(a), s = sin(a); transformed = vec3(transformed.x * c - transformed.y * s, transformed.x * s + transformed.y * c, transformed.z); }
        else if (ty == 3) { float ph = time * 5.5 + aAnim.x - aPart.y * 7.0; float w = sin(ph) * 0.22 + sin(ph * 1.7 + 1.3) * 0.08; transformed += vec3(aPart.z, 0.0, aPart.w) * w * aPart.y * aAnim.y; transformed.y += sin(ph * 0.8) * 0.05 * aPart.y * aAnim.y; }
        else if (ty == 4) { float ph = time * 3.2 + aAnim.x - aPart.y * 4.0; transformed.y += sin(ph) * 0.06 * aPart.y * aAnim.y; }
        else if (ty >= 5) { vGlow = ty == 7 ? 0.0 : 1.0; if (ty >= 6) { float a = sin(time * 1.7 + aAnim.x) * 0.14 * aAnim.y; vec3 pv = aPart.yzw; vec3 q = transformed - pv; transformed = pv + vec3(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a), q.z); } }`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
        { vec4 wq = vec4(transformed, 1.0); vec3 nq = objectNormal;
          #ifdef USE_INSTANCING
            wq = instanceMatrix * wq; nq = mat3(instanceMatrix) * nq;
          #endif
          vWPos = (modelMatrix * wq).xyz; vWNorm = normalize(mat3(modelMatrix) * nq); }`
        );
    sh.fragmentShader =
      'varying float vGlow; varying vec3 vWPos; varying vec3 vWNorm;\n' +
      sh.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * vGlow * (0.25 + uNight * 3.2);`
      );
    withStyle(sh, 12.0, 0.0, -0.06);
    withRim(sh, 0.2);
    withHaze(sh, 'vWPos');
  };
  // ---- geometry helpers: a Builder that also records the animation part of every vertex ----
  function Deco() {
    this.b = new B.Builder();
    this.b.ao = false;
    this.b.jit = 0.03;
    this.part = [];
    this.anim = [];
    this.n = 0;
  }
  Deco.prototype.add = function (fn, part, anim) {
    const b = this.b;
    fn(b);
    const n = b.pos.length / 3;
    const p = part || [0, 0, 0, 0],
      a = anim || [0, 0];
    for (let i = this.n; i < n; i++) {
      this.part.push(p[0], p[1], p[2], p[3]);
      this.anim.push(a[0], a[1]);
    }
    this.n = n;
  };
  Deco.prototype.addGeo = function (g, part, anim, ox = 0, oy = 0, oz = 0) {
    // copy an existing (non-indexed) geometry
    const P = g.attributes.position.array,
      Cc = g.attributes.color.array;
    const b = this.b;
    for (let i = 0; i < P.length; i += 3) {
      b.pos.push(P[i] + ox, P[i + 1] + oy, P[i + 2] + oz);
      b.col.push(Cc[i], Cc[i + 1], Cc[i + 2]);
    }
    this.add(() => {}, part, anim);
  };
  Deco.prototype.geometry = function (instAnim) {
    const g = this.b.geometry();
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 4));
    if (!instAnim) g.setAttribute('aAnim', new THREE.Float32BufferAttribute(this.anim, 2));
    g.userData.shared = !!instAnim;
    return g;
  };
  // ---- instanced pools ----
  function Pool(geo, cap, shadow) {
    this.geo = geo;
    this.cap = cap;
    this.anim = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    this.anim.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAnim', this.anim);
    const m = new THREE.InstancedMesh(geo, animMat, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.castShadow = !!shadow;
    m.receiveShadow = true;
    m.count = 0;
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh = m;
    this.n = 0;
    scene.add(m);
  }
  Pool.prototype.begin = function () {
    this.n = 0;
  };
  Pool.prototype.put = function (x, y, z, ry, s, ph, am, pitch, col) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    const e = this.mesh.instanceMatrix.array,
      o = i * 16;
    const c = Math.cos(ry),
      sn = Math.sin(ry),
      cp = Math.cos(pitch || 0),
      sp = Math.sin(pitch || 0);
    e[o] = c * s;
    e[o + 1] = 0;
    e[o + 2] = -sn * s;
    e[o + 3] = 0;
    e[o + 4] = sn * sp * s;
    e[o + 5] = cp * s;
    e[o + 6] = c * sp * s;
    e[o + 7] = 0;
    e[o + 8] = sn * cp * s;
    e[o + 9] = -sp * s;
    e[o + 10] = c * cp * s;
    e[o + 11] = 0;
    e[o + 12] = x;
    e[o + 13] = y;
    e[o + 14] = z;
    e[o + 15] = 1;
    this.anim.array[i * 2] = ph;
    this.anim.array[i * 2 + 1] = am;
    if (col) {
      const ca = this.mesh.instanceColor.array;
      ca[i * 3] = col[0];
      ca[i * 3 + 1] = col[1];
      ca[i * 3 + 2] = col[2];
    }
  };
  Pool.prototype.end = function () {
    const m = this.mesh;
    m.count = this.n;
    m.visible = this.n > 0;
    if (this.n) {
      m.instanceMatrix.needsUpdate = true;
      this.anim.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
  };
  const pools = {};
  function getPool(key, make, cap, shadow) {
    let p = pools[key];
    if (!p) {
      p = pools[key] = new Pool(make(), Math.round(cap), shadow);
    }
    return p;
  }

  // ---- people ----
  function personMesh(cul, role, v) {
    const kit = HK.lifeKit;
    const d = new Deco();
    const body = kit.personGeo(cul, role === 'herder' || role === 'farmer' ? 'plain' : role, v);
    d.addGeo(body, [0, 0, 0, 0]);
    for (const sx of [-1, 1])
      d.add(
        b => {
          b.box(sx * 0.09, 0, 0, 0.14, 0.62, 0.16, 0x2a221c);
          b.box(sx * 0.09, 0, 0.03, 0.15, 0.1, 0.24, 0x1a1410);
        },
        [1, sx, 0.62, 0]
      );
    if (role === 'herder')
      d.add(b => {
        b.cyl(0.33, 0, 0.12, 0.025, 0.03, 1.85, 0x6a4a2a, 4);
        b.cyl(0.33, 1.85, 0.2, 0.025, 0.025, 0.2, 0x6a4a2a, 4, 0, 1.2);
      });
    if (role === 'farmer')
      d.add(b => {
        b.cyl(0, 0.55, 0.38, 0.022, 0.026, 1.3, 0x7a5a3a, 4, 0, 0.9);
        b.box(0, 0.2, 0.86, 0.22, 0.05, 0.16, 0x5a5a5a);
      });
    return d.geometry(true);
  }
  function personPool(cul, role, v) {
    return getPool('p' + cul + role + v, () => personMesh(cul, role, v), 90 * Q.life + 10, true);
  }
  // ---- quadrupeds: regional herds and wildlife ----
  const SPEC = {
    sheep: {
      L: 0.9,
      wd: 0.55,
      hb: 0.5,
      leg: 0.38,
      lw: 0.08,
      col: 0xe8dfcc,
      lc: 0x2a2420,
      wool: 1,
      nl: 0.22,
      na: 0.7,
      nw: 0.2,
      head: [0.2, 0.22, 0.3],
      hc: 0x3a3028,
      ears: 0.1,
      tail: 0.12,
    },
    goat: {
      L: 0.82,
      wd: 0.36,
      hb: 0.42,
      leg: 0.46,
      lw: 0.07,
      col: 0x5a4232,
      lc: 0x3a2a20,
      nl: 0.3,
      na: 1.0,
      nw: 0.14,
      head: [0.15, 0.18, 0.28],
      horns: 'back',
      ears: 0.1,
      tail: 0.1,
      beard: 1,
    },
    ibex: {
      L: 0.95,
      wd: 0.4,
      hb: 0.48,
      leg: 0.55,
      lw: 0.08,
      col: 0x9a8058,
      lc: 0x5a4a38,
      nl: 0.3,
      na: 1.0,
      nw: 0.16,
      head: [0.16, 0.2, 0.3],
      horns: 'ibex',
      ears: 0.1,
      tail: 0.1,
      beard: 1,
    },
    gazelle: {
      L: 0.9,
      wd: 0.3,
      hb: 0.36,
      leg: 0.64,
      lw: 0.05,
      col: 0xc99a62,
      belly: 0xf2ead8,
      lc: 0xb08a5a,
      nl: 0.4,
      na: 1.1,
      nw: 0.1,
      head: [0.12, 0.13, 0.28],
      horns: 'lyre',
      ears: 0.14,
      tail: 0.1,
    },
    onager: {
      L: 1.35,
      wd: 0.45,
      hb: 0.52,
      leg: 0.74,
      lw: 0.09,
      col: 0xc9a272,
      belly: 0xf0e4cc,
      lc: 0x8a7050,
      nl: 0.52,
      na: 0.85,
      nw: 0.2,
      head: [0.18, 0.24, 0.5],
      ears: 0.26,
      tail: 0.4,
      mane: 0x4a3a2a,
    },
    buffalo: {
      L: 1.9,
      wd: 0.85,
      hb: 0.85,
      leg: 0.7,
      lw: 0.17,
      col: 0x3c3834,
      lc: 0x2a2624,
      nl: 0.22,
      na: 0.25,
      nw: 0.42,
      head: [0.36, 0.4, 0.55],
      horns: 'swept',
      ears: 0.14,
      tail: 0.5,
    },
    cattle: {
      L: 1.6,
      wd: 0.68,
      hb: 0.74,
      leg: 0.64,
      lw: 0.14,
      col: 0x9a7048,
      lc: 0x5a4030,
      nl: 0.25,
      na: 0.35,
      nw: 0.36,
      head: [0.32, 0.36, 0.5],
      horns: 'short',
      ears: 0.14,
      tail: 0.55,
      hump: 0.25,
    },
    dromedary: {
      L: 1.9,
      wd: 0.68,
      hb: 0.78,
      leg: 1.25,
      lw: 0.13,
      col: 0xc8a06a,
      lc: 0xb8905a,
      nl: 0.95,
      na: 0.9,
      nw: 0.2,
      head: [0.2, 0.24, 0.52],
      ears: 0.1,
      tail: 0.4,
      humps: 1,
    },
  };
  function quadMesh(kind, v) {
    const sp = SPEC[kind],
      d = new Deco();
    const r = W.rng(v * 17 + kind.length);
    const y = sp.leg + sp.hb * 0.5;
    const L = sp.L;
    d.add(
      b => {
        const col = sp.col;
        b.sphere(0, y, 0, L * 0.5, col, 8, sp.hb / L, sp.wd / L);
        if (sp.belly) b.sphere(0, y - sp.hb * 0.16, 0, L * 0.43, sp.belly, 7, (sp.hb * 0.62) / L, (sp.wd * 0.92) / L);
        if (sp.wool) b.sphere(0, y + sp.hb * 0.06, -0.02, L * 0.56, col, 7, (sp.hb * 1.2) / L, (sp.wd * 1.2) / L);
        if (sp.humps) b.sphere(0, y + sp.hb * 0.42, -0.05, 0.42, col, 7, 1.0, 0.85);
        if (sp.hump) b.sphere(0, y + sp.hb * 0.38, L * 0.3, 0.22, col, 6, 0.8, 1);
        const nz0 = L * 0.38,
          ny0 = y + sp.hb * 0.12,
          nz1 = nz0 + Math.cos(sp.na) * sp.nl,
          ny1 = ny0 + Math.sin(sp.na) * sp.nl;
        b.box(0, ny0, nz0, sp.nw, sp.nl + sp.nw * 0.5, sp.nw * 1.1, col, 0, Math.PI / 2 - sp.na);
        if (sp.mane) b.box(0, ny0 + 0.05, nz0 - 0.05, 0.06, sp.nl + 0.1, 0.14, sp.mane, 0, Math.PI / 2 - sp.na);
        const [hw, hh, hl] = sp.head;
        const hc = sp.hc || col;
        b.box(0, ny1 - hh * 0.55, nz1 + hl * 0.3, hw, hh, hl, hc, 0, 0.25);
        if (sp.ears) for (const sx of [-1, 1]) b.cone(sx * hw * 0.45, ny1 + hh * 0.25, nz1, 0.035, sp.ears, hc, 4, 0, -0.3, sx * 0.5);
        const hcol = 0x3a3028;
        if (sp.horns === 'back') for (const sx of [-1, 1]) b.cone(sx * 0.05, ny1 + hh * 0.3, nz1 + 0.02, 0.03, 0.26, hcol, 4, 0, -0.9, sx * 0.15);
        if (sp.horns === 'ibex')
          for (const sx of [-1, 1]) {
            b.cone(sx * 0.05, ny1 + hh * 0.3, nz1, 0.04, 0.3, 0x6a5a44, 4, 0, -0.7, sx * 0.1);
            b.cone(sx * 0.05, ny1 + hh * 0.3 + 0.22, nz1 - 0.2, 0.03, 0.3, 0x6a5a44, 4, 0, -1.6, sx * 0.1);
          }
        if (sp.horns === 'lyre') for (const sx of [-1, 1]) b.cone(sx * 0.04, ny1 + hh * 0.3, nz1 + 0.03, 0.018, 0.3, 0x2a2420, 4, 0, -0.5, sx * 0.25);
        if (sp.horns === 'short')
          for (const sx of [-1, 1]) b.cone(sx * hw * 0.5, ny1 + hh * 0.2, nz1 + 0.1, 0.035, 0.2, 0xd8ccb0, 4, 0, 0, sx * -1.2);
        if (sp.horns === 'swept')
          for (const sx of [-1, 1]) {
            b.box(sx * hw * 0.4, ny1 + hh * 0.1, nz1 + 0.08, 0.5, 0.08, 0.1, 0x5a5048, 0, 0, sx * 0.25);
            b.cone(sx * (hw * 0.4 + 0.42), ny1 + hh * 0.1 + 0.08, nz1 + 0.02, 0.045, 0.35, 0x5a5048, 4, 0, -1.1, 0);
          }
        if (sp.beard) b.cone(0, ny1 - hh * 0.95, nz1 + hl * 0.45, 0.03, 0.12, 0x2a2420, 4, 0, Math.PI);
        if (sp.tail) b.box(0, y - sp.hb * 0.1 - sp.tail * 0.6, -L * 0.5, 0.05, sp.tail, 0.05, sp.mane || col, 0, -0.25);
      },
      [0, 0, 0, 0]
    );
    for (const [sx, sz, sg] of [
      [-1, 1, 1],
      [1, 1, -1],
      [-1, -1, -1],
      [1, -1, 1],
    ])
      d.add(
        b => {
          const lx = sx * sp.wd * 0.3,
            lz = sz * L * 0.3;
          b.box(lx, 0, lz, sp.lw, sp.leg + 0.05, sp.lw * 1.1, sp.lc);
          b.box(lx, 0, lz, sp.lw * 1.1, 0.07, sp.lw * 1.25, 0x2a2018);
        },
        [1, sg, sp.leg, 0]
      );
    return d.geometry(true);
  }
  function mechAnimalMesh(kind, v) {
    // camel, horse, yak, elephant, donkey, ox from the caravan models
    const kit = HK.lifeKit,
      a = kit.AN[kind];
    const d = new Deco();
    d.addGeo(kit.animalBodyGeo(kind, false, v), [0, 0, 0, 0]);
    for (const [sx, sz, sg] of [
      [-1, 1, 1],
      [1, 1, -1],
      [-1, -1, -1],
      [1, -1, 1],
    ])
      d.add(
        b => {
          const lx = sx * a.wid * 0.3,
            lz = sz * a.len * 0.3;
          b.box(lx, 0, lz, a.legW, a.leg, a.legW * 1.1, kind === 'yak' ? 0x1a1612 : a.c);
          b.box(lx, 0, lz, a.legW * 1.1, 0.1, a.legW * 1.2, 0x2a2018);
        },
        [1, sg, a.leg, 0]
      );
    return d.geometry(true);
  }
  const MECH_KINDS = { camel: 1, horse: 1, yak: 1, elephant: 1, donkey: 1, ox: 1 };
  function animalPool(kind, v) {
    return getPool(
      'a' + kind + v,
      () => (MECH_KINDS[kind] ? mechAnimalMesh(kind, v) : quadMesh(kind, v)),
      (kind === 'sheep' || kind === 'goat' ? 160 : 70) * Q.life + 8,
      true
    );
  }
  const STRIDE = {
    sheep: 0.4,
    goat: 0.45,
    ibex: 0.55,
    gazelle: 0.65,
    onager: 0.75,
    buffalo: 0.7,
    cattle: 0.64,
    dromedary: 1.25,
    camel: 1.25,
    horse: 1.0,
    yak: 0.72,
    elephant: 1.35,
    donkey: 0.68,
    ox: 0.78,
  };
  const HERD = {
    thrace: [
      ['sheep', 0.5],
      ['goat', 0.2],
      ['cattle', 0.3],
    ],
    anatolia: [
      ['sheep', 0.55],
      ['goat', 0.3],
      ['cattle', 0.15],
    ],
    pontic: [
      ['cattle', 0.5],
      ['sheep', 0.5],
    ],
    caucasus: [
      ['sheep', 0.5],
      ['goat', 0.2],
      ['cattle', 0.3],
    ],
    hyrcanian: [
      ['cattle', 0.5],
      ['sheep', 0.5],
    ],
    levant: [
      ['goat', 0.45],
      ['sheep', 0.4],
      ['dromedary', 0.15],
    ],
    mesopotamia: [
      ['sheep', 0.4],
      ['goat', 0.2],
      ['buffalo', 0.2],
      ['dromedary', 0.2],
    ],
    iran: [
      ['sheep', 0.45],
      ['goat', 0.35],
      ['camel', 0.2],
    ],
    sand: [
      ['camel', 0.7],
      ['goat', 0.3],
    ],
    oasis: [
      ['sheep', 0.35],
      ['goat', 0.2],
      ['donkey', 0.2],
      ['cattle', 0.25],
    ],
    steppe: [
      ['horse', 0.45],
      ['sheep', 0.4],
      ['camel', 0.15],
    ],
    alpine: [
      ['yak', 0.45],
      ['sheep', 0.35],
      ['goat', 0.2],
    ],
    gobi: [
      ['camel', 0.4],
      ['horse', 0.4],
      ['sheep', 0.2],
    ],
    tibet: [
      ['yak', 0.7],
      ['sheep', 0.3],
    ],
    loess: [
      ['sheep', 0.5],
      ['goat', 0.3],
      ['donkey', 0.2],
    ],
    northchina: [
      ['ox', 0.4],
      ['sheep', 0.3],
      ['donkey', 0.3],
    ],
    southchina: [
      ['buffalo', 0.8],
      ['cattle', 0.2],
    ],
    flaming: [
      ['camel', 0.5],
      ['sheep', 0.3],
      ['donkey', 0.2],
    ],
    nile: [
      ['buffalo', 0.3],
      ['cattle', 0.3],
      ['donkey', 0.2],
      ['dromedary', 0.2],
    ],
    nafud: [
      ['dromedary', 0.7],
      ['goat', 0.3],
    ],
    hejaz: [
      ['dromedary', 0.6],
      ['goat', 0.4],
    ],
    yemen: [
      ['goat', 0.6],
      ['dromedary', 0.2],
      ['cattle', 0.2],
    ],
    indoplain: [
      ['cattle', 0.45],
      ['buffalo', 0.35],
      ['goat', 0.14],
      ['elephant', 0.06],
    ],
    thar: [
      ['dromedary', 0.5],
      ['goat', 0.3],
      ['sheep', 0.2],
    ],
    deccan: [
      ['cattle', 0.45],
      ['buffalo', 0.3],
      ['goat', 0.2],
      ['elephant', 0.05],
    ],
    tropical: [
      ['buffalo', 0.6],
      ['elephant', 0.2],
      ['cattle', 0.2],
    ],
    dryzone: [
      ['cattle', 0.5],
      ['buffalo', 0.3],
      ['elephant', 0.2],
    ],
  };
  const WILD = {
    steppe: [
      ['gazelle', 0.5],
      ['onager', 0.5],
    ],
    iran: [
      ['gazelle', 0.5],
      ['onager', 0.5],
    ],
    gobi: [
      ['gazelle', 0.6],
      ['onager', 0.4],
    ],
    sand: [['gazelle', 1]],
    nafud: [['gazelle', 1]],
    hejaz: [['gazelle', 1]],
    thar: [
      ['gazelle', 0.6],
      ['onager', 0.4],
    ],
    tibet: [
      ['yak', 0.4],
      ['gazelle', 0.6],
    ],
    tropical: [['elephant', 1]],
    deccan: [['gazelle', 1]],
    indoplain: [['gazelle', 1]],
    mesopotamia: [
      ['gazelle', 0.6],
      ['onager', 0.4],
    ],
    levant: [['gazelle', 1]],
    yemen: [
      ['ibex', 0.5],
      ['gazelle', 0.5],
    ],
    loess: [['gazelle', 1]],
    alpine: [['ibex', 1]],
    caucasus: [['ibex', 1]],
    anatolia: [
      ['ibex', 0.4],
      ['gazelle', 0.6],
    ],
    flaming: [['gazelle', 1]],
  };
  const NOMAD = { steppe: 1, gobi: 1, tibet: 1, alpine: 1, sand: 1, nafud: 1, hejaz: 1, thar: 1 };
  const SOUTH_PLOW = {
    southchina: 'buffalo',
    tropical: 'buffalo',
    indoplain: 'ox',
    deccan: 'ox',
    dryzone: 'buffalo',
    nile: 'ox',
    mesopotamia: 'ox',
    northchina: 'ox',
    loess: 'ox',
  };
  function pickW(list, u) {
    let t = 0;
    for (const [k, w] of list) t += w;
    u *= t;
    for (const [k, w] of list) {
      if (u < w) return k;
      u -= w;
    }
    return list[0][0];
  }
  const TINT = {
    sheep: [
      [1, 1, 1],
      [0.92, 0.9, 0.86],
      [1, 0.98, 0.94],
      [0.55, 0.5, 0.46],
    ],
    goat: [
      [1, 1, 1],
      [0.5, 0.45, 0.42],
      [1.6, 1.5, 1.4],
      [1.2, 0.9, 0.7],
    ],
    cattle: [
      [1, 1, 1],
      [0.6, 0.5, 0.45],
      [1.3, 1.25, 1.2],
      [0.8, 0.55, 0.4],
    ],
    horse: [[1, 1, 1]],
    def: [
      [1, 1, 1],
      [0.92, 0.9, 0.88],
      [1.06, 1.04, 1.02],
    ],
  };

  // ---- rural agents in cells around the player ----
  const CELL = 110;
  const cells = new Map();
  let agents = [];
  function cultureOf(x, z, o) {
    if (o && o.vil && o.vd < 600) return o.vil.culture || W.nearestCity(x, z).c.culture;
    return W.nearestCity(x, z).c.culture;
  }
  function okGround(x, z, strict) {
    const h = W.height(x, z);
    const o = W.OUT;
    if (o.sea > 0.15 || o.lake > 0.15 || h < 0.7) return null;
    if (o.city && o.cd < o.city.R + (strict ? 14 : 4)) return null;
    if (o.vil && o.vd < o.vil.r + 2) return null;
    if (o.rd < o.rhw + 2.5) return null;
    return { h, o };
  }
  function spawnCell(cx, cz) {
    const list = [];
    const x0 = cx * CELL,
      z0 = cz * CELL;
    const u = k => hash2(cx * 7 + k * 131, cz * 13 + k * 71);
    const x = x0 + u(1) * CELL,
      z = z0 + u(2) * CELL;
    const g = okGround(x, z, true);
    if (!g) return list;
    const { h, o } = g;
    const ll = W.toLL(x, z);
    const bi = W.bioIndex(ll[0], ll[1]);
    const dom = W.BIOME_KEYS[W.bio.dom[bi]];
    if (h > W.bio.snow[bi] - 6) return list;
    const h2 = W.height(x + 3, z);
    if (Math.abs(h2 - h) > 2.2) return list;
    const L = Q.life;
    const roll = u(3);
    const cul = cultureOf(x, z, o);
    const pl = plotInfo(x, z, 0.97, o.pd, o.sea, o.lake, o.city, o.cd, o.vil, o.vd);
    const settle = W.settleAt(x, z);
    const vd = o.vil ? o.vd : 1e9;
    if (pl.fm > 0.45 && !pl.orch && roll < 0.75 * L) {
      // farmers working the fields, sometimes behind a plough animal
      const n = 1 + Math.floor(u(4) * 3);
      for (let k = 0; k < n; k++) {
        const ax = x + (u(10 + k) - 0.5) * 24,
          az = z + (u(20 + k) - 0.5) * 24;
        const gg = okGround(ax, az);
        if (!gg) continue;
        list.push(mkAgent('farmer', personPool(cul, 'farmer', k % 3), ax, az, gg.h, { hr: 6, work: 1 }));
      }
      const pk = SOUTH_PLOW[dom];
      if (pk && u(5) < 0.55) {
        const ax = x + 4,
          az = z;
        const gg = okGround(ax, az);
        if (gg) {
          const a = mkAgent(pk, animalPool(pk, 1), ax, az, gg.h, { hr: 10, plough: 1, speed: 0.55 });
          list.push(a);
          list.push(mkAgent('farmer', personPool(cul, 'herder', 1), ax, az - 2.2, gg.h, { follow: a, dist: 2.4 }));
        }
      }
      return list;
    }
    if (o.pd < 9 && o.city && o.cd < 1100 && roll < 0.6 * L) {
      // porters and travellers on foot along the road
      const q = W.pathQuery(x, z);
      if (q.i >= 0) {
        const e = W.edges.find(e => q.i >= e.start && q.i < e.start + e.n);
        if (e) {
          const n = 1 + Math.floor(u(6) * 3);
          const dir = u(7) < 0.5 ? 1 : -1;
          for (let k = 0; k < n; k++) {
            const role = k === 0 || u(30 + k) < 0.5 ? 'carrier' : 'plain';
            const a = mkAgent('porter', personPool(cul, role, (k + cx) % 3), x, z, h, {
              road: e,
              ri: Math.min(e.start + e.n - 2, Math.max(e.start, q.i - k * 2 * dir)),
              dir,
              lat: 1.2 + u(40 + k) * 0.6,
              speed: 1.15 + u(50 + k) * 0.25,
            });
            list.push(a);
          }
          if (u(8) < 0.45)
            list.push(
              mkAgent('donkey', animalPool('donkey', 0), x, z, h, {
                road: e,
                ri: Math.min(e.start + e.n - 2, Math.max(e.start, q.i - n * 2 * dir)),
                dir,
                lat: 1.4,
                speed: 1.2,
              })
            );
        }
      }
      return list;
    }
    const wild = WILD[dom];
    const herd = HERD[dom] || HERD.anatolia;
    const domestic = (vd < 520 || settle > 0.06 || NOMAD[dom]) && !(o.pd < 6);
    if (domestic && roll < 0.55 * L) {
      const kind = pickW(herd, u(9));
      const big =
        kind === 'elephant' ||
        kind === 'camel' ||
        kind === 'dromedary' ||
        kind === 'horse' ||
        kind === 'buffalo' ||
        kind === 'cattle' ||
        kind === 'ox' ||
        kind === 'yak';
      const n = Math.max(2, Math.round((big ? 3 + u(11) * 5 : 6 + u(11) * 12) * (0.5 + L * 0.5)));
      const tint = TINT[kind] || TINT.def;
      for (let k = 0; k < n; k++) {
        const ax = x + (u(60 + k) - 0.5) * 26,
          az = z + (u(90 + k) - 0.5) * 26;
        const gg = okGround(ax, az);
        if (!gg) continue;
        list.push(mkAgent(kind, animalPool(kind, k % 2), ax, az, gg.h, { home: [x, z], hr: 15, col: tint[Math.floor(u(120 + k) * tint.length)] }));
      }
      if (kind === 'sheep' && u(12) < 0.5)
        for (let k = 0; k < 4; k++) {
          const ax = x + (u(140 + k) - 0.5) * 20,
            az = z + (u(150 + k) - 0.5) * 20;
          const gg = okGround(ax, az);
          if (gg) list.push(mkAgent('goat', animalPool('goat', 0), ax, az, gg.h, { home: [x, z], hr: 15, col: TINT.goat[k % 4] }));
        }
      list.push(mkAgent('herder', personPool(cul, 'herder', Math.floor(u(13) * 3)), x + 8, z + 6, h, { home: [x, z], hr: 18, slow: 1 }));
      if (NOMAD[dom] && u(14) < 0.4) list.push(mkAgent('horse', animalPool('horse', 1), x + 10, z + 8, h, { home: [x + 10, z + 8], hr: 4 }));
      return list;
    }
    if (wild && settle < 0.14 && vd > 220 && roll < 0.42 * L) {
      const kind = pickW(wild, u(15));
      const n = kind === 'elephant' ? 2 + Math.floor(u(16) * 4) : kind === 'yak' ? 3 + Math.floor(u(16) * 5) : 4 + Math.floor(u(16) * 9);
      for (let k = 0; k < n; k++) {
        const ax = x + (u(160 + k) - 0.5) * 30,
          az = z + (u(190 + k) - 0.5) * 30;
        const gg = okGround(ax, az);
        if (!gg) continue;
        list.push(mkAgent(kind, animalPool(kind, k % 2), ax, az, gg.h, { home: [x, z], hr: 22, wild: 1 }));
      }
    }
    return list;
  }
  function mkAgent(kind, pool, x, z, y, o) {
    const a = Object.assign(
      {
        kind,
        pool,
        x,
        z,
        y,
        hx: x,
        hz: z,
        ry: Math.random() * 6.28,
        ph: Math.random() * 6,
        am: 0,
        speed: 0,
        tgt: null,
        wait: Math.random() * 6,
        home: [x, z],
        hr: 8,
        pitch: 0,
        flee: 0,
        col: null,
        s: 1,
      },
      o || {}
    );
    a.stride = STRIDE[kind] || 0.62;
    a.person = kind === 'farmer' || kind === 'herder' || kind === 'porter';
    if (a.road) {
      const P = W.P;
      a.x = P.X[a.ri];
      a.z = P.Z[a.ri];
      a.f = 0;
    }
    if (!a.person) a.s = 0.92 + Math.random() * 0.16;
    return a;
  }
  function stepAgent(a, dt, t) {
    let v = 0;
    const P = W.P;
    if (a.road) {
      // walk along the road polyline at the roadside
      const e = a.road;
      a.f += ((a.speed * dt) / W.STEP) * a.dir;
      while (a.f >= 1) {
        a.f -= 1;
        a.ri += 1;
      }
      while (a.f < 0) {
        a.f += 1;
        a.ri -= 1;
      }
      if (a.ri <= e.start || a.ri >= e.start + e.n - 2) {
        a.dir = -a.dir;
        a.ri = Math.max(e.start + 1, Math.min(e.start + e.n - 3, a.ri));
      }
      const i = a.ri,
        j = i + 1;
      const tx = P.X[j] - P.X[i],
        tz = P.Z[j] - P.Z[i];
      const tl = Math.hypot(tx, tz) || 1;
      const side = a.dir > 0 ? 1 : -1;
      const nx = (-tz / tl) * side,
        nz = (tx / tl) * side;
      a.x = P.X[i] + tx * a.f + nx * a.lat * 2.2;
      a.z = P.Z[i] + tz * a.f + nz * a.lat * 2.2;
      a.ry = Math.atan2(tx * a.dir, tz * a.dir);
      v = a.speed;
    } else if (a.follow) {
      const f = a.follow;
      const dx = f.x - a.x,
        dz = f.z - a.z,
        d = Math.hypot(dx, dz);
      if (d > a.dist) {
        const sp = Math.min(f.speed + 0.2, (d - a.dist) * 2);
        a.x += (dx / d) * sp * dt;
        a.z += (dz / d) * sp * dt;
        v = sp;
        a.ry = Math.atan2(dx, dz);
      }
    } else {
      if (a.wild) {
        const dx = a.x - player.x,
          dz = a.z - player.z,
          d = Math.hypot(dx, dz);
        if (d < (a.kind === 'elephant' ? 14 : 26) && !a.flee) {
          a.flee = 3 + Math.random() * 2;
          a.tgt = [a.x + (dx / d) * 40, a.z + (dz / d) * 40];
        }
      }
      if (a.flee > 0) a.flee = Math.max(0, a.flee - dt);
      if (!a.tgt) {
        a.wait -= dt;
        if (a.wait < 0) {
          const r = a.hr * Math.sqrt(Math.random()),
            ang = Math.random() * 6.28;
          a.tgt = [a.home[0] + Math.cos(ang) * r, a.home[1] + Math.sin(ang) * r];
        }
      }
      if (a.tgt) {
        const dx = a.tgt[0] - a.x,
          dz = a.tgt[1] - a.z,
          d = Math.hypot(dx, dz);
        const sp =
          a.flee > 0 ? (a.kind === 'gazelle' ? 9 : a.kind === 'onager' ? 7.5 : 4) : a.plough ? a.speed : a.person ? (a.slow ? 0.7 : 1.0) : 0.55;
        if (d < 0.4) {
          a.tgt = null;
          a.wait = a.plough ? 0.5 : a.work ? 3 + Math.random() * 6 : 3 + Math.random() * 9;
        } else {
          a.x += (dx / d) * sp * dt;
          a.z += (dz / d) * sp * dt;
          v = sp;
          const want = Math.atan2(dx, dz);
          let dr = want - a.ry;
          dr = Math.atan2(Math.sin(dr), Math.cos(dr));
          a.ry += dr * Math.min(1, dt * 4);
        }
      }
      if (a.plough && !a.tgt && a.wait < 0.2) {
        a.side = -(a.side || 1);
        a.tgt = [a.home[0] + a.side * 12, a.home[1] + (Math.random() - 0.5) * 3];
      }
    }
    if (Math.abs(a.x - a.hx) + Math.abs(a.z - a.hz) > 1.2) {
      a.hx = a.x;
      a.hz = a.z;
      a.y = W.height(a.x, a.z);
    }
    a.ph += v * dt * (a.person ? 4.2 : 2.6 / Math.max(0.4, a.stride));
    a.am = Math.min(1, v / 1.5) * (a.person ? 0.55 : 0.5);
    a.pitch = 0;
    if (v < 0.05) {
      if (a.work) a.pitch = 0.32 + 0.22 * Math.sin(t * 2.2 + a.home[0]);
      else if (!a.person && !a.flee) a.pitch = 0.1 + 0.08 * Math.sin(t * 0.7 + a.ph);
    }
  }
  function updateCells(px, pz) {
    const R = 280 + 170 * Q.life;
    const pcx = Math.floor(px / CELL),
      pcz = Math.floor(pz / CELL);
    const n = Math.ceil(R / CELL);
    let spawned = 0;
    for (let a = -n; a <= n; a++)
      for (let b = -n; b <= n; b++) {
        const cx = pcx + a,
          cz = pcz + b;
        const k = cx + ',' + cz;
        const d = Math.hypot((cx + 0.5) * CELL - px, (cz + 0.5) * CELL - pz);
        if (d < R && !cells.has(k) && (spawned < 2 || GFX._nolimit)) {
          cells.set(k, spawnCell(cx, cz));
          spawned++;
        }
      }
    for (const [k, c] of cells) {
      const [cx, cz] = k.split(',').map(Number);
      if (Math.hypot((cx + 0.5) * CELL - px, (cz + 0.5) * CELL - pz) > R + 140) cells.delete(k);
    }
    agents = [];
    for (const c of cells.values()) for (const a of c) agents.push(a);
  }

  // ---- birds ----
  function birdMesh(kind) {
    const d = new Deco();
    const big = kind === 'vulture' ? 2.2 : kind === 'stork' ? 1.7 : kind === 'goose' ? 1.2 : 0.42;
    const body = kind === 'stork' || kind === 'goose' ? 0xf2f0ea : kind === 'vulture' ? 0x4a3a2e : 0x3a3430;
    const tip = kind === 'stork' ? 0x1a1a1a : kind === 'vulture' ? 0x2a2018 : kind === 'goose' ? 0x8a8a8a : 0x2a2622;
    d.add(b => {
      b.sphere(0, 0, 0, 0.3 * big, body, 6, 0.45, 0.45);
      b.sphere(0, 0.04 * big, 0.32 * big, 0.11 * big, kind === 'vulture' ? 0xd8b8a0 : body, 5);
      b.cone(0, 0.04 * big, 0.4 * big, 0.03 * big, (kind === 'stork' ? 0.3 : 0.1) * big, kind === 'stork' ? 0xd8402a : 0xd8a030, 4, 0, Math.PI / 2);
      b.box(0, 0, -0.38 * big, 0.16 * big, 0.02 * big, 0.2 * big, tip);
      if (kind === 'stork') for (const sx of [-1, 1]) b.cyl(sx * 0.04, -0.05, -0.4 * big, 0.012, 0.012, 0.5 * big, 0xd8402a, 3, 0, -Math.PI / 2);
    });
    for (const sx of [-1, 1])
      d.add(
        b => {
          const w = (kind === 'vulture' ? 1.15 : kind === 'stork' ? 1.0 : 0.8) * big;
          b.box(sx * w * 0.5, -0.01, 0.02, w, 0.025, 0.28 * big, body);
          b.box(sx * w * 0.92, -0.01, -0.02, w * 0.2, 0.028, 0.24 * big, tip);
        },
        [2, sx, 0, 0]
      );
    return d.geometry(true);
  }
  function birdPool(kind) {
    return getPool('b' + kind, () => birdMesh(kind), kind === 'small' ? Q.birds + 10 : 40, false);
  }
  let flocks = [];
  let flockT = 0;
  const STORKLAND = (lon, lat) => lon > 24 && lon < 75 && lat > 30 && lat < 46;
  function planFlocks(px, pz) {
    const ll = W.toLL(px, pz);
    const dom = W.BIOME_KEYS[W.bio.dom[W.bioIndex(ll[0], ll[1])]];
    const nc = W.nearestCity(px, pz);
    const out = [];
    const r = Math.random;
    const nSmall = Math.round(2 + 3 * Q.life);
    for (let k = 0; k < nSmall; k++)
      out.push({
        kind: 'small',
        n: 6 + Math.floor(r() * 16),
        cx: px + (r() - 0.5) * 300,
        cz: pz + (r() - 0.5) * 300,
        cy: 14 + r() * 26,
        R: 18 + r() * 40,
        w: (r() < 0.5 ? 1 : -1) * (0.25 + r() * 0.3),
        t: r() * 6,
        drift: [(r() - 0.5) * 3, (r() - 0.5) * 3],
      });
    if (['sand', 'nafud', 'hejaz', 'gobi', 'tibet', 'alpine', 'steppe', 'iran', 'thar', 'yemen', 'flaming', 'deccan', 'caucasus'].includes(dom))
      for (let k = 0; k < 1 + Math.floor(r() * 2); k++)
        out.push({
          kind: 'vulture',
          n: 1 + Math.floor(r() * 4),
          cx: px + (r() - 0.5) * 500,
          cz: pz + (r() - 0.5) * 500,
          cy: 70 + r() * 60,
          R: 40 + r() * 50,
          w: 0.12 + r() * 0.08,
          t: r() * 6,
          drift: [0, 0],
        });
    if (STORKLAND(ll[0], ll[1]) && nc.d < 700)
      out.push({
        kind: 'stork',
        n: 2 + Math.floor(r() * 4),
        cx: nc.c.x + (r() - 0.5) * 60,
        cz: nc.c.z + (r() - 0.5) * 60,
        cy: nc.c.h + 30 + r() * 25,
        R: 25 + r() * 30,
        w: 0.2,
        t: r() * 6,
        drift: [0, 0],
      });
    const rq = W.riverQuery(px, pz);
    if ((rq.i >= 0 && rq.d < 300) || r() < 0.25) {
      const a = r() * 6.28;
      out.push({
        kind: 'goose',
        n: 7 + Math.floor(r() * 10),
        vee: 1,
        x: px - Math.cos(a) * 500,
        z: pz - Math.sin(a) * 500,
        y: 55 + r() * 30,
        vx: Math.cos(a) * 9,
        vz: Math.sin(a) * 9,
      });
    }
    return out;
  }
  function drawBirds(dt, t) {
    for (const k of ['small', 'vulture', 'stork', 'goose']) if (pools['b' + k]) pools['b' + k].begin();
    if (DN.day > 0.15)
      for (const f of flocks) {
        const pool = birdPool(f.kind);
        if (f.vee) {
          f.x += f.vx * dt;
          f.z += f.vz * dt;
          const ry = Math.atan2(f.vx, f.vz);
          const fx = Math.sin(ry),
            fz = Math.cos(ry);
          for (let i = 0; i < f.n; i++) {
            const row = Math.ceil(i / 2),
              side = i % 2 ? 1 : -1;
            const bx = f.x - fx * row * 2.6 + fz * side * row * 2.2,
              bz = f.z - fz * row * 2.6 - fx * side * row * 2.2;
            pool.put(bx, f.y + Math.sin(t + i) * 0.3, bz, ry, 1, t * 7 + i * 0.6, 0.55, 0);
          }
          continue;
        }
        f.t += f.w * dt;
        f.cx += f.drift[0] * dt;
        f.cz += f.drift[1] * dt;
        const flapSp = f.kind === 'small' ? 15 : f.kind === 'stork' ? 4 : 3;
        for (let i = 0; i < f.n; i++) {
          const a = f.t + i * (f.kind === 'small' ? 0.18 : 6.28 / f.n);
          const rr = f.R * (f.kind === 'small' ? 0.7 + 0.3 * Math.sin(i * 1.7 + f.t * 2) : 1);
          const bx = f.cx + Math.cos(a) * rr,
            bz = f.cz + Math.sin(a) * rr,
            by = f.cy + Math.sin(a * 2 + i) * (f.kind === 'small' ? 4 : 2);
          const ry = Math.atan2(-Math.sin(a) * Math.sign(f.w), Math.cos(a) * Math.sign(f.w));
          const glide =
            f.kind === 'vulture'
              ? Math.sin(t * 0.3 + i) > 0.6
                ? 0.35
                : 0.05
              : f.kind === 'stork'
                ? Math.sin(t * 0.5 + i) > 0.3
                  ? 0.5
                  : 0.08
                : 0.9;
          pool.put(bx, by, bz, ry, 1, t * flapSp + i, glide, 0);
        }
      }
    for (const k of ['small', 'vulture', 'stork', 'goose']) if (pools['b' + k]) pools['b' + k].end();
  }

  // ---- smoke ----
  const SMK = 2400;
  const smkGeo = new THREE.BufferGeometry();
  const smkP = new Float32Array(SMK * 3).fill(-9999),
    smkB = new Float32Array(SMK).fill(-999),
    smkS = new Float32Array(SMK);
  for (let i = 0; i < SMK; i++) smkS[i] = Math.random();
  smkGeo.setAttribute('position', new THREE.BufferAttribute(smkP, 3));
  smkGeo.setAttribute('aB', new THREE.BufferAttribute(smkB, 1));
  smkGeo.setAttribute('aS', new THREE.BufferAttribute(smkS, 1));
  const smkMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uWind: { value: new THREE.Vector3(0.5, 0, 0.3) },
      uScale: { value: 600 },
      uCol: { value: new THREE.Color(0.8, 0.8, 0.8) },
      uFog: { value: new THREE.Color() },
      uFar: { value: 900 },
      uFireLit: { value: 0 },
    },
    vertexShader: `attribute float aB; attribute float aS; uniform float uTime; uniform vec3 uWind; uniform float uScale; uniform float uFar; varying float vA; varying float vF; varying float vS; varying float vT;
      void main(){ float age = uTime - aB; float life = 7.0 + aS * 4.0; float t = age / life; vS = aS; vT = t;
        if (t < 0.0 || t > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
        vec3 p = position + vec3(0.0, age * (1.0 + aS * 0.5), 0.0) + uWind * age * (0.25 + t) + vec3(sin(age * 0.8 + aS * 20.0), 0.0, cos(age * 0.6 + aS * 13.0)) * 0.5 * t;
        vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; float d = -mv.z;
        gl_PointSize = min((0.7 + t * 4.2) * uScale / max(d, 1.0), 220.0); vA = 0.3 * smoothstep(0.0, 0.08, t) * (1.0 - t); vF = smoothstep(90.0, uFar, d); }`,
    fragmentShader:
      GLSL_NOISE +
      `uniform vec3 uCol; uniform vec3 uFog; uniform float uFireLit; varying float vA; varying float vF; varying float vS; varying float vT;
      void main(){ vec2 pc = gl_PointCoord - 0.5; float r = length(pc); float n = vn(gl_PointCoord * 4.0 + vS * 10.0); float m = (1.0 - smoothstep(0.15, 0.5, r + (n - 0.5) * 0.18)) * vA;
        if (m < 0.004) discard; vec3 c = uCol * (0.85 + 0.3 * n);
        c += vec3(1.0, 0.48, 0.18) * uFireLit * (1.0 - smoothstep(0.0, 0.3, vT)) * (0.5 + 0.5 * (1.0 - pc.y * 2.0)); // gfx-light: lit orange from below by the fire at night
        gl_FragColor = vec4(mix(c, uFog, vF), m); }`,
  });
  const smoke = new THREE.Points(smkGeo, smkMat);
  smoke.frustumCulled = false;
  smoke.renderOrder = 4;
  scene.add(smoke);
  let smkI = 0;
  // gfx-light: fireflies and sun motes, footfall dust, valley fog (src/light.js)
  const LT = window.LIGHT ? LIGHT.create({ scene, W, GLSL_NOISE }) : null;
  GFX.light = LT;
  function emitSmoke(x, y, z, t) {
    const i = smkI;
    smkI = (smkI + 1) % SMK;
    smkP[i * 3] = x + (Math.random() - 0.5) * 0.3;
    smkP[i * 3 + 1] = y;
    smkP[i * 3 + 2] = z + (Math.random() - 0.5) * 0.3;
    smkB[i] = t;
    smkGeo.attributes.position.needsUpdate = true;
    smkGeo.attributes.aB.needsUpdate = true;
  }

  // ---- night lights: glow sprites + a few real point lights ----
  const glowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uNight: RIM_U.uNight, uTime: waterUniforms.time, uScale: { value: 600 } },
    vertexShader: `attribute vec3 aCol; attribute float aSize; uniform float uTime; uniform float uScale; uniform float uNight; varying vec3 vC; varying float vA;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; float d = -mv.z;
        float fl = 0.82 + 0.18 * sin(uTime * (7.0 + aSize) + position.x * 3.0) * sin(uTime * 3.1 + position.z * 2.0);
        gl_PointSize = min(aSize * uScale / max(d, 1.0), 160.0) * (0.9 + 0.1 * fl); vC = aCol * fl; vA = uNight * (1.0 - smoothstep(300.0, 900.0, d)); }`,
    fragmentShader: `varying vec3 vC; varying float vA; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; float core = exp(-r * r * 9.0); float halo = exp(-r * 3.2) * 0.45; float m = (core + halo) * (1.0 - smoothstep(0.85, 1.0, r)); if (m * vA < 0.003) discard; gl_FragColor = vec4(vC * m * vA, 1.0); }`,
  });
  const plights = [];
  let fireL = null;
  // gfx-light: more lamps lit on Medium and High, and on High the nearest fire (the campfire first) casts real shadows
  function setupPointLights() {
    while (plights.length < Q.plights) {
      const l = new THREE.PointLight(0xffa850, 0, 22, 1.6);
      scene.add(l);
      plights.push(l);
    }
    for (let i = 0; i < plights.length; i++) plights[i].visible = i < Q.plights;
    if (Q.fsh && Q.shadow && !fireL) {
      fireL = new THREE.PointLight(0xff9d48, 0, 26, 1.5);
      fireL.castShadow = true;
      fireL.shadow.mapSize.set(Q.fsh, Q.fsh);
      fireL.shadow.camera.near = 0.3;
      fireL.shadow.camera.far = 26;
      fireL.shadow.bias = -0.004;
      fireL.shadow.radius = 2;
      fireL.shadow.autoUpdate = false;
      fireL.userData.base = new THREE.Vector3();
      scene.add(fireL);
    }
    if (fireL) fireL.visible = !!(Q.fsh && Q.shadow);
  }
  setupPointLights();
  GFX.fireLight = () => fireL; // test hook

  // ---- per-site decor: flags, lanterns, market stalls with awnings, stork nests, water wheels, windmills ----
  const RED_LANTERN = { chinese: 1, song: 1, sea: 1, tibet: 1, mongol: 1 };
  function siteDecor(s) {
    const g = s.group;
    if (!g) return;
    const fx = (s.fx = { smoke: [], lights: [], spin: [], crowd: null });
    const ox = g.position.x,
      oy = g.position.y,
      oz = g.position.z;
    const d = new Deco();
    const r = W.rng((s.city ? s.city.id.length * 977 : 0) + Math.floor(s.x * 3 + s.z * 7));
    const light = (x, y, z, col, size) => fx.lights.push([x, y, z, col[0], col[1], col[2], size]);
    const FIRE = [1.9, 0.9, 0.3],
      LAMP = [1.7, 1.0, 0.45],
      REDL = [2.0, 0.55, 0.3];
    if (s.city) {
      const c = s.city;
      const cul = c.culture;
      const pc = new THREE.Color(polityColor(c));
      const flagC = [pc.r, pc.g, pc.b];
      const redL = RED_LANTERN[cul];
      // flags on poles either side of every gate, and around the centre
      const flag = (x, z, hgt, ang, big) => {
        const w = big ? 3.2 : 2.3,
          hh = big ? 1.8 : 1.3;
        const ca = Math.cos(ang),
          sa = Math.sin(ang);
        const y0 = W.height(ox + x, oz + z) - oy;
        d.add(b => {
          b.cyl(x, y0, z, 0.06, 0.08, hgt, 0x5a3e28, 6);
          b.sphere(x, y0 + hgt + 0.1, z, 0.12, 0xe0b13a, 5);
        });
        const seg = 8;
        for (let i = 0; i < seg; i++) {
          const u0 = i / seg,
            u1 = (i + 1) / seg;
          const cb = new THREE.Color();
          cb.setRGB(flagC[0], flagC[1], flagC[2]);
          const pts = [
            [u0, 0],
            [u1, 0],
            [u1, 1],
            [u0, 1],
          ].map(([u, v]) => [x + ca * u * w, y0 + hgt - 0.1 - v * hh, z + sa * u * w]);
          const col = i === 0 ? 0xf0e6c8 : cb.getHex();
          const p0 = pts[0],
            p1 = pts[1],
            p2 = pts[2],
            p3 = pts[3];
          d.add(
            b => {
              b.tri(p0, p1, p2, col, col, col);
              b.tri(p0, p2, p3, col, col, col);
            },
            [3, (u0 + u1) / 2, -sa, ca],
            [x * 0.3 + z * 0.2, 1]
          );
        }
      };
      for (const gt of c.gates) {
        const lx = gt.gx - ox,
          lz = gt.gz - oz;
        const dl = Math.hypot(lx, lz) || 1;
        const nx = -lz / dl,
          nz = lx / dl;
        const inx = -lx / dl,
          inz = -lz / dl;
        for (const sd of [-1, 1]) {
          const fxp = lx + nx * sd * 5.2 + inx * 3,
            fzp = lz + nz * sd * 5.2 + inz * 3;
          flag(fxp, fzp, 8.5, Math.atan2(0.3, 1) + r() * 0.6, false);
          light(fxp + inx, W.height(ox + fxp, oz + fzp) - oy + 2.6, fzp + inz, FIRE, 1.6);
          fx.smoke.push([ox + fxp + inx, W.height(ox + fxp, oz + fzp) + 3.1, oz + fzp + inz, 0.25]);
        }
      }
      if (!c.squareKit)
        for (let k = 0; k < 2 + c.tier; k++) {
          const a = (k / (2 + c.tier)) * 6.28 + r(),
            rr = 8 + r() * 6;
          flag(Math.cos(a) * rr, Math.sin(a) * rr, 7 + r() * 2, r() * 6.28, true);
        }
      // lanterns along the main streets, market stalls along the bazaar spines
      const occ = c.occ;
      let stalls = 0;
      const stallMax = Math.round((10 + c.tier * 12) * (0.5 + 0.5 * Q.life));
      const awn = [0xc8402a, 0xe8c050, 0x2f6f8f, 0xf0e6c8, 0x5a8a4a, 0xb05a8a];
      for (const st of c.streetsCache || []) {
        if (st.kind === 'lane' || st.kind === 'alley') continue;
        const P = st.pts;
        let acc = 0,
          side = 1;
        for (let i = 1; i < P.length; i++) {
          const dx = P[i][0] - P[i - 1][0],
            dz = P[i][1] - P[i - 1][1],
            L = Math.hypot(dx, dz);
          if (L < 0.01) continue;
          acc += L;
          const nx = -dz / L,
            nz = dx / L;
          const hw = st.hw || 3;
          if (acc > 13) {
            acc = 0;
            side = -side;
            const lx = P[i][0] + nx * side * (hw + 0.25),
              lz = P[i][1] + nz * side * (hw + 0.25);
            if ((occ && occ.get(lx + nx * side * 0.8, lz + nz * side * 0.8) === 2) || r() < 0.5) {
              const ex = -nx * side * 0.55,
                ez = -nz * side * 0.55;
              const lc = redL ? 0xd83a2a : 0xd8a040;
              const ly = 2.55;
              d.add(b => {
                b.box(lx - ex * 0.9, 0, lz - ez * 0.9, 0.1, 2.9, 0.1, 0x4a3424);
                b.box(lx, 2.85, lz, Math.abs(ex) * 2 + 0.08, 0.07, Math.abs(ez) * 2 + 0.08, 0x4a3424);
              });
              const hx = lx + ex,
                hz = lz + ez;
              d.add(
                b => {
                  if (redL) {
                    b.sphere(hx, ly, hz, 0.26, lc, 7, 1.15);
                    b.cyl(hx, ly + 0.24, hz, 0.1, 0.1, 0.06, 0x2a2018, 6);
                    b.cyl(hx, ly - 0.34, hz, 0.1, 0.1, 0.06, 0x2a2018, 6);
                  } else {
                    b.box(hx, ly - 0.25, hz, 0.3, 0.42, 0.3, lc);
                    b.cone(hx, ly + 0.17, hz, 0.22, 0.18, 0x5a4a30, 4);
                  }
                },
                [6, hx, 2.85, hz],
                [hx + hz, 1]
              );
              light(hx, ly - 0.05, hz, redL ? REDL : LAMP, 1.3);
            }
          }
          const dc = Math.hypot(P[i][0], P[i][1]);
          if (
            (st.kind === 'main' || st.kind === 'bazaar' || st.kind === 'avenue') &&
            dc < c.R * 0.62 &&
            dc > (c.squareKit ? 28 : 9) &&
            stalls < stallMax &&
            r() < 0.45
          ) {
            const sd = r() < 0.5 ? 1 : -1;
            const sx = P[i][0] + nx * sd * (hw - 0.9),
              sz = P[i][1] + nz * sd * (hw - 0.9);
            const ang = Math.atan2(dx, dz);
            const ca = Math.cos(ang),
              sa = Math.sin(ang);
            const loc = (u, v) => [sx + sa * u + nx * sd * v, sz + ca * u + nz * sd * v];
            const ac = awn[Math.floor(r() * awn.length)],
              ac2 = r() < 0.5 ? 0xf0e6c8 : ac;
            d.add(b => {
              for (const [u, v] of [
                [-1.1, -0.7],
                [1.1, -0.7],
                [-1.1, 0.7],
                [1.1, 0.7],
              ]) {
                const [px2, pz2] = loc(u, v);
                b.box(px2, 0, pz2, 0.08, v < 0 ? 2.1 : 2.4, 0.08, 0x5a4030);
              }
              const [cx2, cz2] = loc(0, -0.2);
              b.box(cx2, 0, cz2, 2.1, 0.8, 0.9, 0x7a5a3a, ang - Math.PI / 2);
              for (let q = 0; q < 4; q++) {
                const [gx2, gz2] = loc(-0.75 + q * 0.5, -0.25);
                b.box(
                  gx2,
                  0.8,
                  gz2,
                  0.38,
                  0.22 + r() * 0.2,
                  0.5,
                  [0xd8a040, 0xc85a2a, 0x8a6a3a, 0x6a8a3a, 0xe8dcc0, 0x9a3a6a][Math.floor(r() * 6)],
                  ang - Math.PI / 2
                );
              }
            });
            for (let q = 0; q < 4; q++) {
              const v0 = -0.9 + q * 0.5,
                v1 = v0 + 0.5;
              const col = q % 2 ? ac : ac2;
              const a0 = loc(-1.2, v0),
                a1 = loc(1.2, v0),
                a2 = loc(1.2, v1),
                a3 = loc(-1.2, v1);
              const y0 = 2.45 - (v0 + 0.9) * 0.18,
                y1 = 2.45 - (v1 + 0.9) * 0.18;
              const p0 = [a0[0], y0, a0[1]],
                p1 = [a1[0], y0, a1[1]],
                p2 = [a2[0], y1, a2[1]],
                p3 = [a3[0], y1, a3[1]];
              d.add(
                b => {
                  b.tri(p0, p1, p2, col, col, col);
                  b.tri(p0, p2, p3, col, col, col);
                },
                [4, (v1 + 0.9) / 1.8, 0, 0],
                [sx + sz, 1]
              );
            }
            fx.stalls = fx.stalls || [];
            fx.stalls.push([ox + sx - nx * sd * 1.8, oz + sz - nz * sd * 1.8, Math.atan2(nx * sd, nz * sd)]);
            stalls++;
          }
        }
      }
      // hearth smoke, door lamps
      for (const hh of c.houses || []) {
        const u = r();
        const [hx, hz, w, dd, ry, type] = hh;
        const fw = Math.sin(ry),
          fwz = Math.cos(ry);
        if (type === 'yurt' ? u < 0.6 : u < 0.1)
          fx.smoke.push([
            ox + hx + (r() - 0.5) * w * 0.4,
            oy + (type === 'yurt' ? 3.0 : 4.6 + r()),
            oz + hz + (r() - 0.5) * dd * 0.4,
            type === 'yurt' ? 0.6 : 0.4,
          ]);
        if (r() < 0.16) light(hx + fw * (dd / 2 + 0.12), 1.5, hz + fwz * (dd / 2 + 0.12), LAMP, 0.9);
      }
      // bonfires in open squares
      for (let k = 0, tries = 0; k < 1 + c.tier && tries < 80; tries++) {
        const a = r() * 6.28,
          rr = r() * c.R * 0.6;
        const bx = Math.cos(a) * rr,
          bz = Math.sin(a) * rr;
        if (!occ || occ.get(bx, bz) !== 0) continue;
        d.add(
          b => {
            for (let q = 0; q < 5; q++) b.box(bx, 0, bz, 0.12, 0.1, 1.1, 0x4a3020, q * 1.2);
            b.cone(bx, 0.05, bz, 0.35, 0.8, 0xe8802a, 5);
          },
          [5, 0, 0, 0]
        );
        light(bx, 0.9, bz, FIRE, 2.6);
        fx.smoke.push([ox + bx, oy + 1.4, oz + bz, 1]);
        k++;
      }
      // storks nesting on the tallest towers and minarets
      if (STORKLAND(...W.toLL(c.x, c.z))) {
        const tops = findPeaks(g, 13);
        for (const [tx, ty, tz] of tops.slice(0, 2 + Math.floor(r() * 3)))
          d.add(b => {
            b.cyl(tx, ty - 0.05, tz, 0.55, 0.45, 0.3, 0x6a5030, 8);
            b.sphere(tx, ty + 0.55, tz, 0.22, 0xf2f0ea, 6, 0.8, 0.7);
            b.sphere(tx, ty + 0.85, tz + 0.18, 0.09, 0xf2f0ea, 5);
            b.cone(tx, ty + 0.85, tz + 0.25, 0.03, 0.25, 0xd8402a, 4, 0, Math.PI / 2);
            b.box(tx, ty + 0.5, tz - 0.2, 0.3, 0.05, 0.25, 0x1a1a1a);
            for (const sx of [-1, 1]) b.cyl(tx + sx * 0.06, ty + 0.18, tz, 0.015, 0.015, 0.3, 0xd8402a, 3);
          });
      }
    } else if (s.v) {
      const v = s.v;
      for (const hh of v.houses || []) {
        const [hx, hz, w, dd, ry, type] = hh;
        const u = r();
        if (type === 'yurt' ? u < 0.75 : u < 0.35)
          fx.smoke.push([
            ox + hx + (type === 'yurt' ? 0 : (r() - 0.5) * w * 0.5),
            oy + (type === 'yurt' ? 2.9 : 3.6 + r() * 0.6),
            oz + hz + (type === 'yurt' ? 0 : (r() - 0.5) * dd * 0.5),
            type === 'yurt' ? 0.7 : 0.5,
          ]);
        if (r() < 0.4) light(hx + Math.sin(ry) * (dd / 2 + 0.1), type === 'yurt' ? 0.9 : 1.4, hz + Math.cos(ry) * (dd / 2 + 0.1), LAMP, 0.8);
      }
      if (v.type === 'nomad') {
        d.add(
          b => {
            b.cone(0, 0.05, 2, 0.35, 0.7, 0xe8802a, 5);
            for (let q = 0; q < 6; q++) b.box(Math.cos(q) * 0.5, 0, 2 + Math.sin(q) * 0.5, 0.3, 0.25, 0.3, 0x6a6058);
          },
          [5, 0, 0, 0]
        );
        light(0, 0.8, 2, FIRE, 2.4);
        fx.smoke.push([ox, oy + 1.2, oz + 2, 1]);
      }
    }
    // water wheels where a settlement meets a river
    {
      const rq = W.riverQuery(s.x, s.z);
      const RR = s.city ? s.city.R + 45 : s.v ? s.v.r + 35 : 0;
      const R = W.R;
      if (rq.i >= 0 && RR && rq.d < RR && rq.d > rq.hw + 2 && (s.city || r() < 0.55)) {
        const nW = s.city ? 1 + (s.city.tier > 1 ? 1 : 0) : 1;
        for (let k = 0; k < nW; k++) {
          const i = Math.max(W.rivers.find(rv => rq.i >= rv.start && rq.i < rv.start + rv.n).start + 1, rq.i + (k ? 7 : -3));
          if (!R.X[i + 1]) continue;
          const tx = R.X[i + 1] - R.X[i - 1],
            tz = R.Z[i + 1] - R.Z[i - 1],
            tl = Math.hypot(tx, tz) || 1;
          let nx = -tz / tl,
            nz = tx / tl;
          if ((s.x - R.X[i]) * nx + (s.z - R.Z[i]) * nz < 0) {
            nx = -nx;
            nz = -nz;
          }
          const hw = R.W[i];
          const rad = 3.6 + r() * 1.8;
          const cx = R.X[i] + nx * (hw - 0.6),
            cz = R.Z[i] + nz * (hw - 0.6),
            cy = R.H[i] + rad * 0.7;
          const wheel = makeWheel(rad);
          const par = new THREE.Group();
          par.position.set(cx - ox, cy - oy, cz - oz);
          par.rotation.y = Math.atan2(-nz, nx);
          par.add(wheel.spin);
          par.add(wheel.frame);
          g.add(par);
          fx.spin.push({ o: wheel.spin, axis: 'x', sp: (0.35 * (r() < 0.5 ? 1 : -1) * 4.5) / rad });
        }
      }
    }
    // vertical-axis windmills of Sistan and Khorasan
    {
      const ll = W.toLL(s.x, s.z);
      if (ll[0] > 58.5 && ll[0] < 64.8 && ll[1] > 29 && ll[1] < 35.6 && (s.city || r() < 0.65)) {
        const n = s.city ? 4 + Math.floor(r() * 4) : 2 + Math.floor(r() * 3);
        const RR = s.city ? s.city.R + 10 : s.v.r + 7;
        const base = r() * 6.28;
        for (let k = 0; k < n; k++) {
          const a = base + (k - n / 2) * 0.16 * (s.city ? 0.6 : 1.2);
          const mx = Math.cos(a) * RR,
            mz = Math.sin(a) * RR;
          const my = W.height(ox + mx, oz + mz) - oy;
          const m = makeWindmill();
          m.frame.position.set(mx, my, mz);
          m.frame.rotation.y = 0.35;
          m.spin.position.set(mx, my, mz);
          g.add(m.frame);
          g.add(m.spin);
          fx.spin.push({ o: m.spin, axis: 'y', sp: 1.1 + r() * 0.4 });
        }
      }
    }
    if (d.n) {
      const m = new THREE.Mesh(d.geometry(false), animMat);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      fx.deco = m;
    }
    if (fx.lights.length) {
      const n = fx.lights.length;
      const pos = new Float32Array(n * 3),
        col = new Float32Array(n * 3),
        sz = new Float32Array(n);
      fx.lights.forEach((l, i) => {
        pos[i * 3] = l[0];
        pos[i * 3 + 1] = l[1];
        pos[i * 3 + 2] = l[2];
        col[i * 3] = l[3];
        col[i * 3 + 1] = l[4];
        col[i * 3 + 2] = l[5];
        sz[i] = l[6];
      });
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      lg.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
      lg.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
      const pts = new THREE.Points(lg, glowMat);
      pts.frustumCulled = false;
      pts.renderOrder = 6;
      g.add(pts);
      fx.lightsW = fx.lights.map(l => [l[0] + ox, l[1] + oy, l[2] + oz]);
    }
  }
  function findPeaks(g, minY) {
    // tall local maxima in a city's meshes = minaret and tower tops
    const cellsP = new Map();
    g.traverse(o => {
      if (!o.isMesh || !o.geometry || o.material === animMat) return;
      const P = o.geometry.attributes.position;
      if (!P) return;
      const A = P.array;
      const pp = o.position;
      for (let i = 0; i < A.length; i += 3) {
        const y = A[i + 1] + pp.y;
        if (y < minY) continue;
        const k = Math.floor((A[i] + pp.x) / 5) + ',' + Math.floor((A[i + 2] + pp.z) / 5);
        const c = cellsP.get(k);
        if (!c || c[1] < y) cellsP.set(k, [A[i] + pp.x, y, A[i + 2] + pp.z]);
      }
    });
    const out = [];
    for (const [k, c] of cellsP) {
      const [a, b] = k.split(',').map(Number);
      let top = true;
      for (let i = -1; i <= 1 && top; i++)
        for (let j = -1; j <= 1; j++) {
          if (!i && !j) continue;
          const n = cellsP.get(a + i + ',' + (b + j));
          if (n && n[1] > c[1] - 1.5) {
            top = false;
            break;
          }
        }
      if (top) out.push(c);
    }
    return out.sort((p, q) => q[1] - p[1]);
  }
  const wheelGeo = {};
  function makeWheel(rad) {
    const k = Math.round(rad * 2);
    if (!wheelGeo[k]) {
      const R0 = k / 2;
      const b = new B.Builder();
      b.ao = false;
      const n = 18;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const y = Math.cos(a) * R0,
          z = Math.sin(a) * R0;
        for (const sx of [-0.45, 0.45]) b.box(sx, y - 0.12, z, 0.12, 0.24, ((2 * Math.PI * R0) / n) * 1.08, 0x6a4a30, 0, a);
        b.box(0, y * 1.04 - 0.25, z * 1.04, 1.0, 0.5, 0.35, 0x7a5a3a, 0, a);
        if (i % 2 === 0) for (const sx of [-0.45, 0.45]) b.box(sx, 0, 0, 0.1, R0, 0.1, 0x5a3e28, 0, a);
      }
      b.cyl(0, 0, 0, 0.3, 0.3, 1.3, 0x4a3424, 8, 0, 0, Math.PI / 2);
      const g1 = b.geometry();
      g1.translate(-0, 0, 0);
      g1.userData.shared = true;
      const f = new B.Builder();
      f.ao = false;
      for (const sx of [-1, 1]) f.box(sx * 0.85, -R0 * 0.75 - 1, 0, 0.7, R0 * 0.75 + 1.3, 0.7, 0x9a8468);
      f.box(0.6 + 3, R0 + 0.1, 0, 7, 0.5, 0.9, 0x9a8468);
      for (const xx of [3, 6]) f.box(xx, -R0 * 0.75 - 1, 0, 0.6, R0 * 1.75 + 1.1, 0.6, 0x9a8468);
      const g2 = f.geometry();
      g2.userData.shared = true;
      wheelGeo[k] = [g1, g2];
    }
    const spin = new THREE.Mesh(wheelGeo[k][0], objMat);
    spin.castShadow = true;
    const frame = new THREE.Mesh(wheelGeo[k][1], objMat);
    frame.castShadow = true;
    frame.receiveShadow = true;
    return { spin, frame };
  }
  let millGeo = null;
  function makeWindmill() {
    if (!millGeo) {
      const f = new B.Builder();
      f.ao = false;
      for (const sx of [-1, 1]) f.box(sx * 2.4, 0, 0, 0.9, 7.5, 4.4, 0xc8a878);
      f.box(0, 7.5, 0, 5.8, 0.6, 4.4, 0xb89868);
      f.box(0, 0, -1.9, 3.9, 7.5, 0.7, 0xc8a878);
      f.box(-1.2, 0, 1.9, 1.6, 7.5, 0.6, 0xc8a878);
      f.box(0, 0, 0, 5.4, 1.4, 4.4, 0xb89868);
      const s2 = new B.Builder();
      s2.ao = false;
      s2.cyl(0, 1.4, 0, 0.14, 0.14, 6.4, 0x5a3e28, 6);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        s2.box(Math.cos(a) * 1.0, 1.7, Math.sin(a) * 1.0, 0.12, 5.6, 1.7, 0xd8c08a, -a + Math.PI / 2);
      }
      millGeo = [f.geometry(), s2.geometry()];
      millGeo[0].userData.shared = millGeo[1].userData.shared = true;
    }
    const frame = new THREE.Mesh(millGeo[0], objMat);
    frame.castShadow = true;
    frame.receiveShadow = true;
    const spin = new THREE.Mesh(millGeo[1], objMat);
    spin.castShadow = true;
    return { frame, spin };
  }

  // ---- market crowds in the city you are in ----
  let crowd = null;
  function buildCrowd(s) {
    const c = s.city;
    const cul = c.culture;
    const list = [];
    const r = W.rng(c.id.length * 31 + 5);
    const streets = (c.streetsCache || []).filter(st => st.pts.length > 2);
    if (!streets.length) return { s, list };
    const n = Math.round((15 + c.tier * 17) * (0.4 + 0.6 * Q.life)); // v15: halved
    for (let k = 0; k < n; k++) {
      const st = streets[Math.floor(r() * streets.length)];
      const role = r() < 0.18 ? 'carrier' : 'plain';
      list.push({
        pool: personPool(cul, role, k % 3),
        st,
        i: Math.floor(r() * (st.pts.length - 1)),
        f: r(),
        dir: r() < 0.5 ? 1 : -1,
        lat: (r() - 0.5) * 1.6 * (st.hw || 2),
        sp: 0.9 + r() * 0.5,
        ph: r() * 6,
        wait: 0,
      });
    }
    for (const sl of (s.fx && s.fx.stalls) || []) {
      for (let q = 0; q < 1 + Math.floor(r() * 3); q++)
        list.push({
          pool: personPool(cul, 'plain', q % 3),
          stand: [sl[0] + (r() - 0.5) * 2, sl[1] + (r() - 0.5) * 2, sl[2] + (r() - 0.5) * 0.6],
          ph: r() * 6,
        });
    }
    return { s, list };
  }
  function stepCrowd(dt, t) {
    if (!crowd) return;
    const c = crowd.s.city;
    const ox = c.x,
      oz = c.z,
      oy = c.h + 0.03;
    for (const p of crowd.list) {
      if (p.stand) {
        p.pool.put(p.stand[0], oy, p.stand[1], p.stand[2], 1, 0, 0, 0.04 * Math.sin(t + p.ph));
        continue;
      }
      const P = p.st.pts;
      if (p.wait > 0) {
        p.wait -= dt;
      } else {
        p.f += ((p.sp * dt) / Math.max(0.5, Math.hypot(P[p.i + 1][0] - P[p.i][0], P[p.i + 1][1] - P[p.i][1]))) * p.dir;
      }
      while (p.f > 1) {
        p.f -= 1;
        p.i++;
        if (p.i >= P.length - 1) {
          p.i = P.length - 2;
          p.f = 1;
          p.dir = -1;
        }
      }
      while (p.f < 0) {
        p.f += 1;
        p.i--;
        if (p.i < 0) {
          p.i = 0;
          p.f = 0;
          p.dir = 1;
        }
      }
      if (p.wait <= 0 && Math.random() < dt * 0.04) p.wait = 2 + Math.random() * 5;
      const a = P[p.i],
        b2 = P[p.i + 1];
      const dx = b2[0] - a[0],
        dz = b2[1] - a[1],
        L = Math.hypot(dx, dz) || 1;
      const x = a[0] + dx * p.f - (dz / L) * p.lat,
        z = a[1] + dz * p.f + (dx / L) * p.lat;
      const moving = p.wait <= 0;
      if (moving) p.ph += p.sp * dt * 4.2;
      p.pool.put(ox + x, oy, oz + z, Math.atan2(dx * p.dir, dz * p.dir), 1, p.ph, moving ? 0.5 : 0, 0);
    }
  }

  // ---- boats and ferries on the great rivers ----
  const BOAT_RIV = {
    'Nile': 'felucca',
    'Euphrates': 'felucca',
    'Tigris': 'felucca',
    'Yangtze': 'junk',
    'Pearl (Xi)': 'junk',
    'Qiantang': 'junk',
    'Han': 'junk',
    'Red River (Hong)': 'junk',
    'Yellow River': 'junk',
    'Ganges': 'ganga',
    'Yamuna': 'ganga',
    'Brahmaputra': 'ganga',
    'Indus': 'ganga',
    'Irrawaddy': 'ganga',
    'Mekong': 'ganga',
    'Chao Phraya': 'ganga',
  };
  function boatMesh(type) {
    const d = new Deco();
    if (type === 'felucca') {
      d.add(b => {
        b.sphere(0, 0.1, 0, 3.2, 0xe8dcc0, 9, 0.14, 0.3);
        b.box(0, 0.2, 0, 1.6, 0.12, 5.2, 0x8a6a48);
        b.box(0, 0.3, 2.6, 0.1, 0.5, 0.5, 0x8a6a48, 0, 0.5);
        b.cyl(0, 0.2, 0.9, 0.07, 0.09, 6.2, 0x5a3e28, 5);
        for (const z of [-1.6, -0.4]) b.box(0, 0.3, z, 1.5, 0.18, 0.5, 0x6a4a2a);
      });
      d.add(
        b => {
          const p0 = [0, 6.6, 2.8],
            p1 = [0, 0.9, -2.2],
            p2 = [0, 0.9, 0.9];
          b.tri(p0, p1, p2, 0xf4eee0, 0xf4eee0, 0xf4eee0);
          b.cyl(0, 0.9, -2.2, 0.05, 0.05, 7.6, 0x5a3e28, 4, 0, 0.72);
        },
        [3, 0.6, 1, 0],
        [0, 0.25]
      );
    } else if (type === 'junk') {
      d.add(b => {
        b.sphere(0, 0.12, 0, 3.6, 0x7a5232, 9, 0.14, 0.3);
        b.box(0, 0.2, 0, 1.9, 0.14, 6, 0x6a4a2a);
        b.box(0, 0.3, -2.8, 2, 0.9, 1, 0x7a5232);
        b.box(0, 0.34, -0.8, 1.5, 1.1, 2, 0x8a6a48);
        b.arch(0, 1.4, -0.8, 0.8, 2.1, 0x4a3a2a);
        b.cyl(0, 0.2, 1.1, 0.07, 0.09, 6.5, 0x4a3424, 5);
        b.box(0, 1.2, 2.9, 0.06, 0.9, 0.06, 0xc83a2a);
      });
      for (let i = 0; i < 6; i++)
        d.add(
          b => {
            const y0 = 1.6 + i * 0.8;
            b.box(0, y0, 1.15, 0.04, 0.78, 2.6 - i * 0.15, 0xa84a2a);
            b.box(0, y0 + 0.74, 1.15, 0.07, 0.06, 2.7 - i * 0.15, 0x3a2a1a);
          },
          [4, 0.2 + i * 0.1, 0, 0],
          [0, 1]
        );
    } else if (type === 'ganga') {
      d.add(b => {
        b.sphere(0, 0.1, 0, 3.0, 0x6a4a30, 9, 0.15, 0.3);
        b.box(0, 0.2, 0, 1.5, 0.12, 4.6, 0x5a3e28);
        b.arch(0, 0.35, -0.5, 0.75, 1.8, 0xc8a868);
        b.box(0, 0.3, -1.4, 0.3, 0.3, 0.3, 0xd8a040);
        b.cyl(0, 0.2, 1.0, 0.06, 0.08, 4.6, 0x4a3424, 5);
      });
      d.add(
        b => {
          const c1 = 0xe8d8b0;
          const p0 = [-1.3, 4.6, 1.05],
            p1 = [1.3, 4.6, 1.05],
            p2 = [1.4, 1.5, 1.05],
            p3 = [-1.4, 1.5, 1.05];
          b.tri(p0, p1, p2, c1, c1, c1);
          b.tri(p0, p2, p3, c1, c1, c1);
        },
        [3, 0.5, 0, 1],
        [0, 0.35]
      );
    } else if (type === 'ferry') {
      d.add(b => {
        b.box(0, 0, 0, 3.2, 0.35, 6, 0x7a5a3a);
        for (const sx of [-1.5, 1.5]) b.box(sx, 0.35, 0, 0.1, 0.5, 6, 0x5a3e28);
        b.cyl(1.2, 0.35, 2.4, 0.05, 0.05, 2.2, 0x4a3424, 4, 0, -0.7);
        for (let k = 0; k < 3; k++) b.box(-0.6 + k * 0.6, 0.35, -1 + k * 0.8, 0.5, 0.5, 0.5, [0xb0402c, 0x2f6f8f, 0xd09a2a][k]);
      });
    }
    return d.geometry(true);
  }
  function boatPool(type) {
    return getPool('boat' + type, () => boatMesh(type), 30, true);
  }
  let boats = [],
    boatT = 0;
  function planBoats(px, pz) {
    const R = W.R;
    const keep = [];
    for (const b of boats) if (Math.hypot(b.x - px, b.z - pz) < 620) keep.push(b);
    boats = keep;
    if (boats.length > 30 * Q.life) return;
    for (const rv of W.rivers) {
      const type = BOAT_RIV[rv.name];
      if (!type) continue;
      const near = [];
      for (let j = 0; j < rv.n - 2; j += 6) {
        const i = rv.start + j;
        if (Math.abs(R.X[i] - px) < 480 && Math.abs(R.Z[i] - pz) < 480 && Math.hypot(R.X[i] - px, R.Z[i] - pz) < 480) near.push(i);
      }
      if (!near.length) continue;
      const want = Math.round(((near.length * 15) / 150) * (0.5 + Q.life * 0.7));
      let have = boats.filter(b => b.rv === rv && !b.ferry).length;
      for (let k = 0; k < 8 && have < want; k++) {
        const i = near[Math.floor(Math.random() * near.length)];
        if (boats.some(b => Math.hypot(b.x - R.X[i], b.z - R.Z[i]) < 40)) continue;
        if (W.bridges.some(br => Math.hypot(br.x - R.X[i], br.z - R.Z[i]) < 30)) continue;
        const down = Math.random() < 0.6;
        boats.push({
          rv,
          type,
          fi: i,
          dir: down ? 1 : -1,
          sp: down ? 2.2 + Math.random() : 1.3 + Math.random() * 0.6,
          lat: (Math.random() - 0.5) * 0.9,
          x: R.X[i],
          z: R.Z[i],
          ph: Math.random() * 6,
        });
        have++;
      }
      // a ferry plying across near each riverside city
      for (const c of W.cities) {
        if (Math.hypot(c.x - px, c.z - pz) > 600) continue;
        const rq = W.riverQuery(c.x, c.z);
        if (rq.i < rv.start || rq.i >= rv.start + rv.n || rq.d > c.R + 70) continue;
        if (boats.some(b => b.ferry && b.city === c)) continue;
        let i = rq.i;
        if (W.bridges.some(br => Math.hypot(br.x - R.X[i], br.z - R.Z[i]) < 40)) i = Math.min(rv.start + rv.n - 3, i + 16);
        boats.push({ rv, type: 'ferry', ferry: 1, city: c, fi: i, x: R.X[i], z: R.Z[i], ph: Math.random() * 6, sp: 0, dir: 1, lat: 0 });
      }
    }
  }
  function stepBoats(dt, t) {
    const R = W.R;
    for (const k of ['felucca', 'junk', 'ganga', 'ferry']) if (pools['boat' + k]) pools['boat' + k].begin();
    for (const b of boats) {
      const rv = b.rv;
      if (!b.ferry) {
        b.fi += ((b.sp * dt) / 2.5) * b.dir;
        if (b.fi < rv.start + 2 || b.fi > rv.start + rv.n - 3) {
          b.dir = -b.dir;
          b.fi = Math.max(rv.start + 2, Math.min(rv.start + rv.n - 3, b.fi));
        }
      }
      const i = Math.floor(b.fi),
        f = b.fi - i;
      const tx = R.X[i + 1] - R.X[i],
        tz = R.Z[i + 1] - R.Z[i],
        tl = Math.hypot(tx, tz) || 1;
      const nx = -tz / tl,
        nz = tx / tl;
      const hw = R.W[i];
      let lat = b.lat * hw,
        ry = Math.atan2(tx * b.dir, tz * b.dir);
      if (b.ferry) {
        b.ph += dt * 0.05;
        const u = Math.sin(b.ph);
        lat = u * Math.max(0, hw - 3);
        ry = Math.atan2(nx, nz);
      }
      b.x = R.X[i] + tx * f + nx * lat;
      b.z = R.Z[i] + tz * f + nz * lat;
      const y = R.H[i] + (R.H[i + 1] - R.H[i]) * f + 0.05 + Math.sin(t * 1.3 + b.ph) * 0.06;
      const s = b.type === 'ferry' ? 1 : Math.min(1, hw / 4.5 + 0.3);
      boatPool(b.type).put(b.x, y, b.z, ry, s, t + b.ph, 1, Math.sin(t * 0.9 + b.ph) * 0.02);
      if (b.ferry) {
        const cul = b.city.culture;
        const pp = personPool(cul, 'plain', 1);
        pp.put(b.x + nx * 0.2, y + 0.35, b.z + nz * 0.2, ry, 1, 0, 0, 0);
        const pp2 = personPool(cul, 'herder', 0);
        pp2.put(b.x - (tx / tl) * 2.2, y + 0.35, b.z - (tz / tl) * 2.2, ry + 1.5, 1, 0, 0, 0.2 * Math.sin(t * 1.5));
      } else if (b.type !== 'felucca' || Math.sin(b.ph) > 0) {
        const pp = personPool(b.rv.name === 'Nile' || b.type === 'felucca' ? 'arab' : b.type === 'junk' ? 'song' : 'indian', 'plain', 2);
        pp.put(b.x - (tx / tl) * b.dir * 2.0, y + 0.3, b.z - (tz / tl) * b.dir * 2.0, ry, 1, 0, 0, 0);
      }
    }
    for (const k of ['felucca', 'junk', 'ganga', 'ferry']) if (pools['boat' + k]) pools['boat' + k].end();
  }

  // ---- per-frame driver ----
  let lifeT = 0,
    cellT = 0,
    plT = 0,
    smkTimeAcc = 0;
  const builtFx = new Set();
  GFX.onSite = (s, on) => {
    if (on) {
      try {
        siteDecor(s);
      } catch (e) {
        console.warn('decor', e);
      }
      builtFx.add(s);
    } else {
      builtFx.delete(s);
      if (crowd && crowd.s === s) crowd = null;
      s.fx = null;
    }
  };
  GFX.setQuality = () => {
    setupPointLights();
    for (const k in pools) {
      const p = pools[k];
      scene.remove(p.mesh);
      p.mesh.dispose();
      delete pools[k];
    }
    cells.clear();
    agents = [];
    crowd = null;
    boats = [];
    flocks = [];
    flockT = 0;
  };
  let activeEm = [];
  GFX.lifeUpdate = (dt, now) => {
    if (!HK.lifeKit) return;
    const t = now / 1000;
    const px = player.x,
      pz = player.z;
    const scl = renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    smkMat.uniforms.uScale.value = scl;
    glowMat.uniforms.uScale.value = scl;
    smkMat.uniforms.uTime.value = t;
    cellT -= dt;
    if (cellT < 0) {
      cellT = 0.35;
      updateCells(px, pz);
    }
    for (const k in pools) pools[k].begin();
    for (const a of agents) {
      const dd = Math.abs(a.x - px) + Math.abs(a.z - pz);
      if (dd > 700) continue;
      stepAgent(a, dt, t);
      a.pool.put(a.x, a.y, a.z, a.ry, a.s, a.ph, a.am, a.pitch, a.col);
    }
    // the crowd follows whichever city you are in
    let near = null;
    for (const s of builtFx) if (s.city && s.fx && Math.hypot(s.x - px, s.z - pz) < s.city.R + 120) near = s;
    if (near && (!crowd || crowd.s !== near)) crowd = buildCrowd(near);
    if (!near) crowd = null;
    stepCrowd(dt, t);
    boatT -= dt;
    if (boatT < 0) {
      boatT = 2;
      planBoats(px, pz);
    }
    stepBoats(dt, t);
    for (const k in pools) if (!k.startsWith('b') || k.startsWith('boat')) pools[k].end();
    flockT -= dt;
    if (flockT < 0) {
      flockT = 40;
      flocks = planFlocks(px, pz);
    }
    drawBirds(dt, t);
    // spinning wheels and mills, smoke from hearths
    plT -= dt;
    if (plT < 0) {
      plT = 1;
      activeEm = [];
      const cand = [];
      for (const s of builtFx) {
        if (!s.fx || Math.hypot(s.x - px, s.z - pz) > 420) continue;
        for (const e of s.fx.smoke) {
          const d = Math.hypot(e[0] - px, e[2] - pz);
          if (d < 330) cand.push([d, e]);
        }
      }
      if (HK.extraSmoke) for (const e of HK.extraSmoke()) cand.push([0, e]); // Caravan 0.3: the campfire
      cand.sort((a, b) => a[0] - b[0]);
      activeEm = cand.slice(0, Math.round(22 + 36 * Q.life)).map(c => c[1]);
      // point lights to the nearest lamps
      if (plights.length) {
        const L = [];
        for (const s of builtFx) {
          if (!s.fx || !s.fx.lightsW || Math.hypot(s.x - px, s.z - pz) > 400) continue;
          for (const l of s.fx.lightsW) {
            const d = Math.hypot(l[0] - px, l[2] - pz);
            if (d < 90) L.push([d, l]);
          }
        }
        if (HK.extraLights) for (const l of HK.extraLights()) L.push([-1, l]); // Caravan 0.3: the campfire comes first
        L.sort((a, b) => a[0] - b[0]);
        let off = 0;
        if (fireL) {
          const l = L[0];
          fireL.userData.on = !!(l && l[0] < 60 && ATM.fireShadow && ATM.shadows && DN.night > 0.05);
          if (fireL.userData.on) {
            fireL.userData.base.set(l[1][0], l[1][1] + 0.35, l[1][2]);
            off = 1;
          }
        }
        plights.forEach((pl, i) => {
          const l = i < Q.plights ? L[i + off] : null;
          pl.userData.on = !!l;
          if (l) pl.position.set(l[1][0], l[1][1] + 0.3, l[1][2]);
        });
      }
    }
    // flames flicker on two rhythms, and the shadow-casting one sways a little so its shadows breathe
    const flick = (x, k) => 0.8 + 0.12 * Math.sin(t * 9 + x) + 0.08 * Math.sin(t * 23.7 + x * 3.1) * k;
    for (const pl of plights) pl.intensity = pl.userData.on ? 9 * DN.night * flick(pl.position.x, 1) : 0;
    if (fireL) {
      const on = fireL.userData.on && fireL.visible;
      fireL.intensity = on ? 12 * DN.night * flick(fireL.userData.base.x, 1.4) : 0;
      if (on) {
        // Lodestone 0.1.4: the flame's sway (and so the shadows' dance) moves 20 times a second instead of every frame,
        // and the fire's shadow is drawn only then (in the shadow step, below GFX.render), without the ground and far trees
        const u = fireL.userData;
        u.acc = (u.acc || 0) + dt;
        if (u.acc >= 0.05 || u.drawnAt === undefined || u.drawnAt.distanceToSquared(u.base) > 0.01) {
          u.acc = 0;
          fireL.position.copy(u.base);
          fireL.position.x += Math.sin(t * 7.3) * 0.05;
          fireL.position.z += Math.cos(t * 6.1) * 0.05;
          fireL.position.y += Math.sin(t * 11) * 0.04;
          u.redraw = true;
          u.drawnAt = (u.drawnAt || new THREE.Vector3()).copy(u.base);
        }
      }
    }
    for (const s of builtFx)
      if (s.fx && s.fx.spin.length && Math.hypot(s.x - px, s.z - pz) < 600) for (const sp of s.fx.spin) sp.o.rotation[sp.axis] += sp.sp * dt;
    smkTimeAcc += dt;
    const rate = 1.1;
    const nEm = activeEm.length;
    if (nEm) {
      const per = rate * smkTimeAcc;
      if (per >= 1 / nEm) {
        for (const e of activeEm) if (Math.random() < per * (e[3] || 0.5) * 1.6) emitSmoke(e[0], e[1], e[2], t);
        smkTimeAcc = 0;
      }
    }
    smkMat.uniforms.uCol.value
      .setRGB(0.86, 0.84, 0.8)
      .multiplyScalar(0.35 + 0.65 * DN.day)
      .lerp(scene.fog.color, 0.15);
    smkMat.uniforms.uFog.value.copy(scene.fog.color);
    smkMat.uniforms.uFar.value = scene.fog.far;
    const wx = WX[wxState.type];
    smkMat.uniforms.uWind.value.set(0.5 + (wx.vel ? wx.vel[0] * 0.1 * wxState.k : 0), 0, 0.3 + (wx.vel ? wx.vel[2] * 0.1 * wxState.k : 0));
    smkMat.uniforms.uFireLit.value = 0.55 * DN.night;
    if (LT) {
      // gfx-light: the small life of the air, footfall dust and valley fog
      const ll = W.toLL(px, pz);
      const dom = W.BIOME_KEYS[W.bio.dom[W.bioIndex(ll[0], ll[1])]];
      const month = HK.seasonMonth ? HK.seasonMonth() : 6.3;
      const rq = W.riverQuery(px, pz);
      let nearW = rq.i >= 0 ? 1 - smoothJ(rq.hw + 20, rq.hw + 260, rq.d) : 0;
      if (nearW < 1)
        for (let a = 0; a < 6; a++) {
          if (W.height(px + Math.cos(a) * 140, pz + Math.sin(a) * 140) < -1.5) {
            nearW = Math.max(nearW, 0.8);
            break;
          }
        }
      const feet = [];
      const gy = player.y - EYE;
      feet.push([px, gy, pz, 0.6]);
      if (HK.caravanFeet) for (const f of HK.caravanFeet()) feet.push(f);
      const S = SK ? SK.S : null;
      LT.update({
        dt,
        t,
        px,
        pz,
        gy,
        tod: DN.t,
        night: DN.night,
        day: DN.day,
        twi: DN.twi,
        sunDir: DN.sun,
        sunColor: sun.color,
        over: (wx.over || 0) * wxState.k,
        wxType: wxState.type,
        wxK: wxState.k,
        wind: wx.vel ? [wx.vel[0] * wxState.k + 0.6, wx.vel[2] * wxState.k + 0.4] : [0.6, 0.4],
        windK: 1 + ((wx.wind || 1) - 1) * wxState.k,
        precip: !!(wx.precip && wxState.k > 0.3),
        snow: S ? S.snow : 0,
        wet: S ? S.wet : 0,
        dom,
        month,
        sw: seasonWeights(month),
        nearWater: nearW,
        town: (() => {
          const nc = W.nearestCity(px, pz);
          return nc && nc.c ? 1 - smoothJ((nc.c.R || 150) * 0.7, (nc.c.R || 150) + 90, nc.d) : 0;
        })(),
        moteCap: Q.motes,
        atm: ATM,
        feet,
        scale: scl,
      });
      const st = LT.state;
      HAZE_U.uVFog.value.set(st.vfog, st.vfogY);
      const lum = scene.fog.color.r * 0.3 + scene.fog.color.g * 0.55 + scene.fog.color.b * 0.15;
      HAZE_U.uVFogC.value
        .setRGB(0.86, 0.88, 0.92)
        .multiplyScalar(Math.max(0.05, lum * 1.05))
        .lerp(scene.fog.color, 0.35)
        .lerp(sun.color, 0.12 * DN.twi * DN.day);
    }
  };
  GFX._warmLife = () => {
    updateCells(player.x, player.z);
    flocks = planFlocks(player.x, player.z);
    flockT = 40;
    planBoats(player.x, player.z);
    boatT = 2;
  };
  GFX._agents = () => agents;
  GFX._boats = () => boats;

  // ================= v13 GROUND: swaying grass, reeds and flowers by the rivers, boulders, outcrops and cliffs =================
  const GWIND = { uWind: { value: 1 }, uGR: { value: 60 }, uVal: STYLE_U.uVal };
  const grassMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  grassMat.onBeforeCompile = sh => {
    sh.uniforms.time = waterUniforms.time;
    Object.assign(sh.uniforms, SEASON_U, GWIND);
    sh.vertexShader =
      'uniform float time; uniform float uWind; uniform float uGR; uniform float uVal; attribute float aH; varying vec3 vWPos; varying float vH;\n' +
      sh.vertexShader
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
      transformed.y *= 1.0 + 0.35 * uVal; transformed.xz *= 1.0 + 0.15 * uVal;
      vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      float dcam = length(ip.xz - cameraPosition.xz); float fadeS = 1.0 - smoothstep(uGR * 0.72, uGR, dcam);
      transformed *= fadeS; vH = aH;
      float ph = time * 1.9 + ip.x * 0.31 + ip.z * 0.23; float gust = 0.55 + 0.45 * sin(time * 0.6 + ip.x * 0.05 - ip.z * 0.04);
      float sw = (sin(ph) * 0.6 + sin(ph * 2.3 + 1.7) * 0.25) * gust * uWind * aH * aH;
      mat3 gim = mat3(instanceMatrix); float s2 = dot(gim[0], gim[0]); vec3 wv = vec3(0.17, 0.0, 0.11) * sw * 1.6 / s2; transformed += vec3(dot(gim[0], wv), dot(gim[1], wv), dot(gim[2], wv));`
        )
        .replace('#include <project_vertex>', '#include <project_vertex>\n vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader =
      SEASON_GLSL +
      'uniform float uVal; varying vec3 vWPos; varying float vH;\n' +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      { float lat = 38.0 - vWPos.z / uK; vec3 c = diffuseColor.rgb;
        c = mix(c, c * vec3(1.25, 1.0, 0.55), uAutumn * 0.7 * smoothstep(30.0, 42.0, lat));
        c = mix(c, c * vec3(1.18, 1.05, 0.7), uSummer * 0.4 * smoothstep(24.0, 40.0, lat));
        c = mix(c, mix(c, vec3(0.62, 0.55, 0.42), 0.6), uWinter * smoothstep(33.0, 42.0, lat));
        c = mix(c, vec3(0.92, 0.94, 0.98), uWinter * smoothstep(34.0, 43.0, lat) * smoothstep(0.5, 1.0, vH) * 0.7);
        float gq = clamp((c.g - c.b) * 4.0, 0.0, 1.0) * clamp((c.g - c.r * 0.8) * 6.0, 0.0, 1.0);
        c *= mix(vec3(1.0), vec3(0.88, 1.0, 0.88), gq * uVal);
        diffuseColor.rgb = c; }`
      );
    withHaze(sh, 'vWPos');
  };
  grassMat.customProgramCacheKey = () => 'grass';
  function bladeGeo(kind) {
    const pos = [],
      col = [],
      ah = [];
    const r = W.rng(kind.length * 7 + 3);
    const blade = (x, z, hgt, w, lean, ang, c0, c1) => {
      const ca = Math.cos(ang),
        sa = Math.sin(ang);
      const tx = x + Math.sin(ang) * lean,
        tz = z + Math.cos(ang) * lean;
      const p = [
        [x - ca * w, 0, z + sa * w],
        [x + ca * w, 0, z - sa * w],
        [tx, hgt, tz],
      ];
      for (const [i, q] of p.entries()) {
        pos.push(...q);
        const t = i === 2 ? 1 : 0;
        col.push(c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t);
        ah.push(t);
      }
    };
    if (kind === 'grass')
      for (let i = 0; i < 9; i++) {
        const a = r() * 6.28,
          rr = r() * 0.28;
        blade(Math.cos(a) * rr, Math.sin(a) * rr, 0.35 + r() * 0.4, 0.045, 0.12 + r() * 0.15, r() * 6.28, [0.45, 0.45, 0.4], [1.15, 1.12, 1.0]);
      }
    else if (kind === 'reed') {
      for (let i = 0; i < 10; i++) {
        const a = r() * 6.28,
          rr = r() * 0.35;
        blade(Math.cos(a) * rr, Math.sin(a) * rr, 1.3 + r() * 0.9, 0.035, 0.15 + r() * 0.25, r() * 6.28, [0.3, 0.4, 0.2], [0.7, 0.75, 0.45]);
      }
      for (let i = 0; i < 3; i++) {
        const x = (r() - 0.5) * 0.4,
          z = (r() - 0.5) * 0.4,
          hh = 1.6 + r() * 0.5;
        for (const [ox, oz] of [
          [0.04, 0],
          [-0.04, 0],
          [0, 0.04],
          [0, -0.04],
        ]) {
          blade(x + ox, z + oz, hh, 0.02, 0.1, Math.atan2(ox, oz), [0.4, 0.3, 0.18], [0.45, 0.3, 0.16]);
        }
      }
    } else {
      const fc = { flowerR: [1.3, 0.28, 0.2], flowerY: [1.4, 1.1, 0.25], flowerW: [1.4, 1.4, 1.3], flowerB: [0.55, 0.45, 1.2] }[kind];
      for (let i = 0; i < 6; i++) {
        const a = r() * 6.28,
          rr = r() * 0.3;
        const x = Math.cos(a) * rr,
          z = Math.sin(a) * rr,
          hh = 0.28 + r() * 0.25;
        blade(x, z, hh, 0.02, 0.05, r() * 6.28, [0.35, 0.5, 0.25], [0.5, 0.7, 0.35]);
        for (let k = 0; k < 3; k++) {
          const pa = (k / 3) * 6.28;
          const px = x + Math.sin(0.05) * 0.05,
            pz = z;
          pos.push(
            px,
            hh,
            pz,
            px + Math.cos(pa) * 0.09,
            hh + 0.03,
            pz + Math.sin(pa) * 0.09,
            px + Math.cos(pa + 1.2) * 0.09,
            hh + 0.03,
            pz + Math.sin(pa + 1.2) * 0.09
          );
          for (let q = 0; q < 3; q++) {
            col.push(fc[0], fc[1], fc[2]);
            ah.push(1);
          }
        }
      }
      for (let i = 0; i < 4; i++) {
        const a = r() * 6.28,
          rr = r() * 0.3;
        blade(Math.cos(a) * rr, Math.sin(a) * rr, 0.3, 0.04, 0.1, r() * 6.28, [0.45, 0.45, 0.4], [1.1, 1.1, 1.0]);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aH', new THREE.Float32BufferAttribute(ah, 1));
    g.computeVertexNormals();
    {
      const N = g.attributes.normal.array;
      for (let i = 0; i < N.length; i += 3) {
        N[i] *= 0.3;
        N[i + 1] = 1;
        N[i + 2] *= 0.3;
        const l = Math.hypot(N[i], N[i + 1], N[i + 2]);
        N[i] /= l;
        N[i + 1] /= l;
        N[i + 2] /= l;
      }
    } // soft, sky-facing normals
    return g;
  }
  const GKINDS = ['grass', 'reed', 'flowerR', 'flowerY', 'flowerW', 'flowerB'];
  const GCAP = { grass: 16000, reed: 4000, flowerR: 1500, flowerY: 1500, flowerW: 1500, flowerB: 1500 };
  const gmesh = {};
  for (const k of GKINDS) {
    const m = new THREE.InstancedMesh(bladeGeo(k), grassMat, GCAP[k]);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.receiveShadow = true;
    m.count = 0;
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(GCAP[k] * 3).fill(1), 3);
    scene.add(m);
    gmesh[k] = m;
  }
  const GDENS = {
    thrace: 1,
    anatolia: 0.75,
    pontic: 1,
    caucasus: 1,
    hyrcanian: 1,
    levant: 0.55,
    mesopotamia: 0.35,
    iran: 0.3,
    sand: 0,
    oasis: 0.7,
    steppe: 1,
    alpine: 0.95,
    gobi: 0.2,
    tibet: 0.6,
    loess: 0.5,
    northchina: 0.8,
    southchina: 1,
    flaming: 0,
    nile: 0.25,
    nafud: 0.03,
    hejaz: 0.08,
    yemen: 0.35,
    indoplain: 0.8,
    thar: 0.2,
    deccan: 0.6,
    tropical: 1,
    dryzone: 0.6,
  };
  const GC = 8;
  const gcells = new Map();
  let gDirty = false;
  function genGrassCell(cx, cz) {
    const out = { grass: [], reed: [], flowerR: [], flowerY: [], flowerW: [], flowerB: [] };
    const x0 = cx * GC,
      z0 = cz * GC;
    const xc = x0 + GC / 2,
      zc = z0 + GC / 2;
    const hc = W.height(xc, zc);
    const o = W.OUT;
    if (o.sea > 0.3 || (o.city && o.cd < o.city.R + 1) || (o.vil && o.vd < o.vil.r - 1) || hc < 0.4) return out;
    const ll = W.toLL(xc, zc);
    const bi = W.bioIndex(ll[0], ll[1]);
    const dom = W.BIOME_KEYS[W.bio.dom[bi]];
    if (hc > W.bio.snow[bi] - 5) return out;
    const nearR = o.rd < o.rhw + 14;
    const nearRoad = o.pd < 10;
    const lakeEdge = o.lake > 0.02;
    let dens = GDENS[dom] === undefined ? 0.6 : GDENS[dom];
    const lush = W.bio.gg[bi] > W.bio.gr[bi] + 0.02;
    if (lush) dens = Math.max(dens, 0.8);
    if (nearR) dens = Math.max(dens, 0.95);
    // 3x3 height samples for cheap interpolation
    const H = new Float32Array(9);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) H[j * 3 + i] = W.height(x0 + (i * GC) / 2, z0 + (j * GC) / 2);
    const hAt = (fx, fz) => {
      const u = fx * 2,
        v = fz * 2;
      const i = Math.min(1, Math.floor(u)),
        j = Math.min(1, Math.floor(v));
      const a = u - i,
        b = v - j;
      const k = j * 3 + i;
      return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + 3] * (1 - a) + H[k + 4] * a) * b;
    };
    if (Math.abs(H[0] - H[8]) > 5 || Math.abs(H[2] - H[6]) > 5) dens *= 0.3; // cliffs stay bare
    const sw = seasonWeights(HK.seasonMonth ? HK.seasonMonth() : 6.3);
    const flowerK = (sw.sp + sw.s * 0.55 + sw.a * 0.1) * (lush || nearR ? 1 : 0.35);
    const gb = [lin(W.bio.gr[bi] * 0.85), lin(W.bio.gg[bi] * 0.9), lin(W.bio.gb[bi] * 0.75)];
    const n = Math.round(26 * dens * Q.grass * (1 + 0.5 * STYLE_U.uVal.value) + (nearR ? 8 : 0));
    const r = W.rng(cx * 92821 + cz * 68917);
    for (let k = 0; k < n; k++) {
      const fx = r(),
        fz = r();
      const x = x0 + fx * GC,
        z = z0 + fz * GC;
      if (nearRoad && W.pathQuery(x, z).d < 3.6) continue;
      let kind = 'grass';
      if (nearR) {
        const rq = W.riverQuery(x, z);
        if (rq.d < rq.hw + 0.6) {
          if (rq.d > rq.hw - 1.4 && r() < 0.7) kind = 'reed';
          else continue;
        } else if (rq.d < rq.hw + 3.5 && r() < 0.55) kind = 'reed';
      }
      if (lakeEdge && kind === 'grass') {
        W.height(x, z);
        const lk = W.OUT.lake;
        if (lk > 0.4) continue;
        if (lk > 0.08 && r() < 0.7) kind = 'reed';
      }
      if (kind === 'grass' && r() < 0.1 * flowerK) kind = ['flowerR', 'flowerY', 'flowerW', 'flowerB'][Math.floor(r() * 4)];
      const y = hAt(fx, fz) - 0.06;
      const s = kind === 'reed' ? 0.8 + r() * 0.5 : 0.7 + r() * 0.7;
      const ry = r() * 6.28;
      const tint = 0.82 + r() * 0.3;
      out[kind].push(
        x,
        y,
        z,
        ry,
        s,
        kind === 'grass' ? gb[0] * tint * 1.6 : 1,
        kind === 'grass' ? gb[1] * tint * 1.6 : 1,
        kind === 'grass' ? gb[2] * tint * 1.6 : 1
      );
    }
    return out;
  }
  function rebuildGrass() {
    for (const k of GKINDS) {
      const m = gmesh[k];
      const e = m.instanceMatrix.array,
        ca = m.instanceColor.array;
      let n = 0;
      const cap = GCAP[k];
      for (const c of gcells.values()) {
        const L = c[k];
        for (let i = 0; i < L.length && n < cap; i += 8) {
          const ry = L[i + 3],
            s = L[i + 4],
            co = Math.cos(ry) * s,
            si = Math.sin(ry) * s,
            o = n * 16;
          e[o] = co;
          e[o + 1] = 0;
          e[o + 2] = -si;
          e[o + 3] = 0;
          e[o + 4] = 0;
          e[o + 5] = s;
          e[o + 6] = 0;
          e[o + 7] = 0;
          e[o + 8] = si;
          e[o + 9] = 0;
          e[o + 10] = co;
          e[o + 11] = 0;
          e[o + 12] = L[i];
          e[o + 13] = L[i + 1];
          e[o + 14] = L[i + 2];
          e[o + 15] = 1;
          ca[n * 3] = L[i + 5];
          ca[n * 3 + 1] = L[i + 6];
          ca[n * 3 + 2] = L[i + 7];
          n++;
        }
      }
      m.count = n;
      m.visible = n > 0;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
  }
  let gT = 0,
    gLastSeason = -1;
  GFX.regrowGrass = () => {
    gcells.clear();
    gDirty = true;
  };
  function updateGrass(px, pz, dt) {
    const R = 26 + 44 * Q.grass;
    GWIND.uGR.value = R;
    const pcx = Math.floor(px / GC),
      pcz = Math.floor(pz / GC),
      n = Math.ceil(R / GC);
    const t0 = performance.now();
    const sm = Math.round((HK.seasonMonth ? HK.seasonMonth() : 6.3) * 2);
    if (sm !== gLastSeason) {
      gLastSeason = sm;
      gcells.clear();
    }
    const want = [];
    for (let a = -n; a <= n; a++)
      for (let b = -n; b <= n; b++) {
        const cx = pcx + a,
          cz = pcz + b;
        const d = Math.hypot((cx + 0.5) * GC - px, (cz + 0.5) * GC - pz);
        if (d < R + 4 && !gcells.has(cx + ',' + cz)) want.push([d, cx, cz]);
      }
    want.sort((p, q) => p[0] - q[0]);
    for (const [d, cx, cz] of want) {
      if (performance.now() - t0 > 2.5 && !GFX._nolimit) break;
      gcells.set(cx + ',' + cz, genGrassCell(cx, cz));
      gDirty = true;
    }
    for (const k of gcells.keys()) {
      const [cx, cz] = k.split(',').map(Number);
      if (Math.hypot((cx + 0.5) * GC - px, (cz + 0.5) * GC - pz) > R + 14) {
        gcells.delete(k);
        gDirty = true;
      }
    }
    gT -= dt;
    if (gDirty && gT < 0) {
      gT = 0.25;
      gDirty = false;
      rebuildGrass();
    }
    const wd = WX[wxState.type];
    GWIND.uWind.value = 1 + ((wd.wind || 1) - 1) * wxState.k;
    SEASON_U.uTreeWind.value = 1 + ((wd.wind || 1) - 1) * 0.6 * wxState.k;
  }

  // ---- boulders, outcrops and cliff faces ----
  const rockMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  rockMat.onBeforeCompile = sh => {
    sh.vertexShader =
      'varying vec3 vWPos; varying vec3 vWNorm;\n' +
      sh.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n vWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; vWNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);'
      );
    sh.fragmentShader =
      'varying vec3 vWPos; varying vec3 vWNorm;\n' +
      GLSL_NOISE +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      { float st = sin(vWPos.y * 2.4 + vn(vWPos.xz * 0.3) * 4.0) * 0.5 + 0.5; float g = vn(vWPos.xz * 2.0 + vWPos.y) * 0.5 + vn(vWPos.zy * 5.0) * 0.5;
        diffuseColor.rgb *= (0.86 + 0.14 * st) * (0.85 + 0.3 * g); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.75, 0.85, 0.6), smoothstep(0.6, 0.95, vWNorm.y) * 0.35 * step(0.55, vn(vWPos.xz * 1.3))); }`
      );
    withStyle(sh, 8.0, 0.0, -0.06);
    withRim(sh, 0.14);
    withHaze(sh, 'vWPos');
  };
  rockMat.customProgramCacheKey = () => 'rock';
  function rockGeo(seed, kind) {
    const g = kind === 'slab' ? new THREE.IcosahedronGeometry(1, 1) : new THREE.DodecahedronGeometry(1, seed % 2);
    const P = g.attributes.position.array;
    const r = W.rng(seed * 11 + 5);
    const off = [r() * 10, r() * 10, r() * 10];
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i],
        y = P[i + 1],
        z = P[i + 2];
      const n = W.noise3 ? W.noise3(x * 1.3 + off[0], z * 1.3 + y * 0.7 + off[1]) : 0;
      let k = 1 + n * 0.35;
      P[i] = x * k;
      P[i + 1] = (y > 0 ? y * (kind === 'slab' ? 1 : 0.75) : y * 0.5) * k;
      P[i + 2] = z * k * (kind === 'slab' ? 0.45 : 1);
      if (kind === 'slab') {
        P[i + 1] += Math.floor((y + 1) * 3) * 0.02;
      }
    }
    g.computeVertexNormals();
    const n = P.length / 3,
      col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const yy = P[i * 3 + 1];
      const t = 0.78 + 0.3 * Math.max(0, yy);
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = t;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }
  const RKINDS = ['b0', 'b1', 'b2', 'slab'];
  const RCAP = { b0: 2500, b1: 2500, b2: 1500, slab: 900 };
  // Lodestone 0.1.4: two sets per kind: boulders (1.1 m and up, and slabs) near the player cast shadows; small rocks and
  // far boulders don't (rmeshN). Small rocks stop at 180 m (a few pixels there, in the haze).
  const rmesh = {},
    rmeshN = {};
  const ROCK_SH = 110,
    ROCK_SMALL = 180;
  let rockAt = null;
  for (const [i, k] of RKINDS.entries()) {
    const g = rockGeo(i + 1, k === 'slab' ? 'slab' : 'b');
    for (const [set, sh] of [
      [rmesh, true],
      [rmeshN, false],
    ]) {
      const m = new THREE.InstancedMesh(g, rockMat, RCAP[k]);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = sh;
      m.receiveShadow = true;
      m.count = 0;
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(RCAP[k] * 3).fill(1), 3);
      scene.add(m);
      set[k] = m;
    }
  }
  const ROCKC = {
    sand: 0xb08858,
    nafud: 0xa8664a,
    hejaz: 0x8a5a44,
    flaming: 0xa4583a,
    loess: 0xb09070,
    yemen: 0x5a5048,
    deccan: 0x4e4844,
    levant: 0xc8bca0,
    nile: 0xc0a478,
    gobi: 0x8a7458,
    tibet: 0x8a8478,
    alpine: 0x8a8884,
    caucasus: 0x7c7a76,
    anatolia: 0x9a9080,
    iran: 0x9a8670,
    thar: 0xb08a60,
    steppe: 0x8e8a7c,
    mesopotamia: 0xa89878,
  };
  const RC = 32;
  const rcells = new Map();
  let rDirty = false;
  function genRockCell(cx, cz) {
    const out = { b0: [], b1: [], b2: [], slab: [], col: [] };
    const x0 = cx * RC,
      z0 = cz * RC;
    const xc = x0 + RC / 2,
      zc = z0 + RC / 2;
    const h = W.height(xc, zc);
    const o = W.OUT;
    if (o.sea > 0.2 || o.lake > 0.2 || (o.city && o.cd < o.city.R + 8) || (o.vil && o.vd < o.vil.r + 3) || h < 0.5) return out;
    const ll = W.toLL(xc, zc);
    const bi = W.bioIndex(ll[0], ll[1]);
    const dom = W.BIOME_KEYS[W.bio.dom[bi]];
    const rough = W.bio.rough[bi] || 3;
    const hx = W.height(xc + 6, zc),
      hz = W.height(xc, zc + 6);
    const gx = (hx - h) / 6,
      gz = (hz - h) / 6;
    const slope = Math.hypot(gx, gz);
    const dry = (W.bio.dens[bi] || 0.3) < 0.35 ? 1 : 0;
    const r = W.rng(cx * 15731 + cz * 789221 + 7);
    let n = (rough / 10) * 2.2 + Math.min(3, slope * 4) + dry * 0.8;
    n = n * Q.rocks * (0.4 + r() * 1.2);
    if (dom === 'sand' && slope < 0.2) n *= 0.2;
    const rc = new THREE.Color(ROCKC[dom] || 0x8a8478);
    const c0 = [rc.r, rc.g, rc.b];
    const put = (kind, x, z, s, sy, ry, sink) => {
      let y = W.height(x, z);
      const oo = { ...W.OUT };
      for (const [a, c] of [
        [0.55, 0],
        [-0.55, 0],
        [0, 0.55],
        [0, -0.55],
      ])
        y = Math.min(y, W.height(x + a * s, z + c * s));
      /* Caravan 0.6: a boulder sits at the lowest ground under it, so it never hangs off a slope */ if (
        oo.pd < 5 ||
        oo.rd < oo.rhw + 2 ||
        oo.sea > 0.1 ||
        oo.lake > 0.1 ||
        (oo.city && oo.cd < oo.city.R + 6) ||
        (oo.vil && oo.vd < oo.vil.r + 2) ||
        oo.flat
      )
        return;
      const v = 0.85 + r() * 0.3;
      out[kind].push(x, y - s * sink, z, ry, s, sy, c0[0] * v, c0[1] * v, c0[2] * v);
      if (s > 1.1) out.col.push({ x, z, r: s * 0.75 });
    };
    const cnt = Math.floor(n) + (r() < n % 1 ? 1 : 0);
    for (let k = 0; k < cnt; k++) {
      const x = x0 + r() * RC,
        z = z0 + r() * RC;
      const big = r();
      const kk = ['b0', 'b1', 'b2'][Math.floor(r() * 3)];
      if (big < 0.72) put(kk, x, z, 0.3 + r() * 0.8, 0.8 + r() * 0.4, r() * 6.28, 0.25);
      else if (big < 0.94) put(kk, x, z, 1.2 + r() * 1.6, 0.7 + r() * 0.5, r() * 6.28, 0.35);
      else {
        const m = 2 + Math.floor(r() * 4);
        for (let q = 0; q < m; q++)
          put(['b0', 'b1', 'b2'][q % 3], x + (r() - 0.5) * 7, z + (r() - 0.5) * 7, 1.6 + r() * 2.8, 0.8 + r() * 0.7, r() * 6.28, 0.4);
      }
    }
    if (slope > 0.45 && rough > 4 && r() < Math.min(1, slope) * Q.rocks) {
      const m = 1 + Math.floor(slope * 2.5);
      const ry = Math.atan2(gx, gz);
      for (let q = 0; q < m; q++)
        put('slab', xc + (r() - 0.5) * 20, zc + (r() - 0.5) * 20, 2.5 + r() * 3.5, 1.1 + r() * 0.9, ry + (r() - 0.5) * 0.5, 0.3);
    }
    return out;
  }
  function removeCol(c) {
    const x0 = c.x - c.r,
      x1 = c.x + c.r,
      z0 = c.z - c.r,
      z1 = c.z + c.r;
    for (let ix = Math.floor(x0 / 32); ix <= Math.floor(x1 / 32); ix++)
      for (let iz = Math.floor(z0 / 32); iz <= Math.floor(z1 / 32); iz++) {
        const a = colHash.get(ckey(ix, iz));
        if (a) {
          const i = a.indexOf(c);
          if (i >= 0) a.splice(i, 1);
        }
      }
  }
  function rebuildRocks(px, pz) {
    rockAt = [px, pz];
    for (const k of RKINDS) {
      const cap = RCAP[k];
      const ms = [rmesh[k], rmeshN[k]],
        n = [0, 0];
      for (const c of rcells.values()) {
        const L = c[k];
        for (let i = 0; i < L.length; i += 9) {
          const s = L[i + 4],
            d = Math.hypot(L[i] - px, L[i + 2] - pz);
          const big = s >= 1.1 || k === 'slab';
          if (!big && d > ROCK_SMALL) continue;
          const j = big && d < ROCK_SH ? 0 : 1;
          if (n[j] >= cap) continue;
          const m = ms[j];
          const e = m.instanceMatrix.array,
            ca = m.instanceColor.array;
          const ry = L[i + 3],
            sy = L[i + 5] * s,
            co = Math.cos(ry) * s,
            si = Math.sin(ry) * s,
            q = n[j],
            o = q * 16;
          e[o] = co;
          e[o + 1] = 0;
          e[o + 2] = -si;
          e[o + 3] = 0;
          e[o + 4] = 0;
          e[o + 5] = sy;
          e[o + 6] = 0;
          e[o + 7] = 0;
          e[o + 8] = si;
          e[o + 9] = 0;
          e[o + 10] = co;
          e[o + 11] = 0;
          e[o + 12] = L[i];
          e[o + 13] = L[i + 1];
          e[o + 14] = L[i + 2];
          e[o + 15] = 1;
          ca[q * 3] = L[i + 6];
          ca[q * 3 + 1] = L[i + 7];
          ca[q * 3 + 2] = L[i + 8];
          n[j]++;
        }
      }
      for (let j = 0; j < 2; j++) {
        const m = ms[j];
        m.count = n[j];
        m.visible = n[j] > 0;
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor.needsUpdate = true;
      }
    }
  }
  let rT = 0;
  function updateRocks(px, pz, dt) {
    const R = 140 + 170 * Q.rocks;
    const pcx = Math.floor(px / RC),
      pcz = Math.floor(pz / RC),
      n = Math.ceil(R / RC);
    const t0 = performance.now();
    const want = [];
    for (let a = -n; a <= n; a++)
      for (let b = -n; b <= n; b++) {
        const cx = pcx + a,
          cz = pcz + b;
        const d = Math.hypot((cx + 0.5) * RC - px, (cz + 0.5) * RC - pz);
        if (d < R && !rcells.has(cx + ',' + cz)) want.push([d, cx, cz]);
      }
    want.sort((p, q) => p[0] - q[0]);
    for (const [d, cx, cz] of want) {
      if (performance.now() - t0 > 2 && !GFX._nolimit) break;
      const c = genRockCell(cx, cz);
      for (const cc of c.col) addCollider(cc);
      rcells.set(cx + ',' + cz, c);
      rDirty = true;
    }
    for (const [k, c] of rcells) {
      const [cx, cz] = k.split(',').map(Number);
      if (Math.hypot((cx + 0.5) * RC - px, (cz + 0.5) * RC - pz) > R + 60) {
        for (const cc of c.col) removeCol(cc);
        rcells.delete(k);
        rDirty = true;
      }
    }
    if (rockAt && Math.hypot(px - rockAt[0], pz - rockAt[1]) > 24) rDirty = true; // the shadow set follows the player
    rT -= dt;
    if (rDirty && rT < 0) {
      rT = 0.3;
      rDirty = false;
      rebuildRocks(px, pz);
    }
  }
  GFX.groundUpdate = dt => {
    updateGrass(player.x, player.z, dt);
    updateRocks(player.x, player.z, dt);
  };
  const _sq = GFX.setQuality;
  GFX.setQuality = () => {
    if (_sq) _sq();
    gcells.clear();
    for (const c of rcells.values()) for (const cc of c.col) removeCol(cc);
    rcells.clear();
    gDirty = rDirty = true;
  };
  GFX.warm = () => {
    GFX._nolimit = true;
    updateGrass(player.x, player.z, 1);
    updateRocks(player.x, player.z, 1);
    gT = rT = 0;
    gDirty = rDirty = true;
    updateGrass(player.x, player.z, 1);
    updateRocks(player.x, player.z, 1);
    if (GFX._warmLife) GFX._warmLife();
    GFX._nolimit = false;
  };
  GFX._dbg = () => {
    const o = { gcells: gcells.size, rcells: rcells.size };
    for (const k of GKINDS) o[k] = gmesh[k].count;
    for (const k of RKINDS) o[k] = rmesh[k].count + rmeshN[k].count;
    o.pools = Object.keys(pools)
      .map(k => k + ':' + pools[k].n)
      .join(' ');
    o.agents = agents.length;
    o.boats = boats.length;
    o.flocks = flocks.length;
    return o;
  };

  Object.assign(window.__game, {
    renderer,
    setQuality,
    get quality() {
      return qName;
    },
    deckView: on => {
      if (on === undefined) return VIEWO.deck;
      VIEWO.deck = !!on;
      try {
        localStorage.setItem('silkroad_deckview', on ? '1' : '0');
      } catch (e) {}
      applyView();
      return VIEWO.deck;
    },
    // 0.1.3: pr and px are the internal render size (what the scene is drawn at); out is the canvas, scale the render scale
    viewSize: () => {
      const r = RENDER.get();
      return { w: vW(), h: vH(), pr: r.pr, px: r.px, out: r.out, outPR: r.outPR, scale: r.scale, mode: r.mode, cap: r.cap, deck: VIEWO.deck };
    },
    get render() {
      return RENDER;
    },
  });
  // ---------- loop ----------
  let detT = 0;
  let last = performance.now(),
    palT = 0,
    frames = 0,
    fpsT = 0;
  let profT = 0;
  const lap = name => {
    const t = performance.now();
    PROF.add(name, t - profT);
    profT = t;
  };
  function loop() {
    requestAnimationFrame(loop);
    {
      // Lodestone 0.1.3: the frame cap skips display refreshes until the next frame is due (2.5 ms early is close enough: refreshes come in whole steps)
      const t0 = performance.now();
      if (RS.cap) {
        const iv = 1000 / RS.cap;
        if (t0 - capAt < iv - 2.5) return;
        capAt = t0 - capAt > iv * 2 ? t0 : capAt + iv;
      }
      if (DYN.prevAt) dynStep(t0 - DYN.prevAt);
      DYN.prevAt = t0;
      DYN.fpsN++;
      if (t0 - DYN.fpsT >= 1000) {
        DYN.fps = (DYN.fpsN * 1000) / (t0 - DYN.fpsT);
        DYN.fpsN = 0;
        DYN.fpsT = t0;
      }
    }
    if (window.__combatOn) {
      if (SK) SK.SH_U.uSkSh.value.z = 0;
      last = performance.now();
      window.COMBAT.frame(last);
      return;
    }
    const now = performance.now();
    profT = now;
    let dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (HK.drive) {
      HK.drive(dt, now);
      setCam(dt);
    } // P1: the benchmark flies the camera
    else if (started && !mapOpen && !window.__freeze) updatePlayer(dt);
    else setCam(0);
    lap('player');
    if (started) {
      updateHUD(dt);
      drawMinimap(dt);
    }
    lap('hud');
    if (started && HK.frame) HK.frame(dt, now);
    lap('journey');
    updateChunks(player.x, player.z, 7, 0);
    R7.update(player.x, player.z, dt);
    lap('chunks');
    updateSites(player.x, player.z);
    lap('sites');
    detT -= dt;
    if (detT < 0) {
      detT = 0.3;
      for (const st of sites)
        if (st.group) {
          const d = Math.hypot(st.x - player.x, st.z - player.z);
          for (const ch of st.group.children) if (ch.userData.detail) ch.visible = d < ch.userData.detail + (st.city ? st.city.R : 0);
        }
    }
    palT -= dt;
    if (palT < 0) {
      palT = 0.2;
      updatePalette(player.x, player.z, 0.2);
    }
    updateClouds(player.x, player.z, dt);
    GFX.update(dt, now);
    lap('effects');
    waterUniforms.time.value = now / 1000;
    {
      const m = HK.seasonMonth ? HK.seasonMonth() : 6.3;
      const sw = seasonWeights(m);
      for (const [k, v] of [
        ['uWinter', sw.w],
        ['uSummer', sw.s],
        ['uAutumn', sw.a],
        ['uSpring', sw.sp],
      ]) {
        const u = SEASON_U[k];
        u.value = Math.abs(v - u.value) > 0.25 ? v : u.value + (v - u.value) * 0.1;
      }
      SEASON_U.uK.value = W.K;
    }
    sea.position.set(Math.round(player.x / 20) * 20, 0, Math.round(player.z / 20) * 20);
    sky.position.copy(camera.position);
    placeSunBox();
    lap('misc');
    GFX.render();
    lap('render');
    if (HK.postRender) HK.postRender();
    if (mapOpen) {
      frames++;
      fpsT += dt;
      if (fpsT > 0.25) {
        fpsT = 0;
        drawMap();
      }
    }
  }
})();
