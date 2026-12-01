import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
    captureChartScaleSnapshot,
    computeRestoredLogicalRange,
    type PersistedChartScale,
} from '../../../lib/chart-coordination/chart-scale-persistence';
import ChartDrawingLayer from '../ChartDrawingLayer';
import {
    applyDrawingDrag,
    createDefaultFibonacciSettings,
    createDrawing,
    createPositionDrawing,
    duplicateDrawing,
    EMPTY_HISTORY,
    projectDrawing,
    pushHistory,
    sanitizePersistedDrawings,
    timeToLogicalIndex,
    undoHistory,
    type ChartProjector,
} from '../drawing-model';

describe('Drawing geometry, reload invariance, and TradingView interactions', () => {
    it('keeps Long/Short Position width & height strictly invariant across repeated reloads and history backfills', () => {
        // Simulate 4H candles before and after 3,000-bar history prepend
        const step4h = 14_400;
        const tAnchor = 1_795_262_400;
        const bars1000 = Array.from({ length: 1_000 }, (_, i) => ({
            time: tAnchor - (900 - i) * step4h,
        }));
        const bars4000 = Array.from({ length: 4_000 }, (_, i) => ({
            time: tAnchor - (3900 - i) * step4h,
        }));

        const pos = createPositionDrawing(
            'pos-4h-1',
            'long-position',
            { time: tAnchor, price: 68_600 },
            tAnchor + 24 * step4h,
        );

        const barWidthPx = 6;
        const chartWidth = 1_200;
        const chartHeight = 600;
        const priceToY = (price: number) => chartHeight - ((price - 66_000) / 6_000) * chartHeight;

        const savedScale: PersistedChartScale = {
            barSpacing: barWidthPx,
            visibleFromSec: bars1000[860].time,
            visibleToSec: bars1000[999].time + 24 * step4h,
            barSpan: 163,
            rightOffsetBars: 24,
            isAtRealtimeEdge: true,
            autoScale: true,
            priceFrom: null,
            priceTo: null,
            savedAt: 1_796_000_000_000,
        };

        const range1 = computeRestoredLogicalRange(savedScale, bars1000);
        const range2 = computeRestoredLogicalRange(savedScale, bars4000);

        const makeProjector = (bars: typeof bars1000, range: { from: number; to: number }): ChartProjector => ({
            width: chartWidth,
            height: chartHeight,
            priceToY,
            timeToX: (time: number) => {
                const idx = timeToLogicalIndex(bars.map((b) => b.time), time, step4h);
                if (idx === null) return null;
                return ((idx - range.from) / (range.to - range.from)) * chartWidth;
            },
        });

        const viewPre = projectDrawing(pos, makeProjector(bars1000, range1));
        const viewPost = projectDrawing(pos, makeProjector(bars4000, range2));

        expect(viewPre?.position).toBeDefined();
        expect(viewPost?.position).toBeDefined();

        const preWidth = viewPre!.position!.rightX - viewPre!.position!.leftX;
        const postWidth = viewPost!.position!.rightX - viewPost!.position!.leftX;
        const preHeight = Math.abs(viewPre!.position!.stopY - viewPre!.position!.targetY);
        const postHeight = Math.abs(viewPost!.position!.stopY - viewPost!.position!.targetY);

        expect(Math.abs(preWidth - postWidth)).toBeLessThan(0.5);
        expect(Math.abs(preHeight - postHeight)).toBeLessThan(0.5);
        expect(Math.abs(viewPre!.position!.leftX - viewPost!.position!.leftX)).toBeLessThan(0.5);
        expect(captureChartScaleSnapshot(null, bars1000)).toBeNull();
    });

    it('renders compact single R:R pill when unselected and expands full details when selected', () => {
        const pos = createPositionDrawing('pos-ui', 'long-position', { time: 1_700_000_000, price: 68_000 }, 1_700_345_600);
        const projector: ChartProjector = {
            timeToX: (t) => (t - 1_699_000_000) * 0.001,
            priceToY: (p) => 600 - (p - 65_000) * 0.1,
            width: 1_200,
            height: 600,
        };
        const view = projectDrawing(pos, projector)!;

        const unselectedHtml = renderToStaticMarkup(
            React.createElement(ChartDrawingLayer, {
                views: [view],
                selectedId: null,
                onSelect: () => undefined,
                onStartDrag: () => undefined,
            }),
        );
        expect(unselectedHtml).toContain('L 1:2.00');
        expect(unselectedHtml).not.toContain('position-handle-target');

        const selectedHtml = renderToStaticMarkup(
            React.createElement(ChartDrawingLayer, {
                views: [view],
                selectedId: 'pos-ui',
                onSelect: () => undefined,
                onStartDrag: () => undefined,
            }),
        );
        expect(selectedHtml).toContain('LONG');
        expect(selectedHtml).toContain('position-handle-target');
        expect(selectedHtml).toContain('position-handle-stop');
    });

    it('supports 4-corner Rectangle resizing, editable Text annotations, Duplicate, Lock, and Undo', () => {
        const rect = createDrawing('rect-1', 'rectangle', [
            { time: 1_000, price: 70_000 },
            { time: 2_000, price: 68_000 },
        ]);
        const resized = applyDrawingDrag(rect, { kind: 'rect-corner', corner: 'se' }, {
            current: { time: 2_500, price: 67_000 },
            priceDelta: -1_000,
            shiftTime: (t) => t,
        });
        expect(resized.points).toEqual([
            { time: 1_000, price: 70_000 },
            { time: 2_500, price: 67_000 },
        ]);

        const note = createDrawing('txt-1', 'text', [{ time: 1_500, price: 69_000 }]);
        note.text = { content: 'HVN Resistance', fontSize: 14, color: '#EAECEF', background: '#181A20' };
        const persisted = sanitizePersistedDrawings([note, rect]);
        expect(persisted[0].text?.content).toBe('HVN Resistance');
        expect(persisted[1].rectangle?.borderColor).toBe('#38bdf8');

        const projector: ChartProjector = {
            timeToX: (t) => (t - 900) * 0.2,
            priceToY: (p) => 75_000 - p,
            width: 1_000,
            height: 600,
        };
        const html = renderToStaticMarkup(
            React.createElement(ChartDrawingLayer, {
                views: [projectDrawing(persisted[0], projector)!, projectDrawing(persisted[1], projector)!],
                selectedId: 'rect-1',
                onSelect: () => undefined,
                onStartDrag: () => undefined,
            }),
        );
        expect(html).toContain('HVN Resistance');
        expect(html).not.toContain('>NOTE<');
        expect(html).toContain('rectangle-handle-nw');
        expect(html).toContain('rectangle-handle-se');

        const dup = duplicateDrawing({ ...note, locked: true }, 'txt-2', 300);
        expect(dup.id).toBe('txt-2');
        expect(dup.locked).toBe(false);
        expect(dup.points[0].time).toBe(1_800);

        // Undo check
        const h1 = pushHistory(EMPTY_HISTORY, [rect]);
        const undone = undoHistory(h1, [resized]);
        expect(undone?.drawings[0].points[1].price).toBe(68_000);

        // Preserve approved Fibonacci default ratios untouched
        const fibDefaults = createDefaultFibonacciSettings();
        expect(fibDefaults.levels.filter((l) => l.enabled).map((l) => l.value)).toEqual([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]);
    });

    it('supports horizontal-ray, parallel-channel, and price-time-range persistence, projection, and rendering', () => {
        const ray = createDrawing('ray-1', 'horizontal-ray', [{ time: 1_000, price: 97_200 }]);
        const channel = createDrawing('ch-1', 'parallel-channel', [
            { time: 1_000, price: 96_800 },
            { time: 2_000, price: 97_400 },
            { time: 2_000, price: 97_900 },
        ]);
        const range = createDrawing('rng-1', 'price-time-range', [
            { time: 1_000, price: 96_000 },
            { time: 4_600, price: 97_920 },
        ]);

        const persisted = sanitizePersistedDrawings([ray, channel, range]);
        expect(persisted).toHaveLength(3);
        expect(persisted.map((d) => d.type)).toEqual(['horizontal-ray', 'parallel-channel', 'price-time-range']);

        const projector: ChartProjector = {
            timeToX: (t) => (t - 900) * 0.2,
            priceToY: (p) => 100_000 - p,
            width: 1_200,
            height: 600,
        };
        const html = renderToStaticMarkup(
            React.createElement(ChartDrawingLayer, {
                views: persisted.map((d) => projectDrawing(d, projector)!),
                selectedId: 'ch-1',
                onSelect: () => undefined,
                onStartDrag: () => undefined,
            }),
        );
        expect(html).toContain('Ray $97,200');
        expect(html).toContain('+$1920.0 (+2.00%) · 1.0h');
        expect(html).toContain('data-drawing-type="parallel-channel"');
    });
});
