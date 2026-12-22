'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Archive, Breakdown, DvolHistory, Scenarios, WallTrail } from './OptionsHistory';
import { WallPlans, useWallWatch } from './WallPlans';
import { validFlow } from '../../lib/options/flow-freshness';
import { capture } from '../../lib/options/observations';
import {
    computeIndependentRankings,
    contractsFromLabFactors,
    evaluateWallCompetition,
    inspectWall,
    observe,
    realized,
    selectWallLevels,
    type Observation,
} from '../../lib/options/options-lab';
import {
    useUx21Store,
    type OptionsWallCount,
    type OptionsWallMetricMode,
} from '../../lib/dashboard/ux21-store';
import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';
import type { TerrainDataContractV2 } from '../../lib/terrain/types';
import { TIMEFRAME_SECONDS, type ChartTimeframe } from './types';

const num = (value?: number | null, places = 1) =>
    value == null || !Number.isFinite(value) ? '—' : value.toLocaleString('en-US', { maximumFractionDigits: places });
const pct = (v?: number | null) => (v == null ? '—' : num(v) + '%');
const utc = (t: number) => new Date(t).toISOString().slice(5, 19).replace('T', ' ') + ' UTC';
const money = (v?: number | null) =>
    v == null
        ? '—'
        : v.toLocaleString('en-US', {
              style: 'currency',
              currency: 'USD',
              notation: 'compact',
              maximumFractionDigits: 2,
          });

