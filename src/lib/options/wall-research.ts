import type { Motion } from './wall-motion';
// Matched, out-of-sample studies. No entry points for changing live bias or orders.
import type { Forecast, Interaction } from './wall-validation';
import { minute } from './wall-confluence';

export const windows = [15, 30, 60] as const;
export const labels = ['Hold', 'Break', 'Consolidation', 'Other'] as const;
export const expiryBands = ['<30m', '30m–2h', '2–6h', '6–12h', '12–24h'] as const;
export function expiryBand(row: Forecast) {
    const m = (row.expiry - row.captured) / minute;
    return m < 30 ? 0 : m < 120 ? 1 : m < 360 ? 2 : m < 720 ? 3 : 4;
}
export type Signals = {
    motion?: Motion;
    oiShare: number;
    gexShare: number;
    gexPercentile?: number;
    attribution: { oi: number; price: number; iv: number; time: number } | null;
    ratio: number | null;
    relativeVolume: number | null;
    displacementBps: number;
    cohort: 'Aligned' | 'Divergent' | 'Neutral' | 'Unavailable';
};
export type Defence = {
    at: number;
    volume: number | null;
    imbalance: number | null;
    closeBps: number;
    progressPerBtc: number | null;
    failedPenetration: boolean;
    replenishmentBtc: number | null;
};
type Stage = 'pre' | 'touch' | 'five';
export const studies = [
    ['drift', 'B · Net Drift', 'A · Frequency', 'pre'],
    ['delta', 'C · Delta flow', 'A · Frequency', 'pre'],
    ['cvd', 'D · CVD', 'A · Frequency', 'pre'],
    ['base', 'E · Drift + CVD', 'A · Frequency', 'pre'],
    ['flow', 'F · Add delta flow', 'E · Drift + CVD', 'pre'],
    ['position', 'G · Add delta + OI', 'F · Three flows', 'pre'],
    ['exposure', 'H · Add GEX + DEX', 'G · Positioning', 'pre'],
    ['ratio', 'I · Add flow / GEX', 'H · Exposures', 'pre'],
    ['persistence', 'Wall persistence', 'A · Frequency', 'pre'],
    ['dominance', 'Dominance gap', 'A · Frequency', 'pre'],
    ['migration', 'Strike migration', 'A · Frequency', 'pre'],
    ['strength', 'Wall strength alone', 'A · Frequency', 'pre'],
    ['structure', 'Add wall strength', 'F · Three flows', 'pre'],
    ['context', 'Add pace + volume', 'F · Three flows', 'pre'],
    ['range', 'Consolidation probability', 'A · Frequency', 'pre'],
    ['absorption', 'Absorption alone', 'Matched frequency', 'touch'],
    ['defence', 'Add absorption', 'Touch price + sweep', 'touch'],
    ['repeat', 'Repeat absorption', 'First 5m visits', 'five'],
] as const;
export type Study = (typeof studies)[number][0];
type Score = number[];
type Pair = [Score, Score];
export type Predictions = Partial<Record<Study, (Pair | null)[]>>;
type Model = { intercept: number[]; weights: number[][] };
type Head = { n: number; control: Model; candidate: Model };
export type ResearchFit = {
    day: number;
    reference: Record<'call' | 'put', number[]>;
    fits: Partial<Record<Study, (Head | null)[]>>;
};
const dayMs = 86400000;
export function validResearchRow(r: Forecast) {
    return (
        !!r.signals &&
        !!r.pair?.[r.side]?.level &&
        r.captured > 0 &&
        r.captured - r.chainAt <= 90000 &&
        r.forMinute - r.captured <= minute &&
        r.expiry > r.forMinute + minute &&
        r.expiry - r.captured <= dayMs &&
        r.captured < r.forMinute &&
        r.chainAt <= r.captured &&
        r.expiry - r.chainAt <= dayMs &&
        [r.pair.call.level, r.pair.put.level].every((l) => !l || l.contracts === String(r.expiry))
    );
}

