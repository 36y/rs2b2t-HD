import { RLHD_ASSET_LIBRARY } from './material-assets.mjs';

export const MATERIAL_LIBRARY = RLHD_ASSET_LIBRARY;

let cachedPromise = null;

export function materialLibrarySummary() {
  const lib = MATERIAL_LIBRARY;
  return {
    version: lib.version,
    source: lib.source,
    size: lib.textureSize,
    layers: lib.layers.map((l) => ({ name: l.name, category: l.category, description: l.description })),
    themes: lib.themes,
    water: lib.water,
    environments: lib.environments,
  };
}

function base64ToBytes(b64) {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

async function decodeEmbeddedTexture(encoded, size, decodeImage) {
  const bytes = base64ToBytes(encoded.base64);
  if (decodeImage) return decodeImage(bytes, encoded.mime, size);
  const blob = new Blob([bytes], { type: encoded.mime });
  let bitmap;
  if (typeof createImageBitmap === 'function') {
    bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  } else if (typeof Image !== 'undefined') {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      bitmap = img;
    } finally {
      URL.revokeObjectURL(url);
    }
  } else {
    throw new Error('No browser image decoder available for the HD material library');
  }
  const canvas = typeof OffscreenCanvas === 'function'
    ? new OffscreenCanvas(size, size)
    : Object.assign(document.createElement('canvas'), { width: size, height: size });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, size, size);
  bitmap.close?.();
  const data = ctx.getImageData(0, 0, size, size).data;
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/**
 * Decodes the imported 117HD material pack into texture-array payloads.
 * The promise is cached; a failed load can be retried by calling again.
 */
export function loadMaterialLibrary(options = {}) {
  if (cachedPromise) return cachedPromise;
  const lib = MATERIAL_LIBRARY;
  const size = lib.textureSize;
  const layers = lib.layers.length;
  cachedPromise = (async () => {
    const pixels = new Map();
    const names = new Set();
    for (const layer of lib.layers) {
      names.add(layer.albedo);
      names.add(layer.normal);
    }
    await Promise.all([...names].map(async (name) => {
      const encoded = lib.textures[name];
      if (!encoded) throw new Error(`Missing imported texture payload: ${name}`);
      pixels.set(name, await decodeEmbeddedTexture(encoded, size, options.decodeImage));
    }));
    const count = size * size;
    const albedo = new Uint8Array(layers * count * 4);
    const normal = new Uint8Array(layers * count * 4);
    const avgLuma = new Float32Array(32);
    for (let i = 0; i < layers; i++) {
      const layer = lib.layers[i];
      const a = pixels.get(layer.albedo);
      const n = pixels.get(layer.normal);
      const ao = i * count * 4;
      const no = i * count * 4;
      albedo.set(a, ao);
      for (let p = 0; p < count; p++) {
        const s = p * 4, d = no + s;
        normal[d] = n[s];
        normal[d + 1] = n[s + 1];
        normal[d + 2] = n[s + 2];
        normal[d + 3] = Math.round(Math.max(0, Math.min(1, layer.roughness)) * 255);
      }
      avgLuma[i] = layer.avgLuma;
    }
    const indices = {};
    for (const layer of lib.layers) indices[layer.name] = layer.index;
    return Object.freeze({
      source: lib.source,
      size,
      layers,
      albedo,
      normal,
      avgLuma,
      indices,
      layerMeta: lib.layers,
      themes: lib.themes,
      water: lib.water,
      materials: lib.materials,
      environments: lib.environments,
    });
  })().catch((error) => {
    cachedPromise = null;
    throw error;
  });
  return cachedPromise;
}

export function resetMaterialLibraryCache() {
  cachedPromise = null;
}
