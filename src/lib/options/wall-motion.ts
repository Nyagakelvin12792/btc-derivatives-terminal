import type { Frame, Side } from './major-walls';
import { minute } from './wall-confluence';

type Rank = { strike: number; value: number };
type Reading = { top: Rank[]; gexCenter: number; oiCenter: number };
export type RankSample = { at: number; expiry: number; call: Reading | null; put: Reading | null };
export type Motion = {
    hits: number;
    coverage: number;
    gap: number | null;
    leader: number;
    gexShift: number | null;
    oiShift: number | null;
};

// Use the full raw side for the centroids, regardless of visible chart count.
export function rankSample(frame: Frame, expiry: number): RankSample | undefined {
    if (frame.scope !== '0D' || !(expiry > frame.at && expiry - frame.at <= 86400000)) return;
    const keys = Object.entries(frame.levels);
    if (!keys.length || keys.some(([, l]) => l.contracts !== String(expiry))) return;
    function read(side: Side): Reading | null {
        let g = 0,
            o = 0,
            gs = 0,
            os = 0;
        const ranks: Rank[] = [];
        for (const [key, l] of keys) {
            if (!key.startsWith(side + '/')) continue;
            const strike = Number(key.split('/')[1]);
            g += l.gex;
            o += l.oi;
            gs += strike * l.gex;
            os += strike * l.oi;
            if (l.gex > 0) ranks.push({ strike, value: l.gex });
        }
        if (!(g > 0 && o > 0)) return null;
        return {
            top: ranks.sort((a, b) => b.value - a.value || a.strike - b.strike).slice(0, 2),
            gexCenter: gs / g,
            oiCenter: os / o,
        };
    }
    return { at: frame.at, expiry, call: read('call'), put: read('put') };
}
const slot = (at: number) => Math.floor(at / minute);
export function recordRanks(history: RankSample[] = [], sample: RankSample) {
    if ((history.at(-1)?.at ?? 0) > sample.at) return history;
    const n = slot(sample.at);
    return [...history.filter((r) => r.expiry === sample.expiry && slot(r.at) > n - 30 && slot(r.at) < n), sample];
}
export function motion(history: RankSample[], side: Side, strike: number): Motion | undefined {
    const last = history.at(-1),
        now = last?.[side];
    if (!last || !now) return;
    const prior = history.find((r) => slot(r.at) === slot(last.at) - 15)?.[side];
    const [first, second] = now.top;
    const seen = history.filter((r) => r[side]);
    return {
        hits: seen.filter((r) => r[side]!.top.some((x) => x.strike === strike)).length,
        coverage: seen.length,
        gap: second ? (first.value - second.value) / second.value : null,
        leader: first.strike,
        gexShift: prior ? now.gexCenter - prior.gexCenter : null,
        oiShift: prior ? now.oiCenter - prior.oiCenter : null,
    };
}
export function motionText(m: Motion) {
    const shift = (v: number | null) =>
        v == null ? '—' : (v > 0 ? '+' : '') + Math.round(v).toLocaleString('en-US');
    return (
        'Top two ' +
        m.hits +
        '/' +
        m.coverage +
        ' (' +
        Math.round((100 * m.hits) / m.coverage) +
        '%) · Coverage ' +
        m.coverage +
        '/30 min · Leader ' +
        m.leader.toLocaleString('en-US') +
        ' · Gap ' +
        (m.gap == null ? '—' : (100 * m.gap).toFixed(1) + '%') +
        ' · 15m strike migration ($) · GEX ' +
        shift(m.gexShift) +
        ' · OI ' +
        shift(m.oiShift)
    );
}

// Chart only. Each slot has an incumbent and one challenger. A minute can
// contribute at most once. Disappearing contracts are removed immediately.
type Seat = { strike: number; challenger?: number; streak: number };
export type Display = { key: string; at: number; seats: Seat[] };
export function stabilize(
    prev: Display | undefined,
    key: string,
    at: number,
    ranked: readonly Rank[],
    count: number,
): Display {
    const elapsed = slot(at) - slot(prev?.at ?? 0);
    const prior = prev?.key === key && elapsed >= 0 && elapsed <= 1 ? prev.seats : [];
    const remaining = ranked.slice();
    const seats: Seat[] = [];
    while (remaining.length && seats.length < count) {
        const old = prior[seats.length],
            best = remaining[0];
        const i = old ? remaining.findIndex((r) => r.strike === old.strike) : -1;
        const streak = old?.challenger === best.strike ? old.streak + elapsed : 1;
        const retain = i > 0 && streak < 3 && Math.abs(best.value) * 10 < 11 * Math.abs(remaining[i].value);
        const [shown] = remaining.splice(retain ? i : 0, 1);
        seats.push(
            retain
                ? { strike: shown.strike, challenger: best.strike, streak }
                : { strike: shown.strike, streak: 0 },
        );
    }
    return { key, at, seats };
}
