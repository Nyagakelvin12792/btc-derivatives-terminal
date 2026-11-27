'use client';

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import type { ISeriesApi, SeriesType } from 'lightweight-charts';
import { calculateCompleteTpoProfiles, type TpoBarInput, type TpoSettings } from '../../lib/indicators/tpo-profile';
import {
    calculateBarApproximatedVolumeProfile,
    calculateDeltaProfile,
    type VolumeProfileBarInput,
} from '../../lib/indicators/volume-profile';

export interface TpoAndDeltaHandle {
    draw: () => void;
}

export interface TpoAndDeltaProfileCanvasProps {
    bars: readonly VolumeProfileBarInput[];
    priceSeries?: ISeriesApi<SeriesType> | null;
    priceSeriesRef?: React.MutableRefObject<ISeriesApi<SeriesType> | null>;
    viewportVersion?: number;
    tpoSettings: TpoSettings;
    showTpo: boolean;
    showDeltaProfile: boolean;
    theme: 'dark' | 'light';
}

/**
 * Single HiDPI <canvas> overlay rendering:
 * 1) Left-session TPO Market Profile letters/blocks + IB bracket + Single Prints + Poor H/L + nPOC rays
 * 2) Right-rail Net Delta Profile histogram + trapped-trader highlights
 * Synchronized imperatively via `ref.current.draw()` on drag/zoom at 60-120 FPS with zero React re-renders.
 */
