/**
 * Model Safety Fallback, Rollback Selection & Guarded Reactivation
 *
 * Implements LOOP.md task I.03 as pure, deterministic state transitions.
 * Disables unreliable model outputs and enforces safe fallback to either
 * DETERMINISTIC_EVIDENCE or NO_TRADE.
 *
 * Hard invariants:
 * - Paper / simulated execution only (live trading and JEV auto-paper locked off).
 * - Any attempt to tune on the final holdout permanently blocks reactivation
 *   with HOLDOUT_CONTAMINATION_BLOCKED.
 * - Reactivation strictly requires a fresh, untouched validation report with
 *   validationTimestampMs > disabledAtMs, valid artifact, compatible schema,
 *   passing calibration, fresh feed, and zero critical deterioration alerts.
 */

import type { DeteriorationAlert } from './continuous-eval';

export const MODEL_SAFETY_FALLBACK_VERSION = 'I03-SAFETY-FALLBACK-v1' as const;

export type FallbackMode = 'NONE' | 'DETERMINISTIC_EVIDENCE' | 'NO_TRADE';

export type SafeFallbackMode = 'DETERMINISTIC_EVIDENCE' | 'NO_TRADE';

export type SafetyTriggerCode =
    | 'STALE_FEED'
    | 'CORRUPT_ARTIFACT'
    | 'SCHEMA_VERSION_INCOMPATIBLE'
    | 'CALIBRATION_FAILURE'
    | 'CRITICAL_DETERIORATION_ALERT'
    | 'HOLDOUT_CONTAMINATION_BLOCKED';

export interface ExecutionSafetyLocks {
    readonly paperOnly: true;
    readonly liveTradingLockedOff: true;
    readonly jevAutoPaperLockedOff: true;
}

export interface ModelSafetyState {
    readonly modelVersion: string;
    readonly modelActive: boolean;
    readonly nowMs: number;
    readonly lastFeedMs: number | null;
    readonly artifactValid: boolean;
    readonly artifactSchemaVersion: string;
    readonly expectedSchemaVersion: string;
    readonly calibrationPassed: boolean;
    readonly activeAlerts?: readonly DeteriorationAlert[];
    /** True if any tuning/selection touched the untouched final holdout split. */
    readonly finalHoldoutTuned?: boolean;
    /** Persistent contamination marker preserved across reactivation attempts. */
    readonly holdoutContaminated?: boolean;
    /** Optional explicit rollback target version. */
    readonly rollbackCandidateVersion?: string | null;
    /** Previously validated clean versions in chronological order (newest last). */
    readonly validatedVersions?: readonly string[];
    /** Timestamp when the model was disabled; required for reactivation freshness check. */
    readonly disabledAtMs?: number | null;
    /** Optional preferred fallback mode when disabled. */
    readonly preferredFallbackMode?: SafeFallbackMode;
    /** Optional explicit feed outage marker. */
    readonly feedUnavailable?: boolean;
}

export interface ModelSafetyPolicy {
    readonly maxFeedAgeMs: number;
    readonly requiredSchemaVersion?: string;
    readonly defaultFallbackMode?: SafeFallbackMode;
    /** When true (default), stale or missing feeds force NO_TRADE. */
    readonly staleFeedForcesNoTrade?: boolean;
}

export interface ModelSafetyDecision {
    readonly version: typeof MODEL_SAFETY_FALLBACK_VERSION;
    readonly modelActive: boolean;
    readonly fallbackMode: FallbackMode;
    readonly triggers: readonly SafetyTriggerCode[];
    readonly rollbackTargetVersion: string | null;
    readonly reactivationBlocked: boolean;
    readonly reactivationReason: string | null;
    readonly disabledAtMs: number | null;
    readonly executionLocks: ExecutionSafetyLocks;
}

export interface ModelReactivationValidationReport {
    readonly modelVersion: string;
    readonly validationTimestampMs: number;
    readonly validationPassed: boolean;
    readonly calibrationPassed: boolean;
    readonly artifactValid: boolean;
    readonly artifactSchemaVersion: string;
    readonly expectedSchemaVersion: string;
    readonly finalHoldoutUntouched: boolean;
    readonly feedTimestampMs: number | null;
    readonly nowMs: number;
    readonly maxFeedAgeMs: number;
    readonly criticalAlertsRemaining?: readonly DeteriorationAlert[];
    readonly brierScore?: number | null;
    readonly sampleSize?: number;
    readonly minValidationSamples?: number;
}

export interface ModelReactivationResult {
    readonly version: typeof MODEL_SAFETY_FALLBACK_VERSION;
    readonly reactivated: boolean;
    readonly modelActive: boolean;
    readonly fallbackMode: FallbackMode;
    readonly triggers: readonly SafetyTriggerCode[];
    readonly reactivationBlocked: boolean;
    readonly reactivationReason: string | null;
    readonly rollbackTargetVersion: string | null;
    readonly nextState: ModelSafetyState;
    readonly executionLocks: ExecutionSafetyLocks;
}

