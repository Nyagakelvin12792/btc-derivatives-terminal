'use client';

import React from 'react';
import { Maximize2, PanelBottom, X } from 'lucide-react';
import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';
import { formatTerminalPrice, formatTerminalUsdCompact } from './terminal-theme';
import { FlowLegend, priceAt, type PriceTick } from './FlowLegend';
import type { LowerStudyStyleSettings } from './study-pane-settings';
import SidePaneResizeDivider from './SidePaneResizeDivider';
import MetricTooltip from './MetricTooltip';

interface RightNetDriftSidebarProps {
    width: number;
    onResizeWidth: (width: number) => void;
    onClose: () => void;
    light: boolean;
    venueLabel: string;
    dteFilterLabel: string;
    data: NetDriftSummaryV1 | null;
    unavailableReason: string;
    style: Partial<LowerStudyStyleSettings>;
    onStyleChange: (patch: Partial<LowerStudyStyleSettings>) => void;
    prices: readonly PriceTick[];
    sharedCrosshairTimeSec: number | null;
    floatingOpen: boolean;
    onToggleFloating: () => void;
    onDockBelow: () => void;
}

/**
 * Right analytical sidebar drawer for Net Drift controls, coverage status,
 * leg toggles, and wall strike flows without covering the price plot.
 */
export default function RightNetDriftSidebar({
    width,
    onResizeWidth,
    onClose,
    light,
    venueLabel,
    dteFilterLabel,
    data,
    unavailableReason,
    style,
    onStyleChange,
    prices,
    sharedCrosshairTimeSec,
    floatingOpen,
    onToggleFloating,
    onDockBelow,
}: RightNetDriftSidebarProps) {
    const activePoint = data?.series?.length
        ? sharedCrosshairTimeSec !== null
            ? data.series.findLast((pt) => pt.timestampMs / 1000 <= sharedCrosshairTimeSec) ?? data.series.at(-1) ?? null
            : data.series.at(-1) ?? null
        : null;
    const refTimeSec = sharedCrosshairTimeSec ?? (activePoint ? Math.round(activePoint.timestampMs / 1000) : prices.at(-1)?.time ?? null);
    const activePrice = refTimeSec !== null ? priceAt(prices, refTimeSec) ?? prices.at(-1)?.close ?? null : null;
    const netValue = activePoint?.netDriftUsd ?? null;
    const windowLabel = data ? `${data.windowMinutes >= 60 ? `${Math.round(data.windowMinutes / 60)}h` : `${data.windowMinutes}m`}` : '—';

    return (
        <div
            className="col-start-2 row-span-full flex min-h-0 h-full max-md:fixed max-md:inset-0 max-md:z-50 max-md:w-full max-md:bg-[var(--bg-surface)]"
            data-testid="right-sidebar-net-drift-wrap"
            style={{ ['--right-sidebar-w' as string]: `${width}px` }}
        >
            <div className="hidden md:flex">
                <SidePaneResizeDivider
                    paneLabel="Net Drift"
                    width={width}
                    onChangeWidth={onResizeWidth}
                />
            </div>
            <aside
                data-testid="right-sidebar-net-drift"
                aria-label="Net Drift analytical panel"
                onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                        e.stopPropagation();
                        onClose();
                    }
                }}
                onWheel={(e) => e.stopPropagation()}
                className="flex h-full min-h-0 w-full md:w-[var(--right-sidebar-w)] flex-col overflow-auto border-l border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--text-primary)] tabular-nums"
            >
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <strong className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
                            Net Drift
                        </strong>
                        <span className="text-[11px] text-[var(--text-secondary)]">· Deribit USD</span>
                        <MetricTooltip metricId="NET_DRIFT" />
                    </div>
                    <button
                        type="button"
                        aria-label="Close Net Drift panel"
                        onClick={onClose}
                        className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                        <X className="size-3.5" aria-hidden="true" />
                    </button>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <button
                        type="button"
                        data-testid="right-sidebar-net-drift-floating-btn"
                        aria-pressed={floatingOpen}
                        onClick={onToggleFloating}
                        className={`inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                            floatingOpen
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                        }`}
                    >
                        <Maximize2 className="size-3" aria-hidden="true" />
                        <span>Floating window</span>
                    </button>
                    <button
                        type="button"
                        data-testid="right-sidebar-net-drift-dock-btn"
                        onClick={onDockBelow}
                        className="inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
                    >
                        <PanelBottom className="size-3" aria-hidden="true" />
                        <span>Dock below</span>
                    </button>
                </div>

                <div className="mt-3">
                    <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                        <span>Visible series &amp; toggles</span>
                        <span>{venueLabel} · {dteFilterLabel}</span>
                    </div>
                    <FlowLegend
                        style={style}
                        change={onStyleChange}
                        light={light}
                        point={activePoint}
                        price={activePrice}
                    />
                </div>

                {unavailableReason ? (
                    <div
                        role="status"
                        className="mt-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-[11px] leading-relaxed text-[var(--text-secondary)]"
                    >
                        {unavailableReason}
                    </div>
                ) : !data ? (
                    <p className="mt-3 text-[11px] text-[var(--text-secondary)]">Waiting for Deribit options flow…</p>
                ) : (
                    <div className="mt-3 space-y-2.5">
                        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                                <span>Window: {windowLabel}</span>
                                <span>{data.historyComplete ? 'Full range' : 'Partial history'}</span>
                            </div>
                            <div className="flex items-center justify-between text-[12px]">
                                <span className="text-[var(--text-secondary)]">Current Net Drift</span>
                                <strong className={netValue !== null && netValue >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}>
                                    {netValue !== null ? formatTerminalUsdCompact(netValue) : '—'}
                                </strong>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                                <span>Spot reference ({venueLabel})</span>
                                <span className="font-medium text-[var(--text-primary)]">
                                    {activePrice !== null ? formatTerminalPrice(activePrice) : '—'}
                                </span>
                            </div>
                        </div>

                        {data.wallLevels && data.wallLevels.length > 0 && (
                            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                                <div className="mb-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                                    Key strike flows ({dteFilterLabel})
                                </div>
                                <div className="space-y-1">
                                    {data.wallLevels.slice(0, 6).map((wall) => (
                                        <div
                                            key={`${wall.label}-${wall.strike}`}
                                            className="flex items-center justify-between gap-2 text-[11px]"
                                        >
                                            <span className="truncate text-[var(--text-primary)]">
                                                {wall.label} · ${wall.strike.toLocaleString()}
                                            </span>
                                            <span className="shrink-0 text-[var(--text-secondary)]">
                                                {wall.tradeCount}t
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </aside>
        </div>
    );
}
