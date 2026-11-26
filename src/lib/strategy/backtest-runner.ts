import {
    computeInstitutionalQuantMetrics,
    type InstitutionalQuantMetricsV1,
} from '../execution/portfolio-analytics';
import {
    DEFAULT_PAPER_FEE_SCHEDULE,
    PaperAccountLedger,
    type PaperAccountSnapshotV1,
    type PaperFeeSchedule,
    type PaperJournalEntryV1,
} from '../execution/paper-ledger';
import {
    calculateBarApproximatedVolumeProfile,
    calculateVolumeProfileLevels,
} from '../indicators/volume-profile';
import { assembleCognitivePacket } from './cognitive-packet';
import { evaluateAmtGexSvafUnified } from './amt-gex-svaf';
import {
    evaluateNyValueRetestV1,
    type NyValueRetestBar5m,
    type NyValueRetestSignalResult,
} from './ny-value-retest';

export type BacktestAblationId =
    | 'FULL_NY_VALUE_RETEST_V1'
    | 'ABLATION_NO_FOOTPRINT'
    | 'ABLATION_NO_CVD'
    | 'ABLATION_NO_OPTIONS'
    | 'ABLATION_NO_US_SESSION'
    | 'FRICTION_2X_STRESS'
    | 'PRICE_ONLY'
    | 'PLUS_AMT'
    | 'PLUS_OPTIONS'
    | 'FULL_AMT_GEX_SVAF_V1';

export interface StrategyTradeMarker {
    time: number; // Unix seconds for lightweight-charts
    price: number;
    type: 'LONG_ENTRY' | 'SHORT_ENTRY' | 'TP1' | 'TP2' | 'SL' | 'EXIT';
    label: string;
    pnlUsd?: number;
}

export interface BacktestRejectedCandidateV1 {
    timestampMs: number;
    price: number;
    firstFailedGate: NonNullable<NyValueRetestSignalResult['firstFailedGate']>;
    reason: string;
}

export interface BacktestMetricsSummaryV1 {
    ablationId: BacktestAblationId;
    tradeCount: number;
    winRatePct: number;
    profitFactor: number;
    expectancyR: number;
    bootstrapLower95ExpectancyR: number;
    maxDrawdownPct: number;
    netReturnPct: number;
    endingEquityUsdt: number;
}

export interface StrategyResearchGateVerdictV1 {
    passed: boolean;
    oosTradeCount: number;
    minRequiredTrades: number;
    expectancyR: number;
    profitFactor: number;
    maxDrawdownPct: number;
    bootstrapLower95ExpectancyR: number;
    friction2xExpectancyR: number;
    reasons: string[];
}

export interface BacktestRunReportV1 {
    datasetId: string;
    accountScope: 'BACKTEST_ACCOUNT';
    inSampleBarCount: number;
    outOfSampleBarCount: number;
    primaryOosSummary: BacktestMetricsSummaryV1;
    ablationSummaries: BacktestMetricsSummaryV1[];
    oosJournal: PaperJournalEntryV1[];
    rejectedCandidates: BacktestRejectedCandidateV1[];
    researchGateVerdict: StrategyResearchGateVerdictV1;
    ledgerSnapshot: PaperAccountSnapshotV1;
    markers: StrategyTradeMarker[];
}

export interface OhlcvBacktestBar {
    time: number; // unix seconds
    timestampMs?: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    buyVolume?: number;
    sellVolume?: number;
    deltaUsd?: number;
}

export interface CausalFeatureSeries {
    atr14: number[];
    avwapSession: number[];
    avwapStd1Up: number[];
    avwapStd1Down: number[];
    vpPoc: number[];
    vpVah: number[];
    vpVal: number[];
    ibHigh: number[];
    ibLow: number[];
    gexNet: number[];
    gammaFlip: number[];
    callWall: number[];
    putWall: number[];
    ivCallWall: number[];
    ivPutWall: number[];
    isPositiveGex: boolean[];
    cvdSlope: Array<'RISING' | 'FALLING' | 'FLAT'>;
    barDeltaUsd: number[];
    coinbasePremiumBps: number[];
    svafScore: number[];
    layer0Ok: boolean[];
}

export interface SimulatedOrderIntent {
    kind: 'ENTRY' | 'EXIT' | 'CLOSE';
    barIndex: number;
    side?: 'LONG' | 'SHORT';
    stopPrice?: number | null;
    targetPrice?: number | null;
    tp1Price?: number | null;
    strategyId?: string;
    regimeTag?: string;
    comment?: string;
}

export interface InstitutionalBacktestReportV1 {
    strategyName: string;
    language: 'UNIFIED' | 'PINE' | 'PYTHON';
    barCount: number;
    inSampleBarCount: number;
    outOfSampleBarCount: number;
    purgeEmbargoBars: number;
    startingCapitalUsdt: number;
    endingEquityUsdt: number;
    netReturnPct: number;
    buyAndHoldReturnPct: number;
    quantMetrics: InstitutionalQuantMetricsV1;
    summary: BacktestMetricsSummaryV1;
    oosSummary: BacktestMetricsSummaryV1;
    ablationMatrix: BacktestMetricsSummaryV1[];
    journal: PaperJournalEntryV1[];
    equityCurve: Array<{ time: number; equityUsdt: number; drawdownPct: number }>;
    markers: StrategyTradeMarker[];
    researchGate: StrategyResearchGateVerdictV1;
}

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

/**
 * Politis-Romano geometric stationary block bootstrap 95% lower confidence bound on R-multiples (M-3 fix).
 */
