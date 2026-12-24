'use client';

import {FlowDesk,RangePicker,Reading} from './FlowDesk';
import { FlowLegend, flowFlags, flowColors, priceAt } from './FlowLegend';
import type { LowerStudyStyleSettings as FlowStyle } from './study-pane-settings';
import { availableSnapshot, plotBalances, driftPoint, intervalMs, wallWatch } from './drift-view';
import { driftChange } from '../../lib/options/drift-change';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as Popover from '@radix-ui/react-popover';
import { BookOpen, ChevronDown, Maximize2, ShieldCheck, X, ZoomIn } from 'lucide-react';
import type {
    NetDriftPoint,
    NetDriftSummaryV1,
    WallDriftVerdict,
} from '../../lib/options/net-drift';
import {
    projectUtcTimestampToX,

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
    // Only prices observed at or before the requested instant are eligible.
    const previous = sortedPricePts[hi];
    return previous?.close > 0 ? previous.close : fallbackPrice;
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
            label: 'Price / flow aligned ↑',
            detail: 'BTC rising alongside positive Call − Put options drift (calls bought / puts sold).',
            priceChangePct,
            driftChangeUsd,
        };
    }
    if (priceDown && driftChangeUsd < 0) {
        return {
            kind: 'CONFIRMED_BEAR',
            label: 'Price / flow aligned ↓',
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

export const NET_DRIFT_MAX_CONTINUOUS_GAP_MS = 5 * 60_000;

/**
 * Splits projected points into contiguous runs so missing intervals greater than
 * `maxGapMs` stay blank rather than connected by misleading straight lines.
 */
export function buildGapAwareSegments<T extends { timestampMs: number }>(
    points: ReadonlyArray<{ pt: T; x: number }>,
    maxGapMs: number = NET_DRIFT_MAX_CONTINUOUS_GAP_MS,
): Array<Array<{ pt: T; x: number }>> {
    const segments: Array<Array<{ pt: T; x: number }>> = [];
    let current: Array<{ pt: T; x: number }> = [];
    for (const item of points) {
        if (!Number.isFinite(item.x)) continue;
        const prev = current[current.length - 1];
        if (prev && item.pt.timestampMs - prev.pt.timestampMs > maxGapMs) {
            segments.push(current);
            current = [item];
        } else {
            current.push(item);
        }
    }
    if (current.length > 0) {
        segments.push(current);
    }
    return segments;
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
    pricePlotWidthPx?: number | null;
    chartViewportVersion?: number;
    sharedCrosshairTimeSec?: number | null;
    onHoverTimeSec?: (timeSec: number | null) => void;
    venueLabel?: string;
    priceAtTimeSec?: (timeSec: number) => number | null;
    flowStyle?:Partial<FlowStyle>;changeFlow?:(patch:Partial<FlowStyle>)=>void;
    priceBars?: ReadonlyArray<{ time: number; close: number; step?:number }>;
    replayCursorMs?: number | null;
    upColor?: string;
    downColor?: string;
    netColor?: string;
    showZeroLine?: boolean;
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
            return 'border-sky-400/45 bg-sky-500/15 text-[var(--accent)]';
        case 'BEAR_DIVERGENCE':
            return 'border-amber-400/45 bg-amber-500/15 text-[var(--gold)]';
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
    data: feed,
    loading = false,
    dataMode = 'LIVE',
    theme = 'dark',
    timeToX,
    xToTimeSec,
    visibleTimeBounds = null,
    rightGutterPx = 68,
    pricePlotWidthPx = null,
    chartViewportVersion = 0,
    sharedCrosshairTimeSec = null,
    onHoverTimeSec,
    venueLabel = 'Binance Perp',
    priceAtTimeSec,
    flowStyle,changeFlow,priceBars = [],
    replayCursorMs = null,
    upColor,
    downColor,
    netColor = '#38BDF8',
    showZeroLine = true,
    showGapShading = true,
    showPriceOverlay = false,
    showCallPutBreakdown,
    onToggleCallPutBreakdown,
    onZoomToTimeWindow,
}: NetDriftPanelProps) {
    const desk=React.useContext(FlowDesk);
    const data = availableSnapshot(desk?.days?desk.archive??null:feed, replayCursorMs);
    const [windowSec,setWindowSec]=useState<{fromSec:number;toSec:number}|null>(null);
    const [scale,setScale]=useState({premium:1,price:1});
    const drag=useRef<{x:number;y:number;axis:string;from:number;to:number;premium:number;price:number}|null>(null);
    const drawRef=desk?.draw;
    const cadence = intervalMs(data);
    const [hostNode, setHostNode] = useState<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
    const [dpr, setDpr] = useState<number>(() => (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1));
    const [choice, setFitMode] = useState<'CHART_SYNC' | 'FIT_FLOW'|'AUTO'>('AUTO');
    const [localShowLegs, setLocalShowLegs] = useState(true);
    const [lessonOpen, setLessonOpen] = useState(false);

    useEffect(() => {
        if (!lessonOpen) return;
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key === 'Escape') {
                ev.preventDefault();
                setLessonOpen(false);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [lessonOpen]);

    const light = theme === 'light';
    const style=flowStyle??{showCallPutBreakdown:showCallPutBreakdown??localShowLegs,showPriceOverlay,upColor,downColor,netLineColor:netColor};
    const {Calls:showCalls,Puts:showPuts,Net:showNet}=flowFlags(style);
    const {Calls:bullStroke,Puts:bearStroke,Net:singleDriftColor,Price:priceColor}=flowColors(style,light);
    const showLegs=showCalls||showPuts;

    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
        const mq = window.matchMedia(`(resolution: ${dpr}dppx)`);
        const onChange = () => {
            const next = window.devicePixelRatio || 1;
            setDpr((prev) => (prev === next ? prev : next));
        };
        if (typeof mq.addEventListener === 'function') {
            mq.addEventListener('change', onChange);
            return () => mq.removeEventListener('change', onChange);
        }
        mq.addListener(onChange);
        return () => mq.removeListener(onChange);
    }, [dpr]);

    useEffect(() => {
        if (!hostNode) return;
        const measure = () => {
            const rect = hostNode.getBoundingClientRect();
            const rawW = rect.width > 0 ? rect.width : hostNode.clientWidth;
            const rawH = rect.height > 0 ? rect.height : hostNode.clientHeight;
            if (rawW > 0 && rawH > 0) {
                const nextW = Math.round(rawW);
                const nextH = Math.round(rawH);
                setSize((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));
            }
        };
        measure();
        const rafId = typeof window !== 'undefined' ? window.requestAnimationFrame(measure) : 0;
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
        ro?.observe(hostNode);
        if (typeof window !== 'undefined') {
            window.addEventListener('resize', measure);
        }
        return () => {
            if (rafId && typeof window !== 'undefined') window.cancelAnimationFrame(rafId);
            ro?.disconnect();
            if (typeof window !== 'undefined') {
                window.removeEventListener('resize', measure);
            }
        };
    }, [hostNode]);

    useEffect(() => {
        if (!hostNode || (size.w > 0 && size.h > 0)) return;
        if (typeof window === 'undefined') return;
        const rafId = window.requestAnimationFrame(() => {
            const rect = hostNode.getBoundingClientRect();
            const rawW = rect.width > 0 ? rect.width : hostNode.clientWidth;
            const rawH = rect.height > 0 ? rect.height : hostNode.clientHeight;
            if (rawW > 0 && rawH > 0) {
                const nextW = Math.round(rawW);
                const nextH = Math.round(rawH);
                setSize((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));
            }
        });
        return () => window.cancelAnimationFrame(rafId);
    }, [hostNode, data, loading, dataMode, chartViewportVersion, size.h, size.w]);

    const permittedSeries = useMemo<NetDriftPoint[]>(() => {
        const raw = data?.series ?? [];
        const filtered = replayCursorMs !== null ? raw.filter((pt) => pt.timestampMs <= replayCursorMs) : raw;
        return [...filtered].sort((a, b) => a.timestampMs - b.timestampMs);
    }, [data?.series, replayCursorMs]);

    const plotSeries = useMemo(()=>plotBalances(data),[data]);
    const normalizedPricePoints = useMemo<Array<{ timeSec: number; close: number; step?:number }>>(() => {
        return priceBars.filter(b=>b.time*1000<=Math.min(data?.requestedEndMs??Infinity,replayCursorMs??Infinity)).map(b=>({timeSec:b.time,close:b.close,step:b.step}));
    },[priceBars,replayCursorMs,data?.requestedEndMs]);

    const [toolsOpen,setToolsOpen] = useState(false);
    const [now,setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 10000);
        return () => clearInterval(timer);
    }, []);
    const [changeWindow, setChangeWindow] = useState(60);
    const sampledChange = desk?.days || data?.displayOnly ? null : driftChange(permittedSeries, changeWindow, replayCursorMs ?? (data ? Date.parse(data.fetchedAt) : undefined));
    const recentChange = sampledChange === null ? null : replayCursorMs !== null ? sampledChange : (changeWindow === 15 ? data?.recent15mDriftUsd : data?.recent60mDriftUsd) ?? sampledChange;
    const relation = useMemo(
        () => {
            const cutoff=(permittedSeries.at(-1)?.timestampMs??0)-changeWindow*60000;
            const missing=data?.displayOnly || plotSeries.some(p=>p.held && p.timestampMs>=cutoff);
            return computePriceDriftRelation(missing?[]:permittedSeries.filter(p=>p.timestampMs>=cutoff),normalizedPricePoints);
        },
        [normalizedPricePoints, permittedSeries, changeWindow, data, plotSeries],
    );

    const autoSpan = useMemo(() => {
        if (plotSeries.length < 2) return null;
        const firstSec = Math.floor(permittedSeries[0].timestampMs / 1000);
        const lastSec = Math.ceil((data?.requestedEndMs??permittedSeries[permittedSeries.length - 1].timestampMs) / 1000);
        const pad = Math.max(120, Math.round((lastSec - firstSec) * 0.04));
        return { fromSec: firstSec - pad, toSec: lastSec + pad, rawFirstSec: firstSec, rawLastSec: lastSec };
    }, [permittedSeries,plotSeries,data?.requestedEndMs]);

    const flowSpanSec=useMemo(()=>windowSec&&autoSpan?{...autoSpan,...windowSec}:autoSpan,[windowSec,autoSpan]);
    const fitMode=choice==='AUTO'?(visibleTimeBounds&&flowSpanSec&&visibleTimeBounds.toSec-visibleTimeBounds.fromSec>10*86400&&
        flowSpanSec.rawLastSec-flowSpanSec.rawFirstSec<(visibleTimeBounds.toSec-visibleTimeBounds.fromSec)*.2?'FIT_FLOW':'CHART_SYNC'):choice;
    useEffect(()=>{setWindowSec(null);setScale({premium:1,price:1});setFitMode(desk?.days?'FIT_FLOW':'AUTO')},[desk?.days]);
    const resolvedCrosshair = useMemo(() => {
        if (sharedCrosshairTimeSec === null) {
            const latest = permittedSeries[permittedSeries.length - 1] ?? null;
            return {
                point: latest,
                ageMs: latest && replayCursorMs !== null ? Math.max(0, replayCursorMs - latest.timestampMs) : 0,
                isSparse: !latest,
                price: latest ? priceAt(priceBars,(data?.requestedEndMs??latest.timestampMs)/1000) : null,
            };
        }
        const point = driftPoint(data && {...data,series:plotSeries}, sharedCrosshairTimeSec);
        return {
            point,
            ageMs: point ? sharedCrosshairTimeSec * 1000 - point.timestampMs : null,
            isSparse: !point,
            price: sharedCrosshairTimeSec*1000<=(data?.requestedEndMs??Infinity)?priceAt(priceBars,sharedCrosshairTimeSec):null,
        };
    }, [data, permittedSeries, plotSeries, priceBars, replayCursorMs, sharedCrosshairTimeSec]);

    React.useLayoutEffect(() => {
        const paint=()=>{
        const canvas = canvasRef.current;
        if (!canvas || size.w <= 0 || size.h <= 0) return;
        const w = size.w;
        const h = size.h;
        const activeDpr = Math.max(1, dpr || (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1));
        const backingW = Math.max(1, Math.round(w * activeDpr));
        const backingH = Math.max(1, Math.round(h * activeDpr));
        if (canvas.width !== backingW) canvas.width = backingW;
        if (canvas.height !== backingH) canvas.height = backingH;
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(activeDpr, 0, 0, activeDpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const isLight = theme === 'light';
        const padLeft = 0;
        const useFitFlow = fitMode === 'FIT_FLOW' && flowSpanSec !== null;
        const rawGutter =
            !useFitFlow && pricePlotWidthPx !== null && Number.isFinite(pricePlotWidthPx) && pricePlotWidthPx > 40
                ? Math.max(0, w - Math.min(w - 40, pricePlotWidthPx))
                : Math.max(56, rightGutterPx);
        const gutter = Math.min(w - 40, rawGutter);
        const padTop = 8;
        const axisHeight = 22;
        const plotW = Math.max(40, w - padLeft - gutter);
        const strip = !showNet?0:Math.min(58, Math.max(0, (h - padTop - axisHeight) * 0.3));
        const plotH = Math.max(16, h - padTop - axisHeight - strip);

        const currentFrom=!useFitFlow?xToTimeSec?.(0):null;
        const currentTo=!useFitFlow?xToTimeSec?.(plotW-1):null;
        const fallbackFromSec = useFitFlow
            ? flowSpanSec.fromSec
            : currentFrom??visibleTimeBounds?.fromSec ??
              (permittedSeries.length ? permittedSeries[0].timestampMs / 1000 : Date.now() / 1000 - 3600);
        const fallbackToSec = useFitFlow
            ? flowSpanSec.toSec
            : currentTo??visibleTimeBounds?.toSec ??
              (permittedSeries.length > 1
                  ? permittedSeries[permittedSeries.length - 1].timestampMs / 1000
                  : fallbackFromSec + 3600);

        const mapTimeSecToX = (timeSec: number): number | null => {
            if (!useFitFlow && timeToX) {
                const coord = timeToX(timeSec);
                return coord !== null && Number.isFinite(coord) ? coord : null;
            }
            return projectUtcTimestampToX(timeSec * 1000, fallbackFromSec, fallbackToSec, plotW, padLeft);
        };

        // Project Net Drift points including edge neighbors so clipped lines connect cleanly to pane edges
        const mappedAll: Array<{ pt: NetDriftPoint; x: number; gap:boolean }> = [];
        const lo=fallbackFromSec*1000-cadence,hi=fallbackToSec*1000+cadence;
        const stride=Math.max(1,Math.floor((hi-lo)/(cadence*plotW*3)));
        let begin=0,limit=plotSeries.length;
        while(begin<limit){
            const mid=(begin+limit)>>>1;
            if(plotSeries[mid].timestampMs<lo)begin=mid+1;
            else limit=mid;
        }
        for (let i=begin;i<plotSeries.length;i++) {
            const pt=plotSeries[i];
            if(pt.timestampMs>hi)break;
            if(stride>1 && i%stride!==0 && i+1<plotSeries.length &&
                pt.held===plotSeries[i-1].held&&pt.held===plotSeries[i+1].held)continue;
            const x = mapTimeSecToX(pt.timestampMs / 1000);
            if (x !== null && Number.isFinite(x)) {
                mappedAll.push({ pt, x, gap:!!pt.held });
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
        let minVal = Infinity;
        let maxVal = -Infinity;
        const inside = plottedPts.filter(p=>p.x>=0 && p.x<=plotW);
        for (const {pt} of inside.length?inside:plottedPts) {
            if(showCalls){minVal=Math.min(minVal,pt.callDriftUsd);maxVal=Math.max(maxVal,pt.callDriftUsd)}
            if(showPuts){minVal=Math.min(minVal,pt.putDriftUsd);maxVal=Math.max(maxVal,pt.putDriftUsd)}
            if(showNet){minVal=Math.min(minVal,pt.netDriftUsd);maxVal=Math.max(maxVal,pt.netDriftUsd)}
        }
        if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) { minVal = -1; maxVal = 1; }
        const span = Math.max(5, maxVal - minVal);
        minVal -= span * 0.12;
        maxVal += span * 0.12;
        const mid=(maxVal+minVal)/2,half=(maxVal-minVal)/2/scale.premium;
        minVal=mid-half;maxVal=mid+half;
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
            if (mappedAll[0].pt===plotSeries[0] && startX > 16 && startX < plotW - 16) {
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
                ctx.fillStyle = isLight ? '#1E293B' : '#848E9C';
                ctx.textAlign = 'left';
                ctx.textBaseline = 'bottom';
                ctx.fillText('Flow start', startX + 6, padTop + plotH - 4);
                ctx.restore();
            }
        }

        // Shade carried balances independently of the continuous stroke
        if (!data?.historyComplete && showGapShading && plottedPts.length >= 2) {
            ctx.save();
            ctx.fillStyle = isLight ? 'rgba(100, 116, 139, 0.025)' : 'rgba(148, 163, 184, 0.025)';
            for (let i = 1; i < plottedPts.length; i++) {
                const prev = plottedPts[i - 1];
                const curr = plottedPts[i];
                if (curr.gap) {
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

        // Subtle zero reference line
        const yZero = Math.max(padTop, Math.min(padTop + plotH, yForVal(0)));
        if ((showNet||showLegs) && showZeroLine && minVal <= 0 && maxVal >= 0) {
            ctx.save();
            ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.22)' : 'rgba(148, 163, 184, 0.24)';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(0, Math.round(yZero) + 0.5);
            ctx.lineTo(plotW, Math.round(yZero) + 0.5);
            ctx.stroke();
            ctx.restore();
        }

        const covStatus = data?.coverageStatus ?? (permittedSeries.length > 0 ? 'MEASURED' : 'UNAVAILABLE');

        if (plottedPts.length >= 1 && covStatus === 'MEASURED') {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, padTop, plotW, plotH + strip);
            ctx.clip();

            // Primary Net Drift single consistent readable line (hold the last balance across shaded gaps)
            const driftSegments = [plottedPts];
            ctx.strokeStyle = singleDriftColor;
            ctx.fillStyle = singleDriftColor;
            ctx.lineWidth = 2;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            if(showNet){
            for (const segment of driftSegments) {
                if (segment.length === 1) {
                    ctx.beginPath();
                    ctx.arc(segment[0].x, yForVal(segment[0].pt.netDriftUsd), 2.5, 0, Math.PI * 2);
                    ctx.fill();
                    continue;
                }
                ctx.beginPath();
                segment.forEach(({ pt, x }, idx) => {
                    const y = yForVal(pt.netDriftUsd);
                    if (idx === 0) ctx.moveTo(x, y);
                    else {ctx.lineTo(x,yForVal(segment[idx-1].pt.netDriftUsd));ctx.lineTo(x,y);}
                });
                ctx.stroke();
            }

            const changes = stride>1?[]:inside.slice(1).flatMap(({pt, x}, i) => {
                const prev = inside[i];
                return pt.held || prev.pt.held || pt.timestampMs - prev.pt.timestampMs > cadence ? [] :
                    [{x, delta: pt.netDriftUsd - prev.pt.netDriftUsd, width: Math.min(26, Math.max(1, (x-prev.x)*0.7))}];
            });
            const peak = Math.max(1, ...changes.filter(v=>v.x>=0 && v.x<=plotW).map(v => Math.abs(v.delta)));
            const baseline = padTop + plotH + strip / 2;
            ctx.fillStyle = 'rgba(135,155,175,.4)';
            ctx.fillRect(0, baseline, plotW, 1);
            for (const {x,delta,width} of changes) {
                if (!delta || x<0 || x>plotW) continue;
                ctx.fillStyle = delta > 0 ? bullStroke : bearStroke;
                ctx.fillRect(x-width/2, baseline, width, -Math.sign(delta)*Math.max(1,Math.abs(delta)/peak*(strip/2-1)));
            }

            }
            // Use the same segments for all three series.
            if (showLegs) {
                const drawLeg = (getter: (p: NetDriftPoint) => number, col: string) => {
                    ctx.save();
                    ctx.strokeStyle = col;
                    ctx.lineWidth = 1.8;
                    ctx.fillStyle = col;
                    ctx.setLineDash([]);
                    for (const segment of driftSegments) {
                        if (segment.length === 1) {
                            ctx.beginPath();
                            ctx.arc(segment[0].x, yForVal(getter(segment[0].pt)), 2, 0, 2 * Math.PI);
                            ctx.fill();
                            continue;
                        }
                        ctx.beginPath();
                        segment.forEach(({ pt, x }, idx) => {
                            const y = yForVal(getter(pt));
                            if (idx === 0) ctx.moveTo(x, y);
                            else {ctx.lineTo(x,yForVal(getter(segment[idx-1].pt)));ctx.lineTo(x,y);}
                        });
                        ctx.stroke();
                    }
                    ctx.restore();
                };
                if(showCalls)drawLeg((p) => p.callDriftUsd, bullStroke);
                if(showPuts)drawLeg((p) => p.putDriftUsd, bearStroke);
            }

            ctx.restore();
        } else {
            ctx.save();
            ctx.font = '500 12px Inter, sans-serif';
            ctx.fillStyle = isLight ? '#1E293B' : '#848E9C';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const emptyMsg =
                replayCursorMs !== null
                    ? 'Historical Deribit option prints unavailable in Replay — manual trading remains available'
                    : covStatus === 'NO_TRADES_IN_EXPIRY'
                      ? `No Deribit options prints in ${data?.dteBucket ?? 'selected'} expiry filter (distinct from measured $0)`
                      : covStatus === 'UNAVAILABLE'
                        ? 'Options flow coverage unavailable — feed paused or no recent prints'
                        : !useFitFlow && covStatus === 'MEASURED' && permittedSeries.length > 0 && mappedAll.length === 0
                          ? 'Syncing with price chart timeline…'
                          : 'No Deribit options prints in visible range — switch to Flow only or click Zoom both';
            ctx.fillText(emptyMsg, plotW * 0.5, padTop + plotH * 0.5);
            ctx.restore();
        }

        // Overlaid BTC Price Line on Left Y-Scale so Price ↔ Drift interaction is crystal clear
        if (showPriceOverlay && normalizedPricePoints.length >= 2) {
            const mappedPrice: Array<{ pt: { timestampMs: number; close: number;step?:number }; x: number }> = [];
            for (const p of normalizedPricePoints) {
                if(p.timeSec<fallbackFromSec-(p.step??60))continue;
                if(p.timeSec>fallbackToSec+60)break;
                const x = mapTimeSecToX(p.timeSec);
                if (x !== null && Number.isFinite(x)) {
                    mappedPrice.push({ pt: { timestampMs: p.timeSec * 1000, close: p.close,step:p.step }, x });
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
                    if (p.pt.close < pMin) pMin = p.pt.close;
                    if (p.pt.close > pMax) pMax = p.pt.close;
                }
                const pSpan = Math.max(1, pMax - pMin);
                pMin -= pSpan * 0.1;
                pMax += pSpan * 0.1;
                const center=(pMin+pMax)/2,radius=(pMax-pMin)/2/scale.price;
                pMin=center-radius;pMax=center+radius;
                const pDomain = Math.max(1, pMax - pMin);
                const yForPrice = (price: number) => padTop + ((pMax - price) / pDomain) * plotH;

                ctx.save();
                ctx.beginPath();
                ctx.rect(0, padTop, plotW, plotH);
                ctx.clip();
                ctx.strokeStyle=priceColor;
                ctx.lineWidth = 1.6;
                ctx.lineJoin = 'round';
                ctx.lineCap = 'round';
                const priceGapThresholdMs = data?.historyRange==='archive'?3600000:60000;
                for (const segment of buildGapAwareSegments(visPrices, priceGapThresholdMs)) {
                    if (segment.length < 2) continue;
                    ctx.beginPath();
                    segment.forEach((item, idx) => {
                        const y = yForPrice(item.pt.close);
                        if (idx === 0||item.pt.timestampMs-segment[idx-1].pt.timestampMs>(segment[idx-1].pt.step??60)*1000) ctx.moveTo(item.x, y);
                        else ctx.lineTo(item.x, y);
                    });
                    ctx.stroke();
                }
                if(sharedCrosshairTimeSec!==null&&resolvedCrosshair.price!==null){
                    const x=mapTimeSecToX(sharedCrosshairTimeSec);
                    if(x!==null){
                        ctx.fillStyle=priceColor;
                        ctx.beginPath();
                        ctx.arc(x,yForPrice(resolvedCrosshair.price),3,0,Math.PI*2);
                        ctx.fill();
                    }
                }
                ctx.restore();

                // Left-side compact BTC Price scale labels (positioned below top-left legend)
                ctx.save();
                ctx.font = '600 11px Inter, sans-serif';
                ctx.fillStyle=priceColor;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(formatPriceCompact(pMax), 8, padTop + 14);
                ctx.fillText(formatPriceCompact(pMin), 8, padTop + plotH - 8);
                ctx.restore();
            }
        }

        if(showNet||showLegs){
        // Right Y scale labels (Net Drift USD)
        ctx.font = '600 12px Inter, sans-serif';
        ctx.fillStyle = isLight ? '#0F172A' : '#94A3B8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const topLabelY = padTop + 8;
        const bottomLabelY = padTop + plotH - 8;
        const latestPt = inside.at(-1)?.pt;
        const ly = showNet && latestPt && latestPt.netDriftUsd>=minVal && latestPt.netDriftUsd<=maxVal && covStatus === 'MEASURED'
            ? Math.max(padTop + 10, Math.min(padTop + plotH - 10, yForVal(latestPt.netDriftUsd)))
            : null;
        const clearOfBadge = (y: number) => ly === null || Math.abs(y - ly) >= 18;
        if (clearOfBadge(topLabelY)) ctx.fillText(formatUsdSigned(maxVal), plotW + 5, topLabelY, gutter - 8);
        if (clearOfBadge(yZero) && yZero >= topLabelY + 14 && yZero <= bottomLabelY - 14) {
            ctx.fillText('$0', plotW + 8, yZero);
        }
        if (clearOfBadge(bottomLabelY)) ctx.fillText(formatUsdSigned(minVal), plotW + 5, bottomLabelY, gutter - 8);

        if (latestPt && ly !== null) {
            ctx.fillStyle = singleDriftColor;
            ctx.beginPath();
            ctx.roundRect(plotW + 4, ly - 9, Math.max(46, gutter - 8), 18, 3);
            ctx.fill();
            ctx.fillStyle = isLight ? '#FFFFFF' : '#0B0E11';
            ctx.font = '600 11px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(formatUsdSigned(latestPt.netDriftUsd), plotW + gutter / 2, ly, gutter - 10);
        }

        }
        // Bottom UTC time axis
        const spanSec = Math.max(60, fallbackToSec - fallbackFromSec);
        ctx.save();
        ctx.font = '600 12px Inter, sans-serif';
        ctx.fillStyle = isLight ? '#0F172A' : '#848E9C';
        ctx.textBaseline = 'middle';
        if (useFitFlow) {
            ctx.textAlign = 'left';
            ctx.fillText('Flow clock (UTC)', 8, h - axisHeight / 2);
        }
        ctx.textAlign = 'center';
        const minTickX = useFitFlow ? 112 : 28;
        for (const frac of [0.1, 0.3, 0.5, 0.7, 0.9]) {
            const tickSec = fallbackFromSec + spanSec * frac;
            const tx = mapTimeSecToX(tickSec);
            if (tx !== null && tx > minTickX && tx < plotW - 28) {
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
                ctx.save();
                const label = new Date(sharedCrosshairTimeSec*1000).toISOString().slice(5,19).replace('T',' ')+' UTC'+(showNet?(pt?'  '+formatUsdSigned(pt.netDriftUsd):'  No flow'):'');
                ctx.font='600 11px monospace';
                const width=ctx.measureText(label).width+14;
                const left=Math.max(0,Math.min(plotW-width,hx-width/2));
                ctx.fillStyle='#17283c';
                ctx.fillRect(left,h-axisHeight,width,axisHeight);
                ctx.fillStyle='#eef6ff';
                ctx.textAlign='left';
                ctx.textBaseline='middle';
                ctx.fillText(label,left+7,h-axisHeight/2);
                if(pt&&showNet){
                    const y=yForVal(pt.netDriftUsd);
                    ctx.strokeStyle='rgba(125,180,220,.65)';
                    ctx.setLineDash([3,4]);
                    ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(plotW,y);ctx.stroke();
                }
                ctx.restore();
                if (pt && covStatus === 'MEASURED') {
                    const ptX = mapTimeSecToX(pt.timestampMs / 1000);
                    if (ptX !== null && ptX >= 0 && ptX <= plotW) {
                        if(showNet){
                        ctx.fillStyle = singleDriftColor;
                        ctx.beginPath();
                        ctx.arc(ptX, yForVal(pt.netDriftUsd), 4, 0, Math.PI * 2);
                        ctx.fill();
                        }
                        if (showCalls) {
                            ctx.fillStyle = bullStroke;
                            ctx.beginPath();
                            ctx.arc(ptX, yForVal(pt.callDriftUsd), 3, 0, Math.PI * 2);
                            ctx.fill();
                        }
                        if(showPuts){
                            ctx.fillStyle = bearStroke;
                            ctx.beginPath();
                            ctx.arc(ptX, yForVal(pt.putDriftUsd), 3, 0, Math.PI * 2);
                            ctx.fill();
                        }
                    }
                }
            }
        }

        if (typeof window !== 'undefined') {
            const win = window as unknown as {
                __BTC_NET_DRIFT_SYNC_PROBES__?: {
                    mode: 'ALIGNED_TO_PRICE' | 'FLOW_ONLY';
                    hostW: number;
                    hostH: number;
                    canvasCssW: number;
                    canvasCssH: number;
                    canvasBackingW: number;
                    canvasBackingH: number;
                    dpr: number;
                    plotW: number;
                    gutterW: number;
                    plottedCount: number;
                    mappedPoints: Array<{ timeSec: number; x: number }>;
                };
            };
            win.__BTC_NET_DRIFT_SYNC_PROBES__ = {
                mode: useFitFlow ? 'FLOW_ONLY' : 'ALIGNED_TO_PRICE',
                hostW: w,
                hostH: h,
                canvasCssW: w,
                canvasCssH: h,
                canvasBackingW: backingW,
                canvasBackingH: backingH,
                dpr: activeDpr,
                plotW,
                gutterW: gutter,
                plottedCount: plottedPts.length,
                get mappedPoints(){return mappedAll.map(({pt,x})=>({timeSec:pt.timestampMs/1000,x}))},
            };
        }
        };
        paint();
        if(drawRef&&fitMode==='CHART_SYNC'){
            drawRef.current=paint;
            return ()=>{if(drawRef.current===paint)drawRef.current=null;};
        }
    }, [
        drawRef,scale,xToTimeSec,chartViewportVersion,
        cadence,
        data?.coverageStatus,
        data?.dteBucket,
        bullStroke, bearStroke, singleDriftColor,priceColor,showNet,showCalls,showPuts,data?.historyComplete,
        downColor,
        dpr,
        fitMode,
        flowSpanSec,
        netColor,
        normalizedPricePoints,
        permittedSeries,plotSeries,
        pricePlotWidthPx,
        replayCursorMs,
        resolvedCrosshair.point,resolvedCrosshair.price,
        rightGutterPx,
        sharedCrosshairTimeSec,
        showGapShading,
        showLegs,
        showPriceOverlay,
        showZeroLine,
        size,
        theme,
        timeToX,
        upColor,
        visibleTimeBounds,
    ]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        return () => {
            const win = window as unknown as { __BTC_NET_DRIFT_SYNC_PROBES__?: unknown };
            delete win.__BTC_NET_DRIFT_SYNC_PROBES__;
        };
    }, []);

    if (replayCursorMs !== null && !data) {
        return <div data-testid="net-drift-panel" data-series-count="0" className="grid h-full place-items-center px-4 text-xs text-[var(--text-secondary)]">
            Replay · No verified options snapshot available at this time
        </div>;
    }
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
    const covStatus = data?.coverageStatus ?? (permittedSeries.length > 0 ? 'MEASURED' : 'UNAVAILABLE');
    const spanLabel =
        data?.sampleStartMs && data?.sampleEndMs
            ? `${new Date(data.sampleStartMs).toISOString().slice(11, 16)}–${new Date(data.sampleEndMs).toISOString().slice(11, 16)} UTC (${data.windowMinutes}m)`
            : 'No prints in window';
    const dteLabel = data?.dteBucket ?? 'ALL';
    const flow15mLabel =
        data?.recent15mDriftUsd !== null && data?.recent15mDriftUsd !== undefined
            ? `${formatUsdSigned(data.recent15mDriftUsd)} (${data.recent15mTradeCount}tr)`
            : 'N/A';

    const useFitFlowDisplay = fitMode === 'FIT_FLOW' && flowSpanSec !== null;
    const watch = replayCursorMs === null && dataMode === 'LIVE' ? wallWatch(data,now) : null;
    const end = permittedSeries.at(-1);
    const start = end ? driftPoint(data,(end.timestampMs-changeWindow*60000)/1000) : null;
    const btcChange = end && start && start.spotPrice > 0 && end.spotPrice > 0 ? (end.spotPrice/start.spotPrice-1)*100 : null;
    const effectivePlotW =
        size.w > 0
            ? !useFitFlowDisplay && pricePlotWidthPx !== null && Number.isFinite(pricePlotWidthPx) && pricePlotWidthPx > 40
                ? Math.min(Math.max(40, size.w - 40), pricePlotWidthPx)
                : Math.max(40, size.w - Math.max(56, rightGutterPx))
            : 0;
    const effectiveGutterW = size.w > 0 ? Math.max(0, size.w - effectivePlotW) : Math.max(56, rightGutterPx);

    return (
        <div
            data-testid="net-drift-panel"
            data-crosshair-time={sharedCrosshairTimeSec ? String(sharedCrosshairTimeSec) : ''}
            data-sync-mode={useFitFlowDisplay ? 'FLOW_ONLY' : 'ALIGNED_TO_PRICE'}
            data-coverage-status={covStatus}
            data-host-width={String(size.w)}
            data-host-height={String(size.h)}
            data-canvas-css-width={String(size.w)}
            data-canvas-css-height={String(size.h)}
            data-canvas-dpr={String(dpr)}
            data-plot-width={String(Math.round(effectivePlotW * 100) / 100)}
            data-right-gutter={String(Math.round(effectiveGutterW * 100) / 100)}
            data-series-count={String(permittedSeries.length)}
            className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--bg-canvas)] font-sans"
        >
            <div className="ml-[154px] flex h-10 shrink-0 items-center gap-3 overflow-x-auto whitespace-nowrap pr-2 text-xs tabular-nums">
                <button aria-expanded={toolsOpen} onClick={()=>setToolsOpen(v=>!v)} className="rounded border border-slate-500/40 px-2 py-1">View {toolsOpen?'▴':'▾'}</button>
                <RangePicker/>
                <button title="Reset both vertical scales and the time range" onClick={()=>{setScale({price:1,premium:1});setWindowSec(null);setFitMode(desk?.days?'FIT_FLOW':'AUTO')}}>Reset</button>
                <FlowLegend compact style={style} light={light} change={changeFlow??(()=>{})} point={activePt} price={resolvedCrosshair.price}/>
                {flowSpanSec && <button className="rounded border border-[var(--border-strong)] px-2 py-1 text-[var(--accent)]" onClick={()=>setFitMode(useFitFlowDisplay?'CHART_SYNC':'FIT_FLOW')}>{useFitFlowDisplay?'Sync to price':'Fit flow'}</button>}
                {sharedCrosshairTimeSec !== null && <span>{new Date(sharedCrosshairTimeSec*1000).toISOString().slice(5,19).replace('T',' ')} UTC</span>}
                <Reading data={data} time={sharedCrosshairTimeSec} price={resolvedCrosshair.price}/>
                {watch && <strong role="status" className="rounded bg-amber-400/10 px-2 py-1 text-[var(--gold)]" title="Live observation. Two consecutive Deribit index samples within 0.1% of the current wall, with rising net premium. No reversal confirmation.">Watch · {watch.level.label} {watch.level.strike.toLocaleString()} · {formatUsdSigned(watch.delta)} / {cadence/60000}m</strong>}
                {!desk?.days&&<span style={{color:recentChange===null?undefined:recentChange>0?'var(--bull)':recentChange<0?'var(--bear)':undefined}}>Latest {changeWindow}m {recentChange===null?'N/A':formatUsdSigned(recentChange)}</span>}
                {!showNet&&!showLegs&&!showPriceOverlay&&<span>Select a series above</span>}
                {desk?.days?<span>BTC · 1h closes + 1m</span>:<span title="Deribit BTC index sampled with options trades">Index {changeWindow}m {btcChange===null?'N/A':btcChange.toFixed(2)+'%'}</span>}
                <span className="text-[var(--text-secondary)]">{useFitFlowDisplay?'Fit flow · UTC':'Synced'} · {cadence/60000}m bars · {data?.displayOnly?'Offline · last balance':data?.historyComplete?'Flat = unchanged':'Missing flow · balance carried'} · {data?.historyComplete?'':'Partial '}{spanLabel}</span>
                {useFitFlowDisplay && flowSpanSec && onZoomToTimeWindow && <button className="text-[var(--accent)]" onClick={()=>{setFitMode('CHART_SYNC');onZoomToTimeWindow(flowSpanSec.fromSec,flowSpanSec.toSec)}}>Zoom both</button>}
            </div>
            <div hidden={!toolsOpen} data-testid="net-drift-controls-bar"
                className="absolute inset-x-1 top-10 z-40 max-h-[70%] overflow-auto rounded-md border border-slate-500/40 bg-[var(--bg-surface)] p-2 shadow-xl"
                onKeyDown={e=>{if(e.key==='Escape')setToolsOpen(false)}}>
                <div className="flex min-h-[30px] items-center justify-between gap-2 overflow-x-auto whitespace-nowrap text-[11px] ">
                <div className="flex shrink-0 items-center gap-1.5" data-testid="net-drift-mode-group">
                    <button
                        type="button"
                        data-testid="net-drift-mode-aligned"
                        aria-pressed={!useFitFlowDisplay}
                        onClick={() => setFitMode('CHART_SYNC')}
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                            !useFitFlowDisplay
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                        title="Align Net Drift directly to the price chart UTC timeline"
                    >
                        Aligned to price
                    </button>
                    <button
                        type="button"
                        data-testid="net-drift-fit-toggle"
                        data-mode="flow"
                        aria-pressed={useFitFlowDisplay}
                        onClick={() => setFitMode('FIT_FLOW')}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                            useFitFlowDisplay
                                ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)] font-semibold'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                        title="Independent Flow clock (UTC) across available Deribit flow"
                    >
                        <Maximize2 className="size-3" />
                        <span>{useFitFlowDisplay ? 'Expanded · independent time' : 'Expand flow'}</span>
                    </button>
                    {flowSpanSec && onZoomToTimeWindow && (
                        <button
                            type="button"
                            data-testid="net-drift-zoom-chart-btn"
                            onClick={() => {
                                setFitMode('CHART_SYNC');
                                onZoomToTimeWindow(flowSpanSec.fromSec, flowSpanSec.toSec);
                            }}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                                useFitFlowDisplay
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 text-[var(--text-primary)] hover:border-[var(--accent)]/50'
                            }`}
                            title="Explicitly zoom both price and Net Drift panes to covered Deribit flow window"
                        >
                            <ZoomIn className="size-3" />
                            <span>Zoom both</span>
                        </button>
                    )}
                </div>

                <button
                    type="button"
                    data-testid="read-net-drift-btn"
                    aria-expanded={lessonOpen}
                    onClick={() => setLessonOpen(true)}
                    className={`pointer-events-auto inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                        lessonOpen
                            ? 'border-[#38BDF8] bg-sky-500/20 text-[var(--accent)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/92 text-[var(--text-primary)] hover:border-[#38BDF8]/60'
                    }`}
                    title="Open interactive guide and worked example for reading Net Drift"
                >
                    <BookOpen className="size-3 text-[var(--accent)]" />
                    <span>Read Net Drift</span>
                </button>

                {lessonOpen && typeof document !== 'undefined' && createPortal((
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="Read Net Drift Live Flow Guide"
                        data-testid="read-net-drift-lesson"
                        onClick={() => setLessonOpen(false)}
                        className="pointer-events-auto fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[1px]"
                    >
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="max-h-[84vh] w-[540px] max-w-[95vw] overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 font-sans text-[12px] leading-relaxed text-[var(--text-primary)] shadow-2xl space-y-3"
                        >
                            <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
                                <div>
                                    <h4 className="text-[14px] font-semibold">Read Net Drift · Live Flow Guide</h4>
                                    <div className="mt-0.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
                                        Expiry: <b>{dteLabel}</b> · Span: <b>{spanLabel}</b> · 15m Flow: <b>{flow15mLabel}</b>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    aria-label="Close Read Net Drift guide"
                                    onClick={() => setLessonOpen(false)}
                                    className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                                >
                                    <X className="size-4" />
                                </button>
                            </div>

                            <section className="space-y-1.5">
                                <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--accent)]">
                                    1. How Signed Options Premium Moves Net Drift
                                </div>
                                <p className="text-[var(--text-secondary)]">
                                    Net Drift tracks cumulative buyer-initiated minus seller-initiated options premium in <b>USD</b> ({`Call Drift − Put Drift`}) filtered strictly to your active expiry selection ({dteLabel}):
                                </p>
                                <div className="grid grid-cols-2 gap-2 text-[11px]">
                                    <div className="rounded border border-emerald-500/35 bg-emerald-500/10 p-2">
                                        <div className="font-semibold text-[var(--bull)]">Raises Net Drift (+)</div>
                                        <ul className="mt-1 list-disc pl-4 space-y-0.5 text-[var(--text-primary)]">
                                            <li>Call buying (+USD)</li>
                                            <li>Put selling (+USD, subtracts negative Put Drift)</li>
                                        </ul>
                                    </div>
                                    <div className="rounded border border-rose-500/35 bg-rose-500/10 p-2">
                                        <div className="font-semibold text-[var(--bear)]">Lowers Net Drift (−)</div>
                                        <ul className="mt-1 list-disc pl-4 space-y-0.5 text-[var(--text-primary)]">
                                            <li>Call selling (−USD)</li>
                                            <li>Put buying (−USD, adds positive Put Drift subtracted from Calls)</li>
                                        </ul>
                                    </div>
                                </div>
                            </section>

                            <section className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 tabular-nums">
                                <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--gold)]">
                                    2. Worked Example (Cumulative Level vs. Recent 15m Slope)
                                </div>
                                <p className="text-[11.5px] text-[var(--text-secondary)]">
                                    Suppose over the session:
                                </p>
                                <ul className="list-disc pl-4 text-[11.5px] space-y-0.5 text-[var(--text-primary)]">
                                    <li>Call buyers pay <b>$120,000</b> and call sellers account for <b>$50,000</b> → Call Drift = <b>+$70,000</b>.</li>
                                    <li>Put buyers pay <b>$80,000</b> and put sellers account for <b>$50,000</b> → Put Drift = <b>+$30,000</b>.</li>
                                    <li>Cumulative <b>Net Drift = +$70,000 − (+$30,000) = +$40,000</b>.</li>
                                    <li>If the same cumulative series stood at <b>+$70,000</b> 15 minutes earlier, the latest 15m interval contributed <b>−$30,000</b>: the cumulative line is still above zero while recent flow has turned down.</li>
                                </ul>
                                <p className="mt-1 text-[11px] text-[var(--gold)]/90">
                                    <b>Flow limit / caveat:</b> Delta hedges against perp/spot positions and multi-leg packages (spreads, strangles, collars) can offset risk on other venues, so aggregate Net Drift confirms bias rather than proving unhedged directional intent.
                                </p>
                            </section>

                            <section className="space-y-1.5">
                                <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-400">
                                    3. Optional 15-Minute Entry Filter (Simulator Playbook)
                                </div>
                                <p className="text-[11.5px] text-[var(--text-secondary)]">
                                    Step 1: Identify a price setup first (e.g. reclaim of a <b>put wall</b> or rejection at a <b>call wall</b>). Step 2: Check futures Delta / CVD at the level alongside signed options premium over the preceding 15 minutes, then tag the trade in the ticket to compare Drift-confirmed vs. unconfirmed expectancy in your Journal.
                                </p>
                                <div className="space-y-1.5 text-[11px]">
                                    <div className="rounded border border-emerald-500/30 bg-emerald-500/10 p-2">
                                        <b>Aligned Long Example:</b> Price sweeps and reclaims a put wall with rising futures CVD (+420 BTC) and 15m Net Drift positive (e.g. +$180K from call buying / put overwriting) → <b>Confirmed Long</b>.
                                    </div>
                                    <div className="rounded border border-rose-500/30 bg-rose-500/10 p-2">
                                        <b>Aligned Short Example:</b> Price probes a call wall and fails back inside value with negative bar delta and 15m Net Drift negative (e.g. −$220K from put buying / call selling) → <b>Confirmed Short</b>.
                                    </div>
                                    <div className="rounded border border-amber-500/30 bg-amber-500/10 p-2">
                                        <b>Disagreement / Pass Case:</b> Price reclaims a put wall cleanly on futures, yet 15m Net Drift stays heavy negative (−$150K put buying). Because options flow disagrees, you may pass or wait rather than forcing the setup. Manual entries always remain enabled even in Replay when historical options prints are unavailable.
                                    </div>
                                </div>
                            </section>
                        </div>
                    </div>
                ), document.body)}

                <button
                    type="button"
                    data-testid="net-drift-toggle-legs"
                    aria-pressed={showLegs}
                    onClick={() => {
                        if (onToggleCallPutBreakdown) onToggleCallPutBreakdown();
                        else setLocalShowLegs((v) => !v);
                    }}
                    className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                        showLegs
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                    title="Show or hide separate Call and Put cumulative lines"
                >
                    Calls/Puts
                </button>

                <Popover.Root>
                    <Popover.Trigger asChild>
                        <button
                            type="button"
                            data-testid="net-drift-walls-popover-btn"
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/92 px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/50 cursor-pointer"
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

                <div className="flex flex-row-reverse items-center justify-between gap-2 overflow-x-auto whitespace-nowrap text-[11px] tabular-nums">
                    <div
                        data-testid="net-drift-crosshair-readout"
                        title={relation.detail}
                        className="flex shrink-0 items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-2 py-0.5 tabular-nums"
                    >
                        <span
                            data-testid="net-drift-relation-badge"
                            className={`rounded border px-1.5 py-px text-[10.5px] font-semibold ${relationBadgeClass(relation.kind)}`}
                        >
                            {covStatus === 'NO_TRADES_IN_EXPIRY'
                                ? `No ${dteLabel} Trades`
                                : covStatus === 'UNAVAILABLE'
                                  ? 'Coverage Unavailable'
                                  : relation.label}
                        </span>
                        <span className="text-[10.5px] text-[var(--text-secondary)]">
                            Expiry: <b className="text-[var(--text-primary)]">{dteLabel}</b>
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
                        <span className={`font-semibold ${covStatus !== 'MEASURED' ? 'text-[var(--text-secondary)]' : 'text-[var(--accent)]'}`}>
                            Net {covStatus === 'MEASURED' && activePt ? formatUsdSigned(activePt.netDriftUsd) : 'Unavailable'}
                        </span>
                        {showLegs && activePt && (
                            <>
                                <span style={{color:bullStroke}}>Call {formatUsdSigned(activePt.callDriftUsd)}</span>
                                <span style={{color:bearStroke}}>Put {formatUsdSigned(activePt.putDriftUsd)}</span>
                            </>
                        )}
                        <span className="hidden xl:inline text-[var(--text-secondary)]">
                            · {formatAgeLabel(resolvedCrosshair.ageMs)}
                        </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5" data-testid="drift-change-summary">
                        <label className="inline-flex items-center gap-1">
                            <span>Change</span>
                            <select
                                aria-label="Drift change window"
                                value={changeWindow}
                                onChange={(e) => setChangeWindow(Number(e.target.value))}
                                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-px text-[11px]"
                            >
                                <option value={15}>15m</option>
                                <option value={60}>60m</option>
                            </select>
                        </label>
                        <strong className={recentChange === null ? 'text-[var(--text-muted)]' : recentChange >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}>
                            {recentChange === null
                                ? 'Insufficient window coverage'
                                : `${formatUsdSigned(recentChange)} ${recentChange >= 0 ? '↑' : '↓'}`}
                        </strong>
                        <span className="text-[var(--text-muted)]">
                            {spanLabel} · {data?.historyComplete ? 'Range fetched' : 'Partial history'} · {cadence / 60000}m bars
                        </span>
                    </div>
                </div>
            </div>

            {/* Full-Width Timestamp-Synced Canvas Host (controls sit outside plot bounds) */}
            <div
                ref={setHostNode}
                data-testid="net-drift-canvas-host"
                className="relative min-h-[72px] flex-1 w-full cursor-crosshair touch-none"
                title="Drag the plot to pan · bottom axis to zoom time · left for BTC · right for premium · double-click to reset"
                onDoubleClick={()=>{setScale({price:1,premium:1});setWindowSec(null);setFitMode(desk?.days?'FIT_FLOW':'AUTO')}}
                onPointerDown={e=>{
                    if(e.button!==0)return;
                    const r=e.currentTarget.getBoundingClientRect();
                    const x=e.clientX-r.left,y=e.clientY-r.top;
                    const range=useFitFlowDisplay?flowSpanSec:visibleTimeBounds;
                    if(!range)return;
                    const axis=y>=r.height-23?'time':x>=effectivePlotW?'premium':x<=59&&showPriceOverlay?'price':'pan';
                    drag.current={x:e.clientX,y:e.clientY,axis,from:range.fromSec,to:range.toSec,...scale};
                    e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerUp={()=>{drag.current=null}}
                onPointerCancel={()=>{drag.current=null}}
                onLostPointerCapture={()=>{drag.current=null}}
                onPointerMove={(e) => {
                    const g=drag.current;
                    if(g){
                        const dx=e.clientX-g.x;
                        if(g.axis==='premium'||g.axis==='price'){
                            const axis=g.axis,value=Math.max(.15,Math.min(15,g[axis]*Math.exp((g.y-e.clientY)/95)));
                            setScale(v=>({...v,[axis]:value}));
                        }else{
                            const width=g.to-g.from;
                            const span=g.axis==='time'?Math.max(300,Math.min(35*86400,width*Math.exp(-dx/200))):width;
                            const from=g.axis==='time'?g.to-span:g.from-dx*width/effectivePlotW;
                            if(useFitFlowDisplay)setWindowSec({fromSec:from,toSec:from+span});
                            else desk?.move(from,from+span);
                        }
                        return;
                    }
                    if (!onHoverTimeSec) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const localX = e.clientX - rect.left;
                    e.currentTarget.style.cursor=e.clientY-rect.top>rect.height-23?'ew-resize':localX>=effectivePlotW||localX<59&&showPriceOverlay?'ns-resize':'crosshair';
                    const hostW = rect.width > 0 ? rect.width : size.w;
                    const activePlotW =
                        !useFitFlowDisplay && pricePlotWidthPx !== null && Number.isFinite(pricePlotWidthPx) && pricePlotWidthPx > 40
                            ? Math.min(Math.max(40, hostW - 40), pricePlotWidthPx)
                            : Math.max(40, hostW - Math.max(56, rightGutterPx));
                    if (localX < 0 || localX > activePlotW) {
                        onHoverTimeSec(null);
                        return;
                    }
                    if (useFitFlowDisplay && flowSpanSec) {
                        const frac = Math.max(0, Math.min(1, localX / activePlotW));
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
                <canvas
                    ref={canvasRef}
                    data-testid="net-drift-canvas"
                    className="block size-full"
                />
            </div>
        </div>
    );
}
