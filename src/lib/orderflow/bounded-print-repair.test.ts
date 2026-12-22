import { describe, expect, it } from 'vitest';
import {
    repairCandlePrintsBounded,
    type PrintRepairCursor,
    type RepairPrint,
} from './bounded-print-repair';

function generateBusyHourPrints(
    candleOpenMs: number,
    count: number,
    startAggTradeId = 50_000,
): { prints: RepairPrint[]; buyVolume: number; sellVolume: number } {
    const prints: RepairPrint[] = [];
    let buyVolume = 0;
    let sellVolume = 0;

    for (let i = 0; i < count; i += 1) {
        // Deliberately group bursts of 5 prints into shared millisecond timestamps
        const timestampMs = candleOpenMs + Math.floor(i / 5) * 2_000;
        const aggTradeId = startAggTradeId + i;
        const isBuyerMaker = i % 3 === 0;
        const quantity = 0.05 + (i % 7) * 0.01;
        const price = 89_000 + (i % 19) * 5;
        prints.push({ aggTradeId, timestampMs, price, quantity, isBuyerMaker });
        if (isBuyerMaker) {
            sellVolume += quantity;
        } else {
            buyVolume += quantity;
        }
    }

    return { prints, buyVolume, sellVolume };
}

describe('bounded-print-repair (E.03)', () => {
    const HOUR_OPEN_MS = 1_700_000_000_000;
    const HOUR_CLOSE_MS = HOUR_OPEN_MS + 3_600_000;

    it('repairs a busy hour with 5,500 prints beyond the 4,000-print ceiling and reconciles volume/delta exactly', async () => {
        const { prints, buyVolume, sellVolume } = generateBusyHourPrints(HOUR_OPEN_MS, 5_500);
        const totalVolume = buyVolume + sellVolume;
        const expectedDelta = buyVolume - sellVolume;

        // Add out-of-window prints before open and at/after close (half-open [open, close))
        const beforeOpen: RepairPrint = {
            aggTradeId: 49_999,
            timestampMs: HOUR_OPEN_MS - 1,
            price: 88_990,
            quantity: 12.5,
            isBuyerMaker: false,
        };
        const atClose: RepairPrint = {
            aggTradeId: 55_500,
            timestampMs: HOUR_CLOSE_MS,
            price: 89_200,
            quantity: 8.25,
            isBuyerMaker: true,
        };
        const allPrints = [beforeOpen, ...prints, atClose];

        const seenCursors: PrintRepairCursor[] = [];
        const fetchPage = async (cursor: PrintRepairCursor) => {
            seenCursors.push(cursor);
            const startIdx =
                cursor.fromId === null
                    ? 0
                    : allPrints.findIndex((p) => p.aggTradeId >= cursor.fromId!);
            if (startIdx === -1) {
                return [];
            }
            return allPrints.slice(startIdx, startIdx + cursor.limit);
        };

        const result = await repairCandlePrintsBounded({
            candleOpenMs: HOUR_OPEN_MS,
            candleCloseMs: HOUR_CLOSE_MS,
            fetchPage,
            maxPages: 12,
            maxPrints: 12_000,
            pageSize: 1_000,
            reportedVolume: totalVolume,
            reportedTrades: 5_500,
        });

        expect(result.printCount).toBe(5_500);
        expect(result.pagesFetched).toBe(6);
        expect(result.truncated).toBe(false);
        expect(result.complete).toBe(true);
        expect(result.confirmed).toBe(true);
        expect(result.fetchFailed).toBe(false);
        expect(result.outOfWindowCount).toBe(2);
        expect(result.duplicateCount).toBe(0);
        expect(result.buyVolume).toBeCloseTo(buyVolume, 10);
        expect(result.sellVolume).toBeCloseTo(sellVolume, 10);
        expect(result.totalVolume).toBeCloseTo(totalVolume, 10);
        expect(result.delta).toBeCloseTo(expectedDelta, 10);
        expect(result.volumeMismatch).toBeLessThan(1e-10);
        expect(result.tradeMismatch).toBe(0);
        expect(result.reasonCodes).toEqual([]);
        expect(seenCursors[0].fromId).toBeNull();
        expect(seenCursors[1].fromId).toBe(50_999);
        expect(Object.isFrozen(result.prints)).toBe(true);
    });

    it('deduplicates overlapping pages and sorts shared millisecond timestamps strictly by (timestampMs, aggTradeId)', async () => {
        const sharedTs = HOUR_OPEN_MS + 10_000;
        const page0: RepairPrint[] = [
            { aggTradeId: 103, timestampMs: sharedTs, price: 89_002, quantity: 0.3, isBuyerMaker: false },
            { aggTradeId: 101, timestampMs: sharedTs, price: 89_000, quantity: 0.1, isBuyerMaker: true },
            { aggTradeId: 102, timestampMs: sharedTs, price: 89_001, quantity: 0.2, isBuyerMaker: false },
        ];
        // Page 1 overlaps aggTradeIds 102 and 103 at the exact same millisecond
        const page1: RepairPrint[] = [
            { aggTradeId: 102, timestampMs: sharedTs, price: 89_001, quantity: 0.2, isBuyerMaker: false },
            { aggTradeId: 103, timestampMs: sharedTs, price: 89_002, quantity: 0.3, isBuyerMaker: false },
            { aggTradeId: 104, timestampMs: sharedTs, price: 89_003, quantity: 0.4, isBuyerMaker: true },
            { aggTradeId: 105, timestampMs: sharedTs + 1, price: 89_004, quantity: 0.5, isBuyerMaker: false },
        ];

        const result = await repairCandlePrintsBounded({
            candleOpenMs: HOUR_OPEN_MS,
            candleCloseMs: HOUR_CLOSE_MS,
            pageSize: 3,
            maxPages: 5,
            reportedVolume: 0.1 + 0.2 + 0.3 + 0.4 + 0.5,
            reportedTrades: 5,
            fetchPage: async (cursor) => {
                if (cursor.pageIndex === 0) {
                    return { prints: page0, nextFromId: 102, hasMore: true };
                }
                return { prints: page1, hasMore: false };
            },
        });

        expect(result.pagesFetched).toBe(2);
        expect(result.duplicateCount).toBe(2);
        expect(result.printCount).toBe(5);
        expect(result.prints.map((p) => p.aggTradeId)).toEqual([101, 102, 103, 104, 105]);
        expect(result.buyVolume).toBeCloseTo(1.0, 12);
        expect(result.sellVolume).toBeCloseTo(0.5, 12);
        expect(result.delta).toBeCloseTo(0.5, 12);
        expect(result.complete).toBe(true);
        expect(result.confirmed).toBe(true);
    });

    it('marks truncated or capped repairs as confirmed: false', async () => {
        const { prints, buyVolume, sellVolume } = generateBusyHourPrints(HOUR_OPEN_MS, 5_500);
        const totalVolume = buyVolume + sellVolume;

        // Capped by maxPages = 4 (4,000 prints < 5,500)
        const cappedByPages = await repairCandlePrintsBounded({
            candleOpenMs: HOUR_OPEN_MS,
            candleCloseMs: HOUR_CLOSE_MS,
            pageSize: 1_000,
            maxPages: 4,
            maxPrints: 12_000,
            reportedVolume: totalVolume,
            reportedTrades: 5_500,
            fetchPage: async (cursor) => {
                const start = cursor.pageIndex * cursor.limit;
                return prints.slice(start, start + cursor.limit);
            },
        });

        expect(cappedByPages.pagesFetched).toBe(4);
        expect(cappedByPages.printCount).toBe(4_000);
        expect(cappedByPages.truncated).toBe(true);
        expect(cappedByPages.complete).toBe(false);
        expect(cappedByPages.confirmed).toBe(false);
        expect(cappedByPages.reasonCodes).toContain('TRUNCATED_MAX_PAGES');

        // Capped by maxPrints = 2,500
        const cappedByPrints = await repairCandlePrintsBounded({
            candleOpenMs: HOUR_OPEN_MS,
            candleCloseMs: HOUR_CLOSE_MS,
            pageSize: 1_000,
            maxPages: 12,
            maxPrints: 2_500,
            reportedVolume: totalVolume,
            reportedTrades: 5_500,
            fetchPage: async (cursor) => {
                const start = cursor.pageIndex * cursor.limit;
                return prints.slice(start, start + cursor.limit);
            },
        });

        expect(cappedByPrints.printCount).toBe(2_500);
        expect(cappedByPrints.truncated).toBe(true);
        expect(cappedByPrints.complete).toBe(false);
        expect(cappedByPrints.confirmed).toBe(false);
        expect(cappedByPrints.reasonCodes).toContain('TRUNCATED_MAX_PRINTS');
    });

    it('marks confirmed: false on fetch failure or reconciliation mismatch', async () => {
        const page0: RepairPrint[] = [
            { aggTradeId: 1, timestampMs: HOUR_OPEN_MS + 100, price: 89_000, quantity: 1.0, isBuyerMaker: false },
            { aggTradeId: 2, timestampMs: HOUR_OPEN_MS + 200, price: 89_010, quantity: 2.0, isBuyerMaker: true },
        ];

        const failed = await repairCandlePrintsBounded({
            candleOpenMs: HOUR_OPEN_MS,
            candleCloseMs: HOUR_CLOSE_MS,
            pageSize: 2,
            fetchPage: async (cursor) => {
                if (cursor.pageIndex === 0) return page0;
                throw new Error('HTTP 429 rate limit');
            },
        });

        expect(failed.fetchFailed).toBe(true);
        expect(failed.failureReason).toContain('HTTP 429');
        expect(failed.complete).toBe(false);
        expect(failed.confirmed).toBe(false);
        expect(failed.reasonCodes).toContain('FETCH_FAILED');

        const mismatch = await repairCandlePrintsBounded({
            candleOpenMs: HOUR_OPEN_MS,
            candleCloseMs: HOUR_CLOSE_MS,
            pageSize: 10,
            reportedVolume: 9.0,
            reportedTrades: 4,
            fetchPage: async () => page0,
        });

        expect(mismatch.complete).toBe(true);
        expect(mismatch.confirmed).toBe(false);
        expect(mismatch.volumeMismatch).toBeCloseTo(6.0, 12);
        expect(mismatch.tradeMismatch).toBe(2);
        expect(mismatch.reasonCodes).toContain('VOLUME_MISMATCH');
        expect(mismatch.reasonCodes).toContain('TRADE_COUNT_MISMATCH');
    });

    it('detects stalled pagination cursors and prevents infinite loops', async () => {
        const page: RepairPrint[] = [
            { aggTradeId: 10, timestampMs: HOUR_OPEN_MS + 1_000, price: 89_000, quantity: 0.5, isBuyerMaker: false },
            { aggTradeId: 11, timestampMs: HOUR_OPEN_MS + 1_001, price: 89_001, quantity: 0.5, isBuyerMaker: true },
        ];

        const result = await repairCandlePrintsBounded({
            candleOpenMs: HOUR_OPEN_MS,
            candleCloseMs: HOUR_CLOSE_MS,
            pageSize: 2,
            maxPages: 6,
            fetchPage: async () => ({ prints: page, nextFromId: 10, hasMore: true }),
        });

        expect(result.pagesFetched).toBe(2);
        expect(result.complete).toBe(false);
        expect(result.confirmed).toBe(false);
        expect(result.reasonCodes).toContain('PAGINATION_STALLED');
    });
});
