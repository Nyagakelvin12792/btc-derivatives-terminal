'use client';

import React, { useState } from 'react';
import { BookOpen, X } from 'lucide-react';

export type TipsEducationSection =
    | 'IV_WALLS'
    | 'AMT'
    | 'REPLENISHMENT'
    | 'PROFILE_DELTA'
    | 'PROP_FIRM'
    | 'APPROVED_TOOLS';

export interface TipsEducationDrawerProps {
    open: boolean;
    onClose: () => void;
    initialSection?: TipsEducationSection;
}

export default function TipsEducationDrawer({
    open,
    onClose,
    initialSection = 'IV_WALLS',
}: TipsEducationDrawerProps) {
    const [section, setSection] = useState(initialSection);
    if (!open) return null;

    const tabs: Array<{ id: typeof section; label: string }> = [
        { id: 'IV_WALLS', label: '+1σ IV & Walls' },
        { id: 'AMT', label: 'AMT Analyzer' },
        { id: 'REPLENISHMENT', label: 'Replenishment' },
        { id: 'PROFILE_DELTA', label: 'Profile Delta' },
        { id: 'PROP_FIRM', label: 'Prop-Firm Risk' },
        { id: 'APPROVED_TOOLS', label: 'Approved Tools' },
    ];

    return (
        <div
            data-testid="tips-education-drawer"
            className="fixed inset-0 z-[95] flex justify-end bg-black/55"
            onClick={onClose}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="flex h-full w-full max-w-lg flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl"
            >
                <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
                    <div className="flex items-center gap-2">
                        <BookOpen className="h-4 w-4 text-[var(--gold)]" />
                        <span className="text-sm font-semibold">Contextual Playbook &amp; Market Mechanics</span>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close Tips Drawer"
                        className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <div className="flex shrink-0 flex-wrap gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2">
                    {tabs.map((t) => (
                        <button
                            key={t.id}
                            type="button"
                            onClick={() => setSection(t.id)}
                            className={`rounded px-2.5 py-1 text-xs font-medium ${
                                section === t.id
                                    ? 'bg-[var(--gold)] text-[#0B0E11]'
                                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                            }`}
                        >
                            {t.label}
                        </button>
                    ))}
                </div>

                <div className="flex-1 overflow-y-auto p-4 text-[13px] leading-relaxed text-[var(--text-secondary)] space-y-3">
                    {section === 'IV_WALLS' && (
                        <>
                            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                                Testing +1σ IV Without Moving Goalposts (Worked $100,000 Example)
                            </h3>
                            <p>
                                Suppose BTC opens a test window at $98,000 with <b>+1σ IV frozen at $100,000</b>. Always evaluate price against that <b>frozen entry boundary</b> rather than recalculating it mid-bar:
                            </p>
                            <ul className="list-disc pl-5 space-y-1.5">
                                <li><b>Touch:</b> Price trades into the frozen $100,000 ± tolerance zone.</li>
                                <li><b>Rejection (Sweep &amp; Return):</b> Price pierces above to <b>$100,180</b> (+$180 / +1,800 Perp ticks) and then closes back below the frozen band at <b>$99,940</b>. Buyers above $100k were absorbed and pushed back into the prior distribution.</li>
                                <li><b>Continuation (Acceptance):</b> Two consecutive closed 15-minute bars hold cleanly above <b>$100,000</b> without snapping back into the band.</li>
                                <li><b>Failed Hold:</b> After 2-close acceptance above $100,000, a subsequent bar closes back below <b>$100,000</b> — buyers lost control of the breakout ledge.</li>
                                <li><b>Price Crossing vs Recalculation Drift:</b> If implied volatility expands or time decays, the live developing +1σ IV line can shift away from spot even when price stands still. That shift is <b>Recalculation Drift</b>, never a price breakout or rejection!</li>
                            </ul>
                        </>
                    )}

                    {section === 'AMT' && (
                        <>
                            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                                Live AMT Level-Visit Analyzer (Current Visit vs Historical Row)
                            </h3>
                            <p>
                                A Volume Profile row (e.g., an HVN with 500 BTC buy / 500 BTC sell) summarizes the entire anchor period — alone, a 50/50 split supplies <b>zero directional edge</b>.
                            </p>
                            <ul className="list-disc pl-5 space-y-1.5">
                                <li><b>Profile since anchor:</b> Cumulative row totals over your chosen anchor window.</li>
                                <li><b>Current visit (Xs):</b> Isolated live window measuring aggressive buys, aggressive sells, net recent delta, price progress in ticks, and penetration beyond frozen entry bounds.</li>
                                <li><b>Provisional (outlined) vs Confirmed (solid):</b> Live intrabar absorption candidates or sweeps appear outlined; close-confirmed rejections, 2-close 15m acceptances, and pullback retests appear solid.</li>
                            </ul>
                        </>
                    )}

                    {section === 'REPLENISHMENT' && (
                        <>
                            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                                Possible Replenishment vs Order-ID Confirmed Icebergs
                            </h3>
                            <p>
                                Binance WebSocket L2 depth provides <b>aggregated size per price level</b> without individual resting order IDs (MBO). Therefore this terminal strictly labels repeated executed-volume-to-displayed-size reloads as <b>Possible replenishment</b>.
                            </p>
                            <p>
                                If the L2 sequence continuity check detects any dropped delta (<code>GAP</code> or resync required), replenishment detection is immediately suspended until a fresh REST snapshot resynchronizes cleanly. Bar-only or demo feeds show <code>Unavailable</code> with the exact missing inputs.
                            </p>
                        </>
                    )}

                    {section === 'PROFILE_DELTA' && (
                        <>
                            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                                Profile Delta &amp; CVD Interpretation
                            </h3>
                            <p>
                                Profile delta shows taker buy minus taker sell volume at each price row; CVD accumulates delta across time. Heavy positive delta near resistance with stalled upside progress suggests passive ask absorption rather than breakout strength.
                            </p>
                        </>
                    )}

                    {section === 'PROP_FIRM' && (
                        <>
                            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                                $10,000 Prop-Firm Evaluation Rules
                            </h3>
                            <ul className="list-disc pl-5 space-y-1.5">
                                <li><b>Daily Loss Floor (3%):</b> Trailing from 00:00 UTC mark-to-market equity (`Day 1 = $9,700.00`).</li>
                                <li><b>Max Static Floor (5%):</b> Fixed at <b>$9,500.00</b>. Tighter active floor governs breach.</li>
                                <li><b>Touch Breach:</b> Any intrabar/tick equity touch at or below the active floor immediately liquidates open positions at taker + slippage and locks the evaluation.</li>
                                <li><b>Profit Target (12%):</b> Reach <b>$11,200.00</b> closed balance with zero open positions after all documented fees &amp; slippage.</li>
                            </ul>
                        </>
                    )}

                    {section === 'APPROVED_TOOLS' && (
                        <>
                            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                                Core Charting Tools Preserved
                            </h3>
                            <p>
                                Your approved <b>VWAP + Delta</b>, <b>Anchored VWAP + Settings</b>, <b>Fibonacci</b>, <b>CVD</b>, and <b>Fixed Range Volume Profile + Delta</b> preserve their exact calculations, settings, and layouts.
                            </p>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
