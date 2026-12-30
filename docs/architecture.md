# Renderer architecture decisions

## Offline sandbox preview

The original synthetic offline fixture rendered by the standalone sandbox (`npm start`); no game account, cache or network is used. This preview is kept in developer documentation rather than the README hero gallery.

![Offline sandbox preview](preview.png)

*Original procedural fixture, offline WebGL 2 sandbox ? not a live game screenshot.*


## Standalone API, not game logic

API v1 takes a complete snapshot with stable mesh IDs and optional revisions. The host owns typed arrays and should treat each submitted revision as immutable. Unchanged meshes retain their GPU buffers; changed or omitted meshes are replaced or freed. The renderer retains the latest snapshot for graphics context restoration. The host is responsible for scheduling renders and deciding when to forward changed geometry.

The scene uses a right-handed coordinate system, Y up, linear RGB colors, triangle indices and consistent CCW winding. Normalize client units at the adapter boundary (tile width maps to one world unit). Geometry carries normals and vertex colors, with optional UVs/textures, splat UVs/maps, per-mesh transform (`[tx,ty,tz,sinYaw,cosYaw]` for dynamic actors), alpha-test, backface culling, opacity and material selection. Point lights (up to 8), detail-material arrays, environment colors and HDR post settings are part of the renderer configuration. Skinning/bone animation is not implemented in the renderer; dynamic animation frames are rebuilt in the adapter and cached.

```js
import { HdRenderer, API_VERSION } from 'rs2b2t-hd';
const renderer = new HdRenderer(dedicatedHdCanvas, { quality: 'high' });
renderer.resize(drawingBufferWidth, drawingBufferHeight);
renderer.setScene({ apiVersion: API_VERSION, meshes: hostMeshSnapshot });
// host redraw loop (time in seconds)
renderer.render({ position: [5, 8, 12], target: [0, 0, 0], fov: Math.PI / 3 }, elapsedSeconds);
// host disable path
renderer.destroy();
```

`setScene` is a structural boundary, never call it every frame for static geometry. `setDynamic(meshes)` is the bounded per-frame companion: meshes retained by ID/revision over the static scene, with unchanged dynamic entities skipped on upload and removed IDs freed. Like `setScene`, it validates arrays and indices at submission, so callers should keep only visible dynamic entities in the snapshot.

The v1 contract also carries optional texture support: `Scene.textures` supplies linear RGBA8 payloads, and a mesh may reference one with `textureId` plus per-vertex `uvs`, optional `alphaTest` cutout discard and optional `cullBack` classic clockwise-front culling. Meshes may additionally reference a splat map with `splatTextureId`/`splatUvs` for terrain or water masking. Config includes environment colors (`sunColor`, `fogColor`, `ambientSkyColor`, `ambientGroundColor`) alongside sun direction, exposure and fog density. Geometry buffers remain immutable per revision; dynamic entities copy any temporary client model scratch into owned typed arrays before submission. Materials are `plain`, `terrain`, `stone`, `wood`, `foliage`, `water`, `metal`, `bark`, `fabric`, `leather`, `plaster`, `roof` and `glass`; static untextured world faces are classified into stone/wood/plaster/foliage detail materials by palette color, while dynamic actors stay plain.

## Why this stack

The client is TypeScript-based, with a browser-style canvas and software rasterizer. WebGL 2 and GLSL ES 3.00 are a direct fit. Native JavaScript ES modules with TypeScript declarations make this alpha runnable in a browser without an install/build step. If maintainers prefer fully typed source, convert individual modules to TypeScript with an explicit compilation/export pipeline rather than changing the API or introducing a large framework.

Separate backend from scene and contract. Future WebGPU work should implement the same host-facing API, not tie the client to a specific graphics backend.

## Passes

