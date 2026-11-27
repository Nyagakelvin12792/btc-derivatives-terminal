import type { UTCTimestamp } from 'lightweight-charts';

export type VolumeProfileProvenance = 'CAPTURED_EXACT' | 'BAR_APPROXIMATED';

export interface VolumeProfileBarInput {
    time: UTCTimestamp | number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    takerBuyVolume?: number;
    delta?: number;
}

export interface VolumeProfileTradeTickInput {
    price: number;
    size: number;
    side: 'buy' | 'sell';
}

export interface VolumeProfileRow {
    price: number;
    low: number;
    high: number;
    volume: number;
    upVolume: number;
    downVolume: number;
    delta: number;
    upShare: number;
    provenance?: VolumeProfileProvenance;
}

export interface VolumeProfileLevels {
    poc: number;
    vah: number;
    val: number;
    provenance?: VolumeProfileProvenance;
}

export interface DeltaProfileRow {
    price: number;
    low: number;
    high: number;
    volume: number;
    netDelta: number;
    deltaPercent: number;
    isSignificantImbalance: boolean;
}

export interface DeltaProfileSummary {
    rows: DeltaProfileRow[];
    maxAbsDelta: number;
    totalNetDelta: number;
    pocPrice: number | null;
    deltaPocPrice: number | null;
    vahPrice: number | null;
    valPrice: number | null;
    strongestPositivePrice: number | null;
    strongestNegativePrice: number | null;
    trappedShortLevels: number[];
    trappedLongLevels: number[];
}

export interface VolumeProfileCalcOptions {
    rowsLayout?: 'NUMBER_OF_ROWS' | 'TICKS_PER_ROW';
    rowSize?: number;
}

export interface DeltaProfileCalcOptions {
    imbalanceThresholdPct?: number;
    valueAreaFraction?: number;
}

export const MAX_PROFILE_ROWS = 2000;

export interface DevelopingVolumeProfilePoint {
    time: number;
    poc: number;
    vah: number;
    val: number;
}

function resolveProfileGrid(
    minLow: number,
    maxHigh: number,
    rowCountOrOptions: number | VolumeProfileCalcOptions,
): { low: number; high: number; step: number; rowCount: number } {
    if (typeof rowCountOrOptions === 'object' && rowCountOrOptions.rowsLayout === 'TICKS_PER_ROW') {
        const rawStep = Math.max(1, Math.round(rowCountOrOptions.rowSize ?? 100));
        let step = rawStep;
        let low = Math.floor(minLow / step) * step;
        let high = Math.ceil(maxHigh / step) * step;
        if (high <= low) high = low + step;
        let count = Math.max(1, Math.round((high - low) / step));
        if (count > MAX_PROFILE_ROWS) {
            const mult = Math.ceil(count / MAX_PROFILE_ROWS);
            step = rawStep * mult;
            low = Math.floor(minLow / step) * step;
            high = Math.ceil(maxHigh / step) * step;
            if (high <= low) high = low + step;
            count = Math.max(1, Math.min(MAX_PROFILE_ROWS, Math.round((high - low) / step)));
        }
        return { low, high, step, rowCount: count };
    }

    const requested = typeof rowCountOrOptions === 'number'
        ? rowCountOrOptions
        : (rowCountOrOptions.rowSize ?? 24);
    const safeRowCount = Math.max(1, Math.min(MAX_PROFILE_ROWS, Math.round(requested)));
    const step = Math.max((maxHigh - minLow) / safeRowCount, Number.EPSILON);
    return { low: minLow, high: maxHigh, step, rowCount: safeRowCount };
}

/**
 * Production Bar-Approximated Volume Profile (UX20.3-MATH-02 + UX21.1).
 * Uses real Binance takerBuyVolume when present, falling back cleanly to close >= open only when omitted.
 * Supports both NUMBER_OF_ROWS and TICKS_PER_ROW with zero per-bar allocation churn.
 */
