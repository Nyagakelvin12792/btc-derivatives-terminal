import {
    normalizeBookSummaryPayload,
    normalizeDeribitOptionsStrict,
    normalizeIndexPriceStrict,
} from './normalization';
import type { NormalizedDeribitChain, Usd } from './types';

const DERIBIT_BASE_URL = 'https://www.deribit.com/api/v2/public';
const BTC_INDEX_URL = `${DERIBIT_BASE_URL}/get_index_price?index_name=btc_usd`;
const BTC_OPTIONS_BOOK_URL = `${DERIBIT_BASE_URL}/get_book_summary_by_currency?currency=BTC&kind=option`;
const REVALIDATE_SECONDS = 15;
const CHAIN_CACHE_TTL_MS = REVALIDATE_SECONDS * 1000;
const REQUEST_TIMEOUT_MS = 8000;

export const FALLBACK_SPOT_PRICE = 69000 as Usd;

type NextFetchInit = RequestInit & {
    next?: {
        revalidate?: number;
    };
};

export class DeribitUpstreamError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'DeribitUpstreamError';
    }
}

interface DeribitChainCacheEntry {
    readonly expiresAtMs: number;
    readonly chain: NormalizedDeribitChain;
}

let chainCache: DeribitChainCacheEntry | null = null;
let chainEpoch = -1;
let inFlightChain: Promise<NormalizedDeribitChain> | null = null;

function requestSignal(): AbortSignal | undefined {
    const abortSignal = AbortSignal as typeof AbortSignal & {
        timeout?: (milliseconds: number) => AbortSignal;
    };

    return abortSignal.timeout?.(REQUEST_TIMEOUT_MS);
}

async function fetchJson(url: string): Promise<unknown> {
    const response = await fetch(url, {
        headers: {
            accept: 'application/json',
        },
        cache:'no-store',
        signal: requestSignal(),
    } satisfies NextFetchInit);

    if (!response.ok) {
        throw new DeribitUpstreamError(`Deribit request failed with ${response.status}`);
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
        throw new DeribitUpstreamError('Deribit response was not JSON');
    }

    try {
        return await response.json();
    } catch {
        throw new DeribitUpstreamError('Deribit response contained invalid JSON');
    }
}

export async function fetchDeribitOptionChain(now: Date): Promise<NormalizedDeribitChain> {
    const requestTimeMs = Date.now();
    const epoch = Math.floor((+now-8*3600000)/86400000);
    if(epoch!==chainEpoch){chainEpoch=epoch; chainCache=null; inFlightChain=null;}
    if (chainCache && chainCache.expiresAtMs > requestTimeMs) {
        return chainCache.chain;
    }

    if (inFlightChain) return inFlightChain;

    inFlightChain = fetchFreshDeribitOptionChain(now)
        .then((chain) => {
            if(epoch===chainEpoch) chainCache = {
                chain,
                expiresAtMs: requestTimeMs + CHAIN_CACHE_TTL_MS,
            };
            return chain;
        })
        .finally(() => {
            if(epoch===chainEpoch) inFlightChain = null;
        });

    return inFlightChain;
}

async function fetchFreshDeribitOptionChain(now: Date): Promise<NormalizedDeribitChain> {
    const [indexResult, bookPayload] = await Promise.all([
        fetchJson(BTC_INDEX_URL).catch(() => null),
        fetchJson(BTC_OPTIONS_BOOK_URL),
    ]);

    let spotPrice = FALLBACK_SPOT_PRICE;
    let hasValidIndexPrice = false;
    if (indexResult !== null) {
        try {
            spotPrice = normalizeIndexPriceStrict(indexResult);
            hasValidIndexPrice = true;
        } catch {
            hasValidIndexPrice = false;
        }
    }

    const bookItems = normalizeBookSummaryPayload(bookPayload);
    const strictResult = normalizeDeribitOptionsStrict(bookItems, now);
    const options = strictResult.options;

    if (options.length === 0) {
        throw new DeribitUpstreamError('Deribit returned no active BTC option contracts');
    }

    if (!hasValidIndexPrice) {
        const withUnderlying = options.filter(
            (o) => typeof o.underlyingPrice === 'number' && Number.isFinite(o.underlyingPrice) && o.underlyingPrice > 0,
        );
        if (!withUnderlying.length) throw new DeribitUpstreamError('Missing index and underlying prices');
        if (withUnderlying.length > 0) {
            const minDte = Math.min(...withUnderlying.map((o) => o.dte));
            const near = withUnderlying.filter((o) => o.dte <= minDte + 3);
            const pool = near.length > 0 ? near : withUnderlying;
            const sortedUnderlyings = pool.map((o) => Number(o.underlyingPrice)).sort((a, b) => a - b);
            const mid = Math.floor(sortedUnderlyings.length / 2);
            const medianUnderlying =
                sortedUnderlyings.length % 2 === 1
                    ? sortedUnderlyings[mid]
                    : 0.5 * (sortedUnderlyings[mid - 1] + sortedUnderlyings[mid]);
            if (Number.isFinite(medianUnderlying) && medianUnderlying > 0) {
                spotPrice = medianUnderlying as Usd;
            }
        }
    }

    return {
        spotPrice,
        options,
    };
}

