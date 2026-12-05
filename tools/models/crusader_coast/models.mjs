// The Crusader coast kit, batch 1: every model with its kind (budget), group, title and reference numbers.
import * as W from './walls.mjs';
import * as H from './houses.mjs';
import * as G from './gothic.mjs';
import * as K from './landmarks.mjs';

const lime = 'frankish_limestone',
  bas = 'frankish_basalt';
const wall = (name, title, fn, refs, notes) => [
  { name: 'cc_' + name, kind: 'buildings', group: 'Frankish wall kit', title, refs, build: B => fn(B, lime), notes },
  { name: 'cc_' + name + '_basalt', kind: 'buildings', group: 'Frankish wall kit (basalt)', title: title + ', basalt', refs: refs + ', 22', build: B => fn(B, bas), notes: 'Basalt variant (Marqab, ref 22) with limestone trims.' },
];
export const MODELS = [
  ...wall('wall_straight', 'Straight wall, wall walk and merlons (8 m)', W.wallStraight, '18, 25, 27'),
  ...wall('tower_square', 'Square tower', W.towerSquare, '19, 20, 26'),
  ...wall('tower_round', 'Round tower', W.towerRound, '21, 24, 25'),
  ...wall('wall_corner', 'Corner', W.wallCorner, '19, 25, 30'),
  ...wall('gate', 'Gate tower, pointed arch and portcullis', W.gateTower, '10, 19, 31'),
  ...wall('wall_ruin', 'Ruined wall end', W.wallRuin, '28, 29, 23'),
  { name: 'cc_house_small', kind: 'buildings', group: 'Coastal house kit', title: 'Small house, two storeys, side stair', refs: '49, 50, 51, 54', build: H.houseSmall, wob: 0.025 },
  { name: 'cc_house_medium', kind: 'buildings', group: 'Coastal house kit', title: 'Medium house, three storeys, shop and rooftop room', refs: '49, 51, 54, 55', build: H.houseMedium, wob: 0.025 },
  { name: 'cc_house_large', kind: 'buildings', group: 'Coastal house kit', title: 'Large house, rooftop loggia and dome', refs: '50, 53, 54', build: H.houseLarge, wob: 0.025 },
  { name: 'cc_khan_bay', kind: 'buildings', group: 'Coastal house kit', title: 'Khan courtyard bay (repeats along the court)', refs: '52, 53, 56', build: H.khanBay },
  { name: 'cc_church_front', kind: 'landmarks', group: 'Frankish Gothic', title: 'Cathedral west front (Tortosa style)', refs: '32, 33, 34, 38', build: G.westFront, wob: 0.02, notes: 'About 1.6x: 24 m wide, 26 m to the parapet, corner towers 31 m.' },
  { name: 'cc_nave_bay', kind: 'buildings', group: 'Frankish Gothic', title: 'Nave bay, rib vault and terrace roof (repeats along the nave)', refs: '32, 33, 41', build: G.naveBay },
  { name: 'cc_hall_bay', kind: 'buildings', group: 'Frankish Gothic', title: 'Hospitaller hall bay, round piers and rib vault', refs: '35, 36, 37, 39', build: G.hallBay },
  { name: 'cc_sidon_sea_castle', kind: 'landmarks', group: 'Landmarks', title: 'Sidon sea castle on its arched causeway', refs: '4, 7, 12, 13, 14', build: K.sidonCastle, wob: 0.03, water: 1.6, person: [70, 6.6, 0], frame: [0, 6, 0, 42], notes: 'Templar in 1272. About 1.6x: the keep 20 x 17 x 22 m, nine arches, 140 m end to end. Roman columns laid through the keep walls, as at the real castle. The water line is 1.6 m above the base.' },
  { name: 'cc_baybars_bridge', kind: 'landmarks', group: 'Landmarks', title: "Baybars' bridge at Lod, with the lions", refs: '42, 43, 44, 45, 46', build: K.baybarsBridge, wob: 0.02, notes: 'Built 1273 (a year after our date, kept for its style). About 1.2x: three pointed arches, 39 m, short approach ramps. Inscription panel flanked by two lions over rats, on both faces.' },
  { name: 'cc_terrace_wall', kind: 'buildings', group: 'Extras', title: 'Terrace wall with flying steps (8 m)', refs: '62, 63, 64', build: K.terraceWall },
  { name: 'cc_harbour_mole', kind: 'landmarks', group: 'Extras', title: 'Harbour mole with a tower stump', refs: '15, 17, 18', build: K.harbourMole, water: 1.4, person: [-12, 2.8, 0], notes: 'The water line is 1.4 m above the base. The tower is a ruin by the 1270s in our reading of ref 15 (the Tower of Flies is shown as a stump).' },
];
