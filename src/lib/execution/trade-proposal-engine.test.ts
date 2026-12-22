import { describe, expect, it } from 'vitest';
import type { JevStrategyState } from '../jev/jev-state-machine';
import {
    confirmManualPaperDraft,
    JEV_AUTO_PAPER_ENABLED,
    LIVE_EXECUTION_ENABLED,
    proposeManualTradeDraft,
    recalculateDraftForDraggedStop,
    TRADE_PROPOSAL_ENGINE_VERSION,
    type DraftOrderType,
    type ProposalAccountRules,
    type TradeProposalInput,
} from './trade-proposal-engine';

const BASE_TIME = 1_760_000_000_000;
const BASE_EXPIRY = BASE_TIME + 300_000;

function makeBaseAccount(overrides?: Partial<ProposalAccountRules>): ProposalAccountRules {
    return {
        equityUsd: 10_000,
        riskPercent: 0.25, // $25 risk budget
        maxLeverage: 5,
        dailyLossLimitUsd: 200,
        realizedPnlTodayUsd: 0,
        maxDrawdownUsd: 500,
        currentDrawdownUsd: 0,
        ...overrides,
    };
}

function makeLongInput(overrides?: Partial<TradeProposalInput>): TradeProposalInput {
    return {
        proposalId: 'prop-long-001',
        symbol: 'BTCUSDT',
        jevState: 'ENTRY_CANDIDATE',
        direction: 'LONG',
        orderType: 'LIMIT',
        entryPrice: 70_000,
        entryAreaLow: 69_950,
        entryAreaHigh: 70_050,
        structuralInvalidationPrice: 69_480,
        stopPrice: 69_500,
        targets: [
            { label: 'TP1-POC', price: 70_800, closeFraction: 0.5 },
            { label: 'TP2-VAH', price: 71_500, closeFraction: 0.5 },
        ],
        account: makeBaseAccount(),
        instrument: { quantityStep: 0.0001, minQuantity: 0.0001, maxQuantity: 5 },
        nowMs: BASE_TIME,
        signalTimestampMs: BASE_TIME - 1_000,
        expiresAtMs: BASE_EXPIRY,
        evidenceSummary: ['1H VAL + P2 confluence', '5m bullish CVD divergence', '1m absorption confirmed'],
        ...overrides,
    };
}

function makeShortInput(overrides?: Partial<TradeProposalInput>): TradeProposalInput {
    return {
        proposalId: 'prop-short-001',
        symbol: 'BTCUSDT',
        jevState: 'ENTRY_CANDIDATE',
        direction: 'SHORT',
        orderType: 'LIMIT',
        entryPrice: 70_000,
        entryAreaLow: 69_950,
        entryAreaHigh: 70_050,
        structuralInvalidationPrice: 70_520,
        stopPrice: 70_500,
        targets: [
            { label: 'TP1-POC', price: 69_200, closeFraction: 0.5 },
            { label: 'TP2-VAL', price: 68_500, closeFraction: 0.5 },
        ],
        account: makeBaseAccount(),
        instrument: { quantityStep: 0.0001, minQuantity: 0.0001, maxQuantity: 5 },
        nowMs: BASE_TIME,
        signalTimestampMs: BASE_TIME - 1_000,
        expiresAtMs: BASE_EXPIRY,
        evidenceSummary: ['1H VAH + C1 rejection', '5m bearish CVD divergence'],
        ...overrides,
    };
}