const TpoAndDeltaProfileCanvas = forwardRef<TpoAndDeltaHandle, TpoAndDeltaProfileCanvasProps>(
    function TpoAndDeltaProfileCanvas(props, ref) {
        const {
            bars,
            priceSeries,
            priceSeriesRef,
            viewportVersion,
            tpoSettings,
            showTpo,
            showDeltaProfile,
            theme,
        } = props;

        const canvasRef = useRef<HTMLCanvasElement | null>(null);
        const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });

        const tpoComposite = useMemo(() => {
            if (!showTpo || bars.length < 4) return null;
            const recentBars = bars.slice(-240);
            const input: TpoBarInput[] = recentBars.map((b) => ({
                time: Number(b.time),
                open: b.open,
                high: b.high,
                low: b.low,
                close: b.close,
            }));
            return calculateCompleteTpoProfiles(input, tpoSettings);
        }, [bars, showTpo, tpoSettings]);

        const deltaSummary = useMemo(() => {
            if (!showDeltaProfile || bars.length < 4) return null;
            const start = Math.max(0, bars.length - 120);
            const vpRows = calculateBarApproximatedVolumeProfile(bars, start, bars.length - 1, 28);
            return calculateDeltaProfile(vpRows);
        }, [bars, showDeltaProfile]);

        const latestRef = useRef({
            priceSeries,
            priceSeriesRef,
            tpoComposite,
            deltaSummary,
            showTpo,
            showDeltaProfile,
            tpoSettings,
            theme,
        });
        latestRef.current = {
            priceSeries,
            priceSeriesRef,
            tpoComposite,
            deltaSummary,
            showTpo,
            showDeltaProfile,
            tpoSettings,
            theme,
        };

        const draw = useCallback(() => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const st = latestRef.current;
            const activeSeries = st.priceSeriesRef?.current ?? st.priceSeries ?? null;
            if (!activeSeries) return;

            const width = sizeRef.current.width || canvas.clientWidth;
            const height = sizeRef.current.height || canvas.clientHeight;
            if (width <= 0 || height <= 0) return;

            const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
            const targetW = Math.round(width * dpr);
            const targetH = Math.round(height * dpr);
            if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
            }

            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, width, height);

            const isLight = st.theme === 'light';

            // 1. TPO Market Profile on left edge of latest session
            if (st.showTpo && st.tpoComposite?.activeSession) {
                const session = st.tpoComposite.activeSession;
                const leftAnchorX = 16;
                const rowHalfPx = 6;
                const colWidth = st.tpoSettings.renderStyle === 'LETTERS' ? 7.5 : 6.5;

                if (st.tpoSettings.showInitialBalance) {
                    const yIbHigh = activeSeries.priceToCoordinate(session.initialBalanceHigh);
                    const yIbLow = activeSeries.priceToCoordinate(session.initialBalanceLow);
                    if (yIbHigh !== null && yIbLow !== null) {
                        ctx.strokeStyle = isLight ? 'rgba(217,119,6,0.85)' : 'rgba(240,185,11,0.85)';
                        ctx.lineWidth = 2;
                        ctx.beginPath();
                        ctx.moveTo(leftAnchorX - 6, yIbHigh);
                        ctx.lineTo(leftAnchorX - 6, yIbLow);
                        ctx.stroke();
                    }
                }

                ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
                ctx.textBaseline = 'middle';

                for (const row of session.rows) {
                    const y = activeSeries.priceToCoordinate(row.price);
                    if (y === null || y < 8 || y > height - 8) continue;

                    if (row.isSinglePrint && st.tpoSettings.showSinglePrints) {
                        ctx.fillStyle = isLight ? 'rgba(124,58,237,0.12)' : 'rgba(168,85,247,0.16)';
                        ctx.fillRect(leftAnchorX - 2, y - rowHalfPx, 110, rowHalfPx * 2);
                    }

                    const maxLetters = Math.min(row.letters.length, 16);
                    for (let idx = 0; idx < maxLetters; idx++) {
                        const x = leftAnchorX + idx * colWidth;
                        const fill = row.isPoc
                            ? isLight
                                ? '#D97706'
                                : '#F0B90B'
                            : row.inValueArea
                              ? isLight
                                  ? 'rgba(2,132,199,0.85)'
                                  : 'rgba(56,189,248,0.88)'
                              : isLight
                                ? 'rgba(100,116,139,0.58)'
                                : 'rgba(148,163,184,0.55)';
                        ctx.fillStyle = fill;
                        if (st.tpoSettings.renderStyle === 'LETTERS') {
                            ctx.fillText(row.letters[idx], x, y);
                        } else {
                            ctx.fillRect(x, y - 4, colWidth - 1.5, 8);
                        }
                    }
                }

                if (st.tpoSettings.showPoorExtremes) {
                    ctx.font = '700 8px "IBM Plex Mono", ui-monospace, monospace';
                    if (session.poorHigh !== null) {
                        const y = activeSeries.priceToCoordinate(session.poorHigh);
                        if (y !== null) {
                            ctx.fillStyle = isLight ? '#F23645' : '#F6465D';
                            ctx.fillText('POOR HIGH', leftAnchorX + 2, Math.max(12, y - 9));
                        }
                    }
                    if (session.poorLow !== null) {
                        const y = activeSeries.priceToCoordinate(session.poorLow);
                        if (y !== null) {
                            ctx.fillStyle = isLight ? '#089981' : '#0ECB81';
                            ctx.fillText('POOR LOW', leftAnchorX + 2, Math.min(height - 10, y + 10));
                        }
                    }
                }

                if (st.tpoSettings.showNakedPocs) {
                    ctx.save();
                    ctx.setLineDash([4, 4]);
                    ctx.strokeStyle = isLight ? 'rgba(217,119,6,0.6)' : 'rgba(240,185,11,0.55)';
                    ctx.lineWidth = 1;
                    for (const npoc of st.tpoComposite.nakedPocs.slice(-3)) {
                        const y = activeSeries.priceToCoordinate(npoc.price);
                        if (y === null || y < 10 || y > height - 10) continue;
                        ctx.beginPath();
                        ctx.moveTo(leftAnchorX, y);
                        ctx.lineTo(width - 96, y);
                        ctx.stroke();
                        ctx.fillStyle = isLight ? '#D97706' : '#F0B90B';
                        ctx.font = '700 8px "IBM Plex Mono", ui-monospace, monospace';
                        ctx.fillText('nPOC', leftAnchorX + 122, y - 4);
                    }
                    ctx.restore();
                }
            }

            // 2. Right-Rail Net Delta Profile Histogram
            if (st.showDeltaProfile && st.deltaSummary && st.deltaSummary.maxAbsDelta > 0) {
                const maxBarW = 72;
                const rightAxisPad = 72;
                const barRight = width - rightAxisPad;
                ctx.font = '600 8px "IBM Plex Mono", ui-monospace, monospace';

                for (const row of st.deltaSummary.rows) {
                    const yTop = activeSeries.priceToCoordinate(row.high);
                    const yBot = activeSeries.priceToCoordinate(row.low);
                    if (yTop === null || yBot === null) continue;
                    const barH = Math.max(3, Math.abs(yBot - yTop) - 1);
                    const y = Math.min(yTop, yBot);
                    const norm = Math.abs(row.netDelta) / st.deltaSummary.maxAbsDelta;
                    const barW = Math.max(2, norm * maxBarW);
                    const isPos = row.netDelta >= 0;

                    ctx.fillStyle = isPos
                        ? isLight
                            ? 'rgba(8,153,129,0.68)'
                            : 'rgba(14,203,129,0.62)'
                        : isLight
                          ? 'rgba(242,54,69,0.68)'
                          : 'rgba(246,70,93,0.62)';
                    ctx.fillRect(barRight - barW, y, barW, barH);

                    if (row.isSignificantImbalance && barH >= 7) {
                        ctx.fillStyle = isPos ? '#0ECB81' : '#F6465D';
                        const label = `${isPos ? '+' : ''}${Math.round(row.netDelta)}`;
                        ctx.fillText(label, barRight - barW - 34, y + barH * 0.65);
                    }
                }
            }
        }, []);

        useImperativeHandle(ref, () => ({ draw }), [draw]);

        useEffect(() => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const updateSize = () => {
                const parent = canvas.parentElement;
                if (!parent) return;
                const rect = parent.getBoundingClientRect();
                sizeRef.current = { width: rect.width, height: rect.height };
                draw();
            };
            updateSize();
            const observer = new ResizeObserver(updateSize);
            if (canvas.parentElement) observer.observe(canvas.parentElement);
            return () => observer.disconnect();
        }, [draw, showTpo, showDeltaProfile]);

        useEffect(() => {
            const frame = requestAnimationFrame(draw);
            return () => cancelAnimationFrame(frame);
        }, [draw, bars, viewportVersion, tpoComposite, deltaSummary, showTpo, showDeltaProfile, tpoSettings, theme]);

        if (!showTpo && !showDeltaProfile) return null;

        return (
            <canvas
                ref={canvasRef}
                className="pointer-events-none absolute inset-0 z-[14] h-full w-full"
                aria-label="TPO Market Profile and Delta Profile overlay"
            />
        );
    },
);

export default TpoAndDeltaProfileCanvas;
