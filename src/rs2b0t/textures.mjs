// Builds a single linear-light RGBA atlas from the client's decoded Pix8 textures.
export const ATLAS_ID = 'atlas';
export const ATLAS_SIZE = 512;
export const CELL_SIZE = 64;
export const ATLAS_COLS = ATLAS_SIZE / CELL_SIZE;

const linear = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  linear[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
const toLinearByte = new Uint8Array(256);
for (let i = 0; i < 256; i++) toLinearByte[i] = Math.round(linear[i] * 255);

export function buildTextureAtlas(pix3d) {
  const data = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4);
  const present = new Uint8Array(50);
  const textures = pix3d?.textures ?? [];
  const palettes = pix3d?.texPal ?? [];
  for (let id = 0; id < 50; id++) {
    const texture = textures[id];
    if (!texture) continue;
    const palette = palettes[id] ?? texture.bpal;
    const sw = texture.wi | 0, sh = texture.hi | 0;
    if (!palette || sw <= 0 || sh <= 0 || !texture.data || texture.data.length < sw * sh) continue;
    present[id] = 1;
    const col = id % ATLAS_COLS, row = (id / ATLAS_COLS) | 0;
    for (let y = 0; y < CELL_SIZE; y++) {
      const sy = Math.min(sh - 1, ((y * sh) / CELL_SIZE) | 0);
      for (let x = 0; x < CELL_SIZE; x++) {
        const sx = Math.min(sw - 1, ((x * sw) / CELL_SIZE) | 0);
        const index = texture.data[sy * sw + sx] & 0xff;
        const rgb = (palette[index] ?? 0) & 0xf8f8ff;
        const dst = ((row * CELL_SIZE + y) * ATLAS_SIZE + (col * CELL_SIZE + x)) * 4;
        if ((rgb & 0xffffff) === 0) continue;
        data[dst] = toLinearByte[(rgb >> 16) & 0xff];
        data[dst + 1] = toLinearByte[(rgb >> 8) & 0xff];
        data[dst + 2] = toLinearByte[rgb & 0xff];
        data[dst + 3] = 255;
      }
    }
  }
  return { texture: { id: ATLAS_ID, width: ATLAS_SIZE, height: ATLAS_SIZE, data }, present, count: 50 };
}

export function atlasUv(u, v, id) {
  const cu = Math.min(0.992, Math.max(0.008, u));
  const cv = Math.min(0.992, Math.max(0.008, v));
  return [
    ((id % ATLAS_COLS) + cu) / ATLAS_COLS,
    (((id / ATLAS_COLS) | 0) + cv) / ATLAS_COLS,
  ];
}
