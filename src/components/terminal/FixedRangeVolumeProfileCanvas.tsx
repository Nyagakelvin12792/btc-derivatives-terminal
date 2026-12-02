'use client';

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts';
import type { DevelopingVolumeProfilePoint } from '../../lib/indicators/volume-profile';
import type { VolumeProfileSettings } from '../../lib/indicators/volume-profile-settings';
import type { VolumeProfileLevels, VolumeProfileRow } from '../../lib/ui/market-fixtures';
import {
    drawHorizontalLevelLine,
    drawRangeBoxBackground,
    formatCompactVolume,
    hexToRgba,
    resolveBarBoxCoordinates,
} from './profile-canvas-utils';

export interface FixedRangeVolumeProfileHandle {
    draw: () => void;
}

export interface FixedRangeVolumeProfileCanvasProps {
    chartRef: React.MutableRefObject<IChartApi | null>;
    priceSeriesRef: React.MutableRefObject<ISeriesApi<SeriesType> | null>;
    bars: readonly { time: unknown }[];
    barTimes: readonly number[];
    timeframeSeconds: number;
    profile: VolumeProfileRow[];
    profileLevels: VolumeProfileLevels | null;
    developingPoints?: DevelopingVolumeProfilePoint[];
    rangeStartIndex: number;
    rangeEndIndex: number;
    settings: VolumeProfileSettings;
    visible: boolean;
    theme: 'dark' | 'light';
    className?: string;
}

/**
 * Full-chart TradingView-exact Fixed Range Volume Profile HiDPI <canvas>.
 * Optimized for up to 2,000 horizontal rows at 60-120 FPS with zero per-row save/restore churn.
 */
