import type { IndependentRankingsResult } from './options-lab';

type Sample = { at: number; values: Record<number, number> };
export type WallTrend = {
    scope: string;
    at: number;
    leader: number;
    since: number;
    samples: Sample[];
};
const minute = 60_000;

export function recordTrend(
    previous: WallTrend | null,
    scope: string,
    at: number,
    leader: number,
    calls: IndependentRankingsResult['call']['grossSideGex']['ranked'],
): WallTrend {
    // A bucket can change its expiry set at Deribit settlement.
    const epoch = (t: number) => Math.floor((t - 8 * 60 * minute) / (1440 * minute));
    const prior =
        previous &&
        previous.scope === scope &&
        epoch(previous.at) === epoch(at) &&
        at - previous.at <= 90_000 &&
        previous.at <= at
            ? previous
            : null;
    const samples = (prior?.samples ?? []).filter((s) => at - s.at <= 16 * minute);
    if (!samples.length || at - samples[samples.length - 1].at >= 30_000) {
        samples.push({ at, values: Object.fromEntries(calls.map((c) => [c.strike, c.value])) });
    }
    return { scope, at, leader, since: prior?.leader === leader ? prior.since : at, samples };
}

export function gexChange(trend: WallTrend, strike: number, current: number | undefined) {
    const target = trend.at - 15 * minute;
    const base = trend.samples.filter((s) => s.at <= target && target - s.at <= minute).at(-1)?.values[strike];
    if (!base || base <= 0 || !current || !Number.isFinite(current)) return null;
    const change = 100 * (current / base - 1);
    return Number.isFinite(change) ? change : null;
}
