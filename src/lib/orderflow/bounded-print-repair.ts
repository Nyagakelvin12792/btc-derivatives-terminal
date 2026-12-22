export interface RepairPrint {
    readonly aggTradeId: number;
    readonly timestampMs: number;
    readonly price: number;
    readonly quantity: number;
    readonly isBuyerMaker: boolean;
}

export interface PrintRepairCursor {
    readonly fromId: number | null;
    readonly startTimeMs: number;
    readonly endTimeMs: number;
    readonly limit: number;
    readonly pageIndex: number;
}

export interface PrintRepairPageResult {
    readonly prints: readonly RepairPrint[];
    readonly nextFromId?: number | null;
    readonly hasMore?: boolean;
}

export type FetchPrintPage = (
    cursor: PrintRepairCursor,
) => Promise<readonly RepairPrint[] | PrintRepairPageResult>;

export interface RepairCandlePrintsOptions {
    readonly candleOpenMs: number;
    readonly candleCloseMs: number;
    readonly fetchPage: FetchPrintPage;
    readonly maxPages?: number;
    readonly maxPrints?: number;
    readonly pageSize?: number;
    readonly reportedVolume?: number;
    readonly reportedTrades?: number;
    readonly volumeTolerance?: number;
    readonly tradeTolerance?: number;
}

export interface CandlePrintRepairResult {
    readonly candleOpenMs: number;
    readonly candleCloseMs: number;
    readonly prints: readonly RepairPrint[];
    readonly totalVolume: number;
    readonly buyVolume: number;
    readonly sellVolume: number;
    readonly delta: number;
    readonly printCount: number;
    readonly pagesFetched: number;
    readonly duplicateCount: number;
    readonly outOfWindowCount: number;
    readonly invalidPrintCount: number;
    readonly truncated: boolean;
    readonly complete: boolean;
    readonly confirmed: boolean;
    readonly fetchFailed: boolean;
    readonly failureReason: string | null;
    readonly volumeMismatch: number | null;
    readonly tradeMismatch: number | null;
    readonly reasonCodes: readonly string[];
}

function comparePrints(left: RepairPrint, right: RepairPrint): number {
    if (left.timestampMs !== right.timestampMs) {
        return left.timestampMs - right.timestampMs;
    }
    return left.aggTradeId - right.aggTradeId;
}

function isValidPrint(print: unknown): print is RepairPrint {
    if (typeof print !== 'object' || print === null) {
        return false;
    }
    const candidate = print as Partial<RepairPrint>;
    return (
        typeof candidate.aggTradeId === 'number' &&
        Number.isSafeInteger(candidate.aggTradeId) &&
        candidate.aggTradeId >= 0 &&
        typeof candidate.timestampMs === 'number' &&
        Number.isSafeInteger(candidate.timestampMs) &&
        candidate.timestampMs >= 0 &&
        typeof candidate.price === 'number' &&
        Number.isFinite(candidate.price) &&
        candidate.price > 0 &&
        typeof candidate.quantity === 'number' &&
        Number.isFinite(candidate.quantity) &&
        candidate.quantity > 0 &&
        typeof candidate.isBuyerMaker === 'boolean'
    );
}

function freezePrint(print: RepairPrint): RepairPrint {
    return Object.freeze({
        aggTradeId: print.aggTradeId,
        timestampMs: print.timestampMs,
        price: print.price,
        quantity: print.quantity,
        isBuyerMaker: print.isBuyerMaker,
    });
}

function normalizePageResult(
    raw: readonly RepairPrint[] | PrintRepairPageResult,
): { prints: readonly RepairPrint[]; nextFromId: number | null | undefined; hasMore: boolean | undefined } {
    if (Array.isArray(raw)) {
        return {
            prints: raw,
            nextFromId: undefined,
            hasMore: undefined,
        };
    }
    const pageObj = raw as PrintRepairPageResult;
    return {
        prints: pageObj.prints,
        nextFromId: pageObj.nextFromId,
        hasMore: pageObj.hasMore,
    };
}

