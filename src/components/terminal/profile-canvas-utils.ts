import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts';
import type { VolumeProfileLineStyle } from '../../lib/indicators/volume-profile-settings';

export interface BoxCoordinates {
    startIdx: number;
    endIdx: number;
    boxLeft: number;
    boxRight: number;
    rawBoxWidth: number;
    clampedBoxLeft: number;
    clampedBoxRight: number;
    plotRightLimit: number;
    boxVisible: boolean;
}

export function hexToRgba(hex: string, opacityPct: number, fallbackRgb = '41, 98, 255'): string {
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
    return `rgba(${fallbackRgb}, ${alpha})`;
}

export function lineDashForStyle(style: VolumeProfileLineStyle): number[] {
    if (style === 'DASHED') return [6, 4];
    if (style === 'DOTTED') return [2, 3];
    return [];
}

export function formatCompactVolume(v: number): string {
    const abs = Math.abs(v);
    if (abs >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
    if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
    if (abs >= 100) return v.toFixed(0);
    return v.toFixed(1);
}

export function resolveBarBoxCoordinates(
    chart: IChartApi,
    bars: readonly { time: unknown }[],
    rangeStartIndex: number,
    rangeEndIndex: number,
    width: number,
    extendLeft: boolean,
    extendRight: boolean,
): BoxCoordinates | null {
    if (!bars.length) return null;
    const timeScale = chart.timeScale();
    const startIdx = Math.max(0, Math.min(bars.length - 1, rangeStartIndex));
    const endIdx = Math.max(startIdx, Math.min(bars.length - 1, rangeEndIndex));

    let rawStartX = timeScale.logicalToCoordinate(startIdx as never);
    let rawEndX = timeScale.logicalToCoordinate(endIdx as never);
    if (rawStartX === null && bars[startIdx]) {
        rawStartX = timeScale.timeToCoordinate(bars[startIdx].time as never);
    }
    if (rawEndX === null && bars[endIdx]) {
        rawEndX = timeScale.timeToCoordinate(bars[endIdx].time as never);
    }
    if (rawStartX === null || rawEndX === null) return null;

    const spacingPx =
        endIdx > startIdx
            ? Math.abs(Number(rawEndX) - Number(rawStartX)) / (endIdx - startIdx)
            : 6;
    const halfSpacing = Math.max(1.5, Math.min(18, spacingPx * 0.5));

    const plotRightLimit = width - 4;
    const boxLeft = extendLeft ? 0 : Math.min(Number(rawStartX), Number(rawEndX)) - halfSpacing;
    const boxRight = extendRight ? width - 64 : Math.max(Number(rawStartX), Number(rawEndX)) + halfSpacing;
    const rawBoxWidth = Math.max(4, boxRight - boxLeft);
    const clampedBoxLeft = Math.max(0, Math.min(width, boxLeft));
    const clampedBoxRight = Math.max(clampedBoxLeft, Math.min(plotRightLimit, boxRight));
    const boxVisible =
        clampedBoxRight > 0 &&
        clampedBoxLeft < plotRightLimit &&
        boxRight > 0 &&
        boxLeft < plotRightLimit;

    return {
        startIdx,
        endIdx,
        boxLeft,
        boxRight,
        rawBoxWidth,
        clampedBoxLeft,
        clampedBoxRight,
        plotRightLimit,
        boxVisible,
    };
}

export function drawRangeBoxBackground(
    ctx: CanvasRenderingContext2D,
    series: ISeriesApi<SeriesType>,
    box: BoxCoordinates,
    lowPrice: number,
    highPrice: number,
    height: number,
    boxColor: string,
    boxOpacity: number,
    extendLeft: boolean,
    extendRight: boolean,
): { boxTopY: number; boxBottomY: number } {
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
    const boxSpanY = Math.max(2, boxBottomY - boxTopY);

    if (box.boxVisible) {
        ctx.fillStyle = hexToRgba(boxColor, boxOpacity);
        ctx.fillRect(box.clampedBoxLeft, boxTopY, box.clampedBoxRight - box.clampedBoxLeft, boxSpanY);

        ctx.save();
        ctx.strokeStyle = hexToRgba(boxColor, Math.min(60, boxOpacity * 4 + 18));
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (!extendLeft && box.boxLeft >= 0 && box.boxLeft <= box.plotRightLimit) {
            ctx.moveTo(Math.round(box.boxLeft) + 0.5, boxTopY);
            ctx.lineTo(Math.round(box.boxLeft) + 0.5, boxBottomY);
        }
        if (!extendRight && box.boxRight >= 0 && box.boxRight <= box.plotRightLimit) {
            ctx.moveTo(Math.round(box.boxRight) + 0.5, boxTopY);
            ctx.lineTo(Math.round(box.boxRight) + 0.5, boxBottomY);
        }
        ctx.stroke();
        ctx.restore();
    }

    return { boxTopY, boxBottomY };
}

export function drawHorizontalLevelLine(
    ctx: CanvasRenderingContext2D,
    series: ISeriesApi<SeriesType>,
    opts: {
        enabled: boolean;
        price: number | null | undefined;
        color: string;
        lineWidth: number;
        style: VolumeProfileLineStyle;
        spanStartX: number;
        spanEndX: number;
        extendLeft: boolean;
        extendRight: boolean;
        label: string;
        showPriceLabel: boolean;
        pillAlign?: 'LEFT' | 'RIGHT';
        width: number;
        height: number;
        theme: 'dark' | 'light';
    },
): void {
    if (!opts.enabled || opts.price === null || opts.price === undefined || !Number.isFinite(opts.price)) return;
    const yRaw = series.priceToCoordinate(opts.price);
    if (yRaw === null || yRaw < -4 || yRaw > opts.height + 4) return;
    const y = Math.round(Number(yRaw)) + 0.5;

    const lineStartX = opts.extendLeft ? 0 : Math.max(0, opts.spanStartX);
    const lineEndX = opts.extendRight ? opts.width - 2 : Math.min(opts.width - 2, opts.spanEndX);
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

    if (opts.showPriceLabel) {
        const tagText = `${opts.label} ${Math.round(opts.price).toLocaleString()}`;
        ctx.font = '600 9px "IBM Plex Mono", ui-monospace, monospace';
        const textW = ctx.measureText(tagText).width;
        const pillW = textW + 10;
        const pillH = 15;
        const preferredX =
            opts.pillAlign === 'LEFT'
                ? (opts.extendLeft ? 6 : lineStartX + 4)
                : (opts.extendRight ? opts.width - pillW - 6 : lineEndX - pillW - 4);
        const pillX = Math.max(4, Math.min(opts.width - pillW - 4, preferredX));
        const pillY = Math.max(2, Math.min(opts.height - pillH - 2, y - pillH - 2));

        ctx.save();
        ctx.fillStyle = opts.theme === 'light' ? 'rgba(255, 255, 255, 0.94)' : 'rgba(13, 18, 28, 0.92)';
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
}
