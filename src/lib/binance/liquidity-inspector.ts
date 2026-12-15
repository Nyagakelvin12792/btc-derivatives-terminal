import type { LiquidityHeatmapFrame, LiquiditySequenceState, MarketVenue } from './types';

export type LiquidityNetChangeStatus =
    | 'OBSERVED_ADDITION'
    | 'OBSERVED_WITHDRAWAL'
    | 'UNCHANGED'
    | 'FIRST_SAMPLE'
    | 'GAP_UNAVAILABLE';

export type LiquidityExecutionStatus = 'MEASURED' | 'UNAVAILABLE';
export type LiquidityReplenishmentStatus = 'POSSIBLE_REPLENISHMENT' | 'NOT_OBSERVED' | 'UNAVAILABLE';

export interface InspectLiquidityCellInput {
    frames: readonly LiquidityHeatmapFrame[];
    targetTimeMs: number;
    targetPrice: number;
    targetSide?: 'BID' | 'ASK';
    venue: MarketVenue;
    sequenceState: LiquiditySequenceState;
    executedNotionalUsdAtPrice?: number | null;
    replenishmentDetected?: boolean | null;
    maxContiguousGapMs?: number;
}

export interface LiquidityCellInspection {
    sampledTimeMs: number;
    price: number;
    venue: MarketVenue;
    side: 'BID' | 'ASK';
    displayedUsd: number;
    previousDisplayedUsd: number | null;
    netChangeUsd: number | null;
    netChangeStatus: LiquidityNetChangeStatus;
    executedUsd: number | null;
    executionStatus: LiquidityExecutionStatus;
    replenishmentStatus: LiquidityReplenishmentStatus;
    disclosure: string;
}

export interface LiquidityCoverageSummaryInput {
    frames: readonly LiquidityHeatmapFrame[];
    state: LiquiditySequenceState;
    venue: MarketVenue;
    gapCount: number;
    startedAtMs?: number | null;
    endedAtMs?: number | null;
}

export interface LiquidityCoverageSummary {
    venue: MarketVenue;
    state: LiquiditySequenceState;
    retainedFrames: number;
    firstSampleMs: number | null;
    lastSampleMs: number | null;
    gapCount: number;
    hasHistory: boolean;
    coverageLabel: string;
}

const DEFAULT_MAX_CONTIGUOUS_GAP_MS = 10_000;

function findPriceLevel(
    frame: LiquidityHeatmapFrame,
    targetPrice: number,
    targetSide?: 'BID' | 'ASK',
) {
    let best: LiquidityHeatmapFrame['levels'][number] | null = null;
    let bestDist = Infinity;
    for (const lvl of frame.levels) {
        if (targetSide && lvl.side !== targetSide) continue;
        const d = Math.abs(lvl.price - targetPrice);
        if (d < bestDist && d <= 25) {
            best = lvl;
            bestDist = d;
        }
    }
    return best;
}

