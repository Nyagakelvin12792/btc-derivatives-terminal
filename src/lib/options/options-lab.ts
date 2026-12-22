import type { NormalizedDeribitOption as Option, OptionType } from '../deribit/types';
import { calculateBlack76Greeks } from '../quant/engine';
import type { OptionContractInput } from './d2-positioning';

export {
    computeIndependentRankings,
    selectWallLevels,
    aggregateByStrikeAndSide,
    recomputeDollarGammaPer1Pct,
    separateExposureAndDealerAssumptions,
    type RankingMetric,
    type DealerSignAssumption,
    type SideMetricRanking,
    type RankedStrikeItem,
    type IndependentRankingsResult,
} from './d2-positioning';
export {
    evaluateWallCompetition,
    attributeGexChange,
    recordWallSnapshot,
    createWallTrackerState,
    serializeWallTracker,
    deserializeWallTracker,
    type WallCompetitionBand,
    type WallCompetitionResult,
    type GexAttributionResult,
} from './d2-migration';

import {markCheck} from './mark-check';
type Exposure = { option: Option; rawDelta: number; gexExposure: number };
const round = (x: number) => Math.round(x * 1e6) / 1e6;
export function interpolate(points: number[][], target: number) {
    const sorted = points.slice().sort((a, b) => a[0] - b[0]);
    const i = sorted.findIndex((p) => p[0] >= target);
    if (i < 0) return null;
    const [x, y] = sorted[i];
    if (x === target) return y;
    if (i === 0) return null;
    const [x0, y0] = sorted[i - 1];
    return y0 + ((target - x0) * (y - y0)) / (x - x0);
}
function tenor(rows: Exposure[], spot: number) {
    const o = rows[0].option;
    const f = o.underlyingPrice ?? spot;
    const iv = (type: OptionType, delta?: number) =>
        interpolate(
            rows
                .filter((r) => r.option.type === type)
                .map((r) => [delta ? Math.abs(r.rawDelta) : Number(r.option.strike), Number(r.option.ivPercent)]),
            delta ?? f,
        );
    const smile = [iv('put', 0.1), iv('put', 0.25), iv('put'), iv('call'), iv('call', 0.25), iv('call', 0.1)];
    const [p10, p25, p, c, c25, c10] = smile;
    const atm = p === null || c === null ? null : (p + c) / 2;
    return {
        expiry: String(o.expiryStr),
        days: Number(o.tte) * 365,
        forward: Number(f),
        atm,
        smile,
        rr25: c25 === null || p25 === null ? null : c25 - p25,
        rr10: c10 === null || p10 === null ? null : c10 - p10,
        move: atm === null ? null : ((f * atm) / 100) * Math.sqrt(o.tte),
    };
}
export type Strike = { strike: number; call: number; put: number; callGex: number; putGex: number };
export function rank(rows: Strike[], side: OptionType, spot: number) {
    const sign = side === 'call' ? 1 : -1;
    const pool = (gross: boolean, directional: boolean) =>
        rows
            .map((r) => ({
                strike: r.strike,
                oi: r[side],
                score: sign * (gross ? r[side === 'call' ? 'callGex' : 'putGex'] : r.callGex + r.putGex),
            }))
            .filter((r) => r.score > 0 && (!directional || sign * (r.strike - spot) >= 0))
            .sort((a, b) => b.score - a.score);
    for (const gross of [false, true])
        for (const directional of [true, false]) {
            const candidates = pool(gross, directional);
            if (!candidates.length) continue;
            const [leader, runner] = candidates;
            return {
                leader,
                runner: runner ?? null,
                third: candidates[2] ?? null,
                gross,
                directional,
                margin: runner ? ((leader.score - runner.score) / leader.score) * 100 : null,
            };
        }
    return null;
}
export function optionsLab(rows: Exposure[], spot: number, asOf: number) {
    const byExpiry = new Map<string, Exposure[]>(),
        strikes = new Map<number, Strike>();
    for (const r of rows) {
        const o = r.option;
        if (o.tte <= 0 || o.ivDecimal <= 0) continue;
        if (!byExpiry.has(o.expiryStr)) byExpiry.set(o.expiryStr, []);
        byExpiry.get(o.expiryStr)!.push(r);
        const entry = strikes.get(o.strike) ?? { strike: Number(o.strike), call: 0, put: 0, callGex: 0, putGex: 0 };
        entry[o.type] += o.openInterest;
        entry[o.type === 'call' ? 'callGex' : 'putGex'] += r.gexExposure;
        strikes.set(o.strike, entry);
    }
    const ladder = [...strikes.values()];
    const terms = [...byExpiry.values()].map((group) => tenor(group, spot)).sort((a, b) => a.days - b.days);
    const stress = (factor: number, vol: number, days: number) =>
        rows.reduce((sum, { option: o }) => {
            const t = o.tte - days / 365;
            if (t <= 0 || !o.openInterest) return sum;
            const f = (o.underlyingPrice ?? spot) * factor;
            const g = calculateBlack76Greeks(f, o.strike, t, o.ivDecimal + vol, 0, o.type).gamma;
            return sum + (o.type === 'call' ? 1 : -1) * g * o.openInterest * f * spot * factor * 0.01;
        }, 0);
    function side(k: OptionType) {
        const top = ladder.filter((r) => r[k] > 0).sort((a, b) => b[k] - a[k])[0];
        return { ranking: rank(ladder, k, spot), oiWall: top?.strike ?? null, oi: top?.[k] ?? null };
    }
    return {
        asOf,
        spot,
        terms,
        marks:markCheck(rows.map(r=>r.option),asOf),
        call: side('call'),
        put: side('put'),
        factors: rows
            .filter(({ option: o }) => o.tte > 0 && o.ivDecimal > 0)
            .map(({ option: o }) => [
                o.strike,
                Number(o.type === 'put'),
                +o.expiryDate,
                o.openInterest,
                o.ivDecimal,
                (o.underlyingPrice ?? spot) / spot,
                o.tte,
            ]),
        interest: ladder.map((r) => [r.strike, round(r.call), round(r.put)]),
        stress: [stress(0.99, 0, 0), stress(1.01, 0, 0), stress(1, 0.05, 0), stress(1, 0, 1)],
        spotFallback: rows.filter((r) => !r.option.underlyingPrice).length,
    };
}
export type Lab = ReturnType<typeof optionsLab>;
export type Observation = ReturnType<typeof observe> & { evidence?: import('./wall-history').Evidence };
export function observe(lab: Lab, expiry: string) {
    const term = lab.terms.find((t) => t.expiry === expiry);
    return {
        at: lab.asOf,
        spot: lab.spot,
        call: lab.call.ranking,
        put: lab.put.ranking,
        expiry: term?.expiry,
        atm: term?.atm,
        move: term?.move,
        forward: term?.forward,
        interest: lab.interest,
    };
}
export function inspectWall(log: Observation[], side: OptionType, at: number) {
    const rows = log.filter((r) => r.at <= at);
    const now = rows.at(-1),
        previous = rows.at(-2),
        wall = now?.[side];
    if (!wall || !now) return null;
    let i = rows.length - 1;
    while (i > 0 && rows[i - 1][side]?.leader.strike === wall.leader.strike && rows[i].at - rows[i - 1].at <= 120000)
        i--;
    const oi = (row: Observation | undefined, strike: number) =>
        row?.interest.find((v) => v[0] === strike)?.[side === 'call' ? 1 : 2];
    function change(strike: number) {
        const a = oi(now, strike),
            b = oi(previous, strike);
        return a === undefined || b === undefined ? null : round(a - b);
    }
    const prior = previous?.[side]?.leader.strike;
    return {
        original: rows[0][side]?.leader.strike,
        prior,
        since: rows[i].at,
        leaderChange: change(wall.leader.strike),
        runnerChange: wall.runner ? change(wall.runner.strike) : null,
        priorChange: prior ? change(prior) : null,
        competing: wall.margin !== null && wall.margin <= 10,
        moved: !!prior && prior !== wall.leader.strike,
        wall,
    };
}
// Match trailing elapsed time to remaining tenor, rounded to the closest full bar.
export function realized(bars: readonly { time: number; close: number }[], step: number, days: number, at: number) {
    const n = Math.round((days * 86400) / step);
    const end = bars.findLastIndex((b) => b.time + step <= at / 1000);
    if (n < 2 || end < n || at / 1000 - bars[end].time >= 2 * step) return null;
    let sum = 0;
    for (let i = end - n + 1; i <= end; i++) {
        if (bars[i].time - bars[i - 1].time !== step || !(bars[i].close > 0 && bars[i - 1].close > 0)) return null;
        sum += Math.log(bars[i].close / bars[i - 1].close) ** 2;
    }
    return Math.sqrt((sum * 365 * 86400) / (n * step)) * 100;
}

