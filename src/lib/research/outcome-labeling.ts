export const OUTCOME_LABELING_SCHEMA_VERSION = 'E06-v1' as const;

export type ApproachSide = 'FROM_ABOVE' | 'FROM_BELOW';

export type SameBarPolicy = 'CONSERVATIVE_LOSS' | 'AMBIGUOUS_UNRESOLVED';

export type OutcomeLabel =
    | 'REVERSAL'
    | 'BREAKOUT_CONTINUATION'
    | 'CONSOLIDATION'
    | 'UNRESOLVED_TIMEOUT'
    | 'EXCLUDED_GAP';

export type ResolvedDirectionalLabel = 'REVERSAL' | 'BREAKOUT_CONTINUATION';

export interface OutcomeLabelingSpecV1 {
    readonly schemaVersion: typeof OUTCOME_LABELING_SCHEMA_VERSION;
    readonly approachSide: ApproachSide;
    readonly targetBarrierBps: number;
    readonly invalidationBarrierBps: number;
    readonly consolidationBandBps: number;
    readonly horizonBars: number;
    readonly retestWindowBars: number;
    readonly minGapFreeCoverageRatio: number;
    readonly sameBarPolicy: SameBarPolicy;
    readonly roundTripCostBps: number;
}

export const DEFAULT_OUTCOME_LABELING_SPEC: OutcomeLabelingSpecV1 = Object.freeze({
    schemaVersion: OUTCOME_LABELING_SCHEMA_VERSION,
    approachSide: 'FROM_ABOVE',
    targetBarrierBps: 50,
    invalidationBarrierBps: 40,
    consolidationBandBps: 15,
    horizonBars: 12,
    retestWindowBars: 4,
    minGapFreeCoverageRatio: 0.9,
    sameBarPolicy: 'CONSERVATIVE_LOSS',
    roundTripCostBps: 10,
});

export interface LevelVisitBarV1 {
    readonly openTimeMs: number;
    readonly closeTimeMs: number;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    readonly volume: number;
    readonly isGap?: boolean;
}

export interface LevelVisitEventV1 {
    readonly id: string;
    readonly levelPrice: number;
    readonly visitTimeMs: number;
    readonly entryPrice?: number;
    readonly approachSide?: ApproachSide;
    readonly expectedBarIntervalMs?: number;
    readonly missingBarCount?: number;
    readonly overlappingVisit?: boolean;
    readonly previousLabelEndMs?: number;
}

export interface LabeledLevelVisitV1 {
    readonly schemaVersion: typeof OUTCOME_LABELING_SCHEMA_VERSION;
    readonly visitId: string;
    readonly approachSide: ApproachSide;
    readonly label: OutcomeLabel;
    readonly isResolvedDirectional: boolean;
    readonly isResolved: boolean;
    readonly labelStartMs: number;
    readonly labelEndMs: number;
    readonly entryPrice: number;
    readonly levelPrice: number;
    readonly targetBarrierPrice: number;
    readonly invalidationBarrierPrice: number;
    readonly exitPrice: number | null;
    readonly exitBarIndex: number | null;
    readonly grossReturnBps: number | null;
    readonly netReturnBps: number | null;
    readonly terminalMoveBps: number | null;
    readonly coverageRatio: number;
    readonly validBarCount: number;
    readonly expectedBarCount: number;
    readonly failedBreak: boolean;
    readonly overlappingVisit: boolean;
    readonly sameBarAmbiguous: boolean;
    readonly reason: string;
}

export interface OutcomeLabelPartitionV1 {
    readonly resolvedDirectional: readonly LabeledLevelVisitV1[];
    readonly consolidation: readonly LabeledLevelVisitV1[];
    readonly resolvedAll: readonly LabeledLevelVisitV1[];
    readonly unresolved: readonly LabeledLevelVisitV1[];
    readonly excluded: readonly LabeledLevelVisitV1[];
    readonly excludedOrUnresolved: readonly LabeledLevelVisitV1[];
}

