# Handoff — rs2b2t-HD

## Mission and permanent invariants

**NG = rs2b0t = rs2b2t.** They are names for the same client/codebase, not separate adapters or targets. This repository is the standalone renderer, offline sandbox, asset pack and integration tooling; the playable client remains the user's existing NG checkout. Upstream client reference: https://github.com/rs2b2t/rs2b0t. Reference HD project: https://github.com/117HD/RLHD (audited commit `7084736a64b3c768eb6e7a3de838623fce6366f6`).

Permanent architecture requirements — do not regress:

1. **HD rendering exclusively enhances the 3D game world.** All original NG interfaces must remain visually identical and use the original classic pipeline: bank, inventory/equipment, shops, trading, right-click menus, chatbox, minimap, tabs, skills/prayers/spellbook, dialogues, tooltips, hitsplats/health bars, interface 3D models, fonts, borders, buttons and all plugin overlays. No HD lighting, shaders, post-processing, AO, colour grading or texture replacement on UI.
2. **Preserve gameplay, plugins and automation compatibility.** Do not change networking, simulation, input semantics, login/account storage or BlackBox/headless behaviour without an explicit project decision.
3. **Classic fallback must remain reliable.** Disable/error/context-loss paths return to the classic renderer; context restore re-uploads retained CPU snapshots.
4. **Preserve multi-client efficiency.** One dedicated WebGL 2 world canvas and lightweight UI compositor per enabled client; no renderer-owned loops/timers.
5. **Native resolution, no unnecessary blur.** Native backing resolution is the default; adaptive resolution is opt-in; AA defaults to off with optional FXAA.
6. **Aim for 117HD quality or better**, using original renderer code/shaders and only legally redistributable imported assets.
7. **Maintain asset licensing compliance.** Never commit Jagex/Fan Content/permission-only/project-restricted assets, game cache/server content, credentials, private configs, backups or machine-specific paths.

## Current development state (HD-1 through HD-13)

All milestone work is committed on `main`. HD-13 is the current stable state and is reproducible from this repository through `scripts/install-rs2b0t.mjs` / `scripts/deploy-ng.mjs`.

| Milestone | Completed outcome |
|---|---|
| HD-1 / HD-2 | Source audit; standalone WebGL 2 renderer API v1 with contract validation, TS declarations, deterministic offline fixture, sandbox, shader/browser smoke checks. |
| HD-3 | Thin rs2b0t adapter: terrain/walls/decor/scenery/dynamic extraction, palette/texture atlas, camera/projection parity, toggle, picking/fallback, context loss, two clients. |
| HD-4 | Visual pipeline: world sky/sun, procedural detail textures, splat terrain/water, cascaded shadows, SSAO, FXAA, ACES/bloom, water refraction/foam, fixed-camera capture tool. |
| HD-5 | First licensed RLHD material import, lazy material library, native-resolution canvas/UI overlay adapter. |
| HD-6 | 225 environments / 119 mapped areas / 9 skies, compatibility scoring, 32 material layers / 54 sources / 64 payloads, memory cap. |
| HD-7 | ~19.7k object override names via patched LocType hook, 1,229 NPC names, optional Phong model refinement, natural rock material, seasonal profile filtering. |
| HD-8 | 1,203 coordinate lights, 1,915/2,126 object-keyed light templates, up to 8 local lights, object override breadth, asset/light tests. |
| HD-9 | In-client HD panel (quality, scale, refinement, diagnostics), object light templates, bounded static refinement, lazy refraction targets, guarded NG deploy/rollback tooling. |
| HD-10 | Default refinement off, 8-tap clean High shadows, deterministic SSAO/no dither, lighting/exposure rebalance, adaptive resolution (later default off), bloom 0.28. |
| HD-11 | Native clarity: adaptive resolution opt-in/off by default, AA Off/FXAA (Off default), 16× anisotropy, crisper UI, tighter crease smoothing, texture-resolution audit. |
| HD-12 | Classic raster bypass for world only; dynamic GPU transforms/caching; static chunk cache; renderer allocation cuts; GPU timer/CPU/GPU/classic diagnostics; real RTX 4070 profile. |
| HD-13 | Critical interface fix: reset `Model`/`Pix3D` raster flags after world pass; sentinel-based UI capture retains black/alpha pixels; UI overlay restored to original 765×503 stage grid; inventory/bank/menu/interface-model validation. |

