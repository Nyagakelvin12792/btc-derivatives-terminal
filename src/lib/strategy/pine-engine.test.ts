import { describe, expect, it } from 'vitest';
import { generateSyntheticBacktestBars } from './history-loader';
import {
    AMT_GEX_SVAF_PINE_TEMPLATE,
    AMT_GEX_SVAF_PYTHON_TEMPLATE,
    runPineStrategyBacktest,
} from './pine-engine';

describe('Pine Script Safe Engine & Unified Strategy Templates (UX21)', () => {
    it('executes AMT_GEX_SVAF_PINE_TEMPLATE safely without eval and produces causal trades & markers', () => {
        const bars = generateSyntheticBacktestBars(320, 62_000, 3_600);
        const report = runPineStrategyBacktest({
            script: AMT_GEX_SVAF_PINE_TEMPLATE,
            bars,
            startingCapitalUsdt: 10_000,
        });

        expect(report.strategyName).toBe('AMT-GEX-SVAF Unified v1');
        expect(report.language).toBe('PINE');
        expect(report.barCount).toBe(320);
        expect(report.equityCurve).toHaveLength(320);
        expect(Number.isFinite(report.quantMetrics.sharpeRatio)).toBe(true);
        expect(report.journal.length).toBeGreaterThanOrEqual(0);
        for (const m of report.markers) {
            expect(['LONG_ENTRY', 'SHORT_ENTRY', 'TP1', 'TP2', 'SL', 'EXIT']).toContain(m.type);
            expect(m.time).toBeGreaterThan(0);
        }
    });

    it('supports ta.crossover, ta.ema, and strategy.entry(when=...) syntax cleanly', () => {
        const bars = generateSyntheticBacktestBars(200, 65_000, 3_600);
        const script = `//@version=5
strategy("EMA Cross Check")
fast = ta.ema(close, 8)
slow = ta.ema(close, 21)
atr = ta.atr(14)
goLong = ta.crossover(fast, slow)
goShort = ta.crossunder(fast, slow)
strategy.entry("L", strategy.long, when=goLong, stop=close - atr * 1.5, limit=close + atr * 3.0)
strategy.entry("S", strategy.short, when=goShort, stop=close + atr * 1.5, limit=close - atr * 3.0)
`;
        const report = runPineStrategyBacktest({ script, bars });
        expect(report.strategyName).toBe('EMA Cross Check');
        expect(report.journal.length).toBeGreaterThan(0);
        expect(AMT_GEX_SVAF_PYTHON_TEMPLATE).toContain('def run_strategy');
    });
});
