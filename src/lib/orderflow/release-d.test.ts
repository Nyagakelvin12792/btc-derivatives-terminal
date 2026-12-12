import { describe, it, expect } from 'vitest';
import { clusters, depthStep, tapeStats, printBar } from './desk-metrics';
import { advanceDesk, tracker, divergence, evaluateRule, reading, type Frame, type Rule } from './level-desk';
import type { ClassifiedTradeV1 as Trade } from './contracts';
const t = 1700000000000;
const trade = (id: number, price: number, ms = id * 10, side = 'SELL', qty = 1) =>
    ({
        venue: 'BINANCE_PERP',
        price,
        quantityBtc: qty,
        notionalUsd: qty * price,
        tradeTime: t + ms,
        aggregateTradeId: id,
        aggressor: side,
    }) as Trade;
const bar = { time: t / 1000, open: 100, low: 100, high: 103, close: 101, volume: 1804, takerBuyVolume: 1800 };
describe('Recorded tape', () => {
    const tape = [
        trade(1, 100),
        trade(2, 101),
        trade(3, 101, 30, 'BUY', 600),
        trade(4, 102),
        trade(5, 102, 50, 'BUY', 600),
        trade(6, 103),
        trade(7, 103, 70, 'BUY', 600),
    ];
    it('matches both candle totals, separates sides and stacks only adjacent bins', () => {
        const x = printBar(tape, bar, 60, t + 60000, 1, 50000);
        expect(x.complete).toBe(true);
        expect(x.rows.filter((r) => r.stack)).toHaveLength(3);
        expect(x.poc).toBe(103);
        expect(x.unfinishedHigh).toBe(true);
        expect(x.unfinishedLow).toBe(false);
        expect(x.low).toBe(-201);
        expect(x.high).toBe(x.delta);
        expect(printBar(tape, bar, 60, t + 60000, 1, 80000).rows.some((x) => x.stack)).toBe(false);
    });
    it('blocks forming, gapped or unreconciled evidence', () => {
        for (const x of [
            printBar(tape, bar, 60, t + 500, 1, 1),
            printBar(tape, { ...bar, takerBuyVolume: 1799 }, 60, t + 60000, 1, 1),
            printBar(tape.slice(1), bar, 60, t + 60000, 1, 1),
            printBar([...tape.slice(0, -1), { ...tape[6], aggregateTradeId: 8 }], bar, 60, t + 60000, 1, 1),
        ]) {
            expect(x.complete).toBe(false);
            expect(x.rows.some((r) => r.sell || r.buy)).toBe(false);
        }
    });
    it('preserves BTC and USD across side, time and venue grouping', () => {
        const all = [...tape, { ...trade(8, 100), venue: 'BINANCE_SPOT' as const }, trade(9, 101, 1500)];
        const groups = clusters(all, 1000);
        expect(groups).toHaveLength(4);
        expect(groups.reduce((n, g) => n + g.btc, 0)).toBe(1806);
        expect(groups.reduce((n, g) => n + g.usd, 0)).toBe(all.reduce((n, g) => n + g.notionalUsd, 0));
    });
    it('resets the CVD after loss and suppresses sparse impact', () => {
        const a = Array.from({ length: 101 }, (_, i) => trade(i, 50000 + i, i * 500));
        const x = tapeStats(a, t + 50000, t + 49000);
        expect(x.cvd).toBe(-150297);
        expect(x.impact).toBeGreaterThan(0);
        expect(x.baseRate).toBe(2);
        const y = tapeStats([...a, trade(105, 9, 50001)], t + 50002, t);
        expect(y.covered).toBe(false);
        expect(y.cvd).toBe(-9);
        expect(y.impact).toBeNull();
        expect(y.baseRate).toBeNull();
    });
    it('distinguishes visible removal from prints and avoids linking across downtime', () => {
        const book = (id: number, q: number) =>
            ({
                venue: 'BINANCE_PERP',
                lastUpdateId: id,
                eventTime: t + id * 1000,
                bids: [100, 99, 98].map((price) => ({ price, quantity: q })),
                asks: [{ price: 101, quantity: 2 }],
            }) as Parameters<typeof depthStep>[1];
        const a = book(1, 3),
            b = book(2, 2);
        const prints = [
            trade(1, 100, 950),
            trade(2, 100, 1100, 'SELL', 2),
            trade(3, 99, 1200),
            trade(4, 98, 1500),
            trade(5, 98, 2050),
        ];
        const x = depthStep(a, b, prints, true);
        expect(x.rows[0]).toMatchObject({ rest: 200, change: -100, executed: 200, refill: true });
        expect(x.sweep).toBe('bids');
        expect(depthStep(a, b, [prints[0], { ...prints[4], aggregateTradeId: 2 }], true).rows[0].executed).toBe(0);
        expect(depthStep(a, b, prints, false).rows[0].executed).toBeNull();
        expect(depthStep(a, book(9, 1), prints, true).rows[0].change).toBeNull();
        expect(depthStep(null, { ...b, bids: [], asks: [] }, [], false).imbalance).toBeNull();
    });
});
const level = { price: 100, label: 'Put wall', id: 'options-put-wall' };
const frame = (ms: number, extra: Partial<Frame> = {}): Frame => ({
    at: t + ms,
    price: 101,
    levels: [level],
    context: { drift: 10, skew: 2, liquidity: null, expiry: '1D' },
    gap: 0,
    healthy: true,
    tf: '1m',
    proximity: 2,
    trades: [],
    end: 0,
    tdi: '',
    baseline: 500,
    ...extra,
});
const rule = (): Rule => ({
    id: 'a',
    level: '*',
    label: 'All',
    first: 'Sweep',
    then: 'Reclaim',
    condition: 'Any',
    close: true,
    created: t,
    tf: '1m',
    cooldown: 60000,
    expiry: t + 5000,
});
function play(from = 1) {
    const s = tracker();
    advanceDesk(s, frame(0, { price: 100 + from }));
    const prints = Array.from({ length: 12 }, (_, i) =>
        trade(i + 1, i === 2 ? 100 - from : 100, 100 + i * 50, from > 0 ? 'SELL' : 'BUY', 50),
    );
    const events = advanceDesk(s, frame(900, { trades: prints }));
    return { s, events, prints };
}
describe('Causal visits', () => {
    it.each([1, -1])('plays through a sweep and one confirmed alert from side %s', (from) => {
        const { s, events, prints } = play(from);
        expect(events.map((e) => e.kind)).toEqual(['Approach', 'Touch', 'Sweep']);
        expect(events[1].visit?.count).toBe(1);
        const close = frame(1500, { trades: prints, end: t + 1500, closed: { ...bar, close: 100 + from } });
        const result = advanceDesk(s, close);
        expect(result[0]).toMatchObject({ kind: 'Reclaim', closed: true, note: 'Possible absorption' });
        expect(advanceDesk(s, close)).toEqual([]);
        const r = rule(),
            log = [...events, ...result, ...result];
        expect(log.filter((e) => evaluateRule(r, e, '1m'))).toHaveLength(1);
        expect(log.filter((e) => evaluateRule(rule(), e, '5m'))).toHaveLength(0);
        expect(advanceDesk(s, frame(2500, { end: t + 2500, closed: { ...bar, close: 100 - from } }))[0].kind).toBe(
            'Invalidated',
        );
    });
    it('never uses a sweep from the next candle for a reclaim', () => {
        const s = tracker();
        advanceDesk(s, frame(0));
        const out = advanceDesk(
            s,
            frame(1500, { trades: [trade(1, 100, 100), trade(2, 99, 1100)], closed: bar, end: t + 1000 }),
        );
        expect(out.map((e) => e.kind)).toEqual(['Approach', 'Touch', 'Hold']);
    });
    it('retains frozen levels on movement and stops confirmation after a gap', () => {
        const { s } = play();
        expect(advanceDesk(s, frame(1000, { levels: [{ ...level, price: 102 }] }))[0].kind).toBe('Moved');
        expect(s.active.get(level.id)?.level.price).toBe(100);
        expect(advanceDesk(s, frame(1500, { healthy: false, closed: bar, end: t + 1500 })).map((e) => e.kind)).toEqual([
            'Feed lost',
            'Gap',
        ]);
        expect(s.active.size).toBe(0);
        expect(advanceDesk(s, frame(1600))[0].kind).toBe('Recovered');
    });
    it('requires two through closes for acceptance and evidence for inference', () => {
        const { s, events } = play();
        expect(reading(events[2].visit!)).toContain('Insufficient');
        for (const ms of [1000, 2000])
            expect(
                advanceDesk(s, frame(ms, { closed: { ...bar, close: 99 }, end: t + ms })).map((e) => e.kind),
            ).toEqual(ms === 1000 ? [] : ['Acceptance']);
    });
    it('keeps separate sequences and respects cooldown, conditions and expiry', () => {
        const { s, events } = play();
        const [e] = advanceDesk(s, frame(1500, { closed: bar, end: t + 1500 }));
        const r = rule();
        evaluateRule(r, events[2], '1m');
        expect(evaluateRule(r, { ...e, id: 'other-event', level: { ...level, id: 'other' } }, '1m')).toBe(false);
        expect(evaluateRule(r, e, '1m')).toBe(true);
        for (const extra of [{ expiry: t + 500 }, { condition: 'Drift rising' as const }, { last: t + 800 }])
            expect(evaluateRule({ ...rule(), first: 'Any', ...extra }, e, '1m')).toBe(false);
    });
    it('requires both right-hand bars for divergence', () => {
        const b = [5, 4, 3, 4, 5, 2, 4, 6].map((low, i) => ({ ...bar, low, time: i * 60 }));
        const line = [50, 40, 20, 40, 50, 30, 40, 60];
        expect(divergence(b.slice(0, -1), line.slice(0, -1), 60)).toBeNull();
        expect(divergence(b, line, 60)).toEqual({ side: 'Bullish', pivot: 300, confirmed: 480 });
        expect(divergence(b.slice(1), line.slice(1), 60)).toBeNull();
    });
});

it('leaves missing footprint cells blank and rejects a mismatched buy side', async () => {
    const {buildSkeletonExecutionBars} = await import('../../components/terminal/LeftFootprintExecutionPane');
    const {matchesCandle} = await import('./desk-metrics');
    const empty = buildSkeletonExecutionBars([bar as Parameters<typeof buildSkeletonExecutionBars>[0][number]],1,60);
    expect(empty.executionBars[0]).toMatchObject({cells:[],source:'UNAVAILABLE'});
    expect(matchesCandle([{buyVolumeBtc:1800,sellVolumeBtc:4}],bar)).toBe(true);
    expect(matchesCandle([{buyVolumeBtc:1799,sellVolumeBtc:5}],bar)).toBe(false);
});
