import {
    MACRO_CATALOG,
    MACRO_METHOD_VERSION,
    type MacroMetricDefinition,
    type MacroObservation,
} from './catalog';
import { evaluateMacroBlackout, type MacroBlackoutStatus, sessionDates } from './macro-calendar';

const DAY_MS = 86_400_000;

export interface MetricLookback {
    date: string;
    value: number;
    absolute: number;
    percent: number | null;
}

export type MacroMetricStatus =
    | 'PRIMARY_VALIDATED'
    | 'DERIVED'
    | 'STALE'
    | 'UNAVAILABLE'
    | 'MISSING'
    | 'ERROR';

export interface MetricViewV1 {
    definition: MacroMetricDefinition;
    latest: MacroObservation | null;
    status: MacroMetricStatus;
    usable: boolean;
    count: number;
    change28: MetricLookback | null;
    change90: MetricLookback | null;
    reason: string;
    trend: { date: string; value: number }[];
}

export interface SvafVote {
    metric: string;
    direction: number;
    weight: number;
    value: number;
    asOf: string;
    reason: string;
}

export interface SvafLayer0Breaker {
    id: string;
    severity: 'CAUTION' | 'HALT';
    message: string;
    metricValue: number | string;
    threshold: string;
}

export interface SvafLayer0Result {
    status: 'GREEN' | 'CAUTION' | 'HALT';
    sizeMultiplier: 1.0 | 0.5 | 0.0;
    breakers: SvafLayer0Breaker[];
    blackout: MacroBlackoutStatus;
}

export interface SvafOptionsHandoffV1 {
    overall: 'SUPPORTIVE' | 'MIXED' | 'RESTRICTIVE' | 'MANUAL_RISK_VETO';
    macro: 'SUPPORTIVE' | 'MIXED' | 'RESTRICTIVE' | 'INSUFFICIENT_DATA';
    fundamentals: 'SUPPORTIVE' | 'MIXED' | 'RESTRICTIVE' | 'INSUFFICIENT_DATA';
    positioning: 'FEARFUL' | 'BALANCED' | 'GREEDY' | 'CROWDED' | 'INSUFFICIENT_DATA';
    layer0: SvafLayer0Result;
    veto: boolean;
    biasScore: number;
    realYieldOverride: boolean;
    support: SvafVote[];
    opposition: SvafVote[];
    missing: string[];
    etf5Sum: number | null;
    coinbasePremiumBps: number | null;
    perpSpotBasisBps: number | null;
    cotNetLeveragedPct: number | null;
    netLiquidity90dPct: number | null;
    realYield28dBps: number | null;
    hyOas28dBps: number | null;
    summary: string;
    methodologyVersion: string;
    coverage: { available: number; total: number };
}

export function lookbackObservation(
    history: readonly MacroObservation[],
    days: number,
): MetricLookback | null {
    const latest = history.at(-1);
    if (!latest) return null;
    const latestMs = Date.parse(latest.asOf);
    const targetMs = latestMs - days * DAY_MS;

    let match: MacroObservation | undefined;
    for (let i = history.length - 1; i >= 0; i--) {
        if (Date.parse(history[i].asOf) <= targetMs) {
            match = history[i];
            break;
        }
    }
    if (!match) return null;
    if (targetMs - Date.parse(match.asOf) > 10 * DAY_MS) return null;

    const abs = latest.value - match.value;
    const pct = match.value === 0 ? null : (abs / Math.abs(match.value)) * 100;
    return {
        date: match.asOf,
        value: match.value,
        absolute: Number(abs.toFixed(4)),
        percent: pct === null ? null : Number(pct.toFixed(3)),
    };
}

