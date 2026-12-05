// v15.1: lower-case a name for use mid-sentence without breaking proper nouns ("Chinese silk", "Mongol archer", "the Sultan's letter")
const LC_KEEP = new Set([
  'Chinese',
  'Khotan',
  'Samarkand',
  'Turkoman',
  'Damascus',
  'Flemish',
  'Baltic',
  'Indian',
  'Caspian',
  'Erzincan',
  'Gujarati',
  'Malay',
  'Egyptian',
  'Yemeni',
  'Changthang',
  'Balas',
  'Mongol',
  'Ferghana',
  'Arabian',
  'Bactrian',
  'Tibetan',
  'Persian',
  "Bucephalus's",
  'Kārimī',
  'Venetian',
  'Genoese',
]);
function lcName(n) {
  if (!n) return n;
  const w = n.split(' ')[0];
  return LC_KEEP.has(w) ? n : n.charAt(0).toLowerCase() + n.slice(1);
}
function mi(km) {
  return Math.round(km * 0.621371);
} // v14: distances are shown in miles

// Lodestone 0.1.2: the world's tables (cities, roads, ranges, passes, biomes, landmarks…) live in data/world/*.json,
// one row per line. Their formats are described in data/README.md.
import BIOMES from '../data/world/biomes.json';
import BIOME_ANCHORS from '../data/world/biome_anchors.json';
import CITIES from '../data/world/cities.json';
import CITY_TIER from '../data/world/city_tier.json';
import EDGES from '../data/world/edges.json';
import LANDMARKS from '../data/world/landmarks.json';
import NAMED_BRIDGES from '../data/world/named_bridges.json';
import PASSES from '../data/world/passes.json';
import PLATEAUS from '../data/world/plateaus.json';
import RANGES from '../data/world/ranges.json';
import ROUTE_GROUPS from '../data/world/route_groups.json';
import VILLAGE_DENSITY from '../data/world/village_density.json';

export {
  BIOMES,
  BIOME_ANCHORS,
  CITIES,
  CITY_TIER,
  EDGES,
  LANDMARKS,
  NAMED_BRIDGES,
  PASSES,
  PLATEAUS,
  RANGES,
  ROUTE_GROUPS,
  VILLAGE_DENSITY,
  lcName,
  mi,
};
