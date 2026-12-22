/**
 * Deterministic Manual Trade Proposal & Chart-Stop Recalculation Engine
 *
 * Implements LOOP.md tasks H.03 and H.04 as pure, deterministic, strictly causal,
 * Web-Worker-safe TypeScript (zero DOM / React / window / Node dependencies).
 *
 * Hard safety locks:
 * - LIVE_EXECUTION_ENABLED is permanently false.
 * - JEV_AUTO_PAPER_ENABLED is permanently false.
 * - Every proposal is PAPER_MANUAL_ONLY and requires explicit user confirmation.
 */

import type { JevStrategyState } from '../jev/jev-state-machine';
import {
    DEFAULT_PAPER_FEE_SCHEDULE,
    floorToLot,
    type PaperAccountScope,
    type PaperExecutionSource,
    type PaperFeeSchedule,
} from './paper-ledger';
import {
    calculatePositionRisk,
    type PositionRiskResult,
} from '../quant/position-risk';

export const TRADE_PROPOSAL_ENGINE_VERSION = 'H03-H04-PROPOSAL-v1' as const;
export const LIVE_EXECUTION_ENABLED = false as const;
export const JEV_AUTO_PAPER_ENABLED = false as const;

export type TradeDirection = 'LONG' | 'SHORT';
export type DraftOrderType = 'MARKET' | 'LIMIT' | 'STOP_MARKET';
export type ExecutionMode = 'PAPER_MANUAL_ONLY';

export type StopDragErrorCode =
    | 'ZERO_STOP_DISTANCE'
    | 'INVALID_SIDE_GEOMETRY'
    | 'RISK_LIMIT_BREACHED'
    | 'BELOW_MIN_QTY';

export type ConfirmDraftErrorCode =
    | 'LIVE_EXECUTION_LOCKED_OFF'
    | 'AUTO_PAPER_LOCKED_OFF'
    | 'EXPLICIT_CONFIRMATION_REQUIRED'
    | 'INVALID_DRAFT'
    | 'DRAFT_EXPIRED';

export interface ProposalAccountRules {
    equityUsd: number;
    /** Risk per trade as percentage of equity (e.g. 0.25 = 0.25%). */
    riskPercent?: number;
    /** Alternative fixed USD risk budget per trade. Used when riskPercent is undefined. */
    riskAmountUsd?: number;
    maxLeverage: number;
    dailyLossLimitUsd?: number;
    realizedPnlTodayUsd?: number;
    maxDrawdownUsd?: number;
    currentDrawdownUsd?: number;
    weeklyLossLocked?: boolean;
}

export interface ProposalInstrumentRules {
    quantityStep: number;
    minQuantity: number;
    maxQuantity?: number;
}

export interface ProposalCostRules {
    makerFeeRate?: number;
    takerFeeRate?: number;
    /** Adverse slippage rate on MARKET / STOP_MARKET entry (decimal, e.g. 0.0002 = 2 bps). */
    entrySlippageRate?: number;
    /** Adverse slippage rate on stop exit (decimal, e.g. 0.0002 = 2 bps). */
    stopSlippageRate?: number;
    /** Fee rate applied on target exit (defaults to makerFeeRate). */
    targetExitFeeRate?: number;
    /** Adverse slippage rate on target exit (defaults to 0 for passive limit target). */
    targetSlippageRate?: number;
}

export interface StructuralTargetInput {
    label?: string;
    price: number;
    closeFraction?: number;
}

export interface ProposalTargetLevel {
    label: string;
    price: number;
    closeFraction: number;
    distanceUsd: number;
    distancePercent: number;
    grossProfitUsd: number;
    estimatedExitFeeUsd: number;
    estimatedSlippageUsd: number;
    estimatedNetProfitUsd: number;
    netRewardToRisk: number;
}

export interface TradeProposalInput {
    proposalId?: string;
    symbol?: string;
    jevState: JevStrategyState;
    direction: TradeDirection;
    orderType: DraftOrderType;
    entryPrice: number;
    entryAreaLow?: number;
    entryAreaHigh?: number;
    structuralInvalidationPrice?: number;
    stopPrice: number;
    targets: StructuralTargetInput[];
    account: ProposalAccountRules;
    instrument?: Partial<ProposalInstrumentRules>;
    costs?: ProposalCostRules;
    nowMs: number;
    signalTimestampMs?: number;
    expiresAtMs: number;
    retestFailed?: boolean;
    expired?: boolean;
    conflictingRequiredInputs?: boolean;
    requiredFeedsHealthy?: boolean;
    evidenceSummary?: string[];
}

