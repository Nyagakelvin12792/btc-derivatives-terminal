'use client';

import React from 'react';
import * as Popover from '@radix-ui/react-popover';
import { HelpCircle } from 'lucide-react';
import { cn } from '../../lib/ui/cn';

export type MetricGlossaryId =
    | 'GEX'
    | 'GAMMA_REGIME'
    | 'IV_WALLS'
    | 'IMPLIED_VOL'
    | 'REALIZED_VOL'
    | 'SKEW'
    | 'OPEN_INTEREST'
    | 'NET_DRIFT'
    | 'CVD'
    | 'DELTA'
    | 'ABSORPTION'
    | 'EXHAUSTION'
    | 'ACCEPTANCE'
    | 'REJECTION'
    | 'LIQUIDITY_HEATMAP'
    | 'TRADE_BUBBLES'
    | 'TAPE_SPEED'
    | 'FOOTPRINT_IMBALANCE';

export interface MetricEducationEntry {
    id: MetricGlossaryId;
    title: string;
    units: string;
    source: string;
    interpretation: string;
    limitation: string;
    missingBehavior: string;
}

export const METRIC_EDUCATION_CATALOG: Record<MetricGlossaryId, MetricEducationEntry> = {
    GEX: {
        id: 'GEX',
        title: 'Gamma Exposure (GEX)',
        units: 'USD per 1% spot move',
        source: 'Deribit option chain (Black-76 gamma × normalized OI × spot² × 0.01)',
        interpretation: 'Estimates dollar hedging sensitivity across strikes if dealers hold the modeled sign.',
        limitation: 'Modeled assumption (call-positive / put-negative), not directly observed dealer inventory.',
        missingBehavior: 'Shows Unavailable when live/selected option contracts are absent.',
    },
    GAMMA_REGIME: {
        id: 'GAMMA_REGIME',
        title: 'Modeled Gamma Regime',
        units: '+Γ / −Γ · Flip price (USD)',
        source: 'Deribit aggregate net GEX curve across active DTE filter',
        interpretation: 'Above flip (+Γ modeled) favors mean-reversion; below flip (−Γ modeled) favors volatility expansion.',
        limitation: 'Sign depends on assumed dealer positioning and suffers Deribit ~8h OI publication delay.',
        missingBehavior: 'Displays Unknown / Degraded when flip crossing or option feed is unavailable.',
    },
    IV_WALLS: {
        id: 'IV_WALLS',
        title: 'IV Expected-Move Walls',
        units: 'USD strike / ±1σ, ±2σ bounds',
        source: 'Deribit ATM implied volatility & DVOL corridor',
        interpretation: 'Statistical 1-day/horizon expected move boundaries derived from option-implied variance.',
        limitation: 'Implied distribution is forward-looking pricing, not a guaranteed support/resistance boundary.',
        missingBehavior: 'Hidden / Unavailable when live options chain or DVOL observation is stale or missing.',
    },
    IMPLIED_VOL: {
        id: 'IMPLIED_VOL',
        title: 'Implied Volatility (IV)',
        units: 'Annualized %',
        source: 'Deribit public ticker / option summary mark IV',
        interpretation: 'Option market consensus volatility priced into contracts; rising IV increases option premiums.',
        limitation: 'Reflects supply/demand and risk premia as much as expected realized variance.',
        missingBehavior: 'Renders — when no valid non-expired ATM contract exists.',
    },
    REALIZED_VOL: {
        id: 'REALIZED_VOL',
        title: 'Realized Volatility (RV)',
        units: 'Annualized %',
        source: 'Binance historical bar log-returns over matched window',
        interpretation: 'Compare against matched-horizon IV to gauge whether options are pricing rich or cheap variance.',
        limitation: 'Historical sample estimate sensitive to lookback gaps and close-to-close sampling.',
        missingBehavior: 'Reports insufficient coverage if contiguous bar history has gaps.',
    },
    SKEW: {
        id: 'SKEW',
        title: '25-Delta Risk Reversal (Skew)',
        units: 'IV percentage points (25Δ Call − 25Δ Put)',
        source: 'Deribit matched-expiry option surface',
        interpretation: 'Negative values show higher put demand for downside protection; improving skew signals easing put bid.',
        limitation: 'Must compare matched expiries; cross-expiry comparisons mix term structure.',
        missingBehavior: 'Marked Unavailable when sparse wings prevent 25-delta interpolation.',
    },
    OPEN_INTEREST: {
        id: 'OPEN_INTEREST',
        title: 'Open Interest (OI)',
        units: 'BTC / Contracts (underlying-equivalent)',
        source: 'Deribit public instrument summaries',
        interpretation: 'Tracks open positioning at each strike and expiry independently of gamma magnitude.',
        limitation: 'Deribit public OI carries an ~8h reporting delay; intraday builds are lagged.',
        missingBehavior: 'Displays Unavailable rather than zero when feed disconnects.',
    },
    NET_DRIFT: {
        id: 'NET_DRIFT',
        title: 'Options Net Drift',
        units: 'Signed USD premium',
        source: 'Deribit option trades matched to the active DTE/expiry filter',
        interpretation: 'Call buys & put sells add (+); call sells & put buys subtract (−). Compare recent 15m flow with cumulative drift.',
        limitation: 'Multi-leg combos and delta-hedges prevent inferring outright directional conviction from premium alone.',
        missingBehavior: 'Unavailable in replay without recorded Deribit trades; never fakes zero for missing coverage.',
    },
    CVD: {
        id: 'CVD',
        title: 'Cumulative Volume Delta (CVD)',
        units: 'Signed BTC or USD aggressive flow',
        source: 'Binance Perp/Spot aggressor-classified trades or candle taker fields',
        interpretation: 'Cumulative market buy minus market sell volume over contiguous memory/session windows.',
        limitation: 'Does not capture passive limit orders resting on the book; broken sequences segment cleanly.',
        missingBehavior: 'Shows continuity break or unavailable notice during trade-stream gaps.',
    },
    DELTA: {
        id: 'DELTA',
        title: 'Bar / Profile Delta',
        units: 'Signed BTC / USD per candle or price bin',
        source: 'Candle taker buy minus sell (or captured aggTrades in footprint)',
        interpretation: 'Identifies net aggressive buyer vs seller dominance inside each bar or fixed profile row.',
        limitation: 'Historical profile rows summarize an anchor period, not live price response during the current visit.',
        missingBehavior: 'Marks bar-derived approximation vs trade-exact precision.',
    },
    ABSORPTION: {
        id: 'ABSORPTION',
        title: 'Possible Absorption',
        units: 'Aggressive BTC/USD vs tick progress',
        source: 'AMT visit analyzer & JEV rules (uncalibrated research thresholds)',
        interpretation: 'Aggressive volume spikes near a level (>=10 prints, $10k, >45% adverse flow, >1.5x baseline) with stalled price progress.',
        limitation: 'Candidate inference only; requires price reclaim/rejection confirmation rather than assuming reversal.',
        missingBehavior: 'Disabled when live sequenced trade or depth inputs are absent.',
    },
    EXHAUSTION: {
        id: 'EXHAUSTION',
        title: 'Possible Exhaustion',
        units: 'Completed 5s flow decay comparison',
        source: 'Sequenced Binance aggTrades over completed 5-second windows',
        interpretation: 'Aggression drops sharply after testing a level, distinct from simple CVD divergence.',
        limitation: 'Quiet market intervals can mimic exhaustion; confirm with closed-candle structure.',
        missingBehavior: 'Suppressed if trade stream is buffering or stale.',
    },
    ACCEPTANCE: {
        id: 'ACCEPTANCE',
        title: 'Acceptance & Continuation',
        units: 'Consecutive closed candles beyond frozen boundary',
        source: 'Completed 15m chart bars relative to frozen level zone',
        interpretation: 'Two consecutive closes through the frozen level indicate acceptance and trend continuation.',
        limitation: 'Later adverse close back inside the zone invalidates continuation.',
        missingBehavior: 'Stays pending until closed confirmation bars complete.',
    },
    REJECTION: {
        id: 'REJECTION',
        title: 'Rejection',
        units: 'Intrabar excursion & return across boundary (USD / bps)',
        source: 'Executed trades + completed candles against frozen visit zone',
        interpretation: 'Price probes/sweeps beyond the level and closes back inside the approach side within window.',
        limitation: 'Live intrabar probes stay provisional until confirmed by bar close.',
        missingBehavior: 'Continuity gaps close active visits without fabricating rejections.',
    },
    LIQUIDITY_HEATMAP: {
        id: 'LIQUIDITY_HEATMAP',
        title: 'Resting Liquidity Heatmap',
        units: 'Displayed USD resting notional per price bucket',
        source: 'Sequenced Binance diff-depth stream (L2, bounded memory)',
        interpretation: 'Visualizes observed resting limit-order size across timestamped historical depth frames.',
        limitation: 'Canceled orders leave no execution; quotes outside depth window cannot distinguish pull vs fill.',
        missingBehavior: 'Gaps stay blank; isolated snapshots are never stretched into synthetic history.',
    },
    TRADE_BUBBLES: {
        id: 'TRADE_BUBBLES',
        title: 'Tape Trade Bubbles',
        units: 'USD notional per same-side print cluster',
        source: 'Binance aggregate trades grouped by side & timestamp',
        interpretation: 'Highlights large aggressive taker sweeps directly at execution price/time.',
        limitation: 'Percentile/USD filters change display only and never filter underlying calculations.',
        missingBehavior: 'Live only; unavailable in demo or replay without historical tape.',
    },
    TAPE_SPEED: {
        id: 'TAPE_SPEED',
        title: 'Tape Speed & Impact',
        units: 'Prints/sec & price bps per $1M gross USD',
        source: 'Binance aggTrades vs 30–300s baseline excluding last 10s',
        interpretation: 'Compares current execution velocity and price impact against baseline (min 20 prints & $100k).',
        limitation: 'Venues (Perp vs Spot) remain strictly separate.',
        missingBehavior: 'Shows awaiting baseline if sample minimum is unmet.',
    },
    FOOTPRINT_IMBALANCE: {
        id: 'FOOTPRINT_IMBALANCE',
        title: 'Footprint Diagonal Imbalance',
        units: 'Aggressive USD (3x diagonal ratio)',
        source: 'Binance captured aggTrades / closed-bar repair (min $50k larger side, $25k diff)',
        interpretation: 'Three consecutive stacked imbalances mark directional aggression zones; extreme dual-sided bins mark unfinished auction.',
        limitation: 'Incomplete candle trade repair (capped at 4,000 prints/page up to 1h) stays flagged unconfirmed.',
        missingBehavior: 'Missing tape leaves ladder cells blank rather than fabricating anatomy splits.',
    },
};

