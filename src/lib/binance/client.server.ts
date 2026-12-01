import { buildBinanceMarketSnapshot, normalizeBinanceKlines, normalizeBinanceOrderBook } from './normalization';
import { normalizeBinanceAggTrades } from './agg-trades';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import {
    BINANCE_MARKET_SCHEMA_VERSION,
    DEFAULT_MARKET_VENUE,
    type BinanceDepthSnapshot,
    type BinanceHistorySnapshot,
    type BinanceInterval,
    type BinanceMarketSnapshot,
    type BinanceProfileInterval,
    type BinanceVolumeProfileSnapshot,
    type MarketVenue,
} from './types';

const VENUE_BASE_URLS: Record<MarketVenue, readonly string[]> = {
    BINANCE_PERP: ['https://fapi.binance.com/fapi/v1', 'https://fapi1.binance.com/fapi/v1'],
    BINANCE_SPOT: ['https://data-api.binance.vision/api/v3', 'https://api.binance.com/api/v3'],
};
const REQUEST_TIMEOUT_MS = 8_000;
const REVALIDATE_SECONDS = 2;

type NextFetchInit = RequestInit & { next?: { revalidate?: number } };

export class BinanceUpstreamError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'BinanceUpstreamError';
    }
}
function requestSignal(): AbortSignal | undefined {
    const abortSignal = AbortSignal as typeof AbortSignal & { timeout?: (milliseconds: number) => AbortSignal };
    return abortSignal.timeout?.(REQUEST_TIMEOUT_MS);
}

async function fetchJson(url: string, fresh = false): Promise<unknown> {
    const response = await fetch(url, {
        headers: { accept: 'application/json' },
        ...(fresh ? { cache: 'no-store' as const } : { next: { revalidate: REVALIDATE_SECONDS } }),
        signal: requestSignal(),
    } satisfies NextFetchInit);

    if (!response.ok) throw new BinanceUpstreamError(`Binance market request failed with ${response.status}`);
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
        throw new BinanceUpstreamError('Binance market response was not JSON');
    }
    try {
        return await response.json();
    } catch {
        throw new BinanceUpstreamError('Binance market response contained invalid JSON');
    }
}

