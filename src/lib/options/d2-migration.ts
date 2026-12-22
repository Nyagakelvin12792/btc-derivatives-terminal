import type { OptionType } from '../deribit/types';
import { calculateBlack76Greeks } from '../quant/engine';

// ============================================================================
// Shared constants & epistemic labels
// ============================================================================

export const MONITORING_BAND_STATUS = 'UNVALIDATED_MONITORING_BAND' as const;
export type MonitoringBandStatus = typeof MONITORING_BAND_STATUS;

export const WALL_TRACKER_SCHEMA_VERSION = 1 as const;

export const DEFAULT_DELAYED_OI_THRESHOLD_HOURS = 8;

const MS_PER_HOUR = 3_600_000;

export const WALL_COMPETITION_BAND_THRESHOLDS = {
    dominantMaxExclusive: 0.5,
    meaningfulMaxExclusive: 0.75,
    increasingMaxInclusive: 0.9,
} as const;

// ============================================================================
// D2.08 — Wall competition & monitoring bands
// ============================================================================

export type WallCompetitionBand =
    | 'UNAVAILABLE'
    | 'SINGLE_STRIKE'
    | 'DOMINANT'
    | 'MEANINGFUL'
    | 'INCREASING'
    | 'CLOSELY_COMPETING'
    | 'TIE';

export interface WallCompetitionResult {
    readonly firstMagnitude: number | null;
    readonly secondMagnitude: number | null;
    readonly ratio: number | null;
    readonly band: WallCompetitionBand;
    readonly isWarningBand: boolean;
    readonly monitoringBandStatus: MonitoringBandStatus;
    readonly basisNote: string;
}

const WARNING_BANDS_DEFAULT: ReadonlySet<WallCompetitionBand> = new Set([
    'INCREASING',
    'CLOSELY_COMPETING',
    'TIE',
]);

/**
 * Evaluates second-place vs first-place wall magnitude ratio using explicit
 * unvalidated monitoring bands (not empirically calibrated probabilities).
 */
export function evaluateWallCompetition(
    firstMagnitude: number | null | undefined,
    secondMagnitude: number | null | undefined,
): WallCompetitionResult {
    const firstValid =
        typeof firstMagnitude === 'number' && Number.isFinite(firstMagnitude) && firstMagnitude > 0;

    if (!firstValid) {
        return {
            firstMagnitude:
                typeof firstMagnitude === 'number' && Number.isFinite(firstMagnitude)
                    ? firstMagnitude
                    : null,
            secondMagnitude:
                typeof secondMagnitude === 'number' && Number.isFinite(secondMagnitude)
                    ? secondMagnitude
                    : null,
            ratio: null,
            band: 'UNAVAILABLE',
            isWarningBand: false,
            monitoringBandStatus: MONITORING_BAND_STATUS,
            basisNote: 'Leader magnitude missing, non-finite, or non-positive.',
        };
    }

    if (secondMagnitude === null || secondMagnitude === undefined) {
        return {
            firstMagnitude,
            secondMagnitude: null,
            ratio: null,
            band: 'SINGLE_STRIKE',
            isWarningBand: false,
            monitoringBandStatus: MONITORING_BAND_STATUS,
            basisNote: 'No competing runner-up strike present.',
        };
    }

    if (!Number.isFinite(secondMagnitude) || secondMagnitude < 0) {
        return {
            firstMagnitude,
            secondMagnitude: Number.isFinite(secondMagnitude) ? secondMagnitude : null,
            ratio: null,
            band: 'UNAVAILABLE',
            isWarningBand: false,
            monitoringBandStatus: MONITORING_BAND_STATUS,
            basisNote: 'Runner-up magnitude is negative or non-finite.',
        };
    }

    if (secondMagnitude === firstMagnitude) {
        return {
            firstMagnitude,
            secondMagnitude,
            ratio: 1,
            band: 'TIE',
            isWarningBand: true,
            monitoringBandStatus: MONITORING_BAND_STATUS,
            basisNote:
                'Exact tie between leader and runner-up (unvalidated monitoring band).',
        };
    }

    const ratio = secondMagnitude / firstMagnitude;
    let band: WallCompetitionBand;
    if (ratio < WALL_COMPETITION_BAND_THRESHOLDS.dominantMaxExclusive) {
        band = 'DOMINANT';
    } else if (ratio < WALL_COMPETITION_BAND_THRESHOLDS.meaningfulMaxExclusive) {
        band = 'MEANINGFUL';
    } else if (ratio <= WALL_COMPETITION_BAND_THRESHOLDS.increasingMaxInclusive) {
        band = 'INCREASING';
    } else {
        band = 'CLOSELY_COMPETING';
    }

    return {
        firstMagnitude,
        secondMagnitude,
        ratio,
        band,
        isWarningBand: WARNING_BANDS_DEFAULT.has(band),
        monitoringBandStatus: MONITORING_BAND_STATUS,
        basisNote:
            'Monitoring band classification based on second/first magnitude ratio (unvalidated monitoring band).',
    };
}

