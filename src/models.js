// ============================================================
//  MODELS (Lodestone 0.1.2): glTF models from models/ (see models/README.md)
// ============================================================
// tools/models/build_models.mjs checks and cleans every model and writes src/models_data.js; esbuild inlines the bytes,
// so the page stays one file. Models are parsed the first time they're asked for, then cloned (geometry and materials shared).
// Nothing in the world uses them yet (the world work, Lodestone 0.2); in the game they will take the game's own material
// (light, haze, rim) when the first one is placed. Test hooks: __models.list(), .info(name), .show(name), .clear().
import { GLTFLoader } from '../vendor/three-jsm/loaders/GLTFLoader.js';
import { MODEL_FILES, MANIFEST } from './models_data.js';

const loader = new GLTFLoader();
const parsed = new Map(); // name -> Promise<{ lods: [Object3D], gltf }>

function parse(name) {
  if (!MODEL_FILES[name]) return Promise.reject(new Error('no model "' + name + '"'));
  if (!parsed.has(name)) {
    const u8 = MODEL_FILES[name];
    const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    parsed.set(
      name,
      new Promise((ok, fail) =>
        loader.parse(
          ab,
          '',
          gltf => {
            // levels of detail: top nodes named *_LOD<n>; none = the whole scene is one level
            const lods = [];
            for (const c of gltf.scene.children) {
              const m = /_LOD(\d)$/.exec(c.name || '');
              if (m) lods[+m[1]] = c;
            }
            if (!lods.length) lods.push(gltf.scene);
            ok({ lods, gltf });
          },
          fail
        )
      )
    );
  }
  return parsed.get(name);
}

// a copy of one level (default the nearest), sharing geometry and materials
async function get(name, level) {
  const { lods } = await parse(name);
  const o = lods[Math.min(level || 0, lods.length - 1)].clone(true);
  o.position.set(0, 0, 0);
  return o;
}
// a THREE.LOD with every level at the distances from models/budgets.json
async function lod(name) {
  const { lods } = await parse(name);
  const L = new THREE.LOD();
  const at = (MANIFEST[name] && MANIFEST[name].lodAt) || [];
  lods.forEach((o, i) => {
    const c = o.clone(true);
    c.position.set(0, 0, 0);
    L.addLevel(c, at[i] || i * 30);
  });
  L.name = name;
  return L;
}

// testing: put a model on the ground a few metres in front of the player
const shown = [];
async function show(name, dist) {
  const G = window.__game,
    p = window.HOOKS && HOOKS.player;
  if (!G || !G.scene || !p) throw new Error('the game is not running');
  const o = await lod(name);
  const d = dist || 3;
  const x = p.x - Math.sin(p.yaw) * d,
    z = p.z - Math.cos(p.yaw) * d;
  o.position.set(x, G.W.walkHeight(x, z), z);
  o.rotation.y = p.yaw;
  G.scene.add(o);
  shown.push(o);
  if (window.SOUND) SOUND.emit('models.show:' + name, { x, z });
  return o;
}
function clear() {
  for (const o of shown.splice(0)) o.removeFromParent();
}

export const MODELS = { names: () => Object.keys(MODEL_FILES), info: n => MANIFEST[n] || null, parse, get, lod };
window.__models = {
  list: () => Object.keys(MANIFEST).map(n => Object.assign({ name: n }, MANIFEST[n])),
  info: n => MANIFEST[n] || null,
  get,
  lod,
  show,
  clear,
};
