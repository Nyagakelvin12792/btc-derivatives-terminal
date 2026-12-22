'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Settings2, X } from 'lucide-react';
import type { LiquidityHeatmapFrame, LiquiditySequenceState, MarketVenue } from '../../lib/binance/types';
import {
    inspectLiquidityCell,
    summarizeLiquidityCoverage,
    type LiquidityCellInspection,
} from '../../lib/binance/liquidity-inspector';
import type {
    LiquidityColorTheme,
    LiquidityDensityMode,
    LiquiditySurfaceSettings,
    ProjectedLiquiditySurfaceCell,
} from '../../lib/binance/liquidity-surface-contracts';
import type { PersistedLiquidityHeatmapSettings } from '../../lib/dashboard/ux21-store';

const MAX_VISIBLE_COLUMNS = 120;
const MAX_LEVELS_PER_COLUMN = 36;
const HEATMAP_LEFT_FRACTION = 0.52;
const HEATMAP_RIGHT_PADDING = 64;

export interface LiquidityHeatmapCell {
    x: number;
    y: number;
    width: number;
    height: number;
    intensity: number;
    side: 'BID' | 'ASK';
    latest: boolean;
    price?: number;
    notionalUsd?: number;
    bucketStart?: number;
    persistent?: boolean;
    persistenceCount?: number;
    presentationMode?: 'DETAIL' | 'PERSISTENT_ZONES';
}

export interface LiquidityHeatmapProjectionOptions {
    width: number;
    height: number;
    priceToY: (price: number) => number | null;
    timeToX?: (timeSeconds: number) => number | null;
    maxColumns?: number;
    maxLevelsPerColumn?: number;
    timeframeSeconds?: number;
    densityMode?: LiquidityDensityMode;
    minPercentile?: number;
    contrast?: number;
    minNotionalUsd?: number;
    minPersistenceFrames?: number;
}

export interface LiquiditySurfaceV2ProjectionOptions {
    width: number;
    height: number;
    timeToX: (timeSeconds: number) => number | null;
    priceToY: (price: number) => number | null;
    settings?: Partial<LiquiditySurfaceSettings>;
    maxColumns?: number;
    maxLevelsPerColumn?: number;
    timeframeSeconds?: number;
}

export function formatCompactUsd(amount: number): string {
    if (!Number.isFinite(amount) || amount <= 0) return '$0';
    if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(amount >= 10_000_000 ? 1 : 2).replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1')}M`;
    if (amount >= 1_000) return `$${Math.round(amount / 1_000)}K`;
    return `$${Math.round(amount)}`;
}

/**
 * Projects historical depth frames directly onto chart coordinates (X = time, Y = price).
 * Complies with D1.12/D1.13:
 * - Heatmap X coordinates match chart event times.
 * - Heatmap Y coordinates match the price scale through pan/zoom/resize.
 * - Filters deterministically by densityMode -> minNotionalUsd -> minPersistenceFrames -> minPercentile.
 * - Monotonic global log scaling invariant across pan/zoom.
 */