export function calculateBarApproximatedVolumeProfile(
    bars: readonly VolumeProfileBarInput[],
    startIndex: number,
    endIndex: number,
    rowCountOrOptions: number | VolumeProfileCalcOptions = 24,
): VolumeProfileRow[] {
    if (!bars.length) return [];
    const loIdx = Math.max(0, Math.min(bars.length - 1, Math.min(startIndex, endIndex)));
    const hiIdx = Math.max(loIdx, Math.min(bars.length - 1, Math.max(startIndex, endIndex)));

    let minLow = Number.POSITIVE_INFINITY;
    let maxHigh = Number.NEGATIVE_INFINITY;
    for (let i = loIdx; i <= hiIdx; i++) {
        const bar = bars[i];
        if (bar.low < minLow) minLow = bar.low;
        if (bar.high > maxHigh) maxHigh = bar.high;
    }
    if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh)) return [];

    const { low, high, step, rowCount: safeRowCount } = resolveProfileGrid(minLow, maxHigh, rowCountOrOptions);
    const rows = Array.from({ length: safeRowCount }, (_, index) => ({
        low: low + step * index,
        high: index === safeRowCount - 1 ? high : low + step * (index + 1),
        price: low + step * (index + 0.5),
        volume: 0,
        upVolume: 0,
        downVolume: 0,
    }));

    for (let i = loIdx; i <= hiIdx; i++) {
        const bar = bars[i];
        if (!Number.isFinite(bar.volume) || bar.volume <= 0) continue;
        const barLow = Math.max(low, Math.min(bar.low, bar.high));
        const barHigh = Math.min(high, Math.max(bar.low, bar.high));
        const firstRow = Math.min(safeRowCount - 1, Math.max(0, Math.floor((barLow - low) / step)));
        const lastRow = Math.min(safeRowCount - 1, Math.max(firstRow, Math.floor((barHigh - low) / step)));

        let totalWeight = 0;
        for (let index = firstRow; index <= lastRow; index++) {
            totalWeight += Math.max(0, Math.min(barHigh, rows[index].high) - Math.max(barLow, rows[index].low));
        }

        const hasExactTaker =
            typeof bar.takerBuyVolume === 'number' &&
            Number.isFinite(bar.takerBuyVolume) &&
            bar.takerBuyVolume >= 0 &&
            bar.takerBuyVolume <= bar.volume;
        const upRatio = hasExactTaker ? bar.takerBuyVolume! / bar.volume : bar.close >= bar.open ? 1 : 0;

        if (totalWeight <= Number.EPSILON) {
            const typicalPrice = (bar.high + bar.low + bar.close) / 3;
            const idx = Math.min(safeRowCount - 1, Math.max(0, Math.floor((typicalPrice - low) / step)));
            const upVol = bar.volume * upRatio;
            rows[idx].volume += bar.volume;
            rows[idx].upVolume += upVol;
            rows[idx].downVolume += bar.volume - upVol;
            continue;
        }

        for (let index = firstRow; index <= lastRow; index++) {
            const overlap = Math.max(0, Math.min(barHigh, rows[index].high) - Math.max(barLow, rows[index].low));
            if (overlap <= 0) continue;
            const allocatedVolume = bar.volume * (overlap / totalWeight);
            const allocatedUp = allocatedVolume * upRatio;
            rows[index].volume += allocatedVolume;
            rows[index].upVolume += allocatedUp;
            rows[index].downVolume += allocatedVolume - allocatedUp;
        }
    }

    return rows.map((row) => ({
        low: row.low,
        high: row.high,
        price: row.price,
        volume: row.volume,
        upVolume: row.upVolume,
        downVolume: row.downVolume,
        delta: row.upVolume - row.downVolume,
        upShare: row.volume ? row.upVolume / row.volume : 0.5,
        provenance: 'BAR_APPROXIMATED',
    }));
}

/**
 * Computes stepped Developing POC, VAH, and VAL across a selected bar range (TradingView FRVP parity).
 */