export function computeBootstrapLower95ExpectancyR(
    rMultiples: readonly number[],
    iterations = 500,
    seed = 20261109,
    meanBlockLength?: number,
): number {
    const n = rMultiples.length;
    if (n === 0) return 0;
    if (n === 1) return Number(rMultiples[0].toFixed(4));

    const blockLen = Math.max(2, meanBlockLength ?? Math.min(8, Math.round(Math.sqrt(n))));
    const pRestart = 1 / blockLen;
    const rng = mulberry32(seed);
    const means: number[] = [];

    for (let iter = 0; iter < iterations; iter++) {
        let sum = 0;
        let idx = Math.floor(rng() * n);
        for (let step = 0; step < n; step++) {
            if (step > 0) {
                idx = rng() < pRestart ? Math.floor(rng() * n) : (idx + 1) % n;
            }
            sum += rMultiples[idx];
        }
        means.push(sum / n);
    }

    means.sort((a, b) => a - b);
    const lowerIdx = Math.max(0, Math.floor(iterations * 0.05));
    return Number(means[lowerIdx].toFixed(4));
}

function summarizeLedgerRun(
    ablationId: BacktestAblationId,
    snap: PaperAccountSnapshotV1,
    historicalMaxDdPct: number,
): BacktestMetricsSummaryV1 {
    const journal = snap.journal;
    const n = journal.length;
    let wins = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let sumR = 0;
    const rList: number[] = [];

    for (const j of journal) {
        rList.push(j.rMultipleNet);
        sumR += j.rMultipleNet;
        // M-5 fix: preserve ALL trade PnLs without dropping |pnl| <= $0.50
        if (j.netPnlUsdt > 0) {
            wins += 1;
            grossProfit += j.netPnlUsdt;
        } else if (j.netPnlUsdt < 0) {
            grossLoss += Math.abs(j.netPnlUsdt);
        }
    }

    const winRatePct = n > 0 ? Number(((wins / n) * 100).toFixed(1)) : 0;
    const profitFactor =
        grossLoss > 0
            ? Number((grossProfit / grossLoss).toFixed(2))
            : grossProfit > 0
              ? Number.POSITIVE_INFINITY
              : 0;
    const expectancyR = n > 0 ? Number((sumR / n).toFixed(3)) : 0;
    const lower95 = computeBootstrapLower95ExpectancyR(rList);
    const netReturnPct =
        snap.startingCapitalUsdt > 0
            ? Number((((snap.equityUsdt - snap.startingCapitalUsdt) / snap.startingCapitalUsdt) * 100).toFixed(2))
            : 0;

    return {
        ablationId,
        tradeCount: n,
        winRatePct,
        profitFactor,
        expectancyR,
        bootstrapLower95ExpectancyR: lower95,
        // M-3 fix: report true historical peak-to-trough max drawdown, never ending DD
        maxDrawdownPct: Number(Math.max(historicalMaxDdPct, snap.drawdownPct).toFixed(2)),
        netReturnPct,
        endingEquityUsdt: snap.equityUsdt,
    };
}

function buildMarkersFromJournal(journal: readonly PaperJournalEntryV1[]): StrategyTradeMarker[] {
    const markers: StrategyTradeMarker[] = [];
    for (const trade of journal) {
        const entrySec = Math.floor(trade.openedAtMs / 1000);
        const exitSec = Math.floor(trade.closedAtMs / 1000);
        markers.push({
            time: entrySec,
            price: trade.entryPrice,
            type: trade.side === 'LONG' ? 'LONG_ENTRY' : 'SHORT_ENTRY',
            label: trade.side === 'LONG' ? '▲ LONG' : '▼ SHORT',
        });
        const isWin = trade.netPnlUsdt >= 0;
        markers.push({
            time: Math.max(entrySec + 1, exitSec),
            price: trade.exitPrice,
            type:
                trade.exitReason === 'STOP_LOSS'
                    ? 'SL'
                    : trade.exitReason === 'TAKE_PROFIT'
                      ? isWin
                          ? 'TP2'
                          : 'EXIT'
                      : 'EXIT',
            label:
                trade.exitReason === 'STOP_LOSS'
                    ? '✕ SL'
                    : trade.exitReason === 'TAKE_PROFIT'
                      ? '✓ TP'
                      : '• EXIT',
            pnlUsd: Number(trade.netPnlUsdt.toFixed(2)),
        });
    }
    return markers.sort((a, b) => a.time - b.time);
}

/**
 * Computes strictly causal rolling indicators and pillar approximations from bar[0..i].
 * Eliminates linear `span * 0.25/0.52/0.78` proxies (M-3 fix).
 */
