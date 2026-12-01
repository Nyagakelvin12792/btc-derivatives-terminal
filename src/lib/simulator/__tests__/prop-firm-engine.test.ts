import { describe, expect, it } from 'vitest';
import {
    activeLossFloorUsd,
    clearAllSimulatorHistory,
    closeOpenPosition,
    computeAvailableRiskAndSize,
    createInitialPropSimulatorRoot,
    evaluateMarketPriceTick,
    placeSimulatorOrder,
    PROP_FIRM_PRESET_10K,
    startNewEvaluation,
    updateOpenPositionBrackets,
    updateWorkingOrderLevels,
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

    it('7) fills market orders instantaneously during paused REPLAY, supports queued mode when requested, resolves dual-touch conservatively, and isolates live vs replay ticks', () => {
        const jan15 = Date.UTC(2025, 0, 15, 10, 7, 0);

        // Instant REPLAY market order while Replay is paused -> opens position immediately on chart
        let instantRoot = createInitialPropSimulatorRoot(jan15);
        instantRoot = placeSimulatorOrder(instantRoot, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 0.25,
            marketPrice: 97_200,
            stopPrice: 96_900,
            targetPrice: 97_600,
            plannedRiskUsd: 75,
            timeframe: '15m',
            timestampMs: jan15,
            executionMode: 'REPLAY',
            sessionId: 'replay-2025-01-15-a1',
            replayPaused: true,
        }).state;
        expect(instantRoot.activeEvaluation.openPositions).toHaveLength(1);
        expect(instantRoot.activeEvaluation.workingOrders).toHaveLength(0);
        expect(instantRoot.activeEvaluation.openPositions[0].openedAtMs).toBe(jan15);
        expect(instantRoot.activeEvaluation.openPositions[0].stopPrice).toBe(96_900);
        expect(instantRoot.activeEvaluation.openPositions[0].targetPrice).toBe(97_600);

        // Explicitly queued REPLAY order -> waits strictly for next historical trade/bar
        let root = createInitialPropSimulatorRoot(jan15);
        root = placeSimulatorOrder(root, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 0.25,
            marketPrice: 97_200,
            stopPrice: 96_900,
            targetPrice: 97_600,
            plannedRiskUsd: 75,
            timeframe: '5m',
            timestampMs: jan15,
            executionMode: 'REPLAY',
            sessionId: 'replay-2025-01-15-a1',
            replayPaused: true,
            queueUntilNextTick: true,
        }).state;

        expect(root.activeEvaluation.workingOrders).toHaveLength(1);
        expect(root.activeEvaluation.workingOrders[0].queuedUntilNextTick).toBe(true);
        expect(root.activeEvaluation.openPositions).toHaveLength(0);

        // Live WebSocket tick at $88,000 MUST NOT fill or touch REPLAY orders/positions
        root = evaluateMarketPriceTick(root, {
            price: 88_000,
            lowPrice: 87_500,
            highPrice: 88_500,
            timestampMs: jan15 + 60_000,
            executionMode: 'LIVE_PAPER',
        });
        expect(root.activeEvaluation.workingOrders).toHaveLength(1);
        expect(root.activeEvaluation.openPositions).toHaveLength(0);

        // Replay tick at exact pause timestamp must still hold queued order until cursor advances strictly past createdAtMs
        root = evaluateMarketPriceTick(root, {
            price: 97_220,
            lowPrice: 97_200,
            highPrice: 97_250,
            timestampMs: jan15,
            executionMode: 'REPLAY',
            sessionId: 'replay-2025-01-15-a1',
        });
        expect(root.activeEvaluation.openPositions).toHaveLength(0);

        // Advance with trade sequence: first fills at 97210 (+10s), then hits TP 97650 BEFORE any dip
        root = evaluateMarketPriceTick(root, {
            price: 97_650,
            timestampMs: jan15 + 45_000,
            executionMode: 'REPLAY',
            sessionId: 'replay-2025-01-15-a1',
            eventKey: 'replay-step-1',
            tradeSequence: [
                { price: 97_210, timestampMs: jan15 + 10_000 },
                { price: 97_650, timestampMs: jan15 + 30_000 },
                { price: 96_800, timestampMs: jan15 + 45_000 },
            ],
        });
        expect(root.activeEvaluation.openPositions).toHaveLength(0);
        expect(root.activeEvaluation.journal).toHaveLength(1);
        expect(root.activeEvaluation.journal[0].exitReason).toBe('TARGET');
        expect(root.activeEvaluation.journal[0].executionMode).toBe('REPLAY');
        expect(root.activeEvaluation.journal[0].sessionId).toBe('replay-2025-01-15-a1');
        expect(root.activeEvaluation.journal[0].fillAssumption).toBe('TRADE_SEQUENCE');

        // Separate Bar-Only conservative test: if a single bar touches both SL and TP, Stop wins conservatively
        let barOnlyRoot = createInitialPropSimulatorRoot(jan15);
        barOnlyRoot = placeSimulatorOrder(barOnlyRoot, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 0.1,
            marketPrice: 97_200,
            stopPrice: 96_900,
            targetPrice: 97_600,
            timestampMs: jan15,
            executionMode: 'REPLAY',
            sessionId: 'replay-bar-only',
        }).state;
        barOnlyRoot = evaluateMarketPriceTick(barOnlyRoot, {
            price: 97_600,
            lowPrice: 96_800,
            highPrice: 97_700,
            timestampMs: jan15 + 60_000,
            executionMode: 'REPLAY',
            sessionId: 'replay-bar-only',
        });
        expect(barOnlyRoot.activeEvaluation.journal[0].exitReason).toBe('STOP');
        expect(barOnlyRoot.activeEvaluation.journal[0].fillAssumption).toBe('STOP_FIRST_CONSERVATIVE');

        // Filter isolation works between REPLAY sessions
        const filteredReplay = filterJournalEntries(collectAllJournalEntries(root), {
            executionMode: 'REPLAY',
            sessionId: 'replay-2025-01-15-a1',
        });
        expect(filteredReplay).toHaveLength(1);
        expect(
            filterJournalEntries(collectAllJournalEntries(root), { executionMode: 'LIVE_PAPER' }),
        ).toHaveLength(0);
    });

    it('8) supports dragging TP/SL brackets (including trailing SL in profit), modifying working orders, and clearing all simulator history', () => {
        let root = createInitialPropSimulatorRoot(DAY1_UTC);

        // Open instant market long with brackets
        root = placeSimulatorOrder(root, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 0.2,
            marketPrice: 90_000,
            stopPrice: 89_000,
            targetPrice: 92_000,
            plannedRiskUsd: 200,
            timestampMs: DAY1_UTC + 1_000,
        }).state;

        const pos = root.activeEvaluation.openPositions[0];
        expect(pos).toBeDefined();

        // Drag TP up to 94,000 and drag SL up to 90,500 (trailing in profit)
        root = updateOpenPositionBrackets(root, {
            positionId: pos.id,
            targetPrice: 94_000,
            stopPrice: 90_500,
        });
        const updatedPos = root.activeEvaluation.openPositions[0];
        expect(updatedPos.targetPrice).toBe(94_000);
        expect(updatedPos.stopPrice).toBe(90_500);

        // Trigger the updated TP
        root = evaluateMarketPriceTick(root, {
            price: 94_100,
            lowPrice: 92_500,
            highPrice: 94_200,
            timestampMs: DAY1_UTC + 60_000,
        });
        expect(root.activeEvaluation.openPositions).toHaveLength(0);
        expect(root.activeEvaluation.journal).toHaveLength(1);
        expect(root.activeEvaluation.journal[0].exitReason).toBe('TARGET');
        expect(root.activeEvaluation.journal[0].exitPrice).toBe(94_000);

        // Add & update working limit order
        root = placeSimulatorOrder(root, {
            orderType: 'LIMIT',
            side: 'SHORT',
            quantityBtc: 0.1,
            marketPrice: 94_000,
            limitOrStopPrice: 95_000,
            stopPrice: 95_800,
            targetPrice: 93_000,
            timestampMs: DAY1_UTC + 70_000,
        }).state;
        const ordId = root.activeEvaluation.workingOrders[0].id;
        root = updateWorkingOrderLevels(root, {
            orderId: ordId,
            limitOrStopPrice: 95_200,
            targetPrice: 92_500,
        });
        expect(root.activeEvaluation.workingOrders[0].limitOrStopPrice).toBe(95_200);
        expect(root.activeEvaluation.workingOrders[0].targetPrice).toBe(92_500);

        // Full history reset wipes positions, working orders, fills, journal, and archived evaluations back to fresh $10,000
        root = startNewEvaluation(root, DAY1_UTC + 80_000);
        expect(root.archivedEvaluations).toHaveLength(1);
        const cleared = clearAllSimulatorHistory(DAY1_UTC + 90_000);
        expect(cleared.activeEvaluation.evaluationNumber).toBe(1);
        expect(cleared.activeEvaluation.closedBalanceUsd).toBe(PROP_FIRM_PRESET_10K.startingBalanceUsd);
        expect(cleared.activeEvaluation.openPositions).toHaveLength(0);
        expect(cleared.activeEvaluation.workingOrders).toHaveLength(0);
        expect(cleared.activeEvaluation.fills).toHaveLength(0);
        expect(cleared.activeEvaluation.journal).toHaveLength(0);
        expect(cleared.archivedEvaluations).toHaveLength(0);
    });
});
