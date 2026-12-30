/**
 * Portable scene and configuration contract (version 1).
 *
 * Coordinates are right-handed, +Y up; positions are in host-defined world
 * units and RGB colors are linear (not sRGB). Indices form a triangle list.
 * A mesh ID identifies one GPU resource. The host must keep it stable across
 * snapshots and increment revision when its geometry, vertex colors, material
 * or opacity changes (omitted revision means 0). Never mutate submitted
 * arrays after submission without submitting a new revision. Submit complete
 * scene snapshots; missing IDs indicate deletion. Validation does not copy
 * buffers and should be called only when a scene is submitted, not per frame.
 */
export const API_VERSION = 1;

export const MATERIALS = Object.freeze([
    'plain', 'terrain', 'stone', 'wood', 'foliage', 'water', 'metal',
    'bark', 'fabric', 'leather', 'plaster', 'roof', 'glass', 'rock',
]);

/** Conservative per-instance ceilings; not a guarantee of GPU capacity. */
export const LIMITS = Object.freeze({
    maxMeshes: 2048,
    maxVertices: 2_000_000,
    maxIndices: 6_000_000,
    maxSceneBytes: 128 * 1024 * 1024,
    maxTextures: 64,
    maxTextureDimension: 4096,
    maxDimension: 8192,
    maxPixels: 16_777_216,
    maxShadowResolution: 4096,
});

const preset = (quality, shadows, shadowResolution, shadowDistance, shadowKernel,
    renderScale, maxDrawDistance, fpsLimit, materials, water, bloom, ssao, shadowCascades) => Object.freeze({
    quality, shadows, shadowResolution, shadowDistance, shadowKernel,
    renderScale, maxDrawDistance, fpsLimit, materials, water, bloom, ssao, shadowCascades, fog: true, antiAlias: 'off',
});

/**
 * A preset is a starting point, not a hardware performance promise.
 * The renderer/host may reduce activity further if the window is hidden.
 */
export const QUALITY_PRESETS = Object.freeze({
    low: preset('low', false, 512, 48, 0, 0.6, 85, 30, false, false, false, false, 1),
    medium: preset('medium', true, 1024, 80, 1, 0.8, 120, 60, true, true, true, false, 1),
    high: preset('high', true, 2048, 125, 1, 1, 200, 60, true, true, true, true, 2),
    ultra: preset('ultra', true, 2048, 160, 2, 1, 250, 60, true, true, true, true, 3),
});

const ARTISTIC_DEFAULTS = Object.freeze({
    fogDensity: 0.0035,
    exposure: 1,
    sunDirection: Object.freeze([-0.35, 0.85, 0.4]), // point toward light
    ambientStrength: 0.55,
    sunColor: Object.freeze([1.0, 0.92, 0.80]),
    fogColor: Object.freeze([0.24, 0.37, 0.53]),
    ambientSkyColor: Object.freeze([0.55, 0.70, 0.90]),
    ambientGroundColor: Object.freeze([0.42, 0.37, 0.30]),
});

const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const object = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const vector3 = (v) =>
    (Array.isArray(v) || v instanceof Float32Array || v instanceof Float64Array) &&
    v.length === 3 && finite(v[0]) && finite(v[1]) && finite(v[2]);

function typeError(path, expected) {
    return new TypeError(`${path}: expected ${expected}`);
}
function rangeError(path, expected) {
    return new RangeError(`${path}: expected ${expected}`);
}
function scalar(v, label, min, max, integer = false) {
    if (!finite(v)) throw typeError(label, 'a finite number');
    if (v < min || v > max || (integer && !Number.isInteger(v))) {
        throw rangeError(label, `${integer ? 'an integer' : 'a number'} in [${min}, ${max}]`);
    }
    return v;
}

/**
 * Merge validated configuration values. Changing quality resets its
 * preset-controlled settings; explicit values in the same call win.
 * Artistic settings persist across quality changes. Calling with the same
 * quality (or omitting quality) leaves previous settings in place.
 */
