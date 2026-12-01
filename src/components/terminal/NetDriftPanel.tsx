'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { ChevronDown, Maximize2, ShieldCheck, ZoomIn } from 'lucide-react';
import type {
    NetDriftPoint,
    NetDriftSummaryV1,
    WallDriftVerdict,
} from '../../lib/options/net-drift';
import {
    projectUtcTimestampToX,
    resolvePermittedDriftAtTime,
} from './study-pane-settings';

export type PriceDriftRelationKind =
    | 'CONFIRMED_BULL'
    | 'CONFIRMED_BEAR'
    | 'BULL_DIVERGENCE'
    | 'BEAR_DIVERGENCE'
    | 'BALANCED';

export interface PriceDriftRelation {
    kind: PriceDriftRelationKind;
    label: string;
    detail: string;
    priceChangePct: number;
    driftChangeUsd: number;
}

function closestPriceAtSec(
    sortedPricePts: ReadonlyArray<{ timeSec: number; close: number }>,
    targetSec: number,
    fallbackPrice: number,
): number {
    if (!sortedPricePts.length) return fallbackPrice;
    let lo = 0;
    let hi = sortedPricePts.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (sortedPricePts[mid].timeSec === targetSec) return sortedPricePts[mid].close;
        if (sortedPricePts[mid].timeSec < targetSec) lo = mid + 1;
        else hi = mid - 1;
    }
    const candA = sortedPricePts[Math.max(0, Math.min(sortedPricePts.length - 1, lo))];
    const candB = sortedPricePts[Math.max(0, Math.min(sortedPricePts.length - 1, hi))];
    const chosen =
        Math.abs(candA.timeSec - targetSec) <= Math.abs(candB.timeSec - targetSec) ? candA : candB;
    return chosen.close > 0 ? chosen.close : fallbackPrice;
}

/**
 * Compares BTC spot price direction against cumulative Deribit Net Drift (`Call - Put`)
 * across the active flow series so traders immediately spot confirmation vs divergence.
 */
export function computePriceDriftRelation(
    series: readonly NetDriftPoint[],
    pricePoints: ReadonlyArray<{ timeSec: number; close: number }>,
): PriceDriftRelation {
    if (series.length < 2) {
        return {
            kind: 'BALANCED',
            label: 'Awaiting Flow',
            detail: 'Need at least two Deribit options flow buckets to compare price vs net drift.',
            priceChangePct: 0,
            driftChangeUsd: 0,
        };
    }

    const first = series[0];
    const last = series[series.length - 1];
    const driftChangeUsd = last.netDriftUsd - first.netDriftUsd;

    const sortedPrices = [...pricePoints]
        .filter((p) => Number.isFinite(p.timeSec) && Number.isFinite(p.close) && p.close > 0)
        .sort((a, b) => a.timeSec - b.timeSec);

    const startPrice = closestPriceAtSec(sortedPrices, Math.round(first.timestampMs / 1000), first.spotPrice);
    const endPrice = closestPriceAtSec(sortedPrices, Math.round(last.timestampMs / 1000), last.spotPrice);
    const priceChangePct = startPrice > 0 ? ((endPrice - startPrice) / startPrice) * 100 : 0;

    const driftMeaningful = Math.abs(driftChangeUsd) >= 15_000;
    const priceUp = priceChangePct >= 0.08;
    const priceDown = priceChangePct <= -0.08;

    if (!driftMeaningful) {
        return {
            kind: 'BALANCED',
            label: 'Balanced Flow',
            detail: 'Light cumulative net options drift across this flow window.',
            priceChangePct,
            driftChangeUsd,
        };
    }
    if (priceUp && driftChangeUsd > 0) {
        return {
            kind: 'CONFIRMED_BULL',
            label: 'Price ↑ Confirmed',
            detail: 'BTC rising alongside positive Call − Put options drift (calls bought / puts sold).',
            priceChangePct,
            driftChangeUsd,
        };
    }
    if (priceDown && driftChangeUsd < 0) {
        return {
            kind: 'CONFIRMED_BEAR',
            label: 'Price ↓ Confirmed',
            detail: 'BTC falling alongside negative Call − Put options drift (puts bought / calls overwritten).',
            priceChangePct,
            driftChangeUsd,
        };
    }
    if (priceDown && driftChangeUsd > 0) {
        return {
            kind: 'BULL_DIVERGENCE',
            label: 'Bullish Divergence',
            detail: 'Price pulling back while net options flow drifts bullish (put selling / call demand).',
            priceChangePct,
            driftChangeUsd,
        };
    }
    if (priceUp && driftChangeUsd < 0) {
        return {
            kind: 'BEAR_DIVERGENCE',
            label: 'Bearish Divergence',
            detail: 'Price lifting while net options flow drifts bearish (put buying / call overwriting).',
            priceChangePct,
            driftChangeUsd,
        };
    }
    return driftChangeUsd > 0
        ? {
              kind: 'BULL_DIVERGENCE',
              label: 'Bullish Flow Lead',
              detail: 'Flat BTC price while options flow builds net positive drift.',
              priceChangePct,
              driftChangeUsd,
          }
        : {
              kind: 'BEAR_DIVERGENCE',
              label: 'Bearish Flow Lead',
              detail: 'Flat BTC price while options flow builds net negative drift.',
              priceChangePct,
              driftChangeUsd,
          };
}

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
    priceBars?: ReadonlyArray<{ time: number; close: number }>;
    replayCursorMs?: number | null;
    upColor?: string;
    downColor?: string;
    netColor?: string;
    showGapShading?: boolean;
    showPriceOverlay?: boolean;
    showCallPutBreakdown?: boolean;
    onTogglePriceOverlay?: () => void;
    onToggleCallPutBreakdown?: () => void;
    onZoomToTimeWindow?: (fromSec: number, toSec: number) => void;
    hideInternalHeader?: boolean;
}

