# Validation record

Current verification baseline: `npm test` **34/34 passing**, `npm run check` passing, HD-13 interface fidelity and HD-12 performance fixes validated locally; see milestone sections below. Earlier sections record historical milestones and their then-current test counts. This record distinguishes offline, local-engine and hardware validation and does not claim production-client parity or a measured 117HD comparison score.

## Offline / repo checks

| Check | Result | Scope |
|---|---|---|
| `npm test` | 16 passing tests | Contract bounds (bloom/SSAO/shadow cascades, textures/UVs/splat/cullBack, environment colors), scene determinism, renderer lifecycle + dynamic mesh retention with fake GL, adapter camera orientation/material mapping, deterministic HD detail texture generation, unsupported-context error |
| `npm run check` | Passed | Recursive JavaScript syntax checks, including `src/rs2b0t/` and `src/detail-textures.mjs` |
| `npm run smoke` | Passed | Playwright headless Chromium/SwiftShader sandbox: retained uploads, low vs high preset, suspend, HDR bloom/SSAO/water/refraction targets, `gl.getError() === 0`, no page errors. Screenshot: `artifacts/sandbox.png` (gitignored). |
| `python3 scripts/validate-shaders.py` | Passed on HD-2 foundation | Native OpenGL ES 3.2 Mesa check; script includes post shaders; not rerun on this Windows host. |

## HD-4 visual fidelity validation

Setup: local `LostCityRS/Engine-TS` and `Content` branch 289 (sibling checkout, SQLite world), `rs2b0t` client at `1e29d57` patched with `node scripts/install-rs2b0t.mjs`, built/deployed to the engine's `public/bot`. Test accounts auto-register locally; character design accepted with a normal mouse click. Teleports use the client's existing `CLIENT_CHEAT` packet; no networking, simulation or automation code was changed. Browser: Playwright headless Chrome with SwiftShader, 1280×800 window, HD render target 1024×668 (2x supersampling) box-filtered into the 512×334 game surface.

| Check | Result | Scope |
|---|---|---|
| Real scenes | Passed | Six+ teleports with full rebuilds: Lumbridge courtyard (3220,3220), Lumbridge swamp (3160,3170), Varrock square (3210,3424), Falador park (3000,3370), Edgeville (3110,3510), Draynor (3100,3250), Al Kharid (3290,3170). No page errors or fallback. |
| Fixed-camera comparisons | Recorded | Repeatable fixed-camera capture tool `scripts/rs2b0t-visual.mjs` (cinema camera locked per stop). Baseline `artifacts/visual-baseline/` vs pass snapshots `artifacts/visual-pass1..5/` and final `artifacts/visual-final/` (gitignored) inspected iteratively for saturation, seams, over-brightness, shadow/water/foliage artifacts. |
| Materials / terrain blending | Passed | Splat-mapped terrain blends grass/dirt/cobble/wood with world-space detail normal maps and macro variation; Varrock/Lumbridge/Falador paths no longer show tile-grid seams. Model materials add stone/wood/foliage/metal detail normals and smooth crease-aware normals; original source textures/colors remain the base. |
| Water / sky / lighting | Passed | Animated detail-normal water with Fresnel sky reflection, sun glint, screen-space refraction (scene color/depth copy), shoreline foam/depth masks and regional fog/sun grading rendered in Lumbridge river, Varrock fountain and Al Kharid fountain views. |
| Environment profiles | Passed | Temperate selected at Lumbridge/Varrock/Falador; swamp at Draynor; north at Edgeville; desert at Al Kharid (verified via `stats.environment`). |
| Static/dynamic extraction | Passed | Latest validation run (1024×668 internal): Lumbridge 48 draws / 61 shadow draws / 144k tris / 94 static + 18 dynamic meshes / 102.5 MiB tracked; Varrock 49 / 52 / 211k / 96+10 / 102.1 MiB; Falador 38 / 50 / 118k / 91+3 / 90.7 MiB; Edgeville 38 / 55 / 79k / 78+16 / 80.4 MiB; Draynor 35 / 51 / 329k / 82+10 / 110.2 MiB; Al Kharid 40 draws / 191k tris / 72+13 / 94.7 MiB. NPC/player motion/animation updates between frames. |
| Toggle | Passed | `window.__hdClient.disable()` destroyed renderer/context (`gpuBytes` 0) and showed classic; `enable()` recreated renderer and resumed HD. |
| Context loss / restore | Passed | `WEBGL_lose_context.loseContext()` → status `lost` (classic visible); `restoreContext()` → `ready`, frame advanced, `failed: false`. |
| Two simultaneous clients | Passed | Dedicated two-page run: both frame counters advanced, independent tracked GPU ~102.6 / 102.5 MiB, no failures/errors. A single combined six-scene+context-loss+second-client SwiftShader run timed out during second-page boot, while the dedicated two-client run passed. |

