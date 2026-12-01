import { describe, expect, it } from 'vitest';
import type { BinanceMarketBar } from '../../binance/types';
import type { ClassifiedTradeV1 } from '../../orderflow/contracts';
import { AMT_RULE_CONFIG_V1 } from '../amt-rule-config';
import {
    AmtVisitAnalyzer,
    expireAndMergeLaneMarkers,
    mergeOverlappingLevels,
    type AmtLevelInput,
} from '../amt-visit-analyzer';

function makeTrade(id: number, tradeTime: number, price: number, qtyBtc: number, aggressor: 'BUY' | 'SELL'): ClassifiedTradeV1 {
    return {
        schemaVersion: 1,
        venue: 'BINANCE_PERP',
        symbol: 'BTCUSDT',
        aggregateTradeId: id,
        firstTradeId: id,
        lastTradeId: id,
        eventTime: tradeTime,
        tradeTime,
        price,
        quantityBtc: qtyBtc,
        notionalUsd: price * qtyBtc,
        aggressor,
        buyerIsMaker: aggressor === 'SELL',
    };
}

function make15mBar(timeSec: number, open: number, high: number, low: number, close: number, volume = 50): BinanceMarketBar {
    return {
        time: timeSec,
        closeTime: timeSec * 1_000 + 899_999,
        open,
        high,
        low,
        close,
        volume,
        quoteVolume: volume * close,
        trades: 1_200,
        takerBuyVolume: volume * 0.5,
        takerSellVolume: volume * 0.5,
        delta: 0,
    };
}

