// Node harness: build the world (geo.js, data.js, world.js) without a browser, ~7 s. Used by Foundations' terrain tools.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
module.exports = function buildWorld() {
  const ctx = { console, Math, Float32Array, Uint8Array, Int32Array, Uint16Array, Int16Array, Map, Set, Array, Object, JSON };
  vm.createContext(ctx);
  for (const f of ['geo.js', 'data.js', 'world.js']) vm.runInContext(fs.readFileSync(f === 'world.js' && process.env.WORLD_JS ? process.env.WORLD_JS : path.join(ROOT, 'src', f), 'utf8') + '\n;this.GEO = typeof GEO !== "undefined" ? GEO : this.GEO; this.WORLD = typeof WORLD !== "undefined" ? WORLD : this.WORLD;', ctx, { filename: f });
  const W = ctx.WORLD; for (const [, fn] of W.init()) fn();
  return { W, ctx };
};
