import { describe, it, expect } from 'vitest';
import fixtures from './black76-fixtures.json';
import { calculateBlack76Greeks } from '../quant/engine';
import {
    UNVERIFIED_DEALER_SIGN_LABEL,
    aggregateByStrikeAndSide,
    computeIndependentRankings,
    recomputeDollarGammaPer1Pct,
    selectWallLevels,
    separateExposureAndDealerAssumptions,
    type OptionContractInput,
} from './d2-positioning';

/** Independent composite Simpson-quadrature standard normal CDF (not shared with engine.ts). */
function simpsonNormalCdf(x: number): number {
    const steps = 1024;
    let area = 0;
    for (let i = 0; i <= steps; i++) {
        const u = (i * x) / steps;
        const weight = i === 0 || i === steps ? 1 : i % 2 === 1 ? 4 : 2;
        area += weight * Math.exp(-0.5 * u * u);
    }
    return 0.5 + ((x / (3 * steps)) * area) / Math.sqrt(2 * Math.PI);
}

function black76PriceSimpson(
    forward: number,
    strike: number,
    tte: number,
    iv: number,
    rate: number,
    type: 'call' | 'put',
): number {
    const sign = type === 'call' ? 1 : -1;
    const sqrtT = Math.sqrt(tte);
    const d1 = (Math.log(forward / strike) + 0.5 * iv * iv * tte) / (iv * sqrtT);
    const d2 = d1 - iv * sqrtT;
    return Math.exp(-rate * tte) * sign * (forward * simpsonNormalCdf(sign * d1) - strike * simpsonNormalCdf(sign * d2));
}

function relativeError(actual: number, expected: number): number {
    if (expected === 0) return Math.abs(actual);
    return Math.abs(actual - expected) / Math.abs(expected);
}

function makeContractForTargetDollarGamma(
    targetGrossDollarGammaUsd: number,
    strike: number,
    type: 'call' | 'put',
    spot: number,
    tte = 7 / 365,
    ivDecimal = 0.55,
    expiryStr = '25DEC26',
): OptionContractInput {
    const unitGex = recomputeDollarGammaPer1Pct(
        { strike, type, openInterest: 1, ivDecimal, tte, underlyingPrice: spot, expiryStr },
        spot,
    ).grossDollarGammaPer1Pct!;
    return {
        strike,
        type,
        openInterest: targetGrossDollarGammaUsd / unitGex,
        ivDecimal,
        tte,
        underlyingPrice: spot,
        expiryStr,
    };
}