### Architecture map

- `src/index.mjs`, `src/contract.mjs`, `src/contract.d.mts`, `src/index.d.mts`: API v1, presets, validation, limits, exports.
- `src/renderer.mjs`: WebGL 2 backend — static/dynamic resource sync, shadows, sky, opaque/transparent/water passes, HDR post (bloom/SSAO/FXAA/ACES), GPU memory stats, timer queries, context recovery, retained dynamic GPU cache.
- `src/shaders.mjs`: original GLSL ES 3.00 scene/depth/sky/post shaders, including per-mesh GPU transform uniforms (`uMeshOffset`, `uMeshYaw`).
- `src/detail-textures.mjs`, `src/material-assets.mjs`, `src/material-library.mjs`: procedural fallback + embedded 32-layer licensed RLHD material library (albedo/normal/roughness).
- `src/environment-library.mjs`, `src/environment-assets.mjs`: 225 profiles, 119 mapped areas, 9 skies, climate fallback, lighting conversion.
- `src/light-library.mjs`, `src/light-assets.mjs`: spatial coordinate light grid + object light templates.
- `src/compat.mjs`, `src/compat-assets.mjs`, `src/compat-objects.mjs`, `src/compat-manual.mjs`: normalized-name/fingerprint/semantic compatibility and overrides.
- `src/rs2b0t/camera.mjs`: client camera/projection to Y-up renderer camera.
- `src/rs2b0t/textures.mjs`: client Pix8 texture atlas conversion.
- `src/rs2b0t/collector.mjs`: static scene extraction (per 26×26 chunk cache/revisions, splat maps, lights, material inference) and dynamic extraction (local geometry cache, animation keys, per-mesh transforms, variant retention).
- `src/rs2b0t/bridge.mjs`: adapter — native world canvas, UI overlay on 765×503 grid, sentinel UI extraction, settings panel, diagnostics, environment/lights, toggles, fallback.
- `scripts/install-rs2b0t.mjs`: copies `src/` to `<ng>/src/hd/` and applies minimal idempotent hooks to `Client.ts`, `World.ts`, `Model.ts`, `Pix3D.ts`.
- `scripts/deploy-ng.mjs`: guarded NG backup/install/build/rollback.
- `scripts/import-rlhd-assets.py`: reproducible asset audit/import/generator for materials, compatibility, environments and lights.
- `scripts/rs2b0t-visual.mjs`, `scripts/profile-scene.mjs`, `scripts/browser-smoke.mjs`, `sandbox/`, `test/`: validation, profiling, offline lab and 34 automated tests.

### Rendering / compositing invariants (critical)

- `World.renderAll()` sets `Model.hdSkipRaster` / `Pix3D.hdSkipRaster` from `World.hdSkipRaster`; **both reset immediately after the world pass in `Client.ts`**. `Model.objRender`/`ObjType.getSprite` and interface 3D models depend on the classic software raster path.
- In HD mode the classic world pass skips Pix3D triangle fills, face projection/sorting and texture animation, but still computes visibility, ground/entity picking, tile flags and scene traversal. Do not remove traversal/picking without replacing all input/menu/picking paths and retaining fallback.
- When classic world raster is skipped, `areaGame.data` is filled with `UI_SENTINEL = 0x01000000` before overlays. The UI extractor compares against this sentinel so every original interface pixel (including pure black) is retained; untouched sentinel pixels remain transparent and reveal the HD world only where original UI had no pixels.
- The UI overlay canvas is a 765×503 backing store over the full stage with `image-rendering: pixelated`; extracted 512×334 UI pixels are placed at `(4,4)`, matching `areaGame.draw(4,4)`. Do not replace this with native-resolution resampling or HD filtering without re-validating pixel parity.
- Context menus, bank panels, inventory icons, chatbox/minimap/side panels and interface 3D models were validated against classic output, including right-click menu interior pixel diff `0`.

