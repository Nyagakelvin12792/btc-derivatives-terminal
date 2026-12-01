import { describe, expect, it } from 'vitest';
import { assembleCognitivePacket } from './cognitive-packet';
import { evaluateAmtGexSvafUnified } from './amt-gex-svaf';

function baseIvSnapshot(overrides: Partial<Parameters<typeof assembleCognitivePacket>[0]['ivSnapshot']> = {}) {
    return {
        netGex: 85_000_000,
        netVanna: 120_000,
        netCharm: 45_000,
        gammaFlip: 60_500,
        callIvWall: 64_000,
        putIvWall: 59_000,
        atmIvPct: 48,
        upper1Sigma: 63_200,
        lower1Sigma: 58_800,
        skew25dPct: -3.2,
        maxPain: 61_000,
        ...overrides,
    };
}

describe('AMT-GEX-SVAF Unified v1 strategy engine', () => {
    it('triggers Mode A Mean Reversion LONG_SETUP when +GEX, at Put IV Wall / VAL, and orderflow turns bullish', () => {
        const packet = assembleCognitivePacket({
            capturedAtMs: 1_700_000_000_000,
            spotPrice: 59_050,
            ivSnapshot: baseIvSnapshot({ netGex: 90_000_000, gammaFlip: 60_500 }),
            gexCallWall: 64_000,
            gexPutWall: 59_000,
            macroHandoff: {
                overall: 'SUPPORTIVE',
                macro: 'SUPPORTIVE',
                fundamentals: 'SUPPORTIVE',
                positioning: 'BALANCED',
                layer0: {
                    status: 'GREEN',
                    sizeMultiplier: 1.0,
                    breakers: [],
                    blackout: { active: false, severity: 'CLEAR', nextEvent: null, recentOrUpcoming: [] },
                },
                veto: false,
                biasScore: 45,
                realYieldOverride: false,
                support: [],
                opposition: [],
                missing: [],
                etf5Sum: 320,
                coinbasePremiumBps: 9.5,
                perpSpotBasisBps: 6.0,
                cotNetLeveragedPct: 12,
                netLiquidity90dPct: 2.1,
                realYield28dBps: -12,
                hyOas28dBps: -18,
                summary: 'Supportive',
                methodologyVersion: 'btc-macros-svaf-2.1.0',
                coverage: { available: 16, total: 22 },
            },
            amt: {
                poc: 61_000,
                vah: 62_400,
                val: 59_200,
                avwapSession: 60_400,
                avwapStd1Up: 61_600,
                avwapStd1Down: 59_150,
                atr14: 650,
                nakedPocs: [59_000],
            },
            orderflow: {
                cvdSlope: 'RISING',
                spotPerpCvdDivergence: 'BULLISH_ABSORPTION',
                barDeltaUsd: 4_500_000,
                absorptionDetected: true,
                trappedSide: 'SHORTS',
                fundingRate8h: 0.008,
            },
        });

        const evaluation = evaluateAmtGexSvafUnified(packet);
        expect(evaluation.activeMode).toBe('MODE_A_MEAN_REVERSION');
        expect(evaluation.verdict).toBe('LONG_SETUP');
        expect(evaluation.longScore).toBeGreaterThanOrEqual(75);
        expect(evaluation.shortScore).toBeLessThan(30); // Never mixed!
        expect(evaluation.tradePlan?.direction).toBe('LONG');
        expect(evaluation.tradePlan?.tp1).toBeGreaterThan(packet.options.spotPrice);
        expect(evaluation.chartMarker?.kind).toBe('LONG_ENTRY');
        expect(evaluation.watchZones.length).toBeGreaterThanOrEqual(4);
    });

    it('immediately STAND_DOWN when Layer 0 circuit breaker or FOMC blackout halts trading', () => {
        const packet = assembleCognitivePacket({
            spotPrice: 59_050,
            ivSnapshot: baseIvSnapshot(),
            macroHandoff: {
                overall: 'MANUAL_RISK_VETO',
                macro: 'RESTRICTIVE',
                fundamentals: 'MIXED',
                positioning: 'BALANCED',
                layer0: {
                    status: 'HALT',
                    sizeMultiplier: 0.0,
                    breakers: [{ id: 'MACRO_EVENT_BLACKOUT', severity: 'HALT', message: 'FOMC within 2h', metricValue: '0.5h', threshold: '±2h' }],
                    blackout: {
                        active: true,
                        severity: 'BLACKOUT_2H',
                        nextEvent: { name: 'FOMC Rate Decision', category: 'FOMC', timestampIso: '2026-12-09T19:00:00Z', hoursAway: 0.5 },
                        recentOrUpcoming: [],
                    },
                },
                veto: true,
                biasScore: -60,
                realYieldOverride: false,
                support: [],
                opposition: [],
                missing: [],
                etf5Sum: -200,
                coinbasePremiumBps: -12,
                perpSpotBasisBps: -5,
                cotNetLeveragedPct: -5,
                netLiquidity90dPct: -4,
                realYield28dBps: 32,
                hyOas28dBps: 60,
                summary: 'Halted',
                methodologyVersion: 'btc-macros-svaf-2.1.0',
                coverage: { available: 16, total: 22 },
            },
            amt: {
                poc: 61_000,
                vah: 62_400,
                val: 59_200,
                avwapSession: 60_400,
                avwapStd1Up: 61_600,
                avwapStd1Down: 59_150,
                atr14: 650,
            },
            orderflow: { cvdSlope: 'RISING', barDeltaUsd: 2_000_000 },
        });

        const evaluation = evaluateAmtGexSvafUnified(packet);
        expect(evaluation.activeMode).toBe('HALTED');
        expect(evaluation.verdict).toBe('STAND_DOWN');
        expect(evaluation.tradePlan).toBeNull();
        expect(evaluation.stagingPlan).toBeNull();
        expect(evaluation.chartMarker).toBeNull();
    });

    it('separates conflicting bullish and bearish signals without inflating confluence', () => {
        const packet = assembleCognitivePacket({
            spotPrice: 63_200,
            ivSnapshot: baseIvSnapshot({ netGex: -65_000_000, gammaFlip: 61_500 }),
            amt: {
                poc: 61_000,
                vah: 62_500,
                val: 59_500,
                ibHigh: 62_800,
                ibLow: 60_200,
                avwapSession: 61_800,
                avwapStd1Up: 62_900,
                avwapStd1Down: 60_700,
                atr14: 700,
            },
            orderflow: {
                // Price & options bullish, but CVD dumping hard into negative bar delta!
                cvdSlope: 'FALLING',
                barDeltaUsd: -6_000_000,
                trappedSide: 'LONGS',
            },
        });

        const evaluation = evaluateAmtGexSvafUnified(packet);
        expect(evaluation.activeMode).toBe('MODE_B_MOMENTUM_BREAKOUT');
        expect(evaluation.verdict).toBe('WAIT_WATCH');
        expect(evaluation.tradePlan).toBeNull();
        expect(evaluation.stagingPlan).not.toBeNull();
        expect(evaluation.stagingPlan?.blockingReasons.length).toBeGreaterThan(0);
        expect(evaluation.stagingPlan?.longScenario.tp2).toBeGreaterThan(evaluation.stagingPlan?.longScenario.stopLoss ?? 0);
        expect(evaluation.gateStatuses.gate4Orderflow.direction).toBe('SHORT');
    });
});
