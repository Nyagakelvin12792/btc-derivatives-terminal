/**
 * Deterministic JEV Strategy State Machine & Plain-Language Explanation Engine
 *
 * Implements tasks F.07 and F.08 as pure, deterministic, strictly causal,
 * Web-Worker-safe TypeScript (zero DOM / React / window / Node dependencies).
 *
 * Core invariants:
 * - Valid forward progression is strictly causal:
 *   MONITORING -> APPROACHING -> WATCHING -> DEVELOPING -> CONFIRMED_REACTION
 *   -> AWAITING_RETEST -> ENTRY_CANDIDATE
 * - Non-backdating: transitionedAtMs is strictly nowMs on state change, and
 *   preserved from prevState otherwise. Clock regressions fail closed to NO_TRADE
 *   without overwriting transitionedAtMs with an earlier timestamp.
 * - Zone freeze: frozenZoneLow / frozenZoneHigh (and invalidation bounds) are
 *   captured on first contact (WATCHING / DEVELOPING) and remain immutable for
 *   the lifetime of that active visit.
 * - Fail-closed confirmation gating: CONFIRMED_REACTION, AWAITING_RETEST, and
 *   ENTRY_CANDIDATE are always suppressed whenever requiredFeedsHealthy === false
 *   (or missingFeeds is non-empty), returning NO_TRADE with explicit missing feeds.
 * - Zero invented probabilities: probabilitiesHidden is always literal true and
 *   probabilities is always literal null.
 */

export type JevStrategyState =
    | 'MONITORING'
    | 'APPROACHING'
    | 'WATCHING'
    | 'DEVELOPING'
    | 'CONFIRMED_REACTION'
    | 'AWAITING_RETEST'
    | 'ENTRY_CANDIDATE'
    | 'INVALIDATED'
    | 'EXPIRED'
    | 'NO_TRADE';

export type JevBias = 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'UNAVAILABLE';

export type JevOutcomeCategory =
    | 'REVERSAL'
    | 'BREAKOUT'
    | 'CONSOLIDATION'
    | 'INSUFFICIENT_EVIDENCE';

export interface JevTimeframeContext {
    /** Higher-timeframe (e.g., 1D) directional structure label. */
    dailyStructure?: string;
    /** Intermediate-timeframe (e.g., 4H) momentum/structure label. */
    h4Context?: string;
    /** Hourly (1H) confluence or zone structure label. */
    h1Context?: string;
    /** 15m execution structure label (e.g., low sweep and reclaim). */
    m15Context?: string;
    /** 5m order-flow/divergence label. */
    m5Context?: string;
    /** 1m microstructure label. */
    m1Context?: string;
}

export interface JevOptionsContextInput {
    gammaRegime?: string;
    strikeSummary?: string;
    shareSummary?: string;
    competitionScore?: number | null;
    oiTrend?: string;
    skewTrend?: string;
    ivVsRv?: string;
    notes?: readonly string[];
}

export interface JevExecutionEvidenceInput {
    sellingPressure?: string;
    buyingPressure?: string;
    priceImpact?: string;
    replenishment?: string;
    netDrift?: string;
    cvdDivergence?: string;
    tdiDivergence?: string;
    sweepAndReclaim?: boolean;
    notes?: readonly string[];
}

export interface JevStrategyConfig {
    /** Max elapsed ms in WATCHING / DEVELOPING before expiring to EXPIRED. */
    levelTimeoutMs: number;
    /** Max elapsed ms in CONFIRMED_REACTION / AWAITING_RETEST before expiring to EXPIRED. */
    retestTimeoutMs: number;
    /** Max elapsed ms in ENTRY_CANDIDATE before expiring to EXPIRED. */
    entryCandidateTimeoutMs: number;
    /** Distance from zone boundary treated as approaching when isApproaching is omitted. */
    approachDistance: number;
    /** Default buffer outside frozen zone when explicit invalidation bounds are omitted. */
    invalidationBuffer: number;
    /** When true (default), advance at most one causal step per evaluation call. */
    strictProgression: boolean;
}

export interface JevStrategyInput {
    /** Current reference / spot price. */
    price: number;
    /** Current zone lower bound (will be frozen upon first contact). */
    zoneLow: number;
    /** Current zone upper bound (will be frozen upon first contact). */
    zoneHigh: number;
    /** Optional identifier for the zone being watched. */
    zoneId?: string | null;
    /** Optional plain-language zone label (e.g., "1H VAL + P2 confluence zone"). */
    zoneLabel?: string;
    /** Optional list of confluence components defining the zone. */
    zoneComponents?: readonly string[];
    /** Optional explicit invalidation price below the zone for bullish/support watches. */
    invalidationBelow?: number | null;
    /** Optional explicit invalidation price above the zone for bearish/resistance watches. */
    invalidationAbove?: number | null;
    /** Required feed health flag. False suppresses all confirmation states -> NO_TRADE. */
    requiredFeedsHealthy: boolean;
    /** Explicit list of missing or stale required feeds. */
    missingFeeds?: readonly string[];
    /** Optional higher-timeframe directional bias. */
    directionalBias?: JevBias;
    /** Optional local/intraday reaction bias. */
    localBias?: JevBias;
    /** Optional plain-language regime summary. */
    regime?: string;
    /** Optional plain-language reaction summary. */
    reaction?: string;
    /** Optional explicit outcome category override (ignored on fail-closed NO_TRADE). */
    outcomeCategory?: JevOutcomeCategory;
    /** Explicit signal overrides for causal step evaluation. */
    isApproaching?: boolean;
    inZone?: boolean;
    developing?: boolean;
    confirmedReaction?: boolean;
    awaitingRetest?: boolean;
    entryCandidateReady?: boolean;
    /** Acceptance signals beyond the frozen zone boundary (wick/sweep alone must NOT set these). */
    acceptedBelowFrozenZone?: boolean;
    acceptedAboveFrozenZone?: boolean;
    acceptanceBeyondZone?: boolean;
    /** Optional accepted close / value price checked against frozen invalidation boundaries. */
    acceptedPrice?: number | null;
    /** Fail-closed flags for ambiguous or insufficient evidence. */
    insufficientEvidence?: boolean;
    unresolvableConflict?: boolean;
    /** Explicit reset request to return from terminal INVALIDATED / EXPIRED to MONITORING. */
    resetVisit?: boolean;
    /** Structured context used by explainJevDecision. */
    timeframes?: JevTimeframeContext;
    optionsContext?: JevOptionsContextInput;
    executionEvidence?: JevExecutionEvidenceInput;
    supportingEvidence?: readonly string[];
    opposingEvidence?: readonly string[];
    missingConfirmations?: readonly string[];
}