export interface TradeProposalDraft {
    engineVersion: typeof TRADE_PROPOSAL_ENGINE_VERSION;
    proposalId: string;
    symbol: string;
    jevState: 'ENTRY_CANDIDATE';
    direction: TradeDirection;
    orderType: DraftOrderType;
    entryPrice: number;
    entryAreaLow: number;
    entryAreaHigh: number;
    structuralInvalidationPrice: number;
    stopPrice: number;
    targets: ProposalTargetLevel[];
    quantityBtc: number;
    quantityStep: number;
    minQuantity: number;
    maxQuantity: number | null;
    limitedBy: 'risk' | 'leverage' | 'maximum-quantity';
    notionalEntryUsd: number;
    marginRequiredUsd: number;
    requestedRiskUsd: number;
    effectiveRiskUsd: number;
    remainingDailyLossUsd: number | null;
    remainingDrawdownUsd: number | null;
    entryFeeRate: number;
    stopExitFeeRate: number;
    entrySlippageRate: number;
    stopSlippageRate: number;
    targetExitFeeRate: number;
    targetSlippageRate: number;
    estimatedEntryFeeUsd: number;
    estimatedStopExitFeeUsd: number;
    estimatedSlippageUsd: number;
    estimatedLossAtStopUsd: number;
    netRewardToRisk: number;
    stopDistanceUsd: number;
    stopDistancePercent: number;
    evidenceSummary: string[];
    createdAtMs: number;
    expiresAtMs: number;
    executionMode: ExecutionMode;
    requiresExplicitConfirmation: true;
    liveExecutionEnabled: typeof LIVE_EXECUTION_ENABLED;
    jevAutoPaperEnabled: typeof JEV_AUTO_PAPER_ENABLED;
    riskCrossCheck: PositionRiskResult | null;
}

export interface TradeProposalResult {
    engineVersion: typeof TRADE_PROPOSAL_ENGINE_VERSION;
    status: 'PROPOSED' | 'SUPPRESSED';
    proposal: TradeProposalDraft | null;
    suppressionReasons: string[];
    liveExecutionEnabled: typeof LIVE_EXECUTION_ENABLED;
    jevAutoPaperEnabled: typeof JEV_AUTO_PAPER_ENABLED;
}

export interface StopDragRecalculationResult {
    valid: boolean;
    errorCode: StopDragErrorCode | null;
    reason: string | null;
    draft: TradeProposalDraft | null;
    liveExecutionEnabled: typeof LIVE_EXECUTION_ENABLED;
    jevAutoPaperEnabled: typeof JEV_AUTO_PAPER_ENABLED;
}

export interface ConfirmManualPaperOptions {
    userConfirmed: boolean;
    liveExecutionRequested?: boolean;
    autoPaperRequested?: boolean;
    confirmedAtMs?: number;
    clientOrderId?: string;
}

export interface ConfirmedPaperOrderPayload {
    engineVersion: typeof TRADE_PROPOSAL_ENGINE_VERSION;
    proposalId: string;
    clientOrderId: string;
    symbol: string;
    executionScope: Extract<PaperAccountScope, 'PAPER_ACCOUNT'>;
    executionSource: Extract<PaperExecutionSource, 'JEV_APPROVED'>;
    executionMode: ExecutionMode;
    direction: TradeDirection;
    side: 'BUY' | 'SELL';
    orderType: DraftOrderType;
    entryPrice: number;
    entryAreaLow: number;
    entryAreaHigh: number;
    structuralInvalidationPrice: number;
    stopPrice: number;
    targets: ProposalTargetLevel[];
    quantityBtc: number;
    estimatedEntryFeeUsd: number;
    estimatedStopExitFeeUsd: number;
    estimatedSlippageUsd: number;
    estimatedLossAtStopUsd: number;
    netRewardToRisk: number;
    userConfirmed: true;
    confirmedAtMs: number;
    liveExecutionEnabled: typeof LIVE_EXECUTION_ENABLED;
    jevAutoPaperEnabled: typeof JEV_AUTO_PAPER_ENABLED;
}

export interface ConfirmManualPaperResult {
    accepted: boolean;
    errorCode: ConfirmDraftErrorCode | null;
    reason: string | null;
    payload: ConfirmedPaperOrderPayload | null;
    liveExecutionEnabled: typeof LIVE_EXECUTION_ENABLED;
    jevAutoPaperEnabled: typeof JEV_AUTO_PAPER_ENABLED;
}

const EPSILON = 1e-12;
const MAX_FEE_RATE = 1;
const MAX_SLIPPAGE_RATE = 1;
const MAX_PERCENT_RISK = 100;
const MAX_LEVERAGE = 1_000;

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isPositiveFinite(value: unknown): value is number {
    return isFiniteNumber(value) && value > 0;
}

function resolveInstrumentRules(instrument?: Partial<ProposalInstrumentRules>): ProposalInstrumentRules {
    const schedule: PaperFeeSchedule = DEFAULT_PAPER_FEE_SCHEDULE;
    return {
        quantityStep: instrument?.quantityStep ?? schedule.lotStepBtc,
        minQuantity: instrument?.minQuantity ?? schedule.minLotBtc,
        maxQuantity: instrument?.maxQuantity,
    };
}

interface ResolvedCostRates {
    entryFeeRate: number;
    stopExitFeeRate: number;
    entrySlippageRate: number;
    stopSlippageRate: number;
    targetExitFeeRate: number;
    targetSlippageRate: number;
}

function resolveCostRates(orderType: DraftOrderType, costs?: ProposalCostRules): ResolvedCostRates {
    const schedule = DEFAULT_PAPER_FEE_SCHEDULE;
    const makerFeeRate = costs?.makerFeeRate ?? schedule.makerFeeRate;
    const takerFeeRate = costs?.takerFeeRate ?? schedule.takerFeeRate;
    const stopSlippageRate = costs?.stopSlippageRate ?? schedule.stopSlippageRate;
    const isMakerEntry = orderType === 'LIMIT';

    return {
        entryFeeRate: isMakerEntry ? makerFeeRate : takerFeeRate,
        stopExitFeeRate: takerFeeRate,
        entrySlippageRate: isMakerEntry ? 0 : (costs?.entrySlippageRate ?? stopSlippageRate),
        stopSlippageRate,
        targetExitFeeRate: costs?.targetExitFeeRate ?? makerFeeRate,
        targetSlippageRate: costs?.targetSlippageRate ?? 0,
    };
}

