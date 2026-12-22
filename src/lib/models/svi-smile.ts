export const SVI_SMILE_VERSION = 'G10-SVI-v1' as const;

export const SVI_DEFAULT_UNCERTAINTY_NOTICE =
  'Unvalidated offline research model (raw SVI smile & term-structure fit). Fitted implied volatilities and total variances are model outputs, never executed transaction prices. Not cleared for live terminal deployment.';

const EPS = 1e-12;
const RHO_MARGIN = 1e-6;
const DEFAULT_MIN_QUOTES = 5;
const DEFAULT_MAX_FIT_RMSE_IV = 0.05;
const DEFAULT_ARBITRAGE_TOL = 1e-8;
const DEFAULT_CALENDAR_TOL = 1e-8;
const DEFAULT_BUTTERFLY_GRID_STEPS = 201;
const DEFAULT_CALENDAR_GRID_STEPS = 101;

export type SviSourceLabel = 'FITTED_SVI_MODEL' | 'OBSERVED_QUOTE_FALLBACK';

export type SviFitStatus = 'FIT_COMPLETE' | 'FALLBACK_OBSERVED_QUOTES';

export type SviQuoteRejectionReason =
  | 'NON_FINITE_INPUT'
  | 'INVALID_STRIKE'
  | 'INVALID_FORWARD'
  | 'INVALID_EXPIRY'
  | 'INVALID_IV'
  | 'NEGATIVE_QUOTE'
  | 'CROSSED_QUOTE'
  | 'CROSSED_IV_QUOTE'
  | 'INVALID_WEIGHT'
  | 'STALE_QUOTE'
  | 'FUTURE_QUOTE';

export type SviFallbackReason =
  | 'INSUFFICIENT_QUOTES'
  | 'DEGENERATE_MONEYNESS_SPAN'
  | 'INADMISSIBLE_PARAMETERS'
  | 'FIT_ERROR_TOO_WIDE'
  | 'BUTTERFLY_ARBITRAGE_VIOLATION';

export interface SviParameters {
  readonly a: number;
  readonly b: number;
  readonly rho: number;
  readonly m: number;
  readonly sigma: number;
}

export interface SviOptionQuote {
  readonly strike: number;
  readonly impliedVol: number;
  readonly timeToExpiryYears: number;
  readonly forwardPrice: number;
  readonly bid?: number | null;
  readonly ask?: number | null;
  readonly bidIv?: number | null;
  readonly askIv?: number | null;
  readonly weight?: number;
  readonly observedAtMs?: number | null;
  readonly instrumentId?: string;
}

export interface ValidSviObservation {
  readonly strike: number;
  readonly forwardPrice: number;
  readonly timeToExpiryYears: number;
  readonly logMoneyness: number;
  readonly impliedVol: number;
  readonly totalVariance: number;
  readonly weight: number;
  readonly observedAtMs: number | null;
  readonly instrumentId?: string;
}

export interface RejectedSviObservation {
  readonly index: number;
  readonly reason: SviQuoteRejectionReason;
  readonly instrumentId?: string;
}

export interface SviObservationFilterOptions {
  readonly nowMs?: number;
  readonly maxQuoteAgeMs?: number;
}

export interface SviObservationFilterResult {
  readonly valid: readonly ValidSviObservation[];
  readonly rejected: readonly RejectedSviObservation[];
}

export interface SviAdmissibilityResult {
  readonly admissible: boolean;
  readonly minVarianceAtVertex: number | null;
  readonly wingSlopeBound: number | null;
  readonly reasons: readonly string[];
}

export interface SviDerivatives {
  readonly w: number;
  readonly dwDk: number;
  readonly d2wDk2: number;
}

export interface ButterflyViolation {
  readonly k: number;
  readonly w: number;
  readonly dwDk: number;
  readonly d2wDk2: number;
  readonly g: number;
  readonly nonPositiveVariance: boolean;
}

export interface ButterflyArbitrageCheckOptions {
  readonly kGrid?: readonly number[];
  readonly kMin?: number;
  readonly kMax?: number;
  readonly gridSteps?: number;
  readonly tolerance?: number;
}

export interface ButterflyArbitrageResult {
  readonly butterflyArbitrageFree: boolean;
  readonly minG: number;
  readonly minGAtK: number | null;
  readonly hasNonPositiveVariance: boolean;
  readonly sampledCount: number;
  readonly tolerance: number;
  readonly violations: readonly ButterflyViolation[];
}

export interface SviOutputPoint {
  readonly strike: number;
  readonly logMoneyness: number;
  readonly timeToExpiryYears: number;
  readonly observedImpliedVol: number | null;
  readonly impliedVol: number;
  readonly totalVariance: number;
  readonly isFittedModel: boolean;
  readonly isTransactionPrice: false;
  readonly sourceLabel: SviSourceLabel;
}

export interface SviFitOptions {
  readonly minQuotes?: number;
  readonly maxFitRmseIv?: number;
  readonly butterflyTolerance?: number;
  readonly butterflyKMin?: number;
  readonly butterflyKMax?: number;
  readonly butterflyGridSteps?: number;
  readonly rejectButterflyArbitrage?: boolean;
  readonly maxNelderMeadIterations?: number;
  readonly nowMs?: number;
  readonly maxQuoteAgeMs?: number;
  readonly evalStrikes?: readonly number[];
}

export interface SviSliceFitResult {
  readonly version: typeof SVI_SMILE_VERSION;
  readonly deployToLiveTerminal: false;
  readonly status: SviFitStatus;
  readonly sourceLabel: SviSourceLabel;
  readonly fallbackReasons: readonly SviFallbackReason[];
  readonly uncertaintyNotice: string;
  readonly params: SviParameters | null;
  readonly admissibility: SviAdmissibilityResult | null;
  readonly butterfly: ButterflyArbitrageResult | null;
  readonly timeToExpiryYears: number | null;
  readonly forwardPrice: number | null;
  readonly totalQuoteCount: number;
  readonly validQuoteCount: number;
  readonly rejectedQuoteCount: number;
  readonly rejectedQuotes: readonly RejectedSviObservation[];
  readonly distinctMoneynessCount: number;
  readonly fitRmseIv: number | null;
  readonly fitMaeIv: number | null;
  readonly fitRmseTotalVariance: number | null;
  readonly points: readonly SviOutputPoint[];
}

export interface SviExpirySliceInput {
  readonly expiryLabel: string;
  readonly timeToExpiryYears: number;
  readonly forwardPrice: number;
  readonly quotes: readonly SviOptionQuote[];
}

export interface CalendarArbitrageViolation {
  readonly shorterExpiryLabel: string;
  readonly longerExpiryLabel: string;
  readonly shorterT: number;
  readonly longerT: number;
  readonly k: number;
  readonly wShort: number;
  readonly wLong: number;
  readonly diff: number;
}