export function normalizeConfig(options = {}, previous = undefined) {
    if (!object(options)) throw typeError('options', 'a configuration object');
    if (previous !== undefined && !object(previous)) {
        throw typeError('previous config', 'a configuration object');
    }
    // Treat explicit undefined the same as an omitted optional field.
    const supplied = {};
    for (const key of Object.keys(options)) {
        if (!own(QUALITY_PRESETS.high, key) && !own(ARTISTIC_DEFAULTS, key)) {
            throw typeError(`options.${key}`, 'a supported configuration key');
        }
        if (options[key] !== undefined) supplied[key] = options[key];
    }
    const quality = own(supplied, 'quality') ? supplied.quality : (previous?.quality ?? 'high');
    if (typeof quality !== 'string' || !own(QUALITY_PRESETS, quality)) {
        throw rangeError('quality', 'low, medium, high or ultra');
    }
    const presetChanged = !previous || previous.quality !== quality;
    const config = {
        ...ARTISTIC_DEFAULTS,
        ...QUALITY_PRESETS[quality],
        ...previous,
        ...(presetChanged ? QUALITY_PRESETS[quality] : {}),
        ...supplied,
        quality,
    };
    for (const field of ['shadows', 'fog', 'materials', 'water', 'bloom', 'ssao']) {
        if (typeof config[field] !== 'boolean') throw typeError(field, 'a boolean');
    }
    if (!['off', 'fxaa'].includes(config.antiAlias)) throw rangeError('antiAlias', 'off or fxaa');
    scalar(config.shadowResolution, 'shadowResolution', 128, LIMITS.maxShadowResolution, true);
    if ((config.shadowResolution & (config.shadowResolution - 1)) !== 0) {
        throw rangeError('shadowResolution', 'a power of two');
    }
    scalar(config.shadowKernel, 'shadowKernel', 0, 2, true);
    scalar(config.shadowCascades, 'shadowCascades', 1, 3, true);
    scalar(config.shadowDistance, 'shadowDistance', 1, 1024);
    scalar(config.renderScale, 'renderScale', 0.25, 1);
    scalar(config.maxDrawDistance, 'maxDrawDistance', 1, 4096);
    scalar(config.fpsLimit, 'fpsLimit', 0, 240, true);
    scalar(config.fogDensity, 'fogDensity', 0, 0.5);
    scalar(config.exposure, 'exposure', 0.1, 4);
    scalar(config.ambientStrength, 'ambientStrength', 0, 2);
    if (!vector3(config.sunDirection)) throw typeError('sunDirection', 'a finite 3-vector');
    const sunLength = Math.hypot(...config.sunDirection);
    if (!Number.isFinite(sunLength) || sunLength < 1e-6) {
        throw rangeError('sunDirection', 'a non-zero vector of finite length');
    }
    config.sunDirection = Object.freeze(Array.from(config.sunDirection, (v) => v / sunLength));
    for (const field of ['sunColor', 'fogColor', 'ambientSkyColor', 'ambientGroundColor']) {
        const v = config[field];
        if (!vector3(v)) throw typeError(field, 'a finite 3-vector');
        if (v[0] < 0 || v[0] > 4 || v[1] < 0 || v[1] > 4 || v[2] < 0 || v[2] > 4) {
            throw rangeError(field, 'values in [0, 4]');
        }
        config[field] = Object.freeze(Array.from(v));
    }
    return Object.freeze(config);
}

function numericArray(array, name, length) {
    if (!(array instanceof Float32Array)) throw typeError(name, 'a Float32Array');
    if (array.length !== length) throw rangeError(name, `exactly ${length} values`);
}

