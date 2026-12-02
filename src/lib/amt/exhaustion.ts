export interface EffortTrade { timeMs: number; signedBtc: number; price: number }
export interface ExhaustionObservation {
    direction: 'BULLISH' | 'BEARISH';
    previousEffortBtc: number;
    currentEffortBtc: number;
}

/** Equal elapsed windows of executed aggression. Low intrabar volume alone is never exhaustion. */
export function detectVisitExhaustion(trades: readonly EffortTrade[], nowMs: number,
    low: number, high: number, maxProgressUsd = 8): ExhaustionObservation | null {
    const previous = trades.filter((t) => t.timeMs >= nowMs - 30_000 && t.timeMs < nowMs - 15_000);
    const current = trades.filter((t) => t.timeMs >= nowMs - 15_000 && t.timeMs <= nowMs);
    if (previous.length < 5 || current.length < 3 || !trades.length || trades[0].timeMs > nowMs - 30_000) return null;
    const previousTotal = previous.reduce((s, t) => s + Math.abs(t.signedBtc), 0);
    const latest = current[current.length - 1].price;
    const edge = Math.max(2, (high - low) * 0.35);
    for (const side of [1, -1]) {
        const effort = (window: readonly EffortTrade[]) => window.reduce((s, t) => s + Math.max(0, side * t.signedBtc), 0);
        const before = effort(previous);
        const after = effort(current);
        const progress = side * (latest - previous[0].price);
        const nearEdge = side === 1 ? Math.abs(latest - high) <= edge : Math.abs(latest - low) <= edge;
        if (before >= 1 && before / Math.max(1e-9, previousTotal) >= 0.65 && after > 0 &&
            after / before <= 0.5 && progress >= -maxProgressUsd && progress <= maxProgressUsd && nearEdge) {
            return { direction: side === 1 ? 'BEARISH' : 'BULLISH', previousEffortBtc: before, currentEffortBtc: after };
        }
    }
    return null;
}
