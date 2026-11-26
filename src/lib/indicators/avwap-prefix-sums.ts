import type { LineData, UTCTimestamp } from 'lightweight-charts';
import type { DemoAvwapBands, DemoMarketBar } from '../ui/market-fixtures';
import { getBarPriceBySource, type AvwapPriceSource, type AvwapSettings } from './avwap-settings';

export interface AvwapPrefixSums {
    originPrice: number;
    cumV: Float64Array;
    /** Shifted prefix sums: sum((price - originPrice) * volume) to avoid IEEE-754 cancellation (M-2). */
    cumDV: Float64Array;
    /** Shifted squared prefix sums: sum((price - originPrice)^2 * volume) for exact float64 variance. */
    cumD2V: Float64Array;
    /** Legacy compatibility aliases populated on demand */
    cumPV: Float64Array;
    cumP2V: Float64Array;
    times: UTCTimestamp[];
    length: number;
    priceSource: AvwapPriceSource;
}

export interface MultiBandAvwapResult {
    center: LineData<UTCTimestamp>[];
    band1Upper: LineData<UTCTimestamp>[];
    band1Lower: LineData<UTCTimestamp>[];
    band2Upper: LineData<UTCTimestamp>[];
    band2Lower: LineData<UTCTimestamp>[];
    band3Upper: LineData<UTCTimestamp>[];
    band3Lower: LineData<UTCTimestamp>[];
}

/**
 * Precomputes shifted-origin analytical prefix sums in O(N).
 * Shifting all prices by `originPrice = price(bars[0])` avoids IEEE-754 catastrophic cancellation
 * on high-nominal assets like BTC ($100,000+) while keeping O(1) variance lookup per bar:
 *   Var(P) = Var(P - originPrice) = E[(P - originPrice)^2] - (E[P - originPrice])^2.
 */
export function buildAvwapPrefixSums(
    bars: readonly DemoMarketBar[],
    priceSource: AvwapPriceSource = 'HLC3'
): AvwapPrefixSums {
    const len = bars.length;
    const cumV = new Float64Array(len);
    const cumDV = new Float64Array(len);
    const cumD2V = new Float64Array(len);
    const cumPV = new Float64Array(len);
    const cumP2V = new Float64Array(len);
    const times: UTCTimestamp[] = new Array(len);

    const originPrice = len > 0 ? getBarPriceBySource(bars[0], priceSource) : 0;

    let runningV = 0;
    let runningDV = 0;
    let runningD2V = 0;
    let runningPV = 0;
    let runningP2V = 0;

    for (let i = 0; i < len; i++) {
        const bar = bars[i];
        const price = getBarPriceBySource(bar, priceSource);
        const v = Number.isFinite(bar.volume) && bar.volume > 0 ? bar.volume : 0;
        const d = price - originPrice;

        runningV += v;
        runningDV += d * v;
        runningD2V += d * d * v;
        runningPV += price * v;
        runningP2V += price * price * v;

        cumV[i] = runningV;
        cumDV[i] = runningDV;
        cumD2V[i] = runningD2V;
        cumPV[i] = runningPV;
        cumP2V[i] = runningP2V;
        times[i] = bar.time;
    }

    return {
        originPrice,
        cumV,
        cumDV,
        cumD2V,
        cumPV,
        cumP2V,
        times,
        length: len,
        priceSource,
    };
}

/**
 * Computes center AVWAP and 1-band standard deviation or percentage envelope in O(N - anchorIndex)
 * using shifted-origin prefix sums with full IEEE-754 float64 precision.
 */
