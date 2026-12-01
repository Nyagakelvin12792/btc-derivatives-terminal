import { describe, expect, it } from 'vitest';
import { SequenceSafeOrderBook, parseBinanceDepthDiffEvent } from '../liquidity-depth';
import type { BinanceOrderBook } from '../types';

function makeBookSnapshot(lastUpdateId: number): BinanceOrderBook {
    return {
        lastUpdateId,
        bids: [{ price: 68_000, quantity: 2.5, notionalUsd: 170_000 }],
        asks: [{ price: 68_001, quantity: 3.0, notionalUsd: 204_003 }],
        bestBid: 68_000,
        bestAsk: 68_001,
        midPrice: 68_000.5,
        spread: 1,
        spreadBps: 0.147,
        bidDepthUsd: 170_000,
        askDepthUsd: 204_003,
        imbalance: -0.09,
    };
}

describe('SequenceSafeOrderBook (BINANCE_PERP pu continuity)', () => {
    it('enforces Futures U <= lastUpdateId <= u bootstrap and pu === prevU live continuity', () => {
        const book = new SequenceSafeOrderBook({ venue: 'BINANCE_PERP' });

        // Buffered WS diff overlapping snapshot lastUpdateId=500
        book.ingest(parseBinanceDepthDiffEvent({
            e: 'depthUpdate',
            E: 1_761_350_400_100,
            s: 'BTCUSDT',
            U: 495,
            u: 505,
            pu: 490,
            b: [['68000', '4.0']],
            a: [],
        }));

        const bootstrap = book.bootstrap(makeBookSnapshot(500));
        expect(bootstrap.state).toBe('LIVE');
        expect(book.getStatus(1_761_350_400_150).state).toBe('LIVE');

        // Next event with valid pu === 505 applies cleanly
        const okRes = book.ingest(parseBinanceDepthDiffEvent({
            e: 'depthUpdate',
            E: 1_761_350_400_200,
            s: 'BTCUSDT',
            U: 520,
            u: 530,
            pu: 505,
            b: [['68000', '5.5']],
            a: [],
        }));
        expect(okRes).toBe('APPLIED');
        expect(book.getBook()?.bids[0].quantity).toBe(5.5);

        // Next event with mismatched pu (!== 530) MUST break immediately into GAP
        const gapRes = book.ingest(parseBinanceDepthDiffEvent({
            e: 'depthUpdate',
            E: 1_761_350_400_300,
            s: 'BTCUSDT',
            U: 540,
            u: 550,
            pu: 535,
            b: [['68000', '9.0']],
            a: [],
        }));
        expect(gapRes).toBe('RESYNC_REQUIRED');
        expect(book.getStatus(1_761_350_400_350).state).toBe('GAP');
        expect(book.getBook()).toBeNull();
    });
});