function areCostRatesValid(rates: ResolvedCostRates): boolean {
    const all = [
        rates.entryFeeRate,
        rates.stopExitFeeRate,
        rates.entrySlippageRate,
        rates.stopSlippageRate,
        rates.targetExitFeeRate,
        rates.targetSlippageRate,
    ];
    return all.every((r) => isFiniteNumber(r) && r >= 0 && r <= MAX_FEE_RATE && r <= MAX_SLIPPAGE_RATE);
}

function areInstrumentRulesValid(rules: ProposalInstrumentRules): boolean {
    if (!isPositiveFinite(rules.quantityStep) || !isPositiveFinite(rules.minQuantity)) {
        return false;
    }
    if (rules.maxQuantity !== undefined) {
        if (!isPositiveFinite(rules.maxQuantity) || rules.maxQuantity < rules.minQuantity) {
            return false;
        }
    }
    return true;
}

interface RiskBudgetEvaluation {
    valid: boolean;
    requestedRiskUsd: number;
    remainingDailyLossUsd: number | null;
    remainingDrawdownUsd: number | null;
    effectiveRiskUsd: number;
    dailyLossExhausted: boolean;
    drawdownExhausted: boolean;
    weeklyLossLocked: boolean;
}

function evaluateRiskBudget(account: ProposalAccountRules): RiskBudgetEvaluation {
    const invalid: RiskBudgetEvaluation = {
        valid: false,
        requestedRiskUsd: 0,
        remainingDailyLossUsd: null,
        remainingDrawdownUsd: null,
        effectiveRiskUsd: 0,
        dailyLossExhausted: false,
        drawdownExhausted: false,
        weeklyLossLocked: Boolean(account?.weeklyLossLocked),
    };

    if (!account || !isPositiveFinite(account.equityUsd)) {
        return invalid;
    }
    if (!isPositiveFinite(account.maxLeverage) || account.maxLeverage > MAX_LEVERAGE) {
        return invalid;
    }

    let requestedRiskUsd: number;
    if (account.riskPercent !== undefined) {
        if (!isPositiveFinite(account.riskPercent) || account.riskPercent > MAX_PERCENT_RISK) {
            return invalid;
        }
        requestedRiskUsd = account.equityUsd * (account.riskPercent / 100);
    } else if (account.riskAmountUsd !== undefined) {
        if (!isPositiveFinite(account.riskAmountUsd)) {
            return invalid;
        }
        requestedRiskUsd = account.riskAmountUsd;
    } else {
        return invalid;
    }

    if (!isPositiveFinite(requestedRiskUsd)) {
        return invalid;
    }

    const realizedPnlTodayUsd = account.realizedPnlTodayUsd ?? 0;
    const currentDrawdownUsd = account.currentDrawdownUsd ?? 0;
    if (!isFiniteNumber(realizedPnlTodayUsd) || !isFiniteNumber(currentDrawdownUsd) || currentDrawdownUsd < 0) {
        return invalid;
    }

    if (account.dailyLossLimitUsd !== undefined && (!isFiniteNumber(account.dailyLossLimitUsd) || account.dailyLossLimitUsd < 0)) {
        return invalid;
    }
    if (account.maxDrawdownUsd !== undefined && (!isFiniteNumber(account.maxDrawdownUsd) || account.maxDrawdownUsd < 0)) {
        return invalid;
    }

    const remainingDailyLossUsd = account.dailyLossLimitUsd === undefined
        ? null
        : Math.max(0, account.dailyLossLimitUsd - Math.max(0, -realizedPnlTodayUsd));
    const remainingDrawdownUsd = account.maxDrawdownUsd === undefined
        ? null
        : Math.max(0, account.maxDrawdownUsd - currentDrawdownUsd);

    const dailyLossExhausted = remainingDailyLossUsd !== null && remainingDailyLossUsd <= 0;
    const drawdownExhausted = remainingDrawdownUsd !== null && remainingDrawdownUsd <= 0;

    const effectiveRiskUsd = Math.min(
        requestedRiskUsd,
        remainingDailyLossUsd ?? Number.POSITIVE_INFINITY,
        remainingDrawdownUsd ?? Number.POSITIVE_INFINITY,
    );

    if (!isFiniteNumber(effectiveRiskUsd)) {
        return invalid;
    }

    return {
        valid: true,
        requestedRiskUsd,
        remainingDailyLossUsd,
        remainingDrawdownUsd,
        effectiveRiskUsd,
        dailyLossExhausted,
        drawdownExhausted,
        weeklyLossLocked: Boolean(account.weeklyLossLocked),
    };
}

