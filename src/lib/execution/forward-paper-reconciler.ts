/**
 * Append-Only Forward Paper Observation Log & Reconciler
 *
 * Implements LOOP.md task H.05 as pure, deterministic, Web-Worker-safe TypeScript.
 * Reconciles proposals issued, manual user decisions (ACCEPTED | REJECTED | EXPIRED),
 * idempotent simulated fills (deduplicated by fillId), fees, slippage, funding,
 * and realized journal outcomes (pnlUsd, realizedR).
 *
 * Cost sign conventions:
 * - feeUsd >= 0: execution fee paid (reduces net PnL).
 * - slippageUsd >= 0: adverse slippage cost paid (reduces net PnL when mode is SEPARATE_COST).
 * - fundingUsd: funding paid (positive reduces net PnL; negative is funding received credit).
 * - Net PnL (SEPARATE_COST): grossPnlFromFills - fees - slippage - funding.
 * - Net PnL (EMBEDDED_IN_FILL_PRICE): grossPnlFromFills - fees - funding.
 *
 * Hard safety locks:
 * - liveExecutionEnabled is permanently false on every snapshot.
 * - jevAutoPaperEnabled is permanently false on every snapshot.
 * - Any record attempting live or auto-paper execution flags an invariant violation
 *   (and throws ForwardPaperInvariantError when throwOnInvariantViolation is true).
 */

import {
    JEV_AUTO_PAPER_ENABLED,
    LIVE_EXECUTION_ENABLED,
    type DraftOrderType,
    type TradeDirection,
} from './trade-proposal-engine';

export const FORWARD_PAPER_RECONCILER_VERSION = 'H05-FORWARD-PAPER-v1' as const;

export type ManualProposalDecision = 'ACCEPTED' | 'REJECTED' | 'EXPIRED';
export type SlippageAccountingMode = 'SEPARATE_COST' | 'EMBEDDED_IN_FILL_PRICE';

export type InvariantViolationCode =
    | 'LIVE_EXECUTION_ATTEMPTED'
    | 'AUTO_PAPER_ATTEMPTED'
    | 'INVALID_EXECUTION_SCOPE'
    | 'AUTO_PAPER_SOURCE_FORBIDDEN';

export interface ForwardPaperInvariantViolation {
    eventId: string;
    code: InvariantViolationCode;
    message: string;
}

export class ForwardPaperInvariantError extends Error {
    public readonly violations: ForwardPaperInvariantViolation[];

    constructor(violations: ForwardPaperInvariantViolation[]) {
        super(`Forward paper invariant violation: ${violations.map((v) => v.code).join(', ')}`);
        this.name = 'ForwardPaperInvariantError';
        this.violations = violations;
    }
}

interface BaseForwardPaperEvent {
    eventId: string;
    timestampMs: number;
    executionScope?: string;
    executionSource?: string;
    liveExecutionRequested?: boolean;
    autoPaperRequested?: boolean;
}

export interface ProposalIssuedEvent extends BaseForwardPaperEvent {
    type: 'PROPOSAL_ISSUED';
    proposalId: string;
    direction: TradeDirection;
    orderType: DraftOrderType;
    entryPrice: number;
    stopPrice: number;
    quantityBtc: number;
}

export interface ProposalDecisionEvent extends BaseForwardPaperEvent {
    type: 'DECISION';
    proposalId: string;
    decision: ManualProposalDecision;
    reason?: string;
}

export interface SimulatedFillEvent extends BaseForwardPaperEvent {
    type: 'FILL';
    fillId: string;
    proposalId: string;
    tradeId: string;
    side: 'BUY' | 'SELL';
    role: 'ENTRY' | 'EXIT';
    quantityBtc: number;
    price: number;
    feeUsd: number;
    slippageUsd: number;
    /** Optional funding cost settled at fill time (positive = paid, negative = received). */
    fundingUsd?: number;
}