export interface DeribitDvolCandle {
    timestampMs: number;
    open: number;
    high: number;
    low: number;
    close: number;
}

const dvolHistoryCache = new Map<string, { expiresAtMs: number; candles: DeribitDvolCandle[] }>();
const DVOL_CACHE_TTL_MS = 120_000;

/**
 * Fetches historical BTC DVOL (30D Implied Volatility Index) candles from Deribit public API.
 * Costs $0.00 and requires no authentication.
 */
export async function fetchDeribitDvolHistory(
    hours = 168,
    resolutionSeconds = 3600,
    nowMs = Date.now(),
): Promise<DeribitDvolCandle[]> {
    const safeHours = Math.max(12, Math.min(resolutionSeconds === 86400 ? 367*24 : 720, Math.round(hours)));
    const cacheKey = `${safeHours}:${resolutionSeconds}`;
    const cached = dvolHistoryCache.get(cacheKey);
    if (cached && cached.expiresAtMs > nowMs && cached.candles.length > 0) {
        return cached.candles;
    }

    const startMs = nowMs - safeHours * 3_600_000;
    const url = `${DERIBIT_BASE_URL}/get_volatility_index_data?currency=BTC&start_timestamp=${startMs}&end_timestamp=${nowMs}&resolution=${resolutionSeconds===86400?"1D":resolutionSeconds}`;

    const parsePayload = (payload: { result?: { data?: unknown } } | null): DeribitDvolCandle[] => {
        const rawRows = Array.isArray(payload?.result?.data) ? payload.result.data : [];
        const parsed: DeribitDvolCandle[] = [];
        for (const row of rawRows) {
            if (!Array.isArray(row) || row.length < 5) continue;
            const timestampMs = Number(row[0]);
            const open = Number(row[1]);
            const high = Number(row[2]);
            const low = Number(row[3]);
            const close = Number(row[4]);
            if (
                Number.isFinite(timestampMs) &&
                Number.isFinite(open) &&
                Number.isFinite(high) &&
                Number.isFinite(low) &&
                Number.isFinite(close) &&
                close > 0
            ) {
                parsed.push({ timestampMs, open, high, low, close });
            }
        }
        parsed.sort((a, b) => a.timestampMs - b.timestampMs);
        return parsed;
    };

    let candles: DeribitDvolCandle[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const payload = (await fetchJson(url)) as { result?: { data?: unknown } } | null;
            candles = parsePayload(payload);
            if (candles.length > 0) break;
        } catch {
            // Transient TLS or upstream rate limit; retry once after short backoff
        }
        if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 600));
        }
    }

    if (candles.length > 0) {
        dvolHistoryCache.set(cacheKey, {
            expiresAtMs: nowMs + DVOL_CACHE_TTL_MS,
            candles,
        });
    }
    return candles;
}

export interface DeribitOptionTrade {
    tradeId: string;
    combo?: boolean;
    block?: boolean;
    timestampMs: number;
    instrumentName: string;
    strike: number;
    optionType: 'call' | 'put';
    expiryStr: string;
    direction: 'buy' | 'sell';
    amountBtc: number;
    priceBtc: number;
    indexPriceUsd: number;
    premiumUsd: number;
    ivPct: number;
}

const optionTradesCache = new Map<number, { expiresAtMs: number; trades: DeribitOptionTrade[] }>();
const OPTION_TRADES_CACHE_TTL_MS = 15_000;
const OPTION_INSTRUMENT_REGEX = /^BTC-([0-9]{1,2}[A-Z]{3}[0-9]{2})-(\d+)-(C|P)$/i;

/**
 * Fetches recent live BTC option trades from Deribit public API (true buy/sell aggressor flow),
 * paginating back across multiple chunks when `count > 1000` to cover intraday sessions.
 * Costs $0.00 and requires no authentication.
 */