export interface SviTermStructureOptions extends SviFitOptions {
  readonly calendarTolerance?: number;
  readonly calendarKMin?: number;
  readonly calendarKMax?: number;
  readonly calendarGridSteps?: number;
}

export interface SviTermStructureResult {
  readonly version: typeof SVI_SMILE_VERSION;
  readonly deployToLiveTerminal: false;
  readonly status: 'FIT_COMPLETE' | 'PARTIAL_FALLBACK' | 'FALLBACK_OBSERVED_QUOTES';
  readonly uncertaintyNotice: string;
  readonly slices: readonly {
    readonly expiryLabel: string;
    readonly timeToExpiryYears: number;
    readonly forwardPrice: number;
    readonly fit: SviSliceFitResult;
  }[];
  readonly calendarCheckedPairs: number;
  readonly calendarArbitrageFree: boolean;
  readonly minCalendarVarianceDiff: number | null;
  readonly calendarTolerance: number;
  readonly calendarViolations: readonly CalendarArbitrageViolation[];
  readonly duplicateExpiryCount: number;
  readonly invalidExpiryCount: number;
}

export interface HeldOutPredictionPoint {
  readonly strike: number;
  readonly logMoneyness: number;
  readonly observedIv: number;
  readonly sviIv: number;
  readonly linearIv: number;
  readonly extrapolatedLinear: boolean;
  readonly isFittedModel: boolean;
  readonly isTransactionPrice: false;
  readonly sourceLabel: SviSourceLabel;
}

