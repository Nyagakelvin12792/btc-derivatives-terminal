import { describe, expect, it } from 'vitest';
import {
    formatTerminalDeltaBtc,
    formatTerminalPct,
    formatTerminalPrice,
    formatTerminalUsdCompact,
    getChartThemeColors,
    getDataIntegrityBadgeClasses,
    getThemeIntegrityBadgeClasses,
    getThemeIntegrityDotClasses,
} from './terminal-theme';
import { METRIC_EDUCATION_CATALOG, type MetricGlossaryId } from './MetricTooltip';

describe('D1.02 Design System & Contextual Education Tokens', () => {
    it('uses theme-aware CSS variables in D1 semantic integrity helpers while preserving UX16 contract', () => {
        const statuses = ['READY', 'LOADING', 'PARTIAL', 'STALE', 'UNAVAILABLE', 'ERROR', 'REPLAY', 'SHADOW'] as const;
        for (const s of statuses) {
            const badge = getThemeIntegrityBadgeClasses(s);
            const dot = getThemeIntegrityDotClasses(s);
            expect(badge).toContain('var(--');
            expect(badge).not.toContain('#0C1118');
            expect(dot).toContain('var(--');
        }
        expect(getDataIntegrityBadgeClasses('UNAVAILABLE')).toContain('text-[#5C697A]');
    });

    it('provides distinct high-contrast Light & Dark chart palettes', () => {
        const dark = getChartThemeColors('dark');
        const light = getChartThemeColors('light');
        expect(dark.canvas).toBe('#0B0E11');
        expect(light.canvas).toBe('#FFFFFF');
        expect(light.textPrimary).toBe('#0F172A');
        expect(light.bull).toBe('#006344');
        expect(light.bear).toBe('#B0163D');
    });

    it('formats numerical readouts consistently without shifting units', () => {
        expect(formatTerminalPrice(96912.84, 1)).toBe('96,912.8');
        expect(formatTerminalPrice(null)).toBe('—');
        expect(formatTerminalUsdCompact(183000, true)).toBe('+$183.00K');
        expect(formatTerminalUsdCompact(-12400000, true)).toBe('−$12.40M');
        expect(formatTerminalPct(1.425, true, 2)).toBe('+1.43%');
        expect(formatTerminalDeltaBtc(-0.456)).toBe('−0.46 BTC');
    });

    it('documents all 18 required financial metrics with source, units, limits, and missing-data rules', () => {
        const expectedIds: MetricGlossaryId[] = [
            'GEX', 'GAMMA_REGIME', 'IV_WALLS', 'IMPLIED_VOL', 'REALIZED_VOL', 'SKEW',
            'OPEN_INTEREST', 'NET_DRIFT', 'CVD', 'DELTA', 'ABSORPTION', 'EXHAUSTION',
            'ACCEPTANCE', 'REJECTION', 'LIQUIDITY_HEATMAP', 'TRADE_BUBBLES', 'TAPE_SPEED', 'FOOTPRINT_IMBALANCE',
        ];
        for (const id of expectedIds) {
            const entry = METRIC_EDUCATION_CATALOG[id];
            expect(entry.title.length).toBeGreaterThan(2);
            expect(entry.units.length).toBeGreaterThan(2);
            expect(entry.source.length).toBeGreaterThan(5);
            expect(entry.interpretation.length).toBeGreaterThan(10);
            expect(entry.limitation.length).toBeGreaterThan(10);
            expect(entry.missingBehavior.length).toBeGreaterThan(10);
        }
    });
});
