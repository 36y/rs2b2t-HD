# 117HD/RLHD asset audit and import

Audited RLHD commit `7084736a64b3c768eb6e7a3de838623fce6366f6` (https://github.com/117HD/RLHD).
The audit and conversion are reproducible with `python scripts/import-rlhd-assets.py <RLHD checkout>`;
`assets/rlhd/inventory.json` contains per-file hashes and licence categories.

## Inventory

| Category | Count | Notes |
|---|---|---|
| Texture images | 194 | 6.72 MiB; 256x256 and 128x128 source textures |
| Materials | 665 | 215 map legacy texture IDs; 275 inherit; 77 define normal maps |
| Ground materials | 103 | 106 referenced material variants |
| Water types | 87 | surface/foam/depth colours, opacity, Fresnel, normals, duration |
| Environments | 238 | area-keyed ambient/directional/fog/wind/water overrides |
| Tile overrides | 1178 | 1070 keyed by underlay/overlay IDs |
| Model overrides | 5547 | 89 NPC groups, 5457 object groups, 5296 material/UV entries |
| Sky presets | 9 | CSV keyframed sky gradients |
| Point lights | 3118 | static and dynamic object/area light definitions |
| Areas | 1282 | named AABB regions for environment/light scoping |
| Gamevals | 7 top-level tables | 5.01 MiB modern OSRS ID/reference data |

### Licence audit

| Licence category | Images | Redistributable policy |
|---|---|---|
| BSD-2-Clause | 69 | Reusable with copyright and licence notice. |
| CC0-1.0 | 67 | Reusable/adaptable/redistributable with source notice. |
| Pexels | 2 | Free use/modification, attribution not required. |
| Unsplash | 8 | Free use/modification, attribution retained; unmodified resale restricted. |
| jagex-fan-content | 31 | Excluded: derivative of Jagex IP, Fan Content Policy, not BSD-2. |
| permission-required | 1 | Excluded: artist permission not sublicensable. |
| utility-nonmaterial | 16 | Excluded: utility/seasonal/non-material asset. |

Full notices: `assets/rlhd/ATTRIBUTION.md` and `assets/rlhd/LICENSE-117HD.txt`.
Excluded non-redistributable counts: jagex-fan-content=31, permission-required=1, utility-nonmaterial=16.

## Compatibility with revision-289 and the current WebGL 2 renderer

- **Material textures**: directly compatible as tileable albedo/normal inputs. RLHD's terrain textures are
  largely luminance/albedo detail maps multiplied by tile base colour; the renderer now does the same
  rather than replacing original RuneScape tile colours with generic cobblestones.
- **Texture IDs**: modern OSRS `vanillaTextureIndex` values do not match revision-289's 0-49 texture map.
  The importer therefore maps by semantic material category and family rather than by numeric texture ID.
- **Ground materials**: RLHD assigns materials through `tile_overrides.json` keyed by modern underlay/overlay
  IDs and named areas. Revision-289 exposes semantic ground categories in the collector, so the generated
  themes map grass/dirt/stone/wood (plus environment-specific desert/swamp variants) to RLHD material layers.
  The raw ID-keyed table is retained in the inventory for a later ID-compatibility pass.
- **Water types**: directly adaptable. Selected water definitions are converted to linear shader colours
  and drive Fresnel, specular, normal strength, opacity and duration per regional theme.
- **Environments**: colour/fog values are convertible, but RLHD areas are modern named AABBs; revision-289
  uses coordinate-based regional profiles. Converted values are embedded for reference and future overrides.
- **Model overrides / lights / gamevals**: modern OSRS NPC/object names and IDs do not match revision-289
  model IDs or loc definitions. They cannot be applied directly. The asset pack exposes material and theme
  metadata so model-enhancement plumbing can use stable semantic/material keys, and a later adapter can add
  explicit rev-289 model-ID overrides after mapping by local cache definitions.
- **Skies**: RLHD sky gradients are keyframe-driven and can be imported later; the current analytic sky remains
  the fallback until the native-resolution and lighting pass.

## Integrated assets

| Metric | Count |
|---|---|
| Logical material layers | 31 |
| Embedded texture payloads | 62 |
| Distinct RLHD source texture files used | 52 |
| Derived normal maps | 8 |
| Regional themes | 4 |
| Converted water types | 5 |
| Converted environment references | 5 |
| Converted material definitions | 29 |

The browser decodes the embedded payloads asynchronously in `src/material-library.mjs`; the renderer
falls back to its original procedural detail arrays until the asset library is ready.