export interface JevStrategySnapshot {
    state: JevStrategyState;
    /** Previous state before this evaluation (null on initial creation). */
    previousState: JevStrategyState | null;
    /** Strictly non-backdated timestamp of the most recent state transition. */
    transitionedAtMs: number;
    /** Timestamp of the last evaluation that did not regress the clock. */
    lastEvaluatedAtMs: number;
    /** Timestamp when the current active level visit began (null outside visits). */
    visitStartedAtMs: number | null;
    /** Frozen zone id captured on first contact (immutable while active). */
    frozenZoneId: string | null;
    /** Frozen zone label captured on first contact (immutable while active). */
    frozenZoneLabel: string | null;
    /** Frozen zone lower bound captured on first contact (immutable while active). */
    frozenZoneLow: number | null;
    /** Frozen zone upper bound captured on first contact (immutable while active). */
    frozenZoneHigh: number | null;
    /** Frozen invalidation lower bound (immutable while active). */
    frozenInvalidationBelow: number | null;
    /** Frozen invalidation upper bound (immutable while active). */
    frozenInvalidationAbove: number | null;
    /** Timestamp when the active zone was frozen. */
    frozenAtMs: number | null;
    /** Explicit missing or stale feeds causing NO_TRADE suppression. */
    missingFeeds: string[];
    /** Plain-language transition or suppression reason. */
    reason: string;
    /** True if the previous confirmation/candidate state was suppressed by feed failure. */
    confirmationSuppressed: boolean;
}

export interface JevStrategyExplanation {
    state: JevStrategyState;
    regime: string;
    location: string;
    directionalBias: JevBias;
    localBias: JevBias;
    reaction: string;
    outcomeCategory: JevOutcomeCategory;
    countertrend: boolean;
    supportingEvidence: string[];
    opposingEvidence: string[];
    missingConfirmations: string[];
    nextCondition: string;
    invalidationCondition: string;
    summary: string;
    probabilitiesHidden: true;
    probabilities: null;
    uncertaintyNotice: string;
}

export const JEV_STRATEGY_PROGRESSION: readonly JevStrategyState[] = [
    'MONITORING',
    'APPROACHING',
    'WATCHING',
    'DEVELOPING',
    'CONFIRMED_REACTION',
    'AWAITING_RETEST',
    'ENTRY_CANDIDATE',
];

export const DEFAULT_JEV_STRATEGY_CONFIG: JevStrategyConfig = {
    levelTimeoutMs: 60 * 60 * 1000,
    retestTimeoutMs: 45 * 60 * 1000,
    entryCandidateTimeoutMs: 15 * 60 * 1000,
    approachDistance: 500,
    invalidationBuffer: 0,
    strictProgression: true,
};

export const JEV_UNCERTAINTY_NOTICE =
    'Probabilities and confidence percentages are intentionally hidden because JEV states represent observational rule checks, not calibrated outcome forecasts.';

const ACTIVE_VISIT_STATES: ReadonlySet<JevStrategyState> = new Set([
    'WATCHING',
    'DEVELOPING',
    'CONFIRMED_REACTION',
    'AWAITING_RETEST',
    'ENTRY_CANDIDATE',
]);

const CONFIRMATION_STATES: ReadonlySet<JevStrategyState> = new Set([
    'CONFIRMED_REACTION',
    'AWAITING_RETEST',
    'ENTRY_CANDIDATE',
]);

export function isJevConfirmationState(state: JevStrategyState): boolean {
    return CONFIRMATION_STATES.has(state);
}

export function createInitialJevStrategyState(nowMs: number): JevStrategySnapshot {
    const safeNow = Number.isFinite(nowMs) ? nowMs : 0;
    return {
        state: 'MONITORING',
        previousState: null,
        transitionedAtMs: safeNow,
        lastEvaluatedAtMs: safeNow,
        visitStartedAtMs: null,
        frozenZoneId: null,
        frozenZoneLabel: null,
        frozenZoneLow: null,
        frozenZoneHigh: null,
        frozenInvalidationBelow: null,
        frozenInvalidationAbove: null,
        frozenAtMs: null,
        missingFeeds: [],
        reason: 'Monitoring market structure and key confluence zones.',
        confirmationSuppressed: false,
    };
}

function mergeConfig(config?: Partial<JevStrategyConfig>): JevStrategyConfig {
    if (!config) return DEFAULT_JEV_STRATEGY_CONFIG;
    return {
        levelTimeoutMs:
            typeof config.levelTimeoutMs === 'number' && Number.isFinite(config.levelTimeoutMs) && config.levelTimeoutMs >= 0
                ? config.levelTimeoutMs
                : DEFAULT_JEV_STRATEGY_CONFIG.levelTimeoutMs,
        retestTimeoutMs:
            typeof config.retestTimeoutMs === 'number' && Number.isFinite(config.retestTimeoutMs) && config.retestTimeoutMs >= 0
                ? config.retestTimeoutMs
                : DEFAULT_JEV_STRATEGY_CONFIG.retestTimeoutMs,
        entryCandidateTimeoutMs:
            typeof config.entryCandidateTimeoutMs === 'number' &&
            Number.isFinite(config.entryCandidateTimeoutMs) &&
            config.entryCandidateTimeoutMs >= 0
                ? config.entryCandidateTimeoutMs
                : DEFAULT_JEV_STRATEGY_CONFIG.entryCandidateTimeoutMs,
        approachDistance:
            typeof config.approachDistance === 'number' && Number.isFinite(config.approachDistance) && config.approachDistance >= 0
                ? config.approachDistance
                : DEFAULT_JEV_STRATEGY_CONFIG.approachDistance,
        invalidationBuffer:
            typeof config.invalidationBuffer === 'number' && Number.isFinite(config.invalidationBuffer) && config.invalidationBuffer >= 0
                ? config.invalidationBuffer
                : DEFAULT_JEV_STRATEGY_CONFIG.invalidationBuffer,
        strictProgression:
            typeof config.strictProgression === 'boolean'
                ? config.strictProgression
                : DEFAULT_JEV_STRATEGY_CONFIG.strictProgression,
    };
}

