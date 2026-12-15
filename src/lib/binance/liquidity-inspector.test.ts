import { describe, expect, it } from 'vitest';
import type { LiquidityHeatmapFrame } from './types';
import { inspectLiquidityCell, summarizeLiquidityCoverage } from './liquidity-inspector';

function makeFrame(idx: number, eventTime: number, lastUpdateId: number, askUsd: number, bidUsd = 5_000_000): LiquidityHeatmapFrame {
    return {
        schemaVersion: 1,
        source: 'BINANCE_PERP',
        symbol: 'BTCUSDT',
        venue: 'BINANCE_PERP',
        capturedAt: eventTime,
        eventTime,
        lastUpdateId,
        bestBid: 47_990,
        bestAsk: 48_010,
        midPrice: 48_000,
        levels: [
            { side: 'ASK', price: 48_500, quantity: askUsd / 48_500, notionalUsd: askUsd },
            { side: 'BID', price: 47_800, quantity: bidUsd / 47_800, notionalUsd: bidUsd },
        ],
    };
}

describe('D1.14 liquidity cell inspection, execution separation, and gap recovery', () => {
    it('separates withdrawals without executions and never infers participant intent', () => {
        const frames = [
            makeFrame(0, 1_000_000, 100, 12_000_000),
            makeFrame(1, 1_002_000, 101, 4_000_000), // -$8M drop without matching fill
        ];
        const inspected = inspectLiquidityCell({
            frames,
            targetTimeMs: 1_002_000,
            targetPrice: 48_500,
            targetSide: 'ASK',
            venue: 'BINANCE_PERP',
            sequenceState: 'LIVE',
            executedNotionalUsdAtPrice: 0,
            replenishmentDetected: false,
        });

        expect(inspected).not.toBeNull();
        expect(inspected?.netChangeStatus).toBe('OBSERVED_WITHDRAWAL');
        expect(inspected?.netChangeUsd).toBe(-8_000_000);
        expect(inspected?.executedUsd).toBe(0);
        expect(inspected?.executionStatus).toBe('MEASURED');
        expect(inspected?.replenishmentStatus).toBe('NOT_OBSERVED');
        expect(inspected?.disclosure).toMatch(/cancellation\/withdrawal intent is not observable/i);
    });

    it('reports additions, matching executions, and possible replenishment when evidence exists', () => {
        const frames = [
            makeFrame(0, 1_000_000, 100, 2_000_000),
            makeFrame(1, 1_002_000, 101, 6_500_000),
        ];
        const inspected = inspectLiquidityCell({
            frames,
            targetTimeMs: 1_002_000,
            targetPrice: 48_500,
            targetSide: 'ASK',
            venue: 'BINANCE_PERP',
            sequenceState: 'LIVE',
            executedNotionalUsdAtPrice: 3_200_000,
            replenishmentDetected: true,
        });

        expect(inspected?.netChangeStatus).toBe('OBSERVED_ADDITION');
        expect(inspected?.netChangeUsd).toBe(4_500_000);
        expect(inspected?.executedUsd).toBe(3_200_000);
        expect(inspected?.replenishmentStatus).toBe('POSSIBLE_REPLENISHMENT');
    });

    it('suppresses net change across sequence gaps and recovers cleanly after contiguous resync', () => {
        const frames = [
            makeFrame(0, 1_000_000, 100, 5_000_000),
            makeFrame(1, 1_030_000, 200, 9_000_000), // 30s gap > 10s limit
            makeFrame(2, 1_032_000, 201, 10_000_000), // contiguous recovered frame
        ];

        const atGap = inspectLiquidityCell({
            frames,
            targetTimeMs: 1_030_000,
            targetPrice: 48_500,
            venue: 'BINANCE_PERP',
            sequenceState: 'LIVE',
        });
        expect(atGap?.netChangeStatus).toBe('GAP_UNAVAILABLE');
        expect(atGap?.netChangeUsd).toBeNull();

        const recovered = inspectLiquidityCell({
            frames,
            targetTimeMs: 1_032_000,
            targetPrice: 48_500,
            venue: 'BINANCE_PERP',
            sequenceState: 'LIVE',
        });
        expect(recovered?.netChangeStatus).toBe('OBSERVED_ADDITION');
        expect(recovered?.netChangeUsd).toBe(1_000_000);
    });

    it('summarizes depth history coverage honestly for empty and populated buffers', () => {
        const emptySummary = summarizeLiquidityCoverage({
            frames: [],
            state: 'OFFLINE',
            venue: 'BINANCE_PERP',
            gapCount: 2,
        });
        expect(emptySummary.hasHistory).toBe(false);
        expect(emptySummary.coverageLabel).toContain('No retained depth history');
        expect(emptySummary.coverageLabel).toContain('2 gaps');

        const frames = [makeFrame(0, 1_700_000_000_000, 10, 1_000_000), makeFrame(1, 1_700_000_060_000, 11, 2_000_000)];
        const populated = summarizeLiquidityCoverage({
            frames,
            state: 'LIVE',
            venue: 'BINANCE_PERP',
            gapCount: 0,
        });
        expect(populated.hasHistory).toBe(true);
        expect(populated.retainedFrames).toBe(2);
        expect(populated.coverageLabel).toContain('2 frames');
        expect(populated.coverageLabel).toContain('0 gaps');
    });
});
