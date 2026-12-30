// Extracts the client's loaded scene into renderer meshes without retaining
// client-owned arrays. Client units are 128 per tile; renderer Y is negated.
import { atlasUv, ATLAS_ID } from './textures.mjs';
import { resolveModelOverride } from '../compat.mjs';
import { objectLightsFor } from '../light-library.mjs';

const TILE = 128;
const CHUNK = 26;
const DECORXOF = [53, -53, -53, 53];
const DECORZOF = [-53, -53, 53, 53];
const DECORXOF2 = [-45, 45, 45, -45];
const DECORZOF2 = [45, 45, -45, -45];

const linearLut = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  linearLut[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
const WATER_BASE = [linearLut[0x4d], linearLut[0x95], linearLut[0x9c]];
const WATER_TEXTURES = new Set([1, 17, 24, 25]);
const MATERIAL_BY_TEXTURE = new Map([
  [0, 'wood'], [1, 'water'], [2, 'stone'], [3, 'wood'], [4, 'wood'], [5, 'wood'], [6, 'stone'],
  [7, 'stone'], [8, 'foliage'], [9, 'wood'], [10, 'foliage'], [11, 'foliage'],
  [12, 'wood'], [13, 'plain'], [14, 'plain'], [15, 'stone'], [16, 'wood'],
  [17, 'water'], [18, 'wood'], [19, 'plain'], [20, 'plain'], [21, 'stone'],
  [22, 'wood'], [23, 'stone'], [24, 'water'], [25, 'water'], [26, 'foliage'],
  [27, 'stone'], [28, 'stone'], [29, 'wood'], [30, 'foliage'], [31, 'plain'],
  [32, 'wood'], [33, 'foliage'], [34, 'foliage'], [35, 'stone'], [36, 'stone'],
  [37, 'metal'], [38, 'plain'], [39, 'plain'], [40, 'foliage'], [41, 'foliage'],
  [42, 'foliage'], [43, 'foliage'], [44, 'stone'], [45, 'wood'], [46, 'stone'],
  [47, 'stone'], [48, 'stone'], [49, 'plain'],
]);
export function textureMaterial(id) {
  return MATERIAL_BY_TEXTURE.get(id) ?? 'plain';
}
const shadeLut = Array.from({ length: 128 }, (_, i) => {
  const factor = i < 64 ? 1 : 0.82;
  const c = linearLut[Math.round(factor * 255)];
  return [c, c, c];
});

function paletteColor(pix3d, hsl) {
  if (hsl === 12345678) return null;
  const rgb = (pix3d.colourTable?.[hsl & 0xffff] ?? 0);
  return [linearLut[(rgb >> 16) & 255], linearLut[(rgb >> 8) & 255], linearLut[rgb & 255]];
}
export function inferStaticMaterial(col) {
  return col ? inferStaticMaterialRGB(col[0], col[1], col[2]) : 'plain';
}
export function inferDynamicMaterial(col) {
  return col ? inferDynamicMaterialRGB(col[0], col[1], col[2]) : 'plain';
}
function shadeColor(value) {
  const i = Math.max(0, Math.min(127, value | 0));
  return shadeLut[i];
}
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

class Builder {
  constructor(id, material, textured, revision, splatTextureId = null) {
    this.id = id;
    this.material = material;
    this.textured = textured;
    this.revision = revision;
    this.splatTextureId = splatTextureId;
    this.p = [];
    this.n = [];
    this.c = [];
    this.u = textured ? [] : null;
    this.s = splatTextureId ? [] : null;
    this.i = [];
  }
  vertex(x, y, z, nx, ny, nz, col, u = 0, v = 0, su = 0, sv = 0) {
    const index = this.p.length / 3;
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.c.push(col[0], col[1], col[2]);
    if (this.u) this.u.push(u, v);
    if (this.s) this.s.push(su, sv);
    return index;
  }
  build() {
    const mesh = {
      id: this.id,
      revision: this.revision,
      positions: new Float32Array(this.p),
      normals: new Float32Array(this.n),
      colors: new Float32Array(this.c),
      indices: new Uint32Array(this.i),
      material: this.material,
      cullBack: true,
    };
    if (this.u) {
      mesh.uvs = new Float32Array(this.u);
      mesh.textureId = ATLAS_ID;
      mesh.alphaTest = true;
    }
    if (this.s) {
      mesh.splatUvs = new Float32Array(this.s);
      mesh.splatTextureId = this.splatTextureId;
    }
    return mesh;
  }
}

function createStore(revision, prefix) {
  const builders = new Map();
  return {
    get(chunk, material, textured, splatTextureId = null) {
      const key = `${chunk}|${material}|${textured ? 't' : 'n'}|${splatTextureId ?? ''}`;
      let b = builders.get(key);
      if (!b) {
        b = new Builder(`${prefix}:${key}`, material, textured, revision, splatTextureId);
        builders.set(key, b);
      }
      return b;
    },
    meshes() {
      const out = [];
      for (const b of builders.values()) if (b.i.length) out.push(b.build());
      return out;
    },
  };
}

function modelNormal(m, ia, ib, ic, sinYaw, cosYaw, yaw) {
  const ax = m.pointX[ia], ay = m.pointY[ia], az = m.pointZ[ia];
  const bx = m.pointX[ib], by = m.pointY[ib], bz = m.pointZ[ib];
  const cx = m.pointX[ic], cy = m.pointY[ic], cz = m.pointZ[ic];
  let nx = (by - ay) * (cz - az) - (cy - ay) * (bz - az);
  let ny = (bz - az) * (cx - ax) - (cz - az) * (bx - ax);
  let nz = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (yaw) {
    const rx = nx * cosYaw + nz * sinYaw;
    const rz = nz * cosYaw - nx * sinYaw;
    nx = rx; nz = rz;
  }
  const rx = nx, ry = -ny, rz = -nz;
  const len = Math.hypot(rx, ry, rz);
  if (len < 1e-8) return null;
  return [rx / len, ry / len, rz / len];
}

function textureBasis(m, tP, tM, tN) {
  const ax = m.pointX[tP], ay = m.pointY[tP], az = m.pointZ[tP];
  const ux = m.pointX[tM] - ax, uy = m.pointY[tM] - ay, uz = m.pointZ[tM] - az;
  const vx = m.pointX[tN] - ax, vy = m.pointY[tN] - ay, vz = m.pointZ[tN] - az;
  const uu = ux * ux + uy * uy + uz * uz;
  const uv = ux * vx + uy * vy + uz * vz;
  const vv = vx * vx + vy * vy + vz * vz;
  return { ax, ay, az, ux, uy, uz, vx, vy, vz, uu, uv, vv, det: uu * vv - uv * uv };
}

function projectUv(basis, x, y, z) {
  if (Math.abs(basis.det) < 1e-8) return [0, 0];
  const dx = x - basis.ax, dy = y - basis.ay, dz = z - basis.az;
  const du = dx * basis.ux + dy * basis.uy + dz * basis.uz;
  const dv = dx * basis.vx + dy * basis.vy + dz * basis.vz;
  return [
    (du * basis.vv - dv * basis.uv) / basis.det,
    (dv * basis.uu - du * basis.uv) / basis.det,
  ];
}

function srgbChannel(v) {
  const x = clamp01(v);
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}
export function inferStaticMaterialRGB(r, g, b) {
  const sr = srgbChannel(r), sg = srgbChannel(g), sb = srgbChannel(b);
  const max = Math.max(sr, sg, sb), min = Math.min(sr, sg, sb);
  const sat = (max - min) / (max + 1e-5);
  const lum = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
  if (sat > 0.2 && sg > sr * 1.08 && sg > sb * 1.15) return 'foliage';
  if (sat > 0.22 && sr > sg * 1.12 && sg > sb * 1.08 && sr > 0.2) return 'wood';
  if (sat < 0.14) return lum >= 0.78 ? 'plaster' : 'rock';
  return 'plain';
}
export function inferDynamicMaterialRGB(r, g, b) {
  const sr = srgbChannel(r), sg = srgbChannel(g), sb = srgbChannel(b);
  const max = Math.max(sr, sg, sb), min = Math.min(sr, sg, sb);
  const sat = (max - min) / (max + 1e-5);
  const lum = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
  if (lum < 0.34 && sat > 0.24 && sr > sg * 1.06 && sg > sb * 1.08 && sr < sg * 2.6) return 'leather';
  if (sat > 0.28) {
    if (sr > sg * 1.9 && sr > sb * 1.9) return 'fabric';
    if (sb > sr * 1.15 && sb >= sg * 0.95) return 'fabric';
    if (sg > sr * 1.12 && sg > sb * 1.2) return 'fabric';
    if (sr > sb * 1.4 && sb > sg * 1.1 && sr > sg * 1.05) return 'fabric';
  }
  return 'plain';
}

function addModelSource(store, source, place, chunk, ctx, allowInferred = true, options = null) {
  if (!source) return;
  let model;
  try {
    model = source.faceVertexA && source.pointX
      ? source
      : (typeof source.getTempModel === 'function' ? source.getTempModel() : null);
  } catch { return; }
  if (!model || !model.numFaces || !model.numPoints) return;
  const effective = options ?? (ctx?.staticRefine ? { refineGeometry: true, maxRefineFaces: 100, staticRefine: true } : null);
  addModel(store, model, place, chunk, ctx, allowInferred, effective);
}

function addModel(store, m, place, chunk, ctx, allowInferred = true, options = null) {
  const yaw = (place.yaw | 0) & 0x7ff;
  const sinYaw = yaw ? ctx.sinTable[yaw] / 65536 : 0;
  const cosYaw = yaw ? ctx.cosTable[yaw] / 65536 : 1;
  const n = m.numPoints | 0;
  const world = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) {
    let x = m.pointX[v], y = m.pointY[v], z = m.pointZ[v];
    if (yaw) {
      const rx = x * cosYaw + z * sinYaw;
      const rz = z * cosYaw - x * sinYaw;
      x = rx; z = rz;
    }
    const o = v * 3;
    world[o] = (x + place.x) / TILE;
    world[o + 1] = -(y + place.y) / TILE;
    world[o + 2] = -(z + place.z) / TILE;
  }
  const faces = m.numFaces | 0;
  const faceNormals = new Float32Array(faces * 3);
  const faceValid = new Uint8Array(faces);
  const accum = new Float32Array(n * 3);
  const counts = new Float32Array(n);
  const pointX = m.pointX, pointY = m.pointY, pointZ = m.pointZ;
  const fva = m.faceVertexA, fvb = m.faceVertexB, fvc = m.faceVertexC;
  for (let f = 0; f < faces; f++) {
    const rt = m.faceRenderType ? m.faceRenderType[f] : 0;
    if (rt === -1) continue;
    const ia = fva[f], ib = fvb[f], ic = fvc[f];
    if (ia < 0 || ib < 0 || ic < 0 || ia >= n || ib >= n || ic >= n) continue;
    const ax = pointX[ia], ay = pointY[ia], az = pointZ[ia];
    const ux = pointX[ib] - ax, uy = pointY[ib] - ay, uz = pointZ[ib] - az;
    const vx = pointX[ic] - ax, vy = pointY[ic] - ay, vz = pointZ[ic] - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    if (yaw) {
      const rx = nx * cosYaw + nz * sinYaw;
      const rz = nz * cosYaw - nx * sinYaw;
      nx = rx; nz = rz;
    }
    const rx = nx, ry = -ny, rz = -nz;
    const len = Math.hypot(rx, ry, rz);
    if (len < 1e-8) continue;
    const nnx = rx / len, nny = ry / len, nnz = rz / len;
    faceValid[f] = 1;
    faceNormals[f*3] = nnx; faceNormals[f*3+1] = nny; faceNormals[f*3+2] = nnz;
    const oa = ia * 3, ob = ib * 3, oc = ic * 3;
    accum[oa] += nnx; accum[oa+1] += nny; accum[oa+2] += nnz;
    accum[ob] += nnx; accum[ob+1] += nny; accum[ob+2] += nnz;
    accum[oc] += nnx; accum[oc+1] += nny; accum[oc+2] += nnz;
    counts[ia]++; counts[ib]++; counts[ic]++;
  }
  for (let v = 0; v < n; v++) {
    if (!counts[v]) continue;
    const l = Math.hypot(accum[v*3], accum[v*3+1], accum[v*3+2]) || 1;
    accum[v*3] /= l; accum[v*3+1] /= l; accum[v*3+2] /= l;
  }
  const flatNormals = !!options?.flatNormals;
  let refineGeometry = !!options?.refineGeometry && faces <= (options?.maxRefineFaces ?? 6000);
  if (refineGeometry && options?.staticRefine) {
    const cost = faces * 3;
    if ((ctx.refineBudget ?? 0) < cost) refineGeometry = false;
    else ctx.refineBudget -= cost;
  }
  const smoothLo = options?.smoothLo ?? 0.58, smoothHi = options?.smoothHi ?? 0.8;
  const na = new Float32Array(3), nb = new Float32Array(3), nc = new Float32Array(3);
  const cornerNormal = (vertex, fnx, fny, fnz, out) => {
    if (flatNormals || !counts[vertex]) { out[0] = fnx; out[1] = fny; out[2] = fnz; return; }
    const ax = accum[vertex*3], ay = accum[vertex*3+1], az = accum[vertex*3+2];
    const d = fnx*ax + fny*ay + fnz*az;
    const t = d <= smoothLo ? 0 : d >= smoothHi ? 1 : (d - smoothLo) / (smoothHi - smoothLo);
    if (t <= 0) { out[0] = fnx; out[1] = fny; out[2] = fnz; return; }
    const x = fnx*(1-t) + ax*t, y = fny*(1-t) + ay*t, z = fnz*(1-t) + az*t;
    const l = Math.hypot(x, y, z) || 1;
    out[0] = x/l; out[1] = y/l; out[2] = z/l;
  };
  const colA = [0,0,0], colB = [0,0,0], colC = [0,0,0];
  const paletteInto = (hsl, out) => {
    if (hsl === 12345678) return false;
    const rgb = (ctx.pix3d.colourTable?.[hsl & 0xffff] ?? 0);
    out[0] = linearLut[(rgb >> 16) & 255]; out[1] = linearLut[(rgb >> 8) & 255]; out[2] = linearLut[rgb & 255];
    return true;
  };
  const faceColourA = m.faceColourA, faceColourB = m.faceColourB, faceColourC = m.faceColourC;
  for (let f = 0; f < faces; f++) {
    if (!faceValid[f]) continue;
    const rt = m.faceRenderType ? m.faceRenderType[f] : 0;
    const ia = fva[f], ib = fvb[f], ic = fvc[f];
    const fnx = faceNormals[f*3], fny = faceNormals[f*3+1], fnz = faceNormals[f*3+2];
    cornerNormal(ia, fnx, fny, fnz, na);
    cornerNormal(ib, fnx, fny, fnz, nb);
    cornerNormal(ic, fnx, fny, fnz, nc);
    const type = rt & 3;
    if (type >= 2) {
      const texIdx = rt >> 2;
      const texId = m.faceColour ? (m.faceColour[f] | 0) : -1;
      const textured = texId >= 0 && texId < ctx.atlas.count && ctx.atlas.present[texId];
      const texMaterial = textureMaterial(texId);
      const material = textured ? (texMaterial === 'water' ? 'plain' : texMaterial) : 'plain';
      const builder = store.get(chunk, material, textured);
      let cA, cB, cC;
      if (type === 3) {
        cA = cB = cC = shadeColor(faceColourA?.[f] ?? 0);
      } else {
        cA = shadeColor(faceColourA?.[f] ?? 0);
        cB = shadeColor(faceColourB?.[f] ?? 0);
        cC = shadeColor(faceColourC?.[f] ?? 0);
      }
      let uvA = [0, 0], uvB = [0, 0], uvC = [0, 0];
      if (textured && m.faceTextureP && m.faceTextureM && m.faceTextureN && texIdx >= 0 && texIdx < m.numT) {
        const tP = m.faceTextureP[texIdx], tM = m.faceTextureM[texIdx], tN = m.faceTextureN[texIdx];
        if (tP >= 0 && tM >= 0 && tN >= 0 && tP < n && tM < n && tN < n) {
          const basis = textureBasis(m, tP, tM, tN);
          const det = basis.det;
          if (Math.abs(det) >= 1e-8) {
            const uvFor = (vi) => {
              const dx = pointX[vi] - basis.ax, dy = pointY[vi] - basis.ay, dz = pointZ[vi] - basis.az;
              const du = dx * basis.ux + dy * basis.uy + dz * basis.uz;
              const dv = dx * basis.vx + dy * basis.vy + dz * basis.vz;
              return atlasUv(clamp01((du * basis.vv - dv * basis.uv) / det), clamp01((dv * basis.uu - du * basis.uv) / det), texId);
            };
            uvA = uvFor(ia); uvB = uvFor(ib); uvC = uvFor(ic);
          }
        }
      }
      addFaceVertices(builder, world, ia, ib, ic, na, nb, nc, cA, cB, cC, uvA, uvB, uvC, refineGeometry && !flatNormals);
    } else {
      let cA, cB, cC;
      if (type === 1) {
        if (!paletteInto(faceColourA?.[f] ?? 0, colA)) continue;
        cA = colA; cB = colA; cC = colA;
      } else {
        if (!paletteInto(faceColourA?.[f] ?? 0, colA) || !paletteInto(faceColourB?.[f] ?? 0, colB) || !paletteInto(faceColourC?.[f] ?? 0, colC)) continue;
        cA = colA; cB = colB; cC = colC;
      }
      const ar = (cA[0] + cB[0] + cC[0]) / 3, ag = (cA[1] + cB[1] + cC[1]) / 3, ab = (cA[2] + cB[2] + cC[2]) / 3;
      const inferred = options?.forcedMaterial
        ?? (allowInferred ? inferStaticMaterialRGB(ar, ag, ab) : (options?.dynamicInfer ? inferDynamicMaterialRGB(ar, ag, ab) : 'plain'));
      const builder = store.get(chunk, inferred, false);
      addFaceVertices(builder, world, ia, ib, ic, na, nb, nc, cA, cB, cC, null, null, null, refineGeometry && !flatNormals);
    }
  }
}

