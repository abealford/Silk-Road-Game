// Lodestone 0.1.2 (P2): one-off, mechanical conversion of the classic <script> files in src/ into ES modules.
// For every file: `import { … } from './x.js'` for each name it uses from another file, and
// `export { … }` for each of its top-level names another file uses. Nothing else changes.
// Kept for the record; run once on the 0.1.1 tree (it refuses to run on files that already import/export).
//   node tools/modules/to_esm.js            (needs acorn and eslint-scope: npm i in the repo root)
const fs = require('fs'), path = require('path'), acorn = require('acorn'), escope = require('eslint-scope');
const ROOT = path.resolve(__dirname, '..', '..');
const tpl = fs.readFileSync(path.join(ROOT, 'index.template.html'), 'utf8');
const files = [...tpl.matchAll(/<!--#include script\|(\S+) -->/g)].flatMap(m => m[1].split('+'))
  .filter(p => p.startsWith('src/') && p !== 'src/bench.js');   // bench.js stays a classic script: it must run before three.js
const info = {};
for (const f of files) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  if (/^\s*(import|export)\s/m.test(src)) throw new Error(f + ' is already a module');
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', locations: true, ranges: true });
  const g = escope.analyze(ast, { ecmaVersion: 2022 }).globalScope;
  info[f] = { src, decls: g.variables.map(v => v.name), through: g.through.map(r => r.identifier.name) };
}
const owner = {};
for (const f of files) for (const n of info[f].decls) { if (owner[n]) throw new Error('duplicate ' + n); owner[n] = f; }
const exp = {}, imp = {};
for (const f of files) {
  imp[f] = {};
  for (const n of new Set(info[f].through)) {
    const o = owner[n]; if (!o || o === f) continue;
    (imp[f][o] = imp[f][o] || new Set()).add(n); (exp[o] = exp[o] || new Set()).add(n);
  }
}
for (const f of files) {
  let { src } = info[f];
  const head = Object.keys(imp[f]).sort((a, b) => files.indexOf(a) - files.indexOf(b))
    .map(o => `import { ${[...imp[f][o]].sort().join(', ')} } from './${path.basename(o)}';`).join('\n');
  const tail = exp[f] ? `\nexport { ${[...exp[f]].sort().join(', ')} };\n` : '';
  if (head) src = head + '\n' + src;
  if (tail) src = src.replace(/\n*$/, '\n') + tail;
  fs.writeFileSync(path.join(ROOT, f), src);
  console.log(f.padEnd(24), 'imports', Object.values(imp[f]).reduce((s, x) => s + x.size, 0), 'exports', exp[f] ? exp[f].size : 0);
}
// the entry: every module in the old page order (ES modules evaluate dependencies first; see src/main.js)
fs.writeFileSync(path.join(ROOT, 'src/main.js'),
  '// Lodestone 0.1.2: the game\'s entry module. esbuild bundles it (and everything it imports) into one script in the page.\n' +
  '// Modules are listed in the old <script> order. bench.js and three.js stay classic scripts ahead of the bundle.\n' +
  files.map(f => `import './${path.basename(f)}';`).join('\n') + '\n');
