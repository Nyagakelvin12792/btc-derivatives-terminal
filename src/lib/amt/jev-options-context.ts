import type { TerrainDataContractV2 } from '../terrain/types';
import type { IvWallSnapshotV1 } from '../options/iv-walls';
import type { NetDriftSummaryV1 } from '../options/net-drift';
import type { AmtLevelInput } from './amt-visit-analyzer';

const MAX_AGE_MS = 120_000;
const fresh = (timestamp: number, now: number) => Number.isFinite(timestamp) && timestamp <= now && now - timestamp <= MAX_AGE_MS;
const positive = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

export interface JevOptionsContext {
    available: boolean;
    observedAtMs: number | null;
    dteBucket: string;
    levels: AmtLevelInput[];
    optionsSummary: string;
    drift: {
        available: boolean;
        signedPremiumUsd: number | null;
        bias: 'POSITIVE' | 'NEGATIVE' | 'BALANCED' | 'UNAVAILABLE';
        sampleStartMs: number | null;
        sampleEndMs: number | null;
        summary: string;
    };
}

/** Only observed, current inputs become watch levels. Never use demo wall or default-IV fallbacks. */
export function buildJevOptionsContext(data: TerrainDataContractV2, iv: IvWallSnapshotV1,
    drift: NetDriftSummaryV1 | null | undefined, dteBucket: string, nowMs: number, enabled: boolean): JevOptionsContext {
    const observedAt = Date.parse(data.timestamp);
    const available = enabled && data.dataMode === 'LIVE' && fresh(observedAt, nowMs);
    const levels: AmtLevelInput[] = [];
    const add = (id: string, label: string, source: AmtLevelInput['source'], price: number | undefined) => {
        if (available && positive(price)) levels.push({ id, source, label, price,
            anchorLabel: `Deribit ${dteBucket} snapshot ${data.timestamp}`, observedAtMs: observedAt, dteBucket });
    };
    add('options-call-wall', 'Call wall concentration', 'OPTIONS_CALL', data.keyLevels?.callWall?.strike);
    add('options-put-wall', 'Put wall concentration', 'OPTIONS_PUT', data.keyLevels?.putWall?.strike);
    const nearCells = (data.surfaceGrid ?? []).flat().filter((c) => c && c.observed)
        .sort((a, b) => Math.abs(a.strike - data.spotPrice) - Math.abs(b.strike - data.spotPrice)).slice(0, 10)
        .filter((c) => c.iv !== null && Number.isFinite(c.iv));
    const ivObserved = nearCells.length > 0 && nearCells.every((c) => c.iv !== null && c.iv > 0) &&
        iv.source === 'DERIBIT_LIVE' && iv.dteBucket === dteBucket && fresh(iv.timestampMs, nowMs) &&
        positive(iv.atmIvPct) && positive(iv.expectedMove1SigmaUsd);
    if (ivObserved) {
        add('iv-em-upper-1', '+1 expected move (IV)', 'IV_EXPECTED_MOVE', iv.upper1Sigma);
        add('iv-em-lower-1', '-1 expected move (IV)', 'IV_EXPECTED_MOVE', iv.lower1Sigma);
        add('iv-em-upper-2', '+2 expected move (IV)', 'IV_EXPECTED_MOVE', iv.upper2Sigma);
        add('iv-em-lower-2', '-2 expected move (IV)', 'IV_EXPECTED_MOVE', iv.lower2Sigma);
    }
    const series = drift?.series ?? [];
    const sampleStartMs = series[0]?.timestampMs ?? null;
    const printTimes = (drift?.recentPrints ?? []).map((p) => p.timestampMs);
    const sampleEndMs = printTimes.length ? Math.max(...printTimes) : null;
    const driftAvailable = enabled && drift != null && drift.dteBucket === dteBucket &&
        fresh(Date.parse(drift.fetchedAt), nowMs) && sampleStartMs !== null && sampleEndMs !== null &&
        sampleStartMs <= sampleEndMs && fresh(sampleEndMs, nowMs) &&
        printTimes.every((t) => Number.isFinite(t) && t <= Date.parse(drift.fetchedAt)) &&
        series.every((p, i) => Number.isFinite(p.timestampMs) && p.timestampMs <= nowMs &&
            (i === 0 || p.timestampMs >= series[i - 1].timestampMs)) &&
        Number.isFinite(drift.netDriftUsd) && Number.isFinite(drift.tradeCount) && drift.tradeCount > 0;
    const bias = !driftAvailable ? 'UNAVAILABLE' : drift.netDriftUsd > 0 ? 'POSITIVE' : drift.netDriftUsd < 0 ? 'NEGATIVE' : 'BALANCED';
    return {
        available, observedAtMs: available ? observedAt : null, dteBucket, levels,
        optionsSummary: available
            ? `${dteBucket} snapshot ${data.timestamp}. Call/put walls are OI-derived concentrations. OI has an 8-hour reporting delay, not live dealer inventory. ${ivObserved ? 'Expected-move bands use observed IV with the existing mixed-maturity estimator.' : 'Expected-move bands unavailable: observed IV is missing or stale.'} Coincident levels are proximity context, not independent votes.`
            : 'Options snapshot unavailable, stale, or synthetic. No options watch levels are supplied.',
        drift: {
            available: driftAvailable, signedPremiumUsd: driftAvailable ? drift.netDriftUsd : null, bias,
            sampleStartMs: driftAvailable ? sampleStartMs : null, sampleEndMs: driftAvailable ? sampleEndMs : null,
            summary: driftAvailable
                ? `${bias.toLowerCase()} signed premium flow: $${drift.netDriftUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })} over ${drift.tradeCount} option trades. Rolling sample begins in bucket ${new Date(sampleStartMs!).toISOString()}; latest observed print ${new Date(sampleEndMs!).toISOString()}. Reported bucket ${dteBucket}; trade expiry filtering is not verified. Premium flow is not delta exposure and may include spreads or hedges.`
                : 'Net Drift unavailable, stale, empty, or from a different expiry bucket.',
        },
    };
}

/** Supporting/opposing refers only to signed premium flow, never a standalone entry or veto. */
export function describeJevOptionsContext(context: JevOptionsContext | undefined, direction: 'LONG' | 'SHORT' | null,
    reference: number | null): string {
    if (!context) return 'Options and Net Drift context unavailable.';
    const nearby = positive(reference ?? undefined) ? context.levels.filter((l) => Math.abs(l.price - reference!) / reference! <= 0.001) : [];
    const proximity = nearby.length ? ` Nearby current context within 0.10%: ${nearby.map((l) => `${l.label} $${l.price.toFixed(0)}`).join(', ')}.` : '';
    const alignment = !context.drift.available || !direction ? '' : context.drift.bias === 'BALANCED'
        ? ' Premium flow is balanced.'
        : (direction === 'LONG') === (context.drift.bias === 'POSITIVE')
          ? ' Premium-flow sign supports the candidate direction, with unverified positioning intent.'
          : ' Premium-flow sign opposes the candidate direction. Review the conflict.';
    return `${context.optionsSummary}${proximity} ${context.drift.summary}${alignment} Context never replaces executed-flow and price confirmation.`;
}