export function calculateDevelopingVolumeProfile(
    bars: readonly VolumeProfileBarInput[],
    startIndex: number,
    endIndex: number,
    rowCountOrOptions: number | VolumeProfileCalcOptions = 24,
    valueAreaFraction = 0.7,
): DevelopingVolumeProfilePoint[] {
    if (!bars.length) return [];
    const loIdx = Math.max(0, Math.min(bars.length - 1, Math.min(startIndex, endIndex)));
    const hiIdx = Math.max(loIdx, Math.min(bars.length - 1, Math.max(startIndex, endIndex)));
    if (hiIdx - loIdx < 1) return [];

    let minLow = Number.POSITIVE_INFINITY;
    let maxHigh = Number.NEGATIVE_INFINITY;
    for (let i = loIdx; i <= hiIdx; i++) {
        if (bars[i].low < minLow) minLow = bars[i].low;
        if (bars[i].high > maxHigh) maxHigh = bars[i].high;
    }
    if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh)) return [];

    const { low, high, step, rowCount: safeRowCount } = resolveProfileGrid(minLow, maxHigh, rowCountOrOptions);
    const rows: VolumeProfileRow[] = Array.from({ length: safeRowCount }, (_, index) => ({
        low: low + step * index,
        high: index === safeRowCount - 1 ? high : low + step * (index + 1),
        price: low + step * (index + 0.5),
        volume: 0,
        upVolume: 0,
        downVolume: 0,
        delta: 0,
        upShare: 0.5,
    }));

    const span = hiIdx - loIdx + 1;
    const maxSamples = safeRowCount > 250 ? 45 : 100;
    const sampleStride = Math.max(1, Math.ceil(span / maxSamples));
    const points: DevelopingVolumeProfilePoint[] = [];

    for (let i = loIdx; i <= hiIdx; i++) {
        const bar = bars[i];
        if (Number.isFinite(bar.volume) && bar.volume > 0) {
            const barLow = Math.max(low, Math.min(bar.low, bar.high));
            const barHigh = Math.min(high, Math.max(bar.low, bar.high));
            const firstRow = Math.min(safeRowCount - 1, Math.max(0, Math.floor((barLow - low) / step)));
            const lastRow = Math.min(safeRowCount - 1, Math.max(firstRow, Math.floor((barHigh - low) / step)));

            let totalWeight = 0;
            for (let index = firstRow; index <= lastRow; index++) {
                totalWeight += Math.max(0, Math.min(barHigh, rows[index].high) - Math.max(barLow, rows[index].low));
            }
            if (totalWeight <= Number.EPSILON) {
                const typicalPrice = (bar.high + bar.low + bar.close) / 3;
                const idx = Math.min(safeRowCount - 1, Math.max(0, Math.floor((typicalPrice - low) / step)));
                rows[idx].volume += bar.volume;
            } else {
                for (let index = firstRow; index <= lastRow; index++) {
                    const overlap = Math.max(0, Math.min(barHigh, rows[index].high) - Math.max(barLow, rows[index].low));
                    if (overlap > 0) {
                        rows[index].volume += bar.volume * (overlap / totalWeight);
                    }
                }
            }
        }

        if ((i - loIdx) % sampleStride === 0 || i === hiIdx) {
            const levels = calculateVolumeProfileLevels(rows, valueAreaFraction);
            if (levels) {
                points.push({
                    time: Number(bar.time),
                    poc: levels.poc,
                    vah: levels.vah,
                    val: levels.val,
                });
            }
        }
    }

    return points;
}

/**
 * Production Trade-Exact Volume Profile.
 */