### Performance state and measurements

Hardware: local NVIDIA RTX 4070 via ANGLE/D3D11; `EXT_disjoint_timer_query_webgl2` available; hardware acceleration confirmed. Local harness draw cadence is ~50–51 Hz (client loop cap), not a GPU limit.

Measured at Varrock Ultra, 1280×800 viewport (~630×411 internal):
- HD classic pass `~0.26–0.30 ms` vs `~2.66–2.77 ms` when the classic world is fully software-rendered (≈90% reduction).
- Dynamic extraction `~0.15–1.4 ms` steady with `0–1` geometry builds on animation-frame changes; movement/yaw only updates transforms (0 remesh/upload).
- GPU timer typically `~1–4 ms` (transient map/upload/compile spikes); CPU frame `~1.9–2.5 ms`; renderer submit `~0.2–0.4 ms`; UI extraction `~0.2–0.4 ms`.
- ~63–97 main draws, ~128–155 shadow draws, 125k–202k triangles; 32 asset layers; tracked GPU ~118 MiB at Varrock Ultra.
- Full map reset/teleport one-time static rebuild currently `~220–290 ms` (chunk conversion) + `~12–18 ms` splat maps; unchanged chunks are cached on incremental updates.
- `npm run profile` reports the full diagnostics set without screenshots.

### Interface fidelity validation record

Equal-state local-engine validation (HD vs classic):
- Inventory populated with `give coins 1000`, `give logs 5`, `give shrimp 20`, `give bones 3`, `give feathers 50`, opened via `openmain inventory`: item icons, quantities and layout present and matching.
- Bank (`openmain bank_main`, interface 5292): opaque panel/header/buttons identical to classic; item-icon generation shares the repaired `ObjType.getSprite` pipeline verified by inventory icons. Local empty bank has no stored items; populated live bank remains a manual check.
- Right-click context menu: black title header and opaque brown body restored; interior pixel diff `0` vs classic.
- Character-design interface (`mainModalId=3559`): 3D player model renders correctly.
- Chatbox, minimap and side panels stay on the untouched classic canvas; all bot/plugin overlays remain on the classic/UI layer.
- Local click-to-walk still dispatches through classic picking; movement remained functional with raster skip enabled.

### Verification commands

```sh
npm test                 # 34/34 passing
npm run check            # JS syntax checks
npm run profile          # hardware diagnostics (local engine + Playwright)
npm run visual           # fixed-camera captures (local engine + Playwright)
npm run smoke            # optional offline sandbox smoke
python scripts/validate-shaders.py   # optional Mesa/EGL shader check
```

## Local development setup

1. Offline renderer work needs only Node 20+:
   ```sh
   npm start                 # http://127.0.0.1:4173
   npm test
   npm run check
   ```
2. Integration work requires a disposable rs2b0t/NG checkout and the normal client build tooling (Bun). Apply the adapter:
   ```sh
   node scripts/install-rs2b0t.mjs /path/to/rs2b0t
   cd /path/to/rs2b0t
   TARGET=local bun run build:bot
   ```
3. Local engine/client validation: serve the rebuilt bot client from the local revision-289 engine/content setup (`http://127.0.0.1:8890` by default), install optional Playwright/Chromium, then run `npm run profile` / `npm run visual`. Use a fresh local test account; never commit credentials or local paths. Use correct teleport format `tele <level>,<mapX>,<mapZ>,<localX>,<localZ>`.
4. NG deployment (existing client only):
   ```sh
   node scripts/deploy-ng.mjs /path/to/rs2b0t-ng
   node scripts/deploy-ng.mjs /path/to/rs2b0t-ng --rollback /path/to/rs2b0t-ng-hd-backups/<timestamp>
   ```
   The deploy tool creates sibling timestamped backups and rebuilds with the NG checkout's existing target (`proxy` for NG). It refuses the renderer repo itself and validates the package name `rs2b0t`.

## Known issues and recommended next priorities