function addFaceVertices(builder, world, ia, ib, ic, na, nb, nc, colA, colB, colC, uvA, uvB, uvC, refine = false) {
  const a = ia * 3, b = ib * 3, c = ic * 3;
  if (!refine) {
    const va = builder.vertex(world[a], world[a + 1], world[a + 2], na[0], na[1], na[2], colA, uvA?.[0] ?? 0, uvA?.[1] ?? 0);
    const vb = builder.vertex(world[b], world[b + 1], world[b + 2], nb[0], nb[1], nb[2], colB, uvB?.[0] ?? 0, uvB?.[1] ?? 0);
    const vc = builder.vertex(world[c], world[c + 1], world[c + 2], nc[0], nc[1], nc[2], colC, uvC?.[0] ?? 0, uvC?.[1] ?? 0);
    builder.i.push(va, vb, vc);
    return;
  }
  const pA = [world[a], world[a + 1], world[a + 2]];
  const pB = [world[b], world[b + 1], world[b + 2]];
  const pC = [world[c], world[c + 1], world[c + 2]];
  const phongMid = (p0, p1, n0, n1) => {
    const m = [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5];
    const d0 = (m[0] - p0[0]) * n0[0] + (m[1] - p0[1]) * n0[1] + (m[2] - p0[2]) * n0[2];
    const d1 = (m[0] - p1[0]) * n1[0] + (m[1] - p1[1]) * n1[1] + (m[2] - p1[2]) * n1[2];
    return [
      m[0] - 0.5 * (d0 * n0[0] + d1 * n1[0]),
      m[1] - 0.5 * (d0 * n0[1] + d1 * n1[1]),
      m[2] - 0.5 * (d0 * n0[2] + d1 * n1[2]),
    ];
  };
  const midColor = (x, y) => [(x[0] + y[0]) * 0.5, (x[1] + y[1]) * 0.5, (x[2] + y[2]) * 0.5];
  const midNormal = (x, y) => {
    const nx = x[0] + y[0], ny = x[1] + y[1], nz = x[2] + y[2];
    const l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  };
  const midUv = (x, y) => x && y ? [(x[0] + y[0]) * 0.5, (x[1] + y[1]) * 0.5] : null;
  const ab = phongMid(pA, pB, na, nb), bc = phongMid(pB, pC, nb, nc), ca = phongMid(pC, pA, nc, na);
  const nAB = midNormal(na, nb), nBC = midNormal(nb, nc), nCA = midNormal(nc, na);
  const cAB = midColor(colA, colB), cBC = midColor(colB, colC), cCA = midColor(colC, colA);
  const uvAB = midUv(uvA, uvB), uvBC = midUv(uvB, uvC), uvCA = midUv(uvC, uvA);
  const addTri = (p0, n0, c0, uv0, p1, n1, c1, uv1, p2, n2, c2, uv2) => {
    const v0 = builder.vertex(p0[0], p0[1], p0[2], n0[0], n0[1], n0[2], c0, uv0?.[0], uv0?.[1]);
    const v1 = builder.vertex(p1[0], p1[1], p1[2], n1[0], n1[1], n1[2], c1, uv1?.[0], uv1?.[1]);
    const v2 = builder.vertex(p2[0], p2[1], p2[2], n2[0], n2[1], n2[2], c2, uv2?.[0], uv2?.[1]);
    builder.i.push(v0, v1, v2);
  };
  addTri(pA, na, colA, uvA, ab, nAB, cAB, uvAB, ca, nCA, cCA, uvCA);
  addTri(ab, nAB, cAB, uvAB, pB, nb, colB, uvB, bc, nBC, cBC, uvBC);
  addTri(ca, nCA, cCA, uvCA, bc, nBC, cBC, uvBC, pC, nc, colC, uvC);
  addTri(ab, nAB, cAB, uvAB, bc, nBC, cBC, uvBC, ca, nCA, cCA, uvCA);
}

