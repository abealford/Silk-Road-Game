// ============================================================
//  Lodestone 0.1.4 (P4, draw less): figures in one draw
// ============================================================
// A figure from HERO.makeFigure (fighters, hired men, riders) is 25-35 small meshes, one draw call each, and the same
// again in the sun's shadow: the six-against-six fight drew ~1,000 calls a frame. bakeFigure() joins a figure's plain
// coloured parts into one skinned mesh in which every part is its own "bone": the part meshes stay where they are (so
// all the animation code keeps moving them as before) but no longer draw (they're moved to a layer the camera doesn't
// see), and the joined mesh draws each part where its mesh is now. A part that is hidden (or whose group is hidden, or
// that was taken off the figure) draws nothing. Parts added later stay ordinary meshes. Same look: the parts' colours
// become vertex colours of one Lambert material, which shades exactly like the per-colour materials.
const THREE = window.THREE;

const HIDDEN_LAYER = 31;
const mats = {};
const matFor = shadow => mats[shadow] || (mats[shadow] = new THREE.MeshLambertMaterial({ vertexColors: true }));
const _zero = new Float32Array(16);
const BAKE = (window.__bake = { on: true, n: 0 });

function plain(o) {
  const m = o.material;
  return (
    o.isMesh &&
    !o.isSkinnedMesh &&
    !o.isInstancedMesh &&
    m &&
    !Array.isArray(m) &&
    m.isMeshLambertMaterial &&
    !m.map &&
    !m.vertexColors &&
    !m.transparent &&
    !m.emissiveMap &&
    m.emissive.r + m.emissive.g + m.emissive.b === 0 &&
    m.side === THREE.FrontSide &&
    o.geometry &&
    o.geometry.attributes.position &&
    o.geometry.attributes.normal &&
    !o.geometry.morphAttributes.position
  );
}

// is part p still on the figure and shown?
function shown(p, root) {
  for (let o = p; o; o = o.parent) {
    if (!o.visible) return false;
    if (o === root) return true;
  }
  return false;
}

export function bakeFigure(root) {
  if (!BAKE.on || !root || root.userData.baked) return root;
  const groups = { true: [], false: [] };
  root.traverse(o => {
    if (plain(o)) groups[!!o.castShadow].push(o);
  });
  for (const sh of [true, false]) {
    const parts = groups[sh];
    if (parts.length < 2) continue;
    let nv = 0;
    for (const p of parts) nv += p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count;
    const P = new Float32Array(nv * 3),
      N = new Float32Array(nv * 3),
      C = new Float32Array(nv * 3),
      SI = new Uint16Array(nv * 4),
      SW = new Float32Array(nv * 4);
    let o = 0;
    parts.forEach((p, bi) => {
      const g = p.geometry,
        pa = g.attributes.position,
        na = g.attributes.normal,
        ix = g.index,
        n = ix ? ix.count : pa.count,
        c = p.material.color,
        // skinning turns normals with the part's own matrix (scale included), so pre-divide by the scale twice: the
        // result points where the part's normal matrix (inverse scale) would have pointed it
        kx = 1 / (p.scale.x * p.scale.x || 1),
        ky = 1 / (p.scale.y * p.scale.y || 1),
        kz = 1 / (p.scale.z * p.scale.z || 1);
      for (let k = 0; k < n; k++, o++) {
        const v = ix ? ix.getX(k) : k;
        P[o * 3] = pa.getX(v);
        P[o * 3 + 1] = pa.getY(v);
        P[o * 3 + 2] = pa.getZ(v);
        N[o * 3] = na.getX(v) * kx;
        N[o * 3 + 1] = na.getY(v) * ky;
        N[o * 3 + 2] = na.getZ(v) * kz;
        C[o * 3] = c.r;
        C[o * 3 + 1] = c.g;
        C[o * 3 + 2] = c.b;
        SI[o * 4] = bi;
        SW[o * 4] = 1;
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(C, 3));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
    const sm = new THREE.SkinnedMesh(geo, matFor(sh));
    sm.name = 'figure';
    sm.castShadow = sh;
    sm.receiveShadow = parts.some(p => p.receiveShadow);
    // bones are the part meshes themselves, with no inverse: bone matrix = the part's world matrix. In "attached" mode
    // the mesh undoes its own world matrix, so each vertex lands where its part mesh would have drawn it.
    const sk = new THREE.Skeleton(
      parts,
      parts.map(() => new THREE.Matrix4())
    );
    sm.bind(sk, new THREE.Matrix4());
    const up = sk.update.bind(sk);
    sk.update = function () {
      up();
      const bm = this.boneMatrices;
      for (let i = 0; i < parts.length; i++) if (!shown(parts[i], root)) bm.set(_zero, i * 16);
    };
    // culling: a sphere around the figure (it never strays far from its own origin)
    sm.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.6);
    for (const p of parts) p.layers.set(HIDDEN_LAYER);
    root.add(sm);
    BAKE.n++;
  }
  root.userData.baked = true;
  return root;
}
