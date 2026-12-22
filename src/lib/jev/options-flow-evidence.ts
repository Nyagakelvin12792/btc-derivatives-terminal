/**
 * Release F (F.04 & F.05) — JEV Options Flow & Execution Evidence Evaluators
 *
 * Pure, deterministic, Web-Worker-safe TypeScript (no DOM, window, React,
 * Date.now(), or Math.random()).
 *
 * Invariants:
 * - Strictly causal: future timestamps (`observedAtMs > nowMs`) and prior
 *   baselines newer than the current observation are rejected.
 * - Fail closed: missing, non-finite, invalid, or stale inputs never emit
 *   stale values as current.
 * - Epistemic honesty: never emits invented probabilities or confidence
 *   percentages (`probabilitiesHidden: true`, `probabilities: null`).
 * - `premiumEqualsUnderlyingDelta` is always `false`.
 * - Public Deribit OI delay notice is always emitted verbatim.
 */

const MS_PER_DAY = 86_400_000;

export const DEFAULT_EVIDENCE_MAX_AGE_MS = 120_000;
export const DEFAULT_MATURITY_MISMATCH_TOLERANCE_DAYS = 0.5;
export const SKEW_SIGN_LABEL = 'CALL_MINUS_PUT_PTS' as const;
export const OI_DELAY_NOTICE = 'Deribit public OI delayed ~8h; inventory unverified' as const;

export const JEV_WALL_COMPETITION_BAND_THRESHOLDS = Object.freeze({
    dominantMaxExclusive: 0.5,
    meaningfulMaxExclusive: 0.75,
    increasingMaxInclusive: 0.9,
});

export type EvidenceObservationStatus = 'OBSERVED' | 'STALE' | 'UNAVAILABLE';

export type PriceDirectionRelativeToZone = 'ABOVE' | 'BELOW' | 'AT_ZONE';

export type JevWallCompetitionBand =
    | 'UNAVAILABLE'
    | 'SINGLE_STRIKE'
    | 'DOMINANT'
    | 'MEANINGFUL'
    | 'INCREASING'
    | 'CLOSELY_COMPETING'
    | 'TIE';

export type JevMigrationState =
    | 'STABLE'
    | 'SHIFTING_HIGHER'
    | 'SHIFTING_LOWER'
    | 'CONTESTED'
    | 'UNAVAILABLE';

export type JevGammaRegime =
    | 'ESTIMATED_POSITIVE'
    | 'ESTIMATED_NEGATIVE'
    | 'NEUTRAL'
    | 'UNAVAILABLE';

export type DriftFlowAlignment =
    | 'SUPPORTING'
    | 'CONTRADICTING'
    | 'BALANCED'
    | 'UNAVAILABLE';

export type LocalFlowBias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

export interface RawObservation<T> {
    readonly value: T | null | undefined;
    readonly observedAtMs: number | null | undefined;
    readonly sourceId?: string | null;
}

export interface EvaluatedObservation<T> {
    readonly value: T | null;
    readonly observedAtMs: number | null;
    readonly status: EvidenceObservationStatus;
    readonly sourceId: string;
}

// ============================================================================
// Internal pure helpers
// ============================================================================

