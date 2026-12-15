'use client';

import React, { useEffect, useState } from 'react';
import { getOhlcHud, subscribeOhlcHud, type OhlcHudPayload } from '../../lib/workspace/hover-bus';

function fmtOhlc(v: number): string {
    return Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—';
}

/**
 * Isolated top-toolbar OHLC leaf component. Subscribes directly to hover-bus
 * so candle crosshair updates stay zero-re-render for CalmMarketTerminal.
 */
export default function HeaderOhlcReadout() {
    const [hud, setHud] = useState<OhlcHudPayload | null>(() => getOhlcHud());

    useEffect(() => {
        setHud(getOhlcHud());
        return subscribeOhlcHud((next) => setHud(next));
    }, []);

    if (!hud) {
        return (
            <div
                data-testid="header-ohlc-readout"
                data-hovered="false"
                aria-label="Candle OHLC readout"
                className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]"
            >
                <span>O —</span>
                <span>H —</span>
                <span>L —</span>
                <span>C —</span>
            </div>
        );
    }

    const bull = hud.delta >= 0;

    return (
        <div
            data-testid="header-ohlc-readout"
            data-hovered={hud.isHovered ? 'true' : 'false'}
            aria-label={hud.isHovered ? 'Hovered candle OHLC' : 'Latest candle OHLC'}
            className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]"
        >
            <span>
                O <strong className="font-semibold text-[var(--text-primary)]">{fmtOhlc(hud.open)}</strong>
            </span>
            <span>
                H <strong className="font-semibold text-[var(--bull)]">{fmtOhlc(hud.high)}</strong>
            </span>
            <span>
                L <strong className="font-semibold text-[var(--bear)]">{fmtOhlc(hud.low)}</strong>
            </span>
            <span>
                C <strong className="font-semibold text-[var(--flow-blue)]">{fmtOhlc(hud.close)}</strong>
            </span>
            <span className={bull ? 'font-semibold text-[var(--bull)]' : 'font-semibold text-[var(--bear)]'}>
                {bull ? '+' : ''}
                {hud.delta.toFixed(1)} ({bull ? '+' : ''}
                {hud.changePct.toFixed(2)}%)
            </span>
            {hud.ivSummary && (
                <span
                    data-testid="iv-walls-ohlc-summary"
                    className="hidden xl:inline border-l border-[var(--border-subtle)] pl-2 text-[var(--gold)]"
                >
                    {hud.ivSummary}
                </span>
            )}
        </div>
    );
}