export interface SviHeldOutEvaluation {
  readonly version: typeof SVI_SMILE_VERSION;
  readonly deployToLiveTerminal: false;
  readonly status: SviFitStatus;
  readonly sourceLabel: SviSourceLabel;
  readonly trainQuoteCount: number;
  readonly heldOutQuoteCount: number;
  readonly sviIvRmse: number | null;
  readonly linearIvRmse: number | null;
  readonly sviIvMae: number | null;
  readonly linearIvMae: number | null;
  readonly sviBeatsLinearRmse: boolean;
  readonly observedSkew: number | null;
  readonly sviSkew: number | null;
  readonly linearSkew: number | null;
  readonly sviSkewAbsError: number | null;
  readonly linearSkewAbsError: number | null;
  readonly extrapolatedLinearCount: number;
  readonly fit: SviSliceFitResult;
  readonly predictions: readonly HeldOutPredictionPoint[];
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function computeLogMoneyness(strike: number, forwardPrice: number): number {
  if (!isFiniteNumber(strike) || !isFiniteNumber(forwardPrice) || strike <= 0 || forwardPrice <= 0) {
    return Number.NaN;
  }
  return Math.log(strike / forwardPrice);
}

export function checkSviAdmissibility(params: SviParameters): SviAdmissibilityResult {
  const reasons: string[] = [];
  const { a, b, rho, m, sigma } = params;

  if (
    !isFiniteNumber(a) ||
    !isFiniteNumber(b) ||
    !isFiniteNumber(rho) ||
    !isFiniteNumber(m) ||
    !isFiniteNumber(sigma)
  ) {
    return {
      admissible: false,
      minVarianceAtVertex: null,
      wingSlopeBound: null,
      reasons: ['NON_FINITE_PARAMETERS'],
    };
  }

  if (b < 0) reasons.push('B_NEGATIVE');
  if (Math.abs(rho) >= 1) reasons.push('RHO_OUT_OF_BOUNDS');
  if (sigma <= 0) reasons.push('SIGMA_NON_POSITIVE');

  const rhoTerm = 1 - rho * rho;
  const minVarianceAtVertex =
    rhoTerm >= 0 && sigma > 0 && b >= 0 ? a + b * sigma * Math.sqrt(rhoTerm) : null;
  const wingSlopeBound = b >= 0 ? b * (1 + Math.abs(rho)) : null;

  if (minVarianceAtVertex !== null && minVarianceAtVertex < -EPS) {
    reasons.push('MIN_TOTAL_VARIANCE_NEGATIVE');
  }

  return {
    admissible: reasons.length === 0,
    minVarianceAtVertex,
    wingSlopeBound,
    reasons,
  };
}

export function evaluateSviTotalVariance(params: SviParameters, k: number): number {
  const { a, b, rho, m, sigma } = params;
  if (
    !isFiniteNumber(a) ||
    !isFiniteNumber(b) ||
    !isFiniteNumber(rho) ||
    !isFiniteNumber(m) ||
    !isFiniteNumber(sigma) ||
    !isFiniteNumber(k) ||
    sigma <= 0
  ) {
    return Number.NaN;
  }
  const d = k - m;
  return a + b * (rho * d + Math.sqrt(d * d + sigma * sigma));
}

export function evaluateSviDerivatives(params: SviParameters, k: number): SviDerivatives {
  const { a, b, rho, m, sigma } = params;
  if (
    !isFiniteNumber(a) ||
    !isFiniteNumber(b) ||
    !isFiniteNumber(rho) ||
    !isFiniteNumber(m) ||
    !isFiniteNumber(sigma) ||
    !isFiniteNumber(k) ||
    sigma <= 0
  ) {
    return { w: Number.NaN, dwDk: Number.NaN, d2wDk2: Number.NaN };
  }
  const d = k - m;
  const r2 = d * d + sigma * sigma;
  const r = Math.sqrt(r2);
  const w = a + b * (rho * d + r);
  const dwDk = b * (rho + d / r);
  const d2wDk2 = (b * sigma * sigma) / (r2 * r);
  return { w, dwDk, d2wDk2 };
}

export function evaluateSviImpliedVol(
  params: SviParameters,
  k: number,
  timeToExpiryYears: number,
): number {
  if (!isFiniteNumber(timeToExpiryYears) || timeToExpiryYears <= 0) {
    return Number.NaN;
  }
  const w = evaluateSviTotalVariance(params, k);
  if (!isFiniteNumber(w) || w < 0) {
    return Number.NaN;
  }
  return Math.sqrt(w / timeToExpiryYears);
}

export function computeGatheralDensity(params: SviParameters, k: number): {
  readonly g: number;
  readonly derivs: SviDerivatives;
  readonly nonPositiveVariance: boolean;
} {
  const derivs = evaluateSviDerivatives(params, k);
  const { w, dwDk, d2wDk2 } = derivs;
  if (!isFiniteNumber(w) || !isFiniteNumber(dwDk) || !isFiniteNumber(d2wDk2) || w <= EPS) {
    return {
      g: Number.NEGATIVE_INFINITY,
      derivs,
      nonPositiveVariance: true,
    };
  }
  const term1 = 1 - (k * dwDk) / (2 * w);
  const g = term1 * term1 - (dwDk * dwDk * 0.25) * (1 / w + 0.25) + d2wDk2 * 0.5;
  return {
    g: isFiniteNumber(g) ? g : Number.NEGATIVE_INFINITY,
    derivs,
    nonPositiveVariance: false,
  };
}

function buildLinearGrid(kMin: number, kMax: number, steps: number): number[] {
  const safeSteps = Math.max(2, Math.floor(steps));
  const out: number[] = new Array(safeSteps);
  const span = kMax - kMin;
  for (let i = 0; i < safeSteps; i += 1) {
    out[i] = kMin + (span * i) / (safeSteps - 1);
  }
  return out;
}

export function checkButterflyArbitrage(
  params: SviParameters,
  options?: ButterflyArbitrageCheckOptions,
): ButterflyArbitrageResult {
  const tolerance = isFiniteNumber(options?.tolerance)
    ? Math.max(0, options.tolerance)
    : DEFAULT_ARBITRAGE_TOL;
  const kMin = isFiniteNumber(options?.kMin) ? options.kMin : -1.5;
  const kMax = isFiniteNumber(options?.kMax) ? options.kMax : 1.5;
  const steps = isFiniteNumber(options?.gridSteps)
    ? Math.max(3, Math.floor(options.gridSteps))
    : DEFAULT_BUTTERFLY_GRID_STEPS;

  const grid =
    options?.kGrid && options.kGrid.length > 0
      ? options.kGrid.filter(isFiniteNumber)
      : buildLinearGrid(Math.min(kMin, kMax), Math.max(kMin, kMax), steps);

  let minG = Number.POSITIVE_INFINITY;
  let minGAtK: number | null = null;
  let hasNonPositiveVariance = false;
  const violations: ButterflyViolation[] = [];

  for (let i = 0; i < grid.length; i += 1) {
    const k = grid[i];
    const { g, derivs, nonPositiveVariance } = computeGatheralDensity(params, k);
    if (nonPositiveVariance) {
      hasNonPositiveVariance = true;
    }
    if (g < minG) {
      minG = g;
      minGAtK = k;
    }
    if (nonPositiveVariance || g < -tolerance) {
      violations.push({
        k,
        w: derivs.w,
        dwDk: derivs.dwDk,
        d2wDk2: derivs.d2wDk2,
        g,
        nonPositiveVariance,
      });
    }
  }

  if (grid.length === 0) {
    return {
      butterflyArbitrageFree: false,
      minG: Number.NEGATIVE_INFINITY,
      minGAtK: null,
      hasNonPositiveVariance: false,
      sampledCount: 0,
      tolerance,
      violations: [],
    };
  }

  return {
    butterflyArbitrageFree: !hasNonPositiveVariance && violations.length === 0,
    minG,
    minGAtK,
    hasNonPositiveVariance,
    sampledCount: grid.length,
    tolerance,
    violations,
  };
}

export function filterValidSviObservations(
  quotes: readonly SviOptionQuote[],
  options?: SviObservationFilterOptions,
): SviObservationFilterResult {
  const valid: ValidSviObservation[] = [];
  const rejected: RejectedSviObservation[] = [];
  const hasClock = isFiniteNumber(options?.nowMs);
  const nowMs = hasClock ? options.nowMs : null;
  const maxQuoteAgeMs =
    isFiniteNumber(options?.maxQuoteAgeMs) && options.maxQuoteAgeMs >= 0
      ? options.maxQuoteAgeMs
      : null;

  for (let i = 0; i < quotes.length; i += 1) {
    const q = quotes[i];
    const reject = (reason: SviQuoteRejectionReason): void => {
      rejected.push({
        index: i,
        reason,
        ...(q.instrumentId !== undefined ? { instrumentId: q.instrumentId } : {}),
      });
    };

    if (
      !isFiniteNumber(q.strike) ||
      !isFiniteNumber(q.impliedVol) ||
      !isFiniteNumber(q.timeToExpiryYears) ||
      !isFiniteNumber(q.forwardPrice)
    ) {
      reject('NON_FINITE_INPUT');
      continue;
    }

    if (q.strike <= 0) {
      reject('INVALID_STRIKE');
      continue;
    }
    if (q.forwardPrice <= 0) {
      reject('INVALID_FORWARD');
      continue;
    }
    if (q.timeToExpiryYears <= 0) {
      reject('INVALID_EXPIRY');
      continue;
    }
    if (q.impliedVol <= 0) {
      reject('INVALID_IV');
      continue;
    }

    const hasBid = q.bid !== undefined && q.bid !== null;
    const hasAsk = q.ask !== undefined && q.ask !== null;
    if (hasBid && !isFiniteNumber(q.bid)) {
      reject('NON_FINITE_INPUT');
      continue;
    }
    if (hasAsk && !isFiniteNumber(q.ask)) {
      reject('NON_FINITE_INPUT');
      continue;
    }
    if ((hasBid && (q.bid as number) < 0) || (hasAsk && (q.ask as number) < 0)) {
      reject('NEGATIVE_QUOTE');
      continue;
    }
    if (hasBid && hasAsk && (q.bid as number) > (q.ask as number)) {
      reject('CROSSED_QUOTE');
      continue;
    }

    const hasBidIv = q.bidIv !== undefined && q.bidIv !== null;
    const hasAskIv = q.askIv !== undefined && q.askIv !== null;
    if (hasBidIv && !isFiniteNumber(q.bidIv)) {
      reject('NON_FINITE_INPUT');
      continue;
    }
    if (hasAskIv && !isFiniteNumber(q.askIv)) {
      reject('NON_FINITE_INPUT');
      continue;
    }
    if (
      (hasBidIv && (q.bidIv as number) <= 0) ||
      (hasAskIv && (q.askIv as number) <= 0)
    ) {
      reject('CROSSED_IV_QUOTE');
      continue;
    }
    if (hasBidIv && hasAskIv && (q.bidIv as number) > (q.askIv as number)) {
      reject('CROSSED_IV_QUOTE');
      continue;
    }

    const weight = q.weight === undefined ? 1 : q.weight;
    if (!isFiniteNumber(weight) || weight <= 0) {
      reject('INVALID_WEIGHT');
      continue;
    }

    const observedAtMs =
      q.observedAtMs !== undefined && q.observedAtMs !== null ? q.observedAtMs : null;
    if (observedAtMs !== null && !isFiniteNumber(observedAtMs)) {
      reject('NON_FINITE_INPUT');
      continue;
    }
    if (nowMs !== null && observedAtMs !== null) {
      if (observedAtMs > nowMs) {
        reject('FUTURE_QUOTE');
        continue;
      }
      if (maxQuoteAgeMs !== null && nowMs - observedAtMs > maxQuoteAgeMs) {
        reject('STALE_QUOTE');
        continue;
      }
    }

    const logMoneyness = Math.log(q.strike / q.forwardPrice);
    const totalVariance = q.impliedVol * q.impliedVol * q.timeToExpiryYears;
    if (!isFiniteNumber(logMoneyness) || !isFiniteNumber(totalVariance) || totalVariance <= 0) {
      reject('NON_FINITE_INPUT');
      continue;
    }

    valid.push({
      strike: q.strike,
      forwardPrice: q.forwardPrice,
      timeToExpiryYears: q.timeToExpiryYears,
      logMoneyness,
      impliedVol: q.impliedVol,
      totalVariance,
      weight,
      observedAtMs,
      ...(q.instrumentId !== undefined ? { instrumentId: q.instrumentId } : {}),
    });
  }

  valid.sort((lhs, rhs) => {
    if (lhs.logMoneyness !== rhs.logMoneyness) return lhs.logMoneyness - rhs.logMoneyness;
    if (lhs.strike !== rhs.strike) return lhs.strike - rhs.strike;
    return lhs.impliedVol - rhs.impliedVol;
  });

  return { valid, rejected };
}

function solve3x3(
  m00: number,
  m01: number,
  m02: number,
  m11: number,
  m12: number,
  m22: number,
  b0: number,
  b1: number,
  b2: number,
): [number, number, number] | null {
  const mat = [
    [m00, m01, m02, b0],
    [m01, m11, m12, b1],
    [m02, m12, m22, b2],
  ];

  for (let col = 0; col < 3; col += 1) {
    let pivotRow = col;
    let pivotAbs = Math.abs(mat[col][col]);
    for (let row = col + 1; row < 3; row += 1) {
      const cand = Math.abs(mat[row][col]);
      if (cand > pivotAbs) {
        pivotAbs = cand;
        pivotRow = row;
      }
    }
    if (pivotAbs < 1e-14 || !Number.isFinite(pivotAbs)) {
      return null;
    }
    if (pivotRow !== col) {
      const tmp = mat[col];
      mat[col] = mat[pivotRow];
      mat[pivotRow] = tmp;
    }
    const diag = mat[col][col];
    for (let row = col + 1; row < 3; row += 1) {
      const factor = mat[row][col] / diag;
      mat[row][col] = 0;
      for (let j = col + 1; j < 4; j += 1) {
        mat[row][j] -= factor * mat[col][j];
      }
    }
  }

  const x2 = mat[2][3] / mat[2][2];
  const x1 = (mat[1][3] - mat[1][2] * x2) / mat[1][1];
  const x0 = (mat[0][3] - mat[0][1] * x1 - mat[0][2] * x2) / mat[0][0];
  if (!isFiniteNumber(x0) || !isFiniteNumber(x1) || !isFiniteNumber(x2)) {
    return null;
  }
  return [x0, x1, x2];
}

function weightedSviVarianceMse(
  params: SviParameters,
  obs: readonly ValidSviObservation[],
): number {
  let num = 0;
  let den = 0;
  for (let i = 0; i < obs.length; i += 1) {
    const wFit = evaluateSviTotalVariance(params, obs[i].logMoneyness);
    if (!isFiniteNumber(wFit) || wFit < 0) return Number.POSITIVE_INFINITY;
    const err = wFit - obs[i].totalVariance;
    num += obs[i].weight * err * err;
    den += obs[i].weight;
  }
  return den > 0 ? num / den : Number.POSITIVE_INFINITY;
}

/**
 * Variable-projection inner solver: for fixed (m, sigma), solves weighted least squares
 * w_i = a + c * y_i + d * sqrt(y_i^2 + 1), where y_i = (k_i - m) / sigma,
 * c = b * rho * sigma, d = b * sigma. Projects onto the admissible cone when needed.
 */
function solveLinearInner(
  m: number,
  sigma: number,
  obs: readonly ValidSviObservation[],
): { readonly params: SviParameters; readonly mse: number } | null {
  if (!isFiniteNumber(m) || !isFiniteNumber(sigma) || sigma <= 1e-6) {
    return null;
  }

  let s11 = 0;
  let s1y = 0;
  let s1z = 0;
  let syy = 0;
  let syz = 0;
  let szz = 0;
  let s1w = 0;
  let syw = 0;
  let szw = 0;

  for (let i = 0; i < obs.length; i += 1) {
    const y = (obs[i].logMoneyness - m) / sigma;
    const z = Math.sqrt(y * y + 1);
    const w = obs[i].totalVariance;
    const wt = obs[i].weight;
    s11 += wt;
    s1y += wt * y;
    s1z += wt * z;
    syy += wt * y * y;
    syz += wt * y * z;
    szz += wt * z * z;
    s1w += wt * w;
    syw += wt * y * w;
    szw += wt * z * w;
  }

  // Tiny ridge regularization purely for numerical conditioning when points are nearly collinear.
  const ridge = 1e-12;
  const sol = solve3x3(
    s11 + ridge,
    s1y,
    s1z,
    syy + ridge,
    syz,
    szz + ridge,
    s1w,
    syw,
    szw,
  );
  if (!sol) return null;

  let [a, c, d] = sol;
  if (d < 0) {
    d = 0;
    c = 0;
    a = Math.max(0, s1w / s11);
  }
  const maxAbsC = (1 - RHO_MARGIN) * d;
  if (Math.abs(c) > maxAbsC) {
    c = c >= 0 ? maxAbsC : -maxAbsC;
  }

  const b = d / sigma;
  const rho = d > EPS ? clamp(c / d, -(1 - RHO_MARGIN), 1 - RHO_MARGIN) : 0;
  const minVarFloor = b * sigma * Math.sqrt(Math.max(0, 1 - rho * rho));
  if (a + minVarFloor < 0) {
    a = -minVarFloor;
  }

  const params: SviParameters = { a, b, rho, m, sigma };
  if (!checkSviAdmissibility(params).admissible) {
    return null;
  }

  return { params, mse: weightedSviVarianceMse(params, obs) };
}

function nelderMead(
  objective: (x: readonly number[]) => number,
  initial: readonly number[],
  steps: readonly number[],
  maxIterations: number,
  tolerance: number,
): { readonly x: number[]; readonly f: number } {
  const n = initial.length;
  const simplex: { x: number[]; f: number }[] = [];

  simplex.push({ x: [...initial], f: objective(initial) });
  for (let i = 0; i < n; i += 1) {
    const v = [...initial];
    v[i] += steps[i];
    simplex.push({ x: v, f: objective(v) });
  }

  const alpha = 1.0;
  const gamma = 2.0;
  const rho = 0.5;
  const shrink = 0.5;

  for (let iter = 0; iter < maxIterations; iter += 1) {
    simplex.sort((lhs, rhs) => lhs.f - rhs.f);
    const best = simplex[0];
    const worst = simplex[n];
    const secondWorst = simplex[n - 1];

    if (
      Number.isFinite(best.f) &&
      Number.isFinite(worst.f) &&
      Math.abs(worst.f - best.f) <= tolerance * (1 + Math.abs(best.f))
    ) {
      let maxDist = 0;
      for (let i = 1; i <= n; i += 1) {
        for (let j = 0; j < n; j += 1) {
          const dist = Math.abs(simplex[i].x[j] - best.x[j]);
          if (dist > maxDist) maxDist = dist;
        }
      }
      if (maxDist <= 1e-8) {
        break;
      }
    }

    const centroid = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        centroid[j] += simplex[i].x[j] / n;
      }
    }

