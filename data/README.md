# The game's data

Since Lodestone 0.1.2 the game's data is JSON, kept apart from the code. The modules in `src/` import it (`src/data.js`, `src/geo.js`, `src/markets_data.js`, `src/markets_layer.js`, `src/surfaces_data.js`, `src/veg_atlas.js` are thin wrappers that export the same names as before), and esbuild inlines it into the page at build time. Plain JSON can also be read by the Python tools, by Node and, if the gate goes that way, by Godot.

Coordinates are `[longitude, latitude]` unless a table says otherwise. The year is 1272: names, realms and populations are those of 1272.

## `world/`: the hand-made world (edit by hand, one row per line)
Each file holds one table, one row (array item or object key) per line, so a change shows up as a one-line diff. Keep that layout when editing: compact JSON on each row.

| File | Name in code | What a row is |
|---|---|---|
| `cities.json` | `CITIES` | A city: `id`, `name`, `modern` (today's name), `polity` (its 1272 ruler), `lon`, `lat`, `size` (1 small town, 2 city, 3 great capital), `culture` (drives the architecture: byz, rum, arab, armenian, georgian, persian, central, steppe, mongol, tarim, chinese, song, tibet …), `blurb`; rows added in Build 2 also carry `tierS` (their population tier) |
| `city_tier.json` | `CITY_TIER` | City id → size tier by estimated population around 1272 (5 = among the largest cities on earth) |
| `edges.json` | `EDGES` | A road: `[cityA, cityB, group, via points]` (overland routes only) |
| `route_groups.json` | `ROUTE_GROUPS` | Route group → `name` and `color` (the colours of the reference map) |
| `ranges.json` | `RANGES` | A mountain range: `[points, height (world units), half-width (degrees)]` |
| `plateaus.json` | `PLATEAUS` | Broad elevation: `[lon, lat, rx, ry, height]` |
| `passes.json` | `PASSES` | A named pass: `[lon, lat, name, blurb]`. A road's highest point takes the name of a pass within about half a degree (Caravan 0.2) |
| `biomes.json` | `BIOMES` | Biome → ground colours (`g`, `a`), `rough`, `dunes`, `snow` line, tree `density` and the tree mix (`trees`) |
| `biome_anchors.json` | `BIOME_ANCHORS` | `[lon, lat, biome, sigma (degrees)]`: the biome map is blended from these anchors |
| `village_density.json` | `VILLAGE_DENSITY` | Where people lived densely in 1272: `[lon, lat, sigma (degrees), density, nomad?]` |
| `regions.json` | — (not in the game yet; dev map only) | W0 art regions (agreed 4 Dec 2026): 13 zones, 50 regions with tier, pilot flag, places, layers, look, plants, and their variants. Each region is drawn from `[lon, lat, r]` anchors, by the same rule as the biome anchors; `tools/devmap/regions.py` bakes and checks them (every game city against the research doc's key places) |
| `landmarks.json` | `LANDMARKS` | A landmark: either `city: 'id'` (built in the city) or `lon`/`lat` (placed beside the nearest road), with `type`, `name`, `blurb` |
| `named_bridges.json` | `NAMED_BRIDGES` | A bridge at a named river crossing: `river`, `edge` (the two cities), `name`, `style`, `blurb` |

The old `SEAS`, `LAKES` and `RIVERS` tables in `data.js` were unused (the coast, lakes and rivers come from `geo/geo.json`) and were dropped in 0.1.2.

## `geo/`: the map of Asia (machine data)
- `geo.json` (`GEO`): the land, lakes and rivers grid the terrain is built from (`grid`, `land` run-length encoded, `lakeGrid`, `lakes`, `rivers`, `map`).
- `mapx.json` (`MAPX`): the in-game map: shaded-relief raster, contours, coasts, lakes, rivers, modern borders, the 1272 realms (`states`), labels and cities.
- The tools that made these were lost (issue #16). Treat them as source data until they are rebuilt from real elevation data (issue #14, world roadmap W1).

## `gen/`: written by tools (don't edit by hand)
| File | Name in code | Written by |
|---|---|---|
| `surfaces.json` | `SURF_DATA` | `tools/textures/build_surfaces.py` (ground and building texture layers, WebP data URIs) |
| `veg_atlas.json` | `VEG_ATLAS` | `tools/textures/build_veg_atlas.py` (the vegetation atlas and its cell table) |
| `markets.json`, `market_goods.json`, `market_demand.json` | `MARKETS_DATA`, `MARKET_GOODS`, `MARKET_DEMAND` | `tools/markets/gen_markets_js.py` (from `tools/markets/goods_data.py` and `markets.py`) |
| `markets_layer.json` | `MARKET_LAYER` | `tools/markets/gen_market_layer.py` (the map's Markets layer image) |
| `sea_lanes.json` | `SEA_LANES` | `tools/sealanes.js`, lost (issue #16): the v18 autopilot ship lanes, `[from, to, ship type, [lon, lat] points]` |
| `city_demand.json` | `CITY_DEMAND` | `relayopt.js`, lost (issue #16): the v11 local tastes, city → good → price factor |
| `models.json`, `models/*.glb` | `MANIFEST`, `MODEL_FILES` (via `src/models_data.js`) | `tools/models/build_models.mjs` (from `models/`: the glTF models, checked against `models/budgets.json` and cleaned; see `models/README.md`) |

Rerunning a generator with unchanged inputs gives the same file (checked for the two market generators in 0.1.2).
