import {
    computeIndependentRankings,
    contractsFromLabFactors,
    evaluateWallCompetition,
} from '../options/options-lab';
import type { NetDriftSummaryV1 } from '../options/net-drift';
import type { TrueFlowSnapshotV1 } from '../orderflow/true-flow-contracts';
import type { TerrainDataContractV2 } from '../terrain/types';
import type { JevLevelFrame } from '../amt/jev-level-watch';
import {
    selectSignificantNearbyZones,
    type JevZoneLevelInput,
    type JevZoneLevelKind,
} from './zone-selector';
import {
    createInitialJevStrategyState,
    evaluateJevStrategyState,
    explainJevDecision,
    type JevBias,
    type JevStrategyExplanation,
} from './jev-state-machine';

export interface LiveJevStrategyDecision {
    readonly explanation: JevStrategyExplanation;
    readonly selectedZoneLabel: string;
    readonly nearbyZoneCount: number;
    readonly details: {
        readonly optionsTimestampIso: string | null;
        readonly driftTimestampIso: string | null;
        readonly spotPrice: number | null;
        readonly netGexFormatted: string;
        readonly topWallSummary: string;
        readonly concentrationSummary: string;
        readonly competitionSummary: string;
        readonly oiDelayNotice: string;
        readonly skewSummary: string;
        readonly ivVsRvSummary: string;
        readonly driftSummary: string;
        readonly tdiSummary: string;
        readonly depthSummary: string;
        readonly staleNotices: readonly string[];
    };
}

const MAX_FEED_AGE_MS = 120_000;

function mapAmtSourceToZoneKind(source: string): JevZoneLevelKind | null {
    if (source === 'VAH') return 'VAH';
    if (source === 'VAL') return 'VAL';
    if (source === 'POC' || source === 'HVN') return 'POC';
    if (source === 'VWAP' || source === 'AVWAP') return 'VWAP_BAND';
    if (source === 'PRIOR_EXTREME') return 'PRIOR_EXTREME';
    if (source === 'OPTIONS_CALL' || source === 'OPTIONS_PUT') return 'GAMMA_CONCENTRATION';
    if (source === 'IV_EXPECTED_MOVE') return 'EXPECTED_MOVE';
    if (source === 'USER') return 'USER_ZONE';
    return null;
}

function fmtUsd(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) return 'Unavailable';
    return value.toLocaleString('en-US', {
        style: 'currency',
        currency: 'USD',
        notation: 'compact',
        maximumFractionDigits: 2,
    });
}

function isFresh(ms: number | null, nowMs: number): boolean {
    return ms !== null && Number.isFinite(ms) && ms <= nowMs && nowMs - ms <= MAX_FEED_AGE_MS;
}

