'use client';

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts';
import type { DeltaProfileSummary } from '../../lib/indicators/volume-profile';
import type { DeltaProfileSettings } from '../../lib/indicators/delta-profile-settings';
import type { VolumeProfileSettings } from '../../lib/indicators/volume-profile-settings';
import {
    drawHorizontalLevelLine,
    drawRangeBoxBackground,
    formatCompactVolume,
    hexToRgba,
    resolveBarBoxCoordinates,
} from './profile-canvas-utils';

export interface DeltaProfileHandle {
    draw: () => void;
}

export interface DeltaProfileCanvasProps {
    chartRef: React.MutableRefObject<IChartApi | null>;
    priceSeriesRef: React.MutableRefObject<ISeriesApi<SeriesType> | null>;
    bars: readonly { time: unknown }[];
    deltaSummary: DeltaProfileSummary | null;
    vpRangeStartIndex: number;
    vpRangeEndIndex: number;
    vpSettings: VolumeProfileSettings;
    deltaRangeStartIndex: number;
    deltaRangeEndIndex: number;
    settings: DeltaProfileSettings;
    visible: boolean;
    theme: 'dark' | 'light';
}

/**
 * Full-chart 60-120 FPS Imperative Delta Profile HiDPI <canvas> (UX21.2).
 * Supports:
 * - ATTACHED_OPPOSITE_SIDE: sits directly back-to-back on Volume Profile's opposite spine edge
 * - ATTACHED_OPPOSITE_WALL: sits on the opposite wall of Volume Profile's box
 * - INDEPENDENT: freely anchored via its own [deltaRangeStartIndex, deltaRangeEndIndex]
 * Supports up to 2,000 horizontal rows cleanly.
 */