    const reflected = centroid.map((cj, j) => cj + alpha * (cj - worst.x[j]));
    const fReflected = objective(reflected);

    if (fReflected >= best.f && fReflected < secondWorst.f) {
      simplex[n] = { x: reflected, f: fReflected };
      continue;
    }

    if (fReflected < best.f) {
      const expanded = centroid.map((cj, j) => cj + gamma * (reflected[j] - cj));
      const fExpanded = objective(expanded);
      simplex[n] =
        fExpanded < fReflected ? { x: expanded, f: fExpanded } : { x: reflected, f: fReflected };
      continue;
    }

    if (fReflected < worst.f) {
      const outside = centroid.map((cj, j) => cj + rho * (reflected[j] - cj));
      const fOutside = objective(outside);
      if (fOutside <= fReflected) {
        simplex[n] = { x: outside, f: fOutside };
        continue;
      }
    } else {
      const inside = centroid.map((cj, j) => cj - rho * (cj - worst.x[j]));
      const fInside = objective(inside);
      if (fInside < worst.f) {
        simplex[n] = { x: inside, f: fInside };
        continue;
      }
    }

    for (let i = 1; i <= n; i += 1) {
      const next = best.x.map((bj, j) => bj + shrink * (simplex[i].x[j] - bj));
      simplex[i] = { x: next, f: objective(next) };
    }
  }

  simplex.sort((lhs, rhs) => lhs.f - rhs.f);
  return { x: simplex[0].x, f: simplex[0].f };
}

