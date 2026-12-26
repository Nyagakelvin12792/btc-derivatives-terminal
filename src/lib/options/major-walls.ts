import type { DeribitOptionTrade } from '../deribit/client.server';
import { calculateBlack76Greeks } from '../quant/engine';
import { parseDeribitExpiryToUtcMs } from './net-drift';
import type { Lab, IndependentRankingsResult } from './options-lab';
import { minute, type closedMinutes } from './wall-confluence';

export function isZeroDteLab(lab: Lab, at: number) {
    const expiry = lab.factors[0]?.[2];
    return Number.isFinite(expiry) && lab.asOf <= at && expiry > at && expiry <= lab.asOf + 86400000 &&
        lab.factors.every(f => f[2] === expiry);
}

export type Side = 'call' | 'put';
export type Tape = ReturnType<typeof closedMinutes>;
export type WallFlow = {
    strike: number; net: number; gross: number; calls: number; puts: number;
    excluded: number; trades: number; matched: number;
    deltaUsd: number | null; grossDelta: number; acceleration?: number | null;
};

// Only the reconciled tape, using the same closed minute boundary as Binance.
// No access to today's option chain for historical trade Greeks.
export function wallFlows(trades: readonly DeribitOptionTrade[], expiries: ReadonlySet<string>, end: number) {
    const rows = new Map<number, WallFlow>();
    for (const t of trades) {
        if (t.timestampMs < end - 15 * minute || t.timestampMs >= end ||
            !expiries.has(t.expiryStr.toUpperCase())) continue;
        const r: WallFlow = rows.get(t.strike) ?? {
            strike: t.strike, net: 0, gross: 0, calls: 0, puts: 0,
            excluded: 0, trades: 0, matched: 0, deltaUsd: 0, grossDelta: 0, acceleration: 0,
        };
        rows.set(t.strike, r);
        const sign = t.direction === 'buy' ? 1 : -1;
        r.gross += t.premiumUsd;
        if (t.optionType === 'call') r.calls += sign * t.premiumUsd;
        else r.puts += sign * t.premiumUsd;
        r.net = r.calls - r.puts;
        if (t.combo || t.block) {
            r.excluded += t.premiumUsd;
            continue;
        }
        r.trades++;
        const expiry = parseDeribitExpiryToUtcMs(t.expiryStr);
        if (!expiry || expiry <= t.timestampMs || !(t.ivPct > 0) || !Number.isFinite(t.ivPct) ||
            !(t.strike > 0) || !(t.amountBtc > 0) || !(t.indexPriceUsd > 0)) continue;
        // Trade IV is in percent. No expiry forward on public prints, so this
        // zero-carry estimate uses the trade's BTC index as a forward proxy.
        const years = (expiry - t.timestampMs) / 31536000000;
        const { delta } = calculateBlack76Greeks(t.indexPriceUsd, t.strike, years, t.ivPct / 100, 0, t.optionType);
        const value = sign * delta * t.amountBtc * t.indexPriceUsd;
        if (!Number.isFinite(value)) continue;
        r.matched++;
        r.deltaUsd = (r.deltaUsd ?? 0) + value;
        r.grossDelta += Math.abs(value);
        // Change in signed flow between adjacent five-minute windows.
        if (t.timestampMs >= end - 10 * minute)
            r.acceleration = (r.acceleration ?? 0) + (t.timestampMs >= end - 5 * minute ? value : -value);
    }
    for (const r of rows.values()) if (!r.trades || r.matched !== r.trades) r.acceleration = r.deltaUsd = null;
    return { end, expiries: [...expiries].sort(), rows: [...rows.values()] };
}

export type ExpiryReading = { expiry: number; oi: number; delta: number };
export type Exposure = {
    oi: number; dex: number; gex: number; contracts: string;
    optionDelta: number | null;
    expiries: ExpiryReading[];
    pricing?: { spot: number; forward: number; iv: number; tte: number };
};
export type Frame = { at: number; scope: string; levels: Record<string, Exposure> };
export const wallKey = (side: Side, strike: number) => side + '/' + strike;