export function buildMetricView(
    def: MacroMetricDefinition,
    history: readonly MacroObservation[],
    nowMs: number,
    errors: ReadonlyMap<string, string> = new Map(),
): MetricViewV1 {
    const latest = history.at(-1) ?? null;
    const err = errors.get(def.id) ?? errors.get(def.provider);
    let status: MacroMetricStatus = 'MISSING';
    let reason = err ? `Upstream error: ${err}` : 'No observations retrieved yet.';

    if (latest) {
        const ageDays = (nowMs - Date.parse(latest.asOf)) / DAY_MS;
        if (ageDays > def.maxAgeDays) {
            status = 'STALE';
            reason = `Latest observation (${latest.asOf}) exceeds ${def.maxAgeDays}d freshness budget.`;
        } else if (latest.origin === 'derived') {
            status = 'DERIVED';
            reason = 'Derived deterministically from validated primary series.';
        } else {
            status = 'PRIMARY_VALIDATED';
            reason = `Validated against ${def.provider} schema and plausible range.`;
        }
    } else if (def.id === 'btc_etf_flows' || def.id === 'miner_reserve_change') {
        status = 'UNAVAILABLE';
        reason = err ?? 'Free automated upstream blocked or manual series only; degraded gracefully.';
    }

    return {
        definition: def,
        latest,
        status,
        usable: status === 'PRIMARY_VALIDATED' || status === 'DERIVED',
        count: history.length,
        change28: lookbackObservation(history, 28),
        change90: lookbackObservation(history, 90),
        reason,
        trend: history.slice(-40).map((row) => ({ date: row.asOf, value: row.value })),
    };
}

export function computeEtf5SessionSum(
    history: readonly MacroObservation[],
    nowMs = Date.now(),
): number | null {
    if (history.length === 0) return null;
    const yesterday = new Date(nowMs - DAY_MS).toISOString().slice(0, 10);
    const dates = sessionDates(yesterday, 5);
    if (!dates) return null;
    const byDate = new Map(history.map((r) => [r.asOf.slice(0, 10), r]));
    if (dates.some((d) => !byDate.has(d))) return null;
    const sum = dates.reduce((s, d) => s + byDate.get(d)!.value, 0);
    return Number(sum.toFixed(1));
}

