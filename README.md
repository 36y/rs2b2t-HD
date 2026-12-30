# rs2b2t-HD

**HD-2 foundation · 0.1.0-alpha.1**

An independent, lightweight HD rendering engine for the rs2b2t / rs2b0t / NG client (the same client codebase). The long-term aim is the visual quality and configurability associated with 117HD, while keeping its own renderer, original artwork and assets, and simple client integration.

This is an early foundation, not a finished client plugin or a claim of feature parity. The included landscape is an original synthetic development fixture, not a game map. No game account, cache, network connection, or client modification is needed for development.

![Original synthetic scene preview from the offline WebGL 2 sandbox](docs/preview.png)

*Offline sandbox capture of the original synthetic fixture, not a live in-game screenshot.*

## Quick start

Requires Node.js 20+ and a browser with WebGL 2. There are no runtime package dependencies, bundler, or external asset downloads.

```sh
git clone https://github.com/36y/rs2b2t-HD.git
cd rs2b2t-HD
npm start
```

Open **http://127.0.0.1:4173**. Drag to orbit the camera, scroll to zoom, and change the graphics preset and effects. For the offline checks:

```sh
npm test
npm run check
```

Optional browser smoke (requires a local Chromium installation; the software renderer is useful for correctness, not GPU performance):

```sh
npm install --no-save playwright
npx playwright install chromium
npm run smoke
```

### rs2b0t / rs2b2t client adapter

Install the renderer and the minimal client hooks into an rs2b0t checkout, then rebuild and deploy the bot client with its normal tools:

```sh
node scripts/install-rs2b0t.mjs /path/to/rs2b0t
cd /path/to/rs2b0t
bun run build:bot
```

The adapter keeps a dedicated native-resolution WebGL 2 world canvas and transparent UI overlay per client, extracts terrain, walls, decor, scenery and dynamic entity models from the loaded scene, and presents directly over the game area. In HD mode the classic software rasterisation, face projection/sorting and texture animation pass are skipped while scene traversal, ground/entity picking, UI and bot/plugin overlays remain active for input and instant fallback. Static geometry/material chunks and dynamic local geometry are cached; dynamic movement/yaw is applied by per-mesh GPU transforms instead of rebuilding meshes. Toggle HD with the bottom-left button or **F8**; use `?hd=0` to start in classic mode. `window.__hdClient` exposes `enable()`, `disable()`, `toggle()`, `stats` and `renderer` for diagnostics. See [integration notes](docs/rs2b0t-integration.md) and [validation](docs/validation.md) for the validated client revision and current limitations.

## What's in this foundation

- Standalone WebGL 2 renderer with a versioned scene contract and TypeScript declarations, no dependency on client internals.
- Original GLSL ES 3.00 shaders: world-space sky and sun, warm sunlight, ambient sky/ground fill, cascaded texel-stable soft shadow PCF, depth-aware sun-tinted fog, physically-inspired Fresnel specular, foliage translucency and exposure/color grading.
- Imported 117HD/RLHD material pack (32 layers; 54 licensed source textures, attribution in `assets/rlhd/`), RLHD environment/area profiles, 1,203 coordinate lights plus 2,126 object-keyed light templates, converted sky metadata and name-indexed model overrides, with original runtime-generated procedural textures as fallback; world-space projection and splat-map terrain/water blending. See [RLHD audit](docs/rlhd-audit.md) for counts, licences and compatibility.
- HDR post-processing on float render targets: threshold bloom, separable blur, depth-based SSAO, FXAA, ACES tone mapping and dithering; screen-space water refraction with shoreline foam/depth masks; automatic direct-render fallback elsewhere.
- Optional RGBA texture payloads, per-vertex UVs/splat UVs, alpha-tested cutouts, classic-style backface culling, anisotropic filtering/mipmaps, smooth crease-aware model normals, and retained `setDynamic` snapshots over the static scene.
- Thin rs2b0t/rs2b2t/NG adapter with local scene capture (terrain, walls, decor, scenery, entities), texture atlas conversion, texture-to-material mapping, static model detail inference, object/NPC override matching, Phong character/static refinement, in-client HD settings panel (quality, resolution scale, anti-alias, adaptive resolution, model refinement, FPS/CPU-frame/GPU-time/classic-pass/draw diagnostics with GPU name and hardware flag), splat-map generation, native-resolution WebGL canvas with DOM UI overlay, camera/coordinate normalization, regional environment profiles, dynamic animation updates, toggle and context-loss recovery.
- Low / medium / high / ultra presets, configurable render scale, host-controlled frame scheduling, suspend/resume, context loss handling and explicit cleanup.
- Deterministic procedural landscape, desktop/mobile-responsive viewer, orbit camera, controls and basic counters (not calibrated GPU benchmarks).
- Offline contract and fixture regression tests, optional browser smoke script, and a standalone package manifest.

## Entry points

| Path | Responsibility |
|---|---|
| `src/index.mjs` | Public renderer exports |
| `src/contract.mjs` | API v1, input validation, quality profiles and limits |
| `src/renderer.mjs` | WebGL 2 backend, scene resources, passes and lifecycle |
| `src/shaders.mjs` | Original GLSL shaders |
| `src/fixture.mjs` | Original seeded synthetic environment |
| `src/rs2b0t/` | Client camera mapping, texture atlas builder, scene collector and adapter bridge |
| `src/detail-textures.mjs` | Original runtime-generated tileable HD albedo/normal/roughness detail textures |
| `scripts/install-rs2b0t.mjs` | Idempotent installer/patcher for an rs2b0t checkout |
| `scripts/rs2b0t-visual.mjs` | Fixed-camera real-scene screenshot comparison capture tool |
| `sandbox/` | Offline renderer lab |
| `test/` | Small regression checks |
| `docs/` | Design, integration strategy and handoff |
| `manifest.json` | Proposed versioned add-on metadata (loader not yet implemented) |

**Continuing the project? Start with [HANDOFF.md](HANDOFF.md).** The thin client adapter and HD visual pipeline are in place; the next work is picking extraction, dirty-chunk updates, animated source textures, real-GPU benchmarks and further parity polish.

## Boundaries

The client owns networking, decoded cache data, scene construction, animation, input, interface composition and simulation. The HD engine only consumes geometry and camera state. BlackBox headless mode must never import or initialize graphics. Classic rendering remains the supported fallback (client-side adapter work remains outstanding).

See [architecture](docs/architecture.md), [integration](docs/rs2b0t-integration.md), [validation](docs/validation.md), and [provenance](docs/provenance.md).

## Deploying into an existing NG client

The playable client is the existing rs2b0t-ng checkout; rs2b2t-HD remains the standalone development repository. Confirm the NG path, then run:

```powershell
node scripts/deploy-ng.mjs "C:\path\to\rs2b0t-ng"
```

The tool validates the checkout, backs up `src/client/shell/Client.ts`, `src/client/dash3d/World.ts`, any existing `src/hd/` and `out/` to a sibling `<ng>-hd-backups/<timestamp>/` directory, installs the HD adapter, and rebuilds the checkout using its existing target (`proxy` for NG). It does not touch accounts, settings, plugins, automation or server configuration. If install or build fails, the original files are restored automatically. To roll back a successful deployment:

```powershell
node scripts/deploy-ng.mjs "C:\path\to\rs2b0t-ng" --rollback "C:\path\to\rs2b0t-ng-hd-backups\<timestamp>"
```

Inside NG, use **HD: on/off (F8)** for classic fallback and **HD settings** for quality, resolution scale, enhanced model geometry and diagnostics. Settings persist in localStorage per browser profile; each client instance owns an independent renderer and can be toggled separately.
