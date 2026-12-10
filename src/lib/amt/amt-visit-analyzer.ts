import type { HistoricalReference } from './previous-extremes';
import { detectVisitExhaustion } from './exhaustion';
import type { BinanceMarketBar } from '../binance/types';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import { AMT_RULE_CONFIG_V1, type AmtRuleConfig } from './amt-rule-config';

export type AmtLevelSource = 'HVN' | 'POC' | 'VAH' | 'VAL' | 'VWAP' | 'AVWAP' | 'USER' | 'OPTIONS_CALL' | 'OPTIONS_PUT' | 'IV_EXPECTED_MOVE';

export interface AmtLevelInput {
    id: string;
    source: AmtLevelSource;
    label: string;
    price: number;
    bandLow?: number;
    bandHigh?: number;
    anchorLabel: string;
    profileBuyBtc?: number;
    profileSellBtc?: number;
    profileBinSize?: number;
    userSelected?: boolean;
    historicalReferences?: readonly HistoricalReference[];
    observedAtMs?: number;
    dteBucket?: string;
}

export interface AmtMergedLevel {
    id: string;
    source: AmtLevelSource;
    label: string;
    price: number;
    low: number;
    high: number;
    anchorLabel: string;
    contributingLevels: AmtLevelInput[];
    prioritizedByUser: boolean;
    profileBuyBtc: number;
    profileSellBtc: number;
    profileBinSize: number | null;
}

export type AmtReadingType =
    | 'CANDIDATE_SELL_ABSORPTION'
    | 'CANDIDATE_BUY_ABSORPTION'
    | 'CANDIDATE_BUY_EXHAUSTION'
    | 'CANDIDATE_SELL_EXHAUSTION'
    | 'REJECTION'
    | 'ACCEPTANCE_CONTINUATION'
    | 'PULLBACK_RETEST'
    | 'TWO_SIDED_TRADE';

export type AmtReadingStatus = 'PROVISIONAL' | 'CONFIRMED';
export type AmtDirection = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type AmtDataSource = 'AGG_TRADE_LIVE' | 'BAR_APPROXIMATION';

export interface HistoricalProfileSummary {
    buyBtc: number;
    sellBtc: number;
    totalBtc: number;
    deltaBtc: number;
    buySharePct: number;
    anchorLabel: string;
    binSize: number | null;
    isBalanced: boolean;
}

export interface VisitMeasurementSummary {
    visitNumber: number;
    enteredAtMs: number;
    lastEventAtMs: number;
    elapsedSec: number;
    aggressiveBuyBtc: number;
    aggressiveSellBtc: number;
    recentDeltaBtc: number;
    tradeCount: number;
    progressTicks: number;
    maxPenetrationTicks: number;
    timeBeyondSec: number;
    repeatEdgeHits: number;
    consecutiveClosesBeyond: number;
    retestResponse: string | null;
    dataSource: AmtDataSource;
}

export interface AmtReadingEvent {
    id: string;
    zoneId: string;
    type: AmtReadingType;
    subType?: 'FAILED_HOLD' | 'LIVE_RETURN' | 'CLOSE_CONFIRMED';
    status: AmtReadingStatus;
    direction: AmtDirection;
    markerCode: 'S-ABS' | 'B-ABS' | 'B-EXH' | 'S-EXH' | 'REJ' | 'ACC' | 'FAIL' | 'PB' | '2-WAY';
    markerTitle: string;
    plainLanguageSummary: string;
    anchorPrice: number;
    invalidationPrice?: number;
    frozenZoneLow: number;
    frozenZoneHigh: number;
    contributingLevels: readonly AmtLevelInput[];
    historicalProfile: HistoricalProfileSummary;
    currentVisit: VisitMeasurementSummary;
    triggeredAtMs: number;
    expiresAtMs: number;
    ruleVersion: string;
    calibrationStatus: string;
}

export interface ActiveVisitSnapshot {
    zoneId: string;
    visitNumber: number;
    frozenLow: number;
    frozenHigh: number;
    contributingLevels: readonly AmtLevelInput[];
    historicalProfile: HistoricalProfileSummary;
    measurement: VisitMeasurementSummary;
    currentReading: AmtReadingEvent;
}

export interface MergedLaneMarker {
    id: string;
    anchorPrice: number;
    primaryEvent: AmtReadingEvent;
    groupedEvents: AmtReadingEvent[];
    markerCode: string;
    status: AmtReadingStatus;
    direction: AmtDirection;
    type: AmtReadingType;
}

interface InternalVisitState {
    zone: AmtMergedLevel;
    visitNumber: number;
    frozenLow: number;
    frozenHigh: number;
    frozenAnchorPrice: number;
    frozenContributingLevels: AmtLevelInput[];
    frozenHistoricalProfile: HistoricalProfileSummary;
    enteredAtMs: number;
    enteredPrice: number;
    lastEventAtMs: number;
    aggressiveBuyBtc: number;
    aggressiveSellBtc: number;
    recentTrades: Array<{ timeMs: number; signedBtc: number; price: number }>;
    exhaustionFired: boolean;
    tradeCount: number;
    minPriceInVisit: number;
    maxPriceInVisit: number;
    resistanceEdgePrices: number[];
    supportEdgePrices: number[];
    beyondSide: 'ABOVE' | 'BELOW' | null;
    beyondEnteredAtMs: number | null;
    beyondCumulativeMs: number;
    lastTimestampForBeyondMs: number | null;
    maxPenetrationAboveTicks: number;
    maxPenetrationBelowTicks: number;
    liveRejectionUpperFired: boolean;
    liveRejectionLowerFired: boolean;
    closeRejectionUpperFired: boolean;
    closeRejectionLowerFired: boolean;
    sellAbsorptionFired: boolean;
    buyAbsorptionFired: boolean;
    consecutiveClosesAbove: number;
    consecutiveClosesBelow: number;
    breakoutSide: 'ABOVE' | 'BELOW' | null;
    barsSinceBreakout: number;
    acceptanceFiredAbove: boolean;
    acceptanceFiredBelow: boolean;
    failedHoldFired: boolean;
    pullbackTouched: boolean;
    pullbackExtremePrice: number | null;
    recentBarsBeyond: BinanceMarketBar[];
    pullbackFired: boolean;
    outsideSinceMs: number | null;
    lastDataSource: AmtDataSource;
    activeReading: AmtReadingEvent;
}

function alignPriceToBin(price: number, binSize: number | null): number {
    if (!binSize || !Number.isFinite(binSize) || binSize <= 0) return price;
    return Math.round(price / binSize) * binSize;
}

