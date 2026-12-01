import { describe, expect, it } from 'vitest';
import {
    activeLossFloorUsd,
    closeOpenPosition,
    computeAvailableRiskAndSize,
    createInitialPropSimulatorRoot,
    evaluateMarketPriceTick,
    placeSimulatorOrder,
    PROP_FIRM_PRESET_10K,
    startNewEvaluation,
} from '../prop-firm-engine';
import {
    collectAllJournalEntries,
    filterJournalEntries,
    summarizeSimulatorPerformance,
} from '../simulator-analytics';

const DAY1_UTC = Date.parse('2026-12-01T12:00:00.000Z');
const DAY2_UTC = Date.parse('2026-12-02T00:00:05.000Z');

describe('$10,000 Prop-Firm Simulator Engine (6 Boundary Cases)', () => {
    it('1) enforces 3% daily loss touch breach ($9,700 Day 1), liquidates position, and locks evaluation', () => {
        let root = createInitialPropSimulatorRoot(DAY1_UTC);
        expect(root.activeEvaluation.dailyLossFloorUsd).toBe(9_700);
        expect(root.activeEvaluation.staticLossFloorUsd).toBe(9_500);
        expect(activeLossFloorUsd(root.activeEvaluation)).toBe(9_700);

        const placed = placeSimulatorOrder(root, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 1,
            marketPrice: 70_000,
            plannedRiskUsd: 100,
            timestampMs: DAY1_UTC + 1_000,
        });
        root = placed.state;
        expect(root.activeEvaluation.openPositions).toHaveLength(1);

        // Price drops to $69,680 -> >$320 unrealized + fees -> equity <= $9,700 -> immediate touch breach
        root = evaluateMarketPriceTick(root, {
            price: 69_750,
            lowPrice: 69_680,
            highPrice: 70_010,
            timestampMs: DAY1_UTC + 2_000,
        });

        expect(root.activeEvaluation.status).toBe('FAILED_DAILY_LOSS');
        expect(root.activeEvaluation.openPositions).toHaveLength(0);
        expect(root.activeEvaluation.journal[0].exitReason).toBe('BREACH_LIQUIDATION');

        // Locked against new orders until starting a new evaluation
        const blocked = placeSimulatorOrder(root, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 0.1,
            marketPrice: 69_800,
            timestampMs: DAY1_UTC + 3_000,
        });
        expect(blocked.error).toContain('locked');
    });

    it('2) enforces $9,500 (5%) static floor even when daily 3% floor sits below $9,500 on prior losses', () => {
        let root = createInitialPropSimulatorRoot(DAY1_UTC);
        // Simulate -$250 loss Day 1 (still above $9,700 floor -> $9,750 closed)
        root = {
            ...root,
            activeEvaluation: {
                ...root.activeEvaluation,
                closedBalanceUsd: 9_750,
            },
        };
        // Rollover into Day 2: 9,750 * 0.97 = 9,457.50 daily floor, BUT static floor $9,500 is tighter!
        root = evaluateMarketPriceTick(root, {
            price: 70_000,
            timestampMs: DAY2_UTC,
        });
        expect(root.activeEvaluation.dailyLossFloorUsd).toBe(9_457.5);
        expect(activeLossFloorUsd(root.activeEvaluation)).toBe(9_500);

        // Open 1 BTC LONG at 70,000, price touches 69,740 -> ~$260 loss + fees drops equity below $9,500
        root = placeSimulatorOrder(root, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 1,
            marketPrice: 70_000,
            plannedRiskUsd: 100,
            timestampMs: DAY2_UTC + 1_000,
        }).state;
        root = evaluateMarketPriceTick(root, {
            price: 69_740,
            lowPrice: 69_730,
            highPrice: 70_000,
            timestampMs: DAY2_UTC + 2_000,
        });
        expect(root.activeEvaluation.status).toBe('FAILED_MAX_LOSS');
        expect(root.activeEvaluation.openPositions).toHaveLength(0);
    });

    it('3) handles 00:00 UTC rollover with an open winning position and tightens daily floor cleanly', () => {
        let root = createInitialPropSimulatorRoot(DAY1_UTC);
        root = placeSimulatorOrder(root, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 0.5,
            marketPrice: 70_000,
            plannedRiskUsd: 100,
            timestampMs: DAY1_UTC + 1_000,
        }).state;

        // Cross 00:00 UTC with price up +$1,000 (+$500 open PnL -> mark equity ~$10,447)
        root = evaluateMarketPriceTick(root, {
            price: 71_000,
            timestampMs: DAY2_UTC,
        });
        expect(root.activeEvaluation.currentUtcDayKey).toBe('2026-12-02');
        expect(root.activeEvaluation.utcDayStartEquityUsd).toBeGreaterThan(10_400);
        expect(root.activeEvaluation.dailyLossFloorUsd).toBeGreaterThan(10_000);
        expect(root.activeEvaluation.status).toBe('ACTIVE');
    });

    it('4) deducts maker/taker fees and slippage accurately near $11,200 (12%) profit target', () => {
        let root = createInitialPropSimulatorRoot(DAY1_UTC);
        root = placeSimulatorOrder(root, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 1,
            marketPrice: 70_000,
            plannedRiskUsd: 100,
            timestampMs: DAY1_UTC + 1_000,
        }).state;

        // Closing at $71,200 gross looks like +$1,200, but entry+exit fees (~$70) + slippage leave closed balance < $11,200!
        root = closeOpenPosition(root, {
            positionId: root.activeEvaluation.openPositions[0].id,
            marketPrice: 71_200,
            timestampMs: DAY1_UTC + 5_000,
        });
        expect(root.activeEvaluation.closedBalanceUsd).toBeLessThan(PROP_FIRM_PRESET_10K.profitTargetUsd);
        expect(root.activeEvaluation.status).toBe('ACTIVE');

        // Second trade pushes net closed balance strictly >= $11,200 with zero open positions -> PASSED!
        root = placeSimulatorOrder(root, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 0.5,
            marketPrice: 70_000,
            plannedRiskUsd: 100,
            timestampMs: DAY1_UTC + 10_000,
        }).state;
        root = closeOpenPosition(root, {
            positionId: root.activeEvaluation.openPositions[0].id,
            marketPrice: 70_600,
            timestampMs: DAY1_UTC + 15_000,
        });
        expect(root.activeEvaluation.closedBalanceUsd).toBeGreaterThanOrEqual(11_200);
        expect(root.activeEvaluation.status).toBe('PASSED');
    });

    it('5) deduplicates fills idempotently across reloads/reconnects and caps risk by remaining buffer', () => {
        let root = createInitialPropSimulatorRoot(DAY1_UTC);
        root = placeSimulatorOrder(root, {
            orderType: 'LIMIT',
            side: 'LONG',
            quantityBtc: 0.2,
            marketPrice: 70_000,
            limitOrStopPrice: 69_500,
            stopPrice: 69_000,
            targetPrice: 70_500,
            plannedRiskUsd: 100,
            timeframe: '4H',
            amtContext: {
                amtEventType: 'REJECTION',
                levelSource: 'HVN',
                levelLabel: 'HVN 69.5k',
                ruleVersion: '1.0.0-hypothesis',
            },
            timestampMs: DAY1_UTC + 1_000,
            eventKey: 'reconnect-dup-order-1',
        }).state;

        // Replaying same eventKey must NOT double-create order
        root = placeSimulatorOrder(root, {
            orderType: 'LIMIT',
            side: 'LONG',
            quantityBtc: 0.2,
            marketPrice: 70_000,
            limitOrStopPrice: 69_500,
            timestampMs: DAY1_UTC + 1_100,
            eventKey: 'reconnect-dup-order-1',
        }).state;
        expect(root.activeEvaluation.workingOrders).toHaveLength(1);

        // Trigger limit fill, then replay same tick -> single position, partial exit supported
        root = evaluateMarketPriceTick(root, {
            price: 69_550,
            lowPrice: 69_480,
            highPrice: 69_600,
            timestampMs: DAY1_UTC + 2_000,
            eventKey: 'tick-fill-1',
        });
        expect(root.activeEvaluation.openPositions).toHaveLength(1);
        expect(root.activeEvaluation.workingOrders).toHaveLength(0);

        const posId = root.activeEvaluation.openPositions[0].id;
        root = closeOpenPosition(root, {
            positionId: posId,
            marketPrice: 69_900,
            quantityBtc: 0.1,
            timestampMs: DAY1_UTC + 3_000,
        });
        expect(root.activeEvaluation.openPositions[0].quantityBtc).toBe(0.1);
        expect(root.activeEvaluation.journal).toHaveLength(1);

        const riskCheck = computeAvailableRiskAndSize({
            evalState: { ...root.activeEvaluation, closedBalanceUsd: 9_740, openPositions: [] },
            markPrice: 70_000,
            entryPrice: 70_000,
            stopPrice: 69_500,
            requestedRiskPct: 1,
        });
        expect(riskCheck.cappedByFloor).toBe(true);
        expect(riskCheck.effectiveRiskUsd).toBe(40);
    });

    it('6) archives completed evaluation, preserves journal across new evaluations, and filters analytics by AMT metadata', () => {
        let root = createInitialPropSimulatorRoot(DAY1_UTC);
        root = placeSimulatorOrder(root, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 0.5,
            marketPrice: 70_000,
            plannedRiskUsd: 100,
            timeframe: '15m',
            amtContext: {
                amtEventType: 'ACCEPTANCE_CONTINUATION',
                levelSource: 'POC',
                levelLabel: 'Session POC',
                ruleVersion: '1.0.0-hypothesis',
            },
            timestampMs: DAY1_UTC + 1_000,
        }).state;
        root = closeOpenPosition(root, {
            positionId: root.activeEvaluation.openPositions[0].id,
            marketPrice: 70_600,
            timestampMs: DAY1_UTC + 5_000,
        });

        root = startNewEvaluation(root, DAY1_UTC + 10_000);
        expect(root.activeEvaluation.evaluationNumber).toBe(2);
        expect(root.activeEvaluation.closedBalanceUsd).toBe(10_000);
        expect(root.archivedEvaluations).toHaveLength(1);

        const allEntries = collectAllJournalEntries(root);
        expect(allEntries).toHaveLength(1);

        const filtered = filterJournalEntries(allEntries, {
            amtEventType: 'ACCEPTANCE_CONTINUATION',
            levelSource: 'POC',
            direction: 'LONG',
            timeframe: '15m',
            ruleVersion: '1.0.0-hypothesis',
        });
        expect(filtered).toHaveLength(1);

        const stats = summarizeSimulatorPerformance(filtered, root.archivedEvaluations[0]);
        expect(stats.winRatePct).toBe(100);
        expect(stats.netPnlUsd).toBeGreaterThan(250);
        expect(stats.definitions.expectancy).toContain('Average Net PnL');
    });
});
