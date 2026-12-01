import type { RawDepthTopBookSnapshot } from '../binance/liquidity-worker-protocol';
import type { LiquiditySequenceState } from '../binance/types';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import { AMT_RULE_CONFIG_V1, type AmtRuleConfig } from './amt-rule-config';

export type ReplenishmentFeedState =
    | 'UNAVAILABLE'
    | 'SUSPENDED_SEQUENCE_GAP'
    | 'MONITORING'
    | 'POSSIBLE_REPLENISHMENT'
    | 'CONFIRMED_ICEBERG';

export type MissingReplenishmentInput = 'TRADE_STREAM' | 'L2_DEPTH' | 'ORDER_LEVEL_IDS';

export interface ReplenishmentCandidate {
    id: string;
    side: 'BID' | 'ASK';
    price: number;
    label: 'Possible replenishment' | 'Confirmed iceberg';
    repetitions: number;
    executedQtyBtc: number;
    peakDisplayedQtyBtc: number;
    executedToDisplayedRatio: number;
    windowMs: number;
    lastObservedAtMs: number;
}

export interface ReplenishmentEvaluationResult {
    state: ReplenishmentFeedState;
    missingInputs: MissingReplenishmentInput[];
    hasOrderLevelIds: boolean;
    sequenceState: LiquiditySequenceState;
    resyncRequired: boolean;
    reason: string;
    candidates: ReplenishmentCandidate[];
}

interface LevelCycleTracker {
    key: string;
    side: 'BID' | 'ASK';
    price: number;
    windowStartMs: number;
    lastEventAtMs: number;
    lastDisplayedQtyBtc: number;
    peakDisplayedQtyBtc: number;
    executedSinceSnapshotBtc: number;
    executedCumulativeBtc: number;
    repetitions: number;
}

/**
 * Feed-gated replenishment detector running directly on shared trade + aggregated L2 depth feeds.
 * Strictly separates aggregated L2 inference (`Possible replenishment`) from order-ID-confirmed
 * icebergs (`hasOrderLevelIds === true`), suspends immediately on depth sequence gaps, and
 * discloses exact missing inputs on bar-only or demo feeds.
 */
export class PossibleReplenishmentDetector {
    private readonly config: AmtRuleConfig;
    private readonly trackers = new Map<string, LevelCycleTracker>();
    private readonly processedTradeIds = new Set<number>();
    private lastBookUpdateId: number | null = null;
    private suspendedForGap = false;
    private activeCandidates = new Map<string, ReplenishmentCandidate>();

    constructor(config: AmtRuleConfig = AMT_RULE_CONFIG_V1) {
        this.config = config;
    }

    reset(): void {
        this.trackers.clear();
        this.processedTradeIds.clear();
        this.lastBookUpdateId = null;
        this.activeCandidates.clear();
    }