describe('D2.03: recomputeDollarGammaPer1Pct and Black-76 reconciliation', () => {
    it('matches every row of black76-fixtures.json within 0.1% relative tolerance (call, r=0, K=50000)', () => {
        const spot = 50000;
        const strike = 50000;
        const oi = 12.5;

        expect(fixtures.length).toBeGreaterThan(0);

        for (const row of fixtures) {
            const [tte, forward, iv, expectedDelta, expectedGamma, expectedVanna, expectedCharm, expectedPrice, expectedVegaPct] = row;

            const greeks = calculateBlack76Greeks(forward, strike, tte, iv, 0, 'call');
            expect(relativeError(greeks.delta, expectedDelta)).toBeLessThan(0.001);
            expect(relativeError(greeks.gamma, expectedGamma)).toBeLessThan(0.001);
            expect(relativeError(greeks.vanna, expectedVanna)).toBeLessThan(0.001);
            expect(relativeError(greeks.charm, expectedCharm)).toBeLessThan(0.001);

            const price = black76PriceSimpson(forward, strike, tte, iv, 0, 'call');
            expect(relativeError(price, expectedPrice)).toBeLessThan(0.001);

            const bump = 1e-4;
            const vegaPct =
                ((black76PriceSimpson(forward, strike, tte, iv + bump, 0, 'call') -
                    black76PriceSimpson(forward, strike, tte, iv - bump, 0, 'call')) /
                    (2 * bump)) *
                0.01;
            expect(relativeError(vegaPct, expectedVegaPct)).toBeLessThan(0.001);

            const result = recomputeDollarGammaPer1Pct(
                { strike, type: 'call', openInterest: oi, ivDecimal: iv, tte, underlyingPrice: forward, expiryStr: 'FIXTURE' },
                spot,
            );
            const expectedDollarGamma = expectedGamma * oi * spot * spot * 0.01;
            expect(result.status).toBe('OK');
            expect(result.usedSpotFallback).toBe(false);
            expect(result.grossDollarGammaPer1Pct).toBeGreaterThan(0);
            expect(relativeError(result.grossDollarGammaPer1Pct!, expectedDollarGamma)).toBeLessThan(0.001);
        }
    });

    it('matches independent Simpson quadrature finite differences across near-ATM short expiries (15m, 1h, 8h, 1d) for calls and puts', () => {
        const spot = 50000;
        const forward = 50025;
        const strike = 50000;
        const iv = 0.52;
        const oi = 20;
        const expiries = [
            15 / (365 * 24 * 60), // 15m
            1 / (365 * 24), // 1h
            8 / (365 * 24), // 8h
            1 / 365, // 1d
        ];

        for (const tte of expiries) {
            const hSpot = 0.5;
            for (const type of ['call', 'put'] as const) {
                const pUp = black76PriceSimpson(forward + hSpot, strike, tte, iv, 0, type);
                const pMid = black76PriceSimpson(forward, strike, tte, iv, 0, type);
                const pDown = black76PriceSimpson(forward - hSpot, strike, tte, iv, 0, type);
                const fdGamma = (pUp - 2 * pMid + pDown) / (hSpot * hSpot);
                const fdDollarGamma = fdGamma * oi * spot * spot * 0.01;

                const result = recomputeDollarGammaPer1Pct(
                    { strike, type, openInterest: oi, ivDecimal: iv, tte, underlyingPrice: forward },
                    spot,
                );
                expect(result.status).toBe('OK');
                expect(result.grossDollarGammaPer1Pct).toBeGreaterThan(0);
                expect(relativeError(result.gamma!, fdGamma)).toBeLessThan(0.001);
                expect(relativeError(result.grossDollarGammaPer1Pct!, fdDollarGamma)).toBeLessThan(0.001);
            }
        }
    });

    it('handles expired contracts, IV percent/decimal normalization, spot fallback, multiplier, currency basis, and missing inputs', () => {
        const spot = 60000;

        // Expired contract -> EXPIRED, 0 dollar gamma
        const expired = recomputeDollarGammaPer1Pct(
            { strike: 60000, type: 'put', openInterest: 50, ivDecimal: 0.6, tte: 0, underlyingPrice: 60100 },
            spot,
        );
        expect(expired.status).toBe('EXPIRED');
        expect(expired.dollarGammaPer1Pct).toBe(0);
        expect(expired.grossDollarGammaPer1Pct).toBe(0);
        expect(expired.gamma).toBe(0);

        // Negative tte -> EXPIRED
        expect(
            recomputeDollarGammaPer1Pct({ strike: 60000, type: 'call', openInterest: 10, ivPercent: 50, tte: -0.01 }, spot)
                .status,
        ).toBe('EXPIRED');

        // IV normalization: prefer finite ivDecimal over ivPercent
        const fromDecimal = recomputeDollarGammaPer1Pct(
            { strike: 60000, type: 'call', openInterest: 10, ivDecimal: 0.5, ivPercent: 80, tte: 7 / 365 },
            spot,
        );
        const fromPercent = recomputeDollarGammaPer1Pct(
            { strike: 60000, type: 'call', openInterest: 10, ivDecimal: undefined, ivPercent: 50, tte: 7 / 365 },
            spot,
        );
        expect(fromDecimal.ivSource).toBe('ivDecimal');
        expect(fromPercent.ivSource).toBe('ivPercent');
        expect(fromDecimal.ivDecimal).toBe(0.5);
        expect(fromPercent.ivDecimal).toBe(0.5);
        expect(fromDecimal.usedSpotFallback).toBe(true);
        expect(fromDecimal.grossDollarGammaPer1Pct).toBeCloseTo(fromPercent.grossDollarGammaPer1Pct!, 8);

        // Contract multiplier & currency settlement basis
        const baseBtc = recomputeDollarGammaPer1Pct(
            { strike: 60000, type: 'call', openInterest: 10, ivDecimal: 0.5, tte: 7 / 365, underlyingPrice: 60500, currency: 'BTC' },
            spot,
        );
        const linearScaled = recomputeDollarGammaPer1Pct(
            {
                strike: 60000,
                type: 'call',
                openInterest: 100,
                contractMultiplier: 0.1,
                ivDecimal: 0.5,
                tte: 7 / 365,
                underlyingPrice: 60500,
                currency: 'USD',
            },
            spot,
        );
        expect(baseBtc.settlementBasis).toBe('INVERSE_BTC_SETTLED');
        expect(linearScaled.settlementBasis).toBe('LINEAR_USD_SETTLED');
        expect(linearScaled.normalizedOi).toBeCloseTo(10, 12);
        expect(linearScaled.grossDollarGammaPer1Pct).toBeCloseTo(baseBtc.grossDollarGammaPer1Pct!, 8);

        // Missing/invalid inputs
        expect(
            recomputeDollarGammaPer1Pct({ strike: 60000, type: 'call', openInterest: 10, ivDecimal: 0.5, tte: 7 / 365 }, 0)
                .status,
        ).toBe('MISSING');
        expect(
            recomputeDollarGammaPer1Pct({ strike: 60000, type: 'call', openInterest: null, ivDecimal: 0.5, tte: 7 / 365 }, spot)
                .status,
        ).toBe('MISSING');
        expect(
            recomputeDollarGammaPer1Pct({ strike: 60000, type: 'call', openInterest: 10, ivDecimal: 0, ivPercent: 50, tte: 7 / 365 }, spot)
                .status,
        ).toBe('MISSING');
        expect(
            recomputeDollarGammaPer1Pct({ strike: 60000, type: 'call', openInterest: 10, ivDecimal: 0.5, tte: 7 / 365, contractMultiplier: 0 }, spot)
                .status,
        ).toBe('MISSING');
    });

    it('reconciles portfolio aggregate gross gamma with sum of per-contract recomputations', () => {
        const spot = 55000;
        const contracts: OptionContractInput[] = [
            { strike: 55000, type: 'call', openInterest: 120, ivDecimal: 0.52, tte: 2 / 365, underlyingPrice: 55100, expiryStr: 'EXP1' },
            { strike: 55000, type: 'call', openInterest: 80, ivPercent: 58, tte: 14 / 365, underlyingPrice: 55400, expiryStr: 'EXP2' },
            { strike: 52000, type: 'put', openInterest: 150, ivDecimal: 0.6, tte: 2 / 365, underlyingPrice: 55100, expiryStr: 'EXP1' },
            { strike: 50000, type: 'put', openInterest: 200, ivDecimal: 0.62, tte: 0, underlyingPrice: 55000, expiryStr: 'EXPIRED' },
            { strike: 58000, type: 'call', openInterest: 40, ivDecimal: null, ivPercent: null, tte: 7 / 365, expiryStr: 'EXP1' },
        ];

        const expectedCallTotal = contracts
            .filter((c) => c.type === 'call')
            .reduce((sum, c) => sum + (recomputeDollarGammaPer1Pct(c, spot).grossDollarGammaPer1Pct ?? 0), 0);
        const expectedPutTotal = contracts
            .filter((c) => c.type === 'put')
            .reduce((sum, c) => sum + (recomputeDollarGammaPer1Pct(c, spot).grossDollarGammaPer1Pct ?? 0), 0);

        const agg = aggregateByStrikeAndSide(contracts, spot, 'ALL');
        expect(agg.expiredExcluded).toBe(1);
        expect(agg.missingExcluded).toBe(1);
        expect(agg.eligibleContracts).toBe(3);
        expect(agg.call.totalGrossGexUsd).toBeCloseTo(expectedCallTotal, 6);
        expect(agg.put.totalGrossGexUsd).toBeCloseTo(expectedPutTotal, 6);
    });
});

