import { describe, expect, it } from 'vitest';
import {
    buildCausalCandlesAtCursor,
    buildReplayFeedCoverage,
} from '../historical-replay-engine';
import { getReplayStepMsForTimeframe } from '../use-replay-store';
import { ReplayClockEngine } from '../replay-clock';
import type { BinanceMarketBar } from '../../binance/types';
import type { ClassifiedTradeV1 } from '../../orderflow/contracts';

const JAN_15_2025_10_00_SEC = Math.floor(Date.UTC(2025, 0, 15, 10, 0, 0) / 1000);

function make1mBar(offsetMin: number, open: number, close: number, volume = 10): BinanceMarketBar {
    const time = JAN_15_2025_10_00_SEC + offsetMin * 60;
    return {
        time,
        closeTime: (time + 60) * 1000 - 1,
        open,
        high: Math.max(open, close) + 50,
        low: Math.min(open, close) - 40,
        close,
        volume,
        quoteVolume: close * volume,
        trades: 42,
        takerBuyVolume: close >= open ? volume * 0.65 : volume * 0.35,
        takerSellVolume: close >= open ? volume * 0.35 : volume * 0.65,
        delta: close >= open ? volume * 0.3 : -volume * 0.3,
    };
}

function makeTrade(
    id: number,
    timestampMs: number,
    price: number,
    quantityBtc: number,
    aggressor: 'BUY' | 'SELL',
): ClassifiedTradeV1 {
    return {
        schemaVersion: 1,
        venue: 'BINANCE_PERP',
        symbol: 'BTCUSDT',
        aggregateTradeId: id,
        firstTradeId: id,
        lastTradeId: id,
        eventTime: timestampMs,
        tradeTime: timestampMs,
        price,
        quantityBtc,
        notionalUsd: price * quantityBtc,
        aggressor,
        buyerIsMaker: aggressor === 'SELL',
    };
}