/** Validate one mesh without allocating additional geometry. */
export function validateMesh(mesh, limits = LIMITS, path = 'mesh') {
    if (!object(mesh)) throw typeError(path, 'a mesh object');
    const { id, positions, normals, colors, indices, material, opacity, revision, uvs, textureId, alphaTest, cullBack, splatUvs, splatTextureId } = mesh;
    if (typeof id !== 'string' || id.trim() === '' || id.length > 128) {
        throw typeError(`${path}.id`, 'a non-empty string of at most 128 characters');
    }
    if (!(positions instanceof Float32Array)) throw typeError(`${path}.positions`, 'a Float32Array');
    if (!positions.length || positions.length % 3 || positions.length / 3 > limits.maxVertices) {
        throw rangeError(`${path}.positions`, `1–${limits.maxVertices} XYZ vertices`);
    }
    numericArray(normals, `${path}.normals`, positions.length);
    numericArray(colors, `${path}.colors`, positions.length);
    if ((uvs === undefined) !== (textureId === undefined)) {
        throw typeError(`${path}.uvs`, 'uvs and textureId supplied together');
    }
    if (uvs !== undefined) {
        if (!(uvs instanceof Float32Array)) throw typeError(`${path}.uvs`, 'a Float32Array');
        if (uvs.length !== (positions.length / 3) * 2) {
            throw rangeError(`${path}.uvs`, 'exactly two UV values per vertex');
        }
        for (let i = 0; i < uvs.length; i += 1) {
            if (!finite(uvs[i])) throw typeError(`${path}.uvs[${i}]`, 'a finite coordinate');
        }
    }
    if (textureId !== undefined && (typeof textureId !== 'string' || textureId.trim() === '' || textureId.length > 128)) {
        throw typeError(`${path}.textureId`, 'a non-empty string of at most 128 characters');
    }
    if ((splatUvs === undefined) !== (splatTextureId === undefined)) {
        throw typeError(`${path}.splatUvs`, 'splatUvs and splatTextureId supplied together');
    }
    if (splatUvs !== undefined) {
        if (!(splatUvs instanceof Float32Array)) throw typeError(`${path}.splatUvs`, 'a Float32Array');
        if (splatUvs.length !== (positions.length / 3) * 2) {
            throw rangeError(`${path}.splatUvs`, 'exactly two UV values per vertex');
        }
        for (let i = 0; i < splatUvs.length; i += 1) {
            if (!finite(splatUvs[i])) throw typeError(`${path}.splatUvs[${i}]`, 'a finite coordinate');
        }
    }
    if (splatTextureId !== undefined && (typeof splatTextureId !== 'string' || splatTextureId.trim() === '' || splatTextureId.length > 128)) {
        throw typeError(`${path}.splatTextureId`, 'a non-empty string of at most 128 characters');
    }
    if (alphaTest !== undefined && typeof alphaTest !== 'boolean') {
        throw typeError(`${path}.alphaTest`, 'a boolean');
    }
    if (cullBack !== undefined && typeof cullBack !== 'boolean') {
        throw typeError(`${path}.cullBack`, 'a boolean');
    }
    if (!(indices instanceof Uint32Array)) throw typeError(`${path}.indices`, 'a Uint32Array');
    if (!indices.length || indices.length % 3 || indices.length > limits.maxIndices) {
        throw rangeError(`${path}.indices`, `a non-empty triangle list with at most ${limits.maxIndices} indices`);
    }
    const bytes = positions.byteLength + normals.byteLength + colors.byteLength + indices.byteLength
        + (uvs?.byteLength ?? 0) + (splatUvs?.byteLength ?? 0);
    if (bytes > limits.maxSceneBytes) throw rangeError(path, `at most ${limits.maxSceneBytes} geometry bytes`);
    if (!MATERIALS.includes(material)) throw rangeError(`${path}.material`, MATERIALS.join(', '));
    if (opacity !== undefined) scalar(opacity, `${path}.opacity`, 0, 1);
    if (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 0)) {
        throw rangeError(`${path}.revision`, 'a non-negative safe integer');
    }
    for (let i = 0; i < positions.length; i += 1) {
        if (!finite(positions[i])) throw typeError(`${path}.positions[${i}]`, 'a finite coordinate');
        if (!finite(normals[i])) throw typeError(`${path}.normals[${i}]`, 'a finite component');
        if (!finite(colors[i]) || colors[i] < 0 || colors[i] > 1) {
            throw rangeError(`${path}.colors[${i}]`, 'a linear RGB component in [0, 1]');
        }
    }
    // Non-unit normals are allowed and normalized when lighting. A zero
    // vector represents invalid directional data and must be fixed by host.
    for (let i = 0; i < normals.length; i += 3) {
        const x = normals[i], y = normals[i+1], z = normals[i+2];
        if (x*x + y*y + z*z < 1e-12) {
            throw rangeError(`${path}.normals vertex ${i/3}`, 'a non-zero normal');
        }
    }
    const count = positions.length / 3;
    for (let i = 0; i < indices.length; i += 1) {
        if (indices[i] >= count) {
            throw rangeError(`${path}.indices[${i}]`, `a vertex index in [0, ${count-1}]`);
        }
    }
    return mesh;
}

/** Validate a texture payload without copying its RGBA buffer. */
export function validateTexture(texture, limits = LIMITS, path = 'texture') {
    if (!object(texture)) throw typeError(path, 'a texture object');
    const { id, width, height, data } = texture;
    if (typeof id !== 'string' || id.trim() === '' || id.length > 128) {
        throw typeError(`${path}.id`, 'a non-empty string of at most 128 characters');
    }
    scalar(width, `${path}.width`, 1, limits.maxTextureDimension, true);
    scalar(height, `${path}.height`, 1, limits.maxTextureDimension, true);
    if (!(data instanceof Uint8Array)) throw typeError(`${path}.data`, 'a Uint8Array');
    if (data.length !== width * height * 4) {
        throw rangeError(`${path}.data`, `exactly ${width * height * 4} RGBA bytes`);
    }
    return texture;
}