// ============================================================================
// D2.08 / D2.09 — Immutable wall migration tracker & persistence
// ============================================================================

export interface WallTrackerScope {
    readonly venue: string;
    readonly expiryScope: string;
    readonly rankingMetric: string;
    readonly side: OptionType;
}

export interface WallSnapshotInput extends WallTrackerScope {
    readonly timestampMs: number;
    readonly leaderStrike: number;
    readonly leaderMagnitude: number;
    readonly runnerStrike?: number | null;
    readonly runnerMagnitude?: number | null;
    readonly stale?: boolean;
    readonly spot?: number | null;
}

export interface WallObservationRecord {
    readonly timestampMs: number;
    readonly leaderStrike: number;
    readonly leaderMagnitude: number;
    readonly runnerStrike: number | null;
    readonly runnerMagnitude: number | null;
    readonly spot: number | null;
    readonly competition: WallCompetitionResult;
}

export interface WallCompetitionWarning {
    readonly scopeKey: string;
    readonly timestampMs: number;
    readonly leaderStrike: number;
    readonly competingStrike: number | null;
    readonly ratio: number | null;
    readonly band: WallCompetitionBand;
    readonly monitoringBandStatus: MonitoringBandStatus;
    readonly reason: string;
}

export interface WallMigrationEvent {
    readonly scopeKey: string;
    readonly timestampMs: number;
    readonly originalStrike: number;
    readonly fromStrike: number;
    readonly toStrike: number;
    readonly fromMagnitude: number | null;
    readonly toMagnitude: number;
    readonly competingStrike: number | null;
    readonly ratio: number | null;
    readonly band: WallCompetitionBand;
    readonly epiplexityNote: string;
}

export interface WallScopeTracker {
    readonly scopeKey: string;
    readonly scope: WallTrackerScope;
    readonly originalStrike: number | null;
    readonly previousStrike: number | null;
    readonly currentStrike: number | null;
    readonly competingStrike: number | null;
    readonly lastTimestampMs: number | null;
    readonly lastBand: WallCompetitionBand | null;
    readonly activeWarningSignature: string | null;
    readonly observations: readonly WallObservationRecord[];
    readonly competitionWarnings: readonly WallCompetitionWarning[];
    readonly migrations: readonly WallMigrationEvent[];
}

export interface WallTrackerState {
    readonly schemaVersion: typeof WALL_TRACKER_SCHEMA_VERSION;
    readonly scopes: Readonly<Record<string, WallScopeTracker>>;
}

export interface WallTrackerOptions {
    readonly maxObservations?: number;
    readonly maxEvents?: number;
}

export type WallSnapshotIgnoredReason =
    | 'STALE_SNAPSHOT'
    | 'DUPLICATE_OR_OUT_OF_ORDER'
    | 'INVALID_SNAPSHOT';

export interface WallSnapshotResult {
    readonly state: WallTrackerState;
    readonly scopeKey: string;
    readonly scope: WallScopeTracker | null;
    readonly accepted: boolean;
    readonly ignoredReason: WallSnapshotIgnoredReason | null;
    readonly competition: WallCompetitionResult | null;
    readonly warning: WallCompetitionWarning | null;
    readonly migration: WallMigrationEvent | null;
}

/**
 * Collision-free deterministic scope key across (venue, expiryScope, rankingMetric, side).
 * Changing any filter dimension routes to a distinct tracker scope so filter changes
 * never fabricate false wall migrations.
 */
export function buildWallScopeKey(scope: WallTrackerScope): string {
    return JSON.stringify([scope.venue, scope.expiryScope, scope.rankingMetric, scope.side]);
}

export function createWallTrackerState(): WallTrackerState {
    return {
        schemaVersion: WALL_TRACKER_SCHEMA_VERSION,
        scopes: {},
    };
}