export function appendObservation(rows: Observation[], next: Observation) {
    const last = rows.at(-1);
    if (last && next.at <= last.at) return rows;
    const changed =
        !last ||
        last.expiry !== next.expiry ||
        (['call', 'put'] as const).some((side) => {
            const a = last[side],
                b = next[side];
            return (
                a?.leader.strike !== b?.leader.strike ||
                a?.runner?.strike !== b?.runner?.strike ||
                (a?.margin ?? 100) <= 10 !== (b?.margin ?? 100) <= 10
            );
        });
    if (!changed && last && next.at - last.at < 60000) return rows;
    if (rows.length < 180) return [...rows, next];
    // Preserve the first strike and the original projected move of the current front expiry.
    const anchor = rows.find((r) => r.expiry === next.expiry && r.move && r.forward);
    const keep = anchor && anchor !== rows[0] ? [rows[0], anchor] : [rows[0]];
    return [...keep, ...rows.filter((r) => !keep.includes(r)).slice(-(179 - keep.length)), next];
}

/**
 * Convert serialized `lab.factors` tuples `[strike, putFlag, expiryMs, oiBtc, ivDecimal, F/S, tte]`
 * into D.2 `OptionContractInput` rows without altering `/api/deribit` payloads or `Lab` contracts.
 */
export function contractsFromLabFactors(lab: Pick<Lab, 'spot' | 'factors' | 'terms'> | null | undefined): OptionContractInput[] {
    if (!lab || !Array.isArray(lab.factors) || !Number.isFinite(lab.spot) || lab.spot <= 0) return [];
    return lab.factors
        .filter((r) => Array.isArray(r) && r.length >= 7)
        .map((r) => {
            const strike = Number(r[0]);
            const isPut = Number(r[1]) === 1;
            const expiryMs = Number(r[2]);
            const oi = Number(r[3]);
            const ivDecimal = Number(r[4]);
            const forwardRatio = Number(r[5]);
            const tte = Number(r[6]);
            const expiryStr = Number.isFinite(expiryMs) && expiryMs > 0
                ? new Date(expiryMs).toISOString().slice(0, 10)
                : 'UNKNOWN';
            return {
                strike,
                type: isPut ? ('put' as const) : ('call' as const),
                expiryStr,
                openInterest: oi,
                ivDecimal,
                tte,
                underlyingPrice: Number.isFinite(forwardRatio) && forwardRatio > 0 ? lab.spot * forwardRatio : lab.spot,
                currency: 'BTC' as const,
                contractMultiplier: 1,
            };
        });
}
