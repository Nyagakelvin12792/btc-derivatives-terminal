import { ORDERFLOW_SCHEMA_VERSION, type ClassifiedTradeV1, type TradeCaptureBoundaryV1 } from './contracts';
import { createCaptureCoverageV1 } from './provenance';
import { deriveTrueFlowSnapshotV1 } from './true-flow';
import type { TrueFlowInterval } from './true-flow-contracts';

// Input is the time-sorted replay tape. Bound the chart work independently
// of the simulator and never promote a bar estimate to an executed trade.
export function replayFootprint(
    tape: readonly ClassifiedTradeV1[],
    cursor: number,
    venue: ClassifiedTradeV1['venue'],
    interval: TrueFlowInterval,
) {
    const trades: ClassifiedTradeV1[] = [];
    const seen = new Set<number>();
    let hi = tape.length,
        lo = 0;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (tape[mid].tradeTime <= cursor) lo = mid + 1;
        else hi = mid;
    }
    for (let i = lo - 1; i >= 0 && trades.length < 10000; i--) {
        const t = tape[i];
        if (t.venue !== venue || t.tradeTime > cursor || seen.has(t.aggregateTradeId)) continue;
        seen.add(t.aggregateTradeId);
        trades.push(t);
    }
    if (!trades.length) return null;
    trades.reverse();
    const last = trades[trades.length - 1];
    const boundaries: TradeCaptureBoundaryV1[] = [];
    const schemaVersion = ORDERFLOW_SCHEMA_VERSION;
    for (let i = 1; i < trades.length; i++) {
        const prev = trades[i - 1].aggregateTradeId,
            next = trades[i].aggregateTradeId;
        if (next > prev + 1)
            boundaries.push({
                schemaVersion,
                reason: 'AGGREGATE_ID_GAP',
                occurredAt: trades[i].tradeTime,
                boundaryId: 'gap-' + next,
                previousAggregateTradeId: prev,
                nextAggregateTradeId: next,
                missingAggregateTradeCount: next - prev - 1,
            });
    }
    const coverage = createCaptureCoverageV1({
        dataMode: 'REPLAY',
        source: venue,
        venue,
        symbol: 'BTCUSDT',
        capturedAt: cursor,
        eventTime: last.tradeTime,
        coverageStart: trades[0].tradeTime,
        coverageEnd: last.tradeTime,
        sequenceState: boundaries.length ? 'GAP' : 'LIVE',
        gapCount: boundaries.length,
        precision: 'TRADE',
        approximation: 'NONE',
    });
    return deriveTrueFlowSnapshotV1(
        {
            schemaVersion,
            coverage,
            boundaries,
            trades,
            lastAggregateTradeId: last.aggregateTradeId,
            stats: {
                acceptedCount: trades.length,
                duplicateCount: 0,
                outOfOrderCount: 0,
                invalidCount: 0,
                reconnectCount: 0,
            },
        },
        { interval, priceBucket: 10 },
    );
}
