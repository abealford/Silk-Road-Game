import { ARMS, CURRENCY, GOOD, HIRES, PACK, REALMS, SHIELD_HP } from './econ.js';
import { bakeFigure } from './batch.js'; // Lodestone 0.1.4: a figure in one draw
// ============================================================
//  Caravan 0.4: TROUBLE ON THE ROAD (Phase 2, part 1)
//  The old event cards are met in the world. People appear on the road ahead; you may see them first,
//  go round them, walk up and talk, or be caught by surprise. Every encounter runs the same ladder:
//    spot -> avoid -> parley (pay, talk, bluff, the card's own choices) -> flee -> fight.
//  Fights happen where they start, on the real ground, with the old Combat Practice rules
//  (foe types, reach, wind-ups, arrows), in real time. Losing a fight is not the end: you come to
//  at dawn, robbed and wounded. Light wounds slow you and spoil your aim; rest heals them.
//
//  Caravan 0.5 "STEEL" (Phase 2, part 2): combat depth.
//    a loadout (main 1, ranged 2, dagger 3, shield on the right mouse), the spear (brace it against a charge),
//    armour that counts against your load; the focus meter (Q: slow time); morale (a band breaks and runs);
//    riders who fight from the saddle; raiders who cut your animals loose and lead them off; hired guards and
//    bowmen who fight beside you (H: with me / hold the animals); serious wounds, bandages and physicians;
//    night raids on wild camps (the watch decides how they start); wolves, tigers and wild elephants.
// ============================================================
(() => {
  const H = window.HOOKS;
  const rnd = Math.random,
    TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v),
    lerp = (a, b, t) => a + (b - a) * t;
  const rr = (a, b) => a + rnd() * (b - a);
  const pick = a => a[Math.floor(rnd() * a.length)];
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const emit = (n, d) => {
    if (window.SOUND) SOUND.emit(n, d);
  };
  const J = () => H.J;
  const S = () => (H.J ? H.J.S : null);
  const isJ = () => !!(H.J && H.J.MODE === 'journey' && H.J.S);
  const cur = () => (typeof CURRENCY !== 'undefined' ? CURRENCY : 'dirhams');
  const angDiff = (a, b) => Math.abs(((((a - b + Math.PI) % TAU) + TAU) % TAU) - Math.PI);
  let W = null;
  H.encountersOn = true;

  // ---------------------------------------------------------------- which cards come into the world, and as what
  const KIND = {};
  const put = (k, ids) =>
    ids.split(' ').forEach(id => {
      KIND[id] = k;
    });
  put('hostile', 'brigands kurds qaraunas mewati kaidu khafara mongol_raid om_revenge kd_revenge');
  put(
    'authority',
    'pervane derbent mamluk_patrol yam chagatai_war song_patrol xiangyang_siege aden_customs ilkhan_search kd_caught khans_hunt kublai_envoys khmer_procession kd_token truce_post'
  );
  put(
    'trader',
    'rival rumour genoese barid turkomans kipchak bucephalus ruby_smuggler jade_river tea_horse mastiffs frankincense karimi hajj elephant_market pearl_divers cowrie_money paper_money venetian_factor'
  );
  put(
    'need',
    'stuck_caravan veteran old_man nestorians dervish ararat monastery nat_shrine temple_festival treasure_hunters maragheh astro_gift astro_khan astro_angry om_fugitive om_debt cache guards_wages lost_pilgrims'
  );
  put('beast', 'wolves tiger wild_elephants'); // Caravan 0.5
  const FATE = {}; // the cards that are not met in the world yet, and when they come back
  FATE.bamboo = 'A camp choice in Yunnan (Caravan 0.5)';
  'simoom kara_buran snow_pass sayl monsoon steppe_fire nile_flood sheepskin_raft grand_canal dry_well qanat pamir_fire badakhshan_fever jungle_fever lop_voices'
    .split(' ')
    .forEach(id => {
      FATE[id] = 'Phase 4 (hazards)';
    });
  'buried_city hegra prayer_flags argali'.split(' ').forEach(id => {
    FATE[id] = 'Phase 5 (points of interest)';
  });
  'lame_animal seljuk_han dice'.split(' ').forEach(id => {
    FATE[id] = 'Retired';
  });
  // how many men a hostile card brings (before cargo and danger)
  const FOES = { brigands: 3, kurds: 4, qaraunas: 5, mewati: 4, kaidu: 5, khafara: 4, mongol_raid: 6, om_revenge: 3, kd_revenge: 6 };
  const RIDERS = { kaidu: 1, khafara: 1, mongol_raid: 1, kd_revenge: 1 }; // come down the road at you, and fight from the saddle (0.5)
  const CUTTERS = { kurds: 1, khafara: 1, qaraunas: 1, kaidu: 1, mongol_raid: 1, kd_revenge: 1, mewati: 1 }; // raiders who go for the animals
  const MOVERS = { trader: 1 }; // walk along the road the other way
  const WALKING_AUTH = { chagatai_war: 1, khans_hunt: 1, kublai_envoys: 1, khmer_procession: 1 };
  const SPOT_TEXT = {
    hostile: [
      'Armed men ahead',
      'Men with weapons are waiting by the road ahead. They have not seen you yet. Leave the road to go round them, or walk on and meet them.',
    ],
    hostileRiders: [
      'Riders on the road',
      'A band of horsemen is coming down the road towards you. They have not seen you yet: get off the road and out of sight, or meet them. Riders charge: a braced spear or your animals around you break a charge.',
    ],
    authority: [
      'A post on the road',
      'Soldiers or officials stand across the road ahead. You can go round them through the country, or walk up and deal with them.',
    ],
    trader: ['Travellers coming', 'A party is coming down the road the other way. Walk up and press E to talk, or let them pass.'],
    need: ['Someone by the road', 'There is someone by the road ahead. Walk up and press E to see what they want.'],
    wolves: ['Wolves', 'Grey shapes move beside the road ahead. A pack, and they will want your animals. Keep away, or meet them with a spear.'],
    tiger: [
      'Something in the grass',
      'The birds have gone quiet. Something big moves in the grass beside the road. Give it room, or go on with your spear braced.',
    ],
    wild_elephants: [
      'Wild elephants',
      'A herd of wild elephants is crossing the road ahead. Wait well back and let them cross; get close, and a bull will charge.',
    ],
  };
  const LABEL = {
    hostile: 'Armed men',
    authority: 'Road post',
    trader: 'Travellers',
    need: 'By the road',
    wolves: 'Wolves',
    tiger: '?',
    wild_elephants: 'Wild elephants',
  };

  // ---------------------------------------------------------------- state in the save (save version 5: new fields are filled in on load)
  const SHP = typeof SHIELD_HP !== 'undefined' ? SHIELD_HP : 8;
  function ensure(s) {
    if (!s.enc) s.enc = { next: 45 + rnd() * 30, n: 0, fights: 0, won: 0, lost: 0 };
    if (!s.enc.order) s.enc.order = 'with';
    if (s.wounds === undefined) s.wounds = 0;
    if (s.arrows === undefined) s.arrows = 0;
    if (!s.arms) s.arms = {};
    if (s.arms.weapon === 'bow') {
      s.arms.weapon = 'dagger';
      if (!s.arms.ranged) {
        s.arms.ranged = 'bow';
        s.arrows = Math.max(s.arrows, 12);
      }
    }
    if (!s.arms.weapon) s.arms.weapon = 'dagger';
    if (!s.arms.ranged) s.arms.ranged = 'sling';
    if (s.arms.shield && s.arms.shieldHp === undefined) s.arms.shieldHp = SHP;
    if (s.serious === undefined) s.serious = 0;
    if (!s.sDays) s.sDays = 0;
    if (!s.fever) s.fever = false;
    if (!s.bandages) s.bandages = 0;
    if (!s.hurtGuards) s.hurtGuards = [];
    return s.enc;
  }
  const E = () => ensure(S());

  // ---------------------------------------------------------------- wounds: light (rest heals), serious (a physician heals; bandages keep fever off)
  H.woundMul = () => {
    const s = S();
    if (!s) return 1;
    let m = 1 - 0.05 * Math.min(3, s.wounds || 0);
    if (s.serious) m -= 0.12;
    if (s.arms && ARMS[s.arms.armour] && ARMS[s.arms.armour].pace) m -= ARMS[s.arms.armour].pace;
    return m;
  };
  H.fatCap = () => {
    const s = S();
    return s && s.serious ? 0.75 : 1;
  };
  H.fatDrainMul = () => {
    const s = S();
    return s && s.fever ? 1.5 : 1;
  };
  H.onRest = type => {
    const s = S();
    if (!s || !s.wounds)
      return s && s.serious ? '<span class="mx-warn">Your serious wound does not mend with rest: it needs a physician.</span>' : '';
    const heal = type === 'serai' || type === 'inn' ? 2 : 1;
    const was = s.wounds;
    s.wounds = Math.max(0, s.wounds - heal);
    emit('wound.heal', { from: was, to: s.wounds, where: type });
    return (
      (s.wounds ? `Your wounds are mending (${s.wounds} still sore).` : was > 1 ? 'Your wounds have closed.' : 'Your wound has closed.') +
      (s.serious ? ' <span class="mx-warn">The serious wound does not mend with rest: it needs a physician.</span>' : '')
    );
  };
  function addWounds(n, why) {
    const s = S();
    const was = s.wounds;
    s.wounds = Math.min(3, s.wounds + n);
    if (s.wounds > was) emit('wound.light', { n: s.wounds, why });
  }
  function addSerious(why) {
    const s = S();
    if (s.serious) return false;
    s.serious = 1;
    s.sDays = 0;
    emit('wound.serious', { why });
    return true;
  }
  let lastDay = null;
  function dailyTick() {
    const s = S();
    const d = Math.floor(s.day);
    if (lastDay === null || d < lastDay) {
      lastDay = d;
      return;
    }
    if (d === lastDay) return;
    for (let k = lastDay; k < d && k < lastDay + 5; k++) {
      if (!s.serious) break;
      if (s.bandages > 0) {
        s.bandages--;
        s.sDays = 0;
        emit('wound.bandage', { left: s.bandages });
      } else {
        s.sDays++;
        if (s.sDays >= 5 && !s.fever && rnd() < 0.35) {
          s.fever = true;
          emit('wound.fever');
          H.showToast(
            'Fever',
            'Your wound has festered and you are burning with fever. You tire half again as fast until a physician sees to it. (Bandages, changed every day, would have kept it clean.)',
            'Wounds'
          );
          J().hud();
        }
      }
    }
    lastDay = d;
  }

  // ---------------------------------------------------------------- the road ahead
  function roadAhead(dist) {
    const p = H.player,
      P = W.P;
    const q = W.pathQuery(p.x, p.z);
    if (q.i < 0 || q.d > 45) return null;
    const i0 = q.i,
      ei = P.E[i0],
      e = W.edges[ei];
    if (!e) return null;
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    const tx = P.X[i0 + 1] - P.X[i0],
      tz = P.Z[i0 + 1] - P.Z[i0];
    const dir = fx * tx + fz * tz >= 0 ? 1 : -1;
    let i = dir > 0 ? i0 + 1 : i0,
      acc = 0;
    while (acc < dist) {
      const j = i + dir;
      if (j < e.start || j > e.start + e.n - 1) return null;
      acc += Math.hypot(P.X[j] - P.X[i], P.Z[j] - P.Z[i]);
      i = j;
    }
    const x = P.X[i],
      z = P.Z[i];
    for (const c of W.cities) if (Math.hypot(c.x - x, c.z - z) < c.R + 70) return null;
    return { i, x, z, dir, edge: ei, e };
  }
  function tangentAt(i) {
    const P = W.P;
    const j = W.P.E[i + 1] === W.P.E[i] ? i + 1 : i - 1;
    let tx = P.X[j] - P.X[i],
      tz = P.Z[j] - P.Z[i];
    if (j < i) {
      tx = -tx;
      tz = -tz;
    }
    const l = Math.hypot(tx, tz) || 1;
    return [tx / l, tz / l];
  }
  function nearSafe(x, z, r) {
    for (const c of W.cities) if (Math.hypot(c.x - x, c.z - z) < c.R + r) return true;
    const sp = H.safePlaces ? H.safePlaces() : [];
    for (const v of sp) if (Math.hypot(v.x - x, v.z - z) < r) return true;
    return false;
  }

  // ---------------------------------------------------------------- choosing an encounter
  function cardsOf(kind, X) {
    const s = S();
    const out = [];
    const night = H.cvNight && H.cvNight();
    const winter = J().seasonNow && J().seasonNow() === 'winter';
    for (const ev of J().EVENTS) {
      if (KIND[ev.id] !== kind || !ev.choices || !ev.choices.length) continue;
      if (ev.once && s.usedOnce[ev.id]) continue;
      if (ev.where && !ev.where(X) && !(ev.id === 'brigands' && s.coins > 50)) continue;
      if (ev.id === 'wolves' && !night && !winter) continue; // wolves on the road: at night, or in winter
      let w = typeof ev.w === 'function' ? ev.w(X, s) : ev.w === undefined ? 1 : ev.w;
      if (kind === 'hostile' && ev.id === 'brigands') w *= s.hires.guide ? 0.75 : 1;
      if (w > 0) out.push([ev, w]);
    }
    return out;
  }
  const pickW = l => {
    let t = 0;
    for (const [, w] of l) t += w;
    let r = rnd() * t;
    for (const [v, w] of l) {
      r -= w;
      if (r <= 0) return v;
    }
    return l.length ? l[l.length - 1][0] : null;
  };
  function chooseCard(spot, force) {
    const X = J().eventContext();
    const s = S();
    const n = E().seq || 0;
    const night = H.cvNight && H.cvNight();
    const safe = nearSafe(spot.x, spot.z, 230);
    // the first three things on the road teach the ladder gently: a trader, a road post, then trouble
    const seq = ['trader', 'authority', 'hostile'];
    let kinds;
    if (force) kinds = [[force, 1]];
    else if (n < 3) kinds = [[seq[n], 1]];
    else
      kinds = [
        ['hostile', (night ? 2.2 : 1) * X.danger * (safe ? 0.15 : 1)],
        ['authority', night ? 0.5 : 0.8],
        ['trader', night ? 0.35 : 1.1],
        ['need', night ? 0.5 : 0.9],
        ['beast', (night ? 0.6 : 0.2) * (safe ? 0.3 : 1)],
      ];
    for (let tries = 0; tries < 5 && kinds.length; tries++) {
      const k = pickW(kinds);
      const pool = cardsOf(k, X);
      if (pool.length) return { ev: pickW(pool), kind: k, X };
      kinds = kinds.filter(([kk]) => kk !== k);
    }
    // nothing of that kind here: anything that fits
    if (!force)
      for (const k of ['trader', 'need', 'authority', 'hostile']) {
        const pool = cardsOf(k, X);
        if (pool.length && (k !== 'hostile' || !safe)) return { ev: pickW(pool), kind: k, X };
      }
    return null;
  }

  // ---------------------------------------------------------------- people and beasts in the world
  const matCache = {};
  const MAT = hex => matCache[hex] || (matCache[hex] = new THREE.MeshLambertMaterial({ color: hex }));
  const boxG = new THREE.BoxGeometry(1, 1, 1);
  function part(parent, w, h, d, hex, x, y, z) {
    const m = new THREE.Mesh(boxG, MAT(hex));
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  }
  const TYPES = {
    // from Combat Practice (src/combat.js); speeds a little lower on rough ground. h = height for arrows
    brigand: { name: 'Brigand', hp: 1, speed: 4.1, reach: 1.9, wind: 0.55, recover: 0.6, scale: 1, h: 1.85 },
    shield: { name: 'Shield-bearer', hp: 1, shield: 2, speed: 3.5, reach: 2.0, wind: 0.6, recover: 0.65, scale: 1.04, h: 1.9 },
    archer: { name: 'Archer', hp: 1, speed: 3.6, range: 22, wind: 1.15, recover: 1.6, shot: 24, scale: 1, h: 1.85 },
    champion: { name: 'Leader', hp: 3, speed: 3.1, reach: 2.6, wind: 0.8, recover: 0.85, scale: 1.16, h: 2.1 },
    wolf: { name: 'Wolf', hp: 1, speed: 6.2, reach: 1.3, wind: 0.2, recover: 0.8, scale: 1, h: 1.0, beast: 1 },
    leadwolf: { name: 'Lead wolf', hp: 2, speed: 6.5, reach: 1.4, wind: 0.2, recover: 0.8, scale: 1.2, h: 1.15, beast: 1 },
    tiger: { name: 'Tiger', hp: 6, speed: 4.4, reach: 1.9, wind: 0.6, recover: 1.2, scale: 1, h: 1.25, beast: 1 },
    bull: { name: 'Bull elephant', hp: 10, speed: 3, reach: 2.6, wind: 1, recover: 2, scale: 1.15, h: 3.4, beast: 1 },
  };
  const ROBES = {
    brigand: ['#6a3a2a', '#5a4a32', '#4a3a30', '#7a5a3a'],
    shield: ['#4f6a3c', '#3a4a32'],
    archer: ['#8a6a30', '#6a5a3a'],
    champion: ['#2a2420', '#3a2a28'],
  };
  function headFor(cul, type) {
    if (type === 'champion' || type === 'shield') return 'helm';
    if (['mongol', 'tarim', 'tibet', 'yuan'].includes(cul)) return pick(['helm', 'hood', 'wrap']);
    if (['byz', 'latin', 'rus', 'italian'].includes(cul)) return pick(['hood', 'coif', '']);
    return pick(['turban', 'turban', 'wrap', 'hood']);
  }
  function addBow(f, arms) {
    const b = new THREE.Group();
    b.position.set(0, -0.6, 0.05);
    arms[0].add(b);
    part(b, 0.035, 0.04, 0.7, 0x6a4a2a, 0, 0, 0);
    for (const s of [-1, 1]) {
      const t = part(b, 0.03, 0.035, 0.34, 0x6a4a2a, 0, 0.07, s * 0.48);
      t.rotation.x = s * 0.45;
    }
    part(b, 0.008, 0.008, 1.2, 0xe8dcc0, 0, 0.16, 0);
    b.rotation.x = 1.4;
    f.userData.bow = b;
    part(f, 0.12, 0.5, 0.12, 0x5a4030, 0.12, 1.25, -0.2).rotation.z = 0.3;
  }
  function addShield(f, arms, face, rim) {
    const s = new THREE.Group();
    s.position.set(-0.02, -0.46, 0.16);
    arms[0].add(s);
    part(s, 0.66, 0.66, 0.05, rim, 0, 0, 0);
    part(s, 0.52, 0.52, 0.06, face, 0, 0, 0);
    part(s, 0.15, 0.15, 0.1, 0xc8ccd0, 0, 0, 0);
    s.rotation.x = 0.95;
    f.userData.shield = s;
  }
  function addSpear(arms) {
    const g = new THREE.Group();
    arms[1].add(g);
    part(g, 0.04, 0.04, 2.6, 0x6a4a2a, 0.02, -0.6, 0.5);
    part(g, 0.07, 0.07, 0.26, 0xc8ccd0, 0.02, -0.6, 1.88);
    g.rotation.x = 0.25;
    return g;
  }
  function foeFigure(type, cul) {
    const L = window.HERO.randomLook('m');
    L.robe = pick(ROBES[type]);
    L.hose = '#2a2420';
    L.trim = '#3a2a1c';
    L.headOverride = headFor(cul, type);
    L.hatHex = pick(['#e8dcc0', '#d8c8a0', '#8a3a2a', '#3a3228']);
    L.facial = pick([1, 2, 3, 3]);
    const f = window.HERO.makeFigure(L, { weapon: type === 'archer' ? null : 'sword' });
    const u = f.userData;
    const arms = u.arms;
    if (type === 'archer') addBow(f, arms);
    if (TYPES[type].shield) addShield(f, arms, 0x4f6a3c, 0x7a5a32);
    if (type === 'champion') part(f, 0.6, 0.1, 0.3, 0xc9a44a, 0, 1.38, 0);
    f.scale.setScalar(TYPES[type].scale);
    f.traverse(o => {
      if (o.isMesh) o.castShadow = true;
    });
    return bakeFigure(f);
  }
  const AN = () => (H.lifeKit && H.lifeKit.AN) || { horse: { leg: 1, bh: 0.72 }, pony: { leg: 0.78, bh: 0.65 } };
  function riderFigure(type, cul) {
    // Caravan 0.5: a man on a horse; the horse is a separate child so it can be shot from under him
    const g = new THREE.Group();
    const hk = ['mongol', 'tarim', 'central'].includes(cul) ? 'pony' : 'horse';
    const horse = J().makeAnimal(hk, false, 99);
    g.add(horse);
    const man = foeFigure(type, cul);
    const a = AN()[hk];
    man.position.y = a.leg + a.bh * 0.55 - 0.82;
    g.add(man);
    const u = man.userData;
    if (u.legs) {
      u.legs[0].rotation.set(-0.35, 0, -0.55);
      u.legs[1].rotation.set(-0.35, 0, 0.55);
    }
    if (type !== 'archer') {
      const L = new THREE.Group();
      u.arms[1].add(L);
      part(L, 0.035, 0.035, 2.4, 0x6a4a2a, 0.02, -0.55, 0.7);
      part(L, 0.06, 0.06, 0.22, 0xc8ccd0, 0.02, -0.55, 1.95);
      u.lance = L;
    }
    g.userData = { horse, man, mounted: true, hk };
    return g;
  }
  function beastLegs(g, pts, len, w, hex) {
    const legs = [];
    for (const [x, y, z] of pts) {
      const p = new THREE.Group();
      p.position.set(x, y, z);
      part(p, w, len, w * 1.1, hex, 0, -len / 2, 0);
      g.add(p);
      legs.push(p);
    }
    return legs;
  }
  function wolfModel(lead) {
    const g = new THREE.Group();
    const c = lead ? 0x4a4640 : pick([0x6a6660, 0x7a7266, 0x5e5a52]);
    const pale = 0xb8b0a0;
    part(g, 0.34, 0.36, 1.0, c, 0, 0.62, 0);
    part(g, 0.3, 0.2, 0.7, pale, 0, 0.5, 0.05);
    part(g, 0.3, 0.3, 0.4, c, 0, 0.82, 0.58);
    part(g, 0.16, 0.14, 0.26, c, 0, 0.76, 0.86);
    part(g, 0.06, 0.05, 0.06, 0x1a1410, 0, 0.8, 1.0);
    for (const s of [-1, 1]) {
      const e = part(g, 0.07, 0.14, 0.05, c, s * 0.1, 1.02, 0.55);
      e.rotation.z = s * -0.2;
    }
    const t = part(g, 0.1, 0.1, 0.5, c, 0, 0.7, -0.68);
    t.rotation.x = 0.7;
    const legs = beastLegs(
      g,
      [
        [-0.12, 0.5, 0.38],
        [0.12, 0.5, 0.38],
        [-0.12, 0.5, -0.36],
        [0.12, 0.5, -0.36],
      ],
      0.5,
      0.09,
      c
    );
    g.userData = { legs, kind: 'beast', ph: rnd() * 6 };
    if (lead) g.scale.setScalar(1.2);
    return g;
  }
  function tigerModel() {
    const g = new THREE.Group();
    const c = 0xd07a2a,
      dk = 0x2a1c12,
      wh = 0xece4d0;
    part(g, 0.55, 0.52, 1.6, c, 0, 0.78, 0);
    part(g, 0.46, 0.2, 1.3, wh, 0, 0.55, 0);
    for (let k = 0; k < 6; k++) part(g, 0.57, 0.3, 0.06, dk, 0, 0.86, -0.6 + k * 0.24);
    part(g, 0.46, 0.42, 0.45, c, 0, 0.92, 0.92);
    part(g, 0.3, 0.2, 0.22, wh, 0, 0.82, 1.15);
    part(g, 0.1, 0.06, 0.05, dk, 0, 0.88, 1.27);
    for (const s of [-1, 1]) part(g, 0.1, 0.1, 0.05, c, s * 0.16, 1.15, 0.86);
    const t = part(g, 0.09, 0.09, 0.9, c, 0, 0.82, -1.1);
    t.rotation.x = 0.9;
    const legs = beastLegs(
      g,
      [
        [-0.18, 0.62, 0.55],
        [0.18, 0.62, 0.55],
        [-0.18, 0.62, -0.55],
        [0.18, 0.62, -0.55],
      ],
      0.62,
      0.16,
      c
    );
    g.userData = { legs, kind: 'beast', ph: 0 };
    return g;
  }
  function foeTypes(n) {
    const t = [];
    if (n >= 5) t.push('champion');
    for (let k = 0; k < Math.floor(n / 3); k++) t.push('archer');
    if (n >= 4) t.push('shield');
    while (t.length < n) t.push('brigand');
    return t;
  }
  function foeCount(ev, X) {
    let n = (FOES[ev.id] || 3) + Math.min(2, Math.floor((X.cargo || 0) / 600)) + (X.danger > 1.2 ? 1 : 0);
    return clamp(n, 2, 8); // 0.5: guards fight beside you now, so they no longer take men off the band
  }
  function cultureAt(x, z) {
    const c = W.nearestCity(x, z).c;
    return c.culture || 'arab';
  }

  let enc = null; // the one encounter on the road at a time
  function spawn(force, forceId, dist) {
    const ahead = dist ? roadAhead(dist) || roadAhead(dist * 2) : roadAhead(rr(165, 200)) || roadAhead(130) || roadAhead(105);
    if (!ahead) return false;
    let ch;
    if (forceId) {
      const ev = J().EVENTS.find(e => e.id === forceId);
      if (!ev) return false;
      ch = { ev, kind: KIND[ev.id] || 'need', X: J().eventContext() };
    } else ch = chooseCard(ahead, force);
    if (!ch) return false;
    const { ev, kind, X } = ch;
    if (ev.id === 'guards_wages') {
      openParley({ ev, kind, X, members: [], noSpawn: true });
      return true;
    } // your own men: no one to meet
    const g = new THREE.Group();
    H.scene.add(g);
    const cul = cultureAt(ahead.x, ahead.z);
    const [tx, tz] = tangentAt(ahead.i);
    const nx = -tz,
      nz = tx;
    const side = rnd() < 0.5 ? -1 : 1;
    const e = {
      ev,
      kind,
      X,
      g,
      members: [],
      foes: [],
      pi: ahead.i,
      edge: ahead.edge,
      dir: ahead.dir,
      state: 'wait',
      spotted: false,
      noticed: false,
      t: 0,
      label: null,
      cul,
      id: ev.id,
      riders: !!RIDERS[ev.id],
      moving: !!MOVERS[kind] || !!RIDERS[ev.id] || !!WALKING_AUTH[ev.id],
      ambush: false,
      baseX: ahead.x,
      baseZ: ahead.z,
      nx,
      nz,
      side,
    };
    const add = (o, along, lat, extra) => {
      const m = Object.assign({ o, along, lat }, extra || {});
      e.members.push(m);
      g.add(o);
      return m;
    };
    const mk = (role, c) => J().makePerson(c || cul, role);
    const an = (k, packed, v) => J().makeAnimal(k, packed, v);
    if (kind === 'hostile') {
      const n = foeCount(ev, X);
      e.n = n;
      const types = foeTypes(n);
      e.ambush = !e.riders; // bandits wait beside the road; riders come along it
      types.forEach((ty, k) => {
        const o = e.riders ? riderFigure(ty, cul) : foeFigure(ty, cul);
        const m = add(
          o,
          (k % 3) * (e.riders ? 2.6 : 1.6) - 1.6 + (e.riders ? -k * 1.2 : 0),
          (e.ambush ? side * (10 + (k % 2) * 1.8) : 0) + (Math.floor(k / 2) - n / 4) * (e.riders ? 2.2 : 1.3)
        );
        m.type = ty;
        m.foe = true;
        m.mounted = e.riders;
      });
      if (!e.riders) add(an(cul === 'mongol' ? 'pony' : 'horse', false, 1), 4, side * 15);
    } else if (kind === 'beast') {
      e.beast = ev.id;
      e.ambush = ev.id !== 'wild_elephants';
      if (ev.id === 'wolves') {
        const n = 3 + Math.floor(rnd() * 3) + (J().seasonNow && J().seasonNow() === 'winter' ? 1 : 0);
        e.n = n;
        for (let k = 0; k < n; k++) {
          const m = add(wolfModel(k === 0), (k % 3) * 1.4 - 1.4, side * (12 + (k % 2) * 2) + Math.floor(k / 3) * 1.5);
          m.type = k === 0 ? 'leadwolf' : 'wolf';
          m.foe = true;
        }
      } else if (ev.id === 'tiger') {
        e.n = 1;
        e.hide = 0.5;
        const m = add(tigerModel(), 0, side * 14);
        m.type = 'tiger';
        m.foe = true;
      } else {
        e.n = 3 + Math.floor(rnd() * 3);
        e.ambush = false;
        for (let k = 0; k < e.n; k++) {
          const o = an('elephant', false, 0);
          if (k === 0) o.scale.setScalar(TYPES.bull.scale);
          else if (k === e.n - 1) o.scale.setScalar(0.6);
          const m = add(o, (k % 2) * 4 - 2 + rr(-1, 1), (k - e.n / 2) * 3.2);
          m.type = k === 0 ? 'bull' : 'cow';
          m.foe = k === 0;
          m.herd = true;
        }
      }
    } else if (kind === 'authority') {
      const sold = ev.npc === 'soldiers';
      const rc = ['ilkhan', 'horde', 'chagatai', 'yuan'].includes(J().eventContext().realm) ? 'mongol' : cul;
      if (sold) {
        for (let k = 0; k < 4; k++) add(mk('soldier', rc), (k % 2) * 1.2, (k - 1.5) * 1.5);
        add(an(rc === 'mongol' ? 'pony' : 'horse', false, 99), -3, side * 4);
      } else {
        add(mk('rich'), 0, 0);
        add(mk('soldier'), 0.8, 1.6);
        add(mk('soldier'), 0.8, -1.6);
      }
      if (!WALKING_AUTH[ev.id]) {
        const pole = new THREE.Group();
        part(pole, 0.12, 2.2, 0.12, 0x5a3a24, 0, 1.1, 0);
        part(pole, 0.9, 0.5, 0.04, 0xa8302a, 0.45, 1.95, 0);
        add(pole, 2, side * 3.2);
      }
    } else if (kind === 'trader') {
      const npc = ev.npc || 'caravan';
      if (npc === 'nomads') {
        add(mk('plain', cul === 'byz' ? 'rum' : cul), 0, -0.8);
        add(mk('groom', cul === 'byz' ? 'rum' : cul), -0.6, 0.9);
        add(an(cul === 'tibet' ? 'yak' : 'pony', false, 2), -3, 1.2);
      } else if (npc === 'traveller' || npc === 'officials') {
        add(mk(npc === 'officials' ? 'rich' : 'plain'), 0, 0);
        add(an('donkey', true), -2.2, 0.4);
      } else {
        add(mk('rich'), 0, -0.7);
        add(mk('plain'), -0.6, 0.9);
        add(an('mule', true), -3, -0.3);
        add(an('camel', true), -5.4, 0.3);
        add(mk('groom'), -7.4, 0.5);
      }
    } else {
      const npc = ev.npc;
      const lat0 = side * 5.5;
      if (ev.id === 'cache') {
        const bones = new THREE.Group();
        part(bones, 1.6, 0.25, 0.5, 0xe8e0c8, 0, 0.12, 0);
        for (let k = 0; k < 4; k++) part(bones, 0.08, 0.5, 0.06, 0xe8e0c8, -0.5 + k * 0.3, 0.25, 0.2).rotation.z = 0.5;
        part(bones, 0.7, 0.5, 0.5, 0x8a6a3a, 1.4, 0.25, 0.6);
        part(bones, 0.6, 0.4, 0.45, 0x7a5a32, 1.1, 0.2, -0.7);
        add(bones, 0, lat0);
      } else if (npc === 'monk') {
        add(mk('monk'), 0, lat0);
        if (rnd() < 0.6) add(mk('monk'), 0.8, lat0 + side * 1.2);
      } else if (npc === 'caravan') {
        add(mk('rich'), 0, lat0);
        add(mk('plain'), 1, lat0 + side * 1.3);
        const cam = an('camel', true);
        cam.rotation.z = 1.4;
        add(cam, 3, lat0 + side * 2.5);
      } else if (npc === 'officials') {
        add(mk('rich'), 0, lat0);
        add(mk('soldier'), 1, lat0 + 1.4);
      } else {
        add(mk('plain'), 0, lat0);
        if (ev.id === 'lost_pilgrims') {
          add(mk('plain', 'latin'), 0.9, lat0 + side * 1.1);
          add(mk('monk', 'latin'), -0.8, lat0 + side * 1.4);
        } else add(an('donkey', true), 1.6, lat0 + side * 1.6);
      }
    }
    enc = e;
    place(0);
    E().next = 9999;
    E().seq = (E().seq || 0) + 1;
    emit('encounter.spawn:' + ev.id, { kind, n: e.n || e.members.length });
    return true;
  }
  // members stand around the group's anchor; movers walk the road towards you
  function anchor() {
    const P = W.P;
    const i = Math.floor(enc.pi),
      f = enc.pi - i;
    const j = clamp(i + 1, 0, P.X.length - 1);
    if (P.E[j] !== enc.edge) return [P.X[i], P.Z[i]];
    return [lerp(P.X[i], P.X[j], f), lerp(P.Z[i], P.Z[j], f)];
  }
  function place(dt) {
    const e = enc;
    const [ax, az] = anchor();
    const [tx, tz] = tangentAt(Math.floor(e.pi));
    const hx = -tx * e.dir,
      hz = -tz * e.dir; // heading: towards the player
    const nx = -hz,
      nz = hx;
    e.x = ax;
    e.z = az;
    for (const m of e.members) {
      if (m.free) continue;
      const lat = m.lat + (m.herd ? (e.cross || 0) * e.side : 0);
      const x = ax + hx * m.along + nx * lat,
        z = az + hz * m.along + nz * lat;
      m.x = x;
      m.z = z;
      m.o.position.set(x, W.walkHeight(x, z), z);
      const face = m.herd
        ? Math.atan2(nx * e.side, nz * e.side)
        : e.moving && e.state === 'wait' && !e.parked
          ? Math.atan2(hx, hz)
          : Math.atan2(H.player.x - x, H.player.z - z);
      m.o.rotation.y = face;
      if (dt && J().animate) {
        const sp = m.herd ? (e.crossing ? 1.2 : 0) : e.moving && !e.parked ? 2.4 : 0;
        if (m.mounted) J().animate(m.o.userData.horse, sp * 1.4, dt);
        else if (m.o.userData.kind === 'beast') beastAnim(m.o, sp, dt);
        else J().animate(m.o, sp, dt);
      }
    }
    if (e.herd || e.beast === 'wild_elephants') {
      let sx = 0,
        sz = 0,
        n = 0;
      for (const m of e.members) {
        sx += m.x;
        sz += m.z;
        n++;
      }
      if (n) {
        e.x = sx / n;
        e.z = sz / n;
      }
    }
    if (e.label) {
      e.label.position.set(ax + nx * (e.ambush ? e.side * 11 : 0), W.walkHeight(ax, az) + 4.2, az + nz * (e.ambush ? e.side * 11 : 0));
    }
  }
  function beastAnim(o, sp, dt) {
    const u = o.userData;
    if (!u.legs) return;
    u.ph = (u.ph || 0) + sp * dt * 2.4;
    const a = Math.min(1, sp / 3) * 0.6;
    u.legs.forEach((l, k) => {
      l.rotation.x = Math.sin(u.ph + (k === 0 || k === 3 ? 0 : Math.PI)) * a;
    });
  }
  function despawn() {
    showPrompt('');
    if (!enc) return;
    H.scene.remove(enc.g);
    if (enc.label) H.scene.remove(enc.label);
    enc = null;
    E().next = rr(55, 120);
  }

  // ---------------------------------------------------------------- the road tick: spot, notice, avoid
  let promptEl = null,
    tickT = 0;
  function showPrompt(html) {
    if (!promptEl) return;
    if (!html) {
      promptEl.classList.remove('show');
      return;
    }
    promptEl.innerHTML = html;
    promptEl.classList.add('show');
  }
  function canSpawnNow() {
    if (H.adm && H.adm.noEvents) return false;
    if (H.getCity() || (H.inCamp && H.inCamp()) || J().ui || J().voy || ui || F.on) return false;
    if (document.getElementById('pause') && document.getElementById('pause').classList.contains('show')) return false;
    return true;
  }
  function roadTick(dt) {
    const s = S(),
      c = E();
    if (!enc) {
      if (!canSpawnNow()) return;
      if (H.player.moving) c.next -= dt;
      if (c.next <= 0) {
        if (!spawn()) c.next = 8;
      }
      return;
    }
    const e = enc;
    const p = H.player;
    const d = Math.hypot(e.x - p.x, e.z - p.z);
    const night = H.cvNight && H.cvNight(),
      golden = H.cvGolden && H.cvGolden();
    if (d > 420) {
      if (!e.met && e.spotted && e.state === 'wait') emit('encounter.avoided:' + e.id);
      despawn();
      return;
    }
    if (H.getCity() || (H.inCamp && H.inCamp())) {
      if (e.state !== 'fight') {
        despawn();
      }
      return;
    }
    // movers come down the road; they stop when they meet you or reach the end of the road
    if (e.moving && e.state === 'wait' && !e.parked && !ui) {
      const sp = e.riders ? 3.6 : 2.6;
      const P = W.P;
      const i = Math.floor(e.pi);
      const j = i - e.dir;
      const seg = Math.hypot(P.X[clamp(j, 0, P.X.length - 1)] - P.X[i], P.Z[clamp(j, 0, P.X.length - 1)] - P.Z[i]) || 1;
      const ni = e.pi - (e.dir * sp * dt) / seg;
      if (P.E[Math.floor(ni)] !== e.edge || P.E[Math.floor(ni) + 1] !== e.edge) e.parked = true;
      else e.pi = ni;
      if (d < 7) e.parked = true;
    }
    if (e.beast === 'wild_elephants' && e.crossing && e.state === 'wait') {
      e.cross = (e.cross || 0) + dt * 1.2;
      if (e.cross > 30) {
        e.state = 'gone';
        emit('encounter.avoided:' + e.id);
        H.showToast('The road is clear', 'The last of the herd crashes away into the trees. You go on.', 'On the road');
      }
    }
    if (e.state === 'wait' || e.state === 'gone') place(dt);
    if (e.state === 'gone') {
      if (d > 160) despawn();
      return;
    }
    if (e.state === 'leave') {
      leaveTick(dt);
      return;
    }
    if (e.state !== 'wait') return;
    if (e.label) e.label.visible = d > 28;
    // you see them
    const q = W.pathQuery(p.x, p.z);
    const offRoad = q.i < 0 || q.d > 22;
    const high = W.walkHeight(p.x, p.z) - W.walkHeight(e.x, e.z) > 12;
    let spotR = (night ? 55 : golden ? 120 : 160) * (high ? 1.3 : 1) * (e.ambush ? 0.62 : 1) * (e.hide || 1);
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    const ang = Math.acos(clamp(((e.x - p.x) * fx + (e.z - p.z) * fz) / (d || 1), -1, 1));
    e.losT = (e.losT || 0) - dt;
    if (!e.spotted && d < spotR && (ang < 0.95 || d < 30) && e.losT <= 0 && ((e.losT = 0.3), d < 30 || sightLine(p, e))) {
      e.spotted = true;
      const t = SPOT_TEXT[e.kind === 'beast' ? e.beast : e.kind === 'hostile' && e.riders ? 'hostileRiders' : e.kind];
      const extra = e.kind === 'hostile' ? ` You count ${e.n}.` : '';
      H.showToast(t[0], t[1] + extra, 'On the road');
      emit('encounter.spotted:' + e.id, { kind: e.kind, d: Math.round(d) });
      e.label = J().textSprite(e.kind === 'beast' ? LABEL[e.beast] : LABEL[e.kind]);
      e.label.scale.set(6.8, 1.7, 1);
      e.label.material.depthTest = false;
      e.label.renderOrder = 10;
      H.scene.add(e.label);
      place(0);
      if (e.beast === 'wild_elephants') e.crossing = true;
    }
    // they see you
    let noticeR = night ? 32 : 72;
    if (offRoad) noticeR *= 0.5;
    if (e.kind === 'authority') noticeR *= 1.25;
    if (e.kind === 'beast') {
      if (e.beast === 'wild_elephants') {
        if (!e.provoked)
          for (const m of e.members)
            if (Math.hypot(m.x - p.x, m.z - p.z) < 30) {
              e.provoked = true;
              e.spotted = true;
              emit('elephant.trumpet');
              beastFight(e, false);
              return;
            }
      } else if (!e.noticed && d < (e.beast === 'tiger' ? noticeR * 0.6 : noticeR)) {
        e.noticed = true;
        emit('encounter.noticed:' + e.id, { spottedFirst: e.spotted });
        beastFight(e, !e.spotted);
        return;
      }
    } else if (e.kind === 'hostile' || e.kind === 'authority') {
      if (!e.noticed && d < noticeR) {
        e.noticed = true;
        emit('encounter.noticed:' + e.id, { spottedFirst: e.spotted });
        if (e.kind === 'hostile') {
          if (!e.spotted) {
            e.ambushed = true;
            e.spotted = true;
            surround();
            openParley(e);
            return;
          } // they saw you first
          H.showToast('They have seen you', `The ${e.riders ? 'riders turn' : 'men get up'} and come towards you.`, 'On the road');
          for (const m of e.members)
            if (m.foe) {
              m.free = true;
            }
          e.state = 'approach';
        } else {
          H.showToast(
            'They have seen you',
            'A soldier waves you over and calls out. If you walk on, they will not chase you, but they will remember.',
            'On the road'
          );
        }
      }
      if (e.kind === 'authority' && e.noticed && !e.met && d < 14) {
        openParley(e);
        return;
      }
      if (e.kind === 'authority' && e.noticed && !e.met && !e.evaded && d > 95 && passed(e)) {
        e.evaded = true;
        s.rep = Math.max(0, s.rep - 2);
        emit('encounter.evaded:' + e.id);
        H.showToast(
          'Past the post',
          'They shout after you, but no one follows. Word gets around that you dodge the tolls (−2 reputation).',
          'On the road'
        );
        e.state = 'gone';
      }
    } else {
      // friendly: walk up and press E
      const near = d < 7.5 || e.members.some(m => Math.hypot(m.x - p.x, m.z - p.z) < 4);
      if (near !== !!e.talkable) showPrompt(near ? `<b>E</b> Talk${e.kind === 'trader' ? ' to the travellers' : ''}` : '');
      e.talkable = near;
      if (!e.spotted && d < 14) {
        e.spotted = true;
      }
    }
    if (e.spotted && !e.met && passed(e) && d > 110) {
      if (e.kind !== 'trader') emit('encounter.avoided:' + e.id);
      H.showToast(
        'Behind you',
        e.kind === 'hostile' || e.kind === 'beast' ? 'You have gone round them. They never saw you.' : 'You leave them behind.',
        'On the road'
      );
      e.state = 'gone';
      showPrompt('');
    }
  }
  function sightLine(p, e) {
    // the hills hide them: sample the ground between your eye and their heads
    const ty = W.walkHeight(e.x, e.z) + 1.6;
    for (let k = 1; k < 10; k++) {
      const t = k / 10;
      const x = lerp(p.x, e.x, t),
        z = lerp(p.z, e.z, t);
      if (W.height(x, z) > lerp(p.y, ty, t) + 0.3) return false;
    }
    return true;
  }
  function passed(e) {
    // you are past them along the road
    const p = H.player;
    const [tx, tz] = tangentAt(Math.floor(e.pi));
    const hx = tx * e.dir,
      hz = tz * e.dir;
    return (p.x - e.x) * hx + (p.z - e.z) * hz > 20;
  }
  function approachTick(dt) {
    // hostile men walk at you; parley when they are close
    const e = enc,
      p = H.player;
    let closest = 1e9;
    for (const m of e.members) {
      if (!m.foe) continue;
      const dx = p.x - m.x,
        dz = p.z - m.z,
        d = Math.hypot(dx, dz);
      closest = Math.min(closest, d);
      if (d > 6) {
        const sp = e.riders ? 5.6 : 4.6;
        m.x += (dx / d) * sp * dt;
        m.z += (dz / d) * sp * dt;
        if (m.mounted) J().animate(m.o.userData.horse, sp, dt);
        else J().animate(m.o, sp * 0.6, dt);
      }
      m.o.position.set(m.x, W.walkHeight(m.x, m.z), m.z);
      m.o.rotation.y = Math.atan2(dx, dz);
    }
    if (enc.label) (H.scene.remove(enc.label), (enc.label = null));
    if (closest < 11) openParley(e);
    else if (closest > 130) {
      e.state = 'gone';
      for (const m of e.members) m.free = false;
      emit('encounter.outran:' + e.id);
      H.showToast('Out of reach', 'You have left them behind. They turn back to wait for easier prey.', 'On the road');
    }
  }
  function surround() {
    // ambushed: they step out around you
    const p = H.player;
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    let k = 0;
    const n = enc.members.filter(m => m.foe).length;
    for (const m of enc.members) {
      if (!m.foe) continue;
      const a = Math.atan2(fx, fz) + (k / Math.max(1, n - 1) - 0.5) * 2.4 + (k % 2 ? Math.PI * 0.15 : 0);
      const r = (m.mounted ? 11 : 7) + (k % 2) * 2;
      m.free = true;
      m.x = p.x + Math.sin(a) * r;
      m.z = p.z + Math.cos(a) * r;
      m.o.position.set(m.x, W.walkHeight(m.x, m.z), m.z);
      m.o.rotation.y = Math.atan2(p.x - m.x, p.z - m.z);
      k++;
    }
    if (enc.label) {
      H.scene.remove(enc.label);
      enc.label = null;
    }
  }
  function leaveTick(dt) {
    // after a peaceful parley, hostile men melt away off the road
    const e = enc,
      p = H.player;
    let far = true;
    for (const m of e.members) {
      if (!m.foe) continue;
      m.free = true;
      const dx = m.x - p.x,
        dz = m.z - p.z,
        d = Math.hypot(dx, dz) || 1;
      m.x += (dx / d) * 4 * dt + e.nx * e.side * 2 * dt;
      m.z += (dz / d) * 4 * dt + e.nz * e.side * 2 * dt;
      m.o.position.set(m.x, W.walkHeight(m.x, m.z), m.z);
      m.o.rotation.y = Math.atan2(dx, dz);
      if (m.mounted) J().animate(m.o.userData.horse, 3, dt);
      else J().animate(m.o, 2.5, dt);
      if (d < 90) far = false;
    }
    if (far) despawn();
  }

  // ---------------------------------------------------------------- parley: the card, with the ladder's choices
  let ui = null,
    ov = null,
    panel = null,
    snapPending = 0;
  const snapCv = document.createElement('canvas');
  snapCv.width = 640;
  snapCv.height = 300;
  const FIGHT_RE = /fight|defend|form a circle/i,
    FLEE_RE = /flee|run for|push for the nearest|outrun/i;
  function visibleWealth(X) {
    const s = S();
    return (X.cargo || 0) + s.coins * 0.5;
  }
  function bribeFor(X) {
    return Math.max(8, Math.round(6 + visibleWealth(X) * 0.07));
  }
  function buildChoices(e) {
    const { ev, X, kind } = e;
    const s = S();
    const out = [];
    for (const c of ev.choices) {
      if (kind === 'hostile' && FLEE_RE.test(c.t)) continue;
      if (kind === 'hostile' && FIGHT_RE.test(c.t)) continue;
      out.push({ t: c.t, card: c });
    }
    if (kind === 'hostile') {
      const b = Math.round(bribeFor(X) * (e.angry ? 1.5 : 1));
      if (!e.triedPay)
        out.unshift({
          t: `Offer them silver (${fmt(b)} ${cur()})`,
          why: 'They judge the price by how much you look worth robbing.',
          req: () => s.coins >= b,
          act: 'pay',
          amt: b,
        });
      if (!e.triedTalk) {
        const pz = s.paiza && X.realm && REALMS[X.realm] && REALMS[X.realm].mongol;
        const p = clamp(0.15 + s.rep * 0.006 + (pz ? 0.3 : 0) - (e.ambushed ? 0.08 : 0), 0.05, 0.9);
        out.push({ t: 'Talk your way past', p, why: `Depends on your reputation (${Math.round(s.rep)})${pz ? ' and your paiza' : ''}`, act: 'talk' });
      }
      if (!e.triedBluff) {
        const p = (H.cvNight && H.cvNight() ? 0.5 : 0.38) - (e.ambushed ? 0.1 : 0);
        out.push({
          t: pick([
            'Tell them a Mamluk patrol is an hour behind you',
            'Say the caravan behind you has twenty guards',
            "Show them a seal and claim the emir's protection",
          ]),
          p,
          why: "If they don't believe you, there is no more talking",
          act: 'bluff',
        });
      }
      const fp = fleeChance(e, false),
        fp2 = fleeChance(e, true);
      out.push({ t: 'Run for it', p: fp, why: S().mount !== 'foot' ? 'You are mounted' : 'On foot, with your animals', act: 'flee' });
      if (Object.keys(s.cargo).some(g => s.cargo[g] > 0))
        out.push({ t: 'Cut a load loose and run', p: fp2, why: 'They stop for the load; you lose it', act: 'flee', drop: true });
      const fc = ev.choices.find(c => FIGHT_RE.test(c.t));
      const nf = e.members.filter(m => m.foe).length;
      const al = allyCount();
      out.push({
        t: fc ? fc.t : 'Fight',
        fightCard: fc,
        act: 'fight',
        why: `A real fight: ${nf} of them${e.riders ? ' on horseback' : ''}${al ? `, ${al} of your men with you` : ''}. Click to strike; 1 2 3 weapons; Q slows time.`,
      });
    }
    return out;
  }
  function fleeChance(e, drop) {
    const s = S();
    let p =
      0.28 +
      (s.mount === 'horse' ? 0.35 : s.mount !== 'foot' ? 0.18 : 0) +
      (drop ? 0.25 : 0) -
      (e.ambushed ? 0.15 : 0) -
      (e.riders ? 0.15 : 0) -
      Math.min(0.15, s.packCount() * 0.03);
    return clamp(p, 0.05, 0.92);
  }
  function openParley(e) {
    if (e !== enc && !e.noSpawn) return;
    ui = 'parley';
    e.met = true;
    e.state = 'parley';
    showPrompt('');
    if (!e.noSpawn) {
      const s = S();
      s.events++;
      if (e.ev.once) s.usedOnce[e.ev.id] = 1;
      E().n++;
    } else {
      const s = S();
      s.events++;
      if (e.ev.once) s.usedOnce[e.ev.id] = 1;
    }
    emit('parley.open:' + e.id, { kind: e.kind, ambushed: !!e.ambushed });
    for (const k in H.keys) H.keys[k] = false;
    H.player.auto = false;
    if (!e.noSpawn) {
      const p = H.player;
      let bx = 0,
        bz = 0,
        n = 0;
      for (const m of e.members) {
        bx += m.x;
        bz += m.z;
        n++;
      }
      if (n) {
        const yaw = Math.atan2(-(bx / n - p.x), -(bz / n - p.z));
        p.yaw = yaw;
        p.pitch = -0.05;
      }
    }
    cur_ = e;
    e.choices = buildChoices(e);
    snapPending = e.noSpawn ? 0 : 2;
    if (!snapPending) showPanel(false);
  }
  let cur_ = null;
  {
    const o = H.postRender;
    H.postRender = () => {
      if (o) o();
      if (!snapPending) return;
      if (--snapPending > 0) return;
      const src = H.renderer.domElement;
      const g = snapCv.getContext('2d');
      const sw = src.width,
        sh = src.height;
      const ar = snapCv.width / snapCv.height;
      let cw = sw,
        chh = sw / ar;
      if (chh > sh) {
        chh = sh;
        cw = sh * ar;
      }
      try {
        g.drawImage(src, (sw - cw) / 2, (sh - chh) / 2 - sh * 0.05, cw, chh, 0, 0, snapCv.width, snapCv.height);
      } catch (err) {}
      showPanel(true);
    };
  }
  const pct = p => Math.round(clamp(p, 0.03, 0.97) * 100) + '%';
  function cardText(e, s) {
    // 0.5: the brigands' card no longer talks of laden animals when you have none
    let txt = typeof e.ev.text === 'function' ? e.ev.text(s, e.X) : e.ev.text;
    if (!s.packCount()) txt = txt.replace(/your laden animals/g, 'your pack').replace(/laden animals/g, 'your pack');
    return txt;
  }
  function showPanel(img) {
    const e = cur_;
    const s = S();
    if (document.pointerLockElement) document.exitPointerLock();
    H.setPauseWanted(false);
    const txt = cardText(e, s);
    const pre = e.ambushed
      ? '<p class="mx-dim"><b>They saw you first.</b> There is no going round them now.</p>'
      : e.kind === 'hostile' && e.spotted
        ? '<p class="mx-dim">You saw them coming, and chose to meet them.</p>'
        : '';
    let ch = '';
    e.choices.forEach((c, i) => {
      const okReq = c.req ? c.req(s) : c.card && c.card.req ? c.card.req(s, e.X) : true;
      const pr = c.p !== undefined ? c.p : c.card && c.card.p ? c.card.p(s, e.X) : null;
      const why = c.why || (c.card && c.card.why ? c.card.why(s, e.X) : '');
      ch += `<button class="mx-choice" data-enc="${i}" ${okReq ? '' : 'disabled'}><span>${c.t}</span>${pr !== null && pr !== undefined ? `<em>${pct(pr)} chance${why ? ' · ' + why : ''}</em>` : why ? `<em>${why}</em>` : ''}${okReq ? '' : '<em>Not possible</em>'}</button>`;
    });
    panel.className = 'mx-panel evt';
    panel.innerHTML = `${img ? `<div class="mx-evimg"><img src="${snapCv.toDataURL('image/jpeg', 0.85)}"><div class="mx-evt">${e.ev.title}</div></div>` : `<div class="mx-evbody" style="padding-bottom:0"><div class="mx-t">${e.ev.title}</div></div>`}<div class="mx-evbody">${pre}<p>${txt}</p><div class="mx-choices">${ch}</div></div>`;
    ov.classList.add('show');
  }
  function result(title, html, then) {
    panel.querySelector('.mx-evbody:last-child').innerHTML =
      `<p class="mx-dim">${title}</p><p>${html}</p><button class="mx-big" data-enc="done">Continue</button>`;
    cur_.after = then || 'done';
    J().dropOverflow();
    J().rebuildCaravan();
    J().hud();
  }
  function choose(i) {
    const e = cur_;
    const c = e.choices[i];
    const s = S();
    const M = J().M;
    if (!c) return;
    if (c.req && !c.req(s)) return;
    if (c.card && c.card.req && !c.card.req(s, e.X)) return;
    const ok = p => rnd() < clamp(p, 0.03, 0.97);
    if (c.act === 'fight') {
      emit('parley.fight:' + e.id);
      e.fightCard = c.fightCard;
      closePanel();
      startFight(e);
      return;
    }
    if (c.act === 'pay') {
      e.triedPay = true;
      s.coins -= c.amt;
      emit('parley.pay:' + e.id, { amt: c.amt });
      s.rep = Math.max(0, s.rep - 1);
      result(
        c.t,
        `Their leader weighs the purse in his hand, spits, and waves his men off the road. You go on ${fmt(c.amt)} ${cur()} lighter.`,
        'leave'
      );
      return;
    }
    if (c.act === 'talk') {
      e.triedTalk = true;
      const y = ok(c.p);
      emit('parley.talk:' + (y ? 'ok' : 'fail'), { id: e.id });
      if (y) {
        M.rep(1);
        result(
          c.t + ' — <b class="mx-ok">it works</b>',
          pick([
            "You talk about the road, the price of bread and the emir's new taxes, and somewhere in it they decide you are not worth the trouble. They let you pass.",
            'One of them knows a man you traded with in Acre. After that it is all handshakes, and they even tell you which well ahead is sweet.',
            'You speak to the leader as an equal and offer him nothing. He laughs and stands aside.',
          ]),
          'leave'
        );
      } else {
        e.angry = true;
        e.choices = buildChoices(e);
        result(
          c.t + ' — <b class="mx-bad">it fails</b>',
          'They hear you out and laugh. "Pretty words. Now the silver." The price has gone up.',
          'again'
        );
      }
      return;
    }
    if (c.act === 'bluff') {
      e.triedBluff = true;
      e.triedTalk = true;
      e.triedPay = true;
      const y = ok(c.p);
      emit('parley.bluff:' + (y ? 'ok' : 'fail'), { id: e.id });
      if (y) {
        result(
          c.t + ' — <b class="mx-ok">they believe you</b>',
          "Glances pass between them. Nobody wants to be caught on an open road by the Sultan's horsemen. They melt away into the rocks.",
          'leave'
        );
      } else {
        e.choices = buildChoices(e).filter(x => x.act === 'flee' || x.act === 'fight');
        result(c.t + ' — <b class="mx-bad">they don\'t believe you</b>', '"Liar." Their leader draws. There is no more talking.', 'again');
      }
      return;
    }
    if (c.act === 'flee') {
      const y = ok(c.p);
      emit('flee.' + (y ? 'ok' : 'fail'), { id: e.id, drop: !!c.drop });
      let lost = '';
      if (c.drop) {
        const g = Object.keys(s.cargo)
          .filter(g => !GOOD[g].quest && s.cargo[g] > 0)
          .sort((a, b) => GOOD[b].base - GOOD[a].base)[0];
        if (g) {
          const n = Math.max(1, Math.round(s.cargo[g] * 0.5));
          s.cargo[g] -= n;
          if (!s.cargo[g]) {
            delete s.cargo[g];
            delete s.basis[g];
          }
          lost = ` You cut loose ${n} ${GOOD[g].unit}${n > 1 ? 's' : ''} of ${J().lcName(GOOD[g].name)} and leave it in the road.`;
        }
      }
      const cv = s.cv;
      if (cv) cv.fat = Math.max(0, cv.fat - 0.12);
      if (y) {
        result(
          c.t + ' — <b class="mx-ok">you get away</b>',
          `You drive the animals off the road at a run and don't stop until the men are out of sight.${lost} The run has cost you strength.`,
          'flee'
        );
      } else {
        result(c.t + ' — <b class="mx-bad">they catch you</b>', `They are faster than you.${lost} You have to fight.`, 'fightNow');
      }
      return;
    }
    // the card's own choice (a toll, a trade, a kindness)
    const cc = c.card;
    const pr = cc.p ? clamp(cc.p(s, e.X), 0.03, 0.97) : 1;
    const y = rnd() < pr;
    const res = y ? cc.ok(s, e.X, M) : cc.bad ? cc.bad(s, e.X, M) : cc.ok(s, e.X, M);
    emit('encounter.choice:' + e.id, { t: cc.t, ok: y });
    s.coins = Math.max(0, s.coins);
    s.rep = clamp(s.rep, 0, 100);
    result(
      cc.t + (cc.p ? (y ? ' — <b class="mx-ok">success</b>' : ' — <b class="mx-bad">failure</b>') : ''),
      res,
      e.kind === 'hostile' ? 'leave' : 'done'
    );
  }
  function after() {
    const e = cur_;
    const how = e.after;
    if (how === 'again') {
      showPanel(!e.noSpawn);
      return;
    }
    closePanel();
    if (how === 'camp') {
      cur_ = null;
      const fn = e.resume,
        lines = e.lines;
      if (e.g) H.scene.remove(e.g);
      if (fn) fn(lines);
      return;
    }
    if (how === 'fightNow') {
      startFight(e, true);
      return;
    }
    if (e.noSpawn) {
      E().next = rr(55, 120);
      cur_ = null;
      J().save();
      return;
    }
    if (how === 'leave') {
      e.state = 'leave';
    } else if (how === 'flee') {
      e.state = 'gone';
      for (const m of e.members) m.free = false;
      const p = H.player;
      const fx = -Math.sin(p.yaw),
        fz = -Math.cos(p.yaw);
      p.x -= fx * 40;
      p.z -= fz * 40;
      p.y = W.walkHeight(p.x, p.z) + 1.7;
    } else {
      e.state = 'gone';
      e.parked = false;
    }
    cur_ = null;
    J().save();
  }
  function closePanel() {
    ui = null;
    ov.classList.remove('show');
    panel.innerHTML = '';
    H.setPauseWanted(true);
    H.tryLock();
  }

  // ================================================================ THE FIGHT, IN THE WORLD (0.4; deepened in 0.5)
  const WP = {
    dagger: { name: 'Dagger', melee: true, reach: 1.9, swing: 0.22 },
    sword: { name: 'Arming sword', melee: true, reach: 2.9, swing: 0.3 },
    spear: { name: 'Spear', melee: true, reach: 3.8, swing: 0.45, close: 1.5 },
    brand: { name: 'Burning brand', melee: true, reach: 1.7, swing: 0.3, fire: true },
    sling: { name: 'Sling', ranged: true, speed: 34, grav: 9, cool: 1.05, ammo: null },
    bow: { name: 'Simple bow', ranged: true, speed: 62, grav: 5, cool: 0.8, ammo: 'arrows' },
  };
  const F = {
    on: false,
    foes: [],
    allies: [],
    anim: [],
    shots: [],
    fx: [],
    loose: [],
    pouches: [],
    hp: 3,
    max: 3,
    inv: 0,
    swing: -1,
    swingHit: false,
    cool: 0,
    slot: 'weapon',
    lostHp: 0,
    t: 0,
    enc: null,
    vm: {},
    bob: 0,
    focus: 1,
    fmax: 1,
    slow: false,
    rmb: false,
    block: false,
    brace: false,
    courage: 100,
    broke: false,
    kind: 'men',
    fire: null,
    brandT: 0,
    opts: {},
    biteT: 0,
  };
  let hudEl = null,
    flashEl = null,
    fadeEl = null,
    xEl = null,
    slowEl = null;
  function weaponKey() {
    const s = S();
    if (F.slot === 'brand') return 'brand';
    if (F.slot === 'side') return 'dagger';
    return s.arms[F.slot] || (F.slot === 'weapon' ? 'dagger' : 'sling');
  }
  const shieldOk = () => {
    const s = S();
    return s.arms.shield && (s.arms.shieldHp ?? SHP) > 0;
  };
  function armourHits(s, on) {
    if (!on || !s.arms.armour || !ARMS[s.arms.armour]) return 0;
    return ARMS[s.arms.armour].hits || 1;
  }
  function focusMax() {
    const s = S();
    return clamp(1 - 0.15 * (s.wounds || 0) - (s.serious ? 0.3 : 0), 0.25, 1);
  }
  function allyKinds() {
    const s = S();
    const out = [];
    for (const k of ['guard', 'bowman', 'archer', 'crossbow']) for (let i = 0; i < (s.hires[k] || 0); i++) out.push(k);
    return out.slice(0, 6);
  }
  const allyCount = () => allyKinds().length;

  // ---- start
  function startFight(e, caught, opts) {
    opts = opts || {};
    const s = S();
    const p = H.player;
    snapPending = 0; // a fight never reopens the parley picture
    F.on = true;
    F.enc = e;
    F.opts = opts;
    F.foes.length = 0;
    F.allies.length = 0;
    F.anim.length = 0;
    F.t = 0;
    F.inv = 0;
    F.swing = -1;
    F.cool = 0;
    F.lostHp = 0;
    F.slot = 'weapon';
    F.won = false;
    F.kind = e.beast === 'wolves' ? 'wolves' : e.beast === 'tiger' ? 'tiger' : e.beast === 'wild_elephants' ? 'elephant' : 'men';
    F.max = 3 + armourHits(s, opts.armourOn !== false);
    F.hp = F.max;
    F.fmax = focusMax();
    F.focus = caught || opts.surprised ? 0 : F.fmax;
    F.slow = false;
    F.courage = 100;
    F.broke = false;
    F.fire = opts.fire || null;
    F.brandT = 0;
    F.biteT = 0;
    F.stolen = [];
    F.killedA = [];
    F.serious = 0;
    F.collapsed = false;
    F.pouchN = 0;
    F.trampled = false;
    e.state = 'fight';
    if (e.label) {
      H.scene.remove(e.label);
      e.label = null;
    }
    // your animals: they stand where they are (and shy away from the fight); raiders may cut them loose
    for (const fo of J().followers)
      if (fo.t === 'a' && fo.obj.visible !== false) {
        const o = fo.obj;
        F.anim.push({
          fo,
          o,
          x: o.position.x,
          z: o.position.z,
          kind: fo.kind,
          taken: null,
          gone: false,
          bites: 0,
          px: 0,
          pz: 0,
          panic: rr(0.8, 1.8),
        });
      }
    // the band
    const nMen = e.members.filter(m => m.foe).length;
    F.band = nMen;
    let cutters = F.kind === 'men' && F.anim.length && (CUTTERS[e.id] || e.camp) ? (nMen >= 6 ? 2 : 1) : 0;
    for (const m of e.members) {
      if (!m.foe) continue;
      const T = TYPES[m.type];
      const mounted = !!m.mounted;
      let role = T.beast ? m.type.replace('lead', '') : m.type === 'archer' ? (mounted ? 'harcher' : 'archer') : mounted ? 'lancer' : 'foot';
      if (cutters > 0 && !T.beast && m.type !== 'champion' && m.type !== 'archer') {
        role = 'cutter';
        cutters--;
      }
      const o = m.o;
      const u = mounted ? o.userData.man.userData : o.userData;
      const f = {
        m,
        o,
        u,
        type: m.type,
        T,
        role,
        mounted,
        lead: m.type === 'champion' || m.type === 'leadwolf',
        x: m.x,
        z: m.z,
        yaw: o.rotation.y,
        st: role === 'tiger' ? 'stalk' : role === 'wolf' ? 'circle' : role === 'bull' ? 'charge' : 'hunt',
        t: rr(0.1, 0.9),
        hp: T.hp,
        shield: T.shield || 0,
        ph: rnd() * TAU,
        mv: 0,
        rad: role === 'bull' ? 1.5 : role === 'tiger' ? 0.7 : role === 'wolf' ? 0.45 : mounted ? 0.9 : 0.42 * T.scale,
        speed: T.speed * rr(0.92, 1.08) * (mounted ? 2.2 : 1),
        flinch: 0,
        side: rnd() < 0.5 ? -1 : 1,
        down: 0,
        tg: null,
        tgT: rr(1, 2.5),
        cutT: 0,
        leadA: null,
        gone: false,
      };
      if (role === 'wolf') {
        f.ang = Math.atan2(f.x - p.x, f.z - p.z);
        f.circR = rr(11, 16);
        f.t = rr(1.5, 3.5);
      }
      if (role === 'lancer') {
        f.st = 'wheel';
        f.t = rr(0.3, 1.4);
      }
      F.foes.push(f);
    }
    if (caught)
      for (const f of F.foes) {
        if (f.role === 'wolf' || f.role === 'tiger' || f.role === 'bull') continue;
        const d = Math.hypot(f.x - p.x, f.z - p.z);
        const r = f.mounted ? 10 : 5;
        if (d > r + 1) {
          f.x = p.x + ((f.x - p.x) / d) * r;
          f.z = p.z + ((f.z - p.z) / d) * r;
        }
      }
    // your guards and bowmen step out of the line and fight
    spawnAllies();
    E().fights++;
    emit('combat.start:' + (e.camp ? 'camp' : 'road'), { id: e.id, n: F.foes.length, caught: !!caught, allies: F.allies.length, kind: F.kind });
    buildViewModels();
    hudEl.style.display = 'block';
    xEl.style.display = 'block';
    hud();
    if (!opts.quietToast) {
      const al = F.allies.length ? ` Your men fight with you (H: ${E().order === 'hold' ? 'they hold the animals' : 'they stay with you'}).` : '';
      const t =
        F.kind === 'wolves'
          ? ['Wolves!', `The pack comes for the animals. Click to strike, Q to slow time.${al}`]
          : F.kind === 'tiger'
            ? ['Tiger!', `It will crouch before it springs: brace a spear (right mouse) or get out of its way.${al}`]
            : F.kind === 'elephant'
              ? ['The bull charges!', 'Get out of its path and away from the herd. Your animals are in danger too.']
              : [
                  'Fight!',
                  `Click to strike. 1 2 3 weapons${shieldOk() ? ', right mouse to raise the shield' : ''}, Q to slow time. Run 80 paces to break away.${al}`,
                ];
      H.showToast(t[0], t[1], F.kind === 'men' ? `${F.foes.length} against you` : 'Beasts');
    }
    H.tryLock();
  }
  function spawnAllies() {
    const kinds = allyKinds();
    if (!kinds.length) return;
    const p = H.player;
    const ppl = J().followers.filter(fo => fo.t === 'p' && ['guard', 'bowman', 'archer', 'crossbow'].includes(fo.kind));
    kinds.forEach((k, i) => {
      const fo = ppl[i];
      let x, z;
      if (fo && fo.obj.visible !== false && Math.hypot(fo.obj.position.x - p.x, fo.obj.position.z - p.z) < 40) {
        x = fo.obj.position.x;
        z = fo.obj.position.z;
        fo.obj.visible = false;
      } else {
        const a = p.yaw + Math.PI + (i - kinds.length / 2) * 0.5;
        x = p.x + Math.sin(a) * 3;
        z = p.z + Math.cos(a) * 3;
      }
      const o = allyFigure(k);
      H.scene.add(o);
      const ranged = k !== 'guard';
      const a = {
        k,
        o,
        u: o.userData,
        x,
        z,
        yaw: p.yaw,
        hp: k === 'guard' ? 4 : 3,
        max: k === 'guard' ? 4 : 3,
        st: 'idle',
        t: rr(0, 0.6),
        down: 0,
        downs: 0,
        out: false,
        cool: rr(0.4, 1.4),
        ph: rnd() * 6,
        mv: 0,
        rad: 0.42,
        ranged,
        reach: 2.8,
        tg: null,
        fo,
      };
      F.allies.push(a);
    });
  }
  function allyFigure(k) {
    const L = window.HERO.randomLook('m');
    L.robe = k === 'archer' ? '#5a3a6a' : pick(['#2f4f6f', '#2f5f5a', '#3a4a6a']);
    L.trim = '#c8a03a';
    L.hose = '#2a2420';
    L.headOverride = k === 'archer' ? 'helm' : pick(['helm', 'coif', 'turban']);
    L.hatHex = '#e8dcc0';
    const f = window.HERO.makeFigure(L, { weapon: k === 'crossbow' ? 'crossbow' : null });
    const arms = f.userData.arms;
    if (k === 'guard') {
      addSpear(arms);
      addShield(f, arms, 0x2f4f6f, 0xc8a03a);
    } else if (k !== 'crossbow') addBow(f, arms);
    f.traverse(o => {
      if (o.isMesh) o.castShadow = true;
    });
    return bakeFigure(f);
  }

  // ---- view models
  function buildViewModels() {
    if (F.vm.built) return;
    F.vm.built = true;
    const cam = H.camera;
    if (!cam.parent) H.scene.add(cam);
    const skin = 0xc48a5c;
    const mk = () => {
      const g = new THREE.Group();
      cam.add(g);
      g.visible = false;
      return g;
    };
    const nos = g =>
      g.traverse(o => {
        o.castShadow = false;
      });
    const sw = (F.vm.sword = mk());
    part(sw, 0.035, 0.2, 0.035, 0x3a2a1c, 0, -0.02, 0);
    part(sw, 0.2, 0.03, 0.05, 0xc9a44a, 0, 0.1, 0);
    part(sw, 0.05, 0.85, 0.014, 0xd4d8dc, 0, 0.54, 0);
    part(sw, 0.05, 0.05, 0.05, 0xc9a44a, 0, -0.14, 0);
    part(sw, 0.09, 0.1, 0.1, skin, 0, 0, 0);
    nos(sw);
    const dg = (F.vm.dagger = mk());
    part(dg, 0.03, 0.14, 0.03, 0x3a2a1c, 0, -0.02, 0);
    part(dg, 0.12, 0.025, 0.04, 0x8a8e94, 0, 0.07, 0);
    part(dg, 0.04, 0.34, 0.012, 0xd4d8dc, 0, 0.26, 0);
    part(dg, 0.09, 0.1, 0.1, skin, 0, 0, 0);
    nos(dg);
    const sp = (F.vm.spear = mk());
    part(sp, 0.035, 0.035, 2.2, 0x6a4a2a, 0, 0, -0.55);
    part(sp, 0.06, 0.02, 0.26, 0xd4d8dc, 0, 0, -1.75);
    part(sp, 0.09, 0.1, 0.1, skin, 0, 0, 0);
    part(sp, 0.09, 0.1, 0.1, skin, -0.05, -0.02, 0.35);
    nos(sp);
    const br = (F.vm.brand = mk());
    part(br, 0.05, 0.6, 0.05, 0x3a2a1c, 0, 0.2, 0);
    F.vm.flame = part(br, 0.14, 0.22, 0.14, 0xff9a2a, 0, 0.6, 0);
    part(br, 0.08, 0.14, 0.08, 0xffe08a, 0, 0.62, 0);
    part(br, 0.09, 0.1, 0.1, skin, 0, 0, 0);
    nos(br);
    const b = (F.vm.bow = mk());
    part(b, 0.028, 0.5, 0.035, 0x6a4a2a, 0, 0, 0);
    for (const sg of [-1, 1]) {
      const t = part(b, 0.024, 0.3, 0.03, 0x6a4a2a, 0, sg * 0.37, 0.05);
      t.rotation.x = sg * 0.4;
    }
    part(b, 0.006, 0.96, 0.006, 0xe8dcc0, 0, 0, 0.13);
    part(b, 0.08, 0.1, 0.09, skin, 0, 0, 0);
    const a = (F.vm.arrow = new THREE.Group());
    b.add(a);
    part(a, 0.014, 0.014, 0.8, 0x6a4a2a, 0.04, 0.03, -0.22);
    part(a, 0.03, 0.03, 0.06, 0x8a8e94, 0.04, 0.03, -0.64);
    nos(b);
    const sl = (F.vm.sling = mk());
    part(sl, 0.06, 0.07, 0.07, skin, 0, 0, 0);
    part(sl, 0.008, 0.3, 0.008, 0xc8b890, -0.015, -0.16, 0);
    part(sl, 0.008, 0.3, 0.008, 0xc8b890, 0.015, -0.16, 0);
    F.vm.pouch = part(sl, 0.07, 0.04, 0.05, 0x6a4a2a, 0, -0.32, 0);
    F.vm.stone = part(sl, 0.04, 0.04, 0.04, 0x8a8680, 0, -0.3, 0);
    nos(sl);
    const sh = (F.vm.shield = mk());
    part(sh, 0.34, 0.34, 0.025, 0x7a5a32, 0, 0, 0);
    part(sh, 0.27, 0.27, 0.03, 0x8a2a1e, 0, 0, 0.004);
    part(sh, 0.07, 0.07, 0.04, 0xc8ccd0, 0, 0, 0.01);
    nos(sh);
  }
  function updViewModel(dt) {
    const k = weaponKey();
    for (const w of ['sword', 'dagger', 'spear', 'brand', 'bow', 'sling']) if (F.vm[w]) F.vm[w].visible = F.on && w === k;
    const melee = WP[k] && WP[k].melee && k !== 'brand';
    if (F.vm.shield) {
      F.vm.shield.visible = F.on && shieldOk() && melee;
      if (F.vm.shield.visible) {
        const up = F.block;
        F.vm.shield.position.set(up ? -0.2 : -0.62, up ? -0.22 : -0.56, up ? -0.62 : -0.8);
        F.vm.shield.rotation.set(up ? 0 : -0.35, up ? 0.15 : 0.75, 0);
      }
    }
    if (!F.on) return;
    const bob = Math.sin(F.bob) * 0.012,
      bob2 = Math.abs(Math.cos(F.bob)) * 0.012;
    const s = S();
    if (k === 'spear') {
      const g = F.vm.spear;
      const sv = F.swing;
      const br = F.brace ? 1 : 0;
      const q = sv < 0 ? 0 : sv < 0.45 ? sv / 0.45 : 1 - (sv - 0.45) / 0.55;
      g.position.set(0.26 + bob - br * 0.1, -0.3 + bob2 + br * 0.06, -0.35 - q * 0.55);
      g.rotation.set(br * 0.12, 0, 0);
    } else if (k === 'sword' || k === 'dagger' || k === 'brand') {
      const g = F.vm[k];
      const sv = F.swing;
      const L = k === 'dagger' ? 0.7 : 1;
      if (sv < 0) {
        g.position.set(0.34 + bob, -0.36 + bob2, -0.55);
        g.rotation.set(-0.35, 0, -0.3);
      } else {
        const e = sv < 0.6 ? sv / 0.6 : 1,
          back = sv < 0.6 ? 0 : (sv - 0.6) / 0.4;
        const q = e * e * (3 - 2 * e) * (1 - back);
        g.position.set(lerp(0.34, -0.2 * L, q), lerp(-0.36, -0.42, q) + Math.sin(q * Math.PI) * 0.12, lerp(-0.55, -0.62, q));
        g.rotation.set(lerp(-0.35, -1.25, q), 0, lerp(-0.3, 1.5, q));
      }
      if (k === 'brand' && F.vm.flame)
        F.vm.flame.scale.set(0.14 * (1 + Math.sin(performance.now() / 70) * 0.2), 0.22 * (1 + Math.sin(performance.now() / 53) * 0.25), 0.14);
    } else if (k === 'bow') {
      const g = F.vm.bow;
      const has = s.arrows > 0;
      const j = F.swing >= 0 ? Math.sin(F.swing * Math.PI) : 0;
      g.position.set(has ? -0.15 + bob : 0.25, -0.2 + bob2 - j * 0.03, -0.6);
      g.rotation.set(0, 0, has ? 0.12 : 0.5);
      F.vm.arrow.visible = F.cool <= 0 && has;
    } else {
      const g = F.vm.sling;
      const ready = F.cool <= 0;
      const j = F.swing >= 0 ? F.swing : 0;
      g.position.set(0.26 + bob, -0.1 + bob2 + (ready ? 0 : -0.08), -0.62);
      g.rotation.set(j > 0 ? -j * 6.5 : 0, 0, -0.15);
      F.vm.stone.visible = ready;
    }
  }
  function hud() {
    if (!hudEl) return;
    const s = S();
    const k = weaponKey();
    let h = '<div class="enc-hearts">';
    for (let i = 0; i < F.max; i++) h += `<span class="${i < F.hp ? 'on' : ''}">♥</span>`;
    h += '</div>';
    h += `<div class="enc-focus" title="Focus (Q)"><i style="width:${Math.round((F.focus / Math.max(0.01, F.fmax)) * 100)}%" class="${F.slow ? 'on' : ''}"></i><em style="left:${Math.round(F.fmax * 100)}%"></em></div>`;
    const nm = sl => (sl === 'weapon' ? WP[s.arms.weapon || 'dagger'].name : sl === 'ranged' ? WP[s.arms.ranged || 'sling'].name : 'Dagger');
    h += `<div class="enc-w">${['weapon', 'ranged', 'side'].map((sl, i) => `${F.slot === sl ? `<b>${i + 1}</b>` : i + 1} ${nm(sl)}`).join(' · ')}${F.slot === 'brand' ? ' · <b>E</b> Burning brand' : ''}${k === 'bow' ? ` (${s.arrows} arrows)` : ''}${s.arms.shield ? ` · <span class="${shieldOk() ? '' : 'enc-wd'}">shield${shieldOk() ? (F.block ? ' raised' : '') : ' split'}</span>` : ''} · <b>Q</b> focus</div>`;
    const left = F.foes.filter(f => !f.down && !f.gone && f.st !== 'flee').length;
    const al = F.allies.filter(a => !a.out).length;
    h += `<div class="enc-n">${left} standing${F.allies.length ? ` · ${al} of your men (<b>H</b> ${E().order === 'hold' ? 'hold the animals' : 'with me'})` : ''}${s.wounds ? ` · <span class="enc-wd">${s.wounds} wound${s.wounds > 1 ? 's' : ''}</span>` : ''}${s.serious ? ' · <span class="enc-wd">serious wound</span>' : ''}${F.fire && !F.hasBrand && Math.hypot(F.fire.x - H.player.x, F.fire.z - H.player.z) < 4 ? ' · <b>E</b> take a burning brand' : ''}</div>`;
    if (adminMorale && F.kind === 'men') h += `<div class="enc-n">courage ${Math.round(F.courage)}${F.broke ? ' (broken)' : ''}</div>`;
    hudEl.innerHTML = h;
  }
  let adminMorale = false,
    adminFocus = false;

  // ---- you
  function attack() {
    if (!F.on || F.swing >= 0 || ui) return;
    const s = S();
    const k = weaponKey();
    const w = WP[k];
    const p = H.player;
    if (w.ranged) {
      if (F.cool > 0) return;
      if (F.block) return;
      if (w.ammo === 'arrows') {
        if (s.arrows <= 0) {
          H.showToast('No arrows', 'Press 1 for your hand weapon.', 'Bow');
          return;
        }
        s.arrows--;
      }
      F.swing = 0;
      F.melee = false;
      const spread = 0.012 + 0.012 * (s.wounds || 0) + (s.serious ? 0.02 : 0) + (k === 'sling' ? 0.018 : 0);
      const cp = Math.cos(p.pitch),
        fx = -Math.sin(p.yaw) * cp,
        fy = Math.sin(p.pitch),
        fz = -Math.cos(p.yaw) * cp,
        rx = Math.cos(p.yaw),
        rz = -Math.sin(p.yaw);
      const ox = p.x + fx * 0.5 + rx * 0.14,
        oy = p.y - 0.1 + fy * 0.5,
        oz = p.z + fz * 0.5 + rz * 0.14;
      const dx = fx + rr(-spread, spread),
        dy = fy + rr(-spread, spread) * 0.6 + (k === 'sling' ? 0.05 : 0.02),
        dz = fz + rr(-spread, spread);
      const l = Math.hypot(dx, dy, dz);
      addShot('p', k === 'bow' ? 'arrow' : 'stone', ox, oy, oz, (dx / l) * w.speed, (dy / l) * w.speed, (dz / l) * w.speed, w.grav);
      F.cool = w.cool * (1 + 0.08 * (s.wounds || 0) + (s.serious ? 0.15 : 0));
      emit('combat.shot:' + k);
      hud();
      return;
    }
    F.swing = 0;
    F.swingHit = false;
    F.melee = true;
    emit('combat.swing:' + k);
  }
  function meleeHit() {
    const k = weaponKey();
    const w = WP[k];
    const p = H.player;
    const py = W.walkHeight(p.x, p.z);
    for (const f of F.foes) {
      if (f.down || f.gone) continue;
      const dx = f.x - p.x,
        dz = f.z - p.z,
        d = Math.hypot(dx, dz);
      if (d > w.reach + f.rad) continue;
      if (Math.abs(W.walkHeight(f.x, f.z) - py) > 1.6) continue;
      const fa = Math.atan2(-dx, -dz);
      const df = angDiff(fa, p.yaw);
      if (df < 1.0 || d < 1) {
        if (w.close && d < w.close && rnd() < 0.5) {
          burst(f.x, W.walkHeight(f.x, f.z) + 1, f.z, 0xfff2d0, 3);
          continue;
        } // too close for the spear's point
        const r = hitFoe(f, 1, dx, dz, false, 'body', k);
        burst(
          f.x - (dx / d) * 0.3,
          W.walkHeight(f.x, f.z) + (f.role === 'wolf' ? 0.6 : 1.2),
          f.z - (dz / d) * 0.3,
          r === 'block' ? 0xfff2d0 : 0xa3321f,
          7
        );
        if (w.fire && (f.role === 'wolf' || f.role === 'tiger' || f.mounted)) {
          scare(f);
        }
        if (k !== 'spear') break; // the spear's thrust can go through two
      }
    }
  }
  function scare(f) {
    if (f.down || f.gone) return;
    if (f.mounted) {
      unhorse(f, true);
      return;
    }
    f.st = 'flee';
    emit('foe.flee', { type: f.type, why: 'fire' });
  }
  function gainFocus(v) {
    F.focus = Math.min(F.fmax, F.focus + v);
  }
  function hurtPlayer(src, heavy) {
    if (F.inv > 0 || !F.on) return false;
    const s = S();
    const p = H.player;
    // the shield, raised, takes blows and arrows from the front
    if (src && F.block && shieldOk()) {
      const fa = Math.atan2(-(src.x - p.x), -(src.z - p.z));
      if (angDiff(fa, p.yaw) < 1.2) {
        s.arms.shieldHp = Math.max(0, (s.arms.shieldHp ?? SHP) - (src.arrow ? 0.5 : 1));
        gainFocus(0.15);
        emit('combat.block:shield', { left: s.arms.shieldHp });
        burst(p.x - Math.sin(p.yaw) * 0.7, p.y - 0.4, p.z - Math.cos(p.yaw) * 0.7, 0xfff2d0, 6);
        if (s.arms.shieldHp <= 0) {
          emit('shield.split');
          H.showToast('Your shield splits', 'The boards give way. A smith can mend it.', 'The fight');
          F.block = false;
        }
        hud();
        return 'blocked';
      }
    }
    if (src && src.arrow && s.arms.armour && ARMS[s.arms.armour] && ARMS[s.arms.armour].glance && F.max > 3 && rnd() < ARMS[s.arms.armour].glance) {
      emit('combat.glance');
      burst(p.x, p.y - 0.5, p.z, 0xc8ccd0, 4);
      return 'glance';
    }
    F.hp -= heavy ? 2 : 1;
    F.lostHp += heavy ? 2 : 1;
    F.inv = 0.9;
    flashEl.style.opacity = 0.85;
    emit('combat.playerHurt', { hp: F.hp });
    hud();
    if (F.hp <= 0) {
      if (src && src.leader) F.serious = 1;
      endFight('lost');
    }
    return true;
  }
  function maul(why, src) {
    // a tiger's claws, an elephant's feet: a serious wound
    const s = S();
    if (F.inv > 0 || !F.on) return;
    const p = H.player;
    if (why === 'tiger' && src && F.block && shieldOk() && angDiff(Math.atan2(-(src.x - p.x), -(src.z - p.z)), p.yaw) < 1.2) {
      s.arms.shieldHp = Math.max(0, (s.arms.shieldHp ?? SHP) - 2);
      emit('combat.block:shield', { left: s.arms.shieldHp, maul: true });
      burst(p.x - Math.sin(p.yaw) * 0.7, p.y - 0.4, p.z - Math.cos(p.yaw) * 0.7, 0xfff2d0, 8);
      F.inv = 0.8;
      H.player.x -= Math.sin(p.yaw) * -1.2;
      return;
    }
    F.hp -= 1;
    F.lostHp += 1;
    F.inv = 1.2;
    flashEl.style.opacity = 1;
    emit('combat.playerHurt', { hp: F.hp, maul: why });
    hud();
    if (s.serious) {
      F.collapsed = true;
      endFight('lost');
      return;
    }
    addSerious(why);
    H.showToast(
      'A serious wound',
      why === 'tiger'
        ? 'The claws open your shoulder to the bone. Rest will not heal this: you need a physician.'
        : 'You are thrown and trampled. Ribs crack. Rest will not heal this: you need a physician.',
      'Wounds'
    );
    F.fmax = focusMax();
    F.focus = Math.min(F.focus, F.fmax);
    if (F.hp <= 0) endFight('lost');
  }

  // ---- foes
  function courageHit(v) {
    if (F.broke || F.kind === 'elephant' || F.kind === 'tiger') return;
    F.courage -= v;
    if (F.courage <= 15) {
      F.broke = true;
      emit('morale.break:' + (F.enc ? F.enc.id : ''), { kind: F.kind });
      for (const f of F.foes)
        if (!f.down && !f.gone) {
          if (f.leadA && rnd() < 0.5) dropAnimal(f);
          f.st = 'flee';
        }
      H.showToast(
        F.kind === 'wolves' ? 'The pack breaks' : 'They break and run',
        F.kind === 'wolves'
          ? 'The wolves turn tail and lope off into the dark.'
          : 'With their friends down, the rest have had enough. They run for it.',
        'The fight'
      );
    }
  }
  function perDown() {
    return (100 / Math.max(2, F.band / 3)) * 0.85;
  }
  function hitFoe(f, dmg, ix, iz, proj, partHit, wk) {
    if (f.down || f.gone) return 'none';
    const l = Math.hypot(ix, iz) || 1;
    ix /= l;
    iz /= l;
    if (partHit === 'horse' && f.mounted) {
      unhorse(f, false);
      gainFocus(0.2);
      return 'hit';
    }
    if (f.shield > 0) {
      const facing = -(Math.sin(f.yaw) * ix + Math.cos(f.yaw) * iz);
      if (facing > 0.35) {
        f.shield -= proj ? 1 : 2;
        f.flinch = 0.4;
        f.x += ix * 0.4;
        f.z += iz * 0.4;
        if (f.shield <= 0) {
          f.shield = 0;
          if (f.u.shield) f.u.shield.visible = false;
          f.st = 'recover';
          f.t = 0.7;
        }
        emit('combat.block');
        gainFocus(0.05);
        return 'block';
      }
    }
    f.hp -= dmg;
    emit('combat.hit', { type: f.type });
    gainFocus(0.2);
    if (f.leadA) dropAnimal(f);
    if (f.st === 'cut') {
      f.st = 'hunt';
      f.t = 0.6;
    }
    if (f.hp > 0) {
      f.flinch = 0.4;
      if (f.role !== 'bull') {
        f.x += ix * 0.7;
        f.z += iz * 0.7;
      }
      if (f.st !== 'flee' && f.role !== 'bull' && f.role !== 'lancer' && f.role !== 'harcher') {
        f.st = f.role === 'wolf' ? 'retreat' : f.role === 'tiger' ? 'recover' : 'recover';
        f.t = 0.5;
      }
      if (f.role === 'tiger' && f.hp <= 3 && f.st !== 'flee') {
        f.st = 'flee';
        emit('foe.flee', { type: 'tiger' });
        H.showToast('It turns away', 'Bleeding, the tiger slinks back into the grass.', 'The fight');
      }
      if (f.role === 'bull' && f.st !== 'charge') {
        f.st = 'charge';
        f.t = 0;
        f.chargeDir = null;
      }
      courageHit(6);
      return 'hit';
    }
    f.down = 1e-3;
    f.fallYaw = Math.atan2(ix, iz);
    emit('combat.kill', { type: f.type });
    if (F.slow) courageHit(10);
    courageHit(f.lead ? 60 : perDown());
    if (!f.T.beast && rnd() < 0.65) {
      dropPouch(f.x, f.z, Math.round(rr(2, 7)));
      F.pouchN++;
    }
    hud();
    return 'kill';
  }
  function unhorse(f, scared) {
    if (!f.mounted) return;
    const g = f.o;
    const horse = g.userData.horse,
      man = g.userData.man;
    f.mounted = false;
    emit('combat.unhorse', { type: f.type, scared });
    g.remove(horse);
    horse.position.set(f.x, W.walkHeight(f.x, f.z), f.z);
    horse.rotation.y = f.yaw + rr(-1, 1);
    H.scene.add(horse);
    F.loose.push({ o: horse, t: 6, yaw: horse.rotation.y });
    man.position.y = 0;
    const u = man.userData;
    if (u.legs) {
      u.legs[0].rotation.set(0, 0, 0);
      u.legs[1].rotation.set(0, 0, 0);
    }
    if (u.lance) u.lance.visible = false;
    f.rad = 0.42 * f.T.scale;
    f.speed = f.T.speed * rr(0.92, 1.08);
    f.role = f.role === 'harcher' ? 'archer' : f.role === 'cutter' ? 'cutter' : 'foot';
    f.st = 'recover';
    f.t = 1.2;
    f.flinch = 0.6;
    burst(f.x, W.walkHeight(f.x, f.z) + 0.4, f.z, 0xb8a888, 10);
    if (!scared) {
      f.hp -= 1;
      if (f.hp <= 0) {
        f.down = 1e-3;
        f.fallYaw = f.yaw;
        emit('combat.kill', { type: f.type });
        courageHit(f.lead ? 60 : perDown());
        if (rnd() < 0.65) {
          dropPouch(f.x, f.z, Math.round(rr(3, 8)));
          F.pouchN++;
        }
      } else courageHit(8);
    }
    hud();
  }
  function dropAnimal(f) {
    const a = f.leadA;
    if (!a) return;
    a.taken = null;
    a.loose = true;
    f.leadA = null;
    emit('animal.recovered', { kind: a.kind });
  }
  const turnTo = (a, b, m) => {
    let d = ((((b - a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
    return a + clamp(d, -m, m);
  };
  function moveFoe(f, dx, dz, sp, g) {
    let nx = f.x + dx * sp * g,
      nz = f.z + dz * sp * g;
    if (F.fire && (f.role === 'wolf' || f.role === 'tiger') && f.st !== 'flee') {
      const fd = Math.hypot(nx - F.fire.x, nz - F.fire.z);
      if (fd < F.fire.r) {
        nx = F.fire.x + ((nx - F.fire.x) / (fd || 1)) * F.fire.r;
        nz = F.fire.z + ((nz - F.fire.z) / (fd || 1)) * F.fire.r;
      }
    }
    f.x = nx;
    f.z = nz;
    f.mv = sp;
    if (H.resolveCollisions) H.resolveCollisions(f);
  }
  // who a foe goes for: you, one of your men, or (for cutters, wolves, the tiger) an animal
  function chooseTarget(f) {
    const p = H.player;
    const liveA = F.allies.filter(a => !a.out && a.down <= 0);
    const anims = F.anim.filter(a => !a.gone && !a.taken);
    if (f.role === 'cutter') {
      let best = null,
        bd = 1e9;
      for (const a of anims) {
        const d = Math.hypot(a.x - f.x, a.z - f.z);
        if (d < bd) {
          bd = d;
          best = a;
        }
      }
      f.tg = best ? { an: best } : null;
      return;
    }
    if (f.role === 'wolf' || f.role === 'tiger') {
      if (anims.length && rnd() < (f.role === 'wolf' ? 0.6 : 0.4)) {
        f.tg = { an: pick(anims) };
        return;
      }
    }
    const near = liveA.filter(a => Math.hypot(a.x - f.x, a.z - f.z) < 14);
    f.tg = near.length && rnd() < (f.role === 'archer' || f.role === 'harcher' ? 0.25 : 0.4) ? { al: pick(near) } : null;
  }
  function tgPos(f) {
    const t = f.tg;
    if (!t) return [H.player.x, H.player.z];
    if (t.an) return [t.an.x, t.an.z];
    return [t.al.x, t.al.z];
  }
  function tgValid(f) {
    const t = f.tg;
    if (!t) return true;
    if (t.an) return !t.an.gone && (!t.an.taken || t.an.taken === f);
    return !t.al.out && t.al.down <= 0;
  }
  function strikeTarget(f, heavy) {
    // the blow lands on whoever the foe was going for
    const t = f.tg;
    const p = H.player;
    if (!t) {
      const src = { x: f.x, z: f.z, leader: f.lead };
      return hurtPlayer(src, heavy);
    }
    if (t.al) {
      hurtAlly(t.al, f);
      return true;
    }
    if (t.an) {
      biteAnimal(t.an, f);
      return true;
    }
  }
  function biteAnimal(a, f) {
    if (a.gone) return;
    a.bites++;
    F.biteT = 0;
    emit(f.role === 'wolf' ? 'wolf.attack' : 'animal.hurt', { kind: a.kind, by: f.role });
    burst(a.x, W.walkHeight(a.x, a.z) + 1, a.z, 0xa3321f, 6);
    a.panic = 1.5;
    if (f.role === 'tiger' || a.bites >= 3) {
      a.gone = true;
      a.dead = true;
      F.killedA.push(a.kind);
      a.o.visible = false;
      emit('animal.killed', { kind: a.kind, by: f.role });
      H.showToast(
        f.role === 'tiger' ? 'The tiger takes an animal' : 'The wolves pull one down',
        `Your ${J().lcName(PACK[a.kind] ? PACK[a.kind].name : a.kind)} is dead.`,
        'The fight'
      );
      if (f.role === 'tiger') {
        f.st = 'flee';
        f.drag = a;
      }
    }
  }
  function nearestAnimalTo(x, z) {
    let bd = 1e9;
    for (const a of F.anim) if (!a.gone) bd = Math.min(bd, Math.hypot(a.x - x, a.z - z));
    return bd;
  }
  function updFoe(f, g) {
    const T = f.T;
    const p = H.player;
    const fy = W.walkHeight(f.x, f.z);
    if (f.gone) return;
    if (f.down) {
      f.down += g;
      const k = clamp(f.down / 0.45, 0, 1);
      f.o.position.set(f.x, fy + 0.1 * k, f.z);
      if (T.beast) f.o.rotation.set(0, f.yaw, 1.5 * k * k, 'YXZ');
      else f.o.rotation.set(-1.5 * k * k, f.yaw, 0, 'YXZ');
      return;
    }
    if (!tgValid(f)) f.tg = null;
    f.tgT -= g;
    if (f.tgT <= 0) {
      f.tgT = rr(2, 3.5);
      if ((f.role !== 'lancer' || f.st === 'wheel') && !(f.role === 'cutter' && (f.leadA || f.st === 'cut'))) chooseTarget(f);
    }
    const [tx, tz] = tgPos(f);
    const dx = tx - f.x,
      dz = tz - f.z,
      dist = Math.hypot(dx, dz) || 1e-3,
      ux = dx / dist,
      uz = dz / dist;
    f.mv = 0;
    const pdx = p.x - f.x,
      pdz = p.z - f.z,
      pd = Math.hypot(pdx, pdz) || 1e-3;
    if (f.flinch > 0) f.flinch -= g;
    if (f.st === 'flee') {
      // run away from you, off into the country
      const sp = (f.role === 'bull' ? 4 : f.speed) * 1.15;
      f.yaw = turnTo(f.yaw, Math.atan2(-pdx, -pdz), 4 * g);
      moveFoe(f, Math.sin(f.yaw), Math.cos(f.yaw), sp, g);
      if (f.leadA) {
        const a = f.leadA;
        a.x = f.x - Math.sin(f.yaw) * 2.2;
        a.z = f.z - Math.cos(f.yaw) * 2.2;
      }
      if (f.drag) {
        const a = f.drag;
        a.o.visible = false;
      }
      if (pd > (f.leadA ? 90 : 70)) {
        f.gone = true;
        f.o.visible = false;
        if (f.leadA) {
          const a = f.leadA;
          a.gone = true;
          a.o.visible = false;
          F.stolen.push(a.kind);
          emit('animal.stolen', { kind: a.kind });
          H.showToast('Gone', `A raider gets away with your ${J().lcName(PACK[a.kind] ? PACK[a.kind].name : a.kind)} and its load.`, 'The fight');
          f.leadA = null;
        }
      }
      poseFoe(f, g, fy);
      return;
    }
    const R = f.role;
    if (R === 'archer') {
      f.yaw = turnTo(f.yaw, Math.atan2(dx, dz), 5 * g);
      if (f.st === 'hunt') {
        f.t -= g;
        if (f.t > 0) {
        } else if (dist < 10) moveFoe(f, -ux * 0.8 - uz * f.side * 0.6, -uz * 0.8 + ux * f.side * 0.6, f.speed * 0.8, g);
        else if (dist > T.range) moveFoe(f, ux, uz, f.speed, g);
        else {
          f.st = 'draw';
          f.t = T.wind;
        }
      } else if (f.st === 'draw') {
        f.t -= g;
        if (dist < 5) f.st = 'hunt';
        else if (f.t <= 0) {
          foeShoot(f, tx, tz);
          f.st = 'recover';
          f.t = T.recover + rnd() * 0.6;
        }
      } else if (f.st === 'recover') {
        f.t -= g;
        if (dist < 9) moveFoe(f, -ux, -uz, f.speed * 0.7, g);
        else if (dist > 13 && dist < T.range) moveFoe(f, -uz * f.side, ux * f.side, f.speed * 0.4, g);
        if (f.t <= 0) {
          f.st = 'hunt';
          f.t = 0;
        }
      }
    } else if (R === 'harcher') {
      // a horse archer circles you and shoots from the saddle
      const ang = Math.atan2(f.x - tx, f.z - tz) + (f.side * g * 7) / 26;
      const r = dist < 14 ? 30 : 26;
      const gx = tx + Math.sin(ang) * r,
        gz = tz + Math.cos(ang) * r;
      const mx = gx - f.x,
        mz = gz - f.z,
        ml = Math.hypot(mx, mz) || 1;
      f.yaw = turnTo(f.yaw, Math.atan2(mx, mz), 3 * g);
      moveFoe(f, Math.sin(f.yaw), Math.cos(f.yaw), Math.min(9, ml * 3), g);
      f.t -= g;
      if (f.t <= 0 && dist < 40) {
        foeShoot(f, tx, tz);
        f.t = 1.6 + rnd() * 0.8;
      }
    } else if (R === 'lancer') {
      // charge through you, wheel round, charge again
      if (f.st === 'wheel') {
        f.t -= g;
        f.yaw = turnTo(f.yaw, Math.atan2(dx, dz), 2.6 * g);
        moveFoe(f, Math.sin(f.yaw), Math.cos(f.yaw), 3, g);
        if (f.t <= 0 && angDiff(f.yaw, Math.atan2(dx, dz)) < 0.3) {
          f.st = 'charge';
          f.hit = false;
          f.cx = tx + ux * 16;
          f.cz = tz + uz * 16;
          emit('combat.charge', { type: f.type });
        }
      } else if (f.st === 'charge') {
        const cdx = f.cx - f.x,
          cdz = f.cz - f.z,
          cl = Math.hypot(cdx, cdz);
        f.yaw = turnTo(f.yaw, Math.atan2(cdx, cdz), 0.9 * g);
        moveFoe(f, Math.sin(f.yaw), Math.cos(f.yaw), 10, g);
        if (!f.hit && dist < f.rad + 1.6) {
          f.hit = true;
          if (!f.tg && nearestAnimalTo(p.x, p.z) < 3.5) {
            emit('combat.chargeBroken');
            H.showToast('The charge breaks', 'His horse shies from the animals around you.', 'The fight');
            f.st = 'wheel';
            f.t = 2;
          } else strikeTarget(f);
        }
        if (cl < 2 || (f.hit && dist > 14)) {
          f.st = 'wheel';
          f.t = rr(0.8, 1.6);
        }
      }
    } else if (R === 'cutter') {
      // goes for the animals: cut the rope, then lead one off
      if (f.leadA) f.tg = { an: f.leadA };
      if (!f.tg || !f.tg.an) {
        chooseTarget(f);
        if (!f.tg) {
          f.role = f.mounted ? 'lancer' : 'foot';
          f.st = f.mounted ? 'wheel' : 'hunt';
          f.t = 0.5;
          poseFoe(f, g, fy);
          return;
        }
      }
      const a = f.tg.an;
      if (f.leadA) {
        // away from you, with the animal behind
        const ax = f.x - p.x,
          az = f.z - p.z,
          al = Math.hypot(ax, az) || 1;
        f.yaw = turnTo(f.yaw, Math.atan2(ax / al + f.side * 0.3, az / al), 2 * g);
        moveFoe(f, Math.sin(f.yaw), Math.cos(f.yaw), f.mounted ? 8 : 4.5, g);
        a.x = f.x - Math.sin(f.yaw) * 2.2;
        a.z = f.z - Math.cos(f.yaw) * 2.2;
        if (al > 90) {
          f.gone = true;
          f.o.visible = false;
          a.gone = true;
          a.o.visible = false;
          F.stolen.push(a.kind);
          f.leadA = null;
          emit('animal.stolen', { kind: a.kind });
          H.showToast('Gone', `A raider gets away with your ${J().lcName(PACK[a.kind] ? PACK[a.kind].name : a.kind)} and its load.`, 'The fight');
        }
      } else if (f.st === 'cut') {
        f.t -= g;
        f.yaw = turnTo(f.yaw, Math.atan2(dx, dz), 5 * g);
        if (f.t <= 0) {
          a.taken = f;
          f.leadA = a;
          emit('animal.cut', { kind: a.kind });
          H.showToast(
            'They are taking an animal!',
            'A raider has cut one of your animals loose. Hit him and he lets go; let him get away and it is gone with its load.',
            'The fight'
          );
        }
      } else {
        f.yaw = turnTo(f.yaw, Math.atan2(dx, dz), 5 * g);
        if (dist > 1.8) moveFoe(f, ux, uz, f.speed, g);
        else {
          f.st = 'cut';
          f.t = 3;
        }
      }
    } else if (R === 'wolf') {
      // circle the target, dart in, bite, back off
      if (f.st === 'circle') {
        f.t -= g;
        f.ang += g * 1.1 * f.side;
        const gx = tx + Math.sin(f.ang) * f.circR,
          gz = tz + Math.cos(f.ang) * f.circR;
        const mx = gx - f.x,
          mz = gz - f.z,
          ml = Math.hypot(mx, mz) || 1;
        f.yaw = turnTo(f.yaw, Math.atan2(mx, mz), 5 * g);
        moveFoe(f, mx / ml, mz / ml, Math.min(f.speed, ml * 2), g);
        if (f.t <= 0) {
          f.st = 'dart';
          f.hit = false;
        }
      } else if (f.st === 'dart') {
        f.yaw = turnTo(f.yaw, Math.atan2(dx, dz), 6 * g);
        moveFoe(f, ux, uz, 8.5, g);
        if (dist < f.rad + T.reach) {
          if (!f.hit) {
            f.hit = true;
            strikeTarget(f);
          }
          f.st = 'retreat';
          f.t = rr(0.6, 1);
        }
        if (F.fire && Math.hypot(tx - F.fire.x, tz - F.fire.z) < F.fire.r + 1 && Math.hypot(f.x - F.fire.x, f.z - F.fire.z) < F.fire.r + 0.6) {
          f.st = 'retreat';
          f.t = 1;
        }
      } else {
        f.t -= g;
        f.yaw = turnTo(f.yaw, Math.atan2(-dx, -dz), 6 * g);
        moveFoe(f, -ux, -uz, f.speed, g);
        if (f.t <= 0) {
          f.st = 'circle';
          f.t = rr(1.5, 3.5);
          f.ang = Math.atan2(f.x - tx, f.z - tz);
          f.circR = rr(10, 15);
        }
      }
    } else if (R === 'tiger') {
      // stalk low, crouch (the warning), spring
      if (f.st === 'stalk') {
        f.t -= g;
        const ang = Math.atan2(f.x - tx, f.z - tz) + f.side * g * 0.35;
        const r = 13;
        const gx = tx + Math.sin(ang) * r,
          gz = tz + Math.cos(ang) * r;
        const mx = gx - f.x,
          mz = gz - f.z,
          ml = Math.hypot(mx, mz) || 1;
        f.yaw = turnTo(f.yaw, Math.atan2(dx, dz), 3 * g);
        moveFoe(f, mx / ml, mz / ml, Math.min(dist > 20 ? 5 : 2.6, ml), g);
        if (f.t <= 0 && dist < 16) {
          f.st = 'crouch';
          f.t = 0.75;
          emit('tiger.roar');
        }
      } else if (f.st === 'crouch') {
        f.t -= g;
        f.yaw = turnTo(f.yaw, Math.atan2(dx, dz), 6 * g);
        if (f.t <= 0) {
          f.st = 'pounce';
          f.t = 1.1;
          f.hit = false;
          emit('tiger.pounce');
        }
      } else if (f.st === 'pounce') {
        f.t -= g;
        moveFoe(f, Math.sin(f.yaw), Math.cos(f.yaw), 14, g);
        if (!f.hit && dist < f.rad + 1.2) {
          f.hit = true;
          if (!f.tg) maul('tiger', f);
          else strikeTarget(f);
          f.st = 'recover';
          f.t = 1.2;
        }
        if (f.t <= 0) {
          f.st = 'recover';
          f.t = 0.9;
        }
      } else {
        f.t -= g;
        if (f.t <= 0) {
          f.st = 'stalk';
          f.t = rr(2, 4);
          f.side = rnd() < 0.5 ? -1 : 1;
        }
      }
    } else if (R === 'bull') {
      // the bull elephant charges in a straight line; tramples what is in its way
      if (f.st === 'charge') {
        if (!f.chargeDir) {
          f.chargeDir = Math.atan2(pdx, pdz);
          emit('elephant.charge');
          f.t = 0;
          f.minD = pd;
        }
        f.t += g;
        f.minD = Math.min(f.minD, pd);
        f.yaw = turnTo(f.yaw, f.chargeDir, 0.6 * g);
        const sp = Math.min(9, 3 + f.t * 6);
        moveFoe(f, Math.sin(f.yaw), Math.cos(f.yaw), sp, g);
        if (pd < f.rad + 0.9 && F.inv <= 0) maul('elephant');
        for (const a of F.anim)
          if (!a.gone && Math.hypot(a.x - f.x, a.z - f.z) < f.rad + 1) {
            a.gone = true;
            a.dead = true;
            a.o.visible = false;
            F.killedA.push(a.kind);
            F.trampled = true;
            emit('animal.killed', { kind: a.kind, by: 'elephant' });
            H.showToast('Trampled', `The bull goes through your ${J().lcName(PACK[a.kind] ? PACK[a.kind].name : a.kind)}.`, 'The fight');
          }
        if (f.t > 7 || (f.t > 1 && pd > f.minD + 10)) {
          f.st = 'stand';
          f.t = rr(2, 3);
          emit('elephant.trumpet');
        }
      } else if (f.st === 'stand') {
        f.t -= g;
        f.yaw = turnTo(f.yaw, Math.atan2(pdx, pdz), 1.2 * g);
        if (pd > 34) {
          f.calmT = (f.calmT || 0) + g;
          if (f.calmT > 5) {
            f.st = 'flee';
            emit('elephant.calm');
          }
        } else f.calmT = 0;
        if (f.t <= 0 && pd < 30) {
          f.st = 'charge';
          f.chargeDir = null;
        }
      }
    } else {
      // foot: brigand, shield-bearer, leader
      f.yaw = turnTo(f.yaw, Math.atan2(dx, dz), (f.st === 'strike' ? 1.2 : 5) * g);
      const reach = T.reach;
      if (f.st === 'hunt') {
        f.t -= g;
        if (f.t > 0) moveFoe(f, ux * 0.3 - uz * f.side, uz * 0.3 + ux * f.side, f.speed * 0.5, g);
        else if (dist > reach * 0.82) moveFoe(f, ux, uz, f.speed, g);
        else {
          f.st = 'wind';
          f.t = f.t0 = T.wind;
        }
      } else if (f.st === 'wind') {
        f.t -= g;
        if (dist > reach + 1.6) {
          f.st = 'hunt';
          f.t = 0;
        } else if (f.t <= 0) {
          f.st = 'strike';
          f.t = 0.16;
          f.hit = false;
        }
      } else if (f.st === 'strike') {
        f.t -= g;
        if (dist > f.rad + 0.5) moveFoe(f, Math.sin(f.yaw), Math.cos(f.yaw), 5, g);
        if (!f.hit && f.t < 0.09) {
          f.hit = true;
          const fa = angDiff(Math.atan2(dx, dz), f.yaw);
          const ty = f.tg ? fy : W.walkHeight(p.x, p.z);
          if (dist < reach + 0.45 && fa < 1.0 && Math.abs(fy - ty) < 1.6) strikeTarget(f);
        }
        if (f.t <= 0) {
          f.st = 'recover';
          f.t = T.recover;
        }
      } else if (f.st === 'recover') {
        f.t -= g;
        if (f.t <= 0) {
          f.st = 'hunt';
          f.t = rnd() < 0.3 ? rr(0.3, 0.8) : 0;
        }
      }
    }
    // braced spear: a charging rider, a darting wolf or a springing tiger runs onto the point
    if (
      F.brace &&
      ((R === 'lancer' && f.st === 'charge') || (R === 'wolf' && f.st === 'dart') || (R === 'tiger' && f.st === 'pounce')) &&
      pd < WP.spear.reach + f.rad &&
      angDiff(Math.atan2(pdx, pdz), p.yaw) < 0.6
    )
      braceHit(f);
    poseFoe(f, g, fy);
  }
  function braceHit(f) {
    emit('combat.brace', { type: f.type });
    gainFocus(0.25);
    const p = H.player;
    const dx = f.x - p.x,
      dz = f.z - p.z,
      d = Math.hypot(dx, dz) || 1;
    burst(f.x - (dx / d) * 0.4, W.walkHeight(f.x, f.z) + (f.mounted ? 1.4 : 0.8), f.z - (dz / d) * 0.4, 0xa3321f, 10);
    if (f.mounted) {
      f.hit = true;
      unhorse(f, false);
      f.x += (dx / d) * 2;
      f.z += (dz / d) * 2;
      return;
    }
    f.hit = true;
    f.x += (dx / d) * 3;
    f.z += (dz / d) * 3;
    const r = hitFoe(f, 2, dx, dz, false, 'body', 'spear');
    if (r !== 'kill' && !f.down && f.st !== 'flee') {
      f.st = f.role === 'wolf' ? 'retreat' : 'recover';
      f.t = 1.2;
      f.flinch = 0.8;
    }
  }
  function poseFoe(f, g, fy) {
    const u = f.u;
    f.o.position.set(f.x, fy, f.z);
    const T = f.T;
    if (T.beast) {
      f.o.rotation.set(f.st === 'crouch' ? 0.12 : 0, f.yaw, 0, 'YXZ');
      if (f.role === 'tiger') f.o.scale.set(1, f.st === 'crouch' || f.st === 'stalk' ? 0.82 : 1, 1);
      if (f.role === 'bull') J().animate(f.o, f.mv, g);
      else beastAnim(f.o, f.mv, g);
      return;
    }
    f.o.rotation.set(!f.mounted && f.flinch > 0 ? (-0.25 * f.flinch) / 0.4 : 0, f.yaw, 0, 'YXZ');
    if (f.mounted) {
      J().animate(f.o.userData.horse, f.mv * 0.8, g);
      const arm = u.arms;
      if (arm) {
        arm[1].rotation.x = f.role === 'lancer' ? (f.st === 'charge' ? -1.45 : -0.6) : -0.35;
        if (f.role === 'harcher') {
          arm[0].rotation.x = -1.5;
        }
      }
      return;
    }
    if (f.mv > 0) f.ph += f.mv * g * 2.6;
    const sw = f.mv > 0 ? Math.sin(f.ph) * 0.65 : 0;
    if (u.legs) {
      u.legs[0].rotation.x = sw;
      u.legs[1].rotation.x = -sw;
    }
    if (u.arms) {
      if (f.role === 'archer') {
        const aim = f.st === 'draw';
        u.arms[0].rotation.x = lerp(u.arms[0].rotation.x, aim ? -1.55 : -0.35 - sw * 0.3, clamp(g * 10, 0, 1));
        u.arms[1].rotation.x = lerp(u.arms[1].rotation.x, aim ? -1.3 + (1 - f.t / T.wind) * 0.5 : sw * 0.5, clamp(g * 10, 0, 1));
      } else {
        let ar = -0.35 + sw * 0.5;
        if (f.st === 'wind') ar = lerp(-0.35, -2.7, clamp(1 - f.t / f.t0, 0, 1));
        else if (f.st === 'strike') ar = lerp(-0.4, -2.7, clamp(f.t / 0.16, 0, 1));
        else if (f.st === 'recover' || f.st === 'cut') ar = f.st === 'cut' ? -1.2 + Math.sin(F.t * 14) * 0.3 : -0.4;
        u.arms[1].rotation.x = ar;
        u.arms[0].rotation.x = f.shield ? -0.95 : -sw * 0.5;
      }
    }
  }
  function foeShoot(f, tx, tz) {
    const T = f.T,
      v = T.shot || 26;
    const p = H.player;
    const fy = W.walkHeight(f.x, f.z);
    const ox = f.x + Math.sin(f.yaw) * 0.6,
      oy = fy + (f.mounted ? 2.3 : 1.42),
      oz = f.z + Math.cos(f.yaw) * 0.6;
    const ty = f.tg ? W.walkHeight(tx, tz) + 1.2 : p.y - 0.45;
    const dx = tx - ox,
      dz = tz - oz,
      d = Math.hypot(dx, dz),
      t = d / v;
    const dy = ty - oy + 0.5 * 2 * t * t;
    const l = Math.hypot(dx, dy, dz);
    const sp = f.mounted ? 0.05 : 0.03;
    const s = addShot('e', 'arrow', ox, oy, oz, (dx / l + rr(-sp, sp)) * v, (dy / l + rr(-sp, sp) * 0.5) * v, (dz / l + rr(-sp, sp)) * v, 2);
    s.from = f;
    emit('combat.foeShot');
  }
  function addShot(own, kind, x, y, z, vx, vy, vz, grav) {
    const g = new THREE.Group();
    const red = own === 'e';
    if (kind === 'arrow') {
      part(g, 0.035, 0.035, 0.85, 0x6a4a2a, 0, 0, 0);
      part(g, 0.06, 0.06, 0.1, 0x8a8e94, 0, 0, 0.45);
      part(g, 0.1, 0.012, 0.16, red ? 0xa3321f : own === 'a' ? 0x6a8ac8 : 0xf2ead8, 0, 0, -0.38);
      part(g, 0.012, 0.1, 0.16, red ? 0xa3321f : own === 'a' ? 0x6a8ac8 : 0xf2ead8, 0, 0, -0.38);
    } else part(g, 0.07, 0.07, 0.07, 0x8a8680, 0, 0, 0);
    g.position.set(x, y, z);
    H.scene.add(g);
    const s = { g, own, kind, x, y, z, vx, vy, vz, grav, stuck: false, age: 0 };
    F.shots.push(s);
    orient(s);
    return s;
  }
  const _v = new THREE.Vector3();
  function orient(s) {
    s.g.lookAt(_v.set(s.x + s.vx, s.y + s.vy, s.z + s.vz));
  }
  function killShot(i) {
    H.scene.remove(F.shots[i].g);
    F.shots.splice(i, 1);
  }
  function hitVolumes(f) {
    const T = f.T;
    if (f.mounted)
      return [
        ['rider', 1.15, 2.95, 0.45],
        ['horse', 0.25, 1.2, 0.95],
      ];
    return [['body', 0, T.h * (f.role === 'tiger' && f.st === 'stalk' ? 0.8 : 1), f.rad + 0.1]];
  }
  function updShots(g) {
    const p = H.player;
    const pf = W.walkHeight(p.x, p.z);
    for (let i = F.shots.length - 1; i >= 0; i--) {
      const s = F.shots[i];
      if (s.stuck) {
        s.age += g;
        if (s.pick && Math.hypot(s.x - p.x, s.z - p.z) < 1.5) {
          S().arrows++;
          hud();
          killShot(i);
        } else if (s.age > 40 || (!s.pick && s.age > 8)) killShot(i);
        continue;
      }
      const px = s.x,
        py = s.y,
        pz = s.z;
      s.vy -= s.grav * g;
      s.x += s.vx * g;
      s.y += s.vy * g;
      s.z += s.vz * g;
      orient(s);
      s.g.position.set(s.x, s.y, s.z);
      s.age += g;
      const sx = s.x - px,
        sz = s.z - pz,
        sl2 = sx * sx + sz * sz || 1e-9;
      let done = false;
      if (s.own === 'p' || s.own === 'a') {
        for (const f of F.foes) {
          if (f.down || f.gone) continue;
          const u = clamp(((f.x - px) * sx + (f.z - pz) * sz) / sl2, 0, 1),
            cx = px + sx * u,
            cz = pz + sz * u,
            cy = py + (s.y - py) * u;
          const fy = W.walkHeight(f.x, f.z);
          let hitPart = null;
          for (const [nm, lo, hi, r] of hitVolumes(f))
            if (Math.hypot(cx - f.x, cz - f.z) < r && cy > fy + lo && cy < fy + hi) {
              hitPart = nm;
              break;
            }
          if (hitPart) {
            const head = s.kind === 'arrow' && !f.T.beast && (f.mounted ? cy - fy > 2.65 : cy - fy > 1.5 * f.T.scale);
            const r = hitFoe(f, (head ? 2 : 1) * (s.dmg || 1), s.vx, s.vz, true, hitPart);
            burst(cx, cy, cz, r === 'block' ? 0xfff2d0 : 0xa3321f, 6);
            if (f.role === 'bull' && f.st === 'stand') {
              f.st = 'charge';
              f.chargeDir = null;
            }
            if (s.kind === 'arrow' && s.own === 'p') {
              s.x = f.x + rr(-0.4, 0.4);
              s.z = f.z + rr(-0.4, 0.4);
              s.y = W.walkHeight(s.x, s.z) + 0.05;
              s.stuck = true;
              s.pick = true;
              s.age = 0;
              s.g.position.set(s.x, s.y, s.z);
            } else killShot(i);
            done = true;
            break;
          }
        }
      } else {
        const k = weaponKey();
        const dp = Math.hypot(s.x - p.x, s.z - p.z);
        if (k === 'sword' && F.swing >= 0.1 && F.swing <= 0.75 && dp < 2.5) {
          const fa = Math.atan2(-(s.x - p.x), -(s.z - p.z));
          if (angDiff(fa, p.yaw) < 1.2) {
            burst(s.x, s.y, s.z, 0xfff2d0, 8);
            emit('combat.deflect');
            gainFocus(0.15);
            killShot(i);
            continue;
          }
        }
        // your men can be hit too
        for (const a of F.allies) {
          if (a.out || a.down > 0) continue;
          if (Math.hypot(s.x - a.x, s.z - a.z) < 0.45 && s.y > W.walkHeight(a.x, a.z) && s.y < W.walkHeight(a.x, a.z) + 1.85) {
            hurtAlly(a, s.from);
            killShot(i);
            done = true;
            break;
          }
        }
        if (done) continue;
        for (const a of F.anim) {
          if (a.gone) continue;
          if (Math.hypot(s.x - a.x, s.z - a.z) < 0.8 && s.y > W.walkHeight(a.x, a.z) + 0.5 && s.y < W.walkHeight(a.x, a.z) + 2) {
            a.panic = 1.2;
            burst(s.x, s.y, s.z, 0xa3321f, 4);
            killShot(i);
            done = true;
            break;
          }
        }
        if (done) continue;
        const u = clamp(((p.x - px) * sx + (p.z - pz) * sz) / sl2, 0, 1),
          cx = px + sx * u,
          cz = pz + sz * u,
          cy = py + (s.y - py) * u;
        if (Math.hypot(cx - p.x, cz - p.z) < 0.4 && cy > pf && cy < pf + 1.85) {
          const r = hurtPlayer({ x: px - s.vx, z: pz - s.vz, arrow: true });
          if (r) {
            killShot(i);
            done = true;
          }
        }
      }
      if (done) continue;
      const gy = W.walkHeight(s.x, s.z);
      if (s.y <= gy + 0.04) {
        if (s.own === 'p' && s.kind === 'arrow') {
          s.y = gy + 0.05;
          s.stuck = true;
          s.pick = true;
          s.age = 0;
          s.g.position.set(s.x, s.y, s.z);
        } else {
          s.stuck = true;
          s.pick = false;
          s.age = 0;
        }
        continue;
      }
      if (s.age > 6) killShot(i);
    }
  }
  function burst(x, y, z, hex, n) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(boxG, MAT(hex));
      const s = rr(0.04, 0.09);
      m.scale.setScalar(s);
      m.position.set(x, y, z);
      H.scene.add(m);
      F.fx.push({ m, vx: rr(-3, 3), vy: rr(1, 4), vz: rr(-3, 3), t: rr(0.3, 0.7) });
    }
  }
  function updFx(g) {
    for (let i = F.fx.length - 1; i >= 0; i--) {
      const s = F.fx[i];
      s.t -= g;
      s.vy -= 9 * g;
      s.m.position.x += s.vx * g;
      s.m.position.y += s.vy * g;
      s.m.position.z += s.vz * g;
      if (s.t <= 0) {
        H.scene.remove(s.m);
        F.fx.splice(i, 1);
      }
    }
  }
  function updLoose(g) {
    for (let i = F.loose.length - 1; i >= 0; i--) {
      const L = F.loose[i];
      L.t -= g;
      const o = L.o;
      o.position.x += Math.sin(L.yaw) * 9 * g;
      o.position.z += Math.cos(L.yaw) * 9 * g;
      o.position.y = W.walkHeight(o.position.x, o.position.z);
      o.rotation.y = L.yaw;
      J().animate(o, 6, g);
      if (L.t <= 0) {
        H.scene.remove(o);
        F.loose.splice(i, 1);
      }
    }
  }
  // the silver of the fallen: walk over a purse to pick it up
  function dropPouch(x, z, n) {
    const g = new THREE.Group();
    part(g, 0.22, 0.16, 0.18, 0x6a4a2a, 0, 0.08, 0);
    part(g, 0.08, 0.06, 0.08, 0xc9a44a, 0, 0.19, 0);
    g.position.set(x + rr(-0.5, 0.5), W.walkHeight(x, z), z + rr(-0.5, 0.5));
    H.scene.add(g);
    F.pouches.push({ g, n, t: 90 });
  }
  function updPouches(dt) {
    const p = H.player;
    for (let i = F.pouches.length - 1; i >= 0; i--) {
      const q = F.pouches[i];
      q.t -= dt;
      q.g.rotation.y += dt * 1.5;
      if (Math.hypot(q.g.position.x - p.x, q.g.position.z - p.z) < 1.6) {
        S().coins += q.n;
        emit('loot.purse', { n: q.n });
        H.showToast('A purse', `${q.n} ${cur()}.`, 'Loot');
        H.scene.remove(q.g);
        F.pouches.splice(i, 1);
        J().hud();
      } else if (q.t <= 0) {
        H.scene.remove(q.g);
        F.pouches.splice(i, 1);
      }
    }
  }
  function separate() {
    const fs = F.foes.filter(f => !f.down && !f.gone);
    for (let i = 0; i < fs.length; i++)
      for (let j = i + 1; j < fs.length; j++) {
        const a = fs[i],
          b = fs[j];
        const dx = b.x - a.x,
          dz = b.z - a.z,
          d = Math.hypot(dx, dz),
          r = a.rad + b.rad + 0.15;
        if (d < r && d > 1e-4) {
          const q = (r - d) / 2;
          a.x -= (dx / d) * q;
          a.z -= (dz / d) * q;
          b.x += (dx / d) * q;
          b.z += (dz / d) * q;
        }
      }
    const p = H.player;
    for (const f of fs) {
      if (f.role === 'bull' && f.st === 'charge') continue;
      const ox = p.x - f.x,
        oz = p.z - f.z,
        d = Math.hypot(ox, oz),
        r = f.rad + 0.4;
      if (d < r && d > 1e-4) {
        p.x = f.x + (ox / d) * r;
        p.z = f.z + (oz / d) * r;
      }
    }
    for (const a of F.allies) {
      if (a.out) continue;
      for (const f of fs) {
        const ox = a.x - f.x,
          oz = a.z - f.z,
          d = Math.hypot(ox, oz),
          r = f.rad + 0.42;
        if (d < r && d > 1e-4) {
          a.x = f.x + (ox / d) * r;
          a.z = f.z + (oz / d) * r;
        }
      }
      const ox = a.x - p.x,
        oz = a.z - p.z,
        d = Math.hypot(ox, oz);
      if (d < 0.8 && d > 1e-4) {
        a.x = p.x + (ox / d) * 0.8;
        a.z = p.z + (oz / d) * 0.8;
      }
    }
  }

  // ---- your animals in a fight: they shy away, wolves bite them, raiders lead them off
  function updAnimals(g) {
    for (const a of F.anim) {
      if (a.gone) continue;
      const o = a.o;
      if (!a.taken) {
        if (a.panic > 0) {
          a.panic -= g;
          let nd = 1e9,
            nx = 0,
            nz = 0;
          for (const f of F.foes) {
            if (f.down || f.gone) continue;
            const d = Math.hypot(f.x - a.x, f.z - a.z);
            if (d < nd) {
              nd = d;
              nx = a.x - f.x;
              nz = a.z - f.z;
            }
          }
          if (nd < 12) {
            const l = Math.hypot(nx, nz) || 1;
            a.x += (nx / l) * 1.6 * g;
            a.z += (nz / l) * 1.6 * g;
          }
        }
      }
      o.position.set(a.x, W.walkHeight(a.x, a.z) - 0.02, a.z);
      o.visible = true;
      if (a.taken) {
        o.rotation.y = a.taken.yaw;
        J().animate(o, 3, g);
      } else J().animate(o, a.panic > 0 ? 1.5 : 0, g);
    }
  }
  {
    const o = H.holdFollowers;
    H.holdFollowers = (fol, moved) => {
      if (F.on || F.hold) return true;
      return o ? o(fol, moved) : false;
    };
  }

  // ---- your men: the ally AI from the old Delhi fight, for every guard and bowman you hire
  function hurtAlly(a, by) {
    if (!a || a.out || a.down > 0) return;
    a.hp--;
    burst(a.x, W.walkHeight(a.x, a.z) + 1.2, a.z, 0xa3321f, 5);
    a.flinch = 0.4;
    if (a.hp > 0) return;
    a.downs++;
    if (a.downs >= 2) {
      a.out = true;
      emit('guard.hurt', { k: a.k });
      H.showToast('A man down', `Your ${J().lcName(HIRES[a.k].name)} is down and badly hurt.`, 'The fight');
    } else {
      a.down = 4;
      emit('guard.down', { k: a.k });
    }
    hud();
  }
  function allyTarget(a) {
    const p = H.player;
    const live = F.foes.filter(f => (!f.down && !f.gone && f.st !== 'flee') || f.leadA);
    if (!live.length) return null;
    if (E().order === 'hold' && F.anim.some(x => !x.gone)) {
      let cx = 0,
        cz = 0,
        n = 0;
      for (const x of F.anim)
        if (!x.gone && !x.taken) {
          cx += x.x;
          cz += x.z;
          n++;
        }
      if (!n) {
        cx = p.x;
        cz = p.z;
        n = 1;
      }
      cx /= n;
      cz /= n;
      a.hx = cx;
      a.hz = cz;
      const thieves = live.filter(f => f.role === 'cutter' || f.leadA);
      if (thieves.length) return thieves.sort((u, v) => Math.hypot(u.x - a.x, u.z - a.z) - Math.hypot(v.x - a.x, v.z - a.z))[0];
      const near = live.filter(f => Math.hypot(f.x - cx, f.z - cz) < (a.ranged ? 30 : 9));
      return near.sort((u, v) => Math.hypot(u.x - a.x, u.z - a.z) - Math.hypot(v.x - a.x, v.z - a.z))[0] || null;
    }
    a.hx = undefined;
    return (
      live
        .filter(f => Math.hypot(f.x - p.x, f.z - p.z) < 40)
        .sort((u, v) => Math.hypot(u.x - a.x, u.z - a.z) - Math.hypot(v.x - a.x, v.z - a.z))[0] || null
    );
  }
  function updAlly(a, g) {
    const o = a.o,
      u = a.u;
    const fy = W.walkHeight(a.x, a.z);
    if (a.out || a.down > 0) {
      if (a.down > 0) {
        a.down -= g;
        if (a.down <= 0) {
          a.hp = 2;
          emit('guard.up', { k: a.k });
        }
      }
      o.position.set(a.x, fy + 0.15, a.z);
      o.rotation.set(-1.45, a.yaw, 0, 'YXZ');
      return;
    }
    a.mv = 0;
    a.tgT = (a.tgT || 0) - g;
    if (a.tgT <= 0 || !a.tg || a.tg.down || a.tg.gone) {
      a.tg = allyTarget(a);
      a.tgT = 0.6;
    }
    const tg = a.tg;
    const p = H.player;
    const go = (tx, tz, sp) => {
      const dx = tx - a.x,
        dz = tz - a.z,
        l = Math.hypot(dx, dz) || 1;
      a.x += (dx / l) * sp * g;
      a.z += (dz / l) * sp * g;
      a.mv = sp;
    };
    const bd = tg ? Math.hypot(tg.x - a.x, tg.z - a.z) : 1e9;
    if (a.ranged) {
      a.cool -= g;
      if (tg) {
        if (bd < 8) go(a.x - (tg.x - a.x), a.z - (tg.z - a.z), 3.4);
        else if (bd > 26) go(tg.x, tg.z, 3.6);
        if (a.cool <= 0 && bd < 32) {
          allyShoot(a, tg);
          a.cool = a.k === 'crossbow' ? 3 : 1.7 + rnd() * 0.5;
        }
      } else {
        const hx = a.hx !== undefined ? a.hx : p.x,
          hz = a.hz !== undefined ? a.hz : p.z;
        if (Math.hypot(hx - a.x, hz - a.z) > 4) go(hx, hz, 3.8);
      }
    } else {
      if (a.st === 'wind') {
        a.t -= g;
        if (a.t <= 0) {
          a.st = 'strike';
          a.t = 0.18;
          a.hit = false;
        }
      } else if (a.st === 'strike') {
        a.t -= g;
        if (!a.hit && a.t < 0.09) {
          a.hit = true;
          if (tg && bd < a.reach + tg.rad) {
            const r = hitFoe(tg, 1, tg.x - a.x, tg.z - a.z, false, tg.mounted && rnd() < 0.4 ? 'horse' : 'body');
            burst(tg.x, W.walkHeight(tg.x, tg.z) + 1.1, tg.z, r === 'block' ? 0xfff2d0 : 0xa3321f, 5);
          }
        }
        if (a.t <= 0) {
          a.st = 'recover';
          a.t = 0.9;
        }
      } else if (a.st === 'recover') {
        a.t -= g;
        if (a.t <= 0) a.st = 'idle';
      } else if (tg && bd > a.reach + tg.rad - 0.3) go(tg.x, tg.z, 3.8);
      else if (tg) {
        a.st = 'wind';
        a.t = 0.8;
      } else {
        const hx = a.hx !== undefined ? a.hx : p.x,
          hz = a.hz !== undefined ? a.hz : p.z;
        if (Math.hypot(hx - a.x, hz - a.z) > (a.hx !== undefined ? 3 : 3.5)) go(hx, hz, 4.2);
      }
    }
    if (F.fire) {
      const fd = Math.hypot(a.x - F.fire.x, a.z - F.fire.z);
      if (fd < 1.4) {
        a.x = F.fire.x + ((a.x - F.fire.x) / (fd || 1)) * 1.4;
        a.z = F.fire.z + ((a.z - F.fire.z) / (fd || 1)) * 1.4;
      }
    }
    const lx = (tg ? tg.x : a.x + Math.sin(a.yaw)) - a.x,
      lz = (tg ? tg.z : a.z + Math.cos(a.yaw)) - a.z;
    if (tg) a.yaw = Math.atan2(lx, lz);
    else if (a.mv) a.yaw = turnTo(a.yaw, Math.atan2(p.x - a.x, p.z - a.z), 4 * g);
    o.position.set(a.x, fy, a.z);
    o.rotation.set(a.flinch > 0 ? -0.2 : 0, a.yaw, 0, 'YXZ');
    if (a.flinch > 0) a.flinch -= g;
    if (a.mv > 0) a.ph += a.mv * g * 2.6;
    const sw = a.mv > 0 ? Math.sin(a.ph) * 0.6 : 0;
    if (u.legs) {
      u.legs[0].rotation.x = sw;
      u.legs[1].rotation.x = -sw;
    }
    if (u.arms) {
      if (a.ranged) {
        const aim = tg && a.cool < 0.6;
        u.arms[0].rotation.x = aim ? -1.55 : -0.35;
        u.arms[1].rotation.x = aim ? -1.3 : sw * 0.4;
      } else {
        let ar = -0.5 + sw * 0.3;
        if (a.st === 'wind') ar = lerp(-0.5, -1.6, clamp(1 - a.t / 0.8, 0, 1));
        else if (a.st === 'strike') ar = -0.2;
        u.arms[1].rotation.x = ar;
        u.arms[0].rotation.x = -0.95;
      }
    }
  }
  function allyShoot(a, f) {
    const fy = W.walkHeight(a.x, a.z),
      ty = W.walkHeight(f.x, f.z) + (f.mounted ? 1.7 : f.T.h * 0.55);
    const ox = a.x + Math.sin(a.yaw) * 0.6,
      oy = fy + 1.42,
      oz = a.z + Math.cos(a.yaw) * 0.6;
    const v = a.k === 'crossbow' ? 40 : 30;
    const dx = f.x - ox,
      dz = f.z - oz,
      d = Math.hypot(dx, dz),
      t = d / v;
    const dy = ty - oy + 0.5 * 2 * t * t;
    const l = Math.hypot(dx, dy, dz);
    const sp = 0.045;
    const s = addShot('a', 'arrow', ox, oy, oz, (dx / l + rr(-sp, sp)) * v, (dy / l + rr(-sp, sp) * 0.5) * v, (dz / l + rr(-sp, sp)) * v, 2);
    s.dmg = a.k === 'crossbow' ? 2 : 1;
    emit('guard.shot', { k: a.k });
  }

  // ---- the frame
  function fightTick(dt) {
    if (document.getElementById('pause') && document.getElementById('pause').classList.contains('show')) return;
    if (ui) return;
    const s = S();
    const p = H.player;
    // focus: Q slows the world; you keep (almost) your own pace
    if (F.slow) {
      if (!adminFocus) F.focus -= dt / 3;
      if (F.focus <= 0) {
        F.focus = 0;
        F.slow = false;
        emit('combat.focus.end');
      }
    } else F.focus = Math.min(F.fmax, F.focus + dt * 0.04);
    if (adminFocus) F.focus = F.fmax;
    slowEl.style.opacity = F.slow ? 0.9 : 0;
    const g = dt * (F.slow ? 0.35 : 1);
    F.t += g;
    if (p.moving) F.bob += dt * 10;
    if (F.inv > 0) F.inv -= g;
    if (F.cool > 0) F.cool -= dt;
    // the right mouse: shield up, spear braced
    const k = weaponKey();
    F.block = F.rmb && shieldOk() && WP[k].melee && k !== 'brand' && F.swing < 0;
    F.brace = F.rmb && k === 'spear' && F.swing < 0;
    if (F.hasBrand) {
      F.brandT -= dt;
      if (F.brandT <= 0) {
        F.hasBrand = false;
        if (F.slot === 'brand') F.slot = 'weapon';
        H.showToast('The brand gutters out', 'Back to your weapons.', 'The fight');
      }
    }
    flashEl.style.opacity = Math.max(0, (+flashEl.style.opacity || 0) - dt * 1.6);
    if (F.swing >= 0) {
      const w = WP[weaponKey()];
      F.swing += dt / (F.melee ? w.swing * (1 + 0.08 * (s.wounds || 0) + (s.serious ? 0.15 : 0)) : 0.25);
      if (F.melee && !F.swingHit && F.swing >= 0.35) {
        F.swingHit = true;
        meleeHit();
      }
      if (F.swing >= 1) F.swing = -1;
    }
    for (const f of F.foes) updFoe(f, g);
    for (const a of F.allies) updAlly(a, g);
    updAnimals(g);
    separate();
    updShots(g);
    updFx(g);
    updLoose(g);
    updPouches(dt);
    updViewModel(dt);
    if (!F.on) return;
    hudT -= dt;
    if (hudT <= 0) {
      hudT = 0.2;
      hud();
    }
    // wolves that get nothing give up
    if (F.kind === 'wolves' && !F.broke) {
      F.biteT += g;
      if (F.biteT > 25) {
        F.courage = 0;
        courageHit(1);
      }
    }
    const active = F.foes.filter(f => !f.down && !f.gone && (f.st !== 'flee' || f.leadA));
    if (!active.length) {
      const bull = F.foes.find(f => f.role === 'bull');
      endFight(bull && !bull.down ? 'calm' : 'won');
      return;
    }
    let near = 1e9;
    for (const f of active) if (f.st !== 'flee') near = Math.min(near, Math.hypot(f.x - p.x, f.z - p.z));
    if (near > (F.kind === 'elephant' ? 60 : 80) && near < 1e9) endFight(F.kind === 'elephant' ? 'calm' : 'escaped');
  }
  let hudT = 0;

  // ---- the end of a fight
  async function endFight(how) {
    if (!F.on) return;
    const e = F.enc;
    const s = S();
    const M = J().M;
    const camp = !!e.camp;
    F.on = false;
    F.slow = false;
    slowEl.style.opacity = 0;
    F.rmb = false;
    F.block = F.brace = false;
    updViewModel(0);
    hudEl.style.display = 'none';
    xEl.style.display = 'none';
    flashEl.style.opacity = 0;
    for (let i = F.shots.length - 1; i >= 0; i--) if (!F.shots[i].pick) killShot(i);
    for (const L of F.loose) H.scene.remove(L.o);
    F.loose.length = 0;
    // animals: led off, killed, bitten
    if (how === 'escaped' || how === 'lost')
      for (const f of F.foes)
        if (f.leadA) {
          const a = f.leadA;
          a.gone = true;
          F.stolen.push(a.kind);
          f.leadA = null;
        }
    const lines = [];
    const lostKinds = F.stolen.concat(F.killedA);
    for (const kk of lostKinds) {
      if (s.pack[kk] > 0) {
        s.pack[kk]--;
        if (!s.pack[kk]) delete s.pack[kk];
      }
    }
    if (F.stolen.length)
      lines.push(
        `<span class="mx-bad">Raiders got away with ${F.stolen.length === 1 ? 'an animal' : F.stolen.length + ' animals'}</span> (${F.stolen.map(k => J().lcName(PACK[k] ? PACK[k].name : k)).join(', ')}) and ${F.stolen.length === 1 ? 'its load' : 'their loads'}.`
      );
    if (F.killedA.length)
      lines.push(
        `<span class="mx-bad">You lost ${F.killedA.length === 1 ? 'an animal' : F.killedA.length + ' animals'}</span> (${F.killedA.map(k => J().lcName(PACK[k] ? PACK[k].name : k)).join(', ')})${F.trampled ? ', trampled' : ''}.`
      );
    const bitten = F.anim.filter(a => !a.gone && a.bites > 0);
    if (bitten.length && s.cv) {
      s.cv.lame = 1;
      lines.push(`<span class="mx-warn">A bitten animal is lame</span> (pace −15% until it heals).`);
    }
    if (lostKinds.length) {
      const before = J().load();
      J().dropOverflow();
    }
    // your men
    for (const a of F.allies) {
      H.scene.remove(a.o);
      if (a.out) {
        if (s.hires[a.k] > 0) {
          s.hires[a.k]--;
          if (!s.hires[a.k]) delete s.hires[a.k];
        }
        s.hurtGuards.push({ k: a.k, ready: null, city: null });
        lines.push(
          `<span class="mx-warn">Your ${J().lcName(HIRES[a.k].name)} is badly hurt.</span> He is carried to the next town, where he must stay with a physician until he mends (or pay the physician there to see to him at once). No wages while he is away.`
        );
      } else if (a.downs) lines.push(`Your ${J().lcName(HIRES[a.k].name)} was knocked down, but gets up bruised and walks on.`);
    }
    const ups = F.allies.filter(a => !a.out && !a.downs).length;
    if (ups && how === 'won') lines.push(`${ups === 1 ? 'Your man' : ups + ' of your men'} came through unhurt.`);
    F.allies.length = 0;
    const wounds = F.lostHp >= 2 ? 1 : 0;
    // keep the animals where they stand until the caravan is rebuilt
    const rebuild = () => {
      F.hold = false;
      J().rebuildCaravan();
      if (camp && H.cvRepicket) H.cvRepicket();
    };
    if (how === 'won' || how === 'calm') {
      if (how === 'won') E().won++;
      emit(how === 'won' ? 'combat.win' : 'elephant.gone', { id: e.id, hpLeft: F.hp, kind: F.kind });
      let txt = '';
      if (F.kind === 'wolves') {
        txt =
          F.broke && F.foes.some(f => f.down)
            ? 'The pack breaks off and lopes away into the dark, leaving its dead.'
            : 'The wolves give it up and slink away.';
        M.rep(1);
      } else if (F.kind === 'tiger') {
        const t = F.foes[0];
        if (t && t.down) {
          M.addGood('furs', 1);
          M.rep(4);
          txt =
            'The tiger is dead. Its pelt, skinned and rolled, will fetch good silver as furs in any bazaar. Word of it will go ahead of you on the road.';
        } else txt = 'The tiger is gone back into the grass, bleeding. It will not come again tonight.';
      } else if (F.kind === 'elephant') {
        const b = F.foes[0];
        if (b && b.down) {
          M.addGood('ivory', 1);
          txt = "The great bull is down. Its tusks are worth a fortune; the herd's keepers in the villages will not thank you.";
        } else txt = 'The bull trumpets once more and follows the herd into the trees.';
      } else if (camp) {
        M.rep(2);
        txt = F.broke ? 'The raiders scatter into the dark, leaving their dead.' : 'The last of them is down. The camp is yours again.';
      } else {
        const fc = e.fightCard;
        if (fc && fc.ok) {
          try {
            txt = fc.ok(s, e.X, M);
          } catch (err) {
            txt = '';
          }
        }
        if (!txt) {
          M.rep(3);
          txt = `They break and run. On the leader you find ${M.coins(Math.round(15 + e.X.danger * 20))}.`;
        }
      }
      if (wounds) {
        addWounds(1, 'fight');
        lines.push('<span class="mx-warn">You took a cut in the fight: a light wound (−5% pace and a shakier aim until it heals with rest).</span>');
      }
      if (F.pouchN)
        lines.push(
          `<span class="mx-dim">${F.pouchN === 1 ? 'A purse lies' : F.pouchN + ' purses lie'} where they fell: walk over to pick them up.</span>`
        );
      const arrows = F.shots.filter(sh => sh.pick).length;
      if (arrows) lines.push(`<span class="mx-dim">${arrows} of your arrows lie on the ground: walk over them to pick them up.</span>`);
      if (how === 'calm' && !lines.length && !camp) {
        H.showToast('The herd moves on', txt, 'On the road');
        e.state = 'gone';
        for (const m of e.members) m.free = true;
        rebuild();
        J().hud();
        J().save();
        return;
      }
      F.hold = true;
      setTimeout(rebuild, 0);
      if (camp) {
        showEnd(how === 'calm' ? 'The beast is gone' : 'The fight is won', txt, lines, e);
        return;
      }
      cur_ = e;
      ui = 'parley';
      panel.className = 'mx-panel evt';
      panel.innerHTML = `<div class="mx-evbody"><div class="mx-t">${how === 'calm' ? 'The herd moves on' : 'The fight is won'}</div></div><div class="mx-evbody"><p>${txt}</p>${lines.length ? `<ul class="mx-list">${lines.map(l => `<li>${l}</li>`).join('')}</ul>` : ''}<button class="mx-big" data-enc="done">Continue</button></div>`;
      if (document.pointerLockElement) document.exitPointerLock();
      H.setPauseWanted(false);
      ov.classList.add('show');
      e.after = 'gone';
      e.state = 'gone';
      for (const m of e.members) m.free = true;
      e.bodiesT = 0;
      J().hud();
    } else if (how === 'escaped') {
      emit('combat.escape', { id: e.id });
      if (F.kind === 'men' && !F.foes.some(f => f.role === 'cutter') && s.packCount() > 0 && Object.keys(s.cargo).length)
        lines.push(`While you ran, they cut the packs off your animals. ${M.loseGoodsFrac(0.15)}`);
      if (wounds) addWounds(1, 'fight');
      rebuild();
      if (camp) {
        showEnd('You broke away', 'You run into the dark until they give up the chase, then creep back to the camp.', lines, e);
        return;
      }
      H.showToast('You broke away', `You run until they give up the chase. ${lines.map(l => l.replace(/<[^>]+>/g, '')).join(' ')}`, 'The fight');
      e.state = 'gone';
      for (const m of e.members) m.free = true;
      J().hud();
      J().save();
    } else {
      E().lost++;
      emit('combat.lose', { id: e.id, kind: F.kind });
      if (document.pointerLockElement) document.exitPointerLock();
      H.setPauseWanted(false);
      ui = 'parley';
      fadeEl.classList.add('on');
      await new Promise(r => setTimeout(r, 900));
      if (F.kind === 'men') {
        const coins = Math.round(s.coins * (camp ? rr(0.2, 0.35) : rr(0.3, 0.5)));
        s.coins -= coins;
        lines.push(`They took ${fmt(coins)} ${cur()} from your purse.`);
        if (Object.keys(s.cargo).length) lines.push(M.loseGoodsFrac(camp ? rr(0.15, 0.3) : rr(0.25, 0.4)));
        if (s.packCount() > 0 && rnd() < 0.4) lines.push(M.loseAnimal());
      } else if (F.kind === 'wolves' && s.packCount() > 0) lines.push('The wolves pulled down an animal while you lay there. ' + M.loseAnimal());
      if (F.collapsed) lines.push('<span class="mx-bad">With a second serious wound you could not stand.</span>');
      if (F.serious || (F.kind === 'men' && rnd() < 0.35) || (camp && F.opts.surprised && F.kind === 'men')) {
        if (addSerious('beaten'))
          lines.push(
            '<span class="mx-bad">One of your wounds is serious.</span> It will not mend with rest: you need a physician (any town; ask the innkeeper). Until then it slows you, saps your strength and spoils your aim, and after five days without fresh bandages it may fester.'
          );
      }
      addWounds(2, 'beaten');
      lines.push(
        `<span class="mx-warn">You are hurt: ${s.wounds} light wound${s.wounds > 1 ? 's' : ''}.</span> Each slows you a little and spoils your aim until rest heals it (a caravanserai or an inn heals faster).`
      );
      for (const m of e.members) H.scene.remove(m.o);
      if (!camp) {
        despawnQuiet();
        if (H.wakeAtDawn) H.wakeAtDawn();
      }
      J().dropOverflow();
      rebuild();
      J().hud();
      J().save();
      fadeEl.classList.remove('on');
      if (camp) {
        showEnd(
          'You come to by the fire',
          'The last thing you remember is the ground coming up to meet you. When you come to, the camp is quiet and they are gone.',
          lines,
          e
        );
        return;
      }
      cur_ = { after: 'done', noSpawn: true };
      panel.className = 'mx-panel evt';
      panel.innerHTML = `<div class="mx-evbody"><div class="mx-t">You come to at dawn</div></div><div class="mx-evbody"><p>The last thing you remember is the ground coming up to meet you. You wake in the grey light, stiff and bloodied, beside the road. They are long gone.</p><ul class="mx-list">${lines.map(l => `<li>${l}</li>`).join('')}</ul><p class="mx-dim">Half your strength has come back. The journey is saved.</p><button class="mx-big" data-enc="done">Get up</button></div>`;
      ov.classList.add('show');
    }
  }
  function showEnd(title, txt, lines, e) {
    // a camp fight: the night goes on after you press Continue
    if (document.pointerLockElement) document.exitPointerLock();
    H.setPauseWanted(false);
    ui = 'parley';
    for (const m of e.members) m.free = true;
    const summary = [`<b>${title}.</b> ${txt}`].concat(lines);
    cur_ = { after: 'camp', noSpawn: true, resume: e.resume, lines: summary, g: e.g };
    panel.className = 'mx-panel evt';
    panel.innerHTML = `<div class="mx-evbody"><div class="mx-t">${title}</div></div><div class="mx-evbody"><p>${txt}</p>${lines.length ? `<ul class="mx-list">${lines.map(l => `<li>${l}</li>`).join('')}</ul>` : ''}<button class="mx-big" data-enc="done">Back to sleep</button></div>`;
    ov.classList.add('show');
  }
  function despawnQuiet() {
    if (!enc) return;
    H.scene.remove(enc.g);
    if (enc.label) H.scene.remove(enc.label);
    enc = null;
    E().next = rr(70, 130);
  }

  // ---- beasts on the road: no parley
  function beastFight(e, caught) {
    ui = null;
    e.met = true;
    showPrompt('');
    const s = S();
    s.events++;
    E().n++;
    emit('beast.attack:' + e.beast, { caught });
    for (const m of e.members) if (m.foe) m.free = true;
    if (e.beast === 'wild_elephants') {
      for (const m of e.members) if (!m.foe) m.herd = true;
      e.crossing = true;
    }
    if (e.beast === 'tiger' && caught) {
      const p = H.player;
      const m = e.members[0];
      const a = p.yaw + Math.PI * 0.6;
      m.x = p.x + Math.sin(a) * 12;
      m.z = p.z + Math.cos(a) * 12;
    }
    startFight(e, caught);
  }

  // ---- night raids on wild camps (called from caravan.js when you sleep)
  H.fightOn = () => F.on;
  H.tigerLand = X => {
    const ev = J().EVENTS.find(v => v.id === 'tiger');
    return !!(ev && ev.where && ev.where(X));
  };
  H.bambooLand = (x, z) => {
    const ll = W.toLL(x, z);
    return ll[0] >= 94 && ll[0] <= 104 && ll[1] >= 27 && ll[1] <= 34;
  };
  H.campFight = (kind, o) => {
    const X = J().eventContext();
    const p = H.player;
    const cul = cultureAt(o.x, o.z);
    const g = new THREE.Group();
    H.scene.add(g);
    const titles = { men: 'Raiders in the night', wolves: 'Wolves in the camp', tiger: 'A tiger in the camp' };
    const e = {
      ev: { id: 'night_' + kind, title: titles[kind], text: '' },
      id: 'night_' + kind,
      kind: 'hostile',
      X,
      g,
      members: [],
      camp: true,
      cul,
      riders: false,
      state: 'fight',
      resume: o.resume,
      beast: kind === 'wolves' ? 'wolves' : kind === 'tiger' ? 'tiger' : undefined,
    };
    const anims = J().followers.filter(f => f.t === 'a' && f.obj.visible !== false);
    let cx = o.x,
      cz = o.z;
    if (anims.length) {
      cx = 0;
      cz = 0;
      for (const f of anims) {
        cx += f.obj.position.x;
        cz += f.obj.position.z;
      }
      cx /= anims.length;
      cz /= anims.length;
    }
    const warned = o.watch !== 'none';
    const far = o.watch === 'self' || o.watch === 'host' ? 40 : o.watch === 'dog' ? 34 : 28;
    const add = (obj, x, z, type) => {
      obj.position.set(x, W.walkHeight(x, z), z);
      obj.rotation.y = Math.atan2(p.x - x, p.z - z);
      g.add(obj);
      const m = { o: obj, x, z, type, foe: true, free: true };
      e.members.push(m);
      return m;
    };
    if (kind === 'men') {
      const n = clamp(2 + Math.round(X.danger * 1.3) + ((X.cargo || 0) > 600 ? 1 : 0) + (rnd() < 0.4 ? 1 : 0), 3, 6);
      const types = foeTypes(n);
      const a0 = rnd() * TAU;
      types.forEach((ty, k) => {
        const a = a0 + (k / n - 0.5) * 1.6;
        const r = warned ? far + rr(-3, 3) : k === n - 1 && anims.length ? 2.5 : rr(5, 9);
        const bx = !warned && k === n - 1 && anims.length ? cx : p.x,
          bz = !warned && k === n - 1 && anims.length ? cz : p.z;
        add(foeFigure(ty, cul), bx + Math.sin(a) * r, bz + Math.cos(a) * r, ty);
      });
    } else if (kind === 'wolves') {
      const n = 3 + Math.floor(rnd() * 3) + (J().seasonNow && J().seasonNow() === 'winter' ? 1 : 0);
      const a0 = rnd() * TAU;
      for (let k = 0; k < n; k++) {
        const a = a0 + (k / n - 0.5) * 2.2;
        const r = warned ? far * 0.8 : rr(10, 14);
        add(wolfModel(k === 0), cx + Math.sin(a) * r, cz + Math.cos(a) * r, k === 0 ? 'leadwolf' : 'wolf');
      }
    } else {
      const a = rnd() * TAU;
      add(tigerModel(), cx + Math.sin(a) * (warned ? 24 : 16), cz + Math.sin(a + 1) * 0 + Math.cos(a) * (warned ? 24 : 16), 'tiger');
    }
    const who =
      o.watch === 'self' ? 'you' : o.watch === 'guard' ? 'your guard' : o.watch === 'dog' ? 'the dog' : o.watch === 'host' ? 'the dogs' : null;
    const armourOn = !!(o.armourOn || o.watch === 'self');
    const t =
      kind === 'men'
        ? warned
          ? [
              `${who === 'you' ? 'You see' : 'A shout from ' + who + ':'} men coming out of the dark`,
              `${who === 'you' ? 'From the edge of the firelight you see them coming: ' : ''}raiders, making for the animals.${armourOn ? '' : ' No time for your armour.'}`,
            ]
          : [
              'You wake to shouting',
              `Raiders are already among the animals. You stumble out of the tent${armourOn ? ' in your armour' : ' without your armour'}, half awake.`,
            ]
        : kind === 'wolves'
          ? warned
            ? [
                'Wolves!',
                `${who === 'you' ? 'You see' : who.charAt(0).toUpperCase() + who.slice(1) + ' sees'} eyes at the edge of the firelight. The pack is coming for the animals.${o.fire ? ' Stay near the fire; take a burning brand from it (E).' : ''}`,
              ]
            : ['Wolves in the camp!', `The animals scream. The pack is in among them.${o.fire ? ' Take a burning brand from the fire (E).' : ''}`]
          : [
              'Tiger!',
              warned
                ? 'A cough in the dark, then silence. Something is circling the camp.'
                : 'The animals bolt against their ropes. Something huge is in the camp.',
            ];
    H.showToast(t[0], t[1], 'The night');
    startFight(e, false, { camp: true, surprised: !warned, armourOn, fire: o.fire, quietToast: true });
    if (!warned)
      for (const f of F.foes)
        if (f.role === 'cutter' && F.anim.length) {
          const a = F.anim.reduce((b, x) => (Math.hypot(x.x - f.x, x.z - f.z) < Math.hypot(b.x - f.x, b.z - f.z) ? x : b), F.anim[0]);
          f.tg = { an: a };
          f.st = 'cut';
          f.t = 1.6;
        }
    if (kind === 'wolves' && !warned)
      for (const f of F.foes) {
        f.st = 'dart';
        f.hit = false;
        if (F.anim.length) f.tg = { an: pick(F.anim) };
      }
    return true;
  };

  // ---------------------------------------------------------------- physicians, bone-setters, hurt guards
  const physFee = c => 10 + 10 * clamp(c.size || 1, 1, 3);
  function physicianHtml(c) {
    const s = S();
    if (!s) return '';
    ensure(s);
    const fee = physFee(c);
    const here = s.hurtGuards.filter(h => h.city === c.id);
    let h = `<div class="mx-ct" style="margin-top:10px">The physician</div><p class="mx-dim">"There is a physician two doors down," says the innkeeper. ${s.serious ? '' : 'You have no wound that needs him.'}</p>`;
    if (s.serious)
      h += `<p>${s.fever ? '<b>Your wound has festered and you are feverish.</b> ' : 'Your serious wound needs cleaning and stitching. '}He can see to it now: it becomes a light wound, which rest will heal.</p><button class="mx-big" data-steel="treat" ${s.coins < fee ? 'disabled' : ''}>Pay the physician (${fee} ${cur()})</button>`;
    for (const g of here) {
      const days = Math.max(0, Math.ceil((g.ready || 0) - s.day));
      h += `<p>Your hurt ${J().lcName(HIRES[g.k].name)} lies here in the physician's house: ${days ? `on his feet in ${days} day${days > 1 ? 's' : ''}` : 'ready to go'}.</p>${days ? `<button class="mx-big" data-steel="treatGuard" data-k="${g.k}" ${s.coins < 10 ? 'disabled' : ''}>Pay for his care now (10 ${cur()}): he rejoins you</button>` : ''}`;
    }
    if (s.wounds && !s.serious)
      h += `<p class="mx-dim">Your light wound${s.wounds > 1 ? 's' : ''} will heal with rest; a night at this inn heals two.</p>`;
    return h;
  }
  {
    const o = H.innHtml;
    H.innHtml = c => (o ? o(c) : '') + physicianHtml(c);
  }
  function steelAct(a, d) {
    const s = S();
    const c = H.getCity();
    if (!s) return;
    if (a === 'treat' && c) {
      const fee = physFee(c);
      if (s.coins >= fee && s.serious) {
        s.coins -= fee;
        s.serious = 0;
        s.fever = false;
        s.sDays = 0;
        addWounds(1, 'treated');
        emit('physician.treat', { fee });
        H.showToast('The physician', 'He cleans the wound, stitches it and binds it. It is a light wound now: rest will heal it.', c.name);
      }
    }
    if (a === 'treatGuard' && c) {
      const i = s.hurtGuards.findIndex(h => h.city === c.id && h.k === d.k);
      if (i >= 0 && s.coins >= 10) {
        s.coins -= 10;
        const g = s.hurtGuards.splice(i, 1)[0];
        s.hires[g.k] = (s.hires[g.k] || 0) + 1;
        J().rebuildCaravan();
        emit('physician.treat', { guard: g.k });
        H.showToast('Back with you', `Your ${J().lcName(HIRES[g.k].name)} rejoins the caravan.`, c.name);
      }
    }
    J().hud();
    if (J().render) J().render();
  }
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-steel]');
    if (!b || b.disabled) return;
    ev.preventDefault();
    steelAct(b.dataset.steel, b.dataset);
  });
  {
    const o = H.onCity;
    H.onCity = c => {
      if (o) o(c);
      const s = S();
      if (!isJ() || !s || !c) return;
      ensure(s);
      for (const g of s.hurtGuards)
        if (!g.city) {
          g.city = c.id;
          g.ready = s.day + 3;
          H.showToast(
            'Left with a physician',
            `Your hurt ${J().lcName(HIRES[g.k].name)} stays in ${c.name} to mend: back on his feet in 3 days, or pay the physician (ask the innkeeper) to have him rejoin now.`,
            c.name
          );
        }
      for (let i = s.hurtGuards.length - 1; i >= 0; i--) {
        const g = s.hurtGuards[i];
        if (g.city === c.id && s.day >= g.ready) {
          s.hurtGuards.splice(i, 1);
          s.hires[g.k] = (s.hires[g.k] || 0) + 1;
          J().rebuildCaravan();
          H.showToast('Mended', `Your ${J().lcName(HIRES[g.k].name)} is on his feet again and rejoins the caravan.`, c.name);
        }
      }
      if (s.serious) H.showToast('Your wound', `A physician in ${c.name} can see to your serious wound (ask the innkeeper).`, c.name);
    };
  }
  H.villageExtra = v => {
    const s = S();
    if (!s || !s.serious) return `<div class="cv-acts"><button data-cv="vBand">Buy 3 bandages (5 ${cur()})</button></div>`;
    return `<p class="cv-dim">The village bone-setter can look at your wound. He is cheap; he is not a physician.</p><div class="cv-acts"><button data-cv="vBone" ${s.coins < 6 ? 'disabled' : ''}>Let the bone-setter see to it (6 ${cur()}, works about half the time)</button><button data-cv="vBand">Buy 3 bandages (5 ${cur()})</button></div>`;
  };
  H.villageAct = a => {
    const s = S();
    if (a === 'vBand') {
      if (s.coins >= 5) {
        s.coins -= 5;
        s.bandages = (s.bandages || 0) + 3;
        emit('village.bandages');
      }
      return true;
    }
    if (a === 'vBone') {
      if (s.coins < 6 || !s.serious) return true;
      s.coins -= 6;
      const ok = rnd() < 0.5;
      emit('bonesetter.' + (ok ? 'ok' : 'fail'));
      if (ok) {
        s.serious = 0;
        s.fever = false;
        s.sDays = 0;
        addWounds(1, 'bonesetter');
        H.showToast('The bone-setter', 'He knows his work: the wound is clean and bound. It is a light wound now.', 'Village');
      } else H.showToast('The bone-setter', 'He mutters, packs the wound with herbs and takes your silver. It is no better.', 'Village');
      return true;
    }
    return false;
  };

  // ---------------------------------------------------------------- DOM, keys, mouse, frame
  function buildDom() {
    if (ov) return;
    ov = document.createElement('div');
    ov.className = 'mx-ov';
    ov.id = 'enc-ov';
    panel = document.createElement('div');
    panel.className = 'mx-panel evt';
    ov.appendChild(panel);
    document.body.appendChild(ov);
    ov.addEventListener('click', ev => {
      const b = ev.target.closest('[data-enc]');
      if (!b || b.disabled) return;
      const k = b.dataset.enc;
      if (k === 'done') after();
      else choose(+k);
    });
    promptEl = document.createElement('div');
    promptEl.className = 'mx-prompt';
    promptEl.id = 'enc-prompt';
    document.body.appendChild(promptEl);
    hudEl = document.createElement('div');
    hudEl.id = 'enc-hud';
    document.body.appendChild(hudEl);
    flashEl = document.createElement('div');
    flashEl.id = 'enc-flash';
    document.body.appendChild(flashEl);
    xEl = document.createElement('div');
    xEl.id = 'enc-x';
    document.body.appendChild(xEl);
    slowEl = document.createElement('div');
    slowEl.id = 'enc-slow';
    document.body.appendChild(slowEl);
    fadeEl = document.createElement('div');
    fadeEl.id = 'enc-fade';
    document.body.appendChild(fadeEl);
    const css = document.createElement('style');
    css.textContent = `
      #enc-hud { position:fixed; left:50%; bottom:150px; transform:translateX(-50%); z-index:12; display:none; text-align:center; color:#fbeed5; font-family:"EB Garamond", Georgia, serif; text-shadow:0 1px 3px #000; pointer-events:none; }
      #enc-hud .enc-hearts span { font-size:26px; color:rgba(255,255,255,.25); margin:0 2px; } #enc-hud .enc-hearts span.on { color:#d83a2a; }
      #enc-hud .enc-focus { position:relative; width:180px; height:7px; margin:3px auto 5px; background:rgba(0,0,0,.45); border:1px solid rgba(255,235,200,.35); border-radius:4px; overflow:hidden; }
      #enc-hud .enc-focus i { position:absolute; left:0; top:0; bottom:0; background:linear-gradient(90deg,#c9a44a,#f0d48a); } #enc-hud .enc-focus i.on { background:linear-gradient(90deg,#7ab0d8,#d8f0ff); }
      #enc-hud .enc-focus em { position:absolute; top:0; bottom:0; width:2px; background:rgba(255,255,255,.5); }
      #enc-hud .enc-w { font-size:15px; } #enc-hud .enc-w b, #enc-hud .enc-n b { font-family:"Cinzel"; color:#ffd27a; } #enc-hud .enc-n { font-size:13.5px; opacity:.85; } #enc-hud .enc-wd { color:#ffb070; }
      #enc-flash { position:fixed; inset:0; z-index:11; pointer-events:none; opacity:0; box-shadow:inset 0 0 160px 40px rgba(170,20,10,.9); }
      #enc-slow { position:fixed; inset:0; z-index:10; pointer-events:none; opacity:0; transition:opacity .25s; box-shadow:inset 0 0 220px 60px rgba(40,70,110,.55); background:rgba(60,90,130,.06); }
      #enc-fade { position:fixed; inset:0; z-index:24; pointer-events:none; background:#000; opacity:0; transition:opacity .8s; } #enc-fade.on { opacity:1; }
      #enc-x { position:fixed; left:50%; top:50%; width:6px; height:6px; margin:-3px 0 0 -3px; border-radius:50%; background:rgba(255,245,225,.85); box-shadow:0 0 0 1px rgba(0,0,0,.5); z-index:12; display:none; pointer-events:none; }`;
    document.head.appendChild(css);
    document.addEventListener('mousedown', ev => {
      if (!F.on || ui) return;
      if (document.pointerLockElement !== H.renderer.domElement) return;
      if (ev.button === 0) attack();
      else if (ev.button === 2) {
        F.rmb = true;
        if (shieldOk() && WP[weaponKey()].melee) emit('combat.shieldUp');
      }
    });
    document.addEventListener('mouseup', ev => {
      if (ev.button === 2) F.rmb = false;
    });
    document.addEventListener('contextmenu', ev => {
      if (F.on) ev.preventDefault();
    });
  }
  function setSlot(sl) {
    F.slot = sl;
    F.swing = -1;
    emit('weapon.switch:' + weaponKey());
    hud();
  }
  {
    const o = H.keydown;
    H.keydown = e => {
      if (!isJ()) return o ? o(e) : false;
      if (ui) {
        if (e.code === 'Enter' || e.code === 'Space') {
          const b = panel.querySelector('[data-enc="done"]');
          if (b) {
            after();
            return true;
          }
        }
        return true;
      }
      if (F.on) {
        if (e.code === 'Digit1') {
          setSlot('weapon');
          return true;
        }
        if (e.code === 'Digit2') {
          setSlot('ranged');
          return true;
        }
        if (e.code === 'Digit3') {
          setSlot('side');
          return true;
        }
        if (e.code === 'KeyQ') {
          if (F.slow) {
            F.slow = false;
            emit('combat.focus.end');
          } else if (F.focus > 0.12) {
            F.slow = true;
            emit('combat.focus.start', { focus: F.focus });
          }
          hud();
          return true;
        }
        if (e.code === 'KeyH') {
          if (F.allies.length || allyCount()) {
            const c = E();
            c.order = c.order === 'hold' ? 'with' : 'hold';
            for (const a of F.allies) a.tgT = 0;
            emit('guard.order:' + c.order);
            H.showToast(
              c.order === 'hold' ? 'Hold the animals!' : 'With me!',
              c.order === 'hold'
                ? 'Your men stand by the animals and go for anyone who tries to take one.'
                : 'Your men stay with you and go for the nearest man.',
              'Orders'
            );
            hud();
          }
          return true;
        }
        if (e.code === 'KeyE') {
          if (F.fire && Math.hypot(F.fire.x - H.player.x, F.fire.z - H.player.z) < 4) {
            F.hasBrand = true;
            F.brandT = 40;
            setSlot('brand');
            emit('camp.brand');
            H.showToast('A burning brand', 'Wolves and horses shy from fire. It burns for a little while.', 'The fight');
          }
          return true;
        }
        if (/^Digit/.test(e.code) || ['KeyG', 'KeyF', 'KeyR', 'KeyM', 'KeyV', 'KeyJ', 'KeyC', 'Tab'].includes(e.code)) return true;
        return o ? o(e) : false;
      }
      if (enc && enc.state === 'approach' && ['KeyG', 'KeyE', 'KeyF'].includes(e.code)) return true;
      if (e.code === 'KeyE' && enc && enc.talkable && enc.state === 'wait' && !J().ui) {
        openParley(enc);
        return true;
      }
      return o ? o(e) : false;
    };
  }
  {
    const o = H.frozen;
    H.frozen = () => (o ? o() : false) || !!ui;
  }
  {
    const o = H.uiOpen;
    H.uiOpen = () => (o ? o() : false) || !!ui;
  }
  {
    const o = H.canJump;
    H.canJump = () => (o ? o() : true) && !ui;
  }
  {
    const o = H.speedMul;
    H.speedMul = () => {
      const b = o ? o() : 1;
      return F.on ? Math.min(b, 1) * 0.64 * (F.brace ? 0.35 : F.block ? 0.6 : 1) * (F.slow ? 1.2 : 1) : b;
    };
  }
  function wrapDots() {
    const base = H.minimapDots;
    if (base && base.encW) return;
    const f = () => {
      const out = base ? base() : [];
      if (enc && enc.spotted && enc.state !== 'gone')
        out.push({
          x: enc.x,
          z: enc.z,
          c: enc.kind === 'hostile' || enc.kind === 'beast' ? '#c0281a' : enc.kind === 'authority' ? '#d08a1a' : '#3a6a2a',
        });
      if (F.on) {
        for (const f2 of F.foes) if (!f2.down && !f2.gone) out.push({ x: f2.x, z: f2.z, c: '#c0281a' });
        for (const a of F.allies) if (!a.out) out.push({ x: a.x, z: a.z, c: '#3a6ac8' });
      }
      return out;
    };
    f.encW = true;
    H.minimapDots = f;
  }
  {
    const o = H.onJourneyStart;
    H.onJourneyStart = (s, loaded) => {
      if (o) o(s, loaded);
      W = H.W;
      ensure(s);
      buildDom();
      enc = null;
      F.on = false;
      F.hold = false;
      lastDay = null;
      wrapDots();
    };
  }
  {
    const o = H.frame;
    H.frame = (dt, now) => {
      if (o) o(dt, now);
      if (!isJ() || !W) return;
      dailyTick();
      if (F.on) {
        fightTick(dt);
        return;
      }
      if (F.pouches.length) updPouches(dt);
      if (enc && enc.state === 'approach' && !ui) {
        approachTick(dt);
        return;
      }
      if (enc && enc.state === 'gone' && enc.bodiesT !== undefined) {
        enc.bodiesT += dt;
        if (enc.bodiesT > 30) {
          despawn();
          return;
        }
      }
      if (!ui) roadTick(dt);
      if (F.shots.length) updShots(dt);
      if (F.fx.length) updFx(dt);
    };
  }
  // a save never happens mid-fight
  {
    const wrapSave = () => {
      const o = H.save;
      if (!o || o.encWrapped) return;
      const f = () => {
        if (F.on) return;
        o();
      };
      f.encWrapped = true;
      f.cvWrapped = o.cvWrapped;
      H.save = f;
    };
    const o = H.onJourneyStart;
    H.onJourneyStart = (s, l) => {
      o(s, l);
      wrapSave();
    };
  }
  // third person is off in a fight (you need to aim)
  {
    const o = H.viewAllowed;
    H.viewAllowed = () => (o ? o() : true) && !F.on;
  }

  // ---------------------------------------------------------------- admin: the "Steel" block in Admin → Events
  function steelAdmin() {
    const s = S();
    if (!s) return '';
    const b = (a, k, t, dis) =>
      `<button class="b" data-a="steel" data-k="${a}"${k !== undefined ? ` data-v="${k}"` : ''}${dis ? ' disabled' : ''}>${t}</button>`;
    const inCamp = H.inCamp && H.inCamp();
    const al = allyKinds();
    let h = `<h4>Steel (Caravan 0.5)</h4><p class="note">Now: ${F.on ? `<b>fighting</b> (${F.kind}, courage ${Math.round(F.courage)}${F.broke ? ', broken' : ''}, focus ${Math.round(F.focus * 100)}%)` : 'no fight'} · hearts ${3 + armourHits(s, true)} · ${s.serious ? `<b>serious wound</b>${s.fever ? ' + fever' : ''} (${s.sDays} days unbandaged)` : 'no serious wound'} · ${s.bandages} bandages · men: ${al.length ? al.join(', ') : 'none'} (order: ${E().order})${s.hurtGuards.length ? ` · ${s.hurtGuards.length} hurt (${s.hurtGuards.map(g => g.k + (g.city ? ' @' + g.city : '')).join(', ')})` : ''}</p>`;
    h += `<div class="row">${b('ahead', 'wolves', 'Wolves ahead')}${b('ahead', 'tiger', 'Tiger ahead')}${b('ahead', 'wild_elephants', 'Elephants ahead')}${b('ahead', 'kaidu', 'Mounted riders ahead')}${b('ahead', 'kurds', 'Raiders who take animals ahead')}</div>`;
    h += `<div class="row">${b('raid', 'men', 'Night raid now (in camp)', !inCamp)}${b('raid', 'wolves', 'Wolves at the camp', !inCamp)}${b('raid', 'tiger', 'Tiger at the camp', !inCamp)}</div>`;
    h += `<div class="row"><select id="adm-steelw">${Object.keys(ARMS)
      .map(k => `<option value="${k}">${esc(ARMS[k].name)}</option>`)
      .join('')}</select>${b('give')}<span class="note">give a weapon, shield or armour (free)</span></div>`;
    h += `<div class="row">${b('serious', 1, 'Give a serious wound')}${b('serious', 0, 'Heal all wounds')}${b('fever', 1, 'Fever')}${b('band', 5, '+5 bandages')}${b('mend', 1, 'Mend the shield')}</div>`;
    h += `<div class="row">${b('guard', 'guard', '+1 guard (spearman)')}${b('guard', 'bowman', '+1 bowman')}${b('guard', '-', '−1 man')}${b('hurtback', 1, 'Hurt men back now', !s.hurtGuards.length)}</div>`;
    h += `<div class="row">${b('focus', 1, (adminFocus ? '✓ ' : '') + 'Infinite focus')}${b('morale', 1, (adminMorale ? '✓ ' : '') + 'Show courage in the fight')}${b('kill', 1, 'Kill all foes', !F.on)}</div>`;
    return h;
  }
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function steelAdminAct(k, v) {
    // returns true when the admin panel should close
    const s = S();
    if (!s) return false;
    if (k === 'ahead') {
      if (F.on || ui) return false;
      if (enc) despawn();
      const ok = spawn(null, v);
      if (!ok) H.showToast('Admin', 'Could not place it: stand on a road, facing along it, away from towns.', 'Steel');
      return ok;
    }
    if (k === 'raid') {
      return !!(window.__cv && window.__cv.raidNow && window.__cv.raidNow(v));
    }
    if (k === 'give') {
      const sel = document.getElementById('adm-steelw');
      const id = sel && sel.value;
      if (id && ARMS[id]) {
        s.arms[ARMS[id].slot] = id;
        if (id === 'shield') s.arms.shieldHp = SHP;
        if (id === 'bow') s.arrows = (s.arrows || 0) + 12;
        J().dropOverflow();
      }
    }
    if (k === 'serious') {
      if (+v) addSerious('admin');
      else {
        s.serious = 0;
        s.fever = false;
        s.sDays = 0;
        s.wounds = 0;
      }
    }
    if (k === 'fever') {
      if (!s.serious) addSerious('admin');
      s.fever = true;
    }
    if (k === 'band') s.bandages = (s.bandages || 0) + 5;
    if (k === 'mend' && s.arms.shield) s.arms.shieldHp = SHP;
    if (k === 'guard') {
      if (v === '-') {
        const ks = ['guard', 'bowman', 'archer', 'crossbow'].filter(x => s.hires[x] > 0);
        if (ks.length) {
          s.hires[ks[0]]--;
          if (!s.hires[ks[0]]) delete s.hires[ks[0]];
        }
      } else s.hires[v] = (s.hires[v] || 0) + 1;
      J().rebuildCaravan();
    }
    if (k === 'hurtback') {
      for (const g of s.hurtGuards) s.hires[g.k] = (s.hires[g.k] || 0) + 1;
      s.hurtGuards = [];
      J().rebuildCaravan();
    }
    if (k === 'focus') adminFocus = !adminFocus;
    if (k === 'morale') adminMorale = !adminMorale;
    if (k === 'kill') {
      for (const f of F.foes) if (!f.down && !f.gone) hitFoe(f, 99, 1, 0, false);
      return true;
    }
    J().hud();
    return false;
  }

  // ---------------------------------------------------------------- test hooks
  window.__enc = {
    roadAhead: d => roadAhead(d || 180),
    get enc() {
      return enc;
    },
    get F() {
      return F;
    },
    get ui() {
      return ui;
    },
    KIND,
    FATE,
    TYPES,
    spawn: (kind, id) => {
      if (enc) despawn();
      return spawn(kind, id);
    },
    despawn: () => despawn(),
    // admin: an encounter close by, met at once (hostile ones as an ambush; beasts attack)
    meetNow: id => {
      if (F.on || ui) return false;
      if (enc) despawn();
      const okS = KIND[id] ? spawn(null, id, 16) : spawn(id, null, 16);
      if (!okS) return false;
      if (enc && !enc.noSpawn) {
        if (enc.kind === 'beast') {
          beastFight(enc, true);
          return true;
        }
        if (enc.kind === 'hostile') {
          enc.ambushed = true;
          enc.spotted = true;
          surround();
        }
        openParley(enc);
      }
      return true;
    },
    ahead: id => {
      if (F.on || ui) return false;
      if (enc) despawn();
      return KIND[id] ? spawn(null, id) : spawn(id || null);
    },
    healAll: () => {
      const s = S();
      if (s) {
        s.wounds = 0;
        s.serious = 0;
        s.fever = false;
        J().hud();
      }
    },
    addArrows: n => {
      const s = S();
      if (s) s.arrows = (s.arrows || 0) + (n || 24);
    },
    resetSeq: () => {
      E().seq = 0;
    },
    meet: () => {
      if (enc) {
        if (enc.kind === 'beast') {
          beastFight(enc, !enc.spotted);
          return;
        }
        if (enc.kind === 'hostile' && !enc.spotted) {
          enc.ambushed = true;
          enc.spotted = true;
          surround();
        }
        openParley(enc);
      }
    },
    choose: i => choose(i),
    after: () => after(),
    choices: () => cur_ && cur_.choices && cur_.choices.map(c => c.t),
    fight: () => {
      if (!enc) return;
      if (ui) closePanel();
      if (enc.kind === 'beast') beastFight(enc, false);
      else startFight(enc);
    },
    attack: () => attack(),
    killAll: () => {
      for (const f of F.foes) if (!f.down && !f.gone) hitFoe(f, 99, 1, 0, false);
    },
    hurt: () => {
      F.inv = 0;
      return hurtPlayer();
    },
    setNext: t => {
      E().next = t;
    },
    state: () =>
      S() && {
        enc: S().enc,
        wounds: S().wounds,
        serious: S().serious,
        fever: S().fever,
        bandages: S().bandages,
        arrows: S().arrows,
        arms: S().arms,
        hurtGuards: S().hurtGuards,
      },
    // 0.5
    focus: on => {
      if (on === undefined) return { focus: F.focus, fmax: F.fmax, slow: F.slow };
      F.slow = !!on && F.focus > 0.12;
      return F.slow;
    },
    morale: () => ({ courage: F.courage, broke: F.broke, band: F.band }),
    hitFoe: (i, dmg, partHit) => F.foes[i] && hitFoe(F.foes[i], dmg || 1, 1, 0, false, partHit || 'body'),
    brace: f => braceHit(F.foes[f]),
    rmb: v => {
      F.rmb = !!v;
    },
    slot: sl => setSlot(sl),
    order: o => {
      E().order = o;
    },
    raidNow: k => window.__cv && window.__cv.raidNow(k),
    beast: id => {
      if (enc) despawn();
      const ok = spawn(null, id, 40);
      if (ok) beastFight(enc, false);
      return ok;
    },
    guards: (n, k) => {
      const s = S();
      s.hires[k || 'guard'] = n;
      if (!n) delete s.hires[k || 'guard'];
      J().rebuildCaravan();
    },
    serious: () => addSerious('test'),
    daily: () => {
      lastDay = Math.floor(S().day) - 1;
      dailyTick();
    },
    step: (dt, n) => {
      for (let i = 0; i < (n || 1) && F.on; i++) fightTick(dt || 1 / 30);
      return F.on;
    }, // tests: run the fight without frames
    steelAdmin: () => steelAdmin(),
    steelAct: (k, v) => steelAdminAct(k, v),
    physician: c => physicianHtml(c),
    treat: (a, d) => steelAct(a, d || {}),
  };
})();
