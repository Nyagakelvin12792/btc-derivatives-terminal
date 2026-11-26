import type { BinanceInterval } from '../binance/types';

export interface HistoricalOhlcvBar {
    time: number; // unix seconds
    timestampMs: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

const historyCache = new Map<string, { fetchedAtMs: number; bars: HistoricalOhlcvBar[] }>();
const CACHE_TTL_MS = 120_000;

/**
 * Loads multi-page historical BTCUSDT OHLCV bars from `/api/binance/history`
 * (up to `targetBars`, capped at 5,000 bars) with deterministic chronological ordering.
 */
export async function loadMultiPageBinanceHistory(
    interval: BinanceInterval = '1h',
    targetBars = 1500,
): Promise<HistoricalOhlcvBar[]> {
    const safeTarget = Math.max(100, Math.min(5_000, Math.floor(targetBars)));
    const cacheKey = `${interval}:${safeTarget}`;
    const hit = historyCache.get(cacheKey);
    if (hit && Date.now() - hit.fetchedAtMs < CACHE_TTL_MS) {
        return hit.bars;
    }

    const collected = new Map<number, HistoricalOhlcvBar>();
    let endTimeMs: number | undefined;
    const maxPages = Math.ceil(safeTarget / 1_000) + 1;

    for (let page = 0; page < maxPages && collected.size < safeTarget; page++) {
        const remaining = safeTarget - collected.size;
        const limit = Math.min(1_000, Math.max(100, remaining));
        const qs = new URLSearchParams({
            interval,
            limit: String(limit),
        });
        if (endTimeMs !== undefined) {
            qs.set('endTime', String(endTimeMs));
        }

        const res = await fetch(`/api/binance/history?${qs}`);
        if (!res.ok) {
            if (collected.size > 0) break;
            throw new Error(`Failed to load Binance history (${res.status})`);
        }
        const json = (await res.json()) as {
            candles?: Array<{
                time: number;
                open: number;
                high: number;
                low: number;
                close: number;
                volume: number;
            }>;
        };
        const candles = json.candles ?? [];
        if (candles.length === 0) break;

        let earliestSec = Number.POSITIVE_INFINITY;
        for (const c of candles) {
            const timeSec = Math.floor(Number(c.time));
            if (!Number.isFinite(timeSec) || !Number.isFinite(c.close)) continue;
            if (timeSec < earliestSec) earliestSec = timeSec;
            collected.set(timeSec, {
                time: timeSec,
                timestampMs: timeSec * 1000,
                open: Number(c.open),
                high: Number(c.high),
                low: Number(c.low),
                close: Number(c.close),
                volume: Number(c.volume ?? 0),
            });
        }

        if (!Number.isFinite(earliestSec) || candles.length < limit) break;
        endTimeMs = earliestSec * 1000 - 1;
    }

    const bars = [...collected.values()]
        .sort((a, b) => a.time - b.time)
        .slice(-safeTarget);

    historyCache.set(cacheKey, { fetchedAtMs: Date.now(), bars });
    return bars;
}

/**
 * Generates deterministic synthetic OHLCV bars when offline / test fallback is needed.
 */
export function generateSyntheticBacktestBars(
    count = 600,
    basePrice = 61_000,
    intervalSec = 3_600,
): HistoricalOhlcvBar[] {
    const startSec = Math.floor(Date.UTC(2026, 7, 1, 0, 0, 0) / 1000);
    const bars: HistoricalOhlcvBar[] = [];
    let px = basePrice;
    for (let i = 0; i < count; i++) {
        const wave = Math.sin(i / 14) * 420 + Math.cos(i / 43) * 750;
        const micro = ((i * 7919) % 13 - 6) * 28;
        const open = px;
        const close = Math.max(10_000, basePrice + wave + micro);
        const high = Math.max(open, close) + 120 + Math.abs(Math.sin(i * 1.7)) * 180;
        const low = Math.min(open, close) - 120 - Math.abs(Math.cos(i * 1.3)) * 180;
        const volume = 250 + Math.abs(Math.sin(i / 5)) * 600;
        const time = startSec + i * intervalSec;
        bars.push({
            time,
            timestampMs: time * 1000,
            open: Number(open.toFixed(2)),
            high: Number(high.toFixed(2)),
            low: Number(low.toFixed(2)),
            close: Number(close.toFixed(2)),
            volume: Number(volume.toFixed(2)),
        });
        px = close;
    }
    return bars;
}
