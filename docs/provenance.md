# Provenance and licensing

All geometry in the offline fixture, renderer source and GLSL for this alpha are original project material written for this foundation. No RLHD source, shaders, models, textures, maps, music or artwork are included. No game client code or cache resources are bundled.

The HD-3 adapter (`src/rs2b0t/` and `scripts/install-rs2b0t.mjs`) is original adapter code that manipulates the client's live scene and decoded palette/texture data at runtime in the user's browser; no client/cache assets are copied into this repository. Validation screenshots containing game-rendered content remain in gitignored `artifacts/` and are not distributed. Reference inspection of rs2b0t source was read-only; no upstream client license or asset terms are implied for this repository.

The HD-4 HD detail textures (`src/detail-textures.mjs`) are original deterministic procedural generators written for this project; no textures or shader code were copied from RLHD or its third-party asset set. RLHD (BSD-2-Clause plus separately licensed assets; audited tree `7084736a64b3c768eb6e7a3de838623fce6366f6`) was reviewed read-only as an architectural/visual reference; any future direct reuse would need per-file licence and notice checks.

Reference reviewed during HD-1: [117HD/RLHD](https://github.com/117HD/RLHD), audited tree `7084736a64b3c768eb6e7a3de838623fce6366f6`. It uses a BSD 2-Clause main license with separate third-party asset terms. The project uses it as an architecture and quality reference, not as a code or asset dependency. Any deliberate future reuse requires checking the precise file license, preserving notices and recording origin and modifications.

The project owner has not yet selected an outbound license for this new repository. Do not imply that the upstream RLHD license automatically applies to the new project. Choose and add a license before distributing releases or accepting contributions under specific terms.
