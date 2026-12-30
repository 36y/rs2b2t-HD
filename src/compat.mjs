import { RLHD_COMPAT } from './compat-assets.mjs';
import { RLHD_COMPAT_OBJECTS } from './compat-objects.mjs';
import { MANUAL_MODEL_OVERRIDES } from './compat-manual.mjs';

const MATERIAL_PATTERNS = [
  ['foliage', /(LEAF|LEAVES|FOLIAGE)/],
  ['bark', /BARK/],
  ['wood', /(WOOD|PLANK|TIMBER|CRATE)/],
  ['metal', /(METAL|IRON|STEEL|BRONZE|GOLD|COPPER|MITHRIL|ADAMANT|RUNE|SILVER|BRASS|CHAIN|PLATE)/],
  ['roof', /(ROOF|SHINGLE|THATCH|HAY)/],
  ['stone', /(BRICK|STONE|ROCK|MARBLE|GRANITE|SLATE|CONCRETE|WALL|COBBLE)/],
  ['plaster', /(PLASTER|WATTLE|STUCCO)/],
  ['fabric', /(FABRIC|CLOTH|CARPET|LINEN|SILK|WOOL|CANVAS|RUG)/],
  ['leather', /(LEATHER|FUR|HIDE|SUEDE)/],
  ['glass', /(GLASS|GEM|CRYSTAL)/],
  ['water', /(WATER|LAVA|MAGMA)/],
];

export function normalizeName(name) {
  return String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export function compactName(name) {
  return normalizeName(name).replace(/_/g, '');
}

export function nameTokens(name) {
  return normalizeName(name).split('_').filter(Boolean);
}

export function nameSimilarity(a, b) {
  const na = normalizeName(a), nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (compactName(a) === compactName(b)) return 0.98;
  const ta = new Set(nameTokens(a)), tb = new Set(nameTokens(b));
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  if (!shared) return 0;
  const union = ta.size + tb.size - shared;
  const jaccard = shared / union;
  const containment = na.includes(nb) || nb.includes(na) ? 0.15 : 0;
  return Math.min(0.95, jaccard * 0.85 + containment);
}

export function modelFingerprint(model) {
  if (!model) return null;
  let count = 0, x, y, z, positions = null;
  if (model.pointX && model.pointY && model.pointZ) {
    count = model.numPoints ?? Math.min(model.pointX.length, model.pointY.length, model.pointZ.length);
    x = model.pointX; y = model.pointY; z = model.pointZ;
  } else if (model.positions) {
    positions = model.positions;
    count = (model.positions.length / 3) | 0;
  } else {
    return null;
  }
  let faces = model.numFaces ?? (model.indices ? (model.indices.length / 3) | 0 : 0);
  if (!count) return { vertices: 0, faces, proportions: [0, 0, 0], volumeRank: 0 };
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    let px, py, pz;
    if (positions) {
      px = positions[i * 3]; py = positions[i * 3 + 1]; pz = positions[i * 3 + 2];
    } else {
      px = x[i]; py = y[i]; pz = z[i];
    }
    if (px < minX) minX = px; if (px > maxX) maxX = px;
    if (py < minY) minY = py; if (py > maxY) maxY = py;
    if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
  }
  const dims = [maxX - minX, maxY - minY, maxZ - minZ].map((v) => Math.max(0, v)).sort((a, b) => b - a);
  const proportions = dims.map((v) => dims[0] > 1e-9 ? Math.round((v / dims[0]) * 1000) / 1000 : 0);
  return { vertices: count, faces, proportions, volumeRank: Math.round(dims[0] * dims[1] * dims[2]) };
}

function ratioScore(a, b) {
  if (!(a > 0) || !(b > 0)) return a === b ? 1 : 0;
  return Math.min(a, b) / Math.max(a, b);
}

export function fingerprintSimilarity(a, b) {
  if (!a || !b) return 0;
  const vertices = ratioScore(a.vertices, b.vertices);
  const faces = ratioScore(a.faces, b.faces);
  const dims = a.proportions && b.proportions
    ? (ratioScore(a.proportions[0], b.proportions[0]) + ratioScore(a.proportions[1], b.proportions[1]) + ratioScore(a.proportions[2], b.proportions[2])) / 3
    : 0;
  return Math.max(0, Math.min(1, vertices * 0.3 + faces * 0.3 + dims * 0.4));
}