function heightNormal(world, level, x, z) {
  const hmap = world.groundh?.[level];
  if (!hmap) return [0, 1, 0];
  const sx = hmap.length, sz = hmap[0]?.length ?? 0;
  const xm = Math.max(0, x - 1), xp = Math.min(sx - 1, x + 1);
  const zm = Math.max(0, z - 1), zp = Math.min(sz - 1, z + 1);
  const dx = xp === xm ? 0 : (hmap[xp][z] - hmap[xm][z]) / (xp - xm);
  const dz = zp === zm ? 0 : (hmap[x][zp] - hmap[x][zm]) / (zp - zm);
  const nx = dx / TILE, nz = -dz / TILE;
  const len = Math.hypot(nx, 1, nz);
  return [nx / len, 1 / len, nz / len];
}

function addQuickGround(store, world, pix3d, atlas, level, x, z, ground, chunk) {
  const hmap = world.groundh[level];
  const h00 = hmap[x][z], h10 = hmap[x + 1][z], h11 = hmap[x + 1][z + 1], h01 = hmap[x][z + 1];
  const x0 = x * TILE, x1 = x0 + TILE, z0 = z * TILE, z1 = z0 + TILE;
  const maxX = world.maxTileX | 0, maxZ = world.maxTileZ | 0;
  const P = [
    [x0 / TILE, -h00 / TILE, -z0 / TILE],
    [x1 / TILE, -h10 / TILE, -z0 / TILE],
    [x1 / TILE, -h11 / TILE, -z1 / TILE],
    [x0 / TILE, -h01 / TILE, -z1 / TILE],
  ];
  const N = [
    heightNormal(world, level, x, z),
    heightNormal(world, level, x + 1, z),
    heightNormal(world, level, x + 1, z + 1),
    heightNormal(world, level, x, z + 1),
  ];
  const tex = ground.texture | 0;
  const hasTex = tex >= 0 && tex < atlas.count && atlas.present[tex] !== 0;
  const water = hasTex && WATER_TEXTURES.has(tex);
  const splatId = water ? `water-splat-${level}` : `terrain-splat-${level}`;
  const builder = store.get(chunk, water ? 'water' : 'terrain', false, splatId);
  const colors = [ground.colourSW, ground.colourSE, ground.colourNE, ground.colourNW];
  if (!hasTex && colors[0] === 12345678 && colors[2] === 12345678) return;
  if (water) { /* base color retained only for fallback */ }
  const col = colors.map((v) => {
    if (water) return WATER_BASE;
    if (hasTex) return [0.16, 0.16, 0.16];
    return paletteColor(pix3d, v) ?? [0.16, 0.16, 0.16];
  });
  const splat = (p) => [clamp01(p[0] / maxX), clamp01(-p[2] / maxZ)];
  const put = (i) => {
    const sp = splat(P[i]);
    return builder.vertex(P[i][0], P[i][1], P[i][2], N[i][0], N[i][1], N[i][2], col[i], 0, 0, sp[0], sp[1]);
  };
  // Same triangle split and order as World.renderQuickGround.
  if (water || hasTex || colors[2] !== 12345678) {
    const a = put(2), b = put(3), c = put(1);
    builder.i.push(a, b, c);
  }
  if (water || hasTex || colors[0] !== 12345678) {
    const a = put(0), b = put(1), c = put(3);
    builder.i.push(a, b, c);
  }
}

