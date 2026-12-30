# Handoff to DeepSeek — rs2b2t-HD

## Mission and current milestone

Start with the HD-2 foundation in this repository. The final goal is an original lightweight graphics add-on with quality comparable to 117HD, not a clone of its renderer or assets. This is an engineering starting point, not a production-ready plugin. The project owner wants small, reviewable increments, measurable improvements and clean handoffs.

**NG = rs2b0t = rs2b2t.** These are the same client/codebase, not three different adapters. Source is https://github.com/rs2b2t/rs2b0t; project is https://github.com/36y/rs2b2t-HD. RLHD is a reference: https://github.com/117HD/RLHD. Preserve the client-host boundary. Headless BlackBox must not load graphics.

## Progress since HD-2 (2026-12-30)

- Browser validation passed: sandbox `npm run smoke` on Playwright headless Chromium/SwiftShader, plus manual Chrome captures including sun view and forced direct-render fallback. Details in `docs/validation.md`.
- First visual pass landed: world-space sky/sun, procedural bump normals, improved water reflections, texel-snapped rotated-disk shadow PCF, and optional HDR bloom/ACES post-processing with direct fallback (`bloom` config field added to presets and sandbox).
- **HD-3 thin adapter landed and validated against real local RuneScape scenes** (LostCityRS revision-289 engine/content, rs2b0t client `1e29d57`, headless Chrome/SwiftShader): terrain/walls/decor/scenery/dynamic entities extracted, client palette/texture atlas conversion, camera/projection parity, static/dynamic GPU resource retention, software fallback + picking retained, F8/button toggle, context-loss recovery, two simultaneous clients. See `docs/validation.md` and `docs/rs2b0t-integration.md`.
- Renderer contract extended incrementally: optional `uvs`/`textureId`/`alphaTest`/`cullBack`, `Scene.textures`, and `setDynamic(meshes)` retained dynamic snapshot.
- Visual follow-up landed: depth-based SSAO in the HDR composite (`ssao` config, high/ultra), texture-ID material classification (stone/wood/foliage/metal/water) and procedural water mapping for water floor textures, preserving original albedo. Cascaded shadow maps (2 layers high, 3 ultra) added via a depth texture array with per-cascade frustum fitting/culling.
- **HD-4 visual fidelity pass landed** (`deb43b6` + water-refraction follow-up): original runtime-generated tileable HD detail textures (albedo/normal/roughness), splat-mapped terrain and water masks, smooth model normals, warm sun/fog/ambient environment profiles, world-space macro variation, improved sky/fog/water shading, screen-space water refraction + shoreline foam, anisotropic filtering/mipmaps, FXAA/composite grading and 2x supersampling in the client adapter. Fixed-camera comparison tool `scripts/rs2b0t-visual.mjs` established iterative screenshot comparisons (baseline vs pass captures in gitignored `artifacts/`).
- Still pending: picking extraction (classic pass still runs in HD), dirty-chunk static updates, animated source texture refresh, per-face alpha, planar/full scene reflections, true MSAA/cascade blending, day/night and point lights, real-GPU benchmarks and production-server validation.

- **RLHD asset-first and native-resolution pass landed**: audited RLHD commit `7084736` (see `docs/rlhd-audit.md`), added reproducible `scripts/import-rlhd-assets.py`, embedded 31 material layers / 62 payloads from 52 licensed source files into `src/material-assets.mjs`, lazy browser decoder `src/material-library.mjs`, theme material/water integration, static untextured model material inference, and native-resolution canvas + in-world UI overlay adapter (`bridge.mjs`, install hooks). Added tests; later passes supersede the listed gaps.
- Still pending: picking extraction (classic pass still runs in HD), dirty-chunk static updates, animated source texture refresh, per-face alpha, planar/full scene reflections, true MSAA/cascade blending, day/night and point lights, real-GPU benchmarks and production-server validation.

