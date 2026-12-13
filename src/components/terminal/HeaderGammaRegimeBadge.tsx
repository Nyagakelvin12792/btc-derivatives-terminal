'use client';

import React, { useEffect, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { getGammaRegimeHud, subscribeGammaRegimeHud, type GammaRegimeHudPayload } from '../../lib/workspace/hover-bus';
import { formatTerminalPrice } from './terminal-theme';
import MetricTooltip from './MetricTooltip';

/**
 * Compact header badge replacing permanent full-plot gamma captions.
 * Surfaces modeled gamma sign, offscreen/in-view flip price, local pin context,
 * and model-assumption disclosure inside an interactive popover.
 */
export default function HeaderGammaRegimeBadge() {
    const [hud, setHud] = useState<GammaRegimeHudPayload | null>(() => getGammaRegimeHud());

    useEffect(() => {
        setHud(getGammaRegimeHud());
        return subscribeGammaRegimeHud((next) => setHud(next));
    }, []);

    const regime = hud?.regime ?? 'UNKNOWN';
    const isUnknown = regime === 'UNKNOWN' || !hud || hud.optionsDegraded;
    const isPositive = !isUnknown && regime === 'POSITIVE';

    const label = isUnknown
        ? 'Γ Unknown'
        : isPositive
          ? '+Γ Modeled'
          : hud.localPinActive
            ? '−Γ · Pin'
            : '−Γ Modeled';

    const badgeClasses = isUnknown
        ? 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
        : isPositive
          ? 'border-[var(--bull)]/40 bg-[var(--bull-soft)] text-[var(--bull)]'
          : hud?.localPinActive
            ? 'border-[var(--warning)]/45 bg-[var(--warning-soft)] text-[var(--warning)]'
            : 'border-[var(--bear)]/40 bg-[var(--bear-soft)] text-[var(--bear)]';

    const flipLabel =
        !hud || isUnknown || hud.gammaFlip === null || hud.gammaFlip <= 0
            ? 'Unavailable'
            : `${formatTerminalPrice(hud.gammaFlip)} (${
                  hud.flipPosition === 'IN_VIEW'
                      ? 'In view'
                      : hud.flipPosition === 'ABOVE_VIEW'
                        ? 'Above view'
                        : hud.flipPosition === 'BELOW_VIEW'
                          ? 'Below view'
                          : 'Unknown'
              })`;

    return (
        <Popover.Root>
            <Popover.Trigger asChild>
                <button
                    type="button"
                    data-testid="header-gamma-regime-badge"
                    data-regime={isUnknown ? 'UNKNOWN' : regime}
                    aria-label={`Modeled gamma regime: ${label}`}
                    title="Inspect modeled dealer gamma regime, flip level, and pin context"
                    className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border px-2 text-[11px] font-semibold tabular-nums transition-colors hover:brightness-110 cursor-pointer ${badgeClasses}`}
                >
                    <span>{label}</span>
                </button>
            </Popover.Trigger>
            <Popover.Portal>
                <Popover.Content
                    align="start"
                    sideOffset={6}
                    data-testid="header-gamma-regime-popover"
                    className="z-[80] w-72 rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 font-sans text-xs text-[var(--text-primary)] shadow-2xl space-y-2 tabular-nums"
                >
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5">
                        <strong className="text-[12px] font-semibold">Modeled Gamma Regime</strong>
                        <MetricTooltip metricId="GAMMA_REGIME" />
                    </div>
                    <div className="space-y-1 text-[11px]">
                        <div className="flex items-center justify-between">
                            <span className="text-[var(--text-secondary)]">Active regime</span>
                            <span className="font-semibold">{label}</span>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-[var(--text-secondary)]">Gamma Flip</span>
                            <span className="font-semibold">{flipLabel}</span>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-[var(--text-secondary)]">Local pin context</span>
                            <span className="font-medium">
                                {isUnknown ? 'Unknown' : hud?.localPinActive ? 'Active near spot' : 'Inactive'}
                            </span>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-[var(--text-secondary)]">Flip crossings</span>
                            <span className="font-medium">{hud?.crossingsCount ?? 0}</span>
                        </div>
                    </div>
                    <p className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 text-[10.5px] leading-relaxed text-[var(--text-secondary)]">
                        Assumes dealer long calls / short puts derived from delayed Deribit OI (−8h window). Not directly observed dealer inventory.
                    </p>
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
