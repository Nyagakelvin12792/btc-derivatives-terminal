import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';
import { resolvePermittedDriftAtTime } from './study-pane-settings';

// A current aggregate cannot reconstruct what was published at an earlier cursor.
export function availableSnapshot(feed: NetDriftSummaryV1 | null, cutoff: number | null) {
    if (!feed || cutoff === null) return feed;
    return Date.parse(feed.fetchedAt) <= cutoff && (feed.sampleEndMs ?? Infinity) <= cutoff ? feed : null;
}

// Match the aggregation interval used by computeNetDrift, even for sparse expiries.
export function intervalMs(feed: NetDriftSummaryV1 | null) {
    return (feed?.sampleEndMs ?? 0) - (feed?.sampleStartMs ?? 0) > 6 * 3600000 ? 300000 : 60000;
}

export function driftPoint(feed: NetDriftSummaryV1 | null, seconds: number | null) {
    if (!feed || feed.coverageStatus !== 'MEASURED') return null;
    if (seconds === null) return feed.series.at(-1) ?? null;
    const ms = seconds * 1000;
    if (ms > Date.parse(feed.fetchedAt)) return null;
    const point = resolvePermittedDriftAtTime(feed.series, ms).point;
    return point && ms - point.timestampMs < intervalMs(feed) ? point : null;
}