export function computeAvwapFromPrefixSums(
    prefixSums: AvwapPrefixSums,
    anchorIndex: number,
    bars?: readonly DemoMarketBar[],
    bandMultiplier = 1.0,
    bandMode: 'STD_DEV' | 'PERCENTAGE' = 'STD_DEV'
): DemoAvwapBands {
    const len = prefixSums.length;
    if (len === 0) {
        return { center: [], upper: [], lower: [] };
    }

    const safeAnchor = Math.max(0, Math.min(len - 1, anchorIndex));
    const count = len - safeAnchor;

    const center: LineData<UTCTimestamp>[] = new Array(count);
    const upper: LineData<UTCTimestamp>[] = new Array(count);
    const lower: LineData<UTCTimestamp>[] = new Array(count);

    const baseV = safeAnchor > 0 ? prefixSums.cumV[safeAnchor - 1] : 0;
    const baseDV = safeAnchor > 0 ? prefixSums.cumDV[safeAnchor - 1] : 0;
    const baseD2V = safeAnchor > 0 ? prefixSums.cumD2V[safeAnchor - 1] : 0;

    let outIdx = 0;
    for (let i = safeAnchor; i < len; i++) {
        const t = prefixSums.times[i];
        const v = prefixSums.cumV[i] - baseV;
        const dv = prefixSums.cumDV[i] - baseDV;
        const d2v = prefixSums.cumD2V[i] - baseD2V;

        if (v <= 0) {
            const fallbackPrice = bars ? getBarPriceBySource(bars[i], prefixSums.priceSource) : 0;
            center[outIdx] = { time: t, value: fallbackPrice };
            upper[outIdx] = { time: t, value: fallbackPrice };
            lower[outIdx] = { time: t, value: fallbackPrice };
        } else {
            const meanDelta = dv / v;
            const mean = prefixSums.originPrice + meanDelta;
            let deviation: number;
            if (bandMode === 'PERCENTAGE') {
                deviation = mean * (bandMultiplier / 100);
            } else {
                const variance = Math.max(0, d2v / v - meanDelta * meanDelta);
                deviation = Math.sqrt(variance) * bandMultiplier;
            }

            center[outIdx] = { time: t, value: mean };
            upper[outIdx] = { time: t, value: mean + deviation };
            lower[outIdx] = { time: t, value: mean - deviation };
        }
        outIdx++;
    }

    return { center, upper, lower };
}

/**
 * Computes Center AVWAP and all 3 configurable TradingView-style bands (1σ/2σ/3σ or %).
 */
export function computeMultiBandAvwapFromPrefixSums(
    prefixSums: AvwapPrefixSums,
    anchorIndex: number,
    settings: Pick<AvwapSettings, 'bandsEnabled' | 'bandMode' | 'band1' | 'band2' | 'band3'>,
    bars?: readonly DemoMarketBar[]
): MultiBandAvwapResult {
    const len = prefixSums.length;
    if (len === 0) {
        return {
            center: [],
            band1Upper: [],
            band1Lower: [],
            band2Upper: [],
            band2Lower: [],
            band3Upper: [],
            band3Lower: [],
        };
    }

    const unit = computeAvwapFromPrefixSums(prefixSums, anchorIndex, bars, 1.0, settings.bandMode);
    const b1Mul = settings.band1.multiplier;
    const b2Mul = settings.band2.multiplier;
    const b3Mul = settings.band3.multiplier;

    const band1Upper: LineData<UTCTimestamp>[] = [];
    const band1Lower: LineData<UTCTimestamp>[] = [];
    const band2Upper: LineData<UTCTimestamp>[] = [];
    const band2Lower: LineData<UTCTimestamp>[] = [];
    const band3Upper: LineData<UTCTimestamp>[] = [];
    const band3Lower: LineData<UTCTimestamp>[] = [];

    for (let i = 0; i < unit.center.length; i++) {
        const c = unit.center[i].value;
        const unitDev = Math.max(0, unit.upper[i].value - c);
        const t = unit.center[i].time;

        if (settings.bandsEnabled && settings.band1.enabled) {
            band1Upper.push({ time: t, value: c + unitDev * b1Mul });
            band1Lower.push({ time: t, value: c - unitDev * b1Mul });
        }
        if (settings.bandsEnabled && settings.band2.enabled) {
            band2Upper.push({ time: t, value: c + unitDev * b2Mul });
            band2Lower.push({ time: t, value: c - unitDev * b2Mul });
        }
        if (settings.bandsEnabled && settings.band3.enabled) {
            band3Upper.push({ time: t, value: c + unitDev * b3Mul });
            band3Lower.push({ time: t, value: c - unitDev * b3Mul });
        }
    }

    return {
        center: unit.center,
        band1Upper,
        band1Lower,
        band2Upper,
        band2Lower,
        band3Upper,
        band3Lower,
    };
}