function isStopGeometryValid(direction: TradeDirection, entryPrice: number, stopPrice: number): {
    valid: boolean;
    errorCode: 'ZERO_STOP_DISTANCE' | 'INVALID_SIDE_GEOMETRY' | null;
} {
    if (!isPositiveFinite(entryPrice) || !isPositiveFinite(stopPrice)) {
        return { valid: false, errorCode: 'INVALID_SIDE_GEOMETRY' };
    }
    if (Math.abs(entryPrice - stopPrice) <= EPSILON) {
        return { valid: false, errorCode: 'ZERO_STOP_DISTANCE' };
    }
    if (direction === 'LONG' && stopPrice < entryPrice) {
        return { valid: true, errorCode: null };
    }
    if (direction === 'SHORT' && stopPrice > entryPrice) {
        return { valid: true, errorCode: null };
    }
    return { valid: false, errorCode: 'INVALID_SIDE_GEOMETRY' };
}

function computeTargetLevels(params: {
    direction: TradeDirection;
    entryPrice: number;
    stopPrice: number;
    quantityBtc: number;
    totalLossPerBtc: number;
    rates: ResolvedCostRates;
    rawTargets: StructuralTargetInput[];
}): ProposalTargetLevel[] {
    const { direction, entryPrice, quantityBtc, totalLossPerBtc, rates, rawTargets } = params;
    const entryFeePerBtc = entryPrice * rates.entryFeeRate;
    const entrySlippagePerBtc = entryPrice * rates.entrySlippageRate;

    const levels: ProposalTargetLevel[] = [];
    for (let i = 0; i < rawTargets.length; i += 1) {
        const target = rawTargets[i];
        if (!target || !isPositiveFinite(target.price)) {
            continue;
        }
        const isProfitSide = direction === 'LONG'
            ? target.price > entryPrice
            : target.price < entryPrice;
        if (!isProfitSide) {
            continue;
        }

        const closeFraction = isFiniteNumber(target.closeFraction)
            ? Math.min(1, Math.max(0, target.closeFraction))
            : (i === rawTargets.length - 1 ? 1 : 0);

        const distanceUsd = Math.abs(target.price - entryPrice);
        const distancePercent = (distanceUsd / entryPrice) * 100;
        const grossProfitUsd = distanceUsd * quantityBtc;
        const exitFeePerBtc = target.price * rates.targetExitFeeRate;
        const exitSlippagePerBtc = target.price * rates.targetSlippageRate;
        const estimatedExitFeeUsd = exitFeePerBtc * quantityBtc;
        const estimatedSlippageUsd = (entrySlippagePerBtc + exitSlippagePerBtc) * quantityBtc;
        const netProfitPerBtc = distanceUsd - entryFeePerBtc - entrySlippagePerBtc - exitFeePerBtc - exitSlippagePerBtc;
        const estimatedNetProfitUsd = netProfitPerBtc * quantityBtc;
        const netRewardToRisk = totalLossPerBtc > 0 ? netProfitPerBtc / totalLossPerBtc : 0;

        levels.push({
            label: target.label?.trim() || `T${i + 1}`,
            price: target.price,
            closeFraction,
            distanceUsd,
            distancePercent,
            grossProfitUsd,
            estimatedExitFeeUsd,
            estimatedSlippageUsd,
            estimatedNetProfitUsd,
            netRewardToRisk,
        });
    }

    return levels;
}