function summarizeHistoricalProfile(levels: readonly AmtLevelInput[]): HistoricalProfileSummary {
    let buyBtc = 0;
    let sellBtc = 0;
    let binSize: number | null = null;
    for (const lvl of levels) {
        if (Number.isFinite(lvl.profileBuyBtc)) buyBtc += Math.max(0, lvl.profileBuyBtc!);
        if (Number.isFinite(lvl.profileSellBtc)) sellBtc += Math.max(0, lvl.profileSellBtc!);
        if (binSize === null && Number.isFinite(lvl.profileBinSize) && (lvl.profileBinSize ?? 0) > 0) {
            binSize = lvl.profileBinSize!;
        }
    }
    const totalBtc = buyBtc + sellBtc;
    const buySharePct = totalBtc > 0 ? (buyBtc / totalBtc) * 100 : 50;
    const isBalanced = totalBtc === 0 || Math.abs(buySharePct - 50) <= 8;
    const anchors = [...new Set(levels.map((l) => l.anchorLabel).filter(Boolean))];
    return {
        buyBtc: Math.round(buyBtc * 1_000) / 1_000,
        sellBtc: Math.round(sellBtc * 1_000) / 1_000,
        totalBtc: Math.round(totalBtc * 1_000) / 1_000,
        deltaBtc: Math.round((buyBtc - sellBtc) * 1_000) / 1_000,
        buySharePct: Math.round(buySharePct * 10) / 10,
        anchorLabel: anchors.join(' · ') || 'Session anchor',
        binSize,
        isBalanced,
    };
}

/**
 * Merges overlapping structural levels into discrete AMT zones while preserving every
 * contributing level and prioritizing any user-selected level.
 */
export function mergeOverlappingLevels(
    levels: readonly AmtLevelInput[],
    config: AmtRuleConfig = AMT_RULE_CONFIG_V1,
    userSelectedLevelId: string | null = null,
): AmtMergedLevel[] {
    const valid = levels.filter((lvl) => Number.isFinite(lvl.price) && lvl.price > 0);
    if (valid.length === 0) return [];

    const normalized = valid.map((lvl) => {
        const halfBand = config.defaultZoneHalfWidthTicks * config.tickSize;
        const low = Number.isFinite(lvl.bandLow) ? Math.min(lvl.bandLow!, lvl.price) : lvl.price - halfBand;
        const high = Number.isFinite(lvl.bandHigh) ? Math.max(lvl.bandHigh!, lvl.price) : lvl.price + halfBand;
        return {
            raw: lvl,
            low,
            high,
            isSelected: Boolean(lvl.userSelected || (userSelectedLevelId && lvl.id === userSelectedLevelId)),
        };
    });

    // Sort user-selected first, then ascending price so selected zones anchor merged clusters cleanly
    normalized.sort((a, b) => {
        if (a.isSelected !== b.isSelected) return a.isSelected ? -1 : 1;
        return a.raw.price - b.raw.price;
    });

    const clusters: Array<{
        low: number;
        high: number;
        items: typeof normalized;
        hasSelected: boolean;
    }> = [];

    for (const item of normalized) {
        const tol = item.raw.price * (config.zoneMergeToleranceBps / 10_000);
        const match = clusters.find((cluster) => !(item.high + tol < cluster.low || item.low - tol > cluster.high));
        if (match) {
            match.low = Math.min(match.low, item.low);
            match.high = Math.max(match.high, item.high);
            match.items.push(item);
            if (item.isSelected) match.hasSelected = true;
        } else {
            clusters.push({
                low: item.low,
                high: item.high,
                items: [item],
                hasSelected: item.isSelected,
            });
        }
    }

    return clusters
        .map((cluster): AmtMergedLevel => {
            const contributors = cluster.items.map((i) => i.raw);
            const selectedItem = cluster.items.find((i) => i.isSelected);
            const primary = selectedItem?.raw ?? contributors[0];
            const hist = summarizeHistoricalProfile(contributors);
            const weightedPrice = selectedItem
                ? selectedItem.raw.price
                : contributors.reduce((s, c) => s + c.price, 0) / contributors.length;
            const zoneId = contributors.map((c) => c.id).sort().join('+');
            return {
                id: zoneId,
                source: primary.source,
                label:
                    contributors.length > 1
                        ? `${primary.label} (+${contributors.length - 1})`
                        : primary.label,
                price: alignPriceToBin(weightedPrice, hist.binSize),
                low: cluster.low,
                high: cluster.high,
                anchorLabel: hist.anchorLabel,
                contributingLevels: contributors,
                prioritizedByUser: cluster.hasSelected,
                profileBuyBtc: hist.buyBtc,
                profileSellBtc: hist.sellBtc,
                profileBinSize: hist.binSize,
            };
        })
        .sort((a, b) => {
            if (a.prioritizedByUser !== b.prioritizedByUser) return a.prioritizedByUser ? -1 : 1;
            return a.price - b.price;
        });
}

/**
 * Strictly causal Live AMT Level-Visit Analyzer.
 * Separates historical profile row stats from live current-visit effort/response,
 * freezes entry boundaries so developing profiles never rewrite past signals,
 * and emits Provisional vs Close-Confirmed readings.
 */
export class AmtVisitAnalyzer {
    private readonly config: AmtRuleConfig;
    private zones: AmtMergedLevel[] = [];
    private activeVisits = new Map<string, InternalVisitState>();
    private visitCounts = new Map<string, number>();
    private completedEvents: AmtReadingEvent[] = [];
    private lastTimestampMs = 0;
    private eventSeq = 0;

    constructor(config: AmtRuleConfig = AMT_RULE_CONFIG_V1) {
        this.config = config;
    }

    updateLevels(levels: readonly AmtLevelInput[], userSelectedLevelId: string | null = null): void {
        this.zones = mergeOverlappingLevels(levels, this.config, userSelectedLevelId);
    }

    getZones(): readonly AmtMergedLevel[] {
        return this.zones;
    }

    getActiveVisits(): ActiveVisitSnapshot[] {
        return [...this.activeVisits.values()].map((visit) => ({
            zoneId: visit.zone.id,
            visitNumber: visit.visitNumber,
            frozenLow: visit.frozenLow,
            frozenHigh: visit.frozenHigh,
            contributingLevels: visit.frozenContributingLevels,
            historicalProfile: visit.frozenHistoricalProfile,
            measurement: this.buildMeasurement(visit),
            currentReading: visit.activeReading,
        }));
    }

    getEvents(nowMs?: number, includeExpired = false): AmtReadingEvent[] {
        const refMs = nowMs ?? this.lastTimestampMs;
        const active = [...this.activeVisits.values()].map((v) => v.activeReading);
        const validCompleted = includeExpired
            ? this.completedEvents
            : this.completedEvents.filter((ev) => refMs <= ev.expiresAtMs);
        return [...validCompleted, ...active].sort((a, b) => a.triggeredAtMs - b.triggeredAtMs);
    }

