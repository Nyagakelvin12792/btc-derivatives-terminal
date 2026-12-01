import type { CognitivePacketV1 } from './cognitive-packet';

export type AmtGexSvafVerdict = 'LONG_SETUP' | 'SHORT_SETUP' | 'WAIT_WATCH' | 'STAND_DOWN';
export type AmtGexSvafActiveMode = 'MODE_A_MEAN_REVERSION' | 'MODE_B_MOMENTUM_BREAKOUT' | 'HALTED';

export interface GateCheckResult {
    gate: 'GATE_1_MACRO' | 'GATE_2_OPTIONS' | 'GATE_3_AMT' | 'GATE_4_ORDERFLOW';
    passed: boolean;
    direction: 'LONG' | 'SHORT' | 'NEUTRAL' | 'BLOCK';
    score: number;
    maxScore: number;
    summary: string;
}

export interface ObservableGateValue {
    key: string;
    label: string;
    valueText: string;
    thresholdText: string;
    status: 'BULL' | 'BEAR' | 'NEUTRAL' | 'BLOCK';
}

export interface WatchZoneV1 {
    id: string;
    label: string;
    side: 'DEMAND_LONG' | 'SUPPLY_SHORT' | 'PIVOT';
    priceLow: number;
    priceHigh: number;
    expectedReaction: string;
    triggerCondition: string;
    invalidationLevel: number;
    sourcePillar: 'OPTIONS_IV' | 'OPTIONS_GEX' | 'AMT_VP' | 'AMT_TPO' | 'AVWAP';
}

export interface StrategyTradePlanV1 {
    direction: 'LONG' | 'SHORT';
    modeLabel: string;
    entryPrice: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
    riskRewardTp1: number;
    riskRewardTp2: number;
    suggestedRiskPct: number;
}

export interface StagingScenarioLevelsV1 {
    label: string;
    entryZoneLow: number;
    entryZoneHigh: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
    rrTp2: number;
    triggerRule: string;
}

export interface StagingTriggerPlanV1 {
    biasLean: 'BULLISH_LEAN' | 'BEARISH_LEAN' | 'BALANCED';
    blockingReasons: string[];
    longScenario: StagingScenarioLevelsV1;
    shortScenario: StagingScenarioLevelsV1;
}

export interface AmtGexSvafEvaluationV1 {
    strategyId: 'AMT_GEX_SVAF_UNIFIED_V1';
    evaluatedAtMs: number;
    verdict: AmtGexSvafVerdict;
    activeMode: AmtGexSvafActiveMode;
    preferredDirection: 'LONG' | 'SHORT' | 'NEUTRAL';
    longScore: number;
    shortScore: number;
    confluenceScore: number;
    sizeMultiplier: 1.0 | 0.5 | 0.0;
    gateStatuses: {
        gate1Macro: GateCheckResult;
        gate2Options: GateCheckResult;
        gate3Amt: GateCheckResult;
        gate4Orderflow: GateCheckResult;
    };
    observableValues: ObservableGateValue[];
    watchZones: WatchZoneV1[];
    tradePlan: StrategyTradePlanV1 | null;
    stagingPlan: StagingTriggerPlanV1 | null;
    chartMarker: {
        timeMs: number;
        price: number;
        kind: 'LONG_ENTRY' | 'SHORT_ENTRY';
        label: string;
    } | null;
    assistantNarrative: string;
}

function roundUsd(value: number): number {
    return Number(value.toFixed(2));
}

