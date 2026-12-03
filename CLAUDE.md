# Working on this repo

- This repo is the only durable copy of the game's source. Chat workspaces are wiped between sessions, so **commit and push at the end of every change**, with the version number in the commit message (e.g. "v19: fog of war").
- Build with `python3 build.py` and test `dist/index.html`. When publishing to the artifact (https://claude.ai/artifact/CAiFGNGi3FXAM4cpMtrbr3), publish exactly that file, then record the version and sha256 in the commit.
- Start from the project doc `claude/silk-road-start-here.md`, then read the docs that cover what you're changing. After a change, update the matching doc (design notes, mechanics, campaign plan, combat practice) and the Start Here doc's current-version line.
- Every published version gets a line in `CHANGELOG.md`.
- The backlog is GitHub issues. Check them before starting; close or comment on the ones a change resolves (`Fixes #N` in the commit); file new bugs and ideas there.
- Experiments go on a branch and publish to their own page, never to the main build link, until the user picks them.
- **The redesign (Caravan) lives on the long-lived branch `caravan`** and publishes to its test page https://claude.ai/artifact/6K4ojDZXXk7psPVoFhRW5o (slug 2b036d2d-9743-4e01-babc-54b80cba16aa). Main stays on Classic v22.3 (tag `classic-v22.3`) until Caravan's Chapter 1 beats it. Commit messages use "Caravan 0.x".
- `src/combat.js` is the combat engine. Combat Practice is now only an admin test arena (title screen, with admin mode on); fights move into the world in Phase 2. The Arena in `prototypes/arena/` is a retired alternative, kept only for reference.
- Every system emits named events on the sound bus (`SOUND.emit('system.event:detail', data)` in `src/sound.js`). Add events for every new system.
- Road hop lengths: `python3 tools/hops/measure_hops.py` after `build.py` (writes `tools/hops/hops.csv`).
- Standing decisions (don't change these without asking): the year 1272 and 1272 place names; overland travel on foot (the only ships are the v18 autopilot voyages); the map scale (about 80 min Constantinople to Khanbaliq at a walk, 2× since Caravan 0.2 on 3 Dec 2026; was 40 min from v22.2c, 27 min before), with mountain roads that climb over passes (max 14% grade, switchbacks); the art style "Valheim plus Sea of Thieves" (Valheim decided 23 Nov 2026; stylized textures approved 24 Nov 2026 in v22.2d): simple, clean and solid low-poly models, painterly slightly cartoony textures that keep fidelity, strong lighting, haze and dense vegetation; city size by 1272 population tier.
- Rendering here is software-only, so frame rate can't be judged in the sandbox. Ask the user for FPS on real hardware before and after performance-sensitive changes.
- Test hooks in the page: `window.__gfx` (graphics), `window.__v18`, `window.__combat` (combat engine), `window.__sound` (sound-event bus), and `Arena.debug()` in the Arena prototype.
- New modules: add a file under `src/` and an include marker in `index.template.html`, in dependency order.