    ingestTrade(trade: ClassifiedTradeV1): void {
        if (trade.tradeTime < this.lastTimestampMs) return; // enforce causal monotonic replay
        this.lastTimestampMs = trade.tradeTime;
        this.stepPriceAndVolume({
            timestampMs: trade.tradeTime,
            price: trade.price,
            buyBtc: trade.aggressor === 'BUY' ? trade.quantityBtc : 0,
            sellBtc: trade.aggressor === 'SELL' ? trade.quantityBtc : 0,
            tradeCountDelta: 1,
            dataSource: 'AGG_TRADE_LIVE',
        });
    }

    ingestClosedBar(bar: BinanceMarketBar, observedAtMs: number = bar.closeTime): void {
        // Fixed 15m confirmation. Delayed delivery is stamped when observed, never backdated.
        if (bar.closeTime - Number(bar.time) * 1000 + 1 !== 900_000 || bar.closeTime > observedAtMs) return;
        const barTimeMs = Math.max(bar.closeTime, observedAtMs, this.lastTimestampMs);
        this.lastTimestampMs = barTimeMs;

        // Ensure bar range touching any zone initiates or continues a visit even on bar-only feeds
        for (const zone of this.zones) {
            const entryBuf = this.config.entryBufferTicks * this.config.tickSize;
            const existing = this.activeVisits.get(zone.id);
            const barTouchedZone = bar.low <= zone.high + entryBuf && bar.high >= zone.low - entryBuf;
            if (!existing && barTouchedZone) {
                const seedPrice = Math.min(Math.max(bar.close, zone.low), zone.high);
                this.openVisit(zone, seedPrice, Math.max(bar.time * 1_000, barTimeMs - 1), 'BAR_APPROXIMATION');
            }
            const visit = this.activeVisits.get(zone.id);
            if (!visit) continue;
            // A wick from before first contact is not evidence about this frozen visit.
            if (Number(bar.time) * 1000 < visit.enteredAtMs) continue;

            // Update excursions & edge touches causally from bar high/low
            visit.minPriceInVisit = Math.min(visit.minPriceInVisit, bar.low);
            visit.maxPriceInVisit = Math.max(visit.maxPriceInVisit, bar.high);
            visit.maxPenetrationAboveTicks = Math.max(
                visit.maxPenetrationAboveTicks,
                Math.max(0, (bar.high - visit.frozenHigh) / this.config.tickSize),
            );
            visit.maxPenetrationBelowTicks = Math.max(
                visit.maxPenetrationBelowTicks,
                Math.max(0, (visit.frozenLow - bar.low) / this.config.tickSize),
            );
            visit.lastEventAtMs = barTimeMs;
            if (visit.tradeCount === 0) {
                visit.aggressiveBuyBtc += bar.takerBuyVolume;
                visit.aggressiveSellBtc += bar.takerSellVolume;
                visit.tradeCount += Math.max(1, Math.round(bar.trades));
                visit.lastDataSource = 'BAR_APPROXIMATION';
            }

            this.evaluateClosedBarOnVisit(visit, bar, barTimeMs);
        }

        // Handle exit hold if latest close left active visits beyond exitDistanceTicks
        this.checkVisitExits(bar.close, barTimeMs);
    }

    private stepPriceAndVolume(step: {
        timestampMs: number;
        price: number;
        buyBtc: number;
        sellBtc: number;
        tradeCountDelta: number;
        dataSource: AmtDataSource;
    }): void {
        const entryBuf = this.config.entryBufferTicks * this.config.tickSize;

        // First update any active visits
        for (const visit of this.activeVisits.values()) {
            this.accumulateTradeOnVisit(visit, step);
        }

        // Open visits on zones just entered (or prioritized user level)
        for (const zone of this.zones) {
            if (this.activeVisits.has(zone.id)) continue;
            if (step.price >= zone.low - entryBuf && step.price <= zone.high + entryBuf) {
                const visit = this.openVisit(zone, step.price, step.timestampMs, step.dataSource);
                this.accumulateTradeOnVisit(visit, step);
            }
        }

        this.checkVisitExits(step.price, step.timestampMs);
    }

    private openVisit(
        zone: AmtMergedLevel,
        entryPrice: number,
        enteredAtMs: number,
        dataSource: AmtDataSource,
    ): InternalVisitState {
        const nextNum = (this.visitCounts.get(zone.id) ?? 0) + 1;
        this.visitCounts.set(zone.id, nextNum);

        // Freeze boundary observed at entry so developing VP shifts cannot rewrite past or ongoing signals
        const frozenLow = zone.low;
        const frozenHigh = zone.high;
        const frozenAnchorPrice = alignPriceToBin(zone.price, zone.profileBinSize);
        const frozenContributingLevels = zone.contributingLevels.map((l) => ({ ...l }));
        const frozenHistoricalProfile = summarizeHistoricalProfile(frozenContributingLevels);

        const initialVisit: InternalVisitState = {
            zone,
            visitNumber: nextNum,
            frozenLow,
            frozenHigh,
            frozenAnchorPrice,
            frozenContributingLevels,
            frozenHistoricalProfile,
            enteredAtMs,
            enteredPrice: entryPrice,
            lastEventAtMs: enteredAtMs,
            aggressiveBuyBtc: 0,
            aggressiveSellBtc: 0,
            recentTrades: [],
            exhaustionFired: false,
            tradeCount: 0,
            minPriceInVisit: entryPrice,
            maxPriceInVisit: entryPrice,
            resistanceEdgePrices: [],
            supportEdgePrices: [],
            beyondSide: null,
            beyondEnteredAtMs: null,
            beyondCumulativeMs: 0,
            lastTimestampForBeyondMs: null,
            maxPenetrationAboveTicks: 0,
            maxPenetrationBelowTicks: 0,
            liveRejectionUpperFired: false,
            liveRejectionLowerFired: false,
            closeRejectionUpperFired: false,
            closeRejectionLowerFired: false,
            sellAbsorptionFired: false,
            buyAbsorptionFired: false,
            consecutiveClosesAbove: 0,
            consecutiveClosesBelow: 0,
            breakoutSide: null,
            barsSinceBreakout: 0,
            acceptanceFiredAbove: false,
            acceptanceFiredBelow: false,
            failedHoldFired: false,
            pullbackTouched: false,
            pullbackExtremePrice: null,
            recentBarsBeyond: [],
            pullbackFired: false,
            outsideSinceMs: null,
            lastDataSource: dataSource,
            activeReading: null as unknown as AmtReadingEvent,
        };

        const histSignedDelta = frozenHistoricalProfile.deltaBtc >= 0
            ? `+${frozenHistoricalProfile.deltaBtc.toFixed(1)}`
            : frozenHistoricalProfile.deltaBtc.toFixed(1);
        initialVisit.activeReading = this.createEvent(initialVisit, {
            type: 'TWO_SIDED_TRADE',
            status: 'PROVISIONAL',
            direction: 'NEUTRAL',
            markerCode: '2-WAY',
            markerTitle: `Rotation at ${zone.label} (Neutral)`,
            plainLanguageSummary:
                frozenHistoricalProfile.isBalanced
                    ? `Provisional · At ${zone.label} ($${frozenLow.toFixed(1)}–$${frozenHigh.toFixed(1)}): full profile is balanced (${frozenHistoricalProfile.buySharePct}% buy, Δ ${histSignedDelta} BTC). Visit #${nextNum} is neutral until flow stalls or breaks out. Invalidated on ${this.config.acceptanceRequiredCloses} closes outside zone.`
                    : `Provisional · Entered ${zone.label} ($${frozenLow.toFixed(1)}–$${frozenHigh.toFixed(1)}, full profile Δ ${histSignedDelta} BTC). Tracking live visit #${nextNum} effort vs response. Invalidated on ${this.config.acceptanceRequiredCloses} closes outside zone.`,
            triggeredAtMs: enteredAtMs,
        });

        this.activeVisits.set(zone.id, initialVisit);
        return initialVisit;
    }