function formatUsd(price: number): string {
    if (!Number.isFinite(price)) return 'N/A';
    const abs = Math.abs(price);
    const isWhole = Math.abs(abs - Math.round(abs)) < 1e-6;
    const fixed = isWhole ? Math.round(abs).toString() : abs.toFixed(2);
    const parts = fixed.split('.');
    const grouped = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const sign = price < 0 ? '-' : '';
    return parts.length > 1 ? `${sign}$${grouped}.${parts[1]}` : `${sign}$${grouped}`;
}

function uniqueStrings(items: readonly string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of items) {
        const trimmed = raw.trim();
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        out.push(trimmed);
    }
    return out;
}

function distanceToZone(price: number, low: number, high: number): number {
    if (price < low) return low - price;
    if (price > high) return price - high;
    return 0;
}

function hasValidZoneBounds(input: JevStrategyInput): boolean {
    return (
        Number.isFinite(input.zoneLow) &&
        Number.isFinite(input.zoneHigh) &&
        input.zoneLow > 0 &&
        input.zoneHigh > 0 &&
        input.zoneLow <= input.zoneHigh
    );
}

function hasDevelopingEvidence(input: JevStrategyInput): boolean {
    if (typeof input.developing === 'boolean') return input.developing;
    const exec = input.executionEvidence;
    if (!exec) return false;
    return Boolean(
        exec.sweepAndReclaim ||
            exec.cvdDivergence ||
            exec.tdiDivergence ||
            exec.replenishment ||
            exec.priceImpact ||
            exec.netDrift,
    );
}

function checkInvalidation(
    snapshot: JevStrategySnapshot,
    input: JevStrategyInput,
): { invalidated: boolean; reason: string } {
    const invBelow = snapshot.frozenInvalidationBelow;
    const invAbove = snapshot.frozenInvalidationAbove;
    const localBias = input.localBias ?? 'UNAVAILABLE';

    if (input.acceptanceBeyondZone === true) {
        if (localBias === 'BULLISH' && invBelow !== null) {
            return {
                invalidated: true,
                reason: `Acceptance beyond frozen zone invalidation boundary below ${formatUsd(invBelow)}.`,
            };
        }
        if (localBias === 'BEARISH' && invAbove !== null) {
            return {
                invalidated: true,
                reason: `Acceptance beyond frozen zone invalidation boundary above ${formatUsd(invAbove)}.`,
            };
        }
        return {
            invalidated: true,
            reason: 'Acceptance beyond the frozen zone invalidation boundary.',
        };
    }

    if (input.acceptedBelowFrozenZone === true) {
        if (localBias !== 'BEARISH') {
            return {
                invalidated: true,
                reason:
                    invBelow !== null
                        ? `Acceptance below frozen zone boundary ${formatUsd(invBelow)} invalidated the active visit.`
                        : 'Acceptance below frozen zone boundary invalidated the active visit.',
            };
        }
    }

    if (input.acceptedAboveFrozenZone === true) {
        if (localBias !== 'BULLISH') {
            return {
                invalidated: true,
                reason:
                    invAbove !== null
                        ? `Acceptance above frozen zone boundary ${formatUsd(invAbove)} invalidated the active visit.`
                        : 'Acceptance above frozen zone boundary invalidated the active visit.',
            };
        }
    }

    if (typeof input.acceptedPrice === 'number' && Number.isFinite(input.acceptedPrice)) {
        if (localBias === 'BULLISH' && invBelow !== null && input.acceptedPrice < invBelow) {
            return {
                invalidated: true,
                reason: `Accepted price ${formatUsd(input.acceptedPrice)} is below frozen invalidation boundary ${formatUsd(invBelow)}.`,
            };
        }
        if (localBias === 'BEARISH' && invAbove !== null && input.acceptedPrice > invAbove) {
            return {
                invalidated: true,
                reason: `Accepted price ${formatUsd(input.acceptedPrice)} is above frozen invalidation boundary ${formatUsd(invAbove)}.`,
            };
        }
        if (localBias !== 'BULLISH' && localBias !== 'BEARISH') {
            if (invBelow !== null && input.acceptedPrice < invBelow) {
                return {
                    invalidated: true,
                    reason: `Accepted price ${formatUsd(input.acceptedPrice)} is below frozen invalidation boundary ${formatUsd(invBelow)}.`,
                };
            }
            if (invAbove !== null && input.acceptedPrice > invAbove) {
                return {
                    invalidated: true,
                    reason: `Accepted price ${formatUsd(input.acceptedPrice)} is above frozen invalidation boundary ${formatUsd(invAbove)}.`,
                };
            }
        }
    }

    return { invalidated: false, reason: '' };
}

function freezeZone(
    input: JevStrategyInput,
    nowMs: number,
    cfg: JevStrategyConfig,
): Pick<
    JevStrategySnapshot,
    | 'visitStartedAtMs'
    | 'frozenZoneId'
    | 'frozenZoneLabel'
    | 'frozenZoneLow'
    | 'frozenZoneHigh'
    | 'frozenInvalidationBelow'
    | 'frozenInvalidationAbove'
    | 'frozenAtMs'
> {
    const low = input.zoneLow;
    const high = input.zoneHigh;
    const invBelow =
        typeof input.invalidationBelow === 'number' && Number.isFinite(input.invalidationBelow)
            ? input.invalidationBelow
            : low - cfg.invalidationBuffer;
    const invAbove =
        typeof input.invalidationAbove === 'number' && Number.isFinite(input.invalidationAbove)
            ? input.invalidationAbove
            : high + cfg.invalidationBuffer;

    return {
        visitStartedAtMs: nowMs,
        frozenZoneId: input.zoneId ?? null,
        frozenZoneLabel: input.zoneLabel ?? null,
        frozenZoneLow: low,
        frozenZoneHigh: high,
        frozenInvalidationBelow: invBelow,
        frozenInvalidationAbove: invAbove,
        frozenAtMs: nowMs,
    };
}

