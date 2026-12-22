import { describe, expect, it } from 'vitest';
import {
    computeEntryAccounting,
    reconcileJournalAgainstIndependentLedger,
    type ChartSnapshotRef,
    type EvidenceJournalEntry,
} from './evidence-ledger';

function mockChart(timestampMs: number, hash: string): ChartSnapshotRef {
    return {
        timestampMs,
        timeframe: '5m',
        priceBounds: { minPrice: 88_000, maxPrice: 94_000 },
        activeLevels: [{ label: 'PDH', price: 92_000 }],
        hash,
    };
}

function buildEntry(
    overrides: Partial<EvidenceJournalEntry> & Pick<EvidenceJournalEntry, 'entryId'>
): EvidenceJournalEntry {
    return {
        accountId: 'paper-acct-1',
        mode: 'SIM_REPLAY',
        symbol: 'BTC-PERP',
        side: 'LONG',
        timeframe: '5m',
        setupTag: 'LIQUIDITY_SWEEP',
        openedAtMs: 100,
        closedAtMs: null,
        beforeChart: mockChart(100, `before-${overrides.entryId}`),
        afterChart: null,
        setupEvidence: {
            levelLabel: 'PDH',
            levelPrice: 92_000,
            reaction: 'Rejection wick with absorption',
            supporting: ['Negative CVD divergence', 'OI flush'],
            opposing: ['HTF uptrend'],
            missing: ['Options gamma skew snapshot unavailable'],
        },
        manualDecision: 'TAKE',
        proposedOrder: {
            type: 'LIMIT',
            limitPrice: 90_000,
            stopPrice: 89_500,
            qty: 1,
            plannedRiskUsd: 500,
        },
        fills: [],
        fundingUsd: 0,
        violations: [],
        maeUsd: 0,
        mfeUsd: 0,
        realizedR: null,
        ...overrides,
    };
}

function buildRepresentativeJournal(): EvidenceJournalEntry[] {
    const winningLongWithPartialFills = buildEntry({
        entryId: 'e1',
        mode: 'SIM_LIVE_PAPER',
        side: 'LONG',
        openedAtMs: 100,
        closedAtMs: 250,
        afterChart: mockChart(250, 'after-e1'),
        manualDecision: 'TAKE',
        proposedOrder: {
            type: 'LIMIT',
            limitPrice: 90_250,
            stopPrice: 89_750,
            qty: 1.5,
            plannedRiskUsd: 500,
        },
        fills: [
            { fillId: 'f1', timestampMs: 100, role: 'ENTRY', qty: 0.4, price: 90_000, feeUsd: 18, slippageUsd: 4, status: 'FILLED' },
            { fillId: 'f2', timestampMs: 110, role: 'ENTRY', qty: 0.6, price: 90_500, feeUsd: 27, slippageUsd: 6, status: 'FILLED' },
            // Cancelled remainder and rejected leg must contribute zero to accounting.
            { fillId: 'f3', timestampMs: 115, role: 'ENTRY', qty: 0.5, price: 89_800, feeUsd: 0, slippageUsd: 0, status: 'CANCELLED' },
            { fillId: 'f4', timestampMs: 120, role: 'ENTRY', qty: 0.2, price: 89_700, feeUsd: 0, slippageUsd: 0, status: 'REJECTED' },
            { fillId: 'f5', timestampMs: 200, role: 'PARTIAL_EXIT', qty: 0.5, price: 91_300, feeUsd: 22.5, slippageUsd: 5, status: 'FILLED' },
            { fillId: 'f6', timestampMs: 250, role: 'EXIT', qty: 0.5, price: 92_300, feeUsd: 23, slippageUsd: 5, status: 'FILLED' },
        ],
        fundingUsd: 12.5,
        maeUsd: 180,
        mfeUsd: 1_650,
        realizedR: 2.804,
    });

    const losingShort = buildEntry({
        entryId: 'e2',
        side: 'SHORT',
        openedAtMs: 300,
        closedAtMs: 400,
        afterChart: mockChart(400, 'after-e2'),
        manualDecision: 'TAKE',
        proposedOrder: {
            type: 'MARKET',
            stopPrice: 92_800,
            qty: 0.5,
            plannedRiskUsd: 400,
        },
        fills: [
            { fillId: 'g1', timestampMs: 300, role: 'ENTRY', qty: 0.5, price: 92_000, feeUsd: 23, slippageUsd: 4, status: 'FILLED' },
            { fillId: 'g2', timestampMs: 400, role: 'EXIT', qty: 0.5, price: 93_000, feeUsd: 23.25, slippageUsd: 6, status: 'FILLED' },
        ],
        fundingUsd: -15.75,
        violations: ['Moved stop wider by 200 USD'],
        maeUsd: 540,
        mfeUsd: 120,
        realizedR: -1.43,
    });

    const partialOpenLong = buildEntry({
        entryId: 'e3',
        side: 'LONG',
        openedAtMs: 500,
        closedAtMs: null,
        manualDecision: 'TAKE',
        proposedOrder: {
            type: 'STOP_LIMIT',
            limitPrice: 91_000,
            stopPrice: 90_250,
            qty: 0.4,
            plannedRiskUsd: 300,
        },
        fills: [
            { fillId: 'h1', timestampMs: 500, role: 'ENTRY', qty: 0.4, price: 91_000, feeUsd: 18.2, slippageUsd: 2, status: 'FILLED' },
            { fillId: 'h2', timestampMs: 550, role: 'PARTIAL_EXIT', qty: 0.1, price: 91_500, feeUsd: 4.5, slippageUsd: 1, status: 'FILLED' },
            { fillId: 'h3', timestampMs: 560, role: 'EXIT', qty: 0.3, price: 92_000, feeUsd: 0, slippageUsd: 0, status: 'CANCELLED' },
        ],
        fundingUsd: -4.3,
        maeUsd: 90,
        mfeUsd: 210,
    });

    const cancelledTake = buildEntry({
        entryId: 'e4',
        openedAtMs: 600,
        manualDecision: 'TAKE',
        fills: [
            { fillId: 'c1', timestampMs: 600, role: 'ENTRY', qty: 0.5, price: 88_000, feeUsd: 0, slippageUsd: 0, status: 'CANCELLED' },
            { fillId: 'c2', timestampMs: 605, role: 'ENTRY', qty: 0.5, price: 88_000, feeUsd: 0, slippageUsd: 0, status: 'REJECTED' },
        ],
    });

    const skippedEntry = buildEntry({
        entryId: 'e5',
        side: 'SHORT',
        openedAtMs: 700,
        manualDecision: 'SKIP',
        setupEvidence: {
            levelLabel: 'VAL',
            levelPrice: 89_000,
            reaction: 'Weak bounce',
            supporting: ['Clean level'],
            opposing: ['Macro event in 5m'],
            missing: ['Depth confirmation'],
        },
    });

    const abortedEntry = buildEntry({
        entryId: 'e6',
        side: 'LONG',
        openedAtMs: 800,
        manualDecision: 'ABORT',
        violations: ['Feed latency > 5s'],
    });

    return [
        winningLongWithPartialFills,
        losingShort,
        partialOpenLong,
        cancelledTake,
        skippedEntry,
        abortedEntry,
    ];
}

