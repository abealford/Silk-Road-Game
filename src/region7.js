// ============================================================
//  REGION 7 TERRAIN TEST (branch art/region7-terrain, from Lodestone 0.1.4)
// ============================================================
// Regions 7 (the Crusader coast and Mount Lebanon) and 8 (Inland Syria, with Mamluk Palestine), both dressed with the
// Crusader coast card and kit (the user, 5 Dec 2026: region 8 pretends to share region 7's card for now).
//  * The ground comes from real heights (world.js r7At, data/gen/region7.json from ETOPO 2022).
//  * Every approved kit model (batch 1 buildings, batch 2 plants) is placed here by ecology and history:
//    plants by height, rain, slope, water and farming; walled towns, castles and ruins at their real 1272 sites;
//    the game's villages inside the regions rebuilt with the coast house kit.
//  * Drawn as instanced meshes, one per model level and material, refilled as the player moves.
// Test hook: window.__r7 (stats, sites, counts).
import { GLTFLoader } from '../vendor/three-jsm/loaders/GLTFLoader.js';
import { MODEL_FILES } from './models_data.js';
import TEX from '../data/gen/region7_tex.json';

const R7 = { ready: false, planned: false };
let W = null,
  scene = null,
  addCollider = null;

// ---------- kinds: when each level takes over, how far each kind is drawn, which levels cast shadows ----------
const KIND = {
  trees: { at: [0, 45, 150], max: 820, shadow: [1, 1, 0] },
  props: { at: [0, 30], max: 95, shadow: [0, 0] },
  buildings: { at: [0, 110], max: 1500, shadow: [1, 1] },
  landmarks: { at: [0, 230, 700], max: 2600, shadow: [1, 1, 0] },
};
const KIND0 = Object.fromEntries(Object.entries(KIND).map(([k, v]) => [k, v.max]));
const SIZE = {}; // model name -> kind, filled from MODEL_FILES names
const PLANT_KIND = {
  cc_anemone_patch: 'props',
  cc_bush_vine: 'props',
  cc_caper: 'props',
  cc_dry_grass: 'props',
  cc_garrigue: 'props',
  cc_grass: 'props',
  cc_rockrose: 'props',
  cc_sea_squill: 'props',
  cc_stubble_field: 'props',
  cc_thorny_burnet: 'props',
};
const LANDMARKS = ['cc_baybars_bridge', 'cc_church_front', 'cc_harbour_mole', 'cc_sidon_sea_castle'];
const BUILDING = /^cc_(gate|hall|house|khan|nave|terrace|tower|wall)/;
function kindOf(n) {
  if (PLANT_KIND[n]) return 'props';
  if (LANDMARKS.includes(n)) return 'landmarks';
  if (BUILDING.test(n)) return 'buildings';
  return 'trees';
}
const NAMES = Object.keys(MODEL_FILES).filter(n => n.startsWith('cc_'));
const MI = {};
NAMES.forEach((n, i) => {
  MI[n] = i;
  SIZE[n] = kindOf(n);
});

// ---------- rain: the seaward slopes are wet, the Beqaa and the east lie in the mountains' shadow, the south dries ----------
const sm = (a, b, x) => {
  let t = (x - a) / (b - a);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};
const wetAt = (lon, lat) => (1 - sm(35.75, 36.55, lon - (lat - 33.6) * 0.28)) * sm(31.0, 31.9, lat);

