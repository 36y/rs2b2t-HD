import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  normalizeName, nameSimilarity, modelFingerprint, fingerprintSimilarity,
  scoreCompatibility, matchCompatibility, semanticMaterial, resolveModelOverride,
  compatibilitySummary,
} from '../src/compat.mjs';

test('name normalization and similarity are conservative', () => {
  assert.equal(normalizeName(' Nasty Tree (Unchopable) '), 'nasty_tree_unchopable');
  assert.equal(nameSimilarity('Nasty Tree Unchoppable', 'NASTY_TREE_UNCHOPPABLE'), 1);
  assert.ok(nameSimilarity('Nasty Tree', 'Nasty Tree Choppable') > 0.4);
  assert.equal(nameSimilarity('Nasty Tree', 'Blue Dragon'), 0);
  assert.equal(nameSimilarity('', 'x'), 0);
});

test('model fingerprints work on client models and renderer meshes and are rotation-proportion aware', () => {
  const clientModel = { numPoints: 4, numFaces: 2, pointX: [0, 128, 0, 128], pointY: [0, 0, 64, 64], pointZ: [-64, -64, 64, 64] };
  const mesh = { positions: new Float32Array([0, 0, 0, 0.5, 1, 0, 0, 1, 0.5]), indices: new Uint32Array([0, 1, 2, 0, 1, 2]) };
  const a = modelFingerprint(clientModel), b = modelFingerprint(mesh);
  assert.equal(a.vertices, 4); assert.equal(a.faces, 2);
  assert.equal(b.vertices, 3); assert.equal(b.faces, 2);
  assert.deepEqual(a.proportions, [1, 1, 0.5]);
  assert.equal(fingerprintSimilarity(a, a), 1);
  assert.ok(fingerprintSimilarity(a, b) < 0.95);
  assert.equal(modelFingerprint(null), null);
});

test('compatibility scoring combines name, fingerprint and semantics with confidence', () => {
  const query = { name: 'Nasty Tree (Choppable)', fingerprint: { vertices: 100, faces: 180, proportions: [1, 0.4, 0.4] }, semantic: 'bark' };
  const candidate = { name: 'Nasty Tree Choppable', fingerprint: { vertices: 98, faces: 176, proportions: [1, 0.41, 0.39] }, semantic: 'bark', target: 'nasty_tree' };
  const exact = scoreCompatibility(query, candidate);
  assert.ok(exact.confidence > 0.9);
  const weak = scoreCompatibility(query, { name: 'Blue Dragon', fingerprint: { vertices: 500, faces: 900, proportions: [1, 0.9, 0.8] }, semantic: 'stone' });
  assert.ok(weak.confidence < 0.4);
  const matches = matchCompatibility(query, [candidate, { name: 'Blue Dragon', semantic: 'stone' }], { threshold: 0.6 });
  assert.equal(matches[0].name, 'Nasty Tree Choppable');
  assert.ok(matches[0].confidence > 0.9);
});

test('semantic material mapping and NPC override resolution use names, never numeric IDs', () => {
  assert.equal(semanticMaterial('WROUGHT_IRON'), 'metal');
  assert.equal(semanticMaterial('STONE_NORMALED'), 'stone');
  assert.equal(semanticMaterial('LEAVES_YELLOW_SIDE'), 'foliage');
  assert.equal(semanticMaterial('GRAY_65'), null);
  const override = resolveModelOverride('Nasty tree unchoppable');
  assert.equal(override?.material, 'bark');
  assert.equal(override?.source, 'rlhd-name');
  const manual = resolveModelOverride('Nasty tree unchoppable', { manual: { 'npc:nasty_tree_unchoppable': { material: 'wood', confidence: 1, note: 'manual' } } });
  assert.equal(manual?.material, 'wood');
  assert.equal(manual?.source, 'manual');
  assert.equal(resolveModelOverride('Totally unknown npc', { threshold: 1 }), null);
  const summary = compatibilitySummary();
  assert.ok(summary.semanticMaterials > 400);
  assert.ok(summary.npcOverrideNames >= 1000);
});

test('object override lookup uses normalized and compact names conservatively', () => {
  const bank = resolveModelOverride('Bank booth', { kind: 'object' });
  assert.equal(bank?.material, 'wood');
  assert.equal(bank?.source, 'rlhd-name');
  const fountain = resolveModelOverride('Fountain', { kind: 'object' });
  assert.equal(fountain?.material, 'stone');
  assert.equal(resolveModelOverride('definitely not an object name', { kind: 'object' }), null);
  const manual = resolveModelOverride('Fountain', { kind: 'object', manual: { 'object:fountain': { material: 'marble', confidence: 1 } } });
  assert.equal(manual?.source, 'manual');
});
