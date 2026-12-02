'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { BinanceMarketBar, LiquiditySequenceState, MarketVenue } from '../binance/types';
import type { RawDepthTopBookSnapshot } from '../binance/liquidity-worker-protocol';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import { createAmtRuleConfig } from './amt-rule-config';
import { buildAmtTimeline } from './causal-inputs';
import { AmtVisitAnalyzer, type AmtDataSource, type AmtLevelInput, type AmtReadingEvent } from './amt-visit-analyzer';
import { PossibleReplenishmentDetector, type ReplenishmentEvaluationResult } from './replenishment-detector';

const EMPTY_EVENTS: AmtReadingEvent[] = [];
const INITIAL_REPLENISHMENT: ReplenishmentEvaluationResult = {
    state: 'UNAVAILABLE', missingInputs: ['TRADE_STREAM', 'L2_DEPTH'], hasOrderLevelIds: false,
    sequenceState: 'OFFLINE', resyncRequired: false, reason: 'Initializing replenishment monitor.', candidates: [],
};

export interface UseAmtAnalyzerParams {
    venue: MarketVenue;
    levels: readonly AmtLevelInput[];
    selectedLevelId: string | null;
    closedBars: readonly BinanceMarketBar[];
    trades: readonly ClassifiedTradeV1[];
    topBook: RawDepthTopBookSnapshot | null;
    sequenceState: LiquiditySequenceState;
    resyncRequired: boolean;
    tradeConnected: boolean;
    resetKey?: string;
    asOfMs: number;
    tradeGapCount?: number;
}

export interface AmtAnalyzerHookResult {
    events: AmtReadingEvent[];
    replenishment: ReplenishmentEvaluationResult;
    dataSource: AmtDataSource;
    ruleVersion: string;
    calibrationStatus: string;
}

export function useAmtAnalyzer({ venue, levels, selectedLevelId, closedBars, trades, topBook,
    sequenceState, resyncRequired, tradeConnected, resetKey, asOfMs, tradeGapCount = 0,
}: UseAmtAnalyzerParams): AmtAnalyzerHookResult {
    const config = useMemo(() => createAmtRuleConfig(venue), [venue]);
    const engine = useRef<{ signature: string; analyzer: AmtVisitAnalyzer; detector: PossibleReplenishmentDetector;
        lastBarMs: number; lastTradeId: number } | null>(null);
    const [output, setOutput] = useState<{ signature: string; events: AmtReadingEvent[];
        replenishment: ReplenishmentEvaluationResult }>({ signature: '', events: [], replenishment: INITIAL_REPLENISHMENT });
    const signature = `${venue}:${resetKey ?? 'LIVE'}:${tradeGapCount}:${tradeConnected}`;

    useEffect(() => {
        if (!engine.current || engine.current.signature !== signature) {
            // Start observing now. Current levels must never be applied retrospectively.
            engine.current = { signature, analyzer: new AmtVisitAnalyzer(config),
                detector: new PossibleReplenishmentDetector(config), lastBarMs: asOfMs,
                lastTradeId: trades.at(-1)?.aggregateTradeId ?? 0 };
        }
        const current = engine.current;
        current.analyzer.updateLevels(levels, selectedLevelId);
        const timeline = buildAmtTimeline(closedBars, tradeConnected ? trades : [], asOfMs,
            current.lastBarMs, current.lastTradeId);
        // Stream trades arrived before this candle delivery. A delayed close is stamped
        // when observed, after applying same-batch trades, so none are discarded.
        for (const step of timeline) {
            if (step.kind !== 'TRADE') continue;
            current.analyzer.ingestTrade(step.trade);
            current.lastTradeId = step.trade.aggregateTradeId;
        }
        for (const step of timeline) {
            if (step.kind !== 'BAR') continue;
            current.analyzer.ingestClosedBar(step.bar, asOfMs);
            current.lastBarMs = step.bar.closeTime;
        }
        const replenishment = current.detector.evaluate({ trades: trades.slice(-250), topBook, sequenceState,
            resyncRequired, tradeConnected, hasOrderLevelIds: false, nowMs: asOfMs });
        // The mutable market engine is an external system; publish its latest snapshot.
        setOutput({ signature, events: current.analyzer.getEvents(asOfMs), replenishment });
    }, [asOfMs, closedBars, config, levels, resyncRequired, selectedLevelId, sequenceState, signature, topBook, tradeConnected, trades]);

    return {
        events: output.signature === signature ? output.events : EMPTY_EVENTS,
        replenishment: output.signature === signature ? output.replenishment : INITIAL_REPLENISHMENT,
        dataSource: tradeConnected ? 'AGG_TRADE_LIVE' : 'BAR_APPROXIMATION',
        ruleVersion: config.version, calibrationStatus: config.calibrationStatus,
    };
}