function clearFrozenZone(): Pick<
    JevStrategySnapshot,
    | 'visitStartedAtMs'
    | 'frozenZoneId'
    | 'frozenZoneLabel'
    | 'frozenZoneLow'
    | 'frozenZoneHigh'
    | 'frozenInvalidationBelow'
    | 'frozenInvalidationAbove'
    | 'frozenAtMs'
> {
    return {
        visitStartedAtMs: null,
        frozenZoneId: null,
        frozenZoneLabel: null,
        frozenZoneLow: null,
        frozenZoneHigh: null,
        frozenInvalidationBelow: null,
        frozenInvalidationAbove: null,
        frozenAtMs: null,
    };
}

function transitionTo(
    prev: JevStrategySnapshot,
    nextState: JevStrategyState,
    nowMs: number,
    reason: string,
    overrides?: Partial<JevStrategySnapshot>,
): JevStrategySnapshot {
    const changed = nextState !== prev.state;
    const safeTransitionedAtMs = changed ? nowMs : prev.transitionedAtMs;
    return {
        ...prev,
        ...overrides,
        state: nextState,
        previousState: changed ? prev.state : prev.previousState,
        transitionedAtMs: safeTransitionedAtMs,
        lastEvaluatedAtMs: nowMs,
        reason,
    };
}

/**
 * Deterministic, strictly causal JEV Strategy State Machine (F.07).
 */
