import { describe, expect, it } from 'vitest';
import {
    createInitialJevStrategyState,
    evaluateJevStrategyState,
    explainJevDecision,
    isJevConfirmationState,
    JEV_STRATEGY_PROGRESSION,
    type JevStrategyInput,
    type JevStrategyState,
} from './jev-state-machine';

const BASE_TIME = Date.UTC(2026, 11, 22, 12, 0, 0);
const MIN = 60_000;

function baseInput(overrides: Partial<JevStrategyInput> = {}): JevStrategyInput {
    return {
        price: 53_000,
        zoneLow: 51_950,
        zoneHigh: 52_150,
        zoneId: 'zone-p2-val',
        zoneLabel: '1H VAL + P2 confluence zone',
        requiredFeedsHealthy: true,
        directionalBias: 'BEARISH',
        localBias: 'BULLISH',
        ...overrides,
    };
}

describe('F.07 — Deterministic JEV Strategy State Machine', () => {
    it('steps strictly through every valid causal progression state with non-backdated transitionedAtMs', () => {
        const s0 = createInitialJevStrategyState(BASE_TIME);
        expect(s0.state).toBe('MONITORING');
        expect(s0.transitionedAtMs).toBe(BASE_TIME);

        // Stay MONITORING while far from zone (transitionedAtMs preserved)
        const s0Stay = evaluateJevStrategyState(s0, baseInput({ price: 54_000 }), BASE_TIME + 1 * MIN);
        expect(s0Stay.state).toBe('MONITORING');
        expect(s0Stay.transitionedAtMs).toBe(BASE_TIME);
        expect(s0Stay.lastEvaluatedAtMs).toBe(BASE_TIME + 1 * MIN);

        // Even with all later signals true, strict causal progression only advances one step
        const s1 = evaluateJevStrategyState(
            s0Stay,
            baseInput({
                price: 52_350,
                inZone: true,
                developing: true,
                confirmedReaction: true,
                awaitingRetest: true,
                entryCandidateReady: true,
            }),
            BASE_TIME + 2 * MIN,
        );
        expect(s1.state).toBe('APPROACHING');
        expect(s1.previousState).toBe('MONITORING');
        expect(s1.transitionedAtMs).toBe(BASE_TIME + 2 * MIN);
        expect(s1.frozenZoneLow).toBeNull();

        const s2 = evaluateJevStrategyState(
            s1,
            baseInput({ price: 52_050 }),
            BASE_TIME + 3 * MIN,
        );
        expect(s2.state).toBe('WATCHING');
        expect(s2.previousState).toBe('APPROACHING');
        expect(s2.transitionedAtMs).toBe(BASE_TIME + 3 * MIN);
        expect(s2.frozenZoneLow).toBe(51_950);
        expect(s2.frozenZoneHigh).toBe(52_150);
        expect(s2.frozenAtMs).toBe(BASE_TIME + 3 * MIN);

        const s3 = evaluateJevStrategyState(
            s2,
            baseInput({
                price: 52_060,
                developing: true,
            }),
            BASE_TIME + 4 * MIN,
        );
        expect(s3.state).toBe('DEVELOPING');
        expect(s3.previousState).toBe('WATCHING');
        expect(s3.transitionedAtMs).toBe(BASE_TIME + 4 * MIN);

        // Staying in DEVELOPING preserves transitionedAtMs
        const s3Hold = evaluateJevStrategyState(
            s3,
            baseInput({
                price: 52_070,
                developing: true,
                confirmedReaction: false,
            }),
            BASE_TIME + 5 * MIN,
        );
        expect(s3Hold.state).toBe('DEVELOPING');
        expect(s3Hold.transitionedAtMs).toBe(BASE_TIME + 4 * MIN);

        const s4 = evaluateJevStrategyState(
            s3Hold,
            baseInput({
                price: 52_120,
                confirmedReaction: true,
            }),
            BASE_TIME + 6 * MIN,
        );
        expect(s4.state).toBe('CONFIRMED_REACTION');
        expect(s4.previousState).toBe('DEVELOPING');
        expect(s4.transitionedAtMs).toBe(BASE_TIME + 6 * MIN);
        expect(isJevConfirmationState(s4.state)).toBe(true);

        const s5 = evaluateJevStrategyState(
            s4,
            baseInput({
                price: 52_100,
                awaitingRetest: true,
            }),
            BASE_TIME + 7 * MIN,
        );
        expect(s5.state).toBe('AWAITING_RETEST');
        expect(s5.previousState).toBe('CONFIRMED_REACTION');
        expect(s5.transitionedAtMs).toBe(BASE_TIME + 7 * MIN);
        expect(isJevConfirmationState(s5.state)).toBe(true);

        const s6 = evaluateJevStrategyState(
            s5,
            baseInput({
                price: 52_090,
                entryCandidateReady: true,
            }),
            BASE_TIME + 8 * MIN,
        );
        expect(s6.state).toBe('ENTRY_CANDIDATE');
        expect(s6.previousState).toBe('AWAITING_RETEST');
        expect(s6.transitionedAtMs).toBe(BASE_TIME + 8 * MIN);
        expect(isJevConfirmationState(s6.state)).toBe(true);

        const observedChain: JevStrategyState[] = [
            s0.state,
            s1.state,
            s2.state,
            s3.state,
            s4.state,
            s5.state,
            s6.state,
        ];
        expect(observedChain).toEqual(JEV_STRATEGY_PROGRESSION);
    });

    it('refuses clock regression without backdating transitionedAtMs', () => {
        const s0 = createInitialJevStrategyState(BASE_TIME + 10 * MIN);
        const s1 = evaluateJevStrategyState(s0, baseInput({ price: 52_400 }), BASE_TIME + 11 * MIN);
        expect(s1.transitionedAtMs).toBe(BASE_TIME + 11 * MIN);

        const regressed = evaluateJevStrategyState(
            s1,
            baseInput({ price: 52_050 }),
            BASE_TIME + 5 * MIN,
        );
        expect(regressed.state).toBe('NO_TRADE');
        expect(regressed.transitionedAtMs).toBe(BASE_TIME + 11 * MIN);
        expect(regressed.missingFeeds).toContain('monotonic-clock');
    });

    it('freezes zone boundaries on first contact and ignores subsequent level shifts', () => {
        const s0 = createInitialJevStrategyState(BASE_TIME);
        const s1 = evaluateJevStrategyState(s0, baseInput({ price: 52_300 }), BASE_TIME + 1 * MIN);
        const s2 = evaluateJevStrategyState(s1, baseInput({ price: 52_020 }), BASE_TIME + 2 * MIN);
        expect(s2.state).toBe('WATCHING');
        expect(s2.frozenZoneLow).toBe(51_950);
        expect(s2.frozenZoneHigh).toBe(52_150);
        expect(s2.frozenInvalidationBelow).toBe(51_950);

        // Shift live zone levels lower while visit is active
        const s3 = evaluateJevStrategyState(
            s2,
            baseInput({
                price: 52_040,
                zoneLow: 51_600,
                zoneHigh: 51_900,
                developing: true,
            }),
            BASE_TIME + 3 * MIN,
        );
        expect(s3.state).toBe('DEVELOPING');
        expect(s3.frozenZoneLow).toBe(51_950);
        expect(s3.frozenZoneHigh).toBe(52_150);
        expect(s3.frozenInvalidationBelow).toBe(51_950);
        expect(s3.frozenAtMs).toBe(BASE_TIME + 2 * MIN);

        // Acceptance at 51,900 is inside the shifted zone (51,600-51,900)
        // but BELOW the frozen zone boundary (51,950), so it MUST invalidate.
        const s4 = evaluateJevStrategyState(
            s3,
            baseInput({
                price: 51_900,
                zoneLow: 51_600,
                zoneHigh: 51_900,
                acceptedPrice: 51_900,
            }),
            BASE_TIME + 4 * MIN,
        );
        expect(s4.state).toBe('INVALIDATED');
        expect(s4.transitionedAtMs).toBe(BASE_TIME + 4 * MIN);
        expect(s4.frozenZoneLow).toBe(51_950);
        expect(s4.frozenZoneHigh).toBe(52_150);
        expect(s4.reason).toContain('$51,950');
    });

    it('transitions to EXPIRED when elapsed time exceeds level or retest timeout windows', () => {
        const cfg = { levelTimeoutMs: 10 * MIN, retestTimeoutMs: 5 * MIN };

        // Level visit timeout
        const s0 = createInitialJevStrategyState(BASE_TIME);
        const s1 = evaluateJevStrategyState(s0, baseInput({ price: 52_300 }), BASE_TIME + 1 * MIN, cfg);
        const s2 = evaluateJevStrategyState(s1, baseInput({ price: 52_050 }), BASE_TIME + 2 * MIN, cfg);
        const notExpired = evaluateJevStrategyState(
            s2,
            baseInput({ price: 52_060 }),
            BASE_TIME + 12 * MIN,
            cfg,
        );
        expect(notExpired.state).toBe('WATCHING');

        const expiredLevel = evaluateJevStrategyState(
            notExpired,
            baseInput({ price: 52_060 }),
            BASE_TIME + 12 * MIN + 1,
            cfg,
        );
        expect(expiredLevel.state).toBe('EXPIRED');
        expect(expiredLevel.transitionedAtMs).toBe(BASE_TIME + 12 * MIN + 1);

        // Retest window timeout
        const d0 = evaluateJevStrategyState(
            s2,
            baseInput({ price: 52_060, developing: true }),
            BASE_TIME + 3 * MIN,
            cfg,
        );
        const c0 = evaluateJevStrategyState(
            d0,
            baseInput({ price: 52_110, confirmedReaction: true }),
            BASE_TIME + 4 * MIN,
            cfg,
        );
        const r0 = evaluateJevStrategyState(
            c0,
            baseInput({ price: 52_100, awaitingRetest: true }),
            BASE_TIME + 5 * MIN,
            cfg,
        );
        expect(r0.state).toBe('AWAITING_RETEST');

        const expiredRetest = evaluateJevStrategyState(
            r0,
            baseInput({ price: 52_100, entryCandidateReady: true }),
            BASE_TIME + 10 * MIN + 1,
            cfg,
        );
        expect(expiredRetest.state).toBe('EXPIRED');
        expect(expiredRetest.transitionedAtMs).toBe(BASE_TIME + 10 * MIN + 1);
    });

    it('suppresses confirmation states and returns NO_TRADE with explicit missing feeds on feed failure', () => {
        const s0 = createInitialJevStrategyState(BASE_TIME);
        const s1 = evaluateJevStrategyState(s0, baseInput({ price: 52_300 }), BASE_TIME + 1 * MIN);
        const s2 = evaluateJevStrategyState(s1, baseInput({ price: 52_050 }), BASE_TIME + 2 * MIN);
        const s3 = evaluateJevStrategyState(
            s2,
            baseInput({ price: 52_070, developing: true }),
            BASE_TIME + 3 * MIN,
        );

        // Feed fails right when confirmation arrives -> NO_TRADE, never CONFIRMED_REACTION
        const blocked = evaluateJevStrategyState(
            s3,
            baseInput({
                price: 52_120,
                confirmedReaction: true,
                requiredFeedsHealthy: false,
                missingFeeds: ['binance-agg-trade', 'deribit-options-surface'],
            }),
            BASE_TIME + 4 * MIN,
        );
        expect(blocked.state).toBe('NO_TRADE');
        expect(blocked.confirmationSuppressed).toBe(true);
        expect(blocked.missingFeeds).toEqual(['binance-agg-trade', 'deribit-options-surface']);
        expect(blocked.transitionedAtMs).toBe(BASE_TIME + 4 * MIN);

        // When feeds recover, resets safely to MONITORING (never jumps straight to confirmation)
        const recovered = evaluateJevStrategyState(
            blocked,
            baseInput({
                price: 52_120,
                confirmedReaction: true,
                awaitingRetest: true,
                entryCandidateReady: true,
                requiredFeedsHealthy: true,
            }),
            BASE_TIME + 5 * MIN,
        );
        expect(recovered.state).toBe('MONITORING');
        expect(recovered.missingFeeds).toEqual([]);
        expect(recovered.frozenZoneLow).toBeNull();
    });

    it('transitions to NO_TRADE on unresolvable conflict or insufficient evidence', () => {
        const s0 = createInitialJevStrategyState(BASE_TIME);
        const conflict = evaluateJevStrategyState(
            s0,
            baseInput({ price: 52_050, unresolvableConflict: true }),
            BASE_TIME + 1 * MIN,
        );
        expect(conflict.state).toBe('NO_TRADE');

        const insufficient = evaluateJevStrategyState(
            s0,
            baseInput({ price: 52_050, insufficientEvidence: true }),
            BASE_TIME + 1 * MIN,
        );
        expect(insufficient.state).toBe('NO_TRADE');
    });

    it('resets cleanly from INVALIDATED to MONITORING once price leaves the zone', () => {
        const s0 = createInitialJevStrategyState(BASE_TIME);
        const s1 = evaluateJevStrategyState(s0, baseInput({ price: 52_300 }), BASE_TIME + 1 * MIN);
        const s2 = evaluateJevStrategyState(s1, baseInput({ price: 52_050 }), BASE_TIME + 2 * MIN);
        const inv = evaluateJevStrategyState(
            s2,
            baseInput({ price: 51_850, acceptedBelowFrozenZone: true }),
            BASE_TIME + 3 * MIN,
        );
        expect(inv.state).toBe('INVALIDATED');

        // Still inside zone without reset -> remains terminal INVALIDATED
        const stillInv = evaluateJevStrategyState(
            inv,
            baseInput({ price: 52_000 }),
            BASE_TIME + 4 * MIN,
        );
        expect(stillInv.state).toBe('INVALIDATED');

        // Leaves zone -> resets cleanly to MONITORING
        const reset = evaluateJevStrategyState(
            stillInv,
            baseInput({ price: 53_500 }),
            BASE_TIME + 5 * MIN,
        );
        expect(reset.state).toBe('MONITORING');
        expect(reset.frozenZoneLow).toBeNull();
        expect(reset.frozenZoneHigh).toBeNull();
    });
});

