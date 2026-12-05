// Lodestone 0.1.2: the model preview page for the art track (models/README.md).
// Shows a glTF model next to a 1.7 m figure on a 1 m grid, in light close to the game's, with its triangles per level of
// detail, materials, textures and size checked against models/budgets.json. Drop a .glb on the page to check it first.
import { GLTFLoader } from '../../vendor/three-jsm/loaders/GLTFLoader.js';
import { OrbitControls } from '../../vendor/three-jsm/controls/OrbitControls.js';
import { MODEL_FILES, MANIFEST } from '../../src/models_data.js';
import BUDGETS from '../../models/budgets.json';

const BUD = BUDGETS.kinds;
const $ = s => document.querySelector(s);
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 2000);
camera.position.set(2.6, 1.7, 3.2);
const ctl = new OrbitControls(camera, canvas);
ctl.target.set(0, 0.6, 0);
ctl.enableDamping = true;

// light: a sun with soft shadows, sky and ground bounce, a warm sky colour (three looks, like the game's day clock)
const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xbcd4ff, 0x8a6a44, 1.3);
scene.add(hemi);
const LOOKS = {
  noon: { sun: [0.4, 1, 0.3], sc: 0xfff4e0, si: 3.2, sky: 0x9cc3e6, hs: 0xbcd4ff, hg: 0x8a6a44, hi: 1.5 },
  gold: { sun: [1, 0.35, 0.2], sc: 0xffb46a, si: 2.6, sky: 0xe8b98a, hs: 0xd9b8a0, hg: 0x6a4a30, hi: 0.8 },
  dusk: { sun: [-1, 0.12, -0.3], sc: 0xff7a4a, si: 1.2, sky: 0x5a5a7e, hs: 0x7a7aa8, hg: 0x3a2a24, hi: 0.6 },
};
function setLook(k) {
  const L = LOOKS[k];
  sun.position.set(...L.sun).normalize().multiplyScalar(12);
  sun.color.set(L.sc);
  sun.intensity = L.si;
  hemi.color.set(L.hs);
  hemi.groundColor.set(L.hg);
  hemi.intensity = L.hi;
  scene.background = new THREE.Color(L.sky);
  scene.fog = new THREE.Fog(L.sky, 30, 120);
}
setLook('noon');

// ground: sandy earth with a 1 m grid; the figure: a plain 1.7 m person-sized shape, 1 m to the side
const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshStandardMaterial({ color: 0xc9a979, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(20, 20, 0x7a5a36, 0x9a7a56);
grid.position.y = 0.002;
scene.add(grid);
const fig = new THREE.Group();
{
  const m = new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.42, 10), m);
  body.position.y = 0.71;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshStandardMaterial({ color: 0xd9a77a, roughness: 0.8 }));
  head.position.y = 1.58;
  for (const o of [body, head]) {
    o.castShadow = true;
    fig.add(o);
  }
  fig.position.set(-1, 0, 0);
}
scene.add(fig);

