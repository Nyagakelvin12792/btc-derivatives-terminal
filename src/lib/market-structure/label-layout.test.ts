import { describe, expect, it } from 'vitest';
import { resolveRightEdgeLabels, type RightEdgeLevelInput } from './label-layout';

describe('resolveRightEdgeLabels collision resolver (D1.06)', () => {
    it('separates densely packed banners vertically while keeping anchorY at exact source price coordinate', () => {
        const inputs: RightEdgeLevelInput[] = [
            { id: 'call-wall', tag: 'CALL GEX · ALL', price: 96_000, y: 120, tier: 'PRIMARY', priority: 95, color: 'emerald' },
            { id: 'max-pain', tag: 'MAX PAIN', price: 95_850, y: 124, tier: 'SECONDARY', priority: 60, color: 'zinc' },
            { id: 'put-wall', tag: 'PUT GEX · ALL', price: 95_700, y: 128, tier: 'PRIMARY', priority: 94, color: 'rose' },
            { id: 'sec-1', tag: '7D', price: 95_500, y: 132, tier: 'SECONDARY', priority: 55, color: 'zinc' },
        ];

        const resolved = resolveRightEdgeLabels(inputs, {
            plotHeight: 460,
            minGapPx: 22,
            mergeDistancePx: 2,
            mergeThresholdBps: 1,
            densityMode: 'DETAILED',
        });

        expect(resolved).toHaveLength(4);
        for (let i = 1; i < resolved.length; i += 1) {
            expect(resolved[i].displayY - resolved[i - 1].displayY).toBeGreaterThanOrEqual(21.9);
        }
        // True anchorY preserved within viewport clamp without moving source lines
        expect(resolved[0].anchorY).toBe(120);
        expect(resolved.some((item) => item.isOffset)).toBe(true);
    });

    it('merges nearby confluence tags and filters out-of-viewport coordinates cleanly', () => {
        const inputs: RightEdgeLevelInput[] = [
            { id: 'call-wall', tag: 'CALL GEX', price: 95_000, y: 200, tier: 'PRIMARY', priority: 95, color: 'emerald' },
            { id: 'max-pain', tag: 'MAX PAIN', price: 95_020, y: 203, tier: 'SECONDARY', priority: 60, color: 'zinc' },
            { id: 'offscreen', tag: 'PUT GEX', price: 60_000, y: 980, tier: 'PRIMARY', priority: 94, color: 'rose' },
        ];

        const resolved = resolveRightEdgeLabels(inputs, {
            plotHeight: 460,
            minGapPx: 22,
            mergeDistancePx: 8,
            mergeThresholdBps: 5,
            densityMode: 'DETAILED',
        });

        expect(resolved).toHaveLength(1);
        expect(resolved[0].combinedTag).toContain('CALL GEX');
        expect(resolved[0].combinedTag).toContain('MAX PAIN');
        expect(resolved[0].anchorY).toBe(200);
    });
});
