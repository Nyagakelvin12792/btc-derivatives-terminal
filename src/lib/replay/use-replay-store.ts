import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { BinanceInterval, BinanceMarketBar, MarketVenue } from '../binance/types';
import {
    fetchDirectBinanceHistoricalAggTrades,
    fetchDirectBinanceHistoryBars,
} from '../binance/direct-browser-fallback';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import type { ChartTimeframe } from '../../components/terminal/types';
import { TIMEFRAME_SECONDS } from '../../components/terminal/types';
import type { ReplaySpeedMultiplier } from './replay-clock';
import {
    buildCausalCandlesAtCursor,
    buildReplayFeedCoverage,
    type ReplayFeedCoverage,
    type ReplayPrecisionMode,
} from './historical-replay-engine';

export const DEFAULT_REPLAY_CURSOR_MS = Date.UTC(2025, 0, 15, 10, 7, 0); // 2025-01-15T10:07:00Z
export const REPLAY_STORAGE_KEY = 'btc-terminal-replay-v1';

const TIMEFRAME_TO_BINANCE_INTERVAL: Record<ChartTimeframe, BinanceInterval> = {
    '1m': '1m',
    '5m': '5m',
    '15m': '15m',
    '1H': '1h',
    '4H': '4h',
    '1D': '1d',
};

interface HistoryApiPayload {
    candles?: BinanceMarketBar[];
}

interface AggTradesApiPayload {
    trades?: ClassifiedTradeV1[];
}

async function loadHistoricalBars(
    venue: MarketVenue,
    interval: BinanceInterval,
    limit: number,
    options: { startTime?: number; endTime?: number },
): Promise<BinanceMarketBar[]> {
    const query = new URLSearchParams({
        venue,
        interval,
        limit: String(limit),
    });
    if (options.startTime !== undefined) query.set('startTime', String(options.startTime));
    if (options.endTime !== undefined) query.set('endTime', String(options.endTime));

    try {
        const res = await fetch(`/api/binance/history?${query}`, { cache: 'no-store' });
        if (res.ok) {
            const payload = (await res.json()) as HistoryApiPayload;
            if (Array.isArray(payload.candles) && payload.candles.length > 0) {
                return payload.candles;
            }
        }
    } catch {
        // Fall through to direct browser Binance venue fallback
    }
    return fetchDirectBinanceHistoryBars(interval, limit, options.endTime ?? Date.now(), venue, undefined, options.startTime);
}

async function loadHistoricalTradesChunk(
    venue: MarketVenue,
    startTime: number,
    endTime: number,
): Promise<ClassifiedTradeV1[]> {
    const boundedEnd = Math.min(endTime, startTime + 55 * 60_000);
    const query = new URLSearchParams({
        venue,
        startTime: String(startTime),
        endTime: String(boundedEnd),
        limit: '1000',
        maxChunks: '3',
    });
    try {
        const res = await fetch(`/api/binance/agg-trades?${query}`, { cache: 'no-store' });
        if (res.ok) {
            const payload = (await res.json()) as AggTradesApiPayload;
            if (Array.isArray(payload.trades)) {
                return payload.trades;
            }
        }
    } catch {
        // Fall through to direct browser Binance fallback
    }
    return fetchDirectBinanceHistoricalAggTrades(startTime, boundedEnd, 1_000, venue);
}