export function semanticMaterial(name) {
  const key = String(name ?? '').toUpperCase();
  if (!key) return null;
  if (RLHD_COMPAT.semanticMaterials[key]) return RLHD_COMPAT.semanticMaterials[key];
  for (const [material, pattern] of MATERIAL_PATTERNS) if (pattern.test(key)) return material;
  return null;
}

export function scoreCompatibility(query, candidate, weights = {}) {
  const nameWeight = weights.name ?? 0.45;
  const fingerprintWeight = weights.fingerprint ?? 0.4;
  const semanticWeight = weights.semantic ?? 0.15;
  const parts = [];
  let total = 0, used = 0;
  if (query.name && candidate.name) {
    const s = nameSimilarity(query.name, candidate.name);
    parts.push({ kind: 'name', score: s }); total += s * nameWeight; used += nameWeight;
  }
  if (query.fingerprint && candidate.fingerprint) {
    const s = fingerprintSimilarity(query.fingerprint, candidate.fingerprint);
    parts.push({ kind: 'fingerprint', score: s }); total += s * fingerprintWeight; used += fingerprintWeight;
  }
  if (query.semantic && candidate.semantic) {
    const s = query.semantic === candidate.semantic ? 1 : 0;
    parts.push({ kind: 'semantic', score: s }); total += s * semanticWeight; used += semanticWeight;
  }
  const confidence = used > 0 ? Math.max(0, Math.min(1, total / used)) : 0;
  return { confidence, parts };
}

export function matchCompatibility(query, candidates, { threshold = 0.72, limit = 5 } = {}) {
  const matches = [];
  for (const candidate of candidates ?? []) {
    const result = scoreCompatibility(query, candidate);
    if (result.confidence >= threshold) matches.push({ ...candidate, confidence: result.confidence, parts: result.parts });
  }
  matches.sort((a, b) => b.confidence - a.confidence || String(a.name ?? '').localeCompare(String(b.name ?? '')));
  return matches.slice(0, limit);
}

const OBJECT_COMPACT_INDEX = new Map();
for (const [key, value] of Object.entries(RLHD_COMPAT_OBJECTS)) {
  const compact = key.replace(/_/g, '');
  if (!OBJECT_COMPACT_INDEX.has(compact)) OBJECT_COMPACT_INDEX.set(compact, { key, value });
}

export function resolveModelOverride(name, { kind = 'npc', manual = MANUAL_MODEL_OVERRIDES, threshold = 0.72 } = {}) {
  const norm = normalizeName(name);
  if (!norm) return null;
  const manualHit = manual[`${kind}:${norm}`] ?? manual[`${kind}:${compactName(name)}`] ?? manual[norm];
  if (manualHit) return { ...manualHit, source: 'manual', confidence: manualHit.confidence ?? 1, name: norm };
  if (kind === 'object') {
    let entry = RLHD_COMPAT_OBJECTS[norm];
    let matchedName = norm;
    if (!entry) {
      const compact = OBJECT_COMPACT_INDEX.get(compactName(name));
      if (compact) { entry = compact.value; matchedName = compact.key; }
    }
    if (entry) {
      const flags = entry[1] | 0;
      return {
        source: 'rlhd-name', confidence: 1, name: matchedName,
        material: entry[0] ?? null,
        flatNormals: (flags & 2) !== 0,
        hideVanillaShadows: (flags & 1) !== 0,
      };
    }
    return null;
  }
  if (kind === 'npc') {
    const generated = RLHD_COMPAT.npcOverrides[norm];
    if (generated) return { ...generated, source: 'rlhd-name', confidence: 1, name: norm };
    if (threshold < 1) {
      const matches = [];
      for (const [key, value] of Object.entries(RLHD_COMPAT.npcOverrides)) {
        const confidence = nameSimilarity(norm, key);
        if (confidence >= threshold) matches.push({ ...value, name: key, confidence, source: 'rlhd-name-fuzzy' });
      }
      if (matches.length) {
        matches.sort((a, b) => b.confidence - a.confidence);
        if (matches.length === 1 || matches[0].confidence > matches[1].confidence + 0.08) return matches[0];
      }
    }
  }
  return null;
}

export function compatibilitySummary() {
  return {
    semanticMaterials: Object.keys(RLHD_COMPAT.semanticMaterials).length,
    npcOverrideNames: Object.keys(RLHD_COMPAT.npcOverrides).length,
    manualOverrides: Object.keys(MANUAL_MODEL_OVERRIDES).length,
  };
}