export function isResolvedDirectionalLabel(
    label: OutcomeLabel,
): label is ResolvedDirectionalLabel {
    return label === 'REVERSAL' || label === 'BREAKOUT_CONTINUATION';
}

export function isResolvedLabel(label: OutcomeLabel): boolean {
    return (
        label === 'REVERSAL' ||
        label === 'BREAKOUT_CONTINUATION' ||
        label === 'CONSOLIDATION'
    );
}

export function isExcludedOrUnresolvedLabel(label: OutcomeLabel): boolean {
    return label === 'UNRESOLVED_TIMEOUT' || label === 'EXCLUDED_GAP';
}

function validateSpec(spec: OutcomeLabelingSpecV1): void {
    if (
        !Number.isFinite(spec.targetBarrierBps) ||
        spec.targetBarrierBps <= 0
    ) {
        throw new Error('targetBarrierBps must be a finite positive number.');
    }
    if (
        !Number.isFinite(spec.invalidationBarrierBps) ||
        spec.invalidationBarrierBps <= 0
    ) {
        throw new Error(
            'invalidationBarrierBps must be a finite positive number.',
        );
    }
    if (
        !Number.isFinite(spec.consolidationBandBps) ||
        spec.consolidationBandBps < 0
    ) {
        throw new Error(
            'consolidationBandBps must be a finite non-negative number.',
        );
    }
    if (!Number.isInteger(spec.horizonBars) || spec.horizonBars <= 0) {
        throw new Error('horizonBars must be a positive integer.');
    }
    if (
        !Number.isInteger(spec.retestWindowBars) ||
        spec.retestWindowBars < 0
    ) {
        throw new Error('retestWindowBars must be a non-negative integer.');
    }
    if (
        !Number.isFinite(spec.minGapFreeCoverageRatio) ||
        spec.minGapFreeCoverageRatio < 0 ||
        spec.minGapFreeCoverageRatio > 1
    ) {
        throw new Error(
            'minGapFreeCoverageRatio must be a finite number within [0, 1].',
        );
    }
    if (
        !Number.isFinite(spec.roundTripCostBps) ||
        spec.roundTripCostBps < 0
    ) {
        throw new Error(
            'roundTripCostBps must be a finite non-negative number.',
        );
    }
}

function isBarValid(bar: LevelVisitBarV1 | undefined): bar is LevelVisitBarV1 {
    if (!bar) return false;
    if (bar.isGap === true) return false;
    if (
        !Number.isFinite(bar.openTimeMs) ||
        !Number.isFinite(bar.closeTimeMs) ||
        bar.closeTimeMs < bar.openTimeMs
    ) {
        return false;
    }
    if (
        !Number.isFinite(bar.open) ||
        !Number.isFinite(bar.high) ||
        !Number.isFinite(bar.low) ||
        !Number.isFinite(bar.close) ||
        !Number.isFinite(bar.volume)
    ) {
        return false;
    }
    if (bar.open <= 0 || bar.high <= 0 || bar.low <= 0 || bar.close <= 0) {
        return false;
    }
    if (bar.volume < 0 || bar.high < bar.low) {
        return false;
    }
    return true;
}

function inferBarIntervalMs(
    bars: readonly LevelVisitBarV1[],
    explicitIntervalMs?: number,
): number | null {
    if (
        explicitIntervalMs !== undefined &&
        Number.isFinite(explicitIntervalMs) &&
        explicitIntervalMs > 0
    ) {
        return explicitIntervalMs;
    }
    if (bars.length < 3) {
        return null;
    }
    let minPositiveDelta = Number.POSITIVE_INFINITY;
    for (let i = 1; i < bars.length; i++) {
        const prev = bars[i - 1];
        const curr = bars[i];
        if (!isBarValid(prev) || !isBarValid(curr)) continue;
        const delta = curr.openTimeMs - prev.openTimeMs;
        if (delta > 0 && delta < minPositiveDelta) {
            minPositiveDelta = delta;
        }
    }
    return Number.isFinite(minPositiveDelta) ? minPositiveDelta : null;
}