function addGround(store, world, pix3d, atlas, level, tileX, tileZ, ground, chunk) {
  const vx = ground.vertexX, vy = ground.vertexY, vz = ground.vertexZ;
  const maxX = world.maxTileX | 0, maxZ = world.maxTileZ | 0;
  const count = ground.faceVertexA.length;
  for (let f = 0; f < count; f++) {
    const ia = ground.faceVertexA[f], ib = ground.faceVertexB[f], ic = ground.faceVertexC[f];
    if (ia < 0 || ib < 0 || ic < 0 || ia >= vx.length || ib >= vx.length || ic >= vx.length) continue;
    const texId = ground.faceTexture ? (ground.faceTexture[f] | 0) : -1;
    const hasTex = texId >= 0 && texId < atlas.count && atlas.present[texId] !== 0;
    const water = hasTex && WATER_TEXTURES.has(texId);
    if (!hasTex && ground.faceColourA[f] === 12345678) continue;
    const splatId = water ? `water-splat-${level}` : `terrain-splat-${level}`;
    const builder = store.get(chunk, water ? 'water' : 'terrain', false, splatId);
    let colA, colB, colC;
    if (water) {
      colA = colB = colC = WATER_BASE;
    } else if (hasTex) {
      colA = colB = colC = [0.16, 0.16, 0.16];
    } else {
      colA = paletteColor(pix3d, ground.faceColourA[f]);
      colB = paletteColor(pix3d, ground.faceColourB[f]);
      colC = paletteColor(pix3d, ground.faceColourC[f]);
      if (!colA || !colB || !colC) continue;
    }
    const pA = [vx[ia] / TILE, -vy[ia] / TILE, -vz[ia] / TILE];
    const pB = [vx[ib] / TILE, -vy[ib] / TILE, -vz[ib] / TILE];
    const pC = [vx[ic] / TILE, -vy[ic] / TILE, -vz[ic] / TILE];
    let nx = (pB[1] - pA[1]) * (pC[2] - pA[2]) - (pB[2] - pA[2]) * (pC[1] - pA[1]);
    let ny = (pB[2] - pA[2]) * (pC[0] - pA[0]) - (pB[0] - pA[0]) * (pC[2] - pA[2]);
    let nz = (pB[0] - pA[0]) * (pC[1] - pA[1]) - (pB[1] - pA[1]) * (pC[0] - pA[0]);
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const splat = (p) => [clamp01(p[0] / maxX), clamp01(-p[2] / maxZ)];
    const sa = splat(pA), sb = splat(pB), sc = splat(pC);
    const va = builder.vertex(pA[0], pA[1], pA[2], nx, ny, nz, colA, 0, 0, sa[0], sa[1]);
    const vb = builder.vertex(pB[0], pB[1], pB[2], nx, ny, nz, colB, 0, 0, sb[0], sb[1]);
    const vc = builder.vertex(pC[0], pC[1], pC[2], nx, ny, nz, colC, 0, 0, sc[0], sc[1]);
    builder.i.push(va, vb, vc);
  }
}