describe('D2.04: separateExposureAndDealerAssumptions', () => {
    it('keeps gross exposure positive for both sides and applies selectable dealer-sign assumptions', () => {
        const gross = 12_500_000;

        // Default: CALL_POS_PUT_NEG_ASSUMPTION
        const callDef = separateExposureAndDealerAssumptions(gross, 'call', 'CALL_POS_PUT_NEG_ASSUMPTION', true);
        const putDef = separateExposureAndDealerAssumptions(gross, 'put', 'CALL_POS_PUT_NEG_ASSUMPTION', true);
        expect(callDef.grossExposureUsd).toBe(gross);
        expect(callDef.estimatedDealerNetUsd).toBe(gross);
        expect(putDef.grossExposureUsd).toBe(gross);
        expect(putDef.estimatedDealerNetUsd).toBe(-gross);

        // Inverted: INVERTED_CALL_NEG_PUT_POS
        const callInv = separateExposureAndDealerAssumptions(gross, 'call', 'INVERTED_CALL_NEG_PUT_POS', true);
        const putInv = separateExposureAndDealerAssumptions(gross, 'put', 'INVERTED_CALL_NEG_PUT_POS', true);
        expect(callInv.grossExposureUsd).toBe(gross);
        expect(callInv.estimatedDealerNetUsd).toBe(-gross);
        expect(putInv.grossExposureUsd).toBe(gross);
        expect(putInv.estimatedDealerNetUsd).toBe(gross);

        // All-long positive
        const callLong = separateExposureAndDealerAssumptions(gross, 'call', 'ALL_LONG_POSITIVE', true);
        const putLong = separateExposureAndDealerAssumptions(gross, 'put', 'ALL_LONG_POSITIVE', true);
        expect(callLong.estimatedDealerNetUsd).toBe(gross);
        expect(putLong.estimatedDealerNetUsd).toBe(gross);

        for (const row of [callDef, putDef, callInv, putInv, callLong, putLong]) {
            expect(row.inventoryObserved).toBe(false);
            expect(row.uncertaintyLabel).toBe(UNVERIFIED_DEALER_SIGN_LABEL);
            expect(row.isSupportOrResistanceClaim).toBe(false);
            expect(row.missingStatus).toBe('OBSERVED');
        }
    });

    it('strictly distinguishes observed ZERO from MISSING or invalid exposure', () => {
        const zero = separateExposureAndDealerAssumptions(0, 'put', 'CALL_POS_PUT_NEG_ASSUMPTION', true);
        expect(zero.missingStatus).toBe('ZERO');
        expect(zero.grossExposureUsd).toBe(0);
        expect(zero.estimatedDealerNetUsd).toBe(0);
        expect(Object.is(zero.estimatedDealerNetUsd, -0)).toBe(false);

        const missingFlag = separateExposureAndDealerAssumptions(0, 'call', 'CALL_POS_PUT_NEG_ASSUMPTION', false);
        expect(missingFlag.missingStatus).toBe('MISSING');
        expect(missingFlag.grossExposureUsd).toBeNull();
        expect(missingFlag.estimatedDealerNetUsd).toBeNull();

        const missingNull = separateExposureAndDealerAssumptions(null, 'put', 'CALL_POS_PUT_NEG_ASSUMPTION');
        expect(missingNull.missingStatus).toBe('MISSING');
        expect(missingNull.grossExposureUsd).toBeNull();

        const negativeInvalid = separateExposureAndDealerAssumptions(-100, 'call', 'CALL_POS_PUT_NEG_ASSUMPTION', true);
        expect(negativeInvalid.missingStatus).toBe('MISSING');
        expect(negativeInvalid.grossExposureUsd).toBeNull();
        expect(negativeInvalid.estimatedDealerNetUsd).toBeNull();
    });
});

