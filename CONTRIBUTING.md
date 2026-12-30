# Contributing to rs2b2t-HD

Thanks for helping improve rs2b2t-HD. The project is an original WebGL 2 HD renderer and thin adapter for **rs2b0t / rs2b2t / NG** — all three names refer to the same client/codebase.

## Non-negotiable requirements

Before proposing a change, confirm it preserves these project rules:

1. **HD only affects the 3D world.** Every interface must stay on the original NG classic pipeline: bank, inventory, equipment, shops, trading, context menus, chatbox, minimap, tabs, skills/prayers/spellbook, dialogues, tooltips, hitsplats/health bars, interface 3D models, fonts/borders/buttons and all plugin overlays. Never apply HD shaders, tone mapping, AO, colour grading or texture replacement to UI.
2. **Original NG interfaces must remain visually identical** in HD and classic modes. Do not remove or bypass the classic `Model`/`Pix3D` paths used by `ObjType.getSprite` and interface 3D models; keep the UI 765×503 stage-grid/pixelated contract and sentinel UI capture intact.
3. **Gameplay, plugins and automation compatibility.** Do not change networking, login, simulation timing, input semantics, script APIs or client-only sandbox/headless behavior unless the change is explicitly requested and validated.
4. **Reliable classic fallback and multi-client efficiency.** Context loss, unsupported WebGL 2, disable/F8 and `?hd=0` must return to classic. One renderer per enabled client; no background loops/timers in the renderer.
5. **Native-resolution crispness.** Do not hide performance problems with default downscaling or blur. Adaptive resolution stays opt-in; AA defaults off with optional FXAA.
6. **Asset and privacy hygiene.** Never commit credentials, session tokens, private server configs, personal NG settings, NG backups, `node_modules`, generated build output, large temporary screenshot collections, game cache/server content or restricted Jagex/117HD assets. Machine-specific paths belong in environment variables or documentation placeholders, not source.

## Prerequisites and setup

- Node.js **20+** (no runtime npm dependencies).
- WebGL 2 browser for the sandbox/client.
- Optional: Python 3 (asset/shader scripts), Playwright + Chromium (browser smoke, profiling, visual captures), Bun (rebuilding an rs2b0t/NG checkout), local revision-289 engine/content pair for integration work.

```sh
git clone https://github.com/36y/rs2b2t-HD.git
cd rs2b2t-HD
npm test
npm run check
npm start        # http://127.0.0.1:4173, original synthetic fixture
```

Optional browser tooling:

```sh
npm install --no-save playwright
npx playwright install chromium
npm run smoke
```

## Development and validation workflow

1. **Offline renderer changes:** edit `src/` (native ESM JavaScript + `.d.mts` declarations), update `sandbox/`/`test/` as needed. Run `npm test` and `npm run check`; run `npm run smoke` when shader/render/compositing behavior changes.
2. **Adapter/NG integration changes:** keep hooks minimal and idempotent in `scripts/install-rs2b0t.mjs`; do not fork the client. Test on a disposable rs2b0t/NG checkout:
   ```sh
   node scripts/install-rs2b0t.mjs /path/to/rs2b0t
   cd /path/to/rs2b0t
   TARGET=local bun run build:bot
   ```
   For guarded deployment with backup/rollback:
   ```sh
   node scripts/deploy-ng.mjs /path/to/rs2b0t-ng
   node scripts/deploy-ng.mjs /path/to/rs2b0t-ng --rollback /path/to/rs2b0t-ng-hd-backups/<timestamp>
   ```
   Never deploy into your renderer development checkout; `deploy-ng.mjs` refuses that path and validates package `rs2b0t`.
