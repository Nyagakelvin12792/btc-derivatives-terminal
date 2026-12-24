import type { OptionsWallMetricMode } from '../dashboard/ux21-store';
import type { IvWallReactionEventV1 } from './iv-walls';
import {
    computeIndependentRankings,
    contractsFromLabFactors,
    type IndependentRankingsResult,
    type Lab,
} from './options-lab';

// The list and Options Lab use one snapshot, scope and ranking rule.
export function rankOptionSnapshot(lab: Lab | undefined | null, scope: string) {
    if (!lab) return null;
    return computeIndependentRankings(contractsFromLabFactors(lab), lab.spot, {
        expiryScope: { label: scope, predicate: () => true },
        assumption: 'CALL_POS_PUT_NEG_ASSUMPTION',
    });
}

export function callWallRows(rankings: IndependentRankingsResult | null, metric: OptionsWallMetricMode, spot: number) {
    if (!rankings || !Number.isFinite(spot) || spot <= 0) return [];
    const { call } = rankings;
    const ranking = metric === 'OI' ? call.oi : metric === 'NET_GEX' ? call.netGex : call.grossSideGex;
    const max = ranking.leader?.value;
    if (!max || !Number.isFinite(max) || max <= 0) return [];
    return ranking.ranked.map(({ rank, strike, value }) => ({
        rank,
        strike,
        value,
        strength: 100 * (value / max),
        distance: (100 * (strike - spot)) / spot,
    }));
}

export interface WallTests {
    held: number;
    tests: number;
}

export function observedCallTests(events: readonly IvWallReactionEventV1[], asOf: number, side: 'call' | 'put' = 'call') {
    const byStrike = new Map<number, WallTests>();
    const seen = new Set<string>();
    const start = asOf - 7 * 86400000;
    for (const event of events) {
        if (event?.source !== 'OBSERVED_OI' || event.wallType !== (side === 'call' ? 'CALL_IV_WALL' : 'PUT_IV_WALL')) continue;
        const { wallStrike, timestampMs, touchedAtMs, reaction } = event;
        // Only completed hourly tests of the exact strike count, once per touch.
        if (
            !Number.isFinite(wallStrike) ||
            wallStrike <= 0 ||
            !Number.isFinite(timestampMs) ||
            touchedAtMs == null ||
            !Number.isFinite(touchedAtMs) ||
            touchedAtMs < start ||
            touchedAtMs >= timestampMs ||
            timestampMs > asOf
        )
            continue;
        const held = reaction === 'BOUNCE' || reaction === 'SWEEP_RECLAIM';
        if (!held && reaction !== 'BREAKOUT_CLOSE') continue;
        const key = wallStrike + '/' + touchedAtMs;
        if (seen.has(key)) continue;
        seen.add(key);
        const counts = byStrike.get(wallStrike) ?? { held: 0, tests: 0 };
        counts.tests++;
        if (held) counts.held++;
        byStrike.set(wallStrike, counts);
    }
    return byStrike;
}
