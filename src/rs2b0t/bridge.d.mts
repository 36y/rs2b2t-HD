export interface Rs2b0tHdAdapter {
    readonly enabled: boolean;
    readonly failed: boolean;
    readonly stats: Readonly<Record<string, unknown>>;
    readonly renderer: unknown;
    enable(): void;
    disable(): void;
    toggle(): void;
    setEnabled(on: boolean): void;
    afterWorldRender(world: unknown, areaGame: unknown, maxLevel: number, pix3d: unknown): void;
}

export function attachHdAdapter(client: unknown): Rs2b0tHdAdapter | null;
export function getHdAdapter(client: unknown): Rs2b0tHdAdapter | null;
