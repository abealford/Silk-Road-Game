// The Crusader coast kit, batch 1: every model with its kind (budget), group, title and reference numbers.
import * as W from './walls.mjs';
import * as H from './houses.mjs';
import * as G from './gothic.mjs';
import * as K from './landmarks.mjs';
import * as P from './plants.mjs';

const lime = 'frankish_limestone',
  bas = 'frankish_basalt';
const wall = (name, title, fn, refs, notes) => [
  { name: 'cc_' + name, kind: 'buildings', group: 'Frankish wall kit', title, refs, build: B => fn(B, lime), notes },
  {
    name: 'cc_' + name + '_basalt',
    kind: 'buildings',
    group: 'Frankish wall kit (basalt)',
    title: title + ', basalt',
    refs: refs + ', 22',
    build: B => fn(B, bas),
    notes: 'Basalt variant (Marqab, ref 22) with limestone trims.',
  },
];
export const BUILDINGS = [
  ...wall('wall_straight', 'Straight wall, wall walk and merlons (8 m)', W.wallStraight, '18, 25, 27'),
  ...wall('tower_square', 'Square tower', W.towerSquare, '19, 20, 26'),
  ...wall('tower_round', 'Round tower', W.towerRound, '21, 24, 25'),
  ...wall('wall_corner', 'Corner', W.wallCorner, '19, 25, 30'),
  ...wall('gate', 'Gate tower, pointed arch and portcullis', W.gateTower, '10, 19, 31'),
  ...wall('wall_ruin', 'Ruined wall end', W.wallRuin, '28, 29, 23'),
  {
    name: 'cc_house_small',
    kind: 'buildings',
    group: 'Coastal house kit',
    title: 'Small house, two storeys, side stair',
    refs: '49, 50, 51, 54',
    build: H.houseSmall,
    wob: 0.025,
  },
  {
    name: 'cc_house_medium',
    kind: 'buildings',
    group: 'Coastal house kit',
    title: 'Medium house, three storeys, shop and rooftop room',
    refs: '49, 51, 54, 55',
    build: H.houseMedium,
    wob: 0.025,
  },
  {
    name: 'cc_house_large',
    kind: 'buildings',
    group: 'Coastal house kit',
    title: 'Large house, rooftop loggia and dome',
    refs: '50, 53, 54',
    build: H.houseLarge,
    wob: 0.025,
  },
  {
    name: 'cc_khan_bay',
    kind: 'buildings',
    group: 'Coastal house kit',
    title: 'Khan courtyard bay (repeats along the court)',
    refs: '52, 53, 56',
    build: H.khanBay,
  },
  {
    name: 'cc_church_front',
    kind: 'landmarks',
    group: 'Frankish Gothic',
    title: 'Cathedral west front (Tortosa style)',
    refs: '32, 33, 34, 38',
    build: G.westFront,
    wob: 0.02,
    notes: 'About 1.6x: 24 m wide, 26 m to the parapet, corner towers 31 m.',
  },
  {
    name: 'cc_nave_bay',
    kind: 'buildings',
    group: 'Frankish Gothic',
    title: 'Nave bay, rib vault and terrace roof (repeats along the nave)',
    refs: '32, 33, 41',
    build: G.naveBay,
  },
  {
    name: 'cc_hall_bay',
    kind: 'buildings',
    group: 'Frankish Gothic',
    title: 'Hospitaller hall bay, round piers and rib vault',
    refs: '35, 36, 37, 39',
    build: G.hallBay,
  },
  {
    name: 'cc_sidon_sea_castle',
    kind: 'landmarks',
    group: 'Landmarks',
    title: 'Sidon sea castle on its arched causeway',
    refs: '4, 7, 12, 13, 14',
    build: K.sidonCastle,
    wob: 0.03,
    water: 1.6,
    person: [70, 6.6, 0],
    frame: [0, 6, 0, 42],
    notes:
      'Templar in 1272. About 1.6x: the keep 20 x 17 x 22 m, nine arches, 140 m end to end. Roman columns laid through the keep walls, as at the real castle. The water line is 1.6 m above the base.',
  },
  {
    name: 'cc_baybars_bridge',
    kind: 'landmarks',
    group: 'Landmarks',
    title: "Baybars' bridge at Lod, with the lions",
    refs: '42, 43, 44, 45, 46',
    build: K.baybarsBridge,
    wob: 0.02,
    notes:
      'Built 1273 (a year after our date, kept for its style). About 1.2x: three pointed arches, 39 m, short approach ramps. Inscription panel flanked by two lions over rats, on both faces.',
  },
  {
    name: 'cc_terrace_wall',
    kind: 'buildings',
    group: 'Extras',
    title: 'Terrace wall with flying steps (8 m)',
    refs: '62, 63, 64',
    build: K.terraceWall,
  },
  {
    name: 'cc_harbour_mole',
    kind: 'landmarks',
    group: 'Extras',
    title: 'Harbour mole with a tower stump',
    refs: '15, 17, 18',
    build: K.harbourMole,
    water: 1.4,
    person: [-12, 2.8, 0],
    notes:
      'The water line is 1.4 m above the base. The tower is a ruin by the 1270s in our reading of ref 15 (the Tower of Flies is shown as a stump).',
  },
];