export function computeCausalFeatureSeries(
    bars: readonly OhlcvBacktestBar[],
    options?: {
        svafBiasScore?: number;
        layer0Ok?: boolean;
        coinbasePremiumBps?: number;
        netGexUsd?: number;
    },
): CausalFeatureSeries {
    const n = bars.length;
    const atr14 = new Array<number>(n).fill(0);
    const avwapSession = new Array<number>(n).fill(0);
    const avwapStd1Up = new Array<number>(n).fill(0);
    const avwapStd1Down = new Array<number>(n).fill(0);
    const vpPoc = new Array<number>(n).fill(0);
    const vpVah = new Array<number>(n).fill(0);
    const vpVal = new Array<number>(n).fill(0);
    const ibHigh = new Array<number>(n).fill(0);
    const ibLow = new Array<number>(n).fill(0);
    const gexNet = new Array<number>(n).fill(0);
    const gammaFlip = new Array<number>(n).fill(0);
    const callWall = new Array<number>(n).fill(0);
    const putWall = new Array<number>(n).fill(0);
    const ivCallWall = new Array<number>(n).fill(0);
    const ivPutWall = new Array<number>(n).fill(0);
    const isPositiveGex = new Array<boolean>(n).fill(true);
    const cvdSlope: Array<'RISING' | 'FALLING' | 'FLAT'> = new Array(n).fill('FLAT');
    const barDeltaUsd = new Array<number>(n).fill(0);
    const coinbasePremiumBps = new Array<number>(n).fill(options?.coinbasePremiumBps ?? 6.5);
    const svafScore = new Array<number>(n).fill(options?.svafBiasScore ?? 32);
    const layer0Ok = new Array<boolean>(n).fill(options?.layer0Ok ?? true);

    let wilderAtr = 0;
    let currentDayKey = '';
    let anchorOrigin = 0;
    let cumV = 0;
    let cumDV = 0;
    let cumD2V = 0;
    let curIbHigh = 0;
    let curIbLow = 0;
    let barsInDay = 0;
    const cvdWindow: number[] = [];
    let cumDelta = 0;

    for (let i = 0; i < n; i++) {
        const b = bars[i];
        const tsMs = b.timestampMs ?? b.time * 1000;
        const dayKey = new Date(tsMs).toISOString().slice(0, 10);

        // Causal Wilder ATR-14
        const tr =
            i === 0
                ? b.high - b.low
                : Math.max(
                      b.high - b.low,
                      Math.abs(b.high - bars[i - 1].close),
                      Math.abs(b.low - bars[i - 1].close),
                  );
        if (i === 0) {
            wilderAtr = tr;
        } else if (i < 14) {
            wilderAtr = (wilderAtr * i + tr) / (i + 1);
        } else {
            wilderAtr = (wilderAtr * 13 + tr) / 14;
        }
        atr14[i] = Math.max(25, Number(wilderAtr.toFixed(2)));

        // Causal Shifted-Origin Session AVWAP (resets 00:00 UTC)
        const typical = (b.high + b.low + b.close) / 3;
        const vol = Math.max(1e-6, b.volume || 1);
        if (dayKey !== currentDayKey) {
            currentDayKey = dayKey;
            anchorOrigin = typical;
            cumV = 0;
            cumDV = 0;
            cumD2V = 0;
            curIbHigh = b.high;
            curIbLow = b.low;
            barsInDay = 0;
        }
        barsInDay++;
        if (barsInDay <= 2) {
            curIbHigh = Math.max(curIbHigh, b.high);
            curIbLow = Math.min(curIbLow, b.low);
        }
        ibHigh[i] = curIbHigh;
        ibLow[i] = curIbLow;

        const d = typical - anchorOrigin;
        cumV += vol;
        cumDV += d * vol;
        cumD2V += d * d * vol;
        const meanOffset = cumDV / cumV;
        const vwap = anchorOrigin + meanOffset;
        const variance = Math.max(0, cumD2V / cumV - meanOffset * meanOffset);
        const std = Math.max(atr14[i] * 0.45, Math.sqrt(variance));
        avwapSession[i] = Number(vwap.toFixed(2));
        avwapStd1Up[i] = Number((vwap + std).toFixed(2));
        avwapStd1Down[i] = Number((vwap - std).toFixed(2));

        // Causal rolling 72-bar Volume Profile (true inclusive >=70% VA)
        const vpStart = Math.max(0, i - 71);
        const vpSlice = bars.slice(vpStart, i + 1).map((bar, idx) => ({
            time: (bar.time || Math.floor((bar.timestampMs ?? idx * 3600_000) / 1000)) as never,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            volume: Math.max(1, bar.volume),
        }));
        const vpRows = calculateBarApproximatedVolumeProfile(vpSlice, 0, vpSlice.length - 1, 28);
        const vp = calculateVolumeProfileLevels(vpRows, 0.7);
        const poc = vp?.poc ?? b.close;
        const vah = vp?.vah ?? poc + atr14[i];
        const val = vp?.val ?? poc - atr14[i];
        vpPoc[i] = Number(poc.toFixed(2));
        vpVah[i] = Number(vah.toFixed(2));
        vpVal[i] = Number(val.toFixed(2));

        // Causal delta / CVD proxy when aggTrade stream isn't attached
        const span = Math.max(1e-6, b.high - b.low);
        const estDeltaBtc =
            b.buyVolume !== undefined && b.sellVolume !== undefined
                ? b.buyVolume - b.sellVolume
                : (((b.close - b.open) / span) * vol * 0.65);
        const deltaUsd = b.deltaUsd ?? estDeltaBtc * b.close;
        barDeltaUsd[i] = Number(deltaUsd.toFixed(2));
        cumDelta += deltaUsd;
        cvdWindow.push(cumDelta);
        if (cvdWindow.length > 6) cvdWindow.shift();
        if (cvdWindow.length >= 4) {
            const slope = cvdWindow[cvdWindow.length - 1] - cvdWindow[0];
            cvdSlope[i] = slope > b.close * 15 ? 'RISING' : slope < -b.close * 15 ? 'FALLING' : 'FLAT';
        }

        // Dynamic causal structural dealer proxies anchored at rolling VP + ATR envelope
        const baseGex = options?.netGexUsd;
        const isPos =
            baseGex !== undefined
                ? baseGex >= 0
                : b.close >= val && b.close <= vah;
        isPositiveGex[i] = isPos;
        gexNet[i] = baseGex ?? (isPos ? 65_000_000 : -55_000_000);
        gammaFlip[i] = poc;
        callWall[i] = Number((Math.max(vah, poc + atr14[i] * 2.1)).toFixed(2));
        putWall[i] = Number((Math.min(val, poc - atr14[i] * 2.1)).toFixed(2));
        ivCallWall[i] = Number((vwap + atr14[i] * 2.5).toFixed(2));
        ivPutWall[i] = Number((vwap - atr14[i] * 2.5).toFixed(2));
    }

    return {
        atr14,
        avwapSession,
        avwapStd1Up,
        avwapStd1Down,
        vpPoc,
        vpVah,
        vpVal,
        ibHigh,
        ibLow,
        gexNet,
        gammaFlip,
        callWall,
        putWall,
        ivCallWall,
        ivPutWall,
        isPositiveGex,
        cvdSlope,
        barDeltaUsd,
        coinbasePremiumBps,
        svafScore,
        layer0Ok,
    };
}

