# The Silk Road · 1272

A first-person browser game (Three.js, one self-contained page): travel the overland Silk Road in 1272, from Constantinople and Cairo to Khanbaliq and Quinsai, trading goods, provisioning a caravan and playing Matteo's story.

**Playable build:** https://claude.ai/artifact/CAiFGNGi3FXAM4cpMtrbr3 (Classic v22.3). **Caravan** (the redesign, branch `caravan`): test page https://claude.ai/artifact/6K4ojDZXXk7psPVoFhRW5o

- **Design docs** live in the claude.ai project "Silk Road Game". Start with `silk-road-start-here.md`, which lists the current version, which doc covers what, the roadmap and open decisions.
- **Backlog:** [GitHub issues](https://github.com/abealford/Silk-Road-Game/issues). Bugs, ideas, playtest requests and decisions go here, not in chat.
- **History:** [CHANGELOG.md](CHANGELOG.md), one line per version.

## Build

```sh
python3 build.py                                # -> dist/index.html (the main game)
```

Needs Python 3 and Node with npm: since Lodestone 0.1.2 the game's `src/` files are ES modules, and `build.py` bundles them with esbuild (it runs `npm install` the first time, for esbuild only; the game itself has no npm dependencies). Open `dist/index.html` in a browser to play locally. That file is what gets published as the artifact.

## Layout

| Path | What it is |
|---|---|
| `index.template.html` | The page: HTML markup plus `<!--#include ... -->` markers that `build.py` fills in |
| `css/main.css` | Interface styles |
| `css/fonts.css` | Embedded fonts (base64) and the later UI styles appended to them |
| `css/combat.css` | Combat Practice HUD and menus |
| `vendor/three.min.js` | Three.js (MIT licence) |
| `src/geo.js` | Generated geography: land grid, coasts, rivers, lakes, borders (Natural Earth; 1272 borders adapted from aourednik/historical-basemaps, GPL-3.0) |
| `src/data.js` | Cities, roads and landmarks, including the Build 2 south |
| `src/world.js` | Projection, baked fields, roads, rivers, height function |
| `src/builders.js` | Low-poly buildings, trees and props |
| `src/game.js` | Rendering, streaming terrain, sites, player, HUD, map, v13 graphics |
| `src/econ.js` | Goods, producers, prices, realms, tolls, characters, factions (v17), relay trade |
| `src/icons.js` | Goods icons (SVG) |
| `src/events.js` | Road events and event chains |
| `src/journey.js` | The Journey: trading, supplies, caravan, NPCs, the story, start screen, v18 ships/quarter merchants/property |
| `src/sound.js` | Caravan 0.1: the sound-event bus (`window.SOUND`); every system emits named events, nothing plays yet |
| `src/combat.js` | The combat engine (Combat Practice, now an admin-only test arena): the colosseum, weapons, foes and five waves (`window.COMBAT`, test hook `window.__combat`) |
| `src/main.js` | Lodestone 0.1.2: the entry module; imports every game module in the old page order |
| `src/bench.js` | The benchmark (Admin → Benchmark); stays a plain script that runs before three.js |
| `prototypes/arena/` | The Arena, the other combat prototype (v18.2), kept for reference. It used the shared files as plain scripts, so it no longer builds from `lodestone`; build it from the `caravan` branch. |
| `tools/modules/` | Lodestone 0.1.2: the one-off ES module converter and the "no behaviour change" checks (fingerprint, scene graph) |

**Modules:** each file in `src/` imports what it uses from other files and exports what others use (`import { WORLD } from './world.js'`). A few shared objects are still set on `window` (`HOOKS`, `SOUND`, `SKIES`, `LIGHT`, `ATMOS`, `HERO`, `KITS`, and the `__game` / `__gfx` / `__place` test hooks). A new module goes in `src/` and is imported from `src/main.js` (or from the module that needs it).

## History

- **v18.3 (18 Nov 2026):** Combat Practice (prototype B, first published separately at https://claude.ai/artifact/3Uz9cda3CefPLBehSuTF8n) became the main game, replacing the Arena on the title screen. The Arena moved to `prototypes/arena/`.


This repo was recovered on 18 Nov 2026 from the published artifacts, and both pages rebuild byte for byte:
- the main game with Combat Practice (`dist/index.html`): sha256 `786e22f7125b290ab7d43140afc44d47f240e21feaae59b670df546139f358d5`
- the Arena (`dist/arena.html`, the main game up to v18.2): sha256 `0044483c1fe9d0a9e52a58c3118c69a2d4a2f071cce30a0cd44515800c295394`

Earlier versions were built in chat workspaces that didn't persist, so some things weren't recovered:
- The finer module split (`data_south.js`, `builders_south.js`, `econ_south.js`, `events_south.js`, `mech.js`, `gfx_sky.js`, `gfx_life.js`, `gfx_ground.js` and so on). Their code is all here, merged into the files above.
- The data tools (`prep_geo.py`, `tools/prep_map.py`, `tools/sealanes`, `relayopt.js`, `build_combat.py`). Treat `src/geo.js` and the map and sea-lane data inside the scripts as source data from now on.
- The `src_v2` to `src_v17` backups. From here on, git history replaces them.
