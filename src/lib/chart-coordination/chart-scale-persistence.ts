import type { IChartApi, LogicalRange } from 'lightweight-charts';

export const CHART_SCALE_STORAGE_KEY = 'btc-terminal-chart-scale-v1';

export interface ScaleBarLike {
    time: unknown;
}

export interface PersistedChartScale {
    barSpacing: number;
    visibleFromSec: number;
    visibleToSec: number;
    barSpan: number;
    rightOffsetBars: number;
    isAtRealtimeEdge: boolean;
    autoScale: boolean;
    priceFrom: number | null;
    priceTo: number | null;
    savedAt: number;
}

function estimateBarStepSec(bars: readonly ScaleBarLike[]): number {
    if (bars.length < 2) return 3600;
    const sampleCount = Math.min(bars.length - 1, 20);
    const diffs: number[] = [];
    for (let i = bars.length - sampleCount; i < bars.length; i++) {
        const diff = Number(bars[i].time) - Number(bars[i - 1].time);
        if (Number.isFinite(diff) && diff > 0) diffs.push(diff);
    }
    if (!diffs.length) return 3600;
    diffs.sort((a, b) => a - b);
    return diffs[Math.floor(diffs.length / 2)];
}

export function logicalIndexToTimeSec(
    logicalIndex: number,
    bars: readonly ScaleBarLike[],
    stepSec = estimateBarStepSec(bars),
): number {
    if (!bars.length) return 0;
    if (logicalIndex <= 0) {
        return Number(bars[0].time) + logicalIndex * stepSec;
    }
    if (logicalIndex >= bars.length - 1) {
        return Number(bars[bars.length - 1].time) + (logicalIndex - (bars.length - 1)) * stepSec;
    }
    const lo = Math.floor(logicalIndex);
    const hi = Math.min(bars.length - 1, lo + 1);
    const frac = logicalIndex - lo;
    const tLo = Number(bars[lo].time);
    const tHi = Number(bars[hi].time);
    return tLo + frac * (tHi - tLo);
}

export function timeSecToLogicalIndex(
    timeSec: number,
    bars: readonly ScaleBarLike[],
    stepSec = estimateBarStepSec(bars),
): number {
    if (!bars.length) return 0;
    const first = Number(bars[0].time);
    const last = Number(bars[bars.length - 1].time);
    if (timeSec <= first) {
        return (timeSec - first) / Math.max(1, stepSec);
    }
    if (timeSec >= last) {
        return bars.length - 1 + (timeSec - last) / Math.max(1, stepSec);
    }
    let lo = 0;
    let hi = bars.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const t = Number(bars[mid].time);
        if (t === timeSec) return mid;
        if (t < timeSec) lo = mid + 1;
        else hi = mid - 1;
    }
    const right = Math.min(bars.length - 1, lo);
    const left = Math.max(0, right - 1);
    const tL = Number(bars[left].time);
    const tR = Number(bars[right].time);
    if (tR <= tL) return left;
    return left + (timeSec - tL) / (tR - tL);
}

