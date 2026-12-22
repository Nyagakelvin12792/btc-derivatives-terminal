import { describe, expect, it } from 'vitest';
import {
  SVI_SMILE_VERSION,
  checkButterflyArbitrage,
  checkSviAdmissibility,
  evaluateSviDerivatives,
  evaluateSviHeldOut,
  evaluateSviImpliedVol,
  evaluateSviTotalVariance,
  filterValidSviObservations,
  fitSviSlice,
  fitSviTermStructure,
  type SviOptionQuote,
  type SviParameters,
} from './svi-smile';

function buildQuotesFromSvi(
  params: SviParameters,
  forwardPrice: number,
  timeToExpiryYears: number,
  kValues: readonly number[],
  noiseFn?: (k: number, index: number) => number,
): SviOptionQuote[] {
  return kValues.map((k, idx) => {
    const baseIv = evaluateSviImpliedVol(params, k, timeToExpiryYears);
    const iv = noiseFn ? Math.max(0.01, baseIv + noiseFn(k, idx)) : baseIv;
    return {
      strike: forwardPrice * Math.exp(k),
      forwardPrice,
      timeToExpiryYears,
      impliedVol: iv,
      bid: 100,
      ask: 105,
      instrumentId: `BTC-SYN-${idx}`,
    };
  });
}