export interface FundingSettlementEvent extends BaseForwardPaperEvent {
    type: 'FUNDING';
    tradeId: string;
    proposalId?: string;
    /** Positive = funding paid (cost); negative = funding received (credit). */
    fundingUsd: number;
}

export interface JournalOutcomeEvent extends BaseForwardPaperEvent {
    type: 'JOURNAL_OUTCOME';
    tradeId: string;
    proposalId: string;
    direction: TradeDirection;
    quantityBtc: number;
    entryPrice: number;
    exitPrice: number;
    grossPnlUsd?: number;
    feesUsd: number;
    slippageUsd: number;
    fundingUsd: number;
    initialRiskUsd: number;
    pnlUsd: number;
    realizedR: number;
}

export type ForwardPaperEvent =
    | ProposalIssuedEvent
    | ProposalDecisionEvent
    | SimulatedFillEvent
    | FundingSettlementEvent
    | JournalOutcomeEvent;

export interface ReconcileOptions {
    toleranceUsd?: number;
    slippageMode?: SlippageAccountingMode;
    asOfMs?: number;
    throwOnInvariantViolation?: boolean;
}

export interface TradeReconciliationRecord {
    tradeId: string;
    proposalId: string;
    uniqueFillCount: number;
    computedGrossPnlUsd: number;
    computedFeesUsd: number;
    computedSlippageUsd: number;
    computedFundingUsd: number;
    computedNetPnlUsd: number;
    computedRealizedR: number;
    reportedGrossPnlUsd: number | null;
    reportedFeesUsd: number;
    reportedSlippageUsd: number;
    reportedFundingUsd: number;
    reportedNetPnlUsd: number;
    reportedRealizedR: number;
    grossDiscrepancyUsd: number;
    feeDiscrepancyUsd: number;
    slippageDiscrepancyUsd: number;
    fundingDiscrepancyUsd: number;
    pnlDiscrepancyUsd: number;
    rDiscrepancy: number;
    maxDiscrepancyUsd: number;
    withinTolerance: boolean;
}