function buildWatchZones(packet: CognitivePacketV1, activeMode: AmtGexSvafActiveMode): WatchZoneV1[] {
    const { options, amt } = packet;
    const atr = Math.max(150, amt.atr14);
    const bandHalf = Math.max(60, atr * 0.28);

    const zones: WatchZoneV1[] = [
        {
            id: 'put-iv-wall',
            label: `Put IV Wall / Floor ($${Math.round(options.ivPutWall).toLocaleString()})`,
            side: 'DEMAND_LONG',
            priceLow: roundUsd(options.ivPutWall - bandHalf),
            priceHigh: roundUsd(options.ivPutWall + bandHalf),
            expectedReaction:
                activeMode === 'MODE_A_MEAN_REVERSION'
                    ? 'Dealer short-put hedge unwind -> liquidity sweep & mean-reversion bounce toward POC/AVWAP.'
                    : 'Critical structural floor; acceptance below flips into negative-gamma acceleration.',
            triggerCondition: 'Downside wick rejection + +delta flip / trapped shorts on Footprint.',
            invalidationLevel: roundUsd(options.ivPutWall - atr * 0.9),
            sourcePillar: 'OPTIONS_IV',
        },
        {
            id: 'call-iv-wall',
            label: `Call IV Wall / Ceiling ($${Math.round(options.ivCallWall).toLocaleString()})`,
            side: 'SUPPLY_SHORT',
            priceLow: roundUsd(options.ivCallWall - bandHalf),
            priceHigh: roundUsd(options.ivCallWall + bandHalf),
            expectedReaction:
                activeMode === 'MODE_A_MEAN_REVERSION'
                    ? 'Call-overwriting supply cap -> fade spike back inside Value Area.'
                    : 'Watch for clean 15m/1h acceptance above wall for gamma squeeze expansion.',
            triggerCondition: 'Upside exhaustion + trapped longs / negative bar delta at wall.',
            invalidationLevel: roundUsd(options.ivCallWall + atr * 0.9),
            sourcePillar: 'OPTIONS_IV',
        },
        {
            id: 'val-avwap-support',
            label: `VAL & -1σ AVWAP ($${Math.round(Math.min(amt.val, amt.avwapStd1Down)).toLocaleString()}–$${Math.round(Math.max(amt.val, amt.avwapStd1Down)).toLocaleString()})`,
            side: 'DEMAND_LONG',
            priceLow: roundUsd(Math.min(amt.val, amt.avwapStd1Down) - bandHalf * 0.5),
            priceHigh: roundUsd(Math.max(amt.val, amt.avwapStd1Down) + bandHalf * 0.5),
            expectedReaction: 'Value Area Low auction test; responsive buyers step in inside balance.',
            triggerCondition: 'Reclaim above VAL with rising CVD slope.',
            invalidationLevel: roundUsd(Math.min(amt.val, amt.avwapStd1Down) - atr * 0.8),
            sourcePillar: 'AMT_VP',
        },
        {
            id: 'vah-avwap-resist',
            label: `VAH & +1σ AVWAP ($${Math.round(Math.min(amt.vah, amt.avwapStd1Up)).toLocaleString()}–$${Math.round(Math.max(amt.vah, amt.avwapStd1Up)).toLocaleString()})`,
            side: 'SUPPLY_SHORT',
            priceLow: roundUsd(Math.min(amt.vah, amt.avwapStd1Up) - bandHalf * 0.5),
            priceHigh: roundUsd(Math.max(amt.vah, amt.avwapStd1Up) + bandHalf * 0.5),
            expectedReaction:
                activeMode === 'MODE_B_MOMENTUM_BREAKOUT'
                    ? 'Breakout gate: firm hold above VAH turns resistance into continuation launchpad.'
                    : 'Value Area High resistance: look for failed breakout reversal toward POC.',
            triggerCondition: 'Acceptance outside VAH (Mode B Long) or rejection close back inside VAH (Mode A Short).',
            invalidationLevel: roundUsd(Math.max(amt.vah, amt.avwapStd1Up) + atr * 0.8),
            sourcePillar: 'AMT_VP',
        },
        {
            id: 'gamma-flip-pivot',
            label: `Gamma Flip & TPO POC ($${Math.round(options.gammaFlip).toLocaleString()} / $${Math.round(amt.tpoPoc).toLocaleString()})`,
            side: 'PIVOT',
            priceLow: roundUsd(Math.min(options.gammaFlip, amt.tpoPoc) - bandHalf * 0.4),
            priceHigh: roundUsd(Math.max(options.gammaFlip, amt.tpoPoc) + bandHalf * 0.4),
            expectedReaction: 'Equilibrium magnet in +GEX; regime accelerant pivot when spot crosses in size.',
            triggerCondition: 'High-volume delta initiative crossing pivot.',
            invalidationLevel: roundUsd(options.gammaFlip),
            sourcePillar: 'OPTIONS_GEX',
        },
    ];

    for (const npoc of amt.nakedPocs.slice(0, 2)) {
        zones.push({
            id: `npoc-${Math.round(npoc)}`,
            label: `Unfinished Naked POC ($${Math.round(npoc).toLocaleString()})`,
            side: npoc < options.spotPrice ? 'DEMAND_LONG' : 'SUPPLY_SHORT',
            priceLow: roundUsd(npoc - bandHalf * 0.4),
            priceHigh: roundUsd(npoc + bandHalf * 0.4),
            expectedReaction: 'Unresolved prior auction fairness level acts as strong magnet and initial reaction point.',
            triggerCondition: 'First touch response with delta absorption.',
            invalidationLevel: roundUsd(npoc < options.spotPrice ? npoc - atr * 0.7 : npoc + atr * 0.7),
            sourcePillar: 'AMT_TPO',
        });
    }

    return zones.sort(
        (a, b) =>
            Math.abs((a.priceLow + a.priceHigh) / 2 - options.spotPrice) -
            Math.abs((b.priceLow + b.priceHigh) / 2 - options.spotPrice),
    );
}