// All features point toward a break for positive directional flow on either side.
// Missing data suppress just the affected comparisons. No agreement filter.
type Inputs = [number[], number[]];
export function features(row: Forecast, id: Study): Inputs | null {
    const s = row.signals;
    if (!s) return null;
    const sign = row.side === 'call' ? 1 : -1;
    const f = row.flow,
        strike = row.pair[row.side],
        l = strike.level;
    if (!l) return null;
    const drift = f && f.gross > 0 ? [(sign * f.net) / f.gross] : null;
    const delta =
        f && f.deltaUsd != null && f.grossDelta > 0 && f.trades > 0 && f.matched === f.trades
            ? [(sign * f.deltaUsd) / f.grossDelta, (sign * Math.asinh(f.deltaUsd / 1000000)) / 5]
            : null;
    const cvd = [(sign * Math.asinh(row.cvd / 100)) / 4];
    const base = drift && [...drift, ...cvd],
        flow = base && delta && [...base, ...delta];
    const strength = [row.strength / 100, s.gexShare, s.oiShare, Math.log1p(l.gex) / 20, Math.log1p(l.dex) / 20];
    const pair = (a: number[] | null, b: number[] | null): Inputs | null =>
        a && b && a.every(Number.isFinite) && b.every(Number.isFinite) ? [a, [...a, ...b]] : null;
    switch (id) {
        case 'drift':
            return pair([], drift);
        case 'delta':
            return pair([], delta);
        case 'cvd':
            return pair([], cvd);
        case 'base':
            return pair([], base);
        case 'flow':
            return pair(base, delta);
        case 'persistence':
            return pair([], s.motion?.coverage === 30 ? [s.motion.hits / 30] : null);
        case 'dominance':
            return pair([], s.motion?.gap == null ? null : [Math.tanh(s.motion.gap)]);
        case 'migration':
            return pair(
                [],
                s.motion?.gexShift == null || s.motion.oiShift == null
                    ? null
                    : [Math.tanh((sign * s.motion.gexShift) / 500), Math.tanh((sign * s.motion.oiShift) / 500)],
            );
        case 'strength':
            return pair([], strength);
        case 'range':
            // Quiet option tapes must still be eligible for this forecast.
            return pair(
                [],
                s.relativeVolume == null
                    ? null
                    : [
                          ...strength,
                          (row.expiry - row.captured) / dayMs,
                          Math.tanh(row.volatility * 200),
                          Math.tanh(s.relativeVolume - 1),
                          Math.tanh(Math.abs(s.displacementBps) / 30),
                          Math.tanh(row.distance * 500),
                      ],
            );
        case 'structure':
            return pair(flow, strength);
        case 'context':
            return pair(
                flow,
                s.relativeVolume != null && f?.acceleration != null
                    ? [
                          Math.tanh((sign * f.acceleration) / 1e6),
                          Math.tanh(s.relativeVolume - 1),
                          Math.tanh((sign * s.displacementBps) / 30),
                      ]
                    : null,
            );
        case 'absorption':
        case 'defence':
        case 'repeat': {
            const e = row as Interaction;
            const d = e.defence;
            if (id === 'repeat') {
                if (
                    !e.checkpoint ||
                    e.checkpoint.at < row.forMinute + 6 * minute ||
                    e.checkpoint.at >= row.forMinute + 7 * minute ||
                    !e.checkpoint.visits ||
                    (e.first && e.first <= 5)
                )
                    return null;
                return pair(
                    [e.checkpoint.visits / 5, e.checkpoint.inside / 5],
                    [e.checkpoint.absorbed / e.checkpoint.visits],
                );
            }
            if (
                !d ||
                d.at < row.forMinute + minute ||
                d.at >= row.forMinute + 2 * minute ||
                e.absorptionProxy == null ||
                d.imbalance == null ||
                !d.volume ||
                (id === 'defence' && d.progressPerBtc == null)
            )
                return null;
            const proxy = [Number(e.absorptionProxy)];
            return id === 'absorption'
                ? pair([], proxy)
                : pair(
                      [Math.tanh(d.closeBps / 10), Number(d.failedPenetration), Math.tanh(row.distance * 500)],
                      [...proxy, d.imbalance, Math.log1p(d.volume) / 6, Math.tanh(d.progressPerBtc ?? 0)],
                  );
        }
        default: {
            const c = row.pair.call,
                p = row.pair.put;
            if (
                !flow ||
                c.level?.optionDelta == null ||
                p.level?.optionDelta == null ||
                c.change?.optionDelta == null ||
                p.change?.optionDelta == null ||
                c.change.oi == null ||
                p.change.oi == null ||
                !(c.level.oi + p.level.oi > 0)
            )
                return null;
            const position = [
                c.level.optionDelta,
                p.level.optionDelta,
                Math.tanh(c.change.optionDelta * 10),
                Math.tanh(p.change.optionDelta * 10),
                Math.log1p(c.level.oi) / 8,
                Math.log1p(p.level.oi) / 8,
                (c.level.oi - p.level.oi) / (c.level.oi + p.level.oi),
                Math.tanh(c.change.oi / 5),
                Math.tanh(p.change.oi / 5),
            ];
            if (id === 'position') return pair(flow, position);
            if (strike.change?.gex == null || strike.change.dex == null) return null;
            const exp = [Math.tanh(strike.change.gex / 10), Math.tanh(strike.change.dex / 10)];
            if (id === 'exposure') return pair([...flow, ...position], exp);
            return pair([...flow, ...position, ...exp], s.ratio == null ? null : [Math.tanh(s.ratio)]);
        }
    }
}

