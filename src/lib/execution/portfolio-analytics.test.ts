import { describe, expect, it } from 'vitest';
import { PaperAccountLedger } from './paper-ledger';
import { buildPortfolioAnalyticsReport, computeInstitutionalQuantMetrics } from './portfolio-analytics';

describe('UX20.4-PORTFOLIO-03 + UX21 Institutional Portfolio & Quant Metrics Engine', () => {
    it('computes equity curve, drawdown, and attribution slices by strategy, source, session, and regime', () => {
        const startTs = Date.UTC(2026, 10, 2, 14, 0, 0);
        const ledger = new PaperAccountLedger({
            startingCapitalUsdt: 10_000,
            initialTimestampMs: startTs,
        });

        ledger.openPositionWithSizing({
            timestampMs: startTs,
            side: 'LONG',
            entryPrice: 70_000,
            stopPrice: 69_500,
            targetPrice: 71_200,
            strategyId: 'NY_VALUE_RETEST_V1',
            executionSource: 'STRATEGY_LAB',
            sessionTag: 'NEW_YORK',
            regimeTag: 'POSITIVE_GAMMA',
        });
        ledger.processBar({
            timestampMs: startTs + 600_000,
            open: 70_000,
            high: 71_300,
            low: 69_950,
            close: 71_250,
        });

        ledger.openPositionWithSizing({
            timestampMs: startTs + 1200_000,
            side: 'SHORT',
            entryPrice: 71_000,
            stopPrice: 71_500,
            targetPrice: 69_800,
            strategyId: 'MANUAL_DISCRETIONARY',
            executionSource: 'MANUAL',
            sessionTag: 'LONDON',
            regimeTag: 'NEGATIVE_GAMMA',
        });
        ledger.processBar({
            timestampMs: startTs + 1800_000,
            open: 71_000,
            high: 71_600,
            low: 70_900,
            close: 71_550,
        });

        const report = buildPortfolioAnalyticsReport(ledger.getSnapshot());
        expect(report.performanceSummary.totalTrades).toBe(2);
        expect(report.performanceSummary.winCount).toBe(1);
        expect(report.performanceSummary.lossCount).toBe(1);
        expect(report.performanceSummary.expectancyR).toBeGreaterThan(0);
        expect(report.equityCurve).toHaveLength(2);
        expect(report.attribution.byStrategy).toHaveLength(2);
    });

    it('preserves small breakeven trade PnL, returns Infinity PF without losses, and computes DSR/PBO/Monte Carlo (M-5)', () => {
        const startTs = Date.UTC(2026, 10, 2, 14, 0, 0);
        const journal = Array.from({ length: 24 }, (_, idx) => ({
            tradeId: `t-${idx}`,
            accountScope: 'BACKTEST_ACCOUNT' as const,
            strategyId: 'AMT_GEX_SVAF_V1',
            executionSource: 'STRATEGY_LAB' as const,
            sessionTag: 'NEW_YORK' as const,
            regimeTag: 'POSITIVE_GAMMA',
            side: (idx % 2 === 0 ? 'LONG' : 'SHORT') as 'LONG' | 'SHORT',
            openedAtMs: startTs + idx * 3_600_000,
            closedAtMs: startTs + idx * 3_600_000 + 1_800_000,
            entryPrice: 95_000,
            exitPrice: 95_400,
            stopPrice: 94_700,
            targetPrice: 95_800,
            quantityBtc: 0.05,
            grossPnlUsdt: idx === 0 ? 0.35 : 35,
            feesPaidUsdt: 0,
            netPnlUsdt: idx === 0 ? 0.35 : 35, // includes sub-$0.50 small gain that used to be dropped!
            initialRiskUsdt: 25,
            rMultipleNet: idx === 0 ? 0.014 : 1.4,
            maeUsdt: -5,
            mfeUsdt: 40,
            holdingDurationMs: 1_800_000,
            exitReason: 'TAKE_PROFIT' as const,
            notes: 'test',
        }));

        const report = buildPortfolioAnalyticsReport({
            accountId: 'test',
            accountScope: 'BACKTEST_ACCOUNT',
            startingCapitalUsdt: 10_000,
            cashBalanceUsdt: 10_805.35,
            realizedPnlUsdt: 805.35,
            unrealizedPnlUsdt: 0,
            equityUsdt: 10_805.35,
            peakEquityUsdt: 10_805.35,
            drawdownUsdt: 0,
            drawdownPct: 0,
            reservedCapitalUsdt: 0,
            availableCashUsdt: 10_805.35,
            weeklyStartEquityUsdt: 10_000,
            currentWeekKey: '2026-W45',
            weeklyLossPct: 0,
            weeklyLossLocked: false,
            openPosition: null,
            journal,
        });

        expect(report.performanceSummary.netPnlUsdt).toBeCloseTo(805.35, 2);
        expect(report.performanceSummary.profitFactor).toBe(Number.POSITIVE_INFINITY);

        const quant = computeInstitutionalQuantMetrics({
            journal,
            startingCapitalUsdt: 10_000,
            totalWindowMs: 30 * 86_400_000,
            buyAndHoldReturnPct: 2.5,
            trialsTested: 5,
            monteCarloRuns: 200,
        });
        expect(quant.tradeCount).toBe(24);
        expect(quant.alphaPct).toBeGreaterThan(5);
        expect(quant.monteCarlo.runs).toBe(200);
        expect(quant.deflatedSharpeRatio).toBeGreaterThan(0.5);
        expect(quant.pboProbability).toBeLessThan(0.1);
    });
});