function computeCoverage(
    windowBars: readonly LevelVisitBarV1[],
    visit: LevelVisitEventV1,
    expectedBarCount: number,
): { validBarCount: number; coverageRatio: number; gapReason: string | null } {
    if (windowBars.length === 0) {
        return {
            validBarCount: 0,
            coverageRatio: 0,
            gapReason: 'No bars available after visit.',
        };
    }

    const intervalMs = inferBarIntervalMs(
        windowBars,
        visit.expectedBarIntervalMs,
    );
    const horizonAnchorMs = windowBars[0].openTimeMs;
    const horizonCutoffMs =
        intervalMs !== null
            ? horizonAnchorMs + expectedBarCount * intervalMs
            : Number.POSITIVE_INFINITY;

    let validBarsInHorizon = 0;
    let explicitGapCount = 0;
    const validBars: LevelVisitBarV1[] = [];

    for (const bar of windowBars) {
        if (!isBarValid(bar)) {
            explicitGapCount += 1;
            continue;
        }
        if (bar.openTimeMs < horizonCutoffMs) {
            validBarsInHorizon += 1;
            validBars.push(bar);
        }
    }

    const explicitUpstreamMissing = Math.max(
        0,
        Math.floor(visit.missingBarCount ?? 0),
    );
    let inferredMissingSlots = 0;

    if (intervalMs !== null && validBars.length >= 2) {
        const firstLeadMs = validBars[0].openTimeMs - visit.visitTimeMs;
        if (firstLeadMs > intervalMs * 2) {
            inferredMissingSlots += Math.max(
                0,
                Math.floor(firstLeadMs / intervalMs) - 1,
            );
        }
        for (let i = 1; i < validBars.length; i++) {
            const deltaMs =
                validBars[i].openTimeMs - validBars[i - 1].openTimeMs;
            if (deltaMs > intervalMs * 1.5) {
                inferredMissingSlots += Math.max(
                    1,
                    Math.round(deltaMs / intervalMs) - 1,
                );
            }
        }
    }

    const effectiveValid = Math.max(
        0,
        validBarsInHorizon - explicitUpstreamMissing,
    );
    const coverageRatio = Math.min(
        1,
        Math.max(0, effectiveValid / expectedBarCount),
    );

    if (explicitGapCount > 0) {
        return {
            validBarCount: effectiveValid,
            coverageRatio,
            gapReason: `Detected ${explicitGapCount} invalid or explicit gap bar(s) within horizon (coverage ${(coverageRatio * 100).toFixed(1)}%).`,
        };
    }
    if (explicitUpstreamMissing > 0 || inferredMissingSlots > 0) {
        const totalMissing = explicitUpstreamMissing + inferredMissingSlots;
        return {
            validBarCount: effectiveValid,
            coverageRatio,
            gapReason: `Detected ${totalMissing} missing bar slot(s) within horizon (coverage ${(coverageRatio * 100).toFixed(1)}%).`,
        };
    }
    return {
        validBarCount: effectiveValid,
        coverageRatio,
        gapReason: null,
    };
}

function directionSign(approachSide: ApproachSide): 1 | -1 {
    return approachSide === 'FROM_ABOVE' ? 1 : -1;
}

function moveBps(entryPrice: number, exitPrice: number, dir: 1 | -1): number {
    return dir * ((exitPrice - entryPrice) / entryPrice) * 10_000;
}

function touchedTarget(
    bar: LevelVisitBarV1,
    targetPrice: number,
    approachSide: ApproachSide,
): boolean {
    return approachSide === 'FROM_ABOVE'
        ? bar.high >= targetPrice
        : bar.low <= targetPrice;
}

function touchedInvalidation(
    bar: LevelVisitBarV1,
    invalidationPrice: number,
    approachSide: ApproachSide,
): boolean {
    return approachSide === 'FROM_ABOVE'
        ? bar.low <= invalidationPrice
        : bar.high >= invalidationPrice;
}

