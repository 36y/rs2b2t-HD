# HD-3: One rs2b0t / rs2b2t / NG adapter

NG, rs2b0t and rs2b2t are names for the same client, as confirmed by the project owner. Maintain one adapter; no separate NG port.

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
