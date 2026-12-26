import { motion, recordRanks, type RankSample } from './wall-motion';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import type { MarketVenue } from '../binance/types';
import type { BinanceMarketBar as Bar } from '../binance/types';
import type { IndependentRankingsResult } from './options-lab';
import { issue, windows, type Signals, type Predictions, type ResearchFit, type Defence } from './wall-research';
import type { BinanceDepthSnapshot } from '../binance/types';
import {
    decomposeGex,
    strikeMetrics,
    wallRead,
    type Frame,
    type Side,
    type Tape,
    type WallFlow,
} from './major-walls';
import { minute } from './wall-confluence';

export const models = ['A · Current', 'B · Delta', 'C · OI', 'D · Delta + OI', 'E · All'] as const;
export const horizons = windows;
export type Outcome = 'Hold' | 'Break' | 'Unresolved' | 'Missing' | 'Pending';
export type Wall = {
    side: Side;
    strike: number;
    strength: number;
    signals?: Signals;
    expiry: number;
    distance: number;
    volatility: number;
    flow: WallFlow | null;
    cvd: number;
    spot: number;
    close: number;
    pair: ReturnType<typeof strikeMetrics>;
    five: { call: number | null; put: number | null };
    baseline: number; // +1 hold, -1 break, 0 abstain
};
export type Forecast = Wall & {
    captured: number;
    forMinute: number;
    chainAt: number;
    probabilities: number[] | null;
    predictions?: Predictions;
};
export type Interaction = Forecast & {
    touchDelta: number | null;
    defence?: Defence;
    incompleteRetests?: boolean;
    checkpoint?: { at: number; visits: number; absorbed: number; inside: number };
    inside?: number;
    windows?: ({ inside: number; endedInside: boolean; high: number; low: number } | null)[];
    absorptionProxy: boolean | null;
    // Offsets from the touch. null means there was no verified in-band tape.
    retests?: { offset: number; absorption: boolean | null; replenishmentBtc?: number | null }[];
    outcomes: Outcome[];
    swept: boolean;
    reclaim: boolean;
    high: number;
    low: number;
    checked: number;
    first?: number;
    entry?: number;
    exits?: number[];
};
type Monitored = Pick<Wall, 'side' | 'strike' | 'expiry'>;
export type Book = {
    ranks?: RankSample[];
    research?: ResearchFit;
    depth?: Record<string, number>;
    monitored?: Monitored[];
    queue: Forecast[];
    events: Interaction[];
    last: number;
    blocked: Record<string, number>;
};
export const emptyBook = (): Book => ({ queue: [], events: [], last: 0, blocked: {} });
const approach = (side: Side, k: number, price: number) => ((side === 'call' ? 1 : -1) * (k - price)) / k;
const touches = (bar: Bar, k: number) => bar.high >= k * 0.999 && bar.low <= k * 1.001;
const near = (d: number) => d > 0.001 && d <= 0.003;
export function snapshot(
    frame: Frame,
    history: Frame[],
    rankings: IndependentRankingsResult,
    count: Record<Side, number>,
    spot: number,
    tape: NonNullable<Tape>,
    flows: WallFlow[] | null,
) {
    if (frame.scope === '0D') {
        history = history.filter(
            (f) =>
                f.scope === '0D' &&
                Object.values(f.levels).every(
                    (level) => Number(level.contracts) > f.at && Number(level.contracts) <= f.at + 86400000,
                ),
        );
    }
    const past = history.findLast(
        (f) => f.scope === frame.scope && frame.at - f.at >= 5 * minute && frame.at - f.at <= 6 * minute,
    );
    const volatility = Math.sqrt(
        tape.bars.slice(1).reduce((s, b, i) => s + Math.log(b.close / tape.bars[i].close) ** 2, 0),
    );
    const volume = tape.bars.reduce((sum, b) => sum + b.volume, 0);
    const recent = tape.bars.slice(-5).reduce((sum, b) => sum + b.volume, 0);
    const rows: Wall[] = [];
    for (const side of ['call', 'put'] as const) {
        const rank = rankings[side].grossSideGex;
        for (const { strike, value } of rank.ranked.slice(0, count[side])) {
            const pair = strikeMetrics(frame, history, strike),
                level = pair[side].level;
            if (!level || !(level.oi > 0 && value > 0 && rank.leader?.value)) continue;
            const change = (kind: Side) => {
                const a = past?.levels[kind + '/' + strike],
                    b = pair[kind].level;
                return a?.optionDelta != null && b?.optionDelta != null && a.contracts === b.contracts
                    ? b.optionDelta - a.optionDelta
                    : null;
            };
            // Never use prints from before the contract entered its last 24 hours.
            const inScope =
                frame.scope !== '0D' || level.expiries[0].expiry <= tape.bars[0].time * 1000 + 86400000;
            const flow = inScope ? (flows?.find((f) => f.strike === strike) ?? null) : null;
            const read = wallRead(side, strike, flow, tape);
            const baseline = read.tested ? 0 : read.direction * (side === 'call' ? -1 : 1);
            const totals = rankings.aggregation[side];
            const signs = [flow?.net, flow?.deltaUsd, tape.delta];
            const cohort = signs.some((v) => v == null)
                ? 'Unavailable'
                : signs.some((v) => !v)
                  ? 'Neutral'
                  : signs.every((v) => Math.sign(v!) === Math.sign(tape.delta))
                    ? 'Aligned'
                    : 'Divergent';
            rows.push({
                signals:
                    frame.scope === '0D'
                        ? {
                              oiShare: level.oi / totals.totalOi,
                              gexShare: value / totals.totalGrossGexUsd,
                              ratio: flow?.deltaUsd == null ? null : Math.abs(flow.deltaUsd) / value,
                              relativeVolume: volume > recent ? (2 * recent) / (volume - recent) : null,
                              displacementBps: (tape.close / tape.bars[0].close - 1) * 10000,
                              attribution: decomposeGex(frame, history, strike, side),
                              cohort,
                          }
                        : undefined,
                side,
                strike,
                strength: (100 * value) / rank.leader.value,
                expiry: level.expiries[0].expiry,
                pair,
                five: { call: change('call'), put: change('put') },
                flow,
                baseline,
                spot,
                cvd: tape.delta,
                close: tape.close,
                distance: approach(side, strike, tape.close),
                volatility,
            });
        }
    }
    return rows;
}