const SPLAT_SIZE = 128;
function colorWeights(col) {
  if (!col) return null;
  // Classify in a perceptual (gamma-lifted) space; linear values exaggerate small tints.
  const r = Math.pow(col[0], 1 / 2.2), g = Math.pow(col[1], 1 / 2.2), b = Math.pow(col[2], 1 / 2.2);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const sat = (max - min) / (max + 1e-5);
  if (g > r * 1.06 && g > b * 1.12) return [1, 0, 0, 0];
  if (sat < 0.17) return [0, 0, 1, 0];
  if (r > b * 1.16 || r > g * 1.04) return [0, 1, 0, 0];
  if (g >= r && g >= b) return [1, 0, 0, 0];
  return [0, 1, 0, 0];
}
function textureWeights(tex) {
  if (WATER_TEXTURES.has(tex)) return null;
  const mat = textureMaterial(tex);
  if (mat === 'wood') return [0, 0, 0, 1];
  if (mat === 'stone' || mat === 'metal') return [0, 0, 1, 0];
  if (mat === 'foliage') return [1, 0, 0, 0];
  return undefined;
}
function classifyGroundTile(tile, pix3d) {
  if (tile.quickGround) {
    const g = tile.quickGround, tex = g.texture | 0;
    if (tex >= 0 && WATER_TEXTURES.has(tex)) return { water: true, weights: [0, 0, 0, 0] };
    if (tex >= 0) {
      const w = textureWeights(tex);
      if (w) return { water: false, weights: w };
    }
    let hsl = g.colourSW;
    if (hsl === 12345678 || hsl === undefined) hsl = g.colourNE;
    if (hsl !== undefined && hsl !== 12345678) {
      const w = colorWeights(paletteColor(pix3d, hsl));
      if (w) return { water: false, weights: w };
    }
    return { water: false, weights: [1, 0, 0, 0] };
  }
  if (tile.ground) {
    const g = tile.ground;
    let tex = -1;
    if (g.faceTexture) for (const t of g.faceTexture) if (t >= 0) { tex = t; break; }
    if (tex >= 0 && WATER_TEXTURES.has(tex)) return { water: true, weights: [0, 0, 0, 0] };
    if (tex >= 0) {
      const w = textureWeights(tex);
      if (w) return { water: false, weights: w };
    }
    if (g.faceColourA) {
      for (let f = 0; f < g.faceColourA.length; f++) {
        if (g.faceColourA[f] === 12345678) continue;
        const w = colorWeights(paletteColor(pix3d, g.faceColourA[f]));
        if (w) return { water: false, weights: w };
      }
    }
  }
  return { water: false, weights: null };
}
function blurSplat(data, N, passes) {
  let src = data, tmp = new Float32Array(data.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < N; y++) {
      const ym = Math.max(0, y - 1), yp = Math.min(N - 1, y + 1);
      for (let x = 0; x < N; x++) {
        const xm = Math.max(0, x - 1), xp = Math.min(N - 1, x + 1);
        const o = (y * N + x) * 4;
        for (let c = 0; c < 4; c++) {
          let sum = 0;
          for (let yy = ym; yy <= yp; yy++) for (let xx = xm; xx <= xp; xx++) sum += src[(yy * N + xx) * 4 + c];
          tmp[o + c] = sum / 9;
        }
      }
    }
    const sw = src; src = tmp; tmp = sw;
  }
  return src;
}
function buildSplatMaps(world, pix3d, levels, maxX, maxZ) {
  const N = SPLAT_SIZE;
  const textures = [];
  for (let level = 0; level < levels; level++) {
    const grid = new Float32Array(maxX * maxZ * 4);
    const waterMark = new Uint8Array(maxX * maxZ);
    const tiles = world.squares?.[level];
    for (let x = 0; x < maxX; x++) {
      const row = tiles?.[x];
      for (let z = 0; z < maxZ; z++) {
        const tile = row?.[z];
        if (!tile) continue;
        const info = classifyGroundTile(tile, pix3d);
        const idx = z * maxX + x;
        if (info.water) { waterMark[idx] = 1; continue; }
        if (info.weights) {
          grid[idx*4] = info.weights[0]; grid[idx*4+1] = info.weights[1];
          grid[idx*4+2] = info.weights[2]; grid[idx*4+3] = info.weights[3];
        }
      }
    }
    // Terrain splat
    let data = new Float32Array(N * N * 4);
    for (let y = 0; y < N; y++) {
      const tz = Math.min(maxZ - 1, Math.floor((y + 0.5) / N * maxZ));
      for (let x = 0; x < N; x++) {
        const tx = Math.min(maxX - 1, Math.floor((x + 0.5) / N * maxX));
        const g = (tz * maxX + tx) * 4, o = (y * N + x) * 4;
        data[o] = grid[g]; data[o+1] = grid[g+1]; data[o+2] = grid[g+2]; data[o+3] = grid[g+3];
      }
    }
    data = blurSplat(data, N, 2);
    const terrainBytes = new Uint8Array(N * N * 4);
    for (let i = 0; i < N * N; i++) {
      const o = i * 4;
      const sum = data[o] + data[o+1] + data[o+2] + data[o+3];
      if (sum > 1e-5) {
        terrainBytes[o] = Math.round(data[o] / sum * 255);
        terrainBytes[o+1] = Math.round(data[o+1] / sum * 255);
        terrainBytes[o+2] = Math.round(data[o+2] / sum * 255);
        terrainBytes[o+3] = Math.round(data[o+3] / sum * 255);
      }
    }
    textures.push({ id: `terrain-splat-${level}`, width: N, height: N, data: terrainBytes });

    // Water shore/depth splat
    const total = maxX * maxZ;
    const dist = new Float32Array(total).fill(total);
    const queue = new Int32Array(total);
    let head = 0, tail = 0;
    for (let i = 0; i < total; i++) {
      if (!waterMark[i]) { dist[i] = 0; queue[tail++] = i; }
    }
    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % maxX, cz = (cur / maxX) | 0;
      const d = dist[cur] + 1;
      if (cx > 0 && waterMark[cur - 1] && dist[cur - 1] > d) { dist[cur - 1] = d; queue[tail++] = cur - 1; }
      if (cx < maxX - 1 && waterMark[cur + 1] && dist[cur + 1] > d) { dist[cur + 1] = d; queue[tail++] = cur + 1; }
      if (cz > 0 && waterMark[cur - maxX] && dist[cur - maxX] > d) { dist[cur - maxX] = d; queue[tail++] = cur - maxX; }
      if (cz < maxZ - 1 && waterMark[cur + maxX] && dist[cur + maxX] > d) { dist[cur + maxX] = d; queue[tail++] = cur + maxX; }
    }
    let wdata = new Float32Array(N * N * 4);
    for (let y = 0; y < N; y++) {
      const tz = Math.min(maxZ - 1, Math.floor((y + 0.5) / N * maxZ));
      for (let x = 0; x < N; x++) {
        const tx = Math.min(maxX - 1, Math.floor((x + 0.5) / N * maxX));
        const idx = tz * maxX + tx;
        if (!waterMark[idx]) continue;
        const d = Math.max(0, dist[idx] - 1);
        const o = (y * N + x) * 4;
        wdata[o] = clamp01(1 - d / 1.5);
        wdata[o+1] = clamp01(d / 5);
        wdata[o+2] = 0.5;
        wdata[o+3] = 1;
      }
    }
    wdata = blurSplat(wdata, N, 1);
    const waterBytes = new Uint8Array(N * N * 4);
    for (let i = 0; i < N * N; i++) {
      const o = i * 4;
      waterBytes[o] = Math.round(clamp01(wdata[o]) * 255);
      waterBytes[o+1] = Math.round(clamp01(wdata[o+1]) * 255);
      waterBytes[o+2] = Math.round(clamp01(wdata[o+2]) * 255);
      waterBytes[o+3] = 255;
    }
    textures.push({ id: `water-splat-${level}`, width: N, height: N, data: waterBytes });
  }
  return textures;
}

