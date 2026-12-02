import { describe, expect, it } from 'vitest';
import { AmtVisitAnalyzer } from '../amt-visit-analyzer';
import type { BinanceMarketBar } from '../../binance/types';
import type { ClassifiedTradeV1 } from '../../orderflow/contracts';

const start = 1_800_000_000_000;
const trade = (id: number, offset: number) => ({
    schemaVersion: 1, venue: 'BINANCE_PERP', symbol: 'BTCUSDT', aggregateTradeId: id, firstTradeId: id,
    lastTradeId: id, eventTime: start + offset, tradeTime: start + offset, price: 100_000,
    quantityBtc: 0.2, notionalUsd: 20_000, aggressor: 'BUY', buyerIsMaker: false,
} as ClassifiedTradeV1);
const bar = (offset: number, duration = 900_000) => ({
    time: (start + offset) / 1000, closeTime: start + offset + duration - 1,
    open: 100_000, high: 100_015, low: 99_999, close: 100_000, volume: 2,
    quoteVolume: 200_000, trades: 10, takerBuyVolume: 1, takerSellVolume: 1, delta: 0,
} as BinanceMarketBar);
const analyzer = () => {
    const a = new AmtVisitAnalyzer();
    a.updateLevels([{ id: 'test', source: 'USER', label: 'Selected level', price: 100_000, anchorLabel: 'Manual' }]);
    a.ingestTrade(trade(1, 1000));
    return a;
};

describe('fixed confirmation event timing', () => {
    it('connects executed-effort exhaustion to a provisional visit observation', () => {
        const a = new AmtVisitAnalyzer();
        a.updateLevels([{ id: 'test', source: 'USER', label: 'Resistance', price: 100_000, anchorLabel: 'Manual' }]);
        [0, 3000, 6000, 9000, 12000, 16000, 22000, 30000].forEach((offset, i) => {
            a.ingestTrade({ ...trade(i + 1, offset), price: 100_005, quantityBtc: i < 5 ? 0.3 : 0.04 });
        });
        const event = a.getEvents(start + 30_000, true).find((e) => e.type === 'CANDIDATE_BUY_EXHAUSTION');
        expect(event?.status).toBe('PROVISIONAL');
        expect(event?.direction).toBe('BEARISH');
    });
    it('rejects the wrong candle duration and future close', () => {
        const a = analyzer();
        a.ingestClosedBar(bar(900_000, 60_000));
        a.ingestClosedBar(bar(900_000), start + 1_000_000);
        expect(a.getEvents(start + 1_000_000, true).some((e) => e.status === 'CONFIRMED')).toBe(false);
    });
    it('does not use a wick from before the frozen visit began', () => {
        const a = analyzer();
        a.ingestClosedBar(bar(0));
        expect(a.getEvents(start + 900_000, true).some((e) => e.status === 'CONFIRMED')).toBe(false);
    });
    it('stamps a delayed close at observation time and retains the original confirmation timestamp', () => {
        const a = analyzer();
        a.ingestTrade(trade(2, 1_800_050));
        a.ingestClosedBar(bar(900_000), start + 1_800_100);
        const confirmation = a.getEvents(start + 1_800_100, true).find((e) => e.status === 'CONFIRMED');
        expect(confirmation?.triggeredAtMs).toBe(start + 1_800_100);
        a.ingestClosedBar(bar(1_800_000));
        expect(a.getEvents(start + 2_700_000, true).find((e) => e.id === confirmation?.id)?.triggeredAtMs).toBe(start + 1_800_100);
    });
});
