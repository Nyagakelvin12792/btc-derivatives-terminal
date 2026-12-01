'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { normalizeBinanceOrderBook } from './normalization';
import {
    fetchDirectBinanceHistoryBars,
    fetchDirectBinanceMarketSnapshot,
} from './direct-browser-fallback';
import {
    computeHistoryPageEndTimes,
    INTERVAL_SECONDS,
    isAlignedBar,
    mergeCandlesContiguously,
    sanitizeAndSortCandles,
} from './candle-continuity';
import { inspectCandleSeriesIntegrity, type CandleSeriesDiagnostics } from './candle-diagnostics';
import {
    DEFAULT_MARKET_VENUE,
    type BinanceInterval,
    type BinanceHistorySnapshot,
    type BinanceMarketBar,
    type BinanceMarketSnapshot,
    type BinanceOrderBook,
    type BinanceTicker24h,
    type MarketFeedState,
    type MarketVenue,
} from './types';

const REST_REFRESH_MS = 30_000;
const STALE_AFTER_MS = 10_000;
const MAX_RECONNECT_MS = 15_000;
const HISTORY_PAGE_SIZE = 1_000;
const HISTORY_EXTRA_PAGES = 3;
const HISTORY_BAR_TARGET = 4_000;
const HISTORY_STALE_MS = 30 * 60_000;
const GAP_FILL_COOLDOWN_MS = 4_000;
const VISIBILITY_REFETCH_MS = 15_000;
const EMPTY_BARS: BinanceMarketBar[] = [];
const LATENCY_SAMPLE_LIMIT = 60;
const RECENT_SNAPSHOT_CACHE = new Map<string, BinanceMarketSnapshot>();
const RECENT_BARS_CACHE = new Map<string, BinanceMarketBar[]>();

function streamBaseUrlForVenue(venue: MarketVenue): string {
    return venue === 'BINANCE_PERP' ? 'wss://fstream.binance.com/stream' : 'wss://stream.binance.com:9443/stream';
}

function isAcceptedLiveSource(source: unknown): boolean {
    return source === 'BINANCE_PERP' || source === 'BINANCE_SPOT';
}

function finite(value: unknown): number | null {
    const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
    return Number.isFinite(parsed) ? parsed : null;
}

function parseKlineEvent(payload: unknown): BinanceMarketBar | null {
    if (!payload || typeof payload !== 'object') return null;
    const event = payload as Record<string, unknown>;
    const kline = event.k;
    if (!kline || typeof kline !== 'object') return null;
    const bar = kline as Record<string, unknown>;
    const openTime = finite(bar.t);
    const closeTime = finite(bar.T);
    const open = finite(bar.o);
    const high = finite(bar.h);
    const low = finite(bar.l);
    const close = finite(bar.c);
    const volume = finite(bar.v);
    const quoteVolume = finite(bar.q);
    const trades = finite(bar.n);
    const takerBuyVolume = finite(bar.V);
    if ([openTime, closeTime, open, high, low, close, volume, quoteVolume, trades, takerBuyVolume].some((value) => value === null)) return null;
    const takerSellVolume = Math.max(0, volume! - takerBuyVolume!);
    return {
        time: Math.floor(openTime! / 1000), closeTime: closeTime!, open: open!, high: high!, low: low!, close: close!,
        volume: volume!, quoteVolume: quoteVolume!, trades: trades!, takerBuyVolume: takerBuyVolume!, takerSellVolume,
        delta: takerBuyVolume! - takerSellVolume,
    };
}

function parseCombinedMessage(raw: string): { stream: string; data: unknown; eventTime: number | null } | null {
    try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (typeof parsed.stream !== 'string' || !('data' in parsed)) return null;
        const data = parsed.data as Record<string, unknown> | null;
        return { stream: parsed.stream, data: parsed.data, eventTime: data ? finite(data.E) : null };
    } catch {
        return null;
    }
}

export async function fetchMarketSnapshot(
    interval: BinanceInterval,
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
    signal?: AbortSignal,
): Promise<BinanceMarketSnapshot> {
    const cacheKey = `${venue}:${interval}`;
    try {
        const response = await fetch(`/api/binance/market?interval=${interval}&limit=${HISTORY_PAGE_SIZE}&venue=${venue}`, {
            cache: 'no-store',
            signal,
        });
        if (response.ok) {
            const payload = await response.json() as BinanceMarketSnapshot;
            if (payload.dataMode === 'LIVE' && isAcceptedLiveSource(payload.source) && Array.isArray(payload.candles)) {
                RECENT_SNAPSHOT_CACHE.set(cacheKey, payload);
                return payload;
            }
        }
    } catch (error) {
        if (signal?.aborted) throw error;
        // Fall through to direct browser CORS request when API proxy is unavailable or geo-blocked.
    }
    const direct = await fetchDirectBinanceMarketSnapshot(interval, HISTORY_PAGE_SIZE, venue, signal);
    RECENT_SNAPSHOT_CACHE.set(cacheKey, direct);
    return direct;
}

