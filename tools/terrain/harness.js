// Node harness: build the world (geo.js, data.js, world.js) without a browser, ~7 s. Used by Foundations' terrain tools.
// Lodestone 0.1.2: src/ is ES modules now, so world.js (and what it imports: geo.js, data.js) is bundled by esbuild
// into one script and run in a vm context as before. WORLD_JS=… still swaps in a variant world.js.
const fs = require('fs'), vm = require('vm'), path = require('path'), os = require('os');
const ROOT = path.resolve(__dirname, '..', '..');
module.exports = function buildWorld() {
  const esbuild = require(path.join(ROOT, 'node_modules', 'esbuild'));
  const world = process.env.WORLD_JS ? path.resolve(process.env.WORLD_JS) : path.join(ROOT, 'src', 'world.js');
  let entry = path.join(ROOT, 'src', '.harness-entry.js');
  if (process.env.WORLD_JS) { // a variant world.js keeps its './data.js' imports pointing into src/
    entry = path.join(ROOT, 'src', '.harness-world.js'); fs.writeFileSync(entry, fs.readFileSync(world, 'utf8'));
    fs.writeFileSync(path.join(ROOT, 'src', '.harness-entry.js'), "import { WORLD } from './.harness-world.js'; import { GEO } from './geo.js'; globalThis.WORLD = WORLD; globalThis.GEO = GEO;\n");
    entry = path.join(ROOT, 'src', '.harness-entry.js');
  } else fs.writeFileSync(entry, "import { WORLD } from './world.js'; import { GEO } from './geo.js'; globalThis.WORLD = WORLD; globalThis.GEO = GEO;\n");
  let code;
  try { code = esbuild.buildSync({ entryPoints: [entry], bundle: true, format: 'iife', write: false, treeShaking: false, charset: 'utf8', logLevel: 'error' }).outputFiles[0].text; }
  finally { for (const f of ['.harness-entry.js', '.harness-world.js']) try { fs.unlinkSync(path.join(ROOT, 'src', f)); } catch (e) { } }
  const ctx = { console, Math, Float32Array, Uint8Array, Int32Array, Uint16Array, Int16Array, Map, Set, Array, Object, JSON };
  vm.createContext(ctx);
  vm.runInContext(code, ctx, { filename: 'world-bundle.js' });
  const W = ctx.WORLD; for (const [, fn] of W.init()) fn();
  return { W, ctx };
};
