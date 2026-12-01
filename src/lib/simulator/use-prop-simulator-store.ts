'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
    cancelWorkingOrder,
    closeOpenPosition,
    createInitialPropSimulatorRoot,
    evaluateMarketPriceTick,
    placeSimulatorOrder,
    startNewEvaluation,
    type PropSimulatorRootState,
    type SimulatorExecutionMode,
    type SimulatorOrderType,
    type SimulatorSide,
    type TradeAmtContext,
} from './prop-firm-engine';

export interface PropSimulatorStoreState extends PropSimulatorRootState {
    lastError: string | null;
    placeOrder: (params: {
        orderType: SimulatorOrderType;
        side: SimulatorSide;
        quantityBtc: number;
        marketPrice: number;
        limitOrStopPrice?: number;
        stopPrice?: number | null;
        targetPrice?: number | null;
        plannedRiskUsd?: number;
        timeframe?: string;
        amtContext?: TradeAmtContext;
        timestampMs?: number;
        eventKey?: string;
        executionMode?: SimulatorExecutionMode;
        sessionId?: string;
        replayPaused?: boolean;
    }) => void;
    cancelOrder: (orderId: string) => void;
    closePosition: (positionId: string, marketPrice: number, quantityBtc?: number, timestampMs?: number) => void;
    processPriceTick: (
        price: number,
        lowPrice?: number,
        highPrice?: number,
        timestampMs?: number,
        options?: {
            executionMode?: SimulatorExecutionMode;
            sessionId?: string;
            eventKey?: string;
            tradeSequence?: ReadonlyArray<{ price: number; timestampMs: number }>;
        },
    ) => void;
    updateJournalNote: (entryId: string, note: string) => void;
    startNewEvaluation: () => void;
    clearError: () => void;
}

export const usePropSimulatorStore = create<PropSimulatorStoreState>()(
    persist(
        (set) => ({
            ...createInitialPropSimulatorRoot(0),
            lastError: null,
            placeOrder: (params) =>
                set((state) => {
                    const result = placeSimulatorOrder(
                        {
                            activeEvaluation: state.activeEvaluation,
                            archivedEvaluations: state.archivedEvaluations,
                            idSeq: state.idSeq,
                        },
                        { ...params, timestampMs: params.timestampMs ?? Date.now() },
                    );
                    return {
                        ...result.state,
                        lastError: result.error ?? null,
                    };
                }),
            cancelOrder: (orderId) =>
                set((state) => ({
                    ...cancelWorkingOrder(
                        {
                            activeEvaluation: state.activeEvaluation,
                            archivedEvaluations: state.archivedEvaluations,
                            idSeq: state.idSeq,
                        },
                        orderId,
                    ),
                    lastError: null,
                })),
            closePosition: (positionId, marketPrice, quantityBtc, timestampMs) =>
                set((state) => ({
                    ...closeOpenPosition(
                        {
                            activeEvaluation: state.activeEvaluation,
                            archivedEvaluations: state.archivedEvaluations,
                            idSeq: state.idSeq,
                        },
                        { positionId, marketPrice, quantityBtc, timestampMs: timestampMs ?? Date.now() },
                    ),
                    lastError: null,
                })),
            processPriceTick: (price, lowPrice, highPrice, timestampMs, options) =>
                set((state) => {
                    if (
                        state.activeEvaluation.status !== 'ACTIVE' ||
                        (state.activeEvaluation.openPositions.length === 0 &&
                            state.activeEvaluation.workingOrders.length === 0)
                    ) {
                        return state;
                    }
                    const next = evaluateMarketPriceTick(
                        {
                            activeEvaluation: state.activeEvaluation,
                            archivedEvaluations: state.archivedEvaluations,
                            idSeq: state.idSeq,
                        },
                        {
                            price,
                            lowPrice,
                            highPrice,
                            timestampMs: timestampMs ?? Date.now(),
                            executionMode: options?.executionMode,
                            sessionId: options?.sessionId,
                            eventKey: options?.eventKey,
                            tradeSequence: options?.tradeSequence,
                        },
                    );
                    return next.activeEvaluation === state.activeEvaluation ? state : { ...next };
                }),
            updateJournalNote: (entryId, note) =>
                set((state) => ({
                    activeEvaluation: {
                        ...state.activeEvaluation,
                        journal: state.activeEvaluation.journal.map((j) =>
                            j.id === entryId ? { ...j, note: note.slice(0, 280) } : j,
                        ),
                    },
                    archivedEvaluations: state.archivedEvaluations.map((ev) => ({
                        ...ev,
                        journal: ev.journal.map((j) => (j.id === entryId ? { ...j, note: note.slice(0, 280) } : j)),
                    })),
                })),
            startNewEvaluation: () =>
                set((state) => ({
                    ...startNewEvaluation(
                        {
                            activeEvaluation: state.activeEvaluation,
                            archivedEvaluations: state.archivedEvaluations,
                            idSeq: state.idSeq,
                        },
                        Date.now(),
                    ),
                    lastError: null,
                })),
            clearError: () => set({ lastError: null }),
        }),
        {
            name: 'btc-terminal-prop-simulator-v1',
            version: 1,
            partialize: (state) => ({
                activeEvaluation: state.activeEvaluation,
                archivedEvaluations: state.archivedEvaluations,
                idSeq: state.idSeq,
            }),
        },
    ),
);