function executeSingleSliceRun(params: {
    bars: readonly NyValueRetestBar5m[];
    ablationId: BacktestAblationId;
    startingCapitalUsdt: number;
}): {
    summary: BacktestMetricsSummaryV1;
    snapshot: PaperAccountSnapshotV1;
    rejected: BacktestRejectedCandidateV1[];
    markers: StrategyTradeMarker[];
} {
    const is2xFriction = params.ablationId === 'FRICTION_2X_STRESS';
    const schedule: PaperFeeSchedule = is2xFriction
        ? {
              ...DEFAULT_PAPER_FEE_SCHEDULE,
              makerFeeRate: DEFAULT_PAPER_FEE_SCHEDULE.makerFeeRate * 2,
              takerFeeRate: DEFAULT_PAPER_FEE_SCHEDULE.takerFeeRate * 2,
              stopSlippageRate: DEFAULT_PAPER_FEE_SCHEDULE.stopSlippageRate * 2,
          }
        : DEFAULT_PAPER_FEE_SCHEDULE;

    const ledger = new PaperAccountLedger({
        accountId: `bt-${params.ablationId.toLowerCase()}`,
        accountScope: 'BACKTEST_ACCOUNT',
        startingCapitalUsdt: params.startingCapitalUsdt,
        initialTimestampMs: params.bars[0]?.timestampMs ?? Date.now(),
        schedule,
    });

    const features = computeCausalFeatureSeries(
        params.bars.map((b) => ({
            time: Math.floor(b.timestampMs / 1000),
            timestampMs: b.timestampMs,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
            volume: b.volume,
            buyVolume: b.buyVolume,
            sellVolume: b.sellVolume,
        })),
    );

    const rejected: BacktestRejectedCandidateV1[] = [];
    const ablationFlags = {
        disableFootprintGate: params.ablationId === 'ABLATION_NO_FOOTPRINT',
        disableCvdGate: params.ablationId === 'ABLATION_NO_CVD',
        disableOptionsGate: params.ablationId === 'ABLATION_NO_OPTIONS',
        disableUsSessionFilter: params.ablationId === 'ABLATION_NO_US_SESSION',
    };

    let peakEquity = params.startingCapitalUsdt;
    let maxHistoricalDdPct = 0;

    // Causal queue: signal decided at bar[i] close fills on bar[i+1].open!
    let pendingOrder: {
        side: 'LONG' | 'SHORT';
        stopPrice: number;
        targetPrice: number;
        regime: string;
    } | null = null;

    for (let i = 0; i < params.bars.length; i++) {
        const bar = params.bars[i];

        if (pendingOrder && ledger.getSnapshot().openPosition === null) {
            const slip = is2xFriction ? 0.0004 : 0.0002;
            const execOpen =
                pendingOrder.side === 'LONG' ? bar.open * (1 + slip) : bar.open * (1 - slip);
            const stopValid =
                pendingOrder.side === 'LONG'
                    ? pendingOrder.stopPrice < execOpen
                    : pendingOrder.stopPrice > execOpen;
            const targetValid =
                pendingOrder.side === 'LONG'
                    ? pendingOrder.targetPrice > execOpen
                    : pendingOrder.targetPrice < execOpen;

            if (stopValid && targetValid) {
                ledger.openPositionWithSizing({
                    tradeId: `bt-trd-${bar.timestampMs}`,
                    timestampMs: bar.timestampMs,
                    side: pendingOrder.side,
                    entryPrice: execOpen,
                    stopPrice: pendingOrder.stopPrice,
                    targetPrice: pendingOrder.targetPrice,
                    strategyId: 'NY_VALUE_RETEST_V1',
                    executionSource: 'STRATEGY_LAB',
                    sessionTag: 'NEW_YORK',
                    regimeTag: pendingOrder.regime,
                    barSeconds: i > 0 ? Math.max(60, Math.round((bar.timestampMs - params.bars[i - 1].timestampMs) / 1000)) : 300,
                });
            }
            pendingOrder = null;
        }

        ledger.processBar(bar);
        const snap = ledger.getSnapshot();
        if (snap.equityUsdt > peakEquity) peakEquity = snap.equityUsdt;
        const dd = peakEquity > 0 ? ((peakEquity - snap.equityUsdt) / peakEquity) * 100 : 0;
        if (dd > maxHistoricalDdPct) maxHistoricalDdPct = dd;

        if (snap.openPosition !== null || i === params.bars.length - 1) continue;

        const windowBars = params.bars.slice(Math.max(0, i - 19), i + 1);
        const evalResult = evaluateNyValueRetestV1({
            bar,
            recentBars5m: windowBars,
            developingPoc: features.vpPoc[i],
            developingVah: features.vpVah[i],
            developingVal: features.vpVal[i],
            sessionVwap: features.avwapSession[i],
            atr14_5m: features.atr14[i],
            optionsContext: {
                available: true,
                gammaRegime: features.isPositiveGex[i] ? 'POSITIVE' : 'NEGATIVE',
                callWall: features.callWall[i],
                putWall: features.putWall[i],
                gammaFlip: features.gammaFlip[i],
            },
            accountContext: {
                equityUsdt: snap.equityUsdt,
                availableCashUsdt: snap.availableCashUsdt,
                weeklyLossLocked: snap.weeklyLossLocked,
                hasOpenPosition: snap.openPosition !== null,
                tradesTakenInSession: 0,
                consecutiveLossesInSession: 0,
            },
            dataHealth: { feedHealthy: true, spreadBps: 1.2 },
            ablationFlags,
        });

        if (evalResult.qualifies && evalResult.side && evalResult.stopPrice && evalResult.targetPrice) {
            pendingOrder = {
                side: evalResult.side,
                stopPrice: evalResult.stopPrice,
                targetPrice: evalResult.targetPrice,
                regime: evalResult.regime,
            };
        } else if (evalResult.firstFailedGate && evalResult.firstFailedGate !== 'GATE_1_DATA_AND_SESSION') {
            rejected.push({
                timestampMs: bar.timestampMs,
                price: bar.close,
                firstFailedGate: evalResult.firstFailedGate,
                reason: evalResult.gateResults[evalResult.firstFailedGate].reason,
            });
        }
    }

    const finalSnap = ledger.getSnapshot();
    return {
        summary: summarizeLedgerRun(params.ablationId, finalSnap, maxHistoricalDdPct),
        snapshot: finalSnap,
        rejected: rejected.slice(0, 60),
        markers: buildMarkersFromJournal(finalSnap.journal),
    };
}

