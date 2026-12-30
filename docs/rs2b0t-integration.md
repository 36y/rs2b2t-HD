# HD-3: One rs2b0t / rs2b2t / NG adapter

NG, rs2b0t and rs2b2t are names for the same client, as confirmed by the project owner. Maintain one adapter; no separate NG port.

## HD-3 status (implemented, validated against a local engine)

The thin adapter is implemented in `src/rs2b0t/` and installed with:

```sh
node scripts/install-rs2b0t.mjs /path/to/rs2b0t
```

It copies the renderer/contract and adapter into `<client>/src/hd/` and applies two small source patches:

- `Client.ts`: imports `attachHdAdapter`, calls `beforeWorldRender` immediately before `world.renderAll(...)` and `afterWorldRender` with the client world, `areaGame` pixel map, roof level and `Pix3D` immediately after it and before `world.removeSprites()`. No simulation, input, network or automation code changes.
- `World.ts`: adds a `revision` counter plus per-chunk revision counters bumped by static scene mutators (`resetMap`, ground/wall/decor/object/scenery/loc mutations), and a `hdSkipRaster` flag honoured by `World.renderAll`/`Model` for software-raster bypass while keeping picking traversal.
- `Model.ts` / `Pix3D.ts`: `hdSkipRaster` fast paths skip face projection/rasterisation when not under the mouse and no-op the three classic software triangle fillers; AABB/face picking and ground picking still run.

The adapter is validated against a local LostCityRS revision-289 engine/content pair and a login test account in both headless SwiftShader (correctness) and hardware Chromium/ANGLE/D3D11 (NVIDIA RTX 4070 profiling); details and metrics are in [validation.md](validation.md). It does **not** require bundling game assets: textures, models and palettes come from the running client at runtime.

### What is covered

- Terrain (QuickGround/Ground), walls/wall decor, ground decor, ground objects, scenery sprites and dynamic entities (players, NPCs, projectiles, spot anims) extracted from the loaded client scene.
- Client palette colors (16-bit HSL through `Pix3D.colourTable`) converted to linear RGB; model/texture-face thresholds; original 64×64 Pix8 textures packed into a linear RGBA atlas with transparent-texel cutouts.
- Texture IDs classified into renderer materials (stone/wood/foliage/metal/water) so textured surfaces keep original albedo but gain detail normal/roughness/specular response; static untextured World faces get palette-color material inference (wood/stone/plaster/foliage) while dynamic actors remain plain; water overlay textures route to the animated water material.
- HD visual pass: 32-layer imported 117HD/RLHD material pack (albedo/normal/roughness texture arrays, embedded attribution/licence manifest) with procedural fallback; `terrain-splat-*` and `water-splat-*` masks per level; crease-aware smooth model normals; world-space macro variation; 16x anisotropic filtering/mipmaps; FXAA and composite color grading; native-resolution world canvas presented directly over the client world rectangle (no 512x334 readback/upscale).
- Water pass uses a copied scene color/depth target for screen-space refraction, Fresnel sky reflection, sun glints and shoreline foam; direct-render fallback keeps the simpler sky-reflection path.
- Regional environment profiles (temperate, desert, swamp, north) adjust sun/fog/ambient colors and exposure from world coordinates.
- Client camera, yaw/pitch and 512×334 projection mapped to the renderer; coordinate handedness matched to classic orientation (Y and Z flipped; proper rotation, not a mirror).
- Stable static chunk IDs plus revision caching per 26x26 chunk; only touched chunks (and neighbours for multi-tile objects) are re-extracted, atlas/loc/refinement changes invalidate the cache. Dynamic entities use cached local geometry, animation-cycle-insensitive keys and per-mesh GPU translation/yaw transforms; movement/yaw changes update transforms without remeshing or reuploading, changed animation frames build/upload a new cached variant, and recently used variants are retained then reaped.
- `ssao` enabled on high/ultra presets with a depth texture from the HDR scene target; the composite applies it before bloom/tonemapping.
- Cascaded shadow maps (2 layers on high, 3 on ultra; 2D depth array, geometric splits, per-cascade frustum culling) replace the single-map path.
- Software rasterisation is skipped only for the 3D world pass, while traversal, picking, entity overlays, bot/plugin overlays and instant fallback remain. `Model.hdSkipRaster`/`Pix3D.hdSkipRaster` reset immediately after `world.renderAll` so interface sprites (`ObjType.getSprite`) and interface 3D models use the original software renderer. UI overlays are captured from classic `areaGame` over a sentinel (so black/alpha UI pixels are retained) and drawn onto a 765x503 UI canvas at (4,4), preserving the original stage grid and pixelated scaling. HD only changes pixels where original interfaces were transparent (revealing HD world), so bank, inventory, equipment, menus, chatbox, minimap, dialogue and plugins keep original NG appearance.
- Diagnostics report GPU name/hardware flag, GPU timer-query ms, CPU frame ms, renderer submit ms, classic-pass ms, static/dynamic/UI ms, draw calls/shadows, heap and tracked GPU bytes.
- Toggle: bottom-left button, F8 key, `?hd=0` query or `window.__hdClient.enable()/disable()`. Disable destroys the client renderer and releases its WebGL context; enable recreates it. Context loss falls back to classic and recovers on restore.
- One renderer/offscreen canvas per client instance; two simultaneous clients were validated independently.