export function evaluateJevStrategyState(
    prevState: JevStrategySnapshot | null,
    input: JevStrategyInput,
    nowMs: number,
    config?: Partial<JevStrategyConfig>,
): JevStrategySnapshot {
    const cfg = mergeConfig(config);
    const hasPrev = prevState !== null;
    const base: JevStrategySnapshot = prevState ?? createInitialJevStrategyState(nowMs);

    // 1. Validate clock finiteness (fail closed without inventing timestamps).
    if (!Number.isFinite(nowMs)) {
        return {
            ...base,
            state: 'NO_TRADE',
            previousState: base.state !== 'NO_TRADE' ? base.state : base.previousState,
            transitionedAtMs: base.transitionedAtMs,
            lastEvaluatedAtMs: base.lastEvaluatedAtMs,
            missingFeeds: uniqueStrings([...(input.missingFeeds ?? []), 'system-clock']),
            reason: 'Invalid evaluation timestamp; failing closed to NO_TRADE.',
            confirmationSuppressed: isJevConfirmationState(base.state) || Boolean(input.confirmedReaction || input.awaitingRetest || input.entryCandidateReady),
        };
    }

    // 2. Refuse clock regression (strict non-backdating invariant).
    if (hasPrev && (nowMs < base.transitionedAtMs || nowMs < base.lastEvaluatedAtMs)) {
        return {
            ...base,
            state: 'NO_TRADE',
            previousState: base.state !== 'NO_TRADE' ? base.state : base.previousState,
            transitionedAtMs: base.transitionedAtMs,
            lastEvaluatedAtMs: base.lastEvaluatedAtMs,
            missingFeeds: uniqueStrings([...(input.missingFeeds ?? []), 'monotonic-clock']),
            reason: 'Clock regression detected; evaluation refused to backdate state.',
            confirmationSuppressed: isJevConfirmationState(base.state) || Boolean(input.confirmedReaction || input.awaitingRetest || input.entryCandidateReady),
        };
    }

    // 3. Required feed health gate (always suppresses confirmation states).
    const explicitMissingFeeds = uniqueStrings(input.missingFeeds ?? []);
    if (!input.requiredFeedsHealthy || explicitMissingFeeds.length > 0) {
        const missingFeeds =
            explicitMissingFeeds.length > 0 ? explicitMissingFeeds : ['required-feed-health'];
        const wouldConfirm =
            isJevConfirmationState(base.state) ||
            Boolean(input.confirmedReaction || input.awaitingRetest || input.entryCandidateReady);
        return transitionTo(
            base,
            'NO_TRADE',
            nowMs,
            `Required feed(s) missing or stale (${missingFeeds.join(', ')}); confirmation suppressed.`,
            {
                missingFeeds,
                confirmationSuppressed: wouldConfirm,
            },
        );
    }

    // 4. Validate required price and zone bounds.
    const invalidInputs: string[] = [];
    if (!Number.isFinite(input.price) || input.price <= 0) {
        invalidInputs.push('spot-price');
    }
    if (!hasValidZoneBounds(input)) {
        invalidInputs.push('zone-bounds');
    }
    if (invalidInputs.length > 0) {
        return transitionTo(
            base,
            'NO_TRADE',
            nowMs,
            `Required market input(s) unavailable (${invalidInputs.join(', ')}); failing closed to NO_TRADE.`,
            {
                missingFeeds: invalidInputs,
                confirmationSuppressed:
                    isJevConfirmationState(base.state) ||
                    Boolean(input.confirmedReaction || input.awaitingRetest || input.entryCandidateReady),
            },
        );
    }

    // 5. Explicit fail-closed evidence gates.
    if (input.unresolvableConflict === true) {
        return transitionTo(
            base,
            'NO_TRADE',
            nowMs,
            'Unresolvable signal conflict detected; standing aside in NO_TRADE.',
            {
                missingFeeds: [],
                confirmationSuppressed: isJevConfirmationState(base.state),
            },
        );
    }
    if (input.insufficientEvidence === true) {
        return transitionTo(
            base,
            'NO_TRADE',
            nowMs,
            'Insufficient evidence to support progression; standing aside in NO_TRADE.',
            {
                missingFeeds: [],
                confirmationSuppressed: isJevConfirmationState(base.state),
            },
        );
    }

    const inZone =
        typeof input.inZone === 'boolean'
            ? input.inZone
            : input.price >= input.zoneLow && input.price <= input.zoneHigh;
    const isApproaching =
        typeof input.isApproaching === 'boolean'
            ? input.isApproaching
            : inZone || distanceToZone(input.price, input.zoneLow, input.zoneHigh) <= cfg.approachDistance;

    // 6. Active visit invalidation and timeout checks (strictly using frozen zone bounds).
    if (ACTIVE_VISIT_STATES.has(base.state)) {
        const frozenSnapshot =
            base.frozenZoneLow !== null && base.frozenZoneHigh !== null
                ? base
                : { ...base, ...freezeZone(input, base.visitStartedAtMs ?? nowMs, cfg) };

        const invalidation = checkInvalidation(frozenSnapshot, input);
        if (invalidation.invalidated) {
            return transitionTo(frozenSnapshot, 'INVALIDATED', nowMs, invalidation.reason, {
                missingFeeds: [],
                confirmationSuppressed: false,
            });
        }

        if (base.state === 'WATCHING' || base.state === 'DEVELOPING') {
            const visitStart = frozenSnapshot.visitStartedAtMs ?? frozenSnapshot.transitionedAtMs;
            if (nowMs - visitStart > cfg.levelTimeoutMs) {
                return transitionTo(
                    frozenSnapshot,
                    'EXPIRED',
                    nowMs,
                    `Level visit expired after exceeding ${cfg.levelTimeoutMs} ms timeout window.`,
                    { missingFeeds: [], confirmationSuppressed: false },
                );
            }
        } else if (base.state === 'CONFIRMED_REACTION' || base.state === 'AWAITING_RETEST') {
            if (nowMs - frozenSnapshot.transitionedAtMs > cfg.retestTimeoutMs) {
                return transitionTo(
                    frozenSnapshot,
                    'EXPIRED',
                    nowMs,
                    `Reaction/retest window expired after exceeding ${cfg.retestTimeoutMs} ms timeout window.`,
                    { missingFeeds: [], confirmationSuppressed: false },
                );
            }
        } else if (base.state === 'ENTRY_CANDIDATE') {
            if (nowMs - frozenSnapshot.transitionedAtMs > cfg.entryCandidateTimeoutMs) {
                return transitionTo(
                    frozenSnapshot,
                    'EXPIRED',
                    nowMs,
                    `Entry candidate expired after exceeding ${cfg.entryCandidateTimeoutMs} ms timeout window.`,
                    { missingFeeds: [], confirmationSuppressed: false },
                );
            }
        }
    }

    // 7. Handle initial creation (when prevState === null).
    if (!hasPrev) {
        if (isApproaching) {
            return transitionTo(
                { ...base, state: 'MONITORING', previousState: null, transitionedAtMs: nowMs },
                'APPROACHING',
                nowMs,
                'Price is approaching the watched confluence zone.',
                { missingFeeds: [], confirmationSuppressed: false },
            );
        }
        return {
            ...base,
            state: 'MONITORING',
            previousState: null,
            transitionedAtMs: nowMs,
            lastEvaluatedAtMs: nowMs,
            missingFeeds: [],
            confirmationSuppressed: false,
            reason: 'Monitoring market structure and key confluence zones.',
        };
    }

    // 8. Causal state transitions (at most one step forward when strictProgression is true).
    const activeBase = base;
    switch (activeBase.state) {
        case 'NO_TRADE': {
            return transitionTo(
                activeBase,
                'MONITORING',
                nowMs,
                'Required feeds and inputs recovered; reset to MONITORING before any new confirmation.',
                {
                    ...clearFrozenZone(),
                    missingFeeds: [],
                    confirmationSuppressed: false,
                },
            );
        }

        case 'INVALIDATED':
        case 'EXPIRED': {
            if (input.resetVisit === true || (!inZone && !isApproaching)) {
                return transitionTo(
                    activeBase,
                    'MONITORING',
                    nowMs,
                    'Prior visit closed and cleared; returned to MONITORING.',
                    {
                        ...clearFrozenZone(),
                        missingFeeds: [],
                        confirmationSuppressed: false,
                    },
                );
            }
            return transitionTo(activeBase, activeBase.state, nowMs, activeBase.reason, {
                missingFeeds: [],
                confirmationSuppressed: false,
            });
        }

        case 'MONITORING': {
            if (isApproaching) {
                return transitionTo(
                    activeBase,
                    'APPROACHING',
                    nowMs,
                    'Price is approaching the watched confluence zone.',
                    { missingFeeds: [], confirmationSuppressed: false },
                );
            }
            return transitionTo(
                activeBase,
                'MONITORING',
                nowMs,
                'Price remains away from watched confluence zones.',
                { missingFeeds: [], confirmationSuppressed: false },
            );
        }

        case 'APPROACHING': {
            if (inZone) {
                const frozen = freezeZone(input, nowMs, cfg);
                return transitionTo(
                    activeBase,
                    'WATCHING',
                    nowMs,
                    `First contact inside zone ${formatUsd(frozen.frozenZoneLow!)}-${formatUsd(frozen.frozenZoneHigh!)}; boundaries frozen.`,
                    {
                        ...frozen,
                        missingFeeds: [],
                        confirmationSuppressed: false,
                    },
                );
            }
            if (!isApproaching) {
                return transitionTo(
                    activeBase,
                    'MONITORING',
                    nowMs,
                    'Price moved away before touching the zone; returned to MONITORING.',
                    {
                        ...clearFrozenZone(),
                        missingFeeds: [],
                        confirmationSuppressed: false,
                    },
                );
            }
            return transitionTo(
                activeBase,
                'APPROACHING',
                nowMs,
                'Price continues approaching the watched confluence zone.',
                { missingFeeds: [], confirmationSuppressed: false },
            );
        }

        case 'WATCHING': {
            if (hasDevelopingEvidence(input)) {
                return transitionTo(
                    activeBase,
                    'DEVELOPING',
                    nowMs,
                    'Developing reaction evidence observed inside the frozen zone.',
                    { missingFeeds: [], confirmationSuppressed: false },
                );
            }
            return transitionTo(
                activeBase,
                'WATCHING',
                nowMs,
                'Watching price and order-flow behavior inside the frozen zone.',
                { missingFeeds: [], confirmationSuppressed: false },
            );
        }

        case 'DEVELOPING': {
            if (input.confirmedReaction === true) {
                return transitionTo(
                    activeBase,
                    'CONFIRMED_REACTION',
                    nowMs,
                    'Reaction confirmed at the frozen zone; continuation still requires retest follow-through.',
                    { missingFeeds: [], confirmationSuppressed: false },
                );
            }
            return transitionTo(
                activeBase,
                'DEVELOPING',
                nowMs,
                'Reaction remains developing; awaiting confirmation evidence.',
                { missingFeeds: [], confirmationSuppressed: false },
            );
        }

        case 'CONFIRMED_REACTION': {
            if (input.awaitingRetest === true) {
                return transitionTo(
                    activeBase,
                    'AWAITING_RETEST',
                    nowMs,
                    'Reaction confirmed; awaiting retest validation before considering an entry candidate.',
                    { missingFeeds: [], confirmationSuppressed: false },
                );
            }
            return transitionTo(
                activeBase,
                'CONFIRMED_REACTION',
                nowMs,
                'Reaction confirmed; waiting for retest setup conditions.',
                { missingFeeds: [], confirmationSuppressed: false },
            );
        }

        case 'AWAITING_RETEST': {
            if (input.entryCandidateReady === true) {
                return transitionTo(
                    activeBase,
                    'ENTRY_CANDIDATE',
                    nowMs,
                    'Retest validated at the frozen zone; setup graduated to ENTRY_CANDIDATE for manual review.',
                    { missingFeeds: [], confirmationSuppressed: false },
                );
            }
            return transitionTo(
                activeBase,
                'AWAITING_RETEST',
                nowMs,
                'Awaiting retest hold to validate potential entry candidate.',
                { missingFeeds: [], confirmationSuppressed: false },
            );
        }

        case 'ENTRY_CANDIDATE': {
            return transitionTo(
                activeBase,
                'ENTRY_CANDIDATE',
                nowMs,
                'Entry candidate active for manual review until invalidated or expired.',
                { missingFeeds: [], confirmationSuppressed: false },
            );
        }
    }
}

