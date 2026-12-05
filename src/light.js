// ============================================================
//  gfx-light: the small life of the air and the ground's breath
//  - motes: fireflies on warm nights by water and in green country; sunlit specks (midges, seeds, dust) by day
//  - footfall dust: the caravan's animals and your own feet kick up dust on dry ground
//  - valley fog: cold air pooling in low ground from evening to mid-morning (strength and height; game.js draws it in the haze)
//  Each part is a plain object with update(); game.js creates it and feeds it the world state every frame.
//  Sound events: ambience.fireflies:start/stop, ambience.insects:start/stop, ambience.valleyfog:start/stop
// ============================================================
(() => {
  const hash = n => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const smooth = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const emit = (ev, d) => {
    if (window.SOUND && SOUND.emit) SOUND.emit(ev, d || {});
  };

  function create(ctx) {
    const { scene, W } = ctx;
    const out = { force: null };

    // ---------------- motes ----------------
    const MAXM = 1000,
      RAD = 38;
    const mGeo = new THREE.BufferGeometry();
    const mP = new Float32Array(MAXM * 3),
      mK = new Float32Array(MAXM * 2); // kind (0 firefly, 1 sun mote), seed
    for (let i = 0; i < MAXM; i++) {
      mK[i * 2] = i % 2;
      mK[i * 2 + 1] = Math.random();
      mP[i * 3 + 1] = -9999;
    }
    mGeo.setAttribute('position', new THREE.BufferAttribute(mP, 3));
    mGeo.setAttribute('aK', new THREE.BufferAttribute(mK, 2));
    const motesMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: 600 },
        uFire: { value: 0 },
        uMote: { value: 0 },
        uSunC: { value: new THREE.Color(1, 0.9, 0.7) },
        uSunD: { value: new THREE.Vector3(0, 1, 0) },
        uWind: { value: new THREE.Vector2(0.3, 0.2) },
      },
      vertexShader: `attribute vec2 aK; uniform float uTime; uniform float uScale; uniform float uFire; uniform float uMote; uniform vec3 uSunD; uniform vec2 uWind; varying vec3 vC; varying float vA;
        uniform vec3 uSunC;
        void main(){ float s = aK.y; vec3 p = position; float t = uTime;
          vec3 c; float a; float sz;
          if (aK.x < 0.5) { // firefly: slow wandering loops, a soft blink every few seconds
            p += vec3(sin(t * 0.37 + s * 40.0) * 1.2 + sin(t * 0.9 + s * 17.0) * 0.3, sin(t * 0.5 + s * 23.0) * 0.5, cos(t * 0.31 + s * 31.0) * 1.2);
            float ph = fract(t * (0.18 + s * 0.12) + s * 7.0); float bl = smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.12, 0.35, ph));
            c = vec3(0.75, 1.0, 0.35) * 2.2; a = uFire * bl * step(s, uFire * 1.3 + 0.05); sz = 0.16;
          } else { // sun motes: drifting on the breeze, bright when the sun is behind them
            p += vec3(uWind.x * t * 0.6 + sin(t * 1.7 + s * 50.0) * 0.4, sin(t * 0.8 + s * 13.0) * 0.6, uWind.y * t * 0.6 + cos(t * 1.3 + s * 29.0) * 0.4);
            p.xz = mod(p.xz - cameraPosition.xz + ${RAD.toFixed(1)}, ${(2 * RAD).toFixed(1)}) + cameraPosition.xz - ${RAD.toFixed(1)};
            vec3 V = normalize(p - cameraPosition); float back = pow(max(dot(V, uSunD), 0.0), 5.0);
            c = uSunC * (0.25 + 2.6 * back); a = uMote * step(s, uMote * 1.2 + 0.05) * (0.35 + 0.65 * back); sz = 0.05;
          }
          vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; float d = -mv.z;
          a *= 1.0 - smoothstep(${(RAD * 0.6).toFixed(1)}, ${RAD.toFixed(1)}, length(p.xz - cameraPosition.xz));
          gl_PointSize = clamp(sz * uScale / max(d, 0.5), 1.5, 14.0); vC = c; vA = a;
          if (a < 0.003) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; } }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; float m = exp(-r * r * 4.0) * (1.0 - smoothstep(0.8, 1.0, r)); if (m * vA < 0.004) discard; gl_FragColor = vec4(vC * m * vA, 1.0); }`,
    });
    const motes = new THREE.Points(mGeo, motesMat);
    motes.frustumCulled = false;
    motes.renderOrder = 5;
    scene.add(motes);
    let mInit = false;
    function placeMote(i, px, pz, far) {
      const a = Math.random() * 6.283,
        r = far ? RAD * (0.75 + Math.random() * 0.25) : RAD * Math.sqrt(Math.random());
      const x = px + Math.cos(a) * r,
        z = pz + Math.sin(a) * r;
      const g = W.walkHeight ? W.walkHeight(x, z) : W.height(x, z);
      mP[i * 3] = x;
      mP[i * 3 + 2] = z;
      mP[i * 3 + 1] = g + (mK[i * 2] < 0.5 ? 0.4 + Math.random() * 2.2 : 0.5 + Math.random() * 5);
    }

    // ---------------- footfall dust ----------------
    const MAXD = 500;
    const dGeo = new THREE.BufferGeometry();
    const dP = new Float32Array(MAXD * 3).fill(-9999),
      dB = new Float32Array(MAXD).fill(-999),
      dS = new Float32Array(MAXD);
    for (let i = 0; i < MAXD; i++) dS[i] = Math.random();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dP, 3));
    dGeo.setAttribute('aB', new THREE.BufferAttribute(dB, 1));
    dGeo.setAttribute('aS', new THREE.BufferAttribute(dS, 1));
    const dustMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: 600 },
        uCol: { value: new THREE.Color(0.8, 0.7, 0.55) },
        uWind: { value: new THREE.Vector2(0.4, 0.2) },
        uA: { value: 0.2 },
      },
      vertexShader: `attribute float aB; attribute float aS; uniform float uTime; uniform float uScale; uniform vec2 uWind; uniform float uA; varying float vA; varying float vS;
        void main(){ float age = uTime - aB; float life = 2.2 + aS * 1.6; float t = age / life; vS = aS;
          if (t < 0.0 || t > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
          vec3 p = position + vec3(uWind.x * age + (aS - 0.5) * age * 0.8, 0.25 + sqrt(t) * 0.9, uWind.y * age + (fract(aS * 7.3) - 0.5) * age * 0.8);
          vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = min((0.4 + t * 1.9) * uScale / max(-mv.z, 0.5), 150.0); vA = uA * smoothstep(0.0, 0.1, t) * (1.0 - t) * (1.0 - smoothstep(60.0, 120.0, -mv.z)) * smoothstep(3.0, 7.0, -mv.z); /* no puffs in your face */ }`,
      fragmentShader:
        (ctx.GLSL_NOISE || '') +
        `uniform vec3 uCol; varying float vA; varying float vS;
        void main(){ vec2 pc = gl_PointCoord - 0.5; float n = ${ctx.GLSL_NOISE ? 'vn(gl_PointCoord * 3.0 + vS * 9.0)' : '0.5'}; float m = (1.0 - smoothstep(0.1, 0.5, length(pc) + (n - 0.5) * 0.2)) * vA;
          if (m < 0.004) discard; gl_FragColor = vec4(uCol * (0.85 + 0.3 * n), m); }`,
    });
    const dust = new THREE.Points(dGeo, dustMat);
    dust.frustumCulled = false;
    dust.renderOrder = 4;
    scene.add(dust);
    let dI = 0;
    const lastFeet = new Map();
    function puff(x, y, z, t) {
      const i = dI;
      dI = (dI + 1) % MAXD;
      dP[i * 3] = x + (Math.random() - 0.5) * 0.4;
      dP[i * 3 + 1] = y;
      dP[i * 3 + 2] = z + (Math.random() - 0.5) * 0.4;
      dB[i] = t;
      dGeo.attributes.position.needsUpdate = true;
      dGeo.attributes.aB.needsUpdate = true;
    }

    // ---------------- state, sound flags ----------------
    const st = (out.state = {
      fire: 0,
      mote: 0,
      dustK: 0,
      vfog: 0,
      vfogY: 0,
      vfogNight: 1,
      day: 0,
      lastT: null,
      flags: { fireflies: false, insects: false, valleyfog: false },
      fogScanT: 0,
      fogMin: 0,
    });
    function flag(name, on, d) {
      if (st.flags[name] !== on) {
        st.flags[name] = on;
        emit('ambience.' + name + (on ? ':start' : ':stop'), d);
      }
    }

    // e = { dt, t (s), px, pz, gy, tod (0..1), night, day, twi, sunDir, sunColor, over, wxType, wxK, wind [x, z], precip, snow, wet, dom (biome key), month, sw (season weights), nearWater (0..1),
    //       moteCap, atm (knobs), feet: [[x, y, z, moving]], scale }
    out.update = e => {
      const { dt, t } = e;
      // day counter (for nightly variety)
      if (st.lastT !== null && e.tod < st.lastT - 0.5) st.day++;
      st.lastT = e.tod;
      const desert = ['sand', 'nafud', 'thar', 'gobi', 'flaming', 'hejaz', 'yemen'].includes(e.dom),
        cold = ['tibet', 'alpine'].includes(e.dom) || e.gy > 260;
      const green = !desert && !cold;
      const warm = e.sw.s + e.sw.sp * 0.55 + e.sw.a * 0.3;
      const calm = e.precip ? 0 : 1 - smooth(1.4, 2.4, e.windK);

      // fireflies: warm nights, green country, best by water; not in rain or wind
      const nightK = smooth(0.35, 0.8, e.night) * (1 - e.twi * 0.5);
      let fire = nightK * warm * calm * (green ? 0.55 + 0.45 * e.nearWater : 0.2 * e.nearWater) * (0.55 + 0.45 * hash(st.day * 3.1));
      // sun motes and midges: daytime, more by water and in green country, a haze of specks in dust
      let mote = e.day * (1 - e.over * 0.85) * calm * (0.35 + 0.35 * e.nearWater + 0.25 * warm) + (e.wxType === 'dust' ? 0.4 * e.wxK * e.day : 0);
      fire *= 1 - 0.85 * (e.town || 0); // few fireflies inside towns
      if (out.force === 'fire') fire = 1;
      if (e.atm.motes === 0 || e.snow > 0.3) {
        fire = 0;
        mote = 0;
      }
      st.fire += (fire - st.fire) * Math.min(1, dt * 0.4);
      st.mote += (Math.min(1, mote) - st.mote) * Math.min(1, dt * 0.4);
      flag('fireflies', st.fire > 0.15, { k: st.fire });
      flag('insects', st.mote > 0.35 && e.nearWater > 0.4 && warm > 0.5, { k: st.mote, water: e.nearWater });
      const nM = Math.min(MAXM, e.moteCap | 0);
      mGeo.setDrawRange(0, nM);
      motes.visible = nM > 0 && (st.fire > 0.01 || st.mote > 0.01);
      if (motes.visible) {
        let moved = false;
        for (let i = 0; i < nM; i++) {
          if (!mInit) {
            placeMote(i, e.px, e.pz, false);
            moved = true;
            continue;
          }
          if (mK[i * 2] > 0.5) continue; // sun motes wrap around the camera in the shader
          const dx = mP[i * 3] - e.px,
            dz = mP[i * 3 + 2] - e.pz;
          if (dx * dx + dz * dz > RAD * RAD) {
            placeMote(i, e.px, e.pz, true);
            moved = true;
          }
        }
        if (!mInit) {
          // sun motes: one height band around the eye; they wrap in x/z in the shader
          for (let i = 0; i < nM; i++) if (mK[i * 2] > 0.5) mP[i * 3 + 1] = e.gy + 0.4 + Math.random() * 5;
        } else if (Math.abs(st.moteY - e.gy) > 3) {
          for (let i = 0; i < nM; i++) if (mK[i * 2] > 0.5) mP[i * 3 + 1] += e.gy - st.moteY;
          st.moteY = e.gy;
          moved = true;
        }
        if (!mInit) st.moteY = e.gy;
        mInit = true;
        if (moved) mGeo.attributes.position.needsUpdate = true;
        const u = motesMat.uniforms;
        u.uTime.value = t % 1000;
        u.uScale.value = e.scale;
        u.uFire.value = st.fire;
        u.uMote.value = st.mote;
        u.uSunC.value.copy(e.sunColor).multiplyScalar(0.5 + 0.5 * e.day);
        u.uSunD.value.copy(e.sunDir);
        u.uWind.value.set(e.wind[0] * 0.15, e.wind[1] * 0.15);
      }
      if (Math.hypot(e.px - (st.mx || 0), e.pz - (st.mz || 0)) > 200) {
        mInit = false;
        st.mx = e.px;
        st.mz = e.pz;
      } // teleported: scatter again

      // footfall dust: dry ground, not wet or snowy
      const dry =
        (desert ? 1 : ['steppe', 'iran', 'mesopotamia', 'loess', 'gobi', 'deccan', 'thar'].includes(e.dom) ? 0.75 : 0.35) *
        (1 - Math.min(1, e.wet * 1.5)) *
        (1 - Math.min(1, e.snow * 2)) *
        (e.atm.dust === 0 ? 0 : 1);
      st.dustK = dry;
      dustMat.uniforms.uScale.value = e.scale;
      dustMat.uniforms.uWind.value.set(e.wind[0] * 0.12, e.wind[1] * 0.12);
      dustMat.uniforms.uCol.value.setRGB(...(desert ? [0.86, 0.74, 0.56] : [0.72, 0.65, 0.53])).multiplyScalar(0.45 + 0.55 * e.day + 0.1 * e.night);
      dustMat.uniforms.uA.value = 0.22 * dry;
      dustMat.uniforms.uTime.value = t; // dB holds absolute seconds
      if (dry > 0.05)
        for (let k = 0; k < e.feet.length; k++) {
          const f = e.feet[k];
          const key = k;
          const lf = lastFeet.get(key);
          if (lf) {
            const sp = Math.hypot(f[0] - lf[0], f[2] - lf[2]) / Math.max(dt, 1e-3);
            if (sp > 1.2 && sp < 30 && Math.random() < dt * (1.5 + sp * 0.45) * dry * (f[3] || 1)) puff(f[0], f[1], f[2], t);
          }
          lastFeet.set(key, [f[0], f[1], f[2]]);
        }

      // valley fog: cold air pooling in the low ground, from evening to mid-morning, on calm, clear-ish, humid nights
      st.fogScanT -= dt;
      if (st.fogScanT < 0) {
        st.fogScanT = 3;
        const hs = [e.gy]; // the floor of the land around: a low percentile of the ground within 1.6 km (not the single lowest river bed)
        for (let r = 120; r <= 1600; r += 185)
          for (let a = 0; a < 14; a++) {
            const x = e.px + Math.cos((a / 14) * 6.283 + r) * r,
              z = e.pz + Math.sin((a / 14) * 6.283 + r) * r;
            const h = W.height(x, z);
            if (h > -1) hs.push(h);
          }
        hs.sort((a, b) => a - b);
        st.fogMin = hs[Math.floor(hs.length * 0.18)];
      }
      const tod = e.tod;
      const tk = tod > 0.5 ? smooth(0.6, 0.97, tod) : 1 - smooth(0.04, 0.14, tod);
      const humid = desert ? 0.15 : cold ? 0.5 : 1;
      const seas = 0.55 + 0.45 * (e.sw.a + e.sw.sp + (e.sw.w || 0) * 0.7);
      const nightly = 0.25 + 0.75 * hash(st.day * 1.7 + 0.3); // some nights have none
      const vf =
        tk *
        humid *
        seas *
        nightly *
        calm *
        (1 - e.over * 0.6) *
        (['fog', 'mtncloud'].includes(e.wxType) ? 0.4 : 1) *
        (e.atm.valleyFog === 0 ? 0 : 1);
      const vfF = out.force === 'vfog' ? (e.atm.valleyFog === 0 ? 0 : 1) : vf;
      st.vfog += (vfF - st.vfog) * Math.min(1, dt * (out.force === 'vfog' ? 0.6 : 0.15));
      const depth = 14 + 40 * st.vfog;
      const top = Math.max(st.fogMin + depth, -1 + depth * 0.5);
      if (!st.vfogY) st.vfogY = top;
      else st.vfogY += (top - st.vfogY) * Math.min(1, dt * 0.3);
      flag('valleyfog', st.vfog > 0.3, { k: st.vfog, top: Math.round(st.vfogY), inside: e.gy < st.vfogY });
    };
    out.motes = motes;
    out.dust = dust;
    out.motesMat = motesMat;
    out.dustMat = dustMat;
    return out;
  }
  window.LIGHT = { create };
})();