export async function fetchDeribitOptionTrades(
    count = 2500,
    nowMs = Date.now(),
): Promise<DeribitOptionTrade[]> {
    const safeCount = Math.max(20, Math.min(3000, Math.round(count)));
    const cached = optionTradesCache.get(safeCount);
    if (cached && cached.expiresAtMs > nowMs && cached.trades.length > 0) {
        return cached.trades;
    }

    const firstPageCount = Math.min(1000, safeCount);
    const url = `${DERIBIT_BASE_URL}/get_last_trades_by_currency?currency=BTC&kind=option&count=${firstPageCount}`;

    const byId = new Map<string, DeribitOptionTrade>();
    let firstPageTrades: DeribitOptionTrade[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const payload = (await fetchJson(url)) as { result?: { trades?: unknown[] } } | null;
            firstPageTrades = parseOptionTradePage(payload);
            if (firstPageTrades.length > 0) break;
        } catch {
            // Transient upstream error; single retry
        }
        if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 450));
        }
    }
    for (const tr of firstPageTrades) byId.set(tr.tradeId, tr);

    let pagesLeft = firstPageTrades.length >= 500 ? Math.min(2, Math.ceil((safeCount - firstPageCount) / 1000)) : 0;
    let oldestTs = firstPageTrades.length > 0 ? firstPageTrades[0].timestampMs : 0;
    while (pagesLeft > 0 && oldestTs > 0 && byId.size < safeCount) {
        pagesLeft -= 1;
        const startTs = Math.max(0, oldestTs - 12 * 3_600_000);
        const endTs = oldestTs - 1;
        if (endTs <= startTs) break;
        try {
            const pageUrl = `${DERIBIT_BASE_URL}/get_last_trades_by_currency_and_time?currency=BTC&kind=option&count=1000&start_timestamp=${startTs}&end_timestamp=${endTs}`;
            const pagePayload = (await fetchJson(pageUrl)) as { result?: { trades?: unknown[] } } | null;
            const olderTrades = parseOptionTradePage(pagePayload);
            if (olderTrades.length === 0) break;
            for (const tr of olderTrades) byId.set(tr.tradeId, tr);
            const nextOldest = olderTrades[0].timestampMs;
            if (nextOldest >= oldestTs) break;
            oldestTs = nextOldest;
        } catch {
            break;
        }
    }

    const trades = Array.from(byId.values())
        .sort((a, b) => a.timestampMs - b.timestampMs)
        .slice(-safeCount);

    if (trades.length > 0) {
        optionTradesCache.set(safeCount, {
            expiresAtMs: nowMs + OPTION_TRADES_CACHE_TTL_MS,
            trades,
        });
    }
    return trades;
}

export function clearDeribitOptionChainCacheForTests(): void {
    chainCache = null;
    inFlightChain = null;
    dvolHistoryCache.clear();
    optionTradesCache.clear();
    recentTape = null;
}

const parseOptionTradePage = (payload: { result?: { trades?: unknown[] } } | null): DeribitOptionTrade[] => {
        const rawTrades = Array.isArray(payload?.result?.trades) ? payload.result.trades : [];
        const parsed: DeribitOptionTrade[] = [];
        for (const item of rawTrades) {
            if (!item || typeof item !== 'object') continue;
            const t = item as Record<string, unknown>;
            const instrumentName = String(t.instrument_name ?? '');
            const match = OPTION_INSTRUMENT_REGEX.exec(instrumentName);
            if (!match) continue;
            const expiryStr = match[1].toUpperCase();
            const strike = Number(match[2]);
            const optionType: 'call' | 'put' = match[3].toUpperCase() === 'C' ? 'call' : 'put';
            const timestampMs = Number(t.timestamp);
            if (t.direction !== 'buy' && t.direction !== 'sell') continue;
            const direction = t.direction;
            const amountBtc = Number(t.amount);
            const priceBtc = Number(t.price);
            const indexPriceUsd = Number(t.index_price);
            const ivPct = Number(t.iv ?? 0);
            const tradeId = String(t.trade_id ?? '').trim();
            if(!tradeId || t.price==null || priceBtc<0 || !Number.isFinite(amountBtc*priceBtc*indexPriceUsd))continue;
            if (
                !Number.isFinite(timestampMs) ||
                !Number.isFinite(strike) ||
                !Number.isFinite(amountBtc) ||
                !Number.isFinite(priceBtc) ||
                !Number.isFinite(indexPriceUsd) ||
                amountBtc <= 0 ||
                indexPriceUsd <= 0
            ) {
                continue;
            }
            const premiumUsd = amountBtc * priceBtc * indexPriceUsd;
            parsed.push({
                tradeId,
                combo: Boolean(t.combo_id || t.combo_trade_id),
                block: Boolean(t.block_trade_id || t.block_rfq_id),
                timestampMs,
                instrumentName,
                strike,
                optionType,
                expiryStr,
                direction,
                amountBtc,
                priceBtc,
                indexPriceUsd,
                premiumUsd: Number.isFinite(premiumUsd) ? premiumUsd : 0,
                ivPct: Number.isFinite(ivPct) ? ivPct : 0,
            });
        }
        parsed.sort((a, b) => a.timestampMs - b.timestampMs);
        return parsed;
    };


