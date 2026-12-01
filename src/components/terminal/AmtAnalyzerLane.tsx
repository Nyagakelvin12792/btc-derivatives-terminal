'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Info, X } from 'lucide-react';
import {
    expireAndMergeLaneMarkers,
    type AmtDirection,
    type AmtReadingEvent,
    type AmtReadingStatus,
    type MergedLaneMarker,
} from '../../lib/amt/amt-visit-analyzer';
import type { ReplenishmentEvaluationResult } from '../../lib/amt/replenishment-detector';
import type { AmtDataSource } from '../../lib/amt/amt-visit-analyzer';

export interface AmtAnalyzerLaneProps {
    theme: 'dark' | 'light';
    height: number;
    rightGutterPx: number;
    priceToY: (price: number) => number | null;
    events: readonly AmtReadingEvent[];
    replenishment: ReplenishmentEvaluationResult;
    dataSource: AmtDataSource;
    onSelectLevel?: (levelId: string, price: number) => void;
    onOpenGuide?: () => void;
    onInspectorOpenChange?: (open: boolean) => void;
    replayCursorMs?: number;
}

function markerPalette(direction: AmtDirection, status: AmtReadingStatus, isDark: boolean): {
    bg: string;
    border: string;
    text: string;
} {
    const confirmed = status === 'CONFIRMED';
    if (direction === 'BULLISH') {
        return confirmed
            ? {
                  bg: isDark ? '#0ECB81' : '#059669',
                  border: isDark ? '#0ECB81' : '#047857',
                  text: '#0B0E11',
              }
            : {
                  bg: isDark ? 'rgba(14, 203, 129, 0.12)' : 'rgba(5, 150, 105, 0.1)',
                  border: isDark ? '#0ECB81' : '#059669',
                  text: isDark ? '#0ECB81' : '#047857',
              };
    }
    if (direction === 'BEARISH') {
        return confirmed
            ? {
                  bg: isDark ? '#F6465D' : '#DC2626',
                  border: isDark ? '#F6465D' : '#B91C1C',
                  text: '#FFFFFF',
              }
            : {
                  bg: isDark ? 'rgba(246, 70, 93, 0.12)' : 'rgba(220, 38, 38, 0.1)',
                  border: isDark ? '#F6465D' : '#DC2626',
                  text: isDark ? '#F6465D' : '#B91C1C',
              };
    }
    return confirmed
        ? {
              bg: isDark ? '#474D57' : '#CBD5E1',
              border: isDark ? '#848E9C' : '#64748B',
              text: isDark ? '#EAECEF' : '#0F172A',
          }
        : {
              bg: isDark ? 'rgba(43, 49, 57, 0.72)' : 'rgba(241, 245, 249, 0.85)',
              border: isDark ? '#5E6673' : '#94A3B8',
              text: isDark ? '#B7BDC6' : '#475569',
          };
}

function directionGlyph(direction: AmtDirection, code: string): string {
    if (code.startsWith('FAIL')) return '✕';
    if (direction === 'BULLISH') return '▲';
    if (direction === 'BEARISH') return '▼';
    return '◆';
}