3. **Local-engine validation:** serve the patched client from a local engine (default `http://127.0.0.1:8890`), then use:
   ```sh
   npm run profile   # hardware diagnostics; no screenshots
   npm run visual    # fixed-camera comparisons into gitignored artifacts/
   ```
   Override endpoints/paths with `RS2B0T_BASE`, `CHROME_PATH`, `RS2B0T_TEST_PASS`, `HD_QUALITY`, `PROFILE_SAMPLES`, `HD_ANGLE`. Local teleports use `tele <level>,<mapX>,<mapZ>,<localX>,<localZ>`.
4. **Interface changes:** compare HD vs classic using identical interface states. At minimum verify populated inventory icons, bank header/layout/items, equipment, right-click context menu (black header must be opaque; interior pixels identical), dialogue/chatbox, interface 3D model and one plugin/nav overlay. Any interface regression blocks a change.
5. **Performance changes:** measure with hardware acceleration (not SwiftShader) using `npm run profile` or the in-client diagnostics. Report GPU/device/driver, resolution, quality preset, scene, sample count, CPU frame ms, GPU timer ms, classic/dynamic/UI ms, draw calls, tracked GPU bytes and before/after. Preserve native default resolution and UI fidelity.

## Coding conventions

- Keep original renderer code in native ESM `.mjs`; update matching `.d.mts` declarations for public contract changes. No build step or bundler is required for the standalone project.
- Preserve the API v1 validation/lifecycle contract; treat host-owned typed arrays as immutable per revision. Keep static and dynamic resource retention/ID/revision semantics.
- Follow surrounding style; avoid adding dependencies/frameworks/abstractions not needed for the task. No new comments unless they explain non-obvious constraints.
- Adapter code should be duck-typed against client objects and defensive against client revisions; never assume modern OSRS numeric IDs, always use semantic/cross-revision matching.
- Installer patches must be idempotent, line-ending tolerant and fail clearly if upstream client anchors change.
- Never change game simulation, protocol, input or automation code as a shortcut.

## Assets and licensing

- Original project code is MIT (`LICENSE`). Imported RLHD assets keep their source licenses (CC0-1.0, BSD-2-Clause, Unsplash); notices are in `assets/rlhd/` and policy in `docs/provenance.md`.
- Any new imported asset must be legally redistributable, documented with source URL/commit, license, attribution and hash/provenance entry, and pass `npm test` (asset manifest/licence policy tests).
- Do not add Jagex Fan Content derivative works, permission-only artwork, RLHD-project-restricted files, game cache dumps, server data, maps, music, or assets without clear redistribution rights.
- Curated in-game README screenshots under `docs/screenshots/` are the only game-content images permitted; they are non-commercial fan documentation under the Jagex Fan Content Policy, excluded from the MIT license, must carry the exact credit wording in `NOTICE`/README, must hide HUD/chat/account/server details, and must not include restricted assets. Add new captures only when they materially improve documentation and optimise them to WebP under `docs/screenshots/`.
- Do not add real credentials/tokens/private keys or personal paths; use environment variables or placeholders.

## Submitting changes

- Keep commits focused and use existing milestone-style messages (`HD-14: …`, `Docs: …`, `Fix: …`). Do not rewrite/squash shared history or force-push.
- Run `npm test` and `npm run check` before committing; include results in the PR/commit description. Mention any validation that could not be run locally (e.g., Windows hardware profiling, live NG account checks).
- Include/update tests for new non-trivial logic, and update `README.md`, `HANDOFF.md`, `docs/validation.md`, `docs/architecture.md` or `docs/rs2b0t-integration.md` when behavior/architecture changes.
- Report known limitations and licensing concerns explicitly. Contributions are accepted under the project's MIT license for original code; third-party assets require separate compatible licensing.

## Reporting bugs

Include: repository commit, HD/classic mode, NG/rs2b0t revision, browser/GPU/driver, quality/resolution settings, exact reproduction steps, expected vs actual visual/behavior, and diagnostics (`window.__hdClient.stats`, console errors, page errors). For interface bugs, state whether the issue also appears in classic mode and include a safe description rather than posting account/private server details.
