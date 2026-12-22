/**
 * Release F (F.06) — Deterministic Level Reaction Classifier
 *
 * Pure, deterministic, Web-Worker-safe TypeScript (no DOM, window, React,
 * Date.now(), or Math.random()).
 *
 * Invariants:
 * - Uses explicit frozen baseline thresholds (`BASELINE_REACTION_THRESHOLDS`),
 *   honestly labeled `UNVALIDATED_BASELINE_HEURISTIC`.
 * - Distinguishes stalled aggression (possible absorption) from ordinary
 *   aggression with price progress, and fading participation (exhaustion)
 *   from mere CVD divergence.
 * - Preserves `higherTimeframeContradiction` without erasing observed local
 *   reaction.
 * - Never sets `replenishmentObserved: true` when `depthAvailable === false`.
 * - Never emits invented probabilities or confidence percentages.
 */

import type {
    CvdDivergence,
    EvidenceObservationStatus,
    SweepEvent,
} from './options-flow-evidence';

export interface ReactionThresholds {
    readonly minAggressionBtc: number;
    readonly maxProgressBpsForAbsorption: number;
    readonly exhaustionFadeRatio: number;
    readonly rejectionReturnBps: number;
    readonly acceptanceHoldBps: number;
    readonly consolidationBandBps: number;
}

export const BASELINE_REACTION_THRESHOLDS: ReactionThresholds = Object.freeze({
    minAggressionBtc: 25,
    maxProgressBpsForAbsorption: 8,
    exhaustionFadeRatio: 0.45,
    rejectionReturnBps: 12,
    acceptanceHoldBps: 12,
    consolidationBandBps: 15,
});

export type ReactionClassification =
    | 'POSSIBLE_BUY_ABSORPTION'
    | 'POSSIBLE_SELL_ABSORPTION'
    | 'EXHAUSTION'
    | 'REJECTION'
    | 'ACCEPTANCE'
    | 'CONSOLIDATION'
    | 'NEUTRAL_TWO_SIDED'
    | 'INSUFFICIENT_EVIDENCE';

export interface ReactionClassifierInput {
    readonly executedDeltaBtc: number | null | undefined;
    readonly priceProgressBps: number | null | undefined;

    readonly zoneLow?: number | null;
    readonly zoneHigh?: number | null;
    readonly currentPrice?: number | null;

    readonly sweepEvent?: SweepEvent | null;
    readonly returnFromExtremeBps?: number | null;
    readonly holdBeyondEdgeBps?: number | null;
    readonly acceptanceConfirmed?: boolean | null;
    readonly failedBreak?: boolean | null;

    readonly rangeWidthBps?: number | null;
    readonly rotationCount?: number | null;

    readonly currentParticipation?: number | null;
    readonly priorParticipation?: number | null;
    /** Recorded for audit only; CVD divergence alone never classifies EXHAUSTION. */
    readonly cvdDivergence?: CvdDivergence | null;

    readonly depthAvailable: boolean;
    readonly possibleReplenishment?: boolean | null;

    readonly higherTimeframeContradiction?: string | null;
    readonly inputStatus?: EvidenceObservationStatus | null;
}

