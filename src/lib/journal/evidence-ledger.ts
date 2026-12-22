/**
 * Evidence Journal & Independent Fill-Ledger Reconciliation (E.05).
 *
 * Strictly deterministic, immutable, simulation-only accounting engine.
 * Reconciles per-entry journal summaries against an independent raw fill-by-fill
 * ledger covering partial fills, cancelled remainders, rejected orders, fees,
 * signed funding cashflows, slippage, equity curve, and max drawdown.
 *
 * Sign conventions:
 * - `feeUsd >= 0`: explicit trading fee cost (subtracted from gross PnL).
 * - `slippageUsd >= 0`: explicit slippage cost (subtracted from gross PnL).
 * - `fundingUsd`: signed cashflow (> 0 received/credit, < 0 paid/debit).
 * - `netPnlUsd = grossPnlUsd - totalFeesUsd - totalSlippageUsd + fundingUsd`.
 */

export type JournalExecutionMode = 'SIM_LIVE_PAPER' | 'SIM_REPLAY';
export type TradeSide = 'LONG' | 'SHORT';
export type ManualDecision = 'TAKE' | 'SKIP' | 'ABORT';
export type ProposedOrderType = 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
export type FillRole = 'ENTRY' | 'EXIT' | 'PARTIAL_EXIT';
export type FillStatus = 'FILLED' | 'CANCELLED' | 'REJECTED';
export type EntryAccountingStatus =
    | 'SKIPPED'
    | 'ABORTED'
    | 'CANCELLED'
    | 'OPEN'
    | 'PARTIAL'
    | 'CLOSED';

export interface ActivePriceLevelRef {
    readonly label: string;
    readonly price: number;
}

export interface ChartSnapshotRef {
    readonly timestampMs: number;
    readonly timeframe: string;
    readonly priceBounds: {
        readonly minPrice: number;
        readonly maxPrice: number;
    };
    readonly activeLevels: readonly ActivePriceLevelRef[];
    readonly hash: string;
    readonly dataUrl?: string;
}

export interface SetupEvidence {
    readonly levelLabel: string;
    readonly levelPrice: number;
    readonly reaction: string;
    readonly supporting: readonly string[];
    readonly opposing: readonly string[];
    readonly missing: readonly string[];
}

export interface ProposedOrderSpec {
    readonly type: ProposedOrderType;
    readonly limitPrice?: number;
    readonly stopPrice?: number;
    readonly qty: number;
    readonly plannedRiskUsd: number;
}

export interface EvidenceFill {
    readonly fillId: string;
    readonly timestampMs: number;
    readonly role: FillRole;
    readonly qty: number;
    readonly price: number;
    readonly feeUsd: number;
    readonly slippageUsd: number;
    readonly status: FillStatus;
}

export interface EvidenceJournalEntry {
    readonly entryId: string;
    readonly accountId: string;
    readonly mode: JournalExecutionMode;
    readonly symbol: string;
    readonly side: TradeSide;
    readonly timeframe: string;
    readonly setupTag: string;
    readonly openedAtMs: number;
    readonly closedAtMs: number | null;
    readonly beforeChart: ChartSnapshotRef;
    readonly afterChart: ChartSnapshotRef | null;
    readonly setupEvidence: SetupEvidence;
    readonly manualDecision: ManualDecision;
    readonly proposedOrder: ProposedOrderSpec;
    readonly fills: readonly EvidenceFill[];
    readonly fundingUsd: number;
    readonly violations: readonly string[];
    readonly maeUsd: number;
    readonly mfeUsd: number;
    readonly realizedR: number | null;
}

export interface EntryAccountingResult {
    readonly entryId: string;
    readonly entryQtyFilled: number;
    readonly exitQtyFilled: number;
    readonly remainingQty: number;
    readonly avgEntryPrice: number | null;
    readonly avgExitPrice: number | null;
    readonly grossPnlUsd: number;
    readonly totalFeesUsd: number;
    readonly totalSlippageUsd: number;
    readonly fundingUsd: number;
    readonly netPnlUsd: number;
    readonly realizedR: number | null;
    readonly status: EntryAccountingStatus;
    readonly cancelledFillCount: number;
    readonly rejectedFillCount: number;
}