Not executed / limitations:

- No production-server login, real hardware GPU benchmark, full process/GPU memory measurement, audio test or automated input/picking regression suite. SwiftShader frame times (~1 s/frame at 1024×668 in this environment) are correctness-only and must not be treated as performance.
- Historical HD-4 note (superseded by HD-12/HD-13): the classic software scene pass originally ran in HD mode for picking; software rasterisation is now skipped for the world while traversal/picking/UI remain.
- Source texture frames are a static atlas (animated texture frames not refreshed); `faceAlpha`/per-face transparency is not rendered; static `ClientLocAnim` models do not animate independently between world revisions.
- Terrain splat categories are heuristic (texture-id/color) at 128×128 and collapse special floors to grass/dirt/stone/wood. Water refraction is screen-space heuristic; no planar reflection, caustics, MSAA, cascade blending or day/night. Environment selection is coordinate-based.
- 2x supersampling and extra HDR/refraction targets raise client tracked memory (~80–110 MiB on occupied scenes at high preset).

## HD-2 / HD-3 history

- `npm test` (11 then 13 then 15 tests) and `npm run check` passed at earlier milestones.
- Native GLES3 Mesa shader validation passed for scene/depth/sky and was extended to post shaders.
- Manual Chrome captures verified default, sun-facing bloom, direct-render fallback (`EXT_color_buffer_float` stubbed null), six real scenes, toggle, context loss/restore and two simultaneous clients.
- Fixture stayed deterministic: 63,278 triangles, 103,329 vertices, 7 material batches.

Run `npm test` and `npm run check` after changes. Sandbox browser smoke requires Playwright/Chromium; client visual validation requires the local engine/content/client setup above (`npm run visual` after deploying the patched client). For device performance tests use hardware acceleration, not SwiftShader, and record device/driver, scene, canvas resolution, quality profile, FPS, CPU submission time, GPU timer if available, and memory. Report tracked bytes separately from full process/GPU memory.

## RLHD asset-first / native-resolution pass (2026-12-30)

- `npm test`: comprehensive suite passed (after HD-7 additions), including `test/assets.test.mjs` (module hash matches provenance manifest, licence allowlist excludes Fan Content/permission-only/project-only assets, all 32 layers decode with roughness and four themes map every material to a valid layer).
- `npm run check` and `npm run smoke` passed (`glError: 0`).
- Reproduced `python scripts/import-rlhd-assets.py <RLHD checkout>`; regenerated 32 layers / 64 payloads from 54 licensed source files with attribution/notices.
- Local-engine native captures at 1920x1253 backing: assets ready, 32 layers, 0 page errors; inspected Lumbridge castle/river/swamp, Varrock, Falador, Al Kharid and closeups. Environment classification is fixed and conditional seasonal profiles are skipped; Ultra tracked memory is ~168-184 MiB after shadow-cap. Character Phong refinement, object override lookup, conditional-environment filtering and point-light shader path were validated in the local Varrock capture (0 page errors, 32 layers, 184 MiB tracked Ultra); UI remains classic-resolution.


## HD-10 optimisation pass (2026-12-30)
- Disabled default Phong refinement on all presets; explicit user option remains (removes 4x dynamic geometry rebuild/upload and tessellation wobble).
- Adaptive internal resolution (0.62?1.0) based on measured frame interval; High shadow kernel reduced to 8 taps; SSAO deterministic 8-sample with tighter radius/range and no per-pixel noise; shadow PCF fixed rotation; FXAA weaker; dither removed; bloom 0.28; terrain/model micro-noise reduced.
- Lighting recalibrated: base exposure 0.90?0.92, ambient 0.62, sun diffuse 0.88, environment strength/colour clamps; local Varrock capture visually balanced with no excessive washout.
- Tests: 33/33 and syntax checks passed; local build + capture 0 page errors. NG deployment validated by build and guarded rollback backup.