    private accumulateTradeOnVisit(
        visit: InternalVisitState,
        step: {
            timestampMs: number;
            price: number;
            buyBtc: number;
            sellBtc: number;
            tradeCountDelta: number;
            dataSource: AmtDataSource;
        },
    ): void {
        const tick = this.config.tickSize;
        const zoneSpan = Math.max(tick * 10, visit.frozenHigh - visit.frozenLow);
        const edgeBand = zoneSpan * this.config.edgeBandFraction;
        const prevTs = visit.lastEventAtMs;
        visit.lastEventAtMs = step.timestampMs;
        visit.lastDataSource = step.dataSource;

        visit.aggressiveBuyBtc += step.buyBtc;
        visit.aggressiveSellBtc += step.sellBtc;
        visit.tradeCount += step.tradeCountDelta;

        const signed = step.buyBtc - step.sellBtc;
        visit.recentTrades.push({ timeMs: step.timestampMs, signedBtc: signed, price: step.price });
        const cutoffMs = step.timestampMs - Math.max(60_000, this.config.recentDeltaWindowMs);
        while (visit.recentTrades.length > 0 && visit.recentTrades[0].timeMs < cutoffMs) {
            visit.recentTrades.shift();
        }

        visit.minPriceInVisit = Math.min(visit.minPriceInVisit, step.price);
        visit.maxPriceInVisit = Math.max(visit.maxPriceInVisit, step.price);

        // Penetration & time beyond boundary
        if (step.price > visit.frozenHigh) {
            const penTicks = (step.price - visit.frozenHigh) / tick;
            visit.maxPenetrationAboveTicks = Math.max(visit.maxPenetrationAboveTicks, penTicks);
            if (visit.beyondSide === 'ABOVE' && visit.lastTimestampForBeyondMs !== null) {
                visit.beyondCumulativeMs += Math.max(0, step.timestampMs - visit.lastTimestampForBeyondMs);
            } else {
                visit.beyondSide = 'ABOVE';
                visit.beyondEnteredAtMs = step.timestampMs;
            }
            visit.lastTimestampForBeyondMs = step.timestampMs;
        } else if (step.price < visit.frozenLow) {
            const penTicks = (visit.frozenLow - step.price) / tick;
            visit.maxPenetrationBelowTicks = Math.max(visit.maxPenetrationBelowTicks, penTicks);
            if (visit.beyondSide === 'BELOW' && visit.lastTimestampForBeyondMs !== null) {
                visit.beyondCumulativeMs += Math.max(0, step.timestampMs - visit.lastTimestampForBeyondMs);
            } else {
                visit.beyondSide = 'BELOW';
                visit.beyondEnteredAtMs = step.timestampMs;
            }
            visit.lastTimestampForBeyondMs = step.timestampMs;
        } else {
            visit.lastTimestampForBeyondMs = step.timestampMs;
        }

        // Record edge hits for repeat buying/selling at the same price level
        if (step.buyBtc > 0 && step.price >= visit.frozenHigh - edgeBand && step.price <= visit.frozenHigh + edgeBand) {
            this.pushClusterPrice(visit.resistanceEdgePrices, step.price);
        }
        if (step.sellBtc > 0 && step.price <= visit.frozenLow + edgeBand && step.price >= visit.frozenLow - edgeBand) {
            this.pushClusterPrice(visit.supportEdgePrices, step.price);
        }

        const totalVol = visit.aggressiveBuyBtc + visit.aggressiveSellBtc;
        const elapsedMs = step.timestampMs - visit.enteredAtMs;
        const enoughData =
            visit.tradeCount >= this.config.minVisitTrades &&
            totalVol >= this.config.minVisitVolumeBtc &&
            elapsedMs >= this.config.minVisitElapsedMs;

        // 1. Live Return Rejection (resistance upper boundary)
        const minPen = this.config.rejectionMinPenetrationTicks;
        const minRetPrice = this.config.rejectionMinReturnTicks * tick;
        if (
            visit.maxPenetrationAboveTicks >= minPen &&
            step.price <= visit.frozenHigh - minRetPrice &&
            !visit.liveRejectionUpperFired &&
            (step.timestampMs - (visit.beyondEnteredAtMs ?? step.timestampMs)) <= this.config.rejectionReturnWindowMs
        ) {
            visit.liveRejectionUpperFired = true;
            const visitDelta = visit.aggressiveBuyBtc - visit.aggressiveSellBtc;
            const rejEvent = this.createEvent(visit, {
                type: 'REJECTION',
                subType: 'LIVE_RETURN',
                status: 'PROVISIONAL',
                direction: 'BEARISH',
                markerCode: 'REJ',
                markerTitle: `Rejection Below ${visit.zone.label}`,
                plainLanguageSummary: `Provisional · Swept ${Math.round(visit.maxPenetrationAboveTicks)}t above ${visit.zone.label} ($${visit.frozenHigh.toFixed(1)}) and snapped back inside (this visit Δ ${visitDelta >= 0 ? '+' : ''}${visitDelta.toFixed(2)} BTC vs profile ${visit.frozenHistoricalProfile.deltaBtc.toFixed(1)} BTC). Invalidated if price accepts above $${(visit.frozenHigh + visit.maxPenetrationAboveTicks * tick).toFixed(1)}.`,
                triggeredAtMs: step.timestampMs,
                retestResponse: 'Failed above boundary; awaiting bar close confirmation.',
            });
            visit.activeReading = rejEvent;
            this.completedEvents.push(rejEvent);
            return;
        }

        // 2. Live Return Rejection (support lower boundary)
        if (
            visit.maxPenetrationBelowTicks >= minPen &&
            step.price >= visit.frozenLow + minRetPrice &&
            !visit.liveRejectionLowerFired &&
            (step.timestampMs - (visit.beyondEnteredAtMs ?? step.timestampMs)) <= this.config.rejectionReturnWindowMs
        ) {
            visit.liveRejectionLowerFired = true;
            const visitDelta = visit.aggressiveBuyBtc - visit.aggressiveSellBtc;
            const rejEvent = this.createEvent(visit, {
                type: 'REJECTION',
                subType: 'LIVE_RETURN',
                status: 'PROVISIONAL',
                direction: 'BULLISH',
                markerCode: 'REJ',
                markerTitle: `Rejection Reclaim at ${visit.zone.label}`,
                plainLanguageSummary: `Provisional · Swept ${Math.round(visit.maxPenetrationBelowTicks)}t below ${visit.zone.label} ($${visit.frozenLow.toFixed(1)}) and reclaimed inside (this visit Δ ${visitDelta >= 0 ? '+' : ''}${visitDelta.toFixed(2)} BTC). Invalidated below $${(visit.frozenLow - visit.maxPenetrationBelowTicks * tick).toFixed(1)}.`,
                triggeredAtMs: step.timestampMs,
                retestResponse: 'Reclaimed support boundary; awaiting bar close confirmation.',
            });
            visit.activeReading = rejEvent;
            this.completedEvents.push(rejEvent);
            return;
        }

        if (!enoughData) {
            // Keep neutral TWO_SIDED_TRADE updated with live numbers until criteria are met
            if (visit.activeReading.type === 'TWO_SIDED_TRADE') {
                const visitDelta = visit.aggressiveBuyBtc - visit.aggressiveSellBtc;
                visit.activeReading = this.createEvent(visit, {
                    type: 'TWO_SIDED_TRADE',
                    status: 'PROVISIONAL',
                    direction: 'NEUTRAL',
                    markerCode: '2-WAY',
                    markerTitle: `Rotation at ${visit.zone.label} (Neutral)`,
                    plainLanguageSummary: `Provisional · Visit #${visit.visitNumber} at ${visit.zone.label}: ${visit.frozenHistoricalProfile.isBalanced ? 'balanced full profile; ' : ''}rotating (${totalVol.toFixed(2)} BTC, visit Δ ${visitDelta >= 0 ? '+' : ''}${visitDelta.toFixed(2)} vs profile Δ ${visit.frozenHistoricalProfile.deltaBtc.toFixed(1)} BTC). Neutral until effort stalls or closes outside. Invalidated on ${this.config.acceptanceRequiredCloses} closes beyond zone.`,
                    triggeredAtMs: Math.max(prevTs, step.timestampMs),
                });
            }
            return;
        }

        const upwardProgressTicks = Math.max(0, (visit.maxPriceInVisit - visit.enteredPrice) / tick);
        const downwardProgressTicks = Math.max(0, (visit.enteredPrice - visit.minPriceInVisit) / tick);
        const buyShare = totalVol > 0 ? visit.aggressiveBuyBtc / totalVol : 0.5;
        const sellShare = totalVol > 0 ? visit.aggressiveSellBtc / totalVol : 0.5;

        // 3. Candidate Sell-Side Absorption at Resistance: heavy aggressive buying near upper edge, limited lift
        if (
            !visit.sellAbsorptionFired &&
            visit.aggressiveBuyBtc >= this.config.absorptionMinEffortBtc &&
            buyShare >= this.config.absorptionMinDominanceShare &&
            upwardProgressTicks <= this.config.absorptionMaxProgressTicks &&
            visit.resistanceEdgePrices.length >= this.config.absorptionRepeatPriceHits
        ) {
            visit.sellAbsorptionFired = true;
            const ev = this.createEvent(visit, {
                type: 'CANDIDATE_SELL_ABSORPTION',
                status: 'PROVISIONAL',
                direction: 'BEARISH',
                markerCode: 'S-ABS',
                markerTitle: `Sell Absorption at ${visit.zone.label}`,
                plainLanguageSummary: `Provisional · Buyers lifted ${visit.aggressiveBuyBtc.toFixed(2)} BTC (${(buyShare * 100).toFixed(0)}% buy) at ${visit.zone.label} ($${visit.frozenHigh.toFixed(1)}) with only ${Math.round(upwardProgressTicks)}t lift (profile Δ ${visit.frozenHistoricalProfile.deltaBtc.toFixed(1)} BTC). Invalidated on ${this.config.acceptanceRequiredCloses} closes above $${visit.frozenHigh.toFixed(1)}.`,
                triggeredAtMs: step.timestampMs,
                retestResponse: 'Passive ask liquidity appears to absorb aggressive buys; not yet a retreat rejection.',
            });
            visit.activeReading = ev;
            this.completedEvents.push(ev);
            return;
        }

        // 4. Candidate Buy-Side Absorption at Support: heavy aggressive selling near lower edge, limited drop
        if (
            !visit.buyAbsorptionFired &&
            visit.aggressiveSellBtc >= this.config.absorptionMinEffortBtc &&
            sellShare >= this.config.absorptionMinDominanceShare &&
            downwardProgressTicks <= this.config.absorptionMaxProgressTicks &&
            visit.supportEdgePrices.length >= this.config.absorptionRepeatPriceHits
        ) {
            visit.buyAbsorptionFired = true;
            const ev = this.createEvent(visit, {
                type: 'CANDIDATE_BUY_ABSORPTION',
                status: 'PROVISIONAL',
                direction: 'BULLISH',
                markerCode: 'B-ABS',
                markerTitle: `Buy Absorption at ${visit.zone.label}`,
                plainLanguageSummary: `Provisional · Sellers hit ${visit.aggressiveSellBtc.toFixed(2)} BTC (${(sellShare * 100).toFixed(0)}% sell) into ${visit.zone.label} ($${visit.frozenLow.toFixed(1)}) with only ${Math.round(downwardProgressTicks)}t drop (profile Δ ${visit.frozenHistoricalProfile.deltaBtc.toFixed(1)} BTC). Invalidated on ${this.config.acceptanceRequiredCloses} closes below $${visit.frozenLow.toFixed(1)}.`,
                triggeredAtMs: step.timestampMs,
                retestResponse: 'Passive bid liquidity appears to absorb aggressive sells; monitor for recovery vs breakdown acceptance.',
            });
            visit.activeReading = ev;
            this.completedEvents.push(ev);
            return;
        }

        if (!visit.exhaustionFired && visit.activeReading.status === 'PROVISIONAL' && visit.lastDataSource === 'AGG_TRADE_LIVE') {
            const exhaustion = detectVisitExhaustion(visit.recentTrades, step.timestampMs,
                visit.frozenLow, visit.frozenHigh, this.config.absorptionMaxProgressTicks * tick);
            if (exhaustion) {
                visit.exhaustionFired = true;
                const bullish = exhaustion.direction === 'BULLISH';
                const ev = this.createEvent(visit, {
                    type: bullish ? 'CANDIDATE_SELL_EXHAUSTION' : 'CANDIDATE_BUY_EXHAUSTION',
                    status: 'PROVISIONAL', direction: exhaustion.direction,
                    markerCode: bullish ? 'S-EXH' : 'B-EXH',
                    markerTitle: `Possible ${bullish ? 'seller' : 'buyer'} exhaustion at ${visit.zone.label}`,
                    plainLanguageSummary: `Provisional: ${bullish ? 'sell' : 'buy'} effort declined from ${exhaustion.previousEffortBtc.toFixed(2)} to ${exhaustion.currentEffortBtc.toFixed(2)} BTC across equal 15-second windows with limited price progress. Wait for price confirmation.`,
                    triggeredAtMs: step.timestampMs,
                    retestResponse: 'Declining aggression is context, not a reversal trigger.',
                });
                visit.activeReading = ev;
                this.completedEvents.push(ev);
                return;
            }
        }

        if (visit.activeReading.type === 'TWO_SIDED_TRADE') {
            const visitDelta = visit.aggressiveBuyBtc - visit.aggressiveSellBtc;
            visit.activeReading = this.createEvent(visit, {
                type: 'TWO_SIDED_TRADE',
                status: 'PROVISIONAL',
                direction: 'NEUTRAL',
                markerCode: '2-WAY',
                markerTitle: `Rotation at ${visit.zone.label} (Neutral)`,
                plainLanguageSummary: `Provisional · Visit #${visit.visitNumber} at ${visit.zone.label} (${((step.timestampMs - visit.enteredAtMs) / 1000).toFixed(0)}s): ${visit.aggressiveBuyBtc.toFixed(2)}B / ${visit.aggressiveSellBtc.toFixed(2)}S (visit Δ ${visitDelta >= 0 ? '+' : ''}${visitDelta.toFixed(2)} vs ${visit.frozenHistoricalProfile.isBalanced ? 'balanced ' : ''}profile Δ ${visit.frozenHistoricalProfile.deltaBtc.toFixed(1)}). Balanced rotation — neutral bias. Invalidated on ${this.config.acceptanceRequiredCloses} closes beyond [$${visit.frozenLow.toFixed(1)}–$${visit.frozenHigh.toFixed(1)}].`,
                triggeredAtMs: step.timestampMs,
            });
        }
    }

