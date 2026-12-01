import { describe, expect, it } from 'vitest';
import type { RawDepthTopBookSnapshot } from '../../binance/liquidity-worker-protocol';
import type { ClassifiedTradeV1 } from '../../orderflow/contracts';
import { PossibleReplenishmentDetector } from '../replenishment-detector';

function makeTrade(id: number, tradeTime: number, price: number, qtyBtc: number, aggressor: 'BUY' | 'SELL'): ClassifiedTradeV1 {
    return {
        schemaVersion: 1,
        venue: 'BINANCE_PERP',
        symbol: 'BTCUSDT',
        aggregateTradeId: id,
        firstTradeId: id,
        lastTradeId: id,
        eventTime: tradeTime,
        tradeTime,
        price,
        quantityBtc: qtyBtc,
        notionalUsd: price * qtyBtc,
        aggressor,
        buyerIsMaker: aggressor === 'SELL',
    };
}

function makeBook(lastUpdateId: number, eventTime: number, askQtyAt70000: number, bidQtyAt69990 = 1.0): RawDepthTopBookSnapshot {
    return {
        venue: 'BINANCE_PERP',
        capturedAt: eventTime,
        eventTime,
        lastUpdateId,
        bestBid: 69_990,
        bestAsk: 70_000,
        bids: bidQtyAt69990 > 0 ? [{ price: 69_990, quantity: bidQtyAt69990 }] : [],
        asks: askQtyAt70000 > 0 ? [{ price: 70_000, quantity: askQtyAt70000 }] : [],
    };
}

describe('PossibleReplenishmentDetector', () => {
    it('qualifies synthetic replenishment strictly as POSSIBLE_REPLENISHMENT on aggregated L2 depth', () => {
        const detector = new PossibleReplenishmentDetector();
        const t0 = 1_761_350_400_000;

        // Cycle 1: 0.4 BTC BUY lifts ask at 70,000 while ask still displays 0.5 BTC
        let res = detector.evaluate({
            trades: [makeTrade(1, t0 + 100, 70_000, 0.4, 'BUY')],
            topBook: makeBook(100, t0 + 150, 0.5),
            sequenceState: 'LIVE',
            resyncRequired: false,
            tradeConnected: true,
            nowMs: t0 + 150,
        });
        expect(res.state).toBe('MONITORING');

        // Cycle 2 (+400ms): another 0.45 BTC BUY executes at 70,000, displayed remains 0.5 BTC (refilled)
        res = detector.evaluate({
            trades: [makeTrade(2, t0 + 500, 70_000, 0.45, 'BUY')],
            topBook: makeBook(101, t0 + 550, 0.5),
            sequenceState: 'LIVE',
            resyncRequired: false,
            tradeConnected: true,
            nowMs: t0 + 550,
        });
        expect(res.state).toBe('MONITORING');

        // Cycle 3 (+900ms): third 0.50 BTC BUY executes at 70,000 (1.35 BTC cumulative vs 0.5 peak = 2.7x >= 1.5x), displayed stays 0.5 BTC
        res = detector.evaluate({
            trades: [makeTrade(3, t0 + 950, 70_000, 0.5, 'BUY')],
            topBook: makeBook(102, t0 + 1_000, 0.5),
            sequenceState: 'LIVE',
            resyncRequired: false,
            tradeConnected: true,
            nowMs: t0 + 1_000,
        });

        expect(res.state).toBe('POSSIBLE_REPLENISHMENT');
        expect(res.candidates).toHaveLength(1);
        expect(res.candidates[0].label).toBe('Possible replenishment');
        expect(res.candidates[0].side).toBe('ASK');
        expect(res.candidates[0].executedToDisplayedRatio).toBeGreaterThanOrEqual(2.5);
    });

    it('rejects ordinary two-sided trading and simple depth cancellations without replenishment', () => {
        const detector = new PossibleReplenishmentDetector();
        const t0 = 1_761_350_400_000;

        // Single fill followed by an unexplained cancel dropping resting qty to near-zero
        let res = detector.evaluate({
            trades: [makeTrade(10, t0 + 100, 70_000, 0.4, 'BUY')],
            topBook: makeBook(200, t0 + 150, 1.5),
            sequenceState: 'LIVE',
            resyncRequired: false,
            tradeConnected: true,
            nowMs: t0 + 150,
        });
        expect(res.state).toBe('MONITORING');

        // Resting size cancels down to 0.05 without matching 1.45 BTC fills
        res = detector.evaluate({
            trades: [],
            topBook: makeBook(201, t0 + 400, 0.05),
            sequenceState: 'LIVE',
            resyncRequired: false,
            tradeConnected: true,
            nowMs: t0 + 400,
        });
        expect(res.state).toBe('MONITORING');
        expect(res.candidates).toHaveLength(0);
    });

    it('suspends immediately on depth sequence GAP and recovers cleanly after resync', () => {
        const detector = new PossibleReplenishmentDetector();
        const t0 = 1_761_350_400_000;

        const gapRes = detector.evaluate({
            trades: [makeTrade(20, t0 + 100, 70_000, 1.2, 'BUY')],
            topBook: null,
            sequenceState: 'GAP',
            resyncRequired: true,
            tradeConnected: true,
            nowMs: t0 + 120,
        });
        expect(gapRes.state).toBe('SUSPENDED_SEQUENCE_GAP');
        expect(gapRes.candidates).toHaveLength(0);

        // Resynced back to LIVE -> resumes cleanly in MONITORING
        const recovered = detector.evaluate({
            trades: [],
            topBook: makeBook(300, t0 + 500, 1.0),
            sequenceState: 'LIVE',
            resyncRequired: false,
            tradeConnected: true,
            nowMs: t0 + 500,
        });
        expect(recovered.state).toBe('MONITORING');
    });

    it('discloses UNAVAILABLE with exact missing inputs on bar-only or demo feeds', () => {
        const detector = new PossibleReplenishmentDetector();
        const res = detector.evaluate({
            trades: [],
            topBook: null,
            sequenceState: 'OFFLINE',
            resyncRequired: false,
            tradeConnected: false,
            nowMs: 1_761_350_400_000,
        });
        expect(res.state).toBe('UNAVAILABLE');
        expect(res.missingInputs).toEqual(['TRADE_STREAM', 'L2_DEPTH']);
        expect(res.reason).toContain('TRADE_STREAM');
        expect(res.reason).toContain('L2_DEPTH');
    });
});