// Cache only a contiguous, verified suffix. Never splice disjoint samples together.
// A cold worker still starts at the newest page and returns its own coverage.
let recentTape: { refreshed:number; from: number; to: number; trades: DeribitOptionTrade[] } | null = null;

export async function fetchDeribitOptionTradeHistory(startMs: number, endMs: number, archive = false) {
    // The regular node can return an apparently complete but truncated recent window.
    const base = archive ? 'https://history.deribit.com/api/v2/public' : DERIBIT_BASE_URL;
    const byId = new Map<string, DeribitOptionTrade>();
    // A delayed block trade can enter an older page. Rebuild the full window
    // every five minutes even when the overlap is continuously refreshed.
    const cached = archive || !recentTape || endMs-recentTape.refreshed>=300000 ? null : recentTape;
    let reused=false;
    let cursor = endMs;
    let complete = false;
    let verified = true;
    let duplicates=0,conflicts=0,rejected=0;
    let coveredFromMs: number | null = null;
    const deadline = Date.now() + 12_000;
    for (let page = 0; page < (archive ? 32 : 16) && Date.now() < deadline; page++) {
        const url = `${base}/get_last_trades_by_currency_and_time?currency=BTC&kind=option&sorting=desc&count=1000&start_timestamp=${startMs}&end_timestamp=${cursor}`;
        let payload: { result?: { trades?: unknown[]; has_more?: boolean } };
        try {
            payload = await fetchJson(url) as typeof payload;
            if (!Array.isArray(payload?.result?.trades)) throw new DeribitUpstreamError('Missing options tape');
        } catch (error) {
            if (!page) throw error;
            break; // Older page unavailable. Keep the newer validated pages.
        }
        const trades = parseOptionTradePage(payload);
        rejected+=payload.result.trades.length-trades.length;
        if (trades.length !== payload.result.trades.length ||
            trades.some(t => t.timestampMs < startMs || t.timestampMs > cursor)) verified = false;
        for (const trade of trades) {
            const prev=byId.get(trade.tradeId);
            if(prev){
                duplicates++;
                if(prev.instrumentName!==trade.instrumentName||prev.timestampMs!==trade.timestampMs||prev.direction!==trade.direction||prev.priceBtc!==trade.priceBtc||prev.amountBtc!==trade.amountBtc||prev.indexPriceUsd!==trade.indexPriceUsd||prev.ivPct!==trade.ivPct||prev.combo!==trade.combo||prev.block!==trade.block){
                    verified=false; conflicts++;
                }
                continue;
            }
            if (trade.timestampMs >= startMs && trade.timestampMs <= cursor) byId.set(trade.tradeId,trade);
        }
        if (payload.result.has_more === false) {
            complete = true;
            if (verified) coveredFromMs = startMs;
            break;
        }
        const oldest = trades[0]?.timestampMs;
        if (oldest === undefined || oldest >= cursor) break;
        // The inclusive last millisecond might be split between two pages.
        cursor = oldest;
        if (verified) coveredFromMs = cursor + 1;

        // Re-read the last two minutes to capture late arrivals. Only reuse older
        // pages when the new fetch extends inside their time range.
        if (verified && cached && cached.to < endMs && endMs - cached.to < 300_000 &&
            cursor <= cached.to - 120_000 && cached.from < cursor) {
            reused=true;
            const from = Math.max(startMs,cached.from);
            for (const trade of cached.trades) {
                if (trade.timestampMs >= from && trade.timestampMs <= cursor && !byId.has(trade.tradeId))
                    byId.set(trade.tradeId,trade);
            }
            coveredFromMs = from;
            if (from === startMs) { complete = true; break; }
            cursor = from - 1;
        }
    }
    const trades = [...byId.values()].sort((a,b) => a.timestampMs-b.timestampMs);
    if (!archive && verified && coveredFromMs !== null && trades.length && (!recentTape || endMs > recentTape.to)) {
        recentTape = {refreshed:reused&&cached?cached.refreshed:endMs,from:coveredFromMs,to:endMs,trades};
    }
    return { trades, complete, coveredFromMs:verified?coveredFromMs:null, verified,duplicates,conflicts,rejected };
}