function createEmptyScopeTracker(scope: WallTrackerScope, scopeKey: string): WallScopeTracker {
    return {
        scopeKey,
        scope: {
            venue: scope.venue,
            expiryScope: scope.expiryScope,
            rankingMetric: scope.rankingMetric,
            side: scope.side,
        },
        originalStrike: null,
        previousStrike: null,
        currentStrike: null,
        competingStrike: null,
        lastTimestampMs: null,
        lastBand: null,
        activeWarningSignature: null,
        observations: [],
        competitionWarnings: [],
        migrations: [],
    };
}

function isValidFinitePositive(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function trimTail<T>(items: readonly T[], max?: number): readonly T[] {
    if (typeof max !== 'number' || !Number.isInteger(max) || max <= 0) return items;
    return items.length > max ? items.slice(items.length - max) : items;
}

/**
 * Records a wall observation into the immutable tracker state for its exact
 * (venue, expiryScope, rankingMetric, side) scope.
 *
 * Guarantees:
 * - Stale, duplicate (timestampMs <= lastTimestampMs), out-of-order, and invalid
 *   snapshots are ignored without emitting false warnings or migrations.
 * - Competition warnings fire once when entering INCREASING / CLOSELY_COMPETING / TIE
 *   (or when the competing strike pair or warning band changes), never duplicating
 *   repeated identical warning states.
 * - Migrations fire only on strict rank reversal (previousStrike !== currentStrike
 *   on a non-tie, valid, non-stale snapshot), preserving originalStrike and leaving
 *   all prior observations untouched.
 */
export function recordWallSnapshot(
    state: WallTrackerState,
    snapshot: WallSnapshotInput,
    options?: WallTrackerOptions,
): WallSnapshotResult {
    const scope: WallTrackerScope = {
        venue: snapshot.venue,
        expiryScope: snapshot.expiryScope,
        rankingMetric: snapshot.rankingMetric,
        side: snapshot.side,
    };
    const scopeKey = buildWallScopeKey(scope);
    const existing = state.scopes[scopeKey] ?? null;

    if (snapshot.stale === true) {
        return {
            state,
            scopeKey,
            scope: existing,
            accepted: false,
            ignoredReason: 'STALE_SNAPSHOT',
            competition: null,
            warning: null,
            migration: null,
        };
    }

    if (
        !Number.isFinite(snapshot.timestampMs) ||
        !isValidFinitePositive(snapshot.leaderStrike) ||
        !isValidFinitePositive(snapshot.leaderMagnitude) ||
        !snapshot.venue ||
        !snapshot.expiryScope ||
        !snapshot.rankingMetric ||
        (snapshot.side !== 'call' && snapshot.side !== 'put')
    ) {
        return {
            state,
            scopeKey,
            scope: existing,
            accepted: false,
            ignoredReason: 'INVALID_SNAPSHOT',
            competition: null,
            warning: null,
            migration: null,
        };
    }

    const runnerStrike =
        typeof snapshot.runnerStrike === 'number' &&
        Number.isFinite(snapshot.runnerStrike) &&
        snapshot.runnerStrike > 0
            ? snapshot.runnerStrike
            : null;
    const runnerMagnitude =
        runnerStrike !== null &&
        typeof snapshot.runnerMagnitude === 'number' &&
        Number.isFinite(snapshot.runnerMagnitude) &&
        snapshot.runnerMagnitude >= 0
            ? snapshot.runnerMagnitude
            : null;

    const currentScope = existing ?? createEmptyScopeTracker(scope, scopeKey);

    if (currentScope.lastTimestampMs !== null && snapshot.timestampMs <= currentScope.lastTimestampMs) {
        return {
            state,
            scopeKey,
            scope: currentScope,
            accepted: false,
            ignoredReason: 'DUPLICATE_OR_OUT_OF_ORDER',
            competition: null,
            warning: null,
            migration: null,
        };
    }

    const competition = evaluateWallCompetition(snapshot.leaderMagnitude, runnerMagnitude);
    const spot =
        typeof snapshot.spot === 'number' && Number.isFinite(snapshot.spot) && snapshot.spot > 0
            ? snapshot.spot
            : null;

    const observation: WallObservationRecord = {
        timestampMs: snapshot.timestampMs,
        leaderStrike: snapshot.leaderStrike,
        leaderMagnitude: snapshot.leaderMagnitude,
        runnerStrike,
        runnerMagnitude,
        spot,
        competition,
    };

    const strikePairKey = `${snapshot.leaderStrike}:${runnerStrike ?? 'NONE'}`;
    const nextWarningSignature = competition.isWarningBand
        ? `${competition.band}|${strikePairKey}`
        : null;

    let emittedWarning: WallCompetitionWarning | null = null;
    if (
        competition.isWarningBand &&
        nextWarningSignature !== null &&
        nextWarningSignature !== currentScope.activeWarningSignature
    ) {
        emittedWarning = {
            scopeKey,
            timestampMs: snapshot.timestampMs,
            leaderStrike: snapshot.leaderStrike,
            competingStrike: runnerStrike,
            ratio: competition.ratio,
            band: competition.band,
            monitoringBandStatus: MONITORING_BAND_STATUS,
            reason:
                currentScope.activeWarningSignature === null
                    ? `Entered ${competition.band} competition band (unvalidated monitoring band).`
                    : `Competition warning updated to ${competition.band} for strike pair ${strikePairKey} (unvalidated monitoring band).`,
        };
    }

    const prevLeader = currentScope.currentStrike;
    const prevObs = currentScope.observations.length > 0
        ? currentScope.observations[currentScope.observations.length - 1]
        : null;

    let emittedMigration: WallMigrationEvent | null = null;
    if (
        prevLeader !== null &&
        snapshot.leaderStrike !== prevLeader &&
        competition.band !== 'TIE' &&
        competition.band !== 'UNAVAILABLE'
    ) {
        const originalStrike = currentScope.originalStrike ?? prevLeader;
        emittedMigration = {
            scopeKey,
            timestampMs: snapshot.timestampMs,
            originalStrike,
            fromStrike: prevLeader,
            toStrike: snapshot.leaderStrike,
            fromMagnitude: prevObs ? prevObs.leaderMagnitude : null,
            toMagnitude: snapshot.leaderMagnitude,
            competingStrike: runnerStrike,
            ratio: competition.ratio,
            band: competition.band,
            epiplexityNote:
                'Observed rank reversal in selected scope; prior observation history preserved unchanged.',
        };
    }

    const nextObservations = trimTail(
        [...currentScope.observations, observation],
        options?.maxObservations,
    );
    const nextWarnings = emittedWarning
        ? trimTail([...currentScope.competitionWarnings, emittedWarning], options?.maxEvents)
        : currentScope.competitionWarnings;
    const nextMigrations = emittedMigration
        ? trimTail([...currentScope.migrations, emittedMigration], options?.maxEvents)
        : currentScope.migrations;

    const nextScope: WallScopeTracker = {
        scopeKey,
        scope: currentScope.scope,
        originalStrike: currentScope.originalStrike ?? snapshot.leaderStrike,
        previousStrike: currentScope.currentStrike,
        currentStrike: snapshot.leaderStrike,
        competingStrike: runnerStrike,
        lastTimestampMs: snapshot.timestampMs,
        lastBand: competition.band,
        activeWarningSignature: nextWarningSignature,
        observations: nextObservations,
        competitionWarnings: nextWarnings,
        migrations: nextMigrations,
    };

    const nextState: WallTrackerState = {
        schemaVersion: WALL_TRACKER_SCHEMA_VERSION,
        scopes: {
            ...state.scopes,
            [scopeKey]: nextScope,
        },
    };

    return {
        state: nextState,
        scopeKey,
        scope: nextScope,
        accepted: true,
        ignoredReason: null,
        competition,
        warning: emittedWarning,
        migration: emittedMigration,
    };
}

/**
 * Serializes WallTrackerState to a deterministic JSON string for reload persistence.
 */
export function serializeWallTracker(state: WallTrackerState): string {
    return JSON.stringify(state);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Deserializes and validates a persisted WallTrackerState JSON string.
 * Throws a descriptive Error if the payload is malformed or uses an unsupported schema version.
 */
export function deserializeWallTracker(raw: string): WallTrackerState {
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch (err) {
        throw new Error(
            `Failed to parse serialized WallTrackerState JSON: ${err instanceof Error ? err.message : String(err)}`,
        );
    }

    if (!isPlainRecord(parsed)) {
        throw new Error('Invalid WallTrackerState payload: expected an object.');
    }
    if (parsed.schemaVersion !== WALL_TRACKER_SCHEMA_VERSION) {
        throw new Error(
            `Unsupported WallTrackerState schemaVersion: expected ${WALL_TRACKER_SCHEMA_VERSION}, got ${String(parsed.schemaVersion)}.`,
        );
    }
    if (!isPlainRecord(parsed.scopes)) {
        throw new Error('Invalid WallTrackerState payload: expected scopes object.');
    }

    const scopes: Record<string, WallScopeTracker> = {};
    for (const [key, value] of Object.entries(parsed.scopes)) {
        if (!isPlainRecord(value)) {
            throw new Error(`Invalid scope tracker entry for key "${key}".`);
        }
        if (
            !isPlainRecord(value.scope) ||
            typeof value.scope.venue !== 'string' ||
            typeof value.scope.expiryScope !== 'string' ||
            typeof value.scope.rankingMetric !== 'string' ||
            (value.scope.side !== 'call' && value.scope.side !== 'put')
        ) {
            throw new Error(`Invalid scope metadata for key "${key}".`);
        }
        if (
            !Array.isArray(value.observations) ||
            !Array.isArray(value.competitionWarnings) ||
            !Array.isArray(value.migrations)
        ) {
            throw new Error(`Invalid scope history arrays for key "${key}".`);
        }

        const expectedKey = buildWallScopeKey({
            venue: value.scope.venue,
            expiryScope: value.scope.expiryScope,
            rankingMetric: value.scope.rankingMetric,
            side: value.scope.side,
        });
        if (key !== expectedKey) {
            throw new Error(
                `Scope key mismatch: stored "${key}" does not match derived "${expectedKey}".`,
            );
        }

        scopes[key] = {
            scopeKey: key,
            scope: {
                venue: value.scope.venue,
                expiryScope: value.scope.expiryScope,
                rankingMetric: value.scope.rankingMetric,
                side: value.scope.side,
            },
            originalStrike: typeof value.originalStrike === 'number' ? value.originalStrike : null,
            previousStrike: typeof value.previousStrike === 'number' ? value.previousStrike : null,
            currentStrike: typeof value.currentStrike === 'number' ? value.currentStrike : null,
            competingStrike:
                typeof value.competingStrike === 'number' ? value.competingStrike : null,
            lastTimestampMs:
                typeof value.lastTimestampMs === 'number' ? value.lastTimestampMs : null,
            lastBand:
                typeof value.lastBand === 'string'
                    ? (value.lastBand as WallCompetitionBand)
                    : null,
            activeWarningSignature:
                typeof value.activeWarningSignature === 'string'
                    ? value.activeWarningSignature
                    : null,
            observations: value.observations.map((obs) => ({ ...(obs as WallObservationRecord) })),
            competitionWarnings: value.competitionWarnings.map((w) => ({
                ...(w as WallCompetitionWarning),
            })),
            migrations: value.migrations.map((m) => ({ ...(m as WallMigrationEvent) })),
        };
    }

    return {
        schemaVersion: WALL_TRACKER_SCHEMA_VERSION,
        scopes,
    };
}

// ============================================================================
// D2.10 — Counterfactual GEX change attribution
// ============================================================================

export interface GexAttributionContract {
    readonly strike: number;
    readonly expiryStr: string;
    readonly expiryTimestampMs: number;
    readonly type: OptionType;
    readonly openInterest: number;
    readonly ivDecimal: number;
    readonly tte: number;
    readonly forwardPrice: number;
}

export interface GexAttributionFrame {
    readonly asOfMs: number;
    readonly spot: number;
    readonly expiryScope: string;
    readonly contracts: readonly GexAttributionContract[];
    readonly oiObservedAtMs?: number | null;
    readonly oiAgeHours?: number | null;
}

export type GexSignMode = 'GROSS' | 'ASSUMED_NET';

export interface GexAttributionOptions {
    readonly sideFilter?: OptionType | 'ALL';
    readonly signMode?: GexSignMode;
    readonly strikeFilter?: number | null;
    readonly delayedOiThresholdHours?: number;
}

export type GexUnidentifiableReason =
    | 'INVALID_SPOT'
    | 'INVALID_TIME_ORDER'
    | 'EXPIRY_SCOPE_MISMATCH'
    | 'MISSING_CONTRACTS'
    | 'INVALID_CONTRACT_DATA';

export interface GexAttributionComponents {
    readonly spot: number;
    readonly iv: number;
    readonly timeDecay: number;
    readonly oi: number;
    readonly expiringContracts: number;
    readonly expirySelection: number;
    readonly interaction: number;
    readonly residual: number;
}

export interface GexAttributionResult {
    readonly prevTotal: number;
    readonly nextTotal: number;
    readonly totalDelta: number;
    readonly components: GexAttributionComponents;
    readonly mechanicalRepricing: number;
    readonly observedOiChange: number;
    readonly reconciliationSum: number;
    readonly reconciliationError: number;
    readonly reconciled: boolean;
    readonly delayedOiWarning: boolean;
    readonly delayedOiThresholdHours: number;
    readonly prevOiAgeHours: number | null;
    readonly nextOiAgeHours: number | null;
    readonly unidentifiable: boolean;
    readonly unidentifiableReasons: readonly GexUnidentifiableReason[];
    readonly signMode: GexSignMode;
    readonly signModeStatus: 'GROSS_UNSIGNED' | 'ASSUMED_DEALER_SIGN';
    readonly sideFilter: OptionType | 'ALL';
    readonly strikeFilter: number | null;
    readonly matchedContractCount: number;
    readonly expiredContractCount: number;
    readonly selectionDeltaContractCount: number;
    readonly basisResidual: number;
    readonly methodologyNote: string;
}

function contractKey(c: GexAttributionContract): string {
    return `${c.strike}|${c.type}|${c.expiryTimestampMs}`;
}

function isContractStructurallyValid(c: GexAttributionContract): boolean {
    return (
        Number.isFinite(c.strike) &&
        c.strike > 0 &&
        Number.isFinite(c.expiryTimestampMs) &&
        (c.type === 'call' || c.type === 'put') &&
        Number.isFinite(c.openInterest) &&
        c.openInterest >= 0 &&
        Number.isFinite(c.ivDecimal) &&
        c.ivDecimal > 0 &&
        Number.isFinite(c.tte) &&
        c.tte >= 0 &&
        Number.isFinite(c.forwardPrice) &&
        c.forwardPrice > 0
    );
}

/**
 * Matches options-lab.ts / wall-history.ts Black-76 dollar GEX convention:
 *   gamma * openInterest * forwardPrice * spot * 0.01
 * with sign +1 for GROSS or (+1 call / -1 put) for ASSUMED_NET.
 */
function scoreContractGex(
    spot: number,
    forwardPrice: number,
    strike: number,
    tte: number,
    ivDecimal: number,
    openInterest: number,
    type: OptionType,
    signMode: GexSignMode,
): number {
    if (
        !Number.isFinite(spot) ||
        spot <= 0 ||
        !Number.isFinite(forwardPrice) ||
        forwardPrice <= 0 ||
        !Number.isFinite(strike) ||
        strike <= 0 ||
        !Number.isFinite(tte) ||
        tte <= 0 ||
        !Number.isFinite(ivDecimal) ||
        ivDecimal <= 0 ||
        !Number.isFinite(openInterest) ||
        openInterest <= 0
    ) {
        return 0;
    }
    const sign = signMode === 'GROSS' ? 1 : type === 'call' ? 1 : -1;
    const gamma = calculateBlack76Greeks(forwardPrice, strike, tte, ivDecimal, 0, type).gamma;
    return sign * gamma * openInterest * forwardPrice * spot * 0.01;
}

function resolveOiAgeHours(frame: GexAttributionFrame): number | null {
    if (typeof frame.oiAgeHours === 'number' && Number.isFinite(frame.oiAgeHours)) {
        return frame.oiAgeHours;
    }
    if (
        typeof frame.oiObservedAtMs === 'number' &&
        Number.isFinite(frame.oiObservedAtMs) &&
        Number.isFinite(frame.asOfMs)
    ) {
        return (frame.asOfMs - frame.oiObservedAtMs) / MS_PER_HOUR;
    }
    return null;
}

function filterContracts(
    contracts: readonly GexAttributionContract[],
    sideFilter: OptionType | 'ALL',
    strikeFilter: number | null,
): readonly GexAttributionContract[] {
    return contracts.filter((c) => {
        if (sideFilter !== 'ALL' && c.type !== sideFilter) return false;
        if (strikeFilter !== null && c.strike !== strikeFilter) return false;
        return true;
    });
}

/**
 * Attributes the change in Black-76 GEX between two snapshots using pure
 * frozen-input single-factor counterfactuals relative to prevFrame, plus an
 * isolated interaction term from sequential stepping and an exact algebraic
 * residual so that sum(components) === totalDelta within floating-point precision.
 *
 * Clearly separates:
 * - mechanicalRepricing = spot + iv + timeDecay + interaction
 * - observedOiChange = oi (subject to venue public OI reporting lag, e.g. Deribit 8h)
 */
export function attributeGexChange(
    prevFrame: GexAttributionFrame,
    nextFrame: GexAttributionFrame,
    options?: GexAttributionOptions,
): GexAttributionResult {
    const sideFilter: OptionType | 'ALL' = options?.sideFilter ?? 'ALL';
    const signMode: GexSignMode = options?.signMode ?? 'ASSUMED_NET';
    const strikeFilter: number | null =
        typeof options?.strikeFilter === 'number' && Number.isFinite(options.strikeFilter)
            ? options.strikeFilter
            : null;
    const delayedOiThresholdHours =
        typeof options?.delayedOiThresholdHours === 'number' &&
        Number.isFinite(options.delayedOiThresholdHours) &&
        options.delayedOiThresholdHours >= 0
            ? options.delayedOiThresholdHours
            : DEFAULT_DELAYED_OI_THRESHOLD_HOURS;

    const prevOiAgeHours = resolveOiAgeHours(prevFrame);
    const nextOiAgeHours = resolveOiAgeHours(nextFrame);
    const delayedOiWarning =
        (prevOiAgeHours !== null && prevOiAgeHours >= delayedOiThresholdHours) ||
        (nextOiAgeHours !== null && nextOiAgeHours >= delayedOiThresholdHours);

    const reasons: GexUnidentifiableReason[] = [];
    if (
        !Number.isFinite(prevFrame.spot) ||
        prevFrame.spot <= 0 ||
        !Number.isFinite(nextFrame.spot) ||
        nextFrame.spot <= 0
    ) {
        reasons.push('INVALID_SPOT');
    }
    if (
        !Number.isFinite(prevFrame.asOfMs) ||
        !Number.isFinite(nextFrame.asOfMs) ||
        prevFrame.asOfMs >= nextFrame.asOfMs
    ) {
        reasons.push('INVALID_TIME_ORDER');
    }
    if (prevFrame.expiryScope !== nextFrame.expiryScope) {
        reasons.push('EXPIRY_SCOPE_MISMATCH');
    }
    if (!Array.isArray(prevFrame.contracts) || !Array.isArray(nextFrame.contracts)) {
        reasons.push('MISSING_CONTRACTS');
    }

    const prevContracts = Array.isArray(prevFrame.contracts)
        ? filterContracts(prevFrame.contracts, sideFilter, strikeFilter)
        : [];
    const nextContracts = Array.isArray(nextFrame.contracts)
        ? filterContracts(nextFrame.contracts, sideFilter, strikeFilter)
        : [];

    if (
        prevContracts.some((c) => !isContractStructurallyValid(c)) ||
        nextContracts.some((c) => !isContractStructurallyValid(c))
    ) {
        reasons.push('INVALID_CONTRACT_DATA');
    }

    const prevMap = new Map<string, GexAttributionContract>();
    for (const c of prevContracts) {
        prevMap.set(contractKey(c), c);
    }
    const nextMap = new Map<string, GexAttributionContract>();
    for (const c of nextContracts) {
        nextMap.set(contractKey(c), c);
    }

    const canScaleSpot =
        Number.isFinite(prevFrame.spot) &&
        prevFrame.spot > 0 &&
        Number.isFinite(nextFrame.spot) &&
        nextFrame.spot > 0;
    const spotRatio = canScaleSpot ? nextFrame.spot / prevFrame.spot : 1;

    let prevTotal = 0;
    let nextTotal = 0;
    let spot = 0;
    let iv = 0;
    let timeDecay = 0;
    let oi = 0;
    let expiringContracts = 0;
    let expirySelection = 0;
    let interaction = 0;
    let basisResidual = 0;

    let matchedContractCount = 0;
    let expiredContractCount = 0;
    let selectionDeltaContractCount = 0;

    const allKeys = new Set<string>([...prevMap.keys(), ...nextMap.keys()]);

    for (const key of allKeys) {
        const prevC = prevMap.get(key);
        const nextC = nextMap.get(key);

        const g0 = prevC
            ? scoreContractGex(
                  prevFrame.spot,
                  prevC.forwardPrice,
                  prevC.strike,
                  prevC.tte,
                  prevC.ivDecimal,
                  prevC.openInterest,
                  prevC.type,
                  signMode,
              )
            : 0;
        const g1 = nextC
            ? scoreContractGex(
                  nextFrame.spot,
                  nextC.forwardPrice,
                  nextC.strike,
                  nextC.tte,
                  nextC.ivDecimal,
                  nextC.openInterest,
                  nextC.type,
                  signMode,
              )
            : 0;

        prevTotal += g0;
        nextTotal += g1;

        if (prevC && !nextC) {
            if (prevC.expiryTimestampMs <= nextFrame.asOfMs) {
                expiringContracts += -g0;
                expiredContractCount += 1;
            } else {
                expirySelection += -g0;
                selectionDeltaContractCount += 1;
            }
            continue;
        }

        if (!prevC && nextC) {
            expirySelection += g1;
            selectionDeltaContractCount += 1;
            continue;
        }

        if (prevC && nextC) {
            matchedContractCount += 1;

            if (!canScaleSpot) {
                basisResidual += g1 - g0;
                continue;
            }

            const scaledForward = prevC.forwardPrice * spotRatio;

            // Pure frozen-input single-factor counterfactuals relative to prevFrame
            const dSpot =
                scoreContractGex(
                    nextFrame.spot,
                    scaledForward,
                    prevC.strike,
                    prevC.tte,
                    prevC.ivDecimal,
                    prevC.openInterest,
                    prevC.type,
                    signMode,
                ) - g0;

            const dIv =
                scoreContractGex(
                    prevFrame.spot,
                    prevC.forwardPrice,
                    prevC.strike,
                    prevC.tte,
                    nextC.ivDecimal,
                    prevC.openInterest,
                    prevC.type,
                    signMode,
                ) - g0;

            const dTime =
                scoreContractGex(
                    prevFrame.spot,
                    prevC.forwardPrice,
                    prevC.strike,
                    nextC.tte,
                    prevC.ivDecimal,
                    prevC.openInterest,
                    prevC.type,
                    signMode,
                ) - g0;

            const dOi =
                scoreContractGex(
                    prevFrame.spot,
                    prevC.forwardPrice,
                    prevC.strike,
                    prevC.tte,
                    prevC.ivDecimal,
                    nextC.openInterest,
                    prevC.type,
                    signMode,
                ) - g0;

            // Sequential step with proportional forward scaling isolates cross-terms
            const s4 = scoreContractGex(
                nextFrame.spot,
                scaledForward,
                prevC.strike,
                nextC.tte,
                nextC.ivDecimal,
                nextC.openInterest,
                prevC.type,
                signMode,
            );

            const seqDelta = s4 - g0;
            const singleSum = dSpot + dIv + dTime + dOi;

            spot += dSpot;
            iv += dIv;
            timeDecay += dTime;
            oi += dOi;
            interaction += seqDelta - singleSum;
            // Captures pure futures-basis drift (nextC.forwardPrice vs prevC.forwardPrice * spotRatio)
            basisResidual += g1 - s4;
        }
    }

    const totalDelta = nextTotal - prevTotal;
    const preResidualSum =
        spot + iv + timeDecay + oi + expiringContracts + expirySelection + interaction;
    const residual = totalDelta - preResidualSum;
    const reconciliationSum = preResidualSum + residual;
    const reconciliationError = Math.abs(reconciliationSum - totalDelta);

    const mechanicalRepricing = spot + iv + timeDecay + interaction;
    const observedOiChange = oi;

    return {
        prevTotal,
        nextTotal,
        totalDelta,
        components: {
            spot,
            iv,
            timeDecay,
            oi,
            expiringContracts,
            expirySelection,
            interaction,
            residual,
        },
        mechanicalRepricing,
        observedOiChange,
        reconciliationSum,
        reconciliationError,
        reconciled: reconciliationError <= 1e-6,
        delayedOiWarning,
        delayedOiThresholdHours,
        prevOiAgeHours,
        nextOiAgeHours,
        unidentifiable: reasons.length > 0,
        unidentifiableReasons: reasons,
        signMode,
        signModeStatus: signMode === 'GROSS' ? 'GROSS_UNSIGNED' : 'ASSUMED_DEALER_SIGN',
        sideFilter,
        strikeFilter,
        matchedContractCount,
        expiredContractCount,
        selectionDeltaContractCount,
        basisResidual,
        methodologyNote:
            signMode === 'ASSUMED_NET'
                ? 'Black-76 gamma * OI * F * S * 0.01 with assumed dealer sign (call +1 / put -1); mechanical repricing separated from observed OI change.'
                : 'Black-76 gamma * OI * F * S * 0.01 unsigned (gross); mechanical repricing separated from observed OI change.',
    };
}