function defaultVolumeTolerance(reportedVolume: number): number {
    return Math.max(1e-6, Math.abs(reportedVolume) * 1e-6);
}

export async function repairCandlePrintsBounded(
    options: RepairCandlePrintsOptions,
): Promise<CandlePrintRepairResult> {
    const {
        candleOpenMs,
        candleCloseMs,
        fetchPage,
        maxPages = 12,
        maxPrints = 12_000,
        pageSize = 1_000,
        reportedVolume,
        reportedTrades,
        volumeTolerance,
        tradeTolerance = 0,
    } = options;

    if (!Number.isSafeInteger(candleOpenMs) || !Number.isSafeInteger(candleCloseMs)) {
        throw new Error('candleOpenMs and candleCloseMs must be safe integers');
    }
    if (candleCloseMs <= candleOpenMs) {
        throw new Error(`candleCloseMs (${candleCloseMs}) must exceed candleOpenMs (${candleOpenMs})`);
    }
    if (!Number.isSafeInteger(maxPages) || maxPages <= 0) {
        throw new Error(`maxPages must be a positive integer, received ${String(maxPages)}`);
    }
    if (!Number.isSafeInteger(maxPrints) || maxPrints <= 0) {
        throw new Error(`maxPrints must be a positive integer, received ${String(maxPrints)}`);
    }
    if (!Number.isSafeInteger(pageSize) || pageSize <= 0) {
        throw new Error(`pageSize must be a positive integer, received ${String(pageSize)}`);
    }
    if (reportedVolume !== undefined && (!Number.isFinite(reportedVolume) || reportedVolume < 0)) {
        throw new Error(`Invalid reportedVolume: ${String(reportedVolume)}`);
    }
    if (reportedTrades !== undefined && (!Number.isSafeInteger(reportedTrades) || reportedTrades < 0)) {
        throw new Error(`Invalid reportedTrades: ${String(reportedTrades)}`);
    }

    const dedupedInWindow = new Map<number, RepairPrint>();
    const reasonCodes: string[] = [];

    let pagesFetched = 0;
    let duplicateCount = 0;
    let outOfWindowCount = 0;
    let invalidPrintCount = 0;
    let truncated = false;
    let fetchFailed = false;
    let failureReason: string | null = null;
    let reachedEnd = false;
    let stalled = false;

    let fromId: number | null = null;

    while (pagesFetched < maxPages) {
        const cursor: PrintRepairCursor = Object.freeze({
            fromId,
            startTimeMs: candleOpenMs,
            endTimeMs: candleCloseMs,
            limit: pageSize,
            pageIndex: pagesFetched,
        });

        let rawPage: readonly RepairPrint[] | PrintRepairPageResult;
        try {
            rawPage = await fetchPage(cursor);
        } catch (error) {
            fetchFailed = true;
            failureReason = error instanceof Error ? error.message : String(error);
            reasonCodes.push('FETCH_FAILED');
            break;
        }

        pagesFetched += 1;
        const { prints, nextFromId, hasMore } = normalizePageResult(rawPage);

        if (!Array.isArray(prints)) {
            fetchFailed = true;
            failureReason = 'fetchPage returned a non-array prints payload';
            reasonCodes.push('FETCH_FAILED');
            break;
        }

        if (prints.length === 0) {
            reachedEnd = true;
            break;
        }

        let maxAggTradeIdInPage = -1;
        let maxTimestampInPage = -1;
        let sawAfterClose = false;

        for (const item of prints) {
            if (!isValidPrint(item)) {
                invalidPrintCount += 1;
                continue;
            }
            if (item.aggTradeId > maxAggTradeIdInPage) {
                maxAggTradeIdInPage = item.aggTradeId;
            }
            if (item.timestampMs > maxTimestampInPage) {
                maxTimestampInPage = item.timestampMs;
            }
            if (item.timestampMs >= candleCloseMs) {
                sawAfterClose = true;
                outOfWindowCount += 1;
                continue;
            }
            if (item.timestampMs < candleOpenMs) {
                outOfWindowCount += 1;
                continue;
            }
            if (dedupedInWindow.has(item.aggTradeId)) {
                duplicateCount += 1;
                continue;
            }
            dedupedInWindow.set(item.aggTradeId, freezePrint(item));
        }

        if (dedupedInWindow.size > maxPrints) {
            truncated = true;
            reasonCodes.push('TRUNCATED_MAX_PRINTS');
            break;
        }

        // Stop if caller explicitly says no more pages
        if (hasMore === false) {
            reachedEnd = true;
            break;
        }

        // Stop if we crossed past the candle close timestamp
        if (sawAfterClose && maxTimestampInPage >= candleCloseMs) {
            reachedEnd = true;
            break;
        }

        // Stop if venue returned a short page and did not explicitly claim more pages
        if (hasMore === undefined && prints.length < pageSize) {
            reachedEnd = true;
            break;
        }

        // Advance pagination cursor via explicit nextFromId or maxAggTradeId + 1
        const computedNextFromId =
            nextFromId !== undefined
                ? nextFromId
                : maxAggTradeIdInPage >= 0
                  ? maxAggTradeIdInPage + 1
                  : null;

        if (computedNextFromId === null) {
            stalled = true;
            reasonCodes.push('PAGINATION_STALLED');
            break;
        }

        if (fromId !== null && computedNextFromId <= fromId) {
            stalled = true;
            reasonCodes.push('PAGINATION_STALLED');
            break;
        }

        fromId = computedNextFromId;
    }

    if (!reachedEnd && !fetchFailed && !stalled && !truncated && pagesFetched >= maxPages) {
        truncated = true;
        reasonCodes.push('TRUNCATED_MAX_PAGES');
    }

    if (invalidPrintCount > 0) {
        reasonCodes.push('INVALID_PRINT');
    }

    const sortedPrints = Array.from(dedupedInWindow.values()).sort(comparePrints);
    const boundedPrints =
        sortedPrints.length > maxPrints ? sortedPrints.slice(0, maxPrints) : sortedPrints;

    let buyVolume = 0;
    let sellVolume = 0;
    for (const print of boundedPrints) {
        // Binance aggTrade convention: buyerIsMaker=true means aggressive SELL; false means aggressive BUY.
        if (print.isBuyerMaker) {
            sellVolume += print.quantity;
        } else {
            buyVolume += print.quantity;
        }
    }
    const totalVolume = buyVolume + sellVolume;
    const delta = buyVolume - sellVolume;
    const printCount = boundedPrints.length;

    const volumeMismatch =
        reportedVolume !== undefined ? Math.abs(totalVolume - reportedVolume) : null;
    const tradeMismatch =
        reportedTrades !== undefined ? Math.abs(printCount - reportedTrades) : null;

    const effectiveVolumeTolerance =
        reportedVolume !== undefined
            ? (volumeTolerance ?? defaultVolumeTolerance(reportedVolume))
            : 0;
    const volumeWithinTolerance =
        volumeMismatch === null || volumeMismatch <= effectiveVolumeTolerance;
    const tradesWithinTolerance =
        tradeMismatch === null || tradeMismatch <= tradeTolerance;

    if (!volumeWithinTolerance) {
        reasonCodes.push('VOLUME_MISMATCH');
    }
    if (!tradesWithinTolerance) {
        reasonCodes.push('TRADE_COUNT_MISMATCH');
    }

    const complete = !truncated && !fetchFailed && !stalled && reachedEnd && invalidPrintCount === 0;
    const confirmed = complete && volumeWithinTolerance && tradesWithinTolerance;

    return Object.freeze({
        candleOpenMs,
        candleCloseMs,
        prints: Object.freeze(boundedPrints),
        totalVolume,
        buyVolume,
        sellVolume,
        delta,
        printCount,
        pagesFetched,
        duplicateCount,
        outOfWindowCount,
        invalidPrintCount,
        truncated,
        complete,
        confirmed,
        fetchFailed,
        failureReason,
        volumeMismatch,
        tradeMismatch,
        reasonCodes: Object.freeze(reasonCodes),
    });
}