- **HD-6 environment, compatibility and memory pass**: imported all 225 RLHD environment profiles, 119 non-conditional coordinate/plane-mapped area boxes, 9 converted sky presets and 32 material layers (54 source files / 64 payloads); added `src/environment-library.mjs` (fixes Tutorial Island/Draynor swamp misclassification) and `src/compat.mjs` + `src/compat-assets.mjs`/`src/compat-manual.mjs` (normalized-name + geometry-fingerprint scoring, semantic material mapping, manual overrides; 409 semantic material names, 1,229 NPC override names, object override index in `assets/rlhd/compatibility.json`). Dynamic actors now get stronger crease smoothing plus conservative fabric/leather detail inference and verified NPC name overrides; Ultra shadow cap 2048/3 cuts memory. Remaining: sky/day controller, point lights, static object override verification, crisp UI, real-GPU benchmarks.

- **HD-7 object overrides + character refinement**: runtime compact-index lookup for ~19.7k semantic RLHD object override names via the patched client `LocType` hook, NPC override lookup, Phong-tessellated dynamic character refinement (`modelRefinement` bridge setting; auto on High/Ultra, off on Medium/Low/Multi-client) preserving hard edges and flatNormals overrides, natural-rock layer (`rock_smooth`, 32 layers), and seasonal/conditional environment profiles excluded from automatic area lookup.

- **HD-8 point lights and model-override breadth**: generated compact runtime object override index (19,724 semantic names) and wired `LocType` name resolution into static world rendering; 1,203 coordinate-based RLHD lights imported into a spatial grid and rendered as up to 8 flickering local lights (`setPointLights`), with 1,915 object-keyed lights retained as metadata for future object mapping; added conditional-environment filtering, dynamic Phong refinement, regression tests for asset-module hashes and point-light/material-library lifecycle. Local Varrock capture: 0 page errors, 32 layers, 184 MiB tracked at Ultra.

- **HD-9 rendering batch**: in-client HD settings panel (HD toggle, quality, resolution scale, enhanced model geometry, diagnostics) with event isolation; object-keyed RLHD light templates (2,126 templates / 1,546 names) emitted from live named locs and merged with coordinate lights; bounded static model Phong refinement (+60k-face budget, max 100-face models); lazy refraction render targets; high-quality interface upscaling; seasonal environment filtering and static/scene correctness fixes. NG deployment is handled through explicit backup/rollback installer targeting the confirmed existing `rs2b0t-ng` client only.

