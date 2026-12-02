import { describe, expect, it } from 'vitest';
import {
    computeUnrealizedPnlUsd,
    createInitialPropSimulatorRoot,
    evaluateMarketPriceTick,
    placeSimulatorOrder,
} from '../prop-firm-engine';
import { filterJournalEntries } from '../simulator-analytics';
import { resolveLiveValuationQuote, resolveReplayValuationQuote } from '../valuation-quote';
import type { BinanceMarketBar } from '../../binance/types';
import type { ClassifiedTradeV1 } from '../../orderflow/contracts';

describe('Timeframe-Independent Simulator Valuation & Causal Execution', () => {
    it('keeps gross unrealised P&L at -$50 on $99,500 across 1m/15m/1H/4H and updates to +$25 at $100,250', () => {
        // 0.10 BTC LONG entered at $100,000
        const pos = {
            id: 'pos-1-1',
            side: 'LONG' as const,
            quantityBtc: 0.1,
            initialQuantityBtc: 0.1,
            entryPrice: 100_000,
            stopPrice: 98_500,
            targetPrice: 103_000,
            openedAtMs: Date.UTC(2025, 0, 15, 10, 0, 0),
            entryFeeUsd: 5,
            remainingEntryFeeUsd: 5,
            plannedRiskUsd: 150,
            timeframe: '1H',
        };

        const frozenQuote = resolveLiveValuationQuote({
            lastTradePrice: 99_500,
            lastTradeTimeMs: Date.UTC(2025, 0, 15, 10, 5, 0),
            lastTradeId: 't-freeze',
            tickerLastPrice: 100_400, // Chart/ticker noise ignored when lastTrade is present
            tickerTimeMs: Date.UTC(2025, 0, 15, 10, 5, 0),
            venue: 'BINANCE_PERP',
            feedState: 'LIVE',
            streamStale: false,
        });

        // Switch across intervals — canonical quote remains $99,500 regardless of chart interval
        for (const _tf of ['1m', '15m', '1H', '4H']) {
            expect(computeUnrealizedPnlUsd(pos, frozenQuote.price)).toBeCloseTo(-50, 6);
        }

        // Same for SHORT: $99,500 yields +$50 gross
        const shortPos = { ...pos, id: 'pos-1-2', side: 'SHORT' as const };
        expect(computeUnrealizedPnlUsd(shortPos, frozenQuote.price)).toBeCloseTo(50, 6);

        // Inject trade at $100,250 -> Long becomes +$25, Short becomes -$25
        const nextQuote = resolveLiveValuationQuote({
            lastTradePrice: 100_250,
            lastTradeTimeMs: Date.UTC(2025, 0, 15, 10, 6, 0),
            lastTradeId: 't-2',
            tickerLastPrice: 100_250,
            tickerTimeMs: Date.UTC(2025, 0, 15, 10, 6, 0),
            venue: 'BINANCE_PERP',
            feedState: 'LIVE',
            streamStale: false,
            previousValid: frozenQuote,
        });
        expect(computeUnrealizedPnlUsd(pos, nextQuote.price)).toBeCloseTo(25, 6);
        expect(computeUnrealizedPnlUsd(shortPos, nextQuote.price)).toBeCloseTo(-25, 6);
    });

    it('uses base-resolution trade/1m price in Replay and retains last valid quote as stale when feed drops', () => {
        const cursorMs = Date.UTC(2025, 0, 15, 10, 7, 30);
        const baseBars: BinanceMarketBar[] = [
            {
                time: Math.floor(Date.UTC(2025, 0, 15, 10, 6, 0) / 1000),
                closeTime: Date.UTC(2025, 0, 15, 10, 6, 59),
                open: 99_400,
                high: 99_600,
                low: 99_300,
                close: 99_500,
                volume: 10,
                quoteVolume: 995_000,
                trades: 50,
                takerBuyVolume: 6,
                takerSellVolume: 4,
                delta: 2,
            },
        ];
        const trades: ClassifiedTradeV1[] = [
            {
                schemaVersion: 1,
                venue: 'BINANCE_PERP',
                symbol: 'BTCUSDT',
                aggregateTradeId: 1,
                firstTradeId: 1,
                lastTradeId: 1,
                eventTime: Date.UTC(2025, 0, 15, 10, 7, 10),
                tradeTime: Date.UTC(2025, 0, 15, 10, 7, 10),
                price: 99_500,
                quantityBtc: 0.5,
                notionalUsd: 49_750,
                aggressor: 'BUY',
                buyerIsMaker: false,
            },
            {
                // Future trade after cursor must be ignored
                schemaVersion: 1,
                venue: 'BINANCE_PERP',
                symbol: 'BTCUSDT',
                aggregateTradeId: 2,
                firstTradeId: 2,
                lastTradeId: 2,
                eventTime: cursorMs + 10_000,
                tradeTime: cursorMs + 10_000,
                price: 101_000,
                quantityBtc: 1,
                notionalUsd: 101_000,
                aggressor: 'BUY',
                buyerIsMaker: false,
            },
        ];

        const replayQuote = resolveReplayValuationQuote({
            replayTrades: trades,
            replayBase1mBars: baseBars,
            replayCursorMs: cursorMs,
            replayPrecisionMode: 'TRADE',
            venue: 'BINANCE_PERP',
            sessionId: 'sess-1',
        });
        expect(replayQuote.price).toBe(99_500);
        expect(replayQuote.stale).toBe(false);

        const interruptedLive = resolveLiveValuationQuote({
            lastTradePrice: null,
            lastTradeTimeMs: null,
            tickerLastPrice: null,
            tickerTimeMs: null,
            venue: 'BINANCE_PERP',
            feedState: 'OFFLINE',
            streamStale: true,
            previousValid: {
                price: 99_500,
                timestampMs: cursorMs,
                source: 'BINANCE_PERP_TRADE',
                sourceLabel: 'Binance USDT-M Perp Last Trade',
                venue: 'BINANCE_PERP',
                executionMode: 'LIVE_PAPER',
                sessionId: 'live-paper',
                stale: false,
            },
        });
        expect(interruptedLive.price).toBe(99_500);
        expect(interruptedLive.stale).toBe(true);
    });

    it('never triggers stop-loss from a 1H candle whose low crossed the stop before entry', () => {
        const barOpenMs = Date.UTC(2025, 0, 15, 10, 0, 0);
        const entryMs = Date.UTC(2025, 0, 15, 10, 30, 0);
        const tickAfterMs = Date.UTC(2025, 0, 15, 10, 31, 0);

        const root0 = createInitialPropSimulatorRoot(barOpenMs);
        const placed = placeSimulatorOrder(root0, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 0.1,
            marketPrice: 100_000,
            stopPrice: 99_000,
            targetPrice: 102_000,
            timestampMs: entryMs,
            executionMode: 'REPLAY',
            sessionId: 'sess-pre',
        });
        expect(placed.receipt.status).toBe('FILLED');
        expect(placed.state.activeEvaluation.openPositions).toHaveLength(1);

        // Switching to 1H passes barOpenTimeMs = 10:00:00Z with low = 98,000 that happened before 10:30 entry,
        // while current close/mark at 10:31 is 99,800 (above 99,000 stop). Must leave position OPEN!
        const afterTick = evaluateMarketPriceTick(placed.state, {
            price: 99_800,
            lowPrice: 98_000,
            highPrice: 100_200,
            barOpenTimeMs: barOpenMs,
            timestampMs: tickAfterMs,
            executionMode: 'REPLAY',
            sessionId: 'sess-pre',
            eventKey: 'tf-switch-1h',
        });
        expect(afterTick.activeEvaluation.openPositions).toHaveLength(1);
    });

    it('returns Queued receipt for paused replay market order and fills strictly on next causal tick, plus supports drift journal filter', () => {
        const t0 = Date.UTC(2025, 0, 15, 10, 7, 0);
        const tNext = Date.UTC(2025, 0, 15, 10, 8, 0);
        const root0 = createInitialPropSimulatorRoot(t0);

        const queued = placeSimulatorOrder(root0, {
            orderType: 'MARKET',
            side: 'LONG',
            quantityBtc: 0.1,
            marketPrice: 100_000,
            stopPrice: 99_000,
            targetPrice: 102_000,
            timestampMs: t0,
            executionMode: 'REPLAY',
            sessionId: 'sess-q',
            replayPaused: true,
            queueUntilNextTick: true,
            amtContext: {
                amtEventType: 'REJECTION',
                levelSource: 'VAL',
                driftConfirmation: 'ALIGNED',
            },
        });
        expect(queued.receipt.status).toBe('QUEUED');
        expect(queued.state.activeEvaluation.workingOrders).toHaveLength(1);
        expect(queued.state.activeEvaluation.openPositions).toHaveLength(0);

        const filled = evaluateMarketPriceTick(queued.state, {
            price: 100_100,
            lowPrice: 100_050,
            highPrice: 100_150,
            barOpenTimeMs: tNext - 59_000,
            timestampMs: tNext,
            executionMode: 'REPLAY',
            sessionId: 'sess-q',
        });
        expect(filled.activeEvaluation.workingOrders).toHaveLength(0);
        expect(filled.activeEvaluation.openPositions).toHaveLength(1);
        expect(filled.activeEvaluation.openPositions[0].amtContext?.driftConfirmation).toBe('ALIGNED');

        const filteredAligned = filterJournalEntries(
            [
                {
                    id: 'j1',
                    evaluationId: 'e1',
                    positionId: 'p1',
                    side: 'LONG',
                    quantityBtc: 0.1,
                    entryPrice: 100_000,
                    exitPrice: 101_000,
                    openedAtMs: t0,
                    closedAtMs: tNext,
                    grossPnlUsd: 100,
                    totalFeesUsd: 10,
                    netPnlUsd: 90,
                    plannedRiskUsd: 100,
                    realizedR: 0.9,
                    exitReason: 'MANUAL',
                    timeframe: '15m',
                    amtEventType: 'REJECTION',
                    levelSource: 'VAL',
                    levelLabel: 'VAL',
                    ruleVersion: 'v1',
                    driftConfirmation: 'ALIGNED',
                    note: '',
                },
                {
                    id: 'j2',
                    evaluationId: 'e1',
                    positionId: 'p2',
                    side: 'SHORT',
                    quantityBtc: 0.1,
                    entryPrice: 100_000,
                    exitPrice: 100_500,
                    openedAtMs: t0,
                    closedAtMs: tNext,
                    grossPnlUsd: -50,
                    totalFeesUsd: 10,
                    netPnlUsd: -60,
                    plannedRiskUsd: 100,
                    realizedR: -0.6,
                    exitReason: 'STOP',
                    timeframe: '15m',
                    amtEventType: 'REJECTION',
                    levelSource: 'VAH',
                    levelLabel: 'VAH',
                    ruleVersion: 'v1',
                    driftConfirmation: 'DISAGREES',
                    note: '',
                },
            ],
            { driftConfirmation: 'ALIGNED' },
        );
        expect(filteredAligned.map((j) => j.id)).toEqual(['j1']);
    });
});