export interface MetricTooltipProps {
    metricId: MetricGlossaryId;
    label?: string;
    className?: string;
}

export default function MetricTooltip({ metricId, label, className }: MetricTooltipProps) {
    const entry = METRIC_EDUCATION_CATALOG[metricId];
    return (
        <Popover.Root>
            <Popover.Trigger asChild>
                <button
                    type="button"
                    aria-label={label ?? `Explain ${entry.title}`}
                    title={`Explain ${entry.title}`}
                    className={cn(
                        'inline-flex size-4 shrink-0 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer',
                        className,
                    )}
                >
                    <HelpCircle className="size-3" aria-hidden="true" />
                </button>
            </Popover.Trigger>
            <Popover.Portal>
                <Popover.Content
                    sideOffset={6}
                    collisionPadding={12}
                    className="z-[60] w-72 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-left text-[12px] text-[var(--text-primary)] shadow-xl"
                >
                    <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5">
                        <span className="font-semibold text-[var(--text-primary)]">{entry.title}</span>
                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--accent)]">{entry.units}</span>
                    </div>
                    <div className="mt-2 space-y-1.5 text-[11.5px] leading-snug text-[var(--text-secondary)]">
                        <p><strong className="text-[var(--text-primary)]">Source:</strong> {entry.source}</p>
                        <p><strong className="text-[var(--text-primary)]">Read:</strong> {entry.interpretation}</p>
                        <p><strong className="text-[var(--warning)]">Limit:</strong> {entry.limitation}</p>
                        <p><strong className="text-[var(--text-muted)]">Missing data:</strong> {entry.missingBehavior}</p>
                    </div>
                    <Popover.Arrow className="fill-[var(--border-strong)]" />
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
