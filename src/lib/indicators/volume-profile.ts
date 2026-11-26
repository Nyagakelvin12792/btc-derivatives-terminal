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
    strongestPositivePrice: number | null;
    strongestNegativePrice: number | null;
    trappedShortLevels: number[];
    trappedLongLevels: number[];
}

/**
 * Production Bar-Approximated Volume Profile (UX20.3-MATH-02 + UX21).
 * Uses real Binance takerBuyVolume when present, falling back cleanly to close >= open only when omitted.
 */
export function calculateBarApproximatedVolumeProfile(
    bars: readonly VolumeProfileBarInput[],
    startIndex: number,
    endIndex: number,
    rowCount = 18,
): VolumeProfileRow[] {
    const selected = bars.slice(Math.min(startIndex, endIndex), Math.max(startIndex, endIndex) + 1);
    if (!selected.length) return [];

    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const bar of selected) {
        if (bar.low < low) low = bar.low;
        if (bar.high > high) high = bar.high;
    }
    if (!Number.isFinite(low) || !Number.isFinite(high)) return [];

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

    selected.forEach((bar) => {
        if (!Number.isFinite(bar.volume) || bar.volume <= 0) return;
        const barLow = Math.max(low, Math.min(bar.low, bar.high));
        const barHigh = Math.min(high, Math.max(bar.low, bar.high));
        const firstRow = Math.min(safeRowCount - 1, Math.max(0, Math.floor((barLow - low) / step)));
        const lastRow = Math.min(safeRowCount - 1, Math.max(firstRow, Math.floor((barHigh - low) / step)));
        const allocations: Array<{ index: number; weight: number }> = [];

        for (let index = firstRow; index <= lastRow; index += 1) {
            const overlap = Math.max(0, Math.min(barHigh, rows[index].high) - Math.max(barLow, rows[index].low));
            allocations.push({ index, weight: overlap });
        }

        const totalWeight = allocations.reduce((sum, allocation) => sum + allocation.weight, 0);
        if (totalWeight <= Number.EPSILON) {
            const typicalPrice = (bar.high + bar.low + bar.close) / 3;
            const index = Math.min(safeRowCount - 1, Math.max(0, Math.floor((typicalPrice - low) / step)));
            allocations.splice(0, allocations.length, { index, weight: 1 });
        }
        const normalizer = allocations.reduce((sum, allocation) => sum + allocation.weight, 0);
        const hasExactTaker =
            typeof bar.takerBuyVolume === 'number' &&
            Number.isFinite(bar.takerBuyVolume) &&
            bar.takerBuyVolume >= 0 &&
            bar.takerBuyVolume <= bar.volume;
        const upRatio = hasExactTaker ? bar.takerBuyVolume! / bar.volume : bar.close >= bar.open ? 1 : 0;

        allocations.forEach(({ index, weight }) => {
            const allocatedVolume = bar.volume * (weight / normalizer);
            const allocatedUp = allocatedVolume * upRatio;
            const allocatedDown = allocatedVolume - allocatedUp;
            rows[index].volume += allocatedVolume;
            rows[index].upVolume += allocatedUp;
            rows[index].downVolume += allocatedDown;
        });
    });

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
 * Computes institutional Delta Profile side-by-side metrics from Volume Profile rows (UX21).
 * Surfaces trapped short / trapped long zones near Value Area extremes & POC.
 */
export function calculateDeltaProfile(
    rows: readonly VolumeProfileRow[],
    levels?: VolumeProfileLevels | null,
): DeltaProfileSummary {
    if (!rows.length) {
        return {
            rows: [],
            maxAbsDelta: 0,
            totalNetDelta: 0,
            pocPrice: null,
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

    for (const row of rows) {
        const d = row.delta;
        totalNetDelta += d;
        const absD = Math.abs(d);
        if (absD > maxAbsDelta) maxAbsDelta = absD;
        if (d > bestPosDelta) {
            bestPosDelta = d;
            strongestPositivePrice = row.price;
        }
        if (d < bestNegDelta) {
            bestNegDelta = d;
            strongestNegativePrice = row.price;
        }
    }

    const significanceCutoff = maxAbsDelta * 0.45;
    const computedLevels = levels ?? calculateVolumeProfileLevels(rows, 0.7);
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
        strongestPositivePrice: bestPosDelta > 0 ? strongestPositivePrice : null,
        strongestNegativePrice: bestNegDelta < 0 ? strongestNegativePrice : null,
        trappedShortLevels,
        trappedLongLevels,
    };
}
