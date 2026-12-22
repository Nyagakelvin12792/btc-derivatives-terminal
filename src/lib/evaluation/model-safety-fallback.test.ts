import { describe, expect, it } from 'vitest';
import type { DeteriorationAlert } from './continuous-eval';
import {
    MODEL_SAFETY_FALLBACK_VERSION,
    attemptModelReactivation,
    evaluateModelSafetyFallback,
    type ModelReactivationValidationReport,
    type ModelSafetyPolicy,
    type ModelSafetyState,
} from './model-safety-fallback';

function makeHealthyState(overrides: Partial<ModelSafetyState> = {}): ModelSafetyState {
    return {
        modelVersion: 'G03-v2.1',
        modelActive: true,
        nowMs: 1_000_000,
        lastFeedMs: 995_000,
        artifactValid: true,
        artifactSchemaVersion: 'schema-v3',
        expectedSchemaVersion: 'schema-v3',
        calibrationPassed: true,
        activeAlerts: [],
        finalHoldoutTuned: false,
        holdoutContaminated: false,
        validatedVersions: ['G03-v1.0', 'G03-v2.0', 'G03-v2.1'],
        disabledAtMs: null,
        ...overrides,
    };
}

const DEFAULT_POLICY: ModelSafetyPolicy = {
    maxFeedAgeMs: 10_000,
    requiredSchemaVersion: 'schema-v3',
    defaultFallbackMode: 'DETERMINISTIC_EVIDENCE',
    staleFeedForcesNoTrade: true,
};

const CRITICAL_ALERT: DeteriorationAlert = {
    code: 'DRAWDOWN_BREACH',
    severity: 'CRITICAL',
    observedValue: 0.18,
    baselineValue: 0.05,
    threshold: 0.1,
    delta: 0.13,
    message: 'Max drawdown 18.00% breached threshold 10.00%.',
};

function makePassingValidationReport(
    overrides: Partial<ModelReactivationValidationReport> = {},
): ModelReactivationValidationReport {
    return {
        modelVersion: 'G03-v2.2',
        validationTimestampMs: 1_050_000,
        validationPassed: true,
        calibrationPassed: true,
        artifactValid: true,
        artifactSchemaVersion: 'schema-v3',
        expectedSchemaVersion: 'schema-v3',
        finalHoldoutUntouched: true,
        feedTimestampMs: 1_098_000,
        nowMs: 1_100_000,
        maxFeedAgeMs: 10_000,
        criticalAlertsRemaining: [],
        brierScore: 0.14,
        sampleSize: 120,
        minValidationSamples: 50,
        ...overrides,
    };
}