// A fourth class keeps volatile, unconfirmed moves out of the range label.
// Require a complete, unexpired window even when direction was confirmed early.
export function target(e: Interaction, h: number) {
    if (
        !validResearchRow(e) ||
        !e.windows?.[h] ||
        e.checked < windows[h] ||
        e.expiry < e.forMinute + (windows[h] + 1) * minute
    )
        return null;
    if (e.outcomes[h] === 'Hold') return 0;
    if (e.outcomes[h] === 'Break') return 1;
    if (e.outcomes[h] !== 'Unresolved') return null;
    return e.windows[h].inside >= 0.6 * windows[h] && e.windows[h].endedInside ? 2 : 3;
}
function predict(m: Model, x: number[]) {
    const logits = m.intercept.map((a, k) => {
        const w = m.weights[k];
        for (let j = 0; j < x.length; j++) a += x[j] * w[j];
        return a;
    });
    const max = Math.max(...logits);
    const p = logits.map((a) => Math.exp(a - max));
    const sum = p.reduce((a, b) => a + b, 0);
    return p.map((a) => a / sum);
}
type Example = { x: Inputs; y: number };
// Multinomial logistic regression with a smoothed prior and L2 shrinkage.
// Fit both arms on the same cases, with fixed hyperparameters and scale.
function fitArm(data: Example[], arm: 0 | 1, counts: number[]): Model {
    const width = data[0].x[arm].length;
    const model: Model = {
        intercept: counts.map((n) => Math.log((n + 1) / (data.length + 4))),
        weights: counts.map(() => Array(width).fill(0)),
    };
    if (!width) return model;
    for (let step = 0; step < 24; step++) {
        const gradient = model.weights.map((w) => w.map((v) => 0.045 * v));
        const bias = counts.map(() => 0);
        for (const { x, y } of data) {
            const p = predict(model, x[arm]);
            for (let k = 0; k < 4; k++) {
                const error = (p[k] - Number(y === k)) / data.length;
                bias[k] += error;
                for (let j = 0; j < width; j++) gradient[k][j] += x[arm][j] * error;
            }
        }
        for (let k = 0; k < 4; k++) {
            model.intercept[k] -= 0.25 * bias[k];
            for (let j = 0; j < width; j++) model.weights[k][j] -= 0.25 * gradient[k][j];
        }
    }
    model.weights = model.weights.map((w) => w.map((v) => Math.round(v * 1e6) / 1e6));
    return model;
}

export function trainResearch(events: Interaction[], at: number): ResearchFit {
    const day = Math.floor(at / dayMs) * dayMs;
    const prior = events.filter((e) => validResearchRow(e) && e.forMinute + 76 * minute <= day);
    const result: ResearchFit = { day, reference: { call: [], put: [] }, fits: {} };
    for (const side of ['call', 'put'] as const) {
        const sorted = prior
            .filter((e) => e.side === side)
            .map((e) => e.pair[side].level!.gex)
            .sort((a, b) => a - b);
        if (sorted.length >= 20)
            result.reference[side] = Array.from(
                { length: 100 },
                (_, i) => sorted[Math.ceil(((i + 1) * sorted.length) / 100) - 1],
            );
    }
    for (const [id] of studies) {
        const samples = prior.flatMap((e) => {
            // Persistence looks back 30 minutes, twice the original window.
            if (id === 'persistence' && e.forMinute + 91 * minute > day) return [];
            const x = features(e, id);
            return x ? [{ e, x }] : [];
        });
        result.fits[id] = windows.map((_, h) => {
            const counts = [0, 0, 0, 0];
            const data: Example[] = [];
            for (const { e, x } of samples) {
                const y = target(e, h);
                if (y == null) continue;
                counts[y]++;
                data.push({ x, y });
            }
            if (data.length < 40 || Math.min(counts[0], counts[1]) < 10 || counts[2] < 5) return null;
            return { n: data.length, control: fitArm(data, 0, counts), candidate: fitArm(data, 1, counts) };
        });
    }
    return result;
}