function buildSizingAndDraft(params: {
    proposalId: string;
    symbol: string;
    direction: TradeDirection;
    orderType: DraftOrderType;
    entryPrice: number;
    entryAreaLow: number;
    entryAreaHigh: number;
    structuralInvalidationPrice: number;
    stopPrice: number;
    rawTargets: StructuralTargetInput[];
    account: ProposalAccountRules;
    budget: RiskBudgetEvaluation;
    instrument: ProposalInstrumentRules;
    rates: ResolvedCostRates;
    evidenceSummary: string[];
    createdAtMs: number;
    expiresAtMs: number;
}): { ok: true; draft: TradeProposalDraft } | { ok: false; errorCode: StopDragErrorCode; reason: string } {
    const {
        proposalId,
        symbol,
        direction,
        orderType,
        entryPrice,
        entryAreaLow,
        entryAreaHigh,
        structuralInvalidationPrice,
        stopPrice,
        rawTargets,
        account,
        budget,
        instrument,
        rates,
        evidenceSummary,
        createdAtMs,
        expiresAtMs,
    } = params;

    const geometry = isStopGeometryValid(direction, entryPrice, stopPrice);
    if (!geometry.valid) {
        return {
            ok: false,
            errorCode: geometry.errorCode ?? 'INVALID_SIDE_GEOMETRY',
            reason: geometry.errorCode === 'ZERO_STOP_DISTANCE'
                ? 'Stop price must be strictly distinct from entry price.'
                : `${direction} stop price (${stopPrice}) violates side geometry for entry (${entryPrice}).`,
        };
    }

    if (budget.weeklyLossLocked || budget.dailyLossExhausted || budget.drawdownExhausted || budget.effectiveRiskUsd <= 0) {
        const reason = budget.weeklyLossLocked
            ? 'Weekly loss lock is active.'
            : budget.dailyLossExhausted
                ? 'Daily loss limit is exhausted or breached.'
                : budget.drawdownExhausted
                    ? 'Maximum drawdown limit is exhausted or breached.'
                    : 'Effective risk budget is non-positive.';
        return { ok: false, errorCode: 'RISK_LIMIT_BREACHED', reason };
    }

    const stopDistanceUsd = Math.abs(entryPrice - stopPrice);
    const entryFeePerBtc = entryPrice * rates.entryFeeRate;
    const entrySlippagePerBtc = entryPrice * rates.entrySlippageRate;
    const stopExitFeePerBtc = stopPrice * rates.stopExitFeeRate;
    const stopSlippagePerBtc = stopPrice * rates.stopSlippageRate;
    const totalLossPerBtc = stopDistanceUsd + entryFeePerBtc + entrySlippagePerBtc + stopExitFeePerBtc + stopSlippagePerBtc;

    if (!isPositiveFinite(totalLossPerBtc)) {
        return {
            ok: false,
            errorCode: 'INVALID_SIDE_GEOMETRY',
            reason: 'Computed per-BTC stop loss is non-finite or non-positive.',
        };
    }

    const riskQtyBtc = budget.effectiveRiskUsd / totalLossPerBtc;
    const leverageQtyBtc = (account.equityUsd * account.maxLeverage) / entryPrice;
    const maxQtyCap = instrument.maxQuantity ?? Number.POSITIVE_INFINITY;
    const rawQtyBtc = Math.min(riskQtyBtc, leverageQtyBtc, maxQtyCap);
    const quantityBtc = floorToLot(rawQtyBtc, instrument.quantityStep);

    let limitedBy: 'risk' | 'leverage' | 'maximum-quantity' = 'risk';
    if (leverageQtyBtc <= riskQtyBtc && leverageQtyBtc <= maxQtyCap) {
        limitedBy = 'leverage';
    } else if (instrument.maxQuantity !== undefined && instrument.maxQuantity <= riskQtyBtc && instrument.maxQuantity <= leverageQtyBtc) {
        limitedBy = 'maximum-quantity';
    }

    if (!isFiniteNumber(quantityBtc) || quantityBtc <= 0 || quantityBtc < instrument.minQuantity) {
        return {
            ok: false,
            errorCode: 'BELOW_MIN_QTY',
            reason: `Risk-sized quantity (${quantityBtc}) is below minimum instrument quantity (${instrument.minQuantity}).`,
        };
    }

    const notionalEntryUsd = quantityBtc * entryPrice;
    const marginRequiredUsd = notionalEntryUsd / account.maxLeverage;
    const estimatedEntryFeeUsd = quantityBtc * entryFeePerBtc;
    const estimatedStopExitFeeUsd = quantityBtc * stopExitFeePerBtc;
    const estimatedSlippageUsd = quantityBtc * (entrySlippagePerBtc + stopSlippagePerBtc);
    const estimatedLossAtStopUsd = quantityBtc * totalLossPerBtc;

    const targets = computeTargetLevels({
        direction,
        entryPrice,
        stopPrice,
        quantityBtc,
        totalLossPerBtc,
        rates,
        rawTargets,
    });

    const primaryTarget = targets[targets.length - 1] ?? null;
    const netRewardToRisk = primaryTarget ? primaryTarget.netRewardToRisk : 0;

    // Cross-check account/risk/leverage guards using shared position-risk utility.
    const riskCrossCheck = primaryTarget
        ? calculatePositionRisk({
            side: direction === 'LONG' ? 'long' : 'short',
            account: {
                equityUsd: account.equityUsd,
                risk: account.riskPercent !== undefined
                    ? { mode: 'percent', value: account.riskPercent }
                    : { mode: 'amount', value: budget.requestedRiskUsd },
                leverage: account.maxLeverage,
                dailyLossLimitUsd: account.dailyLossLimitUsd,
                realizedPnlTodayUsd: account.realizedPnlTodayUsd,
                maxDrawdownUsd: account.maxDrawdownUsd,
                currentDrawdownUsd: account.currentDrawdownUsd,
            },
            instrument: {
                entryPrice,
                stopPrice,
                targetPrice: primaryTarget.price,
                pointValueUsdPerPriceUnit: 1,
                lotSize: 1,
                quantityStep: instrument.quantityStep,
                minimumQuantity: instrument.minQuantity,
                maximumQuantity: instrument.maxQuantity,
            },
            costs: {
                entryFeeRate: rates.entryFeeRate,
                exitFeeRate: rates.stopExitFeeRate,
                slippageBpsPerSide: rates.stopSlippageRate * 10_000,
            },
        })
        : null;

    const draft: TradeProposalDraft = {
        engineVersion: TRADE_PROPOSAL_ENGINE_VERSION,
        proposalId,
        symbol,
        jevState: 'ENTRY_CANDIDATE',
        direction,
        orderType,
        entryPrice,
        entryAreaLow,
        entryAreaHigh,
        structuralInvalidationPrice,
        stopPrice,
        targets,
        quantityBtc,
        quantityStep: instrument.quantityStep,
        minQuantity: instrument.minQuantity,
        maxQuantity: instrument.maxQuantity ?? null,
        limitedBy,
        notionalEntryUsd,
        marginRequiredUsd,
        requestedRiskUsd: budget.requestedRiskUsd,
        effectiveRiskUsd: budget.effectiveRiskUsd,
        remainingDailyLossUsd: budget.remainingDailyLossUsd,
        remainingDrawdownUsd: budget.remainingDrawdownUsd,
        entryFeeRate: rates.entryFeeRate,
        stopExitFeeRate: rates.stopExitFeeRate,
        entrySlippageRate: rates.entrySlippageRate,
        stopSlippageRate: rates.stopSlippageRate,
        targetExitFeeRate: rates.targetExitFeeRate,
        targetSlippageRate: rates.targetSlippageRate,
        estimatedEntryFeeUsd,
        estimatedStopExitFeeUsd,
        estimatedSlippageUsd,
        estimatedLossAtStopUsd,
        netRewardToRisk,
        stopDistanceUsd,
        stopDistancePercent: (stopDistanceUsd / entryPrice) * 100,
        evidenceSummary: [...evidenceSummary],
        createdAtMs,
        expiresAtMs,
        executionMode: 'PAPER_MANUAL_ONLY',
        requiresExplicitConfirmation: true,
        liveExecutionEnabled: LIVE_EXECUTION_ENABLED,
        jevAutoPaperEnabled: JEV_AUTO_PAPER_ENABLED,
        riskCrossCheck,
    };

    return { ok: true, draft };
}