    private evaluateClosedBarOnVisit(visit: InternalVisitState, bar: BinanceMarketBar, barTimeMs: number): void {
        const tick = this.config.tickSize;
        const margin = this.config.acceptanceMinMarginTicks * tick;
        const minPen = this.config.rejectionMinPenetrationTicks;
        const entryBuf = this.config.entryBufferTicks * tick;

        // Close-confirmed Rejections (wick penetrated beyond boundary, bar closed back inside)
        if (
            !visit.closeRejectionUpperFired &&
            (bar.high - visit.frozenHigh) / tick >= minPen &&
            bar.close < visit.frozenHigh
        ) {
            visit.closeRejectionUpperFired = true;
            const ev = this.createEvent(visit, {
                type: 'REJECTION',
                subType: 'CLOSE_CONFIRMED',
                status: 'CONFIRMED',
                direction: 'BEARISH',
                markerCode: 'REJ',
                markerTitle: `Rejection Below ${visit.zone.label}`,
                plainLanguageSummary: `Close-Confirmed · ${visit.zone.label} swept $${bar.high.toFixed(1)} (${Math.round((bar.high - visit.frozenHigh) / tick)}t above) and closed back at $${bar.close.toFixed(1)}. Invalidated on close above $${bar.high.toFixed(1)}.`,
                triggeredAtMs: barTimeMs,
                retestResponse: 'Close-confirmed rejection below frozen upper edge.',
            });
            visit.activeReading = ev;
            this.completedEvents.push(ev);
        } else if (
            !visit.closeRejectionLowerFired &&
            (visit.frozenLow - bar.low) / tick >= minPen &&
            bar.close > visit.frozenLow
        ) {
            visit.closeRejectionLowerFired = true;
            const ev = this.createEvent(visit, {
                type: 'REJECTION',
                subType: 'CLOSE_CONFIRMED',
                status: 'CONFIRMED',
                direction: 'BULLISH',
                markerCode: 'REJ',
                markerTitle: `Rejection Reclaim at ${visit.zone.label}`,
                plainLanguageSummary: `Close-Confirmed · ${visit.zone.label} swept $${bar.low.toFixed(1)} (${Math.round((visit.frozenLow - bar.low) / tick)}t below) and closed back at $${bar.close.toFixed(1)}. Invalidated on close below $${bar.low.toFixed(1)}.`,
                triggeredAtMs: barTimeMs,
                retestResponse: 'Close-confirmed reclaim above frozen lower edge.',
            });
            visit.activeReading = ev;
            this.completedEvents.push(ev);
        }

        // Check Failed Hold first whenever prior acceptance reverses back into or through the frozen zone
        if (
            !visit.failedHoldFired &&
            ((visit.acceptanceFiredAbove && bar.close < visit.frozenHigh) ||
                (visit.acceptanceFiredBelow && bar.close > visit.frozenLow))
        ) {
            visit.failedHoldFired = true;
            const direction: AmtDirection = visit.acceptanceFiredAbove ? 'BEARISH' : 'BULLISH';
            const ev = this.createEvent(visit, {
                type: 'ACCEPTANCE_CONTINUATION',
                subType: 'FAILED_HOLD',
                status: 'CONFIRMED',
                direction,
                markerCode: 'FAIL',
                markerTitle: `Failed Hold at ${visit.zone.label}`,
                plainLanguageSummary: `Close-Confirmed · Acceptance beyond ${visit.zone.label} failed — closed back inside [$${visit.frozenLow.toFixed(1)}–$${visit.frozenHigh.toFixed(1)}] at $${bar.close.toFixed(1)}. Invalidated if price re-accepts outside.`,
                triggeredAtMs: barTimeMs,
                retestResponse: 'Acceptance hold failed; rotation back through value likely.',
            });
            visit.activeReading = ev;
            this.completedEvents.push(ev);
        }

        // Acceptance & Continuation (15m 2-close hold preset) + Pullback Retest
        if (bar.close >= visit.frozenHigh + margin) {
            visit.consecutiveClosesAbove += 1;
            visit.consecutiveClosesBelow = 0;
            visit.breakoutSide = 'ABOVE';
            visit.barsSinceBreakout += 1;
            visit.recentBarsBeyond.push(bar);
            if (visit.recentBarsBeyond.length > this.config.pullbackExtremeBreakBars + 2) {
                visit.recentBarsBeyond.shift();
            }

            if (visit.consecutiveClosesAbove >= this.config.acceptanceRequiredCloses && !visit.acceptanceFiredAbove) {
                visit.acceptanceFiredAbove = true;
                const ev = this.createEvent(visit, {
                    type: 'ACCEPTANCE_CONTINUATION',
                    status: 'CONFIRMED',
                    direction: 'BULLISH',
                    markerCode: 'ACC',
                    markerTitle: `Acceptance Above ${visit.zone.label}`,
                    plainLanguageSummary: `Close-Confirmed · ${visit.consecutiveClosesAbove} consecutive closes above ${visit.zone.label} ($${visit.frozenHigh.toFixed(1)}, +${margin.toFixed(1)} margin). Buyers establishing value above zone. Invalidated on close back inside $${visit.frozenHigh.toFixed(1)}.`,
                    triggeredAtMs: barTimeMs,
                    retestResponse: 'Hold confirmed by consecutive closes beyond resistance.',
                });
                visit.activeReading = ev;
                this.completedEvents.push(ev);
            }

            // Pullback-Retest tracking: bar low retested frozenHigh +/- entryBuf within maxBars
            if (visit.barsSinceBreakout <= this.config.pullbackMaxBars && bar.low <= visit.frozenHigh + entryBuf) {
                visit.pullbackTouched = true;
                const prior = visit.recentBarsBeyond.slice(-(this.config.pullbackExtremeBreakBars + 1), -1);
                if (prior.length > 0) {
                    visit.pullbackExtremePrice = Math.max(...prior.map((b) => b.high));
                }
            } else if (
                visit.pullbackTouched &&
                !visit.pullbackFired &&
                visit.pullbackExtremePrice !== null &&
                visit.barsSinceBreakout <= this.config.pullbackMaxBars &&
                bar.close > visit.pullbackExtremePrice
            ) {
                visit.pullbackFired = true;
                const ev = this.createEvent(visit, {
                    type: 'PULLBACK_RETEST',
                    status: 'CONFIRMED',
                    direction: 'BULLISH',
                    markerCode: 'PB',
                    markerTitle: 'Pullback Retest Continuation',
                    plainLanguageSummary: `Retested $${visit.frozenHigh.toFixed(1)} within ${visit.barsSinceBreakout} bars and broke above 3-bar extreme ($${visit.pullbackExtremePrice.toFixed(1)}).`,
                    triggeredAtMs: barTimeMs,
                    retestResponse: 'Hold confirmed on pullback retest + extreme break.',
                });
                visit.activeReading = ev;
                this.completedEvents.push(ev);
            }
        } else if (bar.close <= visit.frozenLow - margin) {
            visit.consecutiveClosesBelow += 1;
            visit.consecutiveClosesAbove = 0;
            visit.breakoutSide = 'BELOW';
            visit.barsSinceBreakout += 1;
            visit.recentBarsBeyond.push(bar);
            if (visit.recentBarsBeyond.length > this.config.pullbackExtremeBreakBars + 2) {
                visit.recentBarsBeyond.shift();
            }

            if (visit.consecutiveClosesBelow >= this.config.acceptanceRequiredCloses && !visit.acceptanceFiredBelow) {
                visit.acceptanceFiredBelow = true;
                const ev = this.createEvent(visit, {
                    type: 'ACCEPTANCE_CONTINUATION',
                    status: 'CONFIRMED',
                    direction: 'BEARISH',
                    markerCode: 'ACC',
                    markerTitle: `Acceptance Below (${this.config.acceptancePresetLabel})`,
                    plainLanguageSummary: `${visit.consecutiveClosesBelow} consecutive closes below $${visit.frozenLow.toFixed(1)}. Sellers are establishing value below ${visit.zone.label}.`,
                    triggeredAtMs: barTimeMs,
                    retestResponse: 'Breakdown acceptance confirmed by consecutive closes below support.',
                });
                visit.activeReading = ev;
                this.completedEvents.push(ev);
            }

            if (visit.barsSinceBreakout <= this.config.pullbackMaxBars && bar.high >= visit.frozenLow - entryBuf) {
                visit.pullbackTouched = true;
                const prior = visit.recentBarsBeyond.slice(-(this.config.pullbackExtremeBreakBars + 1), -1);
                if (prior.length > 0) {
                    visit.pullbackExtremePrice = Math.min(...prior.map((b) => b.low));
                }
            } else if (
                visit.pullbackTouched &&
                !visit.pullbackFired &&
                visit.pullbackExtremePrice !== null &&
                visit.barsSinceBreakout <= this.config.pullbackMaxBars &&
                bar.close < visit.pullbackExtremePrice
            ) {
                visit.pullbackFired = true;
                const ev = this.createEvent(visit, {
                    type: 'PULLBACK_RETEST',
                    status: 'CONFIRMED',
                    direction: 'BEARISH',
                    markerCode: 'PB',
                    markerTitle: 'Pullback Retest Continuation (Short)',
                    plainLanguageSummary: `Retested $${visit.frozenLow.toFixed(1)} within ${visit.barsSinceBreakout} bars and broke below 3-bar low ($${visit.pullbackExtremePrice.toFixed(1)}).`,
                    triggeredAtMs: barTimeMs,
                    retestResponse: 'Breakdown continuation confirmed after pullback retest.',
                });
                visit.activeReading = ev;
                this.completedEvents.push(ev);
            }
        } else {
            visit.consecutiveClosesAbove = 0;
            visit.consecutiveClosesBelow = 0;
        }
    }