- **Existing NG client deployment**: confirmed target `C:\Users\TFH\Documents\rs2b2tdev\rs2b0t-ng` (package `rs2b0t`, target `proxy`); deployed HD-9 through `scripts/deploy-ng.mjs` with full source/out backup under `C:\Users\TFH\Documents\rs2b2tdev\rs2b0t-ng-hd-backups\`. NG modifications are limited to `src/hd/`, the two installer hooks in `Client.ts`/`World.ts`, and rebuilt `out/`. Rollback is one command; accounts/settings/plugins/automation untouched. No separate playable client or launcher was created.
- **Local integration validation**: login, HD activation (32 layers), settings panel, F8 classic/HD toggle, click-to-walk movement, camera rotation, inventory/equipment tab switching and zero page errors verified against the local dev engine with the same HD build. Combat was not fully automated because the local dev server had no reachable target in the test scene; needs a manual NG/live check.

- **HD-10 performance/artifact/lighting fix**: default Phong model refinement disabled (kept as user option to avoid per-frame 4x dynamic geometry upload); High shadows use 8-tap clean PCF and adaptive internal resolution scales down to 0.62 when frame interval exceeds 24 ms and recovers toward 1.0 when fast; removed per-pixel shadow/SSAO jitter and final dither grain; SSAO radius/bias/range tightened and attenuated; FXAA threshold raised and span reduced; terrain micro-noise and model detail normal strength reduced; bloom lowered; exposure/ambient/sunlight rebalanced (temperate exposure 0.92, ambient .62, sun diffuse .88) and environment profiles clamped to prevent blue/overexposed casts. Local Varrock capture: 0 page errors, 193k tris, 183 MiB Ultra; visually darker/natural with clean silhouettes. Deployed to confirmed NG via guarded deploy script.

- **HD-11 native clarity pass**: adaptive internal resolution is now opt-in (default off), so internal buffer stays at exact native resolution ? DPR ? user scale; diagnostics always show internal resolution; anti-alias setting added (default `off` for crisp pixels, optional `fxaa`; MSAA scaffolding investigated but not exposed); UI overlay back to crisp nearest-neighbor scaling; anisotropy raised to hardware max up to 16x; dynamic edge smoothing tightened (.42/.66) to preserve silhouettes; terrain texture resampling audit confirms 44/54 sources native 256px, 8 native 128px, 2 native 512px (downscaled to 256 texture array); SSAO cleaned/high default off in presets, FXAA off by default. Fixed-native Ultra default; adaptive resolution checkbox in HD settings.

## Do first

1. Run `npm test` and `npm run check`. No dependency installation is necessary for these.
2. Launch the offline lab with `npm start` and open http://127.0.0.1:4173 in a WebGL 2 browser. Run `npm run smoke` after installing optional Playwright/Chromium if available. Inspect the original landscape for proper orientation, shadow acne, bias, material shimmer, water sorting and fog. Record a screenshot and basic metrics privately for comparison.
3. For client work, run `node scripts/install-rs2b0t.mjs /path/to/rs2b0t`, build `bun run build:bot` against the local engine, and repeat the real-scene/context-loss/toggle checks. Use `npm run visual` (Playwright + local engine) for fixed-camera comparison captures. Read `docs/validation.md`, `docs/architecture.md`, `src/contract.d.mts` and `docs/rs2b0t-integration.md` before modifying client code.
4. If browser validation fails, fix the renderer foundation before further client work. Do not assert that the visual target is achieved just because shaders compile.

## Prioritized milestones

| Milestone | Outcome | Gate |
|---|---|---|
| HD-1 | Read-only architecture investigation | Completed source audit; no runtime evidence |
| HD-2 | Original renderer vertical slice (this repository) | Offline tests, actual shader/browser validation where possible, deterministic scene, lifecycle and no external dependencies |
| HD-3 | Thin adapter for the single client | Local capture/replay, projection and terrain/static model parity, UI/input/picking and classic fallback |
| HD-4 | Visual parity foundations | Original normals, lighting, environment profiles, model color/texture mapping and animation; compare authorized captures |
| HD-5 | Advanced materials/lighting | Terrain blending, asset-provenance-aware texture support, improved water, indoor lights, better shadow filtering/cascades, optional AO and color grading |
| HD-6 | Performance and release | Incremental updates, instancing, LOD, measured multi-client budgets, loader/package, compatibility and recovery checks |

## Critical non-goals for the next PR

No game login, network or automation code changes; no headless overhead; no port of RuneLite; no copying game/RLHD assets, scenes or shaders; no heavyweight engine; no fake performance numbers. Do not assume support for game cache texture materials, bone animation, priority-sorted transparent faces or interface composition just because the fixture renders.

## Decisions to preserve or revisit explicitly

- Native ESM JavaScript with TypeScript declarations was chosen to make this initial sandbox run directly without a build step. The contract can remain stable if a TypeScript compilation pipeline is added later.
- Renderer API v1 uses immutable typed arrays, stable IDs and revisions, Y-up world-space triangles and linear RGB. Scene snapshots are complete, not delta streams. Incremental commands and transforms should be designed against real client captures, not guessed.
- One WebGL 2 canvas per enabled visual client; no background loop in renderer; host controls redraw and classic fallback.
- Initial mesh and shadow budget limits are safeguards, not target-device performance guarantees. Measure first, tune afterward.
- Single directional shadow map, procedural triplanar-style variation and approximate water are deliberate alpha tradeoffs; no PBR/texture loader or true reflection/refraction yet.
- Rendering and UI are distinct from simulation. Pick the adapter/compositor based on evidence from upstream source and local authorized tests.

## Suggested prompt for the next coding agent

> Continue the rs2b2t-HD standalone renderer from the existing HD-2 foundation. Read HANDOFF.md and docs/validation.md first. Run the existing tests and confirm actual browser rendering; fix concrete regressions only. Then design and implement a small HD-3 adapter for rs2b0t (NG/rs2b2t is the same client). Start from a local authorized scene capture and verify camera, terrain, static-model and picking parity without modifying networking or automation. Keep the classic rendering path and require a user-controlled enable/disable. Use original shaders, do not copy 117HD or game assets. Measure performance with real benchmarks and maintain one adapter. Report exact tests run and distinguish offline from live-client validation.