function suppressed(reasons: string[]): TradeProposalResult {
    return {
        engineVersion: TRADE_PROPOSAL_ENGINE_VERSION,
        status: 'SUPPRESSED',
        proposal: null,
        suppressionReasons: reasons,
        liveExecutionEnabled: LIVE_EXECUTION_ENABLED,
        jevAutoPaperEnabled: JEV_AUTO_PAPER_ENABLED,
    };
}

/**
 * Generates a manual, paper-only trade proposal draft strictly for qualified
 * ENTRY_CANDIDATE setups. Collects all suppression reasons when disqualified.
 */
export function proposeManualTradeDraft(input: TradeProposalInput): TradeProposalResult {
    const reasons: string[] = [];

    if (!input || typeof input !== 'object') {
        return suppressed(['INVALID_INPUT']);
    }

    if (input.jevState !== 'ENTRY_CANDIDATE') {
        reasons.push(`JEV_STATE_NOT_ENTRY_CANDIDATE:${input.jevState}`);
    }
    if (input.retestFailed === true) {
        reasons.push('RETEST_FAILED');
    }
    if (input.conflictingRequiredInputs === true) {
        reasons.push('CONFLICTING_REQUIRED_INPUTS');
    }
    if (input.requiredFeedsHealthy === false) {
        reasons.push('REQUIRED_FEEDS_UNHEALTHY');
    }

    const validNow = isFiniteNumber(input.nowMs);
    const validExpiry = isFiniteNumber(input.expiresAtMs);
    if (!validNow || !validExpiry) {
        reasons.push('INVALID_TIMESTAMP');
    } else {
        if (input.signalTimestampMs !== undefined && (!isFiniteNumber(input.signalTimestampMs) || input.signalTimestampMs > input.nowMs)) {
            reasons.push('FUTURE_OR_INVALID_SIGNAL_TIMESTAMP');
        }
        if (input.expired === true || input.nowMs > input.expiresAtMs) {
            reasons.push('PROPOSAL_EXPIRED');
        }
    }
    if (input.expired === true && !reasons.includes('PROPOSAL_EXPIRED')) {
        reasons.push('PROPOSAL_EXPIRED');
    }

    if (input.direction !== 'LONG' && input.direction !== 'SHORT') {
        reasons.push('INVALID_DIRECTION');
    }
    if (input.orderType !== 'MARKET' && input.orderType !== 'LIMIT' && input.orderType !== 'STOP_MARKET') {
        reasons.push('INVALID_ORDER_TYPE');
    }

    const entryValid = isPositiveFinite(input.entryPrice);
    const stopValid = isPositiveFinite(input.stopPrice);
    if (!entryValid || !stopValid) {
        reasons.push('INVALID_PRICE_INPUT');
    } else if (input.direction === 'LONG' || input.direction === 'SHORT') {
        const geometry = isStopGeometryValid(input.direction, input.entryPrice, input.stopPrice);
        if (!geometry.valid) {
            reasons.push(geometry.errorCode ?? 'INVALID_SIDE_GEOMETRY');
        }
    }

    const entryAreaLow = input.entryAreaLow ?? input.entryPrice;
    const entryAreaHigh = input.entryAreaHigh ?? input.entryPrice;
    if (!isPositiveFinite(entryAreaLow) || !isPositiveFinite(entryAreaHigh) || entryAreaLow > entryAreaHigh) {
        reasons.push('INVALID_ENTRY_AREA');
    }

    const structuralInvalidationPrice = input.structuralInvalidationPrice ?? input.stopPrice;
    if (!isPositiveFinite(structuralInvalidationPrice)) {
        reasons.push('INVALID_STRUCTURAL_INVALIDATION');
    }

    const rawTargets = Array.isArray(input.targets) ? input.targets : [];
    const validTargetCount = entryValid && (input.direction === 'LONG' || input.direction === 'SHORT')
        ? rawTargets.filter((t) =>
            t && isPositiveFinite(t.price) && (input.direction === 'LONG' ? t.price > input.entryPrice : t.price < input.entryPrice),
        ).length
        : 0;
    if (validTargetCount === 0) {
        reasons.push('NO_VALID_TARGETS');
    }

    const budget = evaluateRiskBudget(input.account);
    if (!budget.valid) {
        reasons.push('INVALID_ACCOUNT_RULES');
    } else {
        if (budget.weeklyLossLocked) {
            reasons.push('WEEKLY_LOSS_LOCK_ACTIVE');
        }
        if (budget.dailyLossExhausted) {
            reasons.push('DAILY_LOSS_LIMIT_EXHAUSTED');
        }
        if (budget.drawdownExhausted) {
            reasons.push('MAX_DRAWDOWN_EXHAUSTED');
        }
    }

    const instrument = resolveInstrumentRules(input.instrument);
    if (!areInstrumentRulesValid(instrument)) {
        reasons.push('INVALID_INSTRUMENT_RULES');
    }

    const rates = resolveCostRates(input.orderType, input.costs);
    if (!areCostRatesValid(rates)) {
        reasons.push('INVALID_COST_RULES');
    }

    if (reasons.length > 0) {
        return suppressed(reasons);
    }

    const proposalId = input.proposalId?.trim() || `prop-${input.direction.toLowerCase()}-${input.nowMs}`;
    const symbol = input.symbol?.trim() || 'BTCUSDT';
    const evidenceSummary = Array.isArray(input.evidenceSummary)
        ? input.evidenceSummary.filter((s) => typeof s === 'string' && s.trim().length > 0)
        : [];

    const built = buildSizingAndDraft({
        proposalId,
        symbol,
        direction: input.direction,
        orderType: input.orderType,
        entryPrice: input.entryPrice,
        entryAreaLow,
        entryAreaHigh,
        structuralInvalidationPrice,
        stopPrice: input.stopPrice,
        rawTargets,
        account: input.account,
        budget,
        instrument,
        rates,
        evidenceSummary,
        createdAtMs: input.nowMs,
        expiresAtMs: input.expiresAtMs,
    });

    if (!built.ok) {
        return suppressed([built.errorCode === 'BELOW_MIN_QTY' ? 'QUANTITY_BELOW_MIN_QTY' : built.errorCode]);
    }

    return {
        engineVersion: TRADE_PROPOSAL_ENGINE_VERSION,
        status: 'PROPOSED',
        proposal: built.draft,
        suppressionReasons: [],
        liveExecutionEnabled: LIVE_EXECUTION_ENABLED,
        jevAutoPaperEnabled: JEV_AUTO_PAPER_ENABLED,
    };
}