const EXECUTION_LOCKS: ExecutionSafetyLocks = Object.freeze({
    paperOnly: true,
    liveTradingLockedOff: true,
    jevAutoPaperLockedOff: true,
});

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
}

function isFeedFresh(
    nowMs: number,
    feedTimestampMs: number | null,
    maxFeedAgeMs: number,
    feedUnavailable = false,
): boolean {
    if (feedUnavailable) return false;
    if (!isFiniteNumber(nowMs) || !isFiniteNumber(feedTimestampMs)) return false;
    if (!isFiniteNumber(maxFeedAgeMs) || maxFeedAgeMs < 0) return false;
    // Future-dated feed timestamps are rejected as invalid/unsafe.
    if (feedTimestampMs > nowMs) return false;
    return nowMs - feedTimestampMs <= maxFeedAgeMs;
}

function selectRollbackTarget(state: ModelSafetyState): string | null {
    const activeVersion = isNonEmptyString(state.modelVersion) ? state.modelVersion.trim() : '';

    if (
        isNonEmptyString(state.rollbackCandidateVersion) &&
        state.rollbackCandidateVersion.trim() !== activeVersion
    ) {
        return state.rollbackCandidateVersion.trim();
    }

    if (Array.isArray(state.validatedVersions)) {
        for (let i = state.validatedVersions.length - 1; i >= 0; i -= 1) {
            const candidate = state.validatedVersions[i];
            if (isNonEmptyString(candidate) && candidate.trim() !== activeVersion) {
                return candidate.trim();
            }
        }
    }

    return null;
}

function chooseSafeFallbackMode(
    triggers: readonly SafetyTriggerCode[],
    state: ModelSafetyState,
    policy: ModelSafetyPolicy,
): SafeFallbackMode {
    const staleFeedForcesNoTrade = policy.staleFeedForcesNoTrade ?? true;
    if (triggers.includes('STALE_FEED') && staleFeedForcesNoTrade) {
        return 'NO_TRADE';
    }
    if (
        state.preferredFallbackMode === 'NO_TRADE' ||
        state.preferredFallbackMode === 'DETERMINISTIC_EVIDENCE'
    ) {
        return state.preferredFallbackMode;
    }
    if (
        policy.defaultFallbackMode === 'NO_TRADE' ||
        policy.defaultFallbackMode === 'DETERMINISTIC_EVIDENCE'
    ) {
        return policy.defaultFallbackMode;
    }
    return triggers.includes('STALE_FEED') ? 'NO_TRADE' : 'DETERMINISTIC_EVIDENCE';
}

/**
 * Evaluates current model health and safety invariants, disabling unreliable
 * model outputs and selecting a safe fallback mode and rollback pointer.
 */
export function evaluateModelSafetyFallback(
    state: ModelSafetyState,
    policy: ModelSafetyPolicy,
): ModelSafetyDecision {
    const triggers: SafetyTriggerCode[] = [];

    // 1. Stale, missing, unavailable, or future feed timestamp.
    if (
        !isFeedFresh(
            state.nowMs,
            state.lastFeedMs,
            policy.maxFeedAgeMs,
            state.feedUnavailable === true,
        )
    ) {
        triggers.push('STALE_FEED');
    }

    // 2. Broken or corrupt model artifact.
    if (state.artifactValid !== true) {
        triggers.push('CORRUPT_ARTIFACT');
    }

    // 3. Schema / version incompatibility.
    const requiredSchema = isNonEmptyString(policy.requiredSchemaVersion)
        ? policy.requiredSchemaVersion.trim()
        : isNonEmptyString(state.expectedSchemaVersion)
          ? state.expectedSchemaVersion.trim()
          : '';
    const actualSchema = isNonEmptyString(state.artifactSchemaVersion)
        ? state.artifactSchemaVersion.trim()
        : '';

    if (requiredSchema.length === 0 || actualSchema.length === 0 || actualSchema !== requiredSchema) {
        triggers.push('SCHEMA_VERSION_INCOMPATIBLE');
    }

    // 4. Calibration failure.
    if (state.calibrationPassed !== true) {
        triggers.push('CALIBRATION_FAILURE');
    }

    // 5. Active critical deterioration alert.
    const hasCriticalAlert =
        Array.isArray(state.activeAlerts) &&
        state.activeAlerts.some((alert) => alert && alert.severity === 'CRITICAL');
    if (hasCriticalAlert) {
        triggers.push('CRITICAL_DETERIORATION_ALERT');
    }

    // 6. Final holdout contamination permanently blocks reactivation.
    const holdoutContaminated =
        state.finalHoldoutTuned === true || state.holdoutContaminated === true;
    if (holdoutContaminated) {
        triggers.push('HOLDOUT_CONTAMINATION_BLOCKED');
    }

    if (triggers.length === 0) {
        return {
            version: MODEL_SAFETY_FALLBACK_VERSION,
            modelActive: true,
            fallbackMode: 'NONE',
            triggers: [],
            rollbackTargetVersion: null,
            reactivationBlocked: false,
            reactivationReason: null,
            disabledAtMs: null,
            executionLocks: EXECUTION_LOCKS,
        };
    }

    const fallbackMode = chooseSafeFallbackMode(triggers, state, policy);
    const rollbackTargetVersion = selectRollbackTarget(state);
    const disabledAtMs = isFiniteNumber(state.disabledAtMs)
        ? state.disabledAtMs
        : isFiniteNumber(state.nowMs)
          ? state.nowMs
          : null;

    const reactivationBlocked = holdoutContaminated;
    const reactivationReason = holdoutContaminated
        ? 'HOLDOUT_CONTAMINATION_BLOCKED: Model tuned on the final holdout is permanently blocked from reactivation.'
        : null;

    return {
        version: MODEL_SAFETY_FALLBACK_VERSION,
        modelActive: false,
        fallbackMode,
        triggers,
        rollbackTargetVersion,
        reactivationBlocked,
        reactivationReason,
        disabledAtMs,
        executionLocks: EXECUTION_LOCKS,
    };
}

