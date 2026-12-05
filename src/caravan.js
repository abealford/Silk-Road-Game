import { LANDMARKS } from './data.js';
import { CURRENCY, ECON, GOOD, GOODS, PACK, SUPPLY_W } from './econ.js';
// ============================================================
//  Caravan 0.3: THE DAY AND THE CAMP
//  - a daylight clock (90 s of walking, a 20 s golden hour, a short dusk) that stops inside city walls
//  - the caravan's pace (8 units/s, slowed by the road's grade, lameness and chill)
//  - caravanserais along the roads: historical ones where we know them, the gaps filled about a day apart
//  - a hands-on camp every night: the spot, the animals, firewood and fire, supper, the tent, rations,
//    the watch, the stars, hosts in villages and nomad camps, the night's events, and a save at dawn
//  - a room at the inn in cities (leave at dawn)
// ============================================================
(() => {
  const H = window.HOOKS;
  const DAY = 90,
    GOLD = 20,
    NIGHT = 45,
    PACE = 8; // seconds of daylight, golden hour, night (Caravan 0.3b: walkable); base pace (units/s)
  const GRACE = 8; // kept for the HUD bar's dusk band
  const FAT_DAY = 110; // a full strength bar lasts about one long day of walking on the flat
  const T_DAWN = 0.012,
    T_DUSK = 0.5; // the sun's clock (0 = dawn, 0.5 = sunset)
  const WATCH_LATE = 12,
    STRAY_LATE = 20,
    TEND_LATE = 6;
  const SERAI_SIZE = 20;
  const rnd = Math.random;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const emit = (n, d) => {
    if (window.SOUND) SOUND.emit(n, d);
  };
  let W = null;
  const J = () => H.J;
  const S = () => (H.J ? H.J.S : null);
  const isJ = () => !!(H.J && H.J.MODE === 'journey' && H.J.S);
  const cur = () => (typeof CURRENCY !== 'undefined' ? CURRENCY : 'dirhams');
  const nm = id => W.cityById[id].name.replace(/ \(.*\)/, '');

  // ---------------------------------------------------------------- state
  function ensureCv(s) {
    if (!s.cv) s.cv = { t: 4, lame: 0, chill: 0, wood: 2, hints: {}, nights: 0, fat: 1, dayStart: Math.floor(s.day) };
    const c = s.cv;
    if (c.wood === undefined) c.wood = 2;
    if (!c.hints) c.hints = {};
    if (!c.nights) c.nights = 0;
    if (c.fat === undefined) c.fat = 1;
    if (c.dayStart === undefined) c.dayStart = Math.floor(s.day);
    return c;
  }
  const CV = () => ensureCv(S());
  function hint(id, title, text) {
    const c = CV();
    if (c.hints[id]) return;
    c.hints[id] = 1;
    H.showToast(title, text, 'Caravan');
  }

  // ---------------------------------------------------------------- pace, grade and fatigue
  // Caravan 0.3b: the pace is constant; climbing (and walking at night) costs strength instead of speed
  const gradeFactor = g => (g > 0 ? 1 / (1 + 5 * g) : -g < 0.05 ? 1 : 1 / (1 + 2 * (-g - 0.05))); // still used to place caravanserais by travel time
  let gradeS = 0,
    paceF = 1,
    paceFT = 0,
    paceNow = 1;
  const isNight = () => CV().t > DAY;
  function fatMul() {
    const f = CV().fat;
    return f < 0.08 ? 0.65 : f < 0.25 ? 0.85 : 1;
  }
  function statusMul() {
    const c = CV();
    return (c.lame ? 0.85 : 1) * (c.chill >= 2 ? 0.7 : c.chill ? 0.85 : 1) * (H.woundMul ? H.woundMul() : 1);
  }
  function updatePace(dt) {
    paceFT -= dt;
    if (paceFT < 0) {
      paceFT = 1;
      try {
        paceF = clamp(J().paceFactor(), 0.3, 1.6);
      } catch (e) {
        paceF = 1;
      }
    }
    const p = H.player;
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    let mz = 0;
    if (H.keys.KeyW || H.keys.ArrowUp) mz += 1;
    if (H.keys.KeyS || H.keys.ArrowDown) mz -= 1;
    if (!mz && p.auto) mz = 1;
    let g = 0;
    if (mz) {
      const h1 = W.walkHeight(p.x + fx * mz * 4, p.z + fz * mz * 4),
        h0 = W.walkHeight(p.x - fx * mz * 4, p.z - fz * mz * 4);
      g = (h1 - h0) / 8;
    }
    gradeS += (g - gradeS) * Math.min(1, dt * 4);
    paceNow = paceF * statusMul() * fatMul() * (isNight() ? 0.85 : 1);
  }
  function fatigueRate() {
    // strength lost per second of walking
    const g = gradeS;
    let r = 1 / FAT_DAY;
    if (g > 0.015) r *= 1 + 7 * g;
    else if (g < -0.05) r *= 1 + 2 * (-g - 0.05);
    if (isNight()) r *= 1.5;
    if (CV().chill) r *= 1.1;
    if (J().load() > J().capacity() + 0.01) r *= 1.4;
    return r;
  }
  H.speedMul = () => {
    if (!isJ()) return 1;
    if (camp) return 0.5;
    if (H.getCity()) return 1.25; // strolling in town: the clock is stopped anyway
    return paceNow;
  };
  H.paceText = () => {
    const c = CV();
    const pct = Math.round(paceNow * 100);
    const why = [];
    if (isNight()) why.push('in the dark');
    if (c.fat < 0.08) why.push('exhausted');
    else if (c.fat < 0.25) why.push('tired');
    if (c.lame) why.push('lame animal');
    if (c.chill) why.push(c.chill >= 2 ? 'badly chilled' : 'chilled');
    if (S().wounds) why.push(S().wounds > 1 ? S().wounds + ' wounds' : 'wounded');
    return `Pace <b>${pct}%</b>${why.length ? ' <i>(' + why.join(', ') + ')</i>' : ''}`;
  };
  // seconds of travel along an edge (outside the two cities), both ways, at the base pace with grades
  const edgeSec = {};
  // travel time ignores grade now (the pace is constant): length outside the cities / pace
  const edgeLen = {};
  function edgeLength(e) {
    if (edgeLen[e.id] !== undefined) return edgeLen[e.id];
    const P = W.P,
      A = W.cityById[e.a],
      Bc = W.cityById[e.b];
    let L = 0;
    for (let j = 1; j < e.n; j++) {
      const i = e.start + j;
      if (Math.hypot(P.X[i] - A.x, P.Z[i] - A.z) < A.R || Math.hypot(P.X[i] - Bc.x, P.Z[i] - Bc.z) < Bc.R) continue;
      L += Math.hypot(P.X[i] - P.X[i - 1], P.Z[i] - P.Z[i - 1]);
    }
    return (edgeLen[e.id] = L);
  }
  const paceMulNow = () => clamp(paceF * statusMul(), 0.3, 2);
  H.edgeDays = (e, toId) => edgeLength(e) / (PACE * paceMulNow()) / DAY;
  let kmd = 0;
  H.kmPerDay = () => {
    if (!kmd) {
      let km = 0,
        sec = 0;
      for (const e of W.edges) {
        km += e.km;
        sec += edgeLength(e) / PACE;
      }
      kmd = km / (sec / DAY);
    }
    return kmd * paceMulNow();
  };
  // how many nights on the road, from now (the hour matters: leaving at noon is not leaving at dawn)
  H.nightsFor = days => {
    const c = CV();
    const sec = days * DAY;
    const today = c.t < DAY ? DAY - c.t : 0;
    return sec <= today ? 0 : Math.ceil((sec - today) / DAY - 1e-6);
  };
  H.whenText = (days, short) => {
    const c = CV();
    const sec = days * DAY;
    const today = c.t < DAY ? DAY - c.t : 0;
    const n = H.nightsFor(days);
    if (n === 0) return short ? '<b>today</b>' : `<b>today</b>, before dark`;
    const rest = sec - today - (n - 1) * DAY;
    const part = rest < DAY * 0.35 ? 'morning' : rest < DAY * 0.65 ? 'midday' : 'afternoon';
    if (short) return `<b>${n} night${n > 1 ? 's' : ''}</b>`;
    return `<b>${n} night${n > 1 ? 's' : ''}</b> on the road, arrive ${n === 1 ? 'tomorrow' : 'on day ' + (Math.floor(S().day) + 1 + n)} ${part}`;
  };
  const edgeDry = {};
  H.dryAhead = () => {
    if (!isJ()) return true;
    const s = S();
    if (s.thirst || (s.water > 0.5 && false)) return true;
    const p = H.player;
    if (J().terrainAt(p.x, p.z).arid) return true;
    const q = W.pathQuery(p.x, p.z);
    if (q.i < 0) {
      const c = H.getCity();
      if (!c) return false;
      const cc = W.cityById[c.id];
      return (cc.gates || []).some(g => dryEdge(W.edges[g.edge]));
    }
    return dryEdge(W.edges[W.P.E[q.i]]);
  };
  function dryEdge(e) {
    if (edgeDry[e.id] !== undefined) return edgeDry[e.id];
    let a = 0,
      n = 0;
    for (let j = 0; j < e.n; j += 40) {
      const i = e.start + j;
      a += J().terrainAt(W.P.X[i], W.P.Z[i]).arid ? 1 : 0;
      n++;
    }
    return (edgeDry[e.id] = a / Math.max(1, n) > 0.15);
  }

  // ---------------------------------------------------------------- the clock
  H.dayClock = true;
  let camp = null,
    fading = false,
    sleepT = null,
    dawnT = 0;
  H.clockT = () => {
    if (!isJ() || J().voy) return null;
    if (camp) return camp.nightT;
    if (sleepT !== null) return sleepT;
    const c = CV();
    if (c.t <= DAY) return T_DAWN + (T_DUSK - T_DAWN) * clamp(c.t / DAY, 0, 1);
    return Math.min(0.999, T_DUSK + 0.5 * clamp((c.t - DAY) / NIGHT, 0, 1));
  };
  // the day's fraction of a calendar day: daylight is 0.6 of it, the night 0.4
  const dayFrac = t => (t <= DAY ? (0.6 * t) / DAY : 0.6 + 0.4 * Math.min(1, (t - DAY) / NIGHT));
  function syncDay() {
    const s = S(),
      c = CV();
    if (s.day >= c.dayStart + 1) c.dayStart = Math.floor(s.day);
    const target = c.dayStart + dayFrac(c.t);
    if (target > s.day + 1e-4) J().passDaysOpt(target - s.day, { noFood: true });
  }
  function flushDays() {
    syncDay();
  }
  let syncT = 0,
    nightWalk = 0,
    mishapT = 0;
  function clockTick(dt) {
    const c = CV();
    if (H.getCity()) {
      if (c.t > 6)
        hint(
          'city',
          'Time stands still in town',
          'Inside the walls the day waits for you: you leave at the hour you arrived. Take a room from the innkeeper to sleep and set out at dawn.'
        );
      return;
    }
    if (H.frozen && H.frozen()) return;
    if (document.getElementById('pause') && document.getElementById('pause').classList.contains('show')) return;
    const moving = H.player.moving;
    const rate = moving ? 1 : 0.35;
    const before = c.t;
    c.t += dt * rate;
    if (moving) {
      c.fat = Math.max(0, c.fat - fatigueRate() * dt * (H.fatDrainMul ? H.fatDrainMul() : 1));
    }
    syncT -= dt;
    if (syncT < 0) {
      syncT = 0.5;
      syncDay();
    }
    if (before < 3 && c.t >= 3)
      hint(
        'day',
        'The sun and your strength',
        "The sun dial at the top shows the day: about 90 seconds of walking from dawn to dusk. Under it, the bar is your caravan's strength: walking tires you, climbing twice as fast, and only a night's rest restores it. You may walk on after dark, but it is slow, tiring and dangerous."
      );
    if (before < DAY - GOLD && c.t >= DAY - GOLD) {
      emit('day.goldenHour', { day: Math.floor(S().day) });
      H.showToast('Golden hour', 'The light turns gold. Reach a caravanserai or a village, or choose a place to camp (G).', 'The day');
    }
    if (before < DAY && c.t >= DAY) {
      emit('day.dusk', { day: Math.floor(S().day) });
      H.showToast(
        'Nightfall',
        'The sun is down. You can push on in the dark (slower, tiring, and things move at night), or make camp (G).',
        'The day'
      );
    }
    if (c.fat < 0.25 && !c.hints.tired)
      hint(
        'tired',
        'Tired',
        'Your people and animals are tiring: the pace drops. Rest at a camp, a village or a caravanserai to get your strength back.'
      );
    // walking at night: wolves follow, animals stumble
    if (c.t > DAY && moving) {
      nightWalk += dt;
      if (nightWalk > 15) {
        nightWalk = 0;
        if (rnd() < 0.3) nightMishap();
      }
    }
    if (c.fat < 0.08 && moving) {
      mishapT += dt;
      if (mishapT > 12) {
        mishapT = 0;
        if (rnd() < 0.25) exhaustedMishap();
      }
    }
    if (c.t >= DAY + NIGHT) dawnOnTheMarch();
  }
  function nightMishap() {
    const s = S(),
      c = CV();
    const pk = Object.keys(s.packKinds())[0];
    if (pk && !c.lame && rnd() < 0.5) {
      c.lame = 1;
      emit('night.mishap:lame');
      H.showToast('In the dark', `Your ${J().lcName(PACK[pk].name)} puts a foot in a hole on the dark road and goes lame.`, 'Night');
    } else if (pk && rnd() < 0.5) {
      emit('night.mishap:wolves');
      H.showToast(
        'In the dark',
        'Wolves pace the caravan in the dark, just out of sight. The animals pull at their ropes; everyone is tense.',
        'Night'
      );
      c.fat = Math.max(0, c.fat - 0.08);
    } else {
      const s2 = S();
      const g = Object.keys(s2.cargo)
        .filter(g => !GOOD[g].quest && s2.cargo[g] > 0)
        .sort((a, b) => GOOD[a].base - GOOD[b].base)[0];
      if (g) {
        s2.cargo[g]--;
        if (!s2.cargo[g]) delete s2.cargo[g];
        emit('night.mishap:load');
        H.showToast('In the dark', `A strap breaks in the dark and a load of ${J().lcName(GOOD[g].name)} tumbles into a ravine.`, 'Night');
      }
    }
    J().hud();
  }
  function exhaustedMishap() {
    const c = CV(),
      s = S();
    const pk = Object.keys(s.packKinds())[0];
    if (pk && !c.lame) {
      c.lame = 1;
      emit('fatigue.mishap:lame');
      H.showToast('Exhausted', `Your ${J().lcName(PACK[pk].name)} stumbles with weariness and goes lame. You need rest.`, 'Strength');
    } else {
      s.food = Math.max(0, s.food - 1);
      emit('fatigue.mishap:drop');
      H.showToast('Exhausted', 'Too tired to tie the packs properly, you lose a ration on the road. You need rest.', 'Strength');
    }
  }
  function dawnOnTheMarch() {
    const s = S(),
      c = CV();
    // you walked through the night: cold food on the move, animals eat what you carry
    const need = s.people() * J().seasonMul('food', J().terrainAt(H.player.x, H.player.z));
    const fn = J().fodderUse();
    const ate = { food: s.food >= need - 0.01, fodder: !fn || s.fodder >= fn - 0.01 };
    s.food = Math.max(0, s.food - need);
    if (fn) s.fodder = Math.max(0, s.fodder - fn);
    c.ate = ate;
    c.t = DAY + NIGHT;
    syncDay();
    const to = c.dayStart + 1;
    if (to > s.day) J().passDaysOpt(to - s.day, { noFood: true });
    c.dayStart = Math.floor(s.day);
    c.t = 0;
    emit('day.dawn:march', { day: Math.floor(s.day) });
    H.showToast(
      `Day ${Math.floor(s.day) + 1}`,
      'Dawn finds you still on the road. You eat cold rations as you walk, and nobody has slept.',
      'The day'
    );
  }

  // ---------------------------------------------------------------- calendar and cold
  function seasonNow() {
    try {
      return J().seasonNow();
    } catch (e) {
      return 'summer';
    }
  }
  function altBand(h) {
    return h < 60 ? 0 : h < 150 ? 1 : h < 250 ? 2 : 3;
  }
  function nearPass(x, z, r) {
    for (const p of W.passes || []) if (Math.hypot(p.x - x, p.z - z) < r) return p;
    return null;
  }
  const COLD_NAMES = ['Mild', 'Cool', 'Cold', 'Bitter', 'Freezing', 'Freezing'];
  function coldAt(x, z) {
    const h = W.height(x, z);
    const t = J().terrainAt(x, z);
    const se = seasonNow();
    let c = altBand(h) + (se === 'winter' ? 2 : se === 'summer' ? 0 : 1);
    if ((t.desert || t.steppe || t.tibet) && se !== 'summer') c += 1;
    if (t.lat < 27) c -= 1;
    if (nearPass(x, z, 160)) c += 1;
    return clamp(c, 0, 5);
  }

  // ---------------------------------------------------------------- the spot
  function densAt(x, z) {
    const ll = W.toLL(x, z);
    return W.bio.dens[W.bioIndex(ll[0], ll[1])] || 0;
  }
  function nearWater(x, z) {
    const rq = W.riverQuery(x, z);
    if (rq.i >= 0 && rq.d < rq.hw + 70) return true;
    for (const L of W.lakes) if (Math.hypot(L.x - x, L.z - z) < Math.max(L.rxw, L.ryw) + 60) return true;
    return false;
  }
  function nearestVillage(x, z, r) {
    let best = null,
      bd = r;
    for (const v of W.villages) {
      if (v.type === 'farm') continue;
      const d = Math.hypot(v.x - x, v.z - z);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  }
  function spotAt(x, z) {
    const h0 = W.height(x, z);
    let ring = 0;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      ring += W.height(x + Math.cos(a) * 30, z + Math.sin(a) * 30);
    }
    ring /= 8;
    const dens = densAt(x, z);
    const water = nearWater(x, z);
    const t = J().terrainAt(x, z);
    const hollow = ring - h0 > 2,
      crest = h0 - ring > 2.5;
    const pass = nearPass(x, z, 160);
    return {
      water,
      wood: dens > 0.22 || (water && dens > 0.08),
      scrub: dens > 0.06,
      sheltered: hollow || dens > 0.35,
      hidden: hollow || dens > 0.45,
      high: crest || !!pass,
      pass,
      dens,
      grass: !t.arid && !t.desert && altBand(h0) < 3,
      t,
      h: h0,
    };
  }
  function spotLine(sp) {
    const m = (ok, txt) => `<span class="${ok ? 'cv-ok' : 'cv-no'}">${ok ? '✓' : '✗'} ${txt}</span>`;
    return [
      m(sp.water, 'water'),
      m(sp.wood, 'firewood'),
      m(sp.sheltered, 'sheltered'),
      m(sp.hidden, 'hidden'),
      m(sp.high, sp.pass ? 'high (exposed saddle)' : 'high ground'),
    ].join(' ');
  }

  // ---------------------------------------------------------------- caravanserais
  // Historical ones on (or next to) the game's roads; anything farther than 90 units from a road is skipped.
  const HIST = [
    {
      lon: 35.565,
      lat: 32.95,
      name: 'Khan Jubb Yusuf',
      blurb:
        "Joseph's Well, a station on the post road from the coast to Damascus. Travellers are shown the pit where, the story goes, Joseph's brothers threw him.",
    },
    {
      lon: 36.72,
      lat: 34.73,
      name: 'Khan of Homs',
      blurb: "Homs on the Orontes, ruled by Ayyubid princes until 1263 and now a Mamluk town: a day's stage north of Damascus for a laden caravan.",
    },
    {
      lon: 36.75,
      lat: 35.13,
      name: 'Khan of Hama',
      blurb:
        'Hama, where the great waterwheels of the Orontes creak day and night under the citadel of the Ayyubid prince al-Mansur, a Mamluk vassal.',
    },
    { lon: 36.68, lat: 35.65, name: "Khan of Ma'arrat al-Nu'man", blurb: "The town of the blind poet al-Ma'arri, the last stage before Aleppo." },
    {
      lon: 32.79,
      lat: 37.96,
      name: 'Zazadin Han',
      blurb: 'A Seljuk caravanserai of the 1230s on the road east of Konya, built of stone taken from older ruins.',
    },
    { lon: 33.17, lat: 38.13, name: 'Obruk Han', blurb: 'A Seljuk han beside a deep crater lake on the Konya–Aksaray road.' },
    {
      lon: 34.24,
      lat: 38.37,
      name: 'Ağzıkara Han',
      blurb: 'A Seljuk caravanserai finished in the 1230s, with a covered hall for winter and a courtyard for summer.',
    },
    {
      lon: 35.87,
      lat: 38.94,
      name: 'Sultan Han (Kayseri)',
      blurb:
        "Sultan Kayqubad's royal caravanserai of the 1230s on the Kayseri–Sivas road. Lodging, a mosque and a bath, free for three days, they say.",
    },
    {
      lon: 60.66,
      lat: 36.27,
      name: 'Ribat-i Sharaf',
      blurb: 'A royal Seljuk caravanserai of 1114, rebuilt in 1154, alone in the empty country on the Merv road.',
    },
  ];
  const WORD = {
    arab: 'Khan',
    yemen: 'Khan',
    egypt: 'Khan',
    rum: 'Han',
    byz: 'Roadside inn',
    persian: 'Caravanserai',
    central: 'Caravanserai',
    armenian: 'Caravanserai',
    georgian: 'Caravanserai',
    tarim: 'Caravanserai',
    chinese: 'Post station',
    song: 'Post station',
    mongol: 'Yam station',
    steppe: 'Yam station',
    tibet: 'Rest house',
    indian: 'Sarai',
  };
  const DAYW = ['', 'a day', 'two days', 'three days', 'four days', 'five days', 'six days'];
  const serais = [],
    roadVillages = [];
  const STYLE = { chinese: 'chinese', song: 'chinese', mongol: 'yam', steppe: 'yam', tibet: 'tibet' };
  // village names: made up from each region's usual pieces (not real places)
  const VNAME = {
    arab: [
      ['Kafr ', 'Dayr ', 'Tell ', 'Ayn ', 'Khirbat ', 'Bayt ', 'Qaryat '],
      ['al-Zaytun', 'Hamra', 'al-Tin', 'Sabra', 'al-Rumman', 'Ghazal', 'Salma', 'al-Nahr', 'Shams', 'al-Bustan'],
    ],
    rum: [
      ['Kara', 'Ak', 'Kızıl', 'Sarı', 'Yeşil', 'Eski', 'Uzun', 'Kayalı'],
      ['köy', 'pınar', 'bel', 'dere', 'ören', 'yurt'],
    ],
    byz: [
      ['Hagios ', 'Kato ', 'Ano ', 'Palaio', 'Mega '],
      ['Georgios', 'Chorion', 'Nikolaos', 'Pyrgos', 'Kastron', 'Lakkos'],
    ],
    armenian: [
      ['Nor ', 'Hin ', 'Mets ', 'Pokr '],
      ['Gyugh', 'Vank', 'Aghbyur', 'Berd', 'Dzor'],
    ],
    georgian: [
      ['Zemo ', 'Kvemo ', 'Didi '],
      ['Sopeli', 'Tsqaro', 'Mta', 'Khevi'],
    ],
    persian: [
      ['Deh-e ', "Qal'eh-ye ", 'Chah-e ', 'Bagh-e ', ''],
      ['Now', 'Sorkh', 'Shirin', 'Kohneh', 'Bala', 'Mian', 'Sabz'],
    ],
    persianTail: ['abad', 'an', 'ak', ''],
    central: [
      ['Qishloq ', 'Kent ', 'Rabot-i ', ''],
      ['Yangi', 'Kok', 'Sary', 'Shirin', 'Baland', 'Kona'],
    ],
    tarim: [
      ['Yengi ', 'Kona ', 'Aq ', 'Qara ', 'Toghraq '],
      ['Kent', 'Bulaq', 'Ostang', 'Yar', 'Mazar'],
    ],
    chinese: [
      ['Li', 'Wang', 'Zhang', 'Liu', 'Chen', 'Yang', 'Zhao', 'Huang'],
      ['jiacun', 'zhuang', 'jiadian', 'yingzi', 'wan'],
    ],
    song: [
      ['Li', 'Wang', 'Zhang', 'Liu', 'Chen', 'Zhou', 'Wu'],
      ['jiacun', 'zhuang', 'qiao', 'wan', 'tang'],
    ],
    mongol: [
      ['Khar ', 'Tsagaan ', 'Ulaan ', 'Khokh ', 'Shar '],
      ['Ovoo', 'Bulag', 'Tolgoi', 'Gol', 'Nuur'],
    ],
    tibet: [
      ['Drong', 'Shar', 'Nub', 'Gang', 'Lha'],
      ['khar', 'gang', 'thang', 'ding', 'sum'],
    ],
    indian: [
      ['Rampur', 'Kishan', 'Devi', 'Lakshmi', 'Sita', 'Hari'],
      ['pur', 'garh', 'nagar', 'gaon', 'pura'],
    ],
    yemen: [
      ['Bayt ', 'Bani ', 'Wadi '],
      ['al-Hayma', 'Murra', 'al-Qala', 'Sharab'],
    ],
  };
  function villageName(cul, rng, nomad) {
    if (nomad) {
      const a = VNAME.mongol;
      return `${a[0][Math.floor(rng() * a[0].length)]}${a[1][Math.floor(rng() * a[1].length)]} camp`;
    }
    const L = VNAME[cul] || VNAME.persian;
    let n = L[0][Math.floor(rng() * L[0].length)] + L[1][Math.floor(rng() * L[1].length)];
    if (cul === 'persian') n += VNAME.persianTail[Math.floor(rng() * 4)];
    return n.replace(/^(\w)/, m => m.toUpperCase());
  }
  H.extraLandmarks = () => {
    W = H.W;
    const P = W.P;
    const out = [];
    const anchors = {};
    const sampleNear = (lon, lat, maxD) => {
      const [tx, tz] = W.toWorld(lon, lat);
      let bi = -1,
        bd = maxD * maxD;
      for (let i = 0; i < P.n; i++) {
        const d = (P.X[i] - tx) ** 2 + (P.Z[i] - tz) ** 2;
        if (d < bd) {
          bd = d;
          bi = i;
        }
      }
      return bi;
    };
    const tooNearCity = (x, z, pad) => W.cities.some(c => Math.hypot(x - c.x, z - c.z) < c.R + pad);
    const sideOf = i => {
      // the flatter, drier side of the road
      const e = W.edges[P.E[i]];
      const i1 = Math.min(e.start + e.n - 1, i + 2),
        i0 = Math.max(e.start, i - 2);
      let ux = P.X[i1] - P.X[i0],
        uz = P.Z[i1] - P.Z[i0];
      const ul = Math.hypot(ux, uz) || 1;
      ux /= ul;
      uz /= ul;
      let best = 0,
        bs = 1e9;
      for (const sd of [1, -1]) {
        const cx = P.X[i] - uz * sd * 20,
          cz = P.Z[i] + ux * sd * 20;
        const h = W.rawHeight(cx, cz);
        if (W.RAW.sea > 0.05 || W.RAW.lake > 0.05 || h < 0.8) continue;
        const rq = W.riverQuery(cx, cz);
        if (rq.i >= 0 && rq.d < rq.hw + 16) continue;
        let sc = Math.abs(h - P.H[i]);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          sc += Math.abs(W.rawHeight(cx + Math.cos(a) * 11, cz + Math.sin(a) * 11) - h) * 0.5;
        }
        if (W.roadDist && W.roadDist(cx, cz) < 14) sc += 50;
        if (sc < bs) {
          bs = sc;
          best = sd;
        }
      }
      return bs < 18 ? best : 0;
    };
    const ok = i => {
      const x = P.X[i],
        z = P.Z[i];
      if (tooNearCity(x, z, 150)) return 0;
      if (W.bridgeAt(x, z) > -1e8) return 0;
      if (nearPass(x, z, 50)) return 0;
      return sideOf(i);
    };
    for (const h of HIST) {
      let i = sampleNear(h.lon, h.lat, 90);
      if (i < 0) continue;
      const e = W.edges[P.E[i]];
      let sd = ok(i);
      for (let k = 1; !sd && k < 40; k++)
        for (const s of [k * 6, -k * 6]) {
          const j = i + s;
          if (j >= e.start && j < e.start + e.n && (sd = ok(j))) {
            i = j;
            break;
          }
        }
      if (!sd) continue;
      out.push({
        type: 'caravanserai',
        p: { size: SERAI_SIZE, rooms: true, style: STYLE[W.nearestCity(P.X[i], P.Z[i]).c.culture] },
        name: h.name,
        blurb: h.blurb,
        pi: i,
        side: sd,
        hist: true,
        lon: h.lon,
        lat: h.lat,
      });
      (anchors[e.id] = anchors[e.id] || []).push(i);
    }
    for (const lm of LANDMARKS)
      if (lm.type === 'caravanserai' && lm.lon !== undefined) {
        const i = sampleNear(lm.lon, lm.lat, 200);
        if (i >= 0) (anchors[W.edges[P.E[i]].id] = anchors[W.edges[P.E[i]].id] || []).push(i);
      }
    // fill the gaps: no stretch of road longer than about 1.15 days without a city or a caravanserai
    for (const e of W.edges) {
      const A = W.cityById[e.a],
        Bc = W.cityById[e.b];
      const cum = new Float32Array(e.n);
      let s = 0;
      for (let j = 1; j < e.n; j++) {
        const i = e.start + j;
        const ds = Math.hypot(P.X[i] - P.X[i - 1], P.Z[i] - P.Z[i - 1]);
        const g = (P.H[i] - P.H[i - 1]) / (ds || 1e-6);
        const mx = P.X[i],
          mz = P.Z[i];
        const inside = Math.hypot(mx - A.x, mz - A.z) < A.R || Math.hypot(mx - Bc.x, mz - Bc.z) < Bc.R;
        if (!inside) s += ds / (PACE * 0.5 * (gradeFactor(g) + gradeFactor(-g)));
        cum[j] = s;
      }
      const marks = [0].concat(
        (anchors[e.id] || []).map(i => i - e.start).sort((a, b) => a - b),
        [e.n - 1]
      );
      for (let k = 0; k + 1 < marks.length; k++) {
        const j0 = marks[k],
          j1 = marks[k + 1];
        const gap = cum[j1] - cum[j0];
        if (gap < DAY * 1.15) continue;
        const n = Math.ceil(gap / (DAY * 0.95)) - 1;
        for (let q = 1; q <= n; q++) {
          const target = cum[j0] + (gap * q) / (n + 1);
          let j = j0;
          while (j < j1 && cum[j] < target) j++;
          let sd = 0,
            jj = j;
          for (let t = 0; !sd && t < 60; t++)
            for (const o of [t * 5, -t * 5]) {
              const c = j + o;
              if (c > j0 + 10 && c < j1 - 10 && (sd = ok(e.start + c))) {
                jj = c;
                break;
              }
            }
          if (!sd) continue;
          const i = e.start + jj;
          const x = P.X[i],
            z = P.Z[i];
          const nc = W.nearestCity(x, z).c;
          const word = WORD[nc.culture] || 'Caravanserai';
          const fromA = cum[jj],
            fromB = cum[e.n - 1] - cum[jj];
          const ref = fromA <= fromB ? A : Bc;
          const dd = clamp(Math.round(Math.min(fromA, fromB) / DAY), 1, 6);
          out.push({
            type: 'caravanserai',
            p: { size: SERAI_SIZE, rooms: true, style: STYLE[nc.culture] },
            name: `${word}, ${DAYW[dd]} out of ${nm(ref.id)}`,
            blurb: `A walled ${word === 'Caravanserai' || word === 'Khan' || word === 'Han' ? 'courtyard' : 'station'} on the road between ${nm(e.a)} and ${nm(e.b)}: water, fodder, a fire and a gate that shuts at night.`,
            pi: i,
            side: sd,
            word,
          });
        }
      }
    }
    planRoadVillages(out, sideOf);
    return out;
  };
  // Caravan 0.3b: villages and nomad camps right beside the road, about half a day apart where people live
  function planRoadVillages(seraiOut, sideOf0) {
    const P = W.P;
    const rng = W.rng(73117);
    const dbg = (H._vdbg = { tries: 0, city: 0, dens: 0, free: 0, vil: 0, side: 0 });
    const taken = seraiOut.map(o => [P.X[o.pi], P.Z[o.pi]]);
    for (const lm of LANDMARKS) if (!lm.city && lm.lon !== undefined) taken.push(W.toWorld(lm.lon, lm.lat)); // Caravan 0.6: every landmark, not just caravanserais
    const free = (x, z, r) =>
      !taken.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 110) && !roadVillages.some(v => Math.hypot(v.roadX - x, v.roadZ - z) < r);
    const sideAt = (i, off) => {
      // a flat, dry, road-free patch for the village
      const e = W.edges[P.E[i]];
      const i1 = Math.min(e.start + e.n - 1, i + 2),
        i0 = Math.max(e.start, i - 2);
      let ux = P.X[i1] - P.X[i0],
        uz = P.Z[i1] - P.Z[i0];
      const ul = Math.hypot(ux, uz) || 1;
      ux /= ul;
      uz /= ul;
      let best = null,
        bs = 1e9;
      for (const sd of [1, -1]) {
        const cx = P.X[i] - uz * sd * off,
          cz = P.Z[i] + ux * sd * off;
        let mn = 1e9,
          mx = -1e9,
          bad = false;
        for (let k = 0; k < 9; k++) {
          const a = (k / 8) * Math.PI * 2,
            rr = k ? off - 5 : 0;
          const h = W.rawHeight(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
          if (W.RAW.sea > 0.05 || W.RAW.lake > 0.05 || h < 0.8) bad = true;
          mn = Math.min(mn, h);
          mx = Math.max(mx, h);
        }
        const rq = W.riverQuery(cx, cz);
        if (rq.i >= 0 && rq.d < rq.hw + off) bad = true;
        if (W.roadDist && W.roadDist(cx, cz) < off - 7) bad = true;
        if (W.bridgeAt(cx, cz) > -1e8) bad = true;
        const sc = mx - mn + Math.abs((mx + mn) / 2 - P.H[i]) * 0.5;
        if (!bad && sc < bs) {
          bs = sc;
          best = { sd, cx, cz, ux, uz };
        }
      }
      return bs < 9 ? best : null;
    };
    for (const e of W.edges) {
      const A = W.cityById[e.a],
        Bc = W.cityById[e.b];
      const step = Math.round((PACE * DAY * 0.33) / W.STEP); // a try every third of a day; spacing keeps them about half a day apart
      for (let j = Math.round(step * 0.5); j < e.n - 20; j += Math.round(step * (0.8 + rng() * 0.4))) {
        const i = e.start + j;
        const x = P.X[i],
          z = P.Z[i];
        dbg.tries++;
        if (W.cities.some(c => Math.hypot(x - c.x, z - c.z) < c.R + 150)) {
          dbg.city++;
          continue;
        }
        if (nearPass(x, z, 120)) {
          dbg.pass = (dbg.pass || 0) + 1;
          continue;
        }
        const [d, nd] = W.settleDensity(x, z);
        const nomad = nd > d;
        const dens = Math.max(d, nd);
        if (dens < 0.08) {
          dbg.dens++;
          continue;
        }
        if (!free(x, z, 300)) {
          dbg.free++;
          continue;
        }
        const n = nomad ? 4 + Math.floor(rng() * 3) : 5 + Math.floor(rng() * 4 + dens * 3);
        const r = nomad ? 13 : 9 + n * 1.1;
        const off = r + 9;
        let sd = null;
        for (const sh of [0, 15, -15, 30, -30, 45, -45, 60, -60]) {
          const ii = i + sh;
          if (ii < e.start + 20 || ii > e.start + e.n - 20) continue;
          const c2 = sideAt(ii, off);
          if (c2 && !W.villages.some(o => Math.hypot(o.x - c2.cx, o.z - c2.cz) < o.r + r + 12)) {
            sd = c2;
            sd.i = ii;
            break;
          }
        }
        if (!sd) {
          dbg.side++;
          continue;
        }
        const nc = W.nearestCity(x, z).c;
        const cul = nomad ? 'mongol' : nc.culture;
        const x2 = P.X[sd.i],
          z2 = P.Z[sd.i];
        const v = {
          x: sd.cx,
          z: sd.cz,
          r,
          n,
          type: nomad ? 'nomad' : 'village',
          culture: cul,
          seed: (rng() * 1e9) | 0,
          faceX: x2,
          faceZ: z2,
          lat: W.toLL(sd.cx, sd.cz)[1],
          walk: true,
          road: true,
        };
        v.name = villageName(nomad ? 'mongol' : nc.culture, rng, nomad);
        const tx = x2 - sd.cx,
          tz = z2 - sd.cz,
          tl = Math.hypot(tx, tz) || 1;
        v.tx = tx / tl;
        v.tz = tz / tl; // towards the road
        v.mouthX = sd.cx + v.tx * (r + 1.5);
        v.mouthZ = sd.cz + v.tz * (r + 1.5);
        v.ux = sd.ux;
        v.uz = sd.uz;
        v.roadX = x2;
        v.roadZ = z2;
        v.edge = e.id;
        dbg.placed = (dbg.placed || 0) + 1;
        W.addVillage(v);
        if (W.blockers && H.evict) for (const o of W.blockers(v.x, v.z, v.r, 0, 2)) if (o.prio < W.PRIO.village) H.evict(o);
        /* Caravan 0.6: roadside props give way */ H.sites.push({ x: v.x, z: v.z, kind: 'village', v, built: false, group: null });
        roadVillages.push(v);
        H.poiList &&
          H.poiList.push({
            x: v.x,
            z: v.z,
            r: r + 30,
            name: v.name,
            blurb: nomad
              ? 'Felt tents of herders by the road. Guests who bring a gift sleep under their protection.'
              : "A village by the road. Travellers can sleep at the headman's hearth for a small fee.",
          });
      }
    }
  }
  function villageNear(x, z, r) {
    let best = null,
      bd = r;
    for (const v of roadVillages) {
      const d = Math.min(Math.hypot(v.mouthX - x, v.mouthZ - z), Math.hypot(v.x - x, v.z - z) - v.r + 2);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  }
  H.onSerai = (site, i) => {
    const lm = site.lm;
    const s = (lm.p && lm.p.size) || 14;
    if (W.addClear) W.addClear(site.x, site.z, s / 2 + 1.5, W.nearestCity(site.x, site.z).c.culture); // no grass in the courtyard
    serais.push({
      x: site.x,
      z: site.z,
      ry: site.ry,
      size: s,
      name: lm.name,
      blurb: lm.blurb,
      hist: !!lm.hist || !lm.word,
      site,
      pi: i,
      rooms: !!(lm.p && lm.p.rooms),
    });
  };
  function seraiNear(x, z, r) {
    let best = null,
      bd = r;
    for (const sr of serais) {
      const d = Math.hypot(sr.x - x, sr.z - z);
      if (d < bd) {
        bd = d;
        best = sr;
      }
    }
    return best;
  }
  const seraiLocal = (sr, lx, lz) => {
    const c = Math.cos(sr.ry),
      s = Math.sin(sr.ry);
    return [sr.x + lx * c + lz * s, sr.z - lx * s + lz * c];
  };
  H.allowExtra = (x, z) => {
    if (camp && Math.hypot(x - camp.x, z - camp.z) < camp.R) return true;
    for (const sr of serais)
      if (Math.abs(sr.x - x) < sr.size && Math.abs(sr.z - z) < sr.size && Math.hypot(sr.x - x, sr.z - z) < sr.size / 2 + 1.5) return true;
    for (const v of roadVillages)
      if (Math.abs(v.x - x) < v.r + 4 && Math.abs(v.z - z) < v.r + 4 && Math.hypot(v.x - x, v.z - z) < v.r + 3) return true;
    return false;
  };
  {
    const o = H.allowed;
    H.allowed = (x, z) => {
      if (camp && Math.hypot(x - camp.x, z - camp.z) > camp.R) return false;
      return o ? o(x, z) : true;
    };
  }

  // ---------------------------------------------------------------- DOM
  let clockEl,
    promptEl,
    ov,
    panel,
    fadeEl,
    styleDone = false;
  function buildDom() {
    if (clockEl) return;
    if (!styleDone) {
      styleDone = true;
      const st = document.createElement('style');
      st.textContent = `
      .mx-prompt { bottom:31% !important; }
      .cv-clock { position:absolute; left:50%; bottom:46px; transform:translateX(-50%); background:rgba(30,20,10,.6); color:#f6ead0; padding:4px 14px 7px; border-radius:3px; font-size:14px; min-width:300px; text-align:center; text-shadow:0 1px 2px rgba(0,0,0,.5); pointer-events:none; }
      .cv-top { display:flex; align-items:flex-end; justify-content:center; gap:10px; } .cv-txt { text-align:left; padding-bottom:4px; line-height:1.25; } .cv-ph { font-size:15px; color:#ffd98a; } .cv-dt { font-size:12.5px; opacity:.85; }
      .cv-fat { display:flex; align-items:center; gap:8px; font-size:12px; margin:2px 0 2px; } .cv-fat span { opacity:.85; } .cv-fb { flex:1; height:6px; background:rgba(255,240,210,.15); border-radius:3px; overflow:hidden; } .cv-fb i { display:block; height:100%; border-radius:3px; }
      .cv-clock .cv-d { font-family:"Cinzel", Georgia, serif; font-size:14px; letter-spacing:.03em; }
      .cv-bar { position:relative; height:7px; margin:5px 0 4px; background:rgba(255,240,210,.14); border-radius:4px; overflow:hidden; }
      .cv-bar i { position:absolute; left:0; top:0; bottom:0; background:linear-gradient(90deg,#9fc4e0,#f3e3a6 55%,#f0b04a); border-radius:4px; }
      .cv-bar u { position:absolute; top:0; bottom:0; left:${((DAY - GOLD) / (DAY + GRACE)) * 100}%; width:${(GOLD / (DAY + GRACE)) * 100}%; background:rgba(240,150,40,.28); }
      .cv-bar s { position:absolute; top:0; bottom:0; left:${(DAY / (DAY + GRACE)) * 100}%; right:0; background:rgba(60,40,90,.5); }
      .cv-sub { font-size:13px; opacity:.92; } .cv-sub b { color:#ffd98a; } .cv-chip { display:inline-block; margin:2px 3px 0; padding:0 6px; border-radius:2px; background:rgba(160,60,30,.55); font-size:12.5px; }
      .cv-ok { color:#bfe59a; margin:0 4px; white-space:nowrap; } .cv-no { color:#c9b49a; opacity:.75; margin:0 4px; white-space:nowrap; }
      .cv-spot { margin-top:3px; font-size:12.5px; }
      .cv-fade { position:fixed; inset:0; background:#05040a; opacity:0; pointer-events:none; transition:opacity .6s; z-index:24; } .cv-fade.on { opacity:1; }
      .cv-panel h3 { margin:0 0 4px; font-family:"Cinzel", Georgia, serif; font-size:20px; } .cv-panel .cv-st { margin:8px 0; padding:6px 10px; background:rgba(166,124,67,.12); border-left:3px solid #a67c43; }
      .cv-panel .cv-acts { display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; } .cv-panel .cv-acts button { font-size:15px; padding:5px 11px; }
      .cv-panel .cv-acts button.on { background:#e8d3a2; border-color:#7a4a20; font-weight:600; } .cv-panel .cv-dim { opacity:.7; font-size:14px; }
      .cv-panel ul { margin:6px 0; padding-left:20px; } .cv-panel li { margin:3px 0; } .cv-warn { color:#9a4a10; } .cv-bad { color:#a02a10; } .cv-good { color:#3a6a1a; }
      .mx-panel.cv-night { background:#1a1626; color:#efe6d4; border-color:#6a5a8a; } .mx-panel.cv-night h3 { color:#f4dca0; } .mx-panel.cv-night .cv-st { background:rgba(255,255,255,.06); border-color:#8a7aaa; } .mx-panel.cv-night button { background:#2c2640 !important; color:#f4e8d0 !important; border-color:#8a7aaa !important; }
    `;
      document.head.appendChild(st);
    }
    clockEl = document.createElement('div');
    clockEl.className = 'cv-clock';
    document.getElementById('hud').appendChild(clockEl);
    promptEl = document.createElement('div');
    promptEl.className = 'mx-prompt';
    promptEl.style.bottom = '31%';
    document.getElementById('hud').appendChild(promptEl);
    ov = document.createElement('div');
    ov.className = 'mx-ov';
    panel = document.createElement('div');
    panel.className = 'mx-panel cv-panel';
    ov.appendChild(panel);
    document.body.appendChild(ov);
    ov.addEventListener('click', e => {
      const t = e.target.closest('[data-cv]');
      if (t && !t.disabled) act(t.dataset.cv, t.dataset.arg);
    });
    fadeEl = document.createElement('div');
    fadeEl.className = 'cv-fade';
    document.body.appendChild(fadeEl);
  }
  let cvUI = null; // open panel: item id, 'presleep', 'night', 'inn'
  {
    const o = H.frozen;
    H.frozen = () => (o ? o() : false) || !!cvUI || fading;
  }
  {
    const o = H.uiOpen;
    H.uiOpen = () => (o ? o() : false) || !!cvUI;
  }
  {
    const o = H.canJump;
    H.canJump = () => (o ? o() : true) && !cvUI && !fading;
  }
  function openPanel(id) {
    cvUI = id;
    for (const k in H.keys) H.keys[k] = false;
    if (document.pointerLockElement) document.exitPointerLock();
    H.setPauseWanted(false);
    ov.classList.add('show');
    render();
    emit('ui.open:camp-' + id);
  }
  function closePanel() {
    cvUI = null;
    ov.classList.remove('show');
    panel.innerHTML = '';
    panel.classList.remove('cv-night');
    H.setPauseWanted(true);
    H.tryLock();
    emit('ui.close');
  }
  function fade(on, ms = 650) {
    fading = true;
    fadeEl.classList.toggle('on', on);
    return new Promise(r =>
      setTimeout(() => {
        fading = on && fading;
        if (!on) fading = false;
        r();
      }, ms)
    );
  }

  // ---------------------------------------------------------------- HUD
  let hudT = 0,
    spotT = 0,
    spotCache = null;
  function phaseName(t) {
    return t < 12
      ? 'Dawn'
      : t < 32
        ? 'Morning'
        : t < 50
          ? 'Midday'
          : t < DAY - GOLD
            ? 'Afternoon'
            : t < DAY
              ? 'Golden hour'
              : t < DAY + 6
                ? 'Dusk'
                : t < DAY + NIGHT - 8
                  ? 'Night'
                  : 'Before dawn';
  }
  const ARC = f => {
    const a = Math.PI * (1 - f);
    return [70 + 56 * Math.cos(a), 62 - 50 * Math.sin(a)];
  };
  function arcPath(f0, f1) {
    const n = 24;
    let d = '';
    for (let k = 0; k <= n; k++) {
      const [x, y] = ARC(f0 + ((f1 - f0) * k) / n);
      d += (k ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    return d;
  }
  const DAYARC = arcPath(0, (DAY - GOLD) / DAY),
    GOLDARC = arcPath((DAY - GOLD) / DAY, 1),
    FULLARC = arcPath(0, 1);
  function dialSVG(t, inCamp) {
    const night = t > DAY || inCamp;
    let body;
    if (!night) {
      const [x, y] = ARC(clamp(t / DAY, 0, 1));
      body = `<path d="${DAYARC}" stroke="#f3e3a6" stroke-width="3" fill="none" opacity=".75"/><path d="${GOLDARC}" stroke="#f0a040" stroke-width="3.4" fill="none"/><circle cx="${x}" cy="${y}" r="7.5" fill="#ffd36a" stroke="#fff3c8" stroke-width="1.5"/><circle cx="${x}" cy="${y}" r="12" fill="#ffd36a" opacity=".22"/>`;
    } else {
      const f = inCamp ? 0.3 : clamp((t - DAY) / NIGHT, 0, 1);
      const [x, y] = ARC(f);
      body = `<path d="${FULLARC}" stroke="#8a90c0" stroke-width="2.4" fill="none" stroke-dasharray="3 4" opacity=".8"/>${[
        [30, 22],
        [52, 12],
        [96, 14],
        [116, 30],
        [74, 30],
      ]
        .map(([a, b]) => `<circle cx="${a}" cy="${b}" r="1.1" fill="#e8ecff"/>`)
        .join('')}<circle cx="${x}" cy="${y}" r="7" fill="#e8ecff"/><circle cx="${x + 3}" cy="${y - 2}" r="6" fill="#2a2a44"/>`;
    }
    return `<svg viewBox="0 0 140 66" width="140" height="66"><line x1="6" y1="62" x2="134" y2="62" stroke="#c8b898" stroke-width="1.5" opacity=".7"/>${body}</svg>`;
  }
  function updateClock(dt) {
    hudT -= dt;
    if (hudT > 0) return;
    hudT = 0.25;
    const s = S(),
      c = CV();
    const inCity = H.getCity();
    const chips = [];
    if (c.lame) chips.push('lame animal');
    if (c.chill) chips.push(c.chill >= 2 ? 'badly chilled' : 'chilled');
    if (c.fat < 0.08) chips.push('exhausted');
    else if (c.fat < 0.25) chips.push('tired');
    let sub = '';
    if (camp) sub = `${campTitle()} · <b>${COLD_NAMES[camp.cold]}</b> night · walk up to things and press <b>E</b> · <b>R</b> routine camp`;
    else if (inCity) sub = `In ${nm(inCity.id)}: time stands still · the innkeeper has rooms (leave at dawn)`;
    else
      sub =
        c.t < DAY - GOLD ? '' : c.t < DAY ? 'Find shelter or make camp (<b>G</b>)' : 'Walking in the dark: slow and tiring · make camp (<b>G</b>)';
    let spot = '';
    if (!camp && !inCity && c.t > DAY - GOLD - 10) {
      spotT -= 0.25;
      if (spotT <= 0 || !spotCache) {
        spotT = 1;
        const sr = seraiNear(H.player.x, H.player.z, 70);
        const vv = !sr && villageNear(H.player.x, H.player.z, 70);
        if (sr) spotCache = { serai: sr };
        else if (vv) spotCache = { village: vv };
        else spotCache = { sp: spotAt(H.player.x, H.player.z), cold: coldAt(H.player.x, H.player.z) };
      }
      spot = spotCache.serai
        ? `<div class="cv-spot">🏰 <b>${spotCache.serai.name}</b> is close: press <b>E</b> at its gate to stay the night</div>`
        : spotCache.village
          ? `<div class="cv-spot">🏠 <b>${spotCache.village.name}</b> is close: find the ${spotCache.village.type === 'nomad' ? 'elder' : 'headman'} by the road and press <b>E</b></div>`
          : `<div class="cv-spot">Camp here (<b>G</b>) · tonight <b>${COLD_NAMES[spotCache.cold]}</b><br>${spotLine(spotCache.sp)}</div>`;
    }
    const fat = clamp(c.fat, 0, 1);
    const fcol = fat < 0.08 ? '#e0603a' : fat < 0.25 ? '#e0a040' : '#9fd07a';
    const phase = camp ? 'Night' : inCity && c.t < DAY ? phaseName(c.t) : phaseName(c.t);
    clockEl.innerHTML = `<div class="cv-top">${dialSVG(c.t, !!camp)}<div class="cv-txt"><div class="cv-d">Day ${Math.floor(s.day) + 1}</div><div class="cv-ph">${phase}</div><div class="cv-dt">${J().dateOf(s.day)}</div></div></div>
      <div class="cv-fat" title="Strength: walking tires you (climbing twice as fast, night half as fast again); a night's rest restores it"><span>Strength</span><div class="cv-fb"><i style="width:${fat * 100}%;background:${fcol}"></i></div></div>
      ${sub ? `<div class="cv-sub">${sub}</div>` : ''}${chips.length ? chips.map(t => `<span class="cv-chip">${t}</span>`).join('') : ''}${spot}`;
  }

  // ---------------------------------------------------------------- camp: building it
  const MAT = {};
  function flameMats() {
    if (MAT.f) return MAT;
    MAT.f = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.92, depthWrite: false });
    MAT.f2 = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.95, depthWrite: false });
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,190,90,1)');
    gr.addColorStop(0.35, 'rgba(255,140,50,.45)');
    gr.addColorStop(1, 'rgba(255,120,40,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    const tx = new THREE.CanvasTexture(cv);
    MAT.glow = new THREE.SpriteMaterial({ map: tx, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    return MAT;
  }
  function geoMesh(fn) {
    const b = new H.B.Builder();
    b.ao = false;
    fn(b);
    const m = new THREE.Mesh(b.geometry(), H.objMat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
  function at(o, x, z, ry, lift = 0) {
    o.position.set(x, W.walkHeight(x, z) - 0.03 + lift, z);
    if (ry !== undefined) o.rotation.y = ry;
    return o;
  }
  function campTitle() {
    return camp.type === 'serai'
      ? camp.serai.name
      : camp.type === 'village'
        ? 'Camp by the village'
        : camp.type === 'nomad'
          ? 'Camp by the nomad tents'
          : 'Wild camp';
  }
  function hostCulture() {
    const c = W.nearestCity(camp.x, camp.z).c;
    return c.culture === 'steppe' ? 'mongol' : c.culture;
  }
  function addItem(id, x, z, r, label) {
    camp.items.push({ id, x, z, r, label });
  }
  function buildFire(x, z) {
    const g = new THREE.Group();
    at(g, x, z);
    g.add(
      geoMesh(b => {
        for (let k = 0; k < 9; k++) {
          const a = (k / 9) * Math.PI * 2;
          b.ico(Math.cos(a) * 0.75, 0.1, Math.sin(a) * 0.75, 0.2, 0x7a746a, 0.8);
        }
        for (let k = 0; k < 3; k++) b.cyl(0, 0.12, 0, 0.06, 0.07, 1.1, 0x5a3a22, 5, k * 1.05, Math.PI / 2 - 0.35);
        b.cyl(0, 0, 0, 0.55, 0.6, 0.05, 0x2a2420, 8);
      })
    );
    const M = flameMats();
    const fl = new THREE.Group();
    fl.position.y = 0.15;
    const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.05, 7).translate(0, 0.52, 0), M.f);
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.7, 6).translate(0, 0.35, 0), M.f2);
    fl.add(c1, c2);
    const glow = new THREE.Sprite(M.glow);
    glow.scale.set(4.2, 4.2, 1);
    glow.position.y = 0.6;
    fl.add(glow);
    fl.visible = false;
    g.add(fl);
    g.userData.flame = fl;
    return g;
  }
  function buildTent(x, z, ry) {
    const g = new THREE.Group();
    at(g, x, z, ry);
    const tent = geoMesh(b => {
      b.gable(0, 0, 0, 2.4, 1.7, 2.9, 0xcdbb92);
      b.box(0, 0, 1.46, 0.9, 1.2, 0.04, 0x5a4026);
      for (const sz of [-1.45, 1.45]) b.cyl(0, 0, sz, 0.04, 0.04, 1.8, 0x5a3a22, 4);
      b.box(0, 0.02, 0, 2.6, 0.04, 3.1, 0x8a7a5a);
    });
    const roll = geoMesh(b => {
      b.cyl(0, 0.2, 0, 0.22, 0.22, 1.2, 0xcdbb92, 8, 0, 0, Math.PI / 2);
      b.box(-0.3, 0.06, 0, 0.06, 0.3, 0.06, 0x5a3a22);
    });
    roll.position.set(1.6, 0, 1.4);
    tent.visible = false;
    g.add(tent, roll);
    g.userData.tent = tent;
    g.userData.roll = roll;
    return g;
  }
  function buildPacks(x, z, ry) {
    const g = new THREE.Group();
    at(g, x, z, ry);
    g.add(
      geoMesh(b => {
        b.box(-0.4, 0, 0, 0.7, 0.45, 0.5, 0xb0402c);
        b.box(0.35, 0, 0.1, 0.6, 0.4, 0.5, 0x2f6f8f);
        b.sphere(0, 0.55, -0.1, 0.35, 0xc8b890, 6, 0.8);
        b.box(0.05, 0.42, 0.25, 0.8, 0.3, 0.45, 0xd09a2a);
        b.cyl(0.9, 0, -0.3, 0.2, 0.24, 0.5, 0x8a5a3a, 7);
      })
    );
    return g;
  }
  function buildWatch(x, z, ry) {
    const g = new THREE.Group();
    at(g, x, z, ry);
    g.add(
      geoMesh(b => {
        b.cyl(0, 0, 0, 0.035, 0.04, 2.3, 0x6a4a2a, 4);
        b.cone(0, 2.3, 0, 0.06, 0.3, 0x9a9aa0, 4);
        b.ico(0.5, 0.2, 0.2, 0.38, 0x8a847a, 0.6);
      })
    );
    return g;
  }
  function buildPicket(x, z, ry, len) {
    const g = new THREE.Group();
    at(g, x, z, ry);
    g.add(
      geoMesh(b => {
        for (const s of [-1, 1]) b.cyl((s * len) / 2, 0, 0, 0.06, 0.07, 1.2, 0x5a3a22, 4);
        b.box(0, 1.05, 0, len, 0.03, 0.03, 0x8a7a5a);
      })
    );
    return g;
  }
  function buildWood(x, z, n) {
    const g = new THREE.Group();
    at(g, x, z);
    g.add(
      geoMesh(b => {
        for (let k = 0; k < Math.max(1, n * 2); k++)
          b.cyl(((k % 3) - 1) * 0.18, 0.1 + Math.floor(k / 3) * 0.17, 0, 0.07, 0.08, 0.9, 0x6a4a2a, 5, 0, Math.PI / 2, 0);
      })
    );
    return g;
  }

  function campFrame(x, z, sideHint) {
    // the camp sits beside the road (the road stays walkable), oriented along it
    const q = W.pathQuery(x, z);
    const P = W.P;
    if (q.i < 0) return { cx: x, cz: z, ux: 1, uz: 0, nx: 0, nz: 1 };
    const e = W.edges[P.E[q.i]];
    const i1 = Math.min(e.start + e.n - 1, q.i + 3),
      i0 = Math.max(e.start, q.i - 3);
    let ux = P.X[i1] - P.X[i0],
      uz = P.Z[i1] - P.Z[i0];
    const ul = Math.hypot(ux, uz) || 1;
    ux /= ul;
    uz /= ul;
    const rx = P.X[q.i],
      rz = P.Z[q.i];
    let side = Math.sign((x - rx) * -uz + (z - rz) * ux) || 1;
    const score = sd => {
      const cx = rx - uz * sd * 11,
        cz = rz + ux * sd * 11;
      const h = W.height(cx, cz);
      let v = 0;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        v += Math.abs(W.height(cx + Math.cos(a) * 7, cz + Math.sin(a) * 7) - h);
      }
      const rq = W.riverQuery(cx, cz);
      if (rq.i >= 0 && rq.d < rq.hw + 9) v += 100;
      if (W.OUT.sea > 0.3 || W.OUT.lake > 0.3) v += 100;
      return v;
    };
    if (score(-side) + 4 < score(side)) side = -side;
    if (sideHint) side = sideHint;
    const nx = -uz * side,
      nz = ux * side;
    const cx = rx + nx * 11,
      cz = rz + nz * 11;
    return { cx, cz, ux, uz, nx, nz, rx, rz };
  }

  async function startCamp(opt = {}) {
    if (camp || fading || !isJ() || H.getCity() || J().voy) return;
    if (J().ui) return;
    if (cvUI) closePanel();
    const c = CV();
    flushDays();
    const p = H.player;
    const sr = opt.serai || seraiNear(p.x, p.z, 30);
    await fade(true);
    const fol = J().followers || [];
    camp = {
      type: 'wild',
      items: [],
      group: new THREE.Group(),
      st: {
        unloaded: false,
        animal: null,
        fed: false,
        wood: false,
        fire: 'none',
        cooked: false,
        tent: false,
        rations: 'normal',
        watch: 'none',
        tended: false,
        stars: false,
        talked: false,
        host: false,
        paid: false,
        water: false,
      },
      nightT: c.t > DAY ? Math.max(0.53, H.clockT() || 0.53) : 0.522,
      early: Math.max(0, DAY - GOLD - c.t),
      fol,
      R: 10.5,
    };
    H.scene.add(camp.group);
    if (sr) {
      camp.type = 'serai';
      camp.serai = sr;
      camp.x = sr.x;
      camp.z = sr.z;
      camp.R = sr.size / 2 - 0.8;
      camp.spot = { water: true, wood: true, sheltered: true, hidden: true, high: false, grass: false };
      if (H.buildNear) H.buildNear(300);
      const L = (lx, lz) => seraiLocal(sr, lx, lz);
      const s = sr.size,
        inner = s / 2 - 4.4;
      const [fx, fz] = L(2.6, -1.8);
      camp.fire = buildFire(fx, fz);
      camp.group.add(camp.fire);
      camp.fire.userData.flame.visible = true;
      camp.st.fire = 'full';
      camp.communal = true;
      const [bx, bz] = L(-inner, -1.5);
      camp.tent = buildTent(bx, bz, sr.ry + Math.PI / 2);
      camp.tent.userData.roll.visible = false;
      camp.group.add(camp.tent); // your bedroll in the arcade
      {
        const bed = geoMesh(b => {
          b.box(0, 0, 0, 0.9, 0.14, 2, 0x8a2a1e);
          b.box(0, 0.14, -0.8, 0.7, 0.16, 0.35, 0xd8c8a8);
        });
        at(bed, bx, bz, sr.ry, 0.5);
        camp.group.add(bed);
      }
      const [kx, kz] = L(-2.4, s / 2 - 2.6);
      const keeper = J().makePerson(hostCulture(), 'plain');
      at(keeper, kx, kz, sr.ry + Math.PI);
      camp.group.add(keeper);
      {
        const lb = J().textSprite('Khan-keeper');
        lb.position.set(0, 2.25, 0);
        keeper.add(lb);
      }
      for (let k = 0; k < 2; k++) {
        const [mx, mz] = L(2.6 + (k ? 1.6 : -1.5), -1.8 + (k ? 0.9 : -1));
        const m = J().makePerson(k ? 'persian' : hostCulture(), 'plain');
        at(m, mx, mz, Math.atan2(fx - mx, fz - mz));
        camp.group.add(m);
        if (!k) {
          const lb = J().textSprite('Merchants');
          lb.position.set(0, 2.25, 0);
          m.add(lb);
        }
      }
      for (let k = 0; k < 2; k++) {
        const [ax, az] = L(inner - 0.5, -3 + k * 2.6);
        const a = J().makeAnimal(k ? 'camel' : 'donkey', false);
        at(a, ax, az, sr.ry + Math.PI / 2);
        camp.group.add(a);
      }
      addItem('fire', fx, fz, 2.4, 'Sit at the fire');
      addItem('bed', bx, bz, 2.4, 'Your place in the arcade');
      addItem('keeper', kx, kz, 2.4, 'Talk to the khan-keeper');
      {
        const [mx, mz] = L(1.1, -2.8);
        addItem('merchants', mx, mz, 2.2, 'Swap news with the merchants');
      }
      const [wx, wz] = L(0, 0);
      addItem('well', wx, wz, 2.2, 'Draw water at the well');
      const [px0, pz0] = L(-inner + 1.3, 1.2);
      camp.picket = { x: px0, z: pz0, ux: Math.sin(sr.ry), uz: Math.cos(sr.ry) }; // along the arcade, out of the way
      {
        const pk = buildPicket(px0 + camp.picket.ux * 1.6, pz0 + camp.picket.uz * 1.6, Math.atan2(camp.picket.ux, camp.picket.uz) + Math.PI / 2, 4.6);
        camp.group.add(pk);
      }
      const [sx, sz] = L(0, s / 2 - 2.8);
      p.x = sx;
      p.z = sz;
      p.yaw = sr.ry; // stand inside the gate, looking in
      const [pkx, pkz] = L(-inner + 3, -4);
      addItem('packs', pkx, pkz, 2.2, 'Your packs and provisions');
      camp.packs = buildPacks(pkx, pkz, sr.ry);
      camp.group.add(camp.packs);
      emit('serai.enter', { name: sr.name });
      emit('camp.start:serai', { name: sr.name });
    } else {
      const nv = villageNear(p.x, p.z, 60);
      let hintSide = 0; // camping by a village: pitch across the road from it
      if (nv) {
        const q = W.pathQuery(nv.roadX, nv.roadZ);
        if (q.i >= 0) {
          const e = W.edges[W.P.E[q.i]];
          const i1 = Math.min(e.start + e.n - 1, q.i + 3),
            i0 = Math.max(e.start, q.i - 3);
          const ux0 = W.P.X[i1] - W.P.X[i0],
            uz0 = W.P.Z[i1] - W.P.Z[i0];
          hintSide = -Math.sign((nv.x - W.P.X[q.i]) * -uz0 + (nv.z - W.P.Z[q.i]) * ux0) || 0;
        }
      }
      const fr = campFrame(p.x, p.z, hintSide);
      camp.x = fr.cx;
      camp.z = fr.cz;
      const { ux, uz, nx, nz } = fr;
      camp.fr = fr;
      camp.nearVillage = nv;
      camp.spot = spotAt(camp.x, camp.z);
      const P = (a, n) => [camp.x + ux * a + nx * n, camp.z + uz * a + nz * n];
      const [fx, fz] = P(0, 0);
      camp.fire = buildFire(fx, fz);
      camp.group.add(camp.fire);
      addItem('fire', fx, fz, 2.3, 'The fire pit');
      const [tx, tz] = P(0.5, 4.6);
      camp.tent = buildTent(tx, tz, Math.atan2(-nx, -nz));
      camp.group.add(camp.tent);
      addItem('tent', tx, tz, 2.6, 'Your tent');
      const [kx, kz] = P(3.2, 2.2);
      camp.packs = buildPacks(kx, kz, Math.atan2(ux, uz));
      camp.group.add(camp.packs);
      addItem('packs', kx, kz, 2.2, 'Packs and provisions');
      const [wx, wz] = P(2.4, -4.2);
      camp.group.add(buildWatch(wx, wz, 0));
      addItem('watch', wx, wz, 2.2, 'The watch');
      const [qx, qz] = P(-5.5, 1);
      camp.picket = { x: qx, z: qz, ux, uz };
      camp.group.add(buildPicket(qx - ux * 1.6, qz - uz * 1.6, Math.atan2(ux, uz) + Math.PI / 2, 4.6));
      if (camp.type !== 'wild') {
        const [hx, hz] = P(-2.2, -3.2);
        const host = J().makePerson(camp.type === 'nomad' ? 'mongol' : hostCulture(), 'plain');
        at(host, hx, hz, Math.atan2(fx - hx, fz - hz));
        camp.group.add(host);
        const lb = J().textSprite(camp.type === 'nomad' ? 'Nomad elder' : 'Village headman');
        lb.position.set(0, 2.25, 0);
        host.add(lb);
        addItem('host', hx, hz, 2.4, camp.type === 'nomad' ? 'Greet the nomad elder' : 'Greet the village headman');
        const [h2x, h2z] = P(-3.4, -2.2);
        const boy = J().makePerson(camp.type === 'nomad' ? 'mongol' : hostCulture(), 'plain');
        boy.scale.setScalar(0.8);
        at(boy, h2x, h2z, Math.atan2(fx - h2x, fz - h2z));
        camp.group.add(boy);
      }
      const [sx, sz] = P(0, -2.8);
      p.x = sx;
      p.z = sz;
      p.yaw = Math.atan2(-(fx - sx), -(fz - sz));
      emit('camp.start:' + camp.type, { spot: camp.spot });
    }
    camp.cold = coldAt(camp.x, camp.z);
    // the animals walk to the picket line
    const an = fol.filter(f => f.t === 'a');
    an.forEach((f, k) => {
      const o = f.obj;
      const px = camp.picket.x + camp.picket.ux * (k * 2.3),
        pz = camp.picket.z + camp.picket.uz * (k * 2.3);
      at(o, px, pz, Math.atan2(camp.picket.ux, camp.picket.uz) + Math.PI / 2);
      o.visible = true;
      f.campX = px;
      f.campZ = pz;
    });
    if (an.length) {
      addItem(
        'animal',
        camp.picket.x + camp.picket.ux * (an.length - 1) * 1.15,
        camp.picket.z + camp.picket.uz * (an.length - 1) * 1.15,
        2.6 + an.length * 0.8,
        an.length > 1 ? 'Your animals' : `Your ${J().lcName(PACK[an[0].kind].name)}`
      );
      camp.st.animal = an[0].kind;
    }
    fol
      .filter(f => f.t !== 'a')
      .forEach((f, k) => {
        const a = (k + 1) * 1.1;
        const o = f.obj;
        const px = camp.x + Math.cos(a) * 3,
          pz = camp.z + Math.sin(a) * 3;
        at(o, px, pz, Math.atan2(camp.x - px, camp.z - pz));
        o.visible = true;
        f.campX = px;
        f.campZ = pz;
      });
    if (fighters()) camp.st.watch = 'guard';
    else if (S().up.dog) camp.st.watch = 'dog';
    if (camp.type === 'serai') camp.st.wood = true;
    p.y = W.walkHeight(p.x, p.z) + 1.7;
    p.pitch = -0.05;
    if (H.updateChunks) H.updateChunks();
    c.campPos = { x: camp.x, z: camp.z };
    await fade(false);
    const early = camp.early > 5 ? ` You stopped with ${Math.round(camp.early)} seconds of daylight unused.` : '';
    if (camp.type === 'serai')
      H.showToast(
        camp.serai.name,
        `You turn in through the gate. Inside: a well, the communal fire, merchants from the road and the khan-keeper. Pay for your lodging, see to your animal and find your place in the arcade.${early}`,
        'Caravanserai'
      );
    else
      H.showToast(
        c.t > DAY ? 'You make camp in the dark' : 'You make camp',
        `A wild camp${camp.nearVillage ? `, across the road from ${camp.nearVillage.name}` : ''}. Walk up to the animals, the fire pit, the tent, the packs and the watch and press E. Press R for a routine camp.${early}`,
        'Camp'
      );
    hint(
      'camp',
      'Making camp',
      'Every choice here has a reason: unload and hobble or graze the animals; gather wood and light a fire (warmth, cooking, wolves, but it can be seen); pitch the tent (storms, cold); set rations and the watch. Look up at the night sky and press E to read the stars. Sleep in the tent when you are ready.'
    );
  }

  // ---------------------------------------------------------------- camp: the frame
  let nearItem = null,
    promptT = 0;
  function campTick(dt) {
    if (H.fightOn && H.fightOn()) {
      promptEl.classList.remove('show');
      const fl = camp.fire && camp.fire.userData.flame;
      if (fl && fl.visible) fl.scale.setScalar((camp.st.fire === 'small' ? 0.6 : 1) * (1 + Math.sin(performance.now() / 90) * 0.08));
      return;
    }
    camp.nightT = Math.min(0.585, camp.nightT + dt / 140);
    const fl = camp.fire && camp.fire.userData.flame;
    if (fl && fl.visible) {
      const k = camp.st.fire === 'small' ? 0.6 : 1;
      const f = 1 + Math.sin(performance.now() / 90) * 0.08 + Math.sin(performance.now() / 37) * 0.05;
      fl.scale.set(k * f, k * (1 + Math.sin(performance.now() / 61) * 0.12), k * f);
    }
    promptT -= dt;
    if (promptT > 0) return;
    promptT = 0.12;
    const p = H.player;
    nearItem = null;
    let bd = 1e9;
    for (const it of camp.items) {
      const d = Math.hypot(it.x - p.x, it.z - p.z);
      if (d < it.r && d < bd) {
        bd = d;
        nearItem = it;
      }
    }
    if (!nearItem && p.pitch > 0.5) nearItem = { id: 'stars', label: 'Read the stars' };
    if (cvUI || fading) {
      promptEl.classList.remove('show');
      return;
    }
    if (nearItem) {
      promptEl.innerHTML = `<b>E</b> &nbsp;${nearItem.label}${nearItem.id === 'stars' ? '' : ' · <b>R</b> routine camp'}`;
      promptEl.classList.add('show');
    } else {
      promptEl.innerHTML = `Look around the camp · <b>R</b> routine camp${CV().hints.stars ? '' : ' · look up to read the stars'}`;
      promptEl.classList.add('show');
    }
  }
  H.cvRepicket = () => {
    // Caravan 0.5: after a raid that cost animals, the caravan is rebuilt; put it back on the picket line
    if (!camp) return;
    const fol = J().followers;
    camp.fol = fol;
    fol
      .filter(f => f.t === 'a')
      .forEach((f, k) => {
        const px = camp.picket.x + camp.picket.ux * (k * 2.3),
          pz = camp.picket.z + camp.picket.uz * (k * 2.3);
        at(f.obj, px, pz, Math.atan2(camp.picket.ux, camp.picket.uz) + Math.PI / 2);
        f.campX = px;
        f.campZ = pz;
      });
    fol
      .filter(f => f.t !== 'a')
      .forEach((f, k) => {
        const a = (k + 1) * 1.1;
        const px = camp.x + Math.cos(a) * 3,
          pz = camp.z + Math.sin(a) * 3;
        at(f.obj, px, pz, Math.atan2(camp.x - px, camp.z - pz));
        f.campX = px;
        f.campZ = pz;
      });
  };
  H.holdFollowers = fol => {
    if (!camp) return false;
    for (const f of fol)
      if (f.campX !== undefined) {
        const o = f.obj;
        o.position.set(f.campX, W.walkHeight(f.campX, f.campZ) - 0.02, f.campZ);
        o.visible = true;
        J().animate(o, 0, 1 / 60);
      }
    return true;
  };
  H.extraLights = () =>
    camp && camp.fire && camp.fire.userData.flame.visible
      ? [[camp.fire.position.x, camp.fire.position.y + (camp.st.fire === 'small' ? 0.5 : 1.1), camp.fire.position.z]]
      : [];
  H.extraSmoke = () =>
    camp && camp.fire && camp.fire.userData.flame.visible
      ? [[camp.fire.position.x, camp.fire.position.y + 1.2, camp.fire.position.z, camp.st.fire === 'small' ? 0.25 : 0.6]]
      : [];

  // ---------------------------------------------------------------- serai and road prompts (daytime)
  let roadPromptT = 0,
    roadNear = null,
    villNear = null,
    headman = null,
    headmanFor = null;
  function placeHeadman() {
    const p = H.player;
    const v = villageNear(p.x, p.z, 260);
    if (v === headmanFor) return;
    if (headman) {
      H.scene.remove(headman);
      headman = null;
    }
    headmanFor = v;
    if (!v) return;
    headman = J().makePerson(v.type === 'nomad' ? 'mongol' : v.culture, 'plain');
    const hx = v.mouthX + v.ux * 2,
      hz = v.mouthZ + v.uz * 2;
    at(headman, hx, hz, Math.atan2(v.tx, v.tz));
    const lb = J().textSprite(v.type === 'nomad' ? 'Nomad elder' : 'Headman');
    lb.position.set(0, 2.25, 0);
    headman.add(lb);
    H.scene.add(headman);
    v.hx = hx;
    v.hz = hz;
  }
  function roadTick(dt) {
    roadPromptT -= dt;
    if (roadPromptT > 0) return;
    roadPromptT = 0.2;
    roadNear = null;
    villNear = null;
    const p = H.player;
    if (!H.getCity() && !J().ui) {
      placeHeadman();
      const sr = seraiNear(p.x, p.z, 30);
      if (sr) roadNear = sr;
      else if (headmanFor && headmanFor.hx !== undefined && Math.hypot(headmanFor.hx - p.x, headmanFor.hz - p.z) < 5) villNear = headmanFor;
    }
    if (roadNear && !cvUI && !fading) {
      const c = CV();
      promptEl.innerHTML = `<b>E</b> &nbsp;Stay the night at ${roadNear.name}${c.t < DAY - GOLD - 10 ? ' <span style="opacity:.75">(the day is young)</span>' : ''}`;
      promptEl.classList.add('show');
    } else if (villNear && !cvUI && !fading) {
      promptEl.innerHTML = `<b>E</b> &nbsp;Talk to the ${villNear.type === 'nomad' ? 'elder of' : 'headman of'} ${villNear.name}`;
      promptEl.classList.add('show');
    } else promptEl.classList.remove('show');
  }

  // ---------------------------------------------------------------- roadside villages and nomad camps: a night as a guest
  let curV = null,
    vTalked = {};
  function vFee(v) {
    const s = S();
    return v.type === 'nomad'
      ? Math.max(4, Math.ceil(s.people() * 3 + s.packCount() * 0.5))
      : Math.max(2, Math.ceil(s.people() * 1.5 + s.packCount()));
  }
  function vPrice(k, v) {
    const cid = W.nearestCity(v.x, v.z).c.id;
    return +(ECON.supplyPrice(k, cid) * 1.1).toFixed(2);
  }
  function villageHtml(v) {
    const s = S(),
      nomad = v.type === 'nomad',
      fee = vFee(v),
      cold = coldAt(v.x, v.z);
    return (
      head(
        nomad ? `The elder of ${v.name}` : `The headman of ${v.name}`,
        nomad ? 'Felt tents by the road; dogs, horses and smoke.' : 'A village by the road.'
      ) +
      `<div class="cv-st">${nomad ? `For a gift of <b>${fee} ${cur()}</b> (silver, salt or cloth) you sleep in a felt tent under the camp's protection; your animals graze with their herds.` : `For <b>${fee} ${cur()}</b> you eat at the headman's table and sleep by his hearth; your animals are fed in the yard.`} Tonight will be <b>${COLD_NAMES[cold]}</b>; the village dogs keep thieves away.</div>
      <div class="cv-acts">${btn('vStay', `Stay the night (${fee} ${cur()})`, undefined, false, s.coins < fee)}${btn('vBuy', `Buy 5 rations (${fmt(vPrice('food', v) * 5)})`, 'food')}${s.packCount() ? btn('vBuy', `Buy 5 feed (${fmt(vPrice('fodder', v) * 5)})`, 'fodder') : ''}${btn('vBuy', 'Buy 2 firewood (2)', 'wood')}${btn('vNews', vTalked[v.name] ? 'News heard ✓' : 'Ask for news of the road', undefined, !!vTalked[v.name], !!vTalked[v.name])}${btn('close', 'Go on')}</div>${v.newsHtml || ''}
      <p class="cv-dim">${CV().t < DAY - GOLD ? 'The day is still young: staying now wastes the light. ' : ''}You can also make camp by the road yourself (G).</p>` +
      (H.villageExtra ? H.villageExtra(v) : '')
    );
  }
  function vAct(a, arg) {
    const v = curV,
      s = S();
    if (!v) return;
    if (a === 'vBuy') {
      if (arg === 'wood') {
        if (s.coins >= 2) {
          s.coins -= 2;
          CV().wood += 2;
        }
      } else {
        const pr = vPrice(arg, v) * 5;
        const space = (J().capacity() - J().load()) / SUPPLY_W[arg];
        if (s.coins >= pr && space >= 5) {
          s.coins -= pr;
          s[arg] += 5;
        } else if (space < 5) H.showToast('No room', 'Your animals cannot carry any more.', 'Supplies');
      }
    } else if (a === 'vNews') {
      vTalked[v.name] = 1;
      v.newsHtml = hearNewsAt(v.x, v.z, 1);
      emit('village.news');
    } else if (a === 'vStay') {
      const fee = vFee(v);
      if (s.coins >= fee) {
        s.coins -= fee;
        guestNight(v);
        return;
      }
    }
    J().hud();
    render();
  }
  async function guestNight(v) {
    closePanel();
    const s = S(),
      c = CV();
    const nomad = v.type === 'nomad';
    emit('village.stay:' + v.type, { name: v.name });
    await fade(true, 700);
    syncDay();
    const lines = [];
    const cold = coldAt(v.x, v.z);
    const was = { chill: c.chill, lame: c.lame };
    lines.push(nomad ? "Mutton broth, curds and tea in the elder's tent." : "Bread, lentils and curds at the headman's table.");
    c.ate = { food: true, fodder: true };
    if (nomad) lines.push('Your animals graze with the herds.');
    else lines.push('Your animals are fed in the yard.');
    const deficit = cold - 3;
    c.chill = deficit >= 3 ? 2 : deficit >= 1 ? 1 : 0;
    if (c.chill) lines.push(`<span class="cv-warn">A ${COLD_NAMES[cold].toLowerCase()} night, even indoors.</span> You are chilled.`);
    else if (was.chill) lines.push('A warm night: the chill has gone.');
    const ev = pickW([
      ['quiet', 3],
      ['stranger', 1.2],
      ['dogs', 0.5],
    ]);
    if (ev === 'quiet') lines.push(pickA(['A quiet night; dogs bark at the moon.', 'You sleep well under a roof.']));
    else if (ev === 'dogs') lines.push('In the small hours the dogs drive off someone prowling round your packs.');
    else {
      lines.push(nomad ? 'A rider in from the steppe talks late by the stove.' : 'A pedlar staying with the headman talks of the road.');
      lines.push(hearNewsAt(v.x, v.z, 1).replace(/<p class="cv-dim">.*<\/p>/, ''));
    }
    if (was.lame) {
      if (rnd() < 0.6) {
        c.lame = 0;
        lines.push('The lame animal is sound again.');
      } else lines.push('The animal is still lame.');
    }
    if (H.onRest) {
      const l = H.onRest(v.type);
      if (l) lines.push(l);
    }
    const to = Math.floor(s.day) + 1;
    J().passDaysOpt(Math.max(0.001, to - s.day), { noFood: true });
    c.t = 0;
    c.dayStart = Math.floor(s.day);
    c.fat = c.chill >= 2 ? 0.85 : 1;
    if (H.fatCap) c.fat = Math.min(c.fat, H.fatCap());
    c.nights++;
    const p = H.player;
    p.x = v.mouthX + v.tx * 3;
    p.z = v.mouthZ + v.tz * 3;
    p.yaw = Math.atan2(v.tx, v.tz);
    c.pos = { x: p.x, z: p.z, yaw: p.yaw };
    J().save();
    innNightHtml = `<h3>A night in ${v.name}</h3><ul>${lines.map(l => `<li>${l}</li>`).join('')}</ul><div class="cv-st">Dawn of day ${Math.floor(s.day) + 1}, ${J().dateOf(s.day)}. ${c.chill ? 'Chilled: −15% pace.' : 'You wake rested.'} <span class="cv-dim">The journey is saved.</span></div><div class="cv-acts">${btn('innDawn', 'Take the road')}</div>`;
    sleepT = 0.75;
    openPanel('inn');
  }

  // ---------------------------------------------------------------- panels
  const btn = (a, label, arg, on, dis) =>
    `<button data-cv="${a}"${arg !== undefined ? ` data-arg="${arg}"` : ''} class="${on ? 'on' : ''}"${dis ? ' disabled' : ''}>${label}</button>`;
  const head = (t, sub) =>
    `<div style="display:flex;justify-content:space-between;align-items:flex-start"><div><h3>${t}</h3><div class="cv-dim">${sub || ''}</div></div><button data-cv="close">✕</button></div>`;
  function people() {
    return S().people();
  }
  function animalsN() {
    return S().packCount();
  }
  function foodNeed() {
    const r = camp && camp.st.rations === 'half' ? 0.5 : camp && camp.st.rations === 'none' ? 0 : 1;
    return people() * r * J().seasonMul('food', J().terrainAt(camp ? camp.x : H.player.x, camp ? camp.z : H.player.z));
  }
  function fodderNeed() {
    return J().fodderUse() * J().seasonMul('fodder', J().terrainAt(camp.x, camp.z));
  }
  function warmth() {
    const st = camp.st;
    let w = 0;
    if (camp.type === 'serai') w += 3;
    else if (st.host) w += 2;
    w += st.fire === 'full' ? 2 : st.fire === 'small' ? 1 : 0;
    if (camp.type !== 'serai' && !st.host) w += st.tent ? 1 : 0;
    if (st.cooked) w += 1;
    if (camp.spot.sheltered && camp.type === 'wild') w += 1;
    return w;
  }
  function seraiFee() {
    return Math.ceil(people() * 2 + animalsN() * 1);
  }
  function hostFee() {
    return camp.type === 'nomad' ? Math.max(4, Math.ceil(people() * 3)) : Math.max(2, Math.ceil(people() * 1.5));
  }
  function localPrice(k) {
    const cid = W.nearestCity(camp.x, camp.z).c.id;
    return +(ECON.supplyPrice(k, cid) * (camp.type === 'serai' ? 1.3 : 1.15)).toFixed(2);
  }
  function coldLine() {
    const w = warmth(),
      d = camp.cold - w;
    return `Tonight will be <b>${COLD_NAMES[camp.cold]}</b>. Your warmth: <b>${w}</b> ${d >= 3 ? '<span class="cv-bad">(dangerously cold)</span>' : d >= 1 ? '<span class="cv-warn">(you will be chilled)</span>' : '<span class="cv-good">(enough)</span>'}.`;
  }
  function render() {
    if (!cvUI) return;
    const s = S(),
      st = camp ? camp.st : null;
    let h = '';
    const C = cvUI;
    if (C === 'animal') {
      const kinds = S().packKinds();
      const desc = Object.entries(kinds)
        .map(([k, n]) => `${n} ${J().lcName(PACK[k].name)}${n > 1 ? 's' : ''}`)
        .join(', ');
      const fn = fodderNeed();
      h =
        head('Your animals', desc) +
        `<div class="cv-st">${st.unloaded ? 'Unloaded' : '<span class="cv-warn">Still loaded: packs left on overnight gall the back</span>'} · ${st.graze ? 'turned loose to graze' : st.hobble ? 'hobbled for the night' : '<span class="cv-warn">not hobbled</span>'} · ${st.fed || st.graze || (camp.type === 'serai' && st.paid) ? 'fed' : '<span class="cv-warn">not fed</span>'}${CV().lame ? ' · <span class="cv-bad">lame</span>' + (st.tended ? ' (tended)' : '') : ''}</div>
        <p class="cv-dim">Fodder: ${fmt(s.fodder)} (they need ${Math.round(fn * 10) / 10} tonight). ${camp.spot.grass ? 'There is grazing here: loose animals feed themselves, but they may stray in the night.' : 'Nothing much grows here to graze on.'}</p>
        <div class="cv-acts">${btn('unload', st.unloaded ? 'Unloaded ✓' : 'Unload the packs', undefined, st.unloaded, st.unloaded)}
        ${
          camp.type === 'serai'
            ? st.paid
              ? '<span class="cv-dim" style="align-self:center">Stabled: the khan-keeper\'s boys bring fodder and water.</span>'
              : '<span class="cv-dim" style="align-self:center">Pay the khan-keeper and his boys will feed and water them.</span>'
            : `${btn('hobble', 'Hobble them', undefined, st.hobble)}${btn('graze', 'Turn them loose to graze', undefined, st.graze, !camp.spot.grass)}${btn('feed', st.fed ? 'Fed ✓' : `Give fodder (${Math.round(fn * 10) / 10})`, undefined, st.fed, st.fed || st.graze || s.fodder < fn * 0.99)}`
        }
        ${CV().lame ? btn('tend', st.tended ? 'Tended ✓' : 'Tend the lame leg (rise a little late)', undefined, st.tended, st.tended) : ''}</div>`;
    } else if (C === 'fire') {
      const comm = camp.communal;
      const wd = CV().wood;
      h =
        head(
          comm ? 'The communal fire' : 'The fire pit',
          comm ? 'Travellers share the fire in the middle of the courtyard.' : `Firewood: ${wd} bundle${wd === 1 ? '' : 's'}`
        ) + `<div class="cv-st">${coldLine()}</div>`;
      if (comm)
        h += `<p>The fire is kept by the khan-keeper. You can cook on it.</p><div class="cv-acts">${btn('cook', st.cooked ? 'Supper cooked ✓' : 'Cook a hot supper', undefined, st.cooked, st.cooked || s.food < 0.5)}</div>`;
      else
        h += `<p class="cv-dim">A full fire keeps you warm, cooks supper and keeps wolves off, but it can be seen for miles. A small fire screened by stones gives some warmth and is hard to see. ${camp.spot.wood ? 'There is wood to gather here.' : camp.spot.scrub ? 'Only scrub and thorn here: gathering gives a little.' : 'There is nothing to burn here: you need carried wood.'}</p>
        <div class="cv-acts">${btn('gather', st.wood ? 'Gathered ✓' : 'Gather firewood', undefined, st.wood, st.wood || !camp.spot.scrub)}${btn('fire', 'Light a full fire', 'full', st.fire === 'full', st.fire === 'none' && wd < 1)}${btn('fire', 'Keep a small screened fire', 'small', st.fire === 'small', st.fire === 'none' && wd < 1)}${btn('fire', 'No fire', 'none', st.fire === 'none')}${btn('cook', st.cooked ? 'Supper cooked ✓' : 'Cook a hot supper', undefined, st.cooked, st.cooked || st.fire === 'none' || s.food < 0.5)}</div>`;
    } else if (C === 'tent' || C === 'bed') {
      h =
        head(
          C === 'bed' ? 'Your place in the arcade' : 'Your tent',
          C === 'bed' ? 'A raised platform under the arches, out of the wind.' : st.tent ? 'Pitched.' : 'Still rolled up by the packs.'
        ) + `<div class="cv-st">${coldLine()}</div>`;
      h += `<div class="cv-acts">${C === 'tent' ? btn('pitch', st.tent ? 'Pitched ✓' : 'Pitch the tent', undefined, st.tent, st.tent) : ''}${btn('plan', "Plan tomorrow's road (map)")}${btn('presleep', 'Sleep')}</div>`;
    } else if (C === 'packs') {
      const fn = foodNeed();
      const t = J().terrainAt(camp.x, camp.z);
      h =
        head('Packs and provisions', `${fmt(s.food)} food · ${fmt(s.water)} water · ${fmt(s.fodder)} fodder · ${CV().wood} firewood`) +
        `<p>Rations for ${people()} ${people() > 1 ? 'people' : 'person'} tonight:</p>
        <div class="cv-acts">${btn('rations', `Full rations (${Math.round(people() * 10) / 10} food)`, 'normal', st.rations === 'normal')}${btn('rations', 'Half rations (slower to shake off a chill)', 'half', st.rations === 'half')}${btn('rations', 'Go without', 'none', st.rations === 'none')}</div>
        <p class="cv-dim">${camp.spot.water ? 'There is water close by.' : t.arid ? 'This is dry country: you drink what you carry.' : 'Streams and wells are never far in green country.'}</p>
        <div class="cv-acts">${camp.spot.water || camp.type === 'serai' ? btn('water', st.water ? 'Skins filled ✓' : 'Fill the waterskins', undefined, st.water, st.water) : ''}</div>`;
      if (fn > s.food) h += `<p class="cv-bad">You do not have enough food for these rations.</p>`;
    } else if (C === 'watch') {
      const g = fighters(),
        dog = s.up.dog;
      const arm = s.arms && s.arms.armour;
      const bambooLand = H.bambooLand && H.bambooLand(camp.x, camp.z);
      h =
        head('The watch', 'Who stays awake?') +
        `<p class="cv-dim">A watch catches thieves, keeps strayed animals in sight and gives warning. Keeping the first watch yourself means a short night: you rise about ${WATCH_LATE} seconds of daylight late.</p>
        <div class="cv-acts">${btn('watch', 'Everyone sleeps', 'none', st.watch === 'none')}${btn('watch', 'Keep the first watch yourself', 'self', st.watch === 'self')}${g ? btn('watch', 'Your guard keeps watch', 'guard', st.watch === 'guard') : ''}${dog ? btn('watch', 'The dog sleeps by the packs', 'dog', st.watch === 'dog') : ''}</div>
        <p class="cv-dim">If raiders come in the night, the watch decides how it starts: with no watch they are among the animals before you wake; your guard gives a few seconds' warning; you on watch see them coming.</p>
        ${arm ? `<div class="cv-acts">${btn('armourSleep', 'Take your armour off to sleep', 'off', !st.armourSleep)}${btn('armourSleep', 'Sleep in your armour (safer in a raid; you rest less well)', 'on', !!st.armourSleep)}</div>` : ''}
        ${bambooLand && camp.type === 'wild' ? `<p class="cv-dim">In these hills travellers throw green bamboo on the fire: it bursts with cracks like thunder all night, and no beast comes near. Nobody sleeps well.</p><div class="cv-acts">${btn('bamboo', st.bamboo ? 'Burning bamboo ✓' : 'Burn green bamboo through the night', undefined, !!st.bamboo, !!st.bamboo || st.fire === 'none')}</div>` : ''}`;
    } else if (C === 'host') {
      const fee = hostFee(),
        nomad = camp.type === 'nomad';
      h =
        head(
          nomad ? 'The nomad elder' : 'The village headman',
          nomad ? "A guest who brings a gift is under the camp's protection." : 'Travellers are welcome, for a small consideration.'
        ) +
        `<div class="cv-st">${st.host ? (nomad ? 'You are a guest of the ordu tonight: a place in a felt tent, their dogs on watch.' : "You sleep by the headman's hearth; the village dogs keep thieves off.") : nomad ? `Offer a gift of ${fee} ${cur()} (silver, salt or cloth) to sleep in their tents.` : `For ${fee} ${cur()} you may sleep by the headman's hearth.`}</div>
        <div class="cv-acts">${btn('host', st.host ? 'Accepted ✓' : `Accept (${fee} ${cur()})`, undefined, st.host, st.host || s.coins < fee)}${btn('buy', `Buy 5 food (${fmt(localPrice('food') * 5)})`, 'food')}${animalsN() ? btn('buy', `Buy 5 fodder (${fmt(localPrice('fodder') * 5)})`, 'fodder') : ''}${btn('buy', 'Buy 2 firewood (2)', 'wood')}${btn('news', st.talked ? 'News heard ✓' : 'Ask for news of the road', undefined, st.talked, st.talked)}</div>`;
    } else if (C === 'keeper') {
      const fee = seraiFee();
      h =
        head('The khan-keeper', camp.serai.name) +
        `<div class="cv-st">${st.paid ? 'Paid: a place in the arcade, fodder and water for your animals, the gate barred at night.' : `Lodging for ${people()} ${people() > 1 ? 'people' : 'person'} and ${animalsN()} animal${animalsN() === 1 ? '' : 's'}: <b>${fee} ${cur()}</b>, fodder and water included.`}</div>
        <div class="cv-acts">${btn('pay', st.paid ? 'Paid ✓' : `Pay ${fee} ${cur()}`, undefined, st.paid, st.paid || s.coins < fee)}${btn('buy', `Buy 5 food (${fmt(localPrice('food') * 5)})`, 'food')}${animalsN() ? btn('buy', `Buy 5 fodder (${fmt(localPrice('fodder') * 5)})`, 'fodder') : ''}${btn('buy', 'Buy 2 firewood (2)', 'wood')}</div>
        <p class="cv-dim">${camp.serai.blurb}</p>`;
    } else if (C === 'merchants') {
      h =
        head('Merchants at the fire', 'Caravans from both directions share the courtyard.') +
        `<p>${st.talked ? 'You have heard what they know tonight.' : 'Ask what they have seen on the road and in the markets.'}</p><div class="cv-acts">${btn('news', st.talked ? 'News heard ✓' : 'Swap news', undefined, st.talked, st.talked)}</div>${camp.newsHtml || ''}`;
    } else if (C === 'well') {
      h =
        head('The well', 'Cool water under a wooden frame.') +
        `<div class="cv-acts">${btn('water', st.water ? 'Skins filled ✓' : 'Fill the waterskins', undefined, st.water, st.water)}</div>`;
    } else if (C === 'stars') {
      h = head('The stars', 'You find the Pole Star and the turning sky.') + (camp.starsHtml || '');
    } else if (C === 'presleep') {
      const warn = preSleepWarnings();
      h =
        head('Before you sleep', campTitle()) +
        `<div class="cv-st">${coldLine()}</div>${warn.length ? `<ul>${warn.map(w => `<li class="cv-warn">${w}</li>`).join('')}</ul>` : '<p class="cv-good">The camp is in order.</p>'}<div class="cv-acts">${btn('sleep', 'Sleep')}${btn('close', 'Not yet')}</div>`;
    } else if (C === 'night') {
      panel.classList.add('cv-night');
      h = camp.nightHtml;
    } else if (C === 'inn') {
      h = innNightHtml;
      panel.classList.add('cv-night');
    } else if (C === 'village') h = villageHtml(curV);
    panel.innerHTML = h;
  }
  function preSleepWarnings() {
    const st = camp.st,
      s = S(),
      w = [];
    if (camp.type === 'serai' && !st.paid) w.push('You have not paid the khan-keeper: you will sleep by the gate, and your animals go unfed.');
    if (st.animal && !st.unloaded) w.push('Your animals are still loaded. A night under packs galls their backs.');
    if (st.animal && camp.type !== 'serai' && !st.fed && !st.graze) w.push('Your animals have not been fed.');
    if (st.animal && camp.type !== 'serai' && !st.hobble && !st.graze) w.push('Your animals are not hobbled: they may wander.');
    if (s.food < foodNeed() - 0.01) w.push("There is not enough food for tonight's rations.");
    if (camp.cold - warmth() >= 1) w.push(`It will be ${COLD_NAMES[camp.cold].toLowerCase()}, and you are not warm enough.`);
    if (camp.type === 'wild' && !st.tent) w.push('The tent is not pitched: rain or wind would catch you in the open.');
    if (camp.type !== 'serai' && !st.host && st.watch === 'none') w.push('Nobody is keeping watch.');
    return w;
  }

  // ---------------------------------------------------------------- panel actions
  function act(a, arg) {
    const s = S();
    const st = camp ? camp.st : null;
    if (a === 'close') {
      if (cvUI === 'night') return;
      closePanel();
      return;
    }
    if (a === 'innSleep') {
      innSleep();
      return;
    }
    if (a === 'dawn') {
      breakCamp();
      return;
    }
    if (a === 'innDawn') {
      innDawn();
      return;
    }
    if (a === 'vStay' || a === 'vBuy' || a === 'vNews') {
      vAct(a, arg);
      return;
    }
    if (/^v[A-Z]/.test(a) && H.villageAct) {
      if (H.villageAct(a, arg, curV)) {
        J().hud();
        render();
      }
      return;
    }
    if (!camp) return;
    if (a === 'unload') {
      st.unloaded = true;
      for (const f of camp.fol)
        if (f.t === 'a') {
          const body = f.obj.children[0];
          f.packedGeo = f.packedGeo || body.geometry;
          body.geometry = H.lifeKit.animalBodyGeo(f.kind === 'horse' ? 'horse' : f.kind, false, 0);
        }
      camp.packs.scale.setScalar(1.35);
      emit('camp.unload');
    } else if (a === 'hobble') {
      st.hobble = true;
      st.graze = false;
      emit('camp.hobble');
    } else if (a === 'graze') {
      st.graze = true;
      st.hobble = false;
      st.fed = false;
      emit('camp.graze');
    } else if (a === 'feed') {
      const n = fodderNeed();
      if (s.fodder >= n * 0.99) {
        s.fodder = Math.max(0, s.fodder - n);
        st.fed = true;
        emit('camp.feed');
      }
    } else if (a === 'tend') {
      st.tended = true;
      emit('camp.tend');
    } else if (a === 'gather') {
      const n = camp.spot.wood ? 2 : 1;
      CV().wood += n;
      st.wood = true;
      camp.group.add(
        (camp.woodPile = buildWood(
          camp.fire.position.x + (camp.fr ? camp.fr.ux : 1) * 1.6,
          camp.fire.position.z + (camp.fr ? camp.fr.uz : 0) * 1.6,
          n
        ))
      );
      emit('camp.gather', { n });
      H.showToast('Firewood', camp.spot.wood ? 'You gather two bundles of dead wood.' : 'You scrape together a bundle of thorn and dung.', 'Camp');
    } else if (a === 'fire') {
      if (arg === 'none') {
        if (st.fire !== 'none') emit('camp.fireOut');
        st.fire = 'none';
        camp.fire.userData.flame.visible = false;
      } else {
        if (st.fire === 'none') {
          if (CV().wood < 1) return;
          CV().wood--;
          emit('camp.fireLit', { size: arg });
        }
        st.fire = arg;
        camp.fire.userData.flame.visible = true;
      }
    } else if (a === 'cook') {
      st.cooked = true;
      emit('camp.cook');
    } else if (a === 'pitch') {
      st.tent = true;
      camp.tent.userData.tent.visible = true;
      camp.tent.userData.roll.visible = false;
      emit('camp.tentPitched');
    } else if (a === 'plan') {
      closePanel();
      if (H.toggleMap) H.toggleMap();
      return;
    } else if (a === 'rations') {
      st.rations = arg;
      emit('camp.rations:' + arg);
    } else if (a === 'water') {
      const cap = Math.max(0, (J().capacity() - J().load()) / SUPPLY_W.water);
      const add = Math.min(cap, 30);
      s.water += Math.floor(add);
      st.water = true;
      emit('camp.water');
    } else if (a === 'watch') {
      st.watch = arg;
      emit('camp.watch:' + arg);
    } else if (a === 'armourSleep') {
      st.armourSleep = arg === 'on';
      emit('camp.armour:' + arg);
    } else if (a === 'bamboo') {
      st.bamboo = true;
      emit('camp.bamboo');
    } else if (a === 'host') {
      const fee = hostFee();
      if (s.coins >= fee) {
        s.coins -= fee;
        st.host = true;
        emit('camp.hospitality:' + camp.type);
      }
    } else if (a === 'pay') {
      const fee = seraiFee();
      if (s.coins >= fee) {
        s.coins -= fee;
        st.paid = true;
        st.fed = true;
        emit('serai.pay', { fee });
      }
    } else if (a === 'buy') {
      if (arg === 'wood') {
        if (s.coins >= 2) {
          s.coins -= 2;
          CV().wood += 2;
        }
      } else {
        const pr = localPrice(arg) * 5;
        const space = (J().capacity() - J().load()) / SUPPLY_W[arg];
        if (s.coins >= pr && space >= 5) {
          s.coins -= pr;
          s[arg] += 5;
        } else if (space < 5) H.showToast('No room', 'Your animals cannot carry any more.', 'Camp');
      }
    } else if (a === 'news') {
      st.talked = true;
      camp.newsHtml = hearNews(camp.type === 'serai' ? 2 : 1);
      emit('camp.news');
    } else if (a === 'presleep') {
      openPanel('presleep');
      return;
    } else if (a === 'sleep') {
      sleep();
      return;
    }
    J().hud();
    render();
  }
  // news: what a traveller says about prices elsewhere (heard, not seen: knowledge proper comes in Phase 3)
  function hearNews(n) {
    return hearNewsAt(camp.x, camp.z, n);
  }
  function hearNewsAt(x, z, n) {
    const s = S();
    const here = W.nearestCity(x, z).c.id;
    const d = J().distFrom(here);
    const cand = Object.keys(d)
      .filter(id => id !== here && d[id] > 0 && d[id] < 1400)
      .sort(() => rnd() - 0.5)
      .slice(0, n);
    const out = [];
    for (const cid of cand) {
      let best = null;
      for (const g of GOODS) {
        if (g.special || g.quest) continue;
        const p = ECON.sellPrice(s, g.id, cid, s.day);
        const r = p / Math.max(1, g.base);
        if (!best || r > best.r) best = { g, p, r };
      }
      if (!best) continue;
      const p = Math.round(best.p * (0.85 + rnd() * 0.3));
      const t = `A traveller from ${nm(cid)} says ${J().lcName(best.g.name)} sells there for about ${p} ${cur()}.`;
      out.push(t);
      s.rumours = s.rumours || [];
      s.rumours.push(`<span class="mx-dim">${J().dateOf(s.day)}:</span> ${t}`);
    }
    return out.length
      ? `<ul>${out.map(t => `<li>${t}</li>`).join('')}</ul><p class="cv-dim">Kept in your journal. Hearsay: prices may have moved.</p>`
      : '<p>Nobody has anything worth telling tonight.</p>';
  }
  function compass(dx, dz) {
    const a = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
    return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(a / 45) % 8];
  }
  function readStars() {
    const q = W.pathQuery(camp.x, camp.z);
    const out = [];
    if (q.i >= 0) {
      const e = W.edges[W.P.E[q.i]];
      const f = (q.i - e.start) / Math.max(1, e.n - 1);
      for (const [id, frac] of [
        [e.a, f],
        [e.b, 1 - f],
      ]) {
        const c = W.cityById[id];
        const days = H.edgeDays(e, id) * frac;
        out.push(
          `<b>${nm(id)}</b> lies to the ${compass(c.x - camp.x, c.z - camp.z)}, about ${days < 0.6 ? 'half a day' : days < 1.3 ? 'a day' : Math.round(days) + ' days'} along this road.`
        );
      }
    }
    const P = nearPass(camp.x, camp.z, 900);
    if (P) out.push(`A pass (${P.name || 'a high saddle'}) is ${compass(P.x - camp.x, P.z - camp.z)} of you.`);
    CV().hints.stars = 1;
    emit('camp.stars');
    return `<ul>${out.map(t => `<li>${t}</li>`).join('')}</ul><p class="cv-dim">On roads you know you cannot get lost. Off the road, star sightings will matter more (Phase 3: navigation).</p>`;
  }

  // ---------------------------------------------------------------- keys
  {
    const o = H.keydown;
    H.keydown = e => {
      if (!isJ()) return o ? o(e) : false;
      if (cvUI) {
        if (e.code === 'Escape' || e.code === 'KeyE') {
          if (cvUI !== 'night' && cvUI !== 'inn') closePanel();
        }
        return true;
      }
      if (fading) return true;
      if (camp) {
        if (e.code === 'KeyE' && nearItem) {
          if (nearItem.id === 'stars') camp.starsHtml = readStars();
          openPanel(nearItem.id);
          return true;
        }
        if (e.code === 'KeyR') {
          routineCamp();
          return true;
        }
        if (e.code === 'KeyG') return true;
        if (e.code === 'KeyJ' || e.code === 'KeyC' || e.code === 'KeyP') return o ? o(e) : false;
        return o ? o(e) : false;
      }
      if (J().voy || J().ui) return o ? o(e) : false;
      if (e.code === 'KeyE' && roadNear) {
        startCamp({ serai: roadNear });
        return true;
      }
      if (e.code === 'KeyE' && villNear) {
        curV = villNear;
        openPanel('village');
        return true;
      }
      if (e.code === 'KeyG' && !H.getCity()) {
        startCamp({ forced: false });
        return true;
      }
      return o ? o(e) : false;
    };
  }

  // ---------------------------------------------------------------- routine camp
  function routineCamp() {
    const st = camp.st,
      s = S();
    const log = [];
    if (camp.type === 'serai') {
      if (!st.paid && s.coins >= seraiFee()) {
        act('pay');
        log.push(`paid ${seraiFee()} ${cur()} for lodging`);
      }
    }
    if (camp.type !== 'serai' && !st.host && camp.type !== 'wild' && s.coins >= hostFee() + 10) {
      act('host');
      log.push('accepted hospitality');
    }
    if (st.animal && !st.unloaded) {
      act('unload');
      log.push('unloaded');
    }
    if (st.animal && camp.type !== 'serai' && !st.fed && !st.graze) {
      if (s.fodder >= fodderNeed()) {
        act('hobble');
        act('feed');
        log.push('hobbled and fed the animals');
      } else if (camp.spot.grass) {
        act('graze');
        log.push('turned the animals loose to graze');
      } else {
        act('hobble');
        log.push('hobbled the animals (no fodder!)');
      }
    }
    if (camp.type !== 'serai') {
      if (!st.wood && camp.spot.scrub) {
        act('gather');
        log.push('gathered wood');
      }
      if (st.fire === 'none' && CV().wood >= 1) {
        act('fire', 'full');
        log.push('lit a fire');
      }
      if (!st.tent && !st.host) {
        act('pitch');
        log.push('pitched the tent');
      }
    }
    if (!st.cooked && st.fire !== 'none' && s.food >= 1) {
      act('cook');
      log.push('cooked supper');
    }
    if ((camp.spot.water || camp.type === 'serai') && !st.water) act('water');
    if (s.food < foodNeed()) st.rations = s.food >= foodNeed() / 2 ? 'half' : 'none';
    emit('camp.routine');
    sleep(log);
  }

  // ---------------------------------------------------------------- the night
  function pickW(list) {
    let tot = 0;
    for (const [, w] of list) tot += Math.max(0, w);
    let r = rnd() * tot;
    for (const [k, w] of list) {
      r -= Math.max(0, w);
      if (r <= 0) return k;
    }
    return list[0][0];
  }
  // Caravan 0.5: raiders, wolves or a tiger may come in the night (a real fight, in the camp)
  const fighters = () => {
    const h = S().hires;
    return (h.guard || 0) + (h.bowman || 0) + (h.archer || 0) + (h.crossbow || 0);
  };
  function raidRoll() {
    if (!camp || camp.raidDone || !H.campFight) return null;
    if (camp.forceRaid) {
      const k = camp.forceRaid;
      camp.forceRaid = null;
      return k;
    }
    if (camp.type !== 'wild' || camp.st.host) return null;
    const s = S(),
      st = camp.st,
      sp = camp.spot;
    const X = J().eventContext();
    const t = sp.t || J().terrainAt(camp.x, camp.z);
    const nearV = roadVillages.some(v => Math.hypot(v.x - camp.x, v.z - camp.z) < 300) ? 0.4 : 1;
    const bamboo = st.bamboo ? 0.2 : 1;
    const fireK = st.fire === 'full' ? 1.6 : st.fire === 'small' ? 1.15 : 1;
    const men = 0.08 * X.danger * fireK * (sp.hidden ? 0.5 : 1) * nearV * (H.adm && H.adm.noEvents ? 0 : 1);
    const winter = seasonNow() === 'winter';
    const animals = s.packCount() > 0;
    const wolves =
      (0.03 + 0.06 * (sp.dens || 0) + (altBand(sp.h || 0) >= 1 ? 0.03 : 0) + (t.steppe ? 0.03 : 0) + (winter ? 0.04 : 0)) *
      (st.fire === 'full' ? 0.35 : st.fire === 'small' ? 0.7 : 1) *
      bamboo *
      (animals ? 1 : 0.4);
    const tiger = H.tigerLand && H.tigerLand(X) ? 0.05 * bamboo * (st.fire === 'full' ? 0.4 : 1) : 0;
    let r = rnd();
    if (r < men) return 'men';
    r -= men;
    if (r < wolves) return 'wolves';
    r -= wolves;
    if (r < tiger) return 'tiger';
    return null;
  }
  async function raid(kind, routineLog) {
    camp.raidDone = true;
    if (cvUI) closePanel();
    const st = camp.st;
    await fade(true, 600);
    const watch = st.host ? 'host' : st.watch;
    const fire =
      st.fire !== 'none' && camp.fire && camp.fire.userData.flame.visible
        ? { x: camp.fire.position.x, z: camp.fire.position.z, r: st.fire === 'full' ? 9 : 5 }
        : null;
    emit('camp.raid:' + (watch === 'none' ? 'surprised' : 'warned'), { kind, watch });
    await fade(false, 450);
    H.campFight(kind, {
      watch,
      armourOn: !!st.armourSleep,
      fire,
      x: camp.x,
      z: camp.z,
      resume: lines => {
        camp.raidLines = lines || [];
        sleep(routineLog);
      },
    });
  }
  async function sleep(routineLog) {
    if (cvUI) closePanel();
    if (camp && !camp.raidDone) {
      const k = raidRoll();
      if (k) {
        raid(k, routineLog);
        return;
      }
    }
    const s = S(),
      st = camp.st,
      c = CV(),
      sp = camp.spot;
    const lines = [];
    let late = 0;
    const was = { lame: c.lame, chill: c.chill };
    if (camp.raidLines && camp.raidLines.length) {
      lines.push(...camp.raidLines);
      camp.raidLines = null;
    }
    emit('camp.sleep', { type: camp.type });
    await fade(true, 700);
    // supper and fodder
    const need = foodNeed();
    const ate = { food: true, fodder: true };
    if (st.rations === 'none') {
      ate.food = s.food <= 0.01 ? false : true;
      lines.push('<span class="cv-warn">You go to sleep hungry.</span>');
    } else if (s.food >= need - 0.01) {
      s.food = Math.max(0, s.food - need);
      lines.push(`Supper: ${st.rations === 'half' ? 'half rations' : 'full rations'}${st.cooked ? ', hot from the fire' : ', cold'}.`);
    } else {
      s.food = 0;
      ate.food = false;
      lines.push('<span class="cv-bad">There is not enough food: your people go hungry.</span>');
    }
    if (camp.type === 'village' && st.host) lines.push("The headman's wife adds bread and curds to the meal.");
    if (st.animal) {
      if (camp.type === 'serai') {
        ate.fodder = !!st.paid;
        if (!st.paid) lines.push('<span class="cv-warn">Unpaid, your animals got no fodder.</span>');
      } else if (st.graze) {
        ate.fodder = true;
      } else if (st.fed) ate.fodder = true;
      else if (camp.type === 'nomad' && st.host) {
        ate.fodder = true;
        lines.push('The nomads turn your animals out with their herd.');
      } else {
        ate.fodder = false;
        lines.push('<span class="cv-warn">Your animals go unfed.</span>');
      }
    }
    c.ate = ate;
    // cold
    const deficit = camp.cold - warmth();
    let chill = 0;
    if (deficit >= 3) {
      chill = 2;
      lines.push(
        `<span class="cv-bad">A ${COLD_NAMES[camp.cold].toLowerCase()} night. Nobody sleeps; fingers and toes go numb.</span> You are badly chilled (pace −30% tomorrow).`
      );
    } else if (deficit >= 1) {
      chill = 1;
      lines.push(
        `<span class="cv-warn">A ${COLD_NAMES[camp.cold].toLowerCase()} night, and not warm enough.</span> You are chilled (pace −15% tomorrow).`
      );
    } else if (camp.cold >= 2) lines.push(`A ${COLD_NAMES[camp.cold].toLowerCase()} night, but you keep warm.`);
    if (chill && st.rations === 'half') chill = Math.min(2, chill + (rnd() < 0.5 ? 1 : 0));
    // the night's event
    const safe = camp.type === 'serai';
    const fireSeen = st.fire === 'full' ? 0.4 : st.fire === 'small' ? 0.1 : 0;
    const nearCity = W.cities.some(cc => Math.hypot(cc.x - camp.x, cc.z - camp.z) < cc.R + 300);
    const hostMul = st.host ? 0.25 : 1;
    const se = seasonNow();
    const t = sp.t || J().terrainAt(camp.x, camp.z);
    const mon = (() => {
      const m = J().monthOf(s.day);
      return m >= 5 && m <= 8 && t.lat < 27.5 && t.lon > 66;
    })();
    const ev = safe
      ? pickW([
          ['quiet', 3],
          ['tale', 1.5],
          ['snorer', 1],
        ])
      : pickW([
          ['quiet', 2.6],
          [
            'wolves',
            (camp.type === 'wild' ? 0.4 + 0.9 * (sp.dens || 0) + (altBand(sp.h || 0) >= 1 ? 0.4 : 0) + (t.steppe ? 0.4 : 0) : 0.1) *
              (camp.raidDone ? 0 : 1) *
              (st.bamboo ? 0.2 : 1),
          ],
          ['thief', (0.35 + (nearCity ? 0.4 : 0) + fireSeen - (sp.hidden ? 0.25 : 0)) * hostMul * (camp.type === 'wild' || camp.raidDone ? 0 : 1)], // Caravan 0.5: in wild camps thieves come as real raids
          [
            'storm',
            (t.desert ? 0 : 0.35 + (se === 'winter' || se === 'spring' ? 0.3 : 0) + (mon ? 0.9 : 0)) * (sp.sheltered ? 0.5 : 1) * (st.host ? 0.3 : 1),
          ],
          ['sandstorm', t.desert ? 0.6 : 0],
          ['stray', st.graze ? (camp.type === 'village' ? 0.7 : 1.3) : 0],
          ['stranger', st.fire !== 'none' || st.host ? 0.7 : 0.15],
        ]);
    const watch = st.watch !== 'none' || st.host;
    const watchWho = st.host
      ? camp.type === 'nomad'
        ? "the nomads' dogs"
        : 'the village dogs'
      : st.watch === 'self'
        ? 'you'
        : st.watch === 'guard'
          ? 'your guard'
          : 'your dog';
    if (ev === 'quiet')
      lines.push(
        pickA([
          'A quiet night. Stars wheel over the camp.',
          'The night passes quietly, but for the animals shifting at the line.',
          'Nothing stirs but the wind.',
        ])
      );
    else if (ev === 'tale') {
      lines.push('A merchant back from the east tells stories at the fire late into the night.');
      const n = hearNews(1);
      lines.push(n.replace(/<p class="cv-dim">.*<\/p>/, ''));
    } else if (ev === 'snorer') lines.push('A camel-driver in the next arch snores like a bellows. Still, the gate is barred and you are safe.');
    else if (ev === 'wolves') {
      if (st.fire === 'full') lines.push('Wolves howl in the hills, but none come near the firelight.');
      else if (st.fire === 'small' && rnd() < 0.5) lines.push('Eyes shine at the edge of the embers; the wolves think better of it.');
      else if (watch && st.hobble)
        lines.push(`Wolves creep in towards the animals; ${watchWho} raise${watchWho === 'you' ? '' : 's'} the alarm and they slink off.`);
      else if (st.animal) {
        c.lame = 1;
        lines.push(
          `<span class="cv-bad">Wolves get in among the animals in the dark.</span> Your ${J().lcName(PACK[st.animal].name)} is bitten and goes lame (pace −15% until it heals).`
        );
        if (st.graze) late += STRAY_LATE;
      } else lines.push('Wolves circle the camp all night; nobody sleeps much.');
    } else if (ev === 'thief') {
      if (watch)
        lines.push(
          `A thief crawls towards the packs in the small hours; ${watchWho} ${watchWho === 'you' ? 'shout' : 'gives a shout'} and he runs off empty-handed.`
        );
      else {
        const cargo = Object.keys(s.cargo).filter(g => !GOOD[g].quest && s.cargo[g] > 0);
        if (cargo.length && rnd() < 0.5) {
          const g = pickA(cargo);
          s.cargo[g]--;
          if (!s.cargo[g]) delete s.cargo[g];
          lines.push(`<span class="cv-bad">A thief comes in the night.</span> In the morning a load of ${J().lcName(GOOD[g].name)} is gone.`);
        } else {
          const n = Math.min(s.coins, Math.max(3, Math.round(s.coins * 0.08)));
          s.coins -= n;
          lines.push(`<span class="cv-bad">A thief cuts your purse-string while you sleep:</span> ${n} ${cur()} gone.`);
        }
      }
    } else if (ev === 'storm') {
      if (st.host) lines.push('Rain drums on the roof all night; you are dry inside.');
      else if (st.tent) lines.push('A storm blows through; the tent holds and you stay dry.');
      else {
        const lost = Math.round(s.food * 0.15);
        s.food -= lost;
        chill = Math.max(chill, 1);
        if (st.fire !== 'none') {
          st.fire = 'none';
        }
        lines.push(
          `<span class="cv-bad">A storm catches you in the open.</span> The fire drowns, ${lost} food is soaked and spoiled, and you are chilled.`
        );
      }
    } else if (ev === 'sandstorm') {
      if (st.tent && sp.sheltered) lines.push('Wind and sand hiss all night against the tent, but your hollow keeps the worst off.');
      else if (st.tent) {
        const lost = Math.round(s.water * 0.15);
        s.water -= lost;
        lines.push(`A sandstorm in the night. The tent holds, but a waterskin left out is torn (${lost} water lost).`);
      } else {
        const lost = Math.round(s.water * 0.3);
        s.water -= lost;
        late += 10;
        lines.push(`<span class="cv-bad">A sandstorm buries the camp.</span> You lose ${lost} water and spend the dawn digging out your packs.`);
      }
    } else if (ev === 'stray') {
      if (st.watch === 'self' || st.watch === 'dog')
        lines.push('In the night your loose animals start to wander; you bring them back before they go far.');
      else {
        late += STRAY_LATE;
        lines.push(
          `<span class="cv-warn">Your loose animals stray in the night.</span> You spend the first hour of daylight finding them (−${STRAY_LATE} s of daylight).`
        );
      }
    } else if (ev === 'stranger') {
      lines.push(
        camp.type === 'nomad'
          ? 'A herdsman sits by your fire and talks of the road ahead.'
          : 'A lone traveller asks to share your fire, and talks of the road behind him.'
      );
      const n = hearNews(1);
      lines.push(n.replace(/<p class="cv-dim">.*<\/p>/, ''));
    }
    emit('camp.event:' + ev, { type: camp.type });
    // the animals' backs, lameness
    if (st.animal && !st.unloaded && !c.lame && rnd() < 0.4) {
      c.lame = 1;
      lines.push(
        `<span class="cv-warn">The packs left on overnight have galled your ${J().lcName(PACK[st.animal].name)}'s back.</span> It is lame (pace −15%).`
      );
    } else if (was.lame && c.lame) {
      if (st.tended ? rnd() < (safe ? 1 : 0.75) : rnd() < (safe ? 0.5 : 0.25)) {
        c.lame = 0;
        lines.push('The lame animal is sound again.');
      } else lines.push('The animal is still lame.');
    }
    if (st.tended) late += TEND_LATE;
    if (st.watch === 'self') {
      late += WATCH_LATE;
    }
    c.chill = chill;
    if (!chill && was.chill) lines.push('A warm night: the chill has gone.');
    if (H.onRest) {
      const l = H.onRest(camp.type);
      if (l) lines.push(l);
    } // Caravan 0.4: wounds heal with rest
    // the day turns
    const before = s.day;
    const to = Math.floor(s.day) + 1;
    J().passDaysOpt(Math.max(0.001, to - s.day), { noFood: true });
    c.t = late;
    c.dayStart = Math.floor(s.day);
    c.nights++;
    c.campPos = null;
    c.fat = chill >= 2 ? 0.8 : chill ? 0.9 : 1; // Caravan 0.3b: a night's rest restores strength
    if (st.armourSleep && s.arms.armour) c.fat = Math.min(c.fat, 0.75);
    if (st.bamboo) c.fat = Math.min(c.fat, 0.85);
    if (H.fatCap) c.fat = Math.min(c.fat, H.fatCap()); // Caravan 0.5
    const tomorrow = [];
    if (late) tomorrow.push(`you rise late (−${late} s of daylight)`);
    if (c.lame) tomorrow.push('a lame animal (−15%)');
    if (c.chill) tomorrow.push(c.chill >= 2 ? 'badly chilled (−30%)' : 'chilled (−15%)');
    camp.nightHtml = `<h3>The night · ${campTitle()}</h3>${routineLog && routineLog.length ? `<p class="cv-dim">Routine camp: ${routineLog.join(', ')}.</p>` : ''}<ul>${lines.map(l => `<li>${l}</li>`).join('')}</ul>
      <div class="cv-st">Dawn of day ${Math.floor(s.day) + 1}, ${J().dateOf(s.day)}. ${tomorrow.length ? 'Tomorrow: ' + tomorrow.join(', ') + '.' : 'You wake rested.'} <span class="cv-dim">The journey is saved.</span></div>
      <div class="cv-acts">${btn('dawn', 'Break camp')}</div>`;
    // save at camp: the dawn position is the camp
    c.pos = { x: H.player.x, z: H.player.z, yaw: H.player.yaw };
    J().save();
    openPanel('night');
  }
  const pickA = a => a[Math.floor(rnd() * a.length)];
  async function breakCamp() {
    closePanel();
    for (const f of camp.fol) {
      if (f.packedGeo) f.obj.children[0].geometry = f.packedGeo;
      f.campX = undefined;
      f.campZ = undefined;
    }
    H.scene.remove(camp.group);
    const serai = camp.type === 'serai' ? camp.serai : null;
    camp = null;
    nearItem = null;
    promptEl.classList.remove('show');
    if (serai) {
      const [gx, gz] = seraiLocal(serai, 0, serai.size / 2 + 4);
      H.player.x = gx;
      H.player.z = gz;
      H.player.yaw = serai.ry + Math.PI;
      H.player.y = W.walkHeight(gx, gz) + 1.7;
    }
    J().resetTrailBehind();
    emit('day.dawn:camp', { day: Math.floor(S().day) });
    emit('camp.break');
    await fade(false, 900);
    H.showToast(`Day ${Math.floor(S().day) + 1}`, `Dawn. ${J().dateOf(S().day)}. You load the animals and take the road.`, 'The day');
    J().hud();
  }

  // ---------------------------------------------------------------- the inn (cities)
  let innNightHtml = '';
  H.innHtml = c => {
    if (!isJ()) return '';
    const s = S();
    const fee = innFee();
    return `<div class="mx-note" style="margin:8px 0;padding:8px 10px;background:rgba(166,124,67,.12);border-left:3px solid #a67c43">A room for the night: <b>${fee} ${cur()}</b> (supper, and fodder for your animals). You leave at dawn with a full day ahead. <button data-act="cvInn" ${s.coins < fee ? 'disabled' : ''}>Take a room</button></div>`;
  };
  function innFee() {
    return Math.ceil(S().people() * 3 + S().packCount() * 1);
  }
  H.extraAct = a => {
    if (a !== 'cvInn') return false;
    const fee = innFee();
    if (S().coins < fee) return true;
    S().coins -= fee;
    J().closeUI();
    innSleep();
    return true;
  };
  async function innSleep() {
    const s = S(),
      c = CV();
    emit('inn.sleep', { city: H.getCity() && H.getCity().id });
    await fade(true, 700);
    c.ate = { food: true, fodder: true };
    const was = c.chill;
    c.chill = 0;
    if (c.lame && rnd() < 0.8) c.lame = 0;
    J().passDaysOpt(Math.max(0.001, Math.floor(s.day) + 1 - s.day), { noFood: true });
    c.t = 0;
    c.dayStart = Math.floor(s.day);
    c.fat = H.fatCap ? H.fatCap() : 1;
    c.pos = null;
    J().save();
    const healed = H.onRest ? H.onRest('inn') : '';
    innNightHtml = `<h3>A night at the inn</h3><ul><li>A hot supper, a straw mattress and a door that locks.</li>${was ? '<li>The chill has gone.</li>' : ''}${healed ? `<li>${healed}</li>` : ''}<li>Your animals are fed in the stable yard.</li></ul><div class="cv-st">Dawn of day ${Math.floor(s.day) + 1}, ${J().dateOf(s.day)}. You have a full day of light ahead. <span class="cv-dim">The journey is saved.</span></div><div class="cv-acts">${btn('innDawn', 'Go out into the morning')}</div>`;
    sleepT = 0.75;
    openPanel('inn');
  }
  async function innDawn() {
    closePanel();
    sleepT = null;
    if (!H.getCity()) J().resetTrailBehind();
    await fade(false, 900);
    J().hud();
  }

  // ---------------------------------------------------------------- start, save, frame
  {
    const o = H.onJourneyStart;
    H.onJourneyStart = (s, loaded) => {
      if (o) o(s, loaded);
      W = H.W;
      buildDom();
      const c = ensureCv(s);
      camp = null;
      if (loaded && c.pos && !H.getCity()) {
        const p = H.player;
        p.x = c.pos.x;
        p.z = c.pos.z;
        p.yaw = c.pos.yaw || 0;
        if (H.buildNear) H.buildNear(600);
        if (H.updateChunks) H.updateChunks();
        p.y = W.walkHeight(p.x, p.z) + 1.7;
      }
      if (!loaded) c.t = 4;
      setTimeout(() => {
        if (isJ() && !loaded)
          hint(
            'start',
            'Caravan 0.4: trouble on the road',
            'You set out from Acre on foot with a pack mule, a dagger and a sling. The sun is your clock: about 90 seconds of walking from dawn to dusk. Caravanserais and villages stand along the road. Watch the road ahead: you will meet traders, toll posts, people in need, and men who want what you carry. Damascus is about a day east; Aleppo two more days north.'
          );
      }, 9000);
    };
  }
  {
    const o = H.onCity;
    H.onCity = c => {
      if (isJ()) {
        CV().pos = null;
      }
      if (o) o(c);
    };
  }
  {
    const o = H.frame;
    H.frame = (dt, now) => {
      if (o) o(dt, now);
      if (!isJ()) {
        if (clockEl) clockEl.style.display = 'none';
        return;
      }
      if (!clockEl) buildDom();
      clockEl.style.display = '';
      if (J().voy) {
        updateClock(dt);
        return;
      }
      updatePace(dt);
      if (camp) campTick(dt);
      else if (sleepT === null && !fading) {
        clockTick(dt);
        roadTick(dt);
      }
      updateClock(dt);
    };
  }
  // a save made on the road remembers where you stood (cities use the last city, as before)
  {
    const wrapSave = () => {
      const o = H.save;
      if (!o || o.cvWrapped) return;
      const f = () => {
        if (isJ() && !H.getCity()) {
          const c = CV();
          c.pos = { x: camp ? camp.x : H.player.x, z: camp ? camp.z : H.player.z, yaw: H.player.yaw };
        }
        o();
      };
      f.cvWrapped = true;
      H.save = f;
    };
    const o = H.onJourneyStart;
    H.onJourneyStart = (s, l) => {
      o(s, l);
      wrapSave();
    };
  }

  // Caravan 0.4: knocked down on the road, you come to at the next dawn (no supper, half your strength)
  H.wakeAtDawn = () => {
    const s = S(),
      c = CV();
    syncDay();
    const to = Math.floor(s.day) + 1;
    J().passDaysOpt(Math.max(0.001, to - s.day), { noFood: true });
    c.t = 0;
    c.dayStart = Math.floor(s.day);
    c.fat = 0.5;
    c.ate = { food: false, fodder: false };
    c.pos = { x: H.player.x, z: H.player.z, yaw: H.player.yaw };
    emit('day.dawn:robbed', { day: Math.floor(s.day) });
    J().hud();
  };
  H.inCamp = () => !!camp;
  H.safePlaces = () => [...serais, ...roadVillages];
  H.cvNight = () => isJ() && isNight();
  H.cvGolden = () => isJ() && CV().t > DAY - GOLD && CV().t <= DAY;

  // ---------------------------------------------------------------- test hooks
  window.__cv = {
    get camp() {
      return camp;
    },
    raidNow: k => {
      if (!camp || (H.fightOn && H.fightOn())) return false;
      camp.raidDone = false;
      camp.forceRaid = k || 'men';
      sleep();
      return true;
    },
    get serais() {
      return serais;
    },
    get villages() {
      return roadVillages;
    },
    setFat: f => {
      CV().fat = f;
    },
    talkVillage: v => {
      curV = v;
      openPanel('village');
    },
    act2: (a, g) => act(a, g),
    startCamp: o => startCamp(o || {}),
    routine: () => routineCamp(),
    act: (a, g) => act(a, g),
    breakCamp: () => breakCamp(),
    sleep: () => sleep(),
    setT: t => {
      CV().t = t;
    },
    spotAt: (x, z) => spotAt(x, z),
    coldAt: (x, z) => coldAt(x, z),
    edgeDays: (a, b) => {
      const e = W.edges.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a));
      return H.edgeDays(e, b);
    },
    get ui() {
      return cvUI;
    },
    get pace() {
      return paceNow;
    },
    items: () => camp && camp.items,
    openItem: id => {
      if (id === 'stars') camp.starsHtml = readStars();
      openPanel(id);
    },
    closePanel: () => closePanel(),
  };
})();