export function prefetchBinanceMarketInterval(
    queryClient: QueryClient,
    interval: BinanceInterval,
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
): void {
    void queryClient.prefetchQuery({
        queryKey: ['binance-market', venue, interval],
        queryFn: ({ signal }) => fetchMarketSnapshot(interval, venue, signal),
        staleTime: 20_000,
    });
}

async function fetchHistoricalCandles(
    interval: BinanceInterval,
    venue: MarketVenue,
    earliestSnapshotSec: number,
    signal?: AbortSignal,
): Promise<BinanceMarketBar[]> {
    const intervalSec = INTERVAL_SECONDS[interval];
    const endTimes = computeHistoryPageEndTimes(earliestSnapshotSec, intervalSec, HISTORY_PAGE_SIZE, HISTORY_EXTRA_PAGES);
    if (endTimes.length === 0) return [];

    const results = await Promise.allSettled(
        endTimes.map(async (endTime) => {
            const query = new URLSearchParams({
                interval,
                limit: String(HISTORY_PAGE_SIZE),
                endTime: String(endTime),
                venue,
            });
            try {
                const response = await fetch(`/api/binance/history?${query}`, { cache: 'no-store', signal });
                if (response.ok) {
                    const payload = await response.json() as BinanceHistorySnapshot;
                    if (payload.dataMode === 'LIVE' && isAcceptedLiveSource(payload.source) && Array.isArray(payload.candles)) {
                        return payload.candles;
                    }
                }
            } catch (error) {
                if (signal?.aborted) throw error;
            }
            return fetchDirectBinanceHistoryBars(interval, HISTORY_PAGE_SIZE, endTime, venue, signal);
        }),
    );

    const collected: BinanceMarketBar[] = [];
    let anySucceeded = false;
    for (const res of results) {
        // Stop at the first failed page so a transient middle-page error never introduces a 1,000-bar gap.
        if (res.status !== 'fulfilled') break;
        anySucceeded = true;
        for (const bar of res.value) {
            collected.push(bar);
        }
    }

    if (!anySucceeded) {
        throw new Error('All Binance history page requests failed');
    }

    return sanitizeAndSortCandles(collected, intervalSec, HISTORY_BAR_TARGET);
}

export interface BinanceMarketFeed {
    state: MarketFeedState;
    venue: MarketVenue;
    candles: BinanceMarketBar[];
    book: BinanceOrderBook | null;
    ticker: BinanceTicker24h | null;
    latencyMs: number | null;
    renderLatencyMs: number | null;
    lastEventAt: number | null;
    coveragePercent: number;
    historyBarCount: number;
    historyTarget: number;
    historyLoading: boolean;
    isSwitchingInterval: boolean;
    gapCount: number;
    isError: boolean;
    diagnostics: CandleSeriesDiagnostics;
}

