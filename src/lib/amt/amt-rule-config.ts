import type { BinanceInterval, MarketVenue } from '../binance/types';
import { getVenueTickSize } from '../binance/types';

export const AMT_RULE_CONFIG_VERSION = '1.0.0-hypothesis' as const;
export const AMT_CALIBRATION_STATUS = 'SIMULATOR_HYPOTHESIS_UNCALIBRATED' as const;

export interface ReplenishmentRuleConfig {
    readonly matchingWindowMs: number;
    readonly minRepetitions: number;
    readonly minExecutedToDisplayedRatio: number;
    readonly priceToleranceTicks: number;
    readonly maxEventSkewMs: number;
    readonly minExecutedQtyBtc: number;
    readonly minDisplayedQtyBtc: number;
    readonly maxCancelWithoutFillFraction: number;
    readonly cycleCooldownMs: number;
}

export interface AmtRuleConfig {
    readonly version: typeof AMT_RULE_CONFIG_VERSION;
    readonly calibrationStatus: typeof AMT_CALIBRATION_STATUS;
    readonly calibrationNote: string;
    readonly instrument: 'BTCUSDT';
    readonly tickSize: number;
    readonly units: {
        readonly volume: 'BTC';
        readonly distance: 'TICKS';
        readonly time: 'MILLISECONDS';
    };
    readonly zoneMergeToleranceBps: number;
    readonly defaultZoneHalfWidthTicks: number;
    readonly entryBufferTicks: number;
    readonly exitDistanceTicks: number;
    readonly exitHoldMs: number;
    readonly edgeBandFraction: number;
    readonly minVisitTrades: number;
    readonly minVisitVolumeBtc: number;
    readonly minVisitElapsedMs: number;
    readonly recentDeltaWindowMs: number;
    readonly absorptionMinEffortBtc: number;
    readonly absorptionMinDominanceShare: number;
    readonly absorptionMaxProgressTicks: number;
    readonly absorptionRepeatPriceHits: number;
    readonly absorptionPriceClusterTicks: number;
    readonly rejectionMinPenetrationTicks: number;
    readonly rejectionMinReturnTicks: number;
    readonly rejectionReturnWindowMs: number;
    readonly acceptancePresetLabel: string;
    readonly acceptanceTimeframe: BinanceInterval;
    readonly acceptanceRequiredCloses: number;
    readonly acceptanceMinMarginTicks: number;
    readonly pullbackMaxBars: number;
    readonly pullbackExtremeBreakBars: number;
    readonly markerTtlMs: number;
    readonly replenishment: ReplenishmentRuleConfig;
}

export function createAmtRuleConfig(venue: MarketVenue = 'BINANCE_PERP'): AmtRuleConfig {
    const tickSize = getVenueTickSize(venue);
    // Normalize tick-denominated distances so USD price thresholds stay identical (~$5-$15) across Perp ($0.10 tick) and Spot ($0.01 tick).
    const tickScale = Math.max(1, Math.round(0.1 / tickSize));
    return {
        version: AMT_RULE_CONFIG_VERSION,
        calibrationStatus: AMT_CALIBRATION_STATUS,
        calibrationNote:
            'Initial thresholds are explicit simulator hypotheses (uncalibrated) based on live BTCUSDT Perp tick ($0.10), ~11.4 trades/s resting cadence, and 15-minute close confirmation.',
        instrument: 'BTCUSDT',
        tickSize,
        units: {
            volume: 'BTC',
            distance: 'TICKS',
            time: 'MILLISECONDS',
        },
        zoneMergeToleranceBps: 2.5,
        defaultZoneHalfWidthTicks: 50 * tickScale,
        entryBufferTicks: 30 * tickScale,
        exitDistanceTicks: 120 * tickScale,
        exitHoldMs: 12_000,
        edgeBandFraction: 0.35,
        minVisitTrades: 5,
        minVisitVolumeBtc: 0.8,
        minVisitElapsedMs: 1_000,
        recentDeltaWindowMs: 30_000,
        absorptionMinEffortBtc: 2.5,
        absorptionMinDominanceShare: 0.58,
        absorptionMaxProgressTicks: 80 * tickScale,
        absorptionRepeatPriceHits: 2,
        absorptionPriceClusterTicks: 20 * tickScale,
        rejectionMinPenetrationTicks: 25 * tickScale,
        rejectionMinReturnTicks: 15 * tickScale,
        rejectionReturnWindowMs: 180_000,
        acceptancePresetLabel: '15m 2-close hold',
        acceptanceTimeframe: '15m',
        acceptanceRequiredCloses: 2,
        acceptanceMinMarginTicks: 15 * tickScale,
        pullbackMaxBars: 6,
        pullbackExtremeBreakBars: 3,
        markerTtlMs: 300_000,
        replenishment: {
            matchingWindowMs: 1_500,
            minRepetitions: 3,
            minExecutedToDisplayedRatio: 1.5,
            priceToleranceTicks: Math.max(1, tickScale),
            maxEventSkewMs: 300,
            minExecutedQtyBtc: 0.25,
            minDisplayedQtyBtc: 0.05,
            maxCancelWithoutFillFraction: 0.35,
            cycleCooldownMs: 250,
        },
    };
}

export const AMT_RULE_CONFIG_V1: AmtRuleConfig = Object.freeze(createAmtRuleConfig('BINANCE_PERP'));