// All five candidates use exactly the same complete cases. The sign of OI
// is learned from earlier tests. A missing side is never imputed as zero.
function inputs(row: Wall) {
    const { side, pair } = row,
        c = pair.call,
        p = pair.put,
        s = pair[side];
    if (
        !row.baseline ||
        !c.level ||
        !p.level ||
        c.level.optionDelta == null ||
        p.level.optionDelta == null ||
        c.change?.oi == null ||
        p.change?.oi == null ||
        c.change.optionDelta == null ||
        p.change.optionDelta == null ||
        s.change?.gex == null ||
        s.change.dex == null
    )
        return null;
    const delta = [
        (c.level.optionDelta - 0.5) * 4,
        (p.level.optionDelta + 0.5) * 4,
        c.change.optionDelta * 20,
        p.change.optionDelta * 20,
    ];
    const oi = [
        Math.log1p(c.level.oi) / 8,
        Math.log1p(p.level.oi) / 8,
        (c.level.oi - p.level.oi) / (c.level.oi + p.level.oi),
        c.change.oi / 5,
        p.change.oi / 5,
    ];
    const both = [...delta, ...oi];
    const full = [...both, s.change.gex / 10, s.change.dex / 10];
    return full.every(Number.isFinite) ? [[], delta, oi, both, full].map((x) => x.map((v) => Math.tanh(v))) : null;
}
const resolved = (o: Outcome) => o === 'Hold' || o === 'Break';
const sigmoid = (v: number) => 1 / (1 + Math.exp(-v));
const dot = (a: number[], b: number[]) => a.reduce((s, v, j) => s + v * b[j], 0);

