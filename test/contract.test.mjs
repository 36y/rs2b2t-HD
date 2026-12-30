import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    API_VERSION, LIMITS, QUALITY_PRESETS, normalizeConfig, validateCamera,
    validateDimensions, validateMesh, validateScene,
} from '../src/contract.mjs';

function triangle(properties = {}) {
    return {
        id: 'triangle',
        positions: new Float32Array([0,0,0, 0,0,1, 1,0,0]),
        normals: new Float32Array([0,1,0, 0,1,0, 0,1,0]),
        colors: new Float32Array([1,0,0, 0,1,0, 0,0,1]),
        indices: new Uint32Array([0,1,2]),
        material: 'plain',
        ...properties,
    };
}

test('version and default quality are stable', () => {
    assert.equal(API_VERSION, 1);
    const config = normalizeConfig();
    assert.equal(config.quality, 'high');
    assert.equal(config.bloom, true);
    assert.equal(config.ssao, true);
    assert.equal(config.shadowCascades, 2);
    assert.equal(QUALITY_PRESETS.low.shadowCascades, 1);
    assert.equal(QUALITY_PRESETS.ultra.shadowCascades, 3);
    assert.equal(QUALITY_PRESETS.low.bloom, false);
    assert.equal(QUALITY_PRESETS.low.ssao, false);
    assert.equal(QUALITY_PRESETS.medium.ssao, false);
    assert.equal(config.shadowResolution, QUALITY_PRESETS.high.shadowResolution);
    assert.ok(Object.isFrozen(config));
    assert.ok(Object.isFrozen(config.sunDirection));
    assert.ok(Object.isFrozen(config.fogColor));
    assert.equal(config.fogColor.length, 3);
    assert.ok(Math.abs(Math.hypot(...config.sunDirection) - 1) < 1e-12);
    assert.deepEqual(normalizeConfig({ shadows: undefined, quality: undefined }), config);
});

test('preset settings reset upon quality changes but can be overridden; artistic settings persist', () => {
    const high = normalizeConfig({ shadows: false, fogDensity: .03, exposure: 1.1 });
    const stillHigh = normalizeConfig({ renderScale: .75 }, high);
    assert.equal(stillHigh.shadows, false);
    assert.equal(stillHigh.fogDensity, .03);
    assert.equal(stillHigh.renderScale, .75);
    const ultra = normalizeConfig({ quality: 'ultra', shadows: false }, stillHigh);
    assert.equal(ultra.shadows, false);
    assert.equal(ultra.renderScale, QUALITY_PRESETS.ultra.renderScale);
    assert.equal(ultra.shadowResolution, QUALITY_PRESETS.ultra.shadowResolution);
    assert.equal(ultra.fogDensity, .03);
    assert.equal(ultra.exposure, 1.1);
    assert.ok(Math.abs(Math.hypot(...ultra.sunDirection) - 1) < 1e-12);
});

test('configuration rejects invalid, unsupported, or dangerous values', () => {
    for (const [value, message] of [
        [{ quality: 'potato' }, /quality/],
        [{ quality: 'constructor' }, /quality/],
        [{ quality: null }, /quality/],
        [{ quality: ['high'] }, /quality/],
        [{ shdaows: false }, /supported configuration key/],
        [{ shadows: 'yes' }, /shadows/],
        [{ bloom: 'yes' }, /bloom/],
        [{ ssao: 'yes' }, /ssao/],
        [{ shadowResolution: 8192 }, /shadowResolution/],
        [{ shadowResolution: 1000 }, /power of two/],
        [{ shadowKernel: 6 }, /shadowKernel/],
        [{ shadowCascades: 0 }, /shadowCascades/],
        [{ shadowCascades: 4 }, /shadowCascades/],
        [{ renderScale: Infinity }, /renderScale/],
        [{ sunDirection: [0,0,0] }, /sunDirection/],
        [{ sunDirection: [0,NaN,1] }, /sunDirection/],
        [{ fogColor: [1,1] }, /fogColor/],
        [{ sunColor: [-1,0,0] }, /sunColor/],
        [{ ambientSkyColor: [5,1,1] }, /ambientSkyColor/],
        [{ fpsLimit: -1 }, /fpsLimit/],
    ]) assert.throws(() => normalizeConfig(value), message);
});

test('scene validation borrows unchanged host-owned mesh arrays', () => {
    const mesh = triangle();
    const scene = { apiVersion: API_VERSION, meshes: [mesh] };
    assert.strictEqual(validateScene(scene), scene);
    assert.strictEqual(validateMesh(mesh), mesh);
    assert.strictEqual(validateMesh(mesh).positions, mesh.positions);
    assert.deepEqual(validateScene({ meshes: [] }), { meshes: [] });
});