// batch 2: plants and ground (every model has plant: true; season says when it looks like this)
const T = (name, group, title, refs, build, notes, o = {}) => ({
  name: 'cc_' + name,
  kind: o.kind || 'trees',
  group,
  title,
  refs,
  build,
  notes,
  plant: true,
  ...o,
});
const G1 = 'Trees: groves and orchards',
  G2 = 'Trees: hill forest',
  G3 = 'Trees: high forest',
  G4 = "Trees: water's edge, villages and roadsides",
  G5 = "Shrubs and the water's edge",
  G6 = 'Ground cover and seasons',
  G7 = 'Crops';
export const PLANTS = [
  T(
    'olive_old',
    G1,
    'Olive, old (gnarled, twisted trunk)',
    '76, 77, 78, 79',
    P.oliveOld,
    'About 6 m. Evergreen; grey-green crown in clumps, silver undersides; olives in autumn.'
  ),
  T('olive_young', G1, 'Olive, young', '76, 77', P.oliveYoung, 'About 4 m: a grove tree in its prime.'),
  T(
    'carob',
    G1,
    'Carob (the evergreen dome)',
    '80, 81',
    P.carob,
    'About 8 m. Dark glossy dome on a short trunk; pods in late summer. Shared shape for bay laurel (tint).'
  ),
  T('fig', G1, 'Fig', '82', P.fig, 'About 4.5 m. Several pale grey stems, big lobed leaves (bare in winter).'),
  T('pomegranate', G1, 'Pomegranate', '83, 84', P.pomegranate, 'About 3.5 m. Shrubby, red flowers in spring, fruit in autumn.'),
  T('bitter_orange', G1, 'Bitter orange', '85', P.bitterOrange, 'About 5 m. Dense glossy crown with fruit (gardens; sweet orange came later).'),
  T('aleppo_pine', G2, 'Aleppo pine', '86, 87', P.aleppoPine, 'About 15 m. Leaning silver-grey trunk, airy grey-green crown high up.'),
  T(
    'palestine_oak',
    G2,
    'Palestine (kermes) oak',
    '88, 89',
    P.palestineOak,
    'About 6 m. Several coppiced stems, dense dark prickly leaves: the maquis tree.'
  ),
  T('tabor_oak', G2, 'Tabor oak', '90, 91', P.taborOak, 'About 12 m, 16 m across. Open park woodland on the plain; deciduous, big acorn cups.'),
  T(
    'lebanon_cedar',
    G3,
    'Lebanon cedar, old grove tree',
    '92, 93, 94',
    P.lebanonCedar,
    'A bit heroic: 26 m. Flat tiers of blue-green plates on massive limbs.'
  ),
  T('cilician_fir', G3, 'Cilician fir', '95, 96', P.cilicianFir, 'About 22 m. Dark narrow cone with the cedars above 1,300 m.'),
  T(
    'oriental_plane',
    G4,
    'Oriental plane, old village tree',
    '97, 98',
    P.orientalPlane,
    'A bit heroic: 24 m, 26 m across. Mottled trunk, maple-like leaves; springs and village squares.'
  ),
  T('tamarisk', G4, 'Tamarisk', '100', P.tamarisk, 'About 5 m. Feathery grey-green, pink plumes in spring; dunes and river mouths.'),
  T(
    'sycamore_fig',
    G4,
    'Sycamore fig',
    '103, 104',
    P.sycamoreFig,
    'About 11 m, 16 m across. Thick pale buttressed trunk, wide crown; plain and villages.'
  ),
  T('cypress', G4, 'Cypress, tall', '105, 106', P.cypressTall, 'About 17 m. Dark spire: churchyards, gardens, cemeteries.'),
  T('cypress_young', G4, 'Cypress, young', '105, 106', P.cypressYoung, 'About 8 m.'),
  T(
    'date_palm',
    G4,
    'Date palm, tall',
    '107',
    P.datePalm,
    'About 14 m. Fewer than in Egypt; mostly gardens and the southern coast. Dates in late summer, a skirt of dry fronds.'
  ),
  T('date_palm_young', G4, 'Date palm, young', '107', P.datePalmYoung, 'About 7 m.'),
  T(
    'christs_thorn',
    G4,
    "Christ's thorn jujube",
    '108, 109',
    P.christsThorn,
    'About 7 m. Wide drooping dome of zigzag thorny twigs; village wells and hot valleys.'
  ),
  T('oleander', G5, 'Oleander', '99', P.oleander, 'About 3 m. Pink flowers in summer; wadis and streams.'),
  T('giant_reed', G5, 'Giant reed (Arundo)', '101, 102', P.giantReed, 'About 4.5 m. Cane walls along ditches; used for fences and roofs.'),
  T('mastic', G5, 'Mastic', '110', P.mastic, 'About 1.8 m tall, 3 m across. Dark maquis mound, red berries.'),
  T('spanish_broom', G5, 'Spanish broom', '113', P.broom, 'About 2.5 m. Green rods, yellow in spring.'),
  T('rockrose', G5, 'Rockrose', '112', P.rockrose, 'About 0.8 m. Grey-green, pink and white flowers in spring.', { kind: 'props' }),
  T('thorny_burnet', G5, 'Thorny burnet', '114, 115', P.thornyBurnet, 'About 0.5 m. Grey spiny cushion, the commonest shrub of the hills.', {
    kind: 'props',
  }),
  T('garrigue', G5, 'Garrigue clump (burnet, thyme, rockrose)', '111, 114, 115', P.garrigue, 'About 1.6 m across. For dressing bare hillsides.', {
    kind: 'props',
  }),
  T('caper', G5, 'Caper on a wall', '119, 120', P.caper, 'A tuft out of a wall joint; its back goes against the wall, the origin under the tuft.', {
    kind: 'props',
  }),
  T('grass', G6, 'Grass clump, spring', '121, 122', P.grassClump, 'Green January to May.', { kind: 'props' }),
  T('dry_grass', G6, 'Grass clump, dry summer', '121, 122', P.dryGrassClump, 'Gold June to October.', { kind: 'props' }),
  T('anemone_patch', G6, 'Red anemone patch', '116, 117', P.anemonePatch, 'February to April; a few purple and white among the red.', {
    kind: 'props',
  }),
  T('sea_squill', G6, 'Sea squill', '118', P.seaSquill, 'August to September, white spikes on bare dry ground before the rains.', { kind: 'props' }),
  T('bush_vine', G7, 'Bush vine (unstaked)', '123', P.bushVine, 'About 1.3 m: the low gnarled terrace vine.', { kind: 'props' }),
  T('vineyard_row', G7, 'Vineyard row (8 m)', '123, 125', P.vineyardRow, 'Six bush vines 1.35 m apart; rows repeat along the terrace.'),
  T('pergola_vine', G7, 'Vine on a pergola', '124', P.pergolaVine, 'A courtyard pergola of rough poles, 3 x 2.6 m, 2.45 m high, with an old vine.'),
  T(
    'sugar_cane',
    G7,
    'Sugar cane stand (4 x 3 m)',
    '126, 127',
    P.sugarCane,
    'About 3 m. Irrigated plots around Acre, Tyre, Sidon and Tripoli; cut in winter.'
  ),
  T(
    'wheat_field',
    G7,
    'Wheat, ripe (4 x 4 m patch)',
    '128, 129',
    P.wheatField,
    'Gold in April and May (green January to March by tint). Patches tile into fields.'
  ),
  T('stubble_field', G7, 'Stubble after the harvest (4 x 4 m patch)', '128, 129', P.stubbleField, 'June onward.', { kind: 'props' }),
];

export const MODELS = [...BUILDINGS, ...PLANTS];