function stripPercentSigns(text: string): string {
    return text.replace(/%/g, ' pct');
}

function deriveRegime(input: JevStrategyInput): string {
    if (input.regime && input.regime.trim()) return input.regime.trim();
    const parts: string[] = [];
    if (input.timeframes?.dailyStructure) parts.push(input.timeframes.dailyStructure.trim());
    if (input.timeframes?.h4Context) parts.push(input.timeframes.h4Context.trim());
    if (input.optionsContext?.gammaRegime) parts.push(input.optionsContext.gammaRegime.trim());
    if (parts.length > 0) return parts.join('; ');
    const bias = input.directionalBias ?? 'UNAVAILABLE';
    if (bias === 'BULLISH') return 'Higher-timeframe bullish structure';
    if (bias === 'BEARISH') return 'Higher-timeframe bearish structure';
    if (bias === 'NEUTRAL') return 'Balanced or range-bound regime';
    return 'Regime unavailable';
}

function deriveLocation(snapshot: JevStrategySnapshot, input: JevStrategyInput): string {
    const low = snapshot.frozenZoneLow ?? input.zoneLow;
    const high = snapshot.frozenZoneHigh ?? input.zoneHigh;
    const label = snapshot.frozenZoneLabel ?? input.zoneLabel;
    const range = Number.isFinite(low) && Number.isFinite(high) ? `${formatUsd(low)}-${formatUsd(high)}` : 'Zone unavailable';
    if (label && label.trim()) {
        return `${label.trim()} (${range})`;
    }
    if (input.zoneComponents && input.zoneComponents.length > 0) {
        return `${input.zoneComponents.join(', ')} (${range})`;
    }
    return range;
}

function deriveReaction(snapshot: JevStrategySnapshot, input: JevStrategyInput): string {
    if (snapshot.state === 'NO_TRADE') {
        return 'No actionable reaction read while fail-closed conditions remain active.';
    }
    if (snapshot.state === 'INVALIDATED') {
        return snapshot.reason;
    }
    if (snapshot.state === 'EXPIRED') {
        return 'Observation window expired without timely follow-through.';
    }
    if (input.reaction && input.reaction.trim()) return input.reaction.trim();
    const parts: string[] = [];
    if (input.executionEvidence?.sweepAndReclaim) parts.push('sweep and reclaim');
    if (input.executionEvidence?.sellingPressure) parts.push(input.executionEvidence.sellingPressure);
    if (input.executionEvidence?.priceImpact) parts.push(input.executionEvidence.priceImpact);
    if (input.executionEvidence?.replenishment) parts.push(input.executionEvidence.replenishment);
    if (input.executionEvidence?.cvdDivergence) parts.push(input.executionEvidence.cvdDivergence);
    if (input.executionEvidence?.tdiDivergence) parts.push(input.executionEvidence.tdiDivergence);
    if (parts.length > 0) return parts.join(', ');
    if (snapshot.state === 'MONITORING') return 'No active contact reaction yet.';
    if (snapshot.state === 'APPROACHING') return 'Approaching zone; awaiting initial contact.';
    return `State ${snapshot.state.toLowerCase().replace(/_/g, ' ')}`;
}

