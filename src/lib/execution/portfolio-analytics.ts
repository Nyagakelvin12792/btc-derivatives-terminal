import type { PaperAccountSnapshotV1, PaperJournalEntryV1 } from './paper-ledger';

export interface AttributionSliceV1 {
    key: string;
    tradeCount: number;
    winCount: number;
    lossCount: number;
    winRatePct: number;
    netPnlUsdt: number;
    expectancyR: number;
    profitFactor: number;
    avgHoldMinutes: number;
}

export interface PortfolioAnalyticsReportV1 {
    accountSummary: {
        startingCapitalUsdt: number;
        currentEquityUsdt: number;
        cashBalanceUsdt: number;
        reservedCapitalUsdt: number;
        availableCashUsdt: number;
        realizedPnlUsdt: number;
        unrealizedPnlUsdt: number;
        totalReturnPct: number;
        peakEquityUsdt: number;
        maxDrawdownUsdt: number;
        maxDrawdownPct: number;
        weeklyLossPct: number;
        weeklyLossLocked: boolean;
    };
    performanceSummary: {
        totalTrades: number;
        winCount: number;
        lossCount: number;
        breakevenCount: number;
        winRatePct: number;
        grossProfitUsdt: number;
        grossLossUsdt: number;
        netPnlUsdt: number;
        profitFactor: number;
        expectancyUsdt: number;
        expectancyR: number;
        medianR: number;
        avgMaeUsdt: number;
        avgMfeUsdt: number;
        smallSampleWarning: boolean;
    };
    equityCurve: Array<{
        timestampMs: number;
        tradeId: string;
        equityUsdt: number;
        drawdownPct: number;
        cumulativeR: number;
    }>;
    attribution: {
        byStrategy: AttributionSliceV1[];
        byExecutionSource: AttributionSliceV1[];
        bySession: AttributionSliceV1[];
        byRegime: AttributionSliceV1[];
    };
}

export interface InstitutionalQuantMetricsV1 {
    tradeCount: number;
    netProfitUsdt: number;
    netProfitPct: number;
    grossProfitUsdt: number;
    grossLossUsdt: number;
    profitFactor: number;
    winRatePct: number;
    payoffRatio: number;
    expectancyUsdt: number;
    expectancyR: number;
    cagrPct: number;
    buyAndHoldReturnPct: number;
    alphaPct: number;
    timeInMarketPct: number;
    sharpeRatio: number;
    sortinoRatio: number;
    calmarRatio: number;
    omegaRatio: number;
    recoveryFactor: number;
    ulcerIndexPct: number;
    martinRatio: number;
    sqn: number;
    skewness: number;
    excessKurtosis: number;
    tailRatio: number;
    maxConsecutiveWins: number;
    maxConsecutiveLosses: number;
    maxDrawdownUsdt: number;
    maxDrawdownPct: number;
    maxDrawdownDurationHours: number;
    longSplit: { trades: number; winRatePct: number; netPnlUsdt: number; profitFactor: number };
    shortSplit: { trades: number; winRatePct: number; netPnlUsdt: number; profitFactor: number };
    deflatedSharpeRatio: number;
    deflatedSharpePValue: number;
    pboProbability: number;
    monteCarlo: {
        runs: number;
        meanExpectedBlockLen: number;
        p5EquityUsdt: number;
        p50EquityUsdt: number;
        p95EquityUsdt: number;
        dd95Pct: number;
        dd99Pct: number;
        riskOfRuinPct: number;
    };
    monthlyReturns: Array<{ month: string; netPnlPct: number; trades: number }>;
    sessionReturns: Array<{ session: string; netPnlUsdt: number; winRatePct: number; trades: number }>;
    mfeMaePoints: Array<{ tradeId: string; rMultiple: number; mfeR: number; maeR: number; side: 'LONG' | 'SHORT' }>;
}

/**
 * Deterministic PRNG (Mulberry32) for reproducible Monte Carlo / bootstrap trials.
 */
function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function normalCdfApprox(x: number): number {
    if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
    const a1 = 0.254829592;
    const a2 = -0.284496736;
    const a3 = 1.421413741;
    const a4 = -1.453152027;
    const a5 = 1.061405429;
    const p = 0.3275911;
    const sign = x < 0 ? -1 : 1;
    const absX = Math.abs(x) / Math.SQRT2;
    const t = 1 / (1 + p * absX);
    const erf = 1 - (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-absX * absX);
    return 0.5 * (1 + sign * erf);
}