export interface EquityCurvePoint {
    readonly timestampMs: number;
    readonly eventType: 'START' | 'FILL' | 'FUNDING';
    readonly entryId: string | null;
    readonly fillId: string | null;
    readonly deltaUsd: number;
    readonly equityUsd: number;
    readonly peakEquityUsd: number;
    readonly drawdownUsd: number;
}

export interface JournalReconciliationSummary {
    readonly totalEntries: number;
    readonly takenCount: number;
    readonly skippedCount: number;
    readonly abortedCount: number;
    readonly cancelledCount: number;
    readonly openCount: number;
    readonly partialCount: number;
    readonly closedCount: number;
    readonly winCount: number;
    readonly lossCount: number;
    readonly grossPnlUsd: number;
    readonly totalFeesUsd: number;
    readonly totalFundingUsd: number;
    readonly totalSlippageUsd: number;
    readonly netPnlUsd: number;
    readonly endingEquityUsd: number;
    readonly maxDrawdownUsd: number;
}

export interface JournalReconciliationResult {
    readonly reconciled: boolean;
    readonly maxDiscrepancyUsd: number;
    readonly summary: JournalReconciliationSummary;
    readonly equityCurve: readonly EquityCurvePoint[];
    readonly entries: readonly EntryAccountingResult[];
}

const QTY_EPSILON = 1e-12;
const OVER_EXIT_TOLERANCE = 1e-9;
const PNL_EPSILON = 1e-9;
const RECONCILIATION_TOLERANCE_USD = 1e-6;

function assertFinite(value: unknown, label: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`${label} must be a finite number.`);
    }
    return value;
}

function assertNonNegativeFinite(value: unknown, label: string): number {
    const n = assertFinite(value, label);
    if (n < 0) {
        throw new Error(`${label} must be non-negative, received ${n}.`);
    }
    return n;
}

function validateFill(entryId: string, fill: EvidenceFill): void {
    if (!fill.fillId || fill.fillId.trim().length === 0) {
        throw new Error(`Entry ${entryId}: fillId must be non-empty.`);
    }
    assertFinite(fill.timestampMs, `Entry ${entryId} fill ${fill.fillId} timestampMs`);
    assertNonNegativeFinite(fill.qty, `Entry ${entryId} fill ${fill.fillId} qty`);
    assertFinite(fill.price, `Entry ${entryId} fill ${fill.fillId} price`);
    if (fill.price <= 0) {
        throw new Error(
            `Entry ${entryId} fill ${fill.fillId}: price must be positive, received ${fill.price}.`
        );
    }
    assertNonNegativeFinite(fill.feeUsd, `Entry ${entryId} fill ${fill.fillId} feeUsd`);
    assertNonNegativeFinite(fill.slippageUsd, `Entry ${entryId} fill ${fill.fillId} slippageUsd`);
}

function sortFillsChronologically(fills: readonly EvidenceFill[]): EvidenceFill[] {
    return [...fills].sort((a, b) => {
        if (a.timestampMs !== b.timestampMs) return a.timestampMs - b.timestampMs;
        // Entries before exits when occurring at the exact same timestamp.
        const roleRank = (role: FillRole): number => (role === 'ENTRY' ? 0 : 1);
        const rankDiff = roleRank(a.role) - roleRank(b.role);
        if (rankDiff !== 0) return rankDiff;
        return a.fillId.localeCompare(b.fillId);
    });
}

function normalizeZero(value: number, epsilon = 1e-12): number {
    return Math.abs(value) <= epsilon ? 0 : value;
}

/**
 * Computes exact accounting for a single `EvidenceJournalEntry`.
 * Only `status === 'FILLED'` fills affect quantities, weighted-average prices,
 * gross PnL, fees, and slippage. `CANCELLED` and `REJECTED` fills are counted
 * for auditability and contribute zero to execution economics.
 */