    evaluate(params: {
        trades: readonly ClassifiedTradeV1[];
        topBook: RawDepthTopBookSnapshot | null;
        sequenceState: LiquiditySequenceState;
        resyncRequired: boolean;
        tradeConnected: boolean;
        hasOrderLevelIds?: boolean;
        nowMs?: number;
    }): ReplenishmentEvaluationResult {
        const hasOrderLevelIds = Boolean(params.hasOrderLevelIds);
        const rule = this.config.replenishment;
        const missingInputs: MissingReplenishmentInput[] = [];

        if (!params.tradeConnected && params.trades.length === 0) {
            missingInputs.push('TRADE_STREAM');
        }
        if (params.topBook === null && params.sequenceState !== 'GAP') {
            missingInputs.push('L2_DEPTH');
        }

        // Suspend immediately whenever the depth book encounters a sequence gap until resynchronized
        if (params.sequenceState === 'GAP' || params.resyncRequired) {
            this.suspendedForGap = true;
            this.reset();
            return {
                state: 'SUSPENDED_SEQUENCE_GAP',
                missingInputs,
                hasOrderLevelIds,
                sequenceState: params.sequenceState,
                resyncRequired: params.resyncRequired,
                reason:
                    'Depth sequence continuity broken (GAP / resync required). Possible replenishment detection is suspended until snapshot resynchronization completes.',
                candidates: [],
            };
        }

        if (this.suspendedForGap && params.sequenceState === 'LIVE' && !params.resyncRequired) {
            this.suspendedForGap = false;
        }

        if (missingInputs.length > 0 || !params.topBook) {
            return {
                state: 'UNAVAILABLE',
                missingInputs,
                hasOrderLevelIds,
                sequenceState: params.sequenceState,
                resyncRequired: params.resyncRequired,
                reason: `Unavailable: missing ${missingInputs.join(', ')}. Replenishment requires continuous aggressor trades and L2 depth.`,
                candidates: [],
            };
        }

        const nowMs = params.nowMs ?? params.topBook.eventTime;
        const book = params.topBook;

        // Index current resting quantities by side+rounded tick
        const currentBids = new Map<number, number>();
        const currentAsks = new Map<number, number>();
        for (const lvl of book.bids) currentBids.set(this.normalizePrice(lvl.price), lvl.quantity);
        for (const lvl of book.asks) currentAsks.set(this.normalizePrice(lvl.price), lvl.quantity);

        // Step 1: Attribute unseen trades to matching resting side (BUY trades lift ASKS, SELL trades hit BIDS)
        for (const trade of params.trades) {
            if (this.processedTradeIds.has(trade.aggregateTradeId)) continue;
            this.processedTradeIds.add(trade.aggregateTradeId);
            if (this.processedTradeIds.size > 10_000) {
                const oldest = this.processedTradeIds.values().next().value;
                if (oldest !== undefined) this.processedTradeIds.delete(oldest);
            }

            if (nowMs - trade.tradeTime > rule.matchingWindowMs * (rule.minRepetitions + 1)) continue;
            if (trade.quantityBtc < rule.minExecutedQtyBtc * 0.25) continue;

            const restingSide: 'BID' | 'ASK' = trade.aggressor === 'BUY' ? 'ASK' : 'BID';
            const sideMap = restingSide === 'ASK' ? currentAsks : currentBids;
            const matchedPrice = this.findNearestPrice(sideMap, trade.price, rule.priceToleranceTicks * this.config.tickSize);
            if (matchedPrice === null) continue;

            const key = `${restingSide}:${matchedPrice}`;
            const displayedQty = sideMap.get(matchedPrice) ?? 0;
            const existing = this.trackers.get(key);

            if (!existing || trade.tradeTime - existing.windowStartMs > rule.matchingWindowMs * rule.minRepetitions) {
                this.trackers.set(key, {
                    key,
                    side: restingSide,
                    price: matchedPrice,
                    windowStartMs: trade.tradeTime,
                    lastEventAtMs: trade.tradeTime,
                    lastDisplayedQtyBtc: displayedQty,
                    peakDisplayedQtyBtc: displayedQty,
                    executedSinceSnapshotBtc: trade.quantityBtc,
                    executedCumulativeBtc: trade.quantityBtc,
                    repetitions: 1,
                });
            } else {
                const spacedEnough = trade.tradeTime - existing.lastEventAtMs >= rule.cycleCooldownMs || existing.executedSinceSnapshotBtc === 0;
                existing.lastEventAtMs = trade.tradeTime;
                existing.executedSinceSnapshotBtc += trade.quantityBtc;
                existing.executedCumulativeBtc += trade.quantityBtc;
                existing.peakDisplayedQtyBtc = Math.max(existing.peakDisplayedQtyBtc, displayedQty);
                if (spacedEnough) {
                    existing.repetitions += 1;
                }
            }
        }

        // Step 2: Reconcile trackers against current L2 depth snapshot update
        if (this.lastBookUpdateId !== book.lastUpdateId) {
            this.lastBookUpdateId = book.lastUpdateId;
            for (const [key, tracker] of this.trackers.entries()) {
                const sideMap = tracker.side === 'ASK' ? currentAsks : currentBids;
                const currentQty = sideMap.get(tracker.price) ?? 0;
                const qtyDrop = Math.max(0, tracker.lastDisplayedQtyBtc - currentQty);

                // Cancel-without-fill check: if displayed qty dropped sharply without corresponding execution, discard tracker
                const unexplainedDrop =
                    qtyDrop > 0 &&
                    tracker.executedSinceSnapshotBtc < qtyDrop * (1 - rule.maxCancelWithoutFillFraction);
                if (unexplainedDrop || currentQty < rule.minDisplayedQtyBtc * 0.2) {
                    this.trackers.delete(key);
                    this.activeCandidates.delete(key);
                    continue;
                }

                // True refill / persistent display confirmation: resting liquidity held or reloaded after execution
                const ratio =
                    tracker.peakDisplayedQtyBtc > 0
                        ? tracker.executedCumulativeBtc / tracker.peakDisplayedQtyBtc
                        : 0;
                const refilledOrHeld = currentQty >= tracker.lastDisplayedQtyBtc * 0.65;

                if (
                    refilledOrHeld &&
                    tracker.repetitions >= rule.minRepetitions &&
                    tracker.executedCumulativeBtc >= rule.minExecutedQtyBtc &&
                    ratio >= rule.minExecutedToDisplayedRatio &&
                    tracker.peakDisplayedQtyBtc >= rule.minDisplayedQtyBtc
                ) {
                    this.activeCandidates.set(key, {
                        id: `repl-${key}-${tracker.windowStartMs}`,
                        side: tracker.side,
                        price: tracker.price,
                        label: hasOrderLevelIds ? 'Confirmed iceberg' : 'Possible replenishment',
                        repetitions: tracker.repetitions,
                        executedQtyBtc: Math.round(tracker.executedCumulativeBtc * 1_000) / 1_000,
                        peakDisplayedQtyBtc: Math.round(tracker.peakDisplayedQtyBtc * 1_000) / 1_000,
                        executedToDisplayedRatio: Math.round(ratio * 100) / 100,
                        windowMs: Math.max(1, tracker.lastEventAtMs - tracker.windowStartMs),
                        lastObservedAtMs: nowMs,
                    });
                }

                tracker.lastDisplayedQtyBtc = currentQty;
                tracker.peakDisplayedQtyBtc = Math.max(tracker.peakDisplayedQtyBtc, currentQty);
                tracker.executedSinceSnapshotBtc = 0;
            }
        }

        // Expire stale trackers/candidates
        const maxAgeMs = rule.matchingWindowMs * 6;
        for (const [key, candidate] of this.activeCandidates.entries()) {
            if (nowMs - candidate.lastObservedAtMs > maxAgeMs) {
                this.activeCandidates.delete(key);
            }
        }

        const candidates = [...this.activeCandidates.values()].sort(
            (a, b) => b.executedToDisplayedRatio - a.executedToDisplayedRatio,
        );

        if (candidates.length > 0) {
            return {
                state: hasOrderLevelIds ? 'CONFIRMED_ICEBERG' : 'POSSIBLE_REPLENISHMENT',
                missingInputs: hasOrderLevelIds ? [] : ['ORDER_LEVEL_IDS'],
                hasOrderLevelIds,
                sequenceState: params.sequenceState,
                resyncRequired: params.resyncRequired,
                reason: hasOrderLevelIds
                    ? `Detected ${candidates.length} order-ID confirmed iceberg zone(s).`
                    : `Detected ${candidates.length} possible replenishment zone(s) on aggregated L2 depth (cannot verify order IDs).`,
                candidates,
            };
        }

        return {
            state: 'MONITORING',
            missingInputs: hasOrderLevelIds ? [] : ['ORDER_LEVEL_IDS'],
            hasOrderLevelIds,
            sequenceState: params.sequenceState,
            resyncRequired: params.resyncRequired,
            reason: hasOrderLevelIds
                ? 'Monitoring live MBO order stream for iceberg refills.'
                : 'Monitoring live aggressor trades and aggregated L2 depth for possible replenishment.',
            candidates: [],
        };
    }

    private normalizePrice(price: number): number {
        return Math.round(price / this.config.tickSize) * this.config.tickSize;
    }

    private findNearestPrice(sideMap: Map<number, number>, price: number, tolerance: number): number | null {
        const exact = this.normalizePrice(price);
        if (sideMap.has(exact)) return exact;
        let best: number | null = null;
        let bestDist = Infinity;
        for (const levelPrice of sideMap.keys()) {
            const dist = Math.abs(levelPrice - price);
            if (dist <= tolerance && dist < bestDist) {
                bestDist = dist;
                best = levelPrice;
            }
        }
        return best;
    }
}
