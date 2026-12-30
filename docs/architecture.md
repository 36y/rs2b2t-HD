# Renderer architecture decisions

## Standalone API, not game logic

API v1 takes a complete snapshot with stable mesh IDs and optional revisions. The host owns typed arrays and should treat each submitted revision as immutable. Unchanged meshes retain their GPU buffers; changed or omitted meshes are replaced or freed. The renderer retains the latest snapshot for graphics context restoration. The host is responsible for scheduling renders and deciding when to forward changed geometry.

The scene uses a right-handed coordinate system, Y up, linear RGB colors, triangle indices and consistent CCW winding. Normalize client units at the adapter boundary (e.g. tile width to a practical world unit; don't blindly use 128 client units for the test-scene fog/shadows). The backend uses world-space coordinates. Geometry has normals and vertex colors; explicit texture UVs, decoded cache textures, instances, skinning, point lights and screen-space buffers are not in this first contract.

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

`setScene` is a structural boundary, never call it every frame for static geometry. Dynamic models will need a bounded per-frame update mechanism in later work. The contract validation deliberately checks arrays and indices on scene submissions, so frequent full-scene submissions would be unnecessarily costly. Do not reuse mutable model scratch memory across frames without copying the necessary dynamic geometry or designing explicit buffer ownership.

## Why this stack

The client is TypeScript-based, with a browser-style canvas and software rasterizer. WebGL 2 and GLSL ES 3.00 are a direct fit. Native JavaScript ES modules with TypeScript declarations make this alpha runnable in a browser without an install/build step. If maintainers prefer fully typed source, convert individual modules to TypeScript with an explicit compilation/export pipeline rather than changing the API or introducing a large framework.

Separate backend from scene and contract. Future WebGPU work should implement the same host-facing API, not tie the client to a specific graphics backend.

## Passes

1. Directional orthographic depth shadow map with a configurable resolution, texel snapping and rotated-disk PCF sampling. It is a single map, not cascades.
2. World-direction-based sky/sun gradient and depth-tested opaque geometry. Materials add procedural variation and derivative-based normal detail; water uses multi-wave normals and a sky-reflection/fresnel approximation, not a true reflected or refracted scene.
3. Transparent mesh draws, sorted by mesh bounds center.
4. When `EXT_color_buffer_float` is available, the scene renders to an RGBA16F target, bloom is extracted and blurred at half resolution, and a composite pass applies bloom, filmic tone mapping, gamma and dithering (controlled by the `bloom` config field). Without float render targets the scene renders directly with in-shader tone mapping and gamma. Canvas requests antialiasing, which the implementation may not supply.

No real-time ray tracing, light probes, volumetric fog, SSAO, cascaded shadows, or physically based texture pipeline is claimed.

## Performance design and measurement

- All rendering is explicit; no renderer-owned timers, background workers or network requests.
- Static resources use one interleaved vertex buffer and index buffer per mesh. CPU interleaving occurs on upload only. Mesh-level culling is most useful when the game adapter chunks geometry spatially (not one huge batch per material).
- Limits bound submitted geometry, mesh count, shadow resolution, canvas dimensions and draw distance. These are conservative guardrails, not measured hardware budgets.
- `gpuBytes` estimates tracked vertex/index, shadow and post-processing target resources; it does not include browser-managed framebuffer allocations or driver overhead. `cpuMs` measures CPU submission, not elapsed GPU execution. `triangles` and `drawCalls` report scene pass work; shadow draws have a separate counter, and fullscreen post passes are not counted.
- Quality changes may reallocate the shadow texture; resize reallocates post targets (if active) and the canvas backing store. Peak transient usage during reuploads can exceed steady-state tracked bytes. The host should avoid rapid toggles and unbounded per-frame scene revisions.
- Next: derive actual budgets on target hardware using CPU and GPU timers where available, process memory and representative multi-client runs. Include shadow pass cost, upload bytes per second and 95th percentile frame times. Do not infer performance from software rasterization.

## Failure boundaries

A dedicated canvas is required. If WebGL 2 initialization or shader compilation fails, the host should retain/fall back to the classic renderer. Graphics loss handling caches CPU scene references and rebuilds GPU resources on restore; the adapter must make the classic renderer available during recovery. On disable call `destroy()`, detach/hide the HD canvas and resume classic drawing. Do not load this module in BlackBox.
