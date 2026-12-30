// Extracts the client's loaded scene into renderer meshes without retaining
// client-owned arrays. Client units are 128 per tile; renderer Y is negated.
import { atlasUv, ATLAS_ID } from './textures.mjs';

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
function shadeColor(value) {
  const i = Math.max(0, Math.min(127, value | 0));
  return shadeLut[i];
}
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

class Builder {
  constructor(id, material, textured, revision) {
    this.id = id;
    this.material = material;
    this.textured = textured;
    this.revision = revision;
    this.p = [];
    this.n = [];
    this.c = [];
    this.u = textured ? [] : null;
    this.i = [];
  }
  vertex(x, y, z, nx, ny, nz, col, u = 0, v = 0) {
    const index = this.p.length / 3;
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.c.push(col[0], col[1], col[2]);
    if (this.u) this.u.push(u, v);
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
    return mesh;
  }
}

function createStore(revision, prefix) {
  const builders = new Map();
  return {
    get(chunk, material, textured) {
      const key = `${chunk}|${material}|${textured ? 't' : 'n'}`;
      let b = builders.get(key);
      if (!b) {
        b = new Builder(`${prefix}:${key}`, material, textured, revision);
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

function addModelSource(store, source, place, chunk, ctx) {
  if (!source) return;
  let model;
  try {
    model = source.faceVertexA && source.pointX
      ? source
      : (typeof source.getTempModel === 'function' ? source.getTempModel() : null);
  } catch { return; }
  if (!model || !model.numFaces || !model.numPoints) return;
  addModel(store, model, place, chunk, ctx);
}

function addModel(store, m, place, chunk, ctx) {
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
  for (let f = 0; f < faces; f++) {
    const rt = m.faceRenderType ? m.faceRenderType[f] : 0;
    if (rt === -1) continue;
    const ia = m.faceVertexA[f], ib = m.faceVertexB[f], ic = m.faceVertexC[f];
    if (ia < 0 || ib < 0 || ic < 0 || ia >= n || ib >= n || ic >= n) continue;
    const normal = modelNormal(m, ia, ib, ic, sinYaw, cosYaw, yaw);
    if (!normal) continue;
    const type = rt & 3;
    if (type >= 2) {
      const texIdx = rt >> 2;
      const texId = m.faceColour ? (m.faceColour[f] | 0) : -1;
      const textured = texId >= 0 && texId < ctx.atlas.count && ctx.atlas.present[texId];
      const texMaterial = textureMaterial(texId);
      const material = textured ? (texMaterial === 'water' ? 'plain' : texMaterial) : 'plain';
      const builder = store.get(chunk, material, textured);
      let colA, colB, colC;
      if (type === 3) {
        const c = shadeColor(m.faceColourA?.[f] ?? 0);
        colA = colB = colC = c;
      } else {
        colA = shadeColor(m.faceColourA?.[f] ?? 0);
        colB = shadeColor(m.faceColourB?.[f] ?? 0);
        colC = shadeColor(m.faceColourC?.[f] ?? 0);
      }
      let uvA = [0, 0], uvB = [0, 0], uvC = [0, 0];
      if (textured && m.faceTextureP && m.faceTextureM && m.faceTextureN && texIdx >= 0 && texIdx < m.numT) {
        const tP = m.faceTextureP[texIdx], tM = m.faceTextureM[texIdx], tN = m.faceTextureN[texIdx];
        if (tP >= 0 && tM >= 0 && tN >= 0 && tP < n && tM < n && tN < n) {
          const basis = textureBasis(m, tP, tM, tN);
          const pa = projectUv(basis, m.pointX[ia], m.pointY[ia], m.pointZ[ia]);
          const pb = projectUv(basis, m.pointX[ib], m.pointY[ib], m.pointZ[ib]);
          const pc = projectUv(basis, m.pointX[ic], m.pointY[ic], m.pointZ[ic]);
          uvA = atlasUv(clamp01(pa[0]), clamp01(pa[1]), texId);
          uvB = atlasUv(clamp01(pb[0]), clamp01(pb[1]), texId);
          uvC = atlasUv(clamp01(pc[0]), clamp01(pc[1]), texId);
        }
      }
      addFaceVertices(builder, world, ia, ib, ic, normal, colA, colB, colC, uvA, uvB, uvC);
    } else {
      const builder = store.get(chunk, 'plain', false);
      let colA, colB, colC;
      if (type === 1) {
        colA = paletteColor(ctx.pix3d, m.faceColourA?.[f] ?? 0);
        if (!colA) continue;
        colB = colC = colA;
      } else {
        colA = paletteColor(ctx.pix3d, m.faceColourA?.[f] ?? 0);
        colB = paletteColor(ctx.pix3d, m.faceColourB?.[f] ?? 0);
        colC = paletteColor(ctx.pix3d, m.faceColourC?.[f] ?? 0);
        if (!colA || !colB || !colC) continue;
      }
      addFaceVertices(builder, world, ia, ib, ic, normal, colA, colB, colC, null, null, null);
    }
  }
}

function addFaceVertices(builder, world, ia, ib, ic, normal, colA, colB, colC, uvA, uvB, uvC) {
  const a = ia * 3, b = ib * 3, c = ic * 3;
  const nx = normal[0], ny = normal[1], nz = normal[2];
  const va = builder.vertex(world[a], world[a + 1], world[a + 2], nx, ny, nz, colA, uvA?.[0], uvA?.[1]);
  const vb = builder.vertex(world[b], world[b + 1], world[b + 2], nx, ny, nz, colB, uvB?.[0], uvB?.[1]);
  const vc = builder.vertex(world[c], world[c + 1], world[c + 2], nx, ny, nz, colC, uvC?.[0], uvC?.[1]);
  builder.i.push(va, vb, vc);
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
  const textured = hasTex && !water;
  const material = water ? 'water' : textured ? textureMaterial(tex) : 'terrain';
  const builder = store.get(chunk, material, textured);
  const colors = [ground.colourSW, ground.colourSE, ground.colourNE, ground.colourNW];
  if (!hasTex && colors[0] === 12345678 && colors[2] === 12345678) return;
  const col = water
    ? colors.map(() => WATER_BASE)
    : colors.map((v) => textured ? shadeColor(v) : paletteColor(pix3d, v));
  const uvs = textured ? [
    atlasUv(0, 0, tex), atlasUv(1, 0, tex), atlasUv(1, 1, tex), atlasUv(0, 1, tex),
  ] : null;
  const put = (i) => builder.vertex(P[i][0], P[i][1], P[i][2], N[i][0], N[i][1], N[i][2], col[i] ?? [1, 1, 1], uvs?.[i][0], uvs?.[i][1]);
  // Same triangle split and order as World.renderQuickGround.
  if (textured || water || colors[2] !== 12345678) {
    const a = put(2), b = put(3), c = put(1);
    if (textured || water || col[2]) builder.i.push(a, b, c);
  }
  if (textured || water || colors[0] !== 12345678) {
    const a = put(0), b = put(1), c = put(3);
    if (textured || water || col[0]) builder.i.push(a, b, c);
  }
}

function addGround(store, world, pix3d, atlas, level, tileX, tileZ, ground, chunk) {
  const vx = ground.vertexX, vy = ground.vertexY, vz = ground.vertexZ;
  const count = ground.faceVertexA.length;
  for (let f = 0; f < count; f++) {
    const ia = ground.faceVertexA[f], ib = ground.faceVertexB[f], ic = ground.faceVertexC[f];
    if (ia < 0 || ib < 0 || ic < 0 || ia >= vx.length || ib >= vx.length || ic >= vx.length) continue;
    const texId = ground.faceTexture ? (ground.faceTexture[f] | 0) : -1;
    const hasTex = texId >= 0 && texId < atlas.count && atlas.present[texId] !== 0;
    const water = hasTex && WATER_TEXTURES.has(texId);
    const textured = hasTex && !water;
    if (!hasTex && ground.faceColourA[f] === 12345678) continue;
    const material = water ? 'water' : textured ? textureMaterial(texId) : 'terrain';
    const builder = store.get(chunk, material, textured);
    let colA, colB, colC;
    if (water) {
      colA = colB = colC = WATER_BASE;
    } else if (textured) {
      colA = shadeColor(ground.faceColourA[f]);
      colB = shadeColor(ground.faceColourB[f]);
      colC = shadeColor(ground.faceColourC[f]);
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
    const uv = (i) => atlasUv(clamp01((vx[i] - tileX * TILE) / TILE), clamp01((vz[i] - tileZ * TILE) / TILE), texId);
    const uA = textured ? uv(ia) : null, uB = textured ? uv(ib) : null, uC = textured ? uv(ic) : null;
    const va = builder.vertex(pA[0], pA[1], pA[2], nx, ny, nz, colA, uA?.[0], uA?.[1]);
    const vb = builder.vertex(pB[0], pB[1], pB[2], nx, ny, nz, colB, uB?.[0], uB?.[1]);
    const vc = builder.vertex(pC[0], pC[1], pC[2], nx, ny, nz, colC, uC?.[0], uC?.[1]);
    builder.i.push(va, vb, vc);
  }
}

function addDecor(store, decor, chunk, ctx) {
  const source = decor.model;
  if (!source) return;
  const angle = decor.angle | 0;
  const wshape = decor.wshape | 0;
  if ((wshape & 0x300) !== 0) {
    if ((wshape & 0x100) !== 0) {
      const a = angle & 3;
      addModelSource(store, source, {
        x: decor.x + DECORXOF[a], y: decor.y, z: decor.z + DECORZOF[a],
        yaw: (a * 512 + 256) & 0x7ff,
      }, chunk, ctx);
    }
    if ((wshape & 0x200) !== 0) {
      const a = angle & 3;
      addModelSource(store, source, {
        x: decor.x + DECORXOF2[a], y: decor.y, z: decor.z + DECORZOF2[a],
        yaw: (a * 512 + 1280) & 0x7ff,
      }, chunk, ctx);
    }
  } else {
    addModelSource(store, source, { x: decor.x, y: decor.y, z: decor.z, yaw: angle }, chunk, ctx);
  }
}

export function buildStaticScene(world, pix3d, maxLevel, revision, atlas) {
  const store = createStore(revision, 's');
  const ctx = { pix3d, atlas, sinTable: pix3d.sinTable, cosTable: pix3d.cosTable };
  const dynamicSet = new Set();
  const dynamic = world.dynamicSprites ?? [];
  for (let i = 0; i < (world.dynamicCount | 0); i++) if (dynamic[i]) dynamicSet.add(dynamic[i]);

  const levels = Math.min(world.maxTileLevel | 0, (maxLevel | 0) + 1);
  const maxTileX = world.maxTileX | 0, maxTileZ = world.maxTileZ | 0;
  for (let level = 0; level < levels; level++) {
    const tiles = world.squares?.[level];
    if (!tiles) continue;
    for (let x = 0; x < maxTileX; x++) {
      const row = tiles[x];
      if (!row) continue;
      for (let z = 0; z < maxTileZ; z++) {
        const tile = row[z];
        if (!tile) continue;
        const chunk = `${level}:${(x / CHUNK) | 0}:${(z / CHUNK) | 0}`;
        if (tile.quickGround) addQuickGround(store, world, pix3d, atlas, level, x, z, tile.quickGround, chunk);
        else if (tile.ground) addGround(store, world, pix3d, atlas, level, x, z, tile.ground, chunk);

        const wall = tile.wall;
        if (wall) {
          addModelSource(store, wall.model1, { x: wall.x, y: wall.y, z: wall.z, yaw: 0 }, chunk, ctx);
          addModelSource(store, wall.model2, { x: wall.x, y: wall.y, z: wall.z, yaw: 0 }, chunk, ctx);
        }
        if (tile.decor) addDecor(store, tile.decor, chunk, ctx);
        if (tile.groundDecor) {
          const gd = tile.groundDecor;
          addModelSource(store, gd.model, { x: gd.x, y: gd.y, z: gd.z, yaw: 0 }, chunk, ctx);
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
            if (!sprite || dynamicSet.has(sprite)) continue;
            addModelSource(store, sprite.model, { x: sprite.x, y: sprite.y, z: sprite.z, yaw: sprite.yaw }, chunk, ctx);
          }
        }
      }
    }
  }
  const scene = { meshes: store.meshes() };
  if (atlas?.texture) scene.textures = [atlas.texture];
  return scene;
}

export function createDynamicCache() {
  return { ids: new WeakMap(), nextId: 1, entries: new Map() };
}

function dynamicSignature(sprite) {
  const m = sprite.model ?? {};
  const parts = [
    sprite.x | 0, sprite.y | 0, sprite.z | 0, sprite.yaw | 0,
    m.primaryAnim, m.primaryAnimFrame, m.primaryAnimCycle,
    m.secondaryAnim, m.secondaryAnimFrame, m.secondaryAnimCycle,
    m.spotanimId, m.spotanimFrame, m.spotanimCycle,
    m.animFrame, m.animCycle, m.animComplete ? 1 : 0,
    m.lowMemory ? 1 : 0, m.ready ? 1 : 0, m.dstYaw | 0, m.level | 0,
  ];
  if (m.appearance) parts.push(Array.prototype.join.call(m.appearance, ','));
  if (m.colour) parts.push(Array.prototype.join.call(m.colour, ','));
  if (m.gender !== undefined) parts.push(m.gender);
  if (m.transmog) parts.push('tm');
  if (m.locModel) parts.push('lm' + (m.locStopCycle | 0));
  if (m.type?.id !== undefined) parts.push('t' + m.type.id);
  if (m.spotanim?.id !== undefined) parts.push('s' + m.spotanim.id);
  return parts.join(';');
}

export function buildDynamicMeshes(world, pix3d, atlas, cache) {
  const ctx = { pix3d, atlas, sinTable: pix3d.sinTable, cosTable: pix3d.cosTable };
  const dynamic = world.dynamicSprites ?? [];
  const count = world.dynamicCount | 0;
  const active = new Set();
  const out = [];
  for (let i = 0; i < count; i++) {
    const sprite = dynamic[i];
    if (!sprite || !sprite.model) continue;
    let id = cache.ids.get(sprite.model);
    if (!id) { id = cache.nextId++; cache.ids.set(sprite.model, id); }
    const key = `d${id}`;
    active.add(key);
    const sig = dynamicSignature(sprite);
    let entry = cache.entries.get(key);
    if (!entry || entry.sig !== sig) {
      const revision = (entry?.revision ?? 0) + 1;
      const store = createStore(revision, key);
      addModelSource(store, sprite.model, { x: sprite.x, y: sprite.y, z: sprite.z, yaw: sprite.yaw }, '', ctx);
      entry = { sig, revision, meshes: store.meshes() };
      cache.entries.set(key, entry);
    }
    for (const mesh of entry.meshes) out.push(mesh);
  }
  for (const key of [...cache.entries.keys()]) if (!active.has(key)) cache.entries.delete(key);
  return out;
}

export function extractStaticScene(args) {
  return buildStaticScene(args.world, args.pix3d, args.maxLevel, args.revision ?? 0, args.atlas);
}