1. **Automated interface pixel regression suite.** Add a deterministic local-engine comparison for inventory/bank/equipment/shop/trade/menus/dialogue/plugin overlays so the HD-13 contract cannot regress silently.
2. **Full-map static rebuild hitch.** Make `resetMap`/map-region transitions incremental (chunk content signatures or persistent cache across map loads) to remove the ~0.2–0.3 s load hitch.
3. **Live NG hardware/multi-client profiling.** Gather real production NG frame times, GPU timers, heap/GC and multi-instance budgets; current measurements are local RTX 4070 only.
4. **Animated textures and per-face alpha.** Refresh animated source texture frames into the HD atlas; replicate `faceAlpha`/priority transparent faces where visible.
5. **Water/lighting depth.** Planar/full-scene reflections, cascade blending, optional safe MSAA, day/night and verified object-light placement; keep defaults crisp and fast.
6. **Remaining material/heuristic gaps.** Grey wood flooring classification, 512² source downsampling to 256² arrays, heuristic 128² splat categories, interface transparent blends over world where exact alpha cannot be recovered.
7. **Automation/plugin parity checks.** Combat/item use/plugin overlay regression coverage in HD and classic modes, and populated bank/trade/shop integration validation.
8. **Packaging/polish.** Optional plugin loader/negotiation from `manifest.json` (currently descriptive), refined docs/benchmarks, and broader browser/platform checks.

## Safety, provenance and publication notes

- Repository excludes `node_modules/`, `artifacts/` (temporary/in-game captures, large validation images), `*.pem`, keys, `.env*`, logs, IDE files, `out/` and `*-hd-backups/` via `.gitignore`. Never commit NG backups or local engine/client checkouts.
- No account credentials, tokens, private server configs, personal NG settings or proprietary game cache/server files are included. Test scripts default to a dummy local password (`test`) and can override via `RS2B0T_TEST_PASS`.
- README screenshot gallery (`docs/screenshots/`, 9 Classic/Ultra HD pairs, WebP) is captured from HD-13 with local hardware GPU at native 1920x1253 (published 1600x1044), UI/chat/account data hidden. Screenshots are Jagex property under the Fan Content Policy and excluded from MIT; exact credit appears in README/NOTICE/docs/screenshots. Temporary raw captures stay gitignored under `artifacts/`. Offline sandbox preview `docs/preview.png` is documented in `docs/architecture.md` instead of the README hero.
- Asset licence audit: 54 selected RLHD source files → 32 layers / 64 payloads; 25 CC0-1.0, 25 BSD-2-Clause, 4 Unsplash (Romain Dancre; attribution retained); 8 generated normals + 2 project placeholders. Excluded Jagex Fan Content derivatives, permission-only infernal cape, project-restricted `HD_WOOD_PLANK_1`, utility/seasonal/non-material images. Notices live in `assets/rlhd/`; policy in `docs/provenance.md`.
- Original project code is MIT (`LICENSE`); imported assets remain under their source licenses. Unsplash redistribution/resale terms and any third-party trademark/fan-content concerns should be reviewed by the maintainer before commercial distribution.
- Git history audit: no credentials/tokens/private keys/server configs found. Earlier handoff revisions contain a personal developer absolute path in deployment notes; current docs use portable placeholders, and history was intentionally not rewritten to preserve development history. Do not reintroduce machine-specific paths.

## Guidance for the next AI coding agent

Read this file, `README.md`, `docs/architecture.md`, `docs/rs2b0t-integration.md` and `docs/validation.md` first. Run `npm test` and `npm run check`. Do not change simulation/networking/input semantics. Keep the classic interface pipeline and HD-only-world rule absolute; verify both classic and HD modes. Prefer measured, targeted changes over cosmetic churn. Never commit game cache assets, secrets, backups or machine-specific paths. Curated README screenshots under `docs/screenshots/` are allowed only as non-commercial Jagex Fan Content Policy documentation with the exact credit wording and are excluded from MIT; temporary captures stay gitignored. When changing client integration, update `scripts/install-rs2b0t.mjs` idempotently and re-run `deploy-ng.mjs` backup/rollback validation.
