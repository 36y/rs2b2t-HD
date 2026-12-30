import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientCamera } from '../src/rs2b0t/camera.mjs';
import { textureMaterial, inferStaticMaterial, inferDynamicMaterial, buildStaticScene, buildDynamicMeshes, createStaticCache, createDynamicCache } from '../src/rs2b0t/collector.mjs';

const pix3d = {
  sinTable: Int32Array.from({ length: 2048 }, (_, i) => Math.trunc(Math.sin(i * 0.0030679615757712823) * 65536)),
  cosTable: Int32Array.from({ length: 2048 }, (_, i) => Math.trunc(Math.cos(i * 0.0030679615757712823) * 65536)),
};

test('client camera maps to a right-handed renderer camera with flipped Y/Z', () => {
  const flat = clientCamera({ camX: 128, camY: -256, camZ: 384, camYaw: 0, camPitch: 0 }, pix3d);
  assert.deepEqual(flat.position, [1, 2, -3]);
  assert.ok(Math.abs(flat.target[0] - 1) < 1e-3);
  assert.ok(Math.abs(flat.target[1] - 2) < 1e-3);
  assert.ok(Math.abs(flat.target[2] - -4) < 1e-3);
  assert.ok(Math.abs(flat.up[0]) < 1e-3 && Math.abs(flat.up[1] - 1) < 1e-3 && Math.abs(flat.up[2]) < 1e-3);
  assert.ok(Math.abs(flat.fov - 2 * Math.atan(334 / 1024)) < 1e-12);
  const quarter = clientCamera({ camX: 0, camY: 0, camZ: 0, camYaw: 512, camPitch: 0 }, pix3d);
  // Yaw +90deg turns renderer forward toward -X (proper rotation, no mirror).
  const dx = quarter.target[0] - quarter.position[0];
  assert.ok(Math.abs(dx + 1) < 2e-3, `dx=${dx}`);
});

test('client texture ids map to renderer materials', () => {
  assert.equal(textureMaterial(1), 'water');
  assert.equal(textureMaterial(25), 'water');
  assert.equal(textureMaterial(2), 'stone');
  assert.equal(textureMaterial(3), 'wood');
  assert.equal(textureMaterial(8), 'foliage');
  assert.equal(textureMaterial(37), 'metal');
  assert.equal(textureMaterial(49), 'plain');
  assert.equal(textureMaterial(999), 'plain');
});

test('static world and dynamic actor color inference stay conservative', () => {
  assert.equal(inferStaticMaterial([0.65, 0.65, 0.65]), 'plaster');
  assert.equal(inferStaticMaterial([0.08, 0.08, 0.08]), 'rock');
  assert.equal(inferStaticMaterial([0.25, 0.12, 0.03]), 'wood');
  assert.equal(inferStaticMaterial([0.05, 0.3, 0.04]), 'foliage');
  assert.equal(inferDynamicMaterial([0.02, 0.05, 0.5]), 'fabric');
  assert.equal(inferDynamicMaterial([0.02, 0.35, 0.02]), 'fabric');
  assert.equal(inferDynamicMaterial([0.5, 0.04, 0.03]), 'fabric');
  assert.equal(inferDynamicMaterial([0.07, 0.02, 0.005]), 'leather');
  assert.equal(inferDynamicMaterial([0.55, 0.3, 0.18]), 'plain');
  assert.equal(inferDynamicMaterial([0.3, 0.28, 0.02]), 'plain');
  assert.equal(inferDynamicMaterial([0.7, 0.45, 0.01]), 'plain');
});


function testModel() {
  return {
    pointX: new Int32Array([0, 128, 0]), pointY: new Int32Array([0, 0, 0]), pointZ: new Int32Array([0, 0, 128]),
    numPoints: 3, numFaces: 1, faceVertexA: new Int16Array([0]), faceVertexB: new Int16Array([1]), faceVertexC: new Int16Array([2]),
    faceRenderType: new Uint8Array([3]), faceColourA: new Uint16Array([0]), faceColourB: new Uint16Array([0]), faceColourC: new Uint16Array([0]),
    numT: 0,
  };
}

test('dynamic cache remeshes only on model changes, not movement, and exposes transforms', () => {
  const model = testModel();
  const cache = createDynamicCache();
  const makeWorld = (x) => ({ dynamicSprites: [{ x, y: 0, z: 0, yaw: 0, model }], dynamicCount: 1 });
  const atlas = { count: 0, present: new Uint8Array(50) };
  const first = buildDynamicMeshes(makeWorld(0), pix3d, atlas, cache, {});
  assert.equal(cache.rebuilds, 1);
  assert.equal(first.length, 1);
  assert.deepEqual(Array.from(first[0].transform), [0, 0, 0, 0, 1]);
  const moved = buildDynamicMeshes(makeWorld(128), pix3d, atlas, cache, {});
  assert.equal(cache.rebuilds, 1);
  assert.equal(moved[0], first[0]);
  assert.notEqual(moved, first);
  assert.equal(moved[0].transform[0], 1);
  const same = buildDynamicMeshes(makeWorld(128), pix3d, atlas, cache, {});
  assert.equal(same, moved);
});

test('static chunk cache reuses unchanged chunks and rebuilds touched ones', () => {
  const sizeX = 52, sizeZ = 52;
  const grid = () => Array.from({ length: sizeX }, () => new Array(sizeZ).fill(null));
  const world = {
    maxTileLevel: 1, maxTileX: sizeX, maxTileZ: sizeZ,
    squares: [grid()], groundh: [Array.from({ length: sizeX + 1 }, () => new Int32Array(sizeZ + 1))],
    hdLayoutEpoch: 1, hdTerrainRevision: 0,
    hdChunkRevisions: [[[0, 0], [0, 0]]],
    dynamicSprites: [], dynamicCount: 0,
  };
  world.squares[0][0][0] = { wall: { x: 64, y: 0, z: 64, typecode: 0, model1: testModel(), model2: null } };
  const cache = createStaticCache();
  const atlas = { count: 0, present: new Uint8Array(50) };
  const a = buildStaticScene(world, pix3d, 0, 1, atlas, { cache });
  assert.equal(a.meshes.length, 1);
  world.hdChunkRevisions[0][1][1]++;
  const b = buildStaticScene(world, pix3d, 0, 2, atlas, { cache });
  assert.equal(b.meshes[0], a.meshes[0]);
  world.hdChunkRevisions[0][0][0]++;
  const c = buildStaticScene(world, pix3d, 0, 3, atlas, { cache });
  assert.equal(c.meshes.length, 1);
  assert.notEqual(c.meshes[0], b.meshes[0]);
  assert.equal(c.meshes[0].revision, 3);
});
