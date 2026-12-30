# Validation record

Validated during foundation development, the first visual pass and the HD-3 client adapter, 2026-12-30. This record distinguishes test types and does not claim production-client or 117HD parity.

## Offline / repo checks

| Check | Result | Scope |
|---|---|---|
| `npm test` | 13 passing tests | Contract bounds (including bloom, textures/UVs/cullBack), scene determinism, renderer JS resource lifecycle with a fake GL backend (including dynamic mesh retention), unsupported-context error |
| `npm run check` | Passed | Recursive JavaScript module syntax, including `src/rs2b0t/` |
| `npm run smoke` | Passed | Playwright headless Chromium/SwiftShader sandbox: retained uploads, low vs high preset, suspend, HDR bloom pipeline, `gl.getError() === 0`, no page errors. Screenshot: `artifacts/sandbox.png` (gitignored). |
| `python3 scripts/validate-shaders.py` | Passed on HD-2 foundation | Native OpenGL ES 3.2 Mesa 25.0.7; extended to include post shaders; not rerun on this Windows host. |

## HD-3 local RuneScape client validation

Setup: local `LostCityRS/Engine-TS` and `Content` branch 289 (sibling checkout, SQLite world), `rs2b0t` client at `1e29d57` patched with `node scripts/install-rs2b0t.mjs`, built with `bun run build:bot` against the local engine key and deployed to the engine's `public/bot`. Test account auto-register via the local engine; character design accepted with a normal mouse click. Teleports used the client's existing `CLIENT_CHEAT` packet; no client networking, automation or simulation code was changed. Browser: Playwright headless Chrome with SwiftShader (software GL), 1280×800 host window, offscreen HD target 512×334.

| Check | Result | Scope |
|---|---|---|
| Real scenes | Passed | Six teleports with full scene rebuilds: Lumbridge (3220,3220), Lumbridge swamp (3160,3170), Varrock square (3210,3424), Falador park (3000,3370), Edgeville edge (3110,3510), Draynor village (3100,3250). Each rendered HD geometry with no page errors and no fallback. |
| Geometry/style parity | Checked visually | Camera orientation, landmark placement, walls, doors, trees, NPC/player placement and backgrounds aligned with the classic low-memory renderer at the same camera (Lumbridge and Varrock compared directly). Classic software screenshots use flat ground averages because `World.lowMem` is true; HD samples the original textures. |
| Static/dynamic extraction | Passed | Lumbridge: 54 static meshes, 16–18 dynamic meshes, ~127k triangles, 26–28 draw calls, 57–59 shadow draws, 71.4 MB tracked GPU bytes. Across scenes: 47–55 static meshes, 1–16 dynamic meshes, ~80k–315k triangles, 23–33 draw calls, 35–57 shadow draws, 45.7–75.7 MB tracked. NPC/player motion/animation updated between frames. |
| Toggle | Passed | `window.__hdClient.disable()` released renderer/context (`gpuBytes` 0) and showed the classic frame; `enable()` recreated renderer and resumed HD. Bottom-left button showed on/off state. |
| Context loss / restore | Passed | `WEBGL_lose_context.loseContext()` → status `lost` (classic visible); `restoreContext()` → status `ready`, frame counter advanced, `failed: false`. |
| Two simultaneous clients | Passed | Two pages logged in and rendered concurrently; both frame counters advanced, independent tracked GPU ~72.8 MB and ~68.0 MB, no failures. |
| Screenshots / artifacts | Recorded locally | `artifacts/validate-*.png`, `artifacts/scene-*.png`, `artifacts/v-hd.png`, `artifacts/v-classic.png` (gitignored; no game assets committed). |

Not executed / limitations:

- No production `rs2b2t` server login, real hardware GPU benchmark, multi-process browser memory measurement, audio test or automated input/picking regression suite. SwiftShader frame times (~240 ms/frame in this environment) are correctness-only and must not be treated as performance.
- The classic software scene pass still runs in HD mode for picking; performance work is pending.
- Textures are a static atlas (animated texture frames not refreshed yet); `faceAlpha`/per-face transparency is not rendered; model normals are flat; static `ClientLocAnim` models do not animate independently between world revisions.
- Texture UVs use an orthographic projection of the client texture axes; visually aligned but not pixel-verified.
- Water is not yet mapped to the water material; no SSAO, cascaded shadows, refraction or full material classification yet.

## HD-2 foundation / first visual pass (historical)

- `npm test` (11 tests then) and `npm run check` passed.
- Native GLES3 Mesa shader validation passed for scene, depth and sky shaders (post shaders added to the script later).
- Manual Chrome headless captures verified default view, sun-facing sky with bloom and forced direct-render fallback (`EXT_color_buffer_float` stubbed null); all had `glError 0`, fallback tracked 21.3 MB vs 32.1 MB post targets at 954×629.
- Fixture stayed deterministic: 63,278 triangles, 103,329 vertices, 7 material batches.

Run `npm test` and `npm run check` after changes. Browser sandbox smoke requires Playwright installed separately and Chromium; client validation requires the local engine/content/client setup described above. For device performance tests use hardware acceleration, not SwiftShader, and record device/driver, scene, canvas resolution, quality profile, FPS, CPU submission time, GPU timer if available, and memory. Report tracked bytes separately from full process/GPU memory.
