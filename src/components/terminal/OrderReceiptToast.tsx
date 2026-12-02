'use client';

import React from 'react';
import { CheckCircle2, Clock, ShieldAlert, X } from 'lucide-react';
import type { OrderSubmissionReceipt } from '../../lib/simulator/prop-firm-engine';

export interface OrderReceiptToastProps {
    receipt: OrderSubmissionReceipt | null;
    onViewTarget: (tab: 'POSITIONS' | 'ORDERS') => void;
    onDismiss: () => void;
}

export default function OrderReceiptToast({
    receipt,
    onViewTarget,
    onDismiss,
}: OrderReceiptToastProps) {
    if (!receipt) return null;

    const statusMeta =
        receipt.status === 'FILLED'
            ? {
                  label: 'Filled',
                  badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
                  Icon: CheckCircle2,
                  iconClass: 'text-emerald-400',
                  targetTab: 'POSITIONS' as const,
                  actionLabel: 'View position',
              }
            : receipt.status === 'QUEUED'
              ? {
                    label: 'Queued for next replay event',
                    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
                    Icon: Clock,
                    iconClass: 'text-amber-400',
                    targetTab: 'ORDERS' as const,
                    actionLabel: 'View order',
                }
              : receipt.status === 'WORKING'
                ? {
                      label: 'Working',
                      badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
                      Icon: Clock,
                      iconClass: 'text-sky-400',
                      targetTab: 'ORDERS' as const,
                      actionLabel: 'View order',
                  }
                : {
                      label: 'Rejected',
                      badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
                      Icon: ShieldAlert,
                      iconClass: 'text-rose-400',
                      targetTab: 'ORDERS' as const,
                      actionLabel: 'View order',
                  };

    const { Icon } = statusMeta;

    return (
        <div
            role="status"
            aria-live="polite"
            data-testid="order-receipt-toast"
            data-receipt-status={receipt.status}
            className="pointer-events-auto absolute top-11 right-[128px] z-[60] w-[300px] max-w-[calc(100%-140px)] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 p-3 font-sans text-[12px] text-[var(--text-primary)] shadow-2xl backdrop-blur-md"
        >
            <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <Icon className={`h-4 w-4 shrink-0 ${statusMeta.iconClass}`} />
                    <span
                        data-testid="order-receipt-status"
                        className={`truncate rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusMeta.badgeClass}`}
                    >
                        {statusMeta.label}
                    </span>
                </div>
                <button
                    type="button"
                    data-testid="order-receipt-dismiss"
                    aria-label="Dismiss order receipt"
                    onClick={onDismiss}
                    className="rounded p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                    <X className="h-3.5 w-3.5" />
                </button>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                <span className={receipt.side === 'LONG' ? 'font-bold text-[var(--bull)]' : 'font-bold text-[var(--bear)]'}>
                    {receipt.side}
                </span>
                <span className="font-semibold">{receipt.quantityBtc} BTC</span>
                <span className="rounded bg-[var(--bg-elevated)] px-1 py-0.5 text-[10px] text-[var(--text-secondary)]">
                    {receipt.orderType}
                </span>
                {receipt.price !== null && Number.isFinite(receipt.price) && (
                    <span className="font-mono text-[11px] text-[var(--text-primary)]">
                        @${receipt.price.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                    </span>
                )}
                <span className="text-[10px] text-[var(--text-muted)]">
                    · {receipt.executionMode === 'REPLAY' ? 'Replay' : 'Live Paper'}
                </span>
            </div>

            {receipt.reason && (
                <div className="mt-1.5 text-[11px] text-rose-300">{receipt.reason}</div>
            )}

            {receipt.status !== 'REJECTED' && (
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
                    <span className="text-[10px] text-[var(--text-secondary)] font-mono">
                        {new Date(receipt.timestampMs).toISOString().slice(11, 19)} UTC
                    </span>
                    <button
                        type="button"
                        data-testid="order-receipt-view-btn"
                        onClick={() => onViewTarget(statusMeta.targetTab)}
                        className="rounded border border-[var(--gold)]/50 bg-[var(--gold-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--gold)] hover:opacity-90"
                    >
                        {statusMeta.actionLabel}
                    </button>
                </div>
            )}
        </div>
    );
}
