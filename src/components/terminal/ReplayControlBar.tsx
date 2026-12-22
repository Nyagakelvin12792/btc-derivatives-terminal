'use client';

import React, { useMemo, useState } from 'react';
import { Bookmark, CalendarClock, Crosshair, Pause, Play, RotateCcw, SkipForward, StepForward, X } from 'lucide-react';
import type { MarketVenue } from '../../lib/binance/types';
import { getVenueDisplayLabel } from '../../lib/binance/types';
import type { ReplaySpeedMultiplier } from '../../lib/replay/replay-clock';
import { DEFAULT_REPLAY_CURSOR_MS, useReplayStore } from '../../lib/replay/use-replay-store';
import type { ChartTimeframe } from './types';

const REPLAY_SPEEDS: ReplaySpeedMultiplier[] = [0.5, 1, 2, 4, 10];

interface ReplayControlBarProps {
    theme: 'dark' | 'light';
    venue: MarketVenue;
    timeframe: ChartTimeframe;
    hasTradesInCurrentSession: boolean;
    onSeekCompleted?: (targetMs: number) => void;
    onStepCompleted?: () => void;
    onExitReplay: () => void;
}

function toUtcDateTimeLocalValue(timestampMs: number): string {
    return new Date(timestampMs).toISOString().slice(0, 16);
}

