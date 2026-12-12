import type { Lab, Observation } from './options-lab';
import { calculateBlack76Greeks } from '../quant/engine';

type Side = 'call' | 'put';
// K, put flag, maturity UTC, OI BTC, sigma, F/S, normalized year fraction.
type Frame = Pick<Lab, 'spot' | 'asOf' | 'factors' | 'call' | 'put'>;
export function explain(a: Frame, b: Frame, side: Side) {
    const old = a[side].ranking,
        current = b[side].ranking;
    if (!old || !current || !a.factors?.length || !b.factors?.length || a.asOf >= b.asOf) return null;
    const k = current.leader.strike,
        rival = old.leader.strike === k ? current.runner?.strike : old.leader.strike;
    if (!rival) return null;
    const select = (frame: Frame) =>
        new Map(
            frame.factors
                .filter((r) => (r[0] === k || r[0] === rival) && (!current.gross || r[1] === Number(side === 'put')))
                .map((r) => [r.slice(0, 3).join('/'), r]),
        );
    const left = select(a),
        right = select(b);
    const parts = { spot: 0, basis: 0, time: 0, iv: 0, oi: 0, expired: 0, composition: 0 };
    let start = 0,
        end = 0;
    for (const id of new Set([...left.keys(), ...right.keys()])) {
        const x = left.get(id),
            y = right.get(id);
        const [strike, put, expiry] = (x ?? y)!;
        const sign = (strike === k ? 1 : -1) * (side === 'call' ? 1 : -1) * (put ? -1 : 1);
        function score(s: number, r: number[]) {
            const f = s * r[5];
            return (
                sign *
                calculateBlack76Greeks(f, strike, r[6], r[4], 0, put ? 'put' : 'call').gamma *
                r[3] *
                f *
                s *
                0.01
            );
        }
        const before = x ? score(a.spot, x) : 0,
            after = y ? score(b.spot, y) : 0;
        start += before;
        end += after;
        if (!x || !y) {
            parts[x && expiry <= b.asOf ? 'expired' : 'composition'] += after - before;
            continue;
        }
        const r = x.slice();
        let prev = score(b.spot, r);
        parts.spot += prev - before;
        for (const [i, name] of [
            [5, 'basis'],
            [6, 'time'],
            [4, 'iv'],
            [3, 'oi'],
        ] as const) {
            r[i] = y[i];
            const value = score(b.spot, r);
            parts[name] += value - prev;
            prev = value;
        }
    }
    return {
        from: a.asOf,
        k,
        rival,
        start,
        end,
        parts,
        residual: end - start - Object.values(parts).reduce((n, v) => n + v, 0),
        changedRule: old.directional !== current.directional || old.gross !== current.gross,
        crossed: [k, rival].some(
            (strike) =>
                (strike - a.spot) * (side === 'call' ? 1 : -1) >= 0 !==
                (strike - b.spot) * (side === 'call' ? 1 : -1) >= 0,
        ),
    };
}
export type Evidence = Partial<Record<Side, ReturnType<typeof explain>>>;
export function dailyRank(candles: readonly { timestampMs: number; close: number }[], now: number) {
    const day = 86400000,
        cutoff = Math.floor(now / day) * day;
    const points = [
        ...new Map(
            candles
                .filter(
                    (x) =>
                        x.timestampMs % day === 0 &&
                        x.timestampMs < cutoff &&
                        x.timestampMs >= cutoff - 366 * day &&
                        x.close > 0 &&
                        Number.isFinite(x.close),
                )
                .map((x) => [x.timestampMs, x.close]),
        ).entries(),
    ].sort((a, b) => a[0] - b[0]);
    const latest = points.at(-1);
    if (!latest || latest[0] !== cutoff - day) return null;
    const prior = points.slice(0, -1);
    return {
        at: cutoff,
        value: latest[1],
        count: prior.length,
        missing: 365 - prior.length,
        percentile: prior.length >= 20 ? (100 * prior.filter((p) => p[1] <= latest[1]).length) / prior.length : null,
        points,
    };
}
export function compact(row: Observation) {
    const strikes = new Set([
        row.call?.leader.strike,
        row.call?.runner?.strike,
        row.put?.leader.strike,
        row.put?.runner?.strike,
    ]);
    return { ...row, interest: row.interest.filter((x) => strikes.has(x[0])) };
}
