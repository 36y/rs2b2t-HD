import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lightsNear, lightLibrarySummary, objectLightsFor } from '../src/light-library.mjs';

test('coordinate RLHD point lights are grid-queried with bounded output', () => {
  const summary = lightLibrarySummary();
  assert.equal(summary.coordinateLights, 1203);
  assert.equal(summary.objectKeyedExcluded, 1915);
  const varrock = lightsNear(3225, 3399, 0, { maxLights: 8, maxDistance: 25 });
  assert.ok(varrock.length >= 1 && varrock.length <= 8);
  for (const light of varrock) {
    assert.equal(light.position.length, 3);
    assert.equal(light.color.length, 3);
    assert.ok(light.radius > 0 && light.intensity > 0);
    assert.ok(light.position[2] < 0, 'renderer Z is negated client Z');
  }
  assert.ok(varrock.some((l) => l.color[0] > l.color[2]));
  const far = lightsNear(0, 0, 0, { maxLights: 8, maxDistance: 5 });
  assert.equal(far.length, 0);
  assert.ok(lightsNear(3225, 3399, 0, { maxLights: 2 }).length <= 2);
});

test('object-keyed RLHD light templates resolve by object name', () => {
  const summary = lightLibrarySummary();
  assert.equal(summary.objectLightNames, 1546);
  const furnace = objectLightsFor('Furnace');
  assert.ok(furnace && furnace.length >= 1);
  assert.ok(furnace[0].color[0] > furnace[0].color[2]);
  assert.ok(furnace[0].radius > 0 && furnace[0].strength > 0);
  assert.ok(objectLightsFor('STANDING_TORCH')?.length >= 1);
  assert.equal(objectLightsFor('definitely missing object'), null);
});
