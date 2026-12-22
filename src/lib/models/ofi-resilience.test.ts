import { describe, expect, it } from 'vitest';
import {
    OFI_RESILIENCE_FEATURE_VERSION,
    compareAbsorptionDetectors,
    computeCksEventOfi,
    computeOfi,
    evaluateOfiResilience,
    fitOfiImpactModel,
    type ContextualOfiSample,
    type OfiImpactSample,
} from './ofi-resilience';

describe('G.01 ofi-resilience', () => {
    it('computes event OFI with optional depth normalization and missing-depth fallback', () => {
        const raw = computeOfi({
            bidAddedQty: 12,
            bidRemovedQty: 2,
            askAddedQty: 3,
            askRemovedQty: 1,
            executedBuyQty: 5,
            executedSellQty: 7,
            bookDepthQty: 20,
        });
        // deltaBid = 10, deltaAsk = 2 -> (10 + 5) - (2 + 7) = 6
        expect(raw.featureVersion).toBe(OFI_RESILIENCE_FEATURE_VERSION);
        expect(raw.deltaBidQty).toBe(10);
        expect(raw.deltaAskQty).toBe(2);
        expect(raw.rawOfi).toBe(6);
        expect(raw.normalizedOfi).toBeCloseTo(0.3, 12);
        expect(raw.ofi).toBe(6);
        expect(raw.normalized).toBe(false);
        expect(raw.depthMissing).toBe(false);

        const norm = computeOfi(
            {
                bidAddedQty: 12,
                bidRemovedQty: 2,
                askAddedQty: 3,
                askRemovedQty: 1,
                executedBuyQty: 5,
                executedSellQty: 7,
                bookDepthQty: 20,
            },
            { normalizeByDepth: true },
        );
        expect(norm.ofi).toBeCloseTo(0.3, 12);
        expect(norm.normalized).toBe(true);

        const missingDepth = computeOfi(
            {
                bidAddedQty: 4,
                bidRemovedQty: 1,
                askAddedQty: 6,
                askRemovedQty: 0,
                executedBuyQty: 1,
                executedSellQty: 5,
            },
            { normalizeByDepth: true },
        );
        expect(missingDepth.rawOfi).toBe(-7);
        expect(missingDepth.normalizedOfi).toBeNull();
        expect(missingDepth.normalized).toBe(false);
        expect(missingDepth.depthMissing).toBe(true);
        expect(missingDepth.ofi).toBe(-7);
    });

    it('computes standard Cont-Kukanov-Stoikov top-of-book event OFI', () => {
        // Bid ticked up (bullish: +curr.bidQty = +8), ask unchanged price qty dropped (bullish: -(-3) = +3)
        const cks = computeCksEventOfi(
            { bidPrice: 60000, bidQty: 5, askPrice: 60001, askQty: 10 },
            { bidPrice: 60000.5, bidQty: 8, askPrice: 60001, askQty: 7 },
            { normalizeByDepth: true },
        );
        expect(cks.bidContribution).toBe(8);
        expect(cks.askContribution).toBe(-3);
        expect(cks.rawOfi).toBe(11);
        expect(cks.avgTotalDepthQty).toBe(15);
        expect(cks.normalizedOfi).toBeCloseTo(11 / 15, 12);
        expect(cks.ofi).toBeCloseTo(11 / 15, 12);

        // Bid ticked down (-prev.bidQty = -5), ask ticked down (+curr.askQty = +6) -> -11
        const bearish = computeCksEventOfi(
            { bidPrice: 60000, bidQty: 5, askPrice: 60002, askQty: 4 },
            { bidPrice: 59999, bidQty: 9, askPrice: 60001, askQty: 6 },
        );
        expect(bearish.bidContribution).toBe(-5);
        expect(bearish.askContribution).toBe(6);
        expect(bearish.rawOfi).toBe(-11);
    });

    it('fits OLS price-impact model and flags research-only metadata', () => {
        // Exact linear series: y = 10 + 18 * ofi
        const samples: OfiImpactSample[] = [-10, -5, 0, 5, 10].map((ofi) => ({
            ofi,
            observedPriceChangeUsd: 10 + 18 * ofi,
        }));
        const model = fitOfiImpactModel([
            ...samples,
            { ofi: Number.NaN, observedPriceChangeUsd: 100 },
        ]);

        expect(model.featureVersion).toBe('G01-v1');
        expect(model.deployToLiveTerminal).toBe(false);
        expect(model.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(model.sampleCount).toBe(5);
        expect(model.excludedSampleCount).toBe(1);
        expect(model.isDegenerate).toBe(false);
        expect(model.interceptUsd).toBeCloseTo(10, 12);
        expect(model.betaUsdPerOfi).toBeCloseTo(18, 12);
        expect(model.rSquared).toBeCloseTo(1, 12);
        expect(model.rmseUsd).toBeCloseTo(0, 12);
        expect(model.dataGaps.length).toBeGreaterThan(0);
        expect(model.uncertaintyNotice.length).toBeGreaterThan(0);
    });

    it('handles empty and zero-variance OLS inputs gracefully as degenerate', () => {
        const empty = fitOfiImpactModel([]);
        expect(empty.isDegenerate).toBe(true);
        expect(empty.sampleCount).toBe(0);
        expect(empty.deployToLiveTerminal).toBe(false);
        expect(empty.decision).toBe('RESEARCH_ONLY_HOLD');

        const zeroVar = fitOfiImpactModel([
            { ofi: 5, observedPriceChangeUsd: 20 },
            { ofi: 5, observedPriceChangeUsd: 30 },
            { ofi: 5, observedPriceChangeUsd: 40 },
        ]);
        expect(zeroVar.isDegenerate).toBe(true);
        expect(zeroVar.betaUsdPerOfi).toBe(0);
        expect(zeroVar.interceptUsd).toBeCloseTo(30, 12);
        expect(zeroVar.rSquared).toBe(0);
    });

    it('satisfies exact resilience identity: predicted -$180, observed -$25 => +$155', () => {
        // y = 18 * ofi -> at ofi = -10, predicted = -180
        const model = fitOfiImpactModel([
            { ofi: -10, observedPriceChangeUsd: -180 },
            { ofi: -5, observedPriceChangeUsd: -90 },
            { ofi: 0, observedPriceChangeUsd: 0 },
            { ofi: 5, observedPriceChangeUsd: 90 },
            { ofi: 10, observedPriceChangeUsd: 180 },
        ]);
        const result = evaluateOfiResilience(model, {
            ofi: -10,
            observedPriceChangeUsd: -25,
        });

        expect(result.predictedPriceChangeUsd).toBeCloseTo(-180, 12);
        expect(result.observedPriceChangeUsd).toBe(-25);
        expect(result.resilienceUsd).toBe(155);
        expect(result.absorptionBias).toBe('BID_ABSORPTION');
        expect(result.deployToLiveTerminal).toBe(false);
        expect(result.decision).toBe('RESEARCH_ONLY_HOLD');

        // Symmetric sell absorption: predicted +180, observed +25 => -155
        const sellResult = evaluateOfiResilience(model, {
            ofi: 10,
            observedPriceChangeUsd: 25,
        });
        expect(sellResult.predictedPriceChangeUsd).toBeCloseTo(180, 12);
        expect(sellResult.resilienceUsd).toBe(-155);
        expect(sellResult.absorptionBias).toBe('ASK_ABSORPTION');
    });

    it('compares adaptive zone/replenishment absorption vs fixed baseline symmetrically', () => {
        const model = fitOfiImpactModel([
            { ofi: -10, observedPriceChangeUsd: -180 },
            { ofi: -5, observedPriceChangeUsd: -90 },
            { ofi: 0, observedPriceChangeUsd: 0 },
            { ofi: 5, observedPriceChangeUsd: 90 },
            { ofi: 10, observedPriceChangeUsd: 180 },
        ]);

        const samples: ContextualOfiSample[] = [
            // 1. Buy absorption at VAL + put wall + lower VWAP + bid replenishment (+90 USD resilience)
            // Fixed (120 USD) misses it; adaptive (100 * 0.7 * 0.85 = 59.5 USD) catches it.
            {
                id: 'buy-val-replenish',
                ofi: -10,
                observedPriceChangeUsd: -90,
                context: {
                    priceUsd: 60000,
                    valUsd: 60010,
                    putWallUsd: 59990,
                    lowerVwapBandUsd: 60020,
                    bidReplenishmentRatio: 1.35,
                },
                expectedSignal: 'BUY_ABSORPTION',
            },
            // 2. Mirrored sell absorption at VAH + call wall + upper VWAP + ask replenishment (-90 USD resilience)
            // Fixed (-120 USD) misses it; adaptive (-59.5 USD) catches it.
            {
                id: 'sell-vah-replenish',
                ofi: 10,
                observedPriceChangeUsd: 90,
                context: {
                    priceUsd: 62000,
                    vahUsd: 61990,
                    callWallUsd: 62010,
                    upperVwapBandUsd: 61980,
                    askReplenishmentRatio: 1.4,
                },
                expectedSignal: 'SELL_ABSORPTION',
            },
            // 3. Mid-range noisy buy residual (+125 USD resilience, no zone, no replenishment)
            // Fixed (120 USD) triggers false positive; adaptive (100 * 1.35 = 135 USD) suppresses it.
            {
                id: 'mid-range-buy-noise',
                ofi: -10,
                observedPriceChangeUsd: -55,
                context: {
                    priceUsd: 61000,
                    valUsd: 60000,
                    vahUsd: 62000,
                    bidReplenishmentRatio: 0.4,
                },
                expectedSignal: 'NONE',
            },
            // 4. Mid-range noisy sell residual (-125 USD resilience, no zone, no replenishment)
            // Fixed triggers false positive; adaptive suppresses it.
            {
                id: 'mid-range-sell-noise',
                ofi: 10,
                observedPriceChangeUsd: 55,
                context: {
                    priceUsd: 61000,
                    valUsd: 60000,
                    vahUsd: 62000,
                    askReplenishmentRatio: 0.4,
                },
                expectedSignal: 'NONE',
            },
            // 5. Extreme genuine buy absorption at VAL (+160 USD resilience): both detect
            {
                id: 'buy-val-strong',
                ofi: -10,
                observedPriceChangeUsd: -20,
                context: {
                    priceUsd: 60005,
                    valUsd: 60000,
                    bidReplenishmentRatio: 1.1,
                },
                expectedSignal: 'BUY_ABSORPTION',
            },
        ];

        const cmp = compareAbsorptionDetectors(model, samples, {
            fixedThresholdUsd: 120,
            baseAdaptiveThresholdUsd: 100,
        });

        expect(cmp.featureVersion).toBe('G01-v1');
        expect(cmp.deployToLiveTerminal).toBe(false);
        expect(cmp.decision).toBe('RESEARCH_ONLY_HOLD');
        expect(cmp.rows[0].adaptiveSignal).toBe('BUY_ABSORPTION');
        expect(cmp.rows[0].fixedSignal).toBe('NONE');
        expect(cmp.rows[0].matchedSupportZones).toEqual([
            'VAL',
            'PUT_WALL',
            'LOWER_VWAP',
            'BID_REPLENISHMENT',
        ]);
        expect(cmp.rows[1].adaptiveSignal).toBe('SELL_ABSORPTION');
        expect(cmp.rows[1].fixedSignal).toBe('NONE');
        expect(cmp.rows[1].matchedResistanceZones).toEqual([
            'VAH',
            'CALL_WALL',
            'UPPER_VWAP',
            'ASK_REPLENISHMENT',
        ]);
        expect(cmp.rows[2].fixedSignal).toBe('BUY_ABSORPTION');
        expect(cmp.rows[2].adaptiveSignal).toBe('NONE');
        expect(cmp.rows[3].fixedSignal).toBe('SELL_ABSORPTION');
        expect(cmp.rows[3].adaptiveSignal).toBe('NONE');

        expect(cmp.adaptiveDetector.offZoneSignals).toBe(0);
        expect(cmp.fixedBaseline.offZoneSignals).toBe(2);
        expect(cmp.adaptiveDetector.contextAlignmentRate).toBe(1);
        expect(cmp.adaptiveDetector.f1).toBe(1);
        expect(cmp.fixedBaseline.f1).toBeCloseTo(1 / 3, 12);
    });
});
