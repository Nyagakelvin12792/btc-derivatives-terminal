'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
    cancelWorkingOrder,
    clearAllSimulatorHistory,
    closeOpenPosition,
    createInitialPropSimulatorRoot,
    evaluateMarketPriceTick,
    placeSimulatorOrder,
    startNewEvaluation,
    updateOpenPositionBrackets,
    updateWorkingOrderLevels,
    type OrderSubmissionReceipt,
    type PropSimulatorRootState,
    type SimulatorExecutionMode,
    type SimulatorOrderType,
    type SimulatorSide,
    type TradeAmtContext,
} from './prop-firm-engine';
import { clearManagedTrades } from '../risk/trade-manager';

const JOURNAL_RESET_FLAG_KEY = 'btc-terminal-journal-reset-v2';

export interface PropSimulatorStoreState extends PropSimulatorRootState {
    lastError: string | null;
    lastReceipt: OrderSubmissionReceipt | null;
    placeOrder: (params: {
        orderType: SimulatorOrderType;
        side: SimulatorSide;
        quantityBtc: number;
        marketPrice: number;
        limitOrStopPrice?: number;
        stopPrice?: number | null;
        targetPrice?: number | null;
        plannedRiskUsd?: number;
        requestedRiskPct?: number;
        leverage?: number;
        timeframe?: string;
        amtContext?: TradeAmtContext;
        timestampMs?: number;
        eventKey?: string;
        executionMode?: SimulatorExecutionMode;
        sessionId?: string;
        replayPaused?: boolean;
        queueUntilNextTick?: boolean;
    }) => OrderSubmissionReceipt;
    dismissReceipt: () => void;
    cancelOrder: (orderId: string) => void;
    closePosition: (positionId: string, marketPrice: number, quantityBtc?: number, timestampMs?: number) => void;
    updatePositionBrackets: (positionId: string, brackets: { stopPrice?: number | null; targetPrice?: number | null }) => void;
    updateWorkingOrder: (
        orderId: string,
        levels: { limitOrStopPrice?: number; stopPrice?: number | null; targetPrice?: number | null },
    ) => void;
    processPriceTick: (
        price: number,
        lowPrice?: number,
        highPrice?: number,
        timestampMs?: number,
        options?: {
            barOpenTimeMs?: number;
            executionMode?: SimulatorExecutionMode;
            sessionId?: string;
            eventKey?: string;
            tradeSequence?: ReadonlyArray<{ price: number; timestampMs: number }>;
        },
    ) => void;
    updateJournalNote: (entryId: string, note: string) => void;
    startNewEvaluation: () => void;
    clearAllHistory: () => void;
    clearError: () => void;
}

export const usePropSimulatorStore = create<PropSimulatorStoreState>()(
    persist(
        (set) => ({
            ...createInitialPropSimulatorRoot(0),
            lastError: null,
            lastReceipt: null,
            placeOrder: (params) => {
                let emittedReceipt!: OrderSubmissionReceipt;
                set((state) => {
                    const result = placeSimulatorOrder(
                        {
                            activeEvaluation: state.activeEvaluation,
                            archivedEvaluations: state.archivedEvaluations,
                            idSeq: state.idSeq,
                        },
                        { ...params, timestampMs: params.timestampMs ?? Date.now() },
                    );
                    emittedReceipt = result.receipt;
                    return {
                        ...result.state,
                        lastError: result.error ?? null,
                        lastReceipt: result.receipt,
                    };
                });
                return emittedReceipt;
            },
            dismissReceipt: () => set({ lastReceipt: null }),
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
            updatePositionBrackets: (positionId, brackets) =>
                set((state) => ({
                    ...updateOpenPositionBrackets(
                        {
                            activeEvaluation: state.activeEvaluation,
                            archivedEvaluations: state.archivedEvaluations,
                            idSeq: state.idSeq,
                        },
                        { positionId, ...brackets },
                    ),
                })),
            updateWorkingOrder: (orderId, levels) =>
                set((state) => ({
                    ...updateWorkingOrderLevels(
                        {
                            activeEvaluation: state.activeEvaluation,
                            archivedEvaluations: state.archivedEvaluations,
                            idSeq: state.idSeq,
                        },
                        { orderId, ...levels },
                    ),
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
                            barOpenTimeMs: options?.barOpenTimeMs,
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
            clearAllHistory: () => {
                clearManagedTrades();
                set({
                    ...clearAllSimulatorHistory(Date.now()),
                    lastError: null,
                });
            },
            clearError: () => set({ lastError: null }),
        }),
        {
            name: 'btc-terminal-prop-simulator-v1',
            version: 2,
            migrate: (persistedState, version) => {
                if (version < 2) {
                    return clearAllSimulatorHistory(Date.now());
                }
                return persistedState as PropSimulatorRootState;
            },
            partialize: (state) => ({
                activeEvaluation: state.activeEvaluation,
                archivedEvaluations: state.archivedEvaluations,
                idSeq: state.idSeq,
            }),
            onRehydrateStorage: () => (state) => {
                if (typeof window === 'undefined' || !state) return;
                try {
                    if (!window.localStorage.getItem(JOURNAL_RESET_FLAG_KEY)) {
                        clearManagedTrades();
                        window.localStorage.setItem(JOURNAL_RESET_FLAG_KEY, '1');
                        usePropSimulatorStore.setState({
                            ...clearAllSimulatorHistory(Date.now()),
                            lastError: null,
                        });
                    }
                } catch {
                    // ignore storage errors
                }
            },
        },
    ),
);
