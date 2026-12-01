'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { ChevronDown, ShieldCheck } from 'lucide-react';
import type {
    NetDriftPoint,
    NetDriftSummaryV1,
    WallDriftLevelRole,
    WallDriftVerdict,
} from '../../lib/options/net-drift';
import {
    projectUtcTimestampToX,
    resolvePermittedDriftAtTime,
} from './study-pane-settings';

export interface NetDriftPanelProps {
    data: NetDriftSummaryV1 | null;
    loading?: boolean;
    dataMode?: 'LIVE' | 'DEMO' | 'DEGRADED';
    theme?: 'dark' | 'light';
    timeToX?: (timeSec: number) => number | null;
    xToTimeSec?: (xPx: number) => number | null;
    visibleTimeBounds?: { fromSec: number; toSec: number } | null;
    rightGutterPx?: number;
    sharedCrosshairTimeSec?: number | null;
    onHoverTimeSec?: (timeSec: number | null) => void;
    venueLabel?: string;
    priceAtTimeSec?: (timeSec: number) => number | null;
    replayCursorMs?: number | null;
    upColor?: string;
    downColor?: string;
    netColor?: string;
    showGapShading?: boolean;
    hideInternalHeader?: boolean;
}

function formatUsdSigned(val: number): string {
    const abs = Math.abs(val);
    const sign = val > 0 ? '+' : val < 0 ? '-' : '';
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
    return `${sign}$${abs.toFixed(0)}`;
}

function formatAgeLabel(ageMs: number | null): string {
    if (ageMs === null) return 'No print in range';
    if (ageMs < 60_000) return 'Live obs (<1m)';
    const mins = Math.floor(ageMs / 60_000);
    if (mins < 60) return `Last obs ${mins}m ago`;
    const hrs = (mins / 60).toFixed(1);
    return `Last obs ${hrs}h ago`;
}

function verdictMeta(verdict: WallDriftVerdict): {
    label: string;
    short: string;
    className: string;
} {
    switch (verdict) {
        case 'HOLDING':
            return {
                label: 'HOLDING',
                short: 'HOLD',
                className: 'border-emerald-500/45 bg-emerald-500/15 text-[var(--bull)]',
            };
        case 'BREAK_RISK':
            return {
                label: 'BREAK RISK',
                short: 'BRK',
                className: 'border-rose-500/45 bg-rose-500/15 text-[var(--bear)]',
            };
        case 'SQUEEZE_RISK':
            return {
                label: 'SQUEEZE',
                short: 'SQZ',
                className: 'border-amber-500/45 bg-amber-500/15 text-[var(--gold)]',
            };
        default:
            return {
                label: 'NEUTRAL',
                short: 'NEU',
                className: 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]',
            };
    }
}

function shortLevelName(role: WallDriftLevelRole, fallback: string): string {
    switch (role) {
        case 'CALL_WALL':
            return 'CW';
        case 'PUT_WALL':
            return 'PW';
        case 'GAMMA_FLIP':
            return 'Flip';
        case 'UPPER_1SIGMA':
            return '+1σ';
        case 'LOWER_1SIGMA':
            return '-1σ';
        default:
            return fallback;
    }
}

function formatUtcTick(sec: number, spanSec: number): string {
    const d = new Date(sec * 1000);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    if (spanSec > 3 * 86_400) {
        return `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`;
    }
    if (hh === '00' && mm === '00') {
        return `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`;
    }
    return `${hh}:${mm}`;
}