// Expanding walk-forward calibration, purged by the longest label horizon
// plus the feature window. Train once per UTC day, never on today's outcomes.
export function train(events: Interaction[], at: number) {
    const day = Math.floor(at / 86400000) * 86400000;
    const samples = events.flatMap((e) => {
        if (e.forMinute + 76 * minute > day || !resolved(e.outcomes[0])) return [];
        const x = inputs(e);
        return x ? [{ x, sign: e.baseline, y: Number(e.outcomes[0] === 'Hold') }] : [];
    });
    const holds = samples.filter((s) => s.y).length;
    if (samples.length < 40 || Math.min(holds, samples.length - holds) < 10) return null;
    // Keep the existing baseline decision. Estimate its reliability from prior outcomes.
    const logit = (sign: number) => {
        const subset = samples.filter((s) => s.sign === sign);
        const hits = subset.filter((s) => s.y === Number(sign > 0)).length;
        const p = Math.max(0.5001, (hits + 2) / (subset.length + 4));
        return Math.sign(sign) * Math.log(p / (1 - p));
    };
    const up = logit(1),
        down = logit(-1);
    const offsets = samples.map((s) => (s.sign > 0 ? up : down));
    const weights = models.map((_, m) => {
        const w = samples[0].x[m].map(() => 0);
        for (let step = 0; step < 40 && w.length; step++) {
            const grad = w.map((v) => 0.05 * v);
            samples.forEach((s, i) => {
                const x = s.x[m],
                    err = (sigmoid(offsets[i] + dot(x, w)) - s.y) / samples.length;
                x.forEach((v, j) => {
                    grad[j] += v * err;
                });
            });
            w.forEach((_, j) => {
                w[j] -= 0.4 * grad[j];
            });
        }
        return w;
    });
    return { up, down, weights, n: samples.length };
}
export type Fit = ReturnType<typeof train>;
export function observeRanks(book:Book,rows:Wall[],sample?:RankSample) {
    if (!sample || sample.at < (book.ranks?.at(-1)?.at ?? 0)) return;
    book.ranks=recordRanks(book.ranks,sample);
    for (const row of rows) {
        if (row.signals && row.expiry===sample.expiry)
            row.signals.motion=motion(book.ranks,row.side,row.strike);
    }
}

export function freeze(
    rows: Wall[],
    captured: number,
    chainAt: number,
    fit: Fit,
    research?: ResearchFit,
): Forecast[] {
    const forMinute = (Math.floor(captured / minute) + 1) * minute;
    if (!Number.isFinite(chainAt) || chainAt > captured || captured - chainAt > 90000) return [];
    return rows
        .filter((r) => near(r.distance) && r.expiry > forMinute + minute)
        .map((r) => {
            const x = inputs(r);
            const probabilities =
                fit && x
                    ? fit.weights.map((w, m) => sigmoid((r.baseline > 0 ? fit.up : fit.down) + dot(w, x[m])))
                    : null;
            const forecast = { ...r, captured, chainAt, forMinute, probabilities };
            issue(forecast, research, 'pre', captured);
            return forecast;
        });
}

export function activeRetest(
    event: Interaction,
    prior: Pick<Book, 'monitored'> & Partial<Pick<Book, 'last'>>,
    end: number,
    bar: Bar | undefined,
) {
    const start = end - minute;
    return (
        !!bar &&
        bar.time * 1000 === start &&
        prior.last === start &&
        event.forMinute < start &&
        start <= event.forMinute + 60 * minute &&
        event.checked < 60 &&
        end <= event.expiry &&
        touches(bar, event.strike) &&
        !!prior.monitored?.some(
            (w) => w.expiry === event.expiry && w.side === event.side && w.strike === event.strike,
        )
    );
}