    private checkVisitExits(price: number, timestampMs: number): void {
        const exitDist = this.config.exitDistanceTicks * this.config.tickSize;
        for (const [zoneId, visit] of this.activeVisits.entries()) {
            // While monitoring post-acceptance hold/pullback within pullbackMaxBars, keep breakout visit active so Failed Hold is caught.
            const holdingBreakoutWatch =
                (visit.acceptanceFiredAbove || visit.acceptanceFiredBelow) &&
                !visit.failedHoldFired &&
                visit.barsSinceBreakout <= this.config.pullbackMaxBars;
            if (holdingBreakoutWatch) {
                visit.outsideSinceMs = null;
                continue;
            }
            const isOutside = price > visit.frozenHigh + exitDist || price < visit.frozenLow - exitDist;
            if (!isOutside) {
                visit.outsideSinceMs = null;
                continue;
            }
            if (visit.outsideSinceMs === null) {
                visit.outsideSinceMs = timestampMs;
                continue;
            }
            if (timestampMs - visit.outsideSinceMs >= this.config.exitHoldMs) {
                this.activeVisits.delete(zoneId);
            }
        }
    }

    private pushClusterPrice(bucket: number[], price: number): void {
        const minGap = this.config.tickSize * 0.5;
        if (bucket.length === 0 || Math.abs(bucket[bucket.length - 1] - price) >= minGap) {
            bucket.push(price);
        }
    }

