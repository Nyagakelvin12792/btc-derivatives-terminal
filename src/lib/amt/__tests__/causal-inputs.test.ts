import { describe, expect, it } from 'vitest';
import { buildAmtTimeline } from '../causal-inputs';
import type { BinanceMarketBar } from '../../binance/types';
import type { ClassifiedTradeV1 } from '../../orderflow/contracts';

const bar = (start: number, duration = 900_000) => ({ time: start / 1000, closeTime: start + duration - 1 } as BinanceMarketBar);
const trade = (id: number, timeMs: number) => ({ aggregateTradeId: id, tradeTime: timeMs } as ClassifiedTradeV1);

describe('causal fixed-timeframe inputs', () => {
    it('merges trades and completed 15m candles in chronological order', () => {
        const result = buildAmtTimeline([bar(0)], [trade(2, 900_000), trade(1, 899_000)], 910_000, 0, 0);
        expect(result.map((s) => s.timeMs)).toEqual([899_000, 899_999, 900_000]);
    });
    it('rejects future trades, developing candles, and chart candles of other durations', () => {
        expect(buildAmtTimeline([bar(0, 60_000), bar(0), bar(900_000)], [trade(1, 901_000)], 899_000, 0, 0)).toEqual([]);
    });
    it('admits a late completed bar independently of the last processed trade ID', () => {
        expect(buildAmtTimeline([bar(0)], [trade(3, 900_100)], 901_000, 0, 3).map((s) => s.kind)).toEqual(['BAR']);
    });
    it('does not repeat consumed bars or trades', () => {
        expect(buildAmtTimeline([bar(0)], [trade(1, 800_000)], 901_000, 899_999, 1)).toEqual([]);
    });
});