describe('I.03 evaluateModelSafetyFallback', () => {
    it('keeps model active when all health checks pass and locks paper-only execution', () => {
        const decision = evaluateModelSafetyFallback(makeHealthyState(), DEFAULT_POLICY);

        expect(decision.version).toBe(MODEL_SAFETY_FALLBACK_VERSION);
        expect(decision.modelActive).toBe(true);
        expect(decision.fallbackMode).toBe('NONE');
        expect(decision.triggers).toEqual([]);
        expect(decision.rollbackTargetVersion).toBeNull();
        expect(decision.reactivationBlocked).toBe(false);
        expect(decision.reactivationReason).toBeNull();
        expect(decision.disabledAtMs).toBeNull();
        expect(decision.executionLocks).toEqual({
            paperOnly: true,
            liveTradingLockedOff: true,
            jevAutoPaperLockedOff: true,
        });
    });

    it('disables model and forces NO_TRADE on stale, missing, or future-dated feed', () => {
        const stale = evaluateModelSafetyFallback(
            makeHealthyState({ nowMs: 1_000_000, lastFeedMs: 980_000 }),
            DEFAULT_POLICY,
        );
        expect(stale.modelActive).toBe(false);
        expect(stale.fallbackMode).toBe('NO_TRADE');
        expect(stale.triggers).toContain('STALE_FEED');
        expect(stale.rollbackTargetVersion).toBe('G03-v2.0');
        expect(stale.disabledAtMs).toBe(1_000_000);

        const missing = evaluateModelSafetyFallback(
            makeHealthyState({ lastFeedMs: null }),
            DEFAULT_POLICY,
        );
        expect(missing.modelActive).toBe(false);
        expect(missing.fallbackMode).toBe('NO_TRADE');
        expect(missing.triggers).toContain('STALE_FEED');

        const future = evaluateModelSafetyFallback(
            makeHealthyState({ nowMs: 1_000_000, lastFeedMs: 1_000_500 }),
            DEFAULT_POLICY,
        );
        expect(future.modelActive).toBe(false);
        expect(future.fallbackMode).toBe('NO_TRADE');
        expect(future.triggers).toContain('STALE_FEED');
    });

    it('disables model and falls back to DETERMINISTIC_EVIDENCE on corrupt artifact', () => {
        const decision = evaluateModelSafetyFallback(
            makeHealthyState({ artifactValid: false }),
            DEFAULT_POLICY,
        );
        expect(decision.modelActive).toBe(false);
        expect(decision.fallbackMode).toBe('DETERMINISTIC_EVIDENCE');
        expect(decision.triggers).toEqual(['CORRUPT_ARTIFACT']);
        expect(decision.rollbackTargetVersion).toBe('G03-v2.0');
    });

    it('disables model on schema/version incompatibility', () => {
        const decision = evaluateModelSafetyFallback(
            makeHealthyState({ artifactSchemaVersion: 'schema-v2' }),
            DEFAULT_POLICY,
        );
        expect(decision.modelActive).toBe(false);
        expect(decision.fallbackMode).toBe('DETERMINISTIC_EVIDENCE');
        expect(decision.triggers).toEqual(['SCHEMA_VERSION_INCOMPATIBLE']);
    });

    it('disables model on calibration failure', () => {
        const decision = evaluateModelSafetyFallback(
            makeHealthyState({ calibrationPassed: false }),
            DEFAULT_POLICY,
        );
        expect(decision.modelActive).toBe(false);
        expect(decision.fallbackMode).toBe('DETERMINISTIC_EVIDENCE');
        expect(decision.triggers).toEqual(['CALIBRATION_FAILURE']);
    });

    it('disables model on active critical deterioration alert, but ignores WARNING-only alerts', () => {
        const warningOnly = evaluateModelSafetyFallback(
            makeHealthyState({
                activeAlerts: [
                    {
                        ...CRITICAL_ALERT,
                        severity: 'WARNING',
                    },
                ],
            }),
            DEFAULT_POLICY,
        );
        expect(warningOnly.modelActive).toBe(true);
        expect(warningOnly.triggers).toEqual([]);

        const critical = evaluateModelSafetyFallback(
            makeHealthyState({ activeAlerts: [CRITICAL_ALERT] }),
            DEFAULT_POLICY,
        );
        expect(critical.modelActive).toBe(false);
        expect(critical.fallbackMode).toBe('DETERMINISTIC_EVIDENCE');
        expect(critical.triggers).toEqual(['CRITICAL_DETERIORATION_ALERT']);
    });

    it('permanently blocks reactivation with HOLDOUT_CONTAMINATION_BLOCKED when final holdout was tuned', () => {
        const decision = evaluateModelSafetyFallback(
            makeHealthyState({ finalHoldoutTuned: true }),
            DEFAULT_POLICY,
        );
        expect(decision.modelActive).toBe(false);
        expect(decision.fallbackMode).toBe('DETERMINISTIC_EVIDENCE');
        expect(decision.triggers).toContain('HOLDOUT_CONTAMINATION_BLOCKED');
        expect(decision.reactivationBlocked).toBe(true);
        expect(decision.reactivationReason).toContain('HOLDOUT_CONTAMINATION_BLOCKED');
    });

    it('prefers explicit rollbackCandidateVersion and never points rollback at the active broken version', () => {
        const explicit = evaluateModelSafetyFallback(
            makeHealthyState({
                artifactValid: false,
                rollbackCandidateVersion: 'G03-v1.0',
            }),
            DEFAULT_POLICY,
        );
        expect(explicit.rollbackTargetVersion).toBe('G03-v1.0');

        const onlySelf = evaluateModelSafetyFallback(
            makeHealthyState({
                artifactValid: false,
                rollbackCandidateVersion: 'G03-v2.1',
                validatedVersions: ['G03-v2.1'],
            }),
            DEFAULT_POLICY,
        );
        expect(onlySelf.rollbackTargetVersion).toBeNull();
    });
});

