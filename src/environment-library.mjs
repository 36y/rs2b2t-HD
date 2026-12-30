import { RLHD_ENVIRONMENT_LIBRARY } from './environment-assets.mjs';

const LIBRARY = RLHD_ENVIRONMENT_LIBRARY;
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
const scaleColor = (rgb, k) => [clamp(rgb[0] * k, 0, 1.6), clamp(rgb[1] * k, 0, 1.6), clamp(rgb[2] * k, 0, 1.6)];

const AREAS = LIBRARY.areas.map((area) => {
  const boxes = area.boxes.map((b) => ({ minX: b[0], minZ: b[1], maxX: b[2], maxZ: b[3], minP: b[4], maxP: b[5], area: Math.max(1, (b[2] - b[0] + 1) * (b[3] - b[1] + 1)) }));
  return { name: area.name, theme: area.theme ?? null, boxes, profile: LIBRARY.environments[area.name] ?? null };
}).filter((a) => a.profile && a.boxes.length);

let lastKey = '';
let lastHit = null;

export function classifyRegion(x, z) {
  if (x >= 3250 && z >= 3000 && z <= 3320) return 'desert';
  if (x >= 3130 && x < 3270 && z >= 3080 && z < 3215) return 'swamp';
  if (z >= 3460) return 'north';
  return 'temperate';
}

export function lookupEnvironment(x, z, plane = 0) {
  const key = `${x}|${z}|${plane}`;
  if (key === lastKey) return lastHit;
  let best = null;
  for (const area of AREAS) {
    for (const box of area.boxes) {
      if (x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ || plane < box.minP || plane > box.maxP) continue;
      if (!best || box.area < best.boxArea) best = { area: area.name, profile: area.profile, theme: area.theme ?? 'temperate', boxArea: box.area };
    }
  }
  lastKey = key;
  lastHit = best;
  return best;
}

export function resolveEnvironment(x, z, plane = 0) {
  const hit = lookupEnvironment(x, z, plane);
  if (!hit) return { area: null, profile: null, theme: classifyRegion(x, z) };
  return { area: hit.area, profile: hit.profile, theme: hit.theme };
}

export function buildEnvironmentConfig(profile, base, fallbackTheme = 'temperate') {
  const out = { ...base };
  if (!profile) return out;
  if (profile.ambientColor) {
    const scale = clamp(profile.ambientStrength ?? 1, 0.15, 1.65) * 0.62;
    out.ambientSkyColor = profile.ambientColor.map((v, i) => clamp(v * scale, 0, 1.15));
    out.ambientGroundColor = [
      out.ambientSkyColor[0] * 0.6,
      out.ambientSkyColor[1] * 0.6,
      out.ambientSkyColor[2] * 0.6,
    ];
  } else if (profile.ambientStrength !== undefined) {
    const k = clamp(profile.ambientStrength, 0.2, 2.4);
    out.ambientSkyColor = scaleColor(base.ambientSkyColor ?? [0.55, 0.72, 0.92], Math.min(k, 1.15) * 0.78);
    out.ambientGroundColor = scaleColor(base.ambientGroundColor ?? [0.42, 0.38, 0.30], Math.min(k, 1.15) * 0.78);
  }
  if (profile.directionalStrength !== undefined) {
    const k = clamp(profile.directionalStrength * 0.20, 0, 1.15);
    out.sunColor = scaleColor(profile.directionalColor ?? [1, 1, 1], k);
  }
  if (profile.fogColor) out.fogColor = profile.fogColor.slice(0, 3);
  if (profile.fogDepth !== undefined) out.fogDensity = clamp(0.55 / clamp(profile.fogDepth, 12, 160), 0.003, 0.045);
  return out;
}

export function skyPreset(name = 'GIELINOR') {
  return LIBRARY.skies[name] ?? null;
}

export function environmentLibrarySummary() {
  return {
    source: LIBRARY.source,
    environments: Object.keys(LIBRARY.environments).length,
    mappedAreas: AREAS.length,
    mappedBoxes: AREAS.reduce((n, a) => n + a.boxes.length, 0),
    skies: Object.keys(LIBRARY.skies).length,
    waterTypes: Object.keys(LIBRARY.water ?? {}).length,
  };
}

