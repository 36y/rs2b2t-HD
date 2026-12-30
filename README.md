# rs2b2t-HD

**An original WebGL 2 HD renderer for Old-School RuneScape-style rs2b0t / rs2b2t / NG clients.** NG, rs2b0t and rs2b2t are names for the same client/codebase; this repository contains one standalone renderer plus one thin integration adapter, not separate ports.

The project aims for 117HD-class visual quality and configurability while keeping its own renderer, original GLSL shaders, reproducible licensed asset pack and minimal client hooks. It never bundles the game client, cache, accounts or server files: the adapter reads geometry, palettes and textures from the user's running client at runtime.

![Varrock Square rendered in Ultra HD with rs2b2t-HD](docs/screenshots/varrock-square-hd.webp)

*Varrock Square — Ultra HD, native-resolution WebGL 2 rendering (1920×1253 capture, RTX 4070 hardware GPU, all UI hidden).*

## See the difference — Classic vs Ultra HD

Matching screenshots from the same camera positions, viewport, tile and scene state on the latest stable renderer (`HD-13`, including the performance, clarity and interface-fidelity fixes). Captured natively at **1920×1253**, hardware-accelerated via ANGLE/D3D11 on an NVIDIA RTX 4070, at **Ultra** quality with resolution scale `1`, anti-alias `off` and adaptive resolution `off`. HUD, chat, side panels and account details were hidden for clean world comparisons. Publication images are optimised WebP (1600×1044); click any image for the full gallery assets. See [screenshot methodology and licensing](docs/screenshots/README.md).

### Varrock Square
| Classic | Ultra HD |
|:---:|:---:|
| [![Varrock Square — Classic](docs/screenshots/varrock-square-classic.webp)](docs/screenshots/varrock-square-classic.webp) | [![Varrock Square — Ultra HD](docs/screenshots/varrock-square-hd.webp)](docs/screenshots/varrock-square-hd.webp) |

### Lumbridge Castle
| Classic | Ultra HD |
|:---:|:---:|
| [![Lumbridge Castle — Classic](docs/screenshots/lumbridge-castle-classic.webp)](docs/screenshots/lumbridge-castle-classic.webp) | [![Lumbridge Castle — Ultra HD](docs/screenshots/lumbridge-castle-hd.webp)](docs/screenshots/lumbridge-castle-hd.webp) |

### River Lum
| Classic | Ultra HD |
|:---:|:---:|
| [![River Lum — Classic](docs/screenshots/river-lum-classic.webp)](docs/screenshots/river-lum-classic.webp) | [![River Lum — Ultra HD](docs/screenshots/river-lum-hd.webp)](docs/screenshots/river-lum-hd.webp) |

### Lumbridge Swamp
| Classic | Ultra HD |
|:---:|:---:|
| [![Lumbridge Swamp — Classic](docs/screenshots/lumbridge-swamp-classic.webp)](docs/screenshots/lumbridge-swamp-classic.webp) | [![Lumbridge Swamp — Ultra HD](docs/screenshots/lumbridge-swamp-hd.webp)](docs/screenshots/lumbridge-swamp-hd.webp) |

### Draynor Village
| Classic | Ultra HD |
|:---:|:---:|
| [![Draynor Village — Classic](docs/screenshots/draynor-village-classic.webp)](docs/screenshots/draynor-village-classic.webp) | [![Draynor Village — Ultra HD](docs/screenshots/draynor-village-hd.webp)](docs/screenshots/draynor-village-hd.webp) |

### Falador Park
| Classic | Ultra HD |
|:---:|:---:|
| [![Falador Park — Classic](docs/screenshots/falador-park-classic.webp)](docs/screenshots/falador-park-classic.webp) | [![Falador Park — Ultra HD](docs/screenshots/falador-park-hd.webp)](docs/screenshots/falador-park-hd.webp) |

### Al Kharid
| Classic | Ultra HD |
|:---:|:---:|
| [![Al Kharid — Classic](docs/screenshots/al-kharid-classic.webp)](docs/screenshots/al-kharid-classic.webp) | [![Al Kharid — Ultra HD](docs/screenshots/al-kharid-hd.webp)](docs/screenshots/al-kharid-hd.webp) |

### Player Character & Equipment Close-up
| Classic | Ultra HD |
|:---:|:---:|
| [![Player Character & Equipment — Classic](docs/screenshots/player-closeup-classic.webp)](docs/screenshots/player-closeup-classic.webp) | [![Player Character & Equipment — Ultra HD](docs/screenshots/player-closeup-hd.webp)](docs/screenshots/player-closeup-hd.webp) |