1. Cascaded directional orthographic depth shadow maps (1–3 layers in a `TEXTURE_2D_ARRAY`, configured by `shadowCascades`; geometric view-depth splits) with tight light-space frustum fitting, rotated-disk PCF sampling and per-cascade culling. Shadow geometry is drawn double-sided.
2. World-direction-based sky/sun gradient and depth-tested opaque geometry. When the imported RLHD material library is ready (`src/material-library.mjs`, 32 texture arrays), materials sample those layers instead of the procedural fallback arrays; splat-mapped terrain blends grass/dirt/stone/wood detail textures seamlessly, and textured models receive triplanar detail normal/roughness modulation while keeping their source albedo. Textured meshes sample the bound scene texture with optional alpha cutout; meshes marked `cullBack` use CCW-front backface culling.
3. Transparent mesh draws, sorted by mesh bounds center.
4. Water pass (HDR path): non-water opaque/transparent scene state is blitted to a refraction color/depth copy; water meshes then sample scrolled detail normals, sky Fresnel reflection, sun glint, shore/depth splat masks for foam and absorption, and screen-space refraction from the copied scene. Direct fallback keeps the single-pass sky reflection approximation.
5. When `EXT_color_buffer_float` is available, the scene renders to an RGBA16F target with a sampleable depth texture. Bloom is extracted and blurred at half resolution; a composite pass applies FXAA, depth-based screen-space ambient occlusion (`ssao`), bloom (`bloom`), ACES tone mapping, subtle shadow/highlight color grading and dithering. Without float render targets the scene renders directly with in-shader tone mapping and gamma (no SSAO/bloom/refraction). The client adapter presents the world WebGL canvas over the client world rectangle at its native resolution (no readback into the 512x334 surface). The classic surface remains the picking/fallback/UI source. In HD mode the world software raster pass is skipped, but `Model`/`Pix3D` raster flags are reset immediately after `world.renderAll` so interface icons (`ObjType.getSprite`) and interface 3D models render via the original pipeline. UI extraction uses a sentinel background and a 765x503 overlay canvas at `(4,4)` with pixelated scaling to match original NG placement; transparent UI areas reveal the HD world. The classic traversal/picking/visibility pass still runs and is intentionally preserved.

No real-time ray tracing, light probes, volumetric fog, planar reflected/refracted scene geometry, cascaded shadow blending or physically based texture pipeline is claimed.

## Performance design and measurement

- All rendering is explicit; no renderer-owned timers, background workers or network requests.
- Static resources use one interleaved vertex buffer and index buffer per mesh. CPU interleaving occurs on upload only. Mesh-level culling is most useful when the game adapter chunks geometry spatially (not one huge batch per material).
- Limits bound submitted geometry, mesh count, shadow resolution, canvas dimensions and draw distance. These are conservative guardrails, not measured hardware budgets.
- `gpuBytes` estimates tracked vertex/index, texture, detail, shadow and post-processing target resources (including the HDR scene, refraction copy and bloom targets); it does not include browser-managed framebuffer allocations or driver overhead. `cpuMs` measures CPU submission, not elapsed GPU execution. `triangles` and `drawCalls` report scene pass work; shadow draws have a separate counter, and fullscreen post/refraction copy passes are not counted.
- Quality changes may reallocate the shadow texture; resize reallocates post/refraction targets (if active) and the canvas backing store. Peak transient usage during reuploads can exceed steady-state tracked bytes. Native adapter scenes use a full-resolution 1920x1253 world canvas for a 1920x1080 screenshot; the imported material arrays cost ~30 MB and shared per renderer (procedural fallback ~1.8 MB). The host should avoid rapid toggles and unbounded per-frame scene revisions.

## rs2b0t adapter

`src/rs2b0t/` is client-agnostic JavaScript that talks to duck-typed client objects. `scripts/install-rs2b0t.mjs` copies `src/` into an rs2b0t checkout as `src/hd/` and adds minimal idempotent hooks: `beforeWorldRender`/`afterWorldRender` around `world.renderAll`, raster-flag resets after the world pass, `afterGameOverlays` before `areaGame.draw(4,4)`, `afterClientFrame` in `mainredraw`, and `World` revision/per-chunk counters so static snapshots cache/rebuild incrementally. `Model.ts`/`Pix3D.ts` receive `hdSkipRaster` fast paths that are disabled again before any interface/overlay rendering.