describe('G.10 raw SVI smile & term structure', () => {
  const WELL_BEHAVED_PARAMS: SviParameters = {
    a: 0.04,
    b: 0.18,
    rho: -0.35,
    m: 0.02,
    sigma: 0.25,
  };

  it('matches analytic w\' and w\'\' derivatives against central finite differences', () => {
    const h = 1e-5;
    for (const k of [-0.6, -0.2, 0.0, 0.15, 0.55]) {
      const analytic = evaluateSviDerivatives(WELL_BEHAVED_PARAMS, k);
      const wPlus = evaluateSviTotalVariance(WELL_BEHAVED_PARAMS, k + h);
      const wMinus = evaluateSviTotalVariance(WELL_BEHAVED_PARAMS, k - h);
      const wCenter = analytic.w;

      const fd1 = (wPlus - wMinus) / (2 * h);
      const fd2 = (wPlus - 2 * wCenter + wMinus) / (h * h);

      expect(Math.abs(analytic.dwDk - fd1)).toBeLessThan(1e-7);
      expect(Math.abs(analytic.d2wDk2 - fd2)).toBeLessThan(1e-4);
    }
  });

  it('enforces parameter admissibility guards', () => {
    expect(checkSviAdmissibility(WELL_BEHAVED_PARAMS).admissible).toBe(true);
    expect(checkSviAdmissibility({ ...WELL_BEHAVED_PARAMS, b: -0.01 }).admissible).toBe(false);
    expect(checkSviAdmissibility({ ...WELL_BEHAVED_PARAMS, rho: 1.0 }).admissible).toBe(false);
    expect(checkSviAdmissibility({ ...WELL_BEHAVED_PARAMS, rho: -1.01 }).admissible).toBe(false);
    expect(checkSviAdmissibility({ ...WELL_BEHAVED_PARAMS, sigma: 0 }).admissible).toBe(false);
    expect(checkSviAdmissibility({ ...WELL_BEHAVED_PARAMS, a: -0.5 }).admissible).toBe(false);
    expect(checkSviAdmissibility({ ...WELL_BEHAVED_PARAMS, a: Number.NaN }).admissible).toBe(false);
  });

  it('recovers synthetic SVI accurately and labels fitted points honestly', () => {
    const kGrid = [-0.55, -0.4, -0.25, -0.15, -0.05, 0.0, 0.08, 0.18, 0.32, 0.48];
    const quotes = buildQuotesFromSvi(WELL_BEHAVED_PARAMS, 65_000, 0.25, kGrid);

    const fit = fitSviSlice(quotes);
    const fitRepeat = fitSviSlice(quotes);

    expect(fit.version).toBe(SVI_SMILE_VERSION);
    expect(fit.deployToLiveTerminal).toBe(false);
    expect(fit.status).toBe('FIT_COMPLETE');
    expect(fit.sourceLabel).toBe('FITTED_SVI_MODEL');
    expect(fit.params).not.toBeNull();
    expect(fit.admissibility?.admissible).toBe(true);
    expect(fit.butterfly?.butterflyArbitrageFree).toBe(true);
    expect(fit.fitRmseIv).not.toBeNull();
    expect(fit.fitRmseIv as number).toBeLessThan(5e-4);

    // Every fitted point must explicitly forbid transaction-price labeling.
    expect(fit.points.length).toBe(kGrid.length);
    for (const pt of fit.points) {
      expect(pt.isFittedModel).toBe(true);
      expect(pt.isTransactionPrice).toBe(false);
      expect(pt.sourceLabel).toBe('FITTED_SVI_MODEL');
    }

    // Strict determinism.
    expect(fitRepeat.params).toEqual(fit.params);
    expect(fitRepeat.fitRmseIv).toEqual(fit.fitRmseIv);
  });

  it('evaluates held-out IV RMSE and skew accuracy vs linear interpolation', () => {
    const forward = 70_000;
    const T = 0.3;
    const trainK = [-0.55, -0.35, -0.15, 0.05, 0.25, 0.45];
    const heldOutK = [-0.45, -0.25, -0.05, 0.15, 0.35];

    const trainQuotes = buildQuotesFromSvi(WELL_BEHAVED_PARAMS, forward, T, trainK);
    const heldOutQuotes = buildQuotesFromSvi(WELL_BEHAVED_PARAMS, forward, T, heldOutK);

    const evalResult = evaluateSviHeldOut(trainQuotes, heldOutQuotes);

    expect(evalResult.version).toBe(SVI_SMILE_VERSION);
    expect(evalResult.deployToLiveTerminal).toBe(false);
    expect(evalResult.status).toBe('FIT_COMPLETE');
    expect(evalResult.sourceLabel).toBe('FITTED_SVI_MODEL');
    expect(evalResult.sviIvRmse).not.toBeNull();
    expect(evalResult.linearIvRmse).not.toBeNull();
    expect(evalResult.sviIvRmse as number).toBeLessThan(1e-3);
    expect(evalResult.sviBeatsLinearRmse).toBe(true);
    expect(evalResult.observedSkew).not.toBeNull();
    expect(evalResult.sviSkew).not.toBeNull();
    expect(evalResult.sviSkewAbsError as number).toBeLessThan(5e-3);
    expect(evalResult.sviSkewAbsError as number).toBeLessThan(
      evalResult.linearSkewAbsError as number,
    );

    for (const p of evalResult.predictions) {
      expect(p.isFittedModel).toBe(true);
      expect(p.isTransactionPrice).toBe(false);
      expect(p.sourceLabel).toBe('FITTED_SVI_MODEL');
    }
  });

  it('rejects invalid, crossed, non-finite, stale, and future quotes', () => {
    const nowMs = 1_700_000_000_000;
    const validBase: SviOptionQuote = {
      strike: 60_000,
      forwardPrice: 60_000,
      timeToExpiryYears: 0.25,
      impliedVol: 0.55,
      bid: 100,
      ask: 110,
      observedAtMs: nowMs - 1_000,
    };

    const res = filterValidSviObservations(
      [
        validBase,
        { ...validBase, impliedVol: 0 },
        { ...validBase, impliedVol: -0.2 },
        { ...validBase, timeToExpiryYears: 0 },
        { ...validBase, strike: Number.NaN },
        { ...validBase, bid: 120, ask: 100 },
        { ...validBase, bidIv: 0.6, askIv: 0.5 },
        { ...validBase, observedAtMs: nowMs - 60_000 },
        { ...validBase, observedAtMs: nowMs + 5_000 },
      ],
      { nowMs, maxQuoteAgeMs: 10_000 },
    );

    expect(res.valid.length).toBe(1);
    const reasons = res.rejected.map((r) => r.reason);
    expect(reasons).toContain('INVALID_IV');
    expect(reasons).toContain('INVALID_EXPIRY');
    expect(reasons).toContain('NON_FINITE_INPUT');
    expect(reasons).toContain('CROSSED_QUOTE');
    expect(reasons).toContain('CROSSED_IV_QUOTE');
    expect(reasons).toContain('STALE_QUOTE');
    expect(reasons).toContain('FUTURE_QUOTE');
  });

  it('falls back to observed quotes when an expiry is sparse (< 5 quotes)', () => {
    const sparseQuotes = buildQuotesFromSvi(
      WELL_BEHAVED_PARAMS,
      62_000,
      0.1,
      [-0.2, -0.1, 0.0, 0.1],
    );

    const fit = fitSviSlice(sparseQuotes);
    expect(fit.status).toBe('FALLBACK_OBSERVED_QUOTES');
    expect(fit.sourceLabel).toBe('OBSERVED_QUOTE_FALLBACK');
    expect(fit.fallbackReasons).toContain('INSUFFICIENT_QUOTES');
    expect(fit.params).toBeNull();
    expect(fit.points.length).toBe(4);
    for (const pt of fit.points) {
      expect(pt.isFittedModel).toBe(false);
      expect(pt.isTransactionPrice).toBe(false);
      expect(pt.sourceLabel).toBe('OBSERVED_QUOTE_FALLBACK');
    }
  });

  it('detects and rejects Gatheral butterfly arbitrage violations', () => {
    // Classic butterfly-arbitrage-violating raw SVI parameterization
    // (steep wings + very small sigma + low variance floor causing g(k) < 0).
    const badButterflyParams: SviParameters = {
      a: 0.002,
      b: 0.65,
      rho: 0.82,
      m: 0.15,
      sigma: 0.025,
    };

    const check = checkButterflyArbitrage(badButterflyParams, {
      kMin: -1.5,
      kMax: 1.5,
      gridSteps: 301,
    });
    expect(check.butterflyArbitrageFree).toBe(false);
    expect(check.minG).toBeLessThan(0);
    expect(check.violations.length).toBeGreaterThan(0);

    // Build quotes directly from that butterfly-violating smile and verify fitSviSlice rejects it.
    const kGrid = [-0.4, -0.25, -0.1, 0.0, 0.08, 0.12, 0.15, 0.18, 0.25, 0.4];
    const arbQuotes = buildQuotesFromSvi(badButterflyParams, 60_000, 0.5, kGrid);
    const fit = fitSviSlice(arbQuotes, { rejectButterflyArbitrage: true });

    expect(fit.status).toBe('FALLBACK_OBSERVED_QUOTES');
    expect(fit.sourceLabel).toBe('OBSERVED_QUOTE_FALLBACK');
    expect(fit.fallbackReasons).toContain('BUTTERFLY_ARBITRAGE_VIOLATION');
    expect(fit.butterfly?.butterflyArbitrageFree).toBe(false);
    for (const pt of fit.points) {
      expect(pt.isFittedModel).toBe(false);
      expect(pt.isTransactionPrice).toBe(false);
      expect(pt.sourceLabel).toBe('OBSERVED_QUOTE_FALLBACK');
    }
  });

  it('verifies term-structure calendar consistency and detects violations across two maturities', () => {
    const kGrid = [-0.45, -0.3, -0.15, -0.05, 0.0, 0.05, 0.15, 0.3, 0.45];
    const shortParams: SviParameters = { a: 0.025, b: 0.12, rho: -0.3, m: 0.0, sigma: 0.25 };
    const longCleanParams: SviParameters = { a: 0.06, b: 0.18, rho: -0.3, m: 0.0, sigma: 0.3 };

    const clean = fitSviTermStructure([
      // Intentionally passed out of chronological order to test sorting.
      {
        expiryLabel: '90D',
        timeToExpiryYears: 90 / 365,
        forwardPrice: 66_000,
        quotes: buildQuotesFromSvi(longCleanParams, 66_000, 90 / 365, kGrid),
      },
      {
        expiryLabel: '30D',
        timeToExpiryYears: 30 / 365,
        forwardPrice: 65_000,
        quotes: buildQuotesFromSvi(shortParams, 65_000, 30 / 365, kGrid),
      },
    ]);

    expect(clean.status).toBe('FIT_COMPLETE');
    expect(clean.slices[0].expiryLabel).toBe('30D');
    expect(clean.slices[1].expiryLabel).toBe('90D');
    expect(clean.calendarCheckedPairs).toBe(1);
    expect(clean.calendarArbitrageFree).toBe(true);
    expect(clean.calendarViolations.length).toBe(0);
    expect((clean.minCalendarVarianceDiff as number) >= 0).toBe(true);

    // Violating longer maturity whose total variance dips below shorter maturity near ATM.
    const longCrossedParams: SviParameters = { a: 0.018, b: 0.12, rho: -0.3, m: 0.0, sigma: 0.25 };
    const crossed = fitSviTermStructure([
      {
        expiryLabel: '30D',
        timeToExpiryYears: 30 / 365,
        forwardPrice: 65_000,
        quotes: buildQuotesFromSvi(shortParams, 65_000, 30 / 365, kGrid),
      },
      {
        expiryLabel: '90D',
        timeToExpiryYears: 90 / 365,
        forwardPrice: 66_000,
        quotes: buildQuotesFromSvi(longCrossedParams, 66_000, 90 / 365, kGrid),
      },
    ]);

    expect(crossed.status).toBe('FIT_COMPLETE');
    expect(crossed.calendarCheckedPairs).toBe(1);
    expect(crossed.calendarArbitrageFree).toBe(false);
    expect(crossed.calendarViolations.length).toBeGreaterThan(0);
    expect(crossed.minCalendarVarianceDiff as number).toBeLessThan(0);
  });
});