export function evaluateLayer0CircuitBreakers(
    viewsById: Record<string, MetricViewV1>,
    blackout: MacroBlackoutStatus,
): SvafLayer0Result {
    const breakers: SvafLayer0Breaker[] = [];

    // 1. Scheduled Tier-1 Macro Blackout (±2h around FOMC/CPI/NFP)
    if (blackout.severity === 'BLACKOUT_2H' && blackout.nextEvent) {
        breakers.push({
            id: 'MACRO_EVENT_BLACKOUT',
            severity: 'HALT',
            message: `${blackout.nextEvent.name} within ±2h blackout window (${blackout.nextEvent.hoursAway}h).`,
            metricValue: `${blackout.nextEvent.hoursAway}h`,
            threshold: '±2.0h around FOMC/CPI/NFP',
        });
    } else if (blackout.severity === 'ELEVATED_24H' && blackout.nextEvent) {
        breakers.push({
            id: 'MACRO_EVENT_UPCOMING',
            severity: 'CAUTION',
            message: `${blackout.nextEvent.name} within 24h (${blackout.nextEvent.hoursAway}h).`,
            metricValue: `${blackout.nextEvent.hoursAway}h`,
            threshold: '< 24h to Tier-1 macro print',
        });
    }

    // 2. High-Yield OAS Credit Stress
    const hy = viewsById.hy_oas;
    if (hy?.usable && hy.latest) {
        const hy28d = hy.change28?.absolute ?? 0;
        if (hy.latest.value >= 5.0 || hy28d >= 0.5) {
            breakers.push({
                id: 'HY_CREDIT_STRESS',
                severity: 'HALT',
                message: `High-Yield credit spread stress (${hy.latest.value.toFixed(2)}%, 28d ${hy28d >= 0 ? '+' : ''}${(hy28d * 100).toFixed(0)} bps).`,
                metricValue: `${hy.latest.value.toFixed(2)}%`,
                threshold: 'HY OAS >= 5.0% or 28d >= +50 bps',
            });
        } else if (hy28d >= 0.25) {
            breakers.push({
                id: 'HY_CREDIT_WIDENING',
                severity: 'CAUTION',
                message: `High-Yield OAS widened +${(hy28d * 100).toFixed(0)} bps in 28d.`,
                metricValue: `+${(hy28d * 100).toFixed(0)} bps`,
                threshold: '28d >= +25 bps',
            });
        }
    }

    // 3. 10Y Real Yield Spike (> +25 bps in 28d restricts duration & BTC beta)
    const dfii = viewsById.dfii10;
    if (dfii?.usable) {
        const dfii28dBps = (dfii.change28?.absolute ?? 0) * 100;
        if (dfii28dBps > 25) {
            breakers.push({
                id: 'REAL_YIELD_SPIKE',
                severity: 'CAUTION',
                message: `10Y real yield jumped +${dfii28dBps.toFixed(0)} bps over 28d (> +25 bps restrictive override).`,
                metricValue: `+${dfii28dBps.toFixed(0)} bps`,
                threshold: '> +25 bps / 28d',
            });
        }
    }

    // 4. Net Liquidity Contraction
    const netLiq = viewsById.net_liquidity;
    if (netLiq?.usable && netLiq.change90?.percent !== null && netLiq.change90?.percent !== undefined) {
        if (netLiq.change90.percent < -3.0) {
            breakers.push({
                id: 'NET_LIQUIDITY_DRAIN',
                severity: 'CAUTION',
                message: `Fed Net Liquidity shrunk ${netLiq.change90.percent.toFixed(2)}% over 90d.`,
                metricValue: `${netLiq.change90.percent.toFixed(2)}%`,
                threshold: '< -3.0% / 90d',
            });
        }
    }

    // 5. Extreme Perp Funding Crowding
    const funding = viewsById.funding_rate;
    if (funding?.usable && funding.latest && Math.abs(funding.latest.value) > 0.05) {
        breakers.push({
            id: 'FUNDING_EXTREME',
            severity: 'CAUTION',
            message: `Perp 8h funding extreme at ${funding.latest.value >= 0 ? '+' : ''}${funding.latest.value.toFixed(4)}%.`,
            metricValue: `${funding.latest.value.toFixed(4)}%`,
            threshold: '|funding| > 0.05% / 8h',
        });
    }

    const hasHalt = breakers.some((b) => b.severity === 'HALT');
    const hasCaution = breakers.some((b) => b.severity === 'CAUTION');
    return {
        status: hasHalt ? 'HALT' : hasCaution ? 'CAUTION' : 'GREEN',
        sizeMultiplier: hasHalt ? 0.0 : hasCaution ? 0.5 : 1.0,
        breakers,
        blackout,
    };
}