const DeltaProfileCanvas = forwardRef<DeltaProfileHandle, DeltaProfileCanvasProps>(
    function DeltaProfileCanvas(props, ref) {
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
            const summary = p.deltaSummary;
            if (!p.visible || !chart || !series || !p.bars.length || !summary || !summary.rows.length) {
                return;
            }

            const isIndependent = p.settings.anchorMode === 'INDEPENDENT';
            const box = resolveBarBoxCoordinates(
                chart,
                p.bars,
                isIndependent ? p.deltaRangeStartIndex : p.vpRangeStartIndex,
                isIndependent ? p.deltaRangeEndIndex : p.vpRangeEndIndex,
                width,
                isIndependent ? p.settings.extendLeft : p.vpSettings.extendLeft,
                isIndependent ? p.settings.extendRight : p.vpSettings.extendRight,
            );
            if (!box) return;

            const { boxLeft, boxRight, rawBoxWidth, plotRightLimit } = box;
            const maxBarW = Math.max(
                10,
                Math.min(260, rawBoxWidth * (Math.max(10, Math.min(100, p.settings.widthPercent)) / 100)),
            );

            // Resolve anchor spineX and horizontal growth direction (+1 rightward, -1 leftward)
            // UX22: Keep ATTACHED_OPPOSITE_SIDE strictly deterministic when panning/zooming
            // so the Delta Profile never teleports or flips sides near the viewport edge.
            let spineX: number;
            let growDir: 1 | -1;

            if (p.settings.anchorMode === 'ATTACHED_OPPOSITE_SIDE') {
                if (p.vpSettings.placement === 'LEFT') {
                    // VP grows rightward from boxLeft; always attach Delta back-to-back on the left side unless VP extends left
                    if (!p.vpSettings.extendLeft) {
                        spineX = boxLeft - 1;
                        growDir = -1;
                    } else if (!p.vpSettings.extendRight) {
                        spineX = boxRight + 1;
                        growDir = 1;
                    } else {
                        spineX = boxRight;
                        growDir = -1;
                    }
                } else {
                    // VP grows leftward from boxRight; always attach Delta back-to-back on the right side unless VP extends right
                    if (!p.vpSettings.extendRight) {
                        spineX = boxRight + 1;
                        growDir = 1;
                    } else if (!p.vpSettings.extendLeft) {
                        spineX = boxLeft - 1;
                        growDir = -1;
                    } else {
                        spineX = boxLeft;
                        growDir = 1;
                    }
                }
            } else if (p.settings.anchorMode === 'ATTACHED_OPPOSITE_WALL') {
                if (p.vpSettings.placement === 'LEFT') {
                    spineX = boxRight;
                    growDir = -1;
                } else {
                    spineX = boxLeft;
                    growDir = 1;
                }
            } else {
                // INDEPENDENT mode uses its own placement
                if (p.settings.placement === 'RIGHT') {
                    spineX = boxRight;
                    growDir = -1;
                } else {
                    spineX = boxLeft;
                    growDir = 1;
                }
            }

            // Skip if completely off-screen
            if (growDir === -1 && spineX < 0) return;
            if (growDir === 1 && spineX > plotRightLimit) return;

            const lowPrice = summary.rows[0].low;
            const highPrice = summary.rows[summary.rows.length - 1].high;
            const yBoxTopRaw = series.priceToCoordinate(highPrice);
            const yBoxBottomRaw = series.priceToCoordinate(lowPrice);
            const boxTopY =
                yBoxTopRaw !== null
                    ? Math.max(0, Math.min(height, Math.min(Number(yBoxTopRaw), Number(yBoxBottomRaw ?? height))))
                    : 0;
            const boxBottomY =
                yBoxBottomRaw !== null
                    ? Math.max(boxTopY, Math.min(height, Math.max(Number(yBoxTopRaw ?? 0), Number(yBoxBottomRaw))))
                    : height;

            // 1. Optional Range Box Fill in Independent mode
            if (isIndependent && p.settings.showRangeBox && box.boxVisible) {
                drawRangeBoxBackground(
                    ctx,
                    series,
                    box,
                    lowPrice,
                    highPrice,
                    height,
                    p.settings.rangeBoxColor,
                    p.settings.rangeBoxOpacity,
                    p.settings.extendLeft,
                    p.settings.extendRight,
                );
            }

            // 2. Zero Spine Axis (anchored directly between VP and Delta when attached, or on Delta's edge)
            if (p.settings.showZeroSpine && spineX >= 0 && spineX <= plotRightLimit) {
                ctx.save();
                ctx.strokeStyle = hexToRgba(p.settings.zeroSpineColor, 85);
                ctx.lineWidth = p.settings.zeroSpineWidth;
                ctx.beginPath();
                const sx = Math.round(spineX) + 0.5;
                ctx.moveTo(sx, boxTopY);
                ctx.lineTo(sx, boxBottomY);
                ctx.stroke();
                ctx.restore();
            }

            // 3. Delta Profile Histogram Rows
            if (p.settings.showDeltaHistogram && summary.maxAbsDelta > 0) {
                const vaPosFill = hexToRgba(p.settings.vaPosDeltaColor, p.settings.vaPosDeltaOpacity);
                const vaNegFill = hexToRgba(p.settings.vaNegDeltaColor, p.settings.vaNegDeltaOpacity);
                const outPosFill = hexToRgba(p.settings.posDeltaColor, p.settings.posDeltaOpacity);
                const outNegFill = hexToRgba(p.settings.negDeltaColor, p.settings.negDeltaOpacity);
                const imbColor = hexToRgba(p.settings.imbalanceColor, 95);
                const pocRowPrice = summary.deltaPocPrice ?? summary.pocPrice;

                const val = summary.valPrice ?? Number.NEGATIVE_INFINITY;
                const vah = summary.vahPrice ?? Number.POSITIVE_INFINITY;
                const textColor = p.theme === 'light' && p.settings.valuesColor.toUpperCase() === '#D1D4DC'
                    ? '#1E293B'
                    : p.settings.valuesColor;

                ctx.font = '500 9px "IBM Plex Mono", ui-monospace, monospace';
                ctx.textBaseline = 'middle';

                let pocRect: { x: number; y: number; w: number; h: number } | null = null;

                for (let i = 0; i < summary.rows.length; i++) {
                    const row = summary.rows[i];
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

                    const isPos = row.netDelta >= 0;
                    const inVa = row.price >= val && row.price <= vah;
                    const posFill = inVa ? vaPosFill : outPosFill;
                    const negFill = inVa ? vaNegFill : outNegFill;

                    let frac = 0;
                    if (p.settings.deltaMode === 'DELTA_PCT') {
                        frac = Math.min(1, Math.abs(row.deltaPercent) / 100);
                    } else {
                        frac = Math.abs(row.netDelta) / summary.maxAbsDelta;
                    }

                    const rawBarW = Math.max(1, frac * maxBarW);
                    const barStartX = growDir === 1 ? spineX : Math.max(0, spineX - rawBarW);
                    const barEndX = growDir === 1 ? Math.min(plotRightLimit, spineX + rawBarW) : Math.min(plotRightLimit, spineX);
                    const clampedW = barEndX - barStartX;
                    if (clampedW <= 0) continue;

                    if (p.settings.deltaMode === 'BID_ASK_SPLIT' && row.volume > 0) {
                        const buyFrac = Math.max(0, Math.min(1, 0.5 + row.deltaPercent / 200));
                        const buyW = clampedW * buyFrac;
                        const sellW = Math.max(0, clampedW - buyW);
                        if (growDir === 1) {
                            ctx.fillStyle = posFill;
                            if (buyW > 0.25) ctx.fillRect(barStartX, yTop, buyW, rowH);
                            ctx.fillStyle = negFill;
                            if (sellW > 0.25) ctx.fillRect(barStartX + buyW, yTop, sellW, rowH);
                        } else {
                            ctx.fillStyle = negFill;
                            if (sellW > 0.25) ctx.fillRect(barStartX, yTop, sellW, rowH);
                            ctx.fillStyle = posFill;
                            if (buyW > 0.25) ctx.fillRect(barEndX - buyW, yTop, buyW, rowH);
                        }
                    } else {
                        ctx.fillStyle = isPos ? posFill : negFill;
                        ctx.fillRect(barStartX, yTop, clampedW, rowH);
                    }

                    // Imbalance tip marker on tip of bar
                    if (p.settings.showImbalances && row.isSignificantImbalance && clampedW >= 4) {
                        ctx.fillStyle = imbColor;
                        const tipX = growDir === 1 ? Math.max(barStartX, barEndX - 2) : barStartX;
                        ctx.fillRect(tipX, yTop, 2, rowH);
                    }

                    if (
                        pocRowPrice !== null &&
                        Math.abs(row.price - pocRowPrice) <= (row.high - row.low) * 0.55 &&
                        !pocRect
                    ) {
                        pocRect = { x: barStartX, y: yTop + 0.5, w: Math.max(2, clampedW), h: Math.max(1, rowH - 1) };
                    }

                    if (p.settings.valuesMode !== 'NONE' && rawH >= 10 && clampedW >= 26) {
                        let label = '';
                        if (p.settings.valuesMode === 'NET_DELTA') {
                            label = `${row.netDelta >= 0 ? '+' : ''}${formatCompactVolume(row.netDelta)}`;
                        } else if (p.settings.valuesMode === 'DELTA_PCT') {
                            label = `${row.deltaPercent >= 0 ? '+' : ''}${row.deltaPercent.toFixed(0)}%`;
                        } else {
                            const buyVol = (row.volume + row.netDelta) * 0.5;
                            const sellVol = Math.max(0, row.volume - buyVol);
                            label = `${formatCompactVolume(buyVol)}/${formatCompactVolume(sellVol)}`;
                        }
                        ctx.fillStyle = textColor;
                        const tx = growDir === 1 ? Math.max(4, barStartX + 4) : Math.max(4, barEndX - ctx.measureText(label).width - 4);
                        ctx.fillText(label, tx, yTop + rowH * 0.5);
                    }
                }

                if (pocRect && p.settings.showDeltaPoc) {
                    ctx.save();
                    ctx.strokeStyle = hexToRgba(p.settings.deltaPocColor, 90);
                    ctx.lineWidth = 1;
                    ctx.strokeRect(pocRect.x, pocRect.y, pocRect.w, pocRect.h);
                    ctx.restore();
                }
            }

            // 4. Delta POC / VAH / VAL Levels
            const spanLeft = isIndependent
                ? boxLeft
                : growDir === -1
                  ? Math.max(0, spineX - maxBarW)
                  : spineX;
            const spanRight = isIndependent
                ? boxRight
                : growDir === 1
                  ? Math.min(plotRightLimit, spineX + maxBarW)
                  : spineX;
            const pillAlign = growDir === -1 ? 'LEFT' : 'RIGHT';

            drawHorizontalLevelLine(ctx, series, {
                enabled: p.settings.showDeltaVa,
                price: summary.vahPrice,
                color: p.settings.deltaVaColor,
                lineWidth: p.settings.deltaVaWidth,
                style: p.settings.deltaVaStyle,
                spanStartX: spanLeft,
                spanEndX: spanRight,
                extendLeft: isIndependent && p.settings.extendLeft,
                extendRight: isIndependent && p.settings.extendRight,
                label: 'Delta VAH',
                showPriceLabel: p.settings.showPriceLabels,
                pillAlign,
                width,
                height,
                theme: p.theme,
            });
            drawHorizontalLevelLine(ctx, series, {
                enabled: p.settings.showDeltaVa,
                price: summary.valPrice,
                color: p.settings.deltaVaColor,
                lineWidth: p.settings.deltaVaWidth,
                style: p.settings.deltaVaStyle,
                spanStartX: spanLeft,
                spanEndX: spanRight,
                extendLeft: isIndependent && p.settings.extendLeft,
                extendRight: isIndependent && p.settings.extendRight,
                label: 'Delta VAL',
                showPriceLabel: p.settings.showPriceLabels,
                pillAlign,
                width,
                height,
                theme: p.theme,
            });
            drawHorizontalLevelLine(ctx, series, {
                enabled: p.settings.showDeltaPoc,
                price: summary.deltaPocPrice ?? summary.pocPrice,
                color: p.settings.deltaPocColor,
                lineWidth: p.settings.deltaPocWidth,
                style: p.settings.deltaPocStyle,
                spanStartX: spanLeft,
                spanEndX: spanRight,
                extendLeft: (isIndependent && p.settings.extendLeft) || p.settings.extendDeltaPocLeft,
                extendRight: (isIndependent && p.settings.extendRight) || p.settings.extendDeltaPocRight,
                label: 'Delta POC',
                showPriceLabel: p.settings.showPriceLabels,
                pillAlign,
                width,
                height,
                theme: p.theme,
            });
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
        }, [draw, props.visible]);

        useEffect(() => {
            const frame = requestAnimationFrame(draw);
            return () => cancelAnimationFrame(frame);
        }, [
            draw,
            props.bars,
            props.deltaSummary,
            props.vpRangeStartIndex,
            props.vpRangeEndIndex,
            props.vpSettings,
            props.deltaRangeStartIndex,
            props.deltaRangeEndIndex,
            props.settings,
            props.visible,
            props.theme,
        ]);

        if (!props.visible) return null;

        return (
            <canvas
                ref={canvasRef}
                className="pointer-events-none absolute inset-0 z-[19] h-full w-full"
                data-testid="delta-profile-canvas"
                aria-label="Delta Profile overlay"
            />
        );
    },
);

export default DeltaProfileCanvas;