## HD-11 native sharpness pass
- Adaptive resolution default off (fixed native world buffer at 1920x1253 for 1920x1080 capture with assets ready); opt-in checkbox enables adaptive scaling.
- Anti-alias default off; FXAA optional; UI pixel-nearest crisp; anisotropic filtering up to 16x; SSAO/FXAA no longer smear default High.
- Local Varrock capture: 0 page errors, 193.8k tris, 182.8 MiB Ultra, 1920x1253 internal reported by diagnostics.
- Source texture resolution audit: 44 sources 256x256, 8 sources 128x128, 2 sources 512x512; texture array target remains 256 (documented tradeoff for uniform GPU array memory/performance).


## HD-12 performance pass (2026-12-30)
- Hardware confirmed: `ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11)`, hardware acceleration true, `EXT_disjoint_timer_query_webgl2` available.
- Classic raster isolation: HD mode skips Pix3D triangle fills, ground/Model raster and face depth sorting; traversal, AABB/face entity picking, ground picking, UI/overlay isolation and bot nav-path paint remain. Measured Varrock Ultra: classic pass **2.77 ms** when rendered classically vs **0.26 ms** in HD mode (raster skipped).
- Dynamic geometry: animation-cycle fields removed from cache key, movement/yaw moved to per-mesh GPU transform. Varrock steady state: dynamic extraction **~0.15-0.5 ms**, 0 builds on motion/cycle changes (0-1 builds on animation-frame changes), GPU resource variants retained and reused.
- Static geometry: per-chunk 26x26 revision cache, incremental touched-chunk rebuild, loc/atlas/refinement invalidation; model conversion removes per-face array allocations. Full map rebuild remains a one-time load hitch (~220 ms static conversion + ~12 ms splat on this machine); unchanged chunks are reused on incremental updates.
- Renderer: removed per-frame uniform array/cascade allocations; GPU timer query polling; retained dynamic resource cleanup; added GPU name/hardware/diagnostics fields.
- Local RTX 4070 frame profile at Varrock Ultra: CPU frame ~1.9 ms, renderer submit ~0.2-0.5 ms, GPU timer typical ~1-4 ms (occasional map/upload/compile spikes), ~66 main draws / ~130 shadow draws, 32 asset layers, 0 page errors. The local NG harness draws at ~50-51 Hz because of its client loop cadence; frame cost has headroom under 16.6 ms.
- Validation checks: `npm test` **34/34** passed, `npm run check` passed, local click-to-walk moved player `(6976,6464)->(6976,6592)` with HD enabled/raster skipped, one targeted Varrock composition capture reviewed showing correctly transformed player/NPCs and preserved UI overlays.


## HD-13 critical interface fidelity fix (2026-12-30)
- Architecture: HD enhances only the 3D world. All interfaces (bank, inventory/equipment/shop/trade, context menus, chatbox, minimap, tabs, dialogue, tooltips, hitsplats, interface 3D models, fonts/borders, plugin/nav overlays) are produced by the original classic pipeline and never pass through HD lighting/shaders/post-processing.
- Fixed Model/Pix3D raster bypass reset: both flags reset immediately after `world.renderAll`, restoring software `ObjType.getSprite` icon generation and interface 3D model rendering for overlays.
- Fixed UI extraction of black/transparent interface pixels: skipped-world `areaGame` is initialized to a sentinel (`0x01000000`) that no classic colour uses; all UI writes including pure black now register as changed. Transparent areas remain transparent in the UI canvas so HD world shows through only where the original UI is transparent.
- Fixed compositing alignment: UI overlay canvas uses original 765x503 stage backing and CSS grid with pixelated scaling; extracted 512x334 areaGame UI is drawn at (4,4), matching original classic canvas placement.
- Equal-state validation against local engine: inventory interface populated via `give coins/logs/shrimp/bones/feathers` and `openmain inventory` shows all item icons and quantities identically in HD and classic; `openmain bank_main` bank interface opaque/identical; right-click world context menu interior pixel diff **0**; character-design interface 3D player model rendered correctly; chatbox/side/minimap remain original classic canvas output.
- Performance preserved: Varrock Ultra HD classic pass ~0.29 ms (classic ~2.66 ms), dynamic ~0.4 ms, UI ~0.34 ms, CPU frame ~1.9 ms, 34/34 tests passing.