// ---- the model
const loader = new GLTFLoader();
const S = { root: null, lods: [], level: -1, kind: 'props', name: '', wire: false, spin: false, size: [0, 0, 0] };
function tris(o) {
  let n = 0;
  o.traverse(c => {
    if (c.isMesh && c.geometry) {
      const g = c.geometry;
      n += (g.index ? g.index.count : g.attributes.position.count) / 3;
    }
  });
  return Math.round(n);
}
function show(gltf, name, kind, bytes) {
  if (S.root) scene.remove(S.root);
  S.root = gltf.scene;
  S.name = name;
  S.kind = kind || S.kind;
  S.lods = [];
  for (const c of S.root.children) {
    const m = /_LOD(\d)$/.exec(c.name || '');
    if (m) S.lods[+m[1]] = c;
  }
  if (!S.lods.length) S.lods = [S.root];
  S.root.traverse(c => {
    if (c.isMesh) {
      c.castShadow = c.receiveShadow = true;
    }
  });
  scene.add(S.root);
  const box = new THREE.Box3().setFromObject(S.lods[0]);
  const sz = box.getSize(new THREE.Vector3());
  S.size = [sz.x, sz.y, sz.z];
  S.base = box.min.y;
  S.anims = gltf.animations.length;
  S.bytes = bytes;
  setLevel(-1);
  // frame it: the model and the figure
  const r = Math.max(2.6, sz.length() * 1.3);
  ctl.target.set(-0.4, Math.max(0.75, Math.min(sz.y, 40) * 0.45), 0);
  camera.position.set(r * 0.75 - 0.4, r * 0.45 + 0.5, r * 1.2);
  info();
}
function setLevel(l) {
  S.level = l;
  S.lods.forEach((o, i) => {
    o.visible = l < 0 ? i === 0 : i === l;
  });
  if (l < 0 && S.lods.length > 1) autoLevel();
  $('#lods').innerHTML = S.lods.length
    ? `<span class="note">Level of detail:</span> ` +
      [[-1, 'Auto (by distance)'], ...S.lods.map((_, i) => [i, 'LOD' + i])].map(([v, t]) => `<button data-l="${v}" class="${S.level === v ? 'on' : ''}">${t}</button>`).join('')
    : '';
}
function autoLevel() {
  const at = (BUD[S.kind] && BUD[S.kind].lodAt) || [];
  const d = camera.position.distanceTo(ctl.target);
  let k = 0;
  for (let i = 0; i < S.lods.length; i++) if (d >= (at[i] || 0)) k = i;
  S.lods.forEach((o, i) => {
    o.visible = i === k;
  });
  S.autoK = k;
}
function info() {
  if (!S.root) return;
  const B = BUD[S.kind];
  const mats = new Set(),
    tex = new Map();
  S.root.traverse(c => {
    if (!c.isMesh) return;
    for (const m of [].concat(c.material)) {
      mats.add(m);
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'])
        if (m[k] && m[k].image) tex.set(m[k], [m[k].image.width, m[k].image.height]);
    }
  });
  const rows = [],
    bad = [];
  S.lods.forEach((o, i) => {
    const t = tris(o),
      lim = B.tris[Math.min(i, B.tris.length - 1)];
    const ok = t <= lim && i < B.tris.length;
    if (!ok) bad.push(`LOD${i}: ${t} triangles, budget ${lim}`);
    rows.push(`<tr><td>LOD${i} triangles${B.lodAt[i] ? ` (from ${B.lodAt[i]} m)` : ''}</td><td class="${ok ? 'ok' : 'bad'}">${t} / ${lim}</td></tr>`);
  });
  if (S.lods.length > B.tris.length) bad.push(`${S.lods.length} levels of detail, ${S.kind} has ${B.tris.length}`);
  const mOk = mats.size <= B.mats;
  if (!mOk) bad.push(`${mats.size} materials, budget ${B.mats}`);
  rows.push(`<tr><td>Materials</td><td class="${mOk ? 'ok' : 'bad'}">${mats.size} / ${B.mats}</td></tr>`);
  for (const [, [w, h]] of tex) {
    const ok = Math.max(w, h) <= B.tex && !(w & (w - 1)) && !(h & (h - 1));
    if (!ok) bad.push(`texture ${w} x ${h} (limit ${B.tex}, power of two)`);
    rows.push(`<tr><td>Texture</td><td class="${ok ? 'ok' : 'bad'}">${w} x ${h}</td></tr>`);
  }
  if (!tex.size) rows.push(`<tr><td>Textures</td><td>none (vertex colours)</td></tr>`);
  rows.push(`<tr><td>Size (w x h x d)</td><td>${S.size.map(v => v.toFixed(2)).join(' x ')} m</td></tr>`);
  if (Math.max(...S.size) > 400 || Math.max(...S.size) < 0.02) bad.push('size looks wrong: is it in metres?');
  if (Math.abs(S.base) > 0.05 * Math.max(0.5, S.size[1])) bad.push(`base at y = ${S.base.toFixed(2)} m: put the origin at the bottom`);
  if (S.anims) rows.push(`<tr><td>Animations</td><td>${S.anims}</td></tr>`);
  if (S.bytes) rows.push(`<tr><td>File</td><td>${(S.bytes / 1024).toFixed(0)} KB</td></tr>`);
  $('#info').innerHTML =
    `<p><b>${S.name}</b> · kind <select id="kind">${Object.keys(BUD)
      .map(k => `<option ${k === S.kind ? 'selected' : ''}>${k}</option>`)
      .join('')}</select></p><p class="note">${B.what}</p><table>${rows.join('')}</table>` +
    (bad.length
      ? `<p class="bad">Over budget or against the rules:</p><ul>${bad.map(b => `<li>${b}</li>`).join('')}</ul>`
      : `<p class="ok">Within the ${S.kind} budget.</p>`) +
    `<p class="note">The repo build (tools/models/build_models.mjs) also needs a CC0 sidecar ${S.name}.json.</p>`;
  $('#kind').onchange = e => {
    S.kind = e.target.value;
    setLevel(S.level);
    info();
  };
}
function loadBytes(u8, name, kind) {
  const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
  loader.parse(
    ab,
    '',
    g => show(g, name, kind, u8.byteLength),
    e => {
      $('#info').innerHTML = `<p class="bad">Could not read ${name}: ${e.message || e}</p>`;
    }
  );
}