describe('AmtVisitAnalyzer', () => {
    it('passes deterministic 3-visit causal HVN replay, freezes entry boundaries, and distinguishes all lifecycle events', () => {
        const balancedHvn: AmtLevelInput = {
            id: 'hvn-100k',
            source: 'HVN',
            label: 'HVN 100k',
            price: 100_000,
            bandLow: 99_990,
            bandHigh: 100_010,
            anchorLabel: 'Session VP',
            profileBuyBtc: 500,
            profileSellBtc: 500,
            profileBinSize: 10,
        };

        const t0 = 1_761_350_400_000;
        const barBaseSec = Math.floor(t0 / 1_000);

        // Construct full replay timeline:
        // Visit 1 (balanced entry): heavy two-sided balanced flow -> remains TWO_SIDED_TRADE even though HVN has 1,000 BTC history
        // Visit 2 (sell-side absorption + upper rejection): heavy aggressive buys near $100,008 with limited progress,
        //   then brief sweep to $100,016 and return below $100,005, plus 15m rejection close; then exit down for >12s.
        // Visit 3 (retest breakout -> 2-close acceptance -> pullback retest -> failed hold):
        //   price returns, 2 closes above $100,011.5 (15m acceptance), pullback retests zone and breaks 3-bar extreme,
        //   then closes back inside frozen zone (Failed Hold).
        const replaySteps: Array<{ kind: 'TRADE'; trade: ClassifiedTradeV1 } | { kind: 'BAR'; bar: BinanceMarketBar } | { kind: 'UPDATE_LEVEL' }> = [
            // Visit 1: enter at 100,000, balanced small trades
            { kind: 'TRADE', trade: makeTrade(1, t0 + 1_000, 100_000, 0.3, 'BUY') },
            { kind: 'TRADE', trade: makeTrade(2, t0 + 2_000, 100_001, 0.3, 'SELL') },
            { kind: 'TRADE', trade: makeTrade(3, t0 + 3_000, 100_000, 0.2, 'BUY') },
            { kind: 'TRADE', trade: makeTrade(4, t0 + 4_000, 100_001, 0.25, 'SELL') },
            { kind: 'TRADE', trade: makeTrade(5, t0 + 5_000, 100_000, 0.2, 'BUY') },
            // Exit Visit 1 well below zone ($99,960 held for 15s)
            { kind: 'TRADE', trade: makeTrade(6, t0 + 20_000, 99_960, 0.2, 'SELL') },
            { kind: 'TRADE', trade: makeTrade(7, t0 + 36_000, 99_958, 0.2, 'SELL') },

            // Visit 2: Sell-side absorption at resistance (frozenHigh = 100,010)
            { kind: 'TRADE', trade: makeTrade(8, t0 + 40_000, 100_006, 0.8, 'BUY') },
            // Mutate developing VP mid-visit to verify frozen zone boundaries are NEVER rewritten!
            { kind: 'UPDATE_LEVEL' },
            { kind: 'TRADE', trade: makeTrade(9, t0 + 41_000, 100_007, 0.9, 'BUY') },
            { kind: 'TRADE', trade: makeTrade(10, t0 + 42_000, 100_008, 1.0, 'BUY') },
            { kind: 'TRADE', trade: makeTrade(11, t0 + 43_000, 100_009, 0.8, 'BUY') },
            { kind: 'TRADE', trade: makeTrade(12, t0 + 44_000, 100_008, 0.5, 'BUY') },
            // Penetration above frozenHigh (+60 ticks = $100,016) followed by live return to $100,004
            { kind: 'TRADE', trade: makeTrade(13, t0 + 45_000, 100_016, 0.2, 'BUY') },
            { kind: 'TRADE', trade: makeTrade(14, t0 + 47_000, 100_004, 0.3, 'SELL') },
            // 15m close-confirmed rejection bar
            { kind: 'BAR', bar: make15mBar(barBaseSec + 900, 100_004, 100_020, 99_995, 99_996) },
            // Exit down to close Visit 2
            { kind: 'TRADE', trade: makeTrade(15, t0 + 1_850_000, 99_950, 0.2, 'SELL') },
            { kind: 'TRADE', trade: makeTrade(16, t0 + 1_870_000, 99_950, 0.2, 'SELL') },

            // Visit 3: Re-enter, break out with 2 consecutive closes -> Acceptance, pullback retest + extreme break -> Failed Hold
            { kind: 'TRADE', trade: makeTrade(17, t0 + 1_900_000, 100_005, 0.4, 'BUY') },
            { kind: 'BAR', bar: make15mBar(barBaseSec + 2_700, 100_005, 100_040, 100_002, 100_035) }, // Close 1 > 100,011.5
            { kind: 'BAR', bar: make15mBar(barBaseSec + 3_600, 100_035, 100_055, 100_030, 100_050) }, // Close 2 -> ACCEPTANCE_CONTINUATION
            { kind: 'BAR', bar: make15mBar(barBaseSec + 4_500, 100_050, 100_065, 100_012, 100_060) }, // Pullback touches edge (100,012 <= 100,013)
            { kind: 'BAR', bar: make15mBar(barBaseSec + 5_400, 100_060, 100_090, 100_058, 100_080) }, // Breaks 3-bar extreme (100,065) -> PULLBACK_RETEST
            { kind: 'BAR', bar: make15mBar(barBaseSec + 6_300, 100_075, 100_078, 99_998, 100_002) }, // Re-enters frozen zone -> FAILED_HOLD
        ];

        const analyzer = new AmtVisitAnalyzer(AMT_RULE_CONFIG_V1);
        analyzer.updateLevels([balancedHvn], balancedHvn.id);

        // Snapshot prefix causality check at end of Visit 1 & mid-Visit 2
        let visit1Snap = '';
        let absorbSnap = '';

        replaySteps.forEach((step, idx) => {
            if (step.kind === 'TRADE') analyzer.ingestTrade(step.trade);
            else if (step.kind === 'BAR') analyzer.ingestClosedBar(step.bar);
            else {
                // Developing VP shifts HVN up +$30 during Visit 2 — past/active Visit 2 boundaries MUST remain frozen at [99,990, 100,010]
                analyzer.updateLevels([{ ...balancedHvn, price: 100_030, bandLow: 100_020, bandHigh: 100_040 }], balancedHvn.id);
            }

            if (idx === 4) {
                const active1 = analyzer.getActiveVisits();
                expect(active1).toHaveLength(1);
                expect(active1[0].currentReading.type).toBe('TWO_SIDED_TRADE');
                expect(active1[0].historicalProfile.isBalanced).toBe(true);
                visit1Snap = JSON.stringify(active1[0].currentReading);
            }
            if (idx === 12) {
                const evs = analyzer.getEvents(t0 + 44_500);
                const sAbs = evs.find((e) => e.type === 'CANDIDATE_SELL_ABSORPTION');
                expect(sAbs).toBeDefined();
                expect(sAbs?.frozenZoneHigh).toBe(100_010);
                absorbSnap = JSON.stringify({ id: sAbs!.id, type: sAbs!.type, high: sAbs!.frozenZoneHigh });
            }
        });

        // Strict causality: running an isolated prefix replay up to step 4 produces identical Visit 1 reading
        const prefixAnalyzer = new AmtVisitAnalyzer(AMT_RULE_CONFIG_V1);
        prefixAnalyzer.updateLevels([balancedHvn], balancedHvn.id);
        for (const step of replaySteps.slice(0, 5)) {
            if (step.kind === 'TRADE') prefixAnalyzer.ingestTrade(step.trade);
        }
        expect(JSON.stringify(prefixAnalyzer.getActiveVisits()[0].currentReading)).toBe(visit1Snap);

        // Verify all emitted lifecycle events from full 2h multi-visit replay (and confirm old Visit 2 markers expire on lane)
        const finalEvents = analyzer.getEvents(t0 + 6_300_000 + 899_999, true);
        const unexpiredOnly = analyzer.getEvents(t0 + 6_300_000 + 899_999, false);
        expect(unexpiredOnly.some((e) => e.id === JSON.parse(absorbSnap).id)).toBe(false);
        const sAbs = finalEvents.find((e) => e.type === 'CANDIDATE_SELL_ABSORPTION');
        const liveRej = finalEvents.find((e) => e.type === 'REJECTION' && e.subType === 'LIVE_RETURN');
        const closeRej = finalEvents.find((e) => e.type === 'REJECTION' && e.subType === 'CLOSE_CONFIRMED');
        const acc = finalEvents.find((e) => e.type === 'ACCEPTANCE_CONTINUATION' && e.subType === undefined);
        const pb = finalEvents.find((e) => e.type === 'PULLBACK_RETEST');
        const fail = finalEvents.find((e) => e.subType === 'FAILED_HOLD');

        expect(sAbs).toBeDefined();
        expect(JSON.stringify({ id: sAbs!.id, type: sAbs!.type, high: sAbs!.frozenZoneHigh })).toBe(absorbSnap);
        expect(liveRej?.status).toBe('PROVISIONAL');
        expect(closeRej?.status).toBe('CONFIRMED');
        expect(acc?.status).toBe('CONFIRMED');
        expect(pb?.status).toBe('CONFIRMED');
        expect(fail?.markerCode).toBe('FAIL');
        expect(fail?.ruleVersion).toBe('1.0.0-hypothesis');
        expect(fail?.calibrationStatus).toBe('SIMULATOR_HYPOTHESIS_UNCALIBRATED');
    });

    it('merges overlapping levels cleanly and prioritizes a user-selected level', () => {
        const levels: AmtLevelInput[] = [
            { id: 'vah', source: 'VAH', label: 'VAH', price: 70_000, anchorLabel: 'Daily VP' },
            { id: 'user-1', source: 'USER', label: 'My Entry Zone', price: 70_006, anchorLabel: 'Manual', userSelected: true },
            { id: 'far-val', source: 'VAL', label: 'VAL', price: 68_500, anchorLabel: 'Daily VP' },
        ];
        const merged = mergeOverlappingLevels(levels, AMT_RULE_CONFIG_V1, 'user-1');
        expect(merged).toHaveLength(2);
        expect(merged[0].prioritizedByUser).toBe(true);
        expect(merged[0].contributingLevels.map((c) => c.id).sort()).toEqual(['user-1', 'vah']);
    });

    it('expires stale markers and collapses visually overlapping markers on the narrow lane', () => {
        const analyzer = new AmtVisitAnalyzer(AMT_RULE_CONFIG_V1);
        analyzer.updateLevels([{ id: 'poc', source: 'POC', label: 'POC', price: 95_000, anchorLabel: 'Session' }]);
        const t0 = 1_761_350_400_000;
        analyzer.ingestTrade(makeTrade(1, t0, 95_000, 0.2, 'BUY'));
        const events = analyzer.getEvents(t0);
        const visible = expireAndMergeLaneMarkers(events, t0 + 10_000, () => 250, 24);
        expect(visible).toHaveLength(1);
        const expired = expireAndMergeLaneMarkers(events, t0 + 500_000, () => 250, 24);
        expect(expired).toHaveLength(0);
    });

    it('emits plain-language readings distinguishing full-profile vs visit delta, provisional vs confirmed, and invalidation across 3 visits to one level', () => {
        const analyzer = new AmtVisitAnalyzer(AMT_RULE_CONFIG_V1);
        const level: AmtLevelInput = {
            id: 'hvn-97200',
            source: 'HVN',
            label: 'Jan 15 HVN',
            price: 97_200,
            bandLow: 97_190,
            bandHigh: 97_210,
            anchorLabel: 'Session VP',
            profileBuyBtc: 400,
            profileSellBtc: 400,
            profileBinSize: 10,
        };
        analyzer.updateLevels([level], level.id);
        const t0 = Date.UTC(2025, 0, 15, 10, 0, 0);

        // Visit 1: rotation inside balanced HVN -> neutral plain-language reading
        analyzer.ingestTrade(makeTrade(1, t0 + 1_000, 97_200, 0.4, 'BUY'));
        analyzer.ingestTrade(makeTrade(2, t0 + 2_000, 97_201, 0.4, 'SELL'));
        const v1 = analyzer.getActiveVisits()[0].currentReading;
        expect(v1.direction).toBe('NEUTRAL');
        expect(v1.plainLanguageSummary).toContain('Jan 15 HVN');
        expect(v1.plainLanguageSummary).toContain('balanced');
        expect(v1.plainLanguageSummary).toContain('Invalidated');

        // Exit Visit 1 (> 12s away)
        analyzer.ingestTrade(makeTrade(3, t0 + 20_000, 97_150, 0.2, 'SELL'));
        analyzer.ingestTrade(makeTrade(4, t0 + 36_000, 97_148, 0.2, 'SELL'));

        // Visit 2: heavy aggressive buying into upper edge then swift return inside -> rejection
        analyzer.ingestTrade(makeTrade(5, t0 + 40_000, 97_208, 1.5, 'BUY'));
        analyzer.ingestTrade(makeTrade(6, t0 + 41_000, 97_216, 0.3, 'BUY'));
        analyzer.ingestTrade(makeTrade(7, t0 + 43_000, 97_202, 0.3, 'SELL'));
        const v2Events = analyzer.getEvents(t0 + 44_000, true);
        const rej = v2Events.find((e) => e.type === 'REJECTION');
        expect(rej).toBeDefined();
        expect(rej!.status).toBe('PROVISIONAL');
        expect(rej!.plainLanguageSummary).toContain('Provisional');
        expect(rej!.plainLanguageSummary).toContain('Jan 15 HVN');
        expect(rej!.plainLanguageSummary).toContain('Invalidated');

        // Exit Visit 2
        analyzer.ingestTrade(makeTrade(8, t0 + 80_000, 97_150, 0.2, 'SELL'));
        analyzer.ingestTrade(makeTrade(9, t0 + 96_000, 97_148, 0.2, 'SELL'));

        // Visit 3: buying holding above upper boundary across 2 consecutive closed bars -> Close-Confirmed Acceptance
        analyzer.ingestTrade(makeTrade(10, t0 + 100_000, 97_205, 0.6, 'BUY'));
        const bSec = Math.floor((t0 + 120_000) / 1000);
        analyzer.ingestClosedBar(make15mBar(bSec, 97_205, 97_240, 97_200, 97_230));
        analyzer.ingestClosedBar(make15mBar(bSec + 900, 97_230, 97_260, 97_225, 97_255));
        const acc = analyzer.getEvents(t0 + 1_200_000, true).find((e) => e.type === 'ACCEPTANCE_CONTINUATION');
        expect(acc).toBeDefined();
        expect(acc!.status).toBe('CONFIRMED');
        expect(acc!.plainLanguageSummary).toContain('Close-Confirmed');
        expect(acc!.plainLanguageSummary).toContain('Jan 15 HVN');
        expect(acc!.plainLanguageSummary).toContain('Invalidated');
    });
});