/** Validate an entire snapshot, including aggregate budgets. */
export function validateScene(scene, limits = LIMITS) {
    if (!object(scene) || !Array.isArray(scene.meshes)) {
        throw typeError('scene', 'an object with a meshes array');
    }
    if (scene.apiVersion !== undefined && scene.apiVersion !== API_VERSION) {
        throw rangeError('scene.apiVersion', `API version ${API_VERSION}`);
    }
    if (scene.textures !== undefined && !Array.isArray(scene.textures)) {
        throw typeError('scene.textures', 'an array of textures');
    }
    if (scene.meshes.length > limits.maxMeshes) {
        throw rangeError('scene.meshes', `at most ${limits.maxMeshes} meshes`);
    }
    const ids = new Set();
    let vertices = 0, indices = 0, bytes = 0;
    for (let i = 0; i < scene.meshes.length; i += 1) {
        const mesh = validateMesh(scene.meshes[i], limits, `scene.meshes[${i}]`);
        if (ids.has(mesh.id)) throw rangeError(`scene.meshes[${i}].id`, `a unique ID (duplicate "${mesh.id}")`);
        ids.add(mesh.id);
        vertices += mesh.positions.length / 3;
        indices += mesh.indices.length;
        bytes += mesh.positions.byteLength + mesh.normals.byteLength
            + mesh.colors.byteLength + mesh.indices.byteLength + (mesh.uvs?.byteLength ?? 0)
            + (mesh.splatUvs?.byteLength ?? 0);
        if (vertices > limits.maxVertices) throw rangeError('scene', `at most ${limits.maxVertices} total vertices`);
        if (indices > limits.maxIndices) throw rangeError('scene', `at most ${limits.maxIndices} total indices`);
        if (bytes > limits.maxSceneBytes) throw rangeError('scene', `at most ${limits.maxSceneBytes} geometry bytes`);
    }
    if (scene.textures) {
        if (scene.textures.length > limits.maxTextures) {
            throw rangeError('scene.textures', `at most ${limits.maxTextures} textures`);
        }
        const textureIds = new Set();
        for (let i = 0; i < scene.textures.length; i += 1) {
            const texture = validateTexture(scene.textures[i], limits, `scene.textures[${i}]`);
            if (textureIds.has(texture.id)) {
                throw rangeError(`scene.textures[${i}].id`, `a unique ID (duplicate "${texture.id}")`);
            }
            textureIds.add(texture.id);
            bytes += texture.data.byteLength;
            if (bytes > limits.maxSceneBytes) throw rangeError('scene', `at most ${limits.maxSceneBytes} geometry bytes`);
        }
    }
    return scene;
}

/** Camera vectors borrow host storage; projection defaults are explicit. */
export function validateCamera(camera) {
    if (!object(camera)) throw typeError('camera', 'a camera object');
    const { position, target, up, fov = 0.83, near = 0.1, far = 200 } = camera;
    if (!vector3(position)) throw typeError('camera.position', 'a finite 3-vector');
    if (!vector3(target)) throw typeError('camera.target', 'a finite 3-vector');
    const dx = target[0] - position[0], dy = target[1] - position[1], dz = target[2] - position[2];
    const distance = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(distance) || distance < 1e-6) {
        throw rangeError('camera.target', 'a point separated from the camera by a finite distance');
    }
    if (up !== undefined) {
        if (!vector3(up)) throw typeError('camera.up', 'a finite 3-vector');
        const length = Math.hypot(...up);
        if (!Number.isFinite(length) || length < 1e-6) {
            throw rangeError('camera.up', 'a non-zero vector');
        }
        const parallel = (dx/distance)*(up[0]/length) + (dy/distance)*(up[1]/length) + (dz/distance)*(up[2]/length);
        if (Math.abs(parallel) > 0.999999) throw rangeError('camera.up', 'a vector not parallel to view direction');
    }
    scalar(fov, 'camera.fov', Math.PI / 180, 170 * Math.PI / 180);
    scalar(near, 'camera.near', 1e-4, 1000);
    scalar(far, 'camera.far', 1e-3, 1e6);
    if (far <= near) throw rangeError('camera.far', 'a value greater than camera.near');
    // Avoid allocating on every rendered frame when all values are supplied.
    if (camera.fov === fov && camera.near === near && camera.far === far) return camera;
    return { ...camera, fov, near, far };
}

/** Validate physical drawing-buffer dimensions before GPU allocation. */
export function validateDimensions(width, height) {
    scalar(width, 'width', 1, LIMITS.maxDimension, true);
    scalar(height, 'height', 1, LIMITS.maxDimension, true);
    if (width * height > LIMITS.maxPixels) {
        throw rangeError('drawing buffer', `at most ${LIMITS.maxPixels} pixels`);
    }
    return { width, height };
}
