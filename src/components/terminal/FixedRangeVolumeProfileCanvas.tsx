'use client';

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts';
import type { DevelopingVolumeProfilePoint } from '../../lib/indicators/volume-profile';
import type { VolumeProfileLineStyle, VolumeProfileSettings } from '../../lib/indicators/volume-profile-settings';
import type { VolumeProfileLevels, VolumeProfileRow } from '../../lib/ui/market-fixtures';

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

function hexToRgba(hex: string, opacityPct: number): string {
    const clean = hex.trim().replace('#', '');
    const alpha = Math.max(0, Math.min(1, opacityPct / 100));
    if (clean.length === 3) {
        const r = Number.parseInt(clean[0] + clean[0], 16);
        const g = Number.parseInt(clean[1] + clean[1], 16);
        const b = Number.parseInt(clean[2] + clean[2], 16);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
            return `rgba(${r}, ${g}, ${b}, ${alpha})`;
        }
    } else if (clean.length >= 6) {
        const r = Number.parseInt(clean.slice(0, 2), 16);
        const g = Number.parseInt(clean.slice(2, 4), 16);
        const b = Number.parseInt(clean.slice(4, 6), 16);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
            return `rgba(${r}, ${g}, ${b}, ${alpha})`;
        }
    }
    return `rgba(41, 98, 255, ${alpha})`;
}

function lineDashForStyle(style: VolumeProfileLineStyle): number[] {
    if (style === 'DASHED') return [6, 4];
    if (style === 'DOTTED') return [2, 3];
    return [];
}

