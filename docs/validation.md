# HD-2 validation record

Validated during foundation development, 2026-12-30. This record distinguishes test types and does not claim real client compatibility or 117HD visual parity.

| Check | Result | Scope |
|---|---|---|
| `npm test` | 11 passing tests | Contract bounds, scene determinism, renderer JS resource lifecycle with a fake GL backend, unsupported-context error |
| `npm run check` | Passed | JavaScript module syntax |
| `python3 scripts/validate-shaders.py` | Passed | Native OpenGL ES 3.2 Mesa 25.0.7; scene, depth and sky shader compile/link |
| Native offscreen fixture preview | Rendered, complete shadow framebuffer and zero GL errors | Independent GLES3 harness exercised original shaders and original fixture. Not the JavaScript WebGL backend. See preview below. |
| Chromium/WebGL smoke | Not executed | No working Chromium executable in this environment. `scripts/browser-smoke.mjs` supplied for the next environment. |
| Live rs2b0t client, real GPU, multi-client benchmarks | Not executed | Adapter absent; no game login, account, cache, or client changes. |

![Original synthetic lakeside scene rendered in the independent GLES3 test harness](preview.jpg)

Native preview: original offline fixture, rendered with final tuned shaders, shadow depth map, main pass and sky. Seven material batches; 63,278 triangles, 103,329 vertices. This is not a screenshot of a game client, nor proof of WebGL runtime correctness. A browser-level screenshot and visual inspection are the next verification gate.

Run `npm test` and `npm run check` after changes. Optional native shader verification requires Linux/EGL/GLES3 (Mesa is sufficient), Python 3 and Node, and no extra Python packages. Browser smoke requires Playwright installed separately and Chromium. For device performance tests use hardware acceleration, not SwiftShader; record the device and driver, scene, canvas resolution, quality profile, FPS, CPU submission time, GPU timer if available, and memory. Report tracked bytes separately from full process/GPU memory.
