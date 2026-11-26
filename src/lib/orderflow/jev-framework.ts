/**
 * Jev by TypeSafe AI Decision Framework (UX19.6)
 *
 * Implements the 5-layer quantitative decision architecture:
 * Layer 1: BTC Market Data (Price, volume, L2 book, options)
 * Layer 2: Deterministic Analytics Engine (Volume Profile, VWAP, CVD, Footprint, Gamma)
 * Layer 3: Jev Decision Layer (Regime classification, confluence scoring, setup classification)
 * Layer 4: Rule Validation & Risk Controls (Data-quality gates, invalidation, risk limits, no-trade conditions)
 * Layer 5: Trade Scenario Panel (Bullish, bearish, neutral, A/AA/AAA classification, collapsible advisory panel)
 *
 * Supported Operational Modes:
 * - DISABLED: AI turned off completely; pure deterministic terminal.
 * - SHADOW: Evaluates in background for telemetry/benchmarking; silent in UI.
 * - ADVISORY: Displays non-blocking, collapsible advisory commentary and setup classifications.
 * - EVALUATED: Rigorous backtesting and forward-testing logging to measure edge over baseline.
 */

import { z } from 'zod';
import { evaluateAmtGexSvafUnified, type AmtGexSvafEvaluationV1 } from '../strategy/amt-gex-svaf';
import type { CognitivePacketV1 } from '../strategy/cognitive-packet';

export const JevOperationalModeSchema = z.enum([
    'DISABLED',
    'SHADOW',
    'ADVISORY',
    'EVALUATED',
]);
export type JevOperationalMode = z.infer<typeof JevOperationalModeSchema>;

export const JevMarketRegimeSchema = z.enum([
    'TRENDING_UP',
    'TRENDING_DOWN',
    'RANGE_BOUND',
    'VOLATILITY_EXPANSION',
    'COMPRESSION',
]);
export type JevMarketRegime = z.infer<typeof JevMarketRegimeSchema>;

export const JevSetupGradeSchema = z.enum(['AAA', 'AA', 'A', 'NONE']);
export type JevSetupGrade = z.infer<typeof JevSetupGradeSchema>;

export const JevStanceSchema = z.enum(['AGREE', 'CAUTION', 'DISAGREE', 'ABSTAIN']);
export type JevStance = z.infer<typeof JevStanceSchema>;

export interface DeterministicMarketState {
    currentPrice: number;
    vwapPrice: number;
    avwapPrice?: number;
    vpPoc: number;
    vpVah: number;
    vpVal: number;
    netDelta: number;
    cvdSlope: 'RISING' | 'FALLING' | 'FLAT';
    gammaRegime: 'LONG_GAMMA_MEAN_REVERTING' | 'SHORT_GAMMA_EXPANSION';
    gammaFlip?: number;
    callWall: number;
    putWall: number;
    dataQualityOk: boolean;
    spreadBps: number;
    cognitivePacket?: CognitivePacketV1;
}

export interface JevAdvisoryOutput {
    mode: JevOperationalMode;
    timestamp: number;
    regime: JevMarketRegime;
    bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    setupGrade: JevSetupGrade;
    confluenceCount: number;
    confluences: string[];
    stance: JevStance;
    confidenceScore: number; // 0.0 to 1.0
    invalidationPrice: number;
    triggerPrice: number;
    targetPrice: number;
    advisorySummary: string;
    tradeScenario: {
        setupName: string;
        recommendedRiskR: number;
        conditionsMet: string[];
        cautions: string[];
        noTradeReason?: string;
    };
    gatePassed: boolean;
    unifiedStrategy?: AmtGexSvafEvaluationV1;
}

export const JEV_MODE_STORAGE_KEY = 'btc-terminal-jev-mode-v1';

export function loadPersistedJevMode(): JevOperationalMode {
    if (typeof window === 'undefined' || !window.localStorage) return 'ADVISORY';
    try {
        const raw = window.localStorage.getItem(JEV_MODE_STORAGE_KEY);
        if (!raw) return 'ADVISORY';
        return JevOperationalModeSchema.parse(raw);
    } catch {
        return 'ADVISORY';
    }
}