describe('I.03 attemptModelReactivation', () => {
    const disabledState = makeHealthyState({
        modelActive: false,
        calibrationPassed: false,
        disabledAtMs: 1_000_000,
    });

    it('succeeds only with fresh untouched validation strictly after disabledAtMs and clean runtime checks', () => {
        const result = attemptModelReactivation(disabledState, makePassingValidationReport());

        expect(result.reactivated).toBe(true);
        expect(result.modelActive).toBe(true);
        expect(result.fallbackMode).toBe('NONE');
        expect(result.triggers).toEqual([]);
        expect(result.reactivationBlocked).toBe(false);
        expect(result.reactivationReason).toBeNull();
        expect(result.nextState.modelActive).toBe(true);
        expect(result.nextState.disabledAtMs).toBeNull();
        expect(result.nextState.modelVersion).toBe('G03-v2.2');
        expect(result.nextState.validatedVersions).toContain('G03-v2.2');
    });

    it('rejects reactivation when validation timestamp is not strictly after disabledAtMs or is in the future', () => {
        const equalTs = attemptModelReactivation(
            disabledState,
            makePassingValidationReport({ validationTimestampMs: 1_000_000 }),
        );
        expect(equalTs.reactivated).toBe(false);
        expect(equalTs.modelActive).toBe(false);
        expect(equalTs.fallbackMode).toBe('DETERMINISTIC_EVIDENCE');
        expect(equalTs.reactivationBlocked).toBe(true);
        expect(equalTs.reactivationReason).toContain('STALE_VALIDATION_TIMESTAMP');

        const futureTs = attemptModelReactivation(
            disabledState,
            makePassingValidationReport({ validationTimestampMs: 1_200_000, nowMs: 1_100_000 }),
        );
        expect(futureTs.reactivated).toBe(false);
        expect(futureTs.reactivationReason).toContain('FUTURE_VALIDATION_TIMESTAMP');
    });

    it('rejects reactivation on corrupt artifact, incompatible schema, failed calibration, stale feed, or remaining critical alert', () => {
        const badArtifact = attemptModelReactivation(
            disabledState,
            makePassingValidationReport({ artifactValid: false }),
        );
        expect(badArtifact.reactivated).toBe(false);
        expect(badArtifact.triggers).toContain('CORRUPT_ARTIFACT');

        const badSchema = attemptModelReactivation(
            disabledState,
            makePassingValidationReport({ artifactSchemaVersion: 'schema-old' }),
        );
        expect(badSchema.reactivated).toBe(false);
        expect(badSchema.triggers).toContain('SCHEMA_VERSION_INCOMPATIBLE');

        const badCal = attemptModelReactivation(
            disabledState,
            makePassingValidationReport({ calibrationPassed: false }),
        );
        expect(badCal.reactivated).toBe(false);
        expect(badCal.triggers).toContain('CALIBRATION_FAILURE');

        const staleFeed = attemptModelReactivation(
            disabledState,
            makePassingValidationReport({ feedTimestampMs: 1_050_000, nowMs: 1_100_000 }),
        );
        expect(staleFeed.reactivated).toBe(false);
        expect(staleFeed.fallbackMode).toBe('NO_TRADE');
        expect(staleFeed.triggers).toContain('STALE_FEED');

        const alertLeft = attemptModelReactivation(
            disabledState,
            makePassingValidationReport({ criticalAlertsRemaining: [CRITICAL_ALERT] }),
        );
        expect(alertLeft.reactivated).toBe(false);
        expect(alertLeft.triggers).toContain('CRITICAL_DETERIORATION_ALERT');
    });

    it('permanently blocks reactivation after final-holdout tuning even with an otherwise perfect validation report', () => {
        const contaminatedState = makeHealthyState({
            modelActive: false,
            finalHoldoutTuned: true,
            disabledAtMs: 1_000_000,
        });

        const attempt = attemptModelReactivation(contaminatedState, makePassingValidationReport());
        expect(attempt.reactivated).toBe(false);
        expect(attempt.modelActive).toBe(false);
        expect(attempt.reactivationBlocked).toBe(true);
        expect(attempt.triggers).toContain('HOLDOUT_CONTAMINATION_BLOCKED');
        expect(attempt.reactivationReason).toContain('HOLDOUT_CONTAMINATION_BLOCKED');
        expect(attempt.nextState.holdoutContaminated).toBe(true);

        // Also blocks when the validation report itself reveals holdout contamination.
        const reportContaminated = attemptModelReactivation(
            disabledState,
            makePassingValidationReport({ finalHoldoutUntouched: false }),
        );
        expect(reportContaminated.reactivated).toBe(false);
        expect(reportContaminated.triggers).toContain('HOLDOUT_CONTAMINATION_BLOCKED');
        expect(reportContaminated.nextState.holdoutContaminated).toBe(true);
    });
});