export function computeEntryAccounting(entry: EvidenceJournalEntry): EntryAccountingResult {
    if (!entry.entryId || entry.entryId.trim().length === 0) {
        throw new Error('entryId must be non-empty.');
    }
    const fundingUsd = assertFinite(entry.fundingUsd, `Entry ${entry.entryId} fundingUsd`);
    assertNonNegativeFinite(
        entry.proposedOrder.qty,
        `Entry ${entry.entryId} proposedOrder.qty`
    );
    assertNonNegativeFinite(
        entry.proposedOrder.plannedRiskUsd,
        `Entry ${entry.entryId} proposedOrder.plannedRiskUsd`
    );

    const seenFillIds = new Set<string>();
    for (const fill of entry.fills) {
        validateFill(entry.entryId, fill);
        if (seenFillIds.has(fill.fillId)) {
            throw new Error(`Entry ${entry.entryId}: duplicate fillId ${fill.fillId}.`);
        }
        seenFillIds.add(fill.fillId);
    }

    const orderedFills = sortFillsChronologically(entry.fills);

    let entryQtyFilled = 0;
    let entryNotionalUsd = 0;
    let exitQtyFilled = 0;
    let exitNotionalUsd = 0;
    let totalFeesUsd = 0;
    let totalSlippageUsd = 0;
    let cancelledFillCount = 0;
    let rejectedFillCount = 0;

    // Chronological weighted-average inventory tracker for exact realized gross PnL.
    let openQty = 0;
    let openCostUsd = 0;
    let grossPnlUsd = 0;

    for (const fill of orderedFills) {
        if (fill.status === 'CANCELLED') {
            cancelledFillCount++;
            continue;
        }
        if (fill.status === 'REJECTED') {
            rejectedFillCount++;
            continue;
        }

        totalFeesUsd += fill.feeUsd;
        totalSlippageUsd += fill.slippageUsd;

        if (fill.role === 'ENTRY') {
            entryQtyFilled += fill.qty;
            entryNotionalUsd += fill.qty * fill.price;
            openQty += fill.qty;
            openCostUsd += fill.qty * fill.price;
        } else {
            if (fill.qty > openQty + OVER_EXIT_TOLERANCE) {
                throw new Error(
                    `Entry ${entry.entryId} fill ${fill.fillId}: exit qty (${fill.qty}) exceeds open qty (${openQty}).`
                );
            }
            const clampedExitQty = Math.min(fill.qty, openQty);
            const avgCostBasis = openQty > QTY_EPSILON ? openCostUsd / openQty : 0;
            const legGrossPnl =
                entry.side === 'LONG'
                    ? (fill.price - avgCostBasis) * clampedExitQty
                    : (avgCostBasis - fill.price) * clampedExitQty;

            grossPnlUsd += legGrossPnl;
            openQty = normalizeZero(openQty - clampedExitQty, QTY_EPSILON);
            openCostUsd = openQty === 0 ? 0 : openCostUsd - avgCostBasis * clampedExitQty;

            exitQtyFilled += fill.qty;
            exitNotionalUsd += fill.qty * fill.price;
        }
    }

    if (entry.manualDecision !== 'TAKE' && (entryQtyFilled > QTY_EPSILON || exitQtyFilled > QTY_EPSILON)) {
        throw new Error(
            `Entry ${entry.entryId}: manualDecision '${entry.manualDecision}' cannot have filled executions.`
        );
    }
    if (entryQtyFilled <= QTY_EPSILON && Math.abs(fundingUsd) > PNL_EPSILON) {
        throw new Error(
            `Entry ${entry.entryId}: unfilled entry cannot accrue non-zero fundingUsd (${fundingUsd}).`
        );
    }

    const remainingQty = normalizeZero(entryQtyFilled - exitQtyFilled, QTY_EPSILON);
    const avgEntryPrice = entryQtyFilled > QTY_EPSILON ? entryNotionalUsd / entryQtyFilled : null;
    const avgExitPrice = exitQtyFilled > QTY_EPSILON ? exitNotionalUsd / exitQtyFilled : null;
    const netPnlUsd = normalizeZero(
        grossPnlUsd - totalFeesUsd - totalSlippageUsd + fundingUsd
    );

    let status: EntryAccountingStatus;
    if (entry.manualDecision === 'SKIP') {
        status = 'SKIPPED';
    } else if (entry.manualDecision === 'ABORT') {
        status = 'ABORTED';
    } else if (entryQtyFilled <= QTY_EPSILON) {
        status = 'CANCELLED';
    } else if (remainingQty <= QTY_EPSILON) {
        status = 'CLOSED';
    } else if (exitQtyFilled > QTY_EPSILON) {
        status = 'PARTIAL';
    } else {
        status = 'OPEN';
    }

    const realizedR =
        (status === 'CLOSED' || status === 'PARTIAL') && entry.proposedOrder.plannedRiskUsd > 0
            ? netPnlUsd / entry.proposedOrder.plannedRiskUsd
            : null;

    return Object.freeze({
        entryId: entry.entryId,
        entryQtyFilled: normalizeZero(entryQtyFilled),
        exitQtyFilled: normalizeZero(exitQtyFilled),
        remainingQty,
        avgEntryPrice,
        avgExitPrice,
        grossPnlUsd: normalizeZero(grossPnlUsd),
        totalFeesUsd: normalizeZero(totalFeesUsd),
        totalSlippageUsd: normalizeZero(totalSlippageUsd),
        fundingUsd: normalizeZero(fundingUsd),
        netPnlUsd,
        realizedR,
        status,
        cancelledFillCount,
        rejectedFillCount,
    });
}