export function savePersistedJevMode(mode: JevOperationalMode): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
        window.localStorage.setItem(JEV_MODE_STORAGE_KEY, mode);
    } catch {
        // storage disabled
    }
}

/**
 * Deterministic Decision Engine feeding the Jev Advisory Framework.
 * Grounded 100% in factual BTC market data, mathematically verifying confluences.
 */
export function evaluateJevDecision(
    market: DeterministicMarketState,
    mode: JevOperationalMode = 'ADVISORY'
): JevAdvisoryOutput {
    const now = Date.now();

    if (mode === 'DISABLED') {
        return {
            mode: 'DISABLED',
            timestamp: now,
            regime: 'RANGE_BOUND',
            bias: 'NEUTRAL',
            setupGrade: 'NONE',
            confluenceCount: 0,
            confluences: [],
            stance: 'ABSTAIN',
            confidenceScore: 0,
            invalidationPrice: 0,
            triggerPrice: 0,
            targetPrice: 0,
            advisorySummary: 'Jev AI decision framework is disabled by user.',
            tradeScenario: {
                setupName: 'DISABLED',
                recommendedRiskR: 0,
                conditionsMet: [],
                cautions: [],
                noTradeReason: 'AI Advisory layer turned off.',
            },
            gatePassed: false,
        };
    }

    // 1. Data-Quality Gates
    if (!market.dataQualityOk || market.spreadBps > 15) {
        return {
            mode,
            timestamp: now,
            regime: 'COMPRESSION',
            bias: 'NEUTRAL',
            setupGrade: 'NONE',
            confluenceCount: 0,
            confluences: [],
            stance: 'ABSTAIN',
            confidenceScore: 0.1,
            invalidationPrice: 0,
            triggerPrice: 0,
            targetPrice: 0,
            advisorySummary: 'Data quality gate tripped (spread > 15 bps or stale feed). Abstaining.',
            tradeScenario: {
                setupName: 'NO TRADE - DATA GATE',
                recommendedRiskR: 0,
                conditionsMet: [],
                cautions: ['Stale market feed or high spread detected.'],
                noTradeReason: 'Data feed quality below institutional threshold.',
            },
            gatePassed: false,
        };
    }

    // 2. Regime Classification
    let regime: JevMarketRegime = 'RANGE_BOUND';
    const isAboveVwap = market.currentPrice > market.vwapPrice;
    const isAbovePoc = market.currentPrice > market.vpPoc;
    const isInsideVa = market.currentPrice >= market.vpVal && market.currentPrice <= market.vpVah;

    if (market.gammaRegime === 'SHORT_GAMMA_EXPANSION') {
        regime = isAboveVwap ? 'TRENDING_UP' : 'TRENDING_DOWN';
    } else if (isInsideVa) {
        regime = 'RANGE_BOUND';
    } else if (market.currentPrice > market.vpVah) {
        regime = 'VOLATILITY_EXPANSION';
    } else {
        regime = 'COMPRESSION';
    }

    // 3. Directional Confluence Evaluation (M-8 fix: never mix opposing signals into one score)
    const bullishConfluences: string[] = [];
    const bearishConfluences: string[] = [];
    const cautions: string[] = [];

    if (isAbovePoc && market.currentPrice >= market.vpVal) {
        bullishConfluences.push('Price accepted above Volume Profile POC ($' + Math.round(market.vpPoc) + ')');
    } else if (!isAbovePoc && market.currentPrice <= market.vpVah) {
        bearishConfluences.push('Price accepted below Volume Profile POC ($' + Math.round(market.vpPoc) + ')');
    }

    if (isAboveVwap) {
        bullishConfluences.push('Bullish VWAP posture (trading above center VWAP)');
    } else {
        bearishConfluences.push('Bearish VWAP posture (trading below center VWAP)');
    }

    if (market.cvdSlope === 'RISING' && market.netDelta > 0) {
        bullishConfluences.push('Aggressive taker buying volume (positive CVD expansion)');
    } else if (market.cvdSlope === 'FALLING' && market.netDelta < 0) {
        bearishConfluences.push('Aggressive taker selling pressure (negative CVD absorption)');
    } else {
        cautions.push('CVD delta divergence: price and aggressor volume lack directional consensus');
    }

    if (market.gammaRegime === 'SHORT_GAMMA_EXPANSION') {
        if (isAboveVwap) bullishConfluences.push('Short gamma expansion aligned with upside momentum');
        else bearishConfluences.push('Short gamma expansion aligned with downside momentum');
    } else if (market.currentPrice <= market.vpPoc) {
        bullishConfluences.push('Long gamma discount reversion zone toward POC');
    } else {
        bearishConfluences.push('Long gamma premium reversion zone toward POC');
    }

    const distToCall = Math.abs(market.callWall - market.currentPrice);
    const distToPut = Math.abs(market.currentPrice - market.putWall);
    if (distToCall < distToPut && distToCall < market.currentPrice * 0.015) {
        cautions.push('Approaching major Call Wall ($' + Math.round(market.callWall) + ') - high overhead dealer resistance');
    } else if (distToPut < distToCall && distToPut < market.currentPrice * 0.015) {
        bullishConfluences.push('Strong structural support near Put Wall ($' + Math.round(market.putWall) + ')');
    }

    // 4. Bias & Net Directional Stance Determination
    let bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
    if (bullishConfluences.length >= bearishConfluences.length + 2) {
        bias = 'BULLISH';
    } else if (bearishConfluences.length >= bullishConfluences.length + 2) {
        bias = 'BEARISH';
    }

    const confluences = bias === 'BULLISH'
        ? bullishConfluences
        : bias === 'BEARISH'
          ? bearishConfluences
          : [];
    const opposingCount = bias === 'BULLISH'
        ? bearishConfluences.length
        : bias === 'BEARISH'
          ? bullishConfluences.length
          : bullishConfluences.length + bearishConfluences.length;

    if (opposingCount > 0 && bias !== 'NEUTRAL') {
        cautions.push(`${opposingCount} opposing directional signal(s) subtracted from conviction`);
    }

    const count = confluences.length;
    let setupGrade: JevSetupGrade = 'NONE';
    if (bias !== 'NEUTRAL') {
        if (count >= 4 && cautions.length === 0) {
            setupGrade = 'AAA';
        } else if (count >= 3) {
            setupGrade = 'AA';
        } else if (count >= 2) {
            setupGrade = 'A';
        }
    } else {
        cautions.push('Conflicting bullish/bearish signals — waiting for aligned breakout or sweep');
    }

    const unifiedStrategy = market.cognitivePacket
        ? evaluateAmtGexSvafUnified(market.cognitivePacket)
        : undefined;

    if (unifiedStrategy?.verdict === 'STAND_DOWN') {
        cautions.unshift('Layer 0 macro/credit circuit breaker halted trading');
    }

    const rawConfidence = bias === 'NEUTRAL'
        ? 0.25
        : Math.min(0.95, Math.max(0.2, 0.38 + count * 0.14 - cautions.length * 0.08));
    const stance: JevStance =
        unifiedStrategy?.verdict === 'STAND_DOWN'
            ? 'ABSTAIN'
            : setupGrade === 'AAA'
              ? 'AGREE'
              : setupGrade === 'NONE'
                ? 'DISAGREE'
                : cautions.length > 0
                  ? 'CAUTION'
                  : 'AGREE';

    const invalidationPrice =
        bias === 'BULLISH'
            ? Math.min(market.vpVal, market.vwapPrice * 0.995)
            : Math.max(market.vpVah, market.vwapPrice * 1.005);
    const triggerPrice = market.currentPrice;
    const targetPrice = bias === 'BULLISH' ? market.callWall : market.putWall;

    const setupName =
        bias === 'NEUTRAL'
            ? 'NO TRADE - CONFLICTED REGIME'
            : bias === 'BULLISH'
              ? isInsideVa
                  ? 'Value Area Mean-Reversion Long'
                  : 'Volume Expansion Breakout Long'
              : isInsideVa
                ? 'Value Area Mean-Reversion Short'
                : 'Breakdown Extension Short';

    const advisorySummary =
        unifiedStrategy?.assistantNarrative ??
        (`${bias} bias (${setupGrade} setup). ${confluences.slice(0, 2).join('; ')}.` +
            (cautions.length > 0 ? ` Caution: ${cautions[0]}` : ''));

    return {
        mode,
        timestamp: now,
        regime,
        bias,
        setupGrade,
        confluenceCount: count,
        confluences,
        stance,
        confidenceScore: Number(rawConfidence.toFixed(2)),
        invalidationPrice: Math.round(invalidationPrice),
        triggerPrice: Math.round(triggerPrice),
        targetPrice: Math.round(targetPrice),
        advisorySummary,
        tradeScenario: {
            setupName,
            recommendedRiskR: setupGrade === 'AAA' ? 2.5 : setupGrade === 'AA' ? 1.5 : setupGrade === 'A' ? 1.0 : 0,
            conditionsMet: confluences,
            cautions,
        },
        gatePassed: bias !== 'NEUTRAL' && unifiedStrategy?.verdict !== 'STAND_DOWN',
        unifiedStrategy,
    };
}