    private buildMeasurement(visit: InternalVisitState, retestResponse: string | null = null): VisitMeasurementSummary {
        const recentDelta = visit.recentTrades.filter((item) => item.timeMs >= visit.lastEventAtMs - this.config.recentDeltaWindowMs).reduce((sum, item) => sum + item.signedBtc, 0);
        const progressTicks =
            visit.zone.source === 'VAL' || visit.buyAbsorptionFired
                ? Math.round((visit.enteredPrice - visit.minPriceInVisit) / this.config.tickSize)
                : Math.round((visit.maxPriceInVisit - visit.enteredPrice) / this.config.tickSize);
        return {
            visitNumber: visit.visitNumber,
            enteredAtMs: visit.enteredAtMs,
            lastEventAtMs: visit.lastEventAtMs,
            elapsedSec: Math.max(0, Math.round((visit.lastEventAtMs - visit.enteredAtMs) / 1_000)),
            aggressiveBuyBtc: Math.round(visit.aggressiveBuyBtc * 1_000) / 1_000,
            aggressiveSellBtc: Math.round(visit.aggressiveSellBtc * 1_000) / 1_000,
            recentDeltaBtc: Math.round(recentDelta * 1_000) / 1_000,
            tradeCount: visit.tradeCount,
            progressTicks,
            maxPenetrationTicks: Math.round(Math.max(visit.maxPenetrationAboveTicks, visit.maxPenetrationBelowTicks)),
            timeBeyondSec: Math.round((visit.beyondCumulativeMs / 1_000) * 10) / 10,
            repeatEdgeHits: Math.max(visit.resistanceEdgePrices.length, visit.supportEdgePrices.length),
            consecutiveClosesBeyond: Math.max(visit.consecutiveClosesAbove, visit.consecutiveClosesBelow),
            retestResponse,
            dataSource: visit.lastDataSource,
        };
    }

