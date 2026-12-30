// Original procedural tileable HD detail textures (albedo + normal/roughness).
// No external assets are used. Layers: grass, dirt, cobble, wood, stone, foliage, metal, water.
export const DETAIL_SIZE = 128;
export const DETAIL_LAYERS = 8;
export const DETAIL_GRASS = 0;
export const DETAIL_DIRT = 1;
export const DETAIL_COBBLE = 2;
export const DETAIL_WOOD = 3;
export const DETAIL_STONE = 4;
export const DETAIL_FOLIAGE = 5;
export const DETAIL_METAL = 6;
export const DETAIL_WATER = 7;

let cached = null;

function hash(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
const smooth = (t) => t * t * (3 - 2 * t);
const smoothstep = (a, b, x) => smooth(clamp01((x - a) / (b - a)));

function noise2(u, v, px, py, seed) {
  const fx = u * px, fy = v * py;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const tx = smooth(fx - ix), ty = smooth(fy - iy);
  const x0 = ((ix % px) + px) % px, x1 = (x0 + 1) % px;
  const y0 = ((iy % py) + py) % py, y1 = (y0 + 1) % py;
  const a = hash(x0, y0, seed), b = hash(x1, y0, seed);
  const c = hash(x0, y1, seed), d = hash(x1, y1, seed);
  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
}

function fbm(u, v, period, octaves, seed, gain = 0.5) {
  let sum = 0, norm = 0, amp = 1, p = period;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(u, v, p, p, seed + i * 37);
    norm += amp;
    amp *= gain;
    p *= 2;
  }
  return sum / norm;
}

function fbm2(u, v, px, py, octaves, seed, gain = 0.5) {
  let sum = 0, norm = 0, amp = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(u, v, px, py, seed + i * 53);
    norm += amp;
    amp *= gain;
    px *= 2; py *= 2;
  }
  return sum / norm;
}

function worley(u, v, cells, seed) {
  const gx = u * cells, gy = v * cells;
  const cx = Math.floor(gx), cy = Math.floor(gy);
  let f1 = 9, f2 = 9, id = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx, ny = cy + dy;
      const wx = ((nx % cells) + cells) % cells, wy = ((ny % cells) + cells) % cells;
      const px = nx + 0.12 + 0.76 * hash(wx, wy, seed);
      const py = ny + 0.12 + 0.76 * hash(wx, wy, seed + 17);
      const d = Math.hypot(gx - px, gy - py);
      if (d < f1) { f2 = f1; f1 = d; id = hash(wx, wy, seed + 31); }
      else if (d < f2) f2 = d;
    }
  }
  return [f1, f2, id];
}

const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];

function stampGrass(u, v) {
  const clump = fbm(u, v, 5, 4, 11);
  const blade = noise2(u, v, 64, 24, 23) * 0.65 + noise2(u, v, 34, 12, 29) * 0.35;
  const fine = fbm(u, v, 28, 2, 31);
  const dry = noise2(u, v, 6, 6, 41);
  const height = 0.45 * clump + 0.35 * blade + 0.20 * fine;
  let col = mix3([0.23, 0.32, 0.15], [0.37, 0.46, 0.22], smoothstep(0.28, 0.78, clump));
  col = mix3(col, [0.47, 0.54, 0.29], clamp01((blade - 0.44) * 2.1) * 0.48);
  col = mix3(col, [0.48, 0.45, 0.27], smoothstep(0.62, 0.9, dry) * 0.28);
  if (fine > 0.68) col = mix3(col, [0.16, 0.23, 0.10], (fine - 0.68) * 1.25);
  return { col, height, rough: 0.86 + (fine - 0.5) * 0.1 };
}

function stampDirt(u, v) {
  const clump = fbm(u, v, 6, 4, 51);
  const grain = fbm(u, v, 36, 2, 57);
  const [f1, f2, id] = worley(u, v, 11, 63);
  const pebble = smoothstep(0.26, 0.09, f1) * (id > 0.74 ? 1 : 0);
  const crevice = smoothstep(0.16, 0.04, f2 - f1);
  const height = 0.42 * clump + 0.18 * grain + 0.30 * pebble - 0.12 * crevice;
  let col = mix3([0.36, 0.30, 0.23], [0.50, 0.44, 0.35], smoothstep(0.25, 0.8, clump));
  col = mix3(col, [0.28, 0.23, 0.18], smoothstep(0.6, 0.9, 1 - grain) * 0.35);
  if (pebble > 0.01) col = mix3(col, [0.42 + id * 0.11, 0.40 + id * 0.10, 0.36 + id * 0.09], pebble * 0.7);
  return { col, height, rough: 0.93 };
}