// the models already in the game
$('#models').innerHTML =
  Object.keys(MANIFEST)
    .map(n => `<button data-m="${n}">${n} <span class="note">· ${MANIFEST[n].kind} · ${MANIFEST[n].lods.join(' / ')} tris</span></button>`)
    .join('') || '<p class="note">None yet.</p>';
document.body.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.m) loadBytes(MODEL_FILES[b.dataset.m], b.dataset.m, MANIFEST[b.dataset.m].kind);
  if (b.dataset.l !== undefined) setLevel(+b.dataset.l);
  if (b.dataset.t) {
    setLook(b.dataset.t);
    document.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x === b));
  }
  if (b.dataset.v) {
    const v = b.dataset.v;
    if (v === 'wire') {
      S.wire = !S.wire;
      if (S.root) S.root.traverse(c => c.isMesh && [].concat(c.material).forEach(m => (m.wireframe = S.wire)));
    }
    if (v === 'fig') fig.visible = !fig.visible;
    if (v === 'spin') S.spin = !S.spin;
    b.classList.toggle('on', v === 'wire' ? S.wire : v === 'fig' ? fig.visible : S.spin);
  }
});
// drop a .glb to check it
addEventListener('dragover', e => {
  e.preventDefault();
  document.body.classList.add('drag');
});
addEventListener('dragleave', e => {
  if (!e.relatedTarget) document.body.classList.remove('drag');
});
addEventListener('drop', e => {
  e.preventDefault();
  document.body.classList.remove('drag');
  const f = [...e.dataTransfer.files].find(f => /\.glb$/i.test(f.name));
  if (!f) {
    $('#info').innerHTML = '<p class="bad">Drop a .glb file (glTF Binary).</p>';
    return;
  }
  f.arrayBuffer().then(ab => loadBytes(new Uint8Array(ab), f.name.replace(/\.glb$/i, ''), S.kind));
});

function resize() {
  const w = innerWidth,
    h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // centre the view in the space right of the side panel
  const side = w > 900 ? $('#side').offsetWidth + 12 : 0;
  camera.setViewOffset(w + side, h, 0, 0, w, h);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now(),
    dt = (now - last) / 1000;
  last = now;
  if (S.spin && S.root) S.root.rotation.y += dt * 0.5;
  ctl.update();
  if (S.root && S.level < 0 && S.lods.length > 1) {
    const k = S.autoK;
    autoLevel();
    if (k !== S.autoK) document.title = `Silk Road · model preview · ${S.name} LOD${S.autoK}`;
  }
  renderer.render(scene, camera);
});
const first = Object.keys(MANIFEST)[0];
if (first) loadBytes(MODEL_FILES[first], first, MANIFEST[first].kind);
window.__preview = { S, loadBytes, setLevel, setLook };