describe('F.08 — Plain-Language Decision Explanation (countertrend scenario)', () => {
    function buildCountertrendInput(overrides: Partial<JevStrategyInput> = {}): JevStrategyInput {
        return {
            price: 52_080,
            zoneLow: 51_950,
            zoneHigh: 52_150,
            zoneId: '1h-val-p2',
            zoneLabel: '1H VAL + P2 confluence zone',
            requiredFeedsHealthy: true,
            directionalBias: 'BEARISH',
            localBias: 'BULLISH',
            timeframes: {
                dailyStructure: 'bearish daily structure',
                h4Context: 'weakening 4H decline',
                h1Context: '1H VAL + P2 confluence zone',
                m15Context: '15m low sweep and reclaim',
                m5Context: '5m positive CVD divergence',
                m1Context: '1m possible buy absorption',
            },
            executionEvidence: {
                sweepAndReclaim: true,
                cvdDivergence: 'positive CVD divergence on 5m',
                replenishment: 'possible buy absorption on 1m',
            },
            developing: true,
            confirmedReaction: true,
            awaitingRetest: true,
            ...overrides,
        };
    }

    it('explains countertrend AWAITING_RETEST watch with bearish daily contradiction and hidden probabilities', () => {
        const input = buildCountertrendInput();
        const s0 = createInitialJevStrategyState(BASE_TIME);
        const s1 = evaluateJevStrategyState(s0, { ...input, price: 52_300 }, BASE_TIME + 1 * MIN);
        const s2 = evaluateJevStrategyState(s1, input, BASE_TIME + 2 * MIN);
        const s3 = evaluateJevStrategyState(s2, input, BASE_TIME + 3 * MIN);
        const s4 = evaluateJevStrategyState(s3, input, BASE_TIME + 4 * MIN);
        const s5 = evaluateJevStrategyState(s4, input, BASE_TIME + 5 * MIN);
        expect(s5.state).toBe('AWAITING_RETEST');

        const exp = explainJevDecision(s5, input);
        expect(exp.state).toBe('AWAITING_RETEST');
        expect(exp.directionalBias).toBe('BEARISH');
        expect(exp.localBias).toBe('BULLISH');
        expect(exp.countertrend).toBe(true);
        expect(exp.outcomeCategory).toBe('REVERSAL');
        expect(exp.probabilitiesHidden).toBe(true);
        expect(exp.probabilities).toBeNull();
        expect(exp.opposingEvidence.some((line) => /bearish daily/i.test(line))).toBe(true);
        expect(exp.summary.toLowerCase()).toContain('upside continuation remains unconfirmed');
        expect(exp.nextCondition.toLowerCase()).toContain('upside continuation remains unconfirmed');
        expect(exp.summary).not.toMatch(/%/);
        expect(exp.nextCondition).not.toMatch(/%/);
    });

    it('suppresses confirmation and returns NO_TRADE when a required feed fails', () => {
        const healthyInput = buildCountertrendInput();
        const s0 = createInitialJevStrategyState(BASE_TIME);
        const s1 = evaluateJevStrategyState(s0, { ...healthyInput, price: 52_300 }, BASE_TIME + 1 * MIN);
        const s2 = evaluateJevStrategyState(s1, healthyInput, BASE_TIME + 2 * MIN);
        const s3 = evaluateJevStrategyState(s2, healthyInput, BASE_TIME + 3 * MIN);
        const s4 = evaluateJevStrategyState(s3, healthyInput, BASE_TIME + 4 * MIN);
        expect(s4.state).toBe('CONFIRMED_REACTION');

        const failedInput = buildCountertrendInput({
            requiredFeedsHealthy: false,
            missingFeeds: ['spot-agg-trade'],
        });
        const sFailed = evaluateJevStrategyState(s4, failedInput, BASE_TIME + 5 * MIN);
        expect(sFailed.state).toBe('NO_TRADE');
        expect(sFailed.confirmationSuppressed).toBe(true);
        expect(sFailed.missingFeeds).toEqual(['spot-agg-trade']);

        const exp = explainJevDecision(sFailed, failedInput);
        expect(exp.state).toBe('NO_TRADE');
        expect(exp.outcomeCategory).toBe('INSUFFICIENT_EVIDENCE');
        expect(exp.probabilitiesHidden).toBe(true);
        expect(exp.probabilities).toBeNull();
        expect(exp.missingConfirmations.some((line) => /spot-agg-trade/.test(line))).toBe(true);
        expect(exp.opposingEvidence.some((line) => /spot-agg-trade/.test(line))).toBe(true);
        expect(exp.opposingEvidence.some((line) => /bearish daily/i.test(line))).toBe(true);
        expect(exp.summary.toLowerCase()).toContain('confirmation is suppressed');
    });
});

