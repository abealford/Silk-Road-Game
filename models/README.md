# Models (glTF)

Lodestone 0.1.2 set up the import pipeline for the art track. Models live here as **glTF Binary (`.glb`)**, one folder per kind:
`props/`, `large/`, `buildings/`, `trees/`, `animals/`, `people/`, `landmarks/`. glTF works in three.js now and in Godot if the gate goes that way.

## Rules
- **CC0 only** (the repo is public). Every model has a sidecar `name.json`: `{ "author": "…", "license": "CC0", "source": "…", "notes": "…" }`. The build refuses a model without one, or with any other licence.
- **Units are metres, +Y is up, the front faces +Z, the origin is at the base centre** (where it stands on the ground). A person is about 1.7 m.
- **Levels of detail:** name the top nodes `name_LOD0`, `name_LOD1`, `name_LOD2` (nearest first). A model with no `_LOD` nodes is one level.
- **Budgets** per kind are in `budgets.json` (triangles per level, texture size, materials). Provisional, set for the Steam Deck; they'll be tightened after the Effects benchmark pass and P4.
- **Look:** "Valheim plus Sea of Thieves": simple, solid low-poly shapes; colour from vertex colours or a small shared texture atlas, not a unique texture per small prop. Power-of-two textures (PNG or JPEG).
- From Blender: File → Export → glTF 2.0, format **glTF Binary**, +Y up on, apply modifiers on, no cameras or lights.

## Workflow
1. Check a model before it goes in: open the **model preview page** (`python3 build.py prototypes/model-preview` → `dist/model-preview.html`, also published as its own page) and drop the `.glb` on it. It shows the model next to a 1.7 m figure on a 1 m grid, in game-like light, with triangles per level, materials, textures and the budget for the chosen kind.
2. Put the `.glb` and its `.json` in the right folder.
3. `node tools/models/build_models.mjs`: checks every model against its budget and licence, cleans it (prune, dedup, weld), writes `data/gen/models/*.glb`, the manifest `data/gen/models.json` and `src/models_data.js`. It stops with a list of problems if any model breaks a rule (`--warn` to build anyway while testing).
4. `python3 build.py`. In the game: `__models.list()`, `__models.show('amphora')` (puts it in front of you), `__models.clear()`.

`props/amphora.glb` is a sample made by `tools/models/make_amphora.mjs` (two levels of detail, vertex colours) to prove the pipeline end to end. It isn't placed in the world.

Models aren't in the world yet: they go in with the world work (Lodestone 0.2), and the common ones get instancing and levels of detail in P4. In the game they will take the game's own material (light, haze, rim) instead of glTF's standard material; that conversion comes with the first model placed in the world.

## Crusader coast kit (region 7, model test build 1, 5 Dec 2026)
- Scripted by `tools/models/crusader_coast/make.mjs` (library `lib.mjs`; pieces in `walls.mjs`, `houses.mjs`, `gothic.mjs`, `landmarks.mjs`; the list with titles and reference numbers in `models.mjs`). Names start `cc_`. `node tools/models/crusader_coast/make.mjs [name ...]` rewrites the `.glb` and sidecars and `models/crusader_coast_kit.json` (the list the preview page reads).
- **Shared texture sheets, not embedded textures:** every material is named after a sheet in `models/textures/crusader_coast/` (colour + relief map, painted by `tools/textures/crusader_coast_sheets.py`; `sheets.json` gives metres per tile). The `.glb` files carry no images; UVs are in sheet tiles and vertex colours carry tint and wear. The game binds the sheets by material name when the first model is placed (with the grime shader from the style test).
- Flat-shaded, non-indexed geometry (weld can't merge it), so files are bigger than their triangle counts suggest (the sea castle is 1.2 MB). Quantization or streaming from files instead of inlining comes with placing models in the world.
- Preview page: `prototypes/crusader-coast-kit/index.html`; `python3 tools/models/crusader_coast/stage_page.py` stages `dist/crusader-coast-kit/` (the artifact host doesn't serve `.glb`, so each model ships as JSON holding the same bytes in base64). Published to slug `a87d154e-3cd7-48a9-8829-da198dfeb67d`.
- **Batch 2, plants and ground (model test build 2, 5 Dec 2026):** 37 plants in `models/trees/` and `models/props/` (names `cc_*`, listed with titles, refs and seasons in `tools/models/crusader_coast/models.mjs`), scripted by `plants.mjs` on the plant library `plantlib.mjs` (seeded branching skeletons drawn as tapered bark tubes; foliage as leaf cards in clusters with normals bent outward from the crown and vertex-colour crown shading; levels of detail from the same skeleton with fewer sides, fewer limbs and fewer, bigger cards, sized to the budget). Shared plant sheets `cc_bark` (8 bark strips, UV u picks the strip), `cc_leaves` and `cc_ground` (4 x 4 cells with alpha, glTF UV convention: v grows downward) are painted by `tools/textures/crusader_coast_plants.py`. Leaf materials are `MASK` (cutoff 0.5) and double-sided in the glTF. When placed in the game the leaf shader should keep the bent normals on both faces (no face flip), scale alpha up in small mip levels, and sway by height above the model's base, as the kit page does (`plantMat` in `prototypes/crusader-coast-kit/index.html`).