function normalizeSourceId(sourceId: string | null | undefined): string {
    if (typeof sourceId === 'string') {
        const trimmed = sourceId.trim();
        if (trimmed.length > 0) return trimmed;
    }
    return 'UNKNOWN';
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isPositiveFiniteNumber(value: unknown): value is number {
    return isFiniteNumber(value) && value > 0;
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
    return isFiniteNumber(value) && value >= 0;
}

function evaluateObservation<T>(
    raw: RawObservation<T> | null | undefined,
    nowMs: number,
    maxAgeMs: number,
    validator: (value: T) => boolean,
): EvaluatedObservation<T> {
    const sourceId = normalizeSourceId(raw?.sourceId);
    const observedAtMs =
        raw && isFiniteNumber(raw.observedAtMs) ? raw.observedAtMs : null;

    if (!raw || raw.value === null || raw.value === undefined) {
        return { value: null, observedAtMs, status: 'UNAVAILABLE', sourceId };
    }

    if (!validator(raw.value)) {
        return { value: null, observedAtMs, status: 'UNAVAILABLE', sourceId };
    }

    if (observedAtMs === null || !isFiniteNumber(nowMs) || !isNonNegativeFiniteNumber(maxAgeMs)) {
        return { value: null, observedAtMs, status: 'UNAVAILABLE', sourceId };
    }

    // Strictly causal: reject future timestamps (look-ahead / clock skew).
    if (observedAtMs > nowMs) {
        return { value: null, observedAtMs, status: 'UNAVAILABLE', sourceId };
    }

    if (nowMs - observedAtMs > maxAgeMs) {
        return { value: null, observedAtMs, status: 'STALE', sourceId };
    }

    return { value: raw.value, observedAtMs, status: 'OBSERVED', sourceId };
}

function combineStatuses(
    ...statuses: readonly EvidenceObservationStatus[]
): EvidenceObservationStatus {
    if (statuses.some((s) => s === 'STALE')) return 'STALE';
    if (statuses.every((s) => s === 'OBSERVED')) return 'OBSERVED';
    return 'UNAVAILABLE';
}

function makeEnumValidator<T extends string>(allowed: readonly T[]): (value: T) => boolean {
    const set = new Set<string>(allowed);
    return (value: T) => typeof value === 'string' && set.has(value);
}

const isNonEmptyString = (value: string): boolean =>
    typeof value === 'string' && value.trim().length > 0;

const isBoolean = (value: boolean): boolean => typeof value === 'boolean';

const isImbalance = (value: number): boolean =>
    isFiniteNumber(value) && value >= -1 && value <= 1;

const isUnitInterval = (value: number): boolean =>
    isFiniteNumber(value) && value >= 0 && value <= 1;

const WARNING_WALL_BANDS: ReadonlySet<JevWallCompetitionBand> = new Set([
    'INCREASING',
    'CLOSELY_COMPETING',
    'TIE',
]);

// ============================================================================
// F.04 — Options Flow Evidence Evaluator
// ============================================================================

export interface JevOptionsEvidenceInput {
    readonly spot?: RawObservation<number> | null;
    readonly levelPrice?: number | null;
    readonly zoneLow?: number | null;
    readonly zoneHigh?: number | null;
    readonly atZoneToleranceUsd?: number | null;
    readonly expiryMs?: number | null;

    readonly currentLeaderStrike?: RawObservation<number> | null;
    readonly previousLeaderStrike?: RawObservation<number> | null;
    readonly leaderWallMagnitude?: RawObservation<number> | null;
    readonly runnerWallMagnitude?: RawObservation<number> | null;

    readonly netGexUsd?: RawObservation<number> | null;
    readonly gammaNeutralBandUsd?: number | null;

    readonly atmIvPct?: RawObservation<number> | null;
    readonly priorAtmIvPct?: RawObservation<number> | null;
    readonly matchedRvPct?: RawObservation<number> | null;
    readonly ivMaturityDays?: number | null;
    readonly rvHorizonDays?: number | null;
    readonly maturityMismatchToleranceDays?: number | null;

    readonly skewCallMinusPutPts?: RawObservation<number> | null;
    readonly callIvPct?: RawObservation<number> | null;
    readonly putIvPct?: RawObservation<number> | null;

    readonly realizedMoveUsd?: RawObservation<number> | null;
    readonly expectedMoveUsd?: RawObservation<number> | null;

    readonly signedPremiumDriftUsd?: RawObservation<number> | null;
    readonly priorSignedPremiumDriftUsd?: RawObservation<number> | null;
    readonly driftBalancedBandUsd?: number | null;
    readonly localFlowBias?: LocalFlowBias | null;
}

export interface JevOptionsEvidenceResult {
    readonly distanceUsd: number | null;
    readonly distanceBps: number | null;
    readonly direction: PriceDirectionRelativeToZone | null;
    readonly dteDays: number | null;

    readonly wallCompetitionRatio: number | null;
    readonly wallCompetitionBand: JevWallCompetitionBand;
    readonly migrationState: JevMigrationState;

    readonly gammaRegime: JevGammaRegime;

    readonly atmIvPct: number | null;
    readonly matchedRvPct: number | null;
    readonly ivMinusRvPts: number | null;
    readonly maturityMismatch: boolean | null;
    readonly maturityMismatchToleranceDays: number;

    readonly skewCallMinusPutPts: number | null;
    readonly skewSignLabel: typeof SKEW_SIGN_LABEL;
    readonly ivChangePts: number | null;

    readonly expectedMoveConsumptionPct: number | null;

    readonly signedPremiumDriftUsd: number | null;
    readonly driftChangeUsd: number | null;
    readonly driftFlowAlignment: DriftFlowAlignment;
    readonly driftAlignmentBasis: 'DRIFT_CHANGE' | 'SIGNED_DRIFT' | 'UNAVAILABLE';

    readonly status: EvidenceObservationStatus;
    readonly fieldStatuses: Readonly<Record<string, EvidenceObservationStatus>>;
    readonly staleFields: readonly string[];
    readonly unavailableFields: readonly string[];

    readonly premiumEqualsUnderlyingDelta: false;
    readonly oiDelayNotice: typeof OI_DELAY_NOTICE;
    readonly evaluatedAtMs: number | null;
    readonly maxAgeMs: number;
    readonly probabilitiesHidden: true;
    readonly probabilities: null;
}

/**
 * Evaluates options-derived context for JEV without backdating, look-ahead,
 * or stale carry-forward.
 */
export function evaluateJevOptionsEvidence(
    input: JevOptionsEvidenceInput,
    nowMs: number,
    maxAgeMs: number = DEFAULT_EVIDENCE_MAX_AGE_MS,
): JevOptionsEvidenceResult {
    const fieldStatuses: Record<string, EvidenceObservationStatus> = {};
    const validNowMs = isFiniteNumber(nowMs) ? nowMs : null;
    const toleranceDays =
        isNonNegativeFiniteNumber(input.maturityMismatchToleranceDays)
            ? input.maturityMismatchToleranceDays
            : DEFAULT_MATURITY_MISMATCH_TOLERANCE_DAYS;
    const atZoneToleranceUsd =
        isNonNegativeFiniteNumber(input.atZoneToleranceUsd) ? input.atZoneToleranceUsd : 0;
    const gammaNeutralBandUsd =
        isNonNegativeFiniteNumber(input.gammaNeutralBandUsd) ? input.gammaNeutralBandUsd : 0;
    const driftBalancedBandUsd =
        isNonNegativeFiniteNumber(input.driftBalancedBandUsd) ? input.driftBalancedBandUsd : 0;

    // --- Spot & distance to zone/level ---
    const spotObs = evaluateObservation(input.spot, nowMs, maxAgeMs, isPositiveFiniteNumber);
    let zoneLow: number | null = null;
    let zoneHigh: number | null = null;
    if (isPositiveFiniteNumber(input.zoneLow) && isPositiveFiniteNumber(input.zoneHigh)) {
        if (input.zoneHigh >= input.zoneLow) {
            zoneLow = input.zoneLow;
            zoneHigh = input.zoneHigh;
        }
    } else if (isPositiveFiniteNumber(input.levelPrice)) {
        zoneLow = input.levelPrice;
        zoneHigh = input.levelPrice;
    }

    let distanceUsd: number | null = null;
    let distanceBps: number | null = null;
    let direction: PriceDirectionRelativeToZone | null = null;

    if (spotObs.status === 'OBSERVED' && spotObs.value !== null && zoneLow !== null && zoneHigh !== null) {
        const spot = spotObs.value;
        if (spot > zoneHigh + atZoneToleranceUsd) {
            distanceUsd = spot - zoneHigh;
            distanceBps = (distanceUsd / spot) * 10_000;
            direction = 'ABOVE';
            fieldStatuses.distance = 'OBSERVED';
        } else if (spot < zoneLow - atZoneToleranceUsd) {
            distanceUsd = spot - zoneLow; // negative when below zone
            distanceBps = (distanceUsd / spot) * 10_000;
            direction = 'BELOW';
            fieldStatuses.distance = 'OBSERVED';
        } else {
            distanceUsd = 0;
            distanceBps = 0;
            direction = 'AT_ZONE';
            fieldStatuses.distance = 'OBSERVED';
        }
    } else {
        fieldStatuses.distance = spotObs.status === 'STALE' ? 'STALE' : 'UNAVAILABLE';
    }

    // --- DTE ---
    let dteDays: number | null = null;
    if (isFiniteNumber(input.expiryMs) && validNowMs !== null) {
        if (input.expiryMs >= validNowMs) {
            dteDays = (input.expiryMs - validNowMs) / MS_PER_DAY;
            fieldStatuses.dteDays = 'OBSERVED';
        } else {
            fieldStatuses.dteDays = 'STALE';
        }
    } else {
        fieldStatuses.dteDays = 'UNAVAILABLE';
    }

    // --- Wall competition & migration ---
    const leaderMagObs = evaluateObservation(
        input.leaderWallMagnitude,
        nowMs,
        maxAgeMs,
        isPositiveFiniteNumber,
    );
    const runnerMagObs = evaluateObservation(
        input.runnerWallMagnitude,
        nowMs,
        maxAgeMs,
        isNonNegativeFiniteNumber,
    );

    let wallCompetitionRatio: number | null = null;
    let wallCompetitionBand: JevWallCompetitionBand = 'UNAVAILABLE';

    if (leaderMagObs.status === 'STALE' || runnerMagObs.status === 'STALE') {
        fieldStatuses.wallCompetition = 'STALE';
    } else if (leaderMagObs.status === 'OBSERVED' && leaderMagObs.value !== null) {
        const leaderMag = leaderMagObs.value;
        const hasRunnerInput =
            input.runnerWallMagnitude !== null &&
            input.runnerWallMagnitude !== undefined &&
            input.runnerWallMagnitude.value !== null &&
            input.runnerWallMagnitude.value !== undefined;

        if (!hasRunnerInput) {
            wallCompetitionBand = 'SINGLE_STRIKE';
            fieldStatuses.wallCompetition = 'OBSERVED';
        } else if (runnerMagObs.status === 'OBSERVED' && runnerMagObs.value !== null) {
            const runnerMag = runnerMagObs.value;
            if (runnerMag > leaderMag) {
                wallCompetitionRatio = null;
                wallCompetitionBand = 'UNAVAILABLE';
                fieldStatuses.wallCompetition = 'UNAVAILABLE';
            } else if (runnerMag === leaderMag) {
                wallCompetitionRatio = 1;
                wallCompetitionBand = 'TIE';
                fieldStatuses.wallCompetition = 'OBSERVED';
            } else {
                const ratio = runnerMag / leaderMag;
                wallCompetitionRatio = ratio;
                if (ratio < JEV_WALL_COMPETITION_BAND_THRESHOLDS.dominantMaxExclusive) {
                    wallCompetitionBand = 'DOMINANT';
                } else if (ratio < JEV_WALL_COMPETITION_BAND_THRESHOLDS.meaningfulMaxExclusive) {
                    wallCompetitionBand = 'MEANINGFUL';
                } else if (ratio <= JEV_WALL_COMPETITION_BAND_THRESHOLDS.increasingMaxInclusive) {
                    wallCompetitionBand = 'INCREASING';
                } else {
                    wallCompetitionBand = 'CLOSELY_COMPETING';
                }
                fieldStatuses.wallCompetition = 'OBSERVED';
            }
        } else {
            fieldStatuses.wallCompetition = 'UNAVAILABLE';
        }
    } else {
        fieldStatuses.wallCompetition = 'UNAVAILABLE';
    }

    const currentStrikeObs = evaluateObservation(
        input.currentLeaderStrike,
        nowMs,
        maxAgeMs,
        isPositiveFiniteNumber,
    );
    const prevStrikeValid =
        input.previousLeaderStrike &&
        isPositiveFiniteNumber(input.previousLeaderStrike.value) &&
        isFiniteNumber(input.previousLeaderStrike.observedAtMs) &&
        validNowMs !== null &&
        input.previousLeaderStrike.observedAtMs <= validNowMs;

    let migrationState: JevMigrationState = 'UNAVAILABLE';
    if (currentStrikeObs.status === 'STALE') {
        fieldStatuses.migrationState = 'STALE';
    } else if (currentStrikeObs.status === 'OBSERVED' && currentStrikeObs.value !== null) {
        const currentStrike = currentStrikeObs.value;
        if (
            prevStrikeValid &&
            input.previousLeaderStrike &&
            isPositiveFiniteNumber(input.previousLeaderStrike.value) &&
            isFiniteNumber(input.previousLeaderStrike.observedAtMs) &&
            currentStrikeObs.observedAtMs !== null &&
            input.previousLeaderStrike.observedAtMs <= currentStrikeObs.observedAtMs
        ) {
            const prevStrike = input.previousLeaderStrike.value;
            if (currentStrike > prevStrike) {
                migrationState = 'SHIFTING_HIGHER';
            } else if (currentStrike < prevStrike) {
                migrationState = 'SHIFTING_LOWER';
            } else if (WARNING_WALL_BANDS.has(wallCompetitionBand)) {
                migrationState = 'CONTESTED';
            } else {
                migrationState = 'STABLE';
            }
            fieldStatuses.migrationState = 'OBSERVED';
        } else if (WARNING_WALL_BANDS.has(wallCompetitionBand)) {
            migrationState = 'CONTESTED';
            fieldStatuses.migrationState = 'OBSERVED';
        } else {
            fieldStatuses.migrationState = 'UNAVAILABLE';
        }
    } else {
        fieldStatuses.migrationState = 'UNAVAILABLE';
    }

    // --- Gamma regime ---
    const netGexObs = evaluateObservation(input.netGexUsd, nowMs, maxAgeMs, isFiniteNumber);
    let gammaRegime: JevGammaRegime = 'UNAVAILABLE';
    if (netGexObs.status === 'OBSERVED' && netGexObs.value !== null) {
        if (netGexObs.value > gammaNeutralBandUsd) {
            gammaRegime = 'ESTIMATED_POSITIVE';
        } else if (netGexObs.value < -gammaNeutralBandUsd) {
            gammaRegime = 'ESTIMATED_NEGATIVE';
        } else {
            gammaRegime = 'NEUTRAL';
        }
    }
    fieldStatuses.gammaRegime = netGexObs.status;

    // --- ATM IV, matched RV, maturity mismatch, IV - RV ---
    const atmIvObs = evaluateObservation(input.atmIvPct, nowMs, maxAgeMs, isPositiveFiniteNumber);
    const matchedRvObs = evaluateObservation(input.matchedRvPct, nowMs, maxAgeMs, isNonNegativeFiniteNumber);
    fieldStatuses.atmIvPct = atmIvObs.status;
    fieldStatuses.matchedRvPct = matchedRvObs.status;

    let maturityMismatch: boolean | null = null;
    if (
        isNonNegativeFiniteNumber(input.ivMaturityDays) &&
        isNonNegativeFiniteNumber(input.rvHorizonDays)
    ) {
        maturityMismatch =
            Math.abs(input.ivMaturityDays - input.rvHorizonDays) > toleranceDays;
    }

    let ivMinusRvPts: number | null = null;
    if (atmIvObs.status === 'STALE' || matchedRvObs.status === 'STALE') {
        fieldStatuses.ivMinusRvPts = 'STALE';
    } else if (
        atmIvObs.status === 'OBSERVED' &&
        matchedRvObs.status === 'OBSERVED' &&
        atmIvObs.value !== null &&
        matchedRvObs.value !== null &&
        maturityMismatch === false
    ) {
        ivMinusRvPts = atmIvObs.value - matchedRvObs.value;
        fieldStatuses.ivMinusRvPts = 'OBSERVED';
    } else {
        fieldStatuses.ivMinusRvPts = 'UNAVAILABLE';
    }

    // --- Skew (explicitly CALL_MINUS_PUT_PTS) ---
    let skewCallMinusPutPts: number | null = null;
    if (input.skewCallMinusPutPts !== null && input.skewCallMinusPutPts !== undefined) {
        const directSkewObs = evaluateObservation(
            input.skewCallMinusPutPts,
            nowMs,
            maxAgeMs,
            isFiniteNumber,
        );
        skewCallMinusPutPts = directSkewObs.status === 'OBSERVED' ? directSkewObs.value : null;
        fieldStatuses.skewCallMinusPutPts = directSkewObs.status;
    } else {
        const callIvObs = evaluateObservation(input.callIvPct, nowMs, maxAgeMs, isPositiveFiniteNumber);
        const putIvObs = evaluateObservation(input.putIvPct, nowMs, maxAgeMs, isPositiveFiniteNumber);
        const skewStatus = combineStatuses(callIvObs.status, putIvObs.status);
        fieldStatuses.skewCallMinusPutPts = skewStatus;
        if (skewStatus === 'OBSERVED' && callIvObs.value !== null && putIvObs.value !== null) {
            skewCallMinusPutPts = callIvObs.value - putIvObs.value;
        }
    }

    // --- Causal IV change ---
    let ivChangePts: number | null = null;
    if (atmIvObs.status === 'STALE') {
        fieldStatuses.ivChangePts = 'STALE';
    } else if (
        atmIvObs.status === 'OBSERVED' &&
        atmIvObs.value !== null &&
        atmIvObs.observedAtMs !== null &&
        input.priorAtmIvPct &&
        isPositiveFiniteNumber(input.priorAtmIvPct.value) &&
        isFiniteNumber(input.priorAtmIvPct.observedAtMs) &&
        validNowMs !== null &&
        input.priorAtmIvPct.observedAtMs <= atmIvObs.observedAtMs &&
        input.priorAtmIvPct.observedAtMs <= validNowMs
    ) {
        ivChangePts = atmIvObs.value - input.priorAtmIvPct.value;
        fieldStatuses.ivChangePts = 'OBSERVED';
    } else {
        fieldStatuses.ivChangePts = 'UNAVAILABLE';
    }

    // --- Expected move consumption ---
    const realizedMoveObs = evaluateObservation(
        input.realizedMoveUsd,
        nowMs,
        maxAgeMs,
        isFiniteNumber,
    );
    const expectedMoveObs = evaluateObservation(
        input.expectedMoveUsd,
        nowMs,
        maxAgeMs,
        isPositiveFiniteNumber,
    );
    const emStatus = combineStatuses(realizedMoveObs.status, expectedMoveObs.status);
    fieldStatuses.expectedMoveConsumptionPct = emStatus;
    let expectedMoveConsumptionPct: number | null = null;
    if (
        emStatus === 'OBSERVED' &&
        realizedMoveObs.value !== null &&
        expectedMoveObs.value !== null
    ) {
        expectedMoveConsumptionPct = (Math.abs(realizedMoveObs.value) / expectedMoveObs.value) * 100;
    }

    // --- Signed premium drift & causal drift change ---
    const driftObs = evaluateObservation(
        input.signedPremiumDriftUsd,
        nowMs,
        maxAgeMs,
        isFiniteNumber,
    );
    const signedPremiumDriftUsd = driftObs.status === 'OBSERVED' ? driftObs.value : null;
    fieldStatuses.signedPremiumDriftUsd = driftObs.status;

    let driftChangeUsd: number | null = null;
    if (driftObs.status === 'STALE') {
        fieldStatuses.driftChangeUsd = 'STALE';
    } else if (
        driftObs.status === 'OBSERVED' &&
        driftObs.value !== null &&
        driftObs.observedAtMs !== null &&
        input.priorSignedPremiumDriftUsd &&
        isFiniteNumber(input.priorSignedPremiumDriftUsd.value) &&
        isFiniteNumber(input.priorSignedPremiumDriftUsd.observedAtMs) &&
        validNowMs !== null &&
        input.priorSignedPremiumDriftUsd.observedAtMs <= driftObs.observedAtMs &&
        input.priorSignedPremiumDriftUsd.observedAtMs <= validNowMs
    ) {
        driftChangeUsd = driftObs.value - input.priorSignedPremiumDriftUsd.value;
        fieldStatuses.driftChangeUsd = 'OBSERVED';
    } else {
        fieldStatuses.driftChangeUsd = 'UNAVAILABLE';
    }

    // --- Drift / flow alignment ---
    let driftFlowAlignment: DriftFlowAlignment = 'UNAVAILABLE';
    let driftAlignmentBasis: 'DRIFT_CHANGE' | 'SIGNED_DRIFT' | 'UNAVAILABLE' = 'UNAVAILABLE';
    const localBias = input.localFlowBias ?? null;
    const alignmentSignal =
        driftChangeUsd !== null
            ? { value: driftChangeUsd, basis: 'DRIFT_CHANGE' as const }
            : signedPremiumDriftUsd !== null
              ? { value: signedPremiumDriftUsd, basis: 'SIGNED_DRIFT' as const }
              : null;

    if (localBias !== null && alignmentSignal !== null) {
        driftAlignmentBasis = alignmentSignal.basis;
        if (
            localBias === 'NEUTRAL' ||
            Math.abs(alignmentSignal.value) <= driftBalancedBandUsd
        ) {
            driftFlowAlignment = 'BALANCED';
        } else if (
            (localBias === 'BULLISH' && alignmentSignal.value > driftBalancedBandUsd) ||
            (localBias === 'BEARISH' && alignmentSignal.value < -driftBalancedBandUsd)
        ) {
            driftFlowAlignment = 'SUPPORTING';
        } else {
            driftFlowAlignment = 'CONTRADICTING';
        }
        fieldStatuses.driftFlowAlignment = 'OBSERVED';
    } else if (driftObs.status === 'STALE') {
        fieldStatuses.driftFlowAlignment = 'STALE';
    } else {
        fieldStatuses.driftFlowAlignment = 'UNAVAILABLE';
    }

    const staleFields = Object.entries(fieldStatuses)
        .filter(([, s]) => s === 'STALE')
        .map(([k]) => k);
    const unavailableFields = Object.entries(fieldStatuses)
        .filter(([, s]) => s === 'UNAVAILABLE')
        .map(([k]) => k);

    const status: EvidenceObservationStatus =
        staleFields.length > 0
            ? 'STALE'
            : unavailableFields.length === Object.keys(fieldStatuses).length
              ? 'UNAVAILABLE'
              : 'OBSERVED';

    return {
        distanceUsd,
        distanceBps,
        direction,
        dteDays,
        wallCompetitionRatio,
        wallCompetitionBand,
        migrationState,
        gammaRegime,
        atmIvPct: atmIvObs.status === 'OBSERVED' ? atmIvObs.value : null,
        matchedRvPct: matchedRvObs.status === 'OBSERVED' ? matchedRvObs.value : null,
        ivMinusRvPts,
        maturityMismatch,
        maturityMismatchToleranceDays: toleranceDays,
        skewCallMinusPutPts,
        skewSignLabel: SKEW_SIGN_LABEL,
        ivChangePts,
        expectedMoveConsumptionPct,
        signedPremiumDriftUsd,
        driftChangeUsd,
        driftFlowAlignment,
        driftAlignmentBasis,
        status,
        fieldStatuses: Object.freeze({ ...fieldStatuses }),
        staleFields: Object.freeze(staleFields),
        unavailableFields: Object.freeze(unavailableFields),
        premiumEqualsUnderlyingDelta: false,
        oiDelayNotice: OI_DELAY_NOTICE,
        evaluatedAtMs: validNowMs,
        maxAgeMs: isNonNegativeFiniteNumber(maxAgeMs) ? maxAgeMs : DEFAULT_EVIDENCE_MAX_AGE_MS,
        probabilitiesHidden: true,
        probabilities: null,
    };
}

// ============================================================================
// F.05 — Execution Evidence Evaluator (17 required metrics)
// ============================================================================

export type CvdDivergence = 'BULLISH' | 'BEARISH' | 'NONE';
export type SweepEvent = 'LOW_SWEEP_RECLAIM' | 'HIGH_SWEEP_REJECT' | 'NONE';
export type RetestStatus = 'NONE' | 'AWAITING' | 'HELD' | 'FAILED';
export type TdiDivergence = 'BULLISH' | 'BEARISH' | 'NONE';
export type MomentumShift = 'BULLISH' | 'BEARISH' | 'FLAT';
export type TradingSessionBucket = 'ASIA' | 'LONDON' | 'NY' | 'OFF_PEAK';

export interface RawExecutionEvidenceInput {
    readonly executedDeltaBtc?: RawObservation<number> | null;
    readonly cvdBtc?: RawObservation<number> | null;
    readonly cvdDivergence?: RawObservation<CvdDivergence> | null;
    readonly orderBookImbalance?: RawObservation<number> | null;
    readonly tapeSpeedTradesPerMin?: RawObservation<number> | null;
    readonly priceImpactBpsPerBtc?: RawObservation<number> | null;
    readonly depthPersistenceScore?: RawObservation<number> | null;
    readonly possibleReplenishment?: RawObservation<boolean> | null;
    readonly swingsSummary?: RawObservation<string> | null;
    readonly sweepEvent?: RawObservation<SweepEvent> | null;
    readonly failedBreak?: RawObservation<boolean> | null;
    readonly retestStatus?: RawObservation<RetestStatus> | null;
    readonly tdiDivergence?: RawObservation<TdiDivergence> | null;
    readonly momentumShift?: RawObservation<MomentumShift> | null;
    readonly session?: RawObservation<TradingSessionBucket> | null;
    readonly expiryProximityHours?: RawObservation<number> | null;
    readonly timeAtLevelSec?: RawObservation<number> | null;
    /** Optional explicit gate: when false, depth-derived fields fail closed. */
    readonly depthAvailable?: boolean | null;
}

export interface EvaluatedExecutionEvidence {
    readonly executedDeltaBtc: EvaluatedObservation<number>;
    readonly cvdBtc: EvaluatedObservation<number>;
    readonly cvdDivergence: EvaluatedObservation<CvdDivergence>;
    readonly orderBookImbalance: EvaluatedObservation<number>;
    readonly tapeSpeedTradesPerMin: EvaluatedObservation<number>;
    readonly priceImpactBpsPerBtc: EvaluatedObservation<number>;
    readonly depthPersistenceScore: EvaluatedObservation<number>;
    readonly possibleReplenishment: EvaluatedObservation<boolean>;
    readonly swingsSummary: EvaluatedObservation<string>;
    readonly sweepEvent: EvaluatedObservation<SweepEvent>;
    readonly failedBreak: EvaluatedObservation<boolean>;
    readonly retestStatus: EvaluatedObservation<RetestStatus>;
    readonly tdiDivergence: EvaluatedObservation<TdiDivergence>;
    readonly momentumShift: EvaluatedObservation<MomentumShift>;
    readonly session: EvaluatedObservation<TradingSessionBucket>;
    readonly expiryProximityHours: EvaluatedObservation<number>;
    readonly timeAtLevelSec: EvaluatedObservation<number>;

    readonly evaluatedAtMs: number | null;
    readonly maxAgeMs: number;
    readonly observedCount: number;
    readonly staleCount: number;
    readonly unavailableCount: number;
    readonly allObserved: boolean;
    readonly probabilitiesHidden: true;
    readonly probabilities: null;
}

const isCvdDivergence = makeEnumValidator<CvdDivergence>(['BULLISH', 'BEARISH', 'NONE']);
const isSweepEvent = makeEnumValidator<SweepEvent>([
    'LOW_SWEEP_RECLAIM',
    'HIGH_SWEEP_REJECT',
    'NONE',
]);
const isRetestStatus = makeEnumValidator<RetestStatus>(['NONE', 'AWAITING', 'HELD', 'FAILED']);
const isTdiDivergence = makeEnumValidator<TdiDivergence>(['BULLISH', 'BEARISH', 'NONE']);
const isMomentumShift = makeEnumValidator<MomentumShift>(['BULLISH', 'BEARISH', 'FLAT']);
const isTradingSession = makeEnumValidator<TradingSessionBucket>([
    'ASIA',
    'LONDON',
    'NY',
    'OFF_PEAK',
]);

function unavailableDepthMetric<T>(
    raw: RawObservation<T> | null | undefined,
): EvaluatedObservation<T> {
    return {
        value: null,
        observedAtMs: raw && isFiniteNumber(raw.observedAtMs) ? raw.observedAtMs : null,
        status: 'UNAVAILABLE',
        sourceId: normalizeSourceId(raw?.sourceId),
    };
}

/**
 * Evaluates all 17 execution evidence metrics with uniform freshness,
 * provenance, and strict causal timestamp guards.
 */
export function evaluateExecutionEvidence(
    rawObservations: RawExecutionEvidenceInput,
    nowMs: number,
    maxAgeMs: number = DEFAULT_EVIDENCE_MAX_AGE_MS,
): EvaluatedExecutionEvidence {
    const depthUnavailable = rawObservations.depthAvailable === false;

    const executedDeltaBtc = evaluateObservation(
        rawObservations.executedDeltaBtc,
        nowMs,
        maxAgeMs,
        isFiniteNumber,
    );
    const cvdBtc = evaluateObservation(
        rawObservations.cvdBtc,
        nowMs,
        maxAgeMs,
        isFiniteNumber,
    );
    const cvdDivergence = evaluateObservation(
        rawObservations.cvdDivergence,
        nowMs,
        maxAgeMs,
        isCvdDivergence,
    );
    const orderBookImbalance = depthUnavailable
        ? unavailableDepthMetric(rawObservations.orderBookImbalance)
        : evaluateObservation(
              rawObservations.orderBookImbalance,
              nowMs,
              maxAgeMs,
              isImbalance,
          );
    const tapeSpeedTradesPerMin = evaluateObservation(
        rawObservations.tapeSpeedTradesPerMin,
        nowMs,
        maxAgeMs,
        isNonNegativeFiniteNumber,
    );
    const priceImpactBpsPerBtc = evaluateObservation(
        rawObservations.priceImpactBpsPerBtc,
        nowMs,
        maxAgeMs,
        isNonNegativeFiniteNumber,
    );
    const depthPersistenceScore = depthUnavailable
        ? unavailableDepthMetric(rawObservations.depthPersistenceScore)
        : evaluateObservation(
              rawObservations.depthPersistenceScore,
              nowMs,
              maxAgeMs,
              isUnitInterval,
          );
    const possibleReplenishment = depthUnavailable
        ? unavailableDepthMetric(rawObservations.possibleReplenishment)
        : evaluateObservation(
              rawObservations.possibleReplenishment,
              nowMs,
              maxAgeMs,
              isBoolean,
          );
    const swingsSummary = evaluateObservation(
        rawObservations.swingsSummary,
        nowMs,
        maxAgeMs,
        isNonEmptyString,
    );
    const sweepEvent = evaluateObservation(
        rawObservations.sweepEvent,
        nowMs,
        maxAgeMs,
        isSweepEvent,
    );
    const failedBreak = evaluateObservation(
        rawObservations.failedBreak,
        nowMs,
        maxAgeMs,
        isBoolean,
    );
    const retestStatus = evaluateObservation(
        rawObservations.retestStatus,
        nowMs,
        maxAgeMs,
        isRetestStatus,
    );
    const tdiDivergence = evaluateObservation(
        rawObservations.tdiDivergence,
        nowMs,
        maxAgeMs,
        isTdiDivergence,
    );
    const momentumShift = evaluateObservation(
        rawObservations.momentumShift,
        nowMs,
        maxAgeMs,
        isMomentumShift,
    );
    const session = evaluateObservation(
        rawObservations.session,
        nowMs,
        maxAgeMs,
        isTradingSession,
    );
    const expiryProximityHours = evaluateObservation(
        rawObservations.expiryProximityHours,
        nowMs,
        maxAgeMs,
        isNonNegativeFiniteNumber,
    );
    const timeAtLevelSec = evaluateObservation(
        rawObservations.timeAtLevelSec,
        nowMs,
        maxAgeMs,
        isNonNegativeFiniteNumber,
    );

    const all = [
        executedDeltaBtc,
        cvdBtc,
        cvdDivergence,
        orderBookImbalance,
        tapeSpeedTradesPerMin,
        priceImpactBpsPerBtc,
        depthPersistenceScore,
        possibleReplenishment,
        swingsSummary,
        sweepEvent,
        failedBreak,
        retestStatus,
        tdiDivergence,
        momentumShift,
        session,
        expiryProximityHours,
        timeAtLevelSec,
    ] as const;

    let observedCount = 0;
    let staleCount = 0;
    let unavailableCount = 0;
    for (const metric of all) {
        if (metric.status === 'OBSERVED') observedCount++;
        else if (metric.status === 'STALE') staleCount++;
        else unavailableCount++;
    }

    return {
        executedDeltaBtc,
        cvdBtc,
        cvdDivergence,
        orderBookImbalance,
        tapeSpeedTradesPerMin,
        priceImpactBpsPerBtc,
        depthPersistenceScore,
        possibleReplenishment,
        swingsSummary,
        sweepEvent,
        failedBreak,
        retestStatus,
        tdiDivergence,
        momentumShift,
        session,
        expiryProximityHours,
        timeAtLevelSec,
        evaluatedAtMs: isFiniteNumber(nowMs) ? nowMs : null,
        maxAgeMs: isNonNegativeFiniteNumber(maxAgeMs) ? maxAgeMs : DEFAULT_EVIDENCE_MAX_AGE_MS,
        observedCount,
        staleCount,
        unavailableCount,
        allObserved: observedCount === all.length,
        probabilitiesHidden: true,
        probabilities: null,
    };
}