/**
 * Evaluates the unified 4-pillar strategy (`AMT-GEX-SVAF Unified v1`) deterministically.
 * Strictly separates bullish vs bearish confluence scores (M-8 fix) and emits pure
 * observable gate values + Watch Zones for Jev and Backtester parity.
 */
export function evaluateAmtGexSvafUnified(packet: CognitivePacketV1): AmtGexSvafEvaluationV1 {
    const { macro, options, amt, orderflow } = packet;
    const spot = options.spotPrice;
    const atr = Math.max(150, amt.atr14);

    // -----------------------------------------------------------------------
    // GATE 1: Macro SVAF & Layer 0 Circuit Breakers (max 25 pts per direction)
    // -----------------------------------------------------------------------
    const macroHalted =
        macro.layer0Status === 'HALT' ||
        macro.svafRegime === 'MANUAL_RISK_VETO' ||
        macro.blackoutSeverity === 'BLACKOUT_2H';

    let longMacroScore = 0;
    let shortMacroScore = 0;
    if (!macroHalted) {
        if (macro.svafRegime === 'SUPPORTIVE' || macro.biasScore >= 20) longMacroScore += 18;
        else if (macro.svafRegime === 'RESTRICTIVE' || macro.biasScore <= -20) shortMacroScore += 18;
        else {
            longMacroScore += 8;
            shortMacroScore += 8;
        }

        if ((macro.coinbasePremiumBps ?? 0) >= 4) longMacroScore += 7;
        else if ((macro.coinbasePremiumBps ?? 0) <= -4) shortMacroScore += 7;
    }

    const activeMode: AmtGexSvafActiveMode = macroHalted
        ? 'HALTED'
        : options.gexRegime === 'POSITIVE_GAMMA'
          ? 'MODE_A_MEAN_REVERSION'
          : 'MODE_B_MOMENTUM_BREAKOUT';

    const gate1Macro: GateCheckResult = {
        gate: 'GATE_1_MACRO',
        passed: !macroHalted,
        direction: macroHalted
            ? 'BLOCK'
            : longMacroScore > shortMacroScore + 4
              ? 'LONG'
              : shortMacroScore > longMacroScore + 4
                ? 'SHORT'
                : 'NEUTRAL',
        score: Math.max(longMacroScore, shortMacroScore),
        maxScore: 25,
        summary: macroHalted
            ? `HALTED (${macro.blackoutSeverity}, Layer0=${macro.layer0Status})`
            : `SVAF ${macro.svafRegime} (${macro.biasScore >= 0 ? '+' : ''}${macro.biasScore}), CB Prem ${(macro.coinbasePremiumBps ?? 0).toFixed(1)} bps, Size ${macro.sizeMultiplier}x`,
    };

    // -----------------------------------------------------------------------
    // GATE 2: Options Dealer Gamma Regime & IV Walls (max 25 pts)
    // -----------------------------------------------------------------------
    let longOptionsScore = 0;
    let shortOptionsScore = 0;

    const nearPutWall = spot <= Math.max(options.putWall, options.ivPutWall) + atr * 0.6 && spot >= Math.min(options.putWall, options.ivPutWall) - atr * 0.6;
    const nearCallWall = spot >= Math.min(options.callWall, options.ivCallWall) - atr * 0.6 && spot <= Math.max(options.callWall, options.ivCallWall) + atr * 0.6;
    const aboveGammaFlip = spot > options.gammaFlip;

    if (activeMode === 'MODE_A_MEAN_REVERSION') {
        if (nearPutWall || spot <= options.expectedMove1SdDown + atr * 0.5) longOptionsScore += 18;
        if (nearCallWall || spot >= options.expectedMove1SdUp - atr * 0.5) shortOptionsScore += 18;
        if (options.vannaDirection === 'SUPPORTIVE_BID') longOptionsScore += 7;
        if (options.vannaDirection === 'SUPPLY_DRAG') shortOptionsScore += 7;
    } else if (activeMode === 'MODE_B_MOMENTUM_BREAKOUT') {
        if (aboveGammaFlip) longOptionsScore += 14;
        else shortOptionsScore += 14;
        if (spot > amt.ibHigh && spot < options.callWall) longOptionsScore += 8;
        if (spot < amt.ibLow && spot > options.putWall) shortOptionsScore += 8;
        if (options.vannaDirection === 'SUPPORTIVE_BID') longOptionsScore += 3;
        if (options.vannaDirection === 'SUPPLY_DRAG') shortOptionsScore += 3;
    }

    const gate2Options: GateCheckResult = {
        gate: 'GATE_2_OPTIONS',
        passed: Math.max(longOptionsScore, shortOptionsScore) >= 14,
        direction:
            longOptionsScore > shortOptionsScore
                ? 'LONG'
                : shortOptionsScore > longOptionsScore
                  ? 'SHORT'
                  : 'NEUTRAL',
        score: Math.max(longOptionsScore, shortOptionsScore),
        maxScore: 25,
        summary: `${options.gexRegime} ($${(options.netGexUsd / 1e6).toFixed(1)}M), Flip $${Math.round(options.gammaFlip).toLocaleString()}, IV Walls $${Math.round(options.ivPutWall).toLocaleString()}–$${Math.round(options.ivCallWall).toLocaleString()}`,
    };

    // -----------------------------------------------------------------------
    // GATE 3: Auction Market Theory — VP / TPO / AVWAP (max 25 pts)
    // -----------------------------------------------------------------------
    let longAmtScore = 0;
    let shortAmtScore = 0;

    const nearNpocBelow = amt.nakedPocs.some((n) => n <= spot && spot - n <= atr * 0.65);
    const nearNpocAbove = amt.nakedPocs.some((n) => n >= spot && n - spot <= atr * 0.65);

    if (activeMode === 'MODE_A_MEAN_REVERSION') {
        if (spot <= amt.val * 1.003 || spot <= amt.avwapStd1Down * 1.0025) longAmtScore += 16;
        if (spot <= amt.tpoVal * 1.003 || nearNpocBelow) longAmtScore += 9;

        if (spot >= amt.vah * 0.997 || spot >= amt.avwapStd1Up * 0.9975) shortAmtScore += 16;
        if (spot >= amt.tpoVah * 0.997 || nearNpocAbove) shortAmtScore += 9;
    } else if (activeMode === 'MODE_B_MOMENTUM_BREAKOUT') {
        const bullishBreakout = spot > amt.vah || (spot > amt.avwapSession && spot >= amt.poc);
        const bearishBreakout = spot < amt.val || (spot < amt.avwapSession && spot <= amt.poc);
        if (bullishBreakout) longAmtScore += spot > amt.vah ? 22 : 15;
        if (bearishBreakout) shortAmtScore += spot < amt.val ? 22 : 15;
        if (spot > amt.ibHigh) longAmtScore += 3;
        if (spot < amt.ibLow) shortAmtScore += 3;
    }

    const gate3Amt: GateCheckResult = {
        gate: 'GATE_3_AMT',
        passed: Math.max(longAmtScore, shortAmtScore) >= 15,
        direction: longAmtScore > shortAmtScore ? 'LONG' : shortAmtScore > longAmtScore ? 'SHORT' : 'NEUTRAL',
        score: Math.max(longAmtScore, shortAmtScore),
        maxScore: 25,
        summary: `Loc=${amt.priceLocation}, POC=$${Math.round(amt.poc).toLocaleString()}, VA=$${Math.round(amt.val).toLocaleString()}–$${Math.round(amt.vah).toLocaleString()}, AVWAP=$${Math.round(amt.avwapSession).toLocaleString()}`,
    };

    // -----------------------------------------------------------------------
    // GATE 4: Orderflow Delta, CVD, Absorption & Trapped Traders (max 25 pts)
    // -----------------------------------------------------------------------
    let longFlowScore = 0;
    let shortFlowScore = 0;

    if (orderflow.cvdSlope === 'RISING') longFlowScore += 9;
    else if (orderflow.cvdSlope === 'FALLING') shortFlowScore += 9;

    if (orderflow.barDeltaUsd > 0) longFlowScore += 6;
    else if (orderflow.barDeltaUsd < 0) shortFlowScore += 6;

    if (orderflow.trappedSide === 'SHORTS' || orderflow.spotPerpCvdDivergence === 'BULLISH_ABSORPTION') {
        longFlowScore += 7;
    }
    if (orderflow.trappedSide === 'LONGS' || orderflow.spotPerpCvdDivergence === 'BEARISH_DISTRIBUTION') {
        shortFlowScore += 7;
    }
    if (orderflow.absorptionDetected && orderflow.barDeltaUsd >= 0) longFlowScore += 3;
    if (orderflow.absorptionDetected && orderflow.barDeltaUsd < 0) shortFlowScore += 3;

    // Penalize excessive perp funding crowding into same direction
    if ((orderflow.fundingRate8h ?? 0) > 0.03) longFlowScore = Math.max(0, longFlowScore - 6);
    if ((orderflow.fundingRate8h ?? 0) < -0.03) shortFlowScore = Math.max(0, shortFlowScore - 6);

    const gate4Orderflow: GateCheckResult = {
        gate: 'GATE_4_ORDERFLOW',
        passed: Math.max(longFlowScore, shortFlowScore) >= 14,
        direction: longFlowScore > shortFlowScore ? 'LONG' : shortFlowScore > longFlowScore ? 'SHORT' : 'NEUTRAL',
        score: Math.max(longFlowScore, shortFlowScore),
        maxScore: 25,
        summary: `CVD=${orderflow.cvdSlope}, BarΔ=$${(orderflow.barDeltaUsd / 1e6).toFixed(2)}M, Trapped=${orderflow.trappedSide}, Funding=${orderflow.fundingRate8h !== null ? `${orderflow.fundingRate8h.toFixed(4)}%` : 'N/A'}`,
    };

    const longScore = macroHalted ? 0 : Math.min(100, longMacroScore + longOptionsScore + longAmtScore + longFlowScore);
    const shortScore = macroHalted ? 0 : Math.min(100, shortMacroScore + shortOptionsScore + shortAmtScore + shortFlowScore);

    let preferredDirection: 'LONG' | 'SHORT' | 'NEUTRAL' = 'NEUTRAL';
    if (!macroHalted && longScore >= shortScore + 12) preferredDirection = 'LONG';
    else if (!macroHalted && shortScore >= longScore + 12) preferredDirection = 'SHORT';

    const winningScore =
        preferredDirection === 'LONG'
            ? longScore
            : preferredDirection === 'SHORT'
              ? shortScore
              : Math.max(longScore, shortScore);

    const structureAligned =
        preferredDirection === 'LONG'
            ? longOptionsScore >= 14 && longAmtScore >= 15 && longFlowScore >= 12
            : preferredDirection === 'SHORT'
              ? shortOptionsScore >= 14 && shortAmtScore >= 15 && shortFlowScore >= 12
              : false;

    const verdict: AmtGexSvafVerdict = macroHalted
        ? 'STAND_DOWN'
        : preferredDirection === 'LONG' && winningScore >= 65 && structureAligned
          ? 'LONG_SETUP'
          : preferredDirection === 'SHORT' && winningScore >= 65 && structureAligned
            ? 'SHORT_SETUP'
            : 'WAIT_WATCH';

    let tradePlan: StrategyTradePlanV1 | null = null;
    if (verdict === 'LONG_SETUP') {
        const stopLoss = roundUsd(spot - Math.max(atr * 1.15, spot * 0.006));
        const risk = Math.max(50, spot - stopLoss);
        const tp1 =
            activeMode === 'MODE_A_MEAN_REVERSION'
                ? roundUsd(Math.max(spot + risk * 1.3, Math.min(amt.poc, amt.vah)))
                : roundUsd(spot + risk * 1.6);
        const tp2 =
            activeMode === 'MODE_A_MEAN_REVERSION'
                ? roundUsd(Math.max(tp1 + risk * 0.7, Math.min(options.ivCallWall, options.callWall)))
                : roundUsd(Math.max(tp1 + risk * 1.2, options.callWall));
        tradePlan = {
            direction: 'LONG',
            modeLabel: activeMode === 'MODE_A_MEAN_REVERSION' ? 'Mode A Mean Reversion' : 'Mode B Breakout',
            entryPrice: roundUsd(spot),
            stopLoss,
            tp1,
            tp2,
            riskRewardTp1: Number(((tp1 - spot) / risk).toFixed(2)),
            riskRewardTp2: Number(((tp2 - spot) / risk).toFixed(2)),
            suggestedRiskPct: macro.sizeMultiplier === 0.5 ? 0.5 : 1.0,
        };
    } else if (verdict === 'SHORT_SETUP') {
        const stopLoss = roundUsd(spot + Math.max(atr * 1.15, spot * 0.006));
        const risk = Math.max(50, stopLoss - spot);
        const tp1 =
            activeMode === 'MODE_A_MEAN_REVERSION'
                ? roundUsd(Math.min(spot - risk * 1.3, Math.max(amt.poc, amt.val)))
                : roundUsd(spot - risk * 1.6);
        const tp2 =
            activeMode === 'MODE_A_MEAN_REVERSION'
                ? roundUsd(Math.min(tp1 - risk * 0.7, Math.max(options.ivPutWall, options.putWall)))
                : roundUsd(Math.min(tp1 - risk * 1.2, options.putWall));
        tradePlan = {
            direction: 'SHORT',
            modeLabel: activeMode === 'MODE_A_MEAN_REVERSION' ? 'Mode A Mean Reversion' : 'Mode B Breakdown',
            entryPrice: roundUsd(spot),
            stopLoss,
            tp1,
            tp2,
            riskRewardTp1: Number(((spot - tp1) / risk).toFixed(2)),
            riskRewardTp2: Number(((spot - tp2) / risk).toFixed(2)),
            suggestedRiskPct: macro.sizeMultiplier === 0.5 ? 0.5 : 1.0,
        };
    }

    const localPinActive =
        options.netGexUsd < 0 &&
        ((options.localSpotGexUsd ?? 0) >= 0 || (options.charmHedgeFlowUsdPerDay ?? 0) > 10_000_000);

    const observableValues: ObservableGateValue[] = [
        {
            key: 'svaf_macro',
            label: 'SVAF Macro / Bias',
            valueText: `${macro.svafRegime} (${macro.biasScore >= 0 ? '+' : ''}${macro.biasScore})`,
            thresholdText: 'Layer 0 = GREEN/CAUTION',
            status: macroHalted ? 'BLOCK' : macro.biasScore >= 20 ? 'BULL' : macro.biasScore <= -20 ? 'BEAR' : 'NEUTRAL',
        },
        {
            key: 'cb_premium',
            label: 'Coinbase Premium',
            valueText: macro.coinbasePremiumBps !== null ? `${macro.coinbasePremiumBps >= 0 ? '+' : ''}${macro.coinbasePremiumBps.toFixed(1)} bps` : 'N/A',
            thresholdText: '≥ +4 bps Long / ≤ -4 bps Short',
            status:
                (macro.coinbasePremiumBps ?? 0) >= 4
                    ? 'BULL'
                    : (macro.coinbasePremiumBps ?? 0) <= -4
                      ? 'BEAR'
                      : 'NEUTRAL',
        },
        {
            key: 'gex_regime',
            label: 'Dealer Net GEX',
            valueText: `$${(options.netGexUsd / 1e6).toFixed(1)}M (${options.gexRegime === 'POSITIVE_GAMMA' ? '+Γ Revert' : localPinActive ? '-Γ · Local Pin' : '-Γ Expand'})`,
            thresholdText:
                options.localSpotGexUsd !== undefined && options.localSpotGexUsd !== 0
                    ? `Flip $${Math.round(options.gammaFlip).toLocaleString()} · Local ±2.5% $${(options.localSpotGexUsd / 1e6).toFixed(1)}M`
                    : `Flip $${Math.round(options.gammaFlip).toLocaleString()}`,
            status: aboveGammaFlip ? 'BULL' : 'BEAR',
        },
        {
            key: 'iv_walls',
            label: 'IV Wall Corridor',
            valueText: `$${Math.round(options.ivPutWall).toLocaleString()} – $${Math.round(options.ivCallWall).toLocaleString()}`,
            thresholdText: `1σ Move $${Math.round(options.expectedMove1SdDown).toLocaleString()}–$${Math.round(options.expectedMove1SdUp).toLocaleString()}`,
            status: nearPutWall ? 'BULL' : nearCallWall ? 'BEAR' : 'NEUTRAL',
        },
        {
            key: 'amt_va',
            label: 'AMT Value / AVWAP',
            valueText: `${amt.priceLocation} (POC $${Math.round(amt.poc).toLocaleString()})`,
            thresholdText: `VAL $${Math.round(amt.val).toLocaleString()} | VAH $${Math.round(amt.vah).toLocaleString()}`,
            status:
                amt.priceLocation === 'BELOW_VAL' || amt.priceLocation === 'ABOVE_VAH'
                    ? spot > amt.vah
                        ? activeMode === 'MODE_B_MOMENTUM_BREAKOUT'
                            ? 'BULL'
                            : 'BEAR'
                        : activeMode === 'MODE_A_MEAN_REVERSION'
                          ? 'BULL'
                          : 'BEAR'
                    : 'NEUTRAL',
        },
        {
            key: 'orderflow_delta',
            label: 'Orderflow / CVD',
            valueText: `${orderflow.cvdSlope} ($${(orderflow.barDeltaUsd / 1e6).toFixed(2)}M)`,
            thresholdText: 'Aligned CVD + Non-Extreme Funding',
            status: orderflow.cvdSlope === 'RISING' ? 'BULL' : orderflow.cvdSlope === 'FALLING' ? 'BEAR' : 'NEUTRAL',
        },
    ];

    const watchZones = buildWatchZones(packet, activeMode);
    const chartMarker =
        tradePlan && (verdict === 'LONG_SETUP' || verdict === 'SHORT_SETUP')
            ? {
                  timeMs: packet.capturedAtMs,
                  price: tradePlan.entryPrice,
                  kind: verdict === 'LONG_SETUP' ? ('LONG_ENTRY' as const) : ('SHORT_ENTRY' as const),
                  label: verdict === 'LONG_SETUP' ? '▲ LONG' : '▼ SHORT',
              }
            : null;

    const assistantNarrative =
        verdict === 'STAND_DOWN'
            ? `STAND DOWN — Layer 0 HALT (${macro.svafRegime}, Bias ${macro.biasScore >= 0 ? '+' : ''}${macro.biasScore}, Calendar: ${macro.blackoutSeverity}). Wait for macro/credit stabilization before deploying capital.`
            : verdict === 'LONG_SETUP'
              ? `LONG_SETUP (${longScore}/100, ${tradePlan?.modeLabel}): ${gate2Options.summary}. Watch TP1 $${tradePlan?.tp1.toLocaleString()} / TP2 $${tradePlan?.tp2.toLocaleString()} with SL $${tradePlan?.stopLoss.toLocaleString()}.`
              : verdict === 'SHORT_SETUP'
                ? `SHORT_SETUP (${shortScore}/100, ${tradePlan?.modeLabel}): ${gate2Options.summary}. Watch TP1 $${tradePlan?.tp1.toLocaleString()} / TP2 $${tradePlan?.tp2.toLocaleString()} with SL $${tradePlan?.stopLoss.toLocaleString()}.`
                : `WAIT / WATCH (${activeMode === 'MODE_A_MEAN_REVERSION' ? 'Mode A Mean Reversion' : 'Mode B Breakout'}): Long ${longScore}/100 vs Short ${shortScore}/100. Monitor nearest zone "${watchZones[0]?.label ?? 'POC'}" for orderflow confirmation.`;

    let stagingPlan: StagingTriggerPlanV1 | null = null;
    if (verdict === 'WAIT_WATCH') {
        const biasLean: StagingTriggerPlanV1['biasLean'] =
            longScore >= shortScore + 8
                ? 'BULLISH_LEAN'
                : shortScore >= longScore + 8
                  ? 'BEARISH_LEAN'
                  : 'BALANCED';

        const blockingReasons: string[] = [];
        if (Math.abs(longScore - shortScore) < 12) {
            blockingReasons.push(
                `Directional edge too narrow (Long ${longScore} vs Short ${shortScore}; requires >= 12 pt lead & >= 65/100 score).`,
            );
        }
        if (!gate2Options.passed) {
            blockingReasons.push(
                `Options: spot ($${Math.round(spot).toLocaleString()}) is mid-range between Put Wall ($${Math.round(Math.min(options.putWall, options.ivPutWall)).toLocaleString()}) and Call Wall ($${Math.round(Math.max(options.callWall, options.ivCallWall)).toLocaleString()}).`,
            );
        }
        if (!gate3Amt.passed) {
            blockingReasons.push(
                `AMT: location is ${amt.priceLocation.replace(/_/g, ' ')} — awaiting test of VAL ($${Math.round(amt.val).toLocaleString()}) or VAH ($${Math.round(amt.vah).toLocaleString()}).`,
            );
        }
        if (!gate4Orderflow.passed) {
            blockingReasons.push(
                `Orderflow: CVD is ${orderflow.cvdSlope} ($${(orderflow.barDeltaUsd / 1e6).toFixed(2)}M Δ) — awaiting absorption or delta thrust.`,
            );
        }
        if (blockingReasons.length === 0) {
            blockingReasons.push(
                `One or more mandatory pillar thresholds remain unaligned (Long ${longScore}/100, Short ${shortScore}/100).`,
            );
        }

        const supportAnchor =
            activeMode === 'MODE_A_MEAN_REVERSION'
                ? Math.max(options.ivPutWall, options.expectedMove1SdDown, amt.val)
                : Math.max(amt.vah, amt.poc, spot);
        const longEntryMid = roundUsd(
            Math.min(
                spot,
                activeMode === 'MODE_A_MEAN_REVERSION'
                    ? supportAnchor > 0 && supportAnchor < spot * 1.01
                        ? supportAnchor
                        : spot * 0.992
                    : spot,
            ),
        );
        const longBand = Math.max(60, roundUsd(atr * 0.25));
        const longStop = roundUsd(longEntryMid - Math.max(atr * 1.15, longEntryMid * 0.006));
        const longRisk = Math.max(50, longEntryMid - longStop);
        const longTp1 = roundUsd(
            Math.max(longEntryMid + longRisk * 1.25, amt.poc > longEntryMid ? amt.poc : longEntryMid + longRisk * 1.4),
        );
        const longTp2 = roundUsd(
            Math.max(longTp1 + longRisk * 0.8, Math.min(options.ivCallWall, options.callWall) > longTp1 ? Math.min(options.ivCallWall, options.callWall) : longEntryMid + longRisk * 2.2),
        );

        const resistAnchor =
            activeMode === 'MODE_A_MEAN_REVERSION'
                ? Math.min(options.ivCallWall, options.expectedMove1SdUp, amt.vah)
                : Math.min(amt.val, amt.poc, spot);
        const shortEntryMid = roundUsd(
            Math.max(
                spot,
                activeMode === 'MODE_A_MEAN_REVERSION'
                    ? resistAnchor > spot * 0.99
                        ? resistAnchor
                        : spot * 1.008
                    : spot,
            ),
        );
        const shortStop = roundUsd(shortEntryMid + Math.max(atr * 1.15, shortEntryMid * 0.006));
        const shortRisk = Math.max(50, shortStop - shortEntryMid);
        const shortTp1 = roundUsd(
            Math.min(shortEntryMid - shortRisk * 1.25, amt.poc < shortEntryMid ? amt.poc : shortEntryMid - shortRisk * 1.4),
        );
        const shortTp2 = roundUsd(
            Math.min(shortTp1 - shortRisk * 0.8, Math.max(options.ivPutWall, options.putWall) < shortTp1 ? Math.max(options.ivPutWall, options.putWall) : shortEntryMid - shortRisk * 2.2),
        );

        stagingPlan = {
            biasLean,
            blockingReasons: blockingReasons.slice(0, 3),
            longScenario: {
                label:
                    activeMode === 'MODE_A_MEAN_REVERSION'
                        ? 'Put Wall / VAL Mean-Reversion Long'
                        : 'VAH Acceptance Breakout Long',
                entryZoneLow: roundUsd(longEntryMid - longBand),
                entryZoneHigh: roundUsd(longEntryMid + longBand),
                stopLoss: longStop,
                tp1: longTp1,
                tp2: longTp2,
                rrTp2: Number(((longTp2 - longEntryMid) / longRisk).toFixed(2)),
                triggerRule:
                    activeMode === 'MODE_A_MEAN_REVERSION'
                        ? `Wait for ABS+ / REJ↓ + rising Net Drift at $${Math.round(longEntryMid).toLocaleString()}`
                        : `Hold above $${Math.round(amt.vah).toLocaleString()} with positive CVD & Call Break Risk`,
            },
            shortScenario: {
                label:
                    activeMode === 'MODE_A_MEAN_REVERSION'
                        ? 'Call Wall / VAH Fade Short'
                        : 'VAL Acceptance Breakdown Short',
                entryZoneLow: roundUsd(shortEntryMid - longBand),
                entryZoneHigh: roundUsd(shortEntryMid + longBand),
                stopLoss: shortStop,
                tp1: shortTp1,
                tp2: shortTp2,
                rrTp2: Number(((shortEntryMid - shortTp2) / shortRisk).toFixed(2)),
                triggerRule:
                    activeMode === 'MODE_A_MEAN_REVERSION'
                        ? `Wait for ABS- / REJ↑ + Call overwrite Holding at $${Math.round(shortEntryMid).toLocaleString()}`
                        : `Break below $${Math.round(amt.val).toLocaleString()} with falling CVD & Put Break Risk`,
            },
        };
    }

    return {
        strategyId: 'AMT_GEX_SVAF_UNIFIED_V1',
        evaluatedAtMs: packet.capturedAtMs,
        verdict,
        activeMode,
        preferredDirection,
        longScore,
        shortScore,
        confluenceScore: winningScore,
        sizeMultiplier: macro.sizeMultiplier,
        gateStatuses: {
            gate1Macro,
            gate2Options,
            gate3Amt,
            gate4Orderflow,
        },
        observableValues,
        watchZones,
        tradePlan,
        stagingPlan,
        chartMarker,
        assistantNarrative,
    };
}