export function exposureFrame(lab: Lab, rankings: IndependentRankingsResult, scope: string): Frame {
    const levels: Record<string, Exposure> = {};
    const invalid = new Set<string>();
    const groups = new Map<string, Set<number>>();
    for (const [strike, put, expiry, oi, iv, ratio, tte] of lab.factors) {
        const side = put ? 'put' : 'call';
        const id = wallKey(side, strike);
        const contracts = groups.get(id) ?? new Set<number>();
        if (![strike, expiry, oi, iv, ratio, tte, lab.spot].every(Number.isFinite) ||
            expiry <= lab.asOf || strike <= 0 || lab.spot <= 0 || oi < 0 || iv <= 0 || ratio <= 0 ||
            tte <= 0 || contracts.has(expiry)) {
            invalid.add(id);
            continue;
        }
        contracts.add(expiry);
        groups.set(id, contracts);
        const { delta } = calculateBlack76Greeks(lab.spot * ratio, strike, tte, iv, 0, side);
        const row: Exposure = levels[id] ??= {
            oi: 0, dex: 0, gex: 0, contracts: '', optionDelta: null, expiries: [],
        };
        if (scope === '0D') row.pricing = {spot: lab.spot, forward: lab.spot * ratio, iv, tte};
        row.expiries.push({ expiry, oi, delta });
        row.dex += Math.abs(delta) * oi * lab.spot;
        row.oi += oi;
    }
    for (const side of ['call', 'put'] as const) {
        for (const row of rankings[side].grossSideGex.ranked) {
            const id = wallKey(side, row.strike);
            if (levels[id]) levels[id].gex = row.value;
        }
    }
    for (const [key, row] of Object.entries(levels)) {
        if (invalid.has(key) || !Number.isFinite(row.dex)) delete levels[key];
        else {
            row.expiries.sort((a,b) => a.expiry - b.expiry);
            row.contracts = row.expiries.map(x => x.expiry).join(',');
            // Keep the signed Black-76 delta, separate from unsigned dollar exposure.
            if (row.oi > 0) row.optionDelta = row.expiries.reduce((sum,x) => sum + x.delta * x.oi, 0) / row.oi;
        }
    }
    return { at: lab.asOf, scope, levels };
}

export function sampleFrames(frames: Frame[], frame: Frame) {
    const last = frames.at(-1);
    const epoch = (at: number) => Math.floor((at - 28800000) / 86400000);
    if (!last || last.scope !== frame.scope || last.at > frame.at || frame.at - last.at > 90000 ||
        epoch(last.at) !== epoch(frame.at)) return [frame];
    const kept = frames.filter(f => frame.at - f.at <= 16 * minute);
    if (frame.at - last.at >= 30000) kept.push(frame);
    return kept;
}
export function compareFrame(now: Frame, frames: Frame[], key: string) {
    const prior = frames.filter(f => f.scope === now.scope && now.at - f.at >= 15 * minute &&
        now.at - f.at <= 16 * minute).at(-1);
    const a = prior?.levels[key], b = now.levels[key];
    if (!a || !b || a.contracts !== b.contracts) return null;
    const pct = (v: number, old: number) => old > 0 && Number.isFinite(v / old) ? 100 * (v / old - 1) : null;
    const optionDelta = a.optionDelta == null || b.optionDelta == null ? null : b.optionDelta - a.optionDelta;
    return { oi: pct(b.oi, a.oi), dex: pct(b.dex, a.dex), gex: pct(b.gex, a.gex), optionDelta };
}

export type Changes = ReturnType<typeof compareFrame>;

export function strikeMetrics(frame: Frame, history: Frame[], strike: number) {
    const sideMetrics = (side: Side) => {
        const key = wallKey(side, strike);
        return { level: frame.levels[key] as Exposure | undefined, change: compareFrame(frame, history, key) };
    };
    return { call: sideMetrics('call'), put: sideMetrics('put') };
}

export function formatDelta(value?: number | null) {
    if (value == null || !Number.isFinite(value)) return '—';
    const rounded = Number(value.toFixed(3));
    return (rounded > 0 ? '+' : '') + rounded.toFixed(3);
}

export function formatOI(value?: number | null) {
    if (value == null || !Number.isFinite(value)) return '—';
    if (value > 0 && value < .01) return '<0.01';
    return value.toLocaleString('en-US', {maximumFractionDigits: 2});
}
export function positioning(c: Changes) {
    if (!c || c.oi == null || c.dex == null || c.gex == null) return 'Collecting';
    if (c.oi > 0 && c.dex > 0 && c.gex > 0) return 'Building';
    if (c.oi < 0 && c.dex < 0 && c.gex < 0) return 'Unwinding';
    if (c.oi === 0) return c.dex === 0 && c.gex === 0 ? 'Flat' : 'OI flat';
    return 'Diverging';
}