interface RawLedgerEvent {
    readonly timestampMs: number;
    readonly sortOrder: number; // 0 = fill, 1 = funding
    readonly entryId: string;
    readonly side: TradeSide;
    readonly fill: EvidenceFill | null;
    readonly fundingUsd: number;
}

interface PositionBookEntry {
    readonly side: TradeSide;
    qty: number;
    costUsd: number;
}

/**
 * Independently sums every fill and funding cashflow across all journal entries
 * (without reusing `computeEntryAccounting` for the ledger math) and verifies
 * exact reconciliation between the journal summary and the raw independent ledger.
 */
export function reconcileJournalAgainstIndependentLedger(
    entries: readonly EvidenceJournalEntry[],
    startingEquityUsd: number
): JournalReconciliationResult {
    const startEquity = assertNonNegativeFinite(startingEquityUsd, 'startingEquityUsd');

    const seenEntryIds = new Set<string>();
    for (const entry of entries) {
        if (seenEntryIds.has(entry.entryId)) {
            throw new Error(`Duplicate entryId in journal: ${entry.entryId}`);
        }
        seenEntryIds.add(entry.entryId);
    }

    // -------------------------------------------------------------------------
    // Path A: Aggregate per-entry journal accounting
    // -------------------------------------------------------------------------
    const perEntryResults = entries.map((entry) => computeEntryAccounting(entry));

    let takenCount = 0;
    let skippedCount = 0;
    let abortedCount = 0;
    let cancelledCount = 0;
    let openCount = 0;
    let partialCount = 0;
    let closedCount = 0;
    let winCount = 0;
    let lossCount = 0;

    let journalGrossPnl = 0;
    let journalFees = 0;
    let journalFunding = 0;
    let journalSlippage = 0;
    let journalNetPnl = 0;

    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const acct = perEntryResults[i];

        if (entry.manualDecision === 'TAKE') takenCount++;
        if (acct.status === 'SKIPPED') skippedCount++;
        if (acct.status === 'ABORTED') abortedCount++;
        if (acct.status === 'CANCELLED') cancelledCount++;
        if (acct.status === 'OPEN') openCount++;
        if (acct.status === 'PARTIAL') partialCount++;
        if (acct.status === 'CLOSED') {
            closedCount++;
            if (acct.netPnlUsd > PNL_EPSILON) winCount++;
            else if (acct.netPnlUsd < -PNL_EPSILON) lossCount++;
        }

        journalGrossPnl += acct.grossPnlUsd;
        journalFees += acct.totalFeesUsd;
        journalFunding += acct.fundingUsd;
        journalSlippage += acct.totalSlippageUsd;
        journalNetPnl += acct.netPnlUsd;
    }

    // -------------------------------------------------------------------------
    // Path B: Independent raw fill-by-fill ledger walk
    // -------------------------------------------------------------------------
    const rawEvents: RawLedgerEvent[] = [];
    let earliestTs: number | null = null;

    for (const entry of entries) {
        if (earliestTs === null || entry.openedAtMs < earliestTs) {
            earliestTs = entry.openedAtMs;
        }
        let lastFilledTs = entry.openedAtMs;

        for (const fill of entry.fills) {
            if (fill.timestampMs < earliestTs) {
                earliestTs = fill.timestampMs;
            }
            if (fill.status === 'FILLED') {
                if (fill.timestampMs > lastFilledTs) {
                    lastFilledTs = fill.timestampMs;
                }
                rawEvents.push({
                    timestampMs: fill.timestampMs,
                    sortOrder: 0,
                    entryId: entry.entryId,
                    side: entry.side,
                    fill,
                    fundingUsd: 0,
                });
            }
        }

        if (entry.fundingUsd !== 0) {
            const fundingTs = entry.closedAtMs ?? lastFilledTs;
            rawEvents.push({
                timestampMs: fundingTs,
                sortOrder: 1,
                entryId: entry.entryId,
                side: entry.side,
                fill: null,
                fundingUsd: entry.fundingUsd,
            });
        }
    }

    rawEvents.sort((a, b) => {
        if (a.timestampMs !== b.timestampMs) return a.timestampMs - b.timestampMs;
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        if (a.entryId !== b.entryId) return a.entryId.localeCompare(b.entryId);
        if (a.fill && b.fill) {
            const rankA = a.fill.role === 'ENTRY' ? 0 : 1;
            const rankB = b.fill.role === 'ENTRY' ? 0 : 1;
            if (rankA !== rankB) return rankA - rankB;
            return a.fill.fillId.localeCompare(b.fill.fillId);
        }
        return 0;
    });

    const positions = new Map<string, PositionBookEntry>();
    let ledgerGrossPnl = 0;
    let ledgerFees = 0;
    let ledgerFunding = 0;
    let ledgerSlippage = 0;

    let equityUsd = startEquity;
    let peakEquityUsd = startEquity;
    let maxDrawdownUsd = 0;

    const equityCurve: EquityCurvePoint[] = [
        Object.freeze({
            timestampMs: earliestTs ?? 0,
            eventType: 'START',
            entryId: null,
            fillId: null,
            deltaUsd: 0,
            equityUsd: startEquity,
            peakEquityUsd: startEquity,
            drawdownUsd: 0,
        }),
    ];

    for (const ev of rawEvents) {
        if (ev.fill !== null) {
            const fill = ev.fill;
            let pos = positions.get(ev.entryId);
            if (!pos) {
                pos = { side: ev.side, qty: 0, costUsd: 0 };
                positions.set(ev.entryId, pos);
            }

            let realizedGross = 0;
            if (fill.role === 'ENTRY') {
                pos.qty += fill.qty;
                pos.costUsd += fill.qty * fill.price;
            } else {
                if (fill.qty > pos.qty + OVER_EXIT_TOLERANCE) {
                    throw new Error(
                        `Independent ledger: entry ${ev.entryId} fill ${fill.fillId} exceeds open position.`
                    );
                }
                const qty = Math.min(fill.qty, pos.qty);
                const avgCost = pos.qty > QTY_EPSILON ? pos.costUsd / pos.qty : 0;
                realizedGross =
                    pos.side === 'LONG'
                        ? (fill.price - avgCost) * qty
                        : (avgCost - fill.price) * qty;
                pos.qty = normalizeZero(pos.qty - qty, QTY_EPSILON);
                pos.costUsd = pos.qty === 0 ? 0 : pos.costUsd - avgCost * qty;
            }

            ledgerGrossPnl += realizedGross;
            ledgerFees += fill.feeUsd;
            ledgerSlippage += fill.slippageUsd;

            const deltaUsd = normalizeZero(realizedGross - fill.feeUsd - fill.slippageUsd);
            equityUsd += deltaUsd;
            if (equityUsd > peakEquityUsd) peakEquityUsd = equityUsd;
            const drawdownUsd = normalizeZero(peakEquityUsd - equityUsd);
            if (drawdownUsd > maxDrawdownUsd) maxDrawdownUsd = drawdownUsd;

            equityCurve.push(
                Object.freeze({
                    timestampMs: ev.timestampMs,
                    eventType: 'FILL',
                    entryId: ev.entryId,
                    fillId: fill.fillId,
                    deltaUsd,
                    equityUsd,
                    peakEquityUsd,
                    drawdownUsd,
                })
            );
        } else {
            ledgerFunding += ev.fundingUsd;
            const deltaUsd = normalizeZero(ev.fundingUsd);
            equityUsd += deltaUsd;
            if (equityUsd > peakEquityUsd) peakEquityUsd = equityUsd;
            const drawdownUsd = normalizeZero(peakEquityUsd - equityUsd);
            if (drawdownUsd > maxDrawdownUsd) maxDrawdownUsd = drawdownUsd;

            equityCurve.push(
                Object.freeze({
                    timestampMs: ev.timestampMs,
                    eventType: 'FUNDING',
                    entryId: ev.entryId,
                    fillId: null,
                    deltaUsd,
                    equityUsd,
                    peakEquityUsd,
                    drawdownUsd,
                })
            );
        }
    }

    const ledgerNetPnl = normalizeZero(
        ledgerGrossPnl - ledgerFees - ledgerSlippage + ledgerFunding
    );
    const ledgerEndingEquity = equityUsd;
    const journalEndingEquity = startEquity + journalNetPnl;
    const identityEndingEquity = startEquity + ledgerNetPnl;

    const discrepancies = [
        Math.abs(journalGrossPnl - ledgerGrossPnl),
        Math.abs(journalFees - ledgerFees),
        Math.abs(journalFunding - ledgerFunding),
        Math.abs(journalSlippage - ledgerSlippage),
        Math.abs(journalNetPnl - ledgerNetPnl),
        Math.abs(journalEndingEquity - ledgerEndingEquity),
        Math.abs(identityEndingEquity - ledgerEndingEquity),
    ];

    const maxDiscrepancyUsd = Math.max(...discrepancies);
    const reconciled = maxDiscrepancyUsd <= RECONCILIATION_TOLERANCE_USD;

    const summary: JournalReconciliationSummary = Object.freeze({
        totalEntries: entries.length,
        takenCount,
        skippedCount,
        abortedCount,
        cancelledCount,
        openCount,
        partialCount,
        closedCount,
        winCount,
        lossCount,
        grossPnlUsd: normalizeZero(ledgerGrossPnl),
        totalFeesUsd: normalizeZero(ledgerFees),
        totalFundingUsd: normalizeZero(ledgerFunding),
        totalSlippageUsd: normalizeZero(ledgerSlippage),
        netPnlUsd: ledgerNetPnl,
        endingEquityUsd: ledgerEndingEquity,
        maxDrawdownUsd: normalizeZero(maxDrawdownUsd),
    });

    return Object.freeze({
        reconciled,
        maxDiscrepancyUsd,
        summary,
        equityCurve: Object.freeze(equityCurve),
        entries: Object.freeze(perEntryResults),
    });
}