export function evaluateStrategyResearchGate(
    primary: BacktestMetricsSummaryV1,
    friction2x: BacktestMetricsSummaryV1,
    minRequiredTrades = 40,
): StrategyResearchGateVerdictV1 {
    const reasons: string[] = [];
    if (primary.tradeCount < minRequiredTrades) {
        reasons.push(
            `Out-of-sample trade count (${primary.tradeCount}) is below the minimum ${minRequiredTrades}-trade sample size.`,
        );
    }
    if (primary.expectancyR <= 0) {
        reasons.push(`Net post-fee expectancy (${primary.expectancyR.toFixed(3)}R) must be > 0.00R.`);
    }
    if (primary.profitFactor < 1.2) {
        reasons.push(`Profit factor (${primary.profitFactor.toFixed(2)}) must be >= 1.20.`);
    }
    if (primary.maxDrawdownPct > 6.0) {
        reasons.push(`Max drawdown (${primary.maxDrawdownPct.toFixed(2)}%) exceeds 6.0% threshold.`);
    }
    if (primary.bootstrapLower95ExpectancyR <= 0) {
        reasons.push(
            `95% bootstrap lower bound (${primary.bootstrapLower95ExpectancyR.toFixed(3)}R) must be > 0.00R.`,
        );
    }
    if (friction2x.expectancyR < 0) {
        reasons.push(
            `2x friction stress-test expectancy (${friction2x.expectancyR.toFixed(3)}R) must remain non-negative.`,
        );
    }

    return {
        passed: reasons.length === 0,
        oosTradeCount: primary.tradeCount,
        minRequiredTrades,
        expectancyR: primary.expectancyR,
        profitFactor: primary.profitFactor,
        maxDrawdownPct: primary.maxDrawdownPct,
        bootstrapLower95ExpectancyR: primary.bootstrapLower95ExpectancyR,
        friction2xExpectancyR: friction2x.expectancyR,
        reasons,
    };
}

export function runChronologicalStrategyBacktest(params: {
    datasetId: string;
    bars: readonly NyValueRetestBar5m[];
    startingCapitalUsdt?: number;
    inSampleFraction?: number;
}): BacktestRunReportV1 {
    const startingCapitalUsdt = params.startingCapitalUsdt ?? 10_000;
    const splitFraction = Math.max(0.2, Math.min(0.8, params.inSampleFraction ?? 0.5));
    const sorted = [...params.bars].sort((a, b) => a.timestampMs - b.timestampMs);
    const splitIdx = Math.floor(sorted.length * splitFraction);
    const inSampleBars = sorted.slice(0, splitIdx);
    const oosBars = sorted.slice(splitIdx);
    const evalBars = oosBars.length >= 10 ? oosBars : sorted;

    const primaryRun = executeSingleSliceRun({ bars: evalBars, ablationId: 'FULL_NY_VALUE_RETEST_V1', startingCapitalUsdt });
    const noFpRun = executeSingleSliceRun({ bars: evalBars, ablationId: 'ABLATION_NO_FOOTPRINT', startingCapitalUsdt });
    const noCvdRun = executeSingleSliceRun({ bars: evalBars, ablationId: 'ABLATION_NO_CVD', startingCapitalUsdt });
    const noOptRun = executeSingleSliceRun({ bars: evalBars, ablationId: 'ABLATION_NO_OPTIONS', startingCapitalUsdt });
    const noUsRun = executeSingleSliceRun({ bars: evalBars, ablationId: 'ABLATION_NO_US_SESSION', startingCapitalUsdt });
    const friction2xRun = executeSingleSliceRun({ bars: evalBars, ablationId: 'FRICTION_2X_STRESS', startingCapitalUsdt });

    return {
        datasetId: params.datasetId,
        accountScope: 'BACKTEST_ACCOUNT',
        inSampleBarCount: inSampleBars.length,
        outOfSampleBarCount: oosBars.length,
        primaryOosSummary: primaryRun.summary,
        ablationSummaries: [
            primaryRun.summary,
            noFpRun.summary,
            noCvdRun.summary,
            noOptRun.summary,
            noUsRun.summary,
            friction2xRun.summary,
        ],
        oosJournal: primaryRun.snapshot.journal,
        rejectedCandidates: primaryRun.rejected,
        researchGateVerdict: evaluateStrategyResearchGate(primaryRun.summary, friction2xRun.summary, 40),
        ledgerSnapshot: primaryRun.snapshot,
        markers: primaryRun.markers,
    };
}

