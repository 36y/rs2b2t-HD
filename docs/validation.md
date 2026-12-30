# Validation record

Validated during foundation development and the first visual pass, 2026-12-30. This record distinguishes test types and does not claim real client compatibility or 117HD visual parity.

| Check | Result | Scope |
|---|---|---|
| `npm test` | 11 passing tests | Contract bounds (including bloom config), scene determinism, renderer JS resource lifecycle with a fake GL backend, unsupported-context error |
| `npm run check` | Passed | JavaScript module syntax |
| `python3 scripts/validate-shaders.py` | Passed on HD-2 foundation | Native OpenGL ES 3.2 Mesa 25.0.7; scene, depth and sky shader compile/link. Extended to include post shaders; not rerun here (Windows host, no EGL). |
| `npm run smoke` | Passed | Playwright headless Chromium with SwiftShader (`npm install --no-save playwright`, local Chromium). Loaded sandbox, rendered, verified retained uploads, low preset shadow/bloom off vs high on, suspend, `gl.getError() === 0`, no page errors. High: 7 draw calls, 6 shadow draws, 63,278 triangles. Screenshot: `artifacts/sandbox.png` (gitignored). |
| Manual Chrome headless captures | Passed | Default view, sun-facing sky view with bloom, and forced direct-render fallback (WebGL2 `getExtension('EXT_color_buffer_float')` stubbed to null). All had `glError 0`; fallback rendered identical geometry without post targets (`gpuBytes` 21.3 MB vs 32.1 MB at 954x629). Captures kept in gitignored `artifacts/`. |
| Live rs2b0t client, real GPU, multi-client benchmarks | Not executed | Adapter absent; no game login, account, cache, or client changes. Software renderer measurements are correctness only, not performance. |

## Visual pass scope

- World-direction sky with horizon/zenith gradient, sun halo and disc; sky reflection shared with water.
- Procedural material albedo variation plus derivative-based bump normals with distance fade.
- Water: four-wave normal field, distance detail fade, Schlick fresnel and sky reflection blend.
- Shadows: texel-snapped light frustum and rotated Vogel-disk PCF (8/16 taps).
- Optional HDR pipeline: RGBA16F scene target, half-res threshold bloom (two separable blur iterations), ACES composite, dithering; direct fallback when float targets are unavailable.
- Fixture stayed deterministic and unchanged in geometry; 63,278 triangles, 103,329 vertices, 7 material batches.

Run `npm test` and `npm run check` after changes. Optional native shader verification requires Linux/EGL/GLES3 (Mesa is sufficient), Python 3 and Node, and no extra Python packages. Browser smoke requires Playwright installed separately and Chromium. For device performance tests use hardware acceleration, not SwiftShader; record the device and driver, scene, canvas resolution, quality profile, FPS, CPU submission time, GPU timer if available, and memory. Report tracked bytes separately from full process/GPU memory.