export function projectLiquiditySurfaceV2(
    frames: readonly LiquidityHeatmapFrame[],
    options: LiquiditySurfaceV2ProjectionOptions,
): ProjectedLiquiditySurfaceCell[] {
    const { width, height, timeToX, priceToY } = options;
    if (!frames.length || width <= 0 || height <= 0) return [];

    const densityMode = options.settings?.densityMode ?? 'FOCUSED';
    const minNotionalUsd = Math.max(0, options.settings?.minNotionalUsd ?? 0);
    const minPersistenceFrames = Math.max(1, Math.floor(options.settings?.minPersistenceFrames ?? 1));
    const minPercentile =
        options.settings?.minPercentile !== undefined
            ? options.settings.minPercentile
            : minNotionalUsd > 0
              ? 0
              : 0.80;
    const contrast = options.settings?.contrast ?? 1.2;
    const maxLevels = Math.max(1, Math.floor(options.maxLevelsPerColumn ?? MAX_LEVELS_PER_COLUMN));
    const timeframeSec = options.timeframeSeconds ?? 60;
    const isCoarseTimeframe = timeframeSec >= 3600;
    const presentationMode: 'DETAIL' | 'PERSISTENT_ZONES' = isCoarseTimeframe
        ? 'PERSISTENT_ZONES'
        : 'DETAIL';
    const zoneBucketStep =
        isCoarseTimeframe && frames.length >= 3
            ? timeframeSec >= 14_400
                ? 100
                : 50
            : 0;
    const effectiveMinPersistence =
        isCoarseTimeframe && frames.length >= 3
            ? Math.max(2, minPersistenceFrames)
            : minPersistenceFrames;
    const bpsLimit = (options.settings?.focusedBpsRange ?? 200) / 10_000;
    const maxContiguousGapSec = Math.max(60, Math.min(300, timeframeSec <= 300 ? 120 : 300));

    // Bucket adjacent prices cleanly on 1H/4H while keeping 1m/5m full resolution
    const quantizePrice = (price: number) =>
        zoneBucketStep > 0 ? Math.round(price / zoneBucketStep) * zoneBucketStep : price;

    // 1. Pre-filter across all retained frames for pan/zoom-invariant persistence & scale bounds
    const preFilteredAll = frames.map((frame) => {
        const mid = frame.midPrice;
        const grouped = new Map<string, { side: 'BID' | 'ASK'; price: number; notionalUsd: number }>();
        for (const level of frame.levels) {
            if (!Number.isFinite(level.notionalUsd) || level.notionalUsd <= 0) continue;
            if (level.notionalUsd < minNotionalUsd) continue;
            if (densityMode === 'FOCUSED' && mid > 0) {
                if (Math.abs(level.price - mid) / mid > bpsLimit) continue;
            }
            const bucketPrice = quantizePrice(level.price);
            const key = `${level.side}:${zoneBucketStep > 0 ? bucketPrice : level.price}`;
            const prev = grouped.get(key);
            if (prev) {
                prev.notionalUsd += level.notionalUsd;
            } else {
                grouped.set(key, { side: level.side, price: bucketPrice, notionalUsd: level.notionalUsd });
            }
        }
        return { frame, levels: Array.from(grouped.values()) };
    });

    // 2. Count distinct frames observing each (side, price) bucket for persistence gating
    const persistenceCounts = new Map<string, number>();
    for (const entry of preFilteredAll) {
        const seenInFrame = new Set<string>();
        for (const lvl of entry.levels) {
            const key = `${lvl.side}:${Math.round(lvl.price)}`;
            if (!seenInFrame.has(key)) {
                seenInFrame.add(key);
                persistenceCounts.set(key, (persistenceCounts.get(key) ?? 0) + 1);
            }
        }
    }

    const persistentAll = preFilteredAll.map((entry) => ({
        frame: entry.frame,
        levels: entry.levels.filter(
            (lvl) => (persistenceCounts.get(`${lvl.side}:${Math.round(lvl.price)}`) ?? 0) >= effectiveMinPersistence,
        ),
    }));

    const allNotionals = persistentAll
        .flatMap((item) => item.levels.map((lvl) => lvl.notionalUsd))
        .sort((a, b) => a - b);

    if (!allNotionals.length) return [];

    const cutoffIndex = Math.min(allNotionals.length - 1, Math.floor(allNotionals.length * minPercentile));
    const minNotional = Math.max(minNotionalUsd, allNotionals[cutoffIndex] || 0);
    // Use true global max across filtered frames so pan/zoom preserves exact monotonic ordering
    const scaleMax = Math.max(allNotionals[allNotionals.length - 1], minNotional + 1);

    // 3. Project frames visible in horizontal viewport with unstretched contiguous widths
    const visibleEntries: Array<{ frame: LiquidityHeatmapFrame; levels: typeof persistentAll[number]['levels']; index: number }> = [];
    for (let i = 0; i < persistentAll.length; i++) {
        const timeSec = Math.floor(persistentAll[i].frame.eventTime / 1000);
        const x = timeToX(timeSec);
        if (x !== null && x >= -80 && x <= width + 80) {
            visibleEntries.push({ frame: persistentAll[i].frame, levels: persistentAll[i].levels, index: i });
        }
    }

    if (!visibleEntries.length) return [];

    return visibleEntries.flatMap(({ frame, levels, index }) => {
        const timeSec = Math.floor(frame.eventTime / 1000);
        const x = timeToX(timeSec);
        if (x === null) return [];

        const nextFrame = persistentAll[index + 1]?.frame;
        const nextTimeSec = nextFrame ? Math.floor(nextFrame.eventTime / 1000) : null;
        const dtSec = nextTimeSec !== null ? nextTimeSec - timeSec : null;
        const isContiguous = dtSec !== null && dtSec > 0 && dtSec <= maxContiguousGapSec;
        const nextSampleX = isContiguous && nextTimeSec !== null ? timeToX(nextTimeSec) : null;
        // Never stretch an isolated or gap-bounded observation across an entire 1H/4H bar
        const colWidth =
            nextSampleX !== null && nextSampleX > x
                ? Math.max(1.5, Math.min(nextSampleX - x, isCoarseTimeframe ? 10 : 32))
                : 4;

        return levels
            .filter((lvl) => lvl.notionalUsd >= minNotional)
            .sort((a, b) => b.notionalUsd - a.notionalUsd)
            .slice(0, maxLevels)
            .flatMap((level) => {
                const y = priceToY(level.price);
                if (y === null || y < -4 || y > height + 4) return [];

                const normalized = Math.min(1, Math.log1p(level.notionalUsd) / Math.log1p(scaleMax));
                const intensity = Math.min(1, Math.pow(normalized, 1 / contrast));
                const persistenceCount = persistenceCounts.get(`${level.side}:${Math.round(level.price)}`) ?? 1;

                return [{
                    x,
                    y,
                    width: colWidth,
                    height: isCoarseTimeframe ? 3.5 : 2.8,
                    intensity,
                    side: level.side,
                    price: level.price,
                    notionalUsd: level.notionalUsd,
                    bucketStart: frame.eventTime,
                    persistent: persistenceCount >= Math.max(2, effectiveMinPersistence) || level.notionalUsd >= scaleMax * 0.75,
                    persistenceCount,
                    presentationMode,
                } satisfies ProjectedLiquiditySurfaceCell];
            });
    });
}