describe('D2.05: aggregateByStrikeAndSide concentration & deterministic ordering', () => {
    it('sums concentrationPct to 100% within 1e-6 and breaks exact ties by strike ascending', () => {
        const spot = 50000;
        const contracts: OptionContractInput[] = [
            // Exact tie between 52000 and 49000 calls (both $10M)
            makeContractForTargetDollarGamma(10_000_000, 52000, 'call', spot, 7 / 365, 0.55, 'E1'),
            makeContractForTargetDollarGamma(10_000_000, 49000, 'call', spot, 7 / 365, 0.55, 'E1'),
            // Multi-expiry contribution at 51000 call ($15M + $5M = $20M)
            makeContractForTargetDollarGamma(15_000_000, 51000, 'call', spot, 3 / 365, 0.52, 'E1'),
            makeContractForTargetDollarGamma(5_000_000, 51000, 'call', spot, 14 / 365, 0.6, 'E2'),
            // Puts
            makeContractForTargetDollarGamma(30_000_000, 48000, 'put', spot, 7 / 365, 0.55, 'E1'),
            makeContractForTargetDollarGamma(10_000_000, 47000, 'put', spot, 7 / 365, 0.55, 'E2'),
        ];

        const agg = aggregateByStrikeAndSide(contracts, spot, 'ALL');
        const callSumPct = agg.call.rows.reduce((sum, r) => sum + (r.concentrationPct ?? 0), 0);
        const putSumPct = agg.put.rows.reduce((sum, r) => sum + (r.concentrationPct ?? 0), 0);

        expect(Math.abs(callSumPct - 100)).toBeLessThan(1e-6);
        expect(Math.abs(putSumPct - 100)).toBeLessThan(1e-6);
        expect(agg.call.rows.map((r) => r.strike)).toEqual([51000, 49000, 52000]);
        expect(agg.call.rows[0].expiryContributions.map((e) => e.expiryStr)).toEqual(['E1', 'E2']);

        // Filtered scope records exact scope label and excludes other expiries
        const e2Only = aggregateByStrikeAndSide(contracts, spot, 'E2');
        expect(e2Only.expiryScope).toBe('E2');
        expect(e2Only.call.rows.map((r) => r.strike)).toEqual([51000]);
        expect(e2Only.call.rows[0].concentrationPct).toBeCloseTo(100, 6);
    });

    it('returns null concentrationPct and UNAVAILABLE status when denominator is zero', () => {
        const spot = 50000;
        const zeroContracts: OptionContractInput[] = [
            { strike: 50000, type: 'call', openInterest: 0, ivDecimal: 0.5, tte: 7 / 365, expiryStr: 'E1' },
            { strike: 48000, type: 'put', openInterest: 0, ivDecimal: 0.5, tte: 7 / 365, expiryStr: 'E1' },
        ];

        const agg = aggregateByStrikeAndSide(zeroContracts, spot, 'ALL');
        expect(agg.call.totalGrossGexUsd).toBe(0);
        expect(agg.call.concentrationStatus).toBe('UNAVAILABLE');
        expect(agg.call.rows[0].concentrationPct).toBeNull();
        expect(agg.call.rows[0].concentrationStatus).toBe('UNAVAILABLE');
        expect(agg.put.concentrationStatus).toBe('UNAVAILABLE');
        expect(agg.put.rows[0].concentrationPct).toBeNull();
    });
});

