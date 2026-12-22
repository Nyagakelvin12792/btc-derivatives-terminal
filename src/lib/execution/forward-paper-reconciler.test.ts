import { describe, expect, it } from 'vitest';
import {
    assertForwardPaperInvariants,
    FORWARD_PAPER_RECONCILER_VERSION,
    ForwardPaperInvariantError,
    ForwardPaperObservationLog,
    reconcileForwardPaperLog,
    type ForwardPaperEvent,
} from './forward-paper-reconciler';

const T0 = 1_760_000_000_000;

function buildSampleLog(): ForwardPaperEvent[] {
    // Trade 1 (LONG, partial exits):
    // Entry BUY 0.04 BTC @ 70,000 -> cashflow -2,800, fee = 0.56, slippage = 0.00
    // Exit1 SELL 0.02 BTC @ 70,800 -> cashflow +1,416, fee = 0.2832, slippage = 0.00
    // Exit2 SELL 0.02 BTC @ 71,500 -> cashflow +1,430, fee = 0.2860, slippage = 0.00
    // Funding event: +0.42 (paid)
    // Gross PnL = -2800 + 1416 + 1430 = +46.00
    // Fees = 0.56 + 0.2832 + 0.2860 = 1.1292
    // Slippage = 0.00
    // Funding = 0.42
    // Net PnL = 46.00 - 1.1292 - 0.00 - 0.42 = 44.4508
    // Initial risk = 25.00 -> realizedR = 44.4508 / 25 = 1.778032

    // Trade 2 (SHORT, stopped out):
    // Entry SELL 0.05 BTC @ 68,000 -> cashflow +3,400, fee = 1.70 (taker), slippage = 0.68
    // Exit BUY 0.05 BTC @ 68,500 -> cashflow -3,425, fee = 1.7125 (taker), slippage = 0.685
    // Funding on fill: -0.25 (received credit)
    // Gross PnL = 3400 - 3425 = -25.00
    // Fees = 1.70 + 1.7125 = 3.4125
    // Slippage = 0.68 + 0.685 = 1.365
    // Funding = -0.25
    // Net PnL = -25.00 - 3.4125 - 1.365 - (-0.25) = -29.5275
    // Initial risk = 30.00 -> realizedR = -29.5275 / 30 = -0.98425

    return [
        // Proposal 1 -> ACCEPTED -> Trade 1
        {
            type: 'PROPOSAL_ISSUED',
            eventId: 'evt-p1',
            proposalId: 'prop-1',
            timestampMs: T0,
            direction: 'LONG',
            orderType: 'LIMIT',
            entryPrice: 70_000,
            stopPrice: 69_500,
            quantityBtc: 0.04,
            executionScope: 'PAPER_ACCOUNT',
            executionSource: 'JEV_APPROVED',
        },
        {
            type: 'DECISION',
            eventId: 'evt-d1',
            proposalId: 'prop-1',
            timestampMs: T0 + 10_000,
            decision: 'ACCEPTED',
            executionScope: 'PAPER_ACCOUNT',
            executionSource: 'JEV_APPROVED',
        },
        {
            type: 'FILL',
            eventId: 'evt-f1',
            fillId: 'fill-t1-entry',
            proposalId: 'prop-1',
            tradeId: 'trade-1',
            timestampMs: T0 + 20_000,
            side: 'BUY',
            role: 'ENTRY',
            quantityBtc: 0.04,
            price: 70_000,
            feeUsd: 0.56,
            slippageUsd: 0,
        },
        // Duplicate fillId with different eventId — MUST be ignored idempotently
        {
            type: 'FILL',
            eventId: 'evt-f1-dup',
            fillId: 'fill-t1-entry',
            proposalId: 'prop-1',
            tradeId: 'trade-1',
            timestampMs: T0 + 20_001,
            side: 'BUY',
            role: 'ENTRY',
            quantityBtc: 0.04,
            price: 70_000,
            feeUsd: 0.56,
            slippageUsd: 0,
        },
        {
            type: 'FILL',
            eventId: 'evt-f2',
            fillId: 'fill-t1-tp1',
            proposalId: 'prop-1',
            tradeId: 'trade-1',
            timestampMs: T0 + 60_000,
            side: 'SELL',
            role: 'EXIT',
            quantityBtc: 0.02,
            price: 70_800,
            feeUsd: 0.2832,
            slippageUsd: 0,
        },
        {
            type: 'FILL',
            eventId: 'evt-f3',
            fillId: 'fill-t1-tp2',
            proposalId: 'prop-1',
            tradeId: 'trade-1',
            timestampMs: T0 + 120_000,
            side: 'SELL',
            role: 'EXIT',
            quantityBtc: 0.02,
            price: 71_500,
            feeUsd: 0.286,
            slippageUsd: 0,
        },
        {
            type: 'FUNDING',
            eventId: 'evt-fund1',
            tradeId: 'trade-1',
            proposalId: 'prop-1',
            timestampMs: T0 + 90_000,
            fundingUsd: 0.42,
        },
        {
            type: 'JOURNAL_OUTCOME',
            eventId: 'evt-j1',
            tradeId: 'trade-1',
            proposalId: 'prop-1',
            timestampMs: T0 + 121_000,
            direction: 'LONG',
            quantityBtc: 0.04,
            entryPrice: 70_000,
            exitPrice: 71_150,
            grossPnlUsd: 46,
            feesUsd: 1.1292,
            slippageUsd: 0,
            fundingUsd: 0.42,
            initialRiskUsd: 25,
            pnlUsd: 44.4508,
            realizedR: 1.778032,
        },
        // Proposal 2 -> REJECTED
        {
            type: 'PROPOSAL_ISSUED',
            eventId: 'evt-p2',
            proposalId: 'prop-2',
            timestampMs: T0 + 200_000,
            direction: 'LONG',
            orderType: 'LIMIT',
            entryPrice: 70_200,
            stopPrice: 69_900,
            quantityBtc: 0.05,
        },
        {
            type: 'DECISION',
            eventId: 'evt-d2',
            proposalId: 'prop-2',
            timestampMs: T0 + 210_000,
            decision: 'REJECTED',
            reason: 'Approaching major macro release',
        },
        // Proposal 3 -> EXPIRED
        {
            type: 'PROPOSAL_ISSUED',
            eventId: 'evt-p3',
            proposalId: 'prop-3',
            timestampMs: T0 + 300_000,
            direction: 'SHORT',
            orderType: 'STOP_MARKET',
            entryPrice: 69_000,
            stopPrice: 69_400,
            quantityBtc: 0.03,
        },
        {
            type: 'DECISION',
            eventId: 'evt-d3',
            proposalId: 'prop-3',
            timestampMs: T0 + 600_000,
            decision: 'EXPIRED',
        },
        // Proposal 4 -> ACCEPTED -> Trade 2 (SHORT)
        {
            type: 'PROPOSAL_ISSUED',
            eventId: 'evt-p4',
            proposalId: 'prop-4',
            timestampMs: T0 + 700_000,
            direction: 'SHORT',
            orderType: 'MARKET',
            entryPrice: 68_000,
            stopPrice: 68_500,
            quantityBtc: 0.05,
            executionScope: 'PAPER_ACCOUNT',
            executionSource: 'JEV_APPROVED',
        },
        {
            type: 'DECISION',
            eventId: 'evt-d4',
            proposalId: 'prop-4',
            timestampMs: T0 + 705_000,
            decision: 'ACCEPTED',
        },
        {
            type: 'FILL',
            eventId: 'evt-f4',
            fillId: 'fill-t2-entry',
            proposalId: 'prop-4',
            tradeId: 'trade-2',
            timestampMs: T0 + 706_000,
            side: 'SELL',
            role: 'ENTRY',
            quantityBtc: 0.05,
            price: 68_000,
            feeUsd: 1.7,
            slippageUsd: 0.68,
            fundingUsd: -0.25,
        },
        {
            type: 'FILL',
            eventId: 'evt-f5',
            fillId: 'fill-t2-exit',
            proposalId: 'prop-4',
            tradeId: 'trade-2',
            timestampMs: T0 + 750_000,
            side: 'BUY',
            role: 'EXIT',
            quantityBtc: 0.05,
            price: 68_500,
            feeUsd: 1.7125,
            slippageUsd: 0.685,
        },
        {
            type: 'JOURNAL_OUTCOME',
            eventId: 'evt-j2',
            tradeId: 'trade-2',
            proposalId: 'prop-4',
            timestampMs: T0 + 751_000,
            direction: 'SHORT',
            quantityBtc: 0.05,
            entryPrice: 68_000,
            exitPrice: 68_500,
            grossPnlUsd: -25,
            feesUsd: 3.4125,
            slippageUsd: 1.365,
            fundingUsd: -0.25,
            initialRiskUsd: 30,
            pnlUsd: -29.5275,
            realizedR: -0.98425,
        },
        // Proposal 5 -> PENDING (no decision yet)
        {
            type: 'PROPOSAL_ISSUED',
            eventId: 'evt-p5',
            proposalId: 'prop-5',
            timestampMs: T0 + 800_000,
            direction: 'LONG',
            orderType: 'LIMIT',
            entryPrice: 67_500,
            stopPrice: 67_100,
            quantityBtc: 0.05,
        },
    ];
}