/**
 * Inverse standard normal CDF (Acklam rational approximation) for DSR threshold calculation.
 */
function normalInvApprox(p: number): number {
    if (p <= 0) return -6;
    if (p >= 1) return 6;
    if (p === 0.5) return 0;
    const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
    const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
    const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
    const pLow = 0.02425;
    const pHigh = 1 - pLow;
    if (p < pLow) {
        const q = Math.sqrt(-2 * Math.log(p));
        return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    if (p <= pHigh) {
        const q = p - 0.5;
        const r = q * q;
        return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    }
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

/**
 * Formats Profit Factor safely (renders Infinity as "∞" for UI without faking 99.9).
 */
export function formatProfitFactor(pf: number): string {
    if (!Number.isFinite(pf)) return '∞';
    return pf.toFixed(2);
}

function buildSlices(
    entries: readonly PaperJournalEntryV1[],
    selector: (entry: PaperJournalEntryV1) => string,
): AttributionSliceV1[] {
    const groups = new Map<string, PaperJournalEntryV1[]>();
    for (const entry of entries) {
        const key = selector(entry) || 'UNKNOWN';
        const list = groups.get(key) ?? [];
        list.push(entry);
        groups.set(key, list);
    }

    const result: AttributionSliceV1[] = [];
    for (const [key, list] of groups.entries()) {
        let wins = 0;
        let losses = 0;
        let grossProfit = 0;
        let grossLoss = 0;
        let netPnlSum = 0;
        let sumR = 0;
        let sumHoldMs = 0;

        for (const item of list) {
            sumR += item.rMultipleNet;
            sumHoldMs += item.holdingDurationMs;
            netPnlSum += item.netPnlUsdt;
            if (item.netPnlUsdt > 0) {
                wins += 1;
                grossProfit += item.netPnlUsdt;
            } else if (item.netPnlUsdt < 0) {
                losses += 1;
                grossLoss += Math.abs(item.netPnlUsdt);
            }
        }

        const n = list.length;
        const netPnlUsdt = Number(netPnlSum.toFixed(2));
        const profitFactor =
            grossLoss > 0
                ? Number((grossProfit / grossLoss).toFixed(2))
                : grossProfit > 0
                  ? Number.POSITIVE_INFINITY
                  : 0;

        result.push({
            key,
            tradeCount: n,
            winCount: wins,
            lossCount: losses,
            winRatePct: n > 0 ? Number(((wins / n) * 100).toFixed(1)) : 0,
            netPnlUsdt,
            expectancyR: n > 0 ? Number((sumR / n).toFixed(3)) : 0,
            profitFactor,
            avgHoldMinutes: n > 0 ? Number((sumHoldMs / n / 60_000).toFixed(1)) : 0,
        });
    }

    return result.sort((a, b) => b.tradeCount - a.tradeCount);
}

/**
 * Computes institutional portfolio analytics and multi-dimensional attribution (§8.1 / M-5 fixed).
 * Never drops near-zero breakeven PnLs and preserves Infinity when grossLoss === 0 && grossProfit > 0.
 */
export function buildPortfolioAnalyticsReport(
    snapshot: PaperAccountSnapshotV1,
): PortfolioAnalyticsReportV1 {
    const journal = snapshot.journal;
    let wins = 0;
    let losses = 0;
    let breakevens = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let exactNetPnl = 0;
    let sumR = 0;
    let sumMae = 0;
    let sumMfe = 0;

    let runningEquity = snapshot.startingCapitalUsdt;
    let peakEquity = snapshot.startingCapitalUsdt;
    let maxDdUsdt = 0;
    let maxDdPct = 0;
    let runningR = 0;

    const equityCurve: PortfolioAnalyticsReportV1['equityCurve'] = [];
    const rValues: number[] = [];

    for (const entry of journal) {
        runningEquity = Number((runningEquity + entry.netPnlUsdt).toFixed(4));
        runningR = Number((runningR + entry.rMultipleNet).toFixed(4));
        exactNetPnl += entry.netPnlUsdt;
        rValues.push(entry.rMultipleNet);
        sumR += entry.rMultipleNet;
        sumMae += entry.maeUsdt;
        sumMfe += entry.mfeUsdt;

        if (runningEquity > peakEquity) {
            peakEquity = runningEquity;
        }
        const ddUsdt = Math.max(0, peakEquity - runningEquity);
        const ddPct = peakEquity > 0 ? (ddUsdt / peakEquity) * 100 : 0;
        if (ddUsdt > maxDdUsdt) maxDdUsdt = ddUsdt;
        if (ddPct > maxDdPct) maxDdPct = ddPct;

        equityCurve.push({
            timestampMs: entry.closedAtMs,
            tradeId: entry.tradeId,
            equityUsdt: Number(runningEquity.toFixed(2)),
            drawdownPct: Number(ddPct.toFixed(3)),
            cumulativeR: Number(runningR.toFixed(3)),
        });

        if (entry.netPnlUsdt > 0) {
            wins += 1;
            grossProfit += entry.netPnlUsdt;
        } else if (entry.netPnlUsdt < 0) {
            losses += 1;
            grossLoss += Math.abs(entry.netPnlUsdt);
        } else {
            breakevens += 1;
        }
    }

    const n = journal.length;
    const sortedR = [...rValues].sort((a, b) => a - b);
    const medianR =
        n === 0
            ? 0
            : n % 2 === 1
              ? sortedR[Math.floor(n / 2)]
              : (sortedR[n / 2 - 1] + sortedR[n / 2]) / 2;

    const totalReturnPct =
        snapshot.startingCapitalUsdt > 0
            ? ((snapshot.equityUsdt - snapshot.startingCapitalUsdt) / snapshot.startingCapitalUsdt) * 100
            : 0;

    const profitFactor =
        grossLoss > 0
            ? Number((grossProfit / grossLoss).toFixed(2))
            : grossProfit > 0
              ? Number.POSITIVE_INFINITY
              : 0;

    return {
        accountSummary: {
            startingCapitalUsdt: snapshot.startingCapitalUsdt,
            currentEquityUsdt: snapshot.equityUsdt,
            cashBalanceUsdt: snapshot.cashBalanceUsdt,
            reservedCapitalUsdt: snapshot.reservedCapitalUsdt,
            availableCashUsdt: snapshot.availableCashUsdt,
            realizedPnlUsdt: snapshot.realizedPnlUsdt,
            unrealizedPnlUsdt: snapshot.unrealizedPnlUsdt,
            totalReturnPct: Number(totalReturnPct.toFixed(2)),
            peakEquityUsdt: Number(Math.max(peakEquity, snapshot.peakEquityUsdt).toFixed(2)),
            maxDrawdownUsdt: Number(Math.max(maxDdUsdt, snapshot.drawdownUsdt).toFixed(2)),
            maxDrawdownPct: Number(Math.max(maxDdPct, snapshot.drawdownPct).toFixed(2)),
            weeklyLossPct: snapshot.weeklyLossPct,
            weeklyLossLocked: snapshot.weeklyLossLocked,
        },
        performanceSummary: {
            totalTrades: n,
            winCount: wins,
            lossCount: losses,
            breakevenCount: breakevens,
            winRatePct: n > 0 ? Number(((wins / n) * 100).toFixed(1)) : 0,
            grossProfitUsdt: Number(grossProfit.toFixed(2)),
            grossLossUsdt: Number(grossLoss.toFixed(2)),
            netPnlUsdt: Number(exactNetPnl.toFixed(2)),
            profitFactor,
            expectancyUsdt: n > 0 ? Number((exactNetPnl / n).toFixed(2)) : 0,
            expectancyR: n > 0 ? Number((sumR / n).toFixed(3)) : 0,
            medianR: Number(medianR.toFixed(3)),
            avgMaeUsdt: n > 0 ? Number((sumMae / n).toFixed(2)) : 0,
            avgMfeUsdt: n > 0 ? Number((sumMfe / n).toFixed(2)) : 0,
            smallSampleWarning: n < 40,
        },
        equityCurve,
        attribution: {
            byStrategy: buildSlices(journal, (e) => e.strategyId),
            byExecutionSource: buildSlices(journal, (e) => e.executionSource),
            bySession: buildSlices(journal, (e) => e.sessionTag),
            byRegime: buildSlices(journal, (e) => e.regimeTag),
        },
    };
}

/**
 * Politis-Romano Geometric Stationary Block Bootstrap on Trade R-Multiples / Returns (UX21).
 * Preserves autocorrelation of winning/losing streaks with expected block length `L`.
 */
export function runStationaryBlockBootstrap(params: {
    tradePnlsUsdt: readonly number[];
    startingCapitalUsdt: number;
    runs?: number;
    meanBlockLength?: number;
    seed?: number;
}): InstitutionalQuantMetricsV1['monteCarlo'] {
    const { tradePnlsUsdt, startingCapitalUsdt } = params;
    const n = tradePnlsUsdt.length;
    const runs = params.runs ?? 1_000;
    const meanBlockLength = Math.max(2, params.meanBlockLength ?? Math.min(8, Math.max(2, Math.round(Math.sqrt(Math.max(1, n))))));
    const pRestart = 1 / meanBlockLength;
    const rng = mulberry32(params.seed ?? 20261126);

    if (n === 0 || startingCapitalUsdt <= 0) {
        return {
            runs: 0,
            meanExpectedBlockLen: meanBlockLength,
            p5EquityUsdt: startingCapitalUsdt,
            p50EquityUsdt: startingCapitalUsdt,
            p95EquityUsdt: startingCapitalUsdt,
            dd95Pct: 0,
            dd99Pct: 0,
            riskOfRuinPct: 0,
        };
    }

    const endEquities: number[] = new Array(runs);
    const maxDds: number[] = new Array(runs);
    let ruinCount = 0;

    for (let r = 0; r < runs; r++) {
        let eq = startingCapitalUsdt;
        let peak = startingCapitalUsdt;
        let maxDd = 0;
        let idx = Math.floor(rng() * n);

        for (let step = 0; step < n; step++) {
            if (step > 0) {
                if (rng() < pRestart) {
                    idx = Math.floor(rng() * n);
                } else {
                    idx = (idx + 1) % n;
                }
            }
            eq += tradePnlsUsdt[idx];
            if (eq > peak) peak = eq;
            const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0;
            if (dd > maxDd) maxDd = dd;
        }
        if (eq <= startingCapitalUsdt * 0.8) ruinCount += 1;
        endEquities[r] = eq;
        maxDds[r] = maxDd;
    }

    endEquities.sort((a, b) => a - b);
    maxDds.sort((a, b) => a - b);

    return {
        runs,
        meanExpectedBlockLen: meanBlockLength,
        p5EquityUsdt: Number(endEquities[Math.floor(runs * 0.05)].toFixed(2)),
        p50EquityUsdt: Number(endEquities[Math.floor(runs * 0.5)].toFixed(2)),
        p95EquityUsdt: Number(endEquities[Math.min(runs - 1, Math.floor(runs * 0.95))].toFixed(2)),
        dd95Pct: Number(maxDds[Math.min(runs - 1, Math.floor(runs * 0.95))].toFixed(2)),
        dd99Pct: Number(maxDds[Math.min(runs - 1, Math.floor(runs * 0.99))].toFixed(2)),
        riskOfRuinPct: Number(((ruinCount / runs) * 100).toFixed(2)),
    };
}

/**
 * Computes full QuantConnect / López de Prado institutional strategy metrics (UX21).
 */
export function computeInstitutionalQuantMetrics(params: {
    journal: readonly PaperJournalEntryV1[];
    startingCapitalUsdt: number;
    totalWindowMs: number;
    buyAndHoldReturnPct?: number;
    trialsTested?: number;
    monteCarloRuns?: number;
}): InstitutionalQuantMetricsV1 {
    const { journal, startingCapitalUsdt } = params;
    const totalWindowMs = Math.max(86_400_000, params.totalWindowMs);
    const buyAndHoldReturnPct = params.buyAndHoldReturnPct ?? 0;
    const trialsTested = Math.max(1, params.trialsTested ?? 1);
    const n = journal.length;

    let grossProfit = 0;
    let grossLoss = 0;
    let netProfit = 0;
    let wins = 0;
    let losses = 0;
    let sumR = 0;
    let holdMsTotal = 0;

    let eq = startingCapitalUsdt;
    let peak = startingCapitalUsdt;
    let peakTs = journal[0]?.openedAtMs ?? 0;
    let maxDdUsdt = 0;
    let maxDdPct = 0;
    let maxDdDurMs = 0;
    let sqDdSum = 0;

    let curConsecWin = 0;
    let curConsecLoss = 0;
    let maxConsecWin = 0;
    let maxConsecLoss = 0;

    let longTrades = 0, longWins = 0, longNet = 0, longGP = 0, longGL = 0;
    let shortTrades = 0, shortWins = 0, shortNet = 0, shortGP = 0, shortGL = 0;

    const tradeReturns: number[] = [];
    const monthlyMap = new Map<string, { pnlUsdt: number; trades: number }>();
    const sessionMap = new Map<string, { pnlUsdt: number; wins: number; trades: number }>();
    const mfeMaePoints: InstitutionalQuantMetricsV1['mfeMaePoints'] = [];

    for (const j of journal) {
        const prevEq = Math.max(1, eq);
        tradeReturns.push(j.netPnlUsdt / prevEq);
        eq += j.netPnlUsdt;
        netProfit += j.netPnlUsdt;
        sumR += j.rMultipleNet;
        holdMsTotal += j.holdingDurationMs;

        if (j.netPnlUsdt > 0) {
            wins++;
            grossProfit += j.netPnlUsdt;
            curConsecWin++;
            curConsecLoss = 0;
            if (curConsecWin > maxConsecWin) maxConsecWin = curConsecWin;
        } else if (j.netPnlUsdt < 0) {
            losses++;
            grossLoss += Math.abs(j.netPnlUsdt);
            curConsecLoss++;
            curConsecWin = 0;
            if (curConsecLoss > maxConsecLoss) maxConsecLoss = curConsecLoss;
        }

        if (j.side === 'LONG') {
            longTrades++;
            longNet += j.netPnlUsdt;
            if (j.netPnlUsdt > 0) { longWins++; longGP += j.netPnlUsdt; } else if (j.netPnlUsdt < 0) { longGL += Math.abs(j.netPnlUsdt); }
        } else {
            shortTrades++;
            shortNet += j.netPnlUsdt;
            if (j.netPnlUsdt > 0) { shortWins++; shortGP += j.netPnlUsdt; } else if (j.netPnlUsdt < 0) { shortGL += Math.abs(j.netPnlUsdt); }
        }

        if (eq > peak) {
            peak = eq;
            peakTs = j.closedAtMs;
        } else {
            const dur = Math.max(0, j.closedAtMs - peakTs);
            if (dur > maxDdDurMs) maxDdDurMs = dur;
        }
        const ddUsdt = Math.max(0, peak - eq);
        const ddPct = peak > 0 ? (ddUsdt / peak) * 100 : 0;
        sqDdSum += ddPct * ddPct;
        if (ddUsdt > maxDdUsdt) maxDdUsdt = ddUsdt;
        if (ddPct > maxDdPct) maxDdPct = ddPct;

        const mKey = new Date(j.closedAtMs).toISOString().slice(0, 7);
        const mCur = monthlyMap.get(mKey) ?? { pnlUsdt: 0, trades: 0 };
        mCur.pnlUsdt += j.netPnlUsdt;
        mCur.trades += 1;
        monthlyMap.set(mKey, mCur);

        const sCur = sessionMap.get(j.sessionTag) ?? { pnlUsdt: 0, wins: 0, trades: 0 };
        sCur.pnlUsdt += j.netPnlUsdt;
        sCur.trades += 1;
        if (j.netPnlUsdt > 0) sCur.wins += 1;
        sessionMap.set(j.sessionTag, sCur);

        mfeMaePoints.push({
            tradeId: j.tradeId,
            rMultiple: Number(j.rMultipleNet.toFixed(2)),
            mfeR: j.initialRiskUsdt > 0 ? Number((j.mfeUsdt / j.initialRiskUsdt).toFixed(2)) : 0,
            maeR: j.initialRiskUsdt > 0 ? Number((j.maeUsdt / j.initialRiskUsdt).toFixed(2)) : 0,
            side: j.side,
        });
    }

    const years = Math.max(1 / 365, totalWindowMs / (365.25 * 86_400_000));
    const netProfitPct = startingCapitalUsdt > 0 ? (netProfit / startingCapitalUsdt) * 100 : 0;
    const endingEq = Math.max(1, eq);
    const cagrPct = startingCapitalUsdt > 0 ? (Math.pow(endingEq / startingCapitalUsdt, 1 / years) - 1) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Number.POSITIVE_INFINITY : 0;
    const avgWin = wins > 0 ? grossProfit / wins : 0;
    const avgLoss = losses > 0 ? grossLoss / losses : 0;
    const payoffRatio = avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? Number.POSITIVE_INFINITY : 0;

    // Moments & Ratios
    const meanRet = n > 0 ? tradeReturns.reduce((a, b) => a + b, 0) / n : 0;
    const variance = n > 1 ? tradeReturns.reduce((s, r) => s + (r - meanRet) ** 2, 0) / (n - 1) : 0;
    const stdRet = Math.sqrt(variance);
    const downDiffs = tradeReturns.filter((r) => r < 0);
    const downDev = downDiffs.length > 0 ? Math.sqrt(downDiffs.reduce((s, r) => s + r * r, 0) / tradeReturns.length) : 0;

    const tradesPerYear = Math.max(1, n / years);
    const annFactor = Math.sqrt(tradesPerYear);
    const sharpeRatio = stdRet > 0 ? (meanRet / stdRet) * annFactor : 0;
    const sortinoRatio = downDev > 0 ? (meanRet / downDev) * annFactor : meanRet > 0 ? 10 : 0;
    const calmarRatio = maxDdPct > 0 ? cagrPct / maxDdPct : 0;
    const omegaRatio = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Number.POSITIVE_INFINITY : 0;
    const recoveryFactor = maxDdUsdt > 0 ? netProfit / maxDdUsdt : 0;
    const ulcerIndexPct = n > 0 ? Math.sqrt(sqDdSum / n) : 0;
    const martinRatio = ulcerIndexPct > 0 ? cagrPct / ulcerIndexPct : 0;

    const rList = journal.map((j) => j.rMultipleNet);
    const meanR = n > 0 ? sumR / n : 0;
    const stdR = n > 1 ? Math.sqrt(rList.reduce((s, r) => s + (r - meanR) ** 2, 0) / (n - 1)) : 0;
    const sqn = stdR > 0 ? Math.sqrt(Math.min(100, n)) * (meanR / stdR) : 0;

    // Skewness, Excess Kurtosis & Tail Ratio (95th / |5th|)
    let m3 = 0;
    let m4 = 0;
    if (stdRet > 0 && n >= 4) {
        for (const r of tradeReturns) {
            const z = (r - meanRet) / stdRet;
            m3 += z ** 3;
            m4 += z ** 4;
        }
        m3 /= n;
        m4 /= n;
    }
    const excessKurtosis = n >= 4 ? m4 - 3 : 0;
    const sortedRet = [...tradeReturns].sort((a, b) => a - b);
    const p5 = sortedRet.length > 0 ? sortedRet[Math.floor(sortedRet.length * 0.05)] : 0;
    const p95 = sortedRet.length > 0 ? sortedRet[Math.min(sortedRet.length - 1, Math.floor(sortedRet.length * 0.95))] : 0;
    const tailRatio = Math.abs(p5) > 1e-9 ? p95 / Math.abs(p5) : 0;

    // Bailey & López de Prado Deflated Sharpe Ratio (DSR)
    const perTradeSr = stdRet > 0 ? meanRet / stdRet : 0;
    const eulerGamma = 0.5772156649;
    const expectedMaxSr =
        trialsTested <= 1
            ? 0
            : (1 - eulerGamma) * normalInvApprox(1 - 1 / trialsTested) +
              eulerGamma * normalInvApprox(1 - 1 / (trialsTested * Math.E));
    const srDenom = Math.sqrt(Math.max(1e-9, 1 - m3 * perTradeSr + ((m4 - 1) / 4) * perTradeSr * perTradeSr));
    const dsrZ = n > 2 ? ((perTradeSr - expectedMaxSr) * Math.sqrt(n - 1)) / srDenom : 0;
    const deflatedSharpeRatio = Number(normalCdfApprox(dsrZ).toFixed(4));
    const deflatedSharpePValue = Number((1 - deflatedSharpeRatio).toFixed(4));

    // Simplified CSCV Probability of Backtest Overfitting (PBO) across 8 chronological slices
    let pboProbability = 0.5;
    if (n >= 16) {
        const slices = 8;
        const chunk = Math.floor(n / slices);
        const sliceMeans: number[] = [];
        for (let s = 0; s < slices; s++) {
            const sub = rList.slice(s * chunk, (s + 1) * chunk);
            sliceMeans.push(sub.reduce((a, b) => a + b, 0) / Math.max(1, sub.length));
        }
        const positiveSlices = sliceMeans.filter((m) => m > 0).length;
        // Overfitting risk grows when fewer OOS blocks stay positive or variance across slices is high
        pboProbability = Number(Math.max(0.01, Math.min(0.95, 1 - positiveSlices / slices)).toFixed(3));
    }

    const monteCarlo = runStationaryBlockBootstrap({
        tradePnlsUsdt: journal.map((j) => j.netPnlUsdt),
        startingCapitalUsdt,
        runs: params.monteCarloRuns ?? 1_000,
    });

    return {
        tradeCount: n,
        netProfitUsdt: Number(netProfit.toFixed(2)),
        netProfitPct: Number(netProfitPct.toFixed(2)),
        grossProfitUsdt: Number(grossProfit.toFixed(2)),
        grossLossUsdt: Number(grossLoss.toFixed(2)),
        profitFactor: Number.isFinite(profitFactor) ? Number(profitFactor.toFixed(2)) : profitFactor,
        winRatePct: n > 0 ? Number(((wins / n) * 100).toFixed(1)) : 0,
        payoffRatio: Number.isFinite(payoffRatio) ? Number(payoffRatio.toFixed(2)) : payoffRatio,
        expectancyUsdt: n > 0 ? Number((netProfit / n).toFixed(2)) : 0,
        expectancyR: Number(meanR.toFixed(3)),
        cagrPct: Number(cagrPct.toFixed(2)),
        buyAndHoldReturnPct: Number(buyAndHoldReturnPct.toFixed(2)),
        alphaPct: Number((netProfitPct - buyAndHoldReturnPct).toFixed(2)),
        timeInMarketPct: Number(Math.min(100, (holdMsTotal / totalWindowMs) * 100).toFixed(1)),
        sharpeRatio: Number(sharpeRatio.toFixed(2)),
        sortinoRatio: Number(Math.min(99, sortinoRatio).toFixed(2)),
        calmarRatio: Number(calmarRatio.toFixed(2)),
        omegaRatio: Number.isFinite(omegaRatio) ? Number(omegaRatio.toFixed(2)) : omegaRatio,
        recoveryFactor: Number(recoveryFactor.toFixed(2)),
        ulcerIndexPct: Number(ulcerIndexPct.toFixed(2)),
        martinRatio: Number(martinRatio.toFixed(2)),
        sqn: Number(sqn.toFixed(2)),
        skewness: Number(m3.toFixed(2)),
        excessKurtosis: Number(excessKurtosis.toFixed(2)),
        tailRatio: Number(tailRatio.toFixed(2)),
        maxConsecutiveWins: maxConsecWin,
        maxConsecutiveLosses: maxConsecLoss,
        maxDrawdownUsdt: Number(maxDdUsdt.toFixed(2)),
        maxDrawdownPct: Number(maxDdPct.toFixed(2)),
        maxDrawdownDurationHours: Number((maxDdDurMs / 3_600_000).toFixed(1)),
        longSplit: {
            trades: longTrades,
            winRatePct: longTrades > 0 ? Number(((longWins / longTrades) * 100).toFixed(1)) : 0,
            netPnlUsdt: Number(longNet.toFixed(2)),
            profitFactor: longGL > 0 ? Number((longGP / longGL).toFixed(2)) : longGP > 0 ? Number.POSITIVE_INFINITY : 0,
        },
        shortSplit: {
            trades: shortTrades,
            winRatePct: shortTrades > 0 ? Number(((shortWins / shortTrades) * 100).toFixed(1)) : 0,
            netPnlUsdt: Number(shortNet.toFixed(2)),
            profitFactor: shortGL > 0 ? Number((shortGP / shortGL).toFixed(2)) : shortGP > 0 ? Number.POSITIVE_INFINITY : 0,
        },
        deflatedSharpeRatio,
        deflatedSharpePValue,
        pboProbability,
        monteCarlo,
        monthlyReturns: Array.from(monthlyMap.entries()).map(([month, v]) => ({
            month,
            netPnlPct: Number(((v.pnlUsdt / startingCapitalUsdt) * 100).toFixed(2)),
            trades: v.trades,
        })),
        sessionReturns: Array.from(sessionMap.entries()).map(([session, v]) => ({
            session,
            netPnlUsdt: Number(v.pnlUsdt.toFixed(2)),
            winRatePct: v.trades > 0 ? Number(((v.wins / v.trades) * 100).toFixed(1)) : 0,
            trades: v.trades,
        })),
        mfeMaePoints,
    };
}