function countDistinctMoneyness(obs: readonly ValidSviObservation[]): number {
  const unique: number[] = [];
  for (let i = 0; i < obs.length; i += 1) {
    const k = obs[i].logMoneyness;
    if (unique.length === 0 || Math.abs(k - unique[unique.length - 1]) > 1e-9) {
      unique.push(k);
    }
  }
  return unique.length;
}

function buildFallbackPoints(obs: readonly ValidSviObservation[]): SviOutputPoint[] {
  return obs.map((item) => ({
    strike: item.strike,
    logMoneyness: item.logMoneyness,
    timeToExpiryYears: item.timeToExpiryYears,
    observedImpliedVol: item.impliedVol,
    impliedVol: item.impliedVol,
    totalVariance: item.totalVariance,
    isFittedModel: false,
    isTransactionPrice: false,
    sourceLabel: 'OBSERVED_QUOTE_FALLBACK',
  }));
}

function computeFitErrors(
  params: SviParameters,
  obs: readonly ValidSviObservation[],
): { rmseIv: number; maeIv: number; rmseW: number } {
  let sqIv = 0;
  let absIv = 0;
  let sqW = 0;
  for (let i = 0; i < obs.length; i += 1) {
    const wFit = evaluateSviTotalVariance(params, obs[i].logMoneyness);
    const ivFit = wFit >= 0 ? Math.sqrt(wFit / obs[i].timeToExpiryYears) : Number.NaN;
    const errW = wFit - obs[i].totalVariance;
    const errIv = ivFit - obs[i].impliedVol;
    sqW += errW * errW;
    sqIv += errIv * errIv;
    absIv += Math.abs(errIv);
  }
  const n = obs.length;
  return {
    rmseIv: Math.sqrt(sqIv / n),
    maeIv: absIv / n,
    rmseW: Math.sqrt(sqW / n),
  };
}

function encodeUnconstrained(params: SviParameters): number[] {
  const clampedRho = clamp(params.rho, -0.99999, 0.99999);
  const minVarExcess = Math.max(
    1e-9,
    params.a + params.b * params.sigma * Math.sqrt(Math.max(0, 1 - clampedRho * clampedRho)),
  );
  return [
    Math.log(minVarExcess),
    Math.log(Math.max(1e-9, params.b)),
    Math.atanh(clampedRho),
    params.m,
    Math.log(Math.max(1e-6, params.sigma)),
  ];
}

function decodeUnconstrained(u: readonly number[]): SviParameters | null {
  if (u.length !== 5) return null;
  const logMinVar = clamp(u[0], -30, 10);
  const logB = clamp(u[1], -30, 10);
  const atanhRho = clamp(u[2], -8, 8);
  const m = clamp(u[3], -10, 10);
  const logSigma = clamp(u[4], -10, 5);

  const minVar = Math.exp(logMinVar);
  const b = Math.exp(logB);
  const rho = Math.tanh(atanhRho);
  const sigma = Math.exp(logSigma);
  if (Math.abs(rho) >= 1) return null;
  const a = minVar - b * sigma * Math.sqrt(1 - rho * rho);
  const params: SviParameters = { a, b, rho, m, sigma };
  return checkSviAdmissibility(params).admissible ? params : null;
}

