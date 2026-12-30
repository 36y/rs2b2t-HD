# rs2b2t-HD

**HD-2 foundation · 0.1.0-alpha.1**

An independent, lightweight HD rendering engine for the rs2b2t / rs2b0t / NG client (the same client codebase). The long-term aim is the visual quality and configurability associated with 117HD, while keeping its own renderer, original artwork and assets, and simple client integration.

This is an early foundation, not a finished client plugin or a claim of feature parity. The included landscape is an original synthetic development fixture, not a game map. No game account, cache, network connection, or client modification is needed for development.

![Original synthetic scene preview from the independent native GLES3 test harness](docs/preview.jpg)

*Offline shader/fixture preview, not a live in-game screenshot.*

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

## What's in this foundation

- Standalone WebGL 2 renderer with a versioned scene contract and TypeScript declarations, no dependency on client internals.
- Original GLSL ES 3.00 shaders: world-space sky and sun disc, sunlight, cool ambient fill, texel-stable soft shadow PCF, depth-aware fog, procedural material variation and normal detail, improved water reflections, exposure and tone mapping.
- HDR post-processing on float render targets when available: threshold bloom, separable blur, ACES composite and dithering; automatic direct-render fallback elsewhere.
- Retained mesh buffers with stable IDs/revisions; indexed triangle draws, material batches, per-mesh frustum culling, transparent object ordering, bounded input budgets.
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
| `sandbox/` | Offline renderer lab |
| `test/` | Small regression checks |
| `docs/` | Design, integration strategy and handoff |
| `manifest.json` | Proposed versioned add-on metadata (loader not yet implemented) |

**Continuing the project? Start with [HANDOFF.md](HANDOFF.md).** The next major task is the single rs2b0t adapter, after browser-level WebGL validation.

## Boundaries

The client owns networking, decoded cache data, scene construction, animation, input, interface composition and simulation. The HD engine only consumes geometry and camera state. BlackBox headless mode must never import or initialize graphics. Classic rendering remains the supported fallback (client-side adapter work remains outstanding).

See [architecture](docs/architecture.md), [integration](docs/rs2b0t-integration.md), [validation](docs/validation.md), and [provenance](docs/provenance.md).
