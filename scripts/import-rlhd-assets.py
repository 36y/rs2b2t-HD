#!/usr/bin/env python3
"""Audit 117HD/RLHD assets and import the repurposable subset.

Usage: python scripts/import-rlhd-assets.py <path-to-RLHD> [--audit-only]

The importer never copies excluded assets into the output. It embeds the
selected, licence-reviewed textures into src/material-assets.mjs so the
browser can decode them lazily without adding a build dependency.
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import re
import subprocess
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow is required: python -m pip install Pillow")

ROOT = Path(__file__).resolve().parent.parent
RLHD_URL = "https://github.com/117HD/RLHD"
SCENE_DIR = "src/main/resources/rs117/hd/scene"
TEXTURE_SIZE = 256
OUTPUT_MODULE = ROOT / "src" / "material-assets.mjs"
OUTPUT_MANIFEST = ROOT / "assets" / "rlhd" / "manifest.json"
OUTPUT_INVENTORY = ROOT / "assets" / "rlhd" / "inventory.json"
OUTPUT_LICENSE = ROOT / "assets" / "rlhd" / "LICENSE-117HD.txt"
OUTPUT_TEXTURE_LICENSE = ROOT / "assets" / "rlhd" / "TEXTURE-LICENSES-117HD.txt"
OUTPUT_ATTRIBUTION = ROOT / "assets" / "rlhd" / "ATTRIBUTION.md"
OUTPUT_REPORT = ROOT / "docs" / "rlhd-audit.md"
OUTPUT_ENV_MODULE = ROOT / "src" / "environment-assets.mjs"
OUTPUT_COMPAT_MODULE = ROOT / "src" / "compat-assets.mjs"
OUTPUT_COMPAT_OBJECTS = ROOT / "src" / "compat-objects.mjs"
OUTPUT_COMPAT_AUDIT = ROOT / "assets" / "rlhd" / "compatibility.json"
OUTPUT_LIGHT_MODULE = ROOT / "src" / "light-assets.mjs"

# Logical layers used by the renderer. Each entry points at an RLHD material.
# roughness is written into the normal-map alpha channel at decode time.
LAYERS = [
    # name, full name/description, albedo stem, normal stem, roughness, emissive, category
    ("grass_a", "Meadow grass A", "grass_1", None, 0.90, 0.0, "grass"),
    ("grass_b", "Meadow grass B", "grass_2", None, 0.90, 0.0, "grass"),
    ("grass_c", "Meadow grass C", "grass_3", None, 0.90, 0.0, "grass"),
    ("dirt_a", "Packed dirt A", "dirt_1", "dirt_1_n", 0.88, 0.0, "dirt"),
    ("dirt_b", "Packed dirt B", "dirt_2", "dirt_2_n", 0.88, 0.0, "dirt"),
    ("sand_a", "Desert sand A", "sand_1", "sand_1_n", 0.82, 0.0, "sand"),
    ("sand_b", "Desert sand B", "sand_2", "sand_2_n", 0.82, 0.0, "sand"),
    ("stone_varrock", "Jagged stone paving", "jagged_stone_tile", "jagged_stone_tile_n", 0.68, 0.0, "stone"),
    ("stone_falador", "Falador brick paving", "falador_path_brick", "falador_path_brick_n", 0.62, 0.0, "stone"),
    ("stone_tile", "Worn interior floor tiles", "worn_tiles", "worn_tiles_n", 0.50, 0.0, "stone"),
    ("marble", "White marble", "marble_1", None, 0.34, 0.0, "marble"),
    ("wood_planks", "Weathered wood planks", "hd_wood_planks_2", "hd_wood_planks_2_n", 0.62, 0.0, "wood"),
    ("wood_grain", "Simple wood grain", "wood_grain_3", "wood_grain_3_n", 0.58, 0.0, "wood"),
    ("bark", "Tree bark", "bark", "bark_n", 0.84, 0.0, "bark"),
    ("roof_shingles", "Red roof shingles", "hd_roof_shingles_red", "hd_roof_shingles_n", 0.60, 0.0, "roof"),
    ("metal", "Brushed metal", "metallic_1", "metallic_1_n", 0.28, 0.0, "metal"),
    ("fabric", "Carpet and cloth", "carpet", "carpet_n", 0.92, 0.0, "fabric"),
    ("fur", "Fur and rough leather", "fur", "fur_n", 0.86, 0.0, "leather"),
    ("plaster", "Wattle and plaster", "wattle_1", None, 0.80, 0.0, "plaster"),
    ("leaves", "Dense foliage", "leaves_1", "leaves_1_n", 0.85, 0.0, "foliage"),
    ("leaf_veins", "Leaf vein detail", "leaf_veins", "leaf_veins_n", 0.80, 0.0, "foliage"),
    ("concrete", "Rough concrete", "hd_concrete", "hd_concrete_n", 0.72, 0.0, "stone"),
    ("snow", "Packed snow", "snow_1", "snow_1_n", 0.74, 0.0, "snow"),
    ("hay", "Thatch and hay", "hd_hay", "hd_hay_n", 0.88, 0.0, "roof"),
    ("gravel", "Gravel", "gravel", "gravel_n", 0.86, 0.0, "dirt"),
    ("gem", "Cut gemstone / glass", "gem_stone", None, 0.16, 0.0, "glass"),
    ("water_normal_a", "Water waves A", None, "water_normal_map_1", 0.06, 0.0, "water"),
    ("water_normal_b", "Water waves B", None, "water_normal_map_2", 0.06, 0.0, "water"),
    ("water_foam", "Shoreline foam", "water_foam", None, 0.25, 0.0, "water"),
    ("lava", "Emissive lava", "hd_lava_1", None, 0.42, 1.4, "emissive"),
    ("wall_stone", "Cut stone wall", "wall_stone", "wall_stone_n", 0.66, 0.0, "stone"),
    ("rock_smooth", "Natural rock and smooth stone", "rock_1", "rock_1_n", 0.72, 0.0, "stone"),
]

LAYER_INDEX = {layer[0]: i for i, layer in enumerate(LAYERS)}

# Curated semantic themes. RLHD assigns materials by modern tile/object IDs.
# Revision-289 supplies semantic categories instead; these map each category to
# the closest compatible RLHD material layers.
THEMES = {
    "temperate": {
        "terrain": [
            {"base": LAYER_INDEX["grass_a"], "count": 3},
            {"base": LAYER_INDEX["dirt_a"], "count": 2},
            {"base": LAYER_INDEX["stone_varrock"], "count": 1},
            {"base": LAYER_INDEX["wood_planks"], "count": 1},
        ],
        "materials": {
            "stone": LAYER_INDEX["wall_stone"],
            "wood": LAYER_INDEX["wood_grain"],
            "foliage": LAYER_INDEX["leaves"],
            "metal": LAYER_INDEX["metal"],
        },
        "water": "WATER",
    },
    "desert": {
        "terrain": [
            {"base": LAYER_INDEX["sand_a"], "count": 2},
            {"base": LAYER_INDEX["sand_a"], "count": 2},
            {"base": LAYER_INDEX["stone_falador"], "count": 1},
            {"base": LAYER_INDEX["wood_planks"], "count": 1},
        ],
        "materials": {
            "stone": LAYER_INDEX["stone_falador"],
            "wood": LAYER_INDEX["wood_grain"],
            "foliage": LAYER_INDEX["leaves"],
            "metal": LAYER_INDEX["metal"],
        },
        "water": "WATER",
    },
    "swamp": {
        "terrain": [
            {"base": LAYER_INDEX["grass_c"], "count": 1},
            {"base": LAYER_INDEX["dirt_b"], "count": 1},
            {"base": LAYER_INDEX["stone_tile"], "count": 1},
            {"base": LAYER_INDEX["wood_planks"], "count": 1},
        ],
        "materials": {
            "stone": LAYER_INDEX["wall_stone"],
            "wood": LAYER_INDEX["wood_grain"],
            "foliage": LAYER_INDEX["leaves"],
            "metal": LAYER_INDEX["metal"],
        },
        "water": "SWAMP_WATER",
    },
    "north": {
        "terrain": [
            {"base": LAYER_INDEX["grass_a"], "count": 3},
            {"base": LAYER_INDEX["dirt_b"], "count": 1},
            {"base": LAYER_INDEX["stone_varrock"], "count": 1},
            {"base": LAYER_INDEX["wood_grain"], "count": 1},
        ],
        "materials": {
            "stone": LAYER_INDEX["wall_stone"],
            "wood": LAYER_INDEX["wood_grain"],
            "foliage": LAYER_INDEX["leaves"],
            "metal": LAYER_INDEX["metal"],
        },
        "water": "WATER",
    },
}

for _theme in THEMES.values():
    _theme["materials"].update({
        "bark": LAYER_INDEX["bark"],
        "fabric": LAYER_INDEX["fabric"],
        "leather": LAYER_INDEX["fur"],
        "plaster": LAYER_INDEX["plaster"],
        "roof": LAYER_INDEX["roof_shingles"],
        "glass": LAYER_INDEX["gem"],
        "rock": LAYER_INDEX["rock_smooth"],
    })

SELECTED_WATER_TYPES = ["WATER", "WATER_DEEP", "SWAMP_WATER", "ICE", "MUDDY_WATER"]
SELECTED_ENVIRONMENTS = [
    "OVERWORLD", "KHARIDIAN_DESERT", "KHARIDIAN_DESERT_MID",
    "DRAYNOR_MANOR_FOREST", "WILDERNESS_MID",
]

# Licence categories based on RLHD's 000_licenses.txt and repository LICENSE.
# Only categories with redistributable terms are embedded.
JAGEX_DERIVATIVE_EXACT = {
    "hd_brick", "hd_brick_brown", "hd_brick_n", "hd_brick_d",
    "marble_4", "marble_4_low_contrast", "marble_4_n",
    "winter_leaves", "winter_leaves_side", "winter_leaves_top", "winter_leaves_diseased",
    "winter_maple_leaves", "winter_willow_leaves", "autumn_leaves", "autumn_leaves_side",
    "autumn_leaves_top", "autumn_leaves_diseased", "autumn_willow_leaves",
    "leaves_side_alt", "fortis_roads", "hd_iron_bars", "hd_roof_brick_tile",
    "hd_sand_brick", "hd_stone_pattern", "hd_stone_pattern_d", "hd_stone_pattern_n",
}
# Asset families listed as Jagex derivative works by their material names.
JAGEX_PREFIXES = (
    "winter_leaves", "autumn_leaves", "autumn_willow", "hd_brick", "hd_roof_brick_tile",
    "hd_sand_brick", "hd_stone_pattern", "fortis_roads", "hd_iron_bars", "marble_4",
)
CC0_PREFIXES = (
    "abyssal", "bark", "bark_stonepine", "carpet", "caustics", "fur", "gravel",
    "ground_web", "hd_concrete", "hd_crate", "hd_hay", "hd_simple_grain_wood",
    "hd_wood_planks_2", "leaf_a", "leaf_veins", "leaves_1", "metallic_1", "rock_3",
    "rock_4", "rock_5", "rope", "snow_1", "snow_2", "snow_3", "snow_4",
    "smooth_snow", "wall_stone", "wattle_1", "wood_grain_3",
)
BSD2_PREFIXES = ("rock_1", "rock_2", "wood_grain",)
UNSPLASH_PREFIXES = ("sand_",)
PEXELS_PREFIXES = ("wood_grain_2",)
PERMISSION_PREFIXES = ("infernal_cape", "legacy_infernal_cape")
PROJECT_LICENSE_PREFIXES = ("hd_wood_plank_1",)
EXCLUDED_PREFIXES = (
    "transparent", "grass_blade", "colored_grass", "cam_torum_tile_ao",
    "lassar_undercity_tile", "winter_", "painting_", "web",
)


def read_json_lenient(path: Path):
    text = path.read_text(encoding="utf-8")
    if text.startswith("//"):
        text = "\n".join(line for line in text.splitlines() if not line.strip().startswith("//"))
    return json.loads(text)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def stem(name: str) -> str:
    return Path(name).stem.lower()


def license_category(name: str) -> tuple[str, bool, str]:
    s = stem(name)
    if s in JAGEX_DERIVATIVE_EXACT or any(s.startswith(p) for p in JAGEX_PREFIXES):
        return ("jagex-fan-content", False,
                "Derivative of Jagex IP under Fan Content Policy; excluded from BSD-2 and redistribution.")
    if any(s.startswith(p) for p in PERMISSION_PREFIXES):
        return ("permission-required", False, "Used with permission by original artist; permission is not sublicensable.")
    if any(s.startswith(p) for p in PROJECT_LICENSE_PREFIXES):
        return ("117hd-project-license", False, "Licensed to 117HD and future forks; independent project excludes unless permission is obtained.")
    if any(s.startswith(p) for p in PEXELS_PREFIXES):
        return ("Pexels", True, "Pexels license permits free use and modification; attribution not required.")
    if any(s.startswith(p) for p in UNSPLASH_PREFIXES):
        return ("Unsplash", True, "Unsplash license permits free use and modification; attribution retained. Unmodified resale restricted.")
    if any(s.startswith(p) for p in BSD2_PREFIXES):
        return ("BSD-2-Clause", True, "Contributed to RLHD under BSD-2-Clause; attribution retained.")
    if any(s.startswith(p) for p in CC0_PREFIXES):
        return ("CC0-1.0", True, "CC0-1.0 source listed in RLHD texture licence notice.")
    if any(s.startswith(p) for p in EXCLUDED_PREFIXES):
        return ("utility-nonmaterial", False, "Utility or seasonal asset not selected for this material library.")
    return ("BSD-2-Clause", True, "RLHD-authored/project texture covered by the repository BSD-2-Clause license.")


def hex_or_list_to_linear(value, default):
    if value is None:
        return list(default)
    if isinstance(value, str):
        s = value.lstrip("#")
        if len(s) == 6:
            srgb = [int(s[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
        else:
            srgb = list(default)
    elif isinstance(value, (list, tuple)) and len(value) >= 3:
        # RLHD stores linear [0..255] arrays for some values. Values above 1 are linear bytes.
        if max(value[:3]) > 1.0:
            srgb = [max(0.0, min(1.0, v / 255.0)) for v in value[:3]]
        else:
            srgb = list(value[:3])
    else:
        srgb = list(default)
    return [round(srgb_to_linear(v), 6) for v in srgb]


def srgb_to_linear(v: float) -> float:
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def image_rgb(path: Path) -> Image.Image:
    im = Image.open(path)
    if im.mode in ("RGBA", "LA"):
        background = Image.new("RGB", im.size, (0, 0, 0))
        background.paste(im.convert("RGB"))
        im = background
    else:
        im = im.convert("RGB")
    if im.size != (TEXTURE_SIZE, TEXTURE_SIZE):
        im = im.resize((TEXTURE_SIZE, TEXTURE_SIZE), Image.Resampling.LANCZOS)
    return im


def derive_normal_map(im: Image.Image, strength: float = 2.6) -> bytes:
    w, h = im.size
    lum = []
    px = im.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            lum.append(0.2126 * r + 0.7152 * g + 0.0722 * b)
    out = Image.new("RGB", (w, h))
    op = out.load()
    for y in range(h):
        ym = (y - 1) % h
        yp = (y + 1) % h
        row = y * w
        for x in range(w):
            xm = (x - 1) % w
            xp = (x + 1) % w
            dx = (lum[row + xp] - lum[row + xm]) * strength / 255.0
            dy = (lum[yp * w + x] - lum[ym * w + x]) * strength / 255.0
            nx, ny, nz = -dx, dy, 1.0
            length = max(1e-6, (nx * nx + ny * ny + nz * nz) ** 0.5)
            op[x, y] = (
                int(round((nx / length * 0.5 + 0.5) * 255)),
                int(round((ny / length * 0.5 + 0.5) * 255)),
                int(round((nz / length * 0.5 + 0.5) * 255)),
            )
    buf = io.BytesIO()
    out.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def average_linear_luma(im: Image.Image) -> float:
    px = im.resize((64, 64), Image.Resampling.BILINEAR).load()
    total = 0.0
    for y in range(64):
        for x in range(64):
            r, g, b = px[x, y]
            total += (0.2126 * srgb_to_linear(r / 255.0)
                      + 0.7152 * srgb_to_linear(g / 255.0)
                      + 0.0722 * srgb_to_linear(b / 255.0))
    return round(total / (64 * 64), 6)


def find_texture(tex_dir: Path, name: str | None) -> Path | None:
    if not name:
        return None
    for ext in (".jpg", ".png", ".jpeg"):
        p = tex_dir / (name + ext)
        if p.exists():
            return p
    return None


def git_commit(repo: Path) -> str:
    try:
        return subprocess.check_output(
            ["git", "-C", str(repo), "rev-parse", "HEAD"], text=True, stderr=subprocess.DEVNULL
        ).strip()
    except Exception:
        return "unknown"


def optional_linear(value):
    if value is None:
        return None
    return hex_or_list_to_linear(value, [0.0, 0.0, 0.0])


def prompt_color(value):
    return optional_linear(value)


def parse_aabb(raw):
    """Normalize RLHD AABB variants to [minX, minZ, maxX, maxZ, minPlane, maxPlane]."""
    if not isinstance(raw, (list, tuple)):
        return None
    v = [int(x) for x in raw]
    if len(v) == 2:
        x, z = v
        return [x, z, x, z, 0, 3]
    if len(v) == 3:
        x, z, plane = v
        return [x, z, x, z, plane, plane]
    if len(v) == 4:
        x1, z1, x2, z2 = v
        return [min(x1, x2), min(z1, z2), max(x1, x2), max(z1, z2), 0, 3]
    if len(v) == 5:
        x1, z1, x2, z2, plane = v
        return [min(x1, x2), min(z1, z2), max(x1, x2), max(z1, z2), plane, plane]
    if len(v) >= 6:
        x1, z1, p1, x2, z2, p2 = v[:6]
        return [min(x1, x2), min(z1, z2), max(x1, x2), max(z1, z2), min(p1, p2), max(p1, p2)]
    return None


def semantic_material(name):
    n = (name or "").upper()
    if any(w in n for w in ("LEAF", "LEAVES", "FOLIAGE", "LEAFY")):
        return "foliage"
    if "BARK" in n:
        return "bark"
    if any(w in n for w in ("WOOD", "PLANK", "TIMBER", "CRATE")):
        return "wood"
    if any(w in n for w in ("METAL", "IRON", "STEEL", "BRONZE", "GOLD", "COPPER", "MITHRIL",
                            "ADAMANT", "RUNE", "SILVER", "BRASS", "CHAIN", "PLATE")):
        return "metal"
    if any(w in n for w in ("ROOF", "SHINGLE", "THATCH", "HAY")):
        return "roof"
    if any(w in n for w in ("BRICK", "STONE", "ROCK", "MARBLE", "GRANITE", "SLATE", "CONCRETE",
                            "WALL", "COBBLE")):
        return "stone"
    if any(w in n for w in ("PLASTER", "WATTLE", "STUCCO")):
        return "plaster"
    if any(w in n for w in ("FABRIC", "CLOTH", "CARPET", "LINEN", "SILK", "WOOL", "CANVAS", "RUG")):
        return "fabric"
    if any(w in n for w in ("LEATHER", "FUR", "HIDE", "SUEDE")):
        return "leather"
    if any(w in n for w in ("GLASS", "GEM", "CRYSTAL")):
        return "glass"
    if any(w in n for w in ("WATER", "LAVA", "MAGMA")):
        return "water"
    return None


def normalize_name(name):
    return re.sub(r"[^a-z0-9]+", "_", (name or "").lower()).strip("_")


def area_theme(name):
    n = (name or "").upper()
    if any(w in n for w in ("DESERT", "KHARID", "ALUFT", "SOPHANEM", "BANDIT_CAMP")):
        return "desert"
    if any(w in n for w in ("SWAMP", "BOG", "MARSH")):
        return "swamp"
    if any(w in n for w in ("WILDERNESS", "FREMENNIK", "RELLEKKA", "TROLLWEISS", "GOD_WARS",
                            "LUNAR", "SNOW", "FROZEN", "ICE")):
        return "north"
    return None


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit("Usage: python scripts/import-rlhd-assets.py <path-to-RLHD> [--audit-only]")
    rlhd = Path(sys.argv[1]).resolve()
    audit_only = "--audit-only" in sys.argv
    scene = rlhd / SCENE_DIR
    tex_dir = scene / "textures"
    if not (rlhd / "LICENSE").exists() or not tex_dir.exists():
        sys.exit(f"Not an RLHD checkout: {rlhd}")
    license_path = tex_dir / "000_licenses.txt"
    if not license_path.exists():
        sys.exit("RLHD texture licence notice (000_licenses.txt) not found")

    materials = read_json_lenient(scene / "materials.json")
    ground_materials = read_json_lenient(scene / "ground_materials.json")
    environments = read_json_lenient(scene / "environments.json")
    water_types = read_json_lenient(scene / "water_types.json")
    tile_overrides = read_json_lenient(scene / "tile_overrides.json")
    model_overrides = read_json_lenient(scene / "model_overrides.json")
    sky_presets = read_json_lenient(scene / "sky_presets.json")
    lights = read_json_lenient(scene / "lights.json")
    areas = read_json_lenient(scene / "areas.json")
    gamevals_raw = scene / "gamevals.json"
    gamevals = read_json_lenient(gamevals_raw) if gamevals_raw.exists() else None

    # Image inventory and licence classification.
    inventory = []
    cat_counts = Counter()
    for p in sorted(tex_dir.iterdir()):
        if p.suffix.lower() not in (".png", ".jpg", ".jpeg"):
            continue
        try:
            with Image.open(p) as im:
                dims = [im.width, im.height]
                mode = im.mode
        except Exception as exc:
            dims = None
            mode = f"error:{exc}"
        cat, redistributable, note = license_category(p.name)
        cat_counts[cat] += 1
        inventory.append({
            "file": p.name,
            "stem": stem(p.name),
            "bytes": p.stat().st_size,
            "width": dims[0] if dims else None,
            "height": dims[1] if dims else None,
            "mode": mode,
            "sha256": sha256_file(p),
            "license": cat,
            "redistributable": redistributable,
            "licenseNote": note,
        })

    material_names = [m.get("name") for m in materials if m.get("name")]
    texture_names = {entry["stem"] for entry in inventory}
    material_texture_refs = sorted({m.get("name", "").lower() for m in materials
                                    if m.get("name", "").lower() in texture_names})
    counts = {
        "textureImages": len(inventory),
        "textureBytes": sum(i["bytes"] for i in inventory),
        "textureBytesByLicence": dict(sorted(Counter(
            {"license": i["license"], "bytes": i["bytes"]} for i in inventory
        ).items())) if False else {},
        "materials": len(materials),
        "materialsWithVanillaTexture": sum(1 for m in materials if "vanillaTextureIndex" in m),
        "materialsWithParent": sum(1 for m in materials if m.get("parent")),
        "materialsWithNormalMap": sum(1 for m in materials if m.get("normalMap")),
        "groundMaterials": len(ground_materials),
        "groundMaterialVariants": len({m for g in ground_materials for m in g.get("materials", [])}),
        "environments": len(environments),
        "waterTypes": len(water_types),
        "tileOverrides": len(tile_overrides),
        "tileOverridesWithIds": sum(1 for t in tile_overrides if t.get("underlayIds") or t.get("overlayIds")),
        "modelOverrides": len(model_overrides),
        "modelOverridesWithNpcIds": sum(1 for m in model_overrides if m.get("npcIds")),
        "modelOverridesWithObjectIds": sum(1 for m in model_overrides if m.get("objectIds")),
        "modelOverridesWithBaseMaterial": sum(1 for m in model_overrides if m.get("baseMaterial")),
        "skyPresets": len(sky_presets),
        "lights": len(lights),
        "areas": len(areas),
        "gamevalsBytes": gamevals_raw.stat().st_size if gamevals_raw.exists() else 0,
        "gamevalsEntries": len(gamevals) if isinstance(gamevals, (list, dict)) else 0,
        "imagesByLicence": dict(sorted(cat_counts.items())),
        "materialsReferencingLocalTextures": len(material_texture_refs),
    }
    by_license_bytes = Counter()
    for item in inventory:
        by_license_bytes[item["license"]] += item["bytes"]
    counts["textureBytesByLicence"] = dict(sorted(by_license_bytes.items()))

    if audit_only:
        print(json.dumps(counts, indent=2))
        return

    # Build selected layers and embedded payloads.
    textures_payload = {}
    layers_meta = []
    provenance = []
    missing = []
    for idx, (name, full, albedo_stem, normal_stem, roughness, emissive, category) in enumerate(LAYERS):
        albedo_path = find_texture(tex_dir, albedo_stem)
        normal_path = find_texture(tex_dir, normal_stem)
        if albedo_path is None and normal_path is None:
            missing.append(name)
            continue
        albedo_tex = None
        normal_tex = None
        avg_luma = 1.0
        if albedo_path is not None:
            cat, redistributable, note = license_category(albedo_path.name)
            if not redistributable:
                sys.exit(f"Selected albedo {albedo_path.name} has non-redistributable licence: {cat}")
            im = image_rgb(albedo_path)
            buf = io.BytesIO()
            if albedo_path.suffix.lower() in (".jpg", ".jpeg"):
                im.save(buf, format="JPEG", quality=92, optimize=True)
                mime = "image/jpeg"
            else:
                im.save(buf, format="PNG", optimize=True)
                mime = "image/png"
            data = buf.getvalue()
            albedo_tex = f"layer_{idx:02d}_albedo"
            textures_payload[albedo_tex] = {"mime": mime, "data": data}
            avg_luma = average_linear_luma(im)
            provenance.append({
                "layer": name, "role": "albedo", "source": albedo_path.name,
                "sha256": sha256_file(albedo_path), "output": albedo_tex,
                "transform": "rgb-normalized", "license": cat, "licenseNote": note,
            })
        else:
            # Normal-only layers (water wave maps) still need a neutral albedo sampled by the array.
            im = Image.new("RGB", (TEXTURE_SIZE, TEXTURE_SIZE), (128, 128, 128))
            buf = io.BytesIO()
            im.save(buf, format="PNG", optimize=True)
            albedo_tex = f"layer_{idx:02d}_albedo"
            textures_payload[albedo_tex] = {"mime": "image/png", "data": buf.getvalue()}
            provenance.append({
                "layer": name, "role": "albedo", "source": None, "sha256": None,
                "output": albedo_tex, "transform": "neutral-placeholder",
                "license": "generated", "licenseNote": "Generated neutral placeholder for normal-only layer.",
            })
        if normal_path is not None:
            cat, redistributable, note = license_category(normal_path.name)
            if not redistributable:
                sys.exit(f"Selected normal {normal_path.name} has non-redistributable licence: {cat}")
            im = image_rgb(normal_path)
            buf = io.BytesIO()
            im.save(buf, format="PNG", optimize=True)
            data = buf.getvalue()
            normal_tex = f"layer_{idx:02d}_normal"
            textures_payload[normal_tex] = {"mime": "image/png", "data": data}
            provenance.append({
                "layer": name, "role": "normal", "source": normal_path.name,
                "sha256": sha256_file(normal_path), "output": normal_tex,
                "transform": "rgb-normalized", "license": cat, "licenseNote": note,
            })
        elif albedo_path is not None:
            im = image_rgb(albedo_path)
            data = derive_normal_map(im)
            normal_tex = f"layer_{idx:02d}_normal"
            textures_payload[normal_tex] = {"mime": "image/png", "data": data}
            provenance.append({
                "layer": name, "role": "normal", "source": albedo_path.name,
                "sha256": sha256_file(albedo_path), "output": normal_tex,
                "transform": "derived-normal-from-luma", "license": "derived",
                "licenseNote": "Normal map derived from the selected redistributable albedo.",
            })
        else:
            normal_tex = None
        layers_meta.append({
            "index": idx,
            "name": name,
            "description": full,
            "category": category,
            "albedo": albedo_tex,
            "normal": normal_tex,
            "roughness": roughness,
            "emissive": emissive,
            "avgLuma": avg_luma,
        })
    if missing:
        sys.exit(f"Missing selected RLHD textures: {', '.join(missing)}")

    # Convert selected RLHD material definitions.
    mat_by_name = {m.get("name"): m for m in materials if m.get("name")}
    converted_materials = {}
    for name in sorted({layer[2] for layer in LAYERS if layer[2]}):
        rlhd_name = name.upper()
        mat = mat_by_name.get(rlhd_name)
        # RLHD drops implicit normal references in some versions; enrich by file convention.
        converted_materials[rlhd_name] = {
            "normalMap": (mat or {}).get("normalMap"),
            "displacementScale": (mat or {}).get("displacementScale"),
            "specularStrength": (mat or {}).get("specularStrength"),
            "specularGloss": (mat or {}).get("specularGloss"),
            "brightness": (mat or {}).get("brightness", 1.0),
            "overrideBaseColor": bool((mat or {}).get("overrideBaseColor", False)),
        }

    # Convert water types with RLHD Java defaults.
    water_by_name = {w.get("name"): w for w in water_types if w.get("name")}
    default_water = {
        "specularStrength": 0.5, "specularGloss": 500.0, "normalStrength": 0.09,
        "baseOpacity": 0.5, "fresnelAmount": 1.0, "duration": 1.0, "hasFoam": True,
    }
    default_surface = [1.0, 1.0, 1.0]
    default_foam_srgb = [176 / 255, 164 / 255, 146 / 255]
    default_depth_srgb = [0 / 255, 117 / 255, 142 / 255]
    converted_water = {}
    for name in SELECTED_WATER_TYPES:
        w = water_by_name.get(name, {})
        merged = {**default_water, **w}
        converted_water[name] = {
            "source": name,
            "specularStrength": float(merged.get("specularStrength", 0.5)),
            "specularGloss": float(merged.get("specularGloss", 500.0)),
            "normalStrength": float(merged.get("normalStrength", 0.09)),
            "baseOpacity": float(merged.get("baseOpacity", 0.5)),
            "fresnelAmount": float(merged.get("fresnelAmount", 1.0)),
            "duration": float(merged.get("duration", 1.0)),
            "hasFoam": bool(merged.get("hasFoam", True)),
            "flat": bool(merged.get("flat", False)),
            "surfaceColor": hex_or_list_to_linear(merged.get("surfaceColor"), default_surface),
            "foamColor": hex_or_list_to_linear(merged.get("foamColor"), [srgb_to_linear(v) for v in default_foam_srgb]),
            "depthColor": hex_or_list_to_linear(merged.get("depthColor"), [srgb_to_linear(v) for v in default_depth_srgb]),
            "normalMap": merged.get("normalMap", "WATER_NORMAL_MAP_1"),
        }

    # Convert all area environments (prefer unconditional entries when duplicates exist).
    def env_score(e):
        score = sum(4 for k in ("ambientColor", "directionalColor", "fogColor", "fogDepth", "shadowAngles") if k in e)
        if "sky" in e:
            score += 2
        for k in ("condition", "varbitCondition", "varpCondition", "isPohTheme", "isLegacyTob", "key"):
            if k in e:
                score -= 8
        if e.get("description"):
            score -= 1
        return score

    env_entries = []
    for order, e in enumerate(environments):
        area = e.get("area")
        if not area:
            continue
        env_entries.append((env_score(e), -order, area, e))
    env_entries.sort(reverse=True)
    selected_env = {}
    for _score, _order, area, e in env_entries:
        if area not in selected_env:
            selected_env[area] = e
    converted_env = {}
    for area, e in sorted(selected_env.items()):
        prof = {"source": area}
        for key in ("ambientColor", "directionalColor", "fogColor", "waterColor", "underglowColor",
                    "waterCausticsColor"):
            if key in e:
                prof[key] = optional_linear(e.get(key))
        for key in ("ambientStrength", "directionalStrength", "fogDepth", "groundFogStart",
                    "groundFogEnd", "groundFogOpacity", "windAngle", "windSpeed", "windStrength"):
            if key in e:
                prof[key] = float(e.get(key))
        if "shadowAngles" in e:
            prof["shadowAngles"] = [int(x) for x in e["shadowAngles"][:2]]
        if "sky" in e and isinstance(e["sky"], dict):
            prof["sky"] = e["sky"]
        if any(k in e for k in ("condition", "varbitCondition", "varpCondition")):
            prof["conditional"] = True
        converted_env[area] = prof

    def is_conditional_env(e):
        return any(k in e for k in ("condition", "varbitCondition", "varpCondition"))

    unconditional_env = {a: e for a, e in selected_env.items() if not is_conditional_env(e)}
    env_areas = []
    for a in areas:
        name = a.get("name")
        if name not in unconditional_env:
            continue
        boxes = []
        for raw in a.get("aabbs") or []:
            box = parse_aabb(raw)
            if box is not None:
                boxes.append(box)
        if boxes:
            env_areas.append({
                "name": name,
                "theme": area_theme(name),
                "boxes": boxes,
            })
    mapped_env_names = {a["name"] for a in env_areas}
    env_without_boxes = sorted(set(converted_env) - mapped_env_names)

    def convert_sky(sky):
        out = {k: v for k, v in sky.items() if k not in ("profile", "customGradient")}
        for key in ("nightAmbientColor", "moonDiskColor", "nightHorizonColor", "moonDirectionalColor"):
            if key in out:
                out[key] = optional_linear(out[key])
        for key in ("moonAngles", "sunAngles"):
            if key in out and isinstance(out[key], list):
                out[key] = [float(x) for x in out[key][:2]]
        if isinstance(sky.get("profile"), dict):
            profile = {}
            for band, stops in sky["profile"].items():
                if not isinstance(stops, list):
                    continue
                converted_stops = []
                for stop in stops:
                    if isinstance(stop, dict) and "color" in stop:
                        converted_stops.append({
                            "altitude": float(stop.get("altitude", 0)),
                            "color": optional_linear(stop["color"]),
                        })
                profile[band] = converted_stops
            out["profile"] = profile
        return out

    converted_skies = {s.get("name"): convert_sky(s) for s in sky_presets if s.get("name")}

    # Coordinate-based RLHD point lights are directly usable without object-ID mapping.
    coordinate_lights = []
    for light in lights:
        if not isinstance(light.get("worldX"), (int, float)) or not isinstance(light.get("worldY"), (int, float)):
            continue
        if light.get("condition"):
            continue
        color = hex_or_list_to_linear(light.get("color"), [1.0, 0.8, 0.5])
        strength = float(light.get("strength", 1.0) or 0)
        if strength <= 0:
            continue
        offset = light.get("offset") if isinstance(light.get("offset"), list) and len(light["offset"]) >= 3 else [0, 0, 0]
        radius = max(128.0, float(light.get("radius", 600) or 600)) / 128.0
        x = round(float(light["worldX"]) + 0.5 + float(offset[0]) / 128.0, 3)
        z = round(float(light["worldY"]) + 0.5 + float(offset[2]) / 128.0, 3)
        y = round((float(offset[1]) + float(light.get("height", 60) or 60)) / 128.0, 3)
        coordinate_lights.append({
            "x": x, "y": max(0.3, y), "z": z,
            "plane": int(light.get("plane", -1)) if light.get("plane") is not None else -1,
            "color": color,
            "strength": round(min(1.8, max(0.08, strength * 0.05)), 3),
            "radius": round(min(18.0, max(2.0, radius)), 3),
            "kind": {"PULSE": 1, "FLICKER": 2}.get(light.get("type"), 0),
            "name": light.get("description", ""),
        })
    object_light_templates = {}
    for light in lights:
        ids = light.get("objectIds")
        if not ids or light.get("condition"):
            continue
        color = hex_or_list_to_linear(light.get("color"), [1.0, 0.8, 0.5])
        strength = float(light.get("strength", 1.0) or 0)
        if strength <= 0:
            continue
        offset = light.get("offset") if isinstance(light.get("offset"), list) and len(light["offset"]) >= 3 else [0, 0, 0]
        oy = float(offset[1]) if float(offset[1]) != 0 else float(light.get("height", 100) or 100)
        template = {
            "dx": round(float(offset[0]) / 128.0, 3),
            "dy": round(max(0.2, oy / 128.0), 3),
            "dz": round(float(offset[2]) / 128.0, 3),
            "color": color,
            "strength": round(min(1.8, max(0.08, strength * 0.05)), 3),
            "radius": round(min(18.0, max(2.0, float(light.get("radius", 600) or 600) / 128.0)), 3),
            "kind": {"PULSE": 1, "FLICKER": 2}.get(light.get("type"), 0),
        }
        for name in ids:
            key = normalize_name(name)
            if not key:
                continue
            object_light_templates.setdefault(key, []).append(template)
    light_counts = {
        "total": len(lights),
        "coordinate": len(coordinate_lights),
        "objectKeyed": len(lights) - len(coordinate_lights),
        "objectLightNames": len(object_light_templates),
        "objectLightTemplates": sum(len(v) for v in object_light_templates.values()),
        "planes": sorted({l["plane"] for l in coordinate_lights}),
    }
    OUTPUT_LIGHT_MODULE.write_text(
        "// Generated by scripts/import-rlhd-assets.py. Do not edit by hand.\n"
        "// Coordinate-based RLHD light definitions; see assets/rlhd/ATTRIBUTION.md.\n"
        "export const RLHD_LIGHTS = "
        + json.dumps({"version": 1, "source": {"repository": RLHD_URL, "commit": git_commit(rlhd), "snapshot": "7084736"}, "counts": light_counts, "lights": coordinate_lights, "objectLights": object_light_templates}, separators=(",", ":"), ensure_ascii=True)
        + ";\nexport default RLHD_LIGHTS;\n",
        encoding="utf-8",
    )

    # Cross-revision compatibility data: semantic material map + name-indexed model overrides.
    semantic_materials = {}
    for name in material_names:
        mapped = semantic_material(name)
        if mapped:
            semantic_materials[name] = mapped

    def merge_override(mapping, name, entry):
        key = normalize_name(name)
        if not key:
            return
        existing = mapping.setdefault(key, {
            "baseMaterial": None,
            "material": None,
            "hideVanillaShadows": False,
            "flatNormals": False,
            "description": "",
        })
        if entry.get("baseMaterial"):
            existing["baseMaterial"] = entry["baseMaterial"]
            mapped = semantic_material(entry["baseMaterial"])
            if mapped:
                existing["material"] = mapped
        if entry.get("hideVanillaShadows"):
            existing["hideVanillaShadows"] = True
        if entry.get("flatNormals"):
            existing["flatNormals"] = True
        existing["description"] = entry.get("description") or existing["description"]

    npc_overrides = {}
    object_overrides_audit = {}
    for entry in model_overrides:
        for n in entry.get("npcIds") or []:
            merge_override(npc_overrides, n, entry)
        for n in entry.get("objectIds") or []:
            merge_override(object_overrides_audit, n, entry)
    npc_overrides = dict(sorted(npc_overrides.items()))
    object_overrides_audit = dict(sorted(object_overrides_audit.items()))
    compat_counts = {
        "materialNamesSemantic": len(semantic_materials),
        "npcOverrideNames": len(npc_overrides),
        "npcOverrideSemanticMaterials": sum(1 for o in npc_overrides.values() if o.get("material")),
        "objectOverrideNames": len(object_overrides_audit),
        "objectOverrideSemanticMaterials": sum(1 for o in object_overrides_audit.values() if o.get("material")),
        "environmentAreasMapped": len(env_areas),
        "environmentAreasUnmapped": len(env_without_boxes),
        "skyPresetsConverted": len(converted_skies),
    }

    # Emit module.
    encoded_textures = {
        name: {"mime": entry["mime"], "base64": base64.b64encode(entry["data"]).decode("ascii")}
        for name, entry in sorted(textures_payload.items())
    }
    module_data = {
        "version": 1,
        "source": {"repository": RLHD_URL, "commit": git_commit(rlhd), "snapshot": "7084736"},
        "textureSize": TEXTURE_SIZE,
        "layers": layers_meta,
        "textures": encoded_textures,
        "themes": THEMES,
        "water": converted_water,
        "materials": converted_materials,
        "environments": converted_env,
    }
    module_lines = [
        "// Generated by scripts/import-rlhd-assets.py. Do not edit by hand.",
        "// Selected assets from 117HD/RLHD; see assets/rlhd/ATTRIBUTION.md.",
        "export const RLHD_ASSET_LIBRARY = " + json.dumps(module_data, separators=(",", ":"), ensure_ascii=True) + ";",
        "export default RLHD_ASSET_LIBRARY;",
        "",
    ]
    OUTPUT_MODULE.write_text("\n".join(module_lines), encoding="utf-8")

    env_module_data = {
        "version": 1,
        "source": module_data["source"],
        "environments": converted_env,
        "areas": env_areas,
        "skies": converted_skies,
        "water": converted_water,
    }
    OUTPUT_ENV_MODULE.write_text(
        "// Generated by scripts/import-rlhd-assets.py. Do not edit by hand.\n"
        "// Licensed RLHD environment metadata; see assets/rlhd/ATTRIBUTION.md.\n"
        "export const RLHD_ENVIRONMENT_LIBRARY = "
        + json.dumps(env_module_data, separators=(",", ":"), ensure_ascii=True)
        + ";\nexport default RLHD_ENVIRONMENT_LIBRARY;\n",
        encoding="utf-8",
    )

    compat_module_data = {
        "version": 1,
        "source": module_data["source"],
        "semanticMaterials": semantic_materials,
        "npcOverrides": npc_overrides,
    }
    OUTPUT_COMPAT_MODULE.write_text(
        "// Generated by scripts/import-rlhd-assets.py. Do not edit by hand.\n"
        "// Cross-revision name/semantic compatibility data derived from RLHD metadata.\n"
        "export const RLHD_COMPAT = "
        + json.dumps(compat_module_data, separators=(",", ":"), ensure_ascii=True)
        + ";\nexport default RLHD_COMPAT;\n",
        encoding="utf-8",
    )
    ground_materials_semantic = [
        {"name": g.get("name"), "materials": g.get("materials", []),
         "semantic": sorted({m for mat in g.get("materials", []) if (m := semantic_material(mat))})}
        for g in ground_materials if g.get("name")
    ]
    object_override_runtime = {
        k: [v["material"], (1 if v.get("hideVanillaShadows") else 0) | (2 if v.get("flatNormals") else 0)]
        for k, v in object_overrides_audit.items()
        if v.get("material") or v.get("hideVanillaShadows") or v.get("flatNormals")
    }
    OUTPUT_COMPAT_OBJECTS.write_text(
        "// Generated by scripts/import-rlhd-assets.py. Do not edit by hand.\n"
        "// Name-indexed RLHD object override semantics for verified cross-revision matching.\n"
        "export const RLHD_COMPAT_OBJECTS = "
        + json.dumps(object_override_runtime, separators=(",", ":"), ensure_ascii=True)
        + ";\nexport default RLHD_COMPAT_OBJECTS;\n",
        encoding="utf-8",
    )
    OUTPUT_COMPAT_AUDIT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_COMPAT_AUDIT.write_text(json.dumps({
        "source": module_data["source"],
        "counts": compat_counts,
        "modelGroupSemanticMaterials": {
            "npc": {k: v.get("material") for k, v in npc_overrides.items() if v.get("material")},
            "objectCount": sum(1 for v in object_overrides_audit.values() if v.get("material")),
        },
        "npcOverrides": npc_overrides,
        "objectOverrides": {
            k: [v["material"], (1 if v.get("hideVanillaShadows") else 0) | (2 if v.get("flatNormals") else 0)]
            for k, v in object_overrides_audit.items()
            if v.get("material") or v.get("hideVanillaShadows") or v.get("flatNormals")
        },
        "groundMaterials": ground_materials_semantic,
        "semanticMaterials": semantic_materials,
        "notes": [
            "Name matches are normalized (lowercase alphanumeric tokens) and must still be verified per asset.",
            "Object overrides are kept for offline cross-revision matching; runtime loc name lookup is not yet wired.",
            "Numeric modern OSRS IDs in RLHD are never assumed to match revision-289 IDs.",
        ],
    }, indent=2) + "\n", encoding="utf-8")

    # Manifest and audit artefacts.
    integrated_counts = {
        "logicalLayers": len(layers_meta),
        "texturesEmbedded": len(encoded_textures),
        "sourceTextureFilesUsed": len({p["source"] for p in provenance if p["source"] and p["transform"] != "derived-normal-from-luma"}),
        "derivedNormalMaps": sum(1 for p in provenance if p["transform"] == "derived-normal-from-luma"),
        "placeholderTextures": sum(1 for p in provenance if p["transform"] == "neutral-placeholder"),
        "themes": len(THEMES),
        "waterTypes": len(converted_water),
        "environments": len(converted_env),
        "materials": len(converted_materials),
        "environmentAreasMapped": len(env_areas),
        "environmentProfilesConverted": len(converted_env),
        "skyPresetsConverted": len(converted_skies),
        "semanticMaterialNames": len(semantic_materials),
        "npcModelOverridesIndexed": len(npc_overrides),
        "coordinatePointLights": len(coordinate_lights),
        "objectKeyedPointLightsExcluded": light_counts["objectKeyed"],
        "objectPointLightNames": light_counts["objectLightNames"],
        "objectPointLightTemplates": light_counts["objectLightTemplates"],
    }
    manifest = {
        "generator": "scripts/import-rlhd-assets.py",
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": {"repository": RLHD_URL, "commit": git_commit(rlhd), "auditedEarlierSnapshot": "7084736a64b3c768eb6e7a3de838623fce6366f6"},
        "outputs": {
            "module": "src/material-assets.mjs",
            "moduleSha256": sha256_file(OUTPUT_MODULE),
            "attribution": "assets/rlhd/ATTRIBUTION.md",
        },
        "licencePolicy": {
            "included": ["CC0-1.0", "BSD-2-Clause", "Unsplash", "Pexels"],
            "excluded": ["jagex-fan-content", "permission-required", "117hd-project-license", "utility-nonmaterial"],
            "embeddedCategories": sorted({p["license"] for p in provenance}),
        },
        "inventoryCounts": counts,
        "integratedCounts": integrated_counts,
        "compatibility": compat_counts,
        "extraOutputs": {
            "environmentModule": "src/environment-assets.mjs",
            "environmentModuleSha256": sha256_file(OUTPUT_ENV_MODULE),
            "compatModule": "src/compat-assets.mjs",
            "compatModuleSha256": sha256_file(OUTPUT_COMPAT_MODULE),
            "compatObjectsModule": "src/compat-objects.mjs",
            "compatObjectsModuleSha256": sha256_file(OUTPUT_COMPAT_OBJECTS),
            "compatAudit": "assets/rlhd/compatibility.json",
            "lightModule": "src/light-assets.mjs",
            "lightModuleSha256": sha256_file(OUTPUT_LIGHT_MODULE),
        },
        "layers": layers_meta,
        "provenance": provenance,
    }
    OUTPUT_MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    OUTPUT_INVENTORY.write_text(json.dumps({
        "source": RLHD_URL,
        "commit": git_commit(rlhd),
        "counts": counts,
        "images": inventory,
        "materialDefinitions": {
            "names": material_names,
            "referencedLocalTextures": material_texture_refs,
        },
    }, indent=2) + "\n", encoding="utf-8")
    OUTPUT_LICENSE.write_text((rlhd / "LICENSE").read_text(encoding="utf-8"), encoding="utf-8")
    OUTPUT_TEXTURE_LICENSE.write_text(license_path.read_text(encoding="utf-8"), encoding="utf-8")

    # Attribution markdown.
    attr_lines = [
        "# 117HD / RLHD asset attribution",
        "",
        "The assets embedded in `src/material-assets.mjs` were selected from",
        f"[117HD/RLHD]({RLHD_URL}) at commit `{git_commit(rlhd)}`.",
        "RLHD's source code and original project assets are licensed under the",
        "BSD 2-Clause License (`LICENSE-117HD.txt`). The RLHD texture licence",
        "notice (`000_licenses.txt`) was audited file by file; excluded assets",
        "(Jagex derivative works under the Fan Content Policy, permission-only",
        "art, project-restricted assets) are not embedded.",
        "",
        "Selected asset sources and their licences:",
        "",
        "| Layer | Source | Licence | Attribution |",
        "|---|---|---|---|",
    ]
    attribution_map = {
        "CC0-1.0": "RLHD texture licence notice; upstream CC0 sources include ambientCG, 3dtextures.me, TextureCan, OpenGameArt and CC0-Textures.",
        "BSD-2-Clause": "RLHD/contributors, BSD-2-Clause.",
        "Unsplash": "Romain Dancre on Unsplash, Unsplash License.",
        "Pexels": "Pexels, Pexels License.",
        "generated": "Generated by this project.",
        "derived": "Derived from the selected redistributable albedo by this project.",
    }
    seen_sources = set()
    for p in provenance:
        key = (p["layer"], p["source"], p["license"])
        if key in seen_sources:
            continue
        seen_sources.add(key)
        attr_lines.append(
            f"| {p['layer']} | {p['source'] or '(generated)'} | {p['license']} | {attribution_map.get(p['license'], '')} |"
        )
    attr_lines += [
        "",
        "Excluded asset families (not redistributed):",
        "- Jagex derivative works under the Jagex Fan Content Policy (for example HD_BRICK*, MARBLE_4*, WINTER/AUTUMN leaves, FORTIS_ROADS, HD_IRON_BARS, HD_ROOF_BRICK_TILE, HD_SAND_BRICK, HD_STONE_PATTERN*).",
        "- Permission-only artwork (infernal cape textures).",
        "- Assets restricted to 117HD and future forks (HD_WOOD_PLANK_1) and unused Pexels wood variant (WOOD_GRAIN_2).",
        "- Seasonal, utility and non-material textures.",
        "",
        "See `assets/rlhd/inventory.json` for the full file-level audit and",
        "`docs/rlhd-audit.md` for compatibility findings.",
        "",
    ]
    OUTPUT_ATTRIBUTION.write_text("\n".join(attr_lines), encoding="utf-8")

    # Audit report.
    excluded_counts = {
        cat: count for cat, count in sorted(cat_counts.items())
        if cat not in ("CC0-1.0", "BSD-2-Clause", "Unsplash", "Pexels")
    }
    report = [
        "# 117HD/RLHD asset audit and import",
        "",
        f"Audited RLHD commit `{git_commit(rlhd)}` ({RLHD_URL}).",
        "The audit and conversion are reproducible with `python scripts/import-rlhd-assets.py <RLHD checkout>`;",
        "`assets/rlhd/inventory.json` contains per-file hashes and licence categories.",
        "",
        "## Inventory",
        "",
        "| Category | Count | Notes |",
        "|---|---|---|",
        f"| Texture images | {counts['textureImages']} | {counts['textureBytes'] / 1048576:.2f} MiB; 256x256 and 128x128 source textures |",
        f"| Materials | {counts['materials']} | {counts['materialsWithVanillaTexture']} map legacy texture IDs; {counts['materialsWithParent']} inherit; {counts['materialsWithNormalMap']} define normal maps |",
        f"| Ground materials | {counts['groundMaterials']} | {counts['groundMaterialVariants']} referenced material variants |",
        f"| Water types | {counts['waterTypes']} | surface/foam/depth colours, opacity, Fresnel, normals, duration |",
        f"| Environments | {counts['environments']} | area-keyed ambient/directional/fog/wind/water overrides |",
        f"| Tile overrides | {counts['tileOverrides']} | {counts['tileOverridesWithIds']} keyed by underlay/overlay IDs |",
        f"| Model overrides | {counts['modelOverrides']} | {counts['modelOverridesWithNpcIds']} NPC groups, {counts['modelOverridesWithObjectIds']} object groups, {counts['modelOverridesWithBaseMaterial']} material/UV entries |",
        f"| Sky presets | {counts['skyPresets']} | CSV keyframed sky gradients |",
        f"| Point lights | {counts['lights']} | static and dynamic object/area light definitions |",
        f"| Areas | {counts['areas']} | named AABB regions for environment/light scoping |",
        f"| Gamevals | {counts['gamevalsEntries']} top-level tables | {counts['gamevalsBytes'] / 1048576:.2f} MiB modern OSRS ID/reference data |",
        "",
        "### Licence audit",
        "",
        "| Licence category | Images | Redistributable policy |",
        "|---|---|---|",
    ]
    licence_policy_text = {
        "CC0-1.0": "Reusable/adaptable/redistributable with source notice.",
        "BSD-2-Clause": "Reusable with copyright and licence notice.",
        "Unsplash": "Free use/modification, attribution retained; unmodified resale restricted.",
        "Pexels": "Free use/modification, attribution not required.",
        "jagex-fan-content": "Excluded: derivative of Jagex IP, Fan Content Policy, not BSD-2.",
        "permission-required": "Excluded: artist permission not sublicensable.",
        "117hd-project-license": "Excluded: licensed to 117HD and forks, not this independent project.",
        "utility-nonmaterial": "Excluded: utility/seasonal/non-material asset.",
    }
    for cat, count in sorted(cat_counts.items()):
        report.append(f"| {cat} | {count} | {licence_policy_text.get(cat, '')} |")
    report += [
        "",
        "Full notices: `assets/rlhd/ATTRIBUTION.md` and `assets/rlhd/LICENSE-117HD.txt`.",
        "Excluded non-redistributable counts: " + ", ".join(f"{k}={v}" for k, v in excluded_counts.items()) + ".",
        "",
        "## Compatibility with revision-289 and the current WebGL 2 renderer",
        "",
        "- **Material textures**: directly compatible as tileable albedo/normal inputs. RLHD's terrain textures are",
        "  largely luminance/albedo detail maps multiplied by tile base colour; the renderer now does the same",
        "  rather than replacing original RuneScape tile colours with generic cobblestones.",
        "- **Texture IDs**: modern OSRS `vanillaTextureIndex` values do not match revision-289's 0-49 texture map.",
        "  The importer therefore maps by semantic material category and family rather than by numeric texture ID.",
        "- **Ground materials**: RLHD assigns materials through `tile_overrides.json` keyed by modern underlay/overlay",
        "  IDs and named areas. Revision-289 exposes semantic ground categories in the collector, so the generated",
        "  themes map grass/dirt/stone/wood (plus environment-specific desert/swamp variants) to RLHD material layers.",
        "  The raw ID-keyed table is retained in the inventory for a later ID-compatibility pass.",
        "- **Water types**: directly adaptable. Selected water definitions are converted to linear shader colours",
        "  and drive Fresnel, specular, normal strength, opacity and duration per regional theme.",
        "- **Environments**: world-coordinate AABBs are compatible for unchanged map regions. The importer converts",
        f"  all {len(converted_env)} area profiles and {len(env_areas)} area boxes for coordinate/plane lookup; profiles",
        "  without boxes are retained as metadata for later semantic/manual mapping. Lighting values are normalized to",
        "  the renderer's ambient/directional model rather than copied with unknown exposure/strength units.",
        "- **Model overrides / lights / gamevals**: modern OSRS numeric IDs are never treated as revision-289 IDs.",
        f"  The compatibility index maps {len(semantic_materials)} RLHD material names to semantic categories and indexes",
        f"  {len(npc_overrides)} NPC override names for exact normalized-name lookup; {len(object_overrides_audit)} object",
        "  override names are exported for offline/fingerprint matching. Point lights and gamevals remain inventory only",
        "  until object/NPC IDs are mapped with verified confidence.",
        "- **Skies**: all 9 preset profiles/gradients are converted to linear gradients in `src/environment-assets.mjs`;",
        "  the renderer keeps its analytic horizon/zenith fallback until a day/time sky controller is selected.",
        "- **Compatibility mapping**: `src/compat.mjs` provides normalized-name similarity, geometry fingerprint scoring",
        "  (vertex/face counts, bounds/proportions), semantic material mapping, confidence thresholds and manual",
        "  overrides. No numerical-ID mapping is assumed.",
        "",
        "## Integrated assets",
        "",
        "| Metric | Count |",
        "|---|---|",
        f"| Logical material layers | {integrated_counts['logicalLayers']} |",
        f"| Embedded texture payloads | {integrated_counts['texturesEmbedded']} |",
        f"| Distinct RLHD source texture files used | {integrated_counts['sourceTextureFilesUsed']} |",
        f"| Derived normal maps | {integrated_counts['derivedNormalMaps']} |",
        f"| Regional themes | {integrated_counts['themes']} |",
        f"| Converted water types | {integrated_counts['waterTypes']} |",
        f"| Converted environment profiles | {integrated_counts['environmentProfilesConverted']} |",
        f"| Coordinate-mapped environment areas | {integrated_counts['environmentAreasMapped']} |",
        f"| Converted sky presets | {integrated_counts['skyPresetsConverted']} |",
        f"| Semantic RLHD material names | {integrated_counts['semanticMaterialNames']} |",
        f"| Indexed NPC model overrides | {integrated_counts['npcModelOverridesIndexed']} |",
        f"| Converted material definitions | {integrated_counts['materials']} |",
        "",
        "The browser decodes the embedded payloads asynchronously in `src/material-library.mjs`; the renderer",
        "falls back to its original procedural detail arrays until the asset library is ready.",
        "",
    ]
    OUTPUT_REPORT.write_text("\n".join(report), encoding="utf-8")
    print(json.dumps({"counts": counts, "integrated": integrated_counts}, indent=2))


if __name__ == "__main__":
    main()