const FixedRangeVolumeProfileCanvas = forwardRef<FixedRangeVolumeProfileHandle, FixedRangeVolumeProfileCanvasProps>(
    function FixedRangeVolumeProfileCanvas(props, ref) {
        const canvasRef = useRef<HTMLCanvasElement | null>(null);
        const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
        const latestPropsRef = useRef(props);
        latestPropsRef.current = props;

        const draw = useCallback(() => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const p = latestPropsRef.current;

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

            const chart = p.chartRef.current;
            const series = p.priceSeriesRef.current;
            if (!p.visible || !chart || !series || !p.bars.length || !p.profile.length) {
                return;
            }

            const box = resolveBarBoxCoordinates(
                chart,
                p.bars,
                p.rangeStartIndex,
                p.rangeEndIndex,
                width,
                p.settings.extendLeft,
                p.settings.extendRight,
            );
            if (!box) return;

            const { boxLeft, boxRight, rawBoxWidth, clampedBoxLeft, clampedBoxRight, plotRightLimit, boxVisible } = box;
            const timeScale = chart.timeScale();

            // 1. Histogram Background Box + Start/End Anchor Rails
            if (p.settings.showHistogramBox && boxVisible) {
                drawRangeBoxBackground(
                    ctx,
                    series,
                    box,
                    p.profile[0].low,
                    p.profile[p.profile.length - 1].high,
                    height,
                    p.settings.histogramBoxColor,
                    p.settings.histogramBoxOpacity,
                    p.settings.extendLeft,
                    p.settings.extendRight,
                );
            }

            // 2. Value Area Box Fill
            const levels = p.profileLevels;
            const yVah = levels ? series.priceToCoordinate(levels.vah) : null;
            const yVal = levels ? series.priceToCoordinate(levels.val) : null;
            if (p.settings.showValueAreaBox && boxVisible && yVah !== null && yVal !== null) {
                const vaTop = Math.max(0, Math.min(Number(yVah), Number(yVal)));
                const vaBottom = Math.min(height, Math.max(Number(yVah), Number(yVal)));
                if (vaBottom > vaTop) {
                    ctx.fillStyle = hexToRgba(p.settings.valueAreaBoxColor, p.settings.valueAreaBoxOpacity);
                    ctx.fillRect(clampedBoxLeft, vaTop, clampedBoxRight - clampedBoxLeft, vaBottom - vaTop);
                }
            }

            // 3. Volume / Delta Histogram Rows (exact priceToCoordinate per row, zero per-row save/restore!)
            if (p.settings.showVolumeProfile && boxVisible) {
                const mode = p.settings.volumeMode;
                let maxMetric = 0;
                for (let i = 0; i < p.profile.length; i++) {
                    const row = p.profile[i];
                    const m = mode === 'DELTA' ? Math.abs(row.delta) : row.volume;
                    if (m > maxMetric) maxMetric = m;
                }
                if (maxMetric > 0) {
                    const maxBarW = Math.max(4, rawBoxWidth * (Math.max(10, Math.min(100, p.settings.widthPercent)) / 100));
                    const isRight = p.settings.placement === 'RIGHT';
                    const pocPrice = levels?.poc ?? null;

                    const upVaFill = hexToRgba(p.settings.valueAreaUpColor, p.settings.valueAreaUpOpacity);
                    const dnVaFill = hexToRgba(p.settings.valueAreaDownColor, p.settings.valueAreaDownOpacity);
                    const upOutFill = hexToRgba(p.settings.upVolumeColor, p.settings.upVolumeOpacity);
                    const dnOutFill = hexToRgba(p.settings.downVolumeColor, p.settings.downVolumeOpacity);

                    const textColor = p.theme === 'light' && p.settings.valuesColor.toUpperCase() === '#D1D4DC'
                        ? '#1E293B'
                        : p.settings.valuesColor;
                    ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
                    ctx.textBaseline = 'middle';

                    let pocRect: { x: number; y: number; w: number; h: number } | null = null;
                    const deltaVaBull = hexToRgba(p.theme === 'light' ? '#089981' : '#0ECB81', 78);
                    const deltaOutBull = hexToRgba(p.theme === 'light' ? '#089981' : '#0ECB81', 34);
                    const deltaVaBear = hexToRgba(p.theme === 'light' ? '#F23645' : '#F6465D', 78);
                    const deltaOutBear = hexToRgba(p.theme === 'light' ? '#F23645' : '#F6465D', 34);

                    for (let i = 0; i < p.profile.length; i++) {
                        const row = p.profile[i];
                        const yHi = series.priceToCoordinate(row.high);
                        const yLo = series.priceToCoordinate(row.low);
                        if (yHi === null || yLo === null) continue;

                        const top = Math.min(Number(yHi), Number(yLo));
                        const bottom = Math.max(Number(yHi), Number(yLo));
                        if (bottom < -2 || top > height + 2) continue;

                        const rawH = bottom - top;
                        const gap = rawH >= 6 ? 1 : 0;
                        const rowH = rawH >= 2 ? Math.max(1, Math.round(rawH - gap)) : Math.max(1, rawH);
                        const yTop = rawH >= 6 ? Math.round(top + 0.5) : top;

                        const metric = mode === 'DELTA' ? Math.abs(row.delta) : row.volume;
                        const totalBarW = Math.max(1, (metric / maxMetric) * maxBarW);
                        const inVa = levels !== null && row.price >= levels.val && row.price <= levels.vah;
                        const isPoc = pocPrice !== null && Math.abs(row.price - pocPrice) <= (row.high - row.low) * 0.55;

                        const startX = isRight ? boxRight - totalBarW : boxLeft;
                        if (startX + totalBarW < 0 || startX > plotRightLimit) continue;

                        if (mode === 'TOTAL') {
                            ctx.fillStyle = inVa ? upVaFill : upOutFill;
                            ctx.fillRect(startX, yTop, totalBarW, rowH);
                        } else if (mode === 'DELTA') {
                            const bull = row.delta >= 0;
                            ctx.fillStyle = bull ? (inVa ? deltaVaBull : deltaOutBull) : (inVa ? deltaVaBear : deltaOutBear);
                            ctx.fillRect(startX, yTop, totalBarW, rowH);
                        } else {
                            const upW = totalBarW * row.upShare;
                            const dnW = Math.max(0, totalBarW - upW);
                            const upFill = inVa ? upVaFill : upOutFill;
                            const dnFill = inVa ? dnVaFill : dnOutFill;

                            if (isRight) {
                                ctx.fillStyle = dnFill;
                                if (dnW > 0.25) ctx.fillRect(boxRight - totalBarW, yTop, dnW, rowH);
                                ctx.fillStyle = upFill;
                                if (upW > 0.25) ctx.fillRect(boxRight - upW, yTop, upW, rowH);
                            } else {
                                ctx.fillStyle = upFill;
                                if (upW > 0.25) ctx.fillRect(boxLeft, yTop, upW, rowH);
                                ctx.fillStyle = dnFill;
                                if (dnW > 0.25) ctx.fillRect(boxLeft + upW, yTop, dnW, rowH);
                            }
                        }

                        if (isPoc && p.settings.showPoc && !pocRect) {
                            pocRect = { x: startX, y: yTop + 0.5, w: Math.max(2, totalBarW), h: Math.max(1, rowH - 1) };
                        }

                        if (p.settings.valuesMode !== 'NONE' && rawH >= 10 && totalBarW >= 24) {
                            let label = '';
                            if (p.settings.valuesMode === 'VOLUME') label = formatCompactVolume(row.volume);
                            else if (p.settings.valuesMode === 'DELTA') label = `${row.delta >= 0 ? '+' : ''}${formatCompactVolume(row.delta)}`;
                            else label = `${formatCompactVolume(row.upVolume)}/${formatCompactVolume(row.downVolume)}`;
                            ctx.fillStyle = textColor;
                            const textX = isRight ? Math.max(4, boxRight - totalBarW + 4) : Math.max(4, boxLeft + 4);
                            ctx.fillText(label, textX, yTop + rowH * 0.5);
                        }
                    }

                    if (pocRect) {
                        ctx.save();
                        ctx.strokeStyle = hexToRgba(p.settings.pocColor, 85);
                        ctx.lineWidth = 1;
                        ctx.strokeRect(pocRect.x, pocRect.y, pocRect.w, pocRect.h);
                        ctx.restore();
                    }
                }
            }

            // 4. Developing POC / Developing VA stepped polylines
            const devPts = p.developingPoints;
            if ((p.settings.showDevelopingPoc || p.settings.showDevelopingVa) && devPts && devPts.length >= 2) {
                const mapPts = (pick: (pt: DevelopingVolumeProfilePoint) => number) => {
                    const coords: Array<{ x: number; y: number }> = [];
                    for (const pt of devPts) {
                        const x = timeScale.timeToCoordinate(pt.time as never);
                        const y = series.priceToCoordinate(pick(pt));
                        if (x !== null && y !== null) coords.push({ x: Number(x), y: Number(y) });
                    }
                    return coords;
                };

                const strokeStepPolyline = (coords: Array<{ x: number; y: number }>, color: string, lineWidth: number) => {
                    if (coords.length < 2) return;
                    ctx.save();
                    ctx.strokeStyle = color;
                    ctx.lineWidth = lineWidth;
                    ctx.beginPath();
                    ctx.moveTo(coords[0].x, coords[0].y);
                    for (let i = 1; i < coords.length; i++) {
                        ctx.lineTo(coords[i].x, coords[i - 1].y);
                        ctx.lineTo(coords[i].x, coords[i].y);
                    }
                    ctx.stroke();
                    ctx.restore();
                };

                if (p.settings.showDevelopingVa) {
                    strokeStepPolyline(mapPts((pt) => pt.vah), p.settings.developingVaColor, p.settings.developingVaWidth);
                    strokeStepPolyline(mapPts((pt) => pt.val), p.settings.developingVaColor, p.settings.developingVaWidth);
                }
                if (p.settings.showDevelopingPoc) {
                    strokeStepPolyline(mapPts((pt) => pt.poc), p.settings.developingPocColor, p.settings.developingPocWidth);
                }
            }

            // 5. Horizontal Key Levels: POC, VAH, VAL + TradingView Price Pills
            if (levels) {
                const common = {
                    spanStartX: boxLeft,
                    spanEndX: boxRight,
                    showPriceLabel: p.settings.showPriceLabels,
                    width,
                    height,
                    theme: p.theme,
                };
                drawHorizontalLevelLine(ctx, series, {
                    ...common,
                    enabled: p.settings.showVah,
                    price: levels.vah,
                    color: p.settings.vahColor,
                    lineWidth: p.settings.vahWidth,
                    style: p.settings.vahStyle,
                    extendLeft: p.settings.extendLeft,
                    extendRight: p.settings.extendRight || p.settings.extendVaRight,
                    label: 'FRVP VAH',
                });
                drawHorizontalLevelLine(ctx, series, {
                    ...common,
                    enabled: p.settings.showVal,
                    price: levels.val,
                    color: p.settings.valColor,
                    lineWidth: p.settings.valWidth,
                    style: p.settings.valStyle,
                    extendLeft: p.settings.extendLeft,
                    extendRight: p.settings.extendRight || p.settings.extendVaRight,
                    label: 'FRVP VAL',
                });
                drawHorizontalLevelLine(ctx, series, {
                    ...common,
                    enabled: p.settings.showPoc,
                    price: levels.poc,
                    color: p.settings.pocColor,
                    lineWidth: p.settings.pocWidth,
                    style: p.settings.pocStyle,
                    extendLeft: p.settings.extendLeft || p.settings.extendPocLeft,
                    extendRight: p.settings.extendRight || p.settings.extendPocRight,
                    label: 'FRVP POC',
                });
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
        }, [draw]);

        useEffect(() => {
            if (!props.visible) {
                draw();
                return;
            }
            const frame = requestAnimationFrame(draw);
            return () => cancelAnimationFrame(frame);
        }, [
            draw,
            props.bars,
            props.profile,
            props.profileLevels,
            props.developingPoints,
            props.rangeStartIndex,
            props.rangeEndIndex,
            props.settings,
            props.visible,
            props.theme,
        ]);

        return (
            <canvas
                ref={canvasRef}
                style={{ display: props.visible ? undefined : 'none' }}
                className={props.className ?? 'pointer-events-none absolute inset-0 z-20 h-full w-full'}
                data-testid="fixed-range-vp-bars"
                data-frvp-visible={props.visible ? 'true' : 'false'}
                aria-hidden="true"
            />
        );
    },
);

export default FixedRangeVolumeProfileCanvas;