function pushObjectLights(ctx, hit, place, level) {
  if (!hit?.templates || !ctx.lights || ctx.lights.length >= 192) return;
  const bx = place.x / TILE, by = -place.y / TILE, bz = -place.z / TILE;
  for (const t of hit.templates) {
    if (ctx.lights.length >= 192) break;
    ctx.lights.push({
      position: [bx + t.dx, by + t.dy, bz - t.dz],
      color: t.color,
      radius: t.radius,
      intensity: t.strength,
      kind: t.kind,
      plane: level,
    });
  }
}

function addDecor(store, decor, chunk, ctx, level = 0) {
  const source = decor.model;
  if (!source) return;
  const locHit = ctx.locLookup ? ctx.locLookup(decor.typecode) : null;
  const options = locHit?.options ?? null;
  const angle = decor.angle | 0;
  const wshape = decor.wshape | 0;
  if ((wshape & 0x300) !== 0) {
    if ((wshape & 0x100) !== 0) {
      const a = angle & 3;
      const px = decor.x + DECORXOF[a], pz = decor.z + DECORZOF[a];
      pushObjectLights(ctx, locHit, { x: px, y: decor.y, z: pz }, level);
      addModelSource(store, source, { x: px, y: decor.y, z: pz, yaw: (a * 512 + 256) & 0x7ff }, chunk, ctx, true, options);
    }
    if ((wshape & 0x200) !== 0) {
      const a = angle & 3;
      const px = decor.x + DECORXOF2[a], pz = decor.z + DECORZOF2[a];
      pushObjectLights(ctx, locHit, { x: px, y: decor.y, z: pz }, level);
      addModelSource(store, source, { x: px, y: decor.y, z: pz, yaw: (a * 512 + 1280) & 0x7ff }, chunk, ctx, true, options);
    }
  } else {
    pushObjectLights(ctx, locHit, { x: decor.x, y: decor.y, z: decor.z }, level);
    addModelSource(store, source, { x: decor.x, y: decor.y, z: decor.z, yaw: angle }, chunk, ctx, true, options);
  }
}

