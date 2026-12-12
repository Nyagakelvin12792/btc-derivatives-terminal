import type { Candle } from './desk-metrics';
import type { ClassifiedTradeV1 as Trade } from './contracts';
export type Level = { id: string; price: number; label: string; bandLow?: number; bandHigh?: number };
export type Context = {
    observed?: number | null;
    driftAt?: number | null;
    drift: number | null;
    skew: number | null;
    liquidity: number | null;
    expiry: string;
};
export type Phase =
    | 'Approach'
    | 'Touch'
    | 'Sweep'
    | 'Hold'
    | 'Reclaim'
    | 'Acceptance'
    | 'Invalidated'
    | 'Gap'
    | 'Expired'
    | 'Moved'
    | 'Feed lost'
    | 'Recovered';
export type Visit = {
    id: string;
    level: Level;
    low: number;
    high: number;
    from: number;
    started: number;
    touch?: number;
    phase: Phase;
    entry: Context;
    volume: number;
    delta: number;
    extreme: number;
    lastPrice: number;
    count: number;
    closes: number;
    lastClose: number;
    recent: number;
    bucket: number;
    retests: number;
    inside: boolean;
    prior: number;
    window: number;
    baseline: number | null;
    asOf?: number;
};
export type EventRow = {
    id: string;
    at: number;
    kind: Phase;
    level: Level;
    price: number;
    visit?: Visit;
    context: Context;
    note: string;
    closed: boolean;
    tdi: string;
    alert?: string;
};
export type Frame = {
    at: number;
    levels: Level[];
    context: Context;
    trades: readonly Trade[];
    healthy: boolean;
    gap: number;
    price: number;
    closed?: Candle;
    end: number;
    baseline: number | null;
    tdi: string;
    tf: string;
    step?: number;
    proximity: number;
};
export type Tracker = {
    active: Map<string, Visit>;
    levels: Map<string, Level>;
    time: number;
    lastId?: number;
    healthy?: boolean;
    gap?: number;
    lastPrice?: number;
    lastClose: number;
    cool: Map<string, number>;
};
export const tracker = (): Tracker => ({
    active: new Map(),
    levels: new Map(),
    time: 0,
    lastClose: 0,
    cool: new Map(),
});
export function divergence(bars: readonly Candle[], line: readonly number[], step: number) {
    const i = bars.length - 3;
    if (i < 5 || line.length !== bars.length) return null;
    for (const key of ['low', 'high'] as const) {
        const sign = key === 'low' ? 1 : -1;
        const pivot = (j: number) =>
            Number.isFinite(line[j]) && [-2, -1, 1, 2].every((k) => sign * (bars[j + k][key] - bars[j][key]) > 0);
        if (!pivot(i)) continue;
        for (let j = i - 3; j >= Math.max(2, i - 60); j--) {
            if (!pivot(j)) continue;
            if (bars.slice(j - 2).some((b, n, a) => n && b.time - a[n - 1].time !== step)) break;
            if (sign * (bars[i][key] - bars[j][key]) < 0 && sign * (line[i] - line[j]) > 0)
                return {
                    side: key === 'low' ? 'Bullish' : 'Bearish',
                    pivot: bars[i].time,
                    confirmed: bars[i + 2].time + step,
                };
            break;
        }
    }
    return null;
}
export function reading(v: Visit) {
    const adverse = -v.from * v.delta;
    const stalled = v.from * (v.lastPrice - v.level.price) >= -(v.high - v.low) / 2;
    if (v.count < 10 || !v.baseline || v.volume < 10000) return 'Insufficient observed tape';
    if (
        stalled &&
        adverse > v.volume * 0.45 &&
        v.volume > v.baseline * 1.5 * Math.max(1, ((v.asOf ?? v.window) - (v.touch ?? v.started)) / 1000)
    )
        return 'Possible absorption';
    if (
        stalled &&
        v.prior > v.baseline * 5 &&
        v.recent > 0 &&
        v.recent < v.prior * 0.4 &&
        v.window - (v.touch ?? v.started) >= 10000
    )
        return 'Possible exhaustion';
    return adverse > 0 ? 'Aggression against a hold' : 'Mixed or supportive tape';
}
export function advanceDesk(s: Tracker, f: Frame): EventRow[] {
    const events: EventRow[] = [];
    if (f.at <= s.time) return events;
    // Resolve the old candle before processing prints at or after its exclusive end.
    if (
        f.closed &&
        f.end > s.time &&
        f.end <= f.at &&
        f.at - s.time <= 10000 &&
        f.trades.some((t) => t.tradeTime >= f.end)
    ) {
        const before = advanceDesk(s, { ...f, at: f.end, trades: f.trades.filter((t) => t.tradeTime < f.end) });
        return f.at === f.end ? before : before.concat(advanceDesk(s, { ...f, closed: undefined, end: 0 }));
    }
    const levels = new Map(f.levels.map((l) => [l.id, l]));
    const add = (kind: Phase, l: Level, price: number, note: string, v?: Visit, closed = false) => {
        events.push({
            id: [f.tf, l.id, kind, f.at, v?.started].join('|'),
            kind,
            at: f.at,
            level: { ...l },
            price,
            note,
            closed,
            visit: v ? { ...v } : undefined,
            context: { ...f.context },
            tdi: f.tdi,
        });
    };
    const feed = { id: 'feed', label: 'Trade tape', price: f.price };
    const fresh = f.trades.filter((t) => t.tradeTime <= f.at && t.aggregateTradeId > (s.lastId ?? -1));
    const broken =
        s.time > 0 &&
        (f.at - s.time > 10000 ||
            s.gap !== f.gap ||
            fresh.some(
                (x, i) =>
                    x.aggregateTradeId !==
                    (i ? fresh[i - 1].aggregateTradeId : (s.lastId ?? x.aggregateTradeId - 1)) + 1,
            ));
    if (broken && s.healthy && f.healthy)
        add('Feed lost', feed, f.price, 'Continuity break. Waiting for fresh evidence.');
    if (s.healthy !== undefined && s.healthy !== f.healthy && (!broken || !f.healthy))
        add(f.healthy ? 'Recovered' : 'Feed lost', feed, f.price, 'Tape health changed');
    if (!f.healthy || broken) {
        for (const v of s.active.values()) add('Gap', v.level, v.lastPrice, 'Continuity lost. Visit closed.', v);
        s.active.clear();
    }
    if (!broken && s.healthy && f.healthy) {
        for (const l of f.levels) {
            const old = s.levels.get(l.id);
            if (old && old.price !== l.price && l.id.startsWith('options-') && s.levels.has(l.id))
                add('Moved', l, f.price, 'Previous strike ' + old.price);
        }
    }
    // Use only levels known BEFORE the trade batch. Freeze the zone on approach.
    if (s.healthy && f.healthy && !broken) {
        for (const l of s.levels.values()) {
            if (!levels.has(l.id) || s.active.has(l.id) || (s.cool.get(l.id) ?? 0) > f.at) continue;
            const pad = (l.price * f.proximity) / 10000,
                low = l.bandLow ?? l.price - pad,
                high = l.bandHigh ?? l.price + pad;
            const first = fresh.find(
                (t) => t.tradeTime >= s.time && t.price >= low - 2 * pad && t.price <= high + 2 * pad,
            );
            if (!first) continue;
            const v: Visit = {
                id: l.id,
                level: { ...l },
                low,
                high,
                from: (s.lastPrice ?? first.price) >= l.price ? 1 : -1,
                started: first.tradeTime,
                phase: 'Approach',
                entry: f.context,
                volume: 0,
                delta: 0,
                extreme: first.price,
                lastPrice: first.price,
                count: 0,
                closes: 0,
                lastClose: 0,
                prior: 0,
                recent: 0,
                bucket: 0,
                retests: 0,
                inside: false,
                window: first.tradeTime,
                baseline: f.baseline,
            };
            s.active.set(l.id, v);
            add('Approach', l, first.price, 'Entered watch distance', v);
        }
        for (const v of s.active.values()) {
            const finish = (kind: Phase, msg: string, closed = false) => {
                v.phase = kind;
                add(kind, v.level, closed ? f.closed!.close : v.lastPrice, msg, v, closed);
                s.active.delete(v.id);
                s.cool.set(v.id, f.at + 60000);
            };
            if (!levels.has(v.id)) {
                finish('Gap', 'Source level unavailable');
                continue;
            }
            if (f.at - v.started > Math.max(3600000, (f.step ?? 0) * 4000)) {
                finish('Expired', 'Observation timed out');
                continue;
            }
            const side = (p: number) => (p > v.high ? v.from : p < v.low ? -v.from : 0);
            for (const t of fresh) {
                if (t.tradeTime < v.started) continue;
                v.lastPrice = t.price;
                v.asOf = t.tradeTime;
                const firstTouch = !v.touch;
                if (!v.touch) {
                    if (side(t.price) !== 0) continue;
                    v.touch = t.tradeTime;
                    v.entry = { ...f.context };
                    v.phase = 'Touch';
                    v.extreme = t.price;
                    v.window = t.tradeTime;
                }
                while (t.tradeTime - v.window >= 5000) {
                    v.prior = v.recent;
                    v.recent = v.bucket;
                    v.bucket = 0;
                    v.window += 5000;
                }
                v.volume += t.notionalUsd;
                v.bucket += t.notionalUsd;
                v.delta += (t.aggressor === 'BUY' ? 1 : -1) * t.notionalUsd;
                v.count++;
                v.extreme = v.from > 0 ? Math.min(v.extreme, t.price) : Math.max(v.extreme, t.price);
                if (!firstTouch && !v.inside && side(t.price) === 0) v.retests++;
                v.inside = side(t.price) === 0;
                if (firstTouch) add('Touch', v.level, t.price, 'First observed print in zone', v);
                if (v.phase === 'Touch' && side(t.price) < 0) {
                    v.phase = 'Sweep';
                    add('Sweep', v.level, t.price, 'Printed beyond the far edge', v);
                }
            }
            if (!v.touch && Math.abs(v.lastPrice - v.level.price) > 3 * (v.high - v.low)) {
                finish('Expired', 'Departed before a touch');
                continue;
            }
            if (!v.touch || !f.closed || f.end <= v.touch || f.end <= s.lastClose || f.end > f.at) continue;
            // A delayed close cannot confirm a sweep first observed after that bar.
            if ((v.asOf ?? 0) >= f.end) continue;
            const close = side(f.closed.close);
            if (v.phase === 'Reclaim' || v.phase === 'Hold') {
                if (close < 0) finish('Invalidated', 'Closed through the opposite edge', true);
                else if (close > 0) {
                    s.active.delete(v.id);
                    s.cool.set(v.id, f.at + 60000);
                }
                continue;
            }
            v.closes = close < 0 ? v.closes + 1 : 0;
            if (v.closes >= 2) finish('Acceptance', 'Two closes beyond the zone', true);
            else if (close > 0) {
                v.phase = v.phase === 'Sweep' ? 'Reclaim' : 'Hold';
                add(v.phase, v.level, f.closed.close, reading(v), v, true);
            }
        }
    }
    s.levels = levels;
    s.time = f.at;
    s.healthy = f.healthy && !broken;
    s.gap = f.gap;
    if (f.end <= f.at) s.lastClose = Math.max(s.lastClose, f.end);
    s.lastId = fresh.at(-1)?.aggregateTradeId ?? s.lastId;
    s.lastPrice = fresh.at(-1)?.price ?? f.price;
    return events;
}
export type Rule = {
    id: string;
    level: string;
    label: string;
    tf: string;
    first: Phase | 'Any';
    then: Phase;
    close: boolean;
    condition: 'Any' | 'Delta +' | 'Delta −' | 'Drift rising' | 'TDI';
    cooldown: number;
    expiry: number;
    created: number;
    armed?: Record<string, number>;
    last?: number;
    seen?: string;
};
export function evaluateRule(rule: Rule, event: EventRow, tf: string) {
    if (
        event.at < rule.created ||
        rule.expiry <= event.at ||
        rule.tf !== tf ||
        rule.seen === event.id ||
        (rule.level !== '*' && rule.level !== event.level.id)
    )
        return false;
    rule.seen = event.id;
    if (rule.first !== 'Any' && rule.first === event.kind) {
        rule.armed = { ...rule.armed, [event.level.id]: event.visit?.started ?? event.at };
        return false;
    }
    if (
        event.kind !== rule.then ||
        (rule.close && !event.closed) ||
        (rule.first !== 'Any' && (!event.visit || rule.armed?.[event.level.id] !== event.visit.started))
    )
        return false;
    const v = event.visit;
    const ok =
        rule.condition === 'Any' ||
        (rule.condition === 'TDI' && !!event.tdi) ||
        (v &&
            ((rule.condition === 'Delta +' && v.delta > 0) ||
                (rule.condition === 'Delta −' && v.delta < 0) ||
                (rule.condition === 'Drift rising' &&
                    event.context.drift != null &&
                    v.entry.drift != null &&
                    event.context.drift > v.entry.drift)));
    if (!ok || (rule.last != null && (event.at === rule.last || event.at - rule.last < rule.cooldown))) return false;
    rule.last = event.at;
    if (rule.armed) delete rule.armed[event.level.id];
    return true;
}
