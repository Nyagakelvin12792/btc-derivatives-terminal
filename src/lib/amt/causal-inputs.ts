import type { BinanceMarketBar } from '../binance/types';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';

export type AmtTimelineStep = { kind: 'TRADE'; timeMs: number; trade: ClassifiedTradeV1 } |
    { kind: 'BAR'; timeMs: number; bar: BinanceMarketBar };

/** Merge completed 15m bars and trades. Never feed a developing candle at its future close time. */
export function buildAmtTimeline(bars: readonly BinanceMarketBar[], trades: readonly ClassifiedTradeV1[],
    asOfMs: number, afterMs: number, afterTradeId: number): AmtTimelineStep[] {
    const steps: AmtTimelineStep[] = [];
    for (const bar of bars) {
        const duration = bar.closeTime - Number(bar.time) * 1000 + 1;
        if (duration !== 900_000 || bar.closeTime > asOfMs || bar.closeTime <= afterMs) continue;
        steps.push({ kind: 'BAR', timeMs: bar.closeTime, bar });
    }
    for (const trade of trades) {
        if (trade.aggregateTradeId <= afterTradeId || trade.tradeTime > asOfMs) continue;
        steps.push({ kind: 'TRADE', timeMs: trade.tradeTime, trade });
    }
    return steps.sort((a, b) => a.timeMs - b.timeMs ||
        (a.kind === 'TRADE' && b.kind === 'TRADE' ? a.trade.aggregateTradeId - b.trade.aggregateTradeId : a.kind === 'TRADE' ? -1 : 1));
}