describe('D2.02: computeIndependentRankings and selectWallLevels', () => {
    it('keeps OI, GROSS_SIDE_GEX, and NET_GEX strictly independent with zero silent fallback', () => {
        const spot = 55000;
        const contracts: OptionContractInput[] = [
            // Far-OTM high OI call (small gamma) vs near-ATM moderate OI call (highest gross gamma)
            { strike: 80000, type: 'call', openInterest: 2000, ivDecimal: 0.5, tte: 2 / 365, underlyingPrice: spot, expiryStr: 'NEAR' },
            { strike: 55000, type: 'call', openInterest: 300, ivDecimal: 0.5, tte: 2 / 365, underlyingPrice: spot, expiryStr: 'NEAR' },
            // Opposing put at 55000 outweighs the 55000 call so NET_GEX call leader shifts to 56000!
            { strike: 55000, type: 'put', openInterest: 500, ivDecimal: 0.5, tte: 2 / 365, underlyingPrice: spot, expiryStr: 'NEAR' },
            { strike: 56000, type: 'call', openInterest: 220, ivDecimal: 0.5, tte: 2 / 365, underlyingPrice: spot, expiryStr: 'NEAR' },
        ];

        const result = computeIndependentRankings(contracts, spot, {
            expiryScope: 'NEAR',
            assumption: 'CALL_POS_PUT_NEG_ASSUMPTION',
        });

        expect(result.call.oi.leader?.strike).toBe(80000);
        expect(result.call.grossSideGex.leader?.strike).toBe(55000);
        expect(result.call.netGex.leader?.strike).toBe(56000);

        expect(result.call.oi.metric).toBe('OI');
        expect(result.call.oi.signAssumption).toBeNull();
        expect(result.call.grossSideGex.metric).toBe('GROSS_SIDE_GEX');
        expect(result.call.grossSideGex.signAssumption).toBeNull();
        expect(result.call.netGex.metric).toBe('NET_GEX');
        expect(result.call.netGex.signAssumption).toBe('CALL_POS_PUT_NEG_ASSUMPTION');
        expect(result.call.netGex.uncertaintyLabel).toBe(UNVERIFIED_DEALER_SIGN_LABEL);
        expect(result.call.netGex.isSupportOrResistanceClaim).toBe(false);

        // Under inverted sign assumption (calls -1, puts +1):
        // - at 56000 (call-only), netGexUsd < 0 -> call-side netGex leader (signedValue < 0)
        // - at 55000 (put > call), netGexUsd > 0 -> put-side netGex leader (signedValue > 0)
        const inverted = computeIndependentRankings(contracts, spot, {
            expiryScope: 'NEAR',
            assumption: 'INVERTED_CALL_NEG_PUT_POS',
        });
        expect(inverted.call.oi.leader?.strike).toBe(80000);
        expect(inverted.call.grossSideGex.leader?.strike).toBe(55000);
        expect(inverted.call.netGex.leader?.strike).toBe(56000);
        expect(inverted.call.netGex.leader?.signedValue).toBeLessThan(0);
        expect(inverted.put.netGex.leader?.strike).toBe(55000);
        expect(inverted.put.netGex.leader?.signedValue).toBeGreaterThan(0);

        // selectWallLevels returns 0..3 items cleanly without fabricated placeholders
        expect(selectWallLevels(result.put.grossSideGex, 3)).toHaveLength(1);
        expect(selectWallLevels(result.put.grossSideGex, 0)).toHaveLength(0);
    });

    it('returns EMPTY for NET_GEX instead of silently falling back to GROSS_SIDE_GEX or OI', () => {
        const spot = 50000;
        const contracts: OptionContractInput[] = [
            { strike: 50000, type: 'call', openInterest: 100, ivDecimal: 0.5, tte: 7 / 365, underlyingPrice: spot, expiryStr: 'E1' },
            { strike: 50000, type: 'put', openInterest: 250, ivDecimal: 0.5, tte: 7 / 365, underlyingPrice: spot, expiryStr: 'E1' },
        ];

        const result = computeIndependentRankings(contracts, spot, {
            expiryScope: 'ALL',
            assumption: 'CALL_POS_PUT_NEG_ASSUMPTION',
        });

        expect(result.call.oi.status).toBe('OK');
        expect(result.call.grossSideGex.status).toBe('OK');
        expect(result.call.netGex.status).toBe('EMPTY');
        expect(result.call.netGex.leader).toBeNull();
        expect(selectWallLevels(result.call.netGex, 3)).toEqual([]);
    });
});