describe('Historical causal replay engine', () => {
    const base1mBars: BinanceMarketBar[] = [
        make1mBar(0, 97000, 97050, 12), // 10:00
        make1mBar(1, 97050, 97090, 14), // 10:01
        make1mBar(2, 97090, 97120, 11), // 10:02
        make1mBar(3, 97120, 97140, 13), // 10:03
        make1mBar(4, 97140, 97180, 16), // 10:04 (completes 10:00 5m bar)
        make1mBar(5, 97180, 97210, 15), // 10:05
        make1mBar(6, 97210, 97240, 18), // 10:06
        // 10:07 has dramatic future wick/close in full bar data that MUST NOT leak at 10:07:00
        make1mBar(7, 97240, 97999, 250),
        make1mBar(8, 97999, 98200, 300),
    ];

    it('enforces zero future lookahead at candle open timestamps and builds strictly from causal trades', () => {
        const cursorOpen1007 = Date.UTC(2025, 0, 15, 10, 7, 0);
        const mid1007Trades: ClassifiedTradeV1[] = [
            makeTrade(1, cursorOpen1007 + 12_000, 97260, 2, 'BUY'),
            makeTrade(2, cursorOpen1007 + 28_000, 97235, 1.5, 'SELL'),
            makeTrade(3, cursorOpen1007 + 45_000, 97999, 240, 'BUY'),
        ];

        // At exact open 10:07:00 UTC -> no trade <= cursorTimeMs in 10:07 bucket
        const barsAtOpen = buildCausalCandlesAtCursor({
            base1mBars,
            trades: mid1007Trades,
            timeframe: '1m',
            cursorTimeMs: cursorOpen1007,
            precisionMode: 'TRADE',
        });
        const open1007 = barsAtOpen.find((b) => b.time === JAN_15_2025_10_00_SEC + 7 * 60)!;
        expect(open1007.open).toBe(97240);
        expect(open1007.high).toBe(97240);
        expect(open1007.low).toBe(97240);
        expect(open1007.close).toBe(97240);
        expect(open1007.volume).toBe(0);
        expect(barsAtOpen.find((b) => b.time === JAN_15_2025_10_00_SEC + 8 * 60)).toBeUndefined();

        // Advance 30s inside 10:07 -> sees trades #1 and #2, NOT #3 (+45s) or final close 97999
        const barsMid = buildCausalCandlesAtCursor({
            base1mBars,
            trades: mid1007Trades,
            timeframe: '1m',
            cursorTimeMs: cursorOpen1007 + 30_000,
            precisionMode: 'TRADE',
        });
        const mid1007 = barsMid.find((b) => b.time === JAN_15_2025_10_00_SEC + 7 * 60)!;
        expect(mid1007.high).toBe(97260);
        expect(mid1007.low).toBe(97235);
        expect(mid1007.close).toBe(97235);
        expect(mid1007.volume).toBeCloseTo(3.5, 6);
        expect(mid1007.delta).toBeCloseTo(0.5, 6);
    });

    it('preserves exact cursorTimeMs across 1m, 5m, and 15m timeframe switches and reveals partial bars identically', () => {
        const cursorMs = Date.UTC(2025, 0, 15, 10, 7, 15);
        const trades = [
            makeTrade(10, Date.UTC(2025, 0, 15, 10, 7, 10), 97270, 4, 'BUY'),
        ];

        const bars5m = buildCausalCandlesAtCursor({
            base1mBars,
            trades,
            timeframe: '5m',
            cursorTimeMs: cursorMs,
            precisionMode: 'TRADE',
        });
        expect(bars5m).toHaveLength(2);
        // 10:05 5m bar contains completed 10:05 + 10:06 + 1 trade in 10:07
        expect(bars5m[1].time).toBe(JAN_15_2025_10_00_SEC + 5 * 60);
        expect(bars5m[1].close).toBe(97270);
        expect(bars5m[1].high).toBe(Math.max(base1mBars[5].high, base1mBars[6].high, 97270));
        expect(bars5m[1].volume).toBeCloseTo(15 + 18 + 4, 6);

        const bars15m = buildCausalCandlesAtCursor({
            base1mBars,
            trades,
            timeframe: '15m',
            cursorTimeMs: cursorMs,
            precisionMode: 'TRADE',
        });
        expect(bars15m).toHaveLength(1);
        expect(bars15m[0].time).toBe(JAN_15_2025_10_00_SEC);
        expect(bars15m[0].close).toBe(97270);
        expect(bars15m[0].volume).toBeCloseTo(12 + 14 + 11 + 13 + 16 + 15 + 18 + 4, 6);
    });

    it('produces identical causal snapshots at 1x vs 10x replay clock speeds and discloses coverage honestly', () => {
        const t0 = Date.UTC(2025, 0, 15, 10, 5, 0);
        const targetCursor = Date.UTC(2025, 0, 15, 10, 7, 20);
        const dataset = {
            datasetId: 'jan-15-2025-deterministic',
            symbol: 'BTCUSDT',
            startTimeMs: t0,
            endTimeMs: Date.UTC(2025, 0, 15, 10, 9, 0),
            candles: base1mBars.map((b) => ({
                time: b.time,
                open: b.open,
                high: b.high,
                low: b.low,
                close: b.close,
                volume: b.volume,
                buyVolume: b.takerBuyVolume,
                sellVolume: b.takerSellVolume,
                delta: b.delta,
            })),
            trades: [
                { id: 't1', timestamp: Date.UTC(2025, 0, 15, 10, 7, 10), price: 97255, size: 1.2, side: 'BUY' as const },
                { id: 't2', timestamp: Date.UTC(2025, 0, 15, 10, 7, 45), price: 97888, size: 5.0, side: 'BUY' as const },
            ],
        };

        const clock1x = new ReplayClockEngine(dataset, t0, { strictCausal: true, intervalSec: 60 });
        clock1x.setSpeed(1);
        clock1x.stepByMs(targetCursor - t0);

        const clock10x = new ReplayClockEngine(dataset, t0, { strictCausal: true, intervalSec: 60 });
        clock10x.setSpeed(10);
        clock10x.stepByMs(targetCursor - t0);

        const s1 = clock1x.getSnapshot();
        const s10 = clock10x.getSnapshot();
        expect(s1.deterministicRunHash).toBe(s10.deterministicRunHash);
        expect(s1.visibleCandles.at(-1)?.close).toBe(97255);

        const coverage = buildReplayFeedCoverage({
            venue: 'BINANCE_PERP',
            base1mBars,
            trades: [],
            tradeWindowStartMs: null,
            tradeWindowEndMs: null,
            precisionMode: 'BAR_ONLY',
        });
        expect(coverage.depthAvailable).toBe(false);
        expect(coverage.optionsAvailable).toBe(false);
        expect(coverage.precisionMode).toBe('BAR_ONLY');
    });

    it('scales replay tick step cleanly across 1m, 5m, 15m, 1H, 4H, 1D without dropping cursor precision', () => {
        const s1m = getReplayStepMsForTimeframe('1m', 1, 'BAR_ONLY');
        const s15m = getReplayStepMsForTimeframe('15m', 1, 'BAR_ONLY');
        const s1h = getReplayStepMsForTimeframe('1H', 1, 'BAR_ONLY');
        const s4h = getReplayStepMsForTimeframe('4H', 1, 'BAR_ONLY');
        const s1d = getReplayStepMsForTimeframe('1D', 1, 'BAR_ONLY');
        expect(s1m).toBe(60_000);
        expect(s15m).toBeGreaterThan(s1m);
        expect(s1h).toBeGreaterThan(s15m);
        expect(s4h).toBeGreaterThan(s1h);
        expect(s1d).toBeGreaterThan(s4h);
        expect(getReplayStepMsForTimeframe('1H', 4, 'TRADE')).toBe(720_000);
    });
});