/**
 * Pure chart stop-drag recalculator (H.04).
 * Recomputes risk-sized quantity, fees, slippage, loss at stop, and per-target net R:R
 * for a dragged stop price while enforcing instrument and loss-limit constraints.
 */
export function recalculateDraftForDraggedStop(
    draft: TradeProposalDraft,
    newStopPrice: number,
    accountRules: ProposalAccountRules,
): StopDragRecalculationResult {
    const fail = (errorCode: StopDragErrorCode, reason: string): StopDragRecalculationResult => ({
        valid: false,
        errorCode,
        reason,
        draft: null,
        liveExecutionEnabled: LIVE_EXECUTION_ENABLED,
        jevAutoPaperEnabled: JEV_AUTO_PAPER_ENABLED,
    });

    if (!draft || (draft.direction !== 'LONG' && draft.direction !== 'SHORT') || !isPositiveFinite(draft.entryPrice)) {
        return fail('INVALID_SIDE_GEOMETRY', 'Draft is missing valid direction or entry price.');
    }

    const geometry = isStopGeometryValid(draft.direction, draft.entryPrice, newStopPrice);
    if (!geometry.valid) {
        return fail(
            geometry.errorCode ?? 'INVALID_SIDE_GEOMETRY',
            geometry.errorCode === 'ZERO_STOP_DISTANCE'
                ? 'Stop price cannot equal entry price (zero stop distance).'
                : `Dragged stop (${newStopPrice}) is invalid for ${draft.direction} entry (${draft.entryPrice}).`,
        );
    }

    const budget = evaluateRiskBudget(accountRules);
    if (!budget.valid || budget.weeklyLossLocked || budget.dailyLossExhausted || budget.drawdownExhausted || budget.effectiveRiskUsd <= 0) {
        const reason = !budget.valid
            ? 'Account risk rules are invalid or non-finite.'
            : budget.weeklyLossLocked
                ? 'Weekly loss lock is active.'
                : budget.dailyLossExhausted
                    ? 'Daily loss limit is exhausted or breached.'
                    : 'Maximum drawdown limit is exhausted or breached.';
        return fail('RISK_LIMIT_BREACHED', reason);
    }

    const instrument: ProposalInstrumentRules = {
        quantityStep: draft.quantityStep,
        minQuantity: draft.minQuantity,
        maxQuantity: draft.maxQuantity ?? undefined,
    };
    if (!areInstrumentRulesValid(instrument)) {
        return fail('BELOW_MIN_QTY', 'Draft instrument constraints are invalid.');
    }

    const rates: ResolvedCostRates = {
        entryFeeRate: draft.entryFeeRate,
        stopExitFeeRate: draft.stopExitFeeRate,
        entrySlippageRate: draft.entrySlippageRate,
        stopSlippageRate: draft.stopSlippageRate,
        targetExitFeeRate: draft.targetExitFeeRate,
        targetSlippageRate: draft.targetSlippageRate,
    };
    if (!areCostRatesValid(rates)) {
        return fail('RISK_LIMIT_BREACHED', 'Draft cost rates are invalid.');
    }

    const rawTargets: StructuralTargetInput[] = draft.targets.map((t) => ({
        label: t.label,
        price: t.price,
        closeFraction: t.closeFraction,
    }));

    const built = buildSizingAndDraft({
        proposalId: draft.proposalId,
        symbol: draft.symbol,
        direction: draft.direction,
        orderType: draft.orderType,
        entryPrice: draft.entryPrice,
        entryAreaLow: draft.entryAreaLow,
        entryAreaHigh: draft.entryAreaHigh,
        structuralInvalidationPrice: draft.structuralInvalidationPrice,
        stopPrice: newStopPrice,
        rawTargets,
        account: accountRules,
        budget,
        instrument,
        rates,
        evidenceSummary: draft.evidenceSummary,
        createdAtMs: draft.createdAtMs,
        expiresAtMs: draft.expiresAtMs,
    });

    if (!built.ok) {
        return fail(built.errorCode, built.reason);
    }

    return {
        valid: true,
        errorCode: null,
        reason: null,
        draft: built.draft,
        liveExecutionEnabled: LIVE_EXECUTION_ENABLED,
        jevAutoPaperEnabled: JEV_AUTO_PAPER_ENABLED,
    };
}