describe('H.05 Forward Paper Observation Reconciler', () => {
    it('reconciles proposals, decisions, deduplicated fills, costs, funding, and outcomes within 1e-6', () => {
        const events = buildSampleLog();
        const summary = reconcileForwardPaperLog(events);

        expect(summary.reconcilerVersion).toBe(FORWARD_PAPER_RECONCILER_VERSION);
        expect(summary.reconcilerVersion).toBe('H05-FORWARD-PAPER-v1');
        expect(summary.liveExecutionEnabled).toBe(false);
        expect(summary.jevAutoPaperEnabled).toBe(false);
        expect(summary.invariantViolations).toEqual([]);
        expect(summary.invalidEventIds).toEqual([]);
        expect(summary.reconciled).toBe(true);

        // Proposal decision counts
        expect(summary.totalProposals).toBe(5);
        expect(summary.acceptedCount).toBe(2);
        expect(summary.rejectedCount).toBe(1);
        expect(summary.expiredCount).toBe(1);
        expect(summary.pendingCount).toBe(1);
        expect(summary.acceptanceRate).toBeCloseTo(2 / 4, 9);

        // Fill idempotency
        expect(summary.uniqueFillCount).toBe(5);
        expect(summary.duplicateFillsIgnored).toBe(1);
        expect(summary.ignoredFillIds).toEqual(['fill-t1-entry']);

        // Exact hand arithmetic totals
        expect(summary.tradeCount).toBe(2);
        expect(summary.totalGrossPnlUsd).toBeCloseTo(46 - 25, 6);
        expect(summary.totalFeesUsd).toBeCloseTo(1.1292 + 3.4125, 6);
        expect(summary.totalSlippageUsd).toBeCloseTo(0 + 1.365, 6);
        expect(summary.totalFundingUsd).toBeCloseTo(0.42 - 0.25, 6);
        expect(summary.totalNetPnlUsd).toBeCloseTo(44.4508 - 29.5275, 6);
        expect(summary.totalRealizedR).toBeCloseTo(1.778032 - 0.98425, 6);
        expect(summary.avgRealizedR).toBeCloseTo((1.778032 - 0.98425) / 2, 6);
        expect(summary.maxDiscrepancyUsd).toBeLessThan(1e-6);

        expect(() => assertForwardPaperInvariants(summary)).not.toThrow();
    });

    it('supports EMBEDDED_IN_FILL_PRICE slippage accounting mode accurately', () => {
        const events: ForwardPaperEvent[] = [
            {
                type: 'PROPOSAL_ISSUED',
                eventId: 'e1',
                proposalId: 'p1',
                timestampMs: T0,
                direction: 'LONG',
                orderType: 'MARKET',
                entryPrice: 70_000,
                stopPrice: 69_500,
                quantityBtc: 0.1,
            },
            {
                type: 'FILL',
                eventId: 'e2',
                fillId: 'f1',
                proposalId: 'p1',
                tradeId: 't1',
                timestampMs: T0 + 1_000,
                side: 'BUY',
                role: 'ENTRY',
                quantityBtc: 0.1,
                price: 70_014, // slippage already inside fill price
                feeUsd: 3.5007,
                slippageUsd: 1.4,
            },
            {
                type: 'FILL',
                eventId: 'e3',
                fillId: 'f2',
                proposalId: 'p1',
                tradeId: 't1',
                timestampMs: T0 + 2_000,
                side: 'SELL',
                role: 'EXIT',
                quantityBtc: 0.1,
                price: 70_500,
                feeUsd: 1.41,
                slippageUsd: 0,
            },
            {
                type: 'JOURNAL_OUTCOME',
                eventId: 'e4',
                tradeId: 't1',
                proposalId: 'p1',
                timestampMs: T0 + 3_000,
                direction: 'LONG',
                quantityBtc: 0.1,
                entryPrice: 70_014,
                exitPrice: 70_500,
                grossPnlUsd: 48.6, // (70500 - 70014) * 0.1
                feesUsd: 4.9107,
                slippageUsd: 1.4,
                fundingUsd: 0,
                initialRiskUsd: 50,
                pnlUsd: 48.6 - 4.9107, // slippage NOT subtracted twice
                realizedR: (48.6 - 4.9107) / 50,
            },
        ];

        const summary = reconcileForwardPaperLog(events, { slippageMode: 'EMBEDDED_IN_FILL_PRICE' });
        expect(summary.reconciled).toBe(true);
        expect(summary.maxDiscrepancyUsd).toBeLessThan(1e-6);
    });

    it('detects reconciliation discrepancies when reported outcome diverges from fill ledger', () => {
        const events = buildSampleLog().map((ev) =>
            ev.eventId === 'evt-j1' ? { ...ev, pnlUsd: 45.0 } : ev,
        );
        const summary = reconcileForwardPaperLog(events);
        expect(summary.reconciled).toBe(false);
        expect(summary.maxDiscrepancyUsd).toBeCloseTo(Math.abs(45.0 - 44.4508), 6);
        const trade1 = summary.tradeReconciliations.find((t) => t.tradeId === 'trade-1')!;
        expect(trade1.withinTolerance).toBe(false);
        expect(trade1.pnlDiscrepancyUsd).toBeCloseTo(0.5492, 6);
    });

    it('flags and optionally throws invariant violations for live or auto-paper execution attempts', () => {
        const badEvents: ForwardPaperEvent[] = [
            {
                type: 'PROPOSAL_ISSUED',
                eventId: 'bad-live',
                proposalId: 'p-live',
                timestampMs: T0,
                direction: 'LONG',
                orderType: 'LIMIT',
                entryPrice: 70_000,
                stopPrice: 69_500,
                quantityBtc: 0.01,
                liveExecutionRequested: true,
            },
            {
                type: 'DECISION',
                eventId: 'bad-auto',
                proposalId: 'p-live',
                timestampMs: T0 + 1_000,
                decision: 'ACCEPTED',
                autoPaperRequested: true,
            },
            {
                type: 'PROPOSAL_ISSUED',
                eventId: 'bad-scope',
                proposalId: 'p-scope',
                timestampMs: T0 + 2_000,
                direction: 'SHORT',
                orderType: 'MARKET',
                entryPrice: 70_000,
                stopPrice: 70_500,
                quantityBtc: 0.01,
                executionScope: 'LIVE_ACCOUNT',
                executionSource: 'JEV_AUTO_PAPER',
            },
        ];

        const flagged = reconcileForwardPaperLog(badEvents);
        expect(flagged.reconciled).toBe(false);
        expect(flagged.liveExecutionEnabled).toBe(false);
        expect(flagged.jevAutoPaperEnabled).toBe(false);
        expect(flagged.invariantViolations.map((v) => v.code)).toEqual([
            'LIVE_EXECUTION_ATTEMPTED',
            'AUTO_PAPER_ATTEMPTED',
            'INVALID_EXECUTION_SCOPE',
            'AUTO_PAPER_SOURCE_FORBIDDEN',
        ]);

        expect(() => assertForwardPaperInvariants(flagged)).toThrow(ForwardPaperInvariantError);
        expect(() =>
            reconcileForwardPaperLog(badEvents, { throwOnInvariantViolation: true }),
        ).toThrow(ForwardPaperInvariantError);
    });

    it('rejects future or non-finite events and supports append-only ForwardPaperObservationLog', () => {
        const log = new ForwardPaperObservationLog();
        log.append({
            type: 'PROPOSAL_ISSUED',
            eventId: 'ok-1',
            proposalId: 'p-ok',
            timestampMs: T0,
            direction: 'LONG',
            orderType: 'LIMIT',
            entryPrice: 70_000,
            stopPrice: 69_500,
            quantityBtc: 0.02,
        });
        log.append({
            type: 'PROPOSAL_ISSUED',
            eventId: 'future-1',
            proposalId: 'p-future',
            timestampMs: T0 + 999_999,
            direction: 'LONG',
            orderType: 'LIMIT',
            entryPrice: 70_000,
            stopPrice: 69_500,
            quantityBtc: 0.02,
        });
        log.append({
            type: 'FUNDING',
            eventId: 'nan-fund',
            tradeId: 't-x',
            timestampMs: T0 + 100,
            fundingUsd: Number.NaN,
        });

        const summary = log.getSummary({ asOfMs: T0 + 5_000 });
        expect(summary.totalProposals).toBe(1);
        expect(summary.invalidEventIds).toEqual(['future-1', 'nan-fund']);
        expect(summary.reconciled).toBe(false);
        expect(summary.liveExecutionEnabled).toBe(false);
        expect(summary.jevAutoPaperEnabled).toBe(false);
        expect(log.getEvents()).toHaveLength(3);
    });
});