const REQUIRED_MARKET_STATE_FIELDS: ReadonlyArray<keyof DeterministicMarketState> = [
    'currentPrice',
    'vwapPrice',
    'vpPoc',
    'vpVah',
    'vpVal',
    'netDelta',
    'cvdSlope',
    'gammaRegime',
    'callWall',
    'putWall',
    'dataQualityOk',
    'spreadBps',
];

/**
 * Evaluates a partial market state fail-closed (UX20.2-JEV-01 / P0-1):
 * If any required field is missing, non-finite, or non-positive for prices,
 * abstains immediately without inventing fallback numbers, grades, or targets.
 */
export function evaluateJevDecisionFromPartial(
    partial: Partial<DeterministicMarketState> | undefined | null,
    mode: JevOperationalMode = 'SHADOW',
): JevAdvisoryOutput {
    const now = Date.now();
    if (mode === 'DISABLED') {
        return evaluateJevDecision(
            {
                currentPrice: 0,
                vwapPrice: 0,
                vpPoc: 0,
                vpVah: 0,
                vpVal: 0,
                netDelta: 0,
                cvdSlope: 'FLAT',
                gammaRegime: 'LONG_GAMMA_MEAN_REVERTING',
                callWall: 0,
                putWall: 0,
                dataQualityOk: false,
                spreadBps: 0,
            },
            'DISABLED',
        );
    }

    const missingFields: string[] = [];
    if (!partial) {
        missingFields.push(...REQUIRED_MARKET_STATE_FIELDS);
    } else {
        for (const key of REQUIRED_MARKET_STATE_FIELDS) {
            const val = partial[key];
            if (val === undefined || val === null) {
                missingFields.push(String(key));
            } else if (typeof val === 'number' && !Number.isFinite(val)) {
                missingFields.push(String(key));
            } else if (
                (key === 'currentPrice' ||
                    key === 'vwapPrice' ||
                    key === 'vpPoc' ||
                    key === 'vpVah' ||
                    key === 'vpVal' ||
                    key === 'callWall' ||
                    key === 'putWall') &&
                typeof val === 'number' &&
                val <= 0
            ) {
                missingFields.push(String(key));
            }
        }
    }

    if (missingFields.length > 0) {
        return {
            mode,
            timestamp: now,
            regime: 'COMPRESSION',
            bias: 'NEUTRAL',
            setupGrade: 'NONE',
            confluenceCount: 0,
            confluences: [],
            stance: 'ABSTAIN',
            confidenceScore: 0,
            invalidationPrice: 0,
            triggerPrice: 0,
            targetPrice: 0,
            advisorySummary: `Abstaining: missing required market inputs (${missingFields.join(', ')}). No synthetic values are substituted.`,
            tradeScenario: {
                setupName: 'NO TRADE - MISSING INPUTS',
                recommendedRiskR: 0,
                conditionsMet: [],
                cautions: [`Missing verified inputs: ${missingFields.join(', ')}`],
                noTradeReason: `Incomplete market state (${missingFields.join(', ')})`,
            },
            gatePassed: false,
        };
    }

    return evaluateJevDecision(partial as DeterministicMarketState, mode);
}