/**
 * Enforces explicit human confirmation and hard-locks live and auto-paper execution off.
 * Returns a ready-to-submit simulated paper order payload only for PAPER_ACCOUNT / JEV_APPROVED.
 */
export function confirmManualPaperDraft(
    draft: TradeProposalDraft | null | undefined,
    options: ConfirmManualPaperOptions,
): ConfirmManualPaperResult {
    const reject = (errorCode: ConfirmDraftErrorCode, reason: string): ConfirmManualPaperResult => ({
        accepted: false,
        errorCode,
        reason,
        payload: null,
        liveExecutionEnabled: LIVE_EXECUTION_ENABLED,
        jevAutoPaperEnabled: JEV_AUTO_PAPER_ENABLED,
    });

    if (options?.liveExecutionRequested === true) {
        return reject(
            'LIVE_EXECUTION_LOCKED_OFF',
            'Live execution is permanently locked off. Only manual simulated paper orders are permitted.',
        );
    }

    if (options?.autoPaperRequested === true) {
        return reject(
            'AUTO_PAPER_LOCKED_OFF',
            'JEV auto-paper execution is permanently locked off. Explicit manual confirmation is required.',
        );
    }

    if (options?.userConfirmed !== true) {
        return reject(
            'EXPLICIT_CONFIRMATION_REQUIRED',
            'Simulated paper order submission requires explicit user confirmation (userConfirmed === true).',
        );
    }

    if (
        !draft
        || draft.executionMode !== 'PAPER_MANUAL_ONLY'
        || !isPositiveFinite(draft.entryPrice)
        || !isPositiveFinite(draft.stopPrice)
        || !isPositiveFinite(draft.quantityBtc)
        || draft.quantityBtc < draft.minQuantity
        || !isStopGeometryValid(draft.direction, draft.entryPrice, draft.stopPrice).valid
    ) {
        return reject(
            'INVALID_DRAFT',
            'Trade proposal draft is missing, malformed, or violates execution safety constraints.',
        );
    }

    const confirmedAtMs = options.confirmedAtMs ?? draft.createdAtMs;
    if (!isFiniteNumber(confirmedAtMs)) {
        return reject('INVALID_DRAFT', 'Confirmation timestamp is non-finite.');
    }
    if (confirmedAtMs > draft.expiresAtMs) {
        return reject(
            'DRAFT_EXPIRED',
            'Trade proposal draft has expired before confirmation.',
        );
    }

    const clientOrderId = options.clientOrderId?.trim() || `paper-${draft.proposalId}-${confirmedAtMs}`;

    const payload: ConfirmedPaperOrderPayload = {
        engineVersion: TRADE_PROPOSAL_ENGINE_VERSION,
        proposalId: draft.proposalId,
        clientOrderId,
        symbol: draft.symbol,
        executionScope: 'PAPER_ACCOUNT',
        executionSource: 'JEV_APPROVED',
        executionMode: 'PAPER_MANUAL_ONLY',
        direction: draft.direction,
        side: draft.direction === 'LONG' ? 'BUY' : 'SELL',
        orderType: draft.orderType,
        entryPrice: draft.entryPrice,
        entryAreaLow: draft.entryAreaLow,
        entryAreaHigh: draft.entryAreaHigh,
        structuralInvalidationPrice: draft.structuralInvalidationPrice,
        stopPrice: draft.stopPrice,
        targets: draft.targets.map((t) => ({ ...t })),
        quantityBtc: draft.quantityBtc,
        estimatedEntryFeeUsd: draft.estimatedEntryFeeUsd,
        estimatedStopExitFeeUsd: draft.estimatedStopExitFeeUsd,
        estimatedSlippageUsd: draft.estimatedSlippageUsd,
        estimatedLossAtStopUsd: draft.estimatedLossAtStopUsd,
        netRewardToRisk: draft.netRewardToRisk,
        userConfirmed: true,
        confirmedAtMs,
        liveExecutionEnabled: LIVE_EXECUTION_ENABLED,
        jevAutoPaperEnabled: JEV_AUTO_PAPER_ENABLED,
    };

    return {
        accepted: true,
        errorCode: null,
        reason: null,
        payload,
        liveExecutionEnabled: LIVE_EXECUTION_ENABLED,
        jevAutoPaperEnabled: JEV_AUTO_PAPER_ENABLED,
    };
}
