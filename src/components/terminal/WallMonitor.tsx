import { rankSample } from '../../lib/options/wall-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import type { BinanceHistorySnapshot, MarketVenue } from '../../lib/binance/types';
import type { ClassifiedTradeV1 } from '../../lib/orderflow/contracts';
import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';
import type { Lab } from '../../lib/options/options-lab';
import { rankOptionSnapshot, observedCallTests } from '../../lib/options/call-walls';
import { closedMinutes, minute } from '../../lib/options/wall-confluence';
import { validFlow } from '../../lib/options/flow-freshness';
import { isZeroDteLab } from '../../lib/options/major-walls';
import { snapshot, report, review, horizons, models, retestStats } from '../../lib/options/wall-validation';
import type { CloudReport } from '../../lib/options/cloud-walls';
import { journal } from '../../lib/options/wall-journal';
import { useTerminalStore, useUx21Store } from '../../lib/dashboard/store';
import { useWallExposure } from './useWallExposure';
import { MajorWalls } from './MajorWalls';
import { expiryBands, expiryBand, labels, studies, validResearchRow } from '../../lib/options/wall-research';
import { WallResearch } from './WallResearch';
import './major-walls.css';

type Props = {
    scope: string;
    venue: MarketVenue;
    live: boolean;
    lab?: Lab | null;
    drift: NetDriftSummaryV1 | null;
    trades: readonly ClassifiedTradeV1[];
};
type RecordBook = Awaited<ReturnType<typeof journal>>;
const pct = (v: number | null) => (v == null ? '—' : (v * 100).toFixed(1) + '%');

const cloudScope = JSON.stringify(['BINANCE_PERP', '0D', 2, 2]);

async function readCloud(signal: AbortSignal, previous?: CloudReport): Promise<CloudReport> {
    const read = async (suffix: string) => {
        const response = await fetch('/api/cron/wall-validation' + suffix, { signal });
        if (!response.ok) throw Error('Cloud report unavailable');
        const page: CloudReport = await response.json();
        if (page?.scope !== '0D' || !page.last || !Array.isArray(page.events) || !Number.isInteger(page.total) ||
            page.total > 5000 || page.total < page.events.length) throw Error('Invalid report');
        return page;
    };
    const result = await read('');
    while (result.events.length < result.total) {
        const before = result.events[0]?.forMinute;
        if (!before) throw Error('Incomplete report');
        // Reuse settled history only. Pending tests must continue to refresh.
        const cached = previous?.events.filter(e => e.forMinute < before) ?? [];
        if (cached.length + result.events.length === result.total && cached.every(e => e.checked >= 60)) {
            result.events.unshift(...cached);
            break;
        }
        const page = await read('?before=' + before);
        if (!page.events.length || page.events.some(e => e.forMinute >= before)) throw Error('Missing page');
        result.events.unshift(...page.events);
    }
    if (result.events.length !== result.total) throw Error('Report changed during refresh');
    return result;
}

