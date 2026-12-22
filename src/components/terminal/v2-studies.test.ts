import { expect, test } from 'vitest';
import { tdi } from './Momentum';
import { footprintDensity, projectFootprintBarsToChart } from './CandleFootprintCanvasOverlay';
import { readLiquidation, recordLiquidation } from '../../lib/orderflow/observed-liquidations';
import { replayFootprint } from '../../lib/orderflow/replay-footprint';
import type { ClassifiedTradeV1 } from '../../lib/orderflow/contracts';

test('TDI wicks use prior RSI state and leave every original close and band intact', () => {
    const bars = Array.from({ length: 100 }, (_, i) => ({
        time: i,
        open: 300 + Math.sin(i),
        high: 305,
        low: 295,
        close: 300 + Math.cos(i),
    }));
    const rows = tdi(bars);
    const baseline = tdi(bars.map(({ time, close }) => ({ time, close })));
    expect(rows[13].candle).toBeUndefined();
    for (let i = 14; i < bars.length; i++) {
        const c = rows[i].candle!;
        expect(c.close).toBe(baseline[i].v[0]);
        expect(rows[i].v).toEqual(baseline[i].v);
        expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
        expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
        expect(c.high).toBe(tdi([...bars.slice(0, i), { ...bars[i], close: bars[i].high }])[i].v[0]);
    }
});

test('forced orders are classified by position, deduplicated and sized by executed quantity', () => {
    const o = { s: 'BTCUSDT', S: 'SELL', z: '0.5', q: '8', ap: '80000', T: 123 };
    const row = readLiquidation({ e: 'forceOrder', o })!;
    expect(row).toMatchObject({ side: 'Long', usd: 40000 });
    expect(readLiquidation({ e: 'forceOrder', o: { ...o, S: 'BUY' } })?.side).toBe('Short');
    expect(readLiquidation({ e: 'aggTrade', o })).toBeNull();
    for (const bad of [{ s: 'ETHUSDT' }, { st: 'CM' }, { z: '0' }, { ap: 'bad' }, { S: 'invalid' }]) {
        expect(readLiquidation({ e: 'forceOrder', o: { ...o, ...bad } })).toBeNull();
    }
    expect(recordLiquidation([row], row)).toHaveLength(1);
    expect(recordLiquidation(Array(500).fill(row), { ...row, id: 'next' })).toHaveLength(500);
});

const start = 1800000000000;
function trade(id: number, price: number, sell: boolean): ClassifiedTradeV1 {
    return {
        schemaVersion: 1,
        venue: 'BINANCE_PERP',
        symbol: 'BTCUSDT',
        aggregateTradeId: id,
        firstTradeId: id,
        lastTradeId: id,
        eventTime: start + id,
        tradeTime: start + id,
        price,
        quantityBtc: 1,
        notionalUsd: price,
        aggressor: sell ? 'SELL' : 'BUY',
        buyerIsMaker: sell,
    };
}

test('trade replay respects cursor, venue and gaps, zoom preserves bid and ask totals', () => {
    const tape = [trade(1, 80001, true), trade(2, 80012, false), trade(3, 80013, false), trade(5, 80061, true)];
    expect(replayFootprint(tape, start, 'BINANCE_PERP', '1m')).toBeNull();
    expect(replayFootprint(tape, start + 3, 'BINANCE_SPOT', '1m')).toBeNull();
    const snapshot = replayFootprint(tape, start + 3, 'BINANCE_PERP', '1m')!;
    expect(snapshot.coverage.dataMode).toBe('REPLAY');
    expect(replayFootprint(tape, start + 5, 'BINANCE_PERP', '1m')!.coverage.gapCount).toBe(1);
    for (const [barSpacing, mode] of [
        [8, 'OVERVIEW'],
        [45, 'COMPACT'],
        [110, 'DETAILED'],
    ] as const) {
        const [bar] = projectFootprintBarsToChart(snapshot.footprintBars, {
            width: 800,
            height: 500,
            timeframeSeconds: 60,
            barSpacing,
            timeToX: () => 50,
            priceToY: (p) => 200 - (p - 80000) * 0.15,
        });
        expect(footprintDensity(bar.columnWidth)).toBe(mode);
        expect(bar.cells.reduce((sum, c) => sum + c.buyVolumeBtc, 0)).toBe(2);
        expect(bar.cells.reduce((sum, c) => sum + c.sellVolumeBtc, 0)).toBe(1);
        expect(bar.cells.every((c) => c.yBottom - c.yTop >= 13)).toBe(true);
    }
});
