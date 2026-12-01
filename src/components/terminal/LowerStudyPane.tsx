'use client';

import React from 'react';
import { RotateCcw } from 'lucide-react';
import type { CvdAnchor, LiquidityLevel } from '../../lib/binance/analytics';
import type { BinanceMarketFeed } from '../../lib/binance/use-market-feed';
import { cn } from '../../lib/ui/cn';
import LiquidityPanel, { formatCompactUsd } from './LiquidityPanel';
import NetDriftPanel from './NetDriftPanel';
import type { OrderFlowStudy } from './LowerStudyDock';
import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';
import type { TrueFlowSnapshotV1 } from '../../lib/orderflow/true-flow-contracts';

export type CvdAnchorOption = 'AUTO' | CvdAnchor;
export type CvdSourceMode = 'CAPTURED' | 'HISTORICAL';

export const STUDY_PANE_MIN_HEIGHT = 156;
export const STUDY_PANE_MAX_HEIGHT = 380;
export const STUDY_PANE_DEFAULT_HEIGHT = 192;
export const STUDY_PANE_STORAGE_KEY = 'btc-terminal-study-pane-v1';

export function clampStudyPaneHeight(height: number, workspaceHeight?: number): number {
    if (!Number.isFinite(height)) return STUDY_PANE_DEFAULT_HEIGHT;
    const dynamicMax = workspaceHeight && Number.isFinite(workspaceHeight) && workspaceHeight > 360
        ? Math.max(STUDY_PANE_MIN_HEIGHT, Math.min(STUDY_PANE_MAX_HEIGHT, Math.floor(workspaceHeight - 280)))
        : STUDY_PANE_MAX_HEIGHT;
    return Math.round(Math.max(STUDY_PANE_MIN_HEIGHT, Math.min(dynamicMax, height)));
}

export function readPersistedStudyPaneHeight(workspaceHeight?: number): number {
    if (typeof window === 'undefined') return clampStudyPaneHeight(STUDY_PANE_DEFAULT_HEIGHT, workspaceHeight);
    try {
        const rawPane = window.localStorage.getItem(STUDY_PANE_STORAGE_KEY);
        if (rawPane) {
            const parsed = JSON.parse(rawPane) as { height?: unknown };
            if (typeof parsed.height === 'number' && Number.isFinite(parsed.height)) {
                return clampStudyPaneHeight(parsed.height, workspaceHeight);
            }
        }
        const rawUi = window.localStorage.getItem('btc-terminal-ui-v1');
        if (rawUi) {
            const parsedUi = JSON.parse(rawUi) as { state?: { studyPaneHeight?: unknown } };
            const candidate = parsedUi?.state?.studyPaneHeight;
            if (typeof candidate === 'number' && Number.isFinite(candidate)) {
                return clampStudyPaneHeight(candidate, workspaceHeight);
            }
        }
    } catch {
        // Ignore storage read errors and fall back to default height.
    }
    return clampStudyPaneHeight(STUDY_PANE_DEFAULT_HEIGHT, workspaceHeight);
}

export function writePersistedStudyPaneHeight(height: number): void {
    if (typeof window === 'undefined') return;
    const clamped = clampStudyPaneHeight(height);
    try {
        window.localStorage.setItem(STUDY_PANE_STORAGE_KEY, JSON.stringify({ height: clamped, version: 1 }));
        const rawUi = window.localStorage.getItem('btc-terminal-ui-v1');
        if (rawUi) {
            const parsedUi = JSON.parse(rawUi) as { state?: Record<string, unknown>; version?: number };
            if (parsedUi && typeof parsedUi === 'object') {
                parsedUi.state = { ...(parsedUi.state ?? {}), studyPaneHeight: clamped };
                window.localStorage.setItem('btc-terminal-ui-v1', JSON.stringify(parsedUi));
            }
        }
    } catch {
        // Ignore storage quota or serialization errors.
    }
}