export function assessMacroSvaf(
    histories: Record<string, readonly MacroObservation[]>,
    nowMs = Date.now(),
    errors: ReadonlyMap<string, string> = new Map(),
): {
    views: MetricViewV1[];
    handoff: SvafOptionsHandoffV1;
    healthCounts: { usable: number; total: number; stale: number; unavailable: number };
} {
    const views = MACRO_CATALOG.map((def) => buildMetricView(def, histories[def.id] ?? [], nowMs, errors));
    const byId = Object.fromEntries(views.map((v) => [v.definition.id, v])) as Record<string, MetricViewV1>;

    // Cascade degradation from components to Net Liquidity / Hash Ribbons
    const liqView = byId.net_liquidity;
    if (liqView && liqView.usable && ['walcl', 'wtregen', 'rrponsl'].some((id) => !byId[id]?.usable)) {
        liqView.usable = false;
        liqView.status = 'STALE';
        liqView.reason = 'One or more Federal Reserve liquidity components are stale or unavailable.';
    }
    const hashRibbonView = byId.hash_ribbons;
    if (hashRibbonView && hashRibbonView.usable && !byId.hashrate?.usable) {
        hashRibbonView.usable = false;
        hashRibbonView.status = 'STALE';
        hashRibbonView.reason = 'Underlying hashrate series is degraded.';
    }

    const votes: SvafVote[] = [];
    const missing: string[] = [];

    const addVote = (
        id: string,
        delta: number | null,
        threshold: number,
        polarity: number,
        weight: number,
        reason: string,
    ) => {
        const view = byId[id];
        if (!view?.usable || delta === null) {
            missing.push(id);
            return;
        }
        const direction = delta > threshold ? polarity : delta < -threshold ? -polarity : 0;
        votes.push({
            metric: id,
            direction,
            weight,
            value: Number(delta.toFixed(3)),
            asOf: view.latest!.asOf,
            reason,
        });
    };

    const netLiq90dPct = byId.net_liquidity?.change90?.percent ?? null;
    const hyOas28dAbs = byId.hy_oas?.change28?.absolute ?? null;
    const dfii10_28dAbs = byId.dfii10?.change28?.absolute ?? null;
    const etf5Sum = computeEtf5SessionSum(histories.btc_etf_flows ?? [], nowMs);
    const stable28dPct = byId.stablecoin_mcap?.change28?.percent ?? null;
    const cbPremLatest = byId.coinbase_premium_bps?.usable ? byId.coinbase_premium_bps.latest?.value ?? null : null;

    addVote('net_liquidity', netLiq90dPct, 0.5, 1, 25, '90d Net Liquidity % change');
    addVote('hy_oas', hyOas28dAbs, 0.05, -1, 20, '28d High-Yield OAS change (pp)');
    addVote('dfii10', dfii10_28dAbs, 0.05, -1, 20, '28d 10Y Real Yield change (pp)');
    addVote('stablecoin_mcap', stable28dPct, 1.0, 1, 15, '28d USD stablecoin supply % change');
    if (etf5Sum !== null) {
        addVote('btc_etf_flows', etf5Sum, 100, 1, 15, '5-session US Spot BTC ETF net flows ($M)');
    }
    if (cbPremLatest !== null) {
        addVote('coinbase_premium_bps', cbPremLatest, 5, 1, 15, 'Coinbase Premium Index (bps)');
    }

    const realYieldOverride = Boolean(byId.dfii10?.usable && (dfii10_28dAbs ?? 0) > 0.25);
    const netDirScore = votes.reduce((s, v) => s + v.direction, 0);
    const macro: SvafOptionsHandoffV1['macro'] =
        votes.length < 2
            ? 'INSUFFICIENT_DATA'
            : realYieldOverride
              ? 'RESTRICTIVE'
              : netDirScore >= 2
                ? 'SUPPORTIVE'
                : netDirScore <= -2
                  ? 'RESTRICTIVE'
                  : 'MIXED';

    // Fundamentals
    const fundamentalVotes: SvafVote[] = [];
    if (byId.mvrv?.usable && byId.mvrv.latest) {
        const val = byId.mvrv.latest.value;
        const dir = val < 1.1 ? 1 : val > 3.5 ? -1 : 0;
        fundamentalVotes.push({
            metric: 'mvrv',
            direction: dir,
            weight: 10,
            value: Number(val.toFixed(3)),
            asOf: byId.mvrv.latest.asOf,
            reason: 'MVRV long-horizon valuation ratio',
        });
    } else {
        missing.push('mvrv');
    }
    if (byId.hash_ribbons?.usable && byId.hash_ribbons.latest) {
        const val = byId.hash_ribbons.latest.value;
        const dir = val > 1.02 ? 1 : val < 0.98 ? -1 : 0;
        fundamentalVotes.push({
            metric: 'hash_ribbons',
            direction: dir,
            weight: 10,
            value: Number(val.toFixed(4)),
            asOf: byId.hash_ribbons.latest.asOf,
            reason: '30d/60d Hashrate recovery ratio',
        });
    } else {
        missing.push('hash_ribbons');
    }

    const fundamentals: SvafOptionsHandoffV1['fundamentals'] =
        fundamentalVotes.length === 0
            ? 'INSUFFICIENT_DATA'
            : fundamentalVotes.some((v) => v.direction === -1)
              ? 'RESTRICTIVE'
              : fundamentalVotes.some((v) => v.direction === 1)
                ? 'SUPPORTIVE'
                : 'MIXED';

    // Positioning
    const fundingView = byId.funding_rate;
    const fgView = byId.fear_greed;
    let positioning: SvafOptionsHandoffV1['positioning'] = 'INSUFFICIENT_DATA';
    if (fundingView?.usable && fundingView.latest && fgView?.usable && fgView.latest) {
        if (Math.abs(fundingView.latest.value) > 0.025) positioning = 'CROWDED';
        else if (fgView.latest.value <= 25) positioning = 'FEARFUL';
        else if (fgView.latest.value >= 75) positioning = 'GREEDY';
        else positioning = 'BALANCED';
    } else if (fundingView?.usable && fundingView.latest) {
        positioning = Math.abs(fundingView.latest.value) > 0.025 ? 'CROWDED' : 'BALANCED';
    }

    const blackout = evaluateMacroBlackout(nowMs);
    const layer0 = evaluateLayer0CircuitBreakers(byId, blackout);

    const overall: SvafOptionsHandoffV1['overall'] =
        layer0.status === 'HALT'
            ? 'MANUAL_RISK_VETO'
            : macro === 'RESTRICTIVE' || fundamentals === 'RESTRICTIVE'
              ? 'RESTRICTIVE'
              : macro === 'SUPPORTIVE' && positioning !== 'CROWDED'
                ? 'SUPPORTIVE'
                : 'MIXED';

    const allVotes = [...votes, ...fundamentalVotes];
    const totalWeight = allVotes.reduce((s, v) => s + v.weight, 0);
    const weightedDir = allVotes.reduce((s, v) => s + v.direction * v.weight, 0);
    const biasScore = totalWeight > 0 ? Math.max(-100, Math.min(100, Math.round((weightedDir / totalWeight) * 100))) : 0;

    const support = allVotes.filter((v) => v.direction > 0);
    const opposition = allVotes.filter((v) => v.direction < 0);

    const usableCount = views.filter((v) => v.usable).length;
    const staleCount = views.filter((v) => v.status === 'STALE').length;
    const unavailableCount = views.length - usableCount - staleCount;

    const summary =
        layer0.status === 'HALT'
            ? `LAYER 0 HALT: ${layer0.breakers.map((b) => b.message).join(' ')}`
            : `${macro} liquidity & rates (${support.length} supportive, ${opposition.length} restrictive), ${fundamentals} on-chain health, ${positioning} derivatives positioning.`;

    return {
        views,
        healthCounts: {
            usable: usableCount,
            total: views.length,
            stale: staleCount,
            unavailable: unavailableCount,
        },
        handoff: {
            overall,
            macro,
            fundamentals,
            positioning,
            layer0,
            veto: layer0.status === 'HALT',
            biasScore,
            realYieldOverride,
            support,
            opposition,
            missing: [...new Set(missing)],
            etf5Sum,
            coinbasePremiumBps: cbPremLatest === null ? null : Number(cbPremLatest.toFixed(2)),
            perpSpotBasisBps:
                byId.perp_spot_basis_bps?.usable && byId.perp_spot_basis_bps.latest
                    ? Number(byId.perp_spot_basis_bps.latest.value.toFixed(2))
                    : null,
            cotNetLeveragedPct:
                byId.cme_cot_net_leveraged?.usable && byId.cme_cot_net_leveraged.latest
                    ? Number(byId.cme_cot_net_leveraged.latest.value.toFixed(2))
                    : null,
            netLiquidity90dPct: netLiq90dPct,
            realYield28dBps: dfii10_28dAbs === null ? null : Number((dfii10_28dAbs * 100).toFixed(1)),
            hyOas28dBps: hyOas28dAbs === null ? null : Number((hyOas28dAbs * 100).toFixed(1)),
            summary,
            methodologyVersion: MACRO_METHOD_VERSION,
            coverage: { available: usableCount, total: views.length },
        },
    };
}