describe('F.10 — Hypothetical $51,950–$52,150 Confluence Scenario', () => {
    function buildF10Input(overrides: Partial<JevStrategyInput> = {}): JevStrategyInput {
        return {
            price: 52_060,
            zoneLow: 51_950,
            zoneHigh: 52_150,
            zoneId: 'f10-pdl-p2-val-vwap',
            zoneLabel: 'PDL $51,950 / P2 $52,000 / VAL $52,050 / VWAP -1 SD $52,150',
            zoneComponents: [
                'PDL $51,950',
                'P2 $52,000',
                'VAL $52,050',
                'VWAP -1 SD $52,150',
            ],
            invalidationBelow: 51_950,
            requiredFeedsHealthy: true,
            directionalBias: 'BEARISH',
            localBias: 'BULLISH',
            timeframes: {
                dailyStructure: 'bearish higher-timeframe trend',
                h4Context: 'weakening downside momentum into support confluence',
                h1Context: 'PDL $51,950, P2 $52,000, VAL $52,050, VWAP -1 SD $52,150',
                m15Context: 'sweep below zone low and reclaim',
            },
            optionsContext: {
                gammaRegime: 'estimated negative gamma',
                strikeSummary: 'P2 $172M/1%',
                shareSummary: '31% share',
                competitionScore: 0.92,
                oiTrend: 'rising OI',
                skewTrend: 'easing downside skew',
                ivVsRv: 'elevated IV vs RV',
            },
            executionEvidence: {
                sellingPressure: 'heavy selling',
                priceImpact: 'low price impact',
                replenishment: 'possible replenishment',
                netDrift: 'improving Net Drift',
                cvdDivergence: 'confirmed CVD divergence',
                tdiDivergence: 'confirmed TDI divergence',
                sweepAndReclaim: true,
            },
            developing: true,
            confirmedReaction: true,
            awaitingRetest: true,
            ...overrides,
        };
    }

    it('reaches AWAITING_RETEST, names acceptance below $51,950 as invalidation, hides probabilities, and invalidates on acceptance below $51,950', () => {
        const input = buildF10Input();

        const s0 = createInitialJevStrategyState(BASE_TIME);
        const s1 = evaluateJevStrategyState(s0, { ...input, price: 52_300 }, BASE_TIME + 1 * MIN);
        const s2 = evaluateJevStrategyState(s1, input, BASE_TIME + 2 * MIN);
        const s3 = evaluateJevStrategyState(s2, input, BASE_TIME + 3 * MIN);
        const s4 = evaluateJevStrategyState(s3, input, BASE_TIME + 4 * MIN);
        const s5 = evaluateJevStrategyState(s4, input, BASE_TIME + 5 * MIN);

        expect(s5.state).toBe('AWAITING_RETEST');
        expect(s5.frozenZoneLow).toBe(51_950);
        expect(s5.frozenZoneHigh).toBe(52_150);
        expect(s5.frozenInvalidationBelow).toBe(51_950);

        const exp = explainJevDecision(s5, input);
        expect(exp.state).toBe('AWAITING_RETEST');
        expect(exp.invalidationCondition.toLowerCase()).toContain('acceptance below $51,950');
        expect(exp.probabilitiesHidden).toBe(true);
        expect(exp.probabilities).toBeNull();
        expect(exp.summary).not.toMatch(/%/);
        expect(exp.nextCondition).not.toMatch(/%/);
        expect(exp.supportingEvidence.some((e) => e.includes('P2 $172M/1%'))).toBe(true);
        expect(exp.supportingEvidence.some((e) => e.includes('31% share'))).toBe(true);
        expect(exp.supportingEvidence.some((e) => e.includes('0.92'))).toBe(true);
        expect(exp.supportingEvidence.some((e) => /estimated negative gamma/i.test(e))).toBe(true);
        expect(exp.supportingEvidence.some((e) => /rising OI/i.test(e))).toBe(true);
        expect(exp.supportingEvidence.some((e) => /easing downside skew/i.test(e))).toBe(true);
        expect(exp.supportingEvidence.some((e) => /improving Net Drift/i.test(e))).toBe(true);
        expect(exp.supportingEvidence.some((e) => /confirmed CVD divergence/i.test(e))).toBe(true);
        expect(exp.supportingEvidence.some((e) => /confirmed TDI divergence/i.test(e))).toBe(true);
        expect(exp.opposingEvidence.some((e) => /elevated IV vs RV/i.test(e))).toBe(true);
        expect(exp.opposingEvidence.some((e) => /heavy selling/i.test(e))).toBe(true);

        // Subsequent acceptance below $51,950 transitions strictly to INVALIDATED
        const invalidated = evaluateJevStrategyState(
            s5,
            buildF10Input({
                price: 51_920,
                acceptedPrice: 51_920,
            }),
            BASE_TIME + 6 * MIN,
        );
        expect(invalidated.state).toBe('INVALIDATED');
        expect(invalidated.previousState).toBe('AWAITING_RETEST');
        expect(invalidated.transitionedAtMs).toBe(BASE_TIME + 6 * MIN);
        expect(invalidated.reason).toContain('$51,950');

        const invExp = explainJevDecision(invalidated, input);
        expect(invExp.state).toBe('INVALIDATED');
        expect(invExp.invalidationCondition).toContain('$51,950');
        expect(invExp.probabilitiesHidden).toBe(true);
        expect(invExp.probabilities).toBeNull();
    });
});