function applyTile(store, world, pix3d, atlas, ctx, level, x, z, chunk) {
  const tile = world.squares?.[level]?.[x]?.[z];
  if (!tile) return;
  if (tile.quickGround) addQuickGround(store, world, pix3d, atlas, level, x, z, tile.quickGround, chunk);
  else if (tile.ground) addGround(store, world, pix3d, atlas, level, x, z, tile.ground, chunk);

  const wall = tile.wall;
  if (wall) {
    const wallHit = ctx.locLookup ? ctx.locLookup(wall.typecode) : null;
    const wallOptions = wallHit?.options ?? null;
    pushObjectLights(ctx, wallHit, { x: wall.x, y: wall.y, z: wall.z }, level);
    addModelSource(store, wall.model1, { x: wall.x, y: wall.y, z: wall.z, yaw: 0 }, chunk, ctx, true, wallOptions);
    addModelSource(store, wall.model2, { x: wall.x, y: wall.y, z: wall.z, yaw: 0 }, chunk, ctx, true, wallOptions);
  }
  if (tile.decor) addDecor(store, tile.decor, chunk, ctx, level);
  if (tile.groundDecor) {
    const gd = tile.groundDecor;
    const gdHit = ctx.locLookup ? ctx.locLookup(gd.typecode) : null;
    pushObjectLights(ctx, gdHit, { x: gd.x, y: gd.y, z: gd.z }, level);
    addModelSource(store, gd.model, { x: gd.x, y: gd.y, z: gd.z, yaw: 0 }, chunk, ctx, true, gdHit?.options ?? null);
  }
  if (tile.groundObject) {
    const go = tile.groundObject;
    const y = go.y - (go.height || 0);
    addModelSource(store, go.bottomObj, { x: go.x, y, z: go.z, yaw: 0 }, chunk, ctx);
    addModelSource(store, go.middleObj, { x: go.x, y, z: go.z, yaw: 0 }, chunk, ctx);
    addModelSource(store, go.topObj, { x: go.x, y, z: go.z, yaw: 0 }, chunk, ctx);
  }
  const sprites = tile.sprites;
  if (sprites) {
    for (let i = 0; i < (tile.spriteCount | 0); i++) {
      const sprite = sprites[i];
      if (!sprite || ctx.dynamicSet?.has(sprite)) continue;
      const spHit = ctx.locLookup ? ctx.locLookup(sprite.typecode) : null;
      pushObjectLights(ctx, spHit, { x: sprite.x, y: sprite.y, z: sprite.z }, level);
      addModelSource(store, sprite.model, { x: sprite.x, y: sprite.y, z: sprite.z, yaw: sprite.yaw }, chunk, ctx, true, spHit?.options ?? null);
    }
  }
}

export function createStaticCache() {
  return { chunks: new Map(), epoch: -1, atlas: null, splatKey: '', splatTextures: null };
}

export function buildStaticScene(world, pix3d, maxLevel, revision, atlas, options = {}) {
  const store = createStore(revision, 's');
  const ctx = { pix3d, atlas, sinTable: pix3d.sinTable, cosTable: pix3d.cosTable };
  ctx.lights = [];
  ctx.staticRefine = !!options.refineStatic;
  ctx.refineBudget = 60000;
  if (options.locName) {
    const cache = new Map();
    ctx.locLookup = (typecode) => {
      const id = (typecode >>> 14) & 0xffff;
      if (!id) return null;
      if (cache.has(id)) return cache.get(id);
      const name = options.locName(id);
      const hit = name ? resolveModelOverride(name, { kind: 'object' }) : null;
      const result = {
        options: hit ? { forcedMaterial: hit.material ?? null, flatNormals: !!hit.flatNormals } : null,
        templates: name ? objectLightsFor(name) : null,
      };
      cache.set(id, result);
      return result;
    };
  }
  const levels = Math.min(world.maxTileLevel | 0, (maxLevel | 0) + 1);
  const maxTileX = world.maxTileX | 0, maxTileZ = world.maxTileZ | 0;
  const cache = options.cache ?? null;
  const revs = world.hdChunkRevisions ?? null;
  const epoch = world.hdLayoutEpoch ?? 0;
  const chunksX = Math.ceil(maxTileX / CHUNK), chunksZ = Math.ceil(maxTileZ / CHUNK);
  const scene = { meshes: [], lights: [] };

  const dynamicSet = new Set();
  const dynamic = world.dynamicSprites ?? [];
  for (let i = 0; i < (world.dynamicCount | 0); i++) if (dynamic[i]) dynamicSet.add(dynamic[i]);
  ctx.dynamicSet = dynamicSet;

  let splatTextures;
  let chunkMs = 0, splatMs = 0;
  const chunkStart = performance.now();
  if (cache && revs) {
    if (cache.atlas !== atlas || cache.epoch !== epoch) {
      cache.chunks.clear(); cache.splatKey = ''; cache.splatTextures = null;
      cache.atlas = atlas; cache.epoch = epoch;
    }
    const refineKey = ctx.staticRefine ? 1 : 0;
    for (let level = 0; level < levels; level++) {
      for (let cx = 0; cx < chunksX; cx++) {
        for (let cz = 0; cz < chunksZ; cz++) {
          const key = `${level}:${cx}:${cz}`;
          const rev = revs[level]?.[cx]?.[cz] ?? 0;
          let entry = cache.chunks.get(key);
          if (!entry || entry.rev !== rev || entry.refine !== refineKey) {
            const chunkStore = createStore(revision, 's');
            const chunkCtx = { ...ctx, lights: [] };
            const x0 = cx * CHUNK, z0 = cz * CHUNK;
            const x1 = Math.min(maxTileX, x0 + CHUNK), z1 = Math.min(maxTileZ, z0 + CHUNK);
            for (let x = x0; x < x1; x++) for (let z = z0; z < z1; z++) applyTile(chunkStore, world, pix3d, atlas, chunkCtx, level, x, z, key);
            entry = { rev, refine: refineKey, meshes: chunkStore.meshes(), lights: chunkCtx.lights };
            cache.chunks.set(key, entry);
            ctx.refineBudget = chunkCtx.refineBudget;
          }
          for (const mesh of entry.meshes) scene.meshes.push(mesh);
          for (const light of entry.lights) scene.lights.push(light);
        }
      }
    }
    chunkMs = performance.now() - chunkStart;
    const splatKey = `${world.hdTerrainRevision ?? 0}|${levels}`;
    const splatStart = performance.now();
    if (cache.splatKey !== splatKey || !cache.splatTextures) {
      cache.splatTextures = buildSplatMaps(world, pix3d, levels, maxTileX, maxTileZ);
      cache.splatKey = splatKey;
    }
    splatMs = performance.now() - splatStart;
    splatTextures = cache.splatTextures;
  } else {
    for (let level = 0; level < levels; level++) {
      for (let x = 0; x < maxTileX; x++) for (let z = 0; z < maxTileZ; z++) applyTile(store, world, pix3d, atlas, ctx, level, x, z, `${level}:${(x / CHUNK) | 0}:${(z / CHUNK) | 0}`);
    }
    scene.meshes = store.meshes(); scene.lights = ctx.lights ?? [];
    chunkMs = performance.now() - chunkStart;
    const splatStart = performance.now();
    splatTextures = buildSplatMaps(world, pix3d, levels, maxTileX, maxTileZ);
    splatMs = performance.now() - splatStart;
  }
  scene.profile = { chunkMs, splatMs };
  scene.textures = [];
  if (atlas?.texture) scene.textures.push(atlas.texture);
  for (const texture of splatTextures ?? []) scene.textures.push(texture);
  return scene;
}