function mergeBars(existing: BinanceMarketBar[], incoming: BinanceMarketBar[]): BinanceMarketBar[] {
    const map = new Map<number, BinanceMarketBar>();
    for (const bar of existing) map.set(bar.time, bar);
    for (const bar of incoming) map.set(bar.time, bar);
    return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

function mergeTrades(existing: ClassifiedTradeV1[], incoming: ClassifiedTradeV1[]): ClassifiedTradeV1[] {
    const map = new Map<number, ClassifiedTradeV1>();
    for (const t of existing) map.set(t.aggregateTradeId, t);
    for (const t of incoming) map.set(t.aggregateTradeId, t);
    return Array.from(map.values()).sort(
        (a, b) => a.tradeTime - b.tradeTime || a.aggregateTradeId - b.aggregateTradeId,
    );
}

function createSessionId(startTimeMs: number, attemptNumber: number): string {
    const iso = new Date(startTimeMs).toISOString().slice(0, 16).replace(/[:T]/g, '-');
    return `replay-${iso}-a${attemptNumber}`;
}

export interface ReplayStoreState {
    replayActive: boolean;
    isPlaying: boolean;
    speed: ReplaySpeedMultiplier;
    cursorTimeMs: number;
    startTimeMs: number;
    precisionMode: ReplayPrecisionMode;
    preferredPrecision: ReplayPrecisionMode;
    pickStartBarMode: boolean;
    venue: MarketVenue;
    attemptNumber: number;
    sessionId: string;
    loading: boolean;
    error: string | null;
    base1mBars: BinanceMarketBar[];
    tfContextBars: Partial<Record<ChartTimeframe, BinanceMarketBar[]>>;
    trades: ClassifiedTradeV1[];
    tradeWindowStartMs: number | null;
    tradeWindowEndMs: number | null;
    coverage: ReplayFeedCoverage;

    enterReplay: (options?: { targetTimeMs?: number; venue?: MarketVenue; timeframe?: ChartTimeframe }) => Promise<void>;
    exitReplay: () => void;
    play: () => void;
    pause: () => void;
    togglePlay: () => void;
    setSpeed: (speed: ReplaySpeedMultiplier) => void;
    setPreferredPrecision: (mode: ReplayPrecisionMode) => void;
    setPickStartBarMode: (active: boolean) => void;
    seekTo: (targetTimeMs: number, options?: { hasTradesInCurrentSession?: boolean; venue?: MarketVenue; timeframe?: ChartTimeframe }) => Promise<void>;
    tickAdvance: (timeframe: ChartTimeframe) => void;
    stepOneBar: (timeframe: ChartTimeframe) => void;
    stepOneMinute: () => void;
    ensureTimeframeContext: (timeframe: ChartTimeframe, venue?: MarketVenue) => Promise<void>;
    hydrateDatasetForCursor: (targetMs: number, venue: MarketVenue, timeframe: ChartTimeframe) => Promise<void>;
    getCausalBars: (timeframe: ChartTimeframe) => BinanceMarketBar[];
}

export const useReplayStore = create<ReplayStoreState>()(
    persist(
        (set, get) => ({
            replayActive: false,
            isPlaying: false,
            speed: 1,
            cursorTimeMs: DEFAULT_REPLAY_CURSOR_MS,
            startTimeMs: DEFAULT_REPLAY_CURSOR_MS,
            precisionMode: 'BAR_ONLY',
            preferredPrecision: 'TRADE',
            pickStartBarMode: false,
            venue: 'BINANCE_PERP',
            attemptNumber: 1,
            sessionId: createSessionId(DEFAULT_REPLAY_CURSOR_MS, 1),
            loading: false,
            error: null,
            base1mBars: [],
            tfContextBars: {},
            trades: [],
            tradeWindowStartMs: null,
            tradeWindowEndMs: null,
            coverage: buildReplayFeedCoverage({
                venue: 'BINANCE_PERP',
                base1mBars: [],
                trades: [],
                tradeWindowStartMs: null,
                tradeWindowEndMs: null,
                precisionMode: 'BAR_ONLY',
            }),

            enterReplay: async (options) => {
                const state = get();
                const venue = options?.venue ?? state.venue;
                const timeframe = options?.timeframe ?? '15m';
                const targetMs = options?.targetTimeMs ?? state.cursorTimeMs ?? DEFAULT_REPLAY_CURSOR_MS;
                const startChanged = Math.abs(targetMs - state.startTimeMs) > 60_000;
                const nextAttempt = startChanged ? state.attemptNumber + 1 : state.attemptNumber;
                set({
                    replayActive: true,
                    isPlaying: false,
                    pickStartBarMode: false,
                    venue,
                    cursorTimeMs: targetMs,
                    startTimeMs: startChanged ? targetMs : state.startTimeMs,
                    attemptNumber: nextAttempt,
                    sessionId: startChanged ? createSessionId(targetMs, nextAttempt) : state.sessionId,
                    error: null,
                });
                await get().hydrateDatasetForCursor(targetMs, venue, timeframe);
            },

            exitReplay: () => {
                set({
                    replayActive: false,
                    isPlaying: false,
                    pickStartBarMode: false,
                });
            },

            play: () => set({ isPlaying: true, pickStartBarMode: false }),
            pause: () => set({ isPlaying: false }),
            togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying, pickStartBarMode: false })),
            setSpeed: (speed) => set({ speed }),
            setPreferredPrecision: (mode) => {
                set((s) => {
                    const effectivePrecision: ReplayPrecisionMode =
                        mode === 'TRADE' && s.trades.length > 0 ? 'TRADE' : 'BAR_ONLY';
                    return {
                        preferredPrecision: mode,
                        precisionMode: effectivePrecision,
                        coverage: buildReplayFeedCoverage({
                            venue: s.venue,
                            base1mBars: s.base1mBars,
                            trades: s.trades,
                            tradeWindowStartMs: s.tradeWindowStartMs,
                            tradeWindowEndMs: s.tradeWindowEndMs,
                            precisionMode: effectivePrecision,
                        }),
                    };
                });
            },
            setPickStartBarMode: (active) => set({ pickStartBarMode: active }),

            seekTo: async (targetTimeMs, options) => {
                const state = get();
                const boundedMs = Math.max(Date.UTC(2020, 0, 1), Math.min(Date.now() - 60_000, Math.floor(targetTimeMs)));
                const isBackwardSeek = boundedMs < state.cursorTimeMs;
                const newAttempt = isBackwardSeek && options?.hasTradesInCurrentSession;
                const nextAttemptNumber = newAttempt ? state.attemptNumber + 1 : state.attemptNumber;
                const nextSessionId = newAttempt
                    ? createSessionId(boundedMs, nextAttemptNumber)
                    : state.sessionId;
                const venue = options?.venue ?? state.venue;
                const timeframe = options?.timeframe ?? '15m';

                set({
                    replayActive: true,
                    isPlaying: false,
                    pickStartBarMode: false,
                    cursorTimeMs: boundedMs,
                    attemptNumber: nextAttemptNumber,
                    sessionId: nextSessionId,
                    error: null,
                });

                const first1mMs = state.base1mBars.length ? state.base1mBars[0].time * 1000 : Infinity;
                const last1mMs = state.base1mBars.length ? state.base1mBars[state.base1mBars.length - 1].closeTime : -Infinity;
                const needsBars =
                    state.venue !== venue ||
                    boundedMs < first1mMs + 90 * 60_000 ||
                    boundedMs > last1mMs - 90 * 60_000;
                const needsTrades =
                    state.preferredPrecision === 'TRADE' &&
                    (state.venue !== venue ||
                        state.tradeWindowStartMs === null ||
                        state.tradeWindowEndMs === null ||
                        boundedMs < state.tradeWindowStartMs ||
                        boundedMs > state.tradeWindowEndMs);

                if (needsBars || needsTrades) {
                    await get().hydrateDatasetForCursor(boundedMs, venue, timeframe);
                }
            },

            tickAdvance: (timeframe) => {
                const s = get();
                if (!s.replayActive || !s.isPlaying) return;
                // Advance causal simulation deterministically per tick: 15s at 1x per 500ms tick -> 30s simulated per real second at 1x, scaling proportionally up to 10x.
                const stepMs = Math.max(1_000, Math.round(15_000 * s.speed));
                const nextCursorMs = s.cursorTimeMs + stepMs;
                const lastBarCloseMs = s.base1mBars.length > 0 ? s.base1mBars[s.base1mBars.length - 1].closeTime : 0;
                const clampedMs = lastBarCloseMs > 0 ? Math.min(nextCursorMs, lastBarCloseMs) : nextCursorMs;

                set({ cursorTimeMs: clampedMs });

                // Prefetch ahead when within 12 minutes of end of loaded trade window or 60m of 1m bars
                if (
                    s.preferredPrecision === 'TRADE' &&
                    s.tradeWindowEndMs !== null &&
                    clampedMs > s.tradeWindowEndMs - 8 * 60_000 &&
                    !s.loading
                ) {
                    void get().hydrateDatasetForCursor(clampedMs + 15 * 60_000, s.venue, timeframe);
                }
                if (lastBarCloseMs > 0 && clampedMs >= lastBarCloseMs) {
                    set({ isPlaying: false });
                }
            },

            stepOneBar: (timeframe) => {
                const s = get();
                const tfMs = TIMEFRAME_SECONDS[timeframe] * 1000;
                const currentBucket = Math.floor(s.cursorTimeMs / tfMs) * tfMs;
                const nextBarOpenMs = currentBucket + tfMs;
                const lastBarCloseMs = s.base1mBars.length > 0 ? s.base1mBars[s.base1mBars.length - 1].closeTime : Infinity;
                const nextCursor = Math.min(nextBarOpenMs, lastBarCloseMs);
                set({ isPlaying: false, cursorTimeMs: nextCursor });
                if (nextCursor > (s.tradeWindowEndMs ?? 0) - 5 * 60_000 && !s.loading) {
                    void get().hydrateDatasetForCursor(nextCursor, s.venue, timeframe);
                }
            },

            stepOneMinute: () => {
                const s = get();
                const nextOpen = Math.floor(s.cursorTimeMs / 60_000) * 60_000 + 60_000;
                const lastBarCloseMs = s.base1mBars.length > 0 ? s.base1mBars[s.base1mBars.length - 1].closeTime : Infinity;
                set({ isPlaying: false, cursorTimeMs: Math.min(nextOpen, lastBarCloseMs) });
            },

            ensureTimeframeContext: async (timeframe, venueOverride) => {
                const s = get();
                const venue = venueOverride ?? s.venue;
                if (timeframe === '1m') return;
                const existing = s.tfContextBars[timeframe];
                const earliestNeededSec = Math.floor(s.cursorTimeMs / 1000) - TIMEFRAME_SECONDS[timeframe] * 120;
                if (existing && existing.length >= 120 && existing[0].time <= earliestNeededSec && s.venue === venue) {
                    return;
                }
                const tfInterval = TIMEFRAME_TO_BINANCE_INTERVAL[timeframe];
                const tfMs = TIMEFRAME_SECONDS[timeframe] * 1000;
                try {
                    const contextBars = await loadHistoricalBars(venue, tfInterval, 300, {
                        endTime: s.cursorTimeMs + 4 * tfMs,
                    });
                    set((curr) => ({
                        tfContextBars: {
                            ...curr.tfContextBars,
                            [timeframe]: mergeBars(curr.tfContextBars[timeframe] ?? [], contextBars),
                        },
                    }));
                } catch {
                    // Non-fatal: causal 1m aggregation still works cleanly
                }
            },

            hydrateDatasetForCursor: async (targetMs, venue, timeframe) => {
                set({ loading: true, error: null });
                const start1mMs = targetMs - 480 * 60_000; // 8h lookback before cursor + ~8.6h ahead
                const tfInterval = TIMEFRAME_TO_BINANCE_INTERVAL[timeframe];
                const tfMs = TIMEFRAME_SECONDS[timeframe] * 1000;
                const tradeStartMs = Math.floor(targetMs / 60_000) * 60_000;
                const tradeEndMs = tradeStartMs + 5 * 60_000;
                const aggTradesAvailableForWindow =
                    venue === 'BINANCE_SPOT' || tradeStartMs >= Date.now() - 47 * 3_600_000;

                try {
                    const [bars1m, tfBars, chunkTrades] = await Promise.all([
                        loadHistoricalBars(venue, '1m', 1_000, { startTime: start1mMs }),
                        timeframe === '1m'
                            ? Promise.resolve<BinanceMarketBar[]>([])
                            : loadHistoricalBars(venue, tfInterval, 300, { endTime: targetMs + 6 * tfMs }),
                        get().preferredPrecision === 'TRADE' && aggTradesAvailableForWindow
                            ? loadHistoricalTradesChunk(venue, tradeStartMs, tradeEndMs).catch(() => [])
                            : Promise.resolve<ClassifiedTradeV1[]>([]),
                    ]);

                    set((curr) => {
                        const resetCache = curr.venue !== venue;
                        const next1m = mergeBars(resetCache ? [] : curr.base1mBars, bars1m);
                        const nextTrades = mergeTrades(resetCache ? [] : curr.trades, chunkTrades);
                        const nextTfContext = resetCache ? {} : { ...curr.tfContextBars };
                        if (timeframe !== '1m' && tfBars.length > 0) {
                            nextTfContext[timeframe] = mergeBars(nextTfContext[timeframe] ?? [], tfBars);
                        }
                        const effectivePrecision: ReplayPrecisionMode =
                            curr.preferredPrecision === 'TRADE' && nextTrades.length > 0 ? 'TRADE' : 'BAR_ONLY';
                        const coveredEnd =
                            chunkTrades.length >= 2_900
                                ? chunkTrades[chunkTrades.length - 1].tradeTime
                                : chunkTrades.length > 0
                                  ? tradeEndMs
                                  : null;
                        const nextTradeWinStart =
                            coveredEnd !== null
                                ? Math.min(curr.tradeWindowStartMs ?? tradeStartMs, tradeStartMs)
                                : curr.tradeWindowStartMs;
                        const nextTradeWinEnd =
                            coveredEnd !== null
                                ? Math.max(curr.tradeWindowEndMs ?? coveredEnd, coveredEnd)
                                : curr.tradeWindowEndMs;

                        return {
                            venue,
                            loading: false,
                            error: next1m.length === 0 ? 'No historical candles returned for selected date/venue' : null,
                            base1mBars: next1m,
                            tfContextBars: nextTfContext,
                            trades: nextTrades,
                            tradeWindowStartMs: nextTradeWinStart,
                            tradeWindowEndMs: nextTradeWinEnd,
                            precisionMode: effectivePrecision,
                            coverage: buildReplayFeedCoverage({
                                venue,
                                base1mBars: next1m,
                                trades: nextTrades,
                                tradeWindowStartMs: nextTradeWinStart,
                                tradeWindowEndMs: nextTradeWinEnd,
                                precisionMode: effectivePrecision,
                            }),
                        };
                    });
                } catch (err) {
                    set({
                        loading: false,
                        error: err instanceof Error ? err.message : 'Historical replay fetch failed',
                    });
                }
            },

            getCausalBars: (timeframe) => {
                const s = get();
                return buildCausalCandlesAtCursor({
                    base1mBars: s.base1mBars,
                    baseTimeframeBars: s.tfContextBars[timeframe] ?? [],
                    trades: s.trades,
                    timeframe,
                    cursorTimeMs: s.cursorTimeMs,
                    precisionMode: s.precisionMode,
                });
            },
        }),
        {
            name: REPLAY_STORAGE_KEY,
            storage: createJSONStorage(() => localStorage),
            partialize: (state) => ({
                replayActive: state.replayActive,
                speed: state.speed,
                cursorTimeMs: state.cursorTimeMs,
                startTimeMs: state.startTimeMs,
                preferredPrecision: state.preferredPrecision,
                venue: state.venue,
                attemptNumber: state.attemptNumber,
                sessionId: state.sessionId,
            }),
            onRehydrateStorage: () => (state) => {
                if (state) {
                    // Always restore PAUSED on page reload so user inspects exact moment before resuming
                    state.isPlaying = false;
                    state.pickStartBarMode = false;
                }
            },
        },
    ),
);