function formatUsdSigned(val: number): string {
    const abs = Math.abs(val);
    const sign = val > 0 ? '+' : val < 0 ? '-' : '';
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
    return `${sign}$${abs.toFixed(0)}`;
}

function formatPriceCompact(val: number): string {
    return `$${Math.round(val).toLocaleString()}`;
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
    className: string;
} {
    switch (verdict) {
        case 'HOLDING':
            return {
                label: 'HOLDING',
                className: 'border-emerald-500/45 bg-emerald-500/15 text-[var(--bull)]',
            };
        case 'BREAK_RISK':
            return {
                label: 'BREAK RISK',
                className: 'border-rose-500/45 bg-rose-500/15 text-[var(--bear)]',
            };
        case 'SQUEEZE_RISK':
            return {
                label: 'SQUEEZE',
                className: 'border-amber-500/45 bg-amber-500/15 text-[var(--gold)]',
            };
        default:
            return {
                label: 'NEUTRAL',
                className: 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]',
            };
    }
}

function relationBadgeClass(kind: PriceDriftRelationKind): string {
    switch (kind) {
        case 'CONFIRMED_BULL':
            return 'border-emerald-500/45 bg-emerald-500/15 text-[var(--bull)]';
        case 'CONFIRMED_BEAR':
            return 'border-rose-500/45 bg-rose-500/15 text-[var(--bear)]';
        case 'BULL_DIVERGENCE':
            return 'border-sky-400/45 bg-sky-500/15 text-sky-300';
        case 'BEAR_DIVERGENCE':
            return 'border-amber-400/45 bg-amber-500/15 text-amber-300';
        default:
            return 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]';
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
    priceBars = [],
    replayCursorMs = null,
    upColor,
    downColor,
    showGapShading = true,
    showPriceOverlay = true,
    showCallPutBreakdown,
    onToggleCallPutBreakdown,
    onZoomToTimeWindow,
}: NetDriftPanelProps) {
    const canvasHostRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [size, setSize] = useState<{ w: number; h: number }>({ w: 900, h: 160 });
    const [fitMode, setFitMode] = useState<'CHART_SYNC' | 'FIT_FLOW'>('CHART_SYNC');
    const [localShowLegs, setLocalShowLegs] = useState(false);

    const showLegs = showCallPutBreakdown ?? localShowLegs;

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

    const normalizedPricePoints = useMemo<Array<{ timeSec: number; close: number }>>(() => {
        if (priceBars.length > 0) {
            return priceBars
                .filter((b) => Number.isFinite(b.time) && Number.isFinite(b.close) && b.close > 0)
                .map((b) => ({ timeSec: b.time, close: b.close }));
        }
        return permittedSeries
            .filter((pt) => pt.spotPrice > 0)
            .map((pt) => ({ timeSec: Math.floor(pt.timestampMs / 1000), close: pt.spotPrice }));
    }, [permittedSeries, priceBars]);

    const relation = useMemo(
        () => computePriceDriftRelation(permittedSeries, normalizedPricePoints),
        [normalizedPricePoints, permittedSeries],
    );

    const flowSpanSec = useMemo(() => {
        if (permittedSeries.length < 2) return null;
        const firstSec = Math.floor(permittedSeries[0].timestampMs / 1000);
        const lastSec = Math.ceil(permittedSeries[permittedSeries.length - 1].timestampMs / 1000);
        const pad = Math.max(120, Math.round((lastSec - firstSec) * 0.04));
        return { fromSec: firstSec - pad, toSec: lastSec + pad, rawFirstSec: firstSec, rawLastSec: lastSec };
    }, [permittedSeries]);

    const isNarrowCoverageInChart = useMemo(() => {
        if (!flowSpanSec || !visibleTimeBounds) return false;
        const visibleSpan = Math.max(60, visibleTimeBounds.toSec - visibleTimeBounds.fromSec);
        const covSpan = Math.max(60, flowSpanSec.rawLastSec - flowSpanSec.rawFirstSec);
        return covSpan / visibleSpan < 0.18;
    }, [flowSpanSec, visibleTimeBounds]);

    const resolvedCrosshair = useMemo(() => {
        if (sharedCrosshairTimeSec === null) {
            const latest = permittedSeries[permittedSeries.length - 1] ?? null;
            return {
                point: latest,
                ageMs: latest && replayCursorMs !== null ? Math.max(0, replayCursorMs - latest.timestampMs) : 0,
                isSparse: !latest,
                price: priceAtTimeSec && latest ? priceAtTimeSec(Math.floor(latest.timestampMs / 1000)) : latest?.spotPrice ?? null,
            };
        }
        const resolved = resolvePermittedDriftAtTime(permittedSeries, sharedCrosshairTimeSec * 1000);
        return {
            point: resolved.point,
            ageMs: resolved.ageMs,
            isSparse: resolved.isSparse,
            price:
                (priceAtTimeSec ? priceAtTimeSec(sharedCrosshairTimeSec) : null) ??
                resolved.point?.spotPrice ??
                null,
        };
    }, [permittedSeries, priceAtTimeSec, replayCursorMs, sharedCrosshairTimeSec]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const w = Math.max(160, size.w);
        const h = Math.max(96, size.h);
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

        const useFitFlow = fitMode === 'FIT_FLOW' && flowSpanSec !== null;
        const fallbackFromSec = useFitFlow
            ? flowSpanSec.fromSec
            : visibleTimeBounds?.fromSec ??
              (permittedSeries.length ? permittedSeries[0].timestampMs / 1000 : Date.now() / 1000 - 3600);
        const fallbackToSec = useFitFlow
            ? flowSpanSec.toSec
            : visibleTimeBounds?.toSec ??
              (permittedSeries.length > 1
                  ? permittedSeries[permittedSeries.length - 1].timestampMs / 1000
                  : fallbackFromSec + 3600);

        const mapTimeSecToX = (timeSec: number): number | null => {
            if (!useFitFlow && timeToX) {
                const coord = timeToX(timeSec);
                if (coord !== null && Number.isFinite(coord)) return coord;
            }
            return projectUtcTimestampToX(timeSec * 1000, fallbackFromSec, fallbackToSec, plotW, padLeft);
        };

        // Project Net Drift points including edge neighbors so clipped lines connect cleanly to pane edges
        const mappedAll: Array<{ pt: NetDriftPoint; x: number }> = [];
        for (const pt of permittedSeries) {
            const x = mapTimeSecToX(pt.timestampMs / 1000);
            if (x !== null && Number.isFinite(x)) {
                mappedAll.push({ pt, x });
            }
        }
        let firstVis = mappedAll.findIndex((item) => item.x >= -2);
        let lastVis = -1;
        for (let i = mappedAll.length - 1; i >= 0; i--) {
            if (mappedAll[i].x <= plotW + 2) {
                lastVis = i;
                break;
            }
        }
        const plottedPts =
            firstVis >= 0 && lastVis >= firstVis
                ? mappedAll.slice(Math.max(0, firstVis - 1), Math.min(mappedAll.length, lastVis + 2))
                : [];

        // Independent USD Y-scale for Net Drift (and optionally Call/Put legs if enabled)
        let minVal = 0;
        let maxVal = 0;
        const scaleSource = plottedPts.length > 0 ? plottedPts.map((p) => p.pt) : permittedSeries;
        for (const pt of scaleSource) {
            minVal = Math.min(minVal, pt.netDriftUsd);
            maxVal = Math.max(maxVal, pt.netDriftUsd);
            if (showLegs) {
                minVal = Math.min(minVal, pt.callDriftUsd, pt.putDriftUsd);
                maxVal = Math.max(maxVal, pt.callDriftUsd, pt.putDriftUsd);
            }
        }

        const span = Math.max(1_000, maxVal - minVal);
        minVal -= span * 0.12;
        maxVal += span * 0.12;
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

        // Flow Start Marker when chart history extends earlier than Deribit option trade window
        if (!useFitFlow && mappedAll.length > 0) {
            const startX = mappedAll[0].x;
            if (startX > 16 && startX < plotW - 16) {
                ctx.save();
                ctx.fillStyle = isLight ? 'rgba(100, 116, 139, 0.06)' : 'rgba(15, 23, 42, 0.35)';
                ctx.fillRect(0, padTop, startX, plotH);
                ctx.strokeStyle = isLight ? 'rgba(100, 116, 139, 0.4)' : 'rgba(148, 163, 184, 0.32)';
                ctx.setLineDash([4, 4]);
                ctx.beginPath();
                ctx.moveTo(Math.round(startX) + 0.5, padTop);
                ctx.lineTo(Math.round(startX) + 0.5, padTop + plotH);
                ctx.stroke();
                ctx.font = '500 10px Inter, sans-serif';
                ctx.fillStyle = isLight ? '#64748B' : '#848E9C';
                ctx.textAlign = 'left';
                ctx.textBaseline = 'top';
                ctx.fillText('Flow start', startX + 6, padTop + 6);
                ctx.restore();
            }
        }

        // Sparse coverage shading across internal gaps > 5 minutes
        if (showGapShading && plottedPts.length >= 2) {
            ctx.save();
            ctx.fillStyle = isLight ? 'rgba(100, 116, 139, 0.08)' : 'rgba(148, 163, 184, 0.08)';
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

        // Right price axis divider & bottom UTC axis line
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
        const yZero = Math.max(padTop, Math.min(padTop + plotH, yForVal(0)));
        ctx.save();
        ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.25)' : 'rgba(148, 163, 184, 0.28)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(0, yZero);
        ctx.lineTo(plotW, yZero);
        ctx.stroke();
        ctx.restore();

        const bullStroke = upColor || (isLight ? '#059669' : '#0ECB81');
        const bearStroke = downColor || (isLight ? '#DC2626' : '#F6465D');

        if (plottedPts.length >= 1) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, padTop, plotW, plotH);
            ctx.clip();

            const traceNetPath = () => {
                ctx.beginPath();
                plottedPts.forEach(({ pt, x }, idx) => {
                    const y = yForVal(pt.netDriftUsd);
                    if (idx === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                });
            };

            const traceAreaPath = () => {
                ctx.beginPath();
                ctx.moveTo(plottedPts[0].x, yZero);
                for (const { pt, x } of plottedPts) {
                    ctx.lineTo(x, yForVal(pt.netDriftUsd));
                }
                ctx.lineTo(plottedPts[plottedPts.length - 1].x, yZero);
                ctx.closePath();
            };

            // Positive (bullish Net Drift) half above zero line
            if (yZero > padTop) {
                ctx.save();
                ctx.beginPath();
                ctx.rect(0, padTop, plotW, Math.max(0, yZero - padTop));
                ctx.clip();
                traceAreaPath();
                ctx.fillStyle = isLight ? 'rgba(5, 150, 105, 0.16)' : 'rgba(14, 203, 129, 0.18)';
                ctx.fill();
                traceNetPath();
                ctx.strokeStyle = bullStroke;
                ctx.lineWidth = 2;
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                ctx.stroke();
                ctx.restore();
            }

            // Negative (bearish Net Drift) half below zero line
            if (yZero < padTop + plotH) {
                ctx.save();
                ctx.beginPath();
                ctx.rect(0, yZero, plotW, Math.max(0, padTop + plotH - yZero));
                ctx.clip();
                traceAreaPath();
                ctx.fillStyle = isLight ? 'rgba(220, 38, 38, 0.16)' : 'rgba(246, 70, 93, 0.18)';
                ctx.fill();
                traceNetPath();
                ctx.strokeStyle = bearStroke;
                ctx.lineWidth = 2;
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                ctx.stroke();
                ctx.restore();
            }

            // Optional Call / Put breakdown lines ONLY when toggled by user (prevents parallel line clutter)
            if (showLegs) {
                const drawThinLeg = (getter: (p: NetDriftPoint) => number, col: string) => {
                    ctx.save();
                    ctx.strokeStyle = col;
                    ctx.lineWidth = 1.2;
                    ctx.setLineDash([4, 3]);
                    ctx.beginPath();
                    plottedPts.forEach(({ pt, x }, idx) => {
                        const y = yForVal(getter(pt));
                        if (idx === 0) ctx.moveTo(x, y);
                        else ctx.lineTo(x, y);
                    });
                    ctx.stroke();
                    ctx.restore();
                };
                drawThinLeg((p) => p.callDriftUsd, bullStroke);
                drawThinLeg((p) => p.putDriftUsd, bearStroke);
            }

            ctx.restore();
        } else {
            ctx.save();
            ctx.font = '500 12px Inter, sans-serif';
            ctx.fillStyle = isLight ? '#64748B' : '#848E9C';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
                replayCursorMs !== null
                    ? 'Historical Deribit prints unavailable in Replay mode'
                    : 'No Deribit options prints in visible range — click Fit Flow or switch to 5m/15m',
                plotW * 0.5,
                padTop + plotH * 0.5,
            );
            ctx.restore();
        }

        // Overlaid BTC Price Line on Left Y-Scale so Price ↔ Drift interaction is crystal clear
        if (showPriceOverlay && normalizedPricePoints.length >= 2) {
            const mappedPrice: Array<{ x: number; close: number }> = [];
            for (const p of normalizedPricePoints) {
                const x = mapTimeSecToX(p.timeSec);
                if (x !== null && Number.isFinite(x)) {
                    mappedPrice.push({ x, close: p.close });
                }
            }
            const firstPVis = mappedPrice.findIndex((p) => p.x >= -4);
            let lastPVis = -1;
            for (let i = mappedPrice.length - 1; i >= 0; i--) {
                if (mappedPrice[i].x <= plotW + 4) {
                    lastPVis = i;
                    break;
                }
            }
            const visPrices =
                firstPVis >= 0 && lastPVis >= firstPVis
                    ? mappedPrice.slice(Math.max(0, firstPVis - 1), Math.min(mappedPrice.length, lastPVis + 2))
                    : [];

            if (visPrices.length >= 2) {
                let pMin = Infinity;
                let pMax = -Infinity;
                for (const p of visPrices) {
                    if (p.close < pMin) pMin = p.close;
                    if (p.close > pMax) pMax = p.close;
                }
                const pSpan = Math.max(50, pMax - pMin);
                pMin -= pSpan * 0.1;
                pMax += pSpan * 0.1;
                const pDomain = Math.max(1, pMax - pMin);
                const yForPrice = (price: number) => padTop + ((pMax - price) / pDomain) * plotH;

                ctx.save();
                ctx.beginPath();
                ctx.rect(0, padTop, plotW, plotH);
                ctx.clip();
                ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.85)' : 'rgba(241, 245, 249, 0.86)';
                ctx.lineWidth = 1.6;
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                ctx.beginPath();
                visPrices.forEach((pt, idx) => {
                    const y = yForPrice(pt.close);
                    if (idx === 0) ctx.moveTo(pt.x, y);
                    else ctx.lineTo(pt.x, y);
                });
                ctx.stroke();
                ctx.restore();

                // Left-side compact BTC Price scale labels (positioned below top-left legend)
                ctx.save();
                ctx.font = '500 10.5px Inter, sans-serif';
                ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.72)' : 'rgba(226, 232, 240, 0.72)';
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(formatPriceCompact(pMax), 8, padTop + 14);
                ctx.fillText(formatPriceCompact(pMin), 8, padTop + plotH - 8);
                ctx.restore();
            }
        }

        // Right Y scale labels (Net Drift USD)
        ctx.font = '500 11px Inter, sans-serif';
        ctx.fillStyle = isLight ? '#475569' : '#94A3B8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const topLabelY = padTop + 8;
        const bottomLabelY = padTop + plotH - 8;
        ctx.fillText(formatUsdSigned(maxVal), plotW + 8, topLabelY);
        if (Math.abs(yZero - topLabelY) >= 14 && Math.abs(bottomLabelY - yZero) >= 14) {
            ctx.fillText('$0', plotW + 8, yZero);
        }
        ctx.fillText(formatUsdSigned(minVal), plotW + 8, bottomLabelY);

        const latestPt = plottedPts[plottedPts.length - 1]?.pt ?? permittedSeries[permittedSeries.length - 1] ?? null;
        if (latestPt) {
            const ly = Math.max(padTop + 10, Math.min(padTop + plotH - 10, yForVal(latestPt.netDriftUsd)));
            ctx.fillStyle = latestPt.netDriftUsd >= 0 ? bullStroke : bearStroke;
            ctx.beginPath();
            ctx.roundRect(plotW + 4, ly - 9, Math.max(46, gutter - 8), 18, 3);
            ctx.fill();
            ctx.fillStyle = '#0B0E11';
            ctx.font = '600 11px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(formatUsdSigned(latestPt.netDriftUsd), plotW + gutter / 2, ly);
        }

        // Bottom UTC time axis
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

        // Synced crosshair vertical line + highlighted Net Drift point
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
                        const dotCol = pt.netDriftUsd >= 0 ? bullStroke : bearStroke;
                        ctx.fillStyle = dotCol;
                        ctx.beginPath();
                        ctx.arc(ptX, yForVal(pt.netDriftUsd), 4, 0, Math.PI * 2);
                        ctx.fill();
                        if (showLegs) {
                            ctx.fillStyle = bullStroke;
                            ctx.beginPath();
                            ctx.arc(ptX, yForVal(pt.callDriftUsd), 3, 0, Math.PI * 2);
                            ctx.fill();
                            ctx.fillStyle = bearStroke;
                            ctx.beginPath();
                            ctx.arc(ptX, yForVal(pt.putDriftUsd), 3, 0, Math.PI * 2);
                            ctx.fill();
                        }
                    }
                }
            }
        }
    }, [
        downColor,
        fitMode,
        flowSpanSec,
        normalizedPricePoints,
        permittedSeries,
        replayCursorMs,
        resolvedCrosshair.point,
        rightGutterPx,
        sharedCrosshairTimeSec,
        showGapShading,
        showLegs,
        showPriceOverlay,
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
            {/* Compact Top-Right Price-vs-Drift Relation, Controls & Wall Verdicts */}
            <div className="pointer-events-none absolute right-[76px] top-1.5 z-20 flex flex-wrap items-center justify-end gap-1.5 text-[11px]">
                <div
                    data-testid="net-drift-crosshair-readout"
                    title={relation.detail}
                    className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2 py-0.5 tabular-nums backdrop-blur-sm"
                >
                    <span
                        data-testid="net-drift-relation-badge"
                        className={`rounded border px-1.5 py-px text-[10.5px] font-semibold ${relationBadgeClass(relation.kind)}`}
                    >
                        {relation.label}
                    </span>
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
                    <span className={`font-semibold ${(activePt?.netDriftUsd ?? 0) >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>
                        Net {activePt ? formatUsdSigned(activePt.netDriftUsd) : '—'}
                    </span>
                    {showLegs && activePt && (
                        <>
                            <span className="text-[var(--bull)]">Call {formatUsdSigned(activePt.callDriftUsd)}</span>
                            <span className="text-[var(--bear)]">Put {formatUsdSigned(activePt.putDriftUsd)}</span>
                        </>
                    )}
                    <span className="hidden xl:inline text-[var(--text-secondary)]">
                        · {formatAgeLabel(resolvedCrosshair.ageMs)}
                    </span>
                </div>

                <button
                    type="button"
                    data-testid="net-drift-toggle-legs"
                    aria-pressed={showLegs}
                    onClick={() => {
                        if (onToggleCallPutBreakdown) onToggleCallPutBreakdown();
                        else setLocalShowLegs((v) => !v);
                    }}
                    className={`pointer-events-auto rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                        showLegs
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                    title="Show or hide separate Call and Put cumulative lines"
                >
                    Calls/Puts
                </button>

                <button
                    type="button"
                    data-testid="net-drift-fit-toggle"
                    aria-pressed={fitMode === 'FIT_FLOW'}
                    onClick={() => setFitMode((m) => (m === 'CHART_SYNC' ? 'FIT_FLOW' : 'CHART_SYNC'))}
                    className={`pointer-events-auto inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                        fitMode === 'FIT_FLOW'
                            ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                    title="Switch between exact UTC alignment with the candle chart or expanded Deribit flow window"
                >
                    <Maximize2 className="size-3" />
                    <span>{fitMode === 'FIT_FLOW' ? 'Chart Sync' : 'Fit Flow'}</span>
                </button>

                {fitMode === 'CHART_SYNC' && isNarrowCoverageInChart && flowSpanSec && onZoomToTimeWindow && (
                    <button
                        type="button"
                        data-testid="net-drift-zoom-chart-btn"
                        onClick={() => onZoomToTimeWindow(flowSpanSec.fromSec, flowSpanSec.toSec)}
                        className="pointer-events-auto inline-flex items-center gap-1 rounded-md border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:opacity-90 cursor-pointer"
                        title="Zoom candle chart to Deribit options flow window"
                    >
                        <ZoomIn className="size-3" />
                        <span>Zoom Chart</span>
                    </button>
                )}

                <Popover.Root>
                    <Popover.Trigger asChild>
                        <button
                            type="button"
                            data-testid="net-drift-walls-popover-btn"
                            className="pointer-events-auto inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/92 px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/50 cursor-pointer"
                        >
                            <ShieldCheck className="size-3 text-[var(--gold)]" />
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
                    if (!onHoverTimeSec) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const localX = e.clientX - rect.left;
                    const plotW = Math.max(40, rect.width - Math.max(56, rightGutterPx));
                    if (fitMode === 'FIT_FLOW' && flowSpanSec) {
                        const frac = Math.max(0, Math.min(1, localX / plotW));
                        const tSec = Math.round(
                            flowSpanSec.fromSec + frac * (flowSpanSec.toSec - flowSpanSec.fromSec),
                        );
                        onHoverTimeSec(tSec);
                        return;
                    }
                    if (!xToTimeSec) return;
                    onHoverTimeSec(xToTimeSec(localX));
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