describe('D2.07: TEST-ONLY illustrative concentration share fixture', () => {
    it('matches C1-C3 rounded shares (32%, 22%, 12%) and P1-P3 rounded shares (38%, 31%, 15%)', () => {
        const spot = 53000;
        // TEST-ONLY illustrative fixture (never exported as market data)
        const illustrativeContracts: OptionContractInput[] = [
            // Calls totaling $575M: $184M, $126M, $68M, plus smaller strikes summing to $197M
            makeContractForTargetDollarGamma(184_000_000, 55000, 'call', spot),
            makeContractForTargetDollarGamma(126_000_000, 54000, 'call', spot),
            makeContractForTargetDollarGamma(68_000_000, 56000, 'call', spot),
            makeContractForTargetDollarGamma(55_000_000, 57000, 'call', spot),
            makeContractForTargetDollarGamma(50_000_000, 58000, 'call', spot),
            makeContractForTargetDollarGamma(48_000_000, 59000, 'call', spot),
            makeContractForTargetDollarGamma(44_000_000, 60000, 'call', spot),

            // Puts totaling $550M: $210M, $172M, $81M, plus smaller strikes summing to $87M
            makeContractForTargetDollarGamma(210_000_000, 50000, 'put', spot),
            makeContractForTargetDollarGamma(172_000_000, 52000, 'put', spot),
            makeContractForTargetDollarGamma(81_000_000, 48000, 'put', spot),
            makeContractForTargetDollarGamma(45_000_000, 46000, 'put', spot),
            makeContractForTargetDollarGamma(42_000_000, 44000, 'put', spot),
        ];

        const rankings = computeIndependentRankings(illustrativeContracts, spot, { expiryScope: 'ALL' });

        expect(rankings.aggregation.call.totalGrossGexUsd).toBeCloseTo(575_000_000, 2);
        expect(rankings.aggregation.put.totalGrossGexUsd).toBeCloseTo(550_000_000, 2);

        const callWalls = selectWallLevels(rankings.call.grossSideGex, 3);
        const putWalls = selectWallLevels(rankings.put.grossSideGex, 3);

        expect(callWalls.map((w) => w.strike)).toEqual([55000, 54000, 56000]);
        expect(callWalls.map((w) => Math.round(w.concentrationPct!))).toEqual([32, 22, 12]);

        expect(putWalls.map((w) => w.strike)).toEqual([50000, 52000, 48000]);
        expect(putWalls.map((w) => Math.round(w.concentrationPct!))).toEqual([38, 31, 15]);
    });
});