function deriveOutcomeCategory(
    snapshot: JevStrategySnapshot,
    directionalBias: JevBias,
    localBias: JevBias,
    countertrend: boolean,
    input: JevStrategyInput,
): JevOutcomeCategory {
    if (
        snapshot.state === 'NO_TRADE' ||
        !input.requiredFeedsHealthy ||
        (directionalBias === 'UNAVAILABLE' && localBias === 'UNAVAILABLE')
    ) {
        return 'INSUFFICIENT_EVIDENCE';
    }
    if (input.outcomeCategory) {
        return input.outcomeCategory;
    }
    if (
        input.acceptedBelowFrozenZone ||
        input.acceptedAboveFrozenZone ||
        input.acceptanceBeyondZone ||
        snapshot.state === 'INVALIDATED'
    ) {
        return 'BREAKOUT';
    }
    if (
        countertrend &&
        (input.executionEvidence?.sweepAndReclaim ||
            snapshot.state === 'DEVELOPING' ||
            snapshot.state === 'CONFIRMED_REACTION' ||
            snapshot.state === 'AWAITING_RETEST' ||
            snapshot.state === 'ENTRY_CANDIDATE')
    ) {
        return 'REVERSAL';
    }
    if (localBias === 'NEUTRAL' && (snapshot.state === 'MONITORING' || snapshot.state === 'WATCHING')) {
        return 'CONSOLIDATION';
    }
    if (snapshot.state === 'MONITORING' || snapshot.state === 'APPROACHING' || snapshot.state === 'EXPIRED') {
        return 'INSUFFICIENT_EVIDENCE';
    }
    return countertrend ? 'REVERSAL' : 'BREAKOUT';
}

function buildInvalidationCondition(
    snapshot: JevStrategySnapshot,
    localBias: JevBias,
    input: JevStrategyInput,
): string {
    const invBelow =
        snapshot.frozenInvalidationBelow ??
        (typeof input.invalidationBelow === 'number' && Number.isFinite(input.invalidationBelow)
            ? input.invalidationBelow
            : Number.isFinite(input.zoneLow)
              ? input.zoneLow
              : null);
    const invAbove =
        snapshot.frozenInvalidationAbove ??
        (typeof input.invalidationAbove === 'number' && Number.isFinite(input.invalidationAbove)
            ? input.invalidationAbove
            : Number.isFinite(input.zoneHigh)
              ? input.zoneHigh
              : null);

    if (snapshot.state === 'INVALIDATED') {
        return snapshot.reason;
    }
    if (localBias === 'BULLISH' && invBelow !== null) {
        return `Acceptance below ${formatUsd(invBelow)} invalidates the active reaction zone.`;
    }
    if (localBias === 'BEARISH' && invAbove !== null) {
        return `Acceptance above ${formatUsd(invAbove)} invalidates the active reaction zone.`;
    }
    if (invBelow !== null && invAbove !== null) {
        return `Acceptance below ${formatUsd(invBelow)} or above ${formatUsd(invAbove)} invalidates the active zone watch.`;
    }
    return 'Acceptance beyond the frozen zone boundary invalidates the active watch.';
}

/**
 * Plain-Language Decision Explanation (F.08).
 * Always hides probabilities (probabilitiesHidden: true, probabilities: null)
 * and keeps summary / nextCondition free of percentage probability claims.
 */