### Interior Materials & Lighting
| Classic | Ultra HD |
|:---:|:---:|
| [![Interior Materials & Lighting — Classic](docs/screenshots/interior-varrock-classic.webp)](docs/screenshots/interior-varrock-classic.webp) | [![Interior Materials & Lighting — Ultra HD](docs/screenshots/interior-varrock-hd.webp)](docs/screenshots/interior-varrock-hd.webp) |

**What changes in HD:** PBR-style albedo/normal/roughness material detail replaces flat vertex colours; stonework, timber, foliage, water and ground splat-blended terrain gain texture, depth and micro-detail; directional sunlight, cascaded soft shadows, ambient occlusion, warm/cool ambient fill, fog, bloom and ACES tone mapping replace the flat classic lighting; water gains animated normals, Fresnel reflections, screen-space refraction and shoreline foam; native-resolution WebGL 2 rendering removes the classic 512×334 pixel grid. Interfaces and chat remain on the original NG classic pipeline, and toggling HD off restores the original game immediately.

> **Jagex credit:** Created using intellectual property belonging to Jagex Limited under the terms of Jagex's Fan Content Policy. This content is not endorsed by or affiliated with Jagex.

*The in-game screenshots above are fan-created captures of Old-School RuneScape visual content included for non-commercial project documentation under the [Jagex Fan Content Policy](https://legal.jagex.com/docs/policies/fan-content-policy) (v1.4, 29 September 2026). They are excluded from the repository's MIT license, remain the property of Jagex Limited, and must not be reused commercially or in a way that implies Jagex endorsement. The safe-to-publish offline sandbox fixture preview now lives in the [developer architecture documentation](docs/architecture.md).*

## Current graphical capabilities

- **Native-resolution world rendering:** dedicated WebGL 2 canvas over the world viewport (no 512×334 readback/upscale). Low / Medium / High / Ultra / Multi-client presets, resolution scale, fixed native default, opt-in adaptive resolution and optional FXAA (default off for crisp rendering).
- **Custom GLSL ES 3.00 pipeline:** world-space sky and sun, warm directional sunlight, ambient sky/ground fill, 1–3 cascade directional shadow maps with soft PCF, depth-aware sun-tinted fog, Fresnel water with screen-space refraction, shoreline foam/depth masks, foliage translucency, ACES tone mapping and optional bloom/SSAO/FXAA post-processing with direct-render fallback if float render targets are unavailable.
- **Materials and terrain:** 32-layer imported RLHD material pack (albedo/normal/roughness arrays) with procedural fallback, splat-mapped terrain (grass/dirt/stone/wood), water material controls, texture-ID material classification, crease-aware model normals, static/dynamic material inference, anisotropic filtering up to 16× and mipmaps.
- **Environment and lighting:** 225 imported RLHD environment profiles, 119 non-conditional coordinate/plane-mapped areas, 9 sky presets, 1,203 coordinate point lights, 2,126 object-keyed light templates (1,546 names), up to 8 nearby local lights, plus regional climate fallback.
- **Cross-revision compatibility:** semantic material names (409), normalized-name/fingerprint compatibility matching, manual overrides, ~19.7k object override names and 1,229 NPC override names. Modern OSRS numeric IDs are never treated as revision-289 IDs.
- **Performance (HD-12/HD-13):** HD mode skips classic software rasterisation, face projection/sorting and texture animation **for the 3D world only** while preserving scene traversal, ground/entity picking, interfaces, plugins and instant classic fallback. Static geometry uses per-26×26-chunk revision caching with incremental rebuilds. Dynamic entities use cached local geometry and per-mesh GPU translation/yaw transforms, so movement/rotation does not remesh or re-upload; animation variants and recently used GPU resources are retained.
- **Mandatory interface fidelity:** HD enhances **only** the 3D world. Bank, inventory, equipment, shop, trade, context menus, chatbox, minimap, tabs, skill/prayer/spellbook, dialogue, tooltips, hitsplats, interface-based 3D models, fonts, borders, buttons and plugin/nav overlays are produced by the original NG classic pipeline. The UI overlay uses the original 765×503 stage grid/pixelated scaling, captures black/alpha UI pixels over a sentinel background, and stays transparent where original UI was transparent so the HD world shows through.
- **Diagnostics:** in-client panel shows FPS, total CPU frame time, renderer submit time, GPU timer-query time (when supported), classic-pass time, static/dynamic/UI extraction time, draw calls/shadows, GPU name, hardware flag, heap, tracked GPU bytes and internal resolution. Headless profiler: `npm run profile`.
- **Fallback and lifecycle:** F8 / bottom-left button / `?hd=0`, context-loss fallback and recovery, per-client renderer isolation, guarded NG deployment with automatic backup/rollback.

## Requirements

- Node.js **20+** for the sandbox, tests and scripts (no runtime npm dependencies).
- A browser with WebGL 2 for the sandbox and client.
- Optional: Python 3 for asset/shader validation scripts, Playwright + Chromium for browser tests and visual captures.
- For client integration: an existing rs2b0t/NG checkout and its normal build tools (Bun) and, for live/client integration tests, a local LostCityRS-style revision-289 engine/content pair.
- For hardware profiling: a hardware-accelerated GPU. Software SwiftShader frame times are correctness-only, not performance numbers.

## Quick start (offline sandbox)

```sh
git clone https://github.com/36y/rs2b2t-HD.git
cd rs2b2t-HD
npm start
```

Open **http://127.0.0.1:4173**. Drag to orbit, scroll to zoom, and change presets/effects. This renders the original procedural fixture only; it needs no game account, cache, network or client modification. See the [offline sandbox preview](docs/architecture.md#offline-sandbox-preview) in the architecture docs.

## Tests, checks and tooling

```sh
npm test                         # 34 automated tests
npm run check                    # syntax checks across src/scripts/sandbox/test
```

Optional browser smoke (offline fixture, SwiftShader is fine for correctness):

```sh
npm install --no-save playwright
npx playwright install chromium
npm run smoke
```

Optional shader validation (requires Mesa/EGL, typically Linux):

```sh
python3 scripts/validate-shaders.py
```

Optional local-engine tools (require Playwright + a running local engine serving the patched client; see `docs/validation.md`):

```sh
npm run profile                  # hardware frame-time/diagnostics profile (no screenshots)
npm run visual                   # repeatable fixed-camera real-scene captures
```

Useful environment variables: `RS2B0T_BASE` (default `http://127.0.0.1:8890`), `CHROME_PATH`, `RS2B0T_TEST_PASS` (local test account password, default `test`), `HD_QUALITY`, `PROFILE_SAMPLES`, `HD_ANGLE`. Output screenshots/profiles go under gitignored `artifacts/`.

Asset regeneration from a licensed RLHD checkout (only if updating the imported pack):

```sh
python scripts/import-rlhd-assets.py /path/to/RLHD
npm test
```

## NG / rs2b0t / rs2b2t integration

NG, rs2b0t and rs2b2t are different names for the same client. Do not create a separate playable client or launcher. `scripts/install-rs2b0t.mjs` copies the standalone source into `<client>/src/hd/` and applies minimal, idempotent hooks:

- `Client.ts`: `beforeWorldRender`/`afterWorldRender` around `world.renderAll`, `afterGameOverlays` before `areaGame.draw(4,4)`, `afterClientFrame`, and `Model`/`Pix3D` raster-flag resets after the world pass.
- `World.ts`: `revision`, per-chunk revision counters for incremental static rebuilds, and `hdSkipRaster` in `renderAll`.
- `Model.ts` / `Pix3D.ts`: HD-only raster fast paths; picking/interface software rendering remains available.

Manual integration:

```sh
node scripts/install-rs2b0t.mjs /path/to/rs2b0t
cd /path/to/rs2b0t
TARGET=local bun run build:bot
```

Guarded deployment into an existing NG checkout (recommended; validates package, backs up sources + `out/`, rebuilds with existing target, restores on failure):

```sh
node scripts/deploy-ng.mjs /path/to/rs2b0t-ng
```

Rollback:

```sh
node scripts/deploy-ng.mjs /path/to/rs2b0t-ng --rollback /path/to/rs2b0t-ng-hd-backups/<timestamp>
```

The tool does not touch accounts, settings, plugins, automation or server configuration. Inside NG use **HD: on/off (F8)** and **HD settings**. `window.__hdClient` exposes `enable()`, `disable()`, `toggle()`, `configure()`, `getConfig()`, `stats`, `renderer`, `setPaused()` and `whenAssetsReady()`.

## Graphics configuration

Defaults: quality `high`, resolution scale `1` (native), anti-alias `off`, adaptive resolution `false`, model refinement `false` (optional Phong/static tessellation; can cost dynamic remeshes/uploads), FPS limit 60 (30 low/multi-client). Quality presets: `low`, `medium`, `high`, `ultra`, `multiclient`. All values can be overridden through `configure(options)`/URL parameters (`?hd=0`, `?hdQuality=`, `?hdScale=`) or persisted in localStorage via the settings panel.

`npm run profile` at Varrock Ultra on an NVIDIA RTX 4070 via ANGLE/D3D11 measured approximately: CPU frame ~1.9–2.4 ms, renderer submit ~0.2–0.3 ms, GPU timer ~1–4 ms typical (transient map/upload spikes), ~66–97 main draws / ~130–155 shadow draws, 32 asset layers. The local NG harness draws at ~50–51 Hz because of its client loop cadence; frame cost has headroom under 16.6 ms. Full map resets still pay a one-time static conversion hitch (~220–290 ms on that machine); steady state and incremental updates are cached.

## Architecture and documentation

- [Architecture](docs/architecture.md) — renderer API, passes, performance design, adapter/compositing rules, offline sandbox preview.
- [NG integration](docs/rs2b0t-integration.md) — hooks, scene extraction, caching, interface fidelity, limitations.
- [Validation record](docs/validation.md) — test runs, visual passes, hardware profile, interface checks.
- [Screenshot gallery notes](docs/screenshots/README.md) — capture methodology, hardware, WebP optimisation and Jagex Fan Content Policy attribution.
- [RLHD audit](docs/rlhd-audit.md) — source audit, compatibility mapping and excluded assets.
- [Asset provenance](docs/provenance.md) — licence categories and redistribution policy.
- [Handoff](HANDOFF.md) — complete development state, invariants, metrics, next priorities.
- [Contributing](CONTRIBUTING.md) — development workflow, tests and submission rules.

## Known limitations

- Full map/region resets rebuild all static chunks once (one-time ~0.2–0.3 s hitch); small in-place updates are incremental.
- Classic world traversal, picking and interface overlay extraction still run each HD frame; software triangle rasterisation and model projection/sorting are skipped only for the world pass.
- Texture frames are a static atlas; animated classic texture frames and per-face `faceAlpha` are not yet reproduced. Source textures are normalised to the 256² material array.
- Terrain splat masks are heuristic at 128²; water refraction is screen-space (no planar reflections/caustics); SSAO is single-pass depth-only; no hardware MSAA or cascade blending yet.
- Interface regression checks rely on local integration validation; fully automated pixel-regression coverage for every interface/plugin state is still to be added.
- Live production NG profiling, full multi-client hardware budgets, combat/plugin automation validation and mobile/other-browser testing remain outstanding.
- Picking/interface changes must always be verified in both HD and classic modes; maintain the original classic pipeline and sentinel-based UI capture contract.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Keep HD limited to the 3D world, preserve original NG interfaces/plugins/automation, keep classic fallback reliable, use native resolution without gratuitous blur, maintain asset licence compliance, and include tests/validation with changes. No game cache, credentials, private server configs, backups or restricted Jagex/117HD assets may be committed.

## Credits and licensing

- **Original project code, shaders, fixture and adapter:** MIT License — see [LICENSE](LICENSE) and [NOTICE](NOTICE).
- **Imported RLHD material pack and metadata:** derived from [117HD/RLHD](https://github.com/117HD/RLHD) commit `7084736a64b3c768eb6e7a3de838623fce6366f6`; 54 selected licensed source files (25 CC0-1.0, 25 BSD-2-Clause, 4 Unsplash — Romain Dancre) into 32 material layers / 64 payloads. Attribution and notices: [assets/rlhd/ATTRIBUTION.md](assets/rlhd/ATTRIBUTION.md), [LICENSE-117HD.txt](assets/rlhd/LICENSE-117HD.txt), [TEXTURE-LICENSES-117HD.txt](assets/rlhd/TEXTURE-LICENSES-117HD.txt), [provenance](docs/provenance.md).
- **In-game screenshots (`docs/screenshots/`):** Jagex Limited property, used under the [Jagex Fan Content Policy](https://legal.jagex.com/docs/policies/fan-content-policy) for non-commercial project documentation. Not covered by the MIT License. Credit wording: *“Created using intellectual property belonging to Jagex Limited under the terms of Jagex's Fan Content Policy. This content is not endorsed by or affiliated with Jagex.”* Do not reuse these screenshots commercially or in any way that implies Jagex endorsement.
- **Not redistributed:** Jagex Fan Content derivative texture assets, permission-only art, RLHD-restricted textures, game client/cache/server content, private configs, backups and development test accounts.
- **Outstanding licensing note:** imported RLHD assets remain under their own source licences; review Unsplash terms if redistribution/use policy changes. No project-affiliated endorsement by Jagex, 117HD or RLHD is implied. The Jagex Fan Content Policy is revocable and non-commercial; maintainers should re-check it for future commercial distribution.
