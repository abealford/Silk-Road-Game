// Lodestone 0.1.2 (P2): prove that a reformat changed only layout.
//   node tools/modules/ast_same.mjs OLD_DIR NEW_DIR      (compares every .js file in OLD_DIR with the same file in NEW_DIR)
// Parses both with acorn and compares the syntax trees with positions, raw spellings (quote style, 0.5 vs .5) and comments
// left out. Parentheses don't appear in the tree, so adding or removing redundant ones doesn't count. Exits 1 on any difference.
import fs from 'fs';
import path from 'path';
import { parse } from 'acorn';

const [a, b] = process.argv.slice(2);
const SKIP = new Set(['start', 'end', 'loc', 'range', 'raw']);
function norm(n) {
  if (Array.isArray(n)) return n.map(norm);
  if (n && typeof n === 'object') {
    const o = {};
    for (const k of Object.keys(n).sort()) {
      if (SKIP.has(k)) continue;
      // template text: compare the cooked value (raw is how it was spelled)
      if (k === 'value' && n.type === 'TemplateElement') { o.value = n.value.cooked; continue; }
      if (k === 'value' && typeof n.value === 'bigint') { o.value = String(n.value); continue; }
      o[k] = norm(n[k]);
    }
    return o;
  }
  return n;
}
const tree = f => norm(parse(fs.readFileSync(f, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' }));
let bad = 0, n = 0;
for (const f of fs.readdirSync(a).filter(f => f.endsWith('.js')).sort()) {
  const fb = path.join(b, f);
  if (!fs.existsSync(fb)) { console.log('MISSING', f); bad++; continue; }
  const same = JSON.stringify(tree(path.join(a, f))) === JSON.stringify(tree(fb)); n++;
  if (!same) { console.log('DIFFERENT', f); bad++; }
}
console.log(`${n} files compared, ${bad} different`);
process.exit(bad ? 1 : 0);