export interface LevelReactionResult {
    readonly classification: ReactionClassification;
    readonly rationale: readonly string[];
    readonly executedDeltaBtc: number | null;
    readonly priceProgressBps: number | null;
    readonly participationFadeRatio: number | null;
    readonly replenishmentObserved: boolean;
    readonly depthStatus: 'AVAILABLE' | 'UNAVAILABLE';
    readonly higherTimeframeContradiction: string | null;
    readonly thresholdsUsed: ReactionThresholds;
    readonly basis: 'UNVALIDATED_BASELINE_HEURISTIC';
    readonly probabilitiesHidden: true;
    readonly probabilities: null;
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeFinite(value: unknown): value is number {
    return isFiniteNumber(value) && value >= 0;
}

function normalizeThresholds(thresholds: ReactionThresholds): ReactionThresholds {
    return Object.freeze({
        minAggressionBtc: thresholds.minAggressionBtc,
        maxProgressBpsForAbsorption: thresholds.maxProgressBpsForAbsorption,
        exhaustionFadeRatio: thresholds.exhaustionFadeRatio,
        rejectionReturnBps: thresholds.rejectionReturnBps,
        acceptanceHoldBps: thresholds.acceptanceHoldBps,
        consolidationBandBps: thresholds.consolidationBandBps,
    });
}

function normalizeContradiction(value: string | null | undefined): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function hasValidThresholds(t: ReactionThresholds): boolean {
    return (
        isFiniteNumber(t.minAggressionBtc) &&
        t.minAggressionBtc > 0 &&
        isNonNegativeFinite(t.maxProgressBpsForAbsorption) &&
        isFiniteNumber(t.exhaustionFadeRatio) &&
        t.exhaustionFadeRatio > 0 &&
        t.exhaustionFadeRatio < 1 &&
        isFiniteNumber(t.rejectionReturnBps) &&
        t.rejectionReturnBps > 0 &&
        isFiniteNumber(t.acceptanceHoldBps) &&
        t.acceptanceHoldBps > 0 &&
        isFiniteNumber(t.consolidationBandBps) &&
        t.consolidationBandBps > 0
    );
}

/**
 * Classifies local market reaction at a frozen reference zone using explicit,
 * deterministic baseline heuristics.
 */
export function classifyLevelReaction(
    input: ReactionClassifierInput,
    thresholds: ReactionThresholds = BASELINE_REACTION_THRESHOLDS,
): LevelReactionResult {
    const thresholdsUsed = normalizeThresholds(thresholds);
    const higherTimeframeContradiction = normalizeContradiction(
        input.higherTimeframeContradiction,
    );
    const depthAvailable = input.depthAvailable === true;
    // Hard invariant: never fabricate replenishment when depth feed is unavailable.
    const replenishmentObserved = depthAvailable && input.possibleReplenishment === true;
    const depthStatus: 'AVAILABLE' | 'UNAVAILABLE' = depthAvailable
        ? 'AVAILABLE'
        : 'UNAVAILABLE';

    const executedDeltaBtc = isFiniteNumber(input.executedDeltaBtc)
        ? input.executedDeltaBtc
        : null;
    const priceProgressBps = isFiniteNumber(input.priceProgressBps)
        ? input.priceProgressBps
        : null;

    const participationFadeRatio =
        isNonNegativeFinite(input.currentParticipation) &&
        isFiniteNumber(input.priorParticipation) &&
        input.priorParticipation > 0
            ? input.currentParticipation / input.priorParticipation
            : null;

    const makeResult = (
        classification: ReactionClassification,
        rationale: readonly string[],
    ): LevelReactionResult => ({
        classification,
        rationale: Object.freeze([...rationale]),
        executedDeltaBtc,
        priceProgressBps,
        participationFadeRatio,
        replenishmentObserved,
        depthStatus,
        higherTimeframeContradiction,
        thresholdsUsed,
        basis: 'UNVALIDATED_BASELINE_HEURISTIC',
        probabilitiesHidden: true,
        probabilities: null,
    });

    if (input.inputStatus === 'STALE' || input.inputStatus === 'UNAVAILABLE') {
        return makeResult('INSUFFICIENT_EVIDENCE', [
            `Input status is ${input.inputStatus}; failing closed.`,
        ]);
    }

    if (!hasValidThresholds(thresholdsUsed)) {
        return makeResult('INSUFFICIENT_EVIDENCE', [
            'Reaction thresholds are invalid or non-finite; failing closed.',
        ]);
    }

    if (executedDeltaBtc === null || priceProgressBps === null) {
        const missing: string[] = [];
        if (executedDeltaBtc === null) missing.push('executedDeltaBtc');
        if (priceProgressBps === null) missing.push('priceProgressBps');
        return makeResult('INSUFFICIENT_EVIDENCE', [
            `Missing required input(s): ${missing.join(', ')}.`,
        ]);
    }

    const rationale: string[] = [];
    if (!depthAvailable && input.possibleReplenishment === true) {
        rationale.push(
            'Depth feed unavailable; replenishment flag suppressed to false.',
        );
    }

    const hasValidZone =
        isFiniteNumber(input.zoneLow) &&
        isFiniteNumber(input.zoneHigh) &&
        input.zoneHigh >= input.zoneLow &&
        input.zoneLow > 0;
    const hasCurrentPrice = isFiniteNumber(input.currentPrice) && input.currentPrice > 0;

    // 1. REJECTION — sweep/probe beyond edge or failed break + return through frozen zone.
    const hasSweepOrFailedBreak =
        input.sweepEvent === 'LOW_SWEEP_RECLAIM' ||
        input.sweepEvent === 'HIGH_SWEEP_REJECT' ||
        input.failedBreak === true;
    const hasRejectionReturn =
        isNonNegativeFinite(input.returnFromExtremeBps) &&
        input.returnFromExtremeBps >= thresholdsUsed.rejectionReturnBps;

    let returnedAcrossZone = true;
    if (hasValidZone && hasCurrentPrice && input.zoneLow != null && input.zoneHigh != null && input.currentPrice != null) {
        if (input.sweepEvent === 'LOW_SWEEP_RECLAIM') {
            returnedAcrossZone = input.currentPrice >= input.zoneLow;
        } else if (input.sweepEvent === 'HIGH_SWEEP_REJECT') {
            returnedAcrossZone = input.currentPrice <= input.zoneHigh;
        } else if (input.failedBreak === true) {
            returnedAcrossZone =
                input.currentPrice >= input.zoneLow && input.currentPrice <= input.zoneHigh;
        }
    }

    if (hasSweepOrFailedBreak && hasRejectionReturn && returnedAcrossZone) {
        rationale.push(
            `Sweep/failed-break returned ${input.returnFromExtremeBps} bps across frozen zone (>= ${thresholdsUsed.rejectionReturnBps} bps).`,
        );
        return makeResult('REJECTION', rationale);
    }

    // 2. ACCEPTANCE — sustained close/hold beyond frozen zone with directional progress.
    const holdBeyondEdgeBps = isNonNegativeFinite(input.holdBeyondEdgeBps)
        ? input.holdBeyondEdgeBps
        : null;
    const notRejected =
        input.failedBreak !== true &&
        input.sweepEvent !== 'LOW_SWEEP_RECLAIM' &&
        input.sweepEvent !== 'HIGH_SWEEP_REJECT';
    const acceptanceAllowed = input.acceptanceConfirmed !== false;
    let isBeyondZone = true;
    if (hasValidZone && hasCurrentPrice && input.zoneLow != null && input.zoneHigh != null && input.currentPrice != null) {
        isBeyondZone =
            input.currentPrice > input.zoneHigh || input.currentPrice < input.zoneLow;
    }

    if (
        notRejected &&
        acceptanceAllowed &&
        holdBeyondEdgeBps !== null &&
        holdBeyondEdgeBps >= thresholdsUsed.acceptanceHoldBps &&
        Math.abs(priceProgressBps) >= thresholdsUsed.acceptanceHoldBps &&
        isBeyondZone
    ) {
        rationale.push(
            `Sustained hold of ${holdBeyondEdgeBps} bps beyond frozen zone with ${priceProgressBps} bps price progress.`,
        );
        return makeResult('ACCEPTANCE', rationale);
    }

    // 3. EXHAUSTION — requires fading aggressive participation (NOT merely CVD divergence).
    if (
        participationFadeRatio !== null &&
        participationFadeRatio <= thresholdsUsed.exhaustionFadeRatio
    ) {
        rationale.push(
            `Aggressive participation faded to ${(participationFadeRatio * 100).toFixed(1)}% of prior baseline (<= ${(thresholdsUsed.exhaustionFadeRatio * 100).toFixed(1)}%).`,
        );
        return makeResult('EXHAUSTION', rationale);
    }

    // 4. POSSIBLE_BUY_ABSORPTION / POSSIBLE_SELL_ABSORPTION
    // Heavy one-sided aggression paired with stalled directional progress.
    if (
        executedDeltaBtc <= -thresholdsUsed.minAggressionBtc &&
        priceProgressBps >= -thresholdsUsed.maxProgressBpsForAbsorption
    ) {
        rationale.push(
            `Heavy aggressive selling (${executedDeltaBtc} BTC <= -${thresholdsUsed.minAggressionBtc} BTC) with stalled downward progress (${priceProgressBps} bps >= -${thresholdsUsed.maxProgressBpsForAbsorption} bps).`,
        );
        if (replenishmentObserved) {
            rationale.push('Depth feed indicates possible passive replenishment.');
        }
        return makeResult('POSSIBLE_BUY_ABSORPTION', rationale);
    }

    if (
        executedDeltaBtc >= thresholdsUsed.minAggressionBtc &&
        priceProgressBps <= thresholdsUsed.maxProgressBpsForAbsorption
    ) {
        rationale.push(
            `Heavy aggressive buying (${executedDeltaBtc} BTC >= ${thresholdsUsed.minAggressionBtc} BTC) with stalled upward progress (${priceProgressBps} bps <= ${thresholdsUsed.maxProgressBpsForAbsorption} bps).`,
        );
        if (replenishmentObserved) {
            rationale.push('Depth feed indicates possible passive replenishment.');
        }
        return makeResult('POSSIBLE_SELL_ABSORPTION', rationale);
    }

    // 5. CONSOLIDATION — balanced two-sided rotation inside tight band.
    const rangeWidthBps = isNonNegativeFinite(input.rangeWidthBps)
        ? input.rangeWidthBps
        : null;
    const hasBalancedRotationCount =
        !isFiniteNumber(input.rotationCount) || input.rotationCount >= 2;
    if (
        rangeWidthBps !== null &&
        rangeWidthBps <= thresholdsUsed.consolidationBandBps &&
        Math.abs(priceProgressBps) <= thresholdsUsed.consolidationBandBps &&
        Math.abs(executedDeltaBtc) < thresholdsUsed.minAggressionBtc &&
        hasBalancedRotationCount
    ) {
        rationale.push(
            `Balanced two-sided rotation within ${rangeWidthBps} bps band (<= ${thresholdsUsed.consolidationBandBps} bps).`,
        );
        return makeResult('CONSOLIDATION', rationale);
    }

    // 6. NEUTRAL_TWO_SIDED — ordinary progress with aggression or ambiguous flow.
    if (
        executedDeltaBtc <= -thresholdsUsed.minAggressionBtc &&
        priceProgressBps < -thresholdsUsed.maxProgressBpsForAbsorption
    ) {
        rationale.push(
            `Aggressive selling (${executedDeltaBtc} BTC) produced downward price progress (${priceProgressBps} bps); not absorption.`,
        );
    } else if (
        executedDeltaBtc >= thresholdsUsed.minAggressionBtc &&
        priceProgressBps > thresholdsUsed.maxProgressBpsForAbsorption
    ) {
        rationale.push(
            `Aggressive buying (${executedDeltaBtc} BTC) produced upward price progress (${priceProgressBps} bps); not absorption.`,
        );
    } else if (
        input.cvdDivergence === 'BULLISH' ||
        input.cvdDivergence === 'BEARISH'
    ) {
        rationale.push(
            `CVD divergence (${input.cvdDivergence}) noted, but fading participation was not observed; not classified as EXHAUSTION.`,
        );
    } else {
        rationale.push('Balanced or ambiguous local two-sided activity.');
    }

    return makeResult('NEUTRAL_TWO_SIDED', rationale);
}