export function explainJevDecision(
    snapshot: JevStrategySnapshot,
    input: JevStrategyInput,
): JevStrategyExplanation {
    const directionalBias: JevBias = input.directionalBias ?? 'UNAVAILABLE';
    const localBias: JevBias = input.localBias ?? 'UNAVAILABLE';
    const countertrend =
        (directionalBias === 'BULLISH' && localBias === 'BEARISH') ||
        (directionalBias === 'BEARISH' && localBias === 'BULLISH');

    const regime = deriveRegime(input);
    const location = deriveLocation(snapshot, input);
    const reaction = deriveReaction(snapshot, input);
    const outcomeCategory = deriveOutcomeCategory(
        snapshot,
        directionalBias,
        localBias,
        countertrend,
        input,
    );
    const invalidationCondition = buildInvalidationCondition(snapshot, localBias, input);

    const supporting: string[] = [...(input.supportingEvidence ?? [])];
    const opposing: string[] = [...(input.opposingEvidence ?? [])];
    const missing: string[] = [...(input.missingConfirmations ?? [])];

    // Add timeframe evidence faithfully without inventing facts.
    const tf = input.timeframes;
    if (tf?.dailyStructure) {
        if (countertrend || (directionalBias === 'BEARISH' && localBias !== 'BEARISH') || (directionalBias === 'BULLISH' && localBias === 'BEARISH')) {
            opposing.push(`1D structure: ${tf.dailyStructure}`);
        } else {
            supporting.push(`1D structure: ${tf.dailyStructure}`);
        }
    } else if (countertrend) {
        opposing.push(`Higher-timeframe directional bias remains ${directionalBias.toLowerCase()}.`);
    }

    if (tf?.h4Context) supporting.push(`4H context: ${tf.h4Context}`);
    if (tf?.h1Context) supporting.push(`1H context: ${tf.h1Context}`);
    if (tf?.m15Context) supporting.push(`15m context: ${tf.m15Context}`);
    if (tf?.m5Context) supporting.push(`5m context: ${tf.m5Context}`);
    if (tf?.m1Context) supporting.push(`1m context: ${tf.m1Context}`);

    // Add options context evidence faithfully.
    const opt = input.optionsContext;
    if (opt) {
        if (opt.gammaRegime) supporting.push(`Options gamma regime: ${opt.gammaRegime}`);
        if (opt.strikeSummary) supporting.push(`Options concentration: ${opt.strikeSummary}`);
        if (opt.shareSummary) supporting.push(`Strike share: ${opt.shareSummary}`);
        if (typeof opt.competitionScore === 'number' && Number.isFinite(opt.competitionScore)) {
            supporting.push(`Competition score: ${opt.competitionScore}`);
        }
        if (opt.oiTrend) supporting.push(`Open interest: ${opt.oiTrend}`);
        if (opt.skewTrend) supporting.push(`Skew: ${opt.skewTrend}`);
        if (opt.ivVsRv) opposing.push(`Volatility risk: ${opt.ivVsRv}`);
        if (opt.notes) supporting.push(...opt.notes);
    }

    // Add execution evidence faithfully.
    const exec = input.executionEvidence;
    if (exec) {
        if (exec.sellingPressure) opposing.push(`Selling pressure: ${exec.sellingPressure}`);
        if (exec.buyingPressure) supporting.push(`Buying pressure: ${exec.buyingPressure}`);
        if (exec.priceImpact) supporting.push(`Price impact: ${exec.priceImpact}`);
        if (exec.replenishment) supporting.push(`Liquidity replenishment: ${exec.replenishment}`);
        if (exec.netDrift) supporting.push(`Net Drift: ${exec.netDrift}`);
        if (exec.cvdDivergence) supporting.push(`CVD divergence: ${exec.cvdDivergence}`);
        if (exec.tdiDivergence) supporting.push(`TDI divergence: ${exec.tdiDivergence}`);
        if (exec.sweepAndReclaim) supporting.push('Sweep and reclaim observed.');
        if (exec.notes) supporting.push(...exec.notes);
    }

    // Add feed health failure / NO_TRADE evidence explicitly.
    const missingFeedList = uniqueStrings([
        ...snapshot.missingFeeds,
        ...(input.missingFeeds ?? []),
    ]);
    if (snapshot.state === 'NO_TRADE' || !input.requiredFeedsHealthy) {
        if (missingFeedList.length > 0) {
            opposing.push(`Required feed failure: ${missingFeedList.join(', ')}`);
            for (const feed of missingFeedList) {
                missing.push(`Missing or stale feed: ${feed}`);
            }
        } else if (!input.requiredFeedsHealthy) {
            opposing.push('Required feeds are unhealthy; confirmation is suppressed.');
            missing.push('Healthy required market feeds');
        }
    }

    // Ensure missing confirmations reflect the active lifecycle stage.
    if (snapshot.state === 'MONITORING' || snapshot.state === 'APPROACHING') {
        missing.push('Zone contact and frozen reaction boundary');
    } else if (snapshot.state === 'WATCHING') {
        missing.push('Developing order-flow or structural reaction evidence');
    } else if (snapshot.state === 'DEVELOPING') {
        missing.push('Confirmed reaction inside the frozen zone');
    } else if (snapshot.state === 'CONFIRMED_REACTION') {
        missing.push('Retest entry trigger and follow-through confirmation');
    } else if (snapshot.state === 'AWAITING_RETEST') {
        if (countertrend && localBias === 'BULLISH') {
            missing.push('Confirmed upside continuation after retest hold');
        } else if (countertrend && localBias === 'BEARISH') {
            missing.push('Confirmed downside continuation after retest hold');
        } else {
            missing.push('Held retest confirming continuation away from the zone');
        }
    } else if (snapshot.state === 'ENTRY_CANDIDATE') {
        if (countertrend) {
            missing.push('Higher-timeframe structure alignment remains absent');
        }
    }

    const nextCondition = (() => {
        if (snapshot.state === 'NO_TRADE') {
            const feedsText = missingFeedList.length > 0 ? missingFeedList.join(', ') : 'required feeds';
            return stripPercentSigns(
                `Wait until ${feedsText} recover and a clean visit passes validation before any confirmation.`,
            );
        }
        if (snapshot.state === 'INVALIDATED') {
            return 'Stand aside and wait for price to exit the invalidated zone and form a new visit.';
        }
        if (snapshot.state === 'EXPIRED') {
            return 'Wait for a fresh visit to the zone before re-evaluating reaction evidence.';
        }
        if (snapshot.state === 'MONITORING') {
            return 'Wait for price to approach the watched confluence zone.';
        }
        if (snapshot.state === 'APPROACHING') {
            return 'Wait for initial contact inside the zone to freeze boundaries and begin watching.';
        }
        if (snapshot.state === 'WATCHING') {
            return 'Wait for developing absorption, divergence, or reclaim evidence at the frozen zone.';
        }
        if (snapshot.state === 'DEVELOPING') {
            return 'Wait for confirmed reaction evidence on healthy required feeds.';
        }
        if (snapshot.state === 'CONFIRMED_REACTION') {
            return 'Wait for price to return for a controlled retest of the frozen zone.';
        }
        if (snapshot.state === 'AWAITING_RETEST') {
            const continuationPhrase =
                localBias === 'BULLISH'
                    ? 'upside continuation remains unconfirmed until a retest holds'
                    : localBias === 'BEARISH'
                      ? 'downside continuation remains unconfirmed until a retest holds'
                      : 'directional continuation remains unconfirmed until a retest holds';
            return `Wait for a retest hold at the frozen zone; ${continuationPhrase}.`;
        }
        return 'Review manual risk sizing and invalidation before considering any paper action.';
    })();

    const summary = (() => {
        if (snapshot.state === 'NO_TRADE') {
            const detail =
                missingFeedList.length > 0
                    ? `missing or stale feeds (${missingFeedList.join(', ')})`
                    : snapshot.reason;
            return stripPercentSigns(
                `NO_TRADE: confirmation is suppressed due to ${detail}. No directional setup is valid until inputs recover.`,
            );
        }
        if (snapshot.state === 'INVALIDATED') {
            return stripPercentSigns(`INVALIDATED at ${location}. ${snapshot.reason}`);
        }
        if (snapshot.state === 'EXPIRED') {
            return stripPercentSigns(
                `EXPIRED at ${location}. The observation timed out without follow-through; wait for a new visit.`,
            );
        }
        if (countertrend) {
            const contDirection =
                localBias === 'BULLISH'
                    ? 'upside continuation remains unconfirmed'
                    : 'downside continuation remains unconfirmed';
            return stripPercentSigns(
                `${snapshot.state} (countertrend watch) at ${location}: local ${localBias.toLowerCase()} reaction opposes higher-timeframe ${directionalBias.toLowerCase()} structure, and ${contDirection}.`,
            );
        }
        return stripPercentSigns(
            `${snapshot.state} at ${location}: directional bias is ${directionalBias.toLowerCase()} and local bias is ${localBias.toLowerCase()}.`,
        );
    })();

    return {
        state: snapshot.state,
        regime,
        location,
        directionalBias,
        localBias,
        reaction,
        outcomeCategory,
        countertrend,
        supportingEvidence: uniqueStrings(supporting),
        opposingEvidence: uniqueStrings(opposing),
        missingConfirmations: uniqueStrings(missing),
        nextCondition: stripPercentSigns(nextCondition),
        invalidationCondition: stripPercentSigns(invalidationCondition),
        summary: stripPercentSigns(summary),
        probabilitiesHidden: true,
        probabilities: null,
        uncertaintyNotice: JEV_UNCERTAINTY_NOTICE,
    };
}