describe('evidence-ledger (E.05)', () => {
    it('computes exact per-entry accounting across partial fills, cancelled/rejected legs, funding, and slippage', () => {
        const [e1, e2, e3, e4, e5, e6] = buildRepresentativeJournal();

        const a1 = computeEntryAccounting(e1);
        expect(a1.status).toBe('CLOSED');
        expect(a1.entryQtyFilled).toBeCloseTo(1.0, 12);
        expect(a1.exitQtyFilled).toBeCloseTo(1.0, 12);
        expect(a1.remainingQty).toBe(0);
        expect(a1.avgEntryPrice).toBeCloseTo(90_300, 10);
        expect(a1.avgExitPrice).toBeCloseTo(91_800, 10);
        expect(a1.grossPnlUsd).toBeCloseTo(1_500, 10);
        expect(a1.totalFeesUsd).toBeCloseTo(90.5, 10);
        expect(a1.totalSlippageUsd).toBeCloseTo(20, 10);
        expect(a1.fundingUsd).toBeCloseTo(12.5, 10);
        expect(a1.netPnlUsd).toBeCloseTo(1_402, 10);
        expect(a1.realizedR).toBeCloseTo(2.804, 10);
        expect(a1.cancelledFillCount).toBe(1);
        expect(a1.rejectedFillCount).toBe(1);

        const a2 = computeEntryAccounting(e2);
        expect(a2.status).toBe('CLOSED');
        expect(a2.grossPnlUsd).toBeCloseTo(-500, 10);
        expect(a2.totalFeesUsd).toBeCloseTo(46.25, 10);
        expect(a2.totalSlippageUsd).toBeCloseTo(10, 10);
        expect(a2.fundingUsd).toBeCloseTo(-15.75, 10);
        expect(a2.netPnlUsd).toBeCloseTo(-572, 10);
        expect(a2.realizedR).toBeCloseTo(-1.43, 10);

        const a3 = computeEntryAccounting(e3);
        expect(a3.status).toBe('PARTIAL');
        expect(a3.entryQtyFilled).toBeCloseTo(0.4, 12);
        expect(a3.exitQtyFilled).toBeCloseTo(0.1, 12);
        expect(a3.remainingQty).toBeCloseTo(0.3, 12);
        expect(a3.grossPnlUsd).toBeCloseTo(50, 10);
        expect(a3.totalFeesUsd).toBeCloseTo(22.7, 10);
        expect(a3.totalSlippageUsd).toBeCloseTo(3, 10);
        expect(a3.netPnlUsd).toBeCloseTo(20, 10);
        expect(a3.realizedR).toBeCloseTo(20 / 300, 10);
        expect(a3.cancelledFillCount).toBe(1);

        const a4 = computeEntryAccounting(e4);
        expect(a4.status).toBe('CANCELLED');
        expect(a4.netPnlUsd).toBe(0);
        expect(a4.realizedR).toBeNull();
        expect(a4.cancelledFillCount).toBe(1);
        expect(a4.rejectedFillCount).toBe(1);

        const a5 = computeEntryAccounting(e5);
        expect(a5.status).toBe('SKIPPED');
        expect(a5.realizedR).toBeNull();

        const a6 = computeEntryAccounting(e6);
        expect(a6.status).toBe('ABORTED');
        expect(a6.realizedR).toBeNull();
    });

    it('reconciles journal against independent fill ledger to <= 1e-6 USD against hand-calculated figures', () => {
        const journal = buildRepresentativeJournal();
        const result = reconcileJournalAgainstIndependentLedger(journal, 100_000);

        expect(result.reconciled).toBe(true);
        expect(result.maxDiscrepancyUsd).toBeLessThanOrEqual(1e-6);

        expect(result.summary.totalEntries).toBe(6);
        expect(result.summary.takenCount).toBe(4);
        expect(result.summary.skippedCount).toBe(1);
        expect(result.summary.abortedCount).toBe(1);
        expect(result.summary.cancelledCount).toBe(1);
        expect(result.summary.openCount).toBe(0);
        expect(result.summary.partialCount).toBe(1);
        expect(result.summary.closedCount).toBe(2);
        expect(result.summary.winCount).toBe(1);
        expect(result.summary.lossCount).toBe(1);

        expect(result.summary.grossPnlUsd).toBeCloseTo(1_050, 8);
        expect(result.summary.totalFeesUsd).toBeCloseTo(159.45, 8);
        expect(result.summary.totalFundingUsd).toBeCloseTo(-7.55, 8);
        expect(result.summary.totalSlippageUsd).toBeCloseTo(33, 8);
        expect(result.summary.netPnlUsd).toBeCloseTo(850, 8);
        expect(result.summary.endingEquityUsd).toBeCloseTo(100_850, 8);
        expect(result.summary.maxDrawdownUsd).toBeCloseTo(592.2, 8);

        // Verify equity curve checkpoints match hand trace.
        expect(result.equityCurve[0].eventType).toBe('START');
        expect(result.equityCurve[0].equityUsd).toBe(100_000);
        expect(result.equityCurve[result.equityCurve.length - 1].equityUsd).toBeCloseTo(100_850, 8);
        const h1Point = result.equityCurve.find((p) => p.fillId === 'h1');
        expect(h1Point?.equityUsd).toBeCloseTo(100_809.8, 8);
        expect(h1Point?.drawdownUsd).toBeCloseTo(592.2, 8);
    });

    it('rejects inconsistent journal inputs deterministically', () => {
        const overExit = buildEntry({
            entryId: 'bad-over-exit',
            fills: [
                { fillId: 'x1', timestampMs: 1, role: 'ENTRY', qty: 0.2, price: 90_000, feeUsd: 1, slippageUsd: 0, status: 'FILLED' },
                { fillId: 'x2', timestampMs: 2, role: 'EXIT', qty: 0.5, price: 91_000, feeUsd: 1, slippageUsd: 0, status: 'FILLED' },
            ],
        });
        expect(() => computeEntryAccounting(overExit)).toThrow(/exceeds open qty/);

        const skippedWithFill = buildEntry({
            entryId: 'bad-skip',
            manualDecision: 'SKIP',
            fills: [
                { fillId: 's1', timestampMs: 1, role: 'ENTRY', qty: 0.1, price: 90_000, feeUsd: 1, slippageUsd: 0, status: 'FILLED' },
            ],
        });
        expect(() => computeEntryAccounting(skippedWithFill)).toThrow(/cannot have filled executions/);

        const unfundedFunding = buildEntry({
            entryId: 'bad-funding',
            manualDecision: 'TAKE',
            fundingUsd: -5,
            fills: [],
        });
        expect(() => computeEntryAccounting(unfundedFunding)).toThrow(/cannot accrue non-zero fundingUsd/);

        const duplicateEntries = [
            buildEntry({ entryId: 'dup', manualDecision: 'SKIP' }),
            buildEntry({ entryId: 'dup', manualDecision: 'ABORT' }),
        ];
        expect(() => reconcileJournalAgainstIndependentLedger(duplicateEntries, 10_000)).toThrow(
            /Duplicate entryId/
        );
    });
});