- `camera.mjs` converts the client's 128-units-per-tile, negative-Y-altitude camera and 512×334 software projection into the renderer's Y-up right-handed camera (Y and Z flipped to preserve handedness/orientation).
- `textures.mjs` packs the client's decoded Pix8 textures into a 512×512 linear RGBA atlas and preserves zero-texel transparency as alpha cutout.
- `collector.mjs` chunks static terrain (QuickGround/Ground), walls, decor, ground decor/objects and scenery into per-material/per-chunk meshes, with stable IDs and palette/texture conversion. Ground tiles route to splat-mapped terrain/water builders and the collector generates `terrain-splat-*` (grass/dirt/stone/wood weights) and `water-splat-*` (shore/depth masks, BFS distance-to-land) maps per level. Texture IDs map to renderer materials (stone/wood/foliage/metal/water) so textured surfaces keep their original albedo while gaining detail normal/roughness/specular response; static untextured model faces get palette-color material inference (bark/wood/stone/plaster/foliage) and crease-aware smoothing. Dynamic entities are extracted per entity with cached signatures and revisions; only changed entities upload.
- `bridge.mjs` owns one native-resolution WebGL 2 world canvas and a transparent full-stage UI overlay canvas per client; it lazily loads the imported material library, keeps the classic surface underneath for picking/fallback and UI panels, and isolates in-world UI by diffing the classic `areaGame` against a sentinel-filled skipped-world background (`afterGameOverlays`). Extracted pixels are drawn onto a 765x503 overlay canvas at `(4,4)` with pixelated scaling, preserving original NG interface pixels (including black/alpha UI) and leaving non-UI pixels transparent over the HD world. It selects regional environment profiles and exposes F8/button toggle, pause/config API, context-loss handling and the diagnostics panel.

`environment-library.mjs` resolves RLHD environment AABBs by player world tile/plane with a climate fallback and converts ambient/directional/fog values conservatively; `compat.mjs` provides normalized-name, geometry-fingerprint, semantic-material and manual-override matching for cross-revision assets; `light-library.mjs` grids 1,203 coordinate RLHD lights plus 2,126 object-keyed RLHD light templates (1,546 names) emitted from named world locs and uploads up to 8 nearby point lights (`setPointLights`). Static small-model Phong refinement is optional/budgeted to 60k faces and disabled by default; refraction targets allocate lazily on first visible water; the in-client panel exposes HD settings and diagnostics. Dynamic actors use optional Phong refinement and stronger crease smoothing plus inferred fabric/leather materials, cached local geometry and per-mesh GPU translation/yaw transforms; animation-frame variants are retained/reaped. Static scene extraction caches 26x26 chunks by revision and rebuilds only touched chunks (plus neighbours); atlas/loc/refinement changes invalidate caches. Ultra shadows are capped at 2048/3 cascades.

The classic traversal/picking pass still runs every frame in HD mode, but software triangle rasterisation/projection/sorting is skipped for the world. On local RTX 4070 Varrock Ultra the classic pass measured ~0.26-0.30 ms in HD vs ~2.7 ms in classic; CPU frame ~1.9-2.5 ms, GPU timer ~1-4 ms typical. Diagnostics include GPU name/hardware flag, GPU timer query, CPU frame, renderer submit, classic/dynamic/static/UI ms, draw calls, heap and tracked GPU bytes. Full map resets still rebuild all static chunks once (~0.22-0.29 s conversion hitch + ~12-18 ms splat); incremental updates reuse cached chunks. `scripts/profile-scene.mjs` (`npm run profile`) collects hardware metrics. Remaining measurement work: production NG live profiling, multi-client hardware budgets and 95th percentile frame-time capture. Do not infer performance from SwiftShader.

## Failure boundaries

A dedicated canvas is required. If WebGL 2 initialization or shader compilation fails, the host should retain/fall back to the classic renderer. Graphics loss handling caches CPU scene references and rebuilds GPU resources on restore; the adapter must make the classic renderer available during recovery. On disable call `destroy()`, detach/hide the HD canvas and resume classic drawing. Do not load this module in BlackBox.