export function captureChartScaleSnapshot(
    chart: IChartApi | null | undefined,
    bars: readonly ScaleBarLike[],
    hostHeight?: number,
    coordinateToPrice?: (y: number) => number | null,
): PersistedChartScale | null {
    if (!chart || bars.length < 2) return null;
    const ts = chart.timeScale();
    const logical = ts.getVisibleLogicalRange();
    if (!logical || !Number.isFinite(logical.from) || !Number.isFinite(logical.to)) return null;

    const barSpan = Math.max(4, logical.to - logical.from);
    const barSpacing = Number(ts.options().barSpacing) || 6;
    const rightOffsetBars = logical.to - (bars.length - 1);
    const isAtRealtimeEdge = logical.to >= bars.length - 2.5;
    const stepSec = estimateBarStepSec(bars);
    const visibleFromSec = logicalIndexToTimeSec(logical.from, bars, stepSec);
    const visibleToSec = logicalIndexToTimeSec(logical.to, bars, stepSec);

    const ps = chart.priceScale('right');
    const autoScale = Boolean(ps.options().autoScale);
    let priceFrom: number | null = null;
    let priceTo: number | null = null;

    if (!autoScale) {
        const vr = ps.getVisibleRange();
        if (vr && Number.isFinite(vr.from) && Number.isFinite(vr.to) && vr.to > vr.from) {
            priceFrom = vr.from;
            priceTo = vr.to;
        } else if (coordinateToPrice && hostHeight && hostHeight > 20) {
            const pBottom = coordinateToPrice(hostHeight);
            const pTop = coordinateToPrice(0);
            if (pBottom !== null && pTop !== null && Number.isFinite(pBottom) && Number.isFinite(pTop) && pTop > pBottom) {
                priceFrom = pBottom;
                priceTo = pTop;
            }
        }
    }

    return {
        barSpacing,
        visibleFromSec,
        visibleToSec,
        barSpan,
        rightOffsetBars,
        isAtRealtimeEdge,
        autoScale,
        priceFrom,
        priceTo,
        savedAt: Date.now(),
    };
}

export function computeRestoredLogicalRange(
    snapshot: PersistedChartScale,
    bars: readonly ScaleBarLike[],
): LogicalRange {
    const span = Math.max(8, Math.min(Math.max(bars.length + 40, 800), snapshot.barSpan || 180));
    if (!bars.length) {
        return { from: 0, to: span } as LogicalRange;
    }

    if (snapshot.isAtRealtimeEdge) {
        const rightOffset = Number.isFinite(snapshot.rightOffsetBars)
            ? Math.max(-5, Math.min(80, snapshot.rightOffsetBars))
            : 5;
        const to = bars.length - 1 + rightOffset;
        const from = to - span;
        return { from, to } as LogicalRange;
    }

    const stepSec = estimateBarStepSec(bars);
    const fromIdx = timeSecToLogicalIndex(snapshot.visibleFromSec, bars, stepSec);
    const toIdx = timeSecToLogicalIndex(snapshot.visibleToSec, bars, stepSec);

    // Guard against completely disconnected historical timestamps (e.g. shifted demo seed)
    if (toIdx < -bars.length * 0.5 || fromIdx > bars.length * 1.5 || !Number.isFinite(fromIdx) || !Number.isFinite(toIdx)) {
        const to = bars.length - 1 + 5;
        return { from: to - span, to } as LogicalRange;
    }

    if (toIdx - fromIdx < 4) {
        return { from: toIdx - span, to: toIdx } as LogicalRange;
    }

    return { from: fromIdx, to: toIdx } as LogicalRange;
}

function readAllPersistedScales(): Record<string, PersistedChartScale> {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    try {
        const raw = window.localStorage.getItem(CHART_SCALE_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, PersistedChartScale>) : {};
    } catch {
        return {};
    }
}

export function loadPersistedChartScale(contextKey: string): PersistedChartScale | null {
    const map = readAllPersistedScales();
    const candidate = map[contextKey];
    if (!candidate || !Number.isFinite(candidate.barSpan) || !Number.isFinite(candidate.barSpacing)) {
        return null;
    }
    return candidate;
}

export function savePersistedChartScale(contextKey: string, snapshot: PersistedChartScale): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
        const map = readAllPersistedScales();
        map[contextKey] = snapshot;
        window.localStorage.setItem(CHART_SCALE_STORAGE_KEY, JSON.stringify(map));
    } catch {
        // ignore quota or storage errors
    }
}

export function clearPersistedChartScale(contextKey?: string): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
        if (!contextKey) {
            window.localStorage.removeItem(CHART_SCALE_STORAGE_KEY);
            return;
        }
        const map = readAllPersistedScales();
        delete map[contextKey];
        window.localStorage.setItem(CHART_SCALE_STORAGE_KEY, JSON.stringify(map));
    } catch {
        // ignore
    }
}