type Props = {
    data: TerrainDataContractV2;
    scope: string;
    replay: boolean;
    drift: NetDriftSummaryV1 | null;
    bars: readonly { time: number; close: number }[];
    tf: ChartTimeframe;
    venue: string;
};
export default function OptionsLab({ data, scope, replay, drift, bars, tf, venue }: Props) {
    const dialog = useRef<HTMLDialogElement>(null);
    const lab = !replay && data.dataMode !== 'DEGRADED' ? data.lab : null;
    const live = data.dataMode === 'LIVE';
    const key = 'btc-wall-c1:' + scope;
    const [history, setHistory] = useState<{ key: string; rows: Observation[]; hours?: Observation[] }>({
        key: '',
        rows: [],
    });
    const [error, setError] = useState(false);
    const [clock, setClock] = useState(() => Date.now());
    useEffect(() => {
        const id = setInterval(() => setClock(Date.now()), 15000);
        return () => clearInterval(id);
    }, []);
    const stale = !!lab && live && !validFlow(new Date(lab.asOf).toISOString(), Math.max(clock, Date.now()), true);
    useEffect(() => {
        if (!lab || !live || stale || !lab.terms.length || Date.now() - lab.asOf > 90000) return;
        let active = true;
        void capture(key, lab)
            .then(({ rows, hours }) => {
                if (active) {
                    setHistory({ key, rows, hours });
                    setError(false);
                }
            })
            .catch(() => {
                if (active) setError(true);
            });
        return () => {
            active = false;
        };
    }, [key, lab, live, stale]);
    const first = lab?.terms[0];
    const log = history.key === key && live ? history.rows : [];
    const now: Observation | null =
        lab && first ? (log.find((x) => x.at === lab.asOf) ?? observe(lab, first.expiry)) : null;
    const rows: Observation[] = now ? [...log.filter((x) => x.at < now.at), now] : [];

    const watch = useWallWatch(scope, live && !stale ? (lab ?? null) : null, live && !stale ? now : null);
    const baseline = rows.find((x) => x.expiry === first?.expiry && x.move && x.forward);
    const consume = (base?: Observation | null) =>
        base?.forward && base.move && lab ? pct((100 * Math.abs(lab.spot - base.forward)) / base.move) : '—';
    const flips = data.keyLevels?.gammaFlip?.crossings ?? [];
    const audit = drift?.audit;
    const warnings = rows.length
        ? (['put', 'call'] as const).filter((k) => (rows.at(-1)?.[k]?.margin ?? 100) <= 10)
        : [];
    const [tab, setTab] = useState('Walls');
    const [pick, setPick] = useState<number | null>(null);
    useEffect(() => setPick(null), [key]);
    const {
        optionsWallMetric,
        optionsCallWallCount,
        optionsPutWallCount,
        optionsShowOriginalWall,
        optionsShowMigrationHistory,
        setOptionsWallMetric,
        setOptionsCallWallCount,
        setOptionsPutWallCount,
        setOptionsShowOriginalWall,
        setOptionsShowMigrationHistory,
    } = useUx21Store(
        useShallow((s) => ({
            optionsWallMetric: s.optionsWallMetric,
            optionsCallWallCount: s.optionsCallWallCount,
            optionsPutWallCount: s.optionsPutWallCount,
            optionsShowOriginalWall: s.optionsShowOriginalWall,
            optionsShowMigrationHistory: s.optionsShowMigrationHistory,
            setOptionsWallMetric: s.setOptionsWallMetric,
            setOptionsCallWallCount: s.setOptionsCallWallCount,
            setOptionsPutWallCount: s.setOptionsPutWallCount,
            setOptionsShowOriginalWall: s.setOptionsShowOriginalWall,
            setOptionsShowMigrationHistory: s.setOptionsShowMigrationHistory,
        })),
    );
    const d2Rankings = useMemo(() => {
        if (!lab) return null;
        const contracts = contractsFromLabFactors(lab);
        return computeIndependentRankings(contracts, lab.spot, {
            expiryScope: { label: scope, predicate: () => true },
            assumption: 'CALL_POS_PUT_NEG_ASSUMPTION',
        });
    }, [lab, scope]);
    const snapshot: Observation | null = rows.find((r) => r.at === pick) ?? now;
    const prior = snapshot ? rows.filter((x) => x.at < snapshot.at).at(-1) : undefined;
    const summary = data.summary;
    const volSamples = rows.filter((r) => r.expiry === first?.expiry && r.atm != null);
    const rank =
        first?.atm != null && volSamples.length >= 20
            ? pct((volSamples.filter((r) => r.atm! <= first.atm!).length / volSamples.length) * 100)
            : '—';
    return (
        <>
            <button
                className="shrink-0 px-2 text-xs font-semibold text-[var(--text-primary)]"
                title="Options evidence and wall history"
                onClick={() => dialog.current?.showModal()}
            >
                Options
                {!stale && live && warnings.length > 0 && (
                    <span className="ml-1 text-[var(--accent)]">● {warnings.join('/')} close</span>
                )}
            </button>
            {live && !stale && watch.notice && (
                <span
                    role="status"
                    className="fixed right-4 top-14 z-50 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 text-xs text-[var(--text-primary)]"
                >
                    {watch.notice}
                </span>
            )}
            <dialog
                ref={dialog}
                aria-label="Options evidence"
                className="m-auto w-[min(94vw,740px)] max-h-[84vh] overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 text-sm tabular-nums text-[var(--text-primary)] shadow-xl backdrop:bg-black/50"
            >
                <header className="flex justify-between gap-2">
                    <b>BTC options · Deribit · {scope}</b>
                    <button onClick={() => dialog.current?.close()}>Close</button>
                </header>
                {!lab || !first || !now || !snapshot ? (
                    <p className="py-5">
                        {replay
                            ? 'No synchronized options snapshots for this replay.'
                            : 'No verified chain in this selection.'}
                    </p>
                ) : (
                    <>
                        <p className="my-2 text-xs">
                            {!live ? 'Demo · illustrative' : stale ? 'Stale · capture paused' : 'Observed'} ·{' '}
                            {utc(lab.asOf)} · Spot {moneyFull(lab.spot)} · {num(summary.contractsCount)} contracts{' '}
                            {live && ' · OI delayed 8h'}
                        </p>
                        <nav className="flex flex-wrap gap-1 border-b border-[var(--border-strong)]">
                            {['Walls', 'Volatility', 'Gamma', 'Drift', 'Archive'].map((k) => (
                                <button
                                    key={k}
                                    aria-pressed={tab === k}
                                    onClick={() => setTab(k)}
                                    className={
                                        'px-3 py-2 ' +
                                        (tab === k
                                            ? 'border-b-2 border-current font-semibold text-[var(--accent)]'
                                            : '')
                                    }
                                >
                                    {k}
                                </button>
                            ))}
                        </nav>
                        <div className="space-y-3 py-3 text-xs leading-5">
                            {tab === 'Walls' && (
                                <>
                                    <div
                                        data-testid="d2-wall-controls"
                                        className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2 text-xs"
                                    >
                                        <label className="flex items-center gap-1">
                                            <span className="text-[var(--text-secondary)]">Ranking</span>
                                            <select
                                                data-testid="d2-ranking-metric-select"
                                                className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--text-primary)]"
                                                value={optionsWallMetric}
                                                onChange={(e) =>
                                                    setOptionsWallMetric(e.target.value as OptionsWallMetricMode)
                                                }
                                            >
                                                <option value="GROSS_SIDE_GEX">Gross Side GEX</option>
                                                <option value="NET_GEX">Net GEX (Assumed)</option>
                                                <option value="OI">Open Interest</option>
                                            </select>
                                        </label>
                                        <label className="flex items-center gap-1">
                                            <span className="text-[var(--text-secondary)]">Calls</span>
                                            <select
                                                data-testid="d2-call-count-select"
                                                className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1 py-0.5 text-[var(--text-primary)]"
                                                value={optionsCallWallCount}
                                                onChange={(e) =>
                                                    setOptionsCallWallCount(Number(e.target.value) as OptionsWallCount)
                                                }
                                            >
                                                {[0, 1, 2, 3].map((n) => (
                                                    <option key={n} value={n}>
                                                        {n}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                        <label className="flex items-center gap-1">
                                            <span className="text-[var(--text-secondary)]">Puts</span>
                                            <select
                                                data-testid="d2-put-count-select"
                                                className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1 py-0.5 text-[var(--text-primary)]"
                                                value={optionsPutWallCount}
                                                onChange={(e) =>
                                                    setOptionsPutWallCount(Number(e.target.value) as OptionsWallCount)
                                                }
                                            >
                                                {[0, 1, 2, 3].map((n) => (
                                                    <option key={n} value={n}>
                                                        {n}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                        <label className="flex cursor-pointer items-center gap-1">
                                            <input
                                                data-testid="d2-show-original-wall"
                                                type="checkbox"
                                                checked={optionsShowOriginalWall}
                                                onChange={(e) => setOptionsShowOriginalWall(e.target.checked)}
                                            />
                                            <span>Original wall</span>
                                        </label>
                                        <label className="flex cursor-pointer items-center gap-1">
                                            <input
                                                data-testid="d2-show-migration-history"
                                                type="checkbox"
                                                checked={optionsShowMigrationHistory}
                                                onChange={(e) => setOptionsShowMigrationHistory(e.target.checked)}
                                            />
                                            <span>Migration history</span>
                                        </label>
                                    </div>
                                    {d2Rankings && (optionsCallWallCount > 0 || optionsPutWallCount > 0) && (
                                        <div
                                            data-testid="d2-ranked-walls-grid"
                                            className="grid gap-2 sm:grid-cols-2"
                                        >
                                            {(['put', 'call'] as const).map((side) => {
                                                const count = side === 'call' ? optionsCallWallCount : optionsPutWallCount;
                                                if (count === 0) return null;
                                                const ranking =
                                                    optionsWallMetric === 'OI'
                                                        ? d2Rankings[side].oi
                                                        : optionsWallMetric === 'NET_GEX'
                                                          ? d2Rankings[side].netGex
                                                          : d2Rankings[side].grossSideGex;
                                                const items = selectWallLevels(ranking, count);
                                                const competition = evaluateWallCompetition(
                                                    ranking.leader ? Math.abs(ranking.leader.value) : null,
                                                    ranking.runner ? Math.abs(ranking.runner.value) : null,
                                                );
                                                const prefix = side === 'call' ? 'C' : 'P';
                                                const obsState = inspectWall(rows, side, snapshot.at);
                                                return (
                                                    <section
                                                        key={side}
                                                        data-testid={`d2-side-card-${side}`}
                                                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5"
                                                    >
                                                        <div className="mb-1.5 flex items-center justify-between gap-2">
                                                            <b className="text-[var(--text-primary)]">
                                                                {side === 'call' ? 'Calls' : 'Puts'} ·{' '}
                                                                {optionsWallMetric === 'OI'
                                                                    ? 'OI (BTC)'
                                                                    : optionsWallMetric === 'NET_GEX'
                                                                      ? 'Net GEX (assumed)'
                                                                      : 'Gross Side GEX'}
                                                            </b>
                                                            <span
                                                                className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]"
                                                                title="Unvalidated monitoring band based on runner/leader magnitude ratio"
                                                            >
                                                                {competition.ratio != null
                                                                    ? `${competition.ratio.toFixed(2)} · `
                                                                    : ''}
                                                                {competition.band}
                                                            </span>
                                                        </div>
                                                        {items.length === 0 ? (
                                                            <p className="text-[var(--text-secondary)]">
                                                                No eligible {side} strikes in {scope}.
                                                            </p>
                                                        ) : (
                                                            <div className="space-y-1">
                                                                {items.map((item) => (
                                                                    <details
                                                                        key={`${side}-${item.strike}`}
                                                                        className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1"
                                                                    >
                                                                        <summary className="flex cursor-pointer items-center justify-between gap-2 tabular-nums">
                                                                            <span className="font-semibold">
                                                                                {prefix}
                                                                                {item.rank} {num(item.strike, 0)}
                                                                            </span>
                                                                            <span>
                                                                                {optionsWallMetric === 'OI'
                                                                                    ? `${num(item.value, 1)} BTC`
                                                                                    : money(item.value)}
                                                                            </span>
                                                                            <span className="text-[var(--text-secondary)]">
                                                                                {item.concentrationPct != null
                                                                                    ? `${Math.round(item.concentrationPct)}%`
                                                                                    : '—'}
                                                                            </span>
                                                                        </summary>
                                                                        <div className="mt-1 space-y-0.5 border-t border-[var(--border-subtle)] pt-1 text-[11px] text-[var(--text-secondary)]">
                                                                            <div>
                                                                                OI {num(item.oi, 2)} BTC · Scope {scope} ·
                                                                                OI delayed ~8h
                                                                            </div>
                                                                            {optionsShowOriginalWall &&
                                                                                item.rank === 1 &&
                                                                                obsState?.original != null && (
                                                                                    <div>
                                                                                        Original leader{' '}
                                                                                        {num(obsState.original, 0)} · Run{' '}
                                                                                        {num(
                                                                                            (snapshot.at - obsState.since) /
                                                                                                60000,
                                                                                            0,
                                                                                        )}{' '}
                                                                                        min
                                                                                    </div>
                                                                                )}
                                                                            {optionsWallMetric === 'NET_GEX' && (
                                                                                <div>
                                                                                    Assumed sign: calls +, puts − · Dealer
                                                                                    inventory unverified
                                                                                </div>
                                                                            )}
                                                                            {item.expiryContributions.length > 0 && (
                                                                                <div>
                                                                                    Expiries:{' '}
                                                                                    {item.expiryContributions
                                                                                        .slice(0, 4)
                                                                                        .map(
                                                                                            (ec) =>
                                                                                                `${ec.expiryStr} (${money(ec.grossDollarGammaPer1Pct)})`,
                                                                                        )
                                                                                        .join(', ')}
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    </details>
                                                                ))}
                                                                {items.length < count && (
                                                                    <p className="text-[11px] text-[var(--text-secondary)]">
                                                                        Only {items.length} eligible {side} strike
                                                                        {items.length === 1 ? '' : 's'} available.
                                                                    </p>
                                                                )}
                                                            </div>
                                                        )}
                                                    </section>
                                                );
                                            })}
                                        </div>
                                    )}
                                    {live && !stale && !pick && (
                                        <WallPlans key={scope} lab={lab} scope={scope} rows={rows} watch={watch} />
                                    )}
                                    <div className="flex flex-wrap items-center gap-2">
                                        <b>Observed history</b>
                                        <select
                                            className="max-w-full bg-[var(--bg-surface)]"
                                            aria-label="Wall observation"
                                            value={snapshot === now ? '' : snapshot.at}
                                            onChange={(e) => setPick(Number(e.target.value) || null)}
                                        >
                                            <option value="">Latest</option>
                                            {rows
                                                .slice(0, -1)
                                                .reverse()
                                                .map((r) => (
                                                    <option key={r.at} value={r.at}>
                                                        {utc(r.at)} · P {num(r.put?.leader.strike)} · C{' '}
                                                        {num(r.call?.leader.strike)}
                                                    </option>
                                                ))}
                                        </select>
                                        <span>Spot {moneyFull(snapshot.spot)}</span>
                                    </div>
                                    <div className="grid gap-2 sm:grid-cols-2">
                                        {(['put', 'call'] as const).map((side) => {
                                            const state = inspectWall(rows, side, snapshot.at);
                                            if (!state) return <div key={side}>No {side} concentration</div>;
                                            const { wall } = state;
                                            return (
                                                <section
                                                    key={side}
                                                    className="rounded-lg border border-[var(--border-strong)] p-3"
                                                >
                                                    <div className="flex justify-between">
                                                        <b>
                                                            {side === 'call' ? 'Call' : 'Put'} ·{' '}
                                                            {wall.gross ? 'gross' : 'net'} GEX
                                                        </b>
                                                        <b className="text-[var(--accent)]">
                                                            {state.moved
                                                                ? 'Migrated'
                                                                : state.competing
                                                                  ? 'Competing'
                                                                  : ''}
                                                        </b>
                                                    </div>
                                                    <div className="py-2 text-xl font-semibold">
                                                        {state.moved && num(state.prior) + ' → '}
                                                        {num(wall.leader.strike)}
                                                    </div>
                                                    <p>
                                                        Original {num(state.original)} · First seen {utc(rows[0].at)}
                                                    </p>
                                                    <p>
                                                        Current run since {utc(state.since)} ·{' '}
                                                        {num((snapshot.at - state.since) / 60000)} min
                                                    </p>
                                                    <p>
                                                        Leader OI {num(wall.leader.oi)} BTC · Δ{' '}
                                                        {num(state.leaderChange, 3)}
                                                    </p>
                                                    {state.moved && (
                                                        <p>Previous strike Δ OI {num(state.priorChange, 3)} BTC</p>
                                                    )}
                                                    <p>
                                                        Runner-up {num(wall.runner?.strike)} · Δ OI{' '}
                                                        {num(state.runnerChange, 3)}
                                                    </p>
                                                    <p>
                                                        Third {num(wall.third?.strike)} ·{' '}
                                                        {wall.directional ? 'Spot eligible' : 'All strikes fallback'} ·{' '}
                                                        {wall.margin === 0 ? 'Tied · ' : ''}GEX gap {pct(wall.margin)} ·{' '}
                                                        {money(wall.leader.score)} vs {money(wall.runner?.score)}
                                                    </p>
                                                    {snapshot.evidence?.[side] ? (
                                                        <Breakdown value={snapshot.evidence[side]} />
                                                    ) : snapshot === now && log.at(-1)?.evidence?.[side] ? (
                                                        <div>
                                                            Last sample {utc(log.at(-1)!.at)}
                                                            <Breakdown value={log.at(-1)?.evidence?.[side]} />
                                                        </div>
                                                    ) : null}
                                                    {snapshot === now && (
                                                        <p>
                                                            Largest {side} OI · {num(lab[side].oiWall)} ·{' '}
                                                            {num(lab[side].oi)} BTC
                                                        </p>
                                                    )}
                                                </section>
                                            );
                                        })}
                                    </div>
                                    {live && optionsShowMigrationHistory && (
                                        <WallTrail
                                            key={key}
                                            rows={rows.filter((r) => r.at <= snapshot.at)}
                                            scope={scope}
                                            onPick={setPick}
                                        />
                                    )}
                                    {prior && (
                                        <p>
                                            Since {utc(prior.at)} · Spot Δ {num(snapshot.spot - prior.spot)} ·{' '}
                                            {prior.expiry !== snapshot.expiry
                                                ? 'Front expiry changed'
                                                : 'ATM IV Δ ' +
                                                  num(
                                                      snapshot.atm == null || prior.atm == null
                                                          ? null
                                                          : snapshot.atm - prior.atm,
                                                      2,
                                                  ) +
                                                  ' pts'}{' '}
                                            · {num((snapshot.at - prior.at) / 60000)} minutes elapsed.{' '}
                                            {snapshot.at - prior.at > 120000
                                                ? 'Gap in observations. Exact change time unknown.'
                                                : ''}
                                        </p>
                                    )}
                                    <p>
                                        Competing means the runner-up is within 10% of the leading exposure. Rankings
                                        favor strikes on the corresponding side of spot. Spot, IV, time and the expiry
                                        mix all affect rank. A move alone does not identify new positions or confirm a
                                        reversal.
                                    </p>
                                    <p>
                                        {error
                                            ? 'Local recording unavailable.'
                                            : live
                                              ? 'Local history · first plus recent observations, up to 180 per filter. Captured while open.'
                                              : 'Demo history is not saved.'}{' '}
                                        OI covers contracts with usable IV. Public OI is delayed eight hours. A fresh
                                        mark does not establish fresh positioning. Δ OI compares adjacent observations.
                                        Gaps over two minutes restart the run.
                                    </p>
                                </>
                            )}
                            {tab === 'Archive' && live && (
                                <Archive
                                    key={key}
                                    hours={history.key === key ? (history.hours ?? []) : []}
                                    scope={scope}
                                />
                            )}
                            {tab === 'Archive' && !live && <p>Archive requires live mode.</p>}
                            {tab === 'Volatility' && (
                                <>
                                    {live && <DvolHistory />}
                                    <div className="overflow-x-auto">
                                        <table className="w-full whitespace-nowrap text-right">
                                            <thead>
                                                <tr>
                                                    {['Expiry', 'ATM IV', '10Δ RR', '25Δ RR', 'RV', 'IV − RV'].map(
                                                        (h) => (
                                                            <th className="p-1" key={h}>
                                                                {h}
                                                            </th>
                                                        ),
                                                    )}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {lab.terms.map((t) => {
                                                    const rv = live
                                                        ? realized(bars, TIMEFRAME_SECONDS[tf], t.days, lab.asOf)
                                                        : null;
                                                    return (
                                                        <tr
                                                            key={t.expiry}
                                                            className="border-t border-[var(--border-strong)]"
                                                        >
                                                            <td className="p-1">
                                                                {t.expiry} · {num(t.days, 3)}d
                                                            </td>
                                                            <td>{pct(t.atm)}</td>
                                                            <td>{num(t.rr10, 2)}</td>
                                                            <td>{num(t.rr25, 2)}</td>
                                                            <td>{pct(rv)}</td>
                                                            <td>
                                                                {num(
                                                                    rv !== null && t.atm !== null ? t.atm - rv : null,
                                                                    2,
                                                                )}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                    <p title="Absolute distance from the reference forward divided by forward × annual IV × square root of years remaining.">
                                        {first.expiry} · Frozen ±{moneyFull(baseline?.move)} ({consume(baseline)} used)
                                        · Current ±{moneyFull(now.move)} ({consume(now)} used) · Frozen at{' '}
                                        {baseline ? utc(baseline.at) : '—'}
                                    </p>
                                    <p>
                                        ATM IV percentile {rank} · {volSamples.length} local observations for this front
                                        expiry. Requires 20.
                                    </p>
                                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                                        {first.smile.map((v, i) => (
                                            <div className="rounded border border-[var(--border-strong)] p-2" key={i}>
                                                {
                                                    [
                                                        '10Δ put',
                                                        '25Δ put',
                                                        'ATM put',
                                                        'ATM call',
                                                        '25Δ call',
                                                        '10Δ call',
                                                    ][i]
                                                }
                                                <b className="block">{pct(v)}</b>
                                            </div>
                                        ))}
                                    </div>
                                    <p>
                                        RR = call IV minus put IV in percentage points. ATM averages put and call IV
                                        interpolated at the forward. Unbracketed strikes or deltas show —. RV uses
                                        closed {venue} {tf} log returns over the nearest whole-bar horizon, annualized
                                        on 365 days. Missing or insufficient candles show —.
                                    </p>
                                </>
                            )}
                            {tab === 'Gamma' && (
                                <>
                                    <p className="text-base">
                                        Modeled GEX {money(summary.netGex)} / 1% · Reversed signs{' '}
                                        {money(-summary.netGex)}
                                    </p>
                                    <p>
                                        Crossings in ±30% scan ·{' '}
                                        {flips.length ? flips.map((v) => num(v, 2)).join(' / ') : 'None detected'}
                                    </p>
                                    <p>
                                        Vanna {money(summary.totalVannaExposure)} per IV point · Charm{' '}
                                        {money(summary.totalCharmExposure)} per elapsed day
                                    </p>
                                    <div className="grid grid-cols-2 gap-2">
                                        {lab.stress.map((v, i) => (
                                            <div key={i} className="rounded border border-[var(--border-strong)] p-3">
                                                {['Spot −1%', 'Spot +1%', 'IV +5 pts', 'One day later'][i]}
                                                <b className="block text-base">{money(v)}</b>
                                            </div>
                                        ))}
                                    </div>
                                    {live && lab.marks && (
                                        <details className="rounded-lg border border-[var(--border-strong)] p-2">
                                            <summary className="cursor-pointer font-semibold">
                                                Exchange marks · {lab.marks.checked} checked · {lab.marks.outside}{' '}
                                                outside tolerance
                                            </summary>
                                            <p>
                                                Inverse BTC premium against the same contract’s forward and IV. Absolute
                                                tolerance {lab.marks.tolerance} BTC per BTC. Mean error{' '}
                                                {lab.marks.mean?.toFixed(7) ?? '—'} BTC. Skipped {lab.marks.skipped} ·
                                                IV clipped {lab.marks.clipped} · time floored {lab.marks.floored}.
                                            </p>
                                            {lab.marks.worst && (
                                                <p>
                                                    Largest difference · {lab.marks.worst.instrument} · forward{' '}
                                                    {num(lab.marks.worst.forward, 2)} · mark {lab.marks.worst.mark} ·
                                                    model {lab.marks.worst.model.toFixed(7)} BTC · book{' '}
                                                    {lab.marks.worst.timestamp
                                                        ? utc(lab.marks.worst.timestamp)
                                                        : 'timestamp unavailable'}
                                                </p>
                                            )}
                                            <p>
                                                Excludes unavailable marks or forwards, clipped IV and floored time.
                                                This checks pricing consistency using exchange inputs. It does not
                                                measure dealer positions.
                                            </p>
                                        </details>
                                    )}
                                    <Scenarios lab={lab} flips={flips} />
                                    <p>
                                        Scenario GEX holds OI fixed, keeps forward/spot ratios constant and drops
                                        expired contracts. Black-76, zero rate, ACT/365. Model inputs use a 15-minute
                                        minimum tenor and IV bounds of 5–300%. {lab.spotFallback} spot substitutes. BTC
                                        OI × forward gamma × forward × spot × 0.01. Calls positive, puts negative by
                                        assumption. Dealer positions are unknown. Deribit BTC options only.
                                    </p>
                                </>
                            )}
                            {tab === 'Drift' &&
                                (!live || !drift || !audit || !drift.tradeCount ? (
                                    <p>No live prints to reconcile.</p>
                                ) : (
                                    <>
                                        <p>
                                            {clock - Date.parse(drift.fetchedAt) > 90000 ? 'Stale tape · ' : ''}
                                            {audit.matched && audit.verified
                                                ? 'Signed premiums matched'
                                                : 'Unverified tape'}{' '}
                                            · {audit.unique} unique prints ·{' '}
                                            {drift.historyComplete ? 'Full' : 'Partial'} 24h ·{' '}
                                            {utc(Date.parse(drift.fetchedAt))}
                                        </p>
                                        <p className="text-base">
                                            Cumulative {money(audit.net)} · 15m Δ {money(drift.recent15mDriftUsd)} · 60m
                                            Δ {money(drift.recent60mDriftUsd)}
                                        </p>
                                        <p>
                                            {audit.duplicates} repeated IDs removed · {audit.rejected} rejected ·{' '}
                                            {audit.combos} flagged combo legs included
                                        </p>
                                        <p>
                                            USD premium = BTC amount × BTC price × index. Buys add, sells subtract. Net
                                            = signed calls minus signed puts. Delayed block prints may revise prior
                                            totals. Multi-leg trades obscure directional intent. Recent changes cover
                                            observed prints only.
                                        </p>
                                    </>
                                ))}
                        </div>
                    </>
                )}
            </dialog>
        </>
    );
}
function moneyFull(value?: number | null) {
    return value == null ? '—' : '$' + num(value, 2);
}
