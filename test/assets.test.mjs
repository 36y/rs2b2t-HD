import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MATERIALS } from '../src/contract.mjs';
import { RLHD_ASSET_LIBRARY } from '../src/material-assets.mjs';
import { MATERIAL_LIBRARY, loadMaterialLibrary, materialLibrarySummary, resetMaterialLibraryCache } from '../src/material-library.mjs';

test('imported RLHD asset pack matches its provenance manifest and licence policy', () => {
  const manifest = JSON.parse(readFileSync(new URL('../assets/rlhd/manifest.json', import.meta.url), 'utf8'));
  const moduleBytes = readFileSync(new URL('../src/material-assets.mjs', import.meta.url));
  assert.equal(createHash('sha256').update(moduleBytes).digest('hex'), manifest.outputs.moduleSha256);
  for (const [key, file] of [['environmentModule','src/environment-assets.mjs'],['compatModule','src/compat-assets.mjs'],['compatObjectsModule','src/compat-objects.mjs'],['lightModule','src/light-assets.mjs']]) {
    const digest = createHash('sha256').update(readFileSync(new URL(`../${file}`, import.meta.url))).digest('hex');
    assert.equal(digest, manifest.extraOutputs[`${key}Sha256`], `${file} hash`);
  }
  assert.equal(RLHD_ASSET_LIBRARY.layers.length, manifest.integratedCounts.logicalLayers);
  assert.equal(RLHD_ASSET_LIBRARY.layers.length, 32);
  assert.equal(RLHD_ASSET_LIBRARY.textureSize, 256);
  assert.equal(Object.keys(RLHD_ASSET_LIBRARY.themes).length, 4);
  assert.equal(manifest.integratedCounts.themes, 4);
  const excluded = new Set(manifest.licencePolicy.excluded);
  for (const entry of manifest.provenance) {
    assert.ok(!excluded.has(entry.license), `${entry.source} uses excluded licence ${entry.license}`);
    assert.ok(['BSD-2-Clause', 'CC0-1.0', 'Unsplash', 'Pexels', 'derived', 'generated'].includes(entry.license));
  }
  const embedded = manifest.provenance.filter((p) => p.role === 'albedo' || p.role === 'normal');
  assert.ok(embedded.length >= manifest.integratedCounts.texturesEmbedded);
  assert.ok(manifest.licencePolicy.included.length >= 2);
});

test('material library decodes embedded layers, roughness and theme indices', async () => {
  const summary = materialLibrarySummary();
  assert.equal(summary.layers.length, 32);
  assert.deepEqual(Object.keys(summary.themes), ['temperate', 'desert', 'swamp', 'north']);
  for (const theme of Object.values(summary.themes)) {
    for (const material of MATERIALS) {
      if (material === 'plain' || material === 'terrain' || material === 'water') continue;
      assert.ok(Number.isInteger(theme.materials[material]), `${material} layer missing`);
      assert.ok(theme.materials[material] >= 0 && theme.materials[material] < 32);
    }
  }
  resetMaterialLibraryCache();
  const library = await loadMaterialLibrary({ decodeImage: (_bytes, mime, size) => {
    assert.ok(mime === 'image/png' || mime === 'image/jpeg');
    const data = new Uint8Array(size * size * 4);
    data.fill(128);
    return data;
  } });
  assert.equal(library.layers, 32);
  assert.equal(library.albedo.length, 32 * 256 * 256 * 4);
  assert.equal(library.normal.length, library.albedo.length);
  const rock = library.indices.wall_stone;
  assert.equal(library.normal[(rock * 256 * 256 + 17) * 4 + 3], Math.round(library.layerMeta[rock].roughness * 255));
  assert.ok(Math.abs(library.avgLuma[rock] - library.layerMeta[rock].avgLuma) < 1e-5);
  assert.equal(MATERIAL_LIBRARY.layers.length, 32);
  assert.equal(await loadMaterialLibrary(), library);
  resetMaterialLibraryCache();
});

test('material library reports decode failures and retries', async () => {
  resetMaterialLibraryCache();
  await assert.rejects(loadMaterialLibrary({ decodeImage: () => { throw new Error('bad decode'); } }), /bad decode/);
  resetMaterialLibraryCache();
  const library = await loadMaterialLibrary({ decodeImage: (_b, _m, size) => new Uint8Array(size * size * 4) });
  assert.equal(library.size, 256);
  resetMaterialLibraryCache();
});