function reclaimedLevel(
    bar: LevelVisitBarV1,
    levelPrice: number,
    approachSide: ApproachSide,
): boolean {
    return approachSide === 'FROM_ABOVE'
        ? bar.close >= levelPrice
        : bar.close <= levelPrice;
}

/**
 * Assigns an explicit, leak-tracked outcome label to a single level visit using
 * bars strictly after the visit timestamp up to `spec.horizonBars`.
 *
 * `labelStartMs` is the visit timestamp and `labelEndMs` is the close timestamp
 * of the last bar inspected to determine the label, enabling exact overlap purging
 * in E.07 (`purgeOverlappingLabels`).
 */
export function labelLevelVisit(
    visit: LevelVisitEventV1,
    barsAfterVisit: readonly LevelVisitBarV1[],
    spec: OutcomeLabelingSpecV1 = DEFAULT_OUTCOME_LABELING_SPEC,
): LabeledLevelVisitV1 {
    validateSpec(spec);

    if (!Number.isFinite(visit.levelPrice) || visit.levelPrice <= 0) {
        throw new Error('visit.levelPrice must be a finite positive number.');
    }
    if (!Number.isFinite(visit.visitTimeMs)) {
        throw new Error('visit.visitTimeMs must be a finite timestamp.');
    }

    const approachSide: ApproachSide = visit.approachSide ?? spec.approachSide;
    const dir = directionSign(approachSide);
    const entryPrice =
        visit.entryPrice !== undefined &&
        Number.isFinite(visit.entryPrice) &&
        visit.entryPrice > 0
            ? visit.entryPrice
            : visit.levelPrice;

    const targetBarrierPrice =
        visit.levelPrice * (1 + (dir * spec.targetBarrierBps) / 10_000);
    const invalidationBarrierPrice =
        visit.levelPrice * (1 - (dir * spec.invalidationBarrierBps) / 10_000);

    const overlappingVisit =
        Boolean(visit.overlappingVisit) ||
        (visit.previousLabelEndMs !== undefined &&
            Number.isFinite(visit.previousLabelEndMs) &&
            visit.visitTimeMs <= visit.previousLabelEndMs);

    // Filter defensively to bars starting at or after the visit timestamp without mutating input.
    const eligibleBars = barsAfterVisit
        .filter((bar) => bar.openTimeMs >= visit.visitTimeMs)
        .slice(0, spec.horizonBars);

    const expectedBarCount = spec.horizonBars;
    const coverage = computeCoverage(eligibleBars, visit, expectedBarCount);

    const lastBarInWindow = eligibleBars[eligibleBars.length - 1];
    const windowEndMs =
        lastBarInWindow && Number.isFinite(lastBarInWindow.closeTimeMs)
            ? Math.max(visit.visitTimeMs, lastBarInWindow.closeTimeMs)
            : visit.visitTimeMs;

    const makeResult = (params: {
        label: OutcomeLabel;
        labelEndMs: number;
        exitPrice: number | null;
        exitBarIndex: number | null;
        grossReturnBps: number | null;
        terminalMoveBps: number | null;
        failedBreak: boolean;
        sameBarAmbiguous: boolean;
        reason: string;
    }): LabeledLevelVisitV1 => {
        const netReturnBps =
            params.grossReturnBps === null
                ? null
                : params.grossReturnBps - spec.roundTripCostBps;
        return Object.freeze({
            schemaVersion: OUTCOME_LABELING_SCHEMA_VERSION,
            visitId: visit.id,
            approachSide,
            label: params.label,
            isResolvedDirectional: isResolvedDirectionalLabel(params.label),
            isResolved: isResolvedLabel(params.label),
            labelStartMs: visit.visitTimeMs,
            labelEndMs: Math.max(visit.visitTimeMs, params.labelEndMs),
            entryPrice,
            levelPrice: visit.levelPrice,
            targetBarrierPrice,
            invalidationBarrierPrice,
            exitPrice: params.exitPrice,
            exitBarIndex: params.exitBarIndex,
            grossReturnBps: params.grossReturnBps,
            netReturnBps,
            terminalMoveBps: params.terminalMoveBps,
            coverageRatio: coverage.coverageRatio,
            validBarCount: coverage.validBarCount,
            expectedBarCount,
            failedBreak: params.failedBreak,
            overlappingVisit,
            sameBarAmbiguous: params.sameBarAmbiguous,
            reason: params.reason,
        });
    };

    // Strict missing-data gap exclusion before labeling any directional move.
    if (coverage.coverageRatio < spec.minGapFreeCoverageRatio) {
        return makeResult({
            label: 'EXCLUDED_GAP',
            labelEndMs: windowEndMs,
            exitPrice: null,
            exitBarIndex: null,
            grossReturnBps: null,
            terminalMoveBps: null,
            failedBreak: false,
            sameBarAmbiguous: false,
            reason:
                coverage.gapReason ??
                `Gap-free coverage ${(coverage.coverageRatio * 100).toFixed(1)}% below required ${(spec.minGapFreeCoverageRatio * 100).toFixed(1)}%.`,
        });
    }

    let firstInvalidationIndex: number | null = null;
    let maxExcursionBps = 0;

    for (let i = 0; i < eligibleBars.length; i++) {
        const bar = eligibleBars[i];
        if (!isBarValid(bar)) {
            return makeResult({
                label: 'EXCLUDED_GAP',
                labelEndMs: windowEndMs,
                exitPrice: null,
                exitBarIndex: null,
                grossReturnBps: null,
                terminalMoveBps: null,
                failedBreak: false,
                sameBarAmbiguous: false,
                reason:
                    coverage.gapReason ??
                    `Invalid or gap bar encountered at index ${i} before outcome resolution.`,
            });
        }

        const highExcursion =
            Math.abs((bar.high - visit.levelPrice) / visit.levelPrice) * 10_000;
        const lowExcursion =
            Math.abs((bar.low - visit.levelPrice) / visit.levelPrice) * 10_000;
        maxExcursionBps = Math.max(maxExcursionBps, highExcursion, lowExcursion);

        const hitTarget = touchedTarget(bar, targetBarrierPrice, approachSide);
        const hitInvalidation = touchedInvalidation(
            bar,
            invalidationBarrierPrice,
            approachSide,
        );

        // Both barriers breached on the exact same bar before any prior resolution.
        if (firstInvalidationIndex === null && hitTarget && hitInvalidation) {
            if (spec.sameBarPolicy === 'CONSERVATIVE_LOSS') {
                const grossBps = moveBps(
                    entryPrice,
                    invalidationBarrierPrice,
                    dir,
                );
                return makeResult({
                    label: 'BREAKOUT_CONTINUATION',
                    labelEndMs: bar.closeTimeMs,
                    exitPrice: invalidationBarrierPrice,
                    exitBarIndex: i,
                    grossReturnBps: grossBps,
                    terminalMoveBps: moveBps(entryPrice, bar.close, dir),
                    failedBreak: false,
                    sameBarAmbiguous: true,
                    reason: `Both target and invalidation barriers hit on bar ${i}; CONSERVATIVE_LOSS policy applied.`,
                });
            }
            return makeResult({
                label: 'UNRESOLVED_TIMEOUT',
                labelEndMs: bar.closeTimeMs,
                exitPrice: null,
                exitBarIndex: i,
                grossReturnBps: null,
                terminalMoveBps: moveBps(entryPrice, bar.close, dir),
                failedBreak: false,
                sameBarAmbiguous: true,
                reason: `Both target and invalidation barriers hit on bar ${i}; AMBIGUOUS_UNRESOLVED policy applied.`,
            });
        }

        // Clean first touch on target barrier -> REVERSAL.
        if (firstInvalidationIndex === null && hitTarget) {
            const grossBps = moveBps(entryPrice, targetBarrierPrice, dir);
            return makeResult({
                label: 'REVERSAL',
                labelEndMs: bar.closeTimeMs,
                exitPrice: targetBarrierPrice,
                exitBarIndex: i,
                grossReturnBps: grossBps,
                terminalMoveBps: moveBps(entryPrice, bar.close, dir),
                failedBreak: false,
                sameBarAmbiguous: false,
                reason: `Target barrier reached cleanly on bar ${i} before invalidation.`,
            });
        }

        // Record first invalidation break and inspect remaining horizon for failed-break reversal.
        if (firstInvalidationIndex === null && hitInvalidation) {
            firstInvalidationIndex = i;
            if (spec.retestWindowBars === 0) {
                const grossBps = moveBps(
                    entryPrice,
                    invalidationBarrierPrice,
                    dir,
                );
                return makeResult({
                    label: 'BREAKOUT_CONTINUATION',
                    labelEndMs: bar.closeTimeMs,
                    exitPrice: invalidationBarrierPrice,
                    exitBarIndex: i,
                    grossReturnBps: grossBps,
                    terminalMoveBps: moveBps(entryPrice, bar.close, dir),
                    failedBreak: false,
                    sameBarAmbiguous: false,
                    reason: `Invalidation barrier breached on bar ${i} with retestWindowBars=0.`,
                });
            }
            continue;
        }

        // After invalidation breach: detect failed break if price reverses back to target inside horizon.
        if (firstInvalidationIndex !== null && hitTarget) {
            const grossBps = moveBps(entryPrice, targetBarrierPrice, dir);
            return makeResult({
                label: 'REVERSAL',
                labelEndMs: bar.closeTimeMs,
                exitPrice: targetBarrierPrice,
                exitBarIndex: i,
                grossReturnBps: grossBps,
                terminalMoveBps: moveBps(entryPrice, bar.close, dir),
                failedBreak: true,
                sameBarAmbiguous: false,
                reason: `Failed break: invalidation breached on bar ${firstInvalidationIndex}, then reversed to target barrier on bar ${i}.`,
            });
        }
    }

    const terminalBar = eligibleBars[eligibleBars.length - 1];
    const terminalMoveBps = moveBps(entryPrice, terminalBar.close, dir);
    const finalDistFromLevelBps =
        Math.abs((terminalBar.close - visit.levelPrice) / visit.levelPrice) *
        10_000;

    // Invalidation was hit earlier and never reached target within the horizon.
    if (firstInvalidationIndex !== null) {
        const retestEndIdx = Math.min(
            eligibleBars.length - 1,
            firstInvalidationIndex + spec.retestWindowBars,
        );
        let reclaimedInsideRetest = false;
        for (let j = firstInvalidationIndex + 1; j <= retestEndIdx; j++) {
            const candidate = eligibleBars[j];
            if (isBarValid(candidate) && reclaimedLevel(candidate, visit.levelPrice, approachSide)) {
                reclaimedInsideRetest = true;
                break;
            }
        }
        const closedBeyondInvalidation =
            approachSide === 'FROM_ABOVE'
                ? terminalBar.close <= invalidationBarrierPrice
                : terminalBar.close >= invalidationBarrierPrice;

        if (reclaimedInsideRetest && !closedBeyondInvalidation) {
            if (finalDistFromLevelBps <= spec.consolidationBandBps) {
                return makeResult({
                    label: 'CONSOLIDATION',
                    labelEndMs: windowEndMs,
                    exitPrice: terminalBar.close,
                    exitBarIndex: eligibleBars.length - 1,
                    grossReturnBps: terminalMoveBps,
                    terminalMoveBps,
                    failedBreak: true,
                    sameBarAmbiguous: false,
                    reason: `Failed break: breached invalidation on bar ${firstInvalidationIndex}, reclaimed level within ${spec.retestWindowBars} bars, and closed inside consolidation band.`,
                });
            }
            return makeResult({
                label: 'UNRESOLVED_TIMEOUT',
                labelEndMs: windowEndMs,
                exitPrice: null,
                exitBarIndex: eligibleBars.length - 1,
                grossReturnBps: null,
                terminalMoveBps,
                failedBreak: true,
                sameBarAmbiguous: false,
                reason: `Failed break: breached invalidation on bar ${firstInvalidationIndex}, reclaimed level within retest window, but neither target nor consolidation resolved by horizon.`,
            });
        }

        const grossBps = moveBps(entryPrice, invalidationBarrierPrice, dir);
        return makeResult({
            label: 'BREAKOUT_CONTINUATION',
            labelEndMs: windowEndMs,
            exitPrice: invalidationBarrierPrice,
            exitBarIndex: firstInvalidationIndex,
            grossReturnBps: grossBps,
            terminalMoveBps,
            failedBreak: false,
            sameBarAmbiguous: false,
            reason: `Invalidation barrier breached on bar ${firstInvalidationIndex} and held through confirmation horizon.`,
        });
    }

    // Neither barrier hit inside horizon: separate consolidation from unresolved timeout.
    const barrierCeilingBps = Math.max(
        spec.targetBarrierBps,
        spec.invalidationBarrierBps,
    );
    if (
        finalDistFromLevelBps <= spec.consolidationBandBps &&
        maxExcursionBps < barrierCeilingBps
    ) {
        return makeResult({
            label: 'CONSOLIDATION',
            labelEndMs: windowEndMs,
            exitPrice: terminalBar.close,
            exitBarIndex: eligibleBars.length - 1,
            grossReturnBps: terminalMoveBps,
            terminalMoveBps,
            failedBreak: false,
            sameBarAmbiguous: false,
            reason: `Price remained between barriers and closed ${finalDistFromLevelBps.toFixed(2)} bps from level (within ${spec.consolidationBandBps} bps band).`,
        });
    }

    return makeResult({
        label: 'UNRESOLVED_TIMEOUT',
        labelEndMs: windowEndMs,
        exitPrice: null,
        exitBarIndex: eligibleBars.length - 1,
        grossReturnBps: null,
        terminalMoveBps,
        failedBreak: false,
        sameBarAmbiguous: false,
        reason: `Horizon expired after ${eligibleBars.length} bars without hitting either barrier; close ${finalDistFromLevelBps.toFixed(2)} bps outside consolidation band.`,
    });
}