export default function ReplayControlBar({
    theme,
    venue,
    timeframe,
    hasTradesInCurrentSession,
    onSeekCompleted,
    onStepCompleted,
    onExitReplay,
}: ReplayControlBarProps) {
    const isLight = theme === 'light';
    const replayActive = useReplayStore((s) => s.replayActive);
    const isPlaying = useReplayStore((s) => s.isPlaying);
    const speed = useReplayStore((s) => s.speed);
    const cursorTimeMs = useReplayStore((s) => s.cursorTimeMs);
    const precisionMode = useReplayStore((s) => s.precisionMode);
    const pickStartBarMode = useReplayStore((s) => s.pickStartBarMode);
    const attemptNumber = useReplayStore((s) => s.attemptNumber);
    const sessionId = useReplayStore((s) => s.sessionId);
    const loading = useReplayStore((s) => s.loading);
    const error = useReplayStore((s) => s.error);
    const coverage = useReplayStore((s) => s.coverage);
    const bookmarks = useReplayStore((s) => s.bookmarks);

    const togglePlay = useReplayStore((s) => s.togglePlay);
    const setSpeed = useReplayStore((s) => s.setSpeed);
    const setPickStartBarMode = useReplayStore((s) => s.setPickStartBarMode);
    const seekTo = useReplayStore((s) => s.seekTo);
    const stepOneBar = useReplayStore((s) => s.stepOneBar);
    const stepOneMinute = useReplayStore((s) => s.stepOneMinute);
    const addBookmark = useReplayStore((s) => s.addBookmark);
    const removeBookmark = useReplayStore((s) => s.removeBookmark);

    const [dateDraft, setDateDraft] = useState<string>(() => toUtcDateTimeLocalValue(cursorTimeMs));
    const [showCoverage, setShowCoverage] = useState(false);
    const [showBookmarks, setShowBookmarks] = useState(false);

    const formattedCursorUtc = useMemo(
        () => `${new Date(cursorTimeMs).toISOString().replace('T', ' ').slice(0, 19)} UTC`,
        [cursorTimeMs],
    );

    if (!replayActive) return null;

    const handleGoToDate = async (targetIsoOrMs?: number) => {
        let targetMs = targetIsoOrMs;
        if (targetMs === undefined) {
            const normalized = dateDraft.endsWith('Z') ? dateDraft : `${dateDraft}:00.000Z`;
            const parsed = Date.parse(normalized);
            if (!Number.isFinite(parsed)) return;
            targetMs = parsed;
        } else {
            setDateDraft(toUtcDateTimeLocalValue(targetMs));
        }
        await seekTo(targetMs, { hasTradesInCurrentSession, venue, timeframe });
        onSeekCompleted?.(targetMs);
    };

    return (
        <div
            data-testid="replay-control-bar"
            className={`relative z-30 flex flex-wrap items-center gap-1.5 border-b px-2.5 py-1.5 font-sans text-[12px] ${
                isLight
                    ? 'border-amber-300/80 bg-amber-50/95 text-slate-900'
                    : 'border-amber-500/35 bg-[#15120a] text-[#EAECEF]'
            }`}
        >
            <div className="flex items-center gap-1.5">
                <span
                    data-testid="replay-status-pill"
                    className={`rounded px-1.5 py-0.5 text-[11px] font-semibold tracking-wide ${
                        isPlaying
                            ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                            : 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                    }`}
                >
                    {isPlaying ? 'REPLAY LIVE' : 'REPLAY PAUSED'}
                </span>
                <span className="tabular-nums font-medium text-[12px]" data-testid="replay-cursor-utc">
                    {formattedCursorUtc}
                </span>
                <span className="text-[11px] text-[#848E9C] hidden xl:inline">
                    {getVenueDisplayLabel(venue)} · Attempt #{attemptNumber} ({sessionId})
                </span>
            </div>

            <div className="flex items-center gap-1 ml-1">
                <CalendarClock className="h-3.5 w-3.5 text-amber-400" />
                <input
                    type="datetime-local"
                    aria-label="Replay UTC date and time"
                    data-testid="replay-datetime-input"
                    value={dateDraft}
                    onChange={(e) => setDateDraft(e.target.value)}
                    className={`h-7 rounded border px-1.5 text-[12px] tabular-nums ${
                        isLight
                            ? 'border-slate-300 bg-white text-slate-900'
                            : 'border-[#2B3139] bg-[#0B0E11] text-[#EAECEF]'
                    }`}
                />
                <button
                    type="button"
                    data-testid="replay-jump-date-button"
                    onClick={() => void handleGoToDate()}
                    disabled={loading}
                    className="h-7 rounded border border-amber-500/40 bg-amber-500/15 px-2 text-[12px] font-medium text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                >
                    Go UTC
                </button>
                <button
                    type="button"
                    data-testid="replay-preset-jan15-button"
                    onClick={() => void handleGoToDate(DEFAULT_REPLAY_CURSOR_MS)}
                    disabled={loading}
                    title="Jump to 15 January 2025, 10:07 UTC"
                    className={`h-7 rounded border px-2 text-[12px] font-medium ${
                        isLight
                            ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            : 'border-[#2B3139] bg-[#181A20] text-[#EAECEF] hover:border-amber-500/40'
                    }`}
                >
                    Jan 15 &apos;25 10:07
                </button>
                <button
                    type="button"
                    data-testid="replay-pick-bar-button"
                    aria-pressed={pickStartBarMode}
                    onClick={() => setPickStartBarMode(!pickStartBarMode)}
                    title="Click any visible bar on the chart to jump Replay cursor to that timestamp"
                    className={`h-7 flex items-center gap-1 rounded border px-2 text-[12px] font-medium ${
                        pickStartBarMode
                            ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                            : isLight
                              ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                              : 'border-[#2B3139] bg-[#181A20] text-[#B7BDC6] hover:text-white'
                    }`}
                >
                    <Crosshair className="h-3.5 w-3.5" />
                    Pick Start Bar
                </button>
            </div>

            <div className="flex items-center gap-1 ml-1">
                <button
                    type="button"
                    data-testid="replay-play-pause-button"
                    onClick={togglePlay}
                    className={`h-7 flex items-center gap-1 rounded px-2.5 text-[12px] font-semibold ${
                        isPlaying
                            ? 'bg-amber-500 text-black hover:bg-amber-400'
                            : 'bg-emerald-500 text-black hover:bg-emerald-400'
                    }`}
                >
                    {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {isPlaying ? 'Pause' : 'Play'}
                </button>
                <button
                    type="button"
                    data-testid="replay-step-1m-button"
                    onClick={() => {
                        stepOneMinute();
                        onStepCompleted?.();
                    }}
                    title="Step forward 1m"
                    className={`h-7 flex items-center gap-1 rounded border px-2 text-[12px] font-medium ${
                        isLight
                            ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            : 'border-[#2B3139] bg-[#181A20] text-[#EAECEF] hover:border-slate-500'
                    }`}
                >
                    <StepForward className="h-3.5 w-3.5" />
                    +1m
                </button>
                <button
                    type="button"
                    data-testid="replay-step-bar-button"
                    onClick={() => {
                        stepOneBar(timeframe);
                        onStepCompleted?.();
                    }}
                    title={`Step forward one ${timeframe} candle`}
                    className={`h-7 flex items-center gap-1 rounded border px-2 text-[12px] font-medium ${
                        isLight
                            ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            : 'border-[#2B3139] bg-[#181A20] text-[#EAECEF] hover:border-slate-500'
                    }`}
                >
                    <SkipForward className="h-3.5 w-3.5" />
                    +{timeframe}
                </button>
            </div>

            <div className="flex items-center gap-0.5 rounded border border-[#2B3139]/70 bg-[#0B0E11]/60 p-0.5">
                {REPLAY_SPEEDS.map((spd) => (
                    <button
                        key={spd}
                        type="button"
                        data-testid={`replay-speed-${spd}`}
                        onClick={() => setSpeed(spd)}
                        className={`rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                            speed === spd
                                ? 'bg-amber-500 text-black'
                                : 'text-[#848E9C] hover:text-white'
                        }`}
                    >
                        {spd}x
                    </button>
                ))}
            </div>

            <div className="relative ml-auto flex items-center gap-1.5">
                <button
                    type="button"
                    data-testid="replay-add-bookmark-button"
                    onClick={() => addBookmark()}
                    title="Bookmark current UTC replay cursor"
                    className={`h-7 flex items-center gap-1 rounded border px-2 text-[11px] font-medium ${
                        isLight
                            ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            : 'border-[#2B3139] bg-[#181A20] text-[#EAECEF] hover:border-amber-500/40'
                    }`}
                >
                    <Bookmark className="h-3 w-3" />
                    Bookmark
                </button>
                {bookmarks.length > 0 && (
                    <button
                        type="button"
                        data-testid="replay-bookmarks-toggle"
                        onClick={() => setShowBookmarks((prev) => !prev)}
                        className={`h-7 rounded border px-2 text-[11px] font-medium tabular-nums ${
                            isLight
                                ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                                : 'border-[#2B3139] bg-[#181A20] text-amber-300 hover:border-amber-500/40'
                        }`}
                    >
                        Bookmarks ({bookmarks.length})
                    </button>
                )}
                <button
                    type="button"
                    data-testid="replay-coverage-button"
                    onClick={() => setShowCoverage((prev) => !prev)}
                    className={`h-7 rounded border px-2 text-[11px] font-medium ${
                        precisionMode === 'TRADE'
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                            : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    }`}
                >
                    {loading
                        ? 'Loading replay...'
                        : precisionMode === 'TRADE'
                          ? `Trade-Level (${coverage.tradeCount})`
                          : 'Bar-Only Precision'}
                </button>

                {error && (
                    <button
                        type="button"
                        onClick={() => void handleGoToDate(cursorTimeMs)}
                        className="h-7 flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 text-[11px] text-rose-300"
                    >
                        <RotateCcw className="h-3 w-3" />
                        Retry
                    </button>
                )}

                <button
                    type="button"
                    data-testid="replay-exit-button"
                    onClick={onExitReplay}
                    className={`h-7 flex items-center gap-1 rounded border px-2 text-[12px] font-medium ${
                        isLight
                            ? 'border-slate-300 bg-white text-slate-700 hover:bg-rose-50 hover:text-rose-700'
                            : 'border-[#2B3139] bg-[#181A20] text-[#B7BDC6] hover:border-rose-500/40 hover:text-rose-300'
                    }`}
                >
                    <X className="h-3.5 w-3.5" />
                    Exit Replay
                </button>

                {showBookmarks && bookmarks.length > 0 && (
                    <div
                        data-testid="replay-bookmarks-popover"
                        className={`absolute right-20 top-8 z-50 w-72 rounded border p-2 text-[12px] shadow-xl ${
                            isLight
                                ? 'border-slate-300 bg-white text-slate-800'
                                : 'border-[#2B3139] bg-[#11161D] text-[#EAECEF]'
                        }`}
                    >
                        <div className="mb-1 flex items-center justify-between text-[11px] font-semibold">
                            <span>Saved Replay Bookmarks</span>
                            <button
                                type="button"
                                onClick={() => {
                                    const next = bookmarks.find((b) => b.timestampMs > cursorTimeMs) ?? bookmarks[0];
                                    if (next) void handleGoToDate(next.timestampMs);
                                }}
                                className="text-amber-400 hover:underline"
                            >
                                Jump next
                            </button>
                        </div>
                        <ul className="max-h-40 space-y-1 overflow-y-auto">
                            {bookmarks.map((bm) => (
                                <li
                                    key={bm.id}
                                    className="flex items-center justify-between gap-2 rounded border border-[var(--border-subtle)] px-2 py-1 text-[11px]"
                                >
                                    <button
                                        type="button"
                                        onClick={() => {
                                            void handleGoToDate(bm.timestampMs);
                                            setShowBookmarks(false);
                                        }}
                                        className="truncate text-left tabular-nums hover:text-amber-300"
                                    >
                                        {bm.label}
                                    </button>
                                    <button
                                        type="button"
                                        aria-label={`Remove bookmark ${bm.label}`}
                                        onClick={() => removeBookmark(bm.id)}
                                        className="text-[#848E9C] hover:text-rose-400"
                                    >
                                        ×
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                {showCoverage && (
                    <div
                        data-testid="replay-coverage-popover"
                        className={`absolute right-0 top-8 z-50 w-80 rounded border p-3 text-[12px] shadow-xl ${
                            isLight
                                ? 'border-slate-300 bg-white text-slate-800'
                                : 'border-[#2B3139] bg-[#11161D] text-[#EAECEF]'
                        }`}
                    >
                        <div className="font-semibold mb-1.5">Historical Feed Coverage Disclosure</div>
                        <ul className="space-y-1 text-[11px] text-[#848E9C]">
                            <li>
                                Candles: <span className="text-emerald-400 font-medium">{coverage.candleSourceLabel}</span>
                            </li>
                            <li>
                                Trades:{' '}
                                <span className={coverage.tradesAvailable ? 'text-emerald-400 font-medium' : 'text-amber-300 font-medium'}>
                                    {coverage.tradesAvailable
                                        ? `Trade-level (${coverage.tradeCount.toLocaleString()} aggTrades loaded)`
                                        : 'Bar-only OHLCV fallback (stop-first conservative rules active)'}
                                </span>
                            </li>
                            <li>
                                L2 Depth: <span className="text-amber-300">Unavailable ({coverage.depthReason})</span>
                            </li>
                            <li>
                                Options / GEX / Net Drift:{' '}
                                <span className={coverage.optionsAvailable ? 'text-emerald-400' : 'text-amber-300'}>
                                    {coverage.optionsReason}
                                </span>
                            </li>
                        </ul>
                    </div>
                )}
            </div>
        </div>
    );
}