export function fitSviSlice(
  quotes: readonly SviOptionQuote[],
  options?: SviFitOptions,
): SviSliceFitResult {
  const minQuotes =
    isFiniteNumber(options?.minQuotes) && options.minQuotes >= 1
      ? Math.floor(options.minQuotes)
      : DEFAULT_MIN_QUOTES;
  const maxFitRmseIv =
    isFiniteNumber(options?.maxFitRmseIv) && options.maxFitRmseIv > 0
      ? options.maxFitRmseIv
      : DEFAULT_MAX_FIT_RMSE_IV;
  const butterflyTolerance = isFiniteNumber(options?.butterflyTolerance)
    ? Math.max(0, options.butterflyTolerance)
    : DEFAULT_ARBITRAGE_TOL;
  const rejectButterflyArbitrage = options?.rejectButterflyArbitrage ?? true;
  const maxIterations =
    isFiniteNumber(options?.maxNelderMeadIterations) && options.maxNelderMeadIterations >= 20
      ? Math.floor(options.maxNelderMeadIterations)
      : 600;

  const filtered = filterValidSviObservations(quotes, {
    nowMs: options?.nowMs,
    maxQuoteAgeMs: options?.maxQuoteAgeMs,
  });
  const obs = filtered.valid;
  const distinctMoneynessCount = countDistinctMoneyness(obs);
  const timeToExpiryYears = obs.length > 0 ? obs[0].timeToExpiryYears : null;
  const forwardPrice = obs.length > 0 ? obs[0].forwardPrice : null;

  const makeFallback = (
    reasons: readonly SviFallbackReason[],
    extras?: {
      params?: SviParameters | null;
      admissibility?: SviAdmissibilityResult | null;
      butterfly?: ButterflyArbitrageResult | null;
      fitRmseIv?: number | null;
      fitMaeIv?: number | null;
      fitRmseTotalVariance?: number | null;
    },
  ): SviSliceFitResult => ({
    version: SVI_SMILE_VERSION,
    deployToLiveTerminal: false,
    status: 'FALLBACK_OBSERVED_QUOTES',
    sourceLabel: 'OBSERVED_QUOTE_FALLBACK',
    fallbackReasons: reasons,
    uncertaintyNotice: SVI_DEFAULT_UNCERTAINTY_NOTICE,
    params: extras?.params ?? null,
    admissibility: extras?.admissibility ?? null,
    butterfly: extras?.butterfly ?? null,
    timeToExpiryYears,
    forwardPrice,
    totalQuoteCount: quotes.length,
    validQuoteCount: obs.length,
    rejectedQuoteCount: filtered.rejected.length,
    rejectedQuotes: filtered.rejected,
    distinctMoneynessCount,
    fitRmseIv: extras?.fitRmseIv ?? null,
    fitMaeIv: extras?.fitMaeIv ?? null,
    fitRmseTotalVariance: extras?.fitRmseTotalVariance ?? null,
    points: buildFallbackPoints(obs),
  });

  if (obs.length < minQuotes) {
    return makeFallback(['INSUFFICIENT_QUOTES']);
  }

  if (distinctMoneynessCount < 3) {
    return makeFallback(['DEGENERATE_MONEYNESS_SPAN']);
  }

  const minK = obs[0].logMoneyness;
  const maxK = obs[obs.length - 1].logMoneyness;
  const kSpan = Math.max(0.05, maxK - minK);

  // Step 1: Deterministic 2D coarse grid search over (m, sigma) using exact linear inner solve.
  const mGridCount = 17;
  const mMin = minK - 0.5 * kSpan;
  const mMax = maxK + 0.5 * kSpan;
  const sigmaGrid = [0.02, 0.04, 0.07, 0.12, 0.2, 0.32, 0.5, 0.8];

  const seeds: { m: number; sigma: number; mse: number; params: SviParameters }[] = [];
  for (let mi = 0; mi < mGridCount; mi += 1) {
    const m = mMin + ((mMax - mMin) * mi) / (mGridCount - 1);
    for (let si = 0; si < sigmaGrid.length; si += 1) {
      const sigma = sigmaGrid[si];
      const solved = solveLinearInner(m, sigma, obs);
      if (solved && Number.isFinite(solved.mse)) {
        seeds.push({ m, sigma, mse: solved.mse, params: solved.params });
      }
    }
  }

  if (seeds.length === 0) {
    return makeFallback(['INADMISSIBLE_PARAMETERS']);
  }

  seeds.sort((lhs, rhs) => lhs.mse - rhs.mse);

  // Pick up to 4 well-separated deterministic starting candidates.
  const chosenSeeds: typeof seeds = [];
  for (let i = 0; i < seeds.length && chosenSeeds.length < 4; i += 1) {
    const cand = seeds[i];
    const tooClose = chosenSeeds.some(
      (picked) =>
        Math.abs(picked.m - cand.m) < 0.06 * kSpan &&
        Math.abs(Math.log(picked.sigma) - Math.log(cand.sigma)) < 0.35,
    );
    if (!tooClose) {
      chosenSeeds.push(cand);
    }
  }

  // Step 2: Variable-projection Nelder-Mead refinement over (m, log(sigma)).
  let bestParams: SviParameters = chosenSeeds[0].params;
  let bestMse = chosenSeeds[0].mse;

  for (let s = 0; s < chosenSeeds.length; s += 1) {
    const seed = chosenSeeds[s];
    const refined2d = nelderMead(
      (x) => {
        const m = x[0];
        const sigma = Math.exp(clamp(x[1], -8, 4));
        const res = solveLinearInner(m, sigma, obs);
        return res ? res.mse : Number.POSITIVE_INFINITY;
      },
      [seed.m, Math.log(seed.sigma)],
      [Math.max(0.05, 0.2 * kSpan), 0.35],
      Math.floor(maxIterations * 0.6),
      1e-13,
    );
    const final2d = solveLinearInner(
      refined2d.x[0],
      Math.exp(clamp(refined2d.x[1], -8, 4)),
      obs,
    );
    if (final2d && final2d.mse < bestMse) {
      bestMse = final2d.mse;
      bestParams = final2d.params;
    }
  }

  // Step 3: 5D unconstrained Nelder-Mead polish on admissible parameter manifold.
  const polish = nelderMead(
    (u) => {
      const p = decodeUnconstrained(u);
      return p ? weightedSviVarianceMse(p, obs) : Number.POSITIVE_INFINITY;
    },
    encodeUnconstrained(bestParams),
    [0.2, 0.2, 0.2, Math.max(0.03, 0.08 * kSpan), 0.2],
    maxIterations,
    1e-14,
  );
  const polishedParams = decodeUnconstrained(polish.x);
  if (polishedParams) {
    const polishedMse = weightedSviVarianceMse(polishedParams, obs);
    if (polishedMse < bestMse) {
      bestMse = polishedMse;
      bestParams = polishedParams;
    }
  }

  const admissibility = checkSviAdmissibility(bestParams);
  if (!admissibility.admissible) {
    return makeFallback(['INADMISSIBLE_PARAMETERS'], { params: bestParams, admissibility });
  }

  const { rmseIv, maeIv, rmseW } = computeFitErrors(bestParams, obs);

  const bKMin = isFiniteNumber(options?.butterflyKMin)
    ? options.butterflyKMin
    : Math.min(-1.5, minK - 0.5);
  const bKMax = isFiniteNumber(options?.butterflyKMax)
    ? options.butterflyKMax
    : Math.max(1.5, maxK + 0.5);
  const bSteps = isFiniteNumber(options?.butterflyGridSteps)
    ? Math.max(3, Math.floor(options.butterflyGridSteps))
    : DEFAULT_BUTTERFLY_GRID_STEPS;

  const butterfly = checkButterflyArbitrage(bestParams, {
    kMin: bKMin,
    kMax: bKMax,
    gridSteps: bSteps,
    tolerance: butterflyTolerance,
  });

  const fallbackReasons: SviFallbackReason[] = [];
  if (!isFiniteNumber(rmseIv) || rmseIv > maxFitRmseIv) {
    fallbackReasons.push('FIT_ERROR_TOO_WIDE');
  }
  if (rejectButterflyArbitrage && !butterfly.butterflyArbitrageFree) {
    fallbackReasons.push('BUTTERFLY_ARBITRAGE_VIOLATION');
  }

  if (fallbackReasons.length > 0) {
    return makeFallback(fallbackReasons, {
      params: bestParams,
      admissibility,
      butterfly,
      fitRmseIv: isFiniteNumber(rmseIv) ? rmseIv : null,
      fitMaeIv: isFiniteNumber(maeIv) ? maeIv : null,
      fitRmseTotalVariance: isFiniteNumber(rmseW) ? rmseW : null,
    });
  }

  const evalPoints: SviOutputPoint[] =
    options?.evalStrikes && options.evalStrikes.length > 0 && forwardPrice !== null && timeToExpiryYears !== null
      ? options.evalStrikes
          .filter((strike) => isFiniteNumber(strike) && strike > 0)
          .map((strike) => {
            const k = Math.log(strike / forwardPrice);
            const w = evaluateSviTotalVariance(bestParams, k);
            const iv = Math.sqrt(Math.max(0, w) / timeToExpiryYears);
            const matched = obs.find((o) => Math.abs(o.strike - strike) < 1e-9);
            return {
              strike,
              logMoneyness: k,
              timeToExpiryYears,
              observedImpliedVol: matched ? matched.impliedVol : null,
              impliedVol: iv,
              totalVariance: w,
              isFittedModel: true,
              isTransactionPrice: false,
              sourceLabel: 'FITTED_SVI_MODEL',
            };
          })
      : obs.map((item) => {
          const w = evaluateSviTotalVariance(bestParams, item.logMoneyness);
          const iv = Math.sqrt(Math.max(0, w) / item.timeToExpiryYears);
          return {
            strike: item.strike,
            logMoneyness: item.logMoneyness,
            timeToExpiryYears: item.timeToExpiryYears,
            observedImpliedVol: item.impliedVol,
            impliedVol: iv,
            totalVariance: w,
            isFittedModel: true,
            isTransactionPrice: false,
            sourceLabel: 'FITTED_SVI_MODEL',
          };
        });

  return {
    version: SVI_SMILE_VERSION,
    deployToLiveTerminal: false,
    status: 'FIT_COMPLETE',
    sourceLabel: 'FITTED_SVI_MODEL',
    fallbackReasons: [],
    uncertaintyNotice: SVI_DEFAULT_UNCERTAINTY_NOTICE,
    params: bestParams,
    admissibility,
    butterfly,
    timeToExpiryYears,
    forwardPrice,
    totalQuoteCount: quotes.length,
    validQuoteCount: obs.length,
    rejectedQuoteCount: filtered.rejected.length,
    rejectedQuotes: filtered.rejected,
    distinctMoneynessCount,
    fitRmseIv: rmseIv,
    fitMaeIv: maeIv,
    fitRmseTotalVariance: rmseW,
    points: evalPoints,
  };
}