### Known limitations / next increments

- HD mode still performs classic scene traversal/visibility/picking and UI overlay generation because picking and overlays share those structures; software triangle rasterisation and model projection/sorting are skipped, cutting the measured classic pass from ~2.8 ms to ~0.25 ms on local hardware. Full map resets still rebuild all chunks once (~220 ms static conversion hitch during map load); small in-place tile updates rebuild only touched chunks.
- Animated classic source texture frames are not refreshed into the HD atlas, and per-face `faceAlpha` remains unsupported.
- Textures are a static atlas; animated texture frames (e.g. `Client.textureRunAnims`) do not refresh yet. Per-face alpha (`faceAlpha`) is ignored, and animated static `ClientLocAnim` scenery only updates when the world changes.
- Terrain splat masks classify tiles heuristically from texture IDs and perceptual palette colors, then blur at 128x128; special floors (e.g. painted/patterned tiles) collapse to the nearest grass/dirt/stone/wood category. Model detail is projected in world space rather than true tangent-space UVs; classic texture UV approximation is unchanged.
- SSAO is single-pass depth-only. Water refraction is a screen-space distortion of the copied opaque scene with heuristic absorption/shore masks (no planar reflection/refraction of full scene geometry, no caustics); cascade splits use a hard transition without blending. Regional environment profiles are coordinate-tested heuristics, not map/area metadata.
- The native-resolution scene plus HDR/refraction/shadow targets uses ~118-184 MiB at Ultra depending on scene after capping ultra shadows at 2048/3 cascades; multi-client uses reduced resolution and 1024/1 shadows. Local hardware profiling is documented in validation.md; live production NG profiling remains outstanding.
- Local hardware profiling used NVIDIA RTX 4070 via ANGLE/D3D11 and the local revision-289 engine/content; production/live NG profiling, audio and full automated input/picking regression are still to be measured.

## Source audit anchors

Upstream: https://github.com/rs2b2t/rs2b0t (HD-1 source audit tree `f2836a5394dd0080d00ed37ff66c5cdf3709e051`; re-check current source before patching).

| Source | Integration concern |
|---|---|
| `src/client/dash3d/World.ts` (`renderAll`, approximately lines 947–1040 at audited version) | Camera, visible tile traversal, terrain rendering and ground picking are coupled. Capture frame/scene state without breaking picking. |
| `src/client/dash3d/Model.ts` (`worldRender` roughly lines 1730–1790; `render3`) | Pre-projection model vertices, faces, palette colors, alpha, priorities, texture mapping and model selection. GPU must receive world geometry, not projected scanlines. |
| `src/client/dash3d/ModelSource.ts` | Animated temporary model instances can be reused/mutated; never retain unstable arrays without an ownership strategy. |
| `src/client/dash3d/Ground.ts`, `QuickGround.ts`, `AnimFrame.ts` | Tile representation and model animation input. |
| `src/client/dash3d/Pix3D.ts`, `src/client/graphics/Pix2D.ts` | Classic software drawing, colors, clipping, and texture sampling. Preserve these for fallback and needed UI/picking. |
| `src/client/graphics/PixMap.ts`, `Canvas.ts`, `GameShell.ts` | Existing canvas has a 2D context; pixel maps are opaque. Simply placing a WebGL canvas behind it will hide the scene. UI compositing, resize, event handling and timing require care. |

## Implement in order

1. Build a read-only scene capture path from a local, authorized test scene. Normalize axes, winding, tile units, camera projection, and palette colors. Compare fixed views and picked entities with the classic renderer. Do not fetch or bundle copyrighted game assets; use user-supplied/local authorized content at runtime only.
2. Convert terrain and static model geometry into spatially chunked immutable snapshots, material IDs and revisioned resource IDs. Preserve the host's color/texture semantics, classify water explicitly, generate normals where needed, and keep a unit conversion test.
3. For a controlled local client test, create a dedicated HD canvas and define compositing with the existing UI. Preserve the original input/event target and coordinate system. Keep the classic draw path active until known-correct; do not hijack `getContext` on the existing 2D canvas. Do not alter the main game simulation or socket code.
4. Bridge viewport pixel size, camera, visibility, pause/resume and rendering at the client redraw boundary. Do not change script or simulation tick cadence. Capture errors, and fall back to classic rendering on context loss, unsupported graphics, or a disable request. Avoid drawing both paths indefinitely once parity is established.
5. Add animation revisions and transparent face order only after static terrain/model parity. The v1 contract intentionally lacks per-face priority, texture UVs, animated transforms and streaming buffer update APIs; agree a compatible extension after proof of need.
6. Design a plugin loader + settings toggle and compatibility negotiation from `manifest.json`. The manifest is descriptive only; no compatible client loader exists yet.

## Acceptance gates

- Static geometry renders with no axis flip, misplaced object or camera mismatch in authorized local captures.
- Terrain/model picking, mouse coordinates, overlays, inventory/chat and menus behave identically with HD disabled and enabled.
- Context loss and disable restore the classic renderer without requiring logout (where host implementation permits), and stop HD GPU work.
- No client changes outside rendering-facing integration. No impact on automation, networking, input semantics, or BlackBox.
- Demonstrate measured performance and memory with one and multiple clients; report device, resolution, preset, scene and methodology. Do not claim parity from the offline fixture.
