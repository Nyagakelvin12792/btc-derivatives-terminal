export interface HoverCellPayload {
    strike: number;
    dte?: number;
    expiry?: string;
    gex?: number;
    vanna?: number;
    charm?: number;
    iv?: number;
    source: '3D_SURFACE' | 'STRIKE_MATRIX' | 'CHART_WALL';
}

type HoverListener = (payload: HoverCellPayload | null) => void;

const listeners = new Set<HoverListener>();
let currentHover: HoverCellPayload | null = null;

/**
 * Zero-re-render pub/sub bus for 60 FPS crosshair & 3D terrain hover synchronization (P-2 fix).
 * Components needing imperative HUD updates subscribe directly instead of triggering global Zustand re-renders.
 */
export function publishHoverCell(payload: HoverCellPayload | null): void {
    currentHover = payload;
    for (const listener of listeners) {
        listener(payload);
    }
}

export function getHoverCell(): HoverCellPayload | null {
    return currentHover;
}

export function subscribeHoverCell(listener: HoverListener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export interface OhlcHudPayload {
    open: number;
    high: number;
    low: number;
    close: number;
    delta: number;
    changePct: number;
    isHovered: boolean;
    timeSec?: number;
    ivSummary?: string | null;
}

type OhlcListener = (payload: OhlcHudPayload | null) => void;
const ohlcListeners = new Set<OhlcListener>();
let currentOhlcHud: OhlcHudPayload | null = null;

/**
 * Publishes latest or hovered candle OHLC values without re-rendering CalmMarketTerminal.
 */
export function publishOhlcHud(payload: OhlcHudPayload | null): void {
    currentOhlcHud = payload;
    for (const listener of ohlcListeners) {
        listener(payload);
    }
}

export function getOhlcHud(): OhlcHudPayload | null {
    return currentOhlcHud;
}

export function subscribeOhlcHud(listener: OhlcListener): () => void {
    ohlcListeners.add(listener);
    return () => {
        ohlcListeners.delete(listener);
    };
}
