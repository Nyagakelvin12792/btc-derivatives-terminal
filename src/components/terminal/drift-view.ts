import type { NetDriftPoint, NetDriftSummaryV1 } from '../../lib/options/net-drift';
import { resolvePermittedDriftAtTime } from './study-pane-settings';

// A current aggregate cannot reconstruct what was published at an earlier cursor.
export function availableSnapshot(feed: NetDriftSummaryV1 | null, cutoff: number | null) {
    if (!feed || cutoff === null) return feed;
    return Date.parse(feed.fetchedAt) <= cutoff && (feed.sampleEndMs ?? Infinity) <= cutoff ? feed : null;
}

// Match the aggregation interval used by computeNetDrift, even for sparse expiries.
export function intervalMs(feed: NetDriftSummaryV1 | null) {
    if (feed?.bucketMs === 60000 || feed?.bucketMs === 300000) return feed.bucketMs;
    return (feed?.sampleEndMs ?? 0) - (feed?.sampleStartMs ?? 0) > 6 * 3600000 ? 300000 : 60000;
}

// Only presentation uses held balances. The tape, trade counts, drift changes
// and wall alerts always receive the original observations.
export function displayFlow(feed: NetDriftSummaryV1 | null): NetDriftPoint[] {
    if (!feed || feed.coverageStatus !== 'MEASURED') return [];
    const from = feed.coveredFromMs;
    const to = Math.min(feed.requestedEndMs ?? Infinity, Date.parse(feed.fetchedAt));
    const step = intervalMs(feed);
    if (from == null || !Number.isFinite(to) || from > to || to-from > 86_400_000) return feed.series;
    const result: NetDriftPoint[] = [];
    for (const [i, p] of feed.series.entries()) {
        result.push(p);
        const next = feed.series[i+1]?.timestampMs ?? Infinity;
        if (p.timestampMs + step < from) continue;
        for (let t=p.timestampMs+step; t<next && t<=to; t+=step) {
            result.push({...p,timestampMs:t,tradeCount:0,callVolumeUsd:0,putVolumeUsd:0,spotPrice:0});
        }
    }
    return result;
}

export function driftPoint(feed: NetDriftSummaryV1 | null, seconds: number | null) {
    if (!feed || feed.coverageStatus !== 'MEASURED') return null;
    if (seconds === null) return feed.series.at(-1) ?? null;
    const ms = seconds * 1000;
    if (ms > Date.parse(feed.fetchedAt)) return null;
    const point = resolvePermittedDriftAtTime(feed.series, ms).point;
    return point && !point.held && ms - point.timestampMs < intervalMs(feed) ? point : null;
}

// A live proximity observation against today's snapshot. Never backfill historical touches.
export function wallWatch(feed: NetDriftSummaryV1 | null, now: number) {
    if (!feed || feed.displayOnly || feed.coverageStatus !== 'MEASURED') return null;
    const last = feed.series.at(-1), prev = feed.series.at(-2);
    const age = now - Date.parse(feed.fetchedAt);
    const step = intervalMs(feed);
    if (!last || !prev || !(age >= 0 && age <= 120000) ||
        now - last.timestampMs > step + 120000 || now < last.timestampMs ||
        last.timestampMs - prev.timestampMs !== step) return null;
    const delta = last.netDriftUsd - prev.netDriftUsd;
    if (!(delta > 0)) return null;
    const near = (price: number, strike: number) => strike > 0 && Math.abs(price / strike - 1) <= 0.001 + Number.EPSILON;
    const level = (feed.wallLevels ?? []).filter(w => (w.id==='CALL_WALL'||w.id==='PUT_WALL') && near(last.spotPrice,w.strike) && near(prev.spotPrice,w.strike) && near(feed.spotPrice,w.strike))
        .sort((a,b)=>Math.abs(a.strike-feed.spotPrice)-Math.abs(b.strike-feed.spotPrice))[0];
    return level ? {level,delta} : null;
}

// Draw a continuous staircase even if an entire viewport falls inside an
// outage. Unknown minutes have no tape, price, change or hover observation.
export function plotBalances(feed:NetDriftSummaryV1|null):NetDriftPoint[]{
    const series=displayFlow(feed), step=intervalMs(feed);
    if(!series.length||!feed)return [];
    const out:NetDriftPoint[]=[];
    const cutoff=Math.min(feed.requestedEndMs??Infinity,Date.parse(feed.fetchedAt));
    for(const [i,p] of series.entries()){
        out.push(p);
        const next=series[i+1]?.timestampMs??Infinity;
        for(let t=p.timestampMs+step;t<next&&t<=cutoff&&out.length<45000;t+=step){
            out.push({...p,timestampMs:t,held:true,spotPrice:0,callVolumeUsd:0,putVolumeUsd:0,tradeCount:0});
        }
    }
    return out;
}