/**
 * Shared causal fill & institutional analytics engine used by Unified Strategy, Pine Script, and Python Worker.
 * All signals emitted on `bar[i]` are filled strictly on `bar[i+1].open` with slippage & fees.
 */
export function simulateOrdersWithLedger(params: {
    strategyName: string;
    language: 'UNIFIED' | 'PINE' | 'PYTHON';
    bars: readonly OhlcvBacktestBar[];
    intents: readonly SimulatedOrderIntent[];
    startingCapitalUsdt?: number;
    frictionMultiplier?: number;
    riskPerTradeFraction?: number;
    ablationId?: BacktestAblationId;
    ablationMatrix?: BacktestMetricsSummaryV1[];
}): InstitutionalBacktestReportV1 {
    const startingCapitalUsdt = params.startingCapitalUsdt ?? 10_000;
    const frictionMultiplier = params.frictionMultiplier ?? 1;
    const riskFraction = params.riskPerTradeFraction ?? 0.005;
    const bars = params.bars;
    const n = bars.length;
    const startMs = n > 0 ? (bars[0].timestampMs ?? bars[0].time * 1000) : Date.now();
    const endMs = n > 0 ? (bars[n - 1].timestampMs ?? bars[n - 1].time * 1000) : startMs;

    const schedule: PaperFeeSchedule = {
        ...DEFAULT_PAPER_FEE_SCHEDULE,
        makerFeeRate: DEFAULT_PAPER_FEE_SCHEDULE.makerFeeRate * frictionMultiplier,
        takerFeeRate: DEFAULT_PAPER_FEE_SCHEDULE.takerFeeRate * frictionMultiplier,
        stopSlippageRate: DEFAULT_PAPER_FEE_SCHEDULE.stopSlippageRate * frictionMultiplier,
    };

    const ledger = new PaperAccountLedger({
        accountId: `bt-${params.language.toLowerCase()}`,
        accountScope: 'BACKTEST_ACCOUNT',
        startingCapitalUsdt,
        initialTimestampMs: startMs,
        schedule,
    });

    const intentsByBar = new Map<number, SimulatedOrderIntent[]>();
    for (const intent of params.intents) {
        const list = intentsByBar.get(intent.barIndex) ?? [];
        list.push(intent);
        intentsByBar.set(intent.barIndex, list);
    }

    const equityCurve: Array<{ time: number; equityUsdt: number; drawdownPct: number }> = [];
    let peakEquity = startingCapitalUsdt;
    let maxHistoricalDdPct = 0;

    // Queue decisions made on bar[i] to execute strictly on bar[i+1].open!
    let pendingFromPrevBar: SimulatedOrderIntent[] = [];
    const barSeconds = n >= 2 ? Math.max(60, bars[1].time - bars[0].time) : 3600;

    for (let i = 0; i < n; i++) {
        const bar = bars[i];
        const tsMs = bar.timestampMs ?? bar.time * 1000;

        // 1. Execute queued intents from bar[i-1] at bar[i].open (strictly causal!)
        for (const intent of pendingFromPrevBar) {
            const snap = ledger.getSnapshot();
            if ((intent.kind === 'CLOSE' || intent.kind === 'EXIT') && snap.openPosition) {
                ledger.closeOpenPosition({
                    timestampMs: tsMs,
                    exitPrice: bar.open,
                    isMakerExit: false,
                    exitReason: 'MANUAL_CLOSE',
                    notes: intent.comment ?? 'Signal close on next bar open',
                });
                continue;
            }
            if (intent.kind === 'ENTRY' && intent.side) {
                if (snap.openPosition && snap.openPosition.side !== intent.side) {
                    ledger.closeOpenPosition({
                        timestampMs: tsMs,
                        exitPrice: bar.open,
                        isMakerExit: false,
                        exitReason: 'MANUAL_CLOSE',
                        notes: 'Signal reversal on next bar open',
                    });
                }
                if (ledger.getSnapshot().openPosition === null) {
                    const fallbackStopDist = Math.max(bar.open * 0.008, (bar.high - bar.low) * 1.5, 100);
                    const stopPrice =
                        intent.stopPrice && Number.isFinite(intent.stopPrice)
                            ? intent.stopPrice
                            : intent.side === 'LONG'
                              ? bar.open - fallbackStopDist
                              : bar.open + fallbackStopDist;
                    const targetPrice =
                        intent.targetPrice && Number.isFinite(intent.targetPrice)
                            ? intent.targetPrice
                            : intent.side === 'LONG'
                              ? bar.open + fallbackStopDist * 2.2
                              : bar.open - fallbackStopDist * 2.2;
                    ledger.openPositionWithSizing({
                        tradeId: `trd-${bar.time}`,
                        timestampMs: tsMs,
                        side: intent.side,
                        entryPrice: bar.open,
                        stopPrice,
                        tp1Price: intent.tp1Price ?? undefined,
                        targetPrice,
                        riskFraction,
                        strategyId: intent.strategyId ?? params.strategyName,
                        executionSource: 'STRATEGY_LAB',
                        regimeTag: intent.regimeTag ?? 'QUANT_SCRIPT',
                        maxHoldBars: 36,
                        barSeconds,
                    });
                }
            }
        }

        // 2. Process bar[i] intrabar stops/TP1/TP2/time-exit
        ledger.processBar({
            timestampMs: tsMs,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
        });

        const curSnap = ledger.getSnapshot();
        if (curSnap.equityUsdt > peakEquity) peakEquity = curSnap.equityUsdt;
        const dd = peakEquity > 0 ? ((peakEquity - curSnap.equityUsdt) / peakEquity) * 100 : 0;
        if (dd > maxHistoricalDdPct) maxHistoricalDdPct = dd;

        equityCurve.push({
            time: bar.time,
            equityUsdt: Number(curSnap.equityUsdt.toFixed(2)),
            drawdownPct: Number(dd.toFixed(2)),
        });

        // 3. Queue intents emitted on closed bar[i] for bar[i+1] open
        pendingFromPrevBar = intentsByBar.get(i) ?? [];
    }

    const finalSnap = ledger.getSnapshot();
    const buyAndHoldReturnPct =
        n >= 2 && bars[0].open > 0 ? Number((((bars[n - 1].close - bars[0].open) / bars[0].open) * 100).toFixed(2)) : 0;

    const quantMetrics = computeInstitutionalQuantMetrics({
        journal: finalSnap.journal,
        startingCapitalUsdt,
        totalWindowMs: Math.max(86_400_000, endMs - startMs),
        buyAndHoldReturnPct,
        trialsTested: 4,
    });

    const summary = summarizeLedgerRun(
        params.ablationId ?? 'FULL_AMT_GEX_SVAF_V1',
        finalSnap,
        maxHistoricalDdPct,
    );

    const purgeEmbargoBars = Math.min(12, Math.floor(n * 0.03));
    const isCount = Math.floor(n * 0.7);
    const oosStartSec = n > isCount + purgeEmbargoBars ? bars[isCount + purgeEmbargoBars].time : bars[Math.floor(n * 0.7)]?.time ?? 0;
    const oosJournal = finalSnap.journal.filter((j) => Math.floor(j.openedAtMs / 1000) >= oosStartSec);
    const oosSnap: PaperAccountSnapshotV1 = { ...finalSnap, journal: oosJournal };
    const oosSummary = summarizeLedgerRun('FULL_AMT_GEX_SVAF_V1', oosSnap, maxHistoricalDdPct);

    const friction2xMatrix = params.ablationMatrix?.find((a) => a.ablationId === 'FRICTION_2X_STRESS') ?? summary;

    return {
        strategyName: params.strategyName,
        language: params.language,
        barCount: n,
        inSampleBarCount: isCount,
        outOfSampleBarCount: Math.max(0, n - isCount - purgeEmbargoBars),
        purgeEmbargoBars,
        startingCapitalUsdt,
        endingEquityUsdt: finalSnap.equityUsdt,
        netReturnPct: summary.netReturnPct,
        buyAndHoldReturnPct,
        quantMetrics,
        summary,
        oosSummary,
        ablationMatrix: params.ablationMatrix ?? [summary],
        journal: finalSnap.journal,
        equityCurve,
        markers: buildMarkersFromJournal(finalSnap.journal),
        researchGate: evaluateStrategyResearchGate(oosSummary, friction2xMatrix, 20),
    };
}

