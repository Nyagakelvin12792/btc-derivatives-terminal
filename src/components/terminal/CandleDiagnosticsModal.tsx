'use client';

import React, { useMemo, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import {
    compareBarAgainstReference,
    inspectSingleBarIntegrity,
    type ReferenceComparisonResult,
} from '../../lib/binance/candle-diagnostics';
import type { BinanceMarketFeed } from '../../lib/binance/use-market-feed';
import { getVenueDisplayLabel, getVenueTickSize, type BinanceHistorySnapshot } from '../../lib/binance/types';
import type { DataIntegritySourceV1 } from '../../lib/orderflow/contracts';
import DataIntegrityStrip from './DataIntegrityStrip';
import type { ChartTimeframe } from './types';

export interface CandleDiagnosticsModalProps {
    open: boolean;
    onClose: () => void;
    marketFeed: BinanceMarketFeed;
    timeframe: ChartTimeframe;
    integrityDomains?: DataIntegritySourceV1[];
}

export default function CandleDiagnosticsModal({
    open,
    onClose,
    marketFeed,
    timeframe,
    integrityDomains = [],
}: CandleDiagnosticsModalProps) {
    const [selectedBarTime, setSelectedBarTime] = useState<number | null>(null);
    const [comparing, setComparing] = useState(false);
    const [comparison, setComparison] = useState<ReferenceComparisonResult | null>(null);
    const [compareError, setCompareError] = useState<string | null>(null);

    const recentBars = useMemo(() => marketFeed.candles.slice(-24).reverse(), [marketFeed.candles]);
    const activeBar = useMemo(() => {
        if (!marketFeed.candles.length) return null;
        if (selectedBarTime !== null) {
            return marketFeed.candles.find((b) => b.time === selectedBarTime) ?? marketFeed.candles[marketFeed.candles.length - 1];
        }
        return marketFeed.candles[marketFeed.candles.length - 1];
    }, [marketFeed.candles, selectedBarTime]);

    const barReport = useMemo(() => {
        if (!activeBar) return null;
        return inspectSingleBarIntegrity(marketFeed.candles, activeBar.time, marketFeed.diagnostics.interval);
    }, [activeBar, marketFeed.candles, marketFeed.diagnostics.interval]);

    const runLiveReferenceComparison = async () => {
        if (!activeBar) return;
        setComparing(true);
        setCompareError(null);
        try {
            const endTimeMs = (activeBar.closeTime > 1e11 ? activeBar.closeTime : activeBar.time * 1_000) + 1_000;
            const res = await fetch(
                `/api/binance/history?interval=${marketFeed.diagnostics.interval}&limit=5&endTime=${endTimeMs}&venue=BINANCE_PERP`,
                { cache: 'no-store' },
            );
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const json = (await res.json()) as BinanceHistorySnapshot;
            const match = json.candles.find((c) => c.time === activeBar.time) ?? json.candles[json.candles.length - 1];
            if (!match) throw new Error('No matching reference candle returned');
            setComparison(compareBarAgainstReference(activeBar, match, 'BINANCE_PERP'));
        } catch (err) {
            setCompareError(err instanceof Error ? err.message : 'Reference comparison failed');
        } finally {
            setComparing(false);
        }
    };

    if (!open) return null;
    const diag = marketFeed.diagnostics;
    const tickSize = getVenueTickSize(marketFeed.venue);

    return (
        <div
            data-testid="candle-diagnostics-modal"
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-3"
            onClick={onClose}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-2xl rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs text-[var(--text-primary)] shadow-2xl"
            >
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                    <div>
                        <h2 className="text-sm font-semibold">Candle Integrity, Gap & Latency Diagnostics</h2>
                        <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                            Active Feed: {getVenueDisplayLabel(marketFeed.venue)} · Last-Traded Price · Standard OHLC · Tick ${tickSize}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        aria-label="Close Candle Diagnostics"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 tabular-nums">
                    <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2">
                        <div className="text-[11px] text-[var(--text-secondary)]">Loaded Bars ({timeframe})</div>
                        <div className="mt-1 text-sm font-semibold">{diag.totalBars.toLocaleString()}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">Misaligned: {diag.misalignedCount}</div>
                    </div>
                    <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2">
                        <div className="text-[11px] text-[var(--text-secondary)]">Gap Windows</div>
                        <div className="mt-1 text-sm font-semibold">{diag.gapWindows.length}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">Recent 300-bar gaps: {diag.recentMissingGapCount}</div>
                    </div>
                    <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2">
                        <div className="text-[11px] text-[var(--text-secondary)]">WS Feed Latency</div>
                        <div className="mt-1 text-sm font-semibold">{marketFeed.latencyMs !== null ? `${marketFeed.latencyMs} ms` : '—'}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">State: {marketFeed.state}</div>
                    </div>
                    <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2">
                        <div className="text-[11px] text-[var(--text-secondary)]">Arrival → Render</div>
                        <div className="mt-1 text-sm font-semibold">
                            {diag.renderLatency.p50Ms !== null ? `p50 ${diag.renderLatency.p50Ms}ms` : '—'}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                            {diag.renderLatency.p95Ms !== null ? `p95 ${diag.renderLatency.p95Ms}ms (${diag.renderLatency.sampleCount})` : 'Awaiting WS frames'}
                        </div>
                    </div>
                </div>

                {/* Selected Bar Selector & OHLCV Diagnostic */}
                <div className="mt-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 tabular-nums">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-[12px]">
                            <span className="text-[var(--text-secondary)]">Inspect Bar (UTC):</span>
                            <select
                                value={activeBar?.time ?? ''}
                                onChange={(e) => {
                                    setSelectedBarTime(Number(e.target.value));
                                    setComparison(null);
                                }}
                                className="h-7 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs"
                            >
                                {recentBars.map((b) => (
                                    <option key={b.time} value={b.time}>
                                        {new Date(b.time * 1_000).toISOString().replace('.000Z', 'Z')} (C: {b.close.toFixed(1)})
                                    </option>
                                ))}
                            </select>
                        </label>
                        <button
                            type="button"
                            data-testid="compare-perp-reference-btn"
                            onClick={runLiveReferenceComparison}
                            disabled={comparing || !activeBar}
                            className="inline-flex h-7 items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 text-[12px] font-medium hover:bg-[var(--bg-hover)] disabled:opacity-50"
                        >
                            <RefreshCw className={`h-3.5 w-3.5 ${comparing ? 'animate-spin' : ''}`} />
                            Compare vs Binance Perp REST
                        </button>
                    </div>

                    {barReport && activeBar && (
                        <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] sm:grid-cols-3">
                            <div>O: <b>{activeBar.open.toFixed(1)}</b></div>
                            <div>H: <b>{activeBar.high.toFixed(1)}</b></div>
                            <div>L: <b>{activeBar.low.toFixed(1)}</b></div>
                            <div>C: <b>{activeBar.close.toFixed(1)}</b></div>
                            <div>Vol: <b>{activeBar.volume.toFixed(2)} BTC</b></div>
                            <div>Status: <b>{barReport.classification}</b></div>
                        </div>
                    )}

                    {comparison && (
                        <div className="mt-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 text-[12px]">
                            <div className="font-semibold">
                                Binance BTCUSDT Perp Reference Check ({comparison.withinOneTick ? 'Exact / Within 1 Tick' : `Drift $${comparison.maxPriceDiffUsd.toFixed(2)}`})
                            </div>
                            <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-[var(--text-secondary)]">
                                <span>ΔOpen: {comparison.openDiffUsd.toFixed(2)}</span>
                                <span>ΔHigh: {comparison.highDiffUsd.toFixed(2)}</span>
                                <span>ΔLow: {comparison.lowDiffUsd.toFixed(2)}</span>
                                <span>ΔClose: {comparison.closeDiffUsd.toFixed(2)}</span>
                                <span>ΔVol: {comparison.volumeDiffBtc.toFixed(4)} BTC</span>
                            </div>
                        </div>
                    )}
                    {compareError && (
                        <div className="mt-2 text-[12px] text-[var(--bear)]">{compareError}</div>
                    )}
                </div>

                {integrityDomains.length > 0 && (
                    <div className="mt-3 overflow-hidden rounded border border-[var(--border-subtle)]">
                        <DataIntegrityStrip domains={integrityDomains} />
                    </div>
                )}

                {diag.gapWindows.length > 0 ? (
                    <div className="mt-3 max-h-28 overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 text-[11px] tabular-nums">
                        <div className="font-semibold text-[var(--text-secondary)]">Preserved Gap Windows (genuine gaps never synthesized)</div>
                        {diag.gapWindows.slice(-6).map((w, i) => (
                            <div key={i} className="mt-1 flex justify-between">
                                <span>
                                    {new Date(w.afterTimeSec * 1_000).toISOString().slice(0, 16)}Z →{' '}
                                    {new Date(w.beforeTimeSec * 1_000).toISOString().slice(0, 16)}Z
                                </span>
                                <span className="text-[var(--gold)]">
                                    {w.missingBars} bar(s) · {w.classification}
                                </span>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="mt-2 text-[12px] text-[var(--bull)]">
                        Contiguous candle grid verified: zero missing buckets across {diag.totalBars.toLocaleString()} {timeframe} bars.
                    </div>
                )}
            </div>
        </div>
    );
}