// ---------- materials (the kit page's: shared sheets, wind sway, leaf tricks, base grime), made instancing-aware ----------
const WIND = { value: 0 };
const MATS = {};
let texL = null;
function tex(url, srgb) {
  const t = texL.load(url);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
const INST_WP = `vec4 r7wp=modelMatrix*instanceMatrix*vec4(transformed,1.);vec3 r7org=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;`;
function plantMat(m, leaf) {
  m.onBeforeCompile = s => {
    s.uniforms.uTime = WIND;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
#ifdef USE_INSTANCING
{${INST_WP}vec3 wp=r7wp.xyz;float hh=max(wp.y-r7org.y,0.);
float k=min(pow(hh/9.,1.5),2.2);float ph=uTime*.9+r7org.x*.13+r7org.z*.17;
vec3 d=vec3(sin(ph)+.35*sin(ph*2.3+1.),0.,.55*sin(ph*.77+2.))*.07*k;
${leaf ? 'd+=vec3(sin(uTime*4.3+wp.x*1.9+wp.y*1.3),sin(uTime*3.7+wp.z*2.2)*.5,sin(uTime*4.9+wp.z*1.7+wp.y))*.022*min(hh*.6,1.);' : ''}
mat3 im=mat3(instanceMatrix);transformed+=transpose(im)*d/dot(im[0],im[0]);}
#endif`
    );
    if (leaf)
      s.fragmentShader = s.fragmentShader
        .replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
{vec2 dd=max(abs(dFdx(vMapUv)),abs(dFdy(vMapUv)))*1024.;diffuseColor.a*=1.+max(0.,log2(max(dd.x,dd.y)))*.3;}`
        )
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*.3;');
  };
  m.customProgramCacheKey = () => (leaf ? 'r7leaf' : 'r7bark');
}
function grime(m) {
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;varying vec3 vWN;varying float vBaseY;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
#ifdef USE_INSTANCING
{${INST_WP}vWP=r7wp.xyz;vBaseY=r7org.y;vWN=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*objectNormal);}
#else
vWP=(modelMatrix*vec4(transformed,1.)).xyz;vBaseY=modelMatrix[3].y;vWN=normalize(mat3(modelMatrix)*objectNormal);
#endif`
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;varying vec3 vWN;varying float vBaseY;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
float vert=1.-abs(vWN.y);float gb=1.-smoothstep(0.,1.7,vWP.y-vBaseY);
diffuseColor.rgb*=mix(vec3(1.),vec3(.64,.57,.49),gb*vert*.8);
float bn=sin(vWP.x*.37+vWP.z*.21)*sin(vWP.y*.29-vWP.z*.33)+.5*sin(vWP.x*1.3-vWP.y*.9)*sin(vWP.z*1.1+vWP.y*.7);diffuseColor.rgb*=1.+.05*bn;
diffuseColor.rgb*=1.+.06*smoothstep(.7,1.,vWN.y);`
      );
  };
  m.customProgramCacheKey = () => 'r7grime';
}
// the game's final pass reads alpha as its reflection mask (water 0.1-0.4, solid 1): every kit surface writes 1
function opaque(m) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    prev(s, r);
    s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 1.0;');
  };
}
function sheetMat(name) {
  const key = name.replace('crusader_coast/', '');
  if (MATS[key]) return MATS[key];
  const sh = TEX[key];
  let m;
  if (sh && (sh.alpha || sh.strips)) {
    const leaf = !!sh.alpha;
    m = new THREE.MeshStandardMaterial({
      roughness: leaf ? 0.78 : 0.95,
      metalness: 0,
      vertexColors: true,
      side: leaf ? THREE.DoubleSide : THREE.FrontSide,
      alphaTest: leaf ? 0.5 : 0,
    });
    m.map = tex(sh.col, true);
    m.map.flipY = false;
    m.normalMap = tex(sh.nrm, false);
    m.normalMap.flipY = false;
    m.normalScale.set(leaf ? 0.9 : 1.2, leaf ? -0.9 : -1.2);
    plantMat(m, leaf);
  } else {
    m = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, vertexColors: true });
    if (sh) {
      m.map = tex(sh.col, true);
      m.normalMap = tex(sh.nrm, false);
      m.normalScale.set(1.1, 1.1);
    }
    grime(m);
  }
  opaque(m);
  m.name = 'r7:' + key;
  return (MATS[key] = m);
}

// ---------- models: every level split into its materials, each an InstancedMesh ----------
const MOD = []; // index -> { name, kind, lods: [[{ im, cap, n, shadow }]] }
async function loadModels() {
  const loader = new GLTFLoader();
  await Promise.all(
    NAMES.map(
      name =>
        new Promise(ok => {
          const u8 = MODEL_FILES[name];
          const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
          loader.parse(
            ab,
            '',
            gltf => {
              const lods = [];
              for (const c of gltf.scene.children) {
                const m = /_LOD(\d)$/.exec(c.name || '');
                if (m) lods[+m[1]] = c;
              }
              if (!lods.length) lods.push(gltf.scene);
              const kind = SIZE[name];
              const K = KIND[kind];
              MOD[MI[name]] = {
                name,
                kind,
                lods: lods.map((node, li) => {
                  node.position.set(0, 0, 0);
                  node.updateMatrixWorld(true);
                  const parts = [];
                  node.traverse(o => {
                    if (!o.isMesh) return;
                    const g = o.geometry.clone();
                    g.applyMatrix4(o.matrixWorld);
                    const mats = Array.isArray(o.material) ? o.material : [o.material];
                    if (mats.length > 1 && g.groups.length) {
                      for (const gr of g.groups) parts.push(part(g, mats[gr.materialIndex], K.shadow[li], gr));
                    } else parts.push(part(g, mats[0], K.shadow[li]));
                  });
                  return parts;
                }),
              };
              ok();
            },
            e => {
              console.warn('region7: model', name, e);
              ok();
            }
          );
        })
    )
  );
}
function part(g, mat, shadow, group) {
  let geo = g;
  if (group) {
    geo = g.clone();
    geo.clearGroups();
    geo.setDrawRange(group.start, group.count);
  }
  return { geo, mat: sheetMat(mat.name || ''), shadow: !!shadow, im: null, cap: 0, n: 0, arr: null };
}
function ensure(p, need) {
  if (p.cap >= need) return;
  const cap = Math.max(16, Math.ceil(need * 1.5));
  if (p.im) {
    scene.remove(p.im);
    p.im.dispose();
  }
  const prev = p.arr;
  p.im = new THREE.InstancedMesh(p.geo, p.mat, cap);
  if (prev) p.im.instanceMatrix.array.set(prev.subarray(0, Math.min(prev.length, p.n * 16)));
  p.im.frustumCulled = false;
  p.im.castShadow = p.shadow;
  p.im.receiveShadow = true;
  p.im.count = 0;
  p.arr = p.im.instanceMatrix.array;
  p.cap = cap;
  scene.add(p.im);
}

// ---------- placement records: [model, x, y, z, rotY, scale] ----------
const STATIC = []; // towns, castles, villages, landmarks (planned once)
const TILE = 64;
const tiles = new Map(); // generated wild and farmed land, per 64 m tile
const put = (a, n, x, y, z, ry, s) => a.push(MI[n], x, y, z, ry, s);

// ---------- ecology: what grows on one 4 m cell ----------
function choose(r, tab) {
  let t = 0;
  for (let i = 1; i < tab.length; i += 2) t += tab[i];
  let p = r * t;
  for (let i = 0; i < tab.length; i += 2) {
    p -= tab[i + 1];
    if (p <= 0) return tab[i];
  }
  return tab[tab.length - 2];
}
const hash2 = (a, b) => {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function genTile(tx, tz, withProps) {
  const T = { big: [], props: withProps ? [] : null };
  const rng = W.rng(tx * 92821 + tz * 68917 + 7);
  const C = 4;
  for (let j = 0; j < TILE / C; j++)
    for (let i = 0; i < TILE / C; i++) {
      const cx = tx * TILE + i * C,
        cz = tz * TILE + j * C;
      const x = cx + 0.5 + rng() * (C - 1),
        z = cz + 0.5 + rng() * (C - 1);
      const r1 = rng(),
        r2 = rng(),
        r3 = rng(),
        r4 = rng(),
        r5 = rng();
      const ll = W.toLL(x, z);
      const q = W.r7At(ll[0], ll[1]);
      const m = q.m;
      if (m <= 0 || r1 > m * 1.15) continue;
      const e = q.e,
        rug = q.r;
      const h = W.height(x, z);
      const o = W.OUT;
      const pd = o.pd,
        city = o.city,
        cd = o.cd,
        vil = o.vil,
        vd = o.vd,
        rd = o.rd,
        rhw = o.rhw;
      if (o.sea > 0.25 || o.lake > 0.25 || h < 0.4) continue;
      if (pd < 3.6 || (rd < rhw + 1.5 && rd >= 0) || o.flat) continue;
      if (city && cd < city.R + 4) continue;
      if (vil && vd < vil.r + 1) continue;
      if (townAt(x, z)) continue;
      const hx = W.height(x + 1.5, z),
        hz = W.height(x, z + 1.5);
      const gx = (hx - h) / 1.5,
        gz = (hz - h) / 1.5;
      const slope = Math.hypot(gx, gz);
      const y = W.meshHeight(x, z);
      const wet = wetAt(ll[0], ll[1]);
      const lat = ll[1],
        lon = ll[0];
      const cover = W.noise(x * 0.011 + 5, z * 0.011 - 3) * 0.5 + 0.5 + (rug - 0.3) * 0.25; // woods and clearings
      const river = rd >= 0 && rd < rhw + 16;
      const coast = e < 14 && W.noise3(x * 0.05, z * 0.05) > -0.2 && o.sea > 0.001;
      const settled = (city && cd < city.R + 120) || (vil && vd < vil.r + 40) || nearTown(x, z, 60);
      const terraced = (vil && vd < vil.r + 55) || nearTown(x, z, 70);
      const rift = e < -60;
      const ry = r4 * 6.283;
      const big = T.big,
        pr = T.props;
      // ground cover first (only near the player): grass, spring flowers, dry summer grass, cushions
      if (pr && slope < 1.4) {
        const dryG = 1 - wet + sm(1700, 2300, e);
        let gp = 0.5 * (0.35 + 0.65 * (1 - sm(0.8, 1.4, slope)));
        if (lon > 37.2) gp *= 0.45; // the desert edge thins out
        if (r5 < gp) {
          const gname =
            coast && r3 < 0.35
              ? 'cc_sea_squill'
              : dryG > 0.6 || r3 < dryG * 0.7
                ? r2 < 0.82
                  ? 'cc_dry_grass'
                  : 'cc_thorny_burnet'
                : r2 < 0.12 && e < 1200
                  ? 'cc_anemone_patch'
                  : 'cc_grass';
          put(pr, gname, x + (r2 - 0.5) * 2, y - 0.05, z + (r3 - 0.5) * 2, ry, 0.8 + r3 * 0.6);
        }
        if (slope > 0.55 && r3 < 0.08) put(pr, 'cc_caper', x, y - 0.1, z, ry, 0.8 + r2 * 0.4);
      }
      // farmland near towns and villages: fields, groves and vineyards on 24 m plots
      if (settled && slope < 0.33 && e < 1100 && !rift) {
        const px = Math.floor(x / 24),
          pz = Math.floor(z / 24);
        const hp = hash2(px, pz);
        const cane = wet > 0.5 && e < 70 && lat > 33.1 && lat < 34.6;
        const plot =
          wet > 0.4
            ? choose(hp, [
                'olive',
                3,
                'wheat',
                2,
                'stubble',
                1.4,
                'vine',
                1.5,
                'orange',
                e < 90 ? 1 : 0,
                'cane',
                cane ? 1.4 : 0,
                'garden',
                0.8,
                'fallow',
                1,
              ])
            : choose(hp, ['wheat', 3, 'stubble', 2.5, 'olive', 1.6, 'garden', river ? 1.5 : 0.4, 'fallow', 1.5]);
        const gi = Math.floor(cx / C),
          gj = Math.floor(cz / C);
        const edge = ((x % 24) + 24) % 24 < 3 || ((z % 24) + 24) % 24 < 3;
        if (edge) {
          if (pr && r2 < 0.3) put(pr, 'cc_dry_grass', x, y, z, ry, 1);
          continue;
        }
        const ax = cx + C / 2,
          az = cz + C / 2,
          ay = W.meshHeight(ax, az);
        const rot = hp < 0.5 ? 0 : Math.PI / 2;
        if (plot === 'olive' && (gi & 1) === 0 && (gj & 1) === 0)
          put(big, r2 < 0.55 ? 'cc_olive_old' : 'cc_olive_young', ax + (r2 - 0.5), ay - 0.15, az + (r3 - 0.5), ry, 0.85 + r3 * 0.3);
        else if (plot === 'orange' && (gi & 1) === 0 && (gj & 1) === 0)
          put(big, r2 < 0.8 ? 'cc_bitter_orange' : 'cc_pomegranate', ax, ay - 0.15, az, ry, 0.9 + r3 * 0.2);
        else if (plot === 'wheat') put(big, 'cc_wheat_field', ax, ay - 0.05, az, rot + (r2 < 0.5 ? 0 : Math.PI), 0.95);
        else if (plot === 'stubble' && pr) put(pr, 'cc_stubble_field', ax, ay - 0.05, az, rot, 0.95);
        else if (plot === 'cane') put(big, 'cc_sugar_cane', ax, ay - 0.1, az, rot + r2 * 0.2, 0.9 + r3 * 0.2);
        else if (plot === 'vine' && gj % 3 === 0 && gi % 3 === 0)
          put(big, 'cc_vineyard_row', cx + 6, W.meshHeight(cx + 6, az), az, hp < 0.5 ? 0 : Math.PI, 1);
        else if (plot === 'garden' && r2 < 0.35)
          put(
            big,
            choose(r3, ['cc_fig', 3, 'cc_pomegranate', 2, 'cc_olive_young', 1, 'cc_cypress_young', 0.5, 'cc_pergola_vine', 0.5]),
            x,
            y - 0.15,
            z,
            ry,
            0.9 + r5 * 0.25
          );
        else if (plot === 'fallow' && pr && r2 < 0.4) put(pr, r3 < 0.3 ? 'cc_anemone_patch' : 'cc_grass', x, y, z, ry, 1);
        continue;
      }
      // terraces on the settled hills: dry-stone walls along the contour, olives and vines on the steps
      if (terraced && wet > 0.35 && slope > 0.22 && slope < 0.8 && e > 120) {
        const contour = Math.atan2(gx, gz) + Math.PI / 2;
        if (r2 < 0.22) put(big, 'cc_terrace_wall', x, y - 1.2 - slope * 1.5, z, contour, 0.9);
        else if (r2 < 0.42) put(big, r3 < 0.7 ? 'cc_olive_old' : 'cc_bush_vine', x, y - 0.15, z, ry, 0.85 + r3 * 0.3);
        continue;
      }
      // water's edge: oleander, reeds, plane trees, tamarisk; dates and Christ's thorn in the hot rift
      if (river) {
        if (r2 < 0.45) {
          const n = choose(r3, [
            'cc_oleander',
            3,
            'cc_giant_reed',
            2.6,
            'cc_tamarisk',
            1.4,
            'cc_oriental_plane',
            e > 80 && !rift ? 1.1 : 0,
            'cc_sycamore_fig',
            e < 250 ? 0.6 : 0,
            'cc_date_palm',
            rift || (e < 60 && lat < 33.5) ? 1.4 : 0,
          ]);
          put(big, n, x, y - 0.15, z, ry, 0.85 + r5 * 0.3);
        }
        continue;
      }
      if (rift) {
        if (r2 < 0.05) put(big, choose(r3, ['cc_christs_thorn', 3, 'cc_tamarisk', 1, 'cc_date_palm_young', 0.6]), x, y - 0.15, z, ry, 0.8 + r5 * 0.3);
        continue;
      }
      if (slope > 1.25) continue; // bare cliffs
      // the dune coast south of Jaffa and the sea front: sea squill, tamarisk, a few palms
      if (coast) {
        if (r2 < 0.03) put(big, r3 < 0.5 ? 'cc_tamarisk' : lat < 33.6 ? 'cc_date_palm' : 'cc_carob', x, y - 0.15, z, ry, 0.85 + r5 * 0.3);
        continue;
      }
      if (wet < 0.33) {
        // steppe and desert: open, long views, a lone thorn tree, pistachio-like carob near wadis (rare)
        const lone = (lon < 37 ? 0.012 : 0.003) * (1 - sm(31.6, 31.1, lat) * 0.7);
        if (r2 < lone) put(big, e < 700 ? 'cc_christs_thorn' : 'cc_palestine_oak', x, y - 0.15, z, ry, 0.75 + r5 * 0.4);
        continue;
      }
      // the wet mountains: maquis and woodland below, cedar and fir groves high up, bare limestone on the tops
      const hiF = sm(1250, 1500, e);
      if (e > 2000) continue;
      if (hiF > 0.5) {
        const grove = W.noise(x * 0.02 - 11, z * 0.02 + 4) * 0.5 + 0.5;
        const cedarLand = lat > 33.75 && lat < 34.55;
        const p = grove > 0.55 ? 0.32 : 0.035;
        if (r2 < p) {
          const n = lat > 34.3 && r3 < 0.45 ? 'cc_cilician_fir' : cedarLand || r3 < 0.3 ? 'cc_lebanon_cedar' : 'cc_tabor_oak';
          put(big, n, x, y - 0.3, z, ry, n === 'cc_lebanon_cedar' ? 0.55 + r5 * 0.5 : 0.8 + r5 * 0.35);
        }
        continue;
      }
      let pt = cover > 0.6 ? 0.38 : cover > 0.42 ? 0.13 : 0.03;
      pt *= 0.5 + 0.5 * wet;
      if (r2 < pt) {
        const n = choose(r3, [
          'cc_palestine_oak',
          3,
          'cc_aleppo_pine',
          e > 80 && e < 900 ? 2.6 : 0.4,
          'cc_carob',
          e < 600 ? 1.4 : 0,
          'cc_tabor_oak',
          e > 200 && e < 1100 ? 1.2 : 0,
          'cc_mastic',
          1.4,
          'cc_spanish_broom',
          0.8,
          'cc_olive_young',
          e < 700 ? 0.7 : 0,
          'cc_cypress',
          0.25,
          'cc_christs_thorn',
          lat < 33 && e < 300 ? 0.6 : 0,
        ]);
        put(big, n, x, y - 0.2, z, ry, 0.8 + r5 * 0.4);
      } else if (pr && r2 < pt + 0.45)
        put(pr, choose(r3, ['cc_rockrose', 2, 'cc_garrigue', 2, 'cc_thorny_burnet', 1.4]), x, y - 0.05, z, ry, 0.8 + r5 * 0.5);
    }
  return T;
}

// ---------- 1272 sites: walled towns, castles, ruins, landmarks ----------
// R in game metres (towns are many times larger than their real footprint, as every city in the game is)
const SITES = [
  { id: 'tyre', name: 'Tyre (Frankish)', lon: 35.195, lat: 33.271, kind: 'town', R: 42, mole: true },
  { id: 'sidon', name: 'Sidon (Templar sea castle)', lon: 35.372, lat: 33.562, kind: 'town', R: 32, seaCastle: true },
  { id: 'beirut', name: 'Beirut (Frankish)', lon: 35.505, lat: 33.9, kind: 'town', R: 34 },
  { id: 'gibelet', name: 'Gibelet / Byblos (Frankish)', lon: 35.645, lat: 34.12, kind: 'town', R: 26 },
  { id: 'tripoli', name: 'Tripoli (County of Tripoli)', lon: 35.84, lat: 34.44, kind: 'town', R: 46, hall: true },
  { id: 'tortosa', name: 'Tortosa (Templar; the cathedral)', lon: 35.886, lat: 34.835, kind: 'town', R: 34, cathedral: true },
  { id: 'famagusta', name: 'Famagusta (Lusignan Cyprus)', lon: 33.94, lat: 35.12, kind: 'town', R: 36, mole: true },
  { id: 'nicosia', name: 'Nicosia (Lusignan Cyprus)', lon: 33.36, lat: 35.17, kind: 'town', R: 40, cathedral: true },
  { id: 'limassol', name: 'Limassol (Lusignan Cyprus)', lon: 33.04, lat: 34.675, kind: 'town', R: 26 },
  { id: 'krak', name: 'Krak des Chevaliers (Mamluk since 1271)', lon: 36.294, lat: 34.757, kind: 'castle', R: 26, hall: true },
  { id: 'margat', name: 'Margat (Hospitaller, basalt)', lon: 35.948, lat: 35.151, kind: 'castle', R: 24, basalt: true, hall: true },
  { id: 'safita', name: 'Chastel Blanc (Mamluk since 1271)', lon: 36.117, lat: 34.82, kind: 'castle', R: 15 },
  { id: 'beaufort', name: 'Beaufort (Mamluk since 1268)', lon: 35.531, lat: 33.325, kind: 'castle', R: 18 },
  { id: 'atlit', name: 'Château Pèlerin (Templar)', lon: 34.947, lat: 32.705, kind: 'castle', R: 22, hall: true },
  { id: 'safed', name: 'Safed (Mamluk, rebuilt by Baybars)', lon: 35.497, lat: 32.966, kind: 'castle', R: 22, basalt: true },
  { id: 'subeibe', name: 'Subeibe (Mamluk)', lon: 35.714, lat: 33.252, kind: 'castle', R: 17 },
  { id: 'ajlun', name: 'Ajlun (Mamluk)', lon: 35.727, lat: 32.326, kind: 'castle', R: 15 },
  { id: 'montfort', name: 'Montfort (ruined by Baybars, 1271)', lon: 35.225, lat: 33.044, kind: 'ruin', R: 16 },
  { id: 'caesarea', name: 'Caesarea (razed by Baybars, 1265)', lon: 34.892, lat: 32.5, kind: 'ruin', R: 26 },
  { id: 'arsuf', name: 'Arsuf (razed by Baybars, 1265)', lon: 34.808, lat: 32.205, kind: 'ruin', R: 18 },
  { id: 'jaffa', name: 'Jaffa (razed by Baybars, 1268)', lon: 34.752, lat: 32.054, kind: 'ruin', R: 22 },
  { id: 'antioch', name: 'Antioch (sacked by Baybars, 1268)', lon: 36.16, lat: 36.2, kind: 'ruin', R: 40 },
  { id: 'lod', name: "Baybars' bridge at Lod (Jisr Jindas; built 1273)", lon: 34.905, lat: 31.963, kind: 'bridge' },
];
const TOWNS = []; // {x, z, R}
function townAt(x, z) {
  for (const t of TOWNS) if (Math.hypot(x - t.x, z - t.z) < t.R + 5) return true;
  return false;
}
function nearTown(x, z, d) {
  for (const t of TOWNS) if (t.kind === 'town' && Math.hypot(x - t.x, z - t.z) < t.R + d) return true;
  return false;
}
function landAt(x, z) {
  const h = W.rawHeight(x, z);
  return W.RAW.sea < 0.3 && h > 0.5;
}
function planSite(S) {
  let [x, z] = W.toWorld(S.lon, S.lat);
  const R = S.R || 30;
  // the game squeezes the coast: walk a coastal site inland until most of its ring stands on land
  for (let k = 0; k < 40; k++) {
    let n = 0;
    for (let a = 0; a < 12; a++) if (landAt(x + Math.cos((a / 12) * 6.283) * R, z + Math.sin((a / 12) * 6.283) * R)) n++;
    if (n >= 9 && landAt(x, z)) break;
    x += 5;
  }
  // stay clear of the game's cities and roads
  for (const c of W.cities) {
    const d = Math.hypot(c.x - x, c.z - z);
    if (d < c.R + R + 30) return null;
  }
  const rng = W.rng(((S.lon * 1000) | 0) * 31 + ((S.lat * 1000) | 0));
  const T = { id: S.id, name: S.name, kind: S.kind, x, z, R };
  // the game's villages inside the walls make way
  for (const v of W.villages) if (Math.hypot(v.x - x, v.z - z) < R + v.r + 6) v.r7gone = true;
  if (S.kind === 'bridge') {
    const f = W.addFlat(x, z, 22, 18, T);
    put(STATIC, 'cc_baybars_bridge', x, f.h - 0.3, z, 0.35, 1);
    addCollider && addCollider({ seg: [x - 26, z - 9, x + 26, z + 9], r: 0.4 });
    TOWNS.push(Object.assign(T, { R: 28 }));
    return T;
  }
  const f = W.addFlat(x, z, R + 3, S.kind === 'town' ? 22 : 16, T);
  const H = f.h;
  T.h = H;
  TOWNS.push(T);
  const bas = S.basalt ? '_basalt' : '';
  // the wall circuit: 8 m pieces round the ring, towers every few pieces (round and square alternating), a gate on the
  // landward side and wherever a road comes through; nothing where the ring runs into the sea
  const nSeg = Math.max(10, Math.round((2 * Math.PI * R) / 8));
  const Rr = (nSeg * 8) / (2 * Math.PI);
  const every = S.kind === 'castle' ? 3 : 4;
  let gateK = -1,
    best = -1e9;
  for (let k = 0; k < nSeg; k++) {
    const a = ((k + 0.5) / nSeg) * 6.283;
    const s = Math.cos(a); // east = landward on this coast
    if (s > best) {
      best = s;
      gateK = k;
    }
  }
  const ruin = S.kind === 'ruin';
  for (let k = 0; k < nSeg; k++) {
    const a0 = (k / nSeg) * 6.283,
      a1 = ((k + 1) / nSeg) * 6.283,
      am = (a0 + a1) / 2;
    const px = x + Math.cos(am) * Rr,
      pz = z + Math.sin(am) * Rr;
    const yaw = -am - Math.PI / 2; // the piece's x axis along the ring
    const sea = !landAt(px, pz);
    if (sea && S.kind !== 'castle') continue;
    W.height(px, pz);
    const road = W.OUT.pd < 6;
    const gy = H - 0.4;
    if (ruin) {
      const r = rng();
      if (r < 0.35) continue;
      put(
        STATIC,
        r < 0.75 ? 'cc_wall_ruin' + bas : 'cc_wall_straight' + bas,
        px,
        gy - (r < 0.75 ? 0 : 3 + rng() * 4),
        pz,
        yaw + (rng() < 0.5 ? 0 : Math.PI),
        1
      );
    } else if (k === gateK || road) {
      put(STATIC, 'cc_gate' + bas, px, gy, pz, yaw + Math.PI, 1);
      T.gate = T.gate || [px, pz];
      continue;
    } else put(STATIC, 'cc_wall_straight' + bas, px, gy, pz, yaw, 1);
    if (addCollider && !ruin)
      addCollider({ seg: [x + Math.cos(a0) * Rr, z + Math.sin(a0) * Rr, x + Math.cos(a1) * Rr, z + Math.sin(a1) * Rr], r: 1.6 });
    if (k % every === 0 && !ruin) {
      const tx = x + Math.cos(a0) * (Rr + 1.5),
        tz = z + Math.sin(a0) * (Rr + 1.5);
      put(STATIC, ((k / every) & 1 ? 'cc_tower_round' : 'cc_tower_square') + bas, tx, gy, tz, yaw, 1);
      addCollider && addCollider({ x: tx, z: tz, r: 5 });
    }
  }
  if (ruin) {
    // fallen houses inside, a standing stump or two
    for (let k = 0; k < Math.round(R / 5); k++) {
      const a = rng() * 6.283,
        r = rng() * (R - 8);
      put(STATIC, 'cc_wall_ruin' + bas, x + Math.cos(a) * r, H - 1 - rng() * 2, z + Math.sin(a) * r, rng() * 6.283, 0.6 + rng() * 0.3);
    }
    return T;
  }
  // inside: a keep (castles) or streets of houses, a church, a khan and gardens (towns)
  const occ = [];
  const free = (px, pz, r) => {
    for (const o of occ) if (Math.hypot(o[0] - px, o[1] - pz) < o[2] + r) return false;
    W.height(px, pz);
    if (W.OUT.pd < r + 3) return false;
    return Math.hypot(px - x, pz - z) < Rr - r - 3 && landAt(px, pz);
  };
  const hold = (px, pz, r) => occ.push([px, pz, r]);
  if (S.kind === 'castle') {
    put(STATIC, 'cc_tower_square' + bas, x - R * 0.2, H - 0.3, z, 0, 1.25);
    hold(x - R * 0.2, z, 8);
    addCollider && addCollider({ x: x - R * 0.2, z, r: 6.5 });
    if (S.hall) {
      for (let k = 0; k < 3; k++) put(STATIC, 'cc_hall_bay', x + R * 0.25, H - 0.2, z - 9.3 + k * 9.3, Math.PI / 2, 1);
      hold(x + R * 0.25, z, 12);
    }
    return T;
  }
  if (S.cathedral || S.id === 'tripoli' || S.id === 'tyre') {
    // west front facing west, nave bays running east behind it
    const cx = x + 2,
      cz = z;
    put(STATIC, 'cc_church_front', cx, H - 0.3, cz, -Math.PI / 2, 1);
    const nb = S.cathedral ? 4 : 2;
    for (let k = 1; k <= nb; k++) put(STATIC, 'cc_nave_bay', cx + 6.6 + (k - 1) * 6.28, H - 0.2, cz, -Math.PI / 2, 1);
    hold(cx + nb * 3, cz, 14 + nb * 3);
    addCollider && addCollider({ rect: [cx + nb * 3, cz, 6 + nb * 3.2, 17] });
  }
  if (S.hall) {
    for (let k = 0; k < 3; k++) put(STATIC, 'cc_hall_bay', x - R * 0.45, H - 0.2, z - 9.3 + k * 9.3, Math.PI / 2, 1);
    hold(x - R * 0.45, z, 13);
  }
  if (T.gate) {
    // a khan just inside the gate: a row of courtyard bays
    const gx = T.gate[0] + (x - T.gate[0]) * 0.3,
      gz = T.gate[1] + (z - T.gate[1]) * 0.3 + 9;
    if (free(gx, gz, 9)) {
      for (let k = 0; k < 4; k++) put(STATIC, 'cc_khan_bay', gx - 6.9 + k * 4.6, H - 0.2, gz, 0, 1);
      hold(gx, gz, 10);
    }
  }
  const nH = Math.round((R * R) / 52);
  for (let k = 0, tries = 0; k < nH && tries < nH * 8; tries++) {
    const a = rng() * 6.283,
      r = Math.sqrt(rng()) * (Rr - 6);
    const hx = x + Math.cos(a) * r,
      hz = z + Math.sin(a) * r;
    const t = rng();
    const n = t < 0.45 ? 'cc_house_small' : t < 0.85 ? 'cc_house_medium' : 'cc_house_large';
    const hr = n === 'cc_house_small' ? 4.2 : n === 'cc_house_medium' ? 5 : 6.2;
    if (!free(hx, hz, hr)) continue;
    hold(hx, hz, hr);
    // houses face the nearest street (the road through) or the town centre, on a rough grid
    const face = Math.round(Math.atan2(x - hx, z - hz) / (Math.PI / 2)) * (Math.PI / 2);
    put(STATIC, n, hx, H - 0.25, hz, face, 1);
    addCollider && addCollider({ x: hx, z: hz, r: hr * 0.75 });
    k++;
    // a courtyard tree or vine behind some houses
    if (rng() < 0.45) {
      const bx = hx - Math.sin(face) * (hr + 2),
        bz = hz - Math.cos(face) * (hr + 2);
      if (free(bx, bz, 1.5))
        put(
          STATIC,
          choose(rng(), ['cc_date_palm', 1.2, 'cc_fig', 1.5, 'cc_bitter_orange', 1.2, 'cc_pomegranate', 1, 'cc_pergola_vine', 1, 'cc_cypress', 0.7]),
          bx,
          H - 0.15,
          bz,
          rng() * 6.283,
          0.85 + rng() * 0.25
        );
    }
  }
  // harbours and the sea castle
  if (S.mole || S.seaCastle) {
    let sx = x - Rr - 8;
    for (let k = 0; k < 40 && landAt(sx, z); k++) sx -= 4;
    if (S.seaCastle) put(STATIC, 'cc_sidon_sea_castle', sx - 80, 0, z + 6, 0, 1);
    else put(STATIC, 'cc_harbour_mole', sx - 24, 0, z + Rr * 0.4, 0.3, 1);
  }
  return T;
}

// the game's villages inside the regions, rebuilt with the coast house kit
function planVillage(v) {
  const rng = W.rng(v.seed ^ 0x5bd1e995);
  const H = v.flat ? v.flat.h : W.height(v.x, v.z);
  const occ = [];
  const n = Math.max(3, Math.min(14, v.n || Math.round(v.r / 3)));
  const face0 = Math.atan2(v.faceX - v.x, v.faceZ - v.z);
  for (let k = 0, t = 0; k < n && t < n * 10; t++) {
    const a = rng() * 6.283,
      r = 3 + Math.sqrt(rng()) * (v.r - 5);
    const hx = v.x + Math.cos(a) * r,
      hz = v.z + Math.sin(a) * r;
    const nm = rng() < 0.6 ? 'cc_house_small' : rng() < 0.85 ? 'cc_house_medium' : 'cc_house_large';
    const hr = nm === 'cc_house_small' ? 4 : nm === 'cc_house_medium' ? 4.8 : 6;
    let ok = true;
    for (const o of occ) if (Math.hypot(o[0] - hx, o[1] - hz) < o[2] + hr) ok = false;
    W.height(hx, hz);
    if (!ok || W.OUT.pd < hr + 2) continue;
    occ.push([hx, hz, hr]);
    const face = face0 + Math.round((rng() - 0.5) * 2) * (Math.PI / 2);
    put(STATIC, nm, hx, H - 0.25, hz, face, 1);
    addCollider && addCollider({ x: hx, z: hz, r: hr * 0.75 });
    k++;
  }
  for (let k = 0; k < n; k++) {
    const a = rng() * 6.283,
      r = v.r * (0.6 + rng() * 0.5);
    const tx = v.x + Math.cos(a) * r,
      tz = v.z + Math.sin(a) * r;
    let ok = true;
    for (const o of occ) if (Math.hypot(o[0] - tx, o[1] - tz) < o[2] + 1.5) ok = false;
    W.height(tx, tz);
    if (!ok || W.OUT.pd < 3) continue;
    put(
      STATIC,
      choose(rng(), [
        'cc_fig',
        2,
        'cc_pomegranate',
        1.5,
        'cc_olive_old',
        1.5,
        'cc_cypress',
        0.8,
        'cc_pergola_vine',
        1,
        'cc_date_palm',
        v.lat < 33.6 ? 1 : 0,
        'cc_carob',
        0.6,
      ]),
      tx,
      W.meshHeight(tx, tz) - 0.15,
      tz,
      rng() * 6.283,
      0.85 + rng() * 0.3
    );
  }
}

// ---------- planning (before any terrain is built: the town pads must be in place) ----------
R7.plan = function (world, collider) {
  W = world;
  addCollider = collider;
  R7.sites = [];
  for (const S of SITES) {
    const T = planSite(S);
    if (T) R7.sites.push({ id: T.id, name: T.name, kind: T.kind, x: Math.round(T.x), z: Math.round(T.z) });
  }
  for (const v of W.villages) {
    if (v.type === 'nomad') continue;
    if (W.r7At(...W.toLL(v.x, v.z)).m < 0.5) continue;
    v.r7 = true;
    if (!v.r7gone) planVillage(v);
  }
  R7.planned = true;
};

// ---------- drawing ----------
R7.start = function (sc) {
  scene = sc;
  texL = new THREE.TextureLoader();
  loadModels().then(() => {
    R7.ready = true;
    last.x = 1e9;
  });
};
const last = { x: 1e9, z: 1e9, t: 0 };
const queue = [];
function tileKey(tx, tz) {
  return tx * 100003 + tz;
}
function genBudget(px, pz, ms) {
  // queue tiles inside the reach, nearest first; props only near
  const R = Math.ceil(KIND.trees.max / TILE),
    ptx = Math.floor(px / TILE),
    ptz = Math.floor(pz / TILE);
  const t0 = performance.now();
  if (!queue.length) {
    for (let a = -R; a <= R; a++)
      for (let b = -R; b <= R; b++) {
        const tx = ptx + a,
          tz = ptz + b;
        const d = Math.hypot((tx + 0.5) * TILE - px, (tz + 0.5) * TILE - pz);
        if (d > KIND.trees.max + TILE) continue;
        const near = d < KIND.props.max + TILE;
        const t = tiles.get(tileKey(tx, tz));
        if (!t || (near && !t.props)) {
          const ll = W.toLL((tx + 0.5) * TILE, (tz + 0.5) * TILE);
          if (
            W.r7At(ll[0], ll[1]).m <= 0 &&
            W.r7At(...W.toLL(tx * TILE, tz * TILE)).m <= 0 &&
            W.r7At(...W.toLL((tx + 1) * TILE, (tz + 1) * TILE)).m <= 0
          ) {
            tiles.set(tileKey(tx, tz), { big: [], props: [] });
            continue;
          }
          queue.push([d, tx, tz, near]);
        }
      }
    queue.sort((a, b) => b[0] - a[0]);
  }
  let built = 0;
  while (queue.length && performance.now() - t0 < ms) {
    const [, tx, tz, near] = queue.pop();
    tiles.set(tileKey(tx, tz), genTile(tx, tz, near));
    built++;
  }
  // forget far tiles (and far props)
  if (tiles.size > 900)
    for (const [k, t] of tiles) {
      const tx = Math.round(k / 100003),
        tz = k - tx * 100003;
      const d = Math.hypot((tx + 0.5) * TILE - px, (tz + 0.5) * TILE - pz);
      if (d > KIND.trees.max + 3 * TILE) tiles.delete(k);
      else if (t.props && d > KIND.props.max + 3 * TILE) t.props = null;
    }
  return built;
}
function fill(px, pz) {
  for (const M of MOD) if (M) for (const L of M.lods) for (const p of L) p.n = 0;
  const lists = [STATIC];
  for (const [, t] of tiles) {
    if (t.big.length) lists.push(t.big);
    if (t.props && t.props.length) lists.push(t.props);
  }
  let total = 0;
  for (const a of lists)
    for (let i = 0; i < a.length; i += 6) {
      const M = MOD[a[i]];
      if (!M) continue;
      const K = KIND[M.kind];
      const x = a[i + 1],
        z = a[i + 3];
      const d = Math.hypot(x - px, z - pz);
      if (d > K.max) continue;
      let li = 0;
      while (li + 1 < M.lods.length && d >= K.at[li + 1]) li++;
      let s = a[i + 5];
      // far woods: every other tree, a little bigger
      if (M.kind === 'trees' && d > 420) {
        if (((x * 7.3 + z * 3.1) | 0) & 1) continue;
        s *= 1.12;
      }
      const c = Math.cos(a[i + 4]) * s,
        sn = Math.sin(a[i + 4]) * s;
      for (const p of M.lods[li]) {
        ensure(p, p.n + 1);
        const o = p.n * 16,
          A = p.arr;
        A[o] = c;
        A[o + 1] = 0;
        A[o + 2] = -sn;
        A[o + 3] = 0;
        A[o + 4] = 0;
        A[o + 5] = s;
        A[o + 6] = 0;
        A[o + 7] = 0;
        A[o + 8] = sn;
        A[o + 9] = 0;
        A[o + 10] = c;
        A[o + 11] = 0;
        A[o + 12] = x;
        A[o + 13] = a[i + 2];
        A[o + 14] = z;
        A[o + 15] = 1;
        p.n++;
      }
      total++;
    }
  let calls = 0;
  for (const M of MOD)
    if (M)
      for (const L of M.lods)
        for (const p of L)
          if (p.im) {
            p.im.count = p.n;
            p.im.visible = p.n > 0;
            if (p.n) {
              p.im.instanceMatrix.needsUpdate = true;
              calls++;
            }
          }
  R7.stats = { instances: total, calls, tiles: tiles.size, queue: queue.length };
}
R7.update = function (px, pz, dt) {
  if (!R7.ready) return;
  WIND.value += dt || 0.016;
  const built = genBudget(px, pz, 3);
  last.t += dt || 0.016;
  if (built || Math.hypot(px - last.x, pz - last.z) > 6 || last.t > 2) {
    fill(px, pz);
    last.x = px;
    last.z = pz;
    last.t = 0;
  }
};
// the old vegetation steps aside where the new terrain is (game.js buildVeg / buildImpostors)
R7.covers = (lon, lat) => (W ? W.r7At(lon, lat).m : 0);

window.__r7 = {
  mats: MATS,
  // testing on software rendering: draw everything closer (f = 0.25 draws a quarter as far)
  range: f => {
    for (const k in KIND) KIND[k].max = KIND0[k] * f;
    last.x = 1e9;
  },
  get stats() {
    return R7.stats;
  },
  get sites() {
    return R7.sites;
  },
  counts() {
    const c = {};
    const add = a => {
      for (let i = 0; i < a.length; i += 6) c[NAMES[a[i]]] = (c[NAMES[a[i]]] || 0) + 1;
    };
    add(STATIC);
    for (const [, t] of tiles) {
      add(t.big);
      if (t.props) add(t.props);
    }
    return c;
  },
  flush: (px, pz) => {
    while (queue.length || genBudget(px, pz, 1e9)) if (!queue.length) break;
    fill(px, pz);
  },
};

export { R7 };