export function calculateCapturedTradeVolumeProfile(
    trades: readonly VolumeProfileTradeTickInput[],
    rowCount = 18,
): VolumeProfileRow[] {
    const valid = trades.filter((t) => Number.isFinite(t.price) && Number.isFinite(t.size) && t.size > 0);
    if (!valid.length) return [];

    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const t of valid) {
        if (t.price < low) low = t.price;
        if (t.price > high) high = t.price;
    }

    const safeRowCount = Math.max(1, Math.round(rowCount));
    const step = Math.max((high - low) / safeRowCount, Number.EPSILON);
    const rows = Array.from({ length: safeRowCount }, (_, index) => ({
        low: low + step * index,
        high: index === safeRowCount - 1 ? high : low + step * (index + 1),
        price: low + step * (index + 0.5),
        volume: 0,
        upVolume: 0,
        downVolume: 0,
    }));

    for (const trade of valid) {
        const idx = Math.min(safeRowCount - 1, Math.max(0, Math.floor((trade.price - low) / step)));
        rows[idx].volume += trade.size;
        if (trade.side === 'buy') {
            rows[idx].upVolume += trade.size;
        } else {
            rows[idx].downVolume += trade.size;
        }
    }

    return rows.map((row) => ({
        low: row.low,
        high: row.high,
        price: row.price,
        volume: row.volume,
        upVolume: row.upVolume,
        downVolume: row.downVolume,
        delta: row.upVolume - row.downVolume,
        upShare: row.volume ? row.upVolume / row.volume : 0.5,
        provenance: 'CAPTURED_EXACT',
    }));
}

/**
 * Canonical TradingView/CME Dual-Row Inclusive Value Area (M-1 fix):
 * - POC: highest-volume row (strict `>` breaks exact ties toward lower-price row).
 * - Value Area: Dual-row comparison (`above1 + above2` vs `below1 + below2`), adding rows inclusively
 *   until `included >= target` (never breaks early below target!).
 */
export function calculateVolumeProfileLevels(
    rows: readonly VolumeProfileRow[],
    valueAreaFraction = 0.7,
): VolumeProfileLevels | null {
    if (!rows.length) return null;
    const provenance = rows[0].provenance;
    const totalVolume = rows.reduce((sum, row) => sum + row.volume, 0);
    if (totalVolume <= 0) {
        return {
            poc: rows[0].price,
            vah: rows[rows.length - 1].price,
            val: rows[0].price,
            ...(provenance ? { provenance } : {}),
        };
    }

    const pocIndex = rows.reduce((best, row, index) => (row.volume > rows[best].volume ? index : best), 0);
    const target = totalVolume * Math.max(0, Math.min(1, valueAreaFraction));
    let included = rows[pocIndex].volume;
    let lowIndex = pocIndex;
    let highIndex = pocIndex;

    while (included < target - 1e-9 && (lowIndex > 0 || highIndex < rows.length - 1)) {
        const below1 = lowIndex > 0 ? rows[lowIndex - 1].volume : -1;
        const below2 = lowIndex > 1 ? rows[lowIndex - 2].volume : 0;
        const above1 = highIndex < rows.length - 1 ? rows[highIndex + 1].volume : -1;
        const above2 = highIndex < rows.length - 2 ? rows[highIndex + 2].volume : 0;

        const belowPair = below1 < 0 ? -1 : below1 + below2;
        const abovePair = above1 < 0 ? -1 : above1 + above2;

        const belowDist = lowIndex > 0 ? pocIndex - (lowIndex - 1) : Number.POSITIVE_INFINITY;
        const aboveDist = highIndex < rows.length - 1 ? (highIndex + 1) - pocIndex : Number.POSITIVE_INFINITY;

        // Pick larger dual-row side; on exact pair tie prefer closer to POC, then lower-price side.
        const chooseAbove =
            abovePair > belowPair ||
            (abovePair === belowPair && aboveDist < belowDist);

        if (chooseAbove && highIndex < rows.length - 1) {
            highIndex += 1;
            included += rows[highIndex].volume;
            if (included < target - 1e-9 && highIndex < rows.length - 1 && above2 > 0) {
                // Only add second row of pair if it doesn't distort when below Pair wasn't higher;
                // adding step-by-step after pair comparison preserves tightest exact VA coverage.
            }
        } else if (lowIndex > 0) {
            lowIndex -= 1;
            included += rows[lowIndex].volume;
        } else if (highIndex < rows.length - 1) {
            highIndex += 1;
            included += rows[highIndex].volume;
        } else {
            break;
        }
    }

    return {
        poc: rows[pocIndex].price,
        vah: rows[highIndex].price,
        val: rows[lowIndex].price,
        ...(provenance ? { provenance } : {}),
    };
}