function stampCobble(u, v) {
  const [f1, f2, id] = worley(u, v, 5, 71);
  const [g1, g2, gid] = worley(u, v, 11, 79);
  const fine = fbm(u, v, 24, 3, 83);
  const edge = f2 - f1;
  const stone = smoothstep(0.025, 0.16, edge);
  const bump = smoothstep(0.0, 0.55, 1 - f1) * 0.25;
  const height = stone * (0.78 + 0.14 * (id - 0.5)) + bump + 0.12 * fine - 0.14 * smoothstep(0.12, 0.02, g2 - g1);
  let col = mix3([0.20, 0.195, 0.18], [0.25, 0.245, 0.23], fine);
  const tone = 0.36 + id * 0.19 + (gid - 0.5) * 0.05;
  const stoneCol = [tone * 1.02, tone * 1.0, tone * 0.93];
  col = mix3(col, stoneCol, stone);
  col = mix3(col, scale3(stoneCol, 0.72), smoothstep(0.62, 0.9, fine) * 0.32);
  col = mix3(col, scale3(col, 1.10), smoothstep(0.82, 0.97, 1 - edge) * 0.22);
  return { col, height, rough: 0.78 + (fine - 0.5) * 0.12 };
}

function stampWood(u, v) {
  const planks = 4;
  const pu = u * planks;
  const pid = Math.floor(pu), pf = pu - pid;
  const seam = smoothstep(0.0, 0.035, pf) * smoothstep(1.0, 0.965, pf);
  const grain = fbm2(u, v, 56, 5, 3, 91) * 0.62 + fbm2(u, v, 22, 3, 2, 97) * 0.38;
  const ring = 0.5 + 0.5 * Math.sin((u * 19 + v * 2.5 + fbm(u, v, 5, 3, 101) * 2.4) * Math.PI * 2);
  const knot = smoothstep(0.24, 0.05, f1safe(u, v));
  const perPlank = 0.86 + 0.22 * hash(pid, 0, 107);
  const height = seam * (0.62 + 0.22 * grain + 0.12 * ring) - 0.1 * knot;
  let col = mix3([0.34, 0.23, 0.145], [0.56, 0.40, 0.25], smoothstep(0.25, 0.8, grain));
  col = mix3(col, [0.63, 0.47, 0.30], smoothstep(0.66, 0.92, grain) * 0.45);
  col = mix3(col, [0.25, 0.165, 0.105], smoothstep(0.15, 0.42, 1 - ring) * 0.3);
  col = scale3(col, perPlank);
  col = mix3([0.175, 0.12, 0.085], col, seam);
  return { col, height, rough: 0.62 + (grain - 0.5) * 0.14 };
}
function f1safe(u, v) {
  const [f1, , id] = worley(u, v, 3, 113);
  return f1 * 1.6 + (1 - id) * 0.5;
}

function stampStone(u, v) {
  const rows = 4, cols = 2;
  const row = Math.floor(v * rows), fv = v * rows - row;
  const offset = (row & 1) * 0.5;
  const su = u * cols + offset;
  const colId = Math.floor(su), fu = su - colId;
  const seamH = smoothstep(0.0, 0.04, fv) * smoothstep(1.0, 0.96, fv);
  const seamV = smoothstep(0.0, 0.028, fu) * smoothstep(1.0, 0.972, fu);
  const seam = seamH * seamV;
  const chip = fbm(u, v, 18, 3, 127);
  const pits = fbm(u, v, 42, 2, 131);
  const perBrick = 0.86 + 0.26 * hash(colId & 1, row, 137);
  const height = seam * (0.78 + 0.12 * (chip - 0.5)) + 0.1 * pits - 0.08 * smoothstep(0.72, 0.95, chip);
  const base = 0.54 * perBrick + (chip - 0.5) * 0.14;
  let brickCol = [base * 1.02, base * 1.0, base * 0.94];
  brickCol = mix3(brickCol, scale3(brickCol, 0.78), smoothstep(0.6, 0.9, 1 - pits) * 0.35);
  brickCol = mix3(brickCol, scale3(brickCol, 1.1), smoothstep(0.75, 0.95, chip) * 0.22);
  let col = mix3([0.26, 0.25, 0.23], brickCol, seam);
  return { col, height, rough: 0.76 + (chip - 0.5) * 0.12 };
}