export interface ForwardPaperSummarySnapshot {
    reconcilerVersion: typeof FORWARD_PAPER_RECONCILER_VERSION;
    slippageMode: SlippageAccountingMode;
    toleranceUsd: number;
    eventCount: number;
    totalProposals: number;
    acceptedCount: number;
    rejectedCount: number;
    expiredCount: number;
    pendingCount: number;
    acceptanceRate: number | null;
    uniqueFillCount: number;
    duplicateFillsIgnored: number;
    ignoredFillIds: string[];
    duplicateEventsIgnored: number;
    invalidEventIds: string[];
    tradeCount: number;
    totalGrossPnlUsd: number;
    totalFeesUsd: number;
    totalSlippageUsd: number;
    totalFundingUsd: number;
    totalNetPnlUsd: number;
    totalRealizedR: number;
    avgRealizedR: number | null;
    maxDiscrepancyUsd: number;
    tradeReconciliations: TradeReconciliationRecord[];
    invariantViolations: ForwardPaperInvariantViolation[];
    reconciled: boolean;
    liveExecutionEnabled: typeof LIVE_EXECUTION_ENABLED;
    jevAutoPaperEnabled: typeof JEV_AUTO_PAPER_ENABLED;
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

function isPositiveFinite(value: unknown): value is number {
    return isFiniteNumber(value) && value > 0;
}

function isNonNegativeFinite(value: unknown): value is number {
    return isFiniteNumber(value) && value >= 0;
}

function checkEventInvariants(event: ForwardPaperEvent): ForwardPaperInvariantViolation[] {
    const violations: ForwardPaperInvariantViolation[] = [];
    const eventId = typeof event.eventId === 'string' ? event.eventId : 'UNKNOWN_EVENT';

    if (event.liveExecutionRequested === true) {
        violations.push({
            eventId,
            code: 'LIVE_EXECUTION_ATTEMPTED',
            message: `Event ${eventId} attempted live execution; live trading is locked off.`,
        });
    }
    if (event.autoPaperRequested === true) {
        violations.push({
            eventId,
            code: 'AUTO_PAPER_ATTEMPTED',
            message: `Event ${eventId} attempted JEV auto-paper execution; auto-paper is locked off.`,
        });
    }
    if (event.executionScope !== undefined && event.executionScope !== 'PAPER_ACCOUNT') {
        violations.push({
            eventId,
            code: 'INVALID_EXECUTION_SCOPE',
            message: `Event ${eventId} used forbidden executionScope "${event.executionScope}".`,
        });
    }
    if (event.executionSource === 'JEV_AUTO_PAPER') {
        violations.push({
            eventId,
            code: 'AUTO_PAPER_SOURCE_FORBIDDEN',
            message: `Event ${eventId} used forbidden executionSource "JEV_AUTO_PAPER".`,
        });
    }

    return violations;
}

function isEventStructurallyValid(event: ForwardPaperEvent, asOfMs?: number): boolean {
    if (!event || typeof event !== 'object') return false;
    if (typeof event.eventId !== 'string' || event.eventId.trim().length === 0) return false;
    if (!isFiniteNumber(event.timestampMs)) return false;
    if (asOfMs !== undefined && isFiniteNumber(asOfMs) && event.timestampMs > asOfMs) return false;

    switch (event.type) {
        case 'PROPOSAL_ISSUED':
            return (
                typeof event.proposalId === 'string'
                && event.proposalId.trim().length > 0
                && (event.direction === 'LONG' || event.direction === 'SHORT')
                && (event.orderType === 'MARKET' || event.orderType === 'LIMIT' || event.orderType === 'STOP_MARKET')
                && isPositiveFinite(event.entryPrice)
                && isPositiveFinite(event.stopPrice)
                && isPositiveFinite(event.quantityBtc)
            );
        case 'DECISION':
            return (
                typeof event.proposalId === 'string'
                && event.proposalId.trim().length > 0
                && (event.decision === 'ACCEPTED' || event.decision === 'REJECTED' || event.decision === 'EXPIRED')
            );
        case 'FILL':
            return (
                typeof event.fillId === 'string'
                && event.fillId.trim().length > 0
                && typeof event.proposalId === 'string'
                && event.proposalId.trim().length > 0
                && typeof event.tradeId === 'string'
                && event.tradeId.trim().length > 0
                && (event.side === 'BUY' || event.side === 'SELL')
                && (event.role === 'ENTRY' || event.role === 'EXIT')
                && isPositiveFinite(event.quantityBtc)
                && isPositiveFinite(event.price)
                && isNonNegativeFinite(event.feeUsd)
                && isNonNegativeFinite(event.slippageUsd)
                && (event.fundingUsd === undefined || isFiniteNumber(event.fundingUsd))
            );
        case 'FUNDING':
            return (
                typeof event.tradeId === 'string'
                && event.tradeId.trim().length > 0
                && isFiniteNumber(event.fundingUsd)
            );
        case 'JOURNAL_OUTCOME':
            return (
                typeof event.tradeId === 'string'
                && event.tradeId.trim().length > 0
                && typeof event.proposalId === 'string'
                && event.proposalId.trim().length > 0
                && (event.direction === 'LONG' || event.direction === 'SHORT')
                && isPositiveFinite(event.quantityBtc)
                && isPositiveFinite(event.entryPrice)
                && isPositiveFinite(event.exitPrice)
                && (event.grossPnlUsd === undefined || isFiniteNumber(event.grossPnlUsd))
                && isNonNegativeFinite(event.feesUsd)
                && isNonNegativeFinite(event.slippageUsd)
                && isFiniteNumber(event.fundingUsd)
                && isPositiveFinite(event.initialRiskUsd)
                && isFiniteNumber(event.pnlUsd)
                && isFiniteNumber(event.realizedR)
            );
        default:
            return false;
    }
}

interface TradeFillAccumulator {
    cashflowUsd: number;
    feesUsd: number;
    slippageUsd: number;
    fundingUsd: number;
    fillCount: number;
}

/**
 * Reconciles an append-only array of forward paper observation events.
 * Deduplicates fills idempotently by fillId, guards against live/auto-paper attempts,
 * and computes exact reconciliation discrepancies against journal outcomes.
 */
export function reconcileForwardPaperLog(
    events: readonly ForwardPaperEvent[],
    options?: ReconcileOptions,
): ForwardPaperSummarySnapshot {
    const toleranceUsd = options?.toleranceUsd ?? 1e-6;
    const slippageMode: SlippageAccountingMode = options?.slippageMode ?? 'SEPARATE_COST';
    const asOfMs = options?.asOfMs;
    const throwOnInvariantViolation = options?.throwOnInvariantViolation ?? false;

    const invariantViolations: ForwardPaperInvariantViolation[] = [];
    const seenEventIds = new Set<string>();
    const seenFillIds = new Set<string>();
    const ignoredFillIds: string[] = [];
    const invalidEventIds: string[] = [];

    const proposals = new Set<string>();
    const decisions = new Map<string, ManualProposalDecision>();
    const tradeAccumulators = new Map<string, TradeFillAccumulator>();
    const outcomes = new Map<string, JournalOutcomeEvent>();

    let duplicateEventsIgnored = 0;
    let duplicateFillsIgnored = 0;
    let uniqueFillCount = 0;

    const ensureAccumulator = (tradeId: string): TradeFillAccumulator => {
        let acc = tradeAccumulators.get(tradeId);
        if (!acc) {
            acc = {
                cashflowUsd: 0,
                feesUsd: 0,
                slippageUsd: 0,
                fundingUsd: 0,
                fillCount: 0,
            };
            tradeAccumulators.set(tradeId, acc);
        }
        return acc;
    };

    for (const event of events) {
        if (!event || typeof event !== 'object') {
            invalidEventIds.push('MALFORMED_EVENT');
            continue;
        }

        const eventViolations = checkEventInvariants(event);
        if (eventViolations.length > 0) {
            invariantViolations.push(...eventViolations);
            if (throwOnInvariantViolation) {
                throw new ForwardPaperInvariantError(invariantViolations);
            }
            continue;
        }

        if (!isEventStructurallyValid(event, asOfMs)) {
            invalidEventIds.push(typeof event.eventId === 'string' && event.eventId ? event.eventId : 'INVALID_EVENT');
            continue;
        }

        if (event.type === 'FILL') {
            if (seenFillIds.has(event.fillId)) {
                duplicateFillsIgnored += 1;
                ignoredFillIds.push(event.fillId);
                continue;
            }
            if (seenEventIds.has(event.eventId)) {
                duplicateEventsIgnored += 1;
                continue;
            }
            seenFillIds.add(event.fillId);
            seenEventIds.add(event.eventId);

            const acc = ensureAccumulator(event.tradeId);
            const notional = event.quantityBtc * event.price;
            // BUY is a cash outflow (-notional), SELL is a cash inflow (+notional).
            acc.cashflowUsd += event.side === 'SELL' ? notional : -notional;
            acc.feesUsd += event.feeUsd;
            acc.slippageUsd += event.slippageUsd;
            acc.fundingUsd += event.fundingUsd ?? 0;
            acc.fillCount += 1;
            uniqueFillCount += 1;
            continue;
        }

        if (seenEventIds.has(event.eventId)) {
            duplicateEventsIgnored += 1;
            continue;
        }
        seenEventIds.add(event.eventId);

        if (event.type === 'PROPOSAL_ISSUED') {
            proposals.add(event.proposalId);
        } else if (event.type === 'DECISION') {
            // Preserve first recorded decision for a proposal (append-only immutability).
            if (!decisions.has(event.proposalId)) {
                decisions.set(event.proposalId, event.decision);
            }
        } else if (event.type === 'FUNDING') {
            const acc = ensureAccumulator(event.tradeId);
            acc.fundingUsd += event.fundingUsd;
        } else if (event.type === 'JOURNAL_OUTCOME') {
            if (!outcomes.has(event.tradeId)) {
                outcomes.set(event.tradeId, event);
            }
        }
    }

    let acceptedCount = 0;
    let rejectedCount = 0;
    let expiredCount = 0;
    let pendingCount = 0;

    for (const proposalId of proposals) {
        const decision = decisions.get(proposalId);
        if (decision === 'ACCEPTED') {
            acceptedCount += 1;
        } else if (decision === 'REJECTED') {
            rejectedCount += 1;
        } else if (decision === 'EXPIRED') {
            expiredCount += 1;
        } else {
            pendingCount += 1;
        }
    }

    const decidedCount = acceptedCount + rejectedCount + expiredCount;
    const acceptanceRate = decidedCount > 0 ? acceptedCount / decidedCount : null;

    const tradeReconciliations: TradeReconciliationRecord[] = [];
    let maxDiscrepancyUsd = 0;
    let totalGrossPnlUsd = 0;
    let totalFeesUsd = 0;
    let totalSlippageUsd = 0;
    let totalFundingUsd = 0;
    let totalNetPnlUsd = 0;
    let totalRealizedR = 0;

    for (const [tradeId, outcome] of outcomes.entries()) {
        const acc = tradeAccumulators.get(tradeId) ?? {
            cashflowUsd: 0,
            feesUsd: 0,
            slippageUsd: 0,
            fundingUsd: 0,
            fillCount: 0,
        };

        const computedGrossPnlUsd = acc.cashflowUsd;
        const computedFeesUsd = acc.feesUsd;
        const computedSlippageUsd = acc.slippageUsd;
        const computedFundingUsd = acc.fundingUsd;
        const computedNetPnlUsd = slippageMode === 'SEPARATE_COST'
            ? computedGrossPnlUsd - computedFeesUsd - computedSlippageUsd - computedFundingUsd
            : computedGrossPnlUsd - computedFeesUsd - computedFundingUsd;
        const computedRealizedR = outcome.initialRiskUsd > 0
            ? computedNetPnlUsd / outcome.initialRiskUsd
            : 0;

        const grossDiscrepancyUsd = outcome.grossPnlUsd !== undefined
            ? Math.abs(computedGrossPnlUsd - outcome.grossPnlUsd)
            : 0;
        const feeDiscrepancyUsd = Math.abs(computedFeesUsd - outcome.feesUsd);
        const slippageDiscrepancyUsd = Math.abs(computedSlippageUsd - outcome.slippageUsd);
        const fundingDiscrepancyUsd = Math.abs(computedFundingUsd - outcome.fundingUsd);
        const pnlDiscrepancyUsd = Math.abs(computedNetPnlUsd - outcome.pnlUsd);
        const rDiscrepancy = Math.abs(computedRealizedR - outcome.realizedR);

        const tradeMaxDiscrepancyUsd = Math.max(
            grossDiscrepancyUsd,
            feeDiscrepancyUsd,
            slippageDiscrepancyUsd,
            fundingDiscrepancyUsd,
            pnlDiscrepancyUsd,
        );

        if (tradeMaxDiscrepancyUsd > maxDiscrepancyUsd) {
            maxDiscrepancyUsd = tradeMaxDiscrepancyUsd;
        }

        const withinTolerance =
            acc.fillCount > 0
            && tradeMaxDiscrepancyUsd <= toleranceUsd
            && rDiscrepancy <= toleranceUsd;

        tradeReconciliations.push({
            tradeId,
            proposalId: outcome.proposalId,
            uniqueFillCount: acc.fillCount,
            computedGrossPnlUsd,
            computedFeesUsd,
            computedSlippageUsd,
            computedFundingUsd,
            computedNetPnlUsd,
            computedRealizedR,
            reportedGrossPnlUsd: outcome.grossPnlUsd ?? null,
            reportedFeesUsd: outcome.feesUsd,
            reportedSlippageUsd: outcome.slippageUsd,
            reportedFundingUsd: outcome.fundingUsd,
            reportedNetPnlUsd: outcome.pnlUsd,
            reportedRealizedR: outcome.realizedR,
            grossDiscrepancyUsd,
            feeDiscrepancyUsd,
            slippageDiscrepancyUsd,
            fundingDiscrepancyUsd,
            pnlDiscrepancyUsd,
            rDiscrepancy,
            maxDiscrepancyUsd: tradeMaxDiscrepancyUsd,
            withinTolerance,
        });

        totalGrossPnlUsd += computedGrossPnlUsd;
        totalFeesUsd += computedFeesUsd;
        totalSlippageUsd += computedSlippageUsd;
        totalFundingUsd += computedFundingUsd;
        totalNetPnlUsd += computedNetPnlUsd;
        totalRealizedR += computedRealizedR;
    }

    const tradeCount = outcomes.size;
    const avgRealizedR = tradeCount > 0 ? totalRealizedR / tradeCount : null;
    const allTradesWithinTolerance = tradeReconciliations.every((t) => t.withinTolerance);

    const reconciled =
        invariantViolations.length === 0
        && invalidEventIds.length === 0
        && allTradesWithinTolerance
        && maxDiscrepancyUsd <= toleranceUsd;

    return {
        reconcilerVersion: FORWARD_PAPER_RECONCILER_VERSION,
        slippageMode,
        toleranceUsd,
        eventCount: events.length,
        totalProposals: proposals.size,
        acceptedCount,
        rejectedCount,
        expiredCount,
        pendingCount,
        acceptanceRate,
        uniqueFillCount,
        duplicateFillsIgnored,
        ignoredFillIds,
        duplicateEventsIgnored,
        invalidEventIds,
        tradeCount,
        totalGrossPnlUsd,
        totalFeesUsd,
        totalSlippageUsd,
        totalFundingUsd,
        totalNetPnlUsd,
        totalRealizedR,
        avgRealizedR,
        maxDiscrepancyUsd,
        tradeReconciliations,
        invariantViolations,
        reconciled,
        liveExecutionEnabled: LIVE_EXECUTION_ENABLED,
        jevAutoPaperEnabled: JEV_AUTO_PAPER_ENABLED,
    };
}

/**
 * Throws ForwardPaperInvariantError if a summary snapshot fails hard paper-only locks
 * or contains any recorded invariant violations.
 */
export function assertForwardPaperInvariants(summary: ForwardPaperSummarySnapshot): void {
    const violations = [...summary.invariantViolations];
    if (summary.liveExecutionEnabled !== false) {
        violations.push({
            eventId: 'SUMMARY',
            code: 'LIVE_EXECUTION_ATTEMPTED',
            message: 'Summary snapshot reports liveExecutionEnabled !== false.',
        });
    }
    if (summary.jevAutoPaperEnabled !== false) {
        violations.push({
            eventId: 'SUMMARY',
            code: 'AUTO_PAPER_ATTEMPTED',
            message: 'Summary snapshot reports jevAutoPaperEnabled !== false.',
        });
    }
    if (violations.length > 0) {
        throw new ForwardPaperInvariantError(violations);
    }
}

/**
 * Stateful append-only forward paper observation log wrapper.
 * Prior appended events are never mutated or deleted.
 */
export class ForwardPaperObservationLog {
    private readonly events: ForwardPaperEvent[] = [];

    public append(event: ForwardPaperEvent): void {
        this.events.push({ ...event });
    }

    public getEvents(): readonly ForwardPaperEvent[] {
        return this.events.map((e) => ({ ...e }));
    }

    public getSummary(options?: ReconcileOptions): ForwardPaperSummarySnapshot {
        return reconcileForwardPaperLog(this.events, options);
    }
}