export function issue(row: Forecast, fit: ResearchFit | undefined, stage: Stage, at: number) {
    if (!fit || !validResearchRow(row) || fit.day > at || (stage === 'pre' && at !== row.captured)) return;
    const offset = stage === 'pre' ? -1 : stage === 'touch' ? 1 : 6;
    if (at < row.forMinute + offset * minute || at >= row.forMinute + (offset + 1) * minute) return;
    if (stage === 'pre') {
        const history = fit.reference[row.side];
        if (history.length && row.signals)
            row.signals = {
                ...row.signals,
                gexPercentile: history.filter((v) => v <= row.pair[row.side].level!.gex).length,
            };
    }
    for (const [id, , , when] of studies) {
        if (when !== stage || row.predictions?.[id]) continue;
        const x = features(row, id);
        if (!x) continue;
        const predictions = fit.fits[id]?.map((head, h): Pair | null => {
            if (!head || row.expiry < row.forMinute + (windows[h] + 1) * minute) return null;
            return [predict(head.control, x[0]), predict(head.candidate, x[1])];
        });
        if (predictions?.some(Boolean)) (row.predictions ??= {})[id] = predictions;
    }
}

function winner(p: Score) {
    return p.indexOf(Math.max(...p));
}
function error(p: Score, y: number) {
    return p.reduce((s, v, k) => s + (v - Number(k === y)) ** 2, 0);
}
function uncertainty(days: Map<number, { n: number; gain: number }>) {
    if (days.size < 10) return null;
    const list = [...days.values()];
    let seed = 193;
    const values = Array.from({ length: 1000 }, () => {
        let gain = 0,
            n = 0;
        for (let i = 0; i < list.length; i++) {
            seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
            const day = list[Math.floor((seed / 4294967296) * list.length)];
            gain += day.gain;
            n += day.n;
        }
        return gain / n;
    }).sort((a, b) => a - b);
    return [values[24], values[974]];
}

export function compareStudy(events: Interaction[], h: number, id: Study) {
    const bins = Array.from({ length: 5 }, () => ({ n: 0, total: 0, hits: 0 }));
    const days = new Map<number, { n: number; gain: number }>();
    const rangeDays = new Map<number, { n: number; gain: number }>();
    let n = 0,
        eligible = 0,
        correct = 0,
        baseline = 0,
        brier = 0,
        gain = 0,
        rangeGain = 0,
        rangeBrier = 0;
    const mean = [0, 0, 0, 0],
        observed = [0, 0, 0, 0];
    for (const e of events) {
        const y = target(e, h);
        if (y == null || !features(e, id)) continue;
        eligible++;
        const pair = e.predictions?.[id]?.[h];
        if (!pair) continue;
        const [a, b] = pair;
        n++;
        const day = Math.floor(e.forMinute / dayMs);
        const d = days.get(day) ?? { n: 0, gain: 0 };
        const delta = error(a, y) - error(b, y);
        d.gain += delta;
        d.n++;
        days.set(day, d);
        gain += delta;
        brier += error(b, y);
        correct += Number(winner(b) === y);
        baseline += Number(winner(a) === y);
        observed[y]++;
        b.forEach((v, k) => (mean[k] += v));
        const z = Number(y === 2);
        const rangeDelta = (a[2] - z) ** 2 - (b[2] - z) ** 2;
        rangeGain += rangeDelta;
        rangeDays.set(day, { n: d.n, gain: (rangeDays.get(day)?.gain ?? 0) + rangeDelta });
        rangeBrier += (b[2] - z) ** 2;
        const bin = bins[Math.min(4, Math.floor(b[2] * 5))];
        bin.n++;
        bin.total += b[2];
        bin.hits += z;
    }
    const avg = (v: number) => (n ? v / n : null);
    return {
        id,
        n,
        eligible,
        mean: mean.map(avg),
        observed: observed.map(avg),
        bins,
        accuracy: avg(correct),
        lift: avg(correct - baseline),
        brier: avg(brier),
        gain: avg(gain),
        rangeBrier: avg(rangeBrier),
        rangeGain: avg(rangeGain),
        ci: uncertainty(days),
        rangeCi: uncertainty(rangeDays),
    };
}