export function BookPanel({
    marketFeed,
    dataMode = 'LIVE',
}: {
    marketFeed: BinanceMarketFeed;
    dataMode?: 'LIVE' | 'DEMO' | 'DEGRADED';
}) {
    const book = marketFeed.book;
    if (!book) {
        return (
            <div className="flex h-full min-h-0 items-center justify-center px-3 text-center text-[10px] text-[var(--text-muted)]">
                {dataMode === 'DEMO'
                    ? 'Order-book depth is unavailable in demo mode · no synthetic book is substituted'
                    : 'Waiting for validated Binance order-book depth…'}
            </div>
        );
    }
    const rows = Math.min(10, book.bids.length, book.asks.length);
    return (
        <div
            className="grid h-full min-h-0 grid-cols-2 divide-x divide-[var(--border-subtle)] overflow-y-auto font-mono text-[9px] tabular-nums"
            data-testid="book-panel"
        >
            <div className="min-h-0 overflow-y-auto p-2">
                <div className="mb-1 grid grid-cols-2 text-[var(--text-muted)]">
                    <span>▲ Bid price</span>
                    <span className="text-right">BTC / USD</span>
                </div>
                {book.bids.slice(0, rows).map((level, index) => (
                    <div key={`bid-${level.price}`} className="relative grid grid-cols-2 gap-1 py-0.5">
                        <span
                            className="absolute inset-y-0 right-0 bg-[var(--bull-soft)]"
                            style={{ width: `${Math.min(100, (level.notionalUsd / Math.max(book.bidDepthUsd, 1)) * 500)}%` }}
                        />
                        <span className="relative truncate text-[var(--bull)]">
                            {level.price.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </span>
                        <span className="relative truncate text-right text-[var(--text-primary)]">
                            {level.quantity.toFixed(index < 3 ? 5 : 4)} / ${formatCompactUsd(level.notionalUsd)}
                        </span>
                    </div>
                ))}
            </div>
            <div className="min-h-0 overflow-y-auto p-2">
                <div className="mb-1 grid grid-cols-2 text-[var(--text-muted)]">
                    <span>▼ Ask price</span>
                    <span className="text-right">BTC / USD</span>
                </div>
                {book.asks.slice(0, rows).map((level, index) => (
                    <div key={`ask-${level.price}`} className="relative grid grid-cols-2 gap-1 py-0.5">
                        <span
                            className="absolute inset-y-0 left-0 bg-[var(--bear-soft)]"
                            style={{ width: `${Math.min(100, (level.notionalUsd / Math.max(book.askDepthUsd, 1)) * 500)}%` }}
                        />
                        <span className="relative truncate text-[var(--bear)]">
                            {level.price.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </span>
                        <span className="relative truncate text-right text-[var(--text-primary)]">
                            {level.quantity.toFixed(index < 3 ? 5 : 4)} / ${formatCompactUsd(level.notionalUsd)}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}

export interface LowerStudyPaneProps {
    orderFlowPaneRef: React.RefObject<HTMLDivElement | null>;
    cvdHostRef: React.RefObject<HTMLDivElement | null>;
    deltaHostRef: React.RefObject<HTMLDivElement | null>;
    activeStudy: OrderFlowStudy;
    dataMode: 'LIVE' | 'DEMO' | 'DEGRADED';
    marketFeed: BinanceMarketFeed;
    liquidityLevels: LiquidityLevel[];
    lastCvd: number;
    lastDelta: number;
    cvdAnchor: CvdAnchorOption;
    resolvedCvdAnchor: CvdAnchor;
    cvdResetMarkers: Array<{ time: number; x: number }>;
    paneHeight: number;
    maxPaneHeight: number;
    trueFlowSnapshot?: TrueFlowSnapshotV1 | null;
    netDrift?: NetDriftSummaryV1 | null;
    netDriftLoading?: boolean;
    theme?: 'dark' | 'light';
    cvdSourceMode?: CvdSourceMode;
    onCvdSourceModeChange?: (mode: CvdSourceMode) => void;
    onCvdAnchorChange: (anchor: CvdAnchorOption) => void;
    onResizeHeight: (nextHeight: number) => void;
    onResetChartAndObjects: () => void;
}

export default function LowerStudyPane({
    orderFlowPaneRef,
    cvdHostRef,
    deltaHostRef,
    activeStudy,
    dataMode,
    marketFeed,
    liquidityLevels,
    lastCvd,
    lastDelta,
    cvdAnchor,
    resolvedCvdAnchor,
    cvdResetMarkers,
    paneHeight,
    maxPaneHeight,
    trueFlowSnapshot,
    netDrift = null,
    netDriftLoading = false,
    theme = 'dark',
    cvdSourceMode = 'HISTORICAL',
    onCvdSourceModeChange,
    onCvdAnchorChange,
    onResizeHeight,
    onResetChartAndObjects,
}: LowerStudyPaneProps) {
    const clampedHeight = clampStudyPaneHeight(paneHeight);

    function beginResizeDrag(event: React.PointerEvent<HTMLDivElement>) {
        event.preventDefault();
        const startY = event.clientY;
        const startHeight = clampedHeight;

        const handleMove = (moveEvent: PointerEvent) => {
            const deltaY = startY - moveEvent.clientY;
            onResizeHeight(startHeight + deltaY);
        };
        const handleUp = () => {
            window.removeEventListener('pointermove', handleMove);
            window.removeEventListener('pointerup', handleUp);
        };
        window.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', handleUp, { once: true });
    }

    function handleResizeKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            onResizeHeight(clampedHeight + 16);
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            onResizeHeight(clampedHeight - 16);
        }
    }

    const studyTitle = activeStudy === 'CVD'
        ? 'Cumulative Volume Delta'
        : activeStudy === 'DELTA'
            ? 'Aggressor Volume Delta'
            : activeStudy === 'NET_DRIFT'
                ? 'Live Options Net Drift'
                : activeStudy === 'BOOK'
                    ? 'BTCUSDT Order Book'
                    : 'Observed Liquidity';

    const showingCapturedCvd = activeStudy === 'CVD' && Boolean(trueFlowSnapshot) && cvdSourceMode === 'CAPTURED';

    const sourceDescription = dataMode === 'LIVE'
        ? activeStudy === 'NET_DRIFT'
            ? 'Deribit live options trades · real aggressor flow'
            : activeStudy === 'BOOK' || activeStudy === 'LIQUIDITY'
                ? 'Binance Spot L2 · top 20 depth'
                : showingCapturedCvd
                    ? 'Binance Spot aggregate trades · current continuity segment'
                    : 'Binance aggressor volume · bar precision'
        : 'demo fixture';

    return (
        <div
            id="order-flow-study-pane"
            ref={orderFlowPaneRef}
            style={{ height: clampedHeight }}
            className="relative flex shrink-0 flex-col overflow-hidden border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
            data-testid="order-flow-pane"
            data-study={activeStudy}
            data-pane-height={clampedHeight}
            data-crosshair-sync="native"
        >
            <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize lower study pane"
                aria-valuemin={STUDY_PANE_MIN_HEIGHT}
                aria-valuemax={maxPaneHeight}
                aria-valuenow={clampedHeight}
                tabIndex={0}
                data-testid="study-pane-resize-handle"
                onPointerDown={beginResizeDrag}
                onKeyDown={handleResizeKeyDown}
                className="group flex h-1.5 shrink-0 cursor-ns-resize items-center justify-center bg-[var(--bg-elevated)] outline-none hover:bg-[var(--accent)]/25 focus-visible:bg-[var(--accent)]/40"
            >
                <span className="h-0.5 w-8 rounded-full bg-[var(--border-strong)] group-hover:bg-[var(--accent)]" />
            </div>

            <div className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[9px] text-[var(--text-secondary)]">
                <div className="flex min-w-0 items-center gap-2 overflow-hidden">
                    <span className="truncate font-bold text-[var(--text-primary)]">{studyTitle}</span>
                    {activeStudy === 'CVD' && (
                        <span
                            className={cn(
                                'shrink-0 font-mono text-xs font-semibold tabular-nums',
                                lastCvd >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]',
                            )}
                        >
                            {formatCompactUsd(lastCvd)}
                        </span>
                    )}
                    {activeStudy === 'DELTA' && (
                        <span
                            className={cn(
                                'shrink-0 font-mono text-xs font-semibold tabular-nums',
                                lastDelta >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]',
                            )}
                        >
                            {formatCompactUsd(lastDelta)}
                        </span>
                    )}
                    {activeStudy === 'NET_DRIFT' && netDrift && (
                        <span
                            className={cn(
                                'shrink-0 font-mono text-xs font-semibold tabular-nums',
                                netDrift.netDriftUsd >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]',
                            )}
                        >
                            {formatCompactUsd(netDrift.netDriftUsd)}
                        </span>
                    )}
                    {activeStudy === 'CVD' && trueFlowSnapshot && onCvdSourceModeChange && (
                        <div
                            className="flex shrink-0 items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 font-mono text-[8px]"
                            role="group"
                            aria-label="CVD data source mode"
                            data-testid="cvd-source-mode-switcher"
                        >
                            <button
                                type="button"
                                onClick={() => onCvdSourceModeChange('HISTORICAL')}
                                data-testid="cvd-source-historical"
                                className={cn(
                                    'rounded px-1.5 py-0.5 font-bold transition-colors cursor-pointer',
                                    cvdSourceMode === 'HISTORICAL'
                                        ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-xs'
                                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                                )}
                                title="Show full 4,000-bar historical bar-derived CVD"
                            >
                                4K BAR CVD
                            </button>
                            <button
                                type="button"
                                onClick={() => onCvdSourceModeChange('CAPTURED')}
                                data-testid="cvd-source-captured"
                                className={cn(
                                    'rounded px-1.5 py-0.5 font-bold transition-colors cursor-pointer',
                                    cvdSourceMode === 'CAPTURED'
                                        ? 'bg-[var(--bull-soft)] text-[var(--bull)]'
                                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                                )}
                                title="Show live session-captured aggregate-trade CVD (no pre-session backfill)"
                            >
                                LIVE TAPE CVD ({trueFlowSnapshot.cvdSegments.at(-1)?.bars.length ?? 0}b)
                            </button>
                        </div>
                    )}
                    {activeStudy === 'CVD' && !showingCapturedCvd && (
                        <label className="hidden shrink-0 items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[var(--text-secondary)] sm:flex">
                            <span>Anchor</span>
                            <select
                                aria-label="CVD anchor period"
                                value={cvdAnchor}
                                onChange={(event) => onCvdAnchorChange(event.target.value as CvdAnchorOption)}
                                className="bg-transparent font-semibold text-[var(--text-primary)] outline-none"
                            >
                                <option value="AUTO">Auto ({resolvedCvdAnchor.replace('UTC_', '')})</option>
                                <option value="UTC_DAY">UTC day</option>
                                <option value="UTC_WEEK">UTC week</option>
                                <option value="UTC_MONTH">UTC month</option>
                                <option value="VISIBLE">Loaded history</option>
                            </select>
                        </label>
                    )}
                    <span className="hidden truncate text-[var(--text-muted)] lg:inline">
                        Source: {sourceDescription}
                    </span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                    <span
                        className={cn(
                            'rounded border px-1.5 py-0.5 font-semibold',
                            dataMode === 'LIVE' && marketFeed.state === 'LIVE'
                                ? 'border-[var(--bull)]/35 bg-[var(--bull-soft)] text-[var(--bull)]'
                                : 'border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[var(--accent)]',
                        )}
                    >
                        {dataMode === 'LIVE' ? marketFeed.state : 'DEMO DATA'}
                    </span>
                    <span className="rounded border border-[var(--bull)]/35 bg-[var(--bull-soft)] px-1.5 py-0.5 font-semibold text-[var(--bull)]">
                        {dataMode === 'LIVE'
                            ? `${marketFeed.historyBarCount.toLocaleString()} / ${marketFeed.historyTarget.toLocaleString()} bars`
                            : 'Coverage 96%'}
                    </span>
                    <button
                        type="button"
                        aria-label="Reset chart view and objects"
                        onClick={onResetChartAndObjects}
                        className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                        <RotateCcw className="size-3.5" />
                    </button>
                </div>
            </div>

            <div className="relative min-h-0 flex-1 overflow-hidden">
                {activeStudy === 'CVD' && (
                    <>
                        <div
                            ref={cvdHostRef}
                            className="size-full"
                            role="img"
                            aria-label={showingCapturedCvd
                                ? 'Captured trade cumulative volume delta for the current continuity segment'
                                : `${dataMode === 'LIVE' ? 'Live bar-derived' : 'Demo'} cumulative volume delta candles`}
                        />
                        {cvdResetMarkers.map((marker) => (
                            <div
                                key={marker.time}
                                className="pointer-events-none absolute inset-y-0 z-20 border-l border-dashed border-zinc-400/55"
                                style={{ left: marker.x }}
                            >
                                <span className="absolute left-1 top-2 whitespace-nowrap text-[8px] text-zinc-500">Reset</span>
                            </div>
                        ))}
                    </>
                )}
                {activeStudy === 'DELTA' && (
                    <div
                        ref={deltaHostRef}
                        className="size-full"
                        role="img"
                        aria-label={`${dataMode === 'LIVE' ? 'Live' : 'Demo'} aggressor volume delta histogram`}
                    />
                )}
                {activeStudy === 'NET_DRIFT' && (
                    <NetDriftPanel
                        data={netDrift}
                        loading={netDriftLoading}
                        dataMode={dataMode}
                        theme={theme}
                    />
                )}
                {activeStudy === 'BOOK' && <BookPanel marketFeed={marketFeed} dataMode={dataMode} />}
                {activeStudy === 'LIQUIDITY' && (
                    <LiquidityPanel marketFeed={marketFeed} levels={liquidityLevels} dataMode={dataMode} />
                )}
            </div>
        </div>
    );
}