export function fitSviTermStructure(
  inputs: readonly SviExpirySliceInput[],
  options?: SviTermStructureOptions,
): SviTermStructureResult {
  const calendarTolerance = isFiniteNumber(options?.calendarTolerance)
    ? Math.max(0, options.calendarTolerance)
    : DEFAULT_CALENDAR_TOL;
  const calendarKMin = isFiniteNumber(options?.calendarKMin) ? options.calendarKMin : -1.0;
  const calendarKMax = isFiniteNumber(options?.calendarKMax) ? options.calendarKMax : 1.0;
  const calendarSteps = isFiniteNumber(options?.calendarGridSteps)
    ? Math.max(3, Math.floor(options.calendarGridSteps))
    : DEFAULT_CALENDAR_GRID_STEPS;

  let invalidExpiryCount = 0;
  const validInputs: SviExpirySliceInput[] = [];
  for (let i = 0; i < inputs.length; i += 1) {
    const item = inputs[i];
    if (
      !isFiniteNumber(item.timeToExpiryYears) ||
      item.timeToExpiryYears <= 0 ||
      !isFiniteNumber(item.forwardPrice) ||
      item.forwardPrice <= 0
    ) {
      invalidExpiryCount += 1;
      continue;
    }
    validInputs.push(item);
  }

  validInputs.sort((lhs, rhs) => {
    if (lhs.timeToExpiryYears !== rhs.timeToExpiryYears) {
      return lhs.timeToExpiryYears - rhs.timeToExpiryYears;
    }
    return lhs.expiryLabel.localeCompare(rhs.expiryLabel);
  });

  let duplicateExpiryCount = 0;
  for (let i = 1; i < validInputs.length; i += 1) {
    if (Math.abs(validInputs[i].timeToExpiryYears - validInputs[i - 1].timeToExpiryYears) <= 1e-12) {
      duplicateExpiryCount += 1;
    }
  }

  const slices = validInputs.map((item) => {
    const normalizedQuotes = item.quotes.map((q) => ({
      ...q,
      timeToExpiryYears: item.timeToExpiryYears,
      forwardPrice: item.forwardPrice,
    }));
    const fit = fitSviSlice(normalizedQuotes, options);
    return {
      expiryLabel: item.expiryLabel,
      timeToExpiryYears: item.timeToExpiryYears,
      forwardPrice: item.forwardPrice,
      fit,
    };
  });

  const kGrid = buildLinearGrid(
    Math.min(calendarKMin, calendarKMax),
    Math.max(calendarKMin, calendarKMax),
    calendarSteps,
  );
  const calendarViolations: CalendarArbitrageViolation[] = [];
  let calendarCheckedPairs = 0;
  let minCalendarVarianceDiff: number | null = null;

  const fittedSlices = slices.filter((s) => s.fit.status === 'FIT_COMPLETE' && s.fit.params !== null);
  for (let i = 0; i < fittedSlices.length - 1; i += 1) {
    const shortSlice = fittedSlices[i];
    const longSlice = fittedSlices[i + 1];
    if (longSlice.timeToExpiryYears <= shortSlice.timeToExpiryYears + 1e-12) {
      continue;
    }
    calendarCheckedPairs += 1;
    const pShort = shortSlice.fit.params as SviParameters;
    const pLong = longSlice.fit.params as SviParameters;

    for (let gi = 0; gi < kGrid.length; gi += 1) {
      const k = kGrid[gi];
      const wShort = evaluateSviTotalVariance(pShort, k);
      const wLong = evaluateSviTotalVariance(pLong, k);
      const diff = wLong - wShort;
      if (minCalendarVarianceDiff === null || diff < minCalendarVarianceDiff) {
        minCalendarVarianceDiff = diff;
      }
      if (!isFiniteNumber(diff) || diff < -calendarTolerance) {
        calendarViolations.push({
          shorterExpiryLabel: shortSlice.expiryLabel,
          longerExpiryLabel: longSlice.expiryLabel,
          shorterT: shortSlice.timeToExpiryYears,
          longerT: longSlice.timeToExpiryYears,
          k,
          wShort,
          wLong,
          diff,
        });
      }
    }
  }

  let status: SviTermStructureResult['status'] = 'FALLBACK_OBSERVED_QUOTES';
  if (slices.length > 0 && fittedSlices.length === slices.length && invalidExpiryCount === 0) {
    status = 'FIT_COMPLETE';
  } else if (fittedSlices.length > 0) {
    status = 'PARTIAL_FALLBACK';
  }

  return {
    version: SVI_SMILE_VERSION,
    deployToLiveTerminal: false,
    status,
    uncertaintyNotice: SVI_DEFAULT_UNCERTAINTY_NOTICE,
    slices,
    calendarCheckedPairs,
    calendarArbitrageFree: calendarViolations.length === 0,
    minCalendarVarianceDiff,
    calendarTolerance,
    calendarViolations,
    duplicateExpiryCount,
    invalidExpiryCount,
  };
}