const depthKey = (r: Monitored) => [r.side, r.strike, r.expiry].join('/');
export function wallDepth(
    walls: readonly Monitored[],
    snapshot: BinanceDepthSnapshot | undefined,
    venue: MarketVenue,
    end: number,
    now: number,
) {
    const depth: Record<string, number> = {};
    if (
        !snapshot ||
        snapshot.source !== venue ||
        snapshot.dataMode !== 'LIVE' ||
        snapshot.symbol !== 'BTCUSDT' ||
        !(Date.parse(snapshot.timestamp) >= end && Date.parse(snapshot.timestamp) <= now)
    )
        return depth;
    for (const wall of walls) {
        const call = wall.side === 'call';
        const levels = call ? snapshot.book.asks : snapshot.book.bids;
        const k = wall.strike;
        if (!levels?.length || (call ? levels.at(-1)!.price < k * 1.001 : levels.at(-1)!.price > k * 0.999))
            continue;
        const amount = levels.reduce((s, l) => s + (Math.abs(l.price / k - 1) <= 0.001 ? l.quantity : 0), 0);
        if (Number.isFinite(amount)) depth[depthKey(wall)] = amount;
    }
    return depth;
}
function absorption(
    wall: Monitored,
    bar: Bar,
    trades: readonly ClassifiedTradeV1[],
    venue: MarketVenue,
    at: number,
    prior: Book,
    depth: Record<string, number>,
) {
    const v = localVolume(trades, venue, bar.time * 1000, wall.strike);
    const dir = wall.side === 'call' ? 1 : -1;
    const key = depthKey(wall);
    const closeBps = dir * (bar.close / wall.strike - 1) * 10000;
    const defence: Defence = {
        at,
        closeBps,
        volume: v?.total ?? null,
        imbalance: v ? (dir * v.delta) / v.total : null,
        progressPerBtc: v && v.prints >= 2 ? (dir * (v.last / v.first - 1) * 10000) / v.total : null,
        failedPenetration:
            (dir === 1 ? bar.high > wall.strike * 1.001 : bar.low < wall.strike * 0.999) && closeBps <= 0,
        replenishmentBtc:
            v &&
            v.delta * dir > 0 &&
            prior.last === bar.time * 1000 &&
            prior.depth?.[key] != null &&
            depth[key] != null
                ? Math.max(0, depth[key] - prior.depth[key])
                : null,
    };
    return {
        defence,
        touchDelta: v?.delta ?? null,
        absorptionProxy: v ? dir * v.delta >= 0.2 * v.total && dir * (bar.close - wall.strike) <= 0 : null,
    };
}

export function retestStats(events: Interaction[], horizon: number) {
    const minutes = events.flatMap((e) => (e.retests ?? []).filter((r) => r.offset <= horizon));
    return {
        possible: minutes.filter((r) => r.absorption).length,
        verified: minutes.filter((r) => r.absorption != null).length,
        unknown: minutes.filter((r) => r.absorption == null).length,
    };
}

