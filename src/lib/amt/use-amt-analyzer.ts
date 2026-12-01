'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { BinanceMarketBar, LiquiditySequenceState, MarketVenue } from '../binance/types';
import type { RawDepthTopBookSnapshot } from '../binance/liquidity-worker-protocol';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import { createAmtRuleConfig } from './amt-rule-config';
import {
    AmtVisitAnalyzer,
    type AmtDataSource,
    type AmtLevelInput,
    type AmtReadingEvent,
} from './amt-visit-analyzer';
import {
    PossibleReplenishmentDetector,
    type ReplenishmentEvaluationResult,
} from './replenishment-detector';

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
}

export interface AmtAnalyzerHookResult {
    events: AmtReadingEvent[];
    replenishment: ReplenishmentEvaluationResult;
    dataSource: AmtDataSource;
    ruleVersion: string;
    calibrationStatus: string;
}

export function useAmtAnalyzer({
    venue,
    levels,
    selectedLevelId,
    closedBars,
    trades,
    topBook,
    sequenceState,
    resyncRequired,
    tradeConnected,
    resetKey,
}: UseAmtAnalyzerParams): AmtAnalyzerHookResult {
    const config = useMemo(() => createAmtRuleConfig(venue), [venue]);
    const analyzerRef = useRef<AmtVisitAnalyzer | null>(null);
    const detectorRef = useRef<PossibleReplenishmentDetector | null>(null);
    const lastProcessedBarTimeRef = useRef<number>(0);
    const lastProcessedTradeIdRef = useRef<number>(0);
    const resetSignatureRef = useRef<string>('');

    const [events, setEvents] = useState<AmtReadingEvent[]>([]);

    const currentSignature = `${venue}:${resetKey ?? 'LIVE'}`;
    // Reset analyzer cleanly on venue or replay session change
    if (resetSignatureRef.current !== currentSignature || !analyzerRef.current || !detectorRef.current) {
        resetSignatureRef.current = currentSignature;
        analyzerRef.current = new AmtVisitAnalyzer(config);
        detectorRef.current = new PossibleReplenishmentDetector(config);
        lastProcessedBarTimeRef.current = 0;
        lastProcessedTradeIdRef.current = 0;
    }

    useEffect(() => {
        analyzerRef.current?.updateLevels(levels, selectedLevelId);
    }, [levels, selectedLevelId]);

    useEffect(() => {
        const analyzer = analyzerRef.current;
        if (!analyzer) return;

        let dirty = false;
        // Feed recent closed bars incrementally in causal chronological order
        const trailingBars = closedBars.slice(-40);
        for (let i = 0; i < trailingBars.length - 1; i++) {
            const bar = trailingBars[i];
            const barMs = bar.closeTime > 1e11 ? bar.closeTime : bar.time * 1_000;
            if (barMs > lastProcessedBarTimeRef.current) {
                lastProcessedBarTimeRef.current = barMs;
                analyzer.ingestClosedBar(bar);
                dirty = true;
            }
        }

        // Feed unseen live classified trades strictly in ascending tradeTime/ID order
        const recentTrades = trades.slice(-400);
        for (const trade of recentTrades) {
            if (trade.aggregateTradeId > lastProcessedTradeIdRef.current) {
                lastProcessedTradeIdRef.current = trade.aggregateTradeId;
                analyzer.ingestTrade(trade);
                dirty = true;
            }
        }

        // If trade stream is unavailable, use latest developing bar strictly as labelled BAR_APPROXIMATION
        const latestBar = closedBars[closedBars.length - 1];
        if (!tradeConnected && latestBar) {
            const latestMs = latestBar.closeTime > 1e11 ? latestBar.closeTime : latestBar.time * 1_000;
            if (latestMs > lastProcessedBarTimeRef.current) {
                analyzer.ingestClosedBar(latestBar);
                dirty = true;
            }
        }

        if (dirty) {
            const latestTs = recentTrades[recentTrades.length - 1]?.tradeTime ?? lastProcessedBarTimeRef.current;
            setEvents(analyzer.getEvents(latestTs || undefined));
        }
    }, [closedBars, tradeConnected, trades]);

    const replenishment = useMemo(() => {
        const detector = detectorRef.current;
        if (!detector) {
            return {
                state: 'UNAVAILABLE' as const,
                missingInputs: ['TRADE_STREAM' as const, 'L2_DEPTH' as const],
                hasOrderLevelIds: false,
                sequenceState,
                resyncRequired,
                reason: 'Initializing replenishment monitor.',
                candidates: [],
            };
        }
        return detector.evaluate({
            trades: trades.slice(-250),
            topBook,
            sequenceState,
            resyncRequired,
            tradeConnected,
            hasOrderLevelIds: false,
        });
    }, [resyncRequired, sequenceState, topBook, tradeConnected, trades]);

    const dataSource: AmtDataSource = tradeConnected || trades.length > 0 ? 'AGG_TRADE_LIVE' : 'BAR_APPROXIMATION';

    return {
        events,
        replenishment,
        dataSource,
        ruleVersion: config.version,
        calibrationStatus: config.calibrationStatus,
    };
}