function formatCompactVolume(v: number): string {
    const abs = Math.abs(v);
    if (abs >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
    if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
    if (abs >= 100) return v.toFixed(0);
    return v.toFixed(1);
}

/**
 * Full-chart TradingView-exact Fixed Range Volume Profile HiDPI <canvas>.
 * Exposes an imperative `draw()` handle for 60-120 FPS zero-React-render panning & scaling.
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

            const timeScale = chart.timeScale();
            const startIdx = Math.max(0, Math.min(p.bars.length - 1, p.rangeStartIndex));
            const endIdx = Math.max(startIdx, Math.min(p.bars.length - 1, p.rangeEndIndex));

            let rawStartX = timeScale.logicalToCoordinate(startIdx as never);
            let rawEndX = timeScale.logicalToCoordinate(endIdx as never);
            if (rawStartX === null && p.bars[startIdx]) {
                rawStartX = timeScale.timeToCoordinate(p.bars[startIdx].time as never);
            }
            if (rawEndX === null && p.bars[endIdx]) {
                rawEndX = timeScale.timeToCoordinate(p.bars[endIdx].time as never);
            }
            if (rawStartX === null || rawEndX === null) return;

            const spacingPx =
                endIdx > startIdx
                    ? Math.abs(Number(rawEndX) - Number(rawStartX)) / (endIdx - startIdx)
                    : 6;
            const halfSpacing = Math.max(1.5, Math.min(18, spacingPx * 0.5));

            const boxLeft = p.settings.extendLeft ? 0 : Math.min(Number(rawStartX), Number(rawEndX)) - halfSpacing;
            const boxRight = p.settings.extendRight
                ? width - 64
                : Math.max(Number(rawStartX), Number(rawEndX)) + halfSpacing;
            const rawBoxWidth = Math.max(4, boxRight - boxLeft);

            // Clip right boundary before price axis labels (~62px)
            const plotRightLimit = width - 4;
            const clampedBoxLeft = Math.max(0, Math.min(width, boxLeft));
            const clampedBoxRight = Math.max(clampedBoxLeft, Math.min(plotRightLimit, boxRight));
            const boxVisible = clampedBoxRight > 0 && clampedBoxLeft < plotRightLimit && boxRight > 0 && boxLeft < plotRightLimit;

            const profileHighPrice = p.profile[p.profile.length - 1].high;
            const profileLowPrice = p.profile[0].low;
            const yBoxTopRaw = series.priceToCoordinate(profileHighPrice);
            const yBoxBottomRaw = series.priceToCoordinate(profileLowPrice);
            const boxTopY = yBoxTopRaw !== null ? Math.max(0, Math.min(height, Math.min(Number(yBoxTopRaw), Number(yBoxBottomRaw ?? height)))) : 0;
            const boxBottomY = yBoxBottomRaw !== null ? Math.max(boxTopY, Math.min(height, Math.max(Number(yBoxTopRaw ?? 0), Number(yBoxBottomRaw)))) : height;
            const boxSpanY = Math.max(2, boxBottomY - boxTopY);

            // 1. Histogram Background Box + Start/End Anchor Rails
            if (p.settings.showHistogramBox && boxVisible) {
                ctx.fillStyle = hexToRgba(p.settings.histogramBoxColor, p.settings.histogramBoxOpacity);
                ctx.fillRect(clampedBoxLeft, boxTopY, clampedBoxRight - clampedBoxLeft, boxSpanY);

                ctx.save();
                ctx.strokeStyle = hexToRgba(p.settings.histogramBoxColor, Math.min(60, p.settings.histogramBoxOpacity * 4 + 18));
                ctx.lineWidth = 1;
                ctx.beginPath();
                if (!p.settings.extendLeft && boxLeft >= 0 && boxLeft <= plotRightLimit) {
                    ctx.moveTo(Math.round(boxLeft) + 0.5, boxTopY);
                    ctx.lineTo(Math.round(boxLeft) + 0.5, boxBottomY);
                }
                if (!p.settings.extendRight && boxRight >= 0 && boxRight <= plotRightLimit) {
                    ctx.moveTo(Math.round(boxRight) + 0.5, boxTopY);
                    ctx.lineTo(Math.round(boxRight) + 0.5, boxBottomY);
                }
                ctx.stroke();
                ctx.restore();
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

            // 3. Volume / Delta Histogram Rows (exact priceToCoordinate per row!)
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

                    for (let i = 0; i < p.profile.length; i++) {
                        const row = p.profile[i];
                        const yHi = series.priceToCoordinate(row.high);
                        const yLo = series.priceToCoordinate(row.low);
                        if (yHi === null || yLo === null) continue;

                        const top = Math.min(Number(yHi), Number(yLo));
                        const bottom = Math.max(Number(yHi), Number(yLo));
                        if (bottom < -2 || top > height + 2) continue;

                        const rawH = Math.max(1, bottom - top);
                        const gap = rawH >= 6 ? 1 : 0;
                        const rowH = Math.max(1, Math.round(rawH - gap));
                        const yTop = Math.round(top + gap * 0.5);

                        const metric = mode === 'DELTA' ? Math.abs(row.delta) : row.volume;
                        const totalBarW = Math.max(1, (metric / maxMetric) * maxBarW);
                        const inVa = levels !== null && row.price >= levels.val && row.price <= levels.poc
                            ? true
                            : levels !== null && row.price >= levels.val && row.price <= levels.vah;
                        const isPoc = pocPrice !== null && Math.abs(row.price - pocPrice) <= (row.high - row.low) * 0.55;

                        const startX = isRight ? boxRight - totalBarW : boxLeft;
                        if (startX + totalBarW < 0 || startX > plotRightLimit) continue;

                        if (mode === 'TOTAL') {
                            ctx.fillStyle = inVa ? upVaFill : upOutFill;
                            ctx.fillRect(startX, yTop, totalBarW, rowH);
                        } else if (mode === 'DELTA') {
                            const bull = row.delta >= 0;
                            ctx.fillStyle = bull
                                ? hexToRgba(p.theme === 'light' ? '#089981' : '#0ECB81', inVa ? 78 : 34)
                                : hexToRgba(p.theme === 'light' ? '#F23645' : '#F6465D', inVa ? 78 : 34);
                            ctx.fillRect(startX, yTop, totalBarW, rowH);
                        } else {
                            // TradingView UP_DOWN stacked split
                            const upW = totalBarW * row.upShare;
                            const dnW = Math.max(0, totalBarW - upW);
                            const upFill = inVa ? upVaFill : upOutFill;
                            const dnFill = inVa ? dnVaFill : dnOutFill;

                            if (isRight) {
                                // Up closest to right edge, Down extending leftward
                                ctx.fillStyle = dnFill;
                                if (dnW > 0.25) ctx.fillRect(boxRight - totalBarW, yTop, dnW, rowH);
                                ctx.fillStyle = upFill;
                                if (upW > 0.25) ctx.fillRect(boxRight - upW, yTop, upW, rowH);
                            } else {
                                // Up closest to left edge, Down extending rightward
                                ctx.fillStyle = upFill;
                                if (upW > 0.25) ctx.fillRect(boxLeft, yTop, upW, rowH);
                                ctx.fillStyle = dnFill;
                                if (dnW > 0.25) ctx.fillRect(boxLeft + upW, yTop, dnW, rowH);
                            }
                        }

                        // Subtle POC highlight border around highest-volume row
                        if (isPoc && p.settings.showPoc) {
                            ctx.save();
                            ctx.strokeStyle = hexToRgba(p.settings.pocColor, 85);
                            ctx.lineWidth = 1;
                            ctx.strokeRect(startX, yTop + 0.5, Math.max(2, totalBarW), Math.max(1, rowH - 1));
                            ctx.restore();
                        }

                        // Optional bar values text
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
            const drawLevelLine = (opts: {
                enabled: boolean;
                price: number | null;
                color: string;
                lineWidth: number;
                style: VolumeProfileLineStyle;
                extendLeft: boolean;
                extendRight: boolean;
                label: string;
            }) => {
                if (!opts.enabled || opts.price === null || !Number.isFinite(opts.price)) return;
                const yRaw = series.priceToCoordinate(opts.price);
                if (yRaw === null || yRaw < -4 || yRaw > height + 4) return;
                const y = Math.round(Number(yRaw)) + 0.5;

                const lineStartX = opts.extendLeft ? 0 : Math.max(0, boxLeft);
                const lineEndX = opts.extendRight ? width - 2 : Math.min(width - 2, boxRight);
                if (lineEndX <= lineStartX) return;

                ctx.save();
                ctx.strokeStyle = opts.color;
                ctx.lineWidth = opts.lineWidth;
                ctx.setLineDash(lineDashForStyle(opts.style));
                ctx.beginPath();
                ctx.moveTo(lineStartX, y);
                ctx.lineTo(lineEndX, y);
                ctx.stroke();
                ctx.restore();

                if (p.settings.showPriceLabels) {
                    const tagText = `${opts.label} ${Math.round(opts.price).toLocaleString()}`;
                    ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
                    const textW = ctx.measureText(tagText).width;
                    const pillW = textW + 10;
                    const pillH = 15;
                    const pillX = Math.max(4, Math.min(width - pillW - 4, opts.extendRight ? width - pillW - 6 : boxRight - pillW - 4));
                    const pillY = Math.max(2, Math.min(height - pillH - 2, y - pillH - 2));

                    ctx.save();
                    ctx.fillStyle = p.theme === 'light' ? 'rgba(255, 255, 255, 0.94)' : 'rgba(13, 18, 28, 0.92)';
                    ctx.strokeStyle = opts.color;
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.roundRect(pillX, pillY, pillW, pillH, 3);
                    ctx.fill();
                    ctx.stroke();

                    ctx.fillStyle = opts.color;
                    ctx.textBaseline = 'middle';
                    ctx.fillText(tagText, pillX + 5, pillY + pillH * 0.5 + 0.5);
                    ctx.restore();
                }
            };

            if (levels) {
                drawLevelLine({
                    enabled: p.settings.showVah,
                    price: levels.vah,
                    color: p.settings.vahColor,
                    lineWidth: p.settings.vahWidth,
                    style: p.settings.vahStyle,
                    extendLeft: p.settings.extendLeft,
                    extendRight: p.settings.extendRight || p.settings.extendVaRight,
                    label: 'VAH',
                });
                drawLevelLine({
                    enabled: p.settings.showVal,
                    price: levels.val,
                    color: p.settings.valColor,
                    lineWidth: p.settings.valWidth,
                    style: p.settings.valStyle,
                    extendLeft: p.settings.extendLeft,
                    extendRight: p.settings.extendRight || p.settings.extendVaRight,
                    label: 'VAL',
                });
                drawLevelLine({
                    enabled: p.settings.showPoc,
                    price: levels.poc,
                    color: p.settings.pocColor,
                    lineWidth: p.settings.pocWidth,
                    style: p.settings.pocStyle,
                    extendLeft: p.settings.extendLeft || p.settings.extendPocLeft,
                    extendRight: p.settings.extendRight || p.settings.extendPocRight,
                    label: 'POC',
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
                className={props.className ?? 'pointer-events-none absolute inset-0 z-20 h-full w-full'}
                data-testid="fixed-range-vp-bars"
                aria-hidden="true"
            />
        );
    },
);

export default FixedRangeVolumeProfileCanvas;
