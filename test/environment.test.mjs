import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyRegion, lookupEnvironment, resolveEnvironment, buildEnvironmentConfig,
  skyPreset, environmentLibrarySummary,
} from '../src/environment-library.mjs';

test('regional climate fallback avoids previous swamp misclassification', () => {
  assert.equal(classifyRegion(3222, 3218), 'temperate'); // Lumbridge
  assert.equal(classifyRegion(3100, 3250), 'temperate'); // Draynor village
  assert.equal(classifyRegion(3100, 3100), 'temperate'); // Tutorial Island
  assert.equal(classifyRegion(3160, 3170), 'swamp'); // Lumbridge swamp
  assert.equal(classifyRegion(3290, 3170), 'desert'); // Al Kharid
  assert.equal(classifyRegion(3300, 3500), 'north'); // Wilderness
});

test('RLHD environment areas resolve by coordinate and plane', () => {
  const forest = lookupEnvironment(3100, 3350, 0);
  assert.ok(forest?.area);
  assert.match(forest.area, /DRAYNOR_MANOR/);
  assert.ok(forest.profile);
  assert.equal(forest.theme, 'temperate');
  const tower = lookupEnvironment(2700, 4900, 1);
  assert.equal(tower?.area, 'UZER_DEMONIC_THRONEROOM');
  assert.notEqual(lookupEnvironment(2700, 4900, 0)?.area, 'UZER_DEMONIC_THRONEROOM');
  const lumbridge = resolveEnvironment(3222, 3218, 0);
  assert.equal(lumbridge.theme, 'temperate');
  assert.equal(lumbridge.area, null);
});

test('environment profiles translate to renderer lighting without raw strength blowout', () => {
  const profile = lookupEnvironment(3100, 3350, 0).profile;
  const base = { ambientSkyColor: [0.55, 0.72, 0.92], ambientGroundColor: [0.42, 0.38, 0.30], sunColor: [1, 0.93, 0.82], fogColor: [0.24, 0.37, 0.53], fogDensity: 0.01 };
  const config = buildEnvironmentConfig(profile, base, 'temperate');
  assert.ok(config.ambientSkyColor.every((v) => v >= 0 && v <= 1.6));
  assert.ok(config.sunColor.every((v) => v >= 0 && v <= 1.5));
  assert.ok(config.fogDensity > 0 && config.fogDensity <= 0.045);
  assert.notDeepEqual(config.fogColor, base.fogColor);
  const empty = buildEnvironmentConfig(null, base);
  assert.deepEqual(empty, base);
});

test('all sky presets and summary counts are imported', () => {
  const summary = environmentLibrarySummary();
  assert.equal(summary.environments, 225);
  assert.equal(summary.mappedAreas, 119);
  assert.equal(summary.skies, 9);
  assert.equal(summary.waterTypes, 5);
  const sky = skyPreset('GIELINOR');
  assert.ok(sky?.profile?.zenith?.length > 0);
  assert.ok(sky?.profile?.horizon?.length > 0);
  assert.ok(skyPreset('NIGHT'));
  assert.equal(skyPreset('missing'), null);
});

