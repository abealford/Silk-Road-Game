// Crusader coast (region 7), model test build 1: scripts every kit model and writes models/<kind>/<name>.glb + sidecars.
//
//     node tools/models/crusader_coast/make.mjs [name ...]
//
// Then: node tools/models/build_models.mjs (checks budgets and licences). CC0, by Claude.
import fs from 'node:fs';
import path from 'node:path';
import { Builder, writeModel, ROOT } from './lib.mjs';
import { MODELS } from './models.mjs';

const only = process.argv.slice(2);
const BUD = JSON.parse(fs.readFileSync(path.join(ROOT, 'models/budgets.json'), 'utf8')).kinds;
const list = [];
for (const m of MODELS) {
  if (only.length && !only.includes(m.name)) continue;
  const n = BUD[m.kind].tris.length;
  const lods = [];
  for (let i = 0; i < n; i++) {
    const B = new Builder();
    B.lod = i;
    B.wob = m.wob && i === 0 ? m.wob : 0;
    m.build(B, i);
    lods.push(B);
  }
  const counts = await writeModel(m.kind, m.name, lods, m);
  const over = counts.map((c, i) => (c > BUD[m.kind].tris[i] ? ` OVER ${BUD[m.kind].tris[i]}` : '')).join('');
  console.log(`${m.kind}/${m.name}: ${counts.join(' / ')}${over}`);
  list.push({
    name: m.name,
    kind: m.kind,
    title: m.title,
    group: m.group,
    refs: m.refs,
    tris: counts,
    budget: BUD[m.kind].tris,
    notes: m.notes || '',
    water: m.water,
    person: m.person,
    frame: m.frame,
    plant: m.plant,
    batch: m.plant ? 2 : 1,
  });
}
if (!only.length) {
  const out = path.join(ROOT, 'models/crusader_coast_kit.json');
  fs.writeFileSync(out, JSON.stringify({ region: 'crusader_coast', build: 'model test build 2', models: list }, null, 1) + '\n');
  console.log('wrote models/crusader_coast_kit.json');
}
