export * from './contract.mjs';
import type { Scene, Camera, Options, Config, Renderer } from './contract.mjs';
export interface RendererStats {
  frames: number; drawCalls: number; shadowDrawCalls: number; triangles: number;
  gpuBytes: number; uploadedBytes: number; meshCount: number; meshUploads: number;
  visibleMeshes: number; shadowMapSize: number; width: number; height: number; cpuMs: number;
  [key: string]: number;
}
/** Dedicated canvas. No game input, animation loops, or simulation. */
export class HdRenderer implements Renderer {
  constructor(canvas: HTMLCanvasElement, options?: Options);
  readonly status: 'ready' | 'suspended' | 'lost' | 'error' | 'destroyed';
  readonly stats: Readonly<RendererStats>;
  readonly config: Readonly<Config>;
  readonly lastError: Error | null;
  setScene(scene: Scene): Readonly<RendererStats>;
  setDynamic(meshes: readonly import('./contract.mjs').Mesh[]): Readonly<RendererStats>;
  configure(options?: Options): Readonly<Config>;
  render(camera: Camera, timeSeconds?: number): Readonly<RendererStats>;
  resize(width: number, height: number): void;
  suspend(): void;
  resume(): void;
  destroy(): void;
}