function follow(
    e: Interaction,
    bars: Map<number, Bar>,
    end: number,
    prior: Book,
    trades: readonly ClassifiedTradeV1[],
    venue: MarketVenue,
    now: number,
    depth: Record<string, number>,
) {
    if (e.checked >= 60) return;
    for (let i = e.checked + 1; i <= 60 && e.forMinute + (i + 1) * minute <= end; i++) {
        const b = e.forMinute + (i + 1) * minute <= e.expiry ? bars.get(e.forMinute + i * minute) : undefined;
        if (!b) {
            e.outcomes = e.outcomes.map((o) => (o === 'Pending' ? 'Missing' : o));
            e.checked = 60;
            return;
        }
        // Diagnostics use only the latest closed minute with a known wall rank.
        // They never change the forecast, its first outcome or the test count.
        if (activeRetest(e, prior, end, b)) {
            const result = absorption(e, b, trades, venue, now, prior, depth);
            (e.retests ??= []).push({
                offset: i,
                absorption: result.absorptionProxy,
                replenishmentBtc: result.defence.replenishmentBtc,
            });
        } else if (i <= 5 && touches(b, e.strike)) e.incompleteRetests = true;
        const endedInside = b.close >= e.strike * 0.999 && b.close <= e.strike * 1.001;
        e.inside = (e.inside ?? 0) + Number(endedInside);
        // Cost sensitivity only. No orders. First post-touch open must still
        // be in the wall zone. Use a fixed exit even on unresolved forecasts.
        if (
            i === 1 &&
            b.open >= e.strike * 0.999 &&
            b.open <= e.strike * 1.001 &&
            b.open >= b.low &&
            b.open <= b.high
        )
            e.entry = b.open;
        if (e.entry)
            horizons.forEach((h, j) => {
                if (i === h) (e.exits ??= [])[j] = b.close;
            });
        e.high = Math.max(e.high, b.high);
        e.low = Math.min(e.low, b.low);
        if (e.first == null) {
            const k = e.strike;
            const far = e.side === 'call' ? b.high > k * 1.001 : b.low < k * 0.999;
            e.swept ||= far;
            if (i >= 2) {
                const prev = bars.get(e.forMinute + (i - 1) * minute);
                if (!prev) {
                    e.outcomes = e.outcomes.map((o) => (o === 'Pending' ? 'Missing' : o));
                    e.checked = 60;
                    return;
                }
                const d = [prev, b].map((bar) => approach(e.side, k, bar.close));
                const result = d.every((x) => x > 0.001) ? 'Hold' : d.every((x) => x < -0.001) ? 'Break' : null;
                if (result) {
                    e.first = i;
                    e.reclaim = e.swept && result === 'Hold';
                    horizons.forEach((h, j) => {
                        if (i <= h) e.outcomes[j] = result;
                    });
                }
            }
        }
        horizons.forEach((h, j) => {
            if (i !== h) return;
            if (e.outcomes[j] === 'Pending') e.outcomes[j] = 'Unresolved';
            (e.windows ??= [])[j] = { inside: e.inside!, endedInside, high: e.high, low: e.low };
        });
        if (
            i === 5 &&
            !e.first &&
            !e.incompleteRetests &&
            now >= e.forMinute + 6 * minute &&
            now < e.forMinute + 7 * minute &&
            e.retests?.length &&
            e.retests.every((r) => r.absorption != null)
        ) {
            e.checkpoint = {
                at: now,
                visits: e.retests.length,
                absorbed: e.retests.filter((r) => r.absorption).length,
                inside: e.inside,
            };
            issue(e, prior.research, 'five', now);
        }
        e.checked = i;
    }
}

// Bound the minute on both sides and verify trade sequence before assigning
// in-band volume. Missing local capture stays unknown even with complete OHLC.
export function localVolume(trades: readonly ClassifiedTradeV1[], venue: MarketVenue, t: number, k: number) {
    const start = trades.findLastIndex((x) => x.tradeTime < t);
    if (start < 0) return null;
    let total = 0,
        delta = 0,
        prints = 0,
        first = 0,
        last = 0;
    for (let i = start + 1; i < trades.length; i++) {
        const x = trades[i],
            prev = trades[i - 1];
        if (
            x.venue !== venue ||
            prev.venue !== venue ||
            x.aggregateTradeId !== prev.aggregateTradeId + 1 ||
            x.tradeTime < prev.tradeTime
        )
            return null;
        if (x.tradeTime >= t + minute) return total > 0 ? { total, delta, prints, first, last } : null;
        if (x.price < k * 0.999 || x.price > k * 1.001) continue;
        if (
            !Number.isFinite(x.quantityBtc) ||
            x.quantityBtc <= 0 ||
            !Number.isFinite(x.price) ||
            (x.aggressor !== 'BUY' && x.aggressor !== 'SELL')
        )
            return null;
        if (!prints++) first = x.price;
        last = x.price;
        total += x.quantityBtc;
        delta += x.quantityBtc * (x.aggressor === 'BUY' ? 1 : -1);
    }
    return null;
}