test('mesh shape, finite coordinate, color, normal, index, opacity and revision validation', () => {
    for (const [props, message] of [
        [{ id: '' }, /mesh.id/],
        [{ positions: [0,0,0] }, /positions/],
        [{ positions: new Float32Array(4) }, /positions/],
        [{ positions: new Float32Array([0,0,0, 0,0,1, Infinity,0,0]) }, /positions/],
        [{ normals: new Float32Array(3) }, /normals/],
        [{ normals: new Float32Array(9) }, /zero normal/],
        [{ colors: new Float32Array([1.1,0,0, 0,1,0, 0,0,1]) }, /colors/],
        [{ indices: new Uint32Array([0,3,1]) }, /indices/],
        [{ indices: new Uint16Array([0,1,2]) }, /indices/],
        [{ indices: new Uint32Array([0,1,2,0]) }, /triangle/],
        [{ material: 'unknown' }, /material/],
        [{ opacity: 1.5 }, /opacity/],
        [{ revision: -1 }, /revision/],
    ]) assert.throws(() => validateMesh(triangle(props)), message);
});

test('scene version and unique IDs are enforced; budgets are aggregate', () => {
    assert.throws(() => validateScene({ apiVersion: 2, meshes: [] }), /apiVersion/);
    assert.throws(() => validateScene({ meshes: [triangle(), triangle()] }), /duplicate/);
    const scene = { meshes: [triangle(), triangle({ id: 'second' })] };
    assert.throws(() => validateScene(scene, { ...LIMITS, maxMeshes: 1 }), /meshes/);
    assert.throws(() => validateScene(scene, { ...LIMITS, maxVertices: 5 }), /total vertices/);
    assert.throws(() => validateScene(scene, { ...LIMITS, maxIndices: 5 }), /total indices/);
    assert.throws(() => validateScene(scene, { ...LIMITS, maxSceneBytes: 150 }), /geometry bytes/);
});

test('camera defaults, valid typed vectors, and projection limits', () => {
    const camera = { position: new Float32Array([1,2,3]), target: [0,0,0] };
    const normalized = validateCamera(camera);
    assert.equal(normalized.fov, .83);
    assert.equal(normalized.near, .1);
    assert.equal(normalized.far, 200);
    assert.strictEqual(normalized.position, camera.position);
    assert.strictEqual(validateCamera(normalized), normalized);
    assert.throws(() => validateCamera({position: [1,1,1], target: [1,1,1]}), /target/);
    assert.throws(() => validateCamera({ ...camera, fov: 90 }), /fov/);
    assert.throws(() => validateCamera({ ...camera, near: 200, far: 100 }), /far/);
    assert.throws(() => validateCamera({ ...camera, up: [1,2,3] }), /camera.up/);
});

test('drawing buffer dimensions have integer and pixel-budget limits', () => {
    assert.deepEqual(validateDimensions(1280, 720), {width: 1280, height: 720});
    assert.throws(() => validateDimensions(0, 400), /width/);
    assert.throws(() => validateDimensions(100.1, 400), /width/);
    assert.throws(() => validateDimensions(9000, 400), /width/);
    assert.throws(() => validateDimensions(8192, 8192), /drawing buffer/);
});

test('textured meshes validate paired UVs and RGBA textures', () => {
    const textures = [{ id: 'atlas', width: 2, height: 1, data: new Uint8Array(8).fill(255) }];
    const textured = triangle({
        id: 'textured',
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
        textureId: 'atlas',
        alphaTest: true,
        splatUvs: new Float32Array([0, 0, 1, 0, 0, 1]),
        splatTextureId: 'terrain-splat-0',
    });
    assert.strictEqual(validateMesh(textured), textured);
    const scene = { meshes: [textured], textures };
    assert.strictEqual(validateScene(scene), scene);
    for (const [props, message] of [
        [{ uvs: new Float32Array(6) }, /uvs and textureId/],
        [{ textureId: 'atlas' }, /uvs and textureId/],
        [{ uvs: new Float32Array(4), textureId: 'atlas' }, /UV values|exactly two/],
        [{ uvs: new Float32Array([0, 0, 1, NaN, 0, 1]), textureId: 'atlas' }, /uvs/],
        [{ uvs: new Float32Array([0, 0, 1, 0, 0, 1]), textureId: 'atlas', alphaTest: 'yes' }, /alphaTest/],
        [{ cullBack: 'yes' }, /cullBack/],
        [{ splatUvs: new Float32Array(6) }, /splatUvs and splatTextureId/],
        [{ splatTextureId: 'terrain-splat-0' }, /splatUvs and splatTextureId/],
        [{ splatUvs: new Float32Array(4), splatTextureId: 'terrain-splat-0' }, /exactly two/],
    ]) assert.throws(() => validateMesh(triangle(props)), message);
    for (const [scene, message] of [
        [{ meshes: [], textures: [{ id: 'atlas', width: 2, height: 1, data: new Uint8Array(4) }] }, /RGBA|exactly/],
        [{ meshes: [], textures: [textures[0], textures[0]] }, /duplicate/],
        [{ meshes: [], textures: [{ id: '', width: 1, height: 1, data: new Uint8Array(4) }] }, /texture.id|id/],
        [{ meshes: [], textures: 'bad' }, /textures/],
    ]) assert.throws(() => validateScene(scene), message);
    assert.throws(() => validateScene({ meshes: [], textures: [textures[0]] }, { ...LIMITS, maxSceneBytes: 4 }), /geometry bytes/);
});
