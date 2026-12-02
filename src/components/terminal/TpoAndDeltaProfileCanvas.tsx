'use client';

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts';
import type { TpoCompositeSummary, TpoSessionProfile, TpoSettings } from '../../lib/indicators/tpo-profile';
import {
    drawHorizontalLevelLine,
    drawRangeBoxBackground,
    hexToRgba,
    resolveBarBoxCoordinates,
} from './profile-canvas-utils';

export interface TpoAndDeltaHandle {
    draw: () => void;
}

export interface TpoAndDeltaProfileCanvasProps {
    chartRef?: React.MutableRefObject<IChartApi | null>;
    priceSeries?: ISeriesApi<SeriesType> | null;
    priceSeriesRef?: React.MutableRefObject<ISeriesApi<SeriesType> | null>;
    bars: readonly { time: unknown; low?: number; high?: number }[];
    viewportVersion?: number;
    tpoSettings: TpoSettings;
    tpoProfile?: TpoSessionProfile | null;
    tpoComposite?: TpoCompositeSummary | null;
    tpoRangeStartIndex?: number;
    tpoRangeEndIndex?: number;
    showTpo: boolean;
    theme: 'dark' | 'light';
}

function drawTpoSessionRows(
    ctx: CanvasRenderingContext2D,
    series: ISeriesApi<SeriesType>,
    session: TpoSessionProfile,
    anchorX: number,
    growDir: 1 | -1,
    maxWidthPx: number,
    height: number,
    width: number,
    settings: TpoSettings,
) {
    const pocFill = hexToRgba(settings.pocColor, 92);
    const vaFill = hexToRgba(settings.vaColor, settings.vaOpacity);
    const outFill = hexToRgba(settings.outsideVaColor, settings.outsideVaOpacity);
    const singlePrintFill = hexToRgba(settings.singlePrintColor, settings.singlePrintOpacity);

    // 1. Initial Balance vertical bracket
    if (settings.showInitialBalance) {
        const yIbHigh = series.priceToCoordinate(session.initialBalanceHigh);
        const yIbLow = series.priceToCoordinate(session.initialBalanceLow);
        if (yIbHigh !== null && yIbLow !== null) {
            ctx.strokeStyle = hexToRgba(settings.ibColor, 88);
            ctx.lineWidth = settings.ibWidth;
            ctx.beginPath();
            const bx = Math.round(anchorX - growDir * 5) + 0.5;
            ctx.moveTo(bx, Number(yIbHigh));
            ctx.lineTo(bx, Number(yIbLow));
            ctx.stroke();
        }
    }

    const colWidth = settings.renderStyle === 'LETTERS' ? 7.5 : 6.2;
    const maxColsCap = Math.max(4, Math.floor(maxWidthPx / colWidth));
    let maxRowTpos = 1;
    for (let i = 0; i < session.rows.length; i++) {
        if (session.rows[i].tpoCount > maxRowTpos) maxRowTpos = session.rows[i].tpoCount;
    }

    ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textBaseline = 'middle';

    for (let rIdx = 0; rIdx < session.rows.length; rIdx++) {
        const row = session.rows[rIdx];
        const yHi = series.priceToCoordinate(row.high);
        const yLo = series.priceToCoordinate(row.low);
        const yMid = series.priceToCoordinate(row.price);
        if (yMid === null) continue;
        const yCenter = Number(yMid);
        if (yCenter < -4 || yCenter > height + 4) continue;

        const rawH = yHi !== null && yLo !== null ? Math.max(1, Math.abs(Number(yLo) - Number(yHi))) : 10;
        const rowTop = yHi !== null && yLo !== null ? Math.min(Number(yHi), Number(yLo)) : yCenter - 5;
        const blockH = rawH >= 6 ? Math.max(1, Math.round(rawH - 1)) : Math.max(1, rawH);

        if (row.isSinglePrint && settings.showSinglePrints) {
            ctx.fillStyle = singlePrintFill;
            const spX = growDir === 1 ? anchorX : Math.max(0, anchorX - maxWidthPx);
            ctx.fillRect(spX, rowTop, Math.min(maxWidthPx, width - spX), Math.max(2, blockH));
        }

        if (row.tpoCount === 0) continue;

        ctx.fillStyle = row.isPoc ? pocFill : row.inValueArea ? vaFill : outFill;

        // Dense mode (> ~200 rows where row height < 8.5px) OR explicit BLOCKS mode:
        // render fast solid TPO block strip for 60 FPS even at 1,000-2,000 rows!
        if (settings.renderStyle === 'BLOCKS' || rawH < 8.5) {
            const cols = Math.min(row.tpoCount, maxColsCap);
            const barW = rawH < 5
                ? Math.max(2, (row.tpoCount / maxRowTpos) * maxWidthPx)
                : Math.max(3, cols * colWidth - 1);
            const x = growDir === 1 ? anchorX : anchorX - barW;
            ctx.fillRect(x, rowTop, barW, blockH);
        } else {
            const maxLetters = Math.min(row.letters.length, maxColsCap);
            for (let idx = 0; idx < maxLetters; idx++) {
                const x = growDir === 1 ? anchorX + idx * colWidth : anchorX - (idx + 1) * colWidth;
                ctx.fillText(row.letters[idx], x, yCenter);
            }
        }
    }

    if (settings.showPoorExtremes) {
        ctx.font = '700 8px "IBM Plex Mono", ui-monospace, monospace';
        if (session.poorHigh !== null) {
            const y = series.priceToCoordinate(session.poorHigh);
            if (y !== null) {
                ctx.fillStyle = settings.poorHighColor;
                const lx = growDir === 1 ? anchorX + 4 : Math.max(4, anchorX - 58);
                ctx.fillText('POOR HIGH', lx, Math.max(12, Number(y) - 9));
            }
        }
        if (session.poorLow !== null) {
            const y = series.priceToCoordinate(session.poorLow);
            if (y !== null) {
                ctx.fillStyle = settings.poorLowColor;
                const lx = growDir === 1 ? anchorX + 4 : Math.max(4, anchorX - 54);
                ctx.fillText('POOR LOW', lx, Math.min(height - 10, Number(y) + 10));
            }
        }
    }
}