// Called inside one IndexedDB transaction. Only a previously saved forecast
// may become a test. A forecast computed from the touch bar cannot enter.
export function advance(
    book: Book,
    candles: readonly Bar[],
    end: number,
    forecasts: Forecast[],
    now: number,
    trades: readonly ClassifiedTradeV1[] = [],
    venue: MarketVenue = 'BINANCE_PERP',
    monitored: readonly Monitored[] = [],
    snapshot?: BinanceDepthSnapshot,
) {
    if (end > now || end % minute || end < book.last) return;
    const depth = wallDepth(monitored, snapshot, venue, end, now);
    const bars = new Map<number, Bar>();
    const duplicate = new Set<number>();
    for (const b of candles) {
        const t = b.time * 1000;
        if (
            t % minute ||
            t + minute > end ||
            b.closeTime !== t + minute - 1 ||
            ![t, b.high, b.low, b.close, b.volume, b.delta].every(Number.isFinite) ||
            b.low <= 0 ||
            b.high < b.close ||
            b.low > b.close ||
            b.volume < 0 ||
            Math.abs(b.delta) > b.volume + 1e-8
        )
            continue;
        if (bars.has(t)) duplicate.add(t);
        bars.set(t, b);
    }
    duplicate.forEach((t) => bars.delete(t));
    for (const [key, t] of Object.entries(book.blocked)) {
        if (end <= t + 60 * minute) continue;
        const k = Number(key);
        if ([...bars.entries()].some(([at, b]) => at >= t + 60 * minute && Math.abs(b.close / k - 1) > 0.003))
            delete book.blocked[key];
    }
    for (const f of book.queue) {
        const t = f.forMinute,
            k = f.strike,
            b = bars.get(t),
            prev = bars.get(t - minute);
        if (
            !prev ||
            !b ||
            t + minute > end ||
            f.captured >= t ||
            t - f.captured > minute ||
            f.chainAt > f.captured ||
            f.expiry <= t + minute ||
            book.blocked[k] != null ||
            !near(f.distance) ||
            touches(prev, k) ||
            !near(approach(f.side, k, prev.close)) ||
            !touches(b, k)
        )
            continue;
        if (book.events.some((e) => e.strike === k && Math.abs(e.forMinute - t) <= 60 * minute)) continue;
        const dir = f.side === 'call' ? 1 : -1;
        const swept = dir > 0 ? b.high > k * 1.001 : b.low < k * 0.999;
        // Touch-candle taker imbalance against a failed advance. A proxy only.
        const event: Interaction = {
            ...f,
            predictions: { ...f.predictions },
            ...absorption(f, b, trades, venue, now, book, depth),
            outcomes: ['Pending', 'Pending', 'Pending'],
            swept,
            reclaim: false,
            high: b.high,
            low: b.low,
            checked: 0,
        };
        issue(event, book.research, 'touch', now);
        book.events.push(event);
        book.blocked[k] = t;
    }
    for (const e of book.events) follow(e, bars, end, book, trades, venue, now, depth);
    book.depth = depth;
    book.monitored = monitored.map(({ side, strike, expiry }) => ({ side, strike, expiry }));
    book.events = book.events.slice(-5000);
    book.queue = book.queue.filter((f) => f.forMinute >= end);
    if (end === Math.floor(now / minute) * minute) {
        book.queue = book.queue.filter((f) => f.forMinute !== end + minute);
        book.queue.push(...forecasts.filter((f) => f.forMinute === end + minute && f.captured <= now));
    }
    book.last = end;
}