/**
 * Projects bounded depth frames.
 * If timeToX is provided, uses V2 chart-aligned coordinates;
 * otherwise preserves legacy right-side session strip for backward compatibility.
 */
export function projectLiquidityHeatmapFrames(
    frames: readonly LiquidityHeatmapFrame[],
    options: LiquidityHeatmapProjectionOptions,
): LiquidityHeatmapCell[] {
    const { width, height, priceToY, timeToX } = options;
    if (!frames.length || width <= 0 || height <= 0) return [];

    // If timeToX is provided, map through V2 time coordinates
    if (typeof timeToX === 'function') {
        const v2Cells = projectLiquiditySurfaceV2(frames, {
            width,
            height,
            timeToX,
            priceToY,
            timeframeSeconds: options.timeframeSeconds,
            settings: {
                densityMode: options.densityMode ?? 'FOCUSED',
                minPercentile: options.minPercentile,
                contrast: options.contrast ?? 1.2,
                minNotionalUsd: options.minNotionalUsd ?? 0,
                minPersistenceFrames: options.minPersistenceFrames ?? 1,
            },
            maxColumns: options.maxColumns,
            maxLevelsPerColumn: options.maxLevelsPerColumn,
        });

        const latestTime = frames.at(-1)?.eventTime ?? 0;
        return v2Cells.map((cell) => ({
            x: cell.x,
            y: cell.y,
            width: cell.width,
            height: cell.height,
            intensity: cell.intensity,
            side: cell.side,
            latest: Math.abs(cell.bucketStart - latestTime) < 5_000,
            price: cell.price,
            notionalUsd: cell.notionalUsd,
            bucketStart: cell.bucketStart,
            persistent: cell.persistent,
            persistenceCount: cell.persistenceCount,
            presentationMode: cell.presentationMode,
        }));
    }

    // Legacy fallback: right-side session strip
    const maxColumns = Math.max(1, Math.floor(options.maxColumns ?? MAX_VISIBLE_COLUMNS));
    const maxLevels = Math.max(1, Math.floor(options.maxLevelsPerColumn ?? MAX_LEVELS_PER_COLUMN));
    const stride = Math.max(1, Math.ceil(frames.length / maxColumns));
    const columns = frames.filter((_, index) => index % stride === 0 || index === frames.length - 1).slice(-maxColumns);
    const visibleLevels = columns.flatMap((frame) => frame.levels
        .filter((level) => Number.isFinite(level.notionalUsd) && level.notionalUsd > 0)
        .sort((left, right) => right.notionalUsd - left.notionalUsd)
        .slice(0, maxLevels));
    if (!visibleLevels.length) return [];

    const orderedNotionals = visibleLevels.map((level) => level.notionalUsd).sort((left, right) => left - right);
    const robustIndex = Math.min(orderedNotionals.length - 1, Math.floor(orderedNotionals.length * 0.98));
    const robustMax = Math.max(orderedNotionals[robustIndex], 1);
    const left = width * HEATMAP_LEFT_FRACTION;
    const plotWidth = Math.max(1, width - left - HEATMAP_RIGHT_PADDING);
    const columnWidth = Math.max(1.25, plotWidth / Math.max(columns.length, 1));

    return columns.flatMap((frame, columnIndex) => {
        const x = left + columnIndex * columnWidth;
        const latest = columnIndex === columns.length - 1;
        return frame.levels
            .filter((level) => Number.isFinite(level.notionalUsd) && level.notionalUsd > 0)
            .sort((leftLevel, rightLevel) => rightLevel.notionalUsd - leftLevel.notionalUsd)
            .slice(0, maxLevels)
            .flatMap((level) => {
                const y = priceToY(level.price);
                if (y === null || y < -2 || y > height + 2) return [];
                const intensity = Math.min(1, Math.log1p(level.notionalUsd) / Math.log1p(robustMax));
                return [{
                    x,
                    y,
                    width: latest ? columnWidth + 18 : columnWidth + 0.5,
                    height: 2.4,
                    intensity,
                    side: level.side,
                    latest,
                    price: level.price,
                    notionalUsd: level.notionalUsd,
                } satisfies LiquidityHeatmapCell];
            });
    });
}

