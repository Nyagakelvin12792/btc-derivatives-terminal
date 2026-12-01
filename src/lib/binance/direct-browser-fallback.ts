import { buildBinanceMarketSnapshot, normalizeBinanceKlines, normalizeBinanceOrderBook } from './normalization';
import { normalizeBinanceAggTrades } from './agg-trades';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import {
    BINANCE_MARKET_SCHEMA_VERSION,
    DEFAULT_MARKET_VENUE,
    type BinanceDepthSnapshot,
    type BinanceInterval,
    type BinanceMarketBar,
    type BinanceMarketSnapshot,
    type BinanceProfileInterval,
    type BinanceVolumeProfileSnapshot,
    type MarketVenue,
} from './types';

export const DIRECT_VENUE_REST_BASE: Record<MarketVenue, string> = {
    BINANCE_PERP: 'https://fapi.binance.com/fapi/v1',
    BINANCE_SPOT: 'https://data-api.binance.vision/api/v3',
};

async function fetchDirectJson(url: string, signal?: AbortSignal): Promise<unknown> {
    const response = await fetch(url, {
        headers: { accept: 'application/json' },
        cache: 'no-store',
        signal,
    });
    if (!response.ok) {
        throw new Error(`Direct Binance CORS request failed with ${response.status}`);
    }
    return response.json();
}

export async function fetchDirectBinanceMarketSnapshot(
    interval: BinanceInterval,
    limit: number,
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
    signal?: AbortSignal,
): Promise<BinanceMarketSnapshot> {
    const base = DIRECT_VENUE_REST_BASE[venue];
    const startedAtMs = Date.now();
    const klineQuery = new URLSearchParams({ symbol: 'BTCUSDT', interval, limit: String(limit) });
    const tickerQuery = new URLSearchParams({ symbol: 'BTCUSDT' });
    const depthQuery = new URLSearchParams({ symbol: 'BTCUSDT', limit: '100' });

    const [klinePayload, tickerPayload, bookPayload] = await Promise.all([
        fetchDirectJson(`${base}/klines?${klineQuery}`, signal),
        fetchDirectJson(`${base}/ticker/24hr?${tickerQuery}`, signal),
        fetchDirectJson(`${base}/depth?${depthQuery}`, signal),
    ]);

    return buildBinanceMarketSnapshot({
        interval,
        now: new Date(),
        startedAtMs,
        venue,
        klinePayload,
        bookPayload,
        tickerPayload,
    });
}

export async function fetchDirectBinanceHistoryBars(
    interval: BinanceInterval,
    limit: number,
    endTime: number,
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
    signal?: AbortSignal,
    startTime?: number,
): Promise<BinanceMarketBar[]> {
    const base = DIRECT_VENUE_REST_BASE[venue];
    const query = new URLSearchParams({
        symbol: 'BTCUSDT',
        interval,
        limit: String(limit),
        endTime: String(endTime),
    });
    if (startTime !== undefined) query.set('startTime', String(startTime));
    const payload = await fetchDirectJson(`${base}/klines?${query}`, signal);
    return normalizeBinanceKlines(payload);
}

export async function fetchDirectBinanceHistoricalAggTrades(
    startTime: number,
    endTime: number,
    limit = 1_000,
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
    signal?: AbortSignal,
): Promise<ClassifiedTradeV1[]> {
    const base = DIRECT_VENUE_REST_BASE[venue];
    const collected: ClassifiedTradeV1[] = [];
    let cursor = startTime;
    for (let i = 0; i < 3 && cursor <= endTime; i++) {
        const query = new URLSearchParams({
            symbol: 'BTCUSDT',
            startTime: String(cursor),
            endTime: String(endTime),
            limit: String(Math.max(100, Math.min(1_000, limit))),
        });
        const payload = await fetchDirectJson(`${base}/aggTrades?${query}`, signal);
        const chunk = normalizeBinanceAggTrades(payload, venue);
        if (!chunk.length) break;
        for (const t of chunk) {
            if (!collected.length || t.aggregateTradeId > collected[collected.length - 1].aggregateTradeId) {
                collected.push(t);
            }
        }
        if (chunk.length < limit) break;
        const lastTime = chunk[chunk.length - 1].tradeTime;
        cursor = lastTime > cursor ? lastTime + 1 : cursor + 1;
    }
    return collected;
}

export async function fetchDirectBinanceVolumeProfile(
    interval: BinanceProfileInterval,
    startTimeMs: number,
    endTimeMs: number,
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
): Promise<BinanceVolumeProfileSnapshot> {
    const base = DIRECT_VENUE_REST_BASE[venue];
    const query = new URLSearchParams({
        symbol: 'BTCUSDT',
        interval,
        startTime: String(startTimeMs),
        endTime: String(endTimeMs),
        limit: '1000',
    });
    const payload = await fetchDirectJson(`${base}/klines?${query}`);
    return {
        schemaVersion: BINANCE_MARKET_SCHEMA_VERSION,
        dataMode: 'LIVE',
        source: venue,
        venue,
        symbol: 'BTCUSDT',
        interval,
        startTime: startTimeMs,
        endTime: endTimeMs,
        timestamp: new Date().toISOString(),
        candles: normalizeBinanceKlines(payload),
    };
}

export async function fetchDirectBinanceDepthSnapshot(
    limit: number,
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
): Promise<BinanceDepthSnapshot> {
    const base = DIRECT_VENUE_REST_BASE[venue];
    const startedAtMs = Date.now();
    const query = new URLSearchParams({ symbol: 'BTCUSDT', limit: String(limit) });
    const payload = await fetchDirectJson(`${base}/depth?${query}`);
    const book = normalizeBinanceOrderBook(payload);
    return {
        schemaVersion: BINANCE_MARKET_SCHEMA_VERSION,
        dataMode: 'LIVE',
        source: venue,
        venue,
        symbol: 'BTCUSDT',
        timestamp: new Date().toISOString(),
        upstreamLatencyMs: Math.max(0, Date.now() - startedAtMs),
        depthLimit: limit,
        book,
    };
}