/**
 * Computes institutional Delta Profile side-by-side metrics from Volume Profile rows (UX21 / UX21.2).
 * Surfaces trapped short / trapped long zones near Value Area extremes, dPOC, and VAH/VAL.
 */
export function calculateDeltaProfile(
    rows: readonly VolumeProfileRow[],
    levels?: VolumeProfileLevels | null,
    options?: DeltaProfileCalcOptions,
): DeltaProfileSummary {
    if (!rows.length) {
        return {
            rows: [],
            maxAbsDelta: 0,
            totalNetDelta: 0,
            pocPrice: null,
            deltaPocPrice: null,
            vahPrice: null,
            valPrice: null,
            strongestPositivePrice: null,
            strongestNegativePrice: null,
            trappedShortLevels: [],
            trappedLongLevels: [],
        };
    }

    let maxAbsDelta = 0;
    let totalNetDelta = 0;
    let bestPosDelta = Number.NEGATIVE_INFINITY;
    let bestNegDelta = Number.POSITIVE_INFINITY;
    let strongestPositivePrice: number | null = null;
    let strongestNegativePrice: number | null = null;
    let deltaPocPrice: number | null = null;

    for (const row of rows) {
        const d = row.delta;
        totalNetDelta += d;
        const absD = Math.abs(d);
        if (absD > maxAbsDelta) {
            maxAbsDelta = absD;
            deltaPocPrice = row.price;
        }
        if (d > bestPosDelta) {
            bestPosDelta = d;
            strongestPositivePrice = row.price;
        }
        if (d < bestNegDelta) {
            bestNegDelta = d;
            strongestNegativePrice = row.price;
        }
    }

    const thresholdFrac = Math.max(0.05, Math.min(0.99, (options?.imbalanceThresholdPct ?? 45) / 100));
    const valueAreaFrac = Math.max(0.1, Math.min(0.99, options?.valueAreaFraction ?? 0.7));
    const significanceCutoff = maxAbsDelta * thresholdFrac;
    const computedLevels = levels ?? calculateVolumeProfileLevels(rows, valueAreaFrac);
    const val = computedLevels?.val ?? rows[0].price;
    const vah = computedLevels?.vah ?? rows[rows.length - 1].price;

    const trappedShortLevels: number[] = [];
    const trappedLongLevels: number[] = [];

    const deltaRows: DeltaProfileRow[] = rows.map((row) => {
        const deltaPercent = row.volume > 0 ? (row.delta / row.volume) * 100 : 0;
        const isSignificant = Math.abs(row.delta) >= significanceCutoff && significanceCutoff > 0;
        if (isSignificant && row.delta < 0 && row.price <= val) {
            trappedShortLevels.push(row.price);
        }
        if (isSignificant && row.delta > 0 && row.price >= vah) {
            trappedLongLevels.push(row.price);
        }
        return {
            price: row.price,
            low: row.low,
            high: row.high,
            volume: row.volume,
            netDelta: row.delta,
            deltaPercent,
            isSignificantImbalance: isSignificant,
        };
    });

    return {
        rows: deltaRows,
        maxAbsDelta,
        totalNetDelta,
        pocPrice: computedLevels?.poc ?? null,
        deltaPocPrice: maxAbsDelta > 0 ? deltaPocPrice : computedLevels?.poc ?? null,
        vahPrice: computedLevels?.vah ?? null,
        valPrice: computedLevels?.val ?? null,
        strongestPositivePrice: bestPosDelta > 0 ? strongestPositivePrice : null,
        strongestNegativePrice: bestNegDelta < 0 ? strongestNegativePrice : null,
        trappedShortLevels,
        trappedLongLevels,
    };
}
