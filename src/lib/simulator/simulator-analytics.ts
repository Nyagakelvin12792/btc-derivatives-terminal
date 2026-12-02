import type {
    DriftConfirmationStatus,
    PropEvaluationState,
    PropSimulatorRootState,
    SimulatorExecutionMode,
    SimulatorJournalEntry,
} from './prop-firm-engine';

export interface JournalFilterCriteria {
    evaluationId?: string | 'ALL';
    amtEventType?: string | 'ALL';
    levelSource?: string | 'ALL';
    direction?: 'LONG' | 'SHORT' | 'ALL';
    timeframe?: string | 'ALL';
    ruleVersion?: string | 'ALL';
    executionMode?: SimulatorExecutionMode | 'ALL';
    sessionId?: string | 'ALL';
    driftConfirmation?: DriftConfirmationStatus | 'ALL';
}

export interface SimulatorPerformanceSummary {
    totalTrades: number;
    wins: number;
    losses: number;
    breakeven: number;
    winRatePct: number;
    expectancyUsd: number;
    expectancyR: number | null;
    averageRealizedR: number | null;
    profitFactor: number | null;
    netPnlUsd: number;
    totalFeesUsd: number;
    maxDrawdownUsd: number;
    maxDrawdownPct: number;
    definitions: {
        winRate: string;
        expectancy: string;
        averageRealizedR: string;
        maxDrawdown: string;
    };
}

export function collectAllJournalEntries(root: PropSimulatorRootState): SimulatorJournalEntry[] {
    const all: SimulatorJournalEntry[] = [...root.activeEvaluation.journal];
    for (const archived of root.archivedEvaluations) {
        all.push(...archived.journal);
    }
    return all.sort((a, b) => b.closedAtMs - a.closedAtMs);
}

export function filterJournalEntries(
    entries: readonly SimulatorJournalEntry[],
    filter: JournalFilterCriteria,
): SimulatorJournalEntry[] {
    return entries.filter((entry) => {
        if (filter.evaluationId && filter.evaluationId !== 'ALL' && entry.evaluationId !== filter.evaluationId) {
            return false;
        }
        if (filter.amtEventType && filter.amtEventType !== 'ALL' && entry.amtEventType !== filter.amtEventType) {
            return false;
        }
        if (filter.levelSource && filter.levelSource !== 'ALL' && entry.levelSource !== filter.levelSource) {
            return false;
        }
        if (filter.direction && filter.direction !== 'ALL' && entry.side !== filter.direction) {
            return false;
        }
        if (filter.timeframe && filter.timeframe !== 'ALL' && entry.timeframe !== filter.timeframe) {
            return false;
        }
        if (filter.ruleVersion && filter.ruleVersion !== 'ALL' && entry.ruleVersion !== filter.ruleVersion) {
            return false;
        }
        if (
            filter.executionMode &&
            filter.executionMode !== 'ALL' &&
            (entry.executionMode ?? 'LIVE_PAPER') !== filter.executionMode
        ) {
            return false;
        }
        if (filter.sessionId && filter.sessionId !== 'ALL' && (entry.sessionId ?? 'live-paper') !== filter.sessionId) {
            return false;
        }
        if (
            filter.driftConfirmation &&
            filter.driftConfirmation !== 'ALL' &&
            (entry.driftConfirmation ?? 'NONE') !== filter.driftConfirmation
        ) {
            return false;
        }
        return true;
    });
}

export function summarizeSimulatorPerformance(
    entries: readonly SimulatorJournalEntry[],
    activeEval: PropEvaluationState,
): SimulatorPerformanceSummary {
    const totalTrades = entries.length;
    const wins = entries.filter((e) => e.netPnlUsd > 0).length;
    const losses = entries.filter((e) => e.netPnlUsd < 0).length;
    const breakeven = totalTrades - wins - losses;
    const netPnlUsd = Math.round(entries.reduce((s, e) => s + e.netPnlUsd, 0) * 100) / 100;
    const totalFeesUsd = Math.round(entries.reduce((s, e) => s + e.totalFeesUsd, 0) * 100) / 100;
    const grossWins = entries.filter((e) => e.netPnlUsd > 0).reduce((s, e) => s + e.netPnlUsd, 0);
    const grossLossesAbs = Math.abs(entries.filter((e) => e.netPnlUsd < 0).reduce((s, e) => s + e.netPnlUsd, 0));

    const withR = entries.filter((e) => e.realizedR !== null && Number.isFinite(e.realizedR));
    const avgR =
        withR.length > 0
            ? Math.round((withR.reduce((s, e) => s + (e.realizedR ?? 0), 0) / withR.length) * 100) / 100
            : null;

    return {
        totalTrades,
        wins,
        losses,
        breakeven,
        winRatePct: totalTrades > 0 ? Math.round((wins / totalTrades) * 10_000) / 100 : 0,
        expectancyUsd: totalTrades > 0 ? Math.round((netPnlUsd / totalTrades) * 100) / 100 : 0,
        expectancyR: avgR,
        averageRealizedR: avgR,
        profitFactor: grossLossesAbs > 0 ? Math.round((grossWins / grossLossesAbs) * 100) / 100 : grossWins > 0 ? null : 0,
        netPnlUsd,
        totalFeesUsd,
        maxDrawdownUsd: activeEval.maxDrawdownUsd,
        maxDrawdownPct: activeEval.maxDrawdownPct,
        definitions: {
            winRate: 'Winning closed trades (Net PnL > $0 after fees & slippage) divided by total closed trades.',
            expectancy: 'Average Net PnL per closed trade = Sum(Net PnL) / Total Trades (expressed in USD and R).',
            averageRealizedR: 'Mean Realized R across closed trades with a positive initial planned risk (Net PnL / Planned Risk).',
            maxDrawdown: 'Largest peak-to-trough decline in mark-to-market equity during the selected evaluation.',
        },
    };
}
