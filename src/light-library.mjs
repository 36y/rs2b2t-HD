import { RLHD_LIGHTS } from './light-assets.mjs';

const CELL = 16;
const GRID = new Map();
for (let i = 0; i < RLHD_LIGHTS.lights.length; i++) {
  const light = RLHD_LIGHTS.lights[i];
  const cx = Math.floor(light.x / CELL), cz = Math.floor(light.z / CELL);
  const planes = light.plane < 0 ? [0, 1, 2, 3] : [light.plane];
  for (const plane of planes) {
    const key = `${plane}:${cx}:${cz}`;
    let bucket = GRID.get(key);
    if (!bucket) GRID.set(key, bucket = []);
    bucket.push(i);
  }
}

const OBJECT_TEMPLATES = RLHD_LIGHTS.objectLights ?? {};
const OBJECT_COMPACT = new Map();
for (const [name, templates] of Object.entries(OBJECT_TEMPLATES)) {
  const compact = name.replace(/_/g, '');
  if (!OBJECT_COMPACT.has(compact)) OBJECT_COMPACT.set(compact, templates);
}

export function objectLightsFor(name) {
  const norm = String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!norm) return null;
  return OBJECT_TEMPLATES[norm] ?? OBJECT_COMPACT.get(norm.replace(/_/g, '')) ?? null;
}

export function lightsNear(x, z, plane = 0, { maxLights = 8, maxDistance = 40, extra = [] } = {}) {
  const p = Math.max(0, plane | 0);
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  const seen = new Set();
  const out = [];
  const r = Math.ceil(maxDistance / CELL);
  for (let dx = -r; dx <= r; dx++) {
    for (let dz = -r; dz <= r; dz++) {
      const bucket = GRID.get(`${p}:${cx + dx}:${cz + dz}`);
      if (!bucket) continue;
      for (const i of bucket) {
        if (seen.has(i)) continue;
        seen.add(i);
        const light = RLHD_LIGHTS.lights[i];
        const d = Math.hypot(light.x - x, light.z - z);
        if (d > maxDistance) continue;
        out.push({ ...light, distance: d });
      }
    }
  }
  for (const light of extra) {
    if (!light || light.plane !== undefined && light.plane >= 0 && light.plane !== plane) continue;
    const lx = light.position?.[0], lz = -(light.position?.[2] ?? 0);
    const d = Math.hypot(lx - x, lz - z);
    if (d > maxDistance) continue;
    out.push({
      x: lx, y: light.position[1], z: -lz,
      color: light.color, strength: light.intensity ?? 1, radius: light.radius,
      kind: light.kind ?? 0, distance: d, extra: true,
    });
  }
  out.sort((a, b) => b.strength * b.radius / (1 + b.distance * b.distance) - a.strength * a.radius / (1 + a.distance * a.distance));
  return out.slice(0, maxLights).map((l) => ({
    position: [l.x, l.y, -l.z],
    color: l.color,
    radius: l.radius,
    intensity: l.strength,
    kind: l.kind,
  }));
}

export function lightLibrarySummary() {
  return {
    source: RLHD_LIGHTS.source,
    coordinateLights: RLHD_LIGHTS.lights.length,
    objectKeyedExcluded: RLHD_LIGHTS.counts.objectKeyed,
    objectLightNames: Object.keys(OBJECT_TEMPLATES).length,
    gridCells: GRID.size,
  };
}
