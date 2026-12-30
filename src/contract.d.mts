/** The renderer contract is independent of any game client. */
export const API_VERSION: 1;
export type Material = 'plain' | 'terrain' | 'stone' | 'wood' | 'foliage' | 'water' | 'metal';
export const MATERIALS: readonly Material[];
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type Vec3 = readonly [number, number, number] | Float32Array | Float64Array;

export interface Limits {
    maxMeshes: number;
    maxVertices: number;
    maxIndices: number;
    maxSceneBytes: number;
    maxTextures: number;
    maxTextureDimension: number;
    maxDimension: number;
    maxPixels: number;
    maxShadowResolution: number;
}
export const LIMITS: Readonly<Limits>;

export interface Texture {
    id: string;
    width: number;
    height: number;
    /** Linear RGBA bytes, row-major from the top. */
    data: Uint8Array;
}
export interface Mesh {
    /** Stable resource ID, unique in each complete scene snapshot. */
    id: string;
    /** Right-handed coordinates, +Y up, XYZ triples. */
    positions: Float32Array;
    /** XYZ triples, finite and non-zero (unit length recommended). */
    normals: Float32Array;
    /** Linear RGB values in [0, 1], one triple per vertex. */
    colors: Float32Array;
    /** Triangle list of vertex indices, 32-bit. */
    indices: Uint32Array;
    material: Material;
    opacity?: number;
    /** UV pairs in [0, 1], one pair per vertex; required with textureId. */
    uvs?: Float32Array;
    /** Texture ID from Scene.textures; required with uvs. */
    textureId?: string;
    /** Discard texels with alpha below 0.5 (cutout textures). */
    alphaTest?: boolean;
    /** Clockwise-front backface culling (classic software renderer winding). */
    cullBack?: boolean;
    /** Optional terrain/water splat-map UV pairs, one per vertex. */
    splatUvs?: Float32Array;
    splatTextureId?: string;
    /**
     * Default 0. Increase on any geometry, attribute or material change.
     * Do not modify submitted buffers behind the renderer's back.
     */
    revision?: number;
}
export interface Scene {
    apiVersion?: 1;
    /** Complete snapshot; omitted IDs are removed. */
    meshes: readonly Mesh[];
    /** Textures referenced by meshes in this snapshot. */
    textures?: readonly Texture[];
}

export interface Camera {
    position: Vec3;
    target: Vec3;
    up?: Vec3;
    /** Vertical field of view in radians. */
    fov?: number;
    near?: number;
    far?: number;
}

export interface Config {
    quality: Quality;
    shadows: boolean;
    fog: boolean;
    materials: boolean;
    water: boolean;
    /** HDR bloom on float render targets; ignored where float targets are unavailable. */
    bloom: boolean;
    /** Screen-space ambient occlusion in the HDR composite; ignored without float targets. */
    ssao: boolean;
    shadowResolution: number;
    shadowDistance: number;
    shadowCascades: 1 | 2 | 3;
    shadowKernel: 0 | 1 | 2;
    renderScale: number;
    maxDrawDistance: number;
    /** Requested host FPS limit; 0 means unrestricted. */
    fpsLimit: number;
    fogDensity: number;
    exposure: number;
    sunDirection: Vec3;
    ambientStrength: number;
    sunColor: Vec3;
    fogColor: Vec3;
    ambientSkyColor: Vec3;
    ambientGroundColor: Vec3;
}
export type Options = Partial<Config>;
export type QualityPreset = Omit<Config, 'fogDensity' | 'exposure' | 'sunDirection' | 'ambientStrength' | 'sunColor' | 'fogColor' | 'ambientSkyColor' | 'ambientGroundColor'>;
export const QUALITY_PRESETS: Readonly<Record<Quality, Readonly<QualityPreset>>>;

export function normalizeConfig(options?: Options, previous?: Readonly<Config>): Readonly<Config>;
export function validateMesh<T extends Mesh>(mesh: T, limits?: Readonly<Limits>, path?: string): T;
export function validateTexture<T extends Texture>(texture: T, limits?: Readonly<Limits>, path?: string): T;
export function validateScene<T extends Scene>(scene: T, limits?: Readonly<Limits>): T;
export function validateCamera(camera: Camera): Camera & Required<Pick<Camera, 'fov' | 'near' | 'far'>>;
export function validateDimensions(width: number, height: number): {width: number; height: number};

export interface Stats {
    [field: string]: unknown;
}
export interface Renderer {
    readonly stats: Stats;
    setScene(scene: Scene): void;
    /** Complete snapshot of dynamic meshes layered over the static scene. */
    setDynamic(meshes: readonly Mesh[]): void;
    render(camera: Camera, timeSeconds: number): void;
    resize(width: number, height: number): void;
    configure(options: Options): void;
    suspend(): void;
    resume(): void;
    destroy(): void;
}
