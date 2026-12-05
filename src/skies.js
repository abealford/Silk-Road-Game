// ============================================================
//  SKIES (graphics test branch gfx-skies): volumetric clouds, a moving weather map, weather types,
//  cloud shadows that match the clouds, rain curtains and sandstorm walls, lightning, rainbows.
//
//  - Noise textures are built once here (a tiling 3D Perlin-Worley for cloud shapes, a 2D set for
//    coverage, cirrus streaks and curtains).
//  - The weather is a field over the world: regional and seasonal odds, sampled by a smooth noise that
//    drifts with the wind, so weather comes in as fronts you can see coming. A 32x32 "weather map"
//    (16 km around the player) carries coverage / thickness / rain / dust to the shaders.
//  - Clouds are ray-marched at low resolution into their own target (game.js calls renderClouds),
//    then composited in the final pass together with the low layer (dust walls, rain curtains),
//    the weather particles (rendered to their own target, depth-tested against the scene) and the rainbow.
//  - Cloud shadows: three's light chunk is patched so every lit material darkens under the same clouds.
//  Loaded before game.js. game.js calls SKIES.create(ctx) and drives it.
// ============================================================
(() => {
  const C = THREE.ShaderChunk,
    L = THREE.ShaderLib;

  // ---------------- weather types ----------------
  // map: [coverage, thickness, rain, dust] written into the weather map; the rest drives particles, fog and light in game.js
  const TYPES = {
    clear: { label: 'Clear', n: 0, fogMul: 1.08, sun: 1, over: 0, map: [0.03, 0.3, 0, 0], wind: 0.8 },
    fair: { label: 'Fair', n: 0, fogMul: 1, sun: 1, over: 0, map: [0.42, 0.5, 0, 0], wind: 1 },
    overcast: { label: 'Overcast', n: 0, fogMul: 0.78, fog: 0xb2b8c0, sun: 0.4, over: 0.62, sky: 0x9ba3ae, map: [0.97, 0.3, 0.05, 0], wind: 1.3 },
    drizzle: {
      label: 'Drizzle',
      n: 0.45,
      col: [0.66, 0.7, 0.78],
      a: 0.3,
      size: 0.6,
      vel: [0.8, -14, 0.5],
      box: 40,
      streak: 1,
      wob: 0,
      fogMul: 0.6,
      fog: 0x98a1ab,
      sun: 0.32,
      over: 0.74,
      sky: 0x8c95a1,
      map: [1, 0.3, 0.32, 0],
      wind: 1.3,
      wet: 0.55,
      precip: 1,
    },
    rain: {
      label: 'Rain',
      n: 1,
      col: [0.62, 0.68, 0.78],
      a: 0.5,
      size: 0.9,
      vel: [1.6, -24, 0.9],
      box: 48,
      streak: 1,
      wob: 0,
      fogMul: 0.48,
      fog: 0x8a95a2,
      sun: 0.26,
      over: 0.82,
      sky: 0x7d8796,
      map: [1, 0.55, 0.66, 0],
      wind: 1.9,
      wet: 1,
      precip: 1,
    },
    storm: {
      label: 'Thunderstorm',
      n: 1.35,
      col: [0.62, 0.66, 0.74],
      a: 0.6,
      size: 1,
      vel: [4, -28, 2],
      box: 46,
      streak: 1,
      wob: 0,
      fogMul: 0.42,
      fog: 0x6c7581,
      sun: 0.22,
      over: 0.88,
      sky: 0x5c6571,
      map: [0.8, 1, 1, 0],
      wind: 3,
      wet: 1,
      precip: 1,
      lightning: 1,
    },
    monsoon: {
      label: 'Monsoon',
      n: 1.6,
      col: [0.66, 0.72, 0.76],
      a: 0.62,
      size: 1.05,
      vel: [1, -30, 0.6],
      box: 44,
      streak: 1,
      wob: 0,
      fogMul: 0.36,
      fog: 0x8e9898,
      sun: 0.3,
      over: 0.8,
      sky: 0x889494,
      map: [0.93, 0.85, 0.92, 0],
      wind: 2.1,
      wet: 1,
      precip: 1,
      lightning: 0.35,
    },
    snow: {
      label: 'Snow',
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
      over: 0.7,
      sky: 0xc8ced8,
      map: [0.98, 0.35, 0.5, 0],
      wind: 1,
      snow: 1,
      precip: 1,
    },
    blizzard: {
      label: 'Blizzard',
      n: 2.2,
      col: [1, 1, 1],
      a: 1,
      size: 0.085,
      vel: [9, -3.5, 4],
      box: 36,
      streak: 0,
      wob: 1.6,
      fogMul: 0.13,
      fog: 0xdfe5ec,
      sun: 0.36,
      over: 0.9,
      sky: 0xcfd5de,
      map: [1, 0.5, 0.85, 0],
      wind: 3.4,
      snow: 1.7,
      precip: 1,
    },
    sand: {
      label: 'Sandstorm',
      n: 2.2,
      col: [0.72, 0.52, 0.32],
      a: 0.55,
      size: 0.07,
      vel: [15, -0.5, 5],
      box: 50,
      streak: 0,
      wob: 1.5,
      fogMul: 0.065,
      fog: 0xc8945a,
      sun: 0.45,
      over: 0.65,
      sky: 0xd0a070,
      map: [0.12, 0.3, 0, 1],
      wind: 3.6,
    },
    dust: {
      label: 'Dust haze',
      n: 0.45,
      col: [0.86, 0.76, 0.58],
      a: 0.35,
      size: 0.06,
      vel: [6, 0.3, 2],
      box: 56,
      streak: 0,
      wob: 1.2,
      fogMul: 0.66,
      fog: 0xd8c39a,
      sun: 0.82,
      over: 0.25,
      sky: 0xd9c9a6,
      map: [0.25, 0.4, 0, 0.35],
      wind: 1.6,
    },
    fog: { label: 'Fog', n: 0, fogMul: 0.6, fog: 0xdfe3e2, sun: 0.8, over: 0.2, sky: 0xd5dadc, mist: 1, map: [0.45, 0.4, 0, 0], wind: 0.3 },
    mtncloud: {
      label: 'Mountain cloud',
      n: 0,
      fogMul: 0.2,
      fog: 0xd6dbe1,
      sun: 0.5,
      over: 0.5,
      sky: 0xc6ccd4,
      map: [0.88, 0.42, 0.08, 0],
      wind: 1.6,
      mtn: 1,
    },
  };
  const ORDER = ['clear', 'fair', 'overcast', 'drizzle', 'rain', 'storm', 'monsoon', 'snow', 'blizzard', 'sand', 'dust', 'fog', 'mtncloud'];
  // the ladder the field walks up as the noise rises: dry → wet. Neighbours on the ladder blend into each other at fronts.
  const LADDER = ['sand', 'dust', 'clear', 'fair', 'overcast', 'drizzle', 'snow', 'blizzard', 'rain', 'storm', 'monsoon'];
  const PRECIP = new Set(['drizzle', 'rain', 'storm', 'monsoon', 'snow', 'blizzard']);

  // ---------------- noise textures ----------------
  function hashI(a, b, c, s) {
    let h = (a * 374761393 + b * 668265263 + c * 1440670441 + s * 1274126177) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  const sm = t => t * t * (3 - 2 * t);
  function vnoise3P(x, y, z, P, s) {
    // periodic value noise, period P (integer lattice)
    const ix = Math.floor(x),
      iy = Math.floor(y),
      iz = Math.floor(z),
      fx = sm(x - ix),
      fy = sm(y - iy),
      fz = sm(z - iz);
    const w = v => ((v % P) + P) % P;
    const x0 = w(ix),
      x1 = w(ix + 1),
      y0 = w(iy),
      y1 = w(iy + 1),
      z0 = w(iz),
      z1 = w(iz + 1);
    const l = (a, b, t) => a + (b - a) * t;
    return l(
      l(l(hashI(x0, y0, z0, s), hashI(x1, y0, z0, s), fx), l(hashI(x0, y1, z0, s), hashI(x1, y1, z0, s), fx), fy),
      l(l(hashI(x0, y0, z1, s), hashI(x1, y0, z1, s), fx), l(hashI(x0, y1, z1, s), hashI(x1, y1, z1, s), fx), fy),
      fz
    );
  }
  function worleyGrid(Cn, s) {
    const p = new Float32Array(Cn * Cn * Cn * 3);
    for (let k = 0, i = 0; k < Cn; k++)
      for (let j = 0; j < Cn; j++)
        for (let q = 0; q < Cn; q++, i += 3) {
          p[i] = q + hashI(q, j, k, s);
          p[i + 1] = j + hashI(q, j, k, s + 1);
          p[i + 2] = k + hashI(q, j, k, s + 2);
        }
    return p;
  }
  function worley(x, y, z, Cn, G) {
    // x,y,z in [0, Cn); 1 at a feature point, 0 far away
    const ix = Math.floor(x),
      iy = Math.floor(y),
      iz = Math.floor(z);
    let m = 9;
    for (let dk = -1; dk <= 1; dk++)
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const cx = ix + di,
            cy = iy + dj,
            cz = iz + dk;
          const wx = ((cx % Cn) + Cn) % Cn,
            wy = ((cy % Cn) + Cn) % Cn,
            wz = ((cz % Cn) + Cn) % Cn;
          const g = ((wz * Cn + wy) * Cn + wx) * 3;
          const px = G[g] + (cx - wx),
            py = G[g + 1] + (cy - wy),
            pz = G[g + 2] + (cz - wz);
          const d = (px - x) * (px - x) + (py - y) * (py - y) + (pz - z) * (pz - z);
          if (d < m) m = d;
        }
    return Math.max(0, 1 - Math.sqrt(m));
  }
  function buildNoise3D(N) {
    const t0 = performance.now();
    const data = new Uint8Array(N * N * N * 2);
    const G4 = worleyGrid(4, 11),
      G8 = worleyGrid(8, 12),
      G16 = worleyGrid(16, 13),
      G32 = worleyGrid(32, 14);
    const R = new Float32Array(N * N * N);
    let mn = 9,
      mx = -9;
    for (let k = 0, i = 0; k < N; k++)
      for (let j = 0; j < N; j++)
        for (let q = 0; q < N; q++, i++) {
          const u = q / N,
            v = j / N,
            w = k / N;
          const per =
            vnoise3P(u * 4, v * 4, w * 4, 4, 1) * 0.55 + vnoise3P(u * 8, v * 8, w * 8, 8, 2) * 0.3 + vnoise3P(u * 16, v * 16, w * 16, 16, 3) * 0.15;
          const w1 = worley(u * 4, v * 4, w * 4, 4, G4),
            w2 = worley(u * 8, v * 8, w * 8, 8, G8),
            w3 = worley(u * 16, v * 16, w * 16, 16, G16);
          const wf = w1 * 0.625 + w2 * 0.25 + w3 * 0.125;
          const pw = (per - (wf - 1)) / (1 - (wf - 1)); // remap(perlin, worley - 1, 1, 0, 1)
          R[i] = pw;
          if (pw < mn) mn = pw;
          if (pw > mx) mx = pw;
          const d1 = worley(u * 8, v * 8, w * 8, 8, G8),
            d2 = worley(u * 16, v * 16, w * 16, 16, G16),
            d3 = worley(u * 32, v * 32, w * 32, 32, G32);
          data[i * 2 + 1] = Math.round(Math.min(1, d1 * 0.625 + d2 * 0.25 + d3 * 0.125) * 255);
        }
    for (let i = 0; i < R.length; i++) data[i * 2] = Math.round(((R[i] - mn) / (mx - mn)) * 255);
    const tex = new THREE.Data3DTexture(data, N, N, N);
    tex.format = THREE.RGFormat;
    tex.type = THREE.UnsignedByteType;
    tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    SK_STATS.noise3ms = Math.round(performance.now() - t0);
    return tex;
  }
  function vnoise2P(x, y, Px, Py, s) {
    const ix = Math.floor(x),
      iy = Math.floor(y),
      fx = sm(x - ix),
      fy = sm(y - iy);
    const x0 = ((ix % Px) + Px) % Px,
      x1 = (((ix + 1) % Px) + Px) % Px,
      y0 = ((iy % Py) + Py) % Py,
      y1 = (((iy + 1) % Py) + Py) % Py;
    const a = hashI(x0, y0, 0, s),
      b = hashI(x1, y0, 0, s),
      c = hashI(x0, y1, 0, s),
      d = hashI(x1, y1, 0, s);
    return a + (b - a) * fx + (c + (d - c) * fx - (a + (b - a) * fx)) * fy;
  }
  function equalize(arr) {
    // rank transform to a flat 0..1 histogram
    const idx = new Uint32Array(arr.length);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
    idx.sort((a, b) => arr[a] - arr[b]);
    const out = new Float32Array(arr.length);
    for (let r = 0; r < idx.length; r++) out[idx[r]] = r / (idx.length - 1);
    return out;
  }
  function buildNoise2D(N) {
    const cov = new Float32Array(N * N),
      cir = new Float32Array(N * N),
      cur = new Float32Array(N * N),
      dst = new Float32Array(N * N);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const u = i / N,
          v = j / N,
          k = j * N + i;
        let f = 0,
          a = 0.5,
          s = 0;
        for (const fq of [4, 8, 16, 32, 64]) {
          f += vnoise2P(u * fq, v * fq, fq, fq, 20 + fq) * a;
          s += a;
          a *= 0.5;
        }
        cov[k] = f / s;
        let c = 0;
        a = 0.5;
        s = 0;
        for (const [fx, fy] of [
          [2, 16],
          [4, 32],
          [8, 64],
          [16, 128],
        ]) {
          c += vnoise2P(u * fx, v * fy, fx, fy, 40 + fx) * a;
          s += a;
          a *= 0.55;
        }
        c = c / s;
        const wv = vnoise2P(u * 3, v * 3, 3, 3, 77);
        cir[k] = c * (0.55 + 0.9 * wv);
        let r = 0;
        a = 0.5;
        s = 0;
        for (const fq of [8, 16, 32]) {
          r += vnoise2P(u * fq, v * fq, fq, fq, 60 + fq) * a;
          s += a;
          a *= 0.5;
        }
        cur[k] = r / s;
        let d = 0;
        a = 0.5;
        s = 0;
        for (const fq of [16, 32, 64]) {
          d += vnoise2P(u * fq, v * fq, fq, fq, 90 + fq) * a;
          s += a;
          a *= 0.5;
        }
        dst[k] = d / s;
      }
    const e1 = equalize(cov),
      e2 = equalize(cir),
      e3 = equalize(cur),
      e4 = equalize(dst);
    const data = new Uint8Array(N * N * 4);
    for (let k = 0; k < N * N; k++) {
      data[k * 4] = e1[k] * 255;
      data[k * 4 + 1] = e2[k] * 255;
      data[k * 4 + 2] = e3[k] * 255;
      data[k * 4 + 3] = e4[k] * 255;
    }
    const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  }
  const SK_STATS = {};
  const noise2 = buildNoise2D(256);
  // the weather map: 32x32 texels over 16 km around the player
  const WXN = 32,
    WXSIZE = 16000;
  const wxData = new Uint8Array(WXN * WXN * 4);
  const wxTex = new THREE.DataTexture(wxData, WXN, WXN, THREE.RGBAFormat, THREE.UnsignedByteType);
  wxTex.magFilter = wxTex.minFilter = THREE.LinearFilter;
  wxTex.wrapS = wxTex.wrapT = THREE.ClampToEdgeWrapping;
  wxTex.generateMipmaps = false;
  wxTex.needsUpdate = true;
  // three clones texture uniforms for every material; these two must stay one shared object so updates reach every shader
  noise2.clone = function () {
    return this;
  };
  wxTex.clone = function () {
    return this;
  };

  // ---------------- cloud shadows on every lit material ----------------
  // uSkSh: drift x, drift z, strength, cloud mid height ; uSkWxO: map origin x, z, 1/size, 0
  const SH_U = {
    uSkSh: { value: new THREE.Vector4(0, 0, 0, 500) },
    uSkWxO: { value: new THREE.Vector4(0, 0, 1 / WXSIZE, 0) },
    uSkSun: { value: new THREE.Vector3(0, 1, 0) },
    tSkN2: { value: noise2 },
    tSkWx: { value: wxTex },
  };
  for (const k of ['lambert', 'phong', 'standard', 'physical', 'toon']) if (L[k]) Object.assign(L[k].uniforms, SH_U);
  C.lights_pars_begin += `
uniform vec4 uSkSh; uniform vec4 uSkWxO; uniform vec3 uSkSun; uniform sampler2D tSkN2; uniform sampler2D tSkWx;
float skCloudShadow( vec3 viewPos ) {
  if ( uSkSh.z <= 0.0 ) return 1.0;
  vec3 wp = cameraPosition + transpose( mat3( viewMatrix ) ) * viewPos;
  float tt = max( uSkSh.w - wp.y, 0.0 ) / max( uSkSun.y, 0.2 );
  vec2 q = wp.xz + uSkSun.xz * tt;
  vec4 w = texture2D( tSkWx, ( q - uSkWxO.xy ) * uSkWxO.z + 0.5 );
  float cov = texture2D( tSkN2, q * 0.00011 + uSkSh.xy ).r;
  float c = clamp( ( cov - ( 1.0 - w.r ) ) / 0.28, 0.0, 1.0 );
  return 1.0 - smoothstep( 0.02, 0.55, c ) * uSkSh.z * ( 0.55 + 0.45 * w.g );
}
`;
  {
    const lf = 'getDirectionalLightInfo( directionalLight, directLight );';
    if (C.lights_fragment_begin.indexOf(lf) >= 0)
      C.lights_fragment_begin = C.lights_fragment_begin.replace(lf, lf + '\n\t\tdirectLight.color *= skCloudShadow( geometryPosition );');
    else console.warn('skies: light chunk not patched');
  }

  // ---------------- shaders ----------------
  const VQ = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const COMMON = `
    float skIgn(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    float skLin(float d, vec2 nf){ float z = d * 2.0 - 1.0; return 2.0 * nf.x * nf.y / (nf.y + nf.x - z * (nf.y - nf.x)); }`;
  const cloudMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDepth: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) },
      uNF: { value: new THREE.Vector2(0.1, 3400) },
      uInvProj: { value: new THREE.Matrix4() },
      uCamMat: { value: new THREE.Matrix4() },
      uCamPos: { value: new THREE.Vector3() },
      tN3: { value: null },
      tN2: { value: noise2 },
      tWx: { value: wxTex },
      uWxO: { value: SH_U.uSkWxO.value },
      uDrift: { value: new THREE.Vector2() },
      uDrift3: { value: new THREE.Vector3() },
      uBase: { value: 500 },
      uTopMax: { value: 700 },
      uSun: { value: new THREE.Vector3(0, 1, 0) },
      uSunC: { value: new THREE.Color(1, 1, 1) },
      uAmbTop: { value: new THREE.Color(0.5, 0.6, 0.7) },
      uAmbBot: { value: new THREE.Color(0.3, 0.32, 0.35) },
      uHaze: { value: new THREE.Color(0.8, 0.8, 0.8) },
      uFade: { value: new THREE.Vector2(3000, 13000) },
      uSteps: { value: 40 },
      uLSteps: { value: 3 },
      uExt: { value: 0.035 },
      uMaxT: { value: 15000 },
      tPrev: { value: null },
      uPrevVP: { value: new THREE.Matrix4() },
      uFrame: { value: 0 },
      uHist: { value: 0 },
      uFlash: { value: new THREE.Vector4(0, 0, 0, 0) },
      uCirrus: { value: 0.5 },
      uCirrusH: { value: 2200 },
      uCirC: { value: new THREE.Color(1, 1, 1) },
    },
    vertexShader: VQ,
    fragmentShader: `precision highp float; precision highp sampler3D;
      uniform sampler2D tDepth; uniform vec2 uRes; uniform vec2 uNF; uniform mat4 uInvProj; uniform mat4 uCamMat; uniform vec3 uCamPos;
      uniform sampler3D tN3; uniform sampler2D tN2; uniform sampler2D tWx; uniform vec4 uWxO; uniform vec2 uDrift; uniform vec3 uDrift3;
      uniform float uBase; uniform float uTopMax; uniform vec3 uSun; uniform vec3 uSunC; uniform vec3 uAmbTop; uniform vec3 uAmbBot; uniform vec3 uHaze;
      uniform vec2 uFade; uniform float uSteps; uniform float uLSteps; uniform float uExt; uniform float uMaxT; uniform vec4 uFlash;
      uniform float uCirrus; uniform float uCirrusH; uniform vec3 uCirC;
      uniform sampler2D tPrev; uniform mat4 uPrevVP; uniform float uFrame; uniform float uHist;
      varying vec2 vUv;
      ${COMMON}
      vec4 wxAt(vec2 xz){ return texture2D(tWx, (xz - uWxO.xy) * uWxO.z + 0.5); }
      float hgp(float c, float g){ float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5); }
      // cloud density at p (w = weather map texel); detail: erode the edges with the fine noise
      float dens(vec3 p, vec4 w, bool detail, out float hf) {
        float th = uTopMax * max(w.g, 0.14);
        hf = (p.y - uBase) / th;
        if (hf <= 0.0 || hf >= 1.0 || w.r < 0.01) return 0.0;
        float cov = texture2D(tN2, p.xz * 0.00011 + uDrift).r;
        float c = clamp((cov - (1.0 - w.r)) / 0.28, 0.0, 1.0);
        if (c <= 0.0) return 0.0;
        // height profile: flat base, rounded shoulders; thick (storm) cells keep more of their width high up
        float prof = smoothstep(0.0, 0.07, hf) * (1.0 - smoothstep(0.35 + 0.35 * w.g, 1.0, hf));
        float n = texture(tN3, p * 0.0007 + uDrift3).r;
        float cp = c * prof;
        // puffs: the lumpy noise survives where coverage x profile is high; edges break into separate heads
        float d = clamp((n - (1.0 - cp)) / max(cp, 0.08), 0.0, 1.0) * smoothstep(0.0, 0.3, cp);
        if (detail && d > 0.0) {
          float dn = texture(tN3, p * 0.0022 + uDrift3 * 3.0).g;
          d = clamp((d - dn * mix(0.42, 0.18, hf) * (1.0 - d * 0.6)) / 0.75, 0.0, 1.0);
        }
        return d * (0.8 + 0.7 * w.r);
      }
      void main(){
        vec2 px = 1.0 / uRes;
        float dz = max(max(texture2D(tDepth, vUv + px * vec2(-1.0, -1.0)).r, texture2D(tDepth, vUv + px * vec2(1.0, -1.0)).r),
                       max(texture2D(tDepth, vUv + px * vec2(-1.0, 1.0)).r, texture2D(tDepth, vUv + px * vec2(1.0, 1.0)).r));
        vec4 vp = uInvProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 vd = normalize(vp.xyz / vp.w);
        vec3 rd = normalize((uCamMat * vec4(vd, 0.0)).xyz); vec3 ro = uCamPos;
        float sceneT = dz >= 0.99999 ? 1e8 : skLin(dz, uNF) / max(-vd.z, 1e-4);
        float y0 = uBase, y1 = uBase + uTopMax; float tA, tB;
        if (abs(rd.y) < 1e-4) { tA = 0.0; tB = (ro.y > y0 && ro.y < y1) ? uMaxT : -1.0; }
        else { float ta = (y0 - ro.y) / rd.y, tb = (y1 - ro.y) / rd.y; tA = max(min(ta, tb), 0.0); tB = max(ta, tb); }
        tB = min(min(tB, uMaxT), sceneT);
        vec3 Lc = vec3(0.0); float T = 1.0;
        float cosA = dot(rd, uSun);
        float phase = mix(hgp(cosA, 0.65), hgp(cosA, -0.15), 0.5) * 0.9 + 0.25;
        if (tB > tA) {
          float span = tB - tA; float j = skIgn(gl_FragCoord.xy + vec2(uFrame * 7.31, uFrame * 3.17));
          for (int i = 0; i < 72; i++) {
            if (float(i) >= uSteps) break;
            float f = (float(i) + j) / uSteps; float t = tA + span * f * f;
            float dtv = span * (2.0 * f + 1.0 / uSteps) / uSteps; dtv = max(dtv, 8.0);
            vec3 p = ro + rd * t;
            vec4 w = wxAt(p.xz);
            float hf; float de = dens(p, w, t < 6000.0, hf);
            if (de > 0.003) {
              float od = 0.0, lhf;
              for (int k = 0; k < 4; k++) { if (float(k) >= uLSteps) break; float ls = 30.0 * pow(2.7, float(k)); vec3 q = p + uSun * ls; od += dens(q, wxAt(q.xz), false, lhf) * ls * 0.62; }
              float beer = max(exp(-od * uExt), exp(-od * uExt * 0.22) * 0.32);
              float powder = 1.0 - exp(-de * 7.0);
              // thick rain clouds: light from above dies off on the way down, so the bases go slate-dark
              float deep = exp(-(1.0 - hf) * w.g * w.b * 3.2);
              vec3 amb = mix(uAmbBot, uAmbTop, clamp(hf * 1.3, 0.0, 1.0)) * (1.0 - w.b * 0.35) * mix(1.0, deep, 0.7);
              vec3 lum = uSunC * beer * phase * mix(0.45, 1.0, powder) * deep + amb;
              lum *= 1.0 - w.b * 0.3;
              if (uFlash.w > 0.0) lum += vec3(0.85, 0.88, 1.0) * uFlash.w * 5.0 * exp(-length(p - uFlash.xyz) / 650.0);
              float fk = smoothstep(uFade.x, uFade.y, t);
              lum = mix(lum, uHaze, fk);
              float sT = exp(-de * uExt * (1.0 - fk * 0.5) * dtv);
              Lc += T * lum * (1.0 - sT); T *= sT;
              if (T < 0.012) break;
            }
          }
        }
        // a high veil of cirrus, always behind everything else
        if (rd.y > 0.0 && uCirrus > 0.0 && T > 0.02) {
          float tc = (uCirrusH - ro.y) / rd.y;
          if (tc > 0.0 && tc < sceneT) {
            vec2 wq = ro.xz + rd.xz * tc; vec2 q = wq * 0.00009 + uDrift * 0.4;
            q += (texture2D(tN2, q * 0.23 + 0.11).ba - 0.5) * 0.45; // bend the streaks so they read as wisps, not beams
            float brk = texture2D(tN2, wq * 0.000021 + 0.37).r;
            float c = smoothstep(0.66, 0.97, texture2D(tN2, q).g) * smoothstep(0.45, 0.85, brk) * uCirrus * 0.3 * (1.0 - smoothstep(9000.0, 32000.0, tc));
            Lc += T * mix(uCirC, uHaze, smoothstep(8000.0, 40000.0, tc) * 0.6) * c; T *= 1.0 - c;
          }
        }
        vec4 cur = vec4(Lc, 1.0 - T);
        // temporal smoothing: the clouds are far away, so last frame's pixel for this view direction is found from the view rotation alone
        if (uHist > 0.0) {
          vec4 pc = uPrevVP * vec4(rd, 0.0); vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
          if (pc.w > 0.0 && puv.x > 0.0 && puv.x < 1.0 && puv.y > 0.0 && puv.y < 1.0) {
            vec4 prev = texture2D(tPrev, puv);
            // clamp the history toward the new value so moving cloud edges don't smear
            cur = mix(cur, clamp(prev, cur - 0.25, cur + 0.25), uHist);
          }
        }
        gl_FragColor = cur;
      }`,
  });

  // composite: injected into game.js's final pass. col = scene, in linear HDR before exposure.
  const POST_DECL = `
    uniform sampler2D tSkCloud; uniform vec2 uSkCPx; uniform sampler2D tSkDepth; uniform sampler2D tSkPart; uniform sampler2D tSkWx2; uniform sampler2D tSkN22;
    uniform mat4 uSkInvProj; uniform mat4 uSkCam; uniform vec3 uSkPos; uniform vec2 uSkNF; uniform vec4 uSkWxO2; uniform vec2 uSkDrift;
    uniform vec4 uSkL; uniform vec3 uSkDustC; uniform vec3 uSkRainC; uniform vec4 uSkBow; uniform float uSkShim; uniform float uSkTime; uniform float uSkFogFar;
    ${COMMON}
    vec3 skRay(vec2 uv, out vec3 vd){ vec4 vp = uSkInvProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0); vd = normalize(vp.xyz / vp.w); return normalize((uSkCam * vec4(vd, 0.0)).xyz); }
    vec2 skShimmer(vec2 uv){
      if (uSkShim <= 0.0) return uv;
      float dz = texture2D(tSkDepth, uv).r; if (dz >= 0.99999) return uv;
      vec3 vd; vec3 rd = skRay(uv, vd); float D = skLin(dz, uSkNF) / max(-vd.z, 1e-4);
      float m = uSkShim * smoothstep(90.0, 500.0, D) * (1.0 - smoothstep(0.0, 0.09, abs(rd.y)));
      return uv + vec2(sin(uv.y * 520.0 + uSkTime * 7.0) * sin(uv.x * 80.0 - uSkTime * 2.1), sin(uv.x * 300.0 + uSkTime * 5.0)) * 0.0011 * m;
    }
    vec3 skComposite(vec3 col, vec2 uv){
      float dz = texture2D(tSkDepth, uv).r; vec3 vd; vec3 rd = skRay(uv, vd);
      float D = dz >= 0.99999 ? 1e8 : skLin(dz, uSkNF) / max(-vd.z, 1e-4);
      if (uSkL.z > 0.0) {
        vec4 c = (texture2D(tSkCloud, uv + uSkCPx * vec2(0.9, 0.35)) + texture2D(tSkCloud, uv + uSkCPx * vec2(-0.35, 0.9)) + texture2D(tSkCloud, uv + uSkCPx * vec2(-0.9, -0.35)) + texture2D(tSkCloud, uv + uSkCPx * vec2(0.35, -0.9))) * 0.2 + texture2D(tSkCloud, uv) * 0.2;
        float tEnt = uSkPos.y < uSkL.x ? (rd.y > 1e-4 ? (uSkL.x - uSkPos.y) / rd.y : 1e9) : 0.0;
        float m = smoothstep(tEnt * 0.96, tEnt * 1.02 + 1.0, D);
        col = col * (1.0 - c.a * m) + c.rgb * m;
      }
      if (uSkL.w > 0.0) {
        float tMax = mix(min(D, 9000.0), 9000.0, smoothstep(uSkFogFar * 0.75, uSkFogFar, D)); /* gfx-light fix: ground faded into the fog takes the same dust as the sky behind it (no hard band seen from high ground) */ vec3 Ll = vec3(0.0); float Tl = 1.0; float j = 0.5; // midpoints: the curtains are smooth, so no jitter (no grain)
        for (int i = 0; i < 14; i++) {
          float a0 = pow(float(i) / 14.0, 1.6), a1 = pow((float(i) + 1.0) / 14.0, 1.6), f = pow((float(i) + j) / 14.0, 1.6);
          float t = tMax * f, dtv = tMax * (a1 - a0);
          vec3 p = uSkPos + rd * t; vec4 w = texture2D(tSkWx2, (p.xz - uSkWxO2.xy) * uSkWxO2.z + 0.5);
          vec4 n = texture2D(tSkN22, p.xz * 0.00035 + uSkDrift * 2.5);
          float hd = p.y - uSkL.y;
          // a sandstorm is a wall up to ~1 km high with a billowing top; thin dust haze stays low
          float dtop = 60.0 + 950.0 * w.a * w.a * (0.55 + 0.7 * n.a);
          float dust = w.a * (1.0 - smoothstep(dtop * 0.55, dtop, hd)) * (0.5 + n.a) * 0.0026;
          float dsh = mix(0.5, 1.15, clamp(hd / max(dtop, 1.0), 0.0, 1.0));
          float rain = w.b * (1.0 - smoothstep(uSkL.x - 80.0, uSkL.x + 20.0, p.y)) * smoothstep(0.3, 0.75, n.b * 0.8 + w.b * 0.35) * 0.0009 * smoothstep(60.0, 400.0, t);
          float e = dust + rain; if (e < 1e-7) continue;
          vec3 sc = (uSkDustC * dsh * dust + uSkRainC * rain) / e;
          float sT = exp(-e * dtv); Ll += Tl * sc * (1.0 - sT); Tl *= sT;
        }
        col = col * Tl + Ll;
      }
      if (uSkBow.w > 0.0 && D > 250.0 && rd.y > -0.03) {
        float a = degrees(acos(clamp(dot(rd, uSkBow.xyz), -1.0, 1.0)));
        float b = (a - 40.2) / 2.2; float env = smoothstep(-0.25, 0.1, b) * (1.0 - smoothstep(0.9, 1.25, b));
        float b2 = (a - 50.5) / 3.2; float env2 = smoothstep(-0.25, 0.1, b2) * (1.0 - smoothstep(0.9, 1.25, b2)) * 0.35;
        vec3 h1 = clamp(abs(fract((1.0 - b) * 0.78 + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
        vec3 h2 = clamp(abs(fract(b2 * 0.78 + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
        col += (h1 * env + h2 * env2) * uSkBow.w * 0.16 * smoothstep(-0.03, 0.08, rd.y + 0.05);
      }
      vec4 pp = texture2D(tSkPart, uv); col = col * (1.0 - pp.a) + pp.rgb;
      return col;
    }`;

  // ---------------- the sky system ----------------
  function create(ctx) {
    const { W, renderer, scene, seasonWeights } = ctx;
    const noise3 = buildNoise3D(64);
    cloudMat.uniforms.tN3.value = noise3;
    const cScene = new THREE.Scene(),
      cCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    cScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), cloudMat));
    let cRT = null,
      pRT = null;
    const partScene = new THREE.Scene();
    const S = {
      on: true,
      time: 0,
      off: new THREE.Vector2(0, 0),
      wind: new THREE.Vector2(1, 0.12).normalize(),
      windSpeed: 9,
      mapT: 0,
      origin: new THREE.Vector2(),
      ground: null,
      base: 500,
      local: 'fair',
      localRaw: 'fair',
      localStable: 0,
      force: null,
      front: null,
      wet: 0,
      snow: 0,
      bowT: 0,
      lastPrecip: false,
      flash: 0,
      flashPos: new THREE.Vector3(),
      strikeT: 3,
      storms: [],
      thunder: [],
      stats: SK_STATS,
      cdf: null,
      mapCount: 0,
    };

    // the field: equalised noise so the odds mean what they say
    function fnoise(x, z, t) {
      // smooth 0..1 noise in world units
      const S1 = 4200,
        tau = 520;
      let f = 0,
        a = 0.6,
        s = 0,
        fq = 1;
      for (let o = 0; o < 3; o++) {
        f += vnoise3P((x / S1) * fq + 13.7 * o, (z / S1) * fq - 7.1 * o, (t / tau) * fq, 1 << 20, 300 + o) * a;
        s += a;
        a *= 0.45;
        fq *= 2.1;
      }
      return f / s;
    }
    {
      const N = 4000,
        v = new Float32Array(N);
      let r = 12345;
      const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < N; i++) v[i] = fnoise(rnd() * 1e6 - 5e5, rnd() * 1e6 - 5e5, rnd() * 1e5);
      v.sort();
      S.cdf = v;
    }
    const cdf = x => {
      const v = S.cdf;
      let lo = 0,
        hi = v.length - 1;
      if (x <= v[0]) return 0;
      if (x >= v[hi]) return 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (v[m] < x) lo = m;
        else hi = m;
      }
      return (lo + (x - v[lo]) / (v[hi] - v[lo] + 1e-9)) / (v.length - 1);
    };

    const DESERTS = ['sand', 'nafud', 'thar', 'gobi', 'flaming'],
      DUSTY = ['steppe', 'iran', 'mesopotamia', 'loess', 'hejaz', 'yemen', 'incense', 'oasis'],
      WET = ['thrace', 'anatolia', 'pontic', 'caucasus', 'hyrcanian', 'levant'],
      MONS = ['indoplain', 'tropical', 'deccan', 'dryzone', 'southchina', 'india', 'yunnan', 'indochina'],
      HIGH = ['tibet', 'alpine', 'caucasus'];
    function regionOdds(x, z, month, tod) {
      const ll = W.toLL(x, z),
        lon = ll[0],
        lat = ll[1];
      const dom = W.BIOME_KEYS[W.bio.dom[W.bioIndex(lon, lat)]];
      const sw = seasonWeights(month);
      const summerish = sw.s + sw.sp * 0.6;
      const o = { fair: 0.32, overcast: 0.05, drizzle: 0, rain: 0, storm: 0, monsoon: 0, snow: 0, blizzard: 0, sand: 0, dust: 0 };
      if (DESERTS.includes(dom)) {
        o.fair = 0.1;
        o.overcast = 0.01;
        o.sand = 0.08 + summerish * 0.12;
        o.dust = 0.1;
      } else if (dom === 'nile') {
        o.fair = 0.12;
        o.overcast = 0.02;
        o.dust = 0.08;
        o.sand = 0.03;
      } else if (DUSTY.includes(dom)) {
        o.fair = 0.26;
        o.dust = 0.07 + (sw.s + sw.a) * 0.14;
        o.storm = dom === 'steppe' || dom === 'loess' ? sw.s * 0.05 + sw.sp * 0.04 : sw.sp * 0.025;
        o.rain = (sw.sp + sw.w) * 0.04;
        o.overcast = 0.04 + sw.w * 0.08;
      }
      if (WET.includes(dom)) {
        const wt = sw.w + sw.sp + sw.a;
        o.fair = 0.3;
        o.overcast = 0.08 + wt * 0.12;
        o.drizzle = 0.04 + wt * 0.1;
        o.rain = 0.03 + (sw.w + sw.a) * 0.1;
        o.storm = sw.sp * 0.06 + sw.s * 0.04;
      }
      if (dom === 'northchina' || dom === 'loess') {
        o.overcast = 0.1;
        o.rain = 0.03 + sw.s * 0.2;
        o.storm = sw.s * 0.1;
        o.drizzle = sw.sp * 0.06;
      }
      if (HIGH.includes(dom)) {
        o.overcast = Math.max(o.overcast, 0.12);
        o.storm = Math.max(o.storm, sw.s * 0.07);
        o.rain = Math.max(o.rain, 0.03 + sw.s * 0.05);
      }
      if (MONS.includes(dom) || (lon > 73 && lat < 29 && lon < 123)) {
        if (month >= 5.2 && month <= 9.2) {
          o.monsoon = 0.32;
          o.rain = 0.12;
          o.storm = 0.08;
          o.overcast = 0.12;
          o.fair = 0.2;
          o.dust = 0;
          o.sand = 0;
        } else {
          o.fair = 0.4;
          o.overcast = 0.04;
          o.rain = dom === 'southchina' || dom === 'yunnan' ? 0.1 : 0.02;
        }
      }
      // thunderstorms build in the afternoon and fade at night
      const aft = Math.exp(-Math.pow((tod - 0.33) / 0.12, 2));
      const night = tod > 0.52 ? 1 : 0;
      o.storm *= (0.45 + 1.6 * aft) * (night ? 0.6 : 1);
      // cold: rain turns to snow; blizzards on high ground
      const h = W.height(x, z);
      const high = h > 260 || dom === 'tibet';
      // how cold a winter gets here: north, high, or the mountain biomes
      const ck = Math.max(0, Math.min(1, (lat - 36) / 9 + (h - 40) / 150 + (HIGH.includes(dom) ? 0.5 : 0)));
      const cold = (sw.w > 0.3 && ck > 0.05) || h > 400;
      if (cold) {
        const wf = Math.max(sw.w, h > 400 ? 0.6 : 0),
          k = h > 400 ? 1 : Math.min(1, ck * 1.5);
        o.snow += ((o.rain + o.drizzle) * 0.75 + wf * 0.08) * k;
        o.blizzard += (high ? wf * 0.1 : wf * 0.015) * k;
        o.rain *= 1 - 0.75 * k;
        o.drizzle *= 1 - 0.6 * k;
        o.storm *= 1 - 0.9 * k;
        o.monsoon *= 1 - k;
      } else if (dom === 'tibet' || h > 380) {
        o.snow += 0.06;
        o.blizzard += 0.02;
        o.rain *= 0.5;
      }
      let sum = 0;
      for (const k in o) sum += o[k];
      if (sum > 0.97) {
        const f = 0.97 / sum;
        for (const k in o) o[k] *= f;
        sum = 0.97;
      }
      o.clear = 1 - sum;
      o._dom = dom;
      o._h = h;
      return o;
    }
    // walk the ladder: type at noise u, with a blend toward the next rung near the band edges
    function pick(o, u) {
      let acc = 0;
      const L2 = LADDER.filter(k => o[k] > 0.001);
      for (let i = 0; i < L2.length; i++) {
        const k = L2[i],
          p = o[k];
        if (u <= acc + p || i === L2.length - 1) {
          const f = p > 0 ? (u - acc) / p : 0.5;
          return { k, f, prev: L2[i - 1], next: L2[i + 1], p };
        }
        acc += p;
      }
      return { k: 'clear', f: 0.5 };
    }
    function params(pk, out) {
      // blended map parameters
      const a = TYPES[pk.k].map;
      out[0] = a[0];
      out[1] = a[1];
      out[2] = a[2];
      out[3] = a[3];
      const edge = 0.12;
      if (pk.f < edge && pk.prev) {
        const b = TYPES[pk.prev].map,
          t = 0.5 * (1 - pk.f / edge);
        for (let i = 0; i < 4; i++) out[i] += (b[i] - out[i]) * t;
      }
      if (pk.f > 1 - edge && pk.next) {
        const b = TYPES[pk.next].map,
          t = 0.5 * (1 - (1 - pk.f) / edge);
        for (let i = 0; i < 4; i++) out[i] += (b[i] - out[i]) * t;
      }
      return out;
    }
    const tmp4 = [0, 0, 0, 0];
    function fieldAt(x, z, month, tod) {
      const o = regionOdds(x, z, month, tod);
      const u = cdf(fnoise(x - S.off.x, z - S.off.y, S.time));
      return { o, u, pk: pick(o, u) };
    }
    // forced weather (admin): 'here' = this type all around; 'front' = it arrives from upwind
    function forcedAt(x, z) {
      const F = S.force;
      if (!F) return null;
      if (F.mode === 'here') {
        const d = Math.hypot(x - F.x, z - F.z);
        return d < 12000 ? 1 : d < 15000 ? 1 - (d - 12000) / 3000 : 0;
      }
      const dd = (x - F.fx) * S.wind.x + (z - F.fz) * S.wind.y; // > 0: downwind of the front line (not yet reached)
      return dd < -1200 ? 1 : dd < 0 ? -dd / 1200 : 0;
    }

    function rebuildMap(px, pz, month, tod) {
      const step = WXSIZE / WXN;
      S.origin.set(Math.round(px / step) * step, Math.round(pz / step) * step);
      const ox = S.origin.x - WXSIZE / 2 + step / 2,
        oz = S.origin.y - WXSIZE / 2 + step / 2;
      S.storms.length = 0;
      for (let j = 0; j < WXN; j++)
        for (let i = 0; i < WXN; i++) {
          const x = ox + i * step,
            z = oz + j * step;
          const f = fieldAt(x, z, month, tod);
          params(f.pk, tmp4);
          const fk = forcedAt(x, z);
          if (fk > 0) {
            const b = TYPES[S.force.type].map;
            for (let q = 0; q < 4; q++) tmp4[q] += (b[q] - tmp4[q]) * fk;
          }
          const k = (j * WXN + i) * 4;
          for (let q = 0; q < 4; q++) wxData[k + q] = Math.max(0, Math.min(255, Math.round(tmp4[q] * 255)));
          if (tmp4[2] > 0.82 && tmp4[1] > 0.8) S.storms.push(x, z);
        }
      wxTex.needsUpdate = true;
      S.mapCount++;
      SH_U.uSkWxO.value.set(S.origin.x, S.origin.y, 1 / WXSIZE, 0);
    }
    // the weather where the player stands: field (or forced), plus local fog and mountain cloud
    function localType(px, pz, gy, month, tod, wet) {
      const f = fieldAt(px, pz, month, tod);
      let k = f.pk.k;
      // a blend zone takes the stronger neighbour past the middle
      if (f.pk.f > 0.94 && f.pk.next) k = f.pk.next;
      const fk = forcedAt(px, pz);
      if (fk > 0.5) k = S.force.type;
      if (S.force && S.force.mode === 'here') return k;
      const day = Math.floor(S.time / 300),
        cell = Math.floor(px / 3000) * 31 + Math.floor(pz / 3000);
      const hsh = hashI(day, cell, 7, 99);
      if (['clear', 'fair', 'overcast', 'drizzle'].includes(k) && (tod > 0.965 || tod < 0.12)) {
        const p = wet ? 0.72 : WET.includes(f.o._dom) || MONS.includes(f.o._dom) || f.o._dom === 'hyrcanian' ? 0.28 : 0.04;
        if (hsh < p) return 'fog';
      }
      if (gy > 190 && ['fair', 'overcast', 'drizzle', 'rain', 'snow'].includes(k) && hashI(day, cell, 9, 5) < 0.3 + Math.min(0.35, (gy - 190) / 600))
        return 'mtncloud';
      return k;
    }
    // ---- lightning ----
    // a ribbon facing the viewer, bright enough to bloom; it writes depth so clouds and curtains don't paint over it
    const boltMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(9, 9.5, 12),
      fog: false,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });
    const MAXSEG = 400;
    const boltGeo = new THREE.BufferGeometry();
    boltGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXSEG * 6 * 3), 3));
    const bolt = new THREE.Mesh(boltGeo, boltMat);
    bolt.frustumCulled = false;
    bolt.visible = false;
    bolt.renderOrder = 4;
    scene.add(bolt);
    let boltT = 0;
    const eye = new THREE.Vector3();
    function makeBolt(x, z, top, bot) {
      const segs = [];
      const seg = (ax, ay, az, bx, by, bz, depth, spread, w) => {
        if (segs.length >= MAXSEG) return;
        if (depth === 0) {
          segs.push([ax, ay, az, bx, by, bz, w]);
          return;
        }
        const mx = (ax + bx) / 2 + (Math.random() - 0.5) * spread,
          my = (ay + by) / 2 + (Math.random() - 0.5) * spread * 0.25,
          mz = (az + bz) / 2 + (Math.random() - 0.5) * spread;
        seg(ax, ay, az, mx, my, mz, depth - 1, spread * 0.55, w);
        seg(mx, my, mz, bx, by, bz, depth - 1, spread * 0.55, w);
        if (depth >= 3 && Math.random() < 0.35)
          seg(
            mx,
            my,
            mz,
            mx + (Math.random() - 0.5) * spread * 1.2,
            my - (ay - by) * 0.3,
            mz + (Math.random() - 0.5) * spread * 1.2,
            depth - 2,
            spread * 0.5,
            w * 0.5
          );
      };
      seg(x + (Math.random() - 0.5) * 60, top, z + (Math.random() - 0.5) * 60, x, bot, z, 7, (top - bot) * 0.35, 1);
      const P = boltGeo.attributes.position.array;
      let n = 0;
      const d = new THREE.Vector3(),
        tc = new THREE.Vector3(),
        sd = new THREE.Vector3();
      for (const [ax, ay, az, bx, by, bz, w0] of segs) {
        d.set(bx - ax, by - ay, bz - az).normalize();
        tc.set(eye.x - ax, eye.y - ay, eye.z - az);
        const dist = tc.length();
        sd.crossVectors(d, tc.normalize())
          .normalize()
          .multiplyScalar(Math.max(1.2, dist * 0.0026) * w0);
        const q = [
          ax - sd.x,
          ay - sd.y,
          az - sd.z,
          ax + sd.x,
          ay + sd.y,
          az + sd.z,
          bx + sd.x,
          by + sd.y,
          bz + sd.z,
          bx - sd.x,
          by - sd.y,
          bz - sd.z,
        ];
        for (const k of [0, 1, 2, 0, 2, 3]) {
          P[n++] = q[k * 3];
          P[n++] = q[k * 3 + 1];
          P[n++] = q[k * 3 + 2];
        }
      }
      boltGeo.setDrawRange(0, n / 3);
      boltGeo.attributes.position.needsUpdate = true;
    }
    function strike(px, pz, near) {
      if (!S.storms.length) return;
      const i = Math.floor((Math.random() * S.storms.length) / 2) * 2;
      const step = WXSIZE / WXN;
      let x = S.storms[i] + (Math.random() - 0.5) * step,
        z = S.storms[i + 1] + (Math.random() - 0.5) * step;
      if (near && Math.random() < 0.5) {
        const a = Math.random() * 6.283,
          r = 500 + Math.random() * 2500;
        x = px + Math.cos(a) * r;
        z = pz + Math.sin(a) * r;
      }
      const dist = Math.hypot(x - px, z - pz);
      const g = W.height(x, z);
      S.flashPos.set(x, S.base + 120, z);
      S.flash = 1;
      S.flashK = Math.max(0.25, 1 - dist / 9000);
      if (dist < 7000 && Math.random() < 0.8) {
        makeBolt(x, z, S.base + 40, g);
        bolt.visible = true;
        boltT = 0.22 + Math.random() * 0.15;
        boltMat.opacity = 1;
      }
      if (window.SOUND) SOUND.emit('weather.lightning', { dist: Math.round(dist) });
      S.thunder.push({ t: Math.min(14, dist / 340), dist: Math.round(dist) });
    }

    // ---- per frame ----
    // st: { px, pz, gy, camera, month, tod, dt, wetSpot, sunDir, sunUp }
    function update(st) {
      const dt = st.dt;
      S.time += dt;
      eye.set(st.px, st.gy + 1.7, st.pz);
      // wind: westerlies, the summer monsoon from the south-west, a little wander
      const ll = W.toLL(st.px, st.pz);
      const mons = ll[0] > 68 && ll[1] < 30 && st.month >= 5.2 && st.month <= 9.2;
      const ang = (mons ? -0.7 : 0.12) + Math.sin(S.time / 900) * 0.35;
      const tw = new THREE.Vector2(Math.cos(ang), Math.sin(ang));
      S.wind.lerp(tw, Math.min(1, dt * 0.01)).normalize();
      S.off.x += S.wind.x * S.windSpeed * dt;
      S.off.y += S.wind.y * S.windSpeed * dt;
      if (S.force && S.force.mode === 'front') {
        S.force.fx += S.wind.x * 22 * dt;
        S.force.fz += S.wind.y * 22 * dt;
        const past = (st.px - S.force.fx) * S.wind.x + (st.pz - S.force.fz) * S.wind.y;
        if (past < -9000) S.force = null;
      }
      // the regional ground under the clouds (smoothed)
      if (S.ground === null || (S.mapT -= dt) <= 0) {
        let g = 0,
          n = 0;
        for (let a = 0; a < 8; a++)
          for (const r of [0, 1500, 3200]) {
            if (r === 0 && a) continue;
            g += Math.max(0, W.height(st.px + Math.cos(a * 0.785) * r, st.pz + Math.sin(a * 0.785) * r));
            n++;
          }
        g /= n;
        S.groundTarget = g;
        const jump = S.lastP && Math.hypot(st.px - S.lastP[0], st.pz - S.lastP[1]) > 2000;
        S.lastP = [st.px, st.pz];
        if (S.ground === null || jump) {
          S.ground = g;
          S.snapBase = true;
        } // a teleport: no slow drift
        rebuildMap(st.px, st.pz, st.month, st.tod);
        S.mapT = 2;
        const lt = localType(st.px, st.pz, st.gy, st.month, st.tod, typeof st.wetSpot === 'function' ? st.wetSpot() : st.wetSpot);
        if (lt !== S.localRaw) {
          S.localRaw = lt;
          S.localStable = 0;
        }
      }
      S.ground += (S.groundTarget - S.ground) * Math.min(1, dt * 0.05);
      S.localStable += dt;
      if (S.localRaw !== S.local && (S.localStable > 3 || (S.force && S.force.mode === 'here'))) {
        const was = S.local;
        S.local = S.localRaw;
        if (window.SOUND) SOUND.emit('weather.change:' + S.local, { from: was });
        if (PRECIP.has(was) && !PRECIP.has(S.local) && !TYPES[was].snow) S.bowT = 150;
      }
      const T = TYPES[S.local];
      // cloud base: well above the land; mountain cloud sits on the slopes around you
      const baseT = T.mtn ? st.gy - 60 : S.ground + 360;
      if (S.snapBase || (S.force && S.force.mode === 'here' && S.localStable > 90)) {
        S.base = baseT;
        S.snapBase = false;
        S.localStable = 3.5;
      }
      S.base += (baseT - S.base) * Math.min(1, dt * (T.mtn ? 0.12 : 0.04));
      // wet ground and settling snow
      const wetT = T.wet || 0;
      S.wet += (wetT - S.wet) * Math.min(1, dt * (wetT > S.wet ? 1 / 45 : 1 / 200));
      const snT = T.snow ? Math.min(1, T.snow * 0.8) : 0;
      S.snow += (snT - S.snow) * Math.min(1, dt * (snT > S.snow ? 1 / 90 : 1 / 500));
      if (S.bowT > 0) S.bowT -= dt;
      // lightning
      if (S.storms.length && !(S.force && S.force.type !== 'storm' && S.force.mode === 'here')) {
        S.strikeT -= dt * (T.lightning ? 1.6 : 1);
        if (S.strikeT <= 0) {
          strike(st.px, st.pz, !!T.lightning);
          S.strikeT = 2 + Math.random() * (T.lightning ? 7 : 12);
        }
      }
      if (S.flash > 0) S.flash = Math.max(0, S.flash - dt * 2.6);
      if (boltT > 0 && !S.holdBolt) {
        boltT -= dt;
        boltMat.opacity = boltT > 0.1 ? (Math.random() < 0.25 ? 0.35 : 1) : boltT / 0.1;
        if (boltT <= 0) bolt.visible = false;
      }
      for (let i = S.thunder.length - 1; i >= 0; i--) {
        const th = S.thunder[i];
        th.t -= dt;
        if (th.t <= 0) {
          if (window.SOUND) SOUND.emit('weather.thunder', { dist: th.dist, loud: th.dist < 2500 ? 'close' : th.dist < 6000 ? 'near' : 'far' });
          S.thunder.splice(i, 1);
        }
      }
      // shader uniforms
      const u = cloudMat.uniforms;
      u.uDrift.value.set(-S.off.x * 0.00011, -S.off.y * 0.00011);
      u.uDrift3.value.set(-S.off.x * 0.00052, -S.time * 0.004, -S.off.y * 0.00052);
      u.uBase.value = S.base;
      u.uTopMax.value = 760;
      u.uFlash.value.set(S.flashPos.x, S.flashPos.y, S.flashPos.z, S.flash * (S.flashK || 1) * (Math.random() < 0.3 ? 0.4 : 1));
      SH_U.uSkSh.value.set(u.uDrift.value.x, u.uDrift.value.y, SH_U.uSkSh.value.z, S.base + 140);
      return T;
    }

    let cRT2 = null,
      frame = 0,
      histOK = false;
    const prevVP = new THREE.Matrix4(),
      rotV = new THREE.Matrix4();
    function resize(w, h, div) {
      const cw = Math.max(64, Math.floor(w / div)),
        ch = Math.max(48, Math.floor(h / div));
      if (!cRT || cRT.width !== cw || cRT.height !== ch) {
        if (cRT) {
          cRT.dispose();
          cRT2.dispose();
        }
        const mk = () =>
          new THREE.WebGLRenderTarget(cw, ch, {
            type: THREE.HalfFloatType,
            depthBuffer: false,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
          });
        cRT = mk();
        cRT2 = mk();
        histOK = false;
      }
    }
    const pCache = [];
    function resizeParts(w, h) {
      if (!pRT || pRT.width !== w || pRT.height !== h) {
        // Lodestone 0.1.4: keep the last two sizes (dynamic resolution steps back and forth between them)
        const i = pCache.findIndex(t => t.width === w && t.height === h);
        pRT = i >= 0 ? pCache.splice(i, 1)[0] : new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
        pCache.unshift(pRT);
        while (pCache.length > 2) pCache.pop().dispose();
      }
    }
    const clr = new THREE.Color(0, 0, 0);
    function renderClouds(camera, depthTex, fullW, fullH) {
      const u = cloudMat.uniforms;
      u.tDepth.value = depthTex;
      u.uRes.value.set(fullW, fullH);
      u.uNF.value.set(camera.near, camera.far);
      u.uInvProj.value.copy(camera.projectionMatrixInverse);
      u.uCamMat.value.copy(camera.matrixWorld);
      u.uCamPos.value.copy(camera.position);
      POST_U.uSkCPx.value.set(1 / cRT.width, 1 / cRT.height);
      // swap: draw into the other target, reading the last frame from this one
      const t = cRT;
      cRT = cRT2;
      cRT2 = t;
      frame = (frame + 1) % 1024;
      u.tPrev.value = cRT2.texture;
      u.uPrevVP.value.copy(prevVP);
      u.uFrame.value = frame;
      u.uHist.value = histOK && S.histOn !== false ? 0.82 : 0;
      renderer.setRenderTarget(cRT);
      renderer.setClearColor(clr, 0);
      renderer.clear(true, false, false);
      renderer.render(cScene, cCam);
      rotV.copy(camera.matrixWorldInverse).setPosition(0, 0, 0);
      prevVP.multiplyMatrices(camera.projectionMatrix, rotV);
      histOK = true;
      return cRT.texture;
    }
    function renderParticles(camera, w, h) {
      resizeParts(w, h);
      const ac = renderer.autoClear;
      renderer.setRenderTarget(pRT);
      renderer.setClearColor(clr, 0);
      renderer.clear(true, false, false);
      renderer.autoClear = false;
      renderer.render(partScene, camera);
      renderer.autoClear = ac;
      return pRT.texture;
    }
    // uniforms for the final pass
    const POST_U = {
      tSkCloud: { value: null },
      uSkCPx: { value: new THREE.Vector2(0.002, 0.003) },
      tSkDepth: { value: null },
      tSkPart: { value: null },
      tSkWx2: { value: wxTex },
      tSkN22: { value: noise2 },
      uSkInvProj: { value: u2m(cloudMat.uniforms.uInvProj) },
      uSkCam: { value: u2m(cloudMat.uniforms.uCamMat) },
      uSkPos: { value: cloudMat.uniforms.uCamPos.value },
      uSkNF: { value: cloudMat.uniforms.uNF.value },
      uSkWxO2: { value: SH_U.uSkWxO.value },
      uSkDrift: { value: cloudMat.uniforms.uDrift.value },
      uSkL: { value: new THREE.Vector4(500, 0, 1, 1) },
      uSkDustC: { value: new THREE.Color(0.8, 0.6, 0.4) },
      uSkRainC: { value: new THREE.Color(0.5, 0.55, 0.6) },
      uSkBow: { value: new THREE.Vector4(0, 0, 0, 0) },
      uSkShim: { value: 0 },
      uSkTime: { value: 0 },
      uSkFogFar: { value: 1e7 },
    };
    function u2m(un) {
      return un.value;
    }
    return {
      S,
      TYPES,
      ORDER,
      cloudMat,
      SH_U,
      POST_U,
      POST_DECL,
      partScene,
      update,
      resize,
      renderClouds,
      renderParticles,
      regionOdds,
      fieldAt,
      localType: () => S.local,
      setForce(type, mode, px, pz) {
        if (!type || !TYPES[type]) {
          S.force = null;
          S.mapT = 0;
          return;
        }
        if (mode === 'front') {
          const d = 7000;
          S.force = { type, mode, fx: px - S.wind.x * d, fz: pz - S.wind.y * d };
        } else S.force = { type, mode: 'here', x: px, z: pz };
        S.mapT = 0;
        S.localStable = 99;
      },
      strikeNow(px, pz) {
        if (!S.storms.length) S.storms.push(px + 1500, pz + 1500);
        strike(px, pz, true);
      },
      get cloudRT() {
        return cRT;
      },
    };
  }

  window.SKIES = { create, TYPES, ORDER, POST_DECL, stats: SK_STATS };
})();