/**
 * Attempts to reactivate a disabled model using a fresh validation report.
 *
 * Reactivation succeeds ONLY when:
 * - Neither current state nor validation report shows final-holdout contamination.
 * - Validation timestamp is finite, not in the future, and strictly after disabledAtMs.
 * - Validation passed (and satisfies minValidationSamples if specified).
 * - Calibration passed.
 * - Artifact is valid and schema version matches expectedSchemaVersion.
 * - Feed is fresh.
 * - Zero critical deterioration alerts remain.
 */
export function attemptModelReactivation(
    currentState: ModelSafetyState,
    validationReport: ModelReactivationValidationReport,
): ModelReactivationResult {
    const triggers: SafetyTriggerCode[] = [];
    const rollbackTargetVersion = selectRollbackTarget(currentState);
    const safeFallback: SafeFallbackMode = currentState.preferredFallbackMode ?? 'DETERMINISTIC_EVIDENCE';

    // Permanent holdout contamination block cannot be cleared by revalidation.
    const contaminated =
        currentState.finalHoldoutTuned === true ||
        currentState.holdoutContaminated === true ||
        validationReport.finalHoldoutUntouched !== true;

    if (contaminated) {
        triggers.push('HOLDOUT_CONTAMINATION_BLOCKED');
        const nextState: ModelSafetyState = {
            ...currentState,
            modelActive: false,
            finalHoldoutTuned: true,
            holdoutContaminated: true,
            disabledAtMs: isFiniteNumber(currentState.disabledAtMs)
                ? currentState.disabledAtMs
                : isFiniteNumber(validationReport.nowMs)
                  ? validationReport.nowMs
                  : null,
        };
        return {
            version: MODEL_SAFETY_FALLBACK_VERSION,
            reactivated: false,
            modelActive: false,
            fallbackMode: safeFallback,
            triggers,
            reactivationBlocked: true,
            reactivationReason:
                'HOLDOUT_CONTAMINATION_BLOCKED: Final holdout contamination permanently blocks reactivation.',
            rollbackTargetVersion,
            nextState,
            executionLocks: EXECUTION_LOCKS,
        };
    }

    const reasons: string[] = [];

    // Strict fresh-validation timestamp check: validationTimestampMs > disabledAtMs (and <= nowMs).
    const disabledAtMs = currentState.disabledAtMs;
    if (!isFiniteNumber(disabledAtMs)) {
        reasons.push('MISSING_DISABLED_TIMESTAMP: Cannot prove validation is fresher than disable event.');
    } else if (
        !isFiniteNumber(validationReport.validationTimestampMs) ||
        !isFiniteNumber(validationReport.nowMs)
    ) {
        reasons.push('INVALID_VALIDATION_TIMESTAMP: Validation and evaluation timestamps must be finite.');
    } else if (validationReport.validationTimestampMs > validationReport.nowMs) {
        reasons.push('FUTURE_VALIDATION_TIMESTAMP: Validation timestamp cannot be in the future.');
    } else if (validationReport.validationTimestampMs <= disabledAtMs) {
        reasons.push(
            'STALE_VALIDATION_TIMESTAMP: Fresh validation strictly after disabledAtMs is required.',
        );
    }

    // Overall validation pass and optional sample-size gate.
    if (validationReport.validationPassed !== true) {
        reasons.push('VALIDATION_FAILED: Fresh validation report did not pass.');
    }
    if (
        isFiniteNumber(validationReport.minValidationSamples) &&
        validationReport.minValidationSamples > 0 &&
        (!isFiniteNumber(validationReport.sampleSize) ||
            validationReport.sampleSize < validationReport.minValidationSamples)
    ) {
        reasons.push(
            'INSUFFICIENT_VALIDATION_SAMPLES: Validation sample size is below minimum requirement.',
        );
    }

    // Artifact integrity.
    if (validationReport.artifactValid !== true) {
        triggers.push('CORRUPT_ARTIFACT');
        reasons.push('CORRUPT_ARTIFACT: Artifact integrity check failed.');
    }

    // Schema compatibility.
    const expectedSchema = isNonEmptyString(validationReport.expectedSchemaVersion)
        ? validationReport.expectedSchemaVersion.trim()
        : '';
    const actualSchema = isNonEmptyString(validationReport.artifactSchemaVersion)
        ? validationReport.artifactSchemaVersion.trim()
        : '';
    if (expectedSchema.length === 0 || actualSchema.length === 0 || actualSchema !== expectedSchema) {
        triggers.push('SCHEMA_VERSION_INCOMPATIBLE');
        reasons.push('SCHEMA_VERSION_INCOMPATIBLE: Artifact schema version does not match required schema.');
    }

    // Calibration gate.
    if (validationReport.calibrationPassed !== true) {
        triggers.push('CALIBRATION_FAILURE');
        reasons.push('CALIBRATION_FAILURE: Out-of-sample calibration check failed.');
    }

    // Fresh feed gate.
    const feedFresh = isFeedFresh(
        validationReport.nowMs,
        validationReport.feedTimestampMs,
        validationReport.maxFeedAgeMs,
    );
    if (!feedFresh) {
        triggers.push('STALE_FEED');
        reasons.push('STALE_FEED: Market data feed is stale, missing, or future-dated.');
    }

    // Remaining critical alerts block reactivation.
    const hasCriticalAlerts =
        Array.isArray(validationReport.criticalAlertsRemaining) &&
        validationReport.criticalAlertsRemaining.some(
            (alert) => alert && alert.severity === 'CRITICAL',
        );
    if (hasCriticalAlerts) {
        triggers.push('CRITICAL_DETERIORATION_ALERT');
        reasons.push('CRITICAL_DETERIORATION_ALERT: Unresolved critical deterioration alert remains active.');
    }

    if (reasons.length > 0 || triggers.length > 0) {
        const fallbackMode: SafeFallbackMode = triggers.includes('STALE_FEED')
            ? 'NO_TRADE'
            : safeFallback;
        return {
            version: MODEL_SAFETY_FALLBACK_VERSION,
            reactivated: false,
            modelActive: false,
            fallbackMode,
            triggers,
            reactivationBlocked: true,
            reactivationReason: reasons.join(' '),
            rollbackTargetVersion,
            nextState: {
                ...currentState,
                modelActive: false,
                nowMs: isFiniteNumber(validationReport.nowMs)
                    ? validationReport.nowMs
                    : currentState.nowMs,
            },
            executionLocks: EXECUTION_LOCKS,
        };
    }

    // All reactivation checks passed cleanly.
    const priorValidated = Array.isArray(currentState.validatedVersions)
        ? currentState.validatedVersions
        : [];
    const nextValidated =
        isNonEmptyString(validationReport.modelVersion) &&
        !priorValidated.includes(validationReport.modelVersion.trim())
            ? [...priorValidated, validationReport.modelVersion.trim()]
            : [...priorValidated];

    const nextState: ModelSafetyState = {
        ...currentState,
        modelVersion: validationReport.modelVersion,
        modelActive: true,
        nowMs: validationReport.nowMs,
        lastFeedMs: validationReport.feedTimestampMs,
        artifactValid: true,
        artifactSchemaVersion: validationReport.artifactSchemaVersion,
        expectedSchemaVersion: validationReport.expectedSchemaVersion,
        calibrationPassed: true,
        activeAlerts: [],
        finalHoldoutTuned: false,
        holdoutContaminated: false,
        disabledAtMs: null,
        validatedVersions: nextValidated,
        feedUnavailable: false,
    };

    return {
        version: MODEL_SAFETY_FALLBACK_VERSION,
        reactivated: true,
        modelActive: true,
        fallbackMode: 'NONE',
        triggers: [],
        reactivationBlocked: false,
        reactivationReason: null,
        rollbackTargetVersion: null,
        nextState,
        executionLocks: EXECUTION_LOCKS,
    };
}