export function report(events: Interaction[], horizon = 0, costBps = 14) {
    const done = events.filter((e) => resolved(e.outcomes[horizon]));
    const paired = done.filter((e) => e.probabilities?.length === 5);
    const paper = events.filter((e) => e.entry && e.exits?.[horizon] && e.probabilities?.length === 5);
    const stats = models.map((name, m) => {
        const meanBps = paper.length
            ? paper.reduce((sum, e) => {
                  const direction = (e.probabilities![m] >= 0.5 ? 1 : -1) * (e.side === 'put' ? 1 : -1);
                  return sum + direction * (e.exits![horizon] / e.entry! - 1) * 10000 - costBps;
              }, 0) / paper.length
            : null;
        let hold = 0,
            breaks = 0,
            hits = 0,
            correctBreaks = 0,
            brier = 0;
        const bins = Array.from({ length: 5 }, () => ({ n: 0, held: 0 }));
        const days = new Map<number, { total: number; gain: number }>();
        for (const e of paired) {
            const p = e.probabilities![m],
                y = e.outcomes[horizon] === 'Hold';
            const bin = bins[Math.min(4, Math.floor(p * 5))];
            bin.n++;
            bin.held += Number(y);
            if (p >= 0.5) {
                hold++;
                hits += Number(y);
            } else {
                breaks++;
                correctBreaks += Number(!y);
            }
            brier += (p - Number(y)) ** 2;
            const day = Math.floor(e.forMinute / 86400000),
                d = days.get(day) ?? { total: 0, gain: 0 };
            d.total++;
            d.gain += Number(p >= 0.5 === y) - Number(e.baseline > 0 === y);
            days.set(day, d);
        }
        const acc = paired.length ? (hits + correctBreaks) / paired.length : null;
        return {
            name,
            meanBps,
            acc,
            hold: hold ? hits / hold : null,
            breaks: breaks ? correctBreaks / breaks : null,
            brier: paired.length ? brier / paired.length : null,
            bins,
            ci: m ? bootstrap([...days.values()]) : null,
        };
    });
    return {
        done: done.length,
        paired: paired.length,
        paper: paper.length,
        stats,
        eligible: done.filter((e) => inputs(e)).length,
        called: done.filter((e) => e.baseline !== 0).length,
    };
}
function bootstrap(days: { total: number; gain: number }[]) {
    if (days.length < 10) return null;
    let seed = 12345;
    const trials = Array.from({ length: 1000 }, () => {
        let total = 0,
            gain = 0;
        for (let j = 0; j < days.length; j++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            const v = days[Math.floor((seed / 4294967296) * days.length)];
            total += v.total;
            gain += v.gain;
        }
        return gain / total;
    }).sort((a, b) => a - b);
    return [trials[24], trials[974]];
}

// Screen the combined model against A before manual review. Sparse or
// conflicting subgroups stay inconclusive. No model can promote itself.
export function review(events: Interaction[], stats: ReturnType<typeof report>, zeroDte = false) {
    const a = stats.stats[0],
        d = stats.stats[3];
    if (stats.paired < 500) return 'Collecting · ' + stats.paired + ' / 500 paired tests';
    if (!d.ci || d.ci[0] <= 0 || d.acc! - a.acc! < 0.05 - 1e-9 || d.brier! >= a.brier!)
        return 'Keep current bias · accuracy, uncertainty or Brier criterion unmet';
    if (d.meanBps == null || d.meanBps <= 0) return 'Keep current bias · positive after-cost return unproven';
    const groups = new Map<string, { n: number; gain: number }>();
    for (const e of events) {
        if (!resolved(e.outcomes[0]) || !e.probabilities) continue;
        const y = e.outcomes[0] === 'Hold';
        for (const key of [
            e.side,
            e.volatility >= 0.005 ? 'high' : 'low',
            ...(zeroDte ? [] : [e.expiry - e.forMinute <= 86400000 ? 'short' : 'long']),
        ]) {
            const row = groups.get(key) ?? { n: 0, gain: 0 };
            row.n++;
            row.gain += Number(e.probabilities[3] >= 0.5 === y) - Number(e.baseline > 0 === y);
            groups.set(key, row);
        }
    }
    if (groups.size < (zeroDte ? 4 : 6) || [...groups.values()].some((g) => g.n < 30 || g.gain <= 0))
        return 'Keep current bias · incomplete or inconsistent subgroups';
    return 'Ready for manual review · scoring remains unchanged';
}
