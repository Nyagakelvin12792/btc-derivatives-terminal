'use client';
import {Momentum} from './Momentum';

import React, { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { ChevronDown, Eye, EyeOff, Maximize2, Minimize2, RotateCcw, Settings2 } from 'lucide-react';
import type { CvdAnchor, LiquidityLevel } from '../../lib/binance/analytics';
import type { BinanceMarketFeed } from '../../lib/binance/use-market-feed';
import { cn } from '../../lib/ui/cn';
import LiquidityPanel, { formatCompactUsd } from './LiquidityPanel';
import { availableSnapshot, driftPoint } from './drift-view';
import NetDriftPanel from './NetDriftPanel';
import type { OrderFlowStudy } from './LowerStudyDock';
import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';
import type { TrueFlowSnapshotV1 } from '../../lib/orderflow/true-flow-contracts';
import type { ChartTimeframe } from './types';
import {
    DEFAULT_LOWER_STUDY_SETTINGS,

    type LowerStudySettings,
    type StudySettingsTab,
} from './study-pane-settings';

export type CvdAnchorOption = 'AUTO' | CvdAnchor;
export type CvdSourceMode = 'CAPTURED' | 'HISTORICAL';

export const STUDY_PANE_MIN_HEIGHT = 156;
export const STUDY_PANE_MAX_HEIGHT = 380;
export const STUDY_PANE_DEFAULT_HEIGHT = 192;
export const STUDY_PANE_STORAGE_KEY = 'btc-terminal-study-pane-v1';

export function clampStudyPaneHeight(height: number, workspaceHeight?: number): number {
    if (!Number.isFinite(height)) return STUDY_PANE_DEFAULT_HEIGHT;
    const dynamicMax =
        workspaceHeight && Number.isFinite(workspaceHeight) && workspaceHeight > 360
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
            <div className="flex h-full min-h-0 items-center justify-center px-3 text-center text-[12px] text-[var(--text-muted)]">
                {dataMode === 'DEMO'
                    ? 'Order-book depth is unavailable in demo mode · no synthetic book is substituted'
                    : 'Waiting for validated Binance order-book depth…'}
            </div>
        );
    }
    const rows = Math.min(10, book.bids.length, book.asks.length);
    return (
        <div
            className="grid h-full min-h-0 grid-cols-2 divide-x divide-[var(--border-subtle)] overflow-y-auto font-sans text-[12px] tabular-nums"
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

const TIMEFRAME_LIST: readonly ChartTimeframe[] = ['1m', '5m', '15m', '1H', '4H', '1D'];

export interface LowerStudyPaneProps {
    orderFlowPaneRef: React.RefObject<HTMLDivElement | null>;
    cvdHostRef: React.RefObject<HTMLDivElement | null>;
    deltaHostRef: React.RefObject<HTMLDivElement | null>;
    activeStudy: OrderFlowStudy;
    dataMode: 'LIVE' | 'DEMO' | 'DEGRADED';
    timeframe?: ChartTimeframe;
    workspaceHeight?: number;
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
    studySettings?: LowerStudySettings;
    onStudySettingsChange?: (next: LowerStudySettings) => void;
    studyHidden?: boolean;
    onToggleStudyHidden?: () => void;
    isMaximized?: boolean;
    onToggleMaximize?: () => void;
    onCollapsePane?: () => void;
    onCvdSourceModeChange?: (mode: CvdSourceMode) => void;
    onCvdAnchorChange: (anchor: CvdAnchorOption) => void;
    onResizeHeight: (nextHeight: number) => void;
    onResetChartAndObjects: () => void;
    // Crosshair & shared UTC scale props
    timeToX?: (timeSec: number) => number | null;
    xToTimeSec?: (xPx: number) => number | null;
    visibleTimeBounds?: { fromSec: number; toSec: number } | null;
    rightGutterPx?: number;
    pricePlotWidthPx?: number | null;
    chartViewportVersion?: number;
    sharedCrosshairTimeSec?: number | null;
    onHoverTimeSec?: (timeSec: number | null) => void;
    venueLabel?: string;
    priceAtTimeSec?: (timeSec: number) => number | null;
    flowPrices?: ReadonlyArray<{ time:number;close:number }>;
    priceBars?: ReadonlyArray<{ time: number; close: number; open: number; high: number; low: number }>;
    onZoomToTimeWindow?: (fromSec: number, toSec: number) => void;
    replayCursorMs?: number | null;
}

export default function LowerStudyPane({
    orderFlowPaneRef,
    cvdHostRef,
    deltaHostRef,
    activeStudy,
    dataMode,
    timeframe = '1H',
    workspaceHeight,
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
    studySettings = DEFAULT_LOWER_STUDY_SETTINGS,
    onStudySettingsChange,
    studyHidden = false,
    onToggleStudyHidden,
    isMaximized = false,
    onToggleMaximize,
    onCollapsePane,
    onCvdSourceModeChange,
    onCvdAnchorChange,
    onResizeHeight,
    onResetChartAndObjects,
    timeToX,
    xToTimeSec,
    visibleTimeBounds,
    rightGutterPx = 68,
    pricePlotWidthPx = null,
    chartViewportVersion = 0,
    sharedCrosshairTimeSec = null,
    onHoverTimeSec,
    venueLabel = 'Binance Perp',
    priceAtTimeSec,
    flowPrices, priceBars = [],
    onZoomToTimeWindow,
    replayCursorMs = null,
}: LowerStudyPaneProps) {
    const [controlsOpenOnTap, setControlsOpenOnTap] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [settingsTab, setSettingsTab] = useState<StudySettingsTab>('INPUTS');

    const baseClampedHeight = clampStudyPaneHeight(paneHeight, workspaceHeight);
    const maxAllowedHeight = workspaceHeight && workspaceHeight > 360
        ? Math.max(STUDY_PANE_MIN_HEIGHT, Math.min(480, Math.floor(workspaceHeight - 210)))
        : Math.max(STUDY_PANE_MAX_HEIGHT, maxPaneHeight);
    const effectiveHeight = isMaximized
        ? Math.min(maxAllowedHeight, Math.max(baseClampedHeight, Math.floor((workspaceHeight ?? 760) * 0.52)))
        : baseClampedHeight;

    function beginResizeDrag(event: React.PointerEvent<HTMLDivElement>) {
        event.preventDefault();
        const startY = event.clientY;
        const startHeight = effectiveHeight;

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
            onResizeHeight(effectiveHeight + 16);
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            onResizeHeight(effectiveHeight - 16);
        }
    }

    const studyTitle =
        activeStudy === 'CVD'
            ? 'Cumulative Volume Delta'
            : activeStudy === 'DELTA'
              ? 'Aggressor Volume Delta'
              : activeStudy === 'NET_DRIFT'
                ? 'Deribit Options Net Drift'
                : activeStudy === 'BOOK'
                  ? 'BTCUSDT Order Book'
                  : activeStudy === 'TDI' ? 'TDI' : 'Observed Liquidity';

    const showingCapturedCvd = activeStudy === 'CVD' && Boolean(trueFlowSnapshot) && cvdSourceMode === 'CAPTURED';
    const timeframeVisible = studySettings.visibility[timeframe] !== false;

    const hoveredNetDrift = driftPoint(availableSnapshot(netDrift, replayCursorMs), sharedCrosshairTimeSec)?.netDriftUsd ?? null;

    const displayValue =
        activeStudy === 'CVD'
            ? lastCvd
            : activeStudy === 'DELTA'
              ? lastDelta
              : activeStudy === 'NET_DRIFT'
                ? hoveredNetDrift
                : 0;

    return (
        <div
            id="order-flow-study-pane"
            ref={orderFlowPaneRef}
            style={{ height: effectiveHeight }}
            className="group/study relative flex shrink-0 flex-col bg-[var(--bg-canvas)] font-sans focus-within:outline-none"
            data-testid="order-flow-pane"
            data-study={activeStudy}
            data-pane-height={effectiveHeight}
            data-crosshair-sync="native"
            tabIndex={0}
        >
            {/* Single 1px separator line with a larger 12px invisible grab target */}
            <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize lower study pane"
                aria-valuemin={STUDY_PANE_MIN_HEIGHT}
                aria-valuemax={maxAllowedHeight}
                aria-valuenow={effectiveHeight}
                tabIndex={0}
                data-testid="study-pane-resize-handle"
                onPointerDown={beginResizeDrag}
                onKeyDown={handleResizeKeyDown}
                className="group/sep relative z-40 h-[1px] w-full shrink-0 bg-[var(--border-subtle)] cursor-row-resize outline-none"
            >
                <div
                    data-testid="study-pane-separator"
                    className="absolute inset-x-0 -top-[5px] h-[12px] bg-transparent transition-colors group-hover/sep:bg-[var(--accent)]/20 group-focus-visible/sep:bg-[var(--accent)]/35"
                />
            </div>

            <div className="relative min-h-0 flex-1 overflow-hidden">
                {/* Inside-pane floating study legend & hover/focus/tap controls */}
                <div
                    className="pointer-events-none absolute left-2.5 top-1.5 z-30 flex max-w-[calc(100%-16px)] flex-nowrap items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:max-w-[calc(100%-84px)]"
                    data-testid="study-pane-inner-legend"
                >
                    <button
                        type="button"
                        style={activeStudy === "NET_DRIFT" ? {display:"none"} : undefined}
                        onClick={() => setControlsOpenOnTap((v) => !v)}
                        className="pointer-events-auto flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-[var(--border-subtle)]/80 bg-[var(--bg-surface)]/88 px-2.5 py-1 text-left backdrop-blur-sm transition-colors hover:border-[var(--border-strong)] cursor-pointer"
                    >
                        <span className="text-[13px] font-medium text-[var(--text-primary)]">{studyTitle}</span>
                        {(activeStudy === 'CVD' || activeStudy === 'DELTA' || activeStudy === 'NET_DRIFT') && (
                            <span
                                className={cn(
                                    'text-[13px] font-semibold tabular-nums',
                                    displayValue === null ? '' : displayValue >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]',
                                )}
                            >
                                {displayValue === null ? '' : displayValue >= 0 ? '+' : ''}
                                {displayValue === null ? 'N/A' : formatCompactUsd(displayValue)}
                            </span>
                        )}
                        {activeStudy === 'CVD' && !showingCapturedCvd && (
                            <span className="text-[12px] text-[var(--text-secondary)]">
                                · {resolvedCvdAnchor.replace('UTC_', '')}
                            </span>
                        )}
                    </button>

                    <div
                        className={cn(
                            'pointer-events-auto shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-1 py-0.5 shadow-sm backdrop-blur-sm transition-opacity duration-150',
                            activeStudy === "NET_DRIFT" || controlsOpenOnTap || settingsOpen
                                ? 'flex opacity-100'
                                : 'hidden sm:flex opacity-0 group-hover/study:opacity-100 group-focus-within/study:opacity-100',
                        )}
                        data-testid="study-pane-hover-controls"
                    >
                        <Popover.Root open={settingsOpen} onOpenChange={setSettingsOpen}>
                            <Popover.Trigger asChild>
                                <button
                                    type="button"
                                    aria-label="Study settings"
                                    data-testid="study-settings-trigger"
                                    className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                                    title="Study Inputs, Style & Visibility"
                                >
                                    <Settings2 className="size-3.5" />
                                </button>
                            </Popover.Trigger>
                            <Popover.Portal>
                                <Popover.Content
                                    side="top"
                                    align="start"
                                    sideOffset={8}
                                    data-testid="study-settings-popover"
                                    className="z-[95] w-80 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 font-sans text-[13px] text-[var(--text-primary)] shadow-2xl"
                                >
                                    <div className="mb-2.5 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                                        <span className="text-[14px] font-semibold">{studyTitle} Settings</span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onCvdAnchorChange(DEFAULT_LOWER_STUDY_SETTINGS.cvdAnchor);
                                                onCvdSourceModeChange?.(DEFAULT_LOWER_STUDY_SETTINGS.cvdSourceMode);
                                                onStudySettingsChange?.(DEFAULT_LOWER_STUDY_SETTINGS);
                                            }}
                                            className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                                        >
                                            <RotateCcw className="size-3" />
                                            Reset
                                        </button>
                                    </div>

                                    <div className="mb-3 grid grid-cols-3 gap-1 rounded-md bg-[var(--bg-canvas)] p-0.5 text-[12px] font-medium">
                                        {(['INPUTS', 'STYLE', 'VISIBILITY'] as const).map((t) => (
                                            <button
                                                key={t}
                                                type="button"
                                                data-testid={`study-settings-tab-${t.toLowerCase()}`}
                                                onClick={() => setSettingsTab(t)}
                                                className={cn(
                                                    'rounded py-1 transition-colors cursor-pointer',
                                                    settingsTab === t
                                                        ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                                                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                                                )}
                                            >
                                                {t === 'INPUTS' ? 'Inputs' : t === 'STYLE' ? 'Style' : 'Visibility'}
                                            </button>
                                        ))}
                                    </div>

                                    {settingsTab === 'INPUTS' && (
                                        <div className="space-y-3 text-[13px]">
                                            {activeStudy === 'CVD' && (
                                                <>
                                                    <label className="block space-y-1">
                                                        <span className="text-[12px] text-[var(--text-secondary)]">Session Anchor Period</span>
                                                        <select
                                                            aria-label="CVD anchor period"
                                                            value={cvdAnchor}
                                                            onChange={(e) => {
                                                                const val = e.target.value as CvdAnchorOption;
                                                                onCvdAnchorChange(val);
                                                                onStudySettingsChange?.({ ...studySettings, cvdAnchor: val });
                                                            }}
                                                            className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[13px] text-[var(--text-primary)] outline-none"
                                                        >
                                                            <option value="AUTO">Auto ({resolvedCvdAnchor.replace('UTC_', '')})</option>
                                                            <option value="UTC_DAY">UTC Day (00:00)</option>
                                                            <option value="UTC_WEEK">UTC Week</option>
                                                            <option value="UTC_MONTH">UTC Month</option>
                                                            <option value="VISIBLE">Loaded History</option>
                                                        </select>
                                                    </label>
                                                    {trueFlowSnapshot && onCvdSourceModeChange && (
                                                        <div className="space-y-1">
                                                            <span className="text-[12px] text-[var(--text-secondary)]">Volume Source</span>
                                                            <div className="grid grid-cols-2 gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    data-testid="cvd-source-historical"
                                                                    onClick={() => onCvdSourceModeChange('HISTORICAL')}
                                                                    className={cn(
                                                                        'rounded border px-2 py-1 text-[12px] font-medium cursor-pointer',
                                                                        cvdSourceMode === 'HISTORICAL'
                                                                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                                                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
                                                                    )}
                                                                >
                                                                    Historical Bars
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    data-testid="cvd-source-captured"
                                                                    onClick={() => onCvdSourceModeChange('CAPTURED')}
                                                                    className={cn(
                                                                        'rounded border px-2 py-1 text-[12px] font-medium cursor-pointer',
                                                                        cvdSourceMode === 'CAPTURED'
                                                                            ? 'border-[var(--bull)] bg-[var(--bull-soft)] text-[var(--bull)]'
                                                                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
                                                                    )}
                                                                >
                                                                    Live Tape ({trueFlowSnapshot.cvdSegments.at(-1)?.bars.length ?? 0}b)
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                            <label className="flex items-center justify-between text-[13px] cursor-pointer">
                                                <span>Show zero reference line</span>
                                                <input
                                                    type="checkbox"
                                                    checked={studySettings.style.showZeroLine}
                                                    onChange={(e) =>
                                                        onStudySettingsChange?.({
                                                            ...studySettings,
                                                            style: { ...studySettings.style, showZeroLine: e.target.checked },
                                                        })
                                                    }
                                                />
                                            </label>
                                            {activeStudy === 'NET_DRIFT' && (
                                                <>
                                                    <label className="flex items-center justify-between text-[13px] cursor-pointer">
                                                        <span>Overlay BTC price line</span>
                                                        <input
                                                            type="checkbox"
                                                            checked={Boolean(studySettings.style.showPriceOverlay)}
                                                            onChange={(e) =>
                                                                onStudySettingsChange?.({
                                                                    ...studySettings,
                                                                    style: { ...studySettings.style, showPriceOverlay: e.target.checked },
                                                                })
                                                            }
                                                        />
                                                    </label>
                                                    <label className="flex items-center justify-between text-[13px] cursor-pointer">
                                                        <span>Show separate Call &amp; Put legs</span>
                                                        <input
                                                            type="checkbox"
                                                            checked={Boolean(studySettings.style.showCallPutBreakdown)}
                                                            onChange={(e) =>
                                                                onStudySettingsChange?.({
                                                                    ...studySettings,
                                                                    style: { ...studySettings.style, showCalls:true,showPuts:true,showCallPutBreakdown: e.target.checked },
                                                                })
                                                            }
                                                        />
                                                    </label>
                                                    <label className="flex items-center justify-between text-[13px] cursor-pointer">
                                                        <span>Highlight sparse observation gaps</span>
                                                        <input
                                                            type="checkbox"
                                                            checked={studySettings.style.showGapShading}
                                                            onChange={(e) =>
                                                                onStudySettingsChange?.({
                                                                    ...studySettings,
                                                                    style: { ...studySettings.style, showGapShading: e.target.checked },
                                                                })
                                                            }
                                                        />
                                                    </label>
                                                </>
                                            )}
                                        </div>
                                    )}

                                    {settingsTab === 'STYLE' && (
                                        <div className="space-y-3 text-[13px]">
                                            <div className="grid grid-cols-2 gap-3">
                                                <label className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[12px]">
                                                    <span>Up / Call</span>
                                                    <input
                                                        type="color"
                                                        value={studySettings.style.upColor}
                                                        onChange={(e) =>
                                                            onStudySettingsChange?.({
                                                                ...studySettings,
                                                                style: { ...studySettings.style, upColor: e.target.value },
                                                            })
                                                        }
                                                    />
                                                </label>
                                                <label className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[12px]">
                                                    <span>Down / Put</span>
                                                    <input
                                                        type="color"
                                                        value={studySettings.style.downColor}
                                                        onChange={(e) =>
                                                            onStudySettingsChange?.({
                                                                ...studySettings,
                                                                style: { ...studySettings.style, downColor: e.target.value },
                                                            })
                                                        }
                                                    />
                                                </label>
                                            </div>
                                            {activeStudy === 'NET_DRIFT' && (
                                                <label className="flex items-center justify-between rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[12px]">
                                                    <span>Net Drift Line</span>
                                                    <input
                                                        type="color"
                                                        value={studySettings.style.netLineColor}
                                                        onChange={(e) =>
                                                            onStudySettingsChange?.({
                                                                ...studySettings,
                                                                style: { ...studySettings.style, netLineColor: e.target.value },
                                                            })
                                                        }
                                                    />
                                                </label>
                                            )}
                                            <label className="block space-y-1 text-[12px] text-[var(--text-secondary)]">
                                                <div className="flex justify-between">
                                                    <span>Opacity</span>
                                                    <span className="tabular-nums text-[var(--text-primary)]">{studySettings.style.opacityPct}%</span>
                                                </div>
                                                <input
                                                    type="range"
                                                    min={30}
                                                    max={100}
                                                    value={studySettings.style.opacityPct}
                                                    onChange={(e) =>
                                                        onStudySettingsChange?.({
                                                            ...studySettings,
                                                            style: { ...studySettings.style, opacityPct: Number(e.target.value) },
                                                        })
                                                    }
                                                    className="w-full accent-[var(--accent)]"
                                                />
                                            </label>
                                        </div>
                                    )}

                                    {settingsTab === 'VISIBILITY' && (
                                        <div className="space-y-2 text-[13px]">
                                            <div className="text-[12px] text-[var(--text-secondary)]">Visible on timeframes</div>
                                            <div className="grid grid-cols-3 gap-2">
                                                {TIMEFRAME_LIST.map((tf) => (
                                                    <label
                                                        key={tf}
                                                        className="flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[12px] cursor-pointer"
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            checked={studySettings.visibility[tf] !== false}
                                                            onChange={(e) =>
                                                                onStudySettingsChange?.({
                                                                    ...studySettings,
                                                                    visibility: {
                                                                        ...studySettings.visibility,
                                                                        [tf]: e.target.checked,
                                                                    },
                                                                })
                                                            }
                                                        />
                                                        <span>{tf}</span>
                                                    </label>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </Popover.Content>
                            </Popover.Portal>
                        </Popover.Root>

                        <button
                            type="button"
                            aria-label={studyHidden ? 'Show study plot' : 'Hide study plot'}
                            data-testid="study-visibility-toggle"
                            onClick={() => onToggleStudyHidden?.()}
                            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                            title={studyHidden ? 'Show study plot' : 'Hide study plot'}
                        >
                            {studyHidden ? <EyeOff className="size-3.5 text-[var(--gold)]" /> : <Eye className="size-3.5" />}
                        </button>

                        <button
                            type="button"
                            aria-label={isMaximized ? 'Restore study height' : 'Maximise study height'}
                            data-testid="study-maximize-button"
                            onClick={() => onToggleMaximize?.()}
                            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                            title={isMaximized ? 'Restore height' : 'Maximise study'}
                        >
                            {isMaximized ? <Minimize2 className="size-3.5 text-[var(--accent)]" /> : <Maximize2 className="size-3.5" />}
                        </button>

                        <button
                            type="button"
                            aria-label="Reset chart view and objects"
                            onClick={onResetChartAndObjects}
                            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                            title="Reset chart scale"
                        >
                            <RotateCcw className="size-3.5" />
                        </button>

                        {onCollapsePane && (
                            <button
                                type="button"
                                aria-label="Collapse lower study pane"
                                data-testid="study-pane-collapse-inline-button"
                                onClick={onCollapsePane}
                                className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                                title="Collapse lower pane"
                            >
                                <ChevronDown className="size-3.5" />
                            </button>
                        )}
                    </div>
                </div>

                {(!timeframeVisible || studyHidden) && (
                    <div className="flex size-full items-center justify-center bg-[var(--bg-canvas)] text-[13px] text-[var(--text-secondary)]">
                        {studyHidden
                            ? `${studyTitle} plot hidden — click Show in pane controls.`
                            : `${studyTitle} is hidden on ${timeframe} — enable it in Visibility settings.`}
                    </div>
                )}

                <div
                    className="size-full"
                    style={{
                        display: !timeframeVisible || studyHidden ? 'none' : 'block',
                        opacity: theme === 'light' && studySettings.style.opacityPct === 90 ? 1 : studySettings.style.opacityPct / 100,
                    }}
                >
                    {activeStudy === 'CVD' && (
                        <>
                            <div
                                ref={cvdHostRef}
                                className="size-full"
                                role="img"
                                aria-label={showingCapturedCvd
                                    ? 'Captured trade cumulative volume delta for the current continuity segment'
                                    : `${dataMode === 'LIVE' ? 'Live bar-derived' : 'Replay/Demo'} cumulative volume delta candles`}
                            />
                            {cvdResetMarkers.map((marker) => (
                                <div
                                    key={marker.time}
                                    className="pointer-events-none absolute inset-y-0 z-20 border-l border-dashed border-zinc-400/55"
                                    style={{ left: marker.x }}
                                >
                                    <span className="absolute left-1 top-10 whitespace-nowrap text-[11px] text-[var(--text-muted)]">Reset</span>
                                </div>
                            ))}
                        </>
                    )}
                    {activeStudy === 'DELTA' && (
                        <div
                            ref={deltaHostRef}
                            className="size-full"
                            role="img"
                            aria-label={`${dataMode === 'LIVE' ? 'Live' : 'Replay/Demo'} aggressor volume delta histogram`}
                        />
                    )}
                    {activeStudy === 'NET_DRIFT' && (
                        <NetDriftPanel
                            data={netDrift}
                            loading={netDriftLoading}
                            dataMode={dataMode}
                            theme={theme}
                            timeToX={timeToX}
                            xToTimeSec={xToTimeSec}
                            visibleTimeBounds={visibleTimeBounds}
                            rightGutterPx={rightGutterPx}
                            pricePlotWidthPx={pricePlotWidthPx}
                            chartViewportVersion={chartViewportVersion}
                            sharedCrosshairTimeSec={sharedCrosshairTimeSec}
                            onHoverTimeSec={onHoverTimeSec}
                            venueLabel={venueLabel}
                            priceAtTimeSec={priceAtTimeSec}
                            priceBars={flowPrices}
                            flowStyle={studySettings.style}
                            changeFlow={patch=>onStudySettingsChange?.({...studySettings,style:{...studySettings.style,...patch}})}
                            replayCursorMs={replayCursorMs}
                            upColor={studySettings.style.upColor}
                            downColor={studySettings.style.downColor}
                            netColor={studySettings.style.netLineColor}
                            showZeroLine={studySettings.style.showZeroLine}
                            showGapShading={studySettings.style.showGapShading}
                            showPriceOverlay={Boolean(studySettings.style.showPriceOverlay)}
                            showCallPutBreakdown={Boolean(studySettings.style.showCallPutBreakdown)}
                            onToggleCallPutBreakdown={() =>
                                onStudySettingsChange?.({
                                    ...studySettings,
                                    style: {
                                        ...studySettings.style,
                                        showCalls:true,showPuts:true,showCallPutBreakdown: !studySettings.style.showCallPutBreakdown,
                                    },
                                })
                            }
                            onZoomToTimeWindow={onZoomToTimeWindow}
                            hideInternalHeader={true}
                        />
                    )}
                    {activeStudy === 'TDI' && <Momentum bars={priceBars} x={timeToX} inverse={xToTimeSec} hover={onHoverTimeSec} time={sharedCrosshairTimeSec} width={pricePlotWidthPx}/>}
                    {activeStudy === 'BOOK' && <BookPanel marketFeed={marketFeed} dataMode={dataMode} />}
                    {activeStudy === 'LIQUIDITY' && (
                        <LiquidityPanel marketFeed={marketFeed} levels={liquidityLevels} dataMode={dataMode} />
                    )}
                </div>
            </div>
        </div>
    );
}