function Validation({ book, scope, cloud = false, zeroDte = cloud }: {
    book: Pick<RecordBook, 'events' | 'fit'>; scope: string; cloud?: boolean; zeroDte?: boolean;
}) {
    const [h, set] = useState(2);
    const [cohort, setCohort] = useState('all');
    const [side, filter] = useState('both');
    const [model, select] = useState(3);
    const [expiry, term] = useState('all');
    const [vol, regime] = useState('all');
    const events = useMemo(
        () =>
            book.events.filter(
                (e) =>
                    validResearchRow(e) &&
                    (side === 'both' || side === e.side) &&
                    (cohort === 'all' || cohort === e.signals?.cohort) &&
                    (expiry === 'all' || expiryBand(e) === +expiry) &&
                    (vol === 'all' || e.volatility >= 0.005 === (vol === 'high')),
            ),
        [book, side, expiry, vol, cohort],
    );
    const [cost, setCost] = useState(14);
    const stats = useMemo(() => report(events, h, cost), [events, h, cost]);
    const n = (o: string) => events.filter((e) => e.outcomes[h] === o).length;
    const retests = retestStats(events, horizons[h]);
    const subset = events.filter((e) => e.absorptionProxy != null);
    function download() {
        const url = URL.createObjectURL(
            new Blob([JSON.stringify({ version: 2, labels, studies, filters: {side, expiry, vol, cohort}, source: cloud ? 'cloud' : 'browser', scope, models, horizons, events })], {
                type: 'application/json',
            }),
        );
        const link = document.createElement('a');
        link.href = url;
        link.download = 'wall-tests.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return (
        <div className="wv">
            <div className="wv-controls">
                <select aria-label="Outcome horizon" value={h} onChange={(e) => set(+e.target.value)}>
                    {horizons.map((v, i) => (
                        <option key={v} value={i}>
                            {v} min
                        </option>
                    ))}
                </select>
                <select aria-label="Wall side" value={side} onChange={(e) => filter(e.target.value)}>
                    <option value="both">All walls</option>
                    <option value="call">Calls</option>
                    <option value="put">Puts</option>
                </select>
                <select aria-label="Time to expiry" value={expiry} onChange={e => term(e.target.value)}>
                    <option value="all">All 0DTE hours</option>
                    {expiryBands.map((label,i)=><option key={label} value={i}>{label}</option>)}
                </select>
                <select aria-label="Flow agreement" value={cohort} onChange={e => setCohort(e.target.value)}>
                    <option value="all">All flow regimes</option>
                    {['Aligned','Divergent','Neutral','Unavailable'].map(c=><option key={c}>{c}</option>)}
                </select>
                <select aria-label="Volatility regime" value={vol} onChange={(e) => regime(e.target.value)}>
                    <option value="all">All volatility</option>
                    <option value="high">15m RV ≥ 0.5%</option>
                    <option value="low">15m RV &lt; 0.5%</option>
                </select>
                <button disabled={!events.length} onClick={download}>
                    Export tests
                </button>
            </div>
            <WallResearch events={events} h={h} />
            <h3>Wall visits · first confirmed exit</h3>
            <div className="wv-summary">
                {['Hold', 'Break', 'Unresolved', 'Pending', 'Missing'].map((o) => (
                    <span key={o}>
                        {o}
                        <b>{n(o)}</b>
                    </span>
                ))}
            </div>
            <p>
                {events.filter((e) => e.reclaim && e.outcomes[h] === 'Hold').length} sweep reclaims ·{' '}
                {subset.filter((e) => e.absorptionProxy).length} possible absorptions from {subset.length} touches
                with verified in-band trades.
            </p>
            <p>
                <strong>Repeat absorption · {horizons[h]}m</strong> · {retests.possible} possible
                {' '}in {retests.verified} verified wall minutes · {retests.unknown} unverified
            </p>
            <details>
                <summary>Original 15m directional benchmark</summary>
            {h === 0 && side === 'both' && expiry === 'all' && cohort === 'all' && vol === 'all' && (
                <p>
                    <strong>D vs A · {review(events, stats, zeroDte)}</strong>
                </p>
            )}
            <p>
                {stats.paired} paired tests {h === 0 ? '/ 500 review target' : '· 15m forecasts checked at ' + horizons[h] + 'm'} · {stats.called} baseline forecasts from{' '}
                {stats.done} resolved tests · {stats.eligible} complete cases
            </p>
            <h3>Forecast comparison</h3>
            <p>
                {book.fit
                    ? 'Trained on ' + book.fit.n + ' earlier tests.'
                    : 'Collecting training data. Daily fitting starts after 40 eligible tests, including 10 holds and 10 breaks.'}{' '}
                Only later paired tests enter the comparison.
            </p>
            <div className="wv-scroll">
                <table>
                    <thead>
                        <tr>
                            <th>Model</th>
                            <th>Accuracy</th>
                            <th>Hold precision</th>
                            <th>Break precision</th>
                            <th>Brier ↓</th>
                            <th>Lift vs A · 95% CI</th>
                        </tr>
                    </thead>
                    <tbody>
                        {stats.stats.map((r, i) => (
                            <tr key={r.name}>
                                <th>{r.name}</th>
                                <td>{pct(r.acc)}</td>
                                <td>{pct(r.hold)}</td>
                                <td>{pct(r.breaks)}</td>
                                <td>{r.brier?.toFixed(3) ?? '—'}</td>
                                <td>
                                    {i && r.acc != null
                                        ? ((r.acc - stats.stats[0].acc!) * 100).toFixed(1) +
                                          ' pp' +
                                          (r.ci
                                              ? ' [' + r.ci.map((x) => (x * 100).toFixed(1)).join(', ') + ']'
                                              : '')
                                        : '—'}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <details>
                <summary>Paper return after costs · {stats.paper} tests</summary>
                <label>
                    Round-trip fees and slippage (bps){' '}
                    <input
                        type="number"
                        min={0}
                        max={500}
                        value={cost}
                        onChange={(e) => setCost(Math.max(0, Math.min(500, +e.target.value)))}
                    />
                </label>
                <p>
                    Illustrative cost assumption. Enter at the next minute open only if it remains inside the wall
                    band. Exit at the {horizons[h]}-minute close, including unresolved tests.
                </p>
                {stats.stats.map((r) => (
                    <p key={r.name}>
                        {r.name} · {r.meanBps == null ? '—' : r.meanBps.toFixed(1) + ' bps per test'}
                    </p>
                ))}
            </details>
            <details>
                <summary>Hold probability calibration</summary>
                <select aria-label="Calibration model" value={model} onChange={(e) => select(+e.target.value)}>
                    {models.map((m, i) => (
                        <option key={m} value={i}>
                            {m}
                        </option>
                    ))}
                </select>
                <table>
                    <thead>
                        <tr>
                            <th>Predicted</th>
                            <th>Observed</th>
                            <th>Tests</th>
                        </tr>
                    </thead>
                    <tbody>
                        {stats.stats[model].bins.map((b, i) => (
                            <tr key={i}>
                                <th>
                                    {i * 20}–{(i + 1) * 20}%
                                </th>
                                <td>{pct(b.n ? b.held / b.n : null)}</td>
                                <td>{b.n}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </details>
            </details>
            <details>
                <summary>Recent wall tests · UTC</summary>
                {events
                    .slice(-20)
                    .reverse()
                    .map((e) => (
                        <p key={e.forMinute + '/' + e.strike}>
                            {new Date(e.forMinute).toISOString().slice(0, 16).replace('T', ' ')} · {e.side}{' '}
                            {e.strike.toLocaleString()} · {e.outcomes[h]}
                            {e.reclaim && e.outcomes[h] === 'Hold' ? ' · Reclaim' : ''}
                            {e.absorptionProxy ? ' · Possible absorption' : ''}
                            {e.retests?.some(r => r.offset <= horizons[h] && r.absorption) &&
                                ' · Repeat at ' + e.retests.filter(r => r.offset <= horizons[h] && r.absorption)
                                    .map(r => '+' + r.offset + 'm').join(', ')}
                        </p>
                    ))}
            </details>
            <details>
                <summary>Rules and coverage</summary>
                <p>
                    Forecasts freeze before an approach enters the ±0.10% band. Only selected call walls approached
                    from below and puts from above qualify. Two consecutive later closes outside one edge decide
                    the result. A return after a sweep counts as a reclaim.
                </p>
                <p>
                    Possible absorption requires at least 20% aggressive imbalance into the wall inside the band
                    and a close back at or behind the strike. Later minutes count only while the same strike, side and expiry
                    remain monitored. Only in-band prints count. Gaps stay unknown. Absorption can only enter a later forecast.
                </p>
                <p>
                    In the original benchmark, A uses pre-touch flow pressure. A missing input or an indecisive baseline excludes the touch
                    from paired scoring. B adds option delta, C adds both OIs, D adds both groups and E also adds
                    GEX and DEX changes. The models target 15 minutes. Longer windows check the same forecasts.
                    Intervals use whole UTC days after 10 days of tests. Review requires 500 paired tests, a
                    5-point accuracy gain, positive lower confidence bound, lower Brier score, positive paper
                    return and gains across sides and volatility regimes{zeroDte ? '.' : ' and across maturities.'}
                </p>
            </details>
            <p>Shadow only · {cloud ? 'Server observations' : 'Live terminal sessions on this browser'} · No automatic promotion or orders.</p>
        </div>
    );
}

export function WallMonitor({ scope, live, lab, drift, venue, trades }: Props) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [open, setOpen] = useState(false),
        [validation, show] = useState(false);
    const call = useUx21Store((s) => s.optionsCallWallCount),
        put = useUx21Store((s) => s.optionsPutWallCount);
    const zeroDte = scope === '0D';
    const switchToFront = useTerminalStore(s => s.setDteFilter);
    const key = JSON.stringify(['v2', venue, '0D', call, put]);
    const [source, setSource] = useState<'cloud' | 'browser'>();
    const cloud = useQuery<CloudReport>({
        queryKey: ['cloud-wall-tests-0d-v2'],
        enabled: open && validation,
        refetchInterval: 60000,
        staleTime: 15000,
        retry: 1,
        queryFn: ({ signal, client, queryKey }) => readCloud(signal, client.getQueryData<CloudReport>(queryKey)),
    });
    const remote = cloud.data;
    const showCloud = source ? source === 'cloud' : !!remote;
    const rankings = useMemo(() => rankOptionSnapshot(live ? lab : null, scope), [lab, scope, live]);
    const { frame, history } = useWallExposure(lab, rankings, scope, live);
    const [state, save] = useState<{ key: string; book: RecordBook | null }>();
    const [now, clock] = useState(() => Date.now());
    useEffect(() => {
        const id = setInterval(() => clock(Date.now()), 5000);
        return () => clearInterval(id);
    }, []);
    const prices = useQuery({
        queryKey: ['major-wall-bars', venue],
        enabled: live,
        refetchInterval: 15000,
        staleTime: 10000,
        retry: 1,
        queryFn: async ({ signal }) => {
            const res = await fetch('/api/binance/history?interval=1m&limit=180&venue=' + venue, { signal });
            if (!res.ok) throw Error('No price coverage');
            const page: BinanceHistorySnapshot = await res.json();
            if (
                page.dataMode !== 'LIVE' ||
                page.interval !== '1m' ||
                page.symbol !== 'BTCUSDT' ||
                page.source !== venue ||
                !Array.isArray(page.candles)
            )
                throw Error('Invalid feed');
            return page;
        },
    });
    const prior = useQuery({
        queryKey: ['wall-observed-holds', scope],
        enabled: live && open && !scope.includes(' · '),
        staleTime: 60000,
        retry: 1,
        queryFn: async ({ signal }) => {
            const res = await fetch('/api/options/iv-walls/history?limit=168&dte=' + encodeURIComponent(scope), {
                signal,
            });
            if (!res.ok) return null;
            const data = await res.json();
            return data.dteBucket === scope && Array.isArray(data.reactions?.events)
                ? data.reactions.events
                : null;
        },
    });
    const page = live && prices.isSuccess ? prices.data : null;
    const window = drift?.wallFlows15m;
    const at = Math.max(now, prices.dataUpdatedAt);
    const ready = !!(
        frame &&
        lab &&
        rankings &&
        live &&
        Number.isFinite(frame.at) &&
        validFlow(new Date(frame.at).toISOString(), at, true)
    );
    const fresh = page && validFlow(page.timestamp, at, true);
    const tape =
        fresh &&
        window &&
        drift &&
        validFlow(drift.fetchedAt, at, true) &&
        window.end <= Math.min(at, Date.parse(page.timestamp))
            ? closedMinutes(page.candles, window.end)
            : null;
    const latest = useRef(trades);
    useEffect(() => {
        latest.current = trades;
    }, [trades]);
    useEffect(() => {
        let active = true;
        const update = (book: RecordBook | null) => {
            if (active) save({ key, book });
        };
        void journal(key).then(update, () => update(null));
        return () => {
            active = false;
        };
    }, [key]);
    useEffect(() => {
        if (!page || !live || !fresh || !zeroDte || !lab || !isZeroDteLab(lab, Date.now())) return;
        const captured = Date.now(),
            end = Math.floor(captured / minute) * minute;
        if (Date.parse(page.timestamp) < end || Date.parse(page.timestamp) > captured) return;
        const closed = closedMinutes(page.candles, end);
        const aligned =
            window &&
            window.end === end &&
            drift?.dteBucket === '0D' &&
            validFlow(drift.fetchedAt, captured, true) &&
            Date.parse(drift.fetchedAt) <= captured &&
            JSON.stringify(window.expiries) ===
                JSON.stringify(lab?.terms.map((t) => t.expiry.toUpperCase()).sort());
        const rows =
            closed && ready && frame && lab && rankings && frame.at <= captured &&
            validFlow(new Date(frame.at).toISOString(), captured, true)
                ? snapshot(frame, history, rankings, { call, put }, lab.spot, closed, aligned ? window.rows : null)
                : [];
        let active = true;
        void journal(key, {
            rawRanks: rows.length && frame ? rankSample(frame,rows[0].expiry) : undefined,
            at: captured,
            end,
            rows,
            chainAt: frame?.at ?? 0,
            bars: page.candles,
            trades: latest.current,
            venue,
        }).then(
            (book) => {
                if (active) save({ key, book });
            },
            () => {
                if (active) save({ key, book: null });
            },
        );
        return () => {
            active = false;
        };
    }, [page, frame, history, live, fresh, lab, rankings, window, drift, key, ready, call, put, venue, zeroDte]);
    const book = state?.key === key ? state.book : undefined;
    return (
        <>
            <button
                className="wm-open"
                onClick={() => {
                    show(false);
                    setOpen(true);
                    dialog.current?.showModal();
                }}
                aria-haspopup="dialog"
            >
                Major Walls
            </button>
            <dialog
                className="wm-panel"
                aria-label="Major Walls"
                ref={dialog}
                onClose={(e) => {
                    if (e.target === e.currentTarget) setOpen(false);
                }}
            >
                <div className="wm-bar">
                    <div>
                        <h2>Major Walls</h2>
                        <p>
                            {validation && showCloud ? '0DTE · BTC perpetual · 2 calls + 2 puts' :
                                (validation ? '0DTE' : scope) + ' · ' + (venue === 'BINANCE_PERP' ? 'BTC perpetual' : 'BTC spot')} · Gross GEX
                        </p>
                    </div>
                    <button aria-pressed={validation} onClick={() => show(!validation)}>
                        {validation ? 'Back to walls' : 'Validation'}
                    </button>
                    <button aria-label="Close Major Walls" onClick={() => dialog.current?.close()}>
                        <X size={18} />
                    </button>
                </div>
                {open && validation && (
                    <div className="wv-source">
                        <button aria-pressed={showCloud} onClick={() => setSource('cloud')}>Cloud</button>
                        <button aria-pressed={!showCloud} onClick={() => setSource('browser')}>This browser</button>
                        {!showCloud && !zeroDte && (
                            <button onClick={() => switchToFront('0D')}>Switch terminal to 0DTE</button>
                        )}
                        <span role="status">
                            {showCloud && remote ? (
                                <>
                                    {cloud.isError ? 'Refresh failed' : now - remote.last > 150000 ? 'Delayed' : 'Collecting'}
                                    {' · Last sample '}{new Date(remote.last).toISOString().slice(0, 16).replace('T', ' ')} UTC
                                    {' · '}{remote.minutes} samples · {remote.flows} verified flow windows · {remote.missed} missed minutes in 24h
                                </>
                            ) : cloud.isError ? 'Cloud unavailable' : !showCloud ? 'Local history only' : 'Reading cloud history…'}
                        </span>
                    </div>
                )}
                {open &&
                    (validation ? (
                        showCloud ? (
                            remote ? <Validation key="cloud" book={remote} scope={cloudScope} cloud /> :
                                <p className="wm-state">No cloud report yet. Select This browser to view local tests.</p>
                        ) : book ? (
                            <Validation key={key} book={book} scope={key} zeroDte />
                        ) : (
                            <p role="status">
                                {book === null
                                    ? 'Local storage unavailable. Tests are not being saved.'
                                    : 'Reading local tests…'}
                            </p>
                        )
                    ) : ready && lab && rankings && frame ? (
                        <MajorWalls
                            lab={lab}
                            rankings={rankings}
                            ranks={zeroDte && book?.ranks?.at(-1)?.at===frame.at ? book.ranks : undefined}
                            frame={frame}
                            history={history}
                            now={at}
                            venue={venue}
                            drift={drift}
                            tape={tape}
                            count={{ call, put }}
                            tests={{
                                call: prior.data ? observedCallTests(prior.data, frame.at) : null,
                                put: prior.data ? observedCallTests(prior.data, frame.at, 'put') : null,
                            }}
                        />
                    ) : (
                        <p role="status">
                            {live
                                ? 'Waiting for a fresh options snapshot.'
                                : 'Live options required. Collection pauses in demo, replay and offline modes.'}
                        </p>
                    ))}
                {open && validation && !showCloud && (
                    <p className="wm-state">
                        {!zeroDte
                            ? 'Collection paused · validation requires 0DTE'
                            : lab && !isZeroDteLab(lab, at)
                            ? 'Collection paused · no live 0DTE expiry'
                            : !ready
                            ? 'Collection paused · waiting for live options'
                            : !fresh
                              ? 'Waiting for fresh price bars'
                              : !tape
                                ? 'Waiting for aligned strike flow'
                                : 'Monitoring live walls'}{' '}
                        ·{' '}
                        {book?.last
                            ? 'Last sample ' + new Date(book.last).toISOString().slice(11, 16) + ' UTC'
                            : 'No samples yet'}
                    </p>
                )}
            </dialog>
        </>
    );
}