    private createEvent(
        visit: InternalVisitState,
        params: {
            type: AmtReadingType;
            subType?: 'FAILED_HOLD' | 'LIVE_RETURN' | 'CLOSE_CONFIRMED';
            status: AmtReadingStatus;
            direction: AmtDirection;
            markerCode: AmtReadingEvent['markerCode'];
            markerTitle: string;
            plainLanguageSummary: string;
            triggeredAtMs: number;
            retestResponse?: string;
        },
    ): AmtReadingEvent {
        this.eventSeq += 1;
        return {
            id: `amt-ev-${visit.visitNumber}-${this.eventSeq}-${params.markerCode.toLowerCase()}`,
            zoneId: visit.zone.id,
            type: params.type,
            subType: params.subType,
            status: params.status,
            direction: params.direction,
            markerCode: params.markerCode,
            markerTitle: params.markerTitle,
            plainLanguageSummary: params.plainLanguageSummary,
            anchorPrice: visit.frozenAnchorPrice,
            invalidationPrice: params.direction === 'BULLISH'
                ? visit.minPriceInVisit - this.config.tickSize * this.config.rejectionMinReturnTicks
                : params.direction === 'BEARISH'
                  ? visit.maxPriceInVisit + this.config.tickSize * this.config.rejectionMinReturnTicks : undefined,
            frozenZoneLow: visit.frozenLow,
            frozenZoneHigh: visit.frozenHigh,
            contributingLevels: visit.frozenContributingLevels,
            historicalProfile: visit.frozenHistoricalProfile,
            currentVisit: this.buildMeasurement(visit, params.retestResponse ?? null),
            triggeredAtMs: params.triggeredAtMs,
            expiresAtMs: params.triggeredAtMs + this.config.markerTtlMs,
            ruleVersion: this.config.version,
            calibrationStatus: this.config.calibrationStatus,
        };
    }
}

/**
 * Merges visually overlapping markers in the narrow right-scale lane and expires stale inactive markers.
 */
export function expireAndMergeLaneMarkers(
    events: readonly AmtReadingEvent[],
    nowMs: number,
    priceToY: (price: number) => number | null,
    minSeparationPx = 24,
    priority: (event: AmtReadingEvent) => number = () => 0,
): MergedLaneMarker[] {
    const active = events.filter((ev) => ev.triggeredAtMs <= nowMs && nowMs <= ev.expiresAtMs);
    if (active.length === 0) return [];

    // Prefer contextual matches, then confirmation and recency.
    const ranked = [...active].sort((a, b) => {
        const difference = priority(b) - priority(a);
        if (difference) return difference;
        if (a.status !== b.status) return a.status === 'CONFIRMED' ? -1 : 1;
        return b.triggeredAtMs - a.triggeredAtMs;
    });

    const groups: Array<{ y: number; primary: AmtReadingEvent; events: AmtReadingEvent[] }> = [];
    for (const ev of ranked) {
        const y = priceToY(ev.anchorPrice);
        if (y === null || !Number.isFinite(y)) continue;
        const hit = groups.find((g) => Math.abs(g.y - y) < minSeparationPx);
        if (hit) {
            hit.events.push(ev);
        } else {
            groups.push({ y, primary: ev, events: [ev] });
        }
    }

    return groups.map((g) => ({
        id: g.primary.id,
        anchorPrice: g.primary.anchorPrice,
        primaryEvent: g.primary,
        groupedEvents: g.events,
        markerCode: g.events.length > 1 ? `${g.primary.markerCode}+${g.events.length - 1}` : g.primary.markerCode,
        status: g.primary.status,
        direction: g.primary.direction,
        type: g.primary.type,
    }));
}