/**
 * Strictly separates resolved directional labels from consolidation, unresolved
 * timeouts, and gap exclusions so unresolved/excluded rows never contaminate
 * directional win-rate or P&L calculations.
 */
export function partitionOutcomeLabels(
    labeled: readonly LabeledLevelVisitV1[],
): OutcomeLabelPartitionV1 {
    const resolvedDirectional: LabeledLevelVisitV1[] = [];
    const consolidation: LabeledLevelVisitV1[] = [];
    const resolvedAll: LabeledLevelVisitV1[] = [];
    const unresolved: LabeledLevelVisitV1[] = [];
    const excluded: LabeledLevelVisitV1[] = [];
    const excludedOrUnresolved: LabeledLevelVisitV1[] = [];

    for (const item of labeled) {
        if (isResolvedDirectionalLabel(item.label)) {
            resolvedDirectional.push(item);
            resolvedAll.push(item);
        } else if (item.label === 'CONSOLIDATION') {
            consolidation.push(item);
            resolvedAll.push(item);
        } else if (item.label === 'UNRESOLVED_TIMEOUT') {
            unresolved.push(item);
            excludedOrUnresolved.push(item);
        } else {
            excluded.push(item);
            excludedOrUnresolved.push(item);
        }
    }

    return Object.freeze({
        resolvedDirectional: Object.freeze(resolvedDirectional),
        consolidation: Object.freeze(consolidation),
        resolvedAll: Object.freeze(resolvedAll),
        unresolved: Object.freeze(unresolved),
        excluded: Object.freeze(excluded),
        excludedOrUnresolved: Object.freeze(excludedOrUnresolved),
    });
}
