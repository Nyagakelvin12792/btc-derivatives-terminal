'use client';

import React, { useEffect, useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface BracketAmendmentProposal {
    kind: 'POSITION' | 'ORDER' | 'DRAWING';
    id: string;
    field: 'targetPrice' | 'stopPrice' | 'limitOrStopPrice';
    fieldLabel: string;
    side: 'LONG' | 'SHORT';
    quantityBtc?: number;
    oldPrice: number;
    proposedPrice: number;
    riskChange?: string;
    estimatedPnlUsd?: number | null;
    estimatedPnlPct?: number | null;
    executionMode?: 'LIVE_PAPER' | 'REPLAY';
    /** True ONLY when editing a standalone Long/Short chart drawing (annotation only). */
    isDrawingEdit?: boolean;
}

export interface BracketConfirmDialogProps {
    proposal: BracketAmendmentProposal | null;
    staleNotice?: string | null;
    onConfirm: () => void;
    onCancel: () => void;
}

function fmtPrice(v: number): string {
    return `$${v.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
}

function fmtSignedUsd(v: number): string {
    const sign = v >= 0 ? '+' : '-';
    return `${sign}$${Math.abs(v).toFixed(2)}`;
}

export default function BracketConfirmDialog({
    proposal,
    staleNotice = null,
    onConfirm,
    onCancel,
}: BracketConfirmDialogProps) {
    const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
    const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
        if (!proposal && !staleNotice) return;
        const raf = requestAnimationFrame(() => {
            confirmBtnRef.current?.focus();
        });
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                onCancel();
            } else if (event.key === 'Tab' && cancelBtnRef.current && confirmBtnRef.current) {
                if (document.activeElement === confirmBtnRef.current && !event.shiftKey) {
                    event.preventDefault();
                    cancelBtnRef.current.focus();
                } else if (document.activeElement === cancelBtnRef.current && event.shiftKey) {
                    event.preventDefault();
                    confirmBtnRef.current.focus();
                }
            }
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener('keydown', onKeyDown, true);
        };
    }, [onCancel, proposal, staleNotice]);

    if (!proposal && !staleNotice) return null;

    if (staleNotice && !proposal) {
        return (
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Order or position already closed"
                data-testid="bracket-stale-notice-dialog"
                onPointerDown={(e) => e.stopPropagation()}
                className="pointer-events-auto fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 font-sans backdrop-blur-[1px]"
            >
                <div className="w-full max-w-sm rounded-xl border border-amber-500/40 bg-[#121720] p-4 text-[13px] text-[#EAECEF] shadow-2xl">
                    <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 font-semibold text-amber-300">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span>Amendment Dismissed</span>
                        </div>
                        <button
                            type="button"
                            onClick={onCancel}
                            aria-label="Dismiss notice"
                            className="rounded p-1 text-[#94A3B8] hover:bg-white/10 hover:text-white"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                    <p className="mt-2 text-[12px] text-[#CBD5E1]">{staleNotice}</p>
                    <div className="mt-4 flex justify-end">
                        <button
                            ref={cancelBtnRef}
                            type="button"
                            onClick={onCancel}
                            className="h-8 rounded-md bg-[var(--gold)] px-3 text-[12px] font-semibold text-[#0B0E11] hover:opacity-90"
                        >
                            OK
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if (!proposal) return null;

    const delta = proposal.proposedPrice - proposal.oldPrice;
    const pctDelta = proposal.oldPrice > 0 ? (delta / proposal.oldPrice) * 100 : 0;
    const isDrawing = proposal.isDrawingEdit || proposal.kind === 'DRAWING';

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={isDrawing ? 'Confirm drawing edit' : 'Confirm bracket amendment'}
            data-testid="bracket-confirm-dialog"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 font-sans text-[13px] text-[#EAECEF] backdrop-blur-[1px]"
        >
            <div className="w-full max-w-md rounded-xl border border-[#2B3139] bg-[#121720] p-4 shadow-2xl space-y-3">
                <div className="flex items-start justify-between gap-2">
                    <div>
                        <div className="flex items-center gap-2">
                            <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                                    isDrawing
                                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                                        : proposal.executionMode === 'REPLAY'
                                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                }`}
                            >
                                {isDrawing
                                    ? 'Drawing Edit (Annotation Only)'
                                    : proposal.kind === 'ORDER'
                                      ? `Working Order · ${proposal.executionMode === 'REPLAY' ? 'Replay' : 'Live Paper'}`
                                      : `Open Position · ${proposal.executionMode === 'REPLAY' ? 'Replay' : 'Live Paper'}`}
                            </span>
                        </div>
                        <h3 className="mt-1.5 text-[14px] font-semibold text-white">
                            Confirm {proposal.fieldLabel} Change
                        </h3>
                    </div>
                    <button
                        type="button"
                        onClick={onCancel}
                        aria-label="Cancel bracket edit"
                        className="rounded p-1 text-[#94A3B8] hover:bg-white/10 hover:text-white"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {isDrawing && (
                    <div className="rounded border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-[11px] text-sky-200">
                        This updates your chart planning drawing only and does not modify simulated orders or positions.
                    </div>
                )}

                <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#2B3139] bg-[#0B0E11] p-3 text-[12px] tabular-nums">
                    <div>
                        <div className="text-[11px] text-[#94A3B8]">Side / Qty</div>
                        <div className="mt-0.5 font-semibold">
                            <span className={proposal.side === 'LONG' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                                {proposal.side}
                            </span>
                            {proposal.quantityBtc !== undefined && (
                                <span className="ml-1.5 text-[#EAECEF]">{proposal.quantityBtc} BTC</span>
                            )}
                        </div>
                    </div>
                    <div>
                        <div className="text-[11px] text-[#94A3B8]">Delta</div>
                        <div className="mt-0.5 font-semibold text-[#EAECEF]">
                            {delta >= 0 ? '+' : ''}
                            {delta.toFixed(1)} ({pctDelta >= 0 ? '+' : ''}
                            {pctDelta.toFixed(2)}%)
                        </div>
                    </div>
                    <div>
                        <div className="text-[11px] text-[#94A3B8]">Old {proposal.fieldLabel}</div>
                        <div data-testid="bracket-old-price" className="mt-0.5 font-mono font-semibold text-[#94A3B8]">
                            {fmtPrice(proposal.oldPrice)}
                        </div>
                    </div>
                    <div>
                        <div className="text-[11px] text-[#94A3B8]">Proposed {proposal.fieldLabel}</div>
                        <div data-testid="bracket-proposed-price" className="mt-0.5 font-mono font-bold text-[#F0B90B]">
                            {fmtPrice(proposal.proposedPrice)}
                        </div>
                    </div>
                    {proposal.riskChange && <p className="text-xs text-amber-200">{proposal.riskChange}</p>}
                    {proposal.estimatedPnlUsd !== undefined && proposal.estimatedPnlUsd !== null && (
                        <div className="col-span-2 flex items-center justify-between border-t border-[#2B3139] pt-2">
                            <span className="text-[11px] text-[#94A3B8]">Est. P&amp;L at Proposed Exit</span>
                            <span
                                className={`font-semibold ${
                                    proposal.estimatedPnlUsd >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                                }`}
                            >
                                {fmtSignedUsd(proposal.estimatedPnlUsd)}
                                {proposal.estimatedPnlPct !== undefined && proposal.estimatedPnlPct !== null
                                    ? ` (${proposal.estimatedPnlPct >= 0 ? '+' : ''}${proposal.estimatedPnlPct.toFixed(2)}%)`
                                    : ''}
                            </span>
                        </div>
                    )}
                </div>

                {staleNotice && (
                    <div className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
                        {staleNotice}
                    </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                        ref={cancelBtnRef}
                        type="button"
                        data-testid="bracket-cancel-btn"
                        onClick={onCancel}
                        className="h-9 rounded-md border border-[#334155] bg-[#1E2329] px-3.5 text-[12px] font-medium text-[#EAECEF] hover:bg-[#2B3139]"
                    >
                        Cancel
                    </button>
                    <button
                        ref={confirmBtnRef}
                        type="button"
                        data-testid="bracket-confirm-btn"
                        onClick={onConfirm}
                        className="h-9 rounded-md bg-[#F0B90B] px-4 text-[12px] font-semibold text-[#0B0E11] hover:opacity-95"
                    >
                        Confirm change
                    </button>
                </div>
            </div>
        </div>
    );
}