/**
 * Runs the unified 4-pillar `AMT-GEX-SVAF Unified v1` strategy causally across historical OHLCV bars
 * with a full 4-Pillar Ablation Matrix & 2x Friction Stress Test (UX21).
 */
export function runUnifiedStrategyBacktest(params: {
    bars: readonly OhlcvBacktestBar[];
    startingCapitalUsdt?: number;
    riskPerTradeFraction?: number;
}): InstitutionalBacktestReportV1 {
    const bars = params.bars;
    const startingCapitalUsdt = params.startingCapitalUsdt ?? 10_000;
    const features = computeCausalFeatureSeries(bars);

    const buildIntentsForPillar = (mode: 'PRICE_ONLY' | 'PLUS_AMT' | 'PLUS_OPTIONS' | 'FULL_4_PILLAR'): SimulatedOrderIntent[] => {
        const intents: SimulatedOrderIntent[] = [];
        for (let i = 24; i < bars.length - 1; i++) {
            const b = bars[i];
            const prev = bars[i - 1];
            const atr = features.atr14[i];
            const poc = features.vpPoc[i];
            const vah = features.vpVah[i];
            const val = features.vpVal[i];
            const avwap = features.avwapSession[i];

            if (mode === 'PRICE_ONLY') {
                const bullishReclaim = b.close > prev.high && b.close > avwap;
                const bearishBreak = b.close < prev.low && b.close < avwap;
                if (bullishReclaim) {
                    intents.push({
                        kind: 'ENTRY',
                        barIndex: i,
                        side: 'LONG',
                        stopPrice: b.close - atr * 1.4,
                        tp1Price: b.close + atr * 1.4,
                        targetPrice: b.close + atr * 2.5,
                        regimeTag: 'PRICE_ONLY',
                    });
                } else if (bearishBreak) {
                    intents.push({
                        kind: 'ENTRY',
                        barIndex: i,
                        side: 'SHORT',
                        stopPrice: b.close + atr * 1.4,
                        tp1Price: b.close - atr * 1.4,
                        targetPrice: b.close - atr * 2.5,
                        regimeTag: 'PRICE_ONLY',
                    });
                }
                continue;
            }

            if (mode === 'PLUS_AMT') {
                const nearValLong = b.low <= val && b.close > val;
                const nearVahShort = b.high >= vah && b.close < vah;
                if (nearValLong) {
                    intents.push({
                        kind: 'ENTRY',
                        barIndex: i,
                        side: 'LONG',
                        stopPrice: b.close - atr * 1.25,
                        tp1Price: Math.max(b.close + atr, poc),
                        targetPrice: Math.max(b.close + atr * 2, vah),
                        regimeTag: 'AMT_MEAN_REVERSION',
                    });
                } else if (nearVahShort) {
                    intents.push({
                        kind: 'ENTRY',
                        barIndex: i,
                        side: 'SHORT',
                        stopPrice: b.close + atr * 1.25,
                        tp1Price: Math.min(b.close - atr, poc),
                        targetPrice: Math.min(b.close - atr * 2, val),
                        regimeTag: 'AMT_MEAN_REVERSION',
                    });
                }
                continue;
            }

            const packet = assembleCognitivePacket({
                capturedAtMs: b.timestampMs ?? b.time * 1000,
                spotPrice: b.close,
                ivSnapshot: {
                    netGex: features.gexNet[i],
                    netVanna: mode === 'FULL_4_PILLAR' && features.svafScore[i] > 15 ? 90_000 : 0,
                    netCharm: 25_000,
                    gammaFlip: features.gammaFlip[i],
                    callIvWall: features.ivCallWall[i],
                    putIvWall: features.ivPutWall[i],
                    atmIvPct: 48,
                    upper1Sigma: b.close + atr * 2.2,
                    lower1Sigma: b.close - atr * 2.2,
                    skew25dPct: -2.5,
                    maxPain: poc,
                },
                gexCallWall: features.callWall[i],
                gexPutWall: features.putWall[i],
                amt: {
                    poc,
                    vah,
                    val,
                    ibHigh: features.ibHigh[i],
                    ibLow: features.ibLow[i],
                    avwapSession: avwap,
                    avwapStd1Up: features.avwapStd1Up[i],
                    avwapStd1Down: features.avwapStd1Down[i],
                    atr14: atr,
                },
                orderflow: {
                    cvdSlope: mode === 'FULL_4_PILLAR' ? features.cvdSlope[i] : b.close >= b.open ? 'RISING' : 'FALLING',
                    barDeltaUsd: mode === 'FULL_4_PILLAR' ? features.barDeltaUsd[i] : b.close >= b.open ? 1_000_000 : -1_000_000,
                    absorptionDetected:
                        (b.close > b.open && b.open - b.low > (b.high - b.low) * 0.35) ||
                        (b.close < b.open && b.high - b.open > (b.high - b.low) * 0.35),
                    trappedSide:
                        b.low < val && b.close > val
                            ? 'SHORTS'
                            : b.high > vah && b.close < vah
                              ? 'LONGS'
                              : 'NONE',
                },
            });

            const evalResult = evaluateAmtGexSvafUnified(packet);
            if (evalResult.verdict === 'LONG_SETUP' && evalResult.tradePlan) {
                intents.push({
                    kind: 'ENTRY',
                    barIndex: i,
                    side: 'LONG',
                    stopPrice: evalResult.tradePlan.stopLoss,
                    tp1Price: evalResult.tradePlan.tp1,
                    targetPrice: evalResult.tradePlan.tp2,
                    regimeTag: evalResult.activeMode,
                });
            } else if (evalResult.verdict === 'SHORT_SETUP' && evalResult.tradePlan) {
                intents.push({
                    kind: 'ENTRY',
                    barIndex: i,
                    side: 'SHORT',
                    stopPrice: evalResult.tradePlan.stopLoss,
                    tp1Price: evalResult.tradePlan.tp1,
                    targetPrice: evalResult.tradePlan.tp2,
                    regimeTag: evalResult.activeMode,
                });
            }
        }
        return intents;
    };

    const fullIntents = buildIntentsForPillar('FULL_4_PILLAR');
    const priceOnlyRun = simulateOrdersWithLedger({
        strategyName: 'Price-Only Baseline',
        language: 'UNIFIED',
        bars,
        intents: buildIntentsForPillar('PRICE_ONLY'),
        startingCapitalUsdt,
        ablationId: 'PRICE_ONLY',
    });
    const plusAmtRun = simulateOrdersWithLedger({
        strategyName: '+AMT (VP/TPO/AVWAP)',
        language: 'UNIFIED',
        bars,
        intents: buildIntentsForPillar('PLUS_AMT'),
        startingCapitalUsdt,
        ablationId: 'PLUS_AMT',
    });
    const plusOptionsRun = simulateOrdersWithLedger({
        strategyName: '+Options (GEX/IV Walls)',
        language: 'UNIFIED',
        bars,
        intents: buildIntentsForPillar('PLUS_OPTIONS'),
        startingCapitalUsdt,
        ablationId: 'PLUS_OPTIONS',
    });
    const friction2xRun = simulateOrdersWithLedger({
        strategyName: 'AMT-GEX-SVAF (2x Friction)',
        language: 'UNIFIED',
        bars,
        intents: fullIntents,
        startingCapitalUsdt,
        frictionMultiplier: 2,
        ablationId: 'FRICTION_2X_STRESS',
    });

    const ablationMatrix: BacktestMetricsSummaryV1[] = [
        priceOnlyRun.summary,
        plusAmtRun.summary,
        plusOptionsRun.summary,
        friction2xRun.summary,
    ];

    const fullRun = simulateOrdersWithLedger({
        strategyName: 'AMT-GEX-SVAF Unified v1',
        language: 'UNIFIED',
        bars,
        intents: fullIntents,
        startingCapitalUsdt,
        riskPerTradeFraction: params.riskPerTradeFraction,
        ablationId: 'FULL_AMT_GEX_SVAF_V1',
        ablationMatrix,
    });
    fullRun.ablationMatrix = [fullRun.summary, ...ablationMatrix];
    return fullRun;
}