export default function NetDriftPanel({
    data,
    loading = false,
    dataMode = 'LIVE',
    theme = 'dark',
    timeToX,
    xToTimeSec,
    visibleTimeBounds = null,
    rightGutterPx = 68,
    sharedCrosshairTimeSec = null,
    onHoverTimeSec,
    venueLabel = 'Binance Perp',
    priceAtTimeSec,
    replayCursorMs = null,
    upColor,
    downColor,
    netColor,
    showGapShading = true,
}: NetDriftPanelProps) {
    const canvasHostRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [size, setSize] = useState<{ w: number; h: number }>({ w: 900, h: 160 });

    useEffect(() => {
        const el = canvasHostRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const update = () => {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                setSize({ w: Math.floor(rect.width), h: Math.floor(rect.height) });
            }
        };
        const ro = new ResizeObserver(update);
        ro.observe(el);
        update();
        return () => ro.disconnect();
    }, []);

    const permittedSeries = useMemo<NetDriftPoint[]>(() => {
        const raw = data?.series ?? [];
        const filtered = replayCursorMs !== null ? raw.filter((pt) => pt.timestampMs <= replayCursorMs) : raw;
        return [...filtered].sort((a, b) => a.timestampMs - b.timestampMs);
    }, [data?.series, replayCursorMs]);

    const resolvedCrosshair = useMemo(() => {
        if (sharedCrosshairTimeSec === null) {
            const latest = permittedSeries[permittedSeries.length - 1] ?? null;
            return {
                point: latest,
                ageMs: latest && replayCursorMs !== null ? Math.max(0, replayCursorMs - latest.timestampMs) : 0,
                isSparse: !latest,
                price: priceAtTimeSec && latest ? priceAtTimeSec(Math.floor(latest.timestampMs / 1000)) : null,
            };
        }
        const resolved = resolvePermittedDriftAtTime(permittedSeries, sharedCrosshairTimeSec * 1000);
        return {
            point: resolved.point,
            ageMs: resolved.ageMs,
            isSparse: resolved.isSparse,
            price: priceAtTimeSec ? priceAtTimeSec(sharedCrosshairTimeSec) : null,
        };
    }, [permittedSeries, priceAtTimeSec, replayCursorMs, sharedCrosshairTimeSec]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const w = Math.max(160, size.w);
        const h = Math.max(90, size.h);
        const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const isLight = theme === 'light';
        const padLeft = 0;
        const gutter = Math.max(56, rightGutterPx);
        const padTop = 36;
        const axisHeight = 24;
        const plotW = Math.max(40, w - padLeft - gutter);
        const plotH = Math.max(24, h - padTop - axisHeight);

        const fallbackFromSec =
            visibleTimeBounds?.fromSec ??
            (permittedSeries.length ? permittedSeries[0].timestampMs / 1000 : Date.now() / 1000 - 3600);
        const fallbackToSec =
            visibleTimeBounds?.toSec ??
            (permittedSeries.length > 1
                ? permittedSeries[permittedSeries.length - 1].timestampMs / 1000
                : fallbackFromSec + 3600);

        const mapTimeSecToX = (timeSec: number): number | null => {
            if (timeToX) {
                const coord = timeToX(timeSec);
                if (coord !== null && Number.isFinite(coord)) return coord;
            }
            return projectUtcTimestampToX(timeSec * 1000, fallbackFromSec, fallbackToSec, plotW, padLeft);
        };

        // Visible domain & scaling (independent USD scale for Net Drift)
        let minVal = 0;
        let maxVal = 0;
        const plottedPts: Array<{ pt: NetDriftPoint; x: number }> = [];
        for (const pt of permittedSeries) {
            const x = mapTimeSecToX(pt.timestampMs / 1000);
            if (x === null || x < -40 || x > plotW + 40) continue;
            plottedPts.push({ pt, x });
            minVal = Math.min(minVal, pt.callDriftUsd, pt.putDriftUsd, pt.netDriftUsd);
            maxVal = Math.max(maxVal, pt.callDriftUsd, pt.putDriftUsd, pt.netDriftUsd);
        }

        if (plottedPts.length === 0 && permittedSeries.length > 0) {
            for (const pt of permittedSeries) {
                minVal = Math.min(minVal, pt.callDriftUsd, pt.putDriftUsd, pt.netDriftUsd);
                maxVal = Math.max(maxVal, pt.callDriftUsd, pt.putDriftUsd, pt.netDriftUsd);
            }
        }

        const span = Math.max(1000, maxVal - minVal);
        minVal -= span * 0.1;
        maxVal += span * 0.1;
        const domainSpan = Math.max(1, maxVal - minVal);

        const yForVal = (val: number) => padTop + ((maxVal - val) / domainSpan) * plotH;

        // Horizontal gridlines
        ctx.save();
        ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(148, 163, 184, 0.1)';
        ctx.lineWidth = 1;
        for (const frac of [0.25, 0.5, 0.75]) {
            const gy = Math.round(padTop + plotH * frac) + 0.5;
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.lineTo(plotW, gy);
            ctx.stroke();
        }
        ctx.restore();

        // Sparse coverage shading across gaps > 5 minutes
        if (showGapShading && plottedPts.length >= 2) {
            ctx.save();
            ctx.fillStyle = isLight ? 'rgba(100, 116, 139, 0.08)' : 'rgba(148, 163, 184, 0.07)';
            for (let i = 1; i < plottedPts.length; i++) {
                const prev = plottedPts[i - 1];
                const curr = plottedPts[i];
                if (curr.pt.timestampMs - prev.pt.timestampMs > 5 * 60_000) {
                    const xStart = Math.max(0, prev.x);
                    const xEnd = Math.min(plotW, curr.x);
                    if (xEnd > xStart + 1) {
                        ctx.fillRect(xStart, padTop, xEnd - xStart, plotH);
                    }
                }
            }
            ctx.restore();
        }

        // Right price axis divider matching lightweight-charts gutter
        ctx.save();
        ctx.strokeStyle = isLight ? '#E2E8F0' : '#263346';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(plotW + 0.5, 0);
        ctx.lineTo(plotW + 0.5, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, h - axisHeight + 0.5);
        ctx.lineTo(w, h - axisHeight + 0.5);
        ctx.stroke();
        ctx.restore();

        // Zero baseline
        const yZero = yForVal(0);
        ctx.save();
        ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.25)' : 'rgba(148, 163, 184, 0.28)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(0, yZero);
        ctx.lineTo(plotW, yZero);
        ctx.stroke();
        ctx.restore();

        const callStroke = upColor || (isLight ? '#059669' : '#0ECB81');
        const putStroke = downColor || (isLight ? '#DC2626' : '#F6465D');
        const netStroke = netColor || (isLight ? '#D97706' : '#F0B90B');

        if (plottedPts.length >= 1) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, plotW, h - axisHeight);
            ctx.clip();

            const drawLine = (getter: (p: NetDriftPoint) => number, color: string, lineWidth: number) => {
                ctx.save();
                ctx.strokeStyle = color;
                ctx.lineWidth = lineWidth;
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                ctx.beginPath();
                plottedPts.forEach(({ pt, x }, idx) => {
                    const y = yForVal(getter(pt));
                    if (idx === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                });
                if (plottedPts.length === 1) {
                    const { pt, x } = plottedPts[0];
                    ctx.arc(x, yForVal(getter(pt)), 3, 0, Math.PI * 2);
                }
                ctx.stroke();
                ctx.restore();
            };

            drawLine((p) => p.callDriftUsd, callStroke, 1.5);
            drawLine((p) => p.putDriftUsd, putStroke, 1.5);
            drawLine((p) => p.netDriftUsd, netStroke, 2.2);

            ctx.restore();
        } else {
            ctx.save();
            ctx.font = '500 12px Inter, sans-serif';
            ctx.fillStyle = isLight ? '#64748B' : '#848E9C';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
                replayCursorMs !== null
                    ? 'No historical Deribit options prints permitted at this replay window'
                    : 'No Deribit options prints in the visible time range',
                plotW * 0.5,
                padTop + plotH * 0.5,
            );
            ctx.restore();
        }

        // Right Y scale labels
        ctx.font = '500 11px Inter, sans-serif';
        ctx.fillStyle = isLight ? '#475569' : '#94A3B8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(formatUsdSigned(maxVal), plotW + 8, padTop + 8);
        ctx.fillText('$0', plotW + 8, yZero);
        ctx.fillText(formatUsdSigned(minVal), plotW + 8, padTop + plotH - 8);

        const latestPt = plottedPts[plottedPts.length - 1]?.pt ?? permittedSeries[permittedSeries.length - 1] ?? null;
        if (latestPt) {
            const ly = Math.max(padTop + 10, Math.min(padTop + plotH - 10, yForVal(latestPt.netDriftUsd)));
            ctx.fillStyle = netStroke;
            ctx.beginPath();
            ctx.roundRect(plotW + 4, ly - 9, Math.max(46, gutter - 8), 18, 3);
            ctx.fill();
            ctx.fillStyle = '#0B0E11';
            ctx.font = '600 11px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(formatUsdSigned(latestPt.netDriftUsd), plotW + gutter / 2, ly);
        }

        // Single bottom UTC time axis aligned directly to price chart scale
        const spanSec = Math.max(60, fallbackToSec - fallbackFromSec);
        ctx.save();
        ctx.font = '500 11px Inter, sans-serif';
        ctx.fillStyle = isLight ? '#475569' : '#848E9C';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        for (const frac of [0.1, 0.3, 0.5, 0.7, 0.9]) {
            const tickSec = fallbackFromSec + spanSec * frac;
            const tx = mapTimeSecToX(tickSec);
            if (tx !== null && tx > 28 && tx < plotW - 28) {
                ctx.fillText(formatUtcTick(tickSec, spanSec), tx, h - axisHeight / 2);
            }
        }
        ctx.restore();

        // Synced crosshair vertical line at sharedCrosshairTimeSec
        if (sharedCrosshairTimeSec !== null) {
            const hx = mapTimeSecToX(sharedCrosshairTimeSec);
            if (hx !== null && hx >= 0 && hx <= plotW) {
                ctx.save();
                ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.5)' : 'rgba(234, 236, 239, 0.55)';
                ctx.lineWidth = 1;
                ctx.setLineDash([3, 3]);
                ctx.beginPath();
                ctx.moveTo(Math.round(hx) + 0.5, 0);
                ctx.lineTo(Math.round(hx) + 0.5, h - axisHeight);
                ctx.stroke();
                ctx.restore();

                const pt = resolvedCrosshair.point;
                if (pt) {
                    const ptX = mapTimeSecToX(pt.timestampMs / 1000);
                    if (ptX !== null && ptX >= 0 && ptX <= plotW) {
                        const dot = (y: number, col: string) => {
                            ctx.fillStyle = col;
                            ctx.beginPath();
                            ctx.arc(ptX, y, 3.5, 0, Math.PI * 2);
                            ctx.fill();
                        };
                        dot(yForVal(pt.callDriftUsd), callStroke);
                        dot(yForVal(pt.putDriftUsd), putStroke);
                        dot(yForVal(pt.netDriftUsd), netStroke);
                    }
                }
            }
        }
    }, [
        downColor,
        netColor,
        permittedSeries,
        replayCursorMs,
        resolvedCrosshair.point,
        rightGutterPx,
        sharedCrosshairTimeSec,
        showGapShading,
        size,
        theme,
        timeToX,
        upColor,
        visibleTimeBounds,
    ]);

    if (dataMode === 'DEMO') {
        return (
            <div
                data-testid="net-drift-panel"
                className="flex h-full min-h-0 w-full items-center justify-center bg-[var(--bg-canvas)] px-4 text-center text-[13px] text-[var(--text-secondary)]"
            >
                Deribit Live Options Net Drift requires LIVE mode (or historical options trades when available).
            </div>
        );
    }

    if (!data && loading) {
        return (
            <div
                data-testid="net-drift-panel"
                className="flex h-full min-h-0 w-full items-center justify-center bg-[var(--bg-canvas)] px-4 text-[13px] text-[var(--text-secondary)]"
            >
                Loading Deribit BTC option prints…
            </div>
        );
    }

    const activePt = resolvedCrosshair.point;

    return (
        <div
            data-testid="net-drift-panel"
            data-crosshair-time={sharedCrosshairTimeSec ? String(sharedCrosshairTimeSec) : ''}
            className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--bg-canvas)] font-sans"
        >
            {/* Compact Top-Right Crosshair Readout & Wall Hold/Break Popover inside Pane */}
            <div className="pointer-events-none absolute right-[76px] top-2 z-20 flex flex-wrap items-center justify-end gap-2 text-[12px]">
                <div
                    data-testid="net-drift-crosshair-readout"
                    className="pointer-events-auto flex flex-wrap items-center gap-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/88 px-2.5 py-1 tabular-nums backdrop-blur-sm"
                >
                    {sharedCrosshairTimeSec !== null && (
                        <span className="text-[var(--text-secondary)]">
                            {new Date(sharedCrosshairTimeSec * 1000).toISOString().slice(11, 16)} UTC
                        </span>
                    )}
                    {resolvedCrosshair.price !== null && (
                        <span className="font-medium text-[var(--text-primary)]">
                            {venueLabel}: ${resolvedCrosshair.price.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                        </span>
                    )}
                    <span className="font-medium text-[var(--bull)]">
                        Call {activePt ? formatUsdSigned(activePt.callDriftUsd) : '—'}
                    </span>
                    <span className="font-medium text-[var(--bear)]">
                        Put {activePt ? formatUsdSigned(activePt.putDriftUsd) : '—'}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                        Deribit · {formatAgeLabel(resolvedCrosshair.ageMs)}
                    </span>
                </div>

                <Popover.Root>
                    <Popover.Trigger asChild>
                        <button
                            type="button"
                            data-testid="net-drift-walls-popover-btn"
                            className="pointer-events-auto inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/92 px-2 py-1 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/50 cursor-pointer"
                        >
                            <ShieldCheck className="size-3.5 text-[var(--gold)]" />
                            <span>Walls</span>
                            <ChevronDown className="size-3 opacity-75" />
                        </button>
                    </Popover.Trigger>
                    <Popover.Portal>
                        <Popover.Content
                            side="top"
                            align="end"
                            sideOffset={6}
                            data-testid="net-drift-wall-table"
                            className="z-[90] w-[410px] max-w-[94vw] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 font-sans text-[12px] text-[var(--text-primary)] shadow-2xl"
                        >
                            <div className="mb-2 flex items-center justify-between text-[12px] font-medium text-[var(--text-secondary)]">
                                <span>Deribit Wall Flow Confirmation</span>
                                <span>Hold vs Break</span>
                            </div>
                            <table className="w-full border-collapse tabular-nums">
                                <thead>
                                    <tr className="border-b border-[var(--border-subtle)] text-left text-[11px] text-[var(--text-muted)]">
                                        <th className="pb-1 pr-2 font-medium">Level</th>
                                        <th className="pb-1 pr-2 text-right font-medium">Call Δ</th>
                                        <th className="pb-1 pr-2 text-right font-medium">Put Δ</th>
                                        <th className="pb-1 text-right font-medium">Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {(data?.wallLevels ?? []).map((wl) => {
                                        const badge = verdictMeta(wl.verdict);
                                        return (
                                            <tr
                                                key={wl.id}
                                                title={wl.reason}
                                                className="border-b border-[var(--border-subtle)]/50 last:border-b-0"
                                            >
                                                <td className="py-1.5 pr-2">
                                                    <div className="font-medium text-[var(--text-primary)]">{wl.label}</div>
                                                    <div className="text-[11px] text-[var(--text-secondary)]">
                                                        ${wl.strike.toLocaleString()} ({wl.distancePct >= 0 ? '+' : ''}
                                                        {wl.distancePct}%)
                                                    </div>
                                                </td>
                                                <td className={`py-1.5 pr-2 text-right font-medium ${wl.netCallDriftUsd >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>
                                                    {wl.tradeCount > 0 ? formatUsdSigned(wl.netCallDriftUsd) : '—'}
                                                </td>
                                                <td className={`py-1.5 pr-2 text-right font-medium ${wl.netPutDriftUsd >= 0 ? 'text-[var(--bear)]' : 'text-[var(--bull)]'}`}>
                                                    {wl.tradeCount > 0 ? formatUsdSigned(wl.netPutDriftUsd) : '—'}
                                                </td>
                                                <td className="py-1.5 text-right">
                                                    <span className={`inline-block rounded border px-1.5 py-0.5 text-[11px] font-medium ${badge.className}`}>
                                                        {badge.label}
                                                    </span>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </Popover.Content>
                    </Popover.Portal>
                </Popover.Root>
            </div>

            {/* Full-Width Timestamp-Synced Canvas */}
            <div
                ref={canvasHostRef}
                className="relative min-h-0 flex-1 w-full"
                onPointerMove={(e) => {
                    if (!onHoverTimeSec || !xToTimeSec) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const localX = e.clientX - rect.left;
                    const tSec = xToTimeSec(localX);
                    onHoverTimeSec(tSec);
                }}
                onPointerLeave={() => {
                    onHoverTimeSec?.(null);
                }}
            >
                <canvas ref={canvasRef} className="block size-full" />
            </div>
        </div>
    );
}
