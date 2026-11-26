'use client';

import { create } from 'zustand';
import {
    PaperAccountLedger,
    type FeeInclusiveSizingResult,
    type PaperAccountSnapshotV1,
    type PaperExecutionSource,
    type PaperJournalEntryV1,
} from './paper-ledger';

export interface OpenPaperOrderRequest {
    side: 'LONG' | 'SHORT';
    entryPrice: number;
    stopPrice: number;
    targetPrice: number;
    tp1Price?: number;
    tp1Fraction?: number;
    strategyId?: string;
    executionSource?: PaperExecutionSource;
    sessionTag?: PaperJournalEntryV1['sessionTag'];
    regimeTag?: string;
    riskFraction?: number;
    entryIsMaker?: boolean;
    barSeconds?: number;
    maxHoldBars?: number;
}

interface PaperLedgerStoreState {
    snapshot: PaperAccountSnapshotV1;
    lastActionMessage: string | null;
    openPosition: (req: OpenPaperOrderRequest) => { accepted: boolean; reason?: string; sizing?: FeeInclusiveSizingResult };
    closePositionAtMarket: (exitPrice: number, notes?: string) => void;
    moveStopToBreakeven: () => void;
    processLivePriceTick: (bar: { timestampMs: number; open: number; high: number; low: number; close: number }) => void;
    resetAccount: () => void;
}

const singletonLedger = new PaperAccountLedger({
    accountId: 'paper-default-10k',
    accountScope: 'PAPER_ACCOUNT',
    startingCapitalUsdt: 10_000,
    weeklyLossLimitFraction: 0.015,
});

/**
 * Single authoritative Paper Execution & Ledger store shared across:
 * - Chart Long/Short Position Simulator boxes
 * - Risk & Paper Dock
 * - Jev Trading Analysis Assistant
 */
export const usePaperLedgerStore = create<PaperLedgerStoreState>((set) => ({
    snapshot: singletonLedger.getSnapshot(),
    lastActionMessage: null,

    openPosition: (req) => {
        const res = singletonLedger.openPositionWithSizing({
            timestampMs: Date.now(),
            side: req.side,
            entryPrice: req.entryPrice,
            stopPrice: req.stopPrice,
            targetPrice: req.targetPrice,
            tp1Price: req.tp1Price,
            tp1Fraction: req.tp1Fraction,
            strategyId: req.strategyId ?? 'AMT_GEX_SVAF_V1',
            executionSource: req.executionSource ?? 'MANUAL',
            sessionTag: req.sessionTag ?? 'NEW_YORK',
            regimeTag: req.regimeTag ?? 'POSITIVE_GAMMA',
            riskFraction: req.riskFraction ?? 0.0025,
            entryIsMaker: req.entryIsMaker ?? true,
            barSeconds: req.barSeconds ?? 900,
            maxHoldBars: req.maxHoldBars ?? 24,
        });
        set({
            snapshot: singletonLedger.getSnapshot(),
            lastActionMessage: res.accepted
                ? `Opened ${req.side} @ $${req.entryPrice.toFixed(1)} (${res.sizing?.finalQuantityBtc.toFixed(4)} BTC)`
                : res.reason ?? 'Order rejected.',
        });
        return res;
    },

    closePositionAtMarket: (exitPrice, notes) => {
        const snap = singletonLedger.getSnapshot();
        if (!snap.openPosition) return;
        singletonLedger.closeOpenPosition({
            timestampMs: Date.now(),
            exitPrice,
            isMakerExit: false,
            exitReason: 'MANUAL_CLOSE',
            notes: notes ?? 'Closed manually from Risk & Paper terminal.',
        });
        set({
            snapshot: singletonLedger.getSnapshot(),
            lastActionMessage: `Closed position @ $${exitPrice.toFixed(1)}`,
        });
    },

    moveStopToBreakeven: () => {
        const snap = singletonLedger.getSnapshot();
        if (!snap.openPosition) return;
        singletonLedger.moveOpenPositionStop(snap.openPosition.avgEntryPrice);
        set({
            snapshot: singletonLedger.getSnapshot(),
            lastActionMessage: `Stop moved to breakeven ($${snap.openPosition.avgEntryPrice.toFixed(1)})`,
        });
    },

    processLivePriceTick: (bar) => {
        const snap = singletonLedger.getSnapshot();
        if (!snap.openPosition) return;
        const result = singletonLedger.processBar(bar);
        set({
            snapshot: singletonLedger.getSnapshot(),
            ...(result.closedTrade
                ? {
                      lastActionMessage: `Trade closed (${result.closedTrade.exitReason}): ${result.closedTrade.netPnlUsdt >= 0 ? '+' : ''}$${result.closedTrade.netPnlUsdt.toFixed(2)}`,
                  }
                : {}),
        });
    },

    resetAccount: () => {
        singletonLedger.resetAccount(Date.now());
        set({
            snapshot: singletonLedger.getSnapshot(),
            lastActionMessage: 'Paper account reset to $10,000.00 USDT.',
        });
    },
}));