function interpolateLinearIv(
  sortedTrain: readonly ValidSviObservation[],
  k: number,
): { readonly iv: number; readonly extrapolated: boolean } {
  if (sortedTrain.length === 0) {
    return { iv: Number.NaN, extrapolated: true };
  }
  if (k <= sortedTrain[0].logMoneyness) {
    return { iv: sortedTrain[0].impliedVol, extrapolated: k < sortedTrain[0].logMoneyness };
  }
  const last = sortedTrain[sortedTrain.length - 1];
  if (k >= last.logMoneyness) {
    return { iv: last.impliedVol, extrapolated: k > last.logMoneyness };
  }
  for (let i = 0; i < sortedTrain.length - 1; i += 1) {
    const left = sortedTrain[i];
    const right = sortedTrain[i + 1];
    if (k >= left.logMoneyness && k <= right.logMoneyness) {
      const span = right.logMoneyness - left.logMoneyness;
      if (span <= EPS) {
        return { iv: 0.5 * (left.impliedVol + right.impliedVol), extrapolated: false };
      }
      const weight = (k - left.logMoneyness) / span;
      return {
        iv: left.impliedVol + weight * (right.impliedVol - left.impliedVol),
        extrapolated: false,
      };
    }
  }
  return { iv: last.impliedVol, extrapolated: true };
}

function computeEndpointSkew(points: readonly { k: number; iv: number }[]): number | null {
  if (points.length < 2) return null;
  const low = points[0];
  const high = points[points.length - 1];
  const dk = high.k - low.k;
  if (!isFiniteNumber(dk) || Math.abs(dk) <= EPS) return null;
  return (high.iv - low.iv) / dk;
}

export function evaluateSviHeldOut(
  trainQuotes: readonly SviOptionQuote[],
  heldOutQuotes: readonly SviOptionQuote[],
  options?: SviFitOptions,
): SviHeldOutEvaluation {
  const trainFiltered = filterValidSviObservations(trainQuotes, {
    nowMs: options?.nowMs,
    maxQuoteAgeMs: options?.maxQuoteAgeMs,
  });
  const heldFiltered = filterValidSviObservations(heldOutQuotes, {
    nowMs: options?.nowMs,
    maxQuoteAgeMs: options?.maxQuoteAgeMs,
  });
  const fit = fitSviSlice(trainQuotes, options);

  if (heldFiltered.valid.length === 0) {
    return {
      version: SVI_SMILE_VERSION,
      deployToLiveTerminal: false,
      status: fit.status,
      sourceLabel: fit.sourceLabel,
      trainQuoteCount: trainFiltered.valid.length,
      heldOutQuoteCount: 0,
      sviIvRmse: null,
      linearIvRmse: null,
      sviIvMae: null,
      linearIvMae: null,
      sviBeatsLinearRmse: false,
      observedSkew: null,
      sviSkew: null,
      linearSkew: null,
      sviSkewAbsError: null,
      linearSkewAbsError: null,
      extrapolatedLinearCount: 0,
      fit,
      predictions: [],
    };
  }

  let sviSq = 0;
  let linSq = 0;
  let sviAbs = 0;
  let linAbs = 0;
  let extrapolatedLinearCount = 0;
  const predictions: HeldOutPredictionPoint[] = [];

  for (let i = 0; i < heldFiltered.valid.length; i += 1) {
    const obs = heldFiltered.valid[i];
    const lin = interpolateLinearIv(trainFiltered.valid, obs.logMoneyness);
    if (lin.extrapolated) extrapolatedLinearCount += 1;

    const sviIv =
      fit.status === 'FIT_COMPLETE' && fit.params !== null
        ? evaluateSviImpliedVol(fit.params, obs.logMoneyness, obs.timeToExpiryYears)
        : lin.iv;

    const eSvi = sviIv - obs.impliedVol;
    const eLin = lin.iv - obs.impliedVol;
    sviSq += eSvi * eSvi;
    linSq += eLin * eLin;
    sviAbs += Math.abs(eSvi);
    linAbs += Math.abs(eLin);

    predictions.push({
      strike: obs.strike,
      logMoneyness: obs.logMoneyness,
      observedIv: obs.impliedVol,
      sviIv,
      linearIv: lin.iv,
      extrapolatedLinear: lin.extrapolated,
      isFittedModel: fit.status === 'FIT_COMPLETE',
      isTransactionPrice: false,
      sourceLabel: fit.sourceLabel,
    });
  }

  const n = heldFiltered.valid.length;
  const sviIvRmse = Math.sqrt(sviSq / n);
  const linearIvRmse = Math.sqrt(linSq / n);
  const sviIvMae = sviAbs / n;
  const linearIvMae = linAbs / n;

  const observedSkew = computeEndpointSkew(
    predictions.map((p) => ({ k: p.logMoneyness, iv: p.observedIv })),
  );
  const sviSkew = computeEndpointSkew(
    predictions.map((p) => ({ k: p.logMoneyness, iv: p.sviIv })),
  );
  const linearSkew = computeEndpointSkew(
    predictions.map((p) => ({ k: p.logMoneyness, iv: p.linearIv })),
  );

  return {
    version: SVI_SMILE_VERSION,
    deployToLiveTerminal: false,
    status: fit.status,
    sourceLabel: fit.sourceLabel,
    trainQuoteCount: trainFiltered.valid.length,
    heldOutQuoteCount: n,
    sviIvRmse,
    linearIvRmse,
    sviIvMae,
    linearIvMae,
    sviBeatsLinearRmse: fit.status === 'FIT_COMPLETE' && sviIvRmse < linearIvRmse,
    observedSkew,
    sviSkew,
    linearSkew,
    sviSkewAbsError:
      observedSkew !== null && sviSkew !== null ? Math.abs(sviSkew - observedSkew) : null,
    linearSkewAbsError:
      observedSkew !== null && linearSkew !== null ? Math.abs(linearSkew - observedSkew) : null,
    extrapolatedLinearCount,
    fit,
    predictions,
  };
}