export function buildLiveJevStrategyDecision(params: {
    data: TerrainDataContractV2;
    frame: JevLevelFrame | null;
    trueFlowSnapshot?: TrueFlowSnapshotV1 | null;
    netDrift?: NetDriftSummaryV1 | null;
    dataMode: 'LIVE' | 'DEMO' | 'DEGRADED';
    replayActive: boolean;
    nowMs: number;
    timeframeLabel: string;
}): LiveJevStrategyDecision {
    const { data, frame, trueFlowSnapshot, netDrift, dataMode, replayActive, nowMs, timeframeLabel } = params;
    const staleNotices: string[] = [];
    const missingFeeds: string[] = [];

    const optionsTsMs = Date.parse(data.timestamp);
    const optionsLiveAndFresh = dataMode === 'LIVE' && data.dataMode === 'LIVE' && isFresh(optionsTsMs, nowMs);
    if (dataMode === 'DEMO') missingFeeds.push('live-market-feed (DEMO mode)');
    if (dataMode === 'DEGRADED') missingFeeds.push('market-feed-degraded');
    if (replayActive) missingFeeds.push('historical-fixed-tf-options-sync');
    if (dataMode === 'LIVE' && !optionsLiveAndFresh) {
        staleNotices.push('Options snapshot stale or unavailable');
        missingFeeds.push('deribit-options-snapshot');
    }

    const driftTsMs = netDrift?.fetchedAt ? Date.parse(netDrift.fetchedAt) : null;
    const driftLiveAndFresh =
        dataMode === 'LIVE' && netDrift != null && netDrift.tradeCount > 0 && isFresh(driftTsMs, nowMs);
    if (dataMode === 'LIVE' && !driftLiveAndFresh) {
        staleNotices.push('Net Drift tape empty or stale');
    }

    const spot = Number.isFinite(frame?.spot) && (frame?.spot ?? 0) > 0
        ? frame!.spot
        : Number.isFinite(data.spotPrice) && data.spotPrice > 0
          ? data.spotPrice
          : 0;

    // Build zone inputs from current frame levels (if any) + options walls
    const zoneInputs: JevZoneLevelInput[] = [];
    if (frame?.levels?.length) {
        for (const lvl of frame.levels) {
            const kind = mapAmtSourceToZoneKind(lvl.source);
            if (!kind || !Number.isFinite(lvl.price) || lvl.price <= 0) continue;
            zoneInputs.push({
                id: lvl.id,
                label: lvl.label,
                price: lvl.price,
                kind,
            });
        }
    }
    if (optionsLiveAndFresh && data.keyLevels?.callWall?.strike) {
        zoneInputs.push({
            id: 'd2-call-wall',
            label: `Call wall ${Math.round(data.keyLevels.callWall.strike)}`,
            price: data.keyLevels.callWall.strike,
            kind: 'GAMMA_CONCENTRATION',
        });
    }
    if (optionsLiveAndFresh && data.keyLevels?.putWall?.strike) {
        zoneInputs.push({
            id: 'd2-put-wall',
            label: `Put wall ${Math.round(data.keyLevels.putWall.strike)}`,
            price: data.keyLevels.putWall.strike,
            kind: 'GAMMA_CONCENTRATION',
        });
    }

    const selectedZones = spot > 0 ? selectSignificantNearbyZones(zoneInputs, spot, { maxZones: 3 }) : [];
    const primaryZone = selectedZones[0] ?? null;

    // Compute D.2 concentration & competition cleanly from lab.factors
    let topWallSummary = 'Unavailable';
    let concentrationSummary = 'Unavailable';
    let competitionSummary = 'Unavailable';
    let skewSummary = 'Unavailable';
    let ivVsRvSummary = 'Unavailable';

    if (data.lab && Array.isArray(data.lab.factors) && data.lab.factors.length > 0 && data.lab.spot > 0) {
        const rankings = computeIndependentRankings(contractsFromLabFactors(data.lab), data.lab.spot, {
            expiryScope: { label: 'ACTIVE', predicate: () => true },
            assumption: 'CALL_POS_PUT_NEG_ASSUMPTION',
        });
        const putLeader = rankings.put.grossSideGex.leader;
        const putRunner = rankings.put.grossSideGex.runner;
        const callLeader = rankings.call.grossSideGex.leader;
        const comp = evaluateWallCompetition(
            putLeader ? Math.abs(putLeader.value) : null,
            putRunner ? Math.abs(putRunner.value) : null,
        );
        topWallSummary = `P1 ${putLeader ? `$${putLeader.strike.toLocaleString('en-US')}` : '—'} · C1 ${callLeader ? `$${callLeader.strike.toLocaleString('en-US')}` : '—'}`;
        concentrationSummary = `P1 ${putLeader?.concentrationPct != null ? `${Math.round(putLeader.concentrationPct)}%` : '—'} · C1 ${callLeader?.concentrationPct != null ? `${Math.round(callLeader.concentrationPct)}%` : '—'}`;
        competitionSummary =
            comp.ratio != null ? `${comp.ratio.toFixed(2)} (${comp.band}, unvalidated)` : comp.band;

        const front = data.lab.terms?.[0];
        if (front && front.rr25 != null && Number.isFinite(front.rr25)) {
            skewSummary = `${front.rr25.toFixed(2)} pts (25Δ Call − Put)`;
        }
        if (front && front.atm != null && Number.isFinite(front.atm)) {
            ivVsRvSummary = `ATM IV ${front.atm.toFixed(1)}% · Matched RV requires live closed bars`;
        }
    }

    const netGex = data.summary?.netGex;
    const gammaRegime = !optionsLiveAndFresh || netGex == null || !Number.isFinite(netGex)
        ? 'Unavailable (modeled gamma requires fresh live chain)'
        : netGex >= 0
          ? 'Estimated positive gamma (modeled assumption)'
          : 'Estimated negative gamma (modeled assumption)';

    const driftSummary = driftLiveAndFresh
        ? `${fmtUsd(netDrift!.netDriftUsd)} signed premium (${netDrift!.tradeCount} prints; not underlying delta)`
        : 'Unavailable / stale';

    const depthSummary = trueFlowSnapshot
        ? `Executed tape available (${timeframeLabel} view); L2 replenishment requires synchronized live book`
        : 'Unavailable (no live synchronized depth/trade stream)';

    const directionalBias: JevBias = !optionsLiveAndFresh ? 'UNAVAILABLE' : 'NEUTRAL';
    const localBias: JevBias = !optionsLiveAndFresh ? 'UNAVAILABLE' : 'NEUTRAL';
    const requiredFeedsHealthy = missingFeeds.length === 0 && spot > 0 && primaryZone !== null;

    const strategyInput = {
        price: spot > 0 ? spot : 1,
        zoneLow: primaryZone?.zoneLow ?? (spot > 0 ? spot - 100 : 1),
        zoneHigh: primaryZone?.zoneHigh ?? (spot > 0 ? spot + 100 : 2),
        zoneId: primaryZone?.zoneId ?? null,
        zoneLabel: primaryZone ? primaryZone.summary : 'No qualifying nearby zone',
        zoneComponents: primaryZone?.contributingLevels.map((l) => l.label) ?? [],
        requiredFeedsHealthy,
        missingFeeds,
        directionalBias,
        localBias,
        regime: gammaRegime,
        reaction: requiredFeedsHealthy ? 'Monitoring live zone interaction' : 'Insufficient live evidence',
        optionsContext: {
            gammaRegime,
            strikeSummary: topWallSummary,
            shareSummary: concentrationSummary,
            oiTrend: 'Deribit public OI delayed ~8h',
            skewTrend: skewSummary,
            ivVsRv: ivVsRvSummary,
        },
        executionEvidence: {
            netDrift: driftSummary,
            replenishment: depthSummary,
        },
    };

    const initial = createInitialJevStrategyState(nowMs);
    const evaluated = evaluateJevStrategyState(initial, strategyInput, nowMs);
    const explanation = explainJevDecision(evaluated, strategyInput);

    return {
        explanation,
        selectedZoneLabel: primaryZone
            ? `$${primaryZone.zoneLow.toLocaleString('en-US')}–$${primaryZone.zoneHigh.toLocaleString('en-US')} (${primaryZone.independentVoteCount} fam)`
            : 'None in range',
        nearbyZoneCount: selectedZones.length,
        details: {
            optionsTimestampIso: Number.isFinite(optionsTsMs) ? new Date(optionsTsMs).toISOString() : null,
            driftTimestampIso: driftTsMs != null && Number.isFinite(driftTsMs) ? new Date(driftTsMs).toISOString() : null,
            spotPrice: spot > 0 ? spot : null,
            netGexFormatted: optionsLiveAndFresh ? fmtUsd(netGex) : 'Unavailable',
            topWallSummary,
            concentrationSummary,
            competitionSummary,
            oiDelayNotice: 'Deribit public OI delayed ~8h; dealer inventory unverified',
            skewSummary,
            ivVsRvSummary,
            driftSummary,
            tdiSummary: 'See lower TDI pane when enabled (optional confirmation)',
            depthSummary,
            staleNotices,
        },
    };
}