function formatPrice(value: number): string {
    return value.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export default function AmtAnalyzerLane({
    theme,
    height,
    rightGutterPx,
    priceToY,
    events,
    replenishment,
    dataSource,
    onSelectLevel,
    onOpenGuide,
    onInspectorOpenChange,
    replayCursorMs,
}: AmtAnalyzerLaneProps) {
    const isDark = theme === 'dark';
    const [nowMs, setNowMs] = useState<number | null>(null);
    const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
    const [hoveredMarkerId, setHoveredMarkerId] = useState<string | null>(null);

    useEffect(() => {
        if (replayCursorMs !== undefined) return;
        setNowMs(Date.now());
        const id = setInterval(() => setNowMs(Date.now()), 1_000);
        return () => clearInterval(id);
    }, [replayCursorMs]);

    const effectiveNowMs = useMemo(() => {
        if (replayCursorMs !== undefined) return replayCursorMs;
        const latestEventMs = events.reduce((max, ev) => Math.max(max, ev.triggeredAtMs, ev.currentVisit.lastEventAtMs), 0);
        if (nowMs === null) return latestEventMs;
        return Math.max(nowMs, latestEventMs);
    }, [events, nowMs, replayCursorMs]);

    const mergedMarkers: MergedLaneMarker[] = useMemo(() => {
        if (height <= 40 || events.length === 0) return [];
        // Keep lane slim: prioritize active level under test + nearest recent levels (max 6)
        return expireAndMergeLaneMarkers(events, effectiveNowMs, priceToY, 26).slice(0, 6);
    }, [effectiveNowMs, events, height, priceToY]);

    const selectedMarker = useMemo(
        () => mergedMarkers.find((m) => m.id === selectedMarkerId) ?? null,
        [mergedMarkers, selectedMarkerId],
    );
    const hoveredMarker = useMemo(
        () => mergedMarkers.find((m) => m.id === hoveredMarkerId) ?? null,
        [hoveredMarkerId, mergedMarkers],
    );
    const hasSyncedDepthAndTrades =
        replenishment.state === 'POSSIBLE_REPLENISHMENT' && replenishment.missingInputs.length === 0;

    useEffect(() => {
        onInspectorOpenChange?.(Boolean(selectedMarker));
    }, [onInspectorOpenChange, selectedMarker]);

    const laneBg = isDark ? 'rgba(11, 14, 17, 0.7)' : 'rgba(248, 250, 252, 0.85)';
    const laneBorder = isDark ? '#2B3139' : '#CBD5E1';

    return (
        <>
            <div
                data-testid="amt-analyzer-lane"
                style={{
                    right: Math.max(58, rightGutterPx + 6),
                    top: 10,
                    bottom: 28,
                    width: 48,
                    background: laneBg,
                    borderColor: laneBorder,
                }}
                className="pointer-events-none absolute z-20 flex flex-col items-center rounded border font-sans backdrop-blur-[2px]"
                aria-label="Live AMT Level-Visit Analyzer Lane"
            >
                <div
                    className="pointer-events-auto flex w-full items-center justify-between border-b px-1 py-0.5 text-[10px] font-semibold tracking-wide tabular-nums"
                    style={{
                        borderColor: laneBorder,
                        color: isDark ? '#848E9C' : '#475569',
                    }}
                    title={
                        dataSource === 'AGG_TRADE_LIVE'
                            ? 'Live AMT visit analyzer using aggressor trade flow'
                            : 'Approximate AMT mode (bar flow fallback — no live aggTrade feed)'
                    }
                >
                    <span>AMT</span>
                    <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                            background:
                                replenishment.state === 'SUSPENDED_SEQUENCE_GAP'
                                    ? '#F0B90B'
                                    : dataSource === 'AGG_TRADE_LIVE'
                                      ? '#0ECB81'
                                      : '#848E9C',
                        }}
                    />
                </div>

                {/* Possible Replenishment badge ONLY when synced depth + trades are both available */}
                {hasSyncedDepthAndTrades &&
                    replenishment.candidates.slice(0, 2).map((cand) => {
                        const y = priceToY(cand.price);
                        if (y === null || y < 18 || y > height - 34) return null;
                        return (
                            <div
                                key={cand.id}
                                style={{
                                    top: Math.round(y - 10),
                                    background: isDark ? 'rgba(240, 185, 11, 0.16)' : 'rgba(217, 119, 6, 0.14)',
                                    borderColor: '#F0B90B',
                                    color: isDark ? '#F0B90B' : '#B45309',
                                }}
                                className="pointer-events-auto absolute left-0.5 right-0.5 truncate rounded border px-0.5 text-center text-[10px] font-semibold leading-4 tabular-nums"
                                title={`Possible replenishment (${cand.side}) at $${formatPrice(cand.price)}: ${cand.executedQtyBtc} BTC executed vs ${cand.peakDisplayedQtyBtc} BTC displayed (${cand.repetitions}x)`}
                            >
                                REPL?
                            </div>
                        );
                    })}

                {/* Level-visit AMT markers (hover/focus shows plain-language explanation, click pins) */}
                {mergedMarkers.map((marker) => {
                    const rawY = priceToY(marker.anchorPrice);
                    if (rawY === null) return null;
                    const clampedY = Math.max(24, Math.min(Math.max(28, height - 42), rawY - 11));
                    const palette = markerPalette(marker.direction, marker.status, isDark);
                    const isPinned = selectedMarkerId === marker.id;

                    return (
                        <button
                            key={marker.id}
                            type="button"
                            data-testid={`amt-marker-${marker.primaryEvent.markerCode}`}
                            aria-expanded={isPinned}
                            onMouseEnter={() => setHoveredMarkerId(marker.id)}
                            onMouseLeave={() => setHoveredMarkerId((prev) => (prev === marker.id ? null : prev))}
                            onFocus={() => setHoveredMarkerId(marker.id)}
                            onBlur={() => setHoveredMarkerId((prev) => (prev === marker.id ? null : prev))}
                            onTouchStart={() => setHoveredMarkerId(marker.id)}
                            onClick={() => {
                                setSelectedMarkerId((prev) => (prev === marker.id ? null : marker.id));
                                const firstLevelId = marker.primaryEvent.contributingLevels[0]?.id;
                                if (firstLevelId && onSelectLevel) {
                                    onSelectLevel(firstLevelId, marker.anchorPrice);
                                }
                            }}
                            style={{
                                top: Math.round(clampedY),
                                background: palette.bg,
                                borderColor: palette.border,
                                borderStyle: marker.status === 'CONFIRMED' ? 'solid' : 'dashed',
                                color: palette.text,
                                boxShadow: isPinned ? `0 0 0 1px ${isDark ? '#F0B90B' : '#0284C7'}` : undefined,
                            }}
                            className="pointer-events-auto absolute left-0.5 right-0.5 flex h-[20px] cursor-pointer items-center justify-center gap-0.5 rounded border px-0.5 text-[10px] font-semibold leading-none tracking-tight tabular-nums transition-transform hover:scale-[1.03]"
                            title={`${marker.primaryEvent.markerTitle} (${marker.status}) — hover for explanation, click to pin`}
                        >
                            <span aria-hidden="true">{directionGlyph(marker.direction, marker.markerCode)}</span>
                            <span className="truncate">{marker.markerCode}</span>
                        </button>
                    );
                })}
            </div>

            {/* Immediate hover/focus/tap plain-language explanation card when not pinned */}
            {!selectedMarker && hoveredMarker && (() => {
                const ev = hoveredMarker.primaryEvent;
                const hist = ev.historicalProfile;
                const cur = ev.currentVisit;
                const y = priceToY(hoveredMarker.anchorPrice) ?? 48;
                const topPx = Math.max(12, Math.min(Math.max(20, height - 180), y - 24));
                return (
                    <div
                        data-testid="amt-hover-explanation"
                        style={{
                            right: Math.max(114, rightGutterPx + 60),
                            top: Math.round(topPx),
                            background: isDark ? '#181A20' : '#FFFFFF',
                            borderColor: laneBorder,
                            color: isDark ? '#EAECEF' : '#0F172A',
                        }}
                        className="pointer-events-none fixed lg:absolute z-30 w-[300px] max-w-[calc(100vw-88px)] rounded-md border p-2.5 font-sans text-[12px] shadow-xl"
                    >
                        <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-semibold text-[13px] truncate">{ev.markerTitle}</span>
                            <span
                                className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium"
                                style={{
                                    background: ev.status === 'CONFIRMED' ? 'rgba(14, 203, 129, 0.2)' : 'rgba(240, 185, 11, 0.16)',
                                    color: ev.status === 'CONFIRMED' ? '#0ECB81' : '#F0B90B',
                                }}
                            >
                                {ev.status === 'CONFIRMED' ? 'Confirmed' : 'Provisional'}
                            </span>
                        </div>
                        <p className="text-[12px] leading-snug" style={{ color: isDark ? '#CBD5E1' : '#334155' }}>
                            {ev.plainLanguageSummary}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums" style={{ color: isDark ? '#848E9C' : '#64748B' }}>
                            <span>Full profile &Delta;: {hist.deltaBtc >= 0 ? '+' : ''}{hist.deltaBtc.toFixed(1)} BTC</span>
                            <span>Visit #{cur.visitNumber}: {cur.aggressiveBuyBtc.toFixed(1)}B/{cur.aggressiveSellBtc.toFixed(1)}S</span>
                        </div>
                        <div className="mt-1 text-[11px]" style={{ color: isDark ? '#F0B90B' : '#0284C7' }}>
                            Click pill to pin full evidence
                        </div>
                    </div>
                );
            })()}

            {/* Plain-language Evidence Inspector popover (zero order execution actions) */}
            {selectedMarker && (
                <div
                    data-testid="amt-evidence-inspector"
                    style={{
                        right: Math.max(122, rightGutterPx + 68),
                        top: 16,
                        background: isDark ? '#181A20' : '#FFFFFF',
                        borderColor: laneBorder,
                        color: isDark ? '#EAECEF' : '#0F172A',
                    }}
                    className="pointer-events-auto absolute z-30 w-[332px] max-w-[calc(100vw-90px)] rounded-md border p-3 text-xs shadow-2xl"
                >
                    {(() => {
                        const ev = selectedMarker.primaryEvent;
                        const hist = ev.historicalProfile;
                        const cur = ev.currentVisit;
                        return (
                            <div className="space-y-2.5">
                                <div className="flex items-start justify-between gap-2 border-b pb-2" style={{ borderColor: laneBorder }}>
                                    <div>
                                        <div className="flex items-center gap-1.5">
                                            <span
                                                className="rounded px-1.5 py-0.5 text-[11px] font-semibold"
                                                style={{
                                                    background:
                                                        ev.status === 'CONFIRMED'
                                                            ? isDark
                                                                ? '#0ECB81'
                                                                : '#059669'
                                                            : isDark
                                                              ? '#2B3139'
                                                              : '#E2E8F0',
                                                    color: ev.status === 'CONFIRMED' ? '#0B0E11' : isDark ? '#EAECEF' : '#0F172A',
                                                }}
                                            >
                                                {ev.status === 'CONFIRMED' ? 'Close-Confirmed' : 'Provisional'}
                                            </span>
                                            <span className="text-[12px] font-semibold">{ev.markerTitle}</span>
                                        </div>
                                        <div className="mt-1 text-[11px]" style={{ color: isDark ? '#848E9C' : '#64748B' }}>
                                            Rule v{ev.ruleVersion} · Simulator hypothesis (uncalibrated)
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedMarkerId(null)}
                                        className="rounded p-0.5 hover:opacity-80"
                                        aria-label="Close Evidence Inspector"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </div>

                                <p className="text-[12px] leading-relaxed" style={{ color: isDark ? '#CBD5E1' : '#334155' }}>
                                    {ev.plainLanguageSummary}
                                </p>

                                <div
                                    className="rounded border px-2 py-1.5 text-[11px] tabular-nums"
                                    style={{
                                        borderColor: laneBorder,
                                        background: isDark ? '#0B0E11' : '#F8FAFC',
                                    }}
                                >
                                    <div className="font-medium">
                                        Frozen Entry Boundary: ${formatPrice(ev.frozenZoneLow)} – ${formatPrice(ev.frozenZoneHigh)}
                                    </div>
                                    <div className="mt-0.5" style={{ color: isDark ? '#848E9C' : '#64748B' }}>
                                        Levels: {ev.contributingLevels.map((l) => `${l.label} ($${formatPrice(l.price)})`).join(' · ')}
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
                                    <div className="rounded border p-2" style={{ borderColor: laneBorder }}>
                                        <div className="font-semibold" style={{ color: isDark ? '#848E9C' : '#64748B' }}>
                                            Profile since anchor
                                        </div>
                                        <div className="mt-1 text-[11px]" style={{ color: isDark ? '#848E9C' : '#64748B' }}>
                                            {hist.anchorLabel}
                                        </div>
                                        <div className="mt-1.5 flex justify-between">
                                            <span>Buy / Sell</span>
                                            <span>
                                                {hist.buyBtc.toFixed(1)} / {hist.sellBtc.toFixed(1)} BTC
                                            </span>
                                        </div>
                                        <div className="mt-0.5 flex justify-between">
                                            <span>Row Delta</span>
                                            <span>{hist.deltaBtc >= 0 ? `+${hist.deltaBtc.toFixed(1)}` : hist.deltaBtc.toFixed(1)} BTC</span>
                                        </div>
                                    </div>

                                    <div className="rounded border p-2" style={{ borderColor: laneBorder }}>
                                        <div className="font-semibold" style={{ color: isDark ? '#F0B90B' : '#0284C7' }}>
                                            Current visit ({cur.elapsedSec}s)
                                        </div>
                                        <div className="mt-1 flex justify-between">
                                            <span>Aggr Buy / Sell</span>
                                            <span>
                                                {cur.aggressiveBuyBtc.toFixed(2)} / {cur.aggressiveSellBtc.toFixed(2)}
                                            </span>
                                        </div>
                                        <div className="mt-0.5 flex justify-between">
                                            <span>Progress / Pen</span>
                                            <span>
                                                {cur.progressTicks}t / {cur.maxPenetrationTicks}t
                                            </span>
                                        </div>
                                        <div className="mt-0.5 flex justify-between">
                                            <span>Beyond Boundary</span>
                                            <span>{cur.timeBeyondSec}s</span>
                                        </div>
                                    </div>
                                </div>

                                <div
                                    className="flex items-start gap-1.5 rounded border px-2 py-1.5 text-[11px]"
                                    style={{
                                        borderColor: laneBorder,
                                        background: isDark ? '#1E2329' : '#F1F5F9',
                                    }}
                                >
                                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                    <div>
                                        <span className="font-semibold">Replenishment: </span>
                                        <span>{replenishment.reason}</span>
                                    </div>
                                </div>

                                {selectedMarker.groupedEvents.length > 1 && (
                                    <div className="text-[11px]" style={{ color: isDark ? '#848E9C' : '#64748B' }}>
                                        Merged {selectedMarker.groupedEvents.length} nearby signals:{' '}
                                        {selectedMarker.groupedEvents.map((g) => g.markerTitle).join(', ')}
                                    </div>
                                )}

                                <div className="flex items-center justify-between pt-0.5">
                                    <span className="text-[11px]" style={{ color: isDark ? '#848E9C' : '#64748B' }}>
                                        Source: {cur.dataSource === 'AGG_TRADE_LIVE' ? 'Live aggTrade' : 'Bar approximation'}
                                    </span>
                                    {onOpenGuide && (
                                        <button
                                            type="button"
                                            onClick={onOpenGuide}
                                            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium hover:opacity-90"
                                            style={{
                                                borderColor: laneBorder,
                                                color: isDark ? '#F0B90B' : '#0284C7',
                                            }}
                                        >
                                            <BookOpen className="h-3 w-3" />
                                            Open AMT Guide
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })()}
                </div>
            )}
        </>
    );
}
