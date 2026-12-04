// Lodestone 0.1.2: a fingerprint of the built world, for "no behaviour change" checks. node tools/terrain/world_hash.js
// Hashes the cities (position, size, gates), the roads (every path point), passes, switchbacks, landmarks, and the
// terrain height on a 4-unit grid over every city and along every road. Two builds that make the same world print the same lines.
const crypto = require('crypto');
const { W } = require('./harness.js')();
const H = () => crypto.createHash('sha256');
const r = v => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v;
function hashOf(v) { return H().update(JSON.stringify(v, (k, x) => typeof x === 'number' ? r(x) : x)).digest('hex').slice(0, 16); }
const out = {};
out.cities = hashOf(W.cities.map(c => [c.id, c.x, c.z, c.size, c.tier, c.r]));
const PX = W.P.X, PZ = W.P.Z, PH = W.P.H; // the road network's points; a road is W.P[start .. start + n)
const edges = W.edges.map(e => [e.a, e.b, Array.from({ length: e.n }, (_, i) => [PX[e.start + i], PZ[e.start + i], PH[e.start + i]])]);
out.edges = hashOf(edges); out.edgePoints = edges.reduce((n, e) => n + e[2].length, 0);
out.passes = hashOf(W.passes || []); out.switchbacks = hashOf(W.switchbacks || []);
out.landmarks = hashOf((W.landmarks || []).map(l => [l.name, l.x, l.z]));
const hs = H(); let n = 0;
for (const c of W.cities) for (let dx = -160; dx <= 160; dx += 4) for (let dz = -160; dz <= 160; dz += 4) { hs.update(String(r(W.height(c.x + dx, c.z + dz)))); n++; }
for (const e of edges) for (const [x, z] of e[2]) { hs.update(String(r(W.height(x, z)))); n++; }
out.heights = hs.digest('hex').slice(0, 16); out.heightSamples = n;
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(14), v);