// A structural change is context, never evidence of dealer direction.
// A pre-test lean and a move already observed are deliberately separate.
export function wallRead(side: Side, strike: number, flow: WallFlow | null | undefined, tape: Tape) {
    const read = (label: string, reason: string, direction = 0, tested = false) =>
        ({ label, reason, direction, tested });
    if (flow === null || (flow && flow.strike !== strike)) return read('Waiting', 'No verified 15-minute options window.');
    if (!flow) return read('No trades', 'No prints at this strike in the selected expiries.');
    if (flow.trades < 3 || flow.gross <= 0 || flow.excluded >= flow.gross / 2)
        return read('Thin', 'Fewer than three ordinary prints or insufficient single-leg premium.');
    if (flow.deltaUsd == null || flow.matched !== flow.trades)
        return read('Partial', 'Missing trade inputs prevent a complete Delta Flow estimate.');
    if (!flow.grossDelta || Math.abs(flow.net) < .2 * flow.gross ||
        Math.abs(flow.deltaUsd) < .2 * flow.grossDelta)
        return read('Balanced', 'One or both flow imbalances are below 20%.');
    const d = Math.sign(flow.deltaUsd);
    if (d !== Math.sign(flow.net)) return read('Mixed', 'Net Drift and Delta Flow disagree.');
    if (!tape) return read('Waiting', 'Waiting for 15 complete, aligned price and volume bars.');
    const { bars, delta } = tape;
    const call = side === 'call';
    const lo = strike * .999, hi = strike * 1.001;
    const touched = bars.some((b,i) => i >= 10 && i <= 12 && b.low <= hi && b.high >= lo &&
        (call ? bars[i-1].close < lo : bars[i-1].close > hi));
    if (Math.sign(delta) !== d) return read('Mixed', 'Venue CVD does not confirm the options flow.', 0, touched);
    if (!touched) return read(d > 0 ? 'Up pressure' : 'Down pressure',
        'Both options flows and CVD agree. No qualifying wall test with two later closes.', d);
    const closes = bars.slice(-2);
    const move = closes.every(b => b.close > hi) ? 1 : closes.every(b => b.close < lo) ? -1 : 0;
    if (!move) return read('Testing', 'Two closes outside the same edge of the band are still needed.', 0, true);
    if (move !== d) return read('Mixed', 'Price moved against the options flow and CVD.', 0, true);
    return read(call ? (d > 0 ? 'Broke above' : 'Rejected') : (d > 0 ? 'Bounced' : 'Broke below'),
        'Price closed twice ' + (d > 0 ? 'above' : 'below') + ' the band with matching CVD and options flow.', d, true);
}

type RankedRead = { strike: number; side: Side; change?: Changes; read: ReturnType<typeof wallRead> };
// Nearest displayed major calls and puts only. A shared strike never
// contributes the same flow twice. A tested move takes priority over pressure.
export function panelBias<T extends RankedRead>(rows: T[], spot: number) {
    const near = (side:Side) => rows.filter(r => r.side === side &&
        (r.read.tested || (side === 'call' ? r.strike >= spot : r.strike <= spot)))
        .sort((a,b) => Math.abs(a.strike-spot) - Math.abs(b.strike-spot))[0];
    const nearest = [near('call'),near('put')].filter((x): x is T => !!x);
    const tested = rows.filter(r=>r.read.tested);
    const focus = tested.length ? tested : nearest;
    const signs = new Set(focus.map(x=>x.read.direction).filter(Boolean));
    const conflict = signs.size > 1 || focus.some(x=>x.read.label === 'Mixed');
    const direction = conflict ? 0 : focus.every(x=>x.read.direction !== 0) ? (focus[0]?.read.direction ?? 0) : 0;
    const label = conflict ? 'Mixed' : !direction ? 'No clear bias' :
        direction > 0 ? 'Bullish' : 'Bearish';
    const reasons = focus.map(r => {
        const context = positioning(r.change ?? null);
        return (r.side === 'call' ? 'Call ' : 'Put ') + r.strike.toLocaleString('en-US') + ' · ' + r.read.label +
            (context === 'Collecting' ? '' : ' · ' + context);
    });
    return {label, direction, reasons, focus, tested:tested.length>0};
}

// Reprice using the same spot-squared units as the major-wall ranking.
// The fixed waterfall assigns interactions to the later step.
export function decomposeGex(now: Frame, history: Frame[], strike: number, side: Side) {
    const key = wallKey(side,strike);
    const prior = history.findLast(f => f.scope === now.scope && now.at-f.at>=15*minute && now.at-f.at<=16*minute);
    const a = prior?.levels[key], b = now.levels[key];
    if (!a?.pricing || !b?.pricing || a.contracts!==b.contracts) return null;
    const x=a.pricing, y=b.pricing;
    const calc=(spot:number,forward:number,iv:number,tte:number)=>
        calculateBlack76Greeks(forward,strike,tte,iv,0,side).gamma*b.oi*spot*spot*.01;
    const oi=calc(x.spot,x.forward,x.iv,x.tte);
    const price=calc(y.spot,y.forward,x.iv,x.tte);
    const iv=calc(y.spot,y.forward,y.iv,x.tte);
    return {oi:oi-a.gex, price:price-oi,iv:iv-price,time:b.gex-iv};
}
