import { motionText } from '../../lib/options/wall-motion';
import { useMemo, useState } from 'react';
import { compareStudy, labels, studies, target, windows, type Study } from '../../lib/options/wall-research';
import type { Interaction } from '../../lib/options/wall-validation';

const pct = (v?: number | null) => (v == null ? '—' : (v * 100).toFixed(1) + '%');
const score = (v: number | null) => (v == null ? '—' : v.toFixed(4));
const number = (v?: number | null) => (v == null ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 2 }));
const timing = { pre: 'Before touch', touch: 'After touch close', five: 'Unresolved at +5m' };

export function WallResearch({ events, h }: { events: Interaction[]; h: number }) {
    const [id, choose] = useState<Study>('flow');
    const [, name, control, stage] = studies.find((s) => s[0] === id)!;
    const stats = useMemo(() => compareStudy(events, h, id), [events, h, id]);
    const latest = events.at(-1);
    const prediction = latest?.predictions?.[id]?.[h]?.[1];
    const counts = [0, 0, 0, 0];
    for (const event of events) {
        const y = target(event, h);
        if (y != null) counts[y]++;
    }
    const complete = counts.reduce((sum, n) => sum + n, 0);
    const s = latest?.signals,
        d = latest?.defence,
        a = s?.attribution;
    return (
        <section className="wv-research">
            <h3>Independent studies · 0DTE · {windows[h]}m</h3>
            <div className="wv-controls">
                <select aria-label="Validation study" value={id} onChange={(e) => choose(e.target.value as Study)}>
                    {studies.map(([key, label]) => (
                        <option value={key} key={key}>
                            {label}
                        </option>
                    ))}
                </select>
                <span>
                    vs {control} · {timing[stage]}
                </span>
            </div>
            <p>
                {complete} complete windows · {events.length - complete} pending, expired or incomplete ·{' '}
                {stats.eligible} eligible for this study · <strong>{stats.n} paired tests</strong>
            </p>
            {latest && (
                <p>
                    Latest visit · {new Date(latest.forMinute).toISOString().slice(0, 16).replace('T', ' ')} UTC ·{' '}
                    {latest.side} {number(latest.strike)} · {s?.cohort}
                </p>
            )}
            {id === 'persistence' && (
                <p>Top-two presence over 30 sampled minutes. Scoring requires full coverage.</p>
            )}
            {id === 'dominance' && <p>Raw leader’s percentage lead over the second strike on this side.</p>}
            {id === 'migration' && (
                <p>15-minute movement of the GEX-weighted and OI-weighted average strikes on this side.</p>
            )}
            <div className="wv-scroll">
                <table aria-label="Outcome probabilities">
                    <thead>
                        <tr>
                            <th>Outcome</th>
                            <th>Latest visit</th>
                            <th>All complete</th>
                            <th>Paired mean</th>
                            <th>Observed pairs</th>
                        </tr>
                    </thead>
                    <tbody>
                        {labels.map((label, i) => (
                            <tr key={label}>
                                <th>{label}</th>
                                <td>{pct(prediction?.[i])}</td>
                                <td>{counts[i]}</td>
                                <td>{pct(stats.mean[i])}</td>
                                <td>{pct(stats.observed[i])}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <p>
                Frozen at the study checkpoint. {prediction ? '' : 'No eligible forecast for that visit. '}
                Daily training needs 40 complete cases including 10 holds, 10 breaks and 5 consolidations per study
                and horizon.
            </p>
            <p>
                <strong>Consolidation</strong> requires no confirmed exit, at least 60% of later closes in the
                ±0.10% band and a final close inside. Other covers remaining unconfirmed paths.
            </p>
            <p>
                Four-outcome Brier {score(stats.brier)} · gain {score(stats.gain)} · 95% interval{' '}
                {stats.ci ? stats.ci.map(score).join(' to ') : 'needs 10 days of pairs'}
            </p>
            <p>
                Consolidation Brier {score(stats.rangeBrier)} · gain {score(stats.rangeGain)} · 95% interval{' '}
                {stats.rangeCi ? stats.rangeCi.map(score).join(' to ') : 'needs 10 days of pairs'}
            </p>
            <p>
                Overall accuracy {pct(stats.accuracy)} · change{' '}
                {stats.lift == null ? '—' : (100 * stats.lift).toFixed(1) + ' pp'}
            </p>
            <p>
                Positive gain means smaller probability errors than {control} on the same later visits. Compare
                within each study. Review at 500 pairs.
            </p>
            <details>
                <summary>Consolidation calibration · {name}</summary>
                <div className="wv-scroll">
                    <table>
                        <thead>
                            <tr>
                                <th>Forecast band</th>
                                <th>Predicted</th>
                                <th>Observed</th>
                                <th>Pairs</th>
                            </tr>
                        </thead>
                        <tbody>
                            {stats.bins.map((b, i) => (
                                <tr key={i}>
                                    <th>
                                        {20 * i}–{20 * (i + 1)}%
                                    </th>
                                    <td>{pct(b.n ? b.total / b.n : null)}</td>
                                    <td>{pct(b.n ? b.hits / b.n : null)}</td>
                                    <td>{b.n}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </details>
            {latest && s && (
                <details>
                    <summary>Measurements at the latest wall visit</summary>
                    {s.motion && <p>{motionText(s.motion)}</p>}
                    <p>
                        Gross GEX USD {number(latest.pair[latest.side].level?.gex)} · {number(latest.strength)}% of
                        leader · {pct(s.gexShare)} of side GEX · {pct(s.oiShare)} of side OI · historical
                        percentile {number(s.gexPercentile)}
                    </p>
                    <p>
                        15m GEX change in USD by source · OI {number(a?.oi)} · price {number(a?.price)} · IV{' '}
                        {number(a?.iv)} · time {number(a?.time)}
                    </p>
                    <p>
                        Delta flow USD {number(latest.flow?.deltaUsd)} · change between 5m windows{' '}
                        {number(latest.flow?.acceleration)} · absolute flow / GEX {number(s.ratio)} · relative
                        volume {number(s.relativeVolume)}× · price move {number(s.displacementBps)} bps
                    </p>
                    <p>
                        Touch imbalance toward break {pct(d?.imbalance)} · progress {number(d?.progressPerBtc)}{' '}
                        bps/BTC · failed penetration {d ? (d.failedPenetration ? 'yes' : 'no') : '—'} · visible
                        depth increase {number(d?.replenishmentBtc)} BTC · closes in band{' '}
                        {number(latest.windows?.[h]?.inside)} / {windows[h]}
                    </p>
                    <p>
                        Absorption and visible depth increases are proxies. Depth requires two covered cloud
                        snapshots. A dash means unavailable.
                    </p>
                </details>
            )}
        </section>
    );
}