export function useBinanceMarketFeed(
    interval: BinanceInterval,
    enabled: boolean,
    venue: MarketVenue = DEFAULT_MARKET_VENUE,
): BinanceMarketFeed {
    const queryClient = useQueryClient();
    const intervalSec = INTERVAL_SECONDS[interval];
    const subscriptionKey = `${venue}:${interval}`;

    const query = useQuery({
        queryKey: ['binance-market', venue, interval],
        queryFn: ({ signal }) => fetchMarketSnapshot(interval, venue, signal),
        initialData: () => RECENT_SNAPSHOT_CACHE.get(subscriptionKey),
        enabled,
        refetchInterval: enabled ? REST_REFRESH_MS : false,
        staleTime: 20_000,
        gcTime: 10 * 60_000,
        retry: 2,
    });

    // Warm adjacent timeframes asynchronously ONLY after the primary snapshot has painted
    useEffect(() => {
        if (!enabled || !query.data?.candles.length) return;
        const warmList: BinanceInterval[] = ['15m', '1h', '4h'].filter((tf) => tf !== interval) as BinanceInterval[];
        const timer = window.setTimeout(() => {
            for (const tf of warmList) {
                prefetchBinanceMarketInterval(queryClient, tf, venue);
            }
        }, 2_500);
        return () => window.clearTimeout(timer);
    }, [enabled, interval, query.data?.candles.length, queryClient, venue]);

    const earliestSnapshotSec = useMemo(() => {
        const snapshotCandles = query.data?.candles;
        if (!snapshotCandles || snapshotCandles.length === 0) return null;
        return snapshotCandles[0].time;
    }, [query.data?.candles]);

    const earliestBucket = earliestSnapshotSec !== null
        ? Math.floor(earliestSnapshotSec / (intervalSec * 50))
        : null;

    const historyQuery = useQuery({
        queryKey: ['binance-history', venue, interval, HISTORY_BAR_TARGET, earliestBucket],
        queryFn: ({ signal }) => fetchHistoricalCandles(interval, venue, earliestSnapshotSec!, signal),
        enabled: enabled && earliestSnapshotSec !== null,
        staleTime: HISTORY_STALE_MS,
        gcTime: HISTORY_STALE_MS * 2,
        refetchOnWindowFocus: false,
        retry: 1,
    });

    const [streamBars, setStreamBars] = useState<{ key: string; bars: BinanceMarketBar[] }>({ key: subscriptionKey, bars: [] });
    const [streamBook, setStreamBook] = useState<{ key: string; book: BinanceOrderBook } | null>(null);
    const [socketStatus, setSocketStatus] = useState<{ key: string; state: MarketFeedState }>({ key: subscriptionKey, state: 'OFFLINE' });
    const [latencyMs, setLatencyMs] = useState<number | null>(null);
    const [renderLatencyMs, setRenderLatencyMs] = useState<number | null>(null);
    const [renderLatencySamples, setRenderLatencySamples] = useState<number[]>([]);
    const [lastEventAt, setLastEventAt] = useState<number | null>(null);

    const queryRefetchRef = useRef(query.refetch);
    queryRefetchRef.current = query.refetch;
    const lastGapRefetchMsRef = useRef(0);
    const subscriptionGenerationRef = useRef(0);

    const pendingSocketRef = useRef<{
        key: string;
        generation: number;
        bar: BinanceMarketBar | null;
        book: BinanceOrderBook | null;
        latencyMs: number | null;
        arrivedPerfMs: number | null;
        lastEventAt: number | null;
        dirty: boolean;
    }>({
        key: subscriptionKey,
        generation: 0,
        bar: null,
        book: null,
        latencyMs: null,
        arrivedPerfMs: null,
        lastEventAt: null,
        dirty: false,
    });

    useEffect(() => {
        const generation = subscriptionGenerationRef.current + 1;
        subscriptionGenerationRef.current = generation;
        pendingSocketRef.current = {
            key: subscriptionKey,
            generation,
            bar: null,
            book: null,
            latencyMs: null,
            arrivedPerfMs: null,
            lastEventAt: null,
            dirty: false,
        };
        setRenderLatencyMs(null);
        setRenderLatencySamples([]);
        if (!enabled) return;

        let stopped = false;
        let hasConnectedOnce = false;
        let socket: WebSocket | null = null;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
        let rafHandle: number | null = null;
        let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
        let attempt = 0;
        let lastHiddenAtMs: number | null = null;
        const expectedKlineStream = `btcusdt@kline_${interval}`;

        const onVisibilityChange = () => {
            if (typeof document === 'undefined') return;
            if (document.visibilityState === 'hidden') {
                lastHiddenAtMs = Date.now();
            } else if (document.visibilityState === 'visible' && lastHiddenAtMs !== null) {
                const hiddenDuration = Date.now() - lastHiddenAtMs;
                lastHiddenAtMs = null;
                if (hiddenDuration > VISIBILITY_REFETCH_MS) {
                    void queryRefetchRef.current();
                }
            }
        };
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', onVisibilityChange);
        }

        const flushPending = () => {
            rafHandle = null;
            fallbackTimer = null;
            const p = pendingSocketRef.current;
            if (!p.dirty || stopped || p.generation !== generation || p.key !== subscriptionKey) return;
            p.dirty = false;

            if (p.lastEventAt !== null) setLastEventAt(p.lastEventAt);
            if (p.latencyMs !== null) setLatencyMs(p.latencyMs);
            if (p.arrivedPerfMs !== null) {
                const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
                const deltaMs = Math.max(0, Math.round((nowPerf - p.arrivedPerfMs) * 10) / 10);
                p.arrivedPerfMs = null;
                setRenderLatencyMs(deltaMs);
                setRenderLatencySamples((prev) => [...prev.slice(-(LATENCY_SAMPLE_LIMIT - 1)), deltaMs]);
            }
            if (p.bar) {
                const bar = p.bar;
                p.bar = null;
                setStreamBars((current) => {
                    const prevBars = current.key === subscriptionKey ? current.bars : [];
                    const previous = prevBars[prevBars.length - 1];
                    if (!previous || previous.time < bar.time) return { key: subscriptionKey, bars: [...prevBars.slice(-63), bar] };
                    if (previous.time === bar.time) return { key: subscriptionKey, bars: [...prevBars.slice(0, -1), bar] };
                    return current;
                });
            }
            if (p.book) {
                const nextBook = p.book;
                p.book = null;
                setStreamBook({ key: subscriptionKey, book: nextBook });
            }
        };

        const scheduleFlush = () => {
            if (stopped || rafHandle !== null || fallbackTimer !== null) return;
            if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
                rafHandle = window.requestAnimationFrame(() => flushPending());
            } else {
                fallbackTimer = setTimeout(flushPending, 16);
            }
        };

        const connect = () => {
            if (stopped) return;
            setSocketStatus((prev) => (prev.key === subscriptionKey && prev.state === 'CONNECTING' ? prev : { key: subscriptionKey, state: 'CONNECTING' }));
            socket = new WebSocket(`${streamBaseUrlForVenue(venue)}?streams=${expectedKlineStream}/btcusdt@depth20@100ms`);
            socket.onopen = () => {
                if (stopped || subscriptionGenerationRef.current !== generation) return;
                attempt = 0;
                const isReconnect = hasConnectedOnce;
                hasConnectedOnce = true;
                setSocketStatus((prev) => (prev.key === subscriptionKey && prev.state === 'LIVE' ? prev : { key: subscriptionKey, state: 'LIVE' }));
                if (isReconnect) {
                    void queryRefetchRef.current();
                }
            };
            socket.onmessage = (message) => {
                if (stopped || subscriptionGenerationRef.current !== generation) return;
                const combined = parseCombinedMessage(String(message.data));
                if (!combined) return;
                const p = pendingSocketRef.current;
                if (p.generation !== generation || p.key !== subscriptionKey) return;
                const receivedAt = Date.now();
                const arrivedPerf = typeof performance !== 'undefined' ? performance.now() : receivedAt;
                p.lastEventAt = receivedAt;
                p.latencyMs = combined.eventTime === null ? null : Math.max(0, receivedAt - combined.eventTime);
                if (p.arrivedPerfMs === null) p.arrivedPerfMs = arrivedPerf;
                p.dirty = true;
                setSocketStatus((prev) => (prev.key === subscriptionKey && prev.state === 'LIVE' ? prev : { key: subscriptionKey, state: 'LIVE' }));

                if (combined.stream === expectedKlineStream) {
                    const bar = parseKlineEvent(combined.data);
                    if (bar && isAlignedBar(bar, intervalSec)) {
                        p.bar = bar;
                    }
                } else if (combined.stream.includes('@depth20')) {
                    try {
                        p.book = normalizeBinanceOrderBook(combined.data);
                    } catch {
                        // Keep the last validated snapshot until the next valid depth event.
                    }
                }
                scheduleFlush();
            };
            socket.onerror = () => {
                if (stopped || subscriptionGenerationRef.current !== generation) return;
                setSocketStatus((prev) => (prev.key === subscriptionKey && prev.state === 'STALE' ? prev : { key: subscriptionKey, state: 'STALE' }));
            };
            socket.onclose = () => {
                if (stopped || subscriptionGenerationRef.current !== generation) return;
                setSocketStatus((prev) => (prev.key === subscriptionKey && prev.state === 'OFFLINE' ? prev : { key: subscriptionKey, state: 'OFFLINE' }));
                const delay = Math.min(MAX_RECONNECT_MS, 1_000 * 2 ** attempt);
                attempt += 1;
                reconnectTimer = setTimeout(connect, delay);
            };
        };

        connect();
        const staleTimer = setInterval(() => {
            setLastEventAt((last) => {
                if (last !== null && Date.now() - last > STALE_AFTER_MS) {
                    setSocketStatus((prev) => (prev.key === subscriptionKey && prev.state === 'STALE' ? prev : { key: subscriptionKey, state: 'STALE' }));
                }
                return last;
            });
        }, 2_000);

        return () => {
            stopped = true;
            pendingSocketRef.current = {
                key: subscriptionKey,
                generation,
                bar: null,
                book: null,
                latencyMs: null,
                arrivedPerfMs: null,
                lastEventAt: null,
                dirty: false,
            };
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', onVisibilityChange);
            }
            if (rafHandle !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
                window.cancelAnimationFrame(rafHandle);
            }
            if (fallbackTimer !== null) clearTimeout(fallbackTimer);
            clearInterval(staleTimer);
            if (reconnectTimer) clearTimeout(reconnectTimer);
            socket?.close();
        };
    }, [enabled, interval, intervalSec, subscriptionKey, venue]);

    const baseCandles = useMemo(() => {
        const snapshotCandles = query.data?.candles ?? [];
        const cachedFull = RECENT_BARS_CACHE.get(subscriptionKey);
        if (!historyQuery.data?.length && snapshotCandles.length === 0 && cachedFull && cachedFull.length > 0) {
            return cachedFull;
        }
        return sanitizeAndSortCandles(
            [...(historyQuery.data ?? []), ...snapshotCandles],
            intervalSec,
            HISTORY_BAR_TARGET,
        );
    }, [historyQuery.data, intervalSec, query.data?.candles, subscriptionKey]);

    const { candles, needsGapFill, gapCount } = useMemo(() => {
        const activeStreamBars = streamBars.key === subscriptionKey ? streamBars.bars : EMPTY_BARS;
        const merged = mergeCandlesContiguously(baseCandles, activeStreamBars, intervalSec, HISTORY_BAR_TARGET);
        if (merged.candles.length >= 2) {
            RECENT_BARS_CACHE.set(subscriptionKey, merged.candles);
        }
        return merged;
    }, [baseCandles, intervalSec, streamBars, subscriptionKey]);

    const diagnostics = useMemo(
        () => inspectCandleSeriesIntegrity(candles, interval, venue, renderLatencySamples),
        [candles, interval, renderLatencySamples, venue],
    );

    useEffect(() => {
        if (!enabled || !needsGapFill || query.isFetching) return;
        // Skip endless refetches if the only gaps in history are multi-bar exchange maintenance windows.
        const hasRecentSingleGap = diagnostics.gapWindows.some(
            (w) => w.classification === 'MISSING_BUCKET_GAP' && candles.length > 0 && w.beforeTimeSec >= candles[Math.max(0, candles.length - 48)].time,
        );
        if (!hasRecentSingleGap && candles.length > 0 && streamBars.key === subscriptionKey && streamBars.bars.length === 0) {
            return;
        }
        const now = Date.now();
        if (now - lastGapRefetchMsRef.current < GAP_FILL_COOLDOWN_MS) return;
        lastGapRefetchMsRef.current = now;
        void query.refetch();
    }, [candles, diagnostics.gapWindows, enabled, needsGapFill, query, streamBars.bars.length, streamBars.key, subscriptionKey]);

    const book = streamBook?.key === subscriptionKey ? streamBook.book : query.data?.book ?? null;
    const ticker = query.data?.ticker ?? null;
    const effectiveLastEventAt = lastEventAt ?? (query.data ? Date.parse(query.data.timestamp) : null);
    const effectiveLatencyMs = latencyMs ?? query.data?.upstreamLatencyMs ?? null;

    const state = useMemo<MarketFeedState>(() => {
        if (!enabled) return 'OFFLINE';
        if (socketStatus.key === subscriptionKey && socketStatus.state === 'LIVE') return 'LIVE';
        if (candles.length) return 'STALE';
        if (query.isFetching) return 'CONNECTING';
        if (query.isError) return 'OFFLINE';
        return socketStatus.key === subscriptionKey ? socketStatus.state : 'CONNECTING';
    }, [candles.length, enabled, query.isError, query.isFetching, socketStatus, subscriptionKey]);

    return {
        state,
        venue,
        candles,
        book,
        ticker,
        latencyMs: effectiveLatencyMs,
        renderLatencyMs,
        lastEventAt: effectiveLastEventAt,
        coveragePercent: Math.min(100, Math.round((candles.length / HISTORY_BAR_TARGET) * 100)),
        historyBarCount: candles.length,
        historyTarget: HISTORY_BAR_TARGET,
        historyLoading: historyQuery.isFetching,
        isSwitchingInterval: enabled && candles.length === 0 && (query.isFetching || historyQuery.isFetching),
        gapCount,
        isError: query.isError && candles.length === 0,
        diagnostics,
    };
}