async function fetchJsonForVenue(venue: MarketVenue, pathAndQuery: string, fresh = false): Promise<unknown> {
    const hosts = VENUE_BASE_URLS[venue];
    let lastError: unknown = null;
    for (const baseUrl of hosts) {
        try {
            return await fetchJson(`${baseUrl}${pathAndQuery}`, fresh);
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError instanceof Error ? lastError : new BinanceUpstreamError('Binance market request failed');
}

export async function fetchBinanceDepthSnapshot(
    limit: number,
    now = new Date(),
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
): Promise<BinanceDepthSnapshot> {
    if (!Number.isSafeInteger(limit) || limit < 100 || limit > 1_000) {
        throw new RangeError('Binance depth limit must be an integer between 100 and 1000');
    }
    const startedAtMs = Date.now();
    const query = new URLSearchParams({ symbol: 'BTCUSDT', limit: String(limit) });
    const book = normalizeBinanceOrderBook(await fetchJsonForVenue(venue, `/depth?${query}`, true));
    return {
        schemaVersion: BINANCE_MARKET_SCHEMA_VERSION,
        dataMode: 'LIVE',
        source: venue,
        venue,
        symbol: 'BTCUSDT',
        timestamp: now.toISOString(),
        upstreamLatencyMs: Math.max(0, Date.now() - startedAtMs),
        depthLimit: limit,
        book,
    };
}

export async function fetchBinanceMarketSnapshot(
    interval: BinanceInterval,
    limit: number,
    now = new Date(),
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
): Promise<BinanceMarketSnapshot> {
    const startedAtMs = Date.now();
    const query = new URLSearchParams({ symbol: 'BTCUSDT' });
    const klineQuery = new URLSearchParams(query);
    klineQuery.set('interval', interval);
    klineQuery.set('limit', String(limit));
    const depthQuery = new URLSearchParams(query);
    depthQuery.set('limit', '100');

    const [klinePayload, bookPayload, tickerPayload] = await Promise.all([
        fetchJsonForVenue(venue, `/klines?${klineQuery}`),
        fetchJsonForVenue(venue, `/depth?${depthQuery}`),
        fetchJsonForVenue(venue, `/ticker/24hr?${query}`),
    ]);

    return buildBinanceMarketSnapshot({ interval, now, startedAtMs, venue, klinePayload, bookPayload, tickerPayload });
}

export async function fetchBinanceHistoryPage(
    interval: BinanceInterval,
    limit: number,
    endTime?: number,
    now = new Date(),
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
    startTime?: number,
): Promise<BinanceHistorySnapshot> {
    const query = new URLSearchParams({
        symbol: 'BTCUSDT',
        interval,
        limit: String(limit),
    });
    if (startTime !== undefined) query.set('startTime', String(startTime));
    if (endTime !== undefined) query.set('endTime', String(endTime));
    const candles = normalizeBinanceKlines(await fetchJsonForVenue(venue, `/klines?${query}`));
    const earliest = candles[0];
    return {
        schemaVersion: BINANCE_MARKET_SCHEMA_VERSION,
        dataMode: 'LIVE',
        source: venue,
        venue,
        symbol: 'BTCUSDT',
        interval,
        timestamp: now.toISOString(),
        candles,
        nextEndTime: earliest ? earliest.time * 1_000 - 1 : null,
    };
}

export async function fetchBinanceHistoricalAggTrades(params: {
    startTime: number;
    endTime: number;
    limit?: number;
    maxChunks?: number;
    venue?: MarketVenue;
}): Promise<ClassifiedTradeV1[]> {
    const venue = params.venue ?? DEFAULT_MARKET_VENUE;
    const perChunkLimit = Math.max(100, Math.min(1_000, params.limit ?? 1_000));
    const maxChunks = Math.max(1, Math.min(4, params.maxChunks ?? 3));
    const collected: ClassifiedTradeV1[] = [];
    let cursor = params.startTime;

    for (let i = 0; i < maxChunks && cursor <= params.endTime; i++) {
        const query = new URLSearchParams({
            symbol: 'BTCUSDT',
            startTime: String(cursor),
            endTime: String(params.endTime),
            limit: String(perChunkLimit),
        });
        const chunk = normalizeBinanceAggTrades(await fetchJsonForVenue(venue, `/aggTrades?${query}`, true), venue);
        if (!chunk.length) break;
        for (const t of chunk) {
            if (!collected.length || t.aggregateTradeId > collected[collected.length - 1].aggregateTradeId) {
                collected.push(t);
            }
        }
        if (chunk.length < perChunkLimit) break;
        const lastTime = chunk[chunk.length - 1].tradeTime;
        cursor = lastTime > cursor ? lastTime + 1 : cursor + 1;
    }

    return collected;
}

export async function fetchBinanceVolumeProfileBars(
    interval: BinanceProfileInterval,
    startTime: number,
    endTime: number,
    now = new Date(),
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
): Promise<BinanceVolumeProfileSnapshot> {
    const candles = [] as ReturnType<typeof normalizeBinanceKlines>;
    let cursor = startTime;

    while (cursor <= endTime && candles.length < 5_000) {
        const query = new URLSearchParams({
            symbol: 'BTCUSDT',
            interval,
            startTime: String(cursor),
            endTime: String(endTime),
            limit: String(Math.min(1_000, 5_000 - candles.length)),
        });
        const page = normalizeBinanceKlines(await fetchJsonForVenue(venue, `/klines?${query}`));
        if (!page.length) break;
        const previousLength = candles.length;
        page.forEach((bar) => {
            if (!candles.length || bar.time > candles[candles.length - 1].time) candles.push(bar);
        });
        if (candles.length === previousLength) break;
        cursor = page[page.length - 1].closeTime + 1;
    }

    return {
        schemaVersion: BINANCE_MARKET_SCHEMA_VERSION,
        dataMode: 'LIVE',
        source: venue,
        venue,
        symbol: 'BTCUSDT',
        interval,
        startTime,
        endTime,
        timestamp: now.toISOString(),
        candles,
    };
}