export function inspectLiquidityCell(input: InspectLiquidityCellInput): LiquidityCellInspection | null {
    const {
        frames,
        targetTimeMs,
        targetPrice,
        targetSide,
        venue,
        sequenceState,
        executedNotionalUsdAtPrice,
        replenishmentDetected,
        maxContiguousGapMs = DEFAULT_MAX_CONTIGUOUS_GAP_MS,
    } = input;

    if (!frames.length || !Number.isFinite(targetTimeMs) || !Number.isFinite(targetPrice)) {
        return null;
    }

    // Locate frame closest to targetTimeMs
    let frameIndex = 0;
    let bestTimeDist = Infinity;
    for (let i = 0; i < frames.length; i++) {
        const d = Math.abs(frames[i].eventTime - targetTimeMs);
        if (d < bestTimeDist) {
            bestTimeDist = d;
            frameIndex = i;
        }
    }

    const frame = frames[frameIndex];
    const level = findPriceLevel(frame, targetPrice, targetSide);
    if (!level) return null;

    const executedUsd =
        typeof executedNotionalUsdAtPrice === 'number' && Number.isFinite(executedNotionalUsdAtPrice)
            ? Math.max(0, executedNotionalUsdAtPrice)
            : null;
    const executionStatus: LiquidityExecutionStatus = executedUsd !== null ? 'MEASURED' : 'UNAVAILABLE';

    const replenishmentStatus: LiquidityReplenishmentStatus =
        sequenceState !== 'LIVE' || executionStatus === 'UNAVAILABLE'
            ? 'UNAVAILABLE'
            : replenishmentDetected
              ? 'POSSIBLE_REPLENISHMENT'
              : 'NOT_OBSERVED';

    // Determine contiguous previous observation
    let previousDisplayedUsd: number | null = null;
    let netChangeUsd: number | null = null;
    let netChangeStatus: LiquidityNetChangeStatus = 'FIRST_SAMPLE';

    if (sequenceState !== 'LIVE') {
        netChangeStatus = 'GAP_UNAVAILABLE';
    } else if (frameIndex > 0) {
        const prevFrame = frames[frameIndex - 1];
        const dtMs = frame.eventTime - prevFrame.eventTime;
        const seqBroken =
            prevFrame.lastUpdateId > 0 &&
            frame.lastUpdateId > 0 &&
            frame.lastUpdateId < prevFrame.lastUpdateId;
        if (dtMs <= 0 || dtMs > maxContiguousGapMs || seqBroken) {
            netChangeStatus = 'GAP_UNAVAILABLE';
        } else {
            const prevLvl = findPriceLevel(prevFrame, level.price, level.side);
            previousDisplayedUsd = prevLvl ? prevLvl.notionalUsd : 0;
            netChangeUsd = level.notionalUsd - previousDisplayedUsd;
            if (Math.abs(netChangeUsd) < 1) {
                netChangeUsd = 0;
                netChangeStatus = 'UNCHANGED';
            } else if (netChangeUsd > 0) {
                netChangeStatus = 'OBSERVED_ADDITION';
            } else {
                netChangeStatus = 'OBSERVED_WITHDRAWAL';
            }
        }
    }

    let disclosure = 'Resting depth reflects visible book size at snapshot time.';
    if (netChangeStatus === 'GAP_UNAVAILABLE') {
        disclosure = 'Sequence gap or resync present; net change suppressed until book resynchronizes.';
    } else if (
        netChangeStatus === 'OBSERVED_WITHDRAWAL' &&
        (executedUsd === null || executedUsd < Math.abs(netChangeUsd ?? 0))
    ) {
        disclosure =
            'Displayed resting liquidity decreased without matching executions; cancellation/withdrawal intent is not observable.';
    } else if (replenishmentStatus === 'POSSIBLE_REPLENISHMENT') {
        disclosure =
            'Observed executions coincided with refreshed displayed size at this price (possible replenishment).';
    }

    return {
        sampledTimeMs: frame.eventTime,
        price: level.price,
        venue,
        side: level.side,
        displayedUsd: level.notionalUsd,
        previousDisplayedUsd,
        netChangeUsd,
        netChangeStatus,
        executedUsd,
        executionStatus,
        replenishmentStatus,
        disclosure,
    };
}

export function summarizeLiquidityCoverage(input: LiquidityCoverageSummaryInput): LiquidityCoverageSummary {
    const firstSampleMs =
        input.startedAtMs ?? (input.frames.length > 0 ? input.frames[0].eventTime : null);
    const lastSampleMs =
        input.endedAtMs ?? (input.frames.length > 0 ? input.frames[input.frames.length - 1].eventTime : null);
    const retainedFrames = input.frames.length;
    const hasHistory = retainedFrames > 0 && firstSampleMs !== null && lastSampleMs !== null;

    if (!hasHistory) {
        return {
            venue: input.venue,
            state: input.state,
            retainedFrames: 0,
            firstSampleMs: null,
            lastSampleMs: null,
            gapCount: input.gapCount,
            hasHistory: false,
            coverageLabel: `${input.venue} · ${input.state} · No retained depth history (${input.gapCount} gaps)`,
        };
    }

    const startUtc = new Date(firstSampleMs).toISOString().slice(11, 19);
    const endUtc = new Date(lastSampleMs).toISOString().slice(11, 19);
    return {
        venue: input.venue,
        state: input.state,
        retainedFrames,
        firstSampleMs,
        lastSampleMs,
        gapCount: input.gapCount,
        hasHistory: true,
        coverageLabel: `${input.venue} · ${input.state} · ${retainedFrames} frames (${startUtc}–${endUtc} UTC, ${input.gapCount} gaps)`,
    };
}
