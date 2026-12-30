// Maps the RuneScape client's camera into the renderer's Y-up world.
// Client coordinates use 128 units per tile and negative Y for altitude.
export const CLIENT_TILE_UNITS = 128;
export const VIEWPORT_WIDTH = 512;
export const VIEWPORT_HEIGHT = 334;

export function clientCamera(client, pix3d, width = VIEWPORT_WIDTH, height = VIEWPORT_HEIGHT) {
  const yaw = (client.camYaw | 0) & 0x7ff;
  const pitch = (client.camPitch | 0) & 0x7ff;
  const sinY = pix3d.sinTable[yaw] / 65536;
  const cosY = pix3d.cosTable[yaw] / 65536;
  const sinP = pix3d.sinTable[pitch] / 65536;
  const cosP = pix3d.cosTable[pitch] / 65536;
  const s = CLIENT_TILE_UNITS;
  const position = [client.camX / s, -client.camY / s, -client.camZ / s];
  const forward = [-sinY * cosP, -sinP, -cosY * cosP];
  const up = [-sinY * sinP, cosP, -cosY * sinP];
  return {
    position,
    target: [position[0] + forward[0], position[1] + forward[1], position[2] + forward[2]],
    up,
    fov: 2 * Math.atan(height / 1024),
    near: 0.2,
    far: 60,
  };
}
