import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getDetailTextures, DETAIL_SIZE, DETAIL_LAYERS } from '../src/detail-textures.mjs';

test('procedural HD detail textures are deterministic and complete', () => {
  const detail = getDetailTextures();
  assert.equal(detail.size, DETAIL_SIZE);
  assert.equal(detail.layers, DETAIL_LAYERS);
  assert.equal(detail.albedo.length, DETAIL_SIZE * DETAIL_SIZE * 4 * DETAIL_LAYERS);
  assert.equal(detail.normal.length, detail.albedo.length);
  assert.equal(detail.avgLuma.length, DETAIL_LAYERS);
  for (let i = 0; i < DETAIL_LAYERS; i++) assert.ok(detail.avgLuma[i] > 0.01 && detail.avgLuma[i] < 0.8);
  assert.strictEqual(getDetailTextures(), detail);
  // Normals are unit-ish and alpha carries roughness for every texel.
  const n = detail.normal;
  for (let i = 0; i < DETAIL_SIZE * 4; i++) {
    const o = i * 4;
    const x = n[o] / 127.5 - 1, y = n[o + 1] / 127.5 - 1, z = n[o + 2] / 127.5 - 1;
    const len = Math.hypot(x, y, z);
    assert.ok(len > 0.8 && len < 1.2, `normal length ${len}`);
    assert.ok(n[o + 3] > 0);
  }
});
