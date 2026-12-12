import type { ClassifiedTradeV1 as Trade } from './contracts';
import type { RawDepthTopBookSnapshot as Book } from '../binance/liquidity-worker-protocol';
export type Candle = {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    takerBuyVolume?: number;
};
export function continuous(t: readonly Trade[]) {
    return (
        t.length > 0 &&
        t.every(
            (x, i) =>
                !i ||
                (x.venue === t[i - 1].venue &&
                    x.aggregateTradeId === t[i - 1].aggregateTradeId + 1 &&
                    x.tradeTime >= t[i - 1].tradeTime),
        )
    );
}
export function printBar(t: readonly Trade[], bar: Candle, step: number, now: number, tick: number, min: number) {
    const from = bar.time * 1000,
        end = from + step * 1000;
    const tape = t.filter((x) => x.tradeTime >= from && x.tradeTime < end && x.tradeTime <= now);
    const bins = new Map<
        number,
        { price: number; bid: number; ask: number; buy: boolean; sell: boolean; stack: boolean }
    >();
    let volume = 0,
        buy = 0,
        delta = 0,
        low = 0,
        high = 0;
    for (const x of tape) {
        const k = Math.floor(x.price / tick + 1e-9) * tick;
        const b = bins.get(k) ?? { price: k, bid: 0, ask: 0, buy: false, sell: false, stack: false };
        volume += x.quantityBtc;
        if (x.aggressor === 'BUY') {
            buy += x.quantityBtc;
            b.ask += x.notionalUsd;
            delta += x.notionalUsd;
        } else {
            b.bid += x.notionalUsd;
            delta -= x.notionalUsd;
        }
        low = Math.min(low, delta);
        high = Math.max(high, delta);
        bins.set(k, b);
    }
    const rows = [...bins.values()].sort((a, b) => a.price - b.price);
    const complete =
        now >= end &&
        continuous(tape) &&
        Math.abs(volume - bar.volume) < 1e-7 &&
        bar.takerBuyVolume != null &&
        Math.abs(buy - bar.takerBuyVolume) < 1e-7;
    const qualifies = (a: number, b: number) => b > 0 && a >= Math.max(min, 3 * b) && a - b >= 25000;
    if (complete)
        for (const r of rows) {
            r.buy = qualifies(r.ask, bins.get(r.price - tick)?.bid ?? 0);
            r.sell = qualifies(r.bid, bins.get(r.price + tick)?.ask ?? 0);
            for (const k of ['buy', 'sell'] as const) {
                const group = [r, bins.get(r.price - tick), bins.get(r.price - 2 * tick)];
                if (group.every((x) => x?.[k])) for (const x of group) x!.stack = true;
            }
        }
    const poc = rows.slice().sort((a, b) => b.ask + b.bid - a.ask - a.bid)[0]?.price;
    const unfinished = (p: number) => {
        const r = bins.get(Math.floor(p / tick + 1e-9) * tick);
        return complete && !!r && r.ask > 0 && r.bid > 0;
    };
    return {
        rows,
        poc,
        volume,
        buy,
        delta,
        low,
        high,
        complete,
        unfinishedHigh: unfinished(bar.high),
        unfinishedLow: unfinished(bar.low),
        count: tape.length,
    };
}
export function clusters(t: readonly Trade[], ms: number) {
    const bins = new Map<string, { time: number; side: string; usd: number; btc: number; prints: Trade[] }>();
    for (const x of t) {
        const time = Math.floor(x.tradeTime / ms) * ms,
            key = x.venue + time + x.aggressor;
        const row = bins.get(key) ?? { time, side: x.aggressor, usd: 0, btc: 0, prints: [] as Trade[] };
        row.usd += x.notionalUsd;
        row.btc += x.quantityBtc;
        row.prints.push(x);
        bins.set(key, row);
    }
    return [...bins.values()].map((b) => ({ ...b, price: b.usd / b.btc }));
}
export function tapeStats(t: readonly Trade[], now: number, anchor: number) {
    const session = Math.floor(now / 86400000) * 86400000;
    const all = t.filter((x) => x.tradeTime <= now);
    let start = all.length - 1;
    while (
        start > 0 &&
        all[start].aggregateTradeId === all[start - 1].aggregateTradeId + 1 &&
        all[start].venue === all[start - 1].venue &&
        all[start].tradeTime >= all[start - 1].tradeTime
    )
        start--;
    const rows = all.slice(Math.max(start, 0));
    const from = Math.max(rows[0]?.tradeTime ?? now, session, now - 310000);
    const base = rows.filter((x) => x.tradeTime >= from && x.tradeTime < now - 10000);
    const recent = rows.filter((x) => x.tradeTime >= now - 10000);
    const sum = (a: Trade[]) => a.reduce((n, x) => n + x.notionalUsd, 0);
    const signed = (a: Trade[]) => a.reduce((n, x) => n + x.notionalUsd * (x.aggressor === 'BUY' ? 1 : -1), 0);
    const sec = (now - 10000 - from) / 1000;
    const anchored = rows.filter((x) => x.tradeTime >= anchor);
    const usd = sum(recent);
    return {
        rows,
        rate: recent.length / 10,
        usdRate: usd / 10,
        baseRate: sec >= 30 ? base.length / sec : null,
        baseUsd: sec >= 30 ? sum(base) / sec : null,
        seconds: sec,
        delta: signed(recent),
        cvd: signed(anchored),
        covered: !!rows.length && rows[0].tradeTime <= anchor,
        full: !!rows.length && rows[0].tradeTime <= now - 10000,
        impact: recent.length >= 20 && usd >= 100000 ? (1e6 * (recent.at(-1)!.price - recent[0].price)) / usd : null,
    };
}
export function depthStep(a: Book | null, b: Book, tape: readonly Trade[], healthy: boolean) {
    const compare =
        a &&
        a.venue === b.venue &&
        b.lastUpdateId > a.lastUpdateId &&
        b.eventTime >= a.eventTime &&
        b.eventTime - a.eventTime <= 3500
            ? a
            : null;
    const trades =
        compare &&
        healthy &&
        continuous(tape) &&
        tape[0].venue === b.venue &&
        tape.length &&
        tape[0].tradeTime <= compare.eventTime &&
        tape.at(-1)!.tradeTime >= b.eventTime
            ? tape.filter((x) => x.tradeTime > compare.eventTime && x.tradeTime <= b.eventTime && x.venue === b.venue)
            : null;
    const rows = (['bids', 'asks'] as const).flatMap((side) => {
        const prior = new Map(compare?.[side].map((x) => [x.price, x.quantity]));
        const next = new Map(b[side].map((x) => [x.price, x.quantity]));
        const prices = [...new Set([...prior.keys(), ...next.keys()])];
        const inside = (book: Book, p: number) =>
            side === 'bids' ? p >= (book.bids.at(-1)?.price ?? Infinity) : p <= (book.asks.at(-1)?.price ?? -Infinity);
        const executions = new Map<number, number>();
        for (const x of trades ?? [])
            if ((side === 'bids') === (x.aggressor === 'SELL'))
                executions.set(x.price, (executions.get(x.price) ?? 0) + x.notionalUsd);
        return prices.map((price) => {
            const rest = (next.get(price) ?? 0) * price;
            const change =
                compare && inside(compare, price) && inside(b, price) ? rest - (prior.get(price) ?? 0) * price : null;
            const executed = trades ? (executions.get(price) ?? 0) : null;
            return {
                price,
                side,
                rest,
                change,
                executed,
                refill: change != null && executed != null && executed > 0 && change + executed > 0 && rest > 0,
            };
        });
    });
    const total = (side: string) => rows.filter((r) => r.side === side).reduce((n, r) => n + r.rest, 0);
    const bid = total('bids'),
        ask = total('asks');
    return {
        at: b.eventTime,
        rows,
        bid,
        ask,
        imbalance: bid + ask ? (bid - ask) / (bid + ask) : null,
        continuous: !!compare,
        sweep:
            trades &&
            (['bids', 'asks'] as const).find(
                (s) => rows.filter((r) => r.side === s && r.executed && r.change != null && r.change < 0).length >= 3,
            ),
    };
}

// A split session or mid-candle subscription must not produce a confirmed imbalance.
export function matchesCandle(cells:readonly {buyVolumeBtc:number;sellVolumeBtc:number}[],bar:Candle|undefined) {
    if(!bar||bar.takerBuyVolume==null||!cells.length)return false;
    let buy=0,sell=0;
    for(const c of cells){buy+=c.buyVolumeBtc;sell+=c.sellVolumeBtc}
    return Math.abs(buy-bar.takerBuyVolume)<1e-7&&Math.abs(buy+sell-bar.volume)<1e-7;
}