export function createDynamicCache() {
  return {
    ids: new WeakMap(), nextId: 1, nextVariant: 1, entries: new Map(),
    generation: 0, lastOut: null, rebuilds: 0, hits: 0,
  };
}

function dynamicKey(sprite, refine) {
  const m = sprite.model ?? {};
  let k = `${m.primaryAnim ?? ''},${m.primaryAnimFrame ?? ''},`
    + `${m.secondaryAnim ?? ''},${m.secondaryAnimFrame ?? ''},`
    + `${m.spotanimId ?? ''},${m.spotanimFrame ?? ''},`
    + `${m.animFrame ?? ''},${m.animComplete ? 1 : 0},`
    + `${m.lowMemory ? 1 : 0},${m.ready ? 1 : 0},${m.dstYaw | 0},${m.level | 0},`
    + `${m.gender ?? ''},${m.transmog ? 1 : 0},${m.locModel ? 'lm' + (m.locStopCycle | 0) : ''},`
    + `${m.type?.id ?? ''},${m.spotanim?.id ?? ''},${refine ? 'r1' : 'r0'}`;
  if (m.appearance) k += '|a' + Array.prototype.join.call(m.appearance, ',');
  if (m.colour) k += '|c' + Array.prototype.join.call(m.colour, ',');
  return k;
}

export function buildDynamicMeshes(world, pix3d, atlas, cache, options = {}) {
  const refineGeometry = !!options.refineGeometry;
  const ctx = { pix3d, atlas, sinTable: pix3d.sinTable, cosTable: pix3d.cosTable };
  const dynamic = world.dynamicSprites ?? [];
  const count = world.dynamicCount | 0;
  const gen = ++cache.generation;
  const out = [];
  let transformsChanged = false;
  for (let i = 0; i < count; i++) {
    const sprite = dynamic[i];
    if (!sprite || !sprite.model) continue;
    let id = cache.ids.get(sprite.model);
    if (!id) { id = cache.nextId++; cache.ids.set(sprite.model, id); }
    const key = `d${id}|${dynamicKey(sprite, refineGeometry)}`;
    let entry = cache.entries.get(key);
    const yaw = (sprite.yaw | 0) & 0x7ff;
    const sy = yaw ? ctx.sinTable[yaw] / 65536 : 0;
    const cy = yaw ? ctx.cosTable[yaw] / 65536 : 1;
    const tx = (sprite.x / TILE) || 0, ty = (-sprite.y / TILE) || 0, tz = (-sprite.z / TILE) || 0;
    if (!entry) {
      const variant = cache.nextVariant++;
      const store = createStore(cache.nextVariant, `d${id}-${variant}`);
      const override = resolveModelOverride(sprite.type?.name, { kind: 'npc' });
      const modelOptions = {
        dynamicInfer: true,
        forcedMaterial: override?.material ?? null,
        flatNormals: !!override?.flatNormals,
        smoothLo: 0.42, smoothHi: 0.66,
        refineGeometry,
      };
      addModelSource(store, sprite.model, { x: 0, y: 0, z: 0, yaw: 0 }, '', ctx, false, modelOptions);
      const meshes = store.meshes();
      for (const mesh of meshes) mesh.transform = [tx, ty, tz, sy, cy];
      entry = { meshes, lastUsed: gen };
      cache.entries.set(key, entry);
      cache.rebuilds++;
    } else {
      cache.hits++;
      for (const mesh of entry.meshes) {
        const tr = mesh.transform;
        if (tr[0] !== tx || tr[1] !== ty || tr[2] !== tz || tr[3] !== sy || tr[4] !== cy) {
          tr[0] = tx; tr[1] = ty; tr[2] = tz; tr[3] = sy; tr[4] = cy;
          transformsChanged = true;
        }
      }
    }
    entry.lastUsed = gen;
    for (const mesh of entry.meshes) out.push(mesh);
  }
  for (const [key, entry] of cache.entries) {
    if (gen - entry.lastUsed > 300) cache.entries.delete(key);
  }
  if (cache.entries.size > 600) {
    const oldest = [...cache.entries.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed).slice(0, cache.entries.size - 600);
    for (const [key] of oldest) cache.entries.delete(key);
  }
  const prev = cache.lastOut;
  let same = !transformsChanged && !!prev && prev.length === out.length;
  if (same) for (let i = 0; i < out.length; i++) if (prev[i] !== out[i]) { same = false; break; }
  if (same) return prev;
  cache.lastOut = out;
  return out;
}

export function extractStaticScene(args) {
  return buildStaticScene(args.world, args.pix3d, args.maxLevel, args.revision ?? 0, args.atlas);
}

