// Lodestone 0.1.2 (P2): move the game's data out of JavaScript and into JSON files under data/.
// One-off converter, kept for reference. Run from the repo root:  node tools/modules/to_json.mjs
//
// Each data module is bundled and evaluated, so the JSON holds the final values (including the rows that data.js
// appended with LANDMARKS.push and the BUILD 2 block). The module in src/ becomes a thin wrapper that imports the JSON
// and exports the same names, so nothing that imports it changes. A value is only written if it survives a JSON round
// trip unchanged (no functions, Sets, undefined, NaN or Infinity).
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const ROOT = process.cwd();
const TMP = fs.mkdtempSync('/tmp/to_json-');
const ESB = path.join(ROOT, 'node_modules', '.bin', 'esbuild');

async function load(file) {
  const out = path.join(TMP, path.basename(file, '.js') + '.mjs');
  execFileSync(ESB, [path.join(ROOT, file), '--bundle', '--format=esm', '--outfile=' + out, '--log-level=warning']);
  return import(out);
}
const same = v => JSON.stringify(JSON.parse(JSON.stringify(v))) === JSON.stringify(v);
function pure(v) {
  if (v === null) return true; const t = typeof v;
  if (t === 'string' || t === 'boolean') return true; if (t === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(pure);
  if (t === 'object' && Object.getPrototypeOf(v) === Object.prototype) return Object.values(v).every(x => x !== undefined && pure(x));
  return false;
}
// hand-edited tables: one row (array item or object key) per line, so a change shows up as a one-line diff
function rows(v) {
  if (Array.isArray(v)) return '[\n' + v.map(x => '  ' + JSON.stringify(x)).join(',\n') + '\n]\n';
  return '{\n' + Object.entries(v).map(([k, x]) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(x)).join(',\n') + '\n}\n';
}
const compact = v => JSON.stringify(v) + '\n';
function write(rel, v, fmt) {
  if (!pure(v) || !same(v)) throw new Error(rel + ': not plain JSON data');
  const p = path.join(ROOT, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, fmt(v));
  const back = JSON.parse(fs.readFileSync(p, 'utf8'));
  if (JSON.stringify(back) !== JSON.stringify(v)) throw new Error(rel + ': round trip differs');
  console.log(rel.padEnd(36), fs.statSync(p).size, 'bytes');
}
const snake = n => n.toLowerCase();

// ---- data.js: the world's hand-made tables ----
{
  const D = await load('src/data.js');
  const src = fs.readFileSync(path.join(ROOT, 'src/data.js'), 'utf8').split('\n');
  const tables = Object.keys(D).filter(k => typeof D[k] !== 'function').sort();
  for (const k of tables) write(`data/world/${snake(k)}.json`, D[k], rows);
  const head = src.slice(0, src.findIndex(l => l.startsWith('// ====')));   // lcName, mi and their comment
  const out = head.concat([
    '',
    '// Lodestone 0.1.2: the world\'s tables (cities, roads, ranges, passes, biomes, landmarks…) live in data/world/*.json,',
    '// one row per line. Their formats are described in data/README.md.',
    ...tables.map(k => `import ${k} from '../data/world/${snake(k)}.json';`),
    '',
    `export { ${Object.keys(D).sort().join(', ')} };`, '']);
  fs.writeFileSync(path.join(ROOT, 'src/data.js'), out.join('\n'));
}

// ---- generated data: the map raster and coastlines, ground textures, vegetation atlas, markets ----
const GEN = [
  { file: 'src/geo.js', names: { GEO: 'data/geo/geo.json', MAPX: 'data/geo/mapx.json' }, note: 'the land, lakes and rivers grid (GEO) and the map\'s raster, realms and coastlines (MAPX); no generator survives (issue #16)' },
  { file: 'src/surfaces_data.js', names: { SURF_DATA: 'data/gen/surfaces.json' }, note: 'written by tools/textures/build_surfaces.py' },
  { file: 'src/veg_atlas.js', names: { VEG_ATLAS: 'data/gen/veg_atlas.json' }, note: 'written by tools/textures/build_veg_atlas.py' },
  { file: 'src/markets_layer.js', names: { MARKET_LAYER: 'data/gen/markets_layer.json' }, note: 'written by tools/markets/gen_market_layer.py' },
  { file: 'src/markets_data.js', names: { MARKETS_DATA: 'data/gen/markets.json', MARKET_GOODS: 'data/gen/market_goods.json', MARKET_DEMAND: 'data/gen/market_demand.json' }, note: 'written by tools/markets/gen_markets_js.py' },
];
for (const g of GEN) {
  const M = await load(g.file);
  if (Object.keys(M).sort().join() !== Object.keys(g.names).sort().join()) throw new Error(g.file + ' exports ' + Object.keys(M));
  for (const [k, rel] of Object.entries(g.names)) write(rel, M[k], k === 'MARKET_GOODS' || k === 'MARKETS_DATA' ? rows : compact);
  const lines = [`// Lodestone 0.1.2: the data is in ${Object.values(g.names).join(', ')} (${g.note}).`,
    ...Object.entries(g.names).map(([k, rel]) => `import ${k} from '../${rel}';`), '', `export { ${Object.keys(g.names).join(', ')} };`, ''];
  fs.writeFileSync(path.join(ROOT, g.file), lines.join('\n'));
}
fs.rmSync(TMP, { recursive: true });