/**
 * Single HiDPI <canvas> overlay rendering Independent Anchorable TPO Market Profile (UX21.2).
 * Supports both Independent FIXED_RANGE (draggable & 4-tab editable like VP/DP) and AUTO_SESSIONS
 * anchored to actual session candle coordinates on the chart timeline, up to 2,000 rows at 60 FPS.
 */
const TpoAndDeltaProfileCanvas = forwardRef<TpoAndDeltaHandle, TpoAndDeltaProfileCanvasProps>(
    function TpoAndDeltaProfileCanvas(props, ref) {
        const canvasRef = useRef<HTMLCanvasElement | null>(null);
        const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
        const latestRef = useRef(props);
        latestRef.current = props;

        const draw = useCallback(() => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const st = latestRef.current;
            const activeSeries = st.priceSeriesRef?.current ?? st.priceSeries ?? null;
            const chart = st.chartRef?.current ?? null;
            if (!st.showTpo || !activeSeries) return;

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

            const settings = st.tpoSettings;

            // Mode 1: Independent Fixed-Range TPO (draggable start/end anchors + 4-tab settings parity)
            if (settings.anchorMode === 'FIXED_RANGE' && st.tpoProfile && chart && st.bars.length) {
                const startIdx = st.tpoRangeStartIndex ?? 0;
                const endIdx = st.tpoRangeEndIndex ?? Math.max(0, st.bars.length - 1);
                const box = resolveBarBoxCoordinates(
                    chart,
                    st.bars,
                    startIdx,
                    endIdx,
                    width,
                    settings.extendLeft,
                    settings.extendRight,
                );
                if (!box || !box.boxVisible) return;

                const lowPrice = st.tpoProfile.rows[0]?.low ?? st.tpoProfile.tpoVal;
                const highPrice = st.tpoProfile.rows[st.tpoProfile.rows.length - 1]?.high ?? st.tpoProfile.tpoVah;

                if (settings.showHistogramBox) {
                    drawRangeBoxBackground(
                        ctx,
                        activeSeries,
                        box,
                        lowPrice,
                        highPrice,
                        height,
                        settings.histogramBoxColor,
                        settings.histogramBoxOpacity,
                        settings.extendLeft,
                        settings.extendRight,
                    );
                }

                const maxW = Math.max(
                    36,
                    box.rawBoxWidth * (Math.max(10, Math.min(100, settings.widthPercent)) / 100),
                );
                const isRight = settings.placement === 'RIGHT';
                const anchorX = isRight ? box.boxRight : box.boxLeft;
                const growDir = isRight ? -1 : 1;

                drawTpoSessionRows(ctx, activeSeries, st.tpoProfile, anchorX, growDir, maxW, height, width, settings);

                const common = {
                    spanStartX: box.boxLeft,
                    spanEndX: box.boxRight,
                    showPriceLabel: settings.showPriceLabels,
                    pillAlign: isRight ? ('LEFT' as const) : ('RIGHT' as const),
                    width,
                    height,
                    theme: st.theme,
                };
                drawHorizontalLevelLine(ctx, activeSeries, {
                    ...common,
                    enabled: settings.showVah,
                    price: st.tpoProfile.tpoVah,
                    color: settings.vahColor,
                    lineWidth: settings.vahWidth,
                    style: settings.vahStyle,
                    extendLeft: settings.extendLeft,
                    extendRight: settings.extendRight || settings.extendVaRight,
                    label: 'TPO VAH',
                });
                drawHorizontalLevelLine(ctx, activeSeries, {
                    ...common,
                    enabled: settings.showVal,
                    price: st.tpoProfile.tpoVal,
                    color: settings.valColor,
                    lineWidth: settings.valWidth,
                    style: settings.valStyle,
                    extendLeft: settings.extendLeft,
                    extendRight: settings.extendRight || settings.extendVaRight,
                    label: 'TPO VAL',
                });
                drawHorizontalLevelLine(ctx, activeSeries, {
                    ...common,
                    enabled: settings.showPoc,
                    price: st.tpoProfile.tpoPoc,
                    color: settings.pocColor,
                    lineWidth: settings.pocWidth,
                    style: settings.pocStyle,
                    extendLeft: settings.extendLeft || settings.extendPocLeft,
                    extendRight: settings.extendRight || settings.extendPocRight,
                    label: 'TPO POC',
                });
                return;
            }

            // Mode 2: Auto Daily Sessions anchored directly to each session's start candle time
            const comp = st.tpoComposite;
            if (!comp || !comp.activeSession) return;
            const ts = chart?.timeScale();
            const mapTimeToX = (sec: number): number | null => {
                if (!ts || !st.bars.length) return 16;
                const direct = ts.timeToCoordinate(sec as never);
                if (direct !== null) return Number(direct);
                // Find first bar at or after session start
                let lo = 0;
                let hi = st.bars.length - 1;
                while (lo < hi) {
                    const mid = (lo + hi) >> 1;
                    if (Number(st.bars[mid].time) < sec) lo = mid + 1;
                    else hi = mid;
                }
                const c = ts.logicalToCoordinate(lo as never);
                return c === null ? null : Number(c);
            };

            const sessionsToRender = settings.mode === 'MERGED' && comp.mergedProfile
                ? [comp.mergedProfile]
                : comp.sessions.slice(-3);

            for (const sess of sessionsToRender) {
                const startX = mapTimeToX(sess.startTimeSec);
                if (startX === null || startX > width - 48) continue;
                const clampedX = Math.max(12, startX);
                drawTpoSessionRows(ctx, activeSeries, sess, clampedX, 1, 130, height, width, settings);
            }

            const activeX = Math.max(16, mapTimeToX(comp.activeSession.startTimeSec) ?? 16);
            drawHorizontalLevelLine(ctx, activeSeries, {
                enabled: settings.showPoc,
                price: comp.activeSession.tpoPoc,
                color: settings.pocColor,
                lineWidth: settings.pocWidth,
                style: settings.pocStyle,
                spanStartX: activeX,
                spanEndX: Math.min(width - 64, activeX + 160),
                extendLeft: false,
                extendRight: settings.extendPocRight,
                label: 'TPO POC',
                showPriceLabel: settings.showPriceLabels,
                width,
                height,
                theme: st.theme,
            });

            if (settings.showNakedPocs) {
                ctx.save();
                ctx.setLineDash([4, 4]);
                ctx.strokeStyle = hexToRgba(settings.nakedPocColor, 65);
                ctx.lineWidth = 1;
                for (const npoc of comp.nakedPocs.slice(-3)) {
                    const y = activeSeries.priceToCoordinate(npoc.price);
                    if (y === null || Number(y) < 10 || Number(y) > height - 10) continue;
                    const sx = Math.max(12, mapTimeToX(npoc.startTimeSec) ?? 16);
                    if (sx >= width - 70) continue;
                    ctx.beginPath();
                    ctx.moveTo(sx, Number(y));
                    ctx.lineTo(width - 70, Number(y));
                    ctx.stroke();
                    ctx.fillStyle = settings.nakedPocColor;
                    ctx.font = '700 8px "IBM Plex Mono", ui-monospace, monospace';
                    ctx.fillText('TPO nPOC', Math.min(width - 115, sx + 100), Number(y) - 4);
                }
                ctx.restore();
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
        }, [draw, props.showTpo]);

        useEffect(() => {
            const frame = requestAnimationFrame(draw);
            return () => cancelAnimationFrame(frame);
        }, [
            draw,
            props.bars,
            props.viewportVersion,
            props.tpoProfile,
            props.tpoComposite,
            props.tpoRangeStartIndex,
            props.tpoRangeEndIndex,
            props.tpoSettings,
            props.showTpo,
            props.theme,
        ]);

        if (!props.showTpo) return null;

        return (
            <canvas
                ref={canvasRef}
                className="pointer-events-none absolute inset-0 z-[14] h-full w-full"
                data-testid="tpo-profile-canvas"
                aria-label="TPO Market Profile overlay"
            />
        );
    },
);

export default TpoAndDeltaProfileCanvas;