export interface LiquidityHeatmapOverlayProps {
    cells: readonly LiquidityHeatmapCell[];
    frames?: readonly LiquidityHeatmapFrame[];
    venue?: MarketVenue;
    gapCount?: number;
    startedAtMs?: number | null;
    endedAtMs?: number | null;
    width: number;
    height: number;
    state: LiquiditySequenceState;
    connected: boolean;
    paused: boolean;
    frameCount: number;
    warmupPercent: number;
    errorMessage?: string | null;
    densityMode?: LiquidityDensityMode;
    opacity?: number;
    colorTheme?: LiquidityColorTheme;
    minNotionalUsd?: number;
    minPersistenceFrames?: number;
    onUpdateSettings?: (patch: Partial<PersistedLiquidityHeatmapSettings>) => void;
    onToggleDensityMode?: () => void;
}

export default function LiquidityHeatmapOverlay({
    cells,
    frames = [],
    venue = 'BINANCE_PERP',
    gapCount = 0,
    startedAtMs = null,
    endedAtMs = null,
    width,
    height,
    state,
    paused,
    frameCount,
    densityMode = 'FOCUSED',
    opacity = 0.65,
    colorTheme = 'BID_ASK_SEMANTIC',
    minNotionalUsd = 500_000,
    minPersistenceFrames = 1,
    onUpdateSettings,
}: LiquidityHeatmapOverlayProps) {
    const rootRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [inspectedCell, setInspectedCell] = useState<{
        inspection: LiquidityCellInspection;
        x: number;
        y: number;
        pinned: boolean;
    } | null>(null);
    const cellsRef = useRef(cells);
    cellsRef.current = cells;
    const framesRef = useRef(frames);
    framesRef.current = frames;

    // Non-blocking hit test on parent chart surface pointer move / click
    useEffect(() => {
        const host = rootRef.current?.parentElement;
        if (!host) return;
        const findHit = (clientX: number, clientY: number) => {
            if (!cellsRef.current.length || !framesRef.current.length) return null;
            const rect = host.getBoundingClientRect();
            const px = clientX - rect.left;
            const py = clientY - rect.top;
            let hit: LiquidityHeatmapCell | null = null;
            let bestDist = Infinity;
            for (const c of cellsRef.current) {
                if (px >= c.x - 2 && px <= c.x + c.width + 2 && Math.abs(py - c.y) <= 6) {
                    const d = Math.abs(py - c.y);
                    if (d < bestDist) {
                        bestDist = d;
                        hit = c;
                    }
                }
            }
            if (!hit || hit.price === undefined || hit.bucketStart === undefined) return null;
            const inspection = inspectLiquidityCell({
                frames: framesRef.current,
                targetTimeMs: hit.bucketStart,
                targetPrice: hit.price,
                targetSide: hit.side,
                venue,
                sequenceState: state,
            });
            if (!inspection) return null;
            return { inspection, x: Math.min(Math.max(12, px + 12), Math.max(12, width - 260)), y: Math.min(Math.max(40, py - 10), Math.max(40, height - 120)) };
        };
        const onMove = (e: PointerEvent) => {
            if (inspectedCell?.pinned) return;
            const next = findHit(e.clientX, e.clientY);
            setInspectedCell((prev) => {
                if (!next) return prev ? null : prev;
                return { ...next, pinned: false };
            });
        };
        const onClick = (e: MouseEvent) => {
            const next = findHit(e.clientX, e.clientY);
            if (!next) {
                setInspectedCell((prev) => (prev?.pinned ? null : prev));
                return;
            }
            setInspectedCell({ ...next, pinned: true });
        };
        host.addEventListener('pointermove', onMove, { passive: true });
        host.addEventListener('click', onClick);
        return () => {
            host.removeEventListener('pointermove', onMove);
            host.removeEventListener('click', onClick);
        };
    }, [height, inspectedCell?.pinned, state, venue, width]);

    const coverageSummary = summarizeLiquidityCoverage({
        frames,
        state,
        venue,
        gapCount,
        startedAtMs,
        endedAtMs,
    });

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.round(width * ratio));
        canvas.height = Math.max(1, Math.round(height * ratio));
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        const context = canvas.getContext('2d');
        if (!context) return;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);

        context.globalCompositeOperation = 'source-over';
        const opacityScale = Math.max(0.15, Math.min(1, opacity)) / 0.65;

        const ramp = ['31,52,122','35,87,173','31,150,198','32,186,190','244,201,71','250,126,44','255,64,43'];
        for (const cell of cells) {
            const alpha = Math.min(0.92, (0.1 + Math.pow(cell.intensity, 1.2) * 0.68) * opacityScale);

            if (colorTheme === 'BID_ASK_SEMANTIC') {
                if (cell.side === 'BID') {
                    // Bids: teal/cyan institutional ramp
                    context.fillStyle = cell.intensity > 0.75
                        ? `rgba(20, 184, 166, ${alpha})`
                        : `rgba(14, 116, 144, ${alpha * 0.85})`;
                } else {
                    // Asks: warm amber/orange ramp
                    context.fillStyle = cell.intensity > 0.75
                        ? `rgba(249, 115, 22, ${alpha})`
                        : `rgba(217, 119, 6, ${alpha * 0.85})`;
                }
            } else if (colorTheme === 'THERMAL') {
                const index = Math.min(ramp.length-1, Math.floor(cell.intensity*ramp.length));
                context.fillStyle = 'rgba('+ramp[index]+','+alpha+')';
            } else if (colorTheme === 'GRAYSCALE') {
                const lum = Math.round(110 + cell.intensity * 130);
                context.fillStyle = `rgba(${lum}, ${lum + 4}, ${lum + 10}, ${alpha})`;
            } else {
                if (cell.intensity > 0.85) {
                    context.fillStyle = `rgba(229, 168, 59, ${alpha})`;
                } else if (cell.intensity > 0.5) {
                    context.fillStyle = `rgba(180, 130, 45, ${alpha * 0.85})`;
                } else {
                    context.fillStyle = `rgba(50, 65, 85, ${alpha * 0.7})`;
                }
            }

            context.fillRect(cell.x, cell.y - cell.height / 2, cell.width, cell.height);

            if (cell.persistent) {
                context.strokeStyle =
                    colorTheme === 'BID_ASK_SEMANTIC'
                        ? cell.side === 'BID'
                            ? `rgba(45, 212, 191, ${Math.min(1, alpha * 1.05)})`
                            : `rgba(251, 146, 60, ${Math.min(1, alpha * 1.05)})`
                        : `rgba(245, 190, 65, ${alpha * 0.9})`;
                context.lineWidth = 0.75;
                context.strokeRect(cell.x, cell.y - cell.height / 2, cell.width, cell.height);
            }
        }
    }, [cells, colorTheme, height, opacity, width]);

    const status = paused ? 'PAUSED' : state;
    const maxObservedUsd = cells.reduce((max, c) => Math.max(max, c.notionalUsd ?? 0), 0);
    return (
        <div
            ref={rootRef}
            className="pointer-events-none absolute inset-0 overflow-hidden"
            data-testid="liquidity-heatmap"
            data-state={status}
            data-frame-count={frameCount}
            data-cell-count={cells.length}
            data-density-mode={densityMode}
            data-color-theme={colorTheme}
            aria-label={`Liquidity surface ${status.toLowerCase()}, ${frameCount} retained frames, ${densityMode.toLowerCase()} density`}
        >
            <canvas ref={canvasRef} className="absolute inset-0 z-[12] size-full" aria-hidden="true" />

            <div
                data-testid="liquidity-dollar-legend"
                className="pointer-events-auto absolute right-[88px] top-2 z-[38] flex flex-col items-end gap-1 select-none"
            >
                <div className="flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-2 py-1 text-[11px] text-[var(--text-primary)] shadow-md backdrop-blur-md">
                    <span className="font-medium text-[var(--text-secondary)]">Resting L2</span>
                    {colorTheme === 'BID_ASK_SEMANTIC' ? (
                        <span className="flex items-center gap-1.5 font-mono text-[10px] tabular-nums">
                            <span className="inline-flex items-center gap-1">
                                <span className="h-2 w-2 rounded-xs bg-[#14B8A6]" />Bid
                            </span>
                            <span className="inline-flex items-center gap-1">
                                <span className="h-2 w-2 rounded-xs bg-[#F97316]" />Ask
                            </span>
                        </span>
                    ) : colorTheme === 'THERMAL' ? (
                        <span className="text-[10px] flex items-center gap-1">Low
                            <span className="h-2 w-14 rounded-xs" style={{background:'linear-gradient(90deg,#1f347a,#1f96c6,#20babe,#f4c947,#ff402b)'}}/>High
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                            <span className="h-2 w-5 rounded-xs bg-gradient-to-r from-[#324155] to-[#E5A83B]" />
                        </span>
                    )}
                    <span className="font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
                        {formatCompactUsd(minNotionalUsd)}–{maxObservedUsd > 0 ? formatCompactUsd(maxObservedUsd) : 'No L2'} · ≥{minPersistenceFrames}f
                    </span>
                    {onUpdateSettings && (
                        <button
                            type="button"
                            data-testid="liquidity-settings-btn"
                            aria-expanded={settingsOpen}
                            aria-label="Depth Heatmap settings"
                            title="Configure USD threshold, persistence, opacity & colors"
                            onClick={() => setSettingsOpen((prev) => !prev)}
                            className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] cursor-pointer"
                        >
                            <Settings2 className="h-3.5 w-3.5" />
                        </button>
                    )}
                </div>

                {settingsOpen && onUpdateSettings && (
                    <div
                        data-testid="liquidity-settings-popover"
                        className="w-64 max-h-[min(310px,34dvh)] overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]/96 p-2.5 text-[12px] text-[var(--text-primary)] shadow-2xl space-y-2"
                    >
                        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-1">
                            <span className="font-semibold text-[11px] uppercase tracking-wide text-[var(--text-secondary)]">
                                Depth Heatmap (Visible L2)
                            </span>
                            <button
                                type="button"
                                aria-label="Close Heatmap settings"
                                onClick={() => setSettingsOpen(false)}
                                className="rounded p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        </div>

                        <label className="flex items-center justify-between gap-2">
                            <span className="text-[var(--text-secondary)]">Min USD size</span>
                            <select
                                aria-label="Heatmap minimum USD"
                                data-testid="liquidity-min-usd-select"
                                value={String(minNotionalUsd)}
                                onChange={(e) => onUpdateSettings({ minNotionalUsd: Number(e.target.value) })}
                                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums"
                            >
                                {[0, 250_000, 500_000, 1_000_000, 2_000_000, 5_000_000].map((v) => (
                                    <option key={v} value={String(v)}>{formatCompactUsd(v)}</option>
                                ))}
                            </select>
                        </label>

                        <label className="flex items-center justify-between gap-2">
                            <span className="text-[var(--text-secondary)]">Min persistence</span>
                            <select
                                aria-label="Heatmap minimum persistence"
                                data-testid="liquidity-min-persistence-select"
                                value={String(minPersistenceFrames)}
                                onChange={(e) => onUpdateSettings({ minPersistenceFrames: Number(e.target.value) })}
                                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums"
                            >
                                {[1, 2, 3, 5].map((f) => (
                                    <option key={f} value={String(f)}>{f} {f === 1 ? 'frame' : 'frames'}</option>
                                ))}
                            </select>
                        </label>

                        <label className="flex items-center justify-between gap-2">
                            <span className="text-[var(--text-secondary)]">Opacity ({Math.round(opacity * 100)}%)</span>
                            <input
                                type="range"
                                aria-label="Heatmap opacity"
                                data-testid="liquidity-opacity-slider"
                                min={0.2}
                                max={1}
                                step={0.05}
                                value={opacity}
                                onChange={(e) => onUpdateSettings({ opacity: Number(e.target.value) })}
                                className="w-24 accent-[var(--accent)]"
                            />
                        </label>

                        <label className="flex items-center justify-between gap-2">
                            <span className="text-[var(--text-secondary)]">Colors</span>
                            <select
                                aria-label="Heatmap color theme"
                                data-testid="liquidity-color-select"
                                value={colorTheme}
                                onChange={(e) => onUpdateSettings({ colorTheme: e.target.value as LiquidityColorTheme })}
                                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[11px]"
                            >
                                <option value="THERMAL">Thermal depth</option>
                                <option value="BID_ASK_SEMANTIC">Bid / Ask</option>
                                <option value="GRAPHITE_AMBER">Graphite / Amber</option>
                                <option value="GRAYSCALE">Grayscale</option>
                            </select>
                        </label>

                        <label className="flex items-center justify-between gap-2">
                            <span className="text-[var(--text-secondary)]">Range density</span>
                            <select
                                aria-label="Heatmap range density"
                                value={densityMode}
                                onChange={(e) => onUpdateSettings({ densityMode: e.target.value as LiquidityDensityMode })}
                                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[11px]"
                            >
                                <option value="FOCUSED">Focused (±2%)</option>
                                <option value="FULL">Full book</option>
                            </select>
                        </label>

                        <div
                            data-testid="liquidity-coverage-summary"
                            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 font-mono text-[10px] leading-snug text-[var(--text-secondary)]"
                        >
                            {coverageSummary.coverageLabel}
                        </div>
                    </div>
                )}
            </div>

            {inspectedCell && (
                <div
                    data-testid="liquidity-cell-inspector"
                    style={{ left: inspectedCell.x, top: inspectedCell.y }}
                    className="pointer-events-none absolute z-30 w-64 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 p-2 text-[11px] text-[var(--text-primary)] shadow-xl backdrop-blur-md space-y-1"
                >
                    <div className="flex items-center justify-between font-mono text-[10px] font-semibold">
                        <span>{inspectedCell.inspection.venue} · {inspectedCell.inspection.side} ${inspectedCell.inspection.price.toLocaleString()}</span>
                        <span className="text-[var(--text-secondary)]">{new Date(inspectedCell.inspection.sampledTimeMs).toISOString().slice(11, 19)} UTC</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1 font-mono text-[10.5px] tabular-nums">
                        <div>Displayed: {formatCompactUsd(inspectedCell.inspection.displayedUsd)}</div>
                        <div>
                            Net chg:{' '}
                            {inspectedCell.inspection.netChangeUsd === null
                                ? inspectedCell.inspection.netChangeStatus
                                : `${inspectedCell.inspection.netChangeUsd >= 0 ? '+' : ''}${formatCompactUsd(inspectedCell.inspection.netChangeUsd)}`}
                        </div>
                        <div>
                            Executions:{' '}
                            {inspectedCell.inspection.executedUsd === null
                                ? 'Unavailable'
                                : formatCompactUsd(inspectedCell.inspection.executedUsd)}
                        </div>
                        <div>Replenish: {inspectedCell.inspection.replenishmentStatus}</div>
                    </div>
                    <p className="text-[10px] leading-snug text-[var(--text-secondary)]">{inspectedCell.inspection.disclosure}</p>
                </div>
            )}
        </div>
    );
}