function stampFoliage(u, v) {
  const [f1, f2, id] = worley(u, v, 6, 151);
  const [g1, g2, gid] = worley(u, v, 13, 157);
  const fine = fbm(u, v, 30, 2, 163);
  const lump = smoothstep(0.0, 0.45, 1 - f1) * 0.7 + smoothstep(0.12, 0.02, f2 - f1) * 0.3;
  const leaf = smoothstep(0.22, 0.04, g1) * (gid > 0.35 ? 1 : 0.4);
  const height = 0.5 * lump + 0.28 * leaf + 0.22 * fine;
  let col = mix3([0.17, 0.27, 0.13], [0.32, 0.44, 0.21], smoothstep(0.25, 0.8, lump));
  col = mix3(col, [0.48, 0.59, 0.29], leaf * 0.55);
  col = mix3(col, [0.58, 0.64, 0.36], smoothstep(0.72, 0.92, fine) * 0.3);
  col = mix3(col, [0.10, 0.16, 0.08], smoothstep(0.65, 0.92, 1 - fine) * 0.35);
  return { col, height, rough: 0.9 };
}

function stampMetal(u, v) {
  const streak = fbm2(u, v, 64, 3, 3, 173);
  const fine = fbm(u, v, 28, 2, 179);
  const scratch = smoothstep(0.86, 0.99, noise2(u, v, 6, 42, 181));
  const height = 0.45 * streak + 0.35 * fine + 0.2 * scratch;
  let col = mix3([0.30, 0.34, 0.36], [0.52, 0.57, 0.59], smoothstep(0.25, 0.8, streak));
  col = mix3(col, [0.68, 0.72, 0.73], smoothstep(0.75, 0.95, fine) * 0.35);
  col = mix3(col, [0.75, 0.77, 0.77], scratch * 0.35);
  return { col, height, rough: 0.34 + (fine - 0.5) * 0.12 };
}

function stampWater(u, v) {
  const w1 = fbm(u, v, 4, 3, 191);
  const w2 = fbm(u, v, 9, 2, 193);
  const waves =
    Math.sin((u * 3 + v * 2) * Math.PI * 2) * 0.22 +
    Math.sin((u * -2 + v * 5) * Math.PI * 2) * 0.15 +
    w1 * 0.45 + w2 * 0.18;
  return { col: [0.24, 0.40, 0.46], height: waves, rough: 0.08 };
}

const STAMPS = [stampGrass, stampDirt, stampCobble, stampWood, stampStone, stampFoliage, stampMetal, stampWater];
const NORMAL_STRENGTH = [3.4, 3.2, 6.5, 3.6, 6.0, 4.2, 2.0, 4.8];

export function getDetailTextures() {
  if (cached) return cached;
  const n = DETAIL_SIZE, count = n * n;
  const albedo = new Uint8Array(count * 4 * DETAIL_LAYERS);
  const normal = new Uint8Array(count * 4 * DETAIL_LAYERS);
  const avgLuma = new Float32Array(DETAIL_LAYERS);
  const heights = new Float32Array(count);
  const roughs = new Float32Array(count);
  const srgb2lin = (v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  for (let layer = 0; layer < DETAIL_LAYERS; layer++) {
    const stamp = STAMPS[layer];
    let lumaSum = 0;
    for (let y = 0; y < n; y++) {
      const v = (y + 0.5) / n;
      for (let x = 0; x < n; x++) {
        const u = (x + 0.5) / n;
        const i = y * n + x;
        const out = stamp(u, v);
        heights[i] = out.height;
        roughs[i] = clamp01(out.rough);
        const base = (layer * count + i) * 4;
        const r = clamp01(out.col[0]), g = clamp01(out.col[1]), b = clamp01(out.col[2]);
        albedo[base] = Math.round(r * 255);
        albedo[base + 1] = Math.round(g * 255);
        albedo[base + 2] = Math.round(b * 255);
        albedo[base + 3] = 255;
        lumaSum += 0.2126 * srgb2lin(r) + 0.7152 * srgb2lin(g) + 0.0722 * srgb2lin(b);
      }
    }
    avgLuma[layer] = lumaSum / count;
    const strength = NORMAL_STRENGTH[layer];
    for (let y = 0; y < n; y++) {
      const ym = ((y - 1 + n) % n) * n, yp = ((y + 1) % n) * n, yr = y * n;
      for (let x = 0; x < n; x++) {
        const xm = (x - 1 + n) % n, xp = (x + 1) % n;
        const dx = (heights[yr + xp] - heights[yr + xm]) * strength;
        const dy = (heights[yp + x] - heights[ym + x]) * strength;
        const len = Math.hypot(dx, dy, 1);
        const nx = -dx / len, ny = -dy / len, nz = 1 / len;
        const i = yr + x;
        const base = (layer * count + i) * 4;
        normal[base] = Math.round((nx * 0.5 + 0.5) * 255);
        normal[base + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        normal[base + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        normal[base + 3] = Math.round(roughs[i] * 255);
      }
    }
  }
  cached = { size: n, layers: DETAIL_LAYERS, albedo, normal, avgLuma };
  return cached;
}
