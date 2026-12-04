// ============================================================
//  Caravan 0.4: TROUBLE ON THE ROAD (Phase 2, part 1)
//  The old event cards are met in the world. People appear on the road ahead; you may see them first,
//  go round them, walk up and talk, or be caught by surprise. Every encounter runs the same ladder:
//    spot -> avoid -> parley (pay, talk, bluff, the card's own choices) -> flee -> fight.
//  Fights happen where they start, on the real ground, with the old Combat Practice rules
//  (foe types, reach, wind-ups, arrows), in real time. Losing a fight is not the end: you come to
//  at dawn, robbed and wounded. Light wounds slow you and spoil your aim; rest heals them.
//  0.5 ("Steel") adds the focus meter, more weapons, raiders who take animals, morale, night raids.
// ============================================================
(() => {
  const H = window.HOOKS;
  const rnd = Math.random, TAU = Math.PI * 2;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
  const rr = (a, b) => a + rnd() * (b - a);
  const pick = a => a[Math.floor(rnd() * a.length)];
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const emit = (n, d) => { if (window.SOUND) SOUND.emit(n, d); };
  const J = () => H.J;
  const S = () => (H.J ? H.J.S : null);
  const isJ = () => !!(H.J && H.J.MODE === 'journey' && H.J.S);
  const cur = () => (typeof CURRENCY !== 'undefined' ? CURRENCY : 'dirhams');
  let W = null;
  H.encountersOn = true;

  // ---------------------------------------------------------------- which cards come into the world, and as what
  const KIND = {};
  const put = (k, ids) => ids.split(' ').forEach(id => { KIND[id] = k; });
  put('hostile', 'brigands kurds qaraunas mewati kaidu khafara mongol_raid om_revenge kd_revenge');
  put('authority', 'pervane derbent mamluk_patrol yam chagatai_war song_patrol xiangyang_siege aden_customs ilkhan_search kd_caught khans_hunt kublai_envoys khmer_procession kd_token truce_post');
  put('trader', 'rival rumour genoese barid turkomans kipchak bucephalus ruby_smuggler jade_river tea_horse mastiffs frankincense karimi hajj elephant_market pearl_divers cowrie_money paper_money venetian_factor');
  put('need', 'stuck_caravan veteran old_man nestorians dervish ararat monastery nat_shrine temple_festival treasure_hunters maragheh astro_gift astro_khan astro_angry om_fugitive om_debt cache guards_wages lost_pilgrims');
  const FATE = {}; // the cards that are not met in the world yet, and when they come back
  'wolves tiger wild_elephants bamboo'.split(' ').forEach(id => { FATE[id] = 'Caravan 0.5 (animal foes)'; });
  'simoom kara_buran snow_pass sayl monsoon steppe_fire nile_flood sheepskin_raft grand_canal dry_well qanat pamir_fire badakhshan_fever jungle_fever lop_voices'.split(' ').forEach(id => { FATE[id] = 'Phase 4 (hazards)'; });
  'buried_city hegra prayer_flags argali'.split(' ').forEach(id => { FATE[id] = 'Phase 5 (points of interest)'; });
  'lame_animal seljuk_han dice'.split(' ').forEach(id => { FATE[id] = 'Retired'; });
  // how many men a hostile card brings (before cargo and guards)
  const FOES = { brigands: 3, kurds: 4, qaraunas: 5, mewati: 4, kaidu: 5, khafara: 4, mongol_raid: 6, om_revenge: 3, kd_revenge: 6 };
  const RIDERS = { kaidu: 1, khafara: 1, mongol_raid: 1, kd_revenge: 1 };          // come down the road at you (on foot until 0.5 brings horses into fights)
  const MOVERS = { trader: 1 };                                                      // walk along the road the other way
  const WALKING_AUTH = { chagatai_war: 1, khans_hunt: 1, kublai_envoys: 1, khmer_procession: 1 };
  const SPOT_TEXT = {
    hostile: ['Armed men ahead', 'Men with weapons are waiting by the road ahead. They have not seen you yet. Leave the road to go round them, or walk on and meet them.'],
    hostileRiders: ['Riders on the road', 'A band of armed men is coming down the road towards you. They have not seen you yet: get off the road and out of sight, or meet them.'],
    authority: ['A post on the road', 'Soldiers or officials stand across the road ahead. You can go round them through the country, or walk up and deal with them.'],
    trader: ['Travellers coming', 'A party is coming down the road the other way. Walk up and press E to talk, or let them pass.'],
    need: ['Someone by the road', 'There is someone by the road ahead. Walk up and press E to see what they want.'],
  };
  const LABEL = { hostile: 'Armed men', authority: 'Road post', trader: 'Travellers', need: 'By the road' };

  // ---------------------------------------------------------------- state in the save
  function ensure(s) {
    if (!s.enc) s.enc = { next: 45 + rnd() * 30, n: 0, fights: 0, won: 0, lost: 0 };
    if (s.wounds === undefined) s.wounds = 0;
    if (s.arrows === undefined) s.arrows = 0;
    if (!s.arms) s.arms = {};
    if (s.arms.weapon === 'bow') { s.arms.weapon = 'dagger'; if (!s.arms.ranged) { s.arms.ranged = 'bow'; s.arrows = Math.max(s.arrows, 12); } }
    if (!s.arms.weapon) s.arms.weapon = 'dagger';
    if (!s.arms.ranged) s.arms.ranged = 'sling';
    return s.enc;
  }
  const E = () => ensure(S());

  // ---------------------------------------------------------------- wounds
  H.woundMul = () => { const s = S(); return s && s.wounds ? 1 - 0.05 * Math.min(3, s.wounds) : 1; };
  H.onRest = type => {
    const s = S(); if (!s || !s.wounds) return '';
    const heal = type === 'serai' || type === 'inn' ? 2 : 1; const was = s.wounds; s.wounds = Math.max(0, s.wounds - heal); emit('wound.heal', { from: was, to: s.wounds, where: type });
    return s.wounds ? `Your wounds are mending (${s.wounds} still sore).` : (was > 1 ? 'Your wounds have closed.' : 'Your wound has closed.');
  };
  function addWounds(n, why) { const s = S(); const was = s.wounds; s.wounds = Math.min(3, s.wounds + n); if (s.wounds > was) emit('wound.light', { n: s.wounds, why }); }

  // ---------------------------------------------------------------- the road ahead
  function roadAhead(dist) {
    const p = H.player, P = W.P; const q = W.pathQuery(p.x, p.z); if (q.i < 0 || q.d > 45) return null;
    const i0 = q.i, ei = P.E[i0], e = W.edges[ei]; if (!e) return null;
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw); const tx = P.X[i0 + 1] - P.X[i0], tz = P.Z[i0 + 1] - P.Z[i0];
    const dir = fx * tx + fz * tz >= 0 ? 1 : -1;
    let i = dir > 0 ? i0 + 1 : i0, acc = 0;
    while (acc < dist) { const j = i + dir; if (j < e.start || j > e.start + e.n - 1) return null; acc += Math.hypot(P.X[j] - P.X[i], P.Z[j] - P.Z[i]); i = j; }
    const x = P.X[i], z = P.Z[i];
    for (const c of W.cities) if (Math.hypot(c.x - x, c.z - z) < c.R + 70) return null;
    return { i, x, z, dir, edge: ei, e };
  }
  function tangentAt(i) { const P = W.P; const j = W.P.E[i + 1] === W.P.E[i] ? i + 1 : i - 1; let tx = P.X[j] - P.X[i], tz = P.Z[j] - P.Z[i]; if (j < i) { tx = -tx; tz = -tz; } const l = Math.hypot(tx, tz) || 1; return [tx / l, tz / l]; }
  function nearSafe(x, z, r) {
    for (const c of W.cities) if (Math.hypot(c.x - x, c.z - z) < c.R + r) return true;
    const sp = H.safePlaces ? H.safePlaces() : []; for (const v of sp) if (Math.hypot(v.x - x, v.z - z) < r) return true;
    return false;
  }

  // ---------------------------------------------------------------- choosing an encounter
  function cardsOf(kind, X) {
    const s = S(); const out = [];
    for (const ev of J().EVENTS) {
      if (KIND[ev.id] !== kind || !ev.choices || !ev.choices.length) continue;
      if (ev.once && s.usedOnce[ev.id]) continue; if (ev.where && !ev.where(X) && !(ev.id === 'brigands' && s.coins > 50)) continue;
      let w = typeof ev.w === 'function' ? ev.w(X, s) : (ev.w === undefined ? 1 : ev.w);
      if (kind === 'hostile' && ev.id === 'brigands') w *= s.hires.guide ? 0.75 : 1;
      if (w > 0) out.push([ev, w]);
    }
    return out;
  }
  const pickW = l => { let t = 0; for (const [, w] of l) t += w; let r = rnd() * t; for (const [v, w] of l) { r -= w; if (r <= 0) return v; } return l.length ? l[l.length - 1][0] : null; };
  function chooseCard(spot, force) {
    const X = J().eventContext(); const s = S(); const n = E().seq || 0;
    const night = H.cvNight && H.cvNight(); const safe = nearSafe(spot.x, spot.z, 230);
    // the first three things on the road teach the ladder gently: a trader, a road post, then trouble
    const seq = ['trader', 'authority', 'hostile'];
    let kinds;
    if (force) kinds = [[force, 1]];
    else if (n < 3) kinds = [[seq[n], 1]];
    else kinds = [['hostile', (night ? 2.2 : 1) * X.danger * (safe ? 0.15 : 1)], ['authority', night ? 0.5 : 0.8], ['trader', night ? 0.35 : 1.1], ['need', night ? 0.5 : 0.9]];
    for (let tries = 0; tries < 4 && kinds.length; tries++) {
      const k = pickW(kinds); const pool = cardsOf(k, X); if (pool.length) return { ev: pickW(pool), kind: k, X };
      kinds = kinds.filter(([kk]) => kk !== k);
    }
    // nothing of that kind here: anything that fits
    if (!force) for (const k of ['trader', 'need', 'authority', 'hostile']) { const pool = cardsOf(k, X); if (pool.length && (k !== 'hostile' || !safe)) return { ev: pickW(pool), kind: k, X }; }
    return null;
  }

  // ---------------------------------------------------------------- people in the world
  const matCache = {}; const MAT = hex => matCache[hex] || (matCache[hex] = new THREE.MeshLambertMaterial({ color: hex }));
  const boxG = new THREE.BoxGeometry(1, 1, 1);
  function part(parent, w, h, d, hex, x, y, z) { const m = new THREE.Mesh(boxG, MAT(hex)); m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; }
  const TYPES = { // from Combat Practice (src/combat.js); speeds a little lower on rough ground
    brigand: { name: 'Brigand', hp: 1, speed: 4.1, reach: 1.9, wind: .55, recover: .6, scale: 1 },
    shield: { name: 'Shield-bearer', hp: 1, shield: 2, speed: 3.5, reach: 2.0, wind: .6, recover: .65, scale: 1.04 },
    archer: { name: 'Archer', hp: 1, speed: 3.6, range: 22, wind: 1.15, recover: 1.6, shot: 24, scale: 1 },
    champion: { name: 'Leader', hp: 3, speed: 3.1, reach: 2.6, wind: .8, recover: .85, scale: 1.16 },
  };
  const ROBES = { brigand: ['#6a3a2a', '#5a4a32', '#4a3a30', '#7a5a3a'], shield: ['#4f6a3c', '#3a4a32'], archer: ['#8a6a30', '#6a5a3a'], champion: ['#2a2420', '#3a2a28'] };
  function headFor(cul, type) {
    if (type === 'champion' || type === 'shield') return 'helm';
    if (['mongol', 'tarim', 'tibet', 'yuan'].includes(cul)) return pick(['helm', 'hood', 'wrap']);
    if (['byz', 'latin', 'rus', 'italian'].includes(cul)) return pick(['hood', 'coif', '']);
    return pick(['turban', 'turban', 'wrap', 'hood']);
  }
  function foeFigure(type, cul) {
    const L = window.HERO.randomLook('m'); L.robe = pick(ROBES[type]); L.hose = '#2a2420'; L.trim = '#3a2a1c'; L.headOverride = headFor(cul, type); L.hatHex = pick(['#e8dcc0', '#d8c8a0', '#8a3a2a', '#3a3228']); L.facial = pick([1, 2, 3, 3]);
    const f = window.HERO.makeFigure(L, { weapon: type === 'archer' ? null : 'sword' }); const u = f.userData; const arms = u.arms;
    if (type === 'archer') { const b = new THREE.Group(); b.position.set(0, -.6, .05); arms[0].add(b); part(b, .035, .04, .7, 0x6a4a2a, 0, 0, 0); for (const s of [-1, 1]) { const t = part(b, .03, .035, .34, 0x6a4a2a, 0, .07, s * .48); t.rotation.x = s * .45; } part(b, .008, .008, 1.2, 0xe8dcc0, 0, .16, 0); b.rotation.x = 1.4; u.bow = b; part(f, .12, .5, .12, 0x5a4030, .12, 1.25, -.2).rotation.z = .3; }
    if (TYPES[type].shield) { const s = new THREE.Group(); s.position.set(-.02, -.46, .16); arms[0].add(s); part(s, .66, .66, .05, 0x7a5a32, 0, 0, 0); part(s, .52, .52, .06, 0x4f6a3c, 0, 0, 0); part(s, .15, .15, .1, 0xc8ccd0, 0, 0, 0); s.rotation.x = .95; u.shield = s; }
    if (type === 'champion') part(f, .6, .1, .3, 0xc9a44a, 0, 1.38, 0);
    f.scale.setScalar(TYPES[type].scale); f.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return f;
  }
  function foeTypes(n) { const t = []; if (n >= 5) t.push('champion'); for (let k = 0; k < Math.floor(n / 3); k++) t.push('archer'); if (n >= 4) t.push('shield'); while (t.length < n) t.push('brigand'); return t; }
  function foeCount(ev, X) {
    const s = S(); let n = (FOES[ev.id] || 3) + Math.min(2, Math.floor((X.cargo || 0) / 600)) + (X.danger > 1.2 ? 1 : 0);
    n -= Math.min(3, s.hires.guard || 0); // until 0.5 brings guards into fights, each guard keeps one of them busy
    return clamp(n, 2, 8);
  }
  function cultureAt(x, z) { const c = W.nearestCity(x, z).c; return c.culture || 'arab'; }

  let enc = null; // the one encounter on the road at a time
  function spawn(force, forceId, dist) {
    const ahead = dist ? (roadAhead(dist) || roadAhead(dist * 2)) : (roadAhead(rr(165, 200)) || roadAhead(130) || roadAhead(105)); if (!ahead) return false;
    let ch;
    if (forceId) { const ev = J().EVENTS.find(e => e.id === forceId); if (!ev) return false; ch = { ev, kind: KIND[ev.id] || 'need', X: J().eventContext() }; }
    else ch = chooseCard(ahead, force); if (!ch) return false;
    const { ev, kind, X } = ch; const s = S();
    if (ev.id === 'guards_wages') { openParley({ ev, kind, X, members: [], noSpawn: true }); return true; } // your own men: no one to meet
    const g = new THREE.Group(); H.scene.add(g); const cul = cultureAt(ahead.x, ahead.z);
    const [tx, tz] = tangentAt(ahead.i); const nx = -tz, nz = tx; const side = rnd() < .5 ? -1 : 1;
    const e = { ev, kind, X, g, members: [], foes: [], pi: ahead.i, edge: ahead.edge, dir: ahead.dir, state: 'wait', spotted: false, noticed: false, t: 0, label: null, cul, id: ev.id, riders: !!RIDERS[ev.id], moving: !!MOVERS[kind] || !!RIDERS[ev.id] || !!WALKING_AUTH[ev.id], ambush: false, baseX: ahead.x, baseZ: ahead.z, nx, nz, side };
    const add = (o, along, lat, extra) => { const m = Object.assign({ o, along, lat }, extra || {}); e.members.push(m); g.add(o); return m; };
    const mk = (role, c) => J().makePerson(c || cul, role);
    const an = (k, packed, v) => J().makeAnimal(k, packed, v);
    if (kind === 'hostile') {
      const n = foeCount(ev, X); e.n = n; const types = foeTypes(n);
      e.ambush = !e.riders; // bandits wait beside the road; riders come along it
      types.forEach((ty, k) => { const o = foeFigure(ty, cul); const m = add(o, (k % 3) * 1.6 - 1.6 + (e.riders ? -k * .6 : 0), (e.ambush ? side * (10 + (k % 2) * 1.8) : 0) + (Math.floor(k / 2) - n / 4) * 1.3); m.type = ty; m.foe = true; });
      if (!e.riders) add(an(cul === 'mongol' ? 'pony' : 'horse', false, 1), 4, side * 15);
    } else if (kind === 'authority') {
      const sold = ev.npc === 'soldiers'; const rc = ['ilkhan', 'horde', 'chagatai', 'yuan'].includes(J().eventContext().realm) ? 'mongol' : cul;
      if (sold) { for (let k = 0; k < 4; k++) add(mk('soldier', rc), (k % 2) * 1.2, (k - 1.5) * 1.5); add(an(rc === 'mongol' ? 'pony' : 'horse', false, 99), -3, side * 4); }
      else { add(mk('rich'), 0, 0); add(mk('soldier'), .8, 1.6); add(mk('soldier'), .8, -1.6); }
      if (!WALKING_AUTH[ev.id]) { const pole = new THREE.Group(); part(pole, .12, 2.2, .12, 0x5a3a24, 0, 1.1, 0); part(pole, .9, .5, .04, 0xa8302a, .45, 1.95, 0); add(pole, 2, side * 3.2); }
    } else if (kind === 'trader') {
      const npc = ev.npc || 'caravan';
      if (npc === 'nomads') { add(mk('plain', cul === 'byz' ? 'rum' : cul), 0, -.8); add(mk('groom', cul === 'byz' ? 'rum' : cul), -.6, .9); add(an(cul === 'tibet' ? 'yak' : 'pony', false, 2), -3, 1.2); }
      else if (npc === 'traveller' || npc === 'officials') { add(mk(npc === 'officials' ? 'rich' : 'plain'), 0, 0); add(an('donkey', true), -2.2, .4); }
      else { add(mk('rich'), 0, -.7); add(mk('plain'), -.6, .9); add(an('mule', true), -3, -.3); add(an('camel', true), -5.4, .3); add(mk('groom'), -7.4, .5); }
    } else {
      const npc = ev.npc;
      const lat0 = side * 5.5;
      if (ev.id === 'cache') { const bones = new THREE.Group(); part(bones, 1.6, .25, .5, 0xe8e0c8, 0, .12, 0); for (let k = 0; k < 4; k++) part(bones, .08, .5, .06, 0xe8e0c8, -.5 + k * .3, .25, .2).rotation.z = .5; part(bones, .7, .5, .5, 0x8a6a3a, 1.4, .25, .6); part(bones, .6, .4, .45, 0x7a5a32, 1.1, .2, -.7); add(bones, 0, lat0); }
      else if (npc === 'monk') { add(mk('monk'), 0, lat0); if (rnd() < .6) add(mk('monk'), .8, lat0 + side * 1.2); }
      else if (npc === 'caravan') { add(mk('rich'), 0, lat0); add(mk('plain'), 1, lat0 + side * 1.3); const cam = an('camel', true); cam.rotation.z = 1.4; add(cam, 3, lat0 + side * 2.5); }
      else if (npc === 'officials') { add(mk('rich'), 0, lat0); add(mk('soldier'), 1, lat0 + 1.4); }
      else { add(mk('plain'), 0, lat0); if (ev.id === 'lost_pilgrims') { add(mk('plain', 'latin'), .9, lat0 + side * 1.1); add(mk('monk', 'latin'), -.8, lat0 + side * 1.4); } else add(an('donkey', true), 1.6, lat0 + side * 1.6); }
    }
    enc = e; place(0); E().next = 9999; E().seq = (E().seq || 0) + 1; emit('encounter.spawn:' + ev.id, { kind, n: e.n || e.members.length });
    return true;
  }
  // members stand around the group's anchor; movers walk the road towards you
  function anchor() {
    const P = W.P; const i = Math.floor(enc.pi), f = enc.pi - i; const j = clamp(i + 1, 0, P.X.length - 1);
    if (P.E[j] !== enc.edge) return [P.X[i], P.Z[i]];
    return [lerp(P.X[i], P.X[j], f), lerp(P.Z[i], P.Z[j], f)];
  }
  function place(dt) {
    const e = enc; const [ax, az] = anchor(); const [tx, tz] = tangentAt(Math.floor(e.pi)); const hx = -tx * e.dir, hz = -tz * e.dir; // heading: towards the player
    const nx = -hz, nz = hx;
    e.x = ax; e.z = az;
    for (const m of e.members) {
      if (m.free) continue;
      const x = ax + hx * m.along + nx * m.lat, z = az + hz * m.along + nz * m.lat; m.x = x; m.z = z;
      m.o.position.set(x, W.walkHeight(x, z), z);
      const face = e.moving && e.state === 'wait' && !e.parked ? Math.atan2(hx, hz) : Math.atan2(H.player.x - x, H.player.z - z);
      m.o.rotation.y = face;
      if (dt && J().animate) J().animate(m.o, e.moving && !e.parked ? 2.4 : 0, dt);
    }
    if (e.label) { e.label.position.set(ax + nx * (e.ambush ? e.side * 11 : 0), W.walkHeight(ax, az) + 4.2, az + nz * (e.ambush ? e.side * 11 : 0)); }
  }
  function despawn() { showPrompt(''); if (!enc) return; H.scene.remove(enc.g); if (enc.label) H.scene.remove(enc.label); enc = null; E().next = rr(55, 120); }

  // ---------------------------------------------------------------- the road tick: spot, notice, avoid
  let promptEl = null, tickT = 0;
  function showPrompt(html) { if (!promptEl) return; if (!html) { promptEl.classList.remove('show'); return; } promptEl.innerHTML = html; promptEl.classList.add('show'); }
  function canSpawnNow() {
    if (H.adm && H.adm.noEvents) return false;
    if (H.getCity() || (H.inCamp && H.inCamp()) || J().ui || J().voy || ui || F.on) return false;
    if (document.getElementById('pause') && document.getElementById('pause').classList.contains('show')) return false;
    return true;
  }
  function roadTick(dt) {
    const s = S(), c = E();
    if (!enc) {
      if (!canSpawnNow()) return;
      if (H.player.moving) c.next -= dt; if (c.next <= 0) { if (!spawn()) c.next = 8; }
      return;
    }
    const e = enc; const p = H.player; const d = Math.hypot(e.x - p.x, e.z - p.z);
    const night = H.cvNight && H.cvNight(), golden = H.cvGolden && H.cvGolden();
    if (d > 420) { if (!e.met && e.spotted && e.state === 'wait') emit('encounter.avoided:' + e.id); despawn(); return; }
    if (H.getCity() || (H.inCamp && H.inCamp())) { if (e.state !== 'fight') { despawn(); } return; }
    // movers come down the road; they stop when they meet you or reach the end of the road
    if (e.moving && e.state === 'wait' && !e.parked && !ui) {
      const sp = e.riders ? 3.6 : 2.6; const P = W.P; const i = Math.floor(e.pi); const j = i - e.dir; const seg = Math.hypot(P.X[clamp(j, 0, P.X.length - 1)] - P.X[i], P.Z[clamp(j, 0, P.X.length - 1)] - P.Z[i]) || 1;
      const ni = e.pi - e.dir * sp * dt / seg; if (P.E[Math.floor(ni)] !== e.edge || P.E[Math.floor(ni) + 1] !== e.edge) e.parked = true; else e.pi = ni;
      if (d < 7) e.parked = true;
    }
    if (e.state === 'wait' || e.state === 'gone') place(dt);
    if (e.state === 'gone') { if (d > 160) despawn(); return; }
    if (e.state === 'leave') { leaveTick(dt); return; }
    if (e.state !== 'wait') return;
    if (e.label) e.label.visible = d > 28;
    // you see them
    const q = W.pathQuery(p.x, p.z); const offRoad = q.i < 0 || q.d > 22;
    const high = W.walkHeight(p.x, p.z) - W.walkHeight(e.x, e.z) > 12;
    let spotR = (night ? 55 : golden ? 120 : 160) * (high ? 1.3 : 1) * (e.ambush ? 0.62 : 1);
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw); const ang = Math.acos(clamp(((e.x - p.x) * fx + (e.z - p.z) * fz) / (d || 1), -1, 1));
    e.losT = (e.losT || 0) - dt;
    if (!e.spotted && d < spotR && (ang < 0.95 || d < 30) && e.losT <= 0 && (e.losT = 0.3, d < 30 || sightLine(p, e))) {
      e.spotted = true; const t = SPOT_TEXT[e.kind === 'hostile' && e.riders ? 'hostileRiders' : e.kind];
      const extra = e.kind === 'hostile' ? ` You count ${e.n}.` : '';
      H.showToast(t[0], t[1] + extra, 'On the road'); emit('encounter.spotted:' + e.id, { kind: e.kind, d: Math.round(d) });
      e.label = J().textSprite(LABEL[e.kind]); e.label.scale.set(6.8, 1.7, 1); e.label.material.depthTest = false; e.label.renderOrder = 10; H.scene.add(e.label); place(0);
    }
    // they see you
    let noticeR = night ? 32 : 72; if (offRoad) noticeR *= 0.5; if (e.kind === 'authority') noticeR *= 1.25;
    if (e.kind === 'hostile' || e.kind === 'authority') {
      if (!e.noticed && d < noticeR) {
        e.noticed = true; emit('encounter.noticed:' + e.id, { spottedFirst: e.spotted });
        if (e.kind === 'hostile') {
          if (!e.spotted) { e.ambushed = true; e.spotted = true; surround(); openParley(e); return; } // they saw you first
          H.showToast('They have seen you', `The ${e.riders ? 'riders turn' : 'men get up'} and come towards you.`, 'On the road');
          for (const m of e.members) if (m.foe) { m.free = true; } e.state = 'approach';
        } else { H.showToast('They have seen you', 'A soldier waves you over and calls out. If you walk on, they will not chase you, but they will remember.', 'On the road'); }
      }
      if (e.kind === 'authority' && e.noticed && !e.met && d < 14) { openParley(e); return; }
      if (e.kind === 'authority' && e.noticed && !e.met && !e.evaded && d > 95 && passed(e)) { e.evaded = true; s.rep = Math.max(0, s.rep - 2); emit('encounter.evaded:' + e.id); H.showToast('Past the post', 'They shout after you, but no one follows. Word gets around that you dodge the tolls (−2 reputation).', 'On the road'); e.state = 'gone'; }
    } else {
      // friendly: walk up and press E
      const near = d < 7.5 || e.members.some(m => Math.hypot(m.x - p.x, m.z - p.z) < 4);
      if (near !== !!e.talkable) showPrompt(near ? `<b>E</b> Talk${e.kind === 'trader' ? ' to the travellers' : ''}` : ''); e.talkable = near;
      if (!e.spotted && d < 14) { e.spotted = true; }
    }
    if (e.spotted && !e.met && passed(e) && d > 110) { if (e.kind !== 'trader') emit('encounter.avoided:' + e.id); H.showToast('Behind you', e.kind === 'hostile' ? 'You have gone round them. They never saw you.' : 'You leave them behind.', 'On the road'); e.state = 'gone'; showPrompt(''); }
  }
  function sightLine(p, e) { // the hills hide them: sample the ground between your eye and their heads
    const ty = W.walkHeight(e.x, e.z) + 1.6; for (let k = 1; k < 10; k++) { const t = k / 10; const x = lerp(p.x, e.x, t), z = lerp(p.z, e.z, t); if (W.height(x, z) > lerp(p.y, ty, t) + 0.3) return false; } return true;
  }
  function passed(e) { // you are past them along the road
    const p = H.player; const [tx, tz] = tangentAt(Math.floor(e.pi)); const hx = tx * e.dir, hz = tz * e.dir; return (p.x - e.x) * hx + (p.z - e.z) * hz > 20;
  }
  function approachTick(dt) { // hostile men walk at you; parley when they are close
    const e = enc, p = H.player; let closest = 1e9;
    for (const m of e.members) {
      if (!m.foe) continue; const dx = p.x - m.x, dz = p.z - m.z, d = Math.hypot(dx, dz); closest = Math.min(closest, d);
      if (d > 6) { const sp = e.riders ? 5.6 : 4.6; m.x += dx / d * sp * dt; m.z += dz / d * sp * dt; J().animate(m.o, sp * .6, dt); }
      m.o.position.set(m.x, W.walkHeight(m.x, m.z), m.z); m.o.rotation.y = Math.atan2(dx, dz);
    }
    if (enc.label) H.scene.remove(enc.label), enc.label = null;
    if (closest < 11) openParley(e);
    else if (closest > 130) { e.state = 'gone'; for (const m of e.members) m.free = false; emit('encounter.outran:' + e.id); H.showToast('Out of reach', 'You have left them behind. They turn back to wait for easier prey.', 'On the road'); }
  }
  function surround() { // ambushed: they step out around you
    const p = H.player; const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw); let k = 0; const n = enc.members.filter(m => m.foe).length;
    for (const m of enc.members) { if (!m.foe) continue; const a = Math.atan2(fx, fz) + (k / Math.max(1, n - 1) - .5) * 2.4 + (k % 2 ? Math.PI * .15 : 0); const r = 7 + (k % 2) * 2; m.free = true; m.x = p.x + Math.sin(a) * r; m.z = p.z + Math.cos(a) * r; m.o.position.set(m.x, W.walkHeight(m.x, m.z), m.z); m.o.rotation.y = Math.atan2(p.x - m.x, p.z - m.z); k++; }
    if (enc.label) { H.scene.remove(enc.label); enc.label = null; }
  }
  function leaveTick(dt) { // after a peaceful parley, hostile men melt away off the road
    const e = enc, p = H.player; let far = true;
    for (const m of e.members) { if (!m.foe) continue; m.free = true; const dx = m.x - p.x, dz = m.z - p.z, d = Math.hypot(dx, dz) || 1; m.x += (dx / d) * 4 * dt + e.nx * e.side * 2 * dt; m.z += (dz / d) * 4 * dt + e.nz * e.side * 2 * dt; m.o.position.set(m.x, W.walkHeight(m.x, m.z), m.z); m.o.rotation.y = Math.atan2(dx, dz); J().animate(m.o, 2.5, dt); if (d < 90) far = false; }
    if (far) despawn();
  }

  // ---------------------------------------------------------------- parley: the card, with the ladder's choices
  let ui = null, ov = null, panel = null, snapPending = 0; const snapCv = document.createElement('canvas'); snapCv.width = 640; snapCv.height = 300;
  const FIGHT_RE = /fight|defend|form a circle/i, FLEE_RE = /flee|run for|push for the nearest|outrun/i;
  function visibleWealth(X) { const s = S(); return (X.cargo || 0) + s.coins * 0.5; }
  function bribeFor(X) { return Math.max(8, Math.round(6 + visibleWealth(X) * 0.07)); }
  function buildChoices(e) {
    const { ev, X, kind } = e; const s = S(); const out = [];
    for (const c of ev.choices) {
      if (kind === 'hostile' && FLEE_RE.test(c.t)) continue;
      if (kind === 'hostile' && FIGHT_RE.test(c.t)) continue;
      out.push({ t: c.t, card: c });
    }
    if (kind === 'hostile') {
      const b = Math.round(bribeFor(X) * (e.angry ? 1.5 : 1));
      if (!e.triedPay) out.unshift({ t: `Offer them silver (${fmt(b)} ${cur()})`, why: 'They judge the price by how much you look worth robbing.', req: () => s.coins >= b, act: 'pay', amt: b });
      if (!e.triedTalk) { const pz = s.paiza && X.realm && REALMS[X.realm] && REALMS[X.realm].mongol; const p = clamp(0.15 + s.rep * 0.006 + (pz ? 0.3 : 0) - (e.ambushed ? 0.08 : 0), .05, .9); out.push({ t: 'Talk your way past', p, why: `Depends on your reputation (${Math.round(s.rep)})${pz ? ' and your paiza' : ''}`, act: 'talk' }); }
      if (!e.triedBluff) { const p = (H.cvNight && H.cvNight() ? 0.5 : 0.38) - (e.ambushed ? 0.1 : 0); out.push({ t: pick(['Tell them a Mamluk patrol is an hour behind you', 'Say the caravan behind you has twenty guards', 'Show them a seal and claim the emir\'s protection']), p, why: 'If they don\'t believe you, there is no more talking', act: 'bluff' }); }
      const fp = fleeChance(e, false), fp2 = fleeChance(e, true);
      out.push({ t: 'Run for it', p: fp, why: S().mount !== 'foot' ? 'You are mounted' : 'On foot, with your animals', act: 'flee' });
      if (Object.keys(s.cargo).some(g => s.cargo[g] > 0)) out.push({ t: 'Cut a load loose and run', p: fp2, why: 'They stop for the load; you lose it', act: 'flee', drop: true });
      const fc = ev.choices.find(c => FIGHT_RE.test(c.t)); const nf = e.members.filter(m => m.foe).length;
      out.push({ t: fc ? fc.t : 'Fight', fightCard: fc, act: 'fight', why: `A real fight: ${nf} of them. Click to strike, 1 and 2 to switch weapons.` });
    }
    return out;
  }
  function fleeChance(e, drop) { const s = S(); let p = 0.28 + (s.mount === 'horse' ? 0.35 : s.mount !== 'foot' ? 0.18 : 0) + (drop ? 0.25 : 0) - (e.ambushed ? 0.15 : 0) - (e.riders ? 0.15 : 0) - Math.min(0.15, s.packCount() * 0.03); return clamp(p, 0.05, 0.92); }
  function openParley(e) {
    if (e !== enc && !e.noSpawn) return; ui = 'parley'; e.met = true; e.state = 'parley'; showPrompt('');
    if (!e.noSpawn) { const s = S(); s.events++; if (e.ev.once) s.usedOnce[e.ev.id] = 1; E().n++; }
    else { const s = S(); s.events++; if (e.ev.once) s.usedOnce[e.ev.id] = 1; }
    emit('parley.open:' + e.id, { kind: e.kind, ambushed: !!e.ambushed });
    for (const k in H.keys) H.keys[k] = false; H.player.auto = false;
    if (!e.noSpawn) { const p = H.player; let bx = 0, bz = 0, n = 0; for (const m of e.members) { bx += m.x; bz += m.z; n++; } if (n) { const yaw = Math.atan2(-(bx / n - p.x), -(bz / n - p.z)); p.yaw = yaw; p.pitch = -0.05; } }
    cur_ = e; e.choices = buildChoices(e); snapPending = e.noSpawn ? 0 : 2; if (!snapPending) showPanel(false);
  }
  let cur_ = null;
  { const o = H.postRender; H.postRender = () => { if (o) o(); if (!snapPending) return; if (--snapPending > 0) return;
    const src = H.renderer.domElement; const g = snapCv.getContext('2d'); const sw = src.width, sh = src.height; const ar = snapCv.width / snapCv.height; let cw = sw, chh = sw / ar; if (chh > sh) { chh = sh; cw = sh * ar; }
    try { g.drawImage(src, (sw - cw) / 2, (sh - chh) / 2 - sh * 0.05, cw, chh, 0, 0, snapCv.width, snapCv.height); } catch (err) { }
    showPanel(true); }; }
  const pct = p => Math.round(clamp(p, .03, .97) * 100) + '%';
  function showPanel(img) {
    const e = cur_; const s = S(); if (document.pointerLockElement) document.exitPointerLock(); H.setPauseWanted(false);
    const txt = typeof e.ev.text === 'function' ? e.ev.text(s, e.X) : e.ev.text;
    const pre = e.ambushed ? '<p class="mx-dim"><b>They saw you first.</b> There is no going round them now.</p>' : e.kind === 'hostile' && e.spotted ? '<p class="mx-dim">You saw them coming, and chose to meet them.</p>' : '';
    let ch = '';
    e.choices.forEach((c, i) => {
      const okReq = c.req ? c.req(s) : (c.card && c.card.req ? c.card.req(s, e.X) : true);
      const pr = c.p !== undefined ? c.p : (c.card && c.card.p ? c.card.p(s, e.X) : null);
      const why = c.why || (c.card && c.card.why ? c.card.why(s, e.X) : '');
      ch += `<button class="mx-choice" data-enc="${i}" ${okReq ? '' : 'disabled'}><span>${c.t}</span>${pr !== null && pr !== undefined ? `<em>${pct(pr)} chance${why ? ' · ' + why : ''}</em>` : why ? `<em>${why}</em>` : ''}${okReq ? '' : '<em>Not possible</em>'}</button>`;
    });
    panel.className = 'mx-panel evt';
    panel.innerHTML = `${img ? `<div class="mx-evimg"><img src="${snapCv.toDataURL('image/jpeg', .85)}"><div class="mx-evt">${e.ev.title}</div></div>` : `<div class="mx-evbody" style="padding-bottom:0"><div class="mx-t">${e.ev.title}</div></div>`}<div class="mx-evbody">${pre}<p>${txt}</p><div class="mx-choices">${ch}</div></div>`;
    ov.classList.add('show');
  }
  function result(title, html, then) {
    panel.querySelector('.mx-evbody:last-child').innerHTML = `<p class="mx-dim">${title}</p><p>${html}</p><button class="mx-big" data-enc="done">Continue</button>`;
    cur_.after = then || 'done'; J().dropOverflow(); J().rebuildCaravan(); J().hud();
  }
  function choose(i) {
    const e = cur_; const c = e.choices[i]; const s = S(); const M = J().M; if (!c) return;
    if (c.req && !c.req(s)) return; if (c.card && c.card.req && !c.card.req(s, e.X)) return;
    const ok = p => rnd() < clamp(p, .03, .97);
    if (c.act === 'fight') { emit('parley.fight:' + e.id); e.fightCard = c.fightCard; closePanel(); startFight(e); return; }
    if (c.act === 'pay') { e.triedPay = true; s.coins -= c.amt; emit('parley.pay:' + e.id, { amt: c.amt }); s.rep = Math.max(0, s.rep - 1); result(c.t, `Their leader weighs the purse in his hand, spits, and waves his men off the road. You go on ${fmt(c.amt)} ${cur()} lighter.`, 'leave'); return; }
    if (c.act === 'talk') { e.triedTalk = true; const y = ok(c.p); emit('parley.talk:' + (y ? 'ok' : 'fail'), { id: e.id });
      if (y) { M.rep(1); result(c.t + ' — <b class="mx-ok">it works</b>', pick(['You talk about the road, the price of bread and the emir\'s new taxes, and somewhere in it they decide you are not worth the trouble. They let you pass.', 'One of them knows a man you traded with in Acre. After that it is all handshakes, and they even tell you which well ahead is sweet.', 'You speak to the leader as an equal and offer him nothing. He laughs and stands aside.']), 'leave'); }
      else { e.angry = true; e.choices = buildChoices(e); result(c.t + ' — <b class="mx-bad">it fails</b>', 'They hear you out and laugh. "Pretty words. Now the silver." The price has gone up.', 'again'); } return; }
    if (c.act === 'bluff') { e.triedBluff = true; e.triedTalk = true; e.triedPay = true; const y = ok(c.p); emit('parley.bluff:' + (y ? 'ok' : 'fail'), { id: e.id });
      if (y) { result(c.t + ' — <b class="mx-ok">they believe you</b>', 'Glances pass between them. Nobody wants to be caught on an open road by the Sultan\'s horsemen. They melt away into the rocks.', 'leave'); }
      else { e.choices = buildChoices(e).filter(x => x.act === 'flee' || x.act === 'fight'); result(c.t + ' — <b class="mx-bad">they don\'t believe you</b>', '"Liar." Their leader draws. There is no more talking.', 'again'); } return; }
    if (c.act === 'flee') { const y = ok(c.p); emit('flee.' + (y ? 'ok' : 'fail'), { id: e.id, drop: !!c.drop });
      let lost = ''; if (c.drop) { const g = Object.keys(s.cargo).filter(g => !GOOD[g].quest && s.cargo[g] > 0).sort((a, b) => GOOD[b].base - GOOD[a].base)[0]; if (g) { const n = Math.max(1, Math.round(s.cargo[g] * .5)); s.cargo[g] -= n; if (!s.cargo[g]) { delete s.cargo[g]; delete s.basis[g]; } lost = ` You cut loose ${n} ${GOOD[g].unit}${n > 1 ? 's' : ''} of ${J().lcName(GOOD[g].name)} and leave it in the road.`; } }
      const cv = s.cv; if (cv) cv.fat = Math.max(0, cv.fat - 0.12);
      if (y) { result(c.t + ' — <b class="mx-ok">you get away</b>', `You drive the animals off the road at a run and don't stop until the men are out of sight.${lost} The run has cost you strength.`, 'flee'); }
      else { result(c.t + ' — <b class="mx-bad">they catch you</b>', `They are faster than you.${lost} You have to fight.`, 'fightNow'); }
      return; }
    // the card's own choice (a toll, a trade, a kindness)
    const cc = c.card; const pr = cc.p ? clamp(cc.p(s, e.X), .03, .97) : 1; const y = rnd() < pr;
    const res = y ? cc.ok(s, e.X, M) : (cc.bad ? cc.bad(s, e.X, M) : cc.ok(s, e.X, M)); emit('encounter.choice:' + e.id, { t: cc.t, ok: y });
    s.coins = Math.max(0, s.coins); s.rep = clamp(s.rep, 0, 100);
    result(cc.t + (cc.p ? (y ? ' — <b class="mx-ok">success</b>' : ' — <b class="mx-bad">failure</b>') : ''), res, e.kind === 'hostile' ? 'leave' : 'done');
  }
  function after() {
    const e = cur_; const how = e.after;
    if (how === 'again') { showPanel(!e.noSpawn); return; }
    closePanel();
    if (how === 'fightNow') { startFight(e, true); return; }
    if (e.noSpawn) { E().next = rr(55, 120); cur_ = null; J().save(); return; }
    if (how === 'leave') { e.state = 'leave'; }
    else if (how === 'flee') { e.state = 'gone'; for (const m of e.members) m.free = false; const p = H.player; const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw); p.x -= fx * 40; p.z -= fz * 40; p.y = W.walkHeight(p.x, p.z) + 1.7; }
    else { e.state = 'gone'; e.parked = false; }
    cur_ = null; J().save();
  }
  function closePanel() { ui = null; ov.classList.remove('show'); panel.innerHTML = ''; H.setPauseWanted(true); H.tryLock(); }

  // ---------------------------------------------------------------- the fight, in the world
  const WP = {
    dagger: { name: 'Dagger', melee: true, reach: 1.9, swing: .22 },
    sword: { name: 'Arming sword', melee: true, reach: 2.9, swing: .3 },
    sling: { name: 'Sling', ranged: true, speed: 34, grav: 9, cool: 1.05, ammo: null },
    bow: { name: 'Simple bow', ranged: true, speed: 62, grav: 5, cool: .8, ammo: 'arrows' },
  };
  const F = { on: false, foes: [], shots: [], fx: [], hp: 3, max: 3, inv: 0, swing: -1, swingHit: false, cool: 0, slot: 'weapon', lostHp: 0, t: 0, enc: null, vm: {}, bob: 0 };
  let hudEl = null, flashEl = null, fadeEl = null, xEl = null;
  function weaponKey() { const s = S(); return s.arms[F.slot] || (F.slot === 'weapon' ? 'dagger' : 'sling'); }
  function startFight(e, caught) {
    const s = S(); F.on = true; F.enc = e; F.foes.length = 0; F.t = 0; F.max = 3 + (s.arms.armour ? 1 : 0); F.hp = F.max; F.inv = 0; F.swing = -1; F.cool = 0; F.lostHp = 0; F.slot = 'weapon'; F.won = false;
    e.state = 'fight'; if (e.label) { H.scene.remove(e.label); e.label = null; }
    const p = H.player;
    for (const m of e.members) {
      if (!m.foe) continue; const T = TYPES[m.type];
      F.foes.push({ m, o: m.o, u: m.o.userData, type: m.type, T, x: m.x, z: m.z, yaw: m.o.rotation.y, st: 'hunt', t: rr(.1, .9), hp: T.hp, shield: T.shield || 0, ph: rnd() * TAU, mv: 0, rad: .42 * T.scale, speed: T.speed * rr(.92, 1.08), flinch: 0, side: rnd() < .5 ? -1 : 1, down: 0 });
    }
    if (caught) for (const f of F.foes) { const d = Math.hypot(f.x - p.x, f.z - p.z); if (d > 6) { f.x = p.x + (f.x - p.x) / d * 5; f.z = p.z + (f.z - p.z) / d * 5; } }
    E().fights++; emit('combat.start:road', { id: e.id, n: F.foes.length, caught: !!caught });
    buildViewModels(); hudEl.style.display = 'block'; xEl.style.display = 'block'; hud();
    const hintTxt = `Click to strike. <b>1</b> ${WP[s.arms.weapon || 'dagger'].name}, <b>2</b> ${WP[s.arms.ranged || 'sling'].name}. Run 80 paces to break away.`;
    H.showToast('Fight!', hintTxt.replace(/<\/?b>/g, ''), `${F.foes.length} against you`);
    H.tryLock();
  }
  function buildViewModels() {
    if (F.vm.built) return; F.vm.built = true; const cam = H.camera; if (!cam.parent) H.scene.add(cam);
    const skin = 0xc48a5c; const mk = () => { const g = new THREE.Group(); cam.add(g); g.visible = false; return g; };
    const nos = g => g.traverse(o => { o.castShadow = false; });
    const sw = F.vm.sword = mk(); part(sw, .035, .2, .035, 0x3a2a1c, 0, -.02, 0); part(sw, .2, .03, .05, 0xc9a44a, 0, .1, 0); part(sw, .05, .85, .014, 0xd4d8dc, 0, .54, 0); part(sw, .05, .05, .05, 0xc9a44a, 0, -.14, 0); part(sw, .09, .1, .1, skin, 0, 0, 0); nos(sw);
    const dg = F.vm.dagger = mk(); part(dg, .03, .14, .03, 0x3a2a1c, 0, -.02, 0); part(dg, .12, .025, .04, 0x8a8e94, 0, .07, 0); part(dg, .04, .34, .012, 0xd4d8dc, 0, .26, 0); part(dg, .09, .1, .1, skin, 0, 0, 0); nos(dg);
    const b = F.vm.bow = mk(); part(b, .028, .5, .035, 0x6a4a2a, 0, 0, 0); for (const sg of [-1, 1]) { const t = part(b, .024, .3, .03, 0x6a4a2a, 0, sg * .37, .05); t.rotation.x = sg * .4; }
    part(b, .006, .96, .006, 0xe8dcc0, 0, 0, .13); part(b, .08, .1, .09, skin, 0, 0, 0); const a = F.vm.arrow = new THREE.Group(); b.add(a); part(a, .014, .014, .8, 0x6a4a2a, .04, .03, -.22); part(a, .03, .03, .06, 0x8a8e94, .04, .03, -.64); nos(b);
    const sl = F.vm.sling = mk(); part(sl, .06, .07, .07, skin, 0, 0, 0); part(sl, .008, .3, .008, 0xc8b890, -.015, -.16, 0); part(sl, .008, .3, .008, 0xc8b890, .015, -.16, 0); F.vm.pouch = part(sl, .07, .04, .05, 0x6a4a2a, 0, -.32, 0); F.vm.stone = part(sl, .04, .04, .04, 0x8a8680, 0, -.3, 0); nos(sl);
  }
  function updViewModel(dt) {
    const k = weaponKey(); for (const w of ['sword', 'dagger', 'bow', 'sling']) if (F.vm[w]) F.vm[w].visible = F.on && w === k;
    if (!F.on) return; const bob = Math.sin(F.bob) * .012, bob2 = Math.abs(Math.cos(F.bob)) * .012; const s = S();
    if (k === 'sword' || k === 'dagger') {
      const g = F.vm[k]; const sv = F.swing; const L = k === 'dagger' ? .7 : 1;
      if (sv < 0) { g.position.set(.34 + bob, -.36 + bob2, -.55); g.rotation.set(-.35, 0, -.3); }
      else { const e = sv < .6 ? sv / .6 : 1, back = sv < .6 ? 0 : (sv - .6) / .4; const q = e * e * (3 - 2 * e) * (1 - back); g.position.set(lerp(.34, -.2 * L, q), lerp(-.36, -.42, q) + Math.sin(q * Math.PI) * .12, lerp(-.55, -.62, q)); g.rotation.set(lerp(-.35, -1.25, q), 0, lerp(-.3, 1.5, q)); }
    } else if (k === 'bow') {
      const g = F.vm.bow; const has = s.arrows > 0; const j = F.swing >= 0 ? Math.sin(F.swing * Math.PI) : 0;
      g.position.set(has ? -.15 + bob : .25, -.2 + bob2 - j * .03, -.6); g.rotation.set(0, 0, has ? .12 : .5); F.vm.arrow.visible = F.cool <= 0 && has;
    } else {
      const g = F.vm.sling; const ready = F.cool <= 0; const j = F.swing >= 0 ? F.swing : 0;
      g.position.set(.26 + bob, -.1 + bob2 + (ready ? 0 : -.08), -.62); g.rotation.set(j > 0 ? -j * 6.5 : 0, 0, -.15); F.vm.stone.visible = ready;
    }
  }
  function hud() {
    if (!hudEl) return; const s = S(); const k = weaponKey(); const w = WP[k];
    let h = '<div class="enc-hearts">'; for (let i = 0; i < F.max; i++) h += `<span class="${i < F.hp ? 'on' : ''}">♥</span>`; h += '</div>';
    h += `<div class="enc-w">${F.slot === 'weapon' ? '<b>1</b>' : '1'} ${WP[s.arms.weapon || 'dagger'].name} · ${F.slot === 'ranged' ? '<b>2</b>' : '2'} ${WP[s.arms.ranged || 'sling'].name}${k === 'bow' ? ` (${s.arrows} arrows)` : ''}</div>`;
    const left = F.foes.filter(f => !f.down).length; h += `<div class="enc-n">${left} standing${s.wounds ? ` · <span class="enc-wd">${s.wounds} wound${s.wounds > 1 ? 's' : ''}</span>` : ''}</div>`;
    hudEl.innerHTML = h;
  }
  function attack() {
    if (!F.on || F.swing >= 0 || ui) return; const s = S(); const k = weaponKey(); const w = WP[k]; const p = H.player;
    if (w.ranged) {
      if (F.cool > 0) return; if (w.ammo === 'arrows') { if (s.arrows <= 0) { H.showToast('No arrows', 'Press 1 for your hand weapon.', 'Bow'); return; } s.arrows--; }
      F.swing = 0; F.melee = false;
      const spread = 0.012 + 0.012 * (s.wounds || 0) + (k === 'sling' ? 0.018 : 0);
      const cp = Math.cos(p.pitch), fx = -Math.sin(p.yaw) * cp, fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * cp, rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
      const ox = p.x + fx * .5 + rx * .14, oy = p.y - .1 + fy * .5, oz = p.z + fz * .5 + rz * .14;
      const dx = fx + rr(-spread, spread), dy = fy + rr(-spread, spread) * .6 + (k === 'sling' ? 0.05 : 0.02), dz = fz + rr(-spread, spread); const l = Math.hypot(dx, dy, dz);
      addShot('p', k === 'bow' ? 'arrow' : 'stone', ox, oy, oz, dx / l * w.speed, dy / l * w.speed, dz / l * w.speed, w.grav);
      F.cool = w.cool * (1 + 0.08 * (s.wounds || 0)); emit('combat.shot:' + k); hud(); return;
    }
    F.swing = 0; F.swingHit = false; F.melee = true; emit('combat.swing:' + k);
  }
  function meleeHit() {
    const k = weaponKey(); const w = WP[k]; const p = H.player; const py = W.walkHeight(p.x, p.z);
    for (const f of F.foes) {
      if (f.down) continue; const dx = f.x - p.x, dz = f.z - p.z, d = Math.hypot(dx, dz); if (d > w.reach + f.rad) continue; if (Math.abs(W.walkHeight(f.x, f.z) - py) > 1.6) continue;
      const fa = Math.atan2(-dx, -dz); const df = Math.abs(((fa - p.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI);
      if (df < 1.0 || d < 1) { const r = hitFoe(f, 1, dx, dz, false); burst(f.x - dx / d * .3, W.walkHeight(f.x, f.z) + 1.2, f.z - dz / d * .3, r === 'block' ? 0xfff2d0 : 0xa3321f, 7); }
    }
  }
  function hitFoe(f, dmg, ix, iz, proj) {
    const l = Math.hypot(ix, iz) || 1; ix /= l; iz /= l;
    if (f.shield > 0) { const facing = -(Math.sin(f.yaw) * ix + Math.cos(f.yaw) * iz); if (facing > .35) { f.shield -= proj ? 1 : 2; f.flinch = .4; f.x += ix * .4; f.z += iz * .4; if (f.shield <= 0) { f.shield = 0; if (f.u.shield) f.u.shield.visible = false; f.st = 'recover'; f.t = .7; } emit('combat.block'); return 'block'; } }
    f.hp -= dmg; emit('combat.hit', { type: f.type });
    if (f.hp > 0) { f.flinch = .4; f.st = 'recover'; f.t = .5; f.x += ix * .7; f.z += iz * .7; return 'hit'; }
    f.down = 1e-3; f.fallYaw = Math.atan2(ix, iz); emit('combat.kill', { type: f.type }); hud(); return 'kill';
  }
  function hurtPlayer() {
    if (F.inv > 0 || !F.on) return false; F.hp--; F.lostHp++; F.inv = .9; flashEl.style.opacity = .85; emit('combat.playerHurt', { hp: F.hp }); hud();
    if (F.hp <= 0) endFight('lost'); return true;
  }
  const turnTo = (a, b, m) => { let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + clamp(d, -m, m); };
  function moveFoe(f, dx, dz, sp, g) { f.x += dx * sp * g; f.z += dz * sp * g; f.mv = sp; if (H.resolveCollisions) H.resolveCollisions(f); }
  function updFoe(f, g) {
    const T = f.T; const p = H.player; const fy = W.walkHeight(f.x, f.z);
    if (f.down) { f.down += g; const k = clamp(f.down / .45, 0, 1); f.o.position.set(f.x, fy + .1 * k, f.z); f.o.rotation.set(-1.5 * k * k, f.yaw, 0, 'YXZ'); return; }
    const dx = p.x - f.x, dz = p.z - f.z, dist = Math.hypot(dx, dz) || 1e-3, ux = dx / dist, uz = dz / dist; f.mv = 0;
    if (f.flinch > 0) f.flinch -= g;
    f.yaw = turnTo(f.yaw, Math.atan2(dx, dz), (f.st === 'strike' ? 1.2 : 5) * g);
    if (f.type === 'archer') {
      if (f.st === 'hunt') { f.t -= g; if (f.t > 0) { } else if (dist < 10) moveFoe(f, -ux * .8 - uz * f.side * .6, -uz * .8 + ux * f.side * .6, f.speed * .8, g); else if (dist > T.range) moveFoe(f, ux, uz, f.speed, g); else { f.st = 'draw'; f.t = T.wind; } }
      else if (f.st === 'draw') { f.t -= g; if (dist < 5) f.st = 'hunt'; else if (f.t <= 0) { foeShoot(f); f.st = 'recover'; f.t = T.recover + rnd() * .6; } }
      else if (f.st === 'recover') { f.t -= g; if (dist < 9) moveFoe(f, -ux, -uz, f.speed * .7, g); if (f.t <= 0) { f.st = 'hunt'; f.t = 0; } }
    } else {
      if (f.st === 'hunt') { f.t -= g; if (f.t > 0) moveFoe(f, ux * .3 - uz * f.side, uz * .3 + ux * f.side, f.speed * .5, g); else if (dist > T.reach * .82) moveFoe(f, ux, uz, f.speed, g); else { f.st = 'wind'; f.t = f.t0 = T.wind; } }
      else if (f.st === 'wind') { f.t -= g; if (dist > T.reach + 1.6) { f.st = 'hunt'; f.t = 0; } else if (f.t <= 0) { f.st = 'strike'; f.t = .16; f.hit = false; } }
      else if (f.st === 'strike') {
        f.t -= g; if (dist > f.rad + .5) moveFoe(f, Math.sin(f.yaw), Math.cos(f.yaw), 5, g);
        if (!f.hit && f.t < .09) { f.hit = true; const fa = Math.abs(((Math.atan2(dx, dz) - f.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI); if (dist < T.reach + .45 && fa < 1.0 && Math.abs(fy - W.walkHeight(p.x, p.z)) < 1.6) hurtPlayer(); }
        if (f.t <= 0) { f.st = 'recover'; f.t = T.recover; }
      } else if (f.st === 'recover') { f.t -= g; if (f.t <= 0) { f.st = 'hunt'; f.t = rnd() < .3 ? rr(.3, .8) : 0; } }
    }
    // pose (the hero figure: legs and arms pivot at hip and shoulder)
    const u = f.u; f.o.position.set(f.x, fy, f.z); f.o.rotation.set(f.flinch > 0 ? -.25 * f.flinch / .4 : 0, f.yaw, 0, 'YXZ');
    if (f.mv > 0) f.ph += f.mv * g * 2.6; const sw = f.mv > 0 ? Math.sin(f.ph) * .65 : 0;
    if (u.legs) { u.legs[0].rotation.x = sw; u.legs[1].rotation.x = -sw; }
    if (u.arms) {
      if (f.type === 'archer') { const aim = f.st === 'draw'; u.arms[0].rotation.x = lerp(u.arms[0].rotation.x, aim ? -1.55 : -.35 - sw * .3, clamp(g * 10, 0, 1)); u.arms[1].rotation.x = lerp(u.arms[1].rotation.x, aim ? -1.3 + (1 - f.t / T.wind) * .5 : sw * .5, clamp(g * 10, 0, 1)); }
      else { let ar = -.35 + sw * .5; if (f.st === 'wind') ar = lerp(-.35, -2.7, clamp(1 - f.t / f.t0, 0, 1)); else if (f.st === 'strike') ar = lerp(-.4, -2.7, clamp(f.t / .16, 0, 1)); else if (f.st === 'recover') ar = -.4; u.arms[1].rotation.x = ar; u.arms[0].rotation.x = f.shield ? -.95 : -sw * .5; }
    }
  }
  function foeShoot(f) {
    const T = f.T, v = T.shot; const p = H.player; const fy = W.walkHeight(f.x, f.z);
    const ox = f.x + Math.sin(f.yaw) * .6, oy = fy + 1.42, oz = f.z + Math.cos(f.yaw) * .6;
    const tx = p.x, ty = p.y - .45, tz = p.z; const dx = tx - ox, dz = tz - oz, d = Math.hypot(dx, dz), t = d / v; const dy = ty - oy + .5 * 2 * t * t;
    const l = Math.hypot(dx, dy, dz); const sp = .03;
    addShot('e', 'arrow', ox, oy, oz, (dx / l + rr(-sp, sp)) * v, (dy / l + rr(-sp, sp) * .5) * v, (dz / l + rr(-sp, sp)) * v, 2); emit('combat.foeShot');
  }
  function addShot(own, kind, x, y, z, vx, vy, vz, grav) {
    const g = new THREE.Group(); const red = own === 'e';
    if (kind === 'arrow') { part(g, .035, .035, .85, 0x6a4a2a, 0, 0, 0); part(g, .06, .06, .1, 0x8a8e94, 0, 0, .45); part(g, .1, .012, .16, red ? 0xa3321f : 0xf2ead8, 0, 0, -.38); part(g, .012, .1, .16, red ? 0xa3321f : 0xf2ead8, 0, 0, -.38); }
    else part(g, .07, .07, .07, 0x8a8680, 0, 0, 0);
    g.position.set(x, y, z); H.scene.add(g); const s = { g, own, kind, x, y, z, vx, vy, vz, grav, stuck: false, age: 0 }; F.shots.push(s); orient(s); return s;
  }
  const _v = new THREE.Vector3();
  function orient(s) { s.g.lookAt(_v.set(s.x + s.vx, s.y + s.vy, s.z + s.vz)); }
  function killShot(i) { H.scene.remove(F.shots[i].g); F.shots.splice(i, 1); }
  function updShots(g) {
    const p = H.player; const pf = W.walkHeight(p.x, p.z);
    for (let i = F.shots.length - 1; i >= 0; i--) {
      const s = F.shots[i];
      if (s.stuck) { s.age += g; if (s.pick && Math.hypot(s.x - p.x, s.z - p.z) < 1.5) { S().arrows++; hud(); killShot(i); } else if (s.age > 40 || (!s.pick && s.age > 8)) killShot(i); continue; }
      const px = s.x, py = s.y, pz = s.z; s.vy -= s.grav * g; s.x += s.vx * g; s.y += s.vy * g; s.z += s.vz * g; orient(s); s.g.position.set(s.x, s.y, s.z); s.age += g;
      const sx = s.x - px, sz = s.z - pz, sl2 = sx * sx + sz * sz || 1e-9; let done = false;
      if (s.own === 'p') {
        for (const f of F.foes) { if (f.down) continue;
          const u = clamp(((f.x - px) * sx + (f.z - pz) * sz) / sl2, 0, 1), cx = px + sx * u, cz = pz + sz * u, cy = py + (s.y - py) * u; const fy = W.walkHeight(f.x, f.z);
          if (Math.hypot(cx - f.x, cz - f.z) < f.rad + .1 && cy > fy && cy < fy + 1.85 * f.T.scale) { const head = cy - fy > 1.5 * f.T.scale; const r = hitFoe(f, head && s.kind === 'arrow' ? 2 : 1, s.vx, s.vz, true); burst(cx, cy, cz, r === 'block' ? 0xfff2d0 : 0xa3321f, 6); if (s.kind === 'arrow') { s.x = f.x + rr(-.4, .4); s.z = f.z + rr(-.4, .4); s.y = W.walkHeight(s.x, s.z) + .05; s.stuck = true; s.pick = true; s.age = 0; s.g.position.set(s.x, s.y, s.z); } else killShot(i); done = true; break; }
        }
      } else {
        const k = weaponKey(); const dp = Math.hypot(s.x - p.x, s.z - p.z);
        if (k === 'sword' && F.swing >= .1 && F.swing <= .75 && dp < 2.5) { const fa = Math.atan2(-(s.x - p.x), -(s.z - p.z)); const d = Math.abs(((fa - p.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI); if (d < 1.2) { burst(s.x, s.y, s.z, 0xfff2d0, 8); emit('combat.deflect'); killShot(i); continue; } }
        const u = clamp(((p.x - px) * sx + (p.z - pz) * sz) / sl2, 0, 1), cx = px + sx * u, cz = pz + sz * u, cy = py + (s.y - py) * u;
        if (Math.hypot(cx - p.x, cz - p.z) < .4 && cy > pf && cy < pf + 1.85) { if (hurtPlayer()) { killShot(i); done = true; } }
      }
      if (done) continue;
      const gy = W.walkHeight(s.x, s.z); if (s.y <= gy + .04) { if (s.own === 'p' && s.kind === 'arrow') { s.y = gy + .05; s.stuck = true; s.pick = true; s.age = 0; s.g.position.set(s.x, s.y, s.z); } else { s.stuck = true; s.pick = false; s.age = 0; } continue; }
      if (s.age > 6) killShot(i);
    }
  }
  function burst(x, y, z, hex, n) { for (let i = 0; i < n; i++) { const m = new THREE.Mesh(boxG, MAT(hex)); const s = rr(.04, .09); m.scale.setScalar(s); m.position.set(x, y, z); H.scene.add(m); F.fx.push({ m, vx: rr(-3, 3), vy: rr(1, 4), vz: rr(-3, 3), t: rr(.3, .7) }); } }
  function updFx(g) { for (let i = F.fx.length - 1; i >= 0; i--) { const s = F.fx[i]; s.t -= g; s.vy -= 9 * g; s.m.position.x += s.vx * g; s.m.position.y += s.vy * g; s.m.position.z += s.vz * g; if (s.t <= 0) { H.scene.remove(s.m); F.fx.splice(i, 1); } } }
  function separate() {
    const fs = F.foes.filter(f => !f.down);
    for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) { const a = fs[i], b = fs[j]; const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), r = a.rad + b.rad + .15; if (d < r && d > 1e-4) { const q = (r - d) / 2; a.x -= dx / d * q; a.z -= dz / d * q; b.x += dx / d * q; b.z += dz / d * q; } }
    const p = H.player; for (const f of fs) { const ox = p.x - f.x, oz = p.z - f.z, d = Math.hypot(ox, oz), r = f.rad + .4; if (d < r && d > 1e-4) { p.x = f.x + ox / d * r; p.z = f.z + oz / d * r; } }
  }
  function fightTick(dt) {
    if (document.getElementById('pause') && document.getElementById('pause').classList.contains('show')) return;
    if (ui) return;
    const g = dt; F.t += g; const p = H.player; if (p.moving) F.bob += dt * 10;
    if (F.inv > 0) F.inv -= g; if (F.cool > 0) F.cool -= g;
    flashEl.style.opacity = Math.max(0, (+flashEl.style.opacity || 0) - g * 1.6);
    if (F.swing >= 0) { const w = WP[weaponKey()]; F.swing += g / (F.melee ? w.swing * (1 + 0.08 * (S().wounds || 0)) : .25); if (F.melee && !F.swingHit && F.swing >= .35) { F.swingHit = true; meleeHit(); } if (F.swing >= 1) F.swing = -1; }
    for (const f of F.foes) updFoe(f, g); separate(); updShots(g); updFx(g); updViewModel(dt);
    if (!F.on) return;
    const up = F.foes.filter(f => !f.down);
    if (!up.length) { endFight('won'); return; }
    let near = 1e9; for (const f of up) near = Math.min(near, Math.hypot(f.x - p.x, f.z - p.z));
    if (near > 80) endFight('escaped');
  }
  async function endFight(how) {
    const e = F.enc; const s = S(); const M = J().M; F.on = false; updViewModel(0); hudEl.style.display = 'none'; xEl.style.display = 'none'; flashEl.style.opacity = 0;
    for (let i = F.shots.length - 1; i >= 0; i--) if (!F.shots[i].pick) killShot(i);
    const wounds = F.lostHp >= 2 ? 1 : 0;
    if (how === 'won') {
      E().won++; emit('combat.win', { id: e.id, hpLeft: F.hp });
      let txt = ''; const fc = e.fightCard; if (fc && fc.ok) { try { txt = fc.ok(s, e.X, M); } catch (err) { txt = ''; } } if (!txt) { M.rep(3); txt = `They break and run. On the leader you find ${M.coins(Math.round(15 + e.X.danger * 20))}.`; }
      if (wounds) { addWounds(1, 'fight'); txt += ' <span class="mx-warn">You took a cut in the fight: a light wound (−5% pace and a shakier aim until it heals with rest).</span>'; }
      const arrows = F.shots.filter(sh => sh.pick).length; if (arrows) txt += ` <span class="mx-dim">${arrows} of your arrows lie on the ground: walk over them to pick them up.</span>`;
      cur_ = e; ui = 'parley'; panel.className = 'mx-panel evt'; panel.innerHTML = `<div class="mx-evbody"><div class="mx-t">The fight is won</div></div><div class="mx-evbody"><p>${txt}</p><button class="mx-big" data-enc="done">Continue</button></div>`;
      if (document.pointerLockElement) document.exitPointerLock(); H.setPauseWanted(false); ov.classList.add('show'); e.after = 'gone';
      e.state = 'gone'; for (const m of e.members) m.free = true; e.bodiesT = 0;
      J().dropOverflow(); J().rebuildCaravan(); J().hud();
    } else if (how === 'escaped') {
      emit('combat.escape', { id: e.id }); let lost = '';
      if (s.packCount() > 0 && Object.keys(s.cargo).length) lost = ` While you ran, they cut the packs off your animals. ${M.loseGoodsFrac(0.25)}`;
      if (wounds) addWounds(1, 'fight');
      H.showToast('You broke away', `You run until they give up the chase.${lost.replace(/<[^>]+>/g, '')}`, 'The fight'); e.state = 'gone'; for (const m of e.members) m.free = true; J().hud(); J().save();
    } else {
      E().lost++; emit('combat.lose', { id: e.id });
      if (document.pointerLockElement) document.exitPointerLock(); H.setPauseWanted(false); ui = 'parley';
      fadeEl.classList.add('on'); await new Promise(r => setTimeout(r, 900));
      const lines = []; const coins = Math.round(s.coins * rr(.3, .5)); s.coins -= coins; lines.push(`They took ${fmt(coins)} ${cur()} from your purse.`);
      if (Object.keys(s.cargo).length) lines.push(M.loseGoodsFrac(rr(.25, .4)));
      if (s.packCount() > 0 && rnd() < .4) lines.push(M.loseAnimal());
      addWounds(2, 'beaten'); lines.push(`<span class="mx-warn">You are hurt: ${s.wounds} light wound${s.wounds > 1 ? 's' : ''}.</span> Each slows you a little and spoils your aim until rest heals it (a caravanserai or an inn heals faster).`);
      for (const m of e.members) H.scene.remove(m.o); despawnQuiet();
      if (H.wakeAtDawn) H.wakeAtDawn(); J().dropOverflow(); J().rebuildCaravan(); J().hud(); J().save();
      cur_ = { after: 'done', noSpawn: true }; panel.className = 'mx-panel evt';
      panel.innerHTML = `<div class="mx-evbody"><div class="mx-t">You come to at dawn</div></div><div class="mx-evbody"><p>The last thing you remember is the ground coming up to meet you. You wake in the grey light, stiff and bloodied, beside the road. They are long gone.</p><ul class="mx-list">${lines.map(l => `<li>${l}</li>`).join('')}</ul><p class="mx-dim">Half your strength has come back. The journey is saved.</p><button class="mx-big" data-enc="done">Get up</button></div>`;
      ov.classList.add('show'); fadeEl.classList.remove('on');
    }
  }
  function despawnQuiet() { if (!enc) return; H.scene.remove(enc.g); if (enc.label) H.scene.remove(enc.label); enc = null; E().next = rr(70, 130); }

  // ---------------------------------------------------------------- DOM, keys, mouse, frame
  function buildDom() {
    if (ov) return;
    ov = document.createElement('div'); ov.className = 'mx-ov'; ov.id = 'enc-ov'; panel = document.createElement('div'); panel.className = 'mx-panel evt'; ov.appendChild(panel); document.body.appendChild(ov);
    ov.addEventListener('click', ev => { const b = ev.target.closest('[data-enc]'); if (!b || b.disabled) return; const k = b.dataset.enc; if (k === 'done') after(); else choose(+k); });
    promptEl = document.createElement('div'); promptEl.className = 'mx-prompt'; promptEl.id = 'enc-prompt'; document.body.appendChild(promptEl);
    hudEl = document.createElement('div'); hudEl.id = 'enc-hud'; document.body.appendChild(hudEl);
    flashEl = document.createElement('div'); flashEl.id = 'enc-flash'; document.body.appendChild(flashEl); xEl = document.createElement('div'); xEl.id = 'enc-x'; document.body.appendChild(xEl);
    fadeEl = document.createElement('div'); fadeEl.id = 'enc-fade'; document.body.appendChild(fadeEl);
    const css = document.createElement('style'); css.textContent = `
      #enc-hud { position:fixed; left:50%; bottom:150px; transform:translateX(-50%); z-index:12; display:none; text-align:center; color:#fbeed5; font-family:"EB Garamond", Georgia, serif; text-shadow:0 1px 3px #000; pointer-events:none; }
      #enc-hud .enc-hearts span { font-size:26px; color:rgba(255,255,255,.25); margin:0 2px; } #enc-hud .enc-hearts span.on { color:#d83a2a; }
      #enc-hud .enc-w { font-size:15px; } #enc-hud .enc-w b { font-family:"Cinzel"; color:#ffd27a; } #enc-hud .enc-n { font-size:13.5px; opacity:.85; } #enc-hud .enc-wd { color:#ffb070; }
      #enc-flash { position:fixed; inset:0; z-index:11; pointer-events:none; opacity:0; box-shadow:inset 0 0 160px 40px rgba(170,20,10,.9); }
      #enc-fade { position:fixed; inset:0; z-index:24; pointer-events:none; background:#000; opacity:0; transition:opacity .8s; } #enc-fade.on { opacity:1; }
      #enc-x { position:fixed; left:50%; top:50%; width:6px; height:6px; margin:-3px 0 0 -3px; border-radius:50%; background:rgba(255,245,225,.85); box-shadow:0 0 0 1px rgba(0,0,0,.5); z-index:12; display:none; pointer-events:none; }`;
    document.head.appendChild(css);
    document.addEventListener('mousedown', ev => { if (!F.on || ui || ev.button !== 0) return; if (document.pointerLockElement !== H.renderer.domElement) return; attack(); });
  }
  { const o = H.keydown; H.keydown = (e) => {
    if (!isJ()) return o ? o(e) : false;
    if (ui) { if (e.code === 'Enter' || e.code === 'Space') { const b = panel.querySelector('[data-enc="done"]'); if (b) { after(); return true; } } return true; }
    if (F.on) {
      if (e.code === 'Digit1') { F.slot = 'weapon'; F.swing = -1; emit('weapon.switch:' + weaponKey()); hud(); return true; }
      if (e.code === 'Digit2') { F.slot = 'ranged'; F.swing = -1; emit('weapon.switch:' + weaponKey()); hud(); return true; }
      if (/^Digit/.test(e.code) || ['KeyE', 'KeyG', 'KeyF', 'KeyR', 'KeyM', 'KeyV', 'KeyJ', 'KeyC', 'Tab'].includes(e.code)) return true;
      return o ? o(e) : false;
    }
    if (enc && enc.state === 'approach' && ['KeyG', 'KeyE', 'KeyF'].includes(e.code)) return true;
    if (e.code === 'KeyE' && enc && enc.talkable && enc.state === 'wait' && !J().ui) { openParley(enc); return true; }
    return o ? o(e) : false;
  }; }
  { const o = H.frozen; H.frozen = () => (o ? o() : false) || !!ui; }
  { const o = H.uiOpen; H.uiOpen = () => (o ? o() : false) || !!ui; }
  { const o = H.canJump; H.canJump = () => (o ? o() : true) && !ui; }
  { const o = H.speedMul; H.speedMul = () => { const b = o ? o() : 1; return F.on ? Math.min(b, 1) * 0.64 : b; }; }
  function wrapDots() { const base = H.minimapDots; if (base && base.encW) return; const f = () => { const out = base ? base() : []; if (enc && enc.spotted && enc.state !== 'gone') out.push({ x: enc.x, z: enc.z, c: enc.kind === 'hostile' ? '#c0281a' : enc.kind === 'authority' ? '#d08a1a' : '#3a6a2a' }); if (F.on) for (const f2 of F.foes) if (!f2.down) out.push({ x: f2.x, z: f2.z, c: '#c0281a' }); return out; }; f.encW = true; H.minimapDots = f; }
  { const o = H.onJourneyStart; H.onJourneyStart = (s, loaded) => { if (o) o(s, loaded); W = H.W; ensure(s); buildDom(); enc = null; F.on = false; wrapDots(); }; }
  { const o = H.frame; H.frame = (dt, now) => {
    if (o) o(dt, now);
    if (!isJ() || !W) return;
    if (F.on) { fightTick(dt); return; }
    if (enc && enc.state === 'approach' && !ui) { approachTick(dt); return; }
    if (enc && enc.state === 'gone' && enc.bodiesT !== undefined) { enc.bodiesT += dt; if (enc.bodiesT > 30) { despawn(); return; } }
    if (!ui) roadTick(dt);
    if (F.shots.length) updShots(dt); if (F.fx.length) updFx(dt);
  }; }
  // a save never happens mid-fight
  { const wrapSave = () => { const o = H.save; if (!o || o.encWrapped) return; const f = () => { if (F.on) return; o(); }; f.encWrapped = true; f.cvWrapped = o.cvWrapped; H.save = f; };
    const o = H.onJourneyStart; H.onJourneyStart = (s, l) => { o(s, l); wrapSave(); }; }
  // third person is off in a fight (you need to aim)
  { const o = H.viewAllowed; H.viewAllowed = () => (o ? o() : true) && !F.on; }

  // ---------------------------------------------------------------- test hooks
  window.__enc = {
    roadAhead: d => roadAhead(d || 180), get enc() { return enc; }, get F() { return F; }, get ui() { return ui; }, KIND,
    spawn: (kind, id) => { if (enc) despawn(); return spawn(kind, id); }, despawn: () => despawn(), FATE,
    // admin: an encounter close by, met at once (hostile ones as an ambush)
    meetNow: id => { if (F.on || ui) return false; if (enc) despawn(); const okS = KIND[id] ? spawn(null, id, 16) : spawn(id, null, 16); if (!okS) return false; if (enc && !enc.noSpawn) { if (enc.kind === 'hostile') { enc.ambushed = true; enc.spotted = true; surround(); } openParley(enc); } return true; },
    ahead: id => { if (F.on || ui) return false; if (enc) despawn(); return KIND[id] ? spawn(null, id) : spawn(id || null); },
    healAll: () => { const s = S(); if (s) { s.wounds = 0; J().hud(); } }, addArrows: n => { const s = S(); if (s) s.arrows = (s.arrows || 0) + (n || 24); },
    resetSeq: () => { E().seq = 0; },
    meet: () => { if (enc) { if (enc.kind === 'hostile' && !enc.spotted) { enc.ambushed = true; enc.spotted = true; surround(); } openParley(enc); } },
    choose: i => choose(i), after: () => after(), choices: () => cur_ && cur_.choices && cur_.choices.map(c => c.t),
    fight: () => { if (!enc) return; if (ui) closePanel(); startFight(enc); }, attack: () => attack(), killAll: () => { for (const f of F.foes) if (!f.down) hitFoe(f, 9, 1, 0, false); },
    hurt: () => { F.inv = 0; return hurtPlayer(); }, setNext: t => { E().next = t; }, state: () => S() && { enc: S().enc, wounds: S().wounds, arrows: S().arrows, arms: S().arms },
  };
})();