describe('H.03/H.04 Trade Proposal Engine', () => {
    it('exports version and permanently locked safety constants', () => {
        expect(TRADE_PROPOSAL_ENGINE_VERSION).toBe('H03-H04-PROPOSAL-v1');
        expect(LIVE_EXECUTION_ENABLED).toBe(false);
        expect(JEV_AUTO_PAPER_ENABLED).toBe(false);
    });

    it.each<DraftOrderType>(['MARKET', 'LIMIT', 'STOP_MARKET'])(
        'proposes qualified LONG %s draft matching independent hand arithmetic within 1e-6',
        (orderType) => {
            const res = proposeManualTradeDraft(makeLongInput({ orderType }));
            expect(res.status).toBe('PROPOSED');
            expect(res.suppressionReasons).toEqual([]);
            expect(res.liveExecutionEnabled).toBe(false);
            expect(res.jevAutoPaperEnabled).toBe(false);

            const p = res.proposal!;
            expect(p.engineVersion).toBe('H03-H04-PROPOSAL-v1');
            expect(p.direction).toBe('LONG');
            expect(p.orderType).toBe(orderType);
            expect(p.executionMode).toBe('PAPER_MANUAL_ONLY');
            expect(p.requiresExplicitConfirmation).toBe(true);
            expect(p.liveExecutionEnabled).toBe(false);
            expect(p.jevAutoPaperEnabled).toBe(false);

            // Independent hand arithmetic (DEFAULT_PAPER_FEE_SCHEDULE: maker 2bps, taker 5bps, stopSlippage 2bps)
            const entryFeeRate = orderType === 'LIMIT' ? 0.0002 : 0.0005;
            const entrySlipRate = orderType === 'LIMIT' ? 0 : 0.0002;
            const stopExitFeeRate = 0.0005;
            const stopSlipRate = 0.0002;
            const targetFeeRate = 0.0002;

            const totalLossPerBtc = (70_000 - 69_500)
                + 70_000 * entryFeeRate
                + 70_000 * entrySlipRate
                + 69_500 * stopExitFeeRate
                + 69_500 * stopSlipRate;
            const expectedQty = Math.floor(((25 / totalLossPerBtc) + 1e-12) * 10_000) / 10_000;

            expect(p.quantityBtc).toBeCloseTo(expectedQty, 8);
            expect(p.estimatedEntryFeeUsd).toBeCloseTo(expectedQty * 70_000 * entryFeeRate, 6);
            expect(p.estimatedStopExitFeeUsd).toBeCloseTo(expectedQty * 69_500 * stopExitFeeRate, 6);
            expect(p.estimatedSlippageUsd).toBeCloseTo(
                expectedQty * (70_000 * entrySlipRate + 69_500 * stopSlipRate),
                6,
            );
            expect(p.estimatedLossAtStopUsd).toBeCloseTo(expectedQty * totalLossPerBtc, 6);
            expect(p.estimatedLossAtStopUsd).toBeLessThanOrEqual(25);

            // Verify both targets and per-target net R:R
            expect(p.targets).toHaveLength(2);
            const expectedTp2NetPerBtc = (71_500 - 70_000)
                - 70_000 * entryFeeRate
                - 70_000 * entrySlipRate
                - 71_500 * targetFeeRate;
            const expectedTp2RR = expectedTp2NetPerBtc / totalLossPerBtc;
            expect(p.targets[1].netRewardToRisk).toBeCloseTo(expectedTp2RR, 6);
            expect(p.netRewardToRisk).toBeCloseTo(expectedTp2RR, 6);
            expect(p.targets[0].netRewardToRisk).toBeLessThan(p.targets[1].netRewardToRisk);
        },
    );

    it.each<DraftOrderType>(['MARKET', 'LIMIT', 'STOP_MARKET'])(
        'proposes qualified SHORT %s draft matching independent hand arithmetic within 1e-6',
        (orderType) => {
            const res = proposeManualTradeDraft(makeShortInput({ orderType }));
            expect(res.status).toBe('PROPOSED');
            const p = res.proposal!;
            expect(p.direction).toBe('SHORT');
            expect(p.orderType).toBe(orderType);

            const entryFeeRate = orderType === 'LIMIT' ? 0.0002 : 0.0005;
            const entrySlipRate = orderType === 'LIMIT' ? 0 : 0.0002;
            const stopExitFeeRate = 0.0005;
            const stopSlipRate = 0.0002;
            const targetFeeRate = 0.0002;

            const totalLossPerBtc = (70_500 - 70_000)
                + 70_000 * entryFeeRate
                + 70_000 * entrySlipRate
                + 70_500 * stopExitFeeRate
                + 70_500 * stopSlipRate;
            const expectedQty = Math.floor(((25 / totalLossPerBtc) + 1e-12) * 10_000) / 10_000;

            expect(p.quantityBtc).toBeCloseTo(expectedQty, 8);
            expect(p.estimatedLossAtStopUsd).toBeCloseTo(expectedQty * totalLossPerBtc, 6);
            const expectedTp2NetPerBtc = (70_000 - 68_500)
                - 70_000 * entryFeeRate
                - 70_000 * entrySlipRate
                - 68_500 * targetFeeRate;
            expect(p.netRewardToRisk).toBeCloseTo(expectedTp2NetPerBtc / totalLossPerBtc, 6);
        },
    );

    it('suppresses proposals for every non-ENTRY_CANDIDATE JEV state', () => {
        const nonCandidateStates: JevStrategyState[] = [
            'NO_TRADE',
            'MONITORING',
            'APPROACHING',
            'WATCHING',
            'DEVELOPING',
            'CONFIRMED_REACTION',
            'AWAITING_RETEST',
            'INVALIDATED',
            'EXPIRED',
        ];
        for (const jevState of nonCandidateStates) {
            const res = proposeManualTradeDraft(makeLongInput({ jevState }));
            expect(res.status).toBe('SUPPRESSED');
            expect(res.proposal).toBeNull();
            expect(res.suppressionReasons).toContain(`JEV_STATE_NOT_ENTRY_CANDIDATE:${jevState}`);
        }
    });

    it('suppresses proposals for retest failure, expiry, conflicting inputs, unhealthy feeds, and future timestamps', () => {
        const failedRetest = proposeManualTradeDraft(makeLongInput({ retestFailed: true }));
        expect(failedRetest.status).toBe('SUPPRESSED');
        expect(failedRetest.suppressionReasons).toContain('RETEST_FAILED');

        const expiredFlag = proposeManualTradeDraft(makeLongInput({ expired: true }));
        expect(expiredFlag.status).toBe('SUPPRESSED');
        expect(expiredFlag.suppressionReasons).toContain('PROPOSAL_EXPIRED');

        const expiredTime = proposeManualTradeDraft(makeLongInput({ nowMs: BASE_EXPIRY + 1 }));
        expect(expiredTime.status).toBe('SUPPRESSED');
        expect(expiredTime.suppressionReasons).toContain('PROPOSAL_EXPIRED');

        const conflicting = proposeManualTradeDraft(makeLongInput({ conflictingRequiredInputs: true }));
        expect(conflicting.status).toBe('SUPPRESSED');
        expect(conflicting.suppressionReasons).toContain('CONFLICTING_REQUIRED_INPUTS');

        const unhealthy = proposeManualTradeDraft(makeLongInput({ requiredFeedsHealthy: false }));
        expect(unhealthy.status).toBe('SUPPRESSED');
        expect(unhealthy.suppressionReasons).toContain('REQUIRED_FEEDS_UNHEALTHY');

        const futureSignal = proposeManualTradeDraft(makeLongInput({ signalTimestampMs: BASE_TIME + 5_000 }));
        expect(futureSignal.status).toBe('SUPPRESSED');
        expect(futureSignal.suppressionReasons).toContain('FUTURE_OR_INVALID_SIGNAL_TIMESTAMP');
    });

    it('suppresses proposals when daily loss limit, max drawdown, or weekly lock is exhausted/breached', () => {
        const dailyExhausted = proposeManualTradeDraft(makeLongInput({
            account: makeBaseAccount({ dailyLossLimitUsd: 200, realizedPnlTodayUsd: -200 }),
        }));
        expect(dailyExhausted.status).toBe('SUPPRESSED');
        expect(dailyExhausted.suppressionReasons).toContain('DAILY_LOSS_LIMIT_EXHAUSTED');

        const dailyBreached = proposeManualTradeDraft(makeLongInput({
            account: makeBaseAccount({ dailyLossLimitUsd: 200, realizedPnlTodayUsd: -250 }),
        }));
        expect(dailyBreached.status).toBe('SUPPRESSED');
        expect(dailyBreached.suppressionReasons).toContain('DAILY_LOSS_LIMIT_EXHAUSTED');

        const ddExhausted = proposeManualTradeDraft(makeLongInput({
            account: makeBaseAccount({ maxDrawdownUsd: 500, currentDrawdownUsd: 500 }),
        }));
        expect(ddExhausted.status).toBe('SUPPRESSED');
        expect(ddExhausted.suppressionReasons).toContain('MAX_DRAWDOWN_EXHAUSTED');

        const weeklyLocked = proposeManualTradeDraft(makeLongInput({
            account: makeBaseAccount({ weeklyLossLocked: true }),
        }));
        expect(weeklyLocked.status).toBe('SUPPRESSED');
        expect(weeklyLocked.suppressionReasons).toContain('WEEKLY_LOSS_LOCK_ACTIVE');
    });

    it('suppresses proposals on zero stop distance, invalid geometry, NaN/Infinity, no valid targets, or below min qty', () => {
        const zeroDist = proposeManualTradeDraft(makeLongInput({ stopPrice: 70_000 }));
        expect(zeroDist.status).toBe('SUPPRESSED');
        expect(zeroDist.suppressionReasons).toContain('ZERO_STOP_DISTANCE');

        const wrongSideLong = proposeManualTradeDraft(makeLongInput({ stopPrice: 70_200 }));
        expect(wrongSideLong.status).toBe('SUPPRESSED');
        expect(wrongSideLong.suppressionReasons).toContain('INVALID_SIDE_GEOMETRY');

        const wrongSideShort = proposeManualTradeDraft(makeShortInput({ stopPrice: 69_800 }));
        expect(wrongSideShort.status).toBe('SUPPRESSED');
        expect(wrongSideShort.suppressionReasons).toContain('INVALID_SIDE_GEOMETRY');

        const nanEntry = proposeManualTradeDraft(makeLongInput({ entryPrice: Number.NaN }));
        expect(nanEntry.status).toBe('SUPPRESSED');
        expect(nanEntry.suppressionReasons).toContain('INVALID_PRICE_INPUT');

        const infRisk = proposeManualTradeDraft(makeLongInput({
            account: makeBaseAccount({ equityUsd: Number.POSITIVE_INFINITY }),
        }));
        expect(infRisk.status).toBe('SUPPRESSED');
        expect(infRisk.suppressionReasons).toContain('INVALID_ACCOUNT_RULES');

        const badTargets = proposeManualTradeDraft(makeLongInput({
            targets: [{ label: 'WRONG', price: 69_900 }],
        }));
        expect(badTargets.status).toBe('SUPPRESSED');
        expect(badTargets.suppressionReasons).toContain('NO_VALID_TARGETS');

        const belowMin = proposeManualTradeDraft(makeLongInput({
            account: makeBaseAccount({ equityUsd: 100, riskPercent: 0.25 }), // $0.25 budget
            stopPrice: 60_000, // huge $10,000 stop
            instrument: { quantityStep: 0.001, minQuantity: 0.001 },
        }));
        expect(belowMin.status).toBe('SUPPRESSED');
        expect(belowMin.suppressionReasons).toContain('QUANTITY_BELOW_MIN_QTY');
    });

    it('recalculates quantity and R:R when dragging stop, and blocks invalid drags', () => {
        const initial = proposeManualTradeDraft(makeLongInput());
        expect(initial.status).toBe('PROPOSED');
        const draft = initial.proposal!;
        const rules = makeBaseAccount();

        // Tightening stop from 69,500 to 69,750 increases quantity and net R:R
        const tighter = recalculateDraftForDraggedStop(draft, 69_750, rules);
        expect(tighter.valid).toBe(true);
        expect(tighter.errorCode).toBeNull();
        expect(tighter.draft!.stopPrice).toBe(69_750);
        expect(tighter.draft!.quantityBtc).toBeGreaterThan(draft.quantityBtc);
        expect(tighter.draft!.netRewardToRisk).toBeGreaterThan(draft.netRewardToRisk);
        expect(tighter.draft!.estimatedLossAtStopUsd).toBeLessThanOrEqual(25);

        // Widening stop from 69,500 to 69,000 decreases quantity and net R:R
        const wider = recalculateDraftForDraggedStop(draft, 69_000, rules);
        expect(wider.valid).toBe(true);
        expect(wider.draft!.quantityBtc).toBeLessThan(draft.quantityBtc);
        expect(wider.draft!.netRewardToRisk).toBeLessThan(draft.netRewardToRisk);

        // Very tight stop gets capped by maxLeverage (with 2x leverage -> $20,000 max notional)
        const levRules = makeBaseAccount({ maxLeverage: 2 });
        const capped = recalculateDraftForDraggedStop(draft, 69_995, levRules);
        expect(capped.valid).toBe(true);
        expect(capped.draft!.limitedBy).toBe('leverage');
        expect(capped.draft!.notionalEntryUsd).toBeLessThanOrEqual(levRules.equityUsd * levRules.maxLeverage + 1e-6);

        // Large risk budget on tight stop gets capped by maxQuantity
        const maxQtyDraft = { ...draft, maxQuantity: 0.1 };
        const maxQtyCapped = recalculateDraftForDraggedStop(maxQtyDraft, 69_995, rules);
        expect(maxQtyCapped.valid).toBe(true);
        expect(maxQtyCapped.draft!.limitedBy).toBe('maximum-quantity');
        expect(maxQtyCapped.draft!.quantityBtc).toBeCloseTo(0.1, 8);

        // Zero stop distance blocked
        const zeroDist = recalculateDraftForDraggedStop(draft, 70_000, rules);
        expect(zeroDist.valid).toBe(false);
        expect(zeroDist.errorCode).toBe('ZERO_STOP_DISTANCE');
        expect(zeroDist.draft).toBeNull();

        // Wrong side geometry blocked
        const wrongSide = recalculateDraftForDraggedStop(draft, 70_100, rules);
        expect(wrongSide.valid).toBe(false);
        expect(wrongSide.errorCode).toBe('INVALID_SIDE_GEOMETRY');

        // Breached daily loss limit blocked
        const dailyBreached = recalculateDraftForDraggedStop(
            draft,
            69_600,
            makeBaseAccount({ dailyLossLimitUsd: 200, realizedPnlTodayUsd: -210 }),
        );
        expect(dailyBreached.valid).toBe(false);
        expect(dailyBreached.errorCode).toBe('RISK_LIMIT_BREACHED');

        // Breached max drawdown blocked
        const ddBreached = recalculateDraftForDraggedStop(
            draft,
            69_600,
            makeBaseAccount({ maxDrawdownUsd: 500, currentDrawdownUsd: 520 }),
        );
        expect(ddBreached.valid).toBe(false);
        expect(ddBreached.errorCode).toBe('RISK_LIMIT_BREACHED');

        // Wide stop below min qty blocked
        const belowMin = recalculateDraftForDraggedStop(
            draft,
            10_000,
            makeBaseAccount({ equityUsd: 200, riskPercent: 0.25 }),
        );
        expect(belowMin.valid).toBe(false);
        expect(belowMin.errorCode).toBe('BELOW_MIN_QTY');
    });

    it('blocks unconfirmed submission and hard-locks live and auto-paper execution off', () => {
        const draft = proposeManualTradeDraft(makeLongInput()).proposal!;

        // Unconfirmed blocked
        const unconfirmed = confirmManualPaperDraft(draft, { userConfirmed: false });
        expect(unconfirmed.accepted).toBe(false);
        expect(unconfirmed.errorCode).toBe('EXPLICIT_CONFIRMATION_REQUIRED');
        expect(unconfirmed.payload).toBeNull();

        // Live execution hard-blocked even with userConfirmed: true
        const liveAttempt = confirmManualPaperDraft(draft, {
            userConfirmed: true,
            liveExecutionRequested: true,
        });
        expect(liveAttempt.accepted).toBe(false);
        expect(liveAttempt.errorCode).toBe('LIVE_EXECUTION_LOCKED_OFF');
        expect(liveAttempt.liveExecutionEnabled).toBe(false);

        // Auto-paper hard-blocked even with userConfirmed: true
        const autoAttempt = confirmManualPaperDraft(draft, {
            userConfirmed: true,
            autoPaperRequested: true,
        });
        expect(autoAttempt.accepted).toBe(false);
        expect(autoAttempt.errorCode).toBe('AUTO_PAPER_LOCKED_OFF');
        expect(autoAttempt.jevAutoPaperEnabled).toBe(false);

        // Expired draft blocked
        const expired = confirmManualPaperDraft(draft, {
            userConfirmed: true,
            confirmedAtMs: BASE_EXPIRY + 1000,
        });
        expect(expired.accepted).toBe(false);
        expect(expired.errorCode).toBe('DRAFT_EXPIRED');

        // Confirmed manual paper draft succeeds with exact paper-only scope and source
        const ok = confirmManualPaperDraft(draft, {
            userConfirmed: true,
            confirmedAtMs: BASE_TIME + 2_000,
            clientOrderId: 'cli-paper-001',
        });
        expect(ok.accepted).toBe(true);
        expect(ok.errorCode).toBeNull();
        expect(ok.payload).not.toBeNull();
        expect(ok.payload!.executionScope).toBe('PAPER_ACCOUNT');
        expect(ok.payload!.executionSource).toBe('JEV_APPROVED');
        expect(ok.payload!.executionMode).toBe('PAPER_MANUAL_ONLY');
        expect(ok.payload!.side).toBe('BUY');
        expect(ok.payload!.clientOrderId).toBe('cli-paper-001');
        expect(ok.payload!.liveExecutionEnabled).toBe(false);
        expect(ok.payload!.jevAutoPaperEnabled).toBe(false);
    });
});
