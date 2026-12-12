'use client';
import { useState, useEffect, useRef } from 'react';
import { advance, pin, savePin, readPins, sides, type Watch, type Pin } from '../../lib/options/wall-plans';
import type { Lab, Observation } from '../../lib/options/options-lab';

export function useWallWatch(scope: string, lab: Lab | null, row: Observation | null) {
    const previous = useRef<Watch | undefined>(undefined);
    const [prefs, update] = useState({ count: 1, minutes: 5 });
    const [notice, show] = useState('');
    const [failed, fail] = useState(false);
    useEffect(() => {
        const error = () => fail(true);
        window.addEventListener('btc-wall-pin-failed', error);
        try {
            const p = JSON.parse(localStorage.getItem('btc-wall-alerts') ?? 'null');
            if ([1, 2, 3].includes(p?.count) && [0, 5, 15, 60].includes(p?.minutes)) update(p);
        } catch {
            fail(true);
        }
        return () => window.removeEventListener('btc-wall-pin-failed', error);
    }, []);
    useEffect(() => {
        if (!lab || !row) {
            previous.current = undefined;
            show('');
            return;
        }
        const at = Date.now();
        savePin(pin(lab, scope, 'Session', new Date(row.at).toISOString().slice(0, 10), at));
        const next = advance(previous.current, scope, row, prefs.count, prefs.minutes * 60000);
        previous.current = next.state;
        if (next.notices.length) show(next.notices.join(' · '));
    }, [lab, scope, row?.at, prefs]);
    useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(() => show(''), 9000);
        return () => clearTimeout(timer);
    }, [notice]);
    return {
        notice,
        failed,
        prefs,
        set: (p: typeof prefs) => {
            update(p);
            try {
                localStorage.setItem('btc-wall-alerts', JSON.stringify(p));
            } catch {
                fail(true);
            }
        },
    };
}

export function WallPlans({
    lab,
    scope,
    watch,
    rows,
}: {
    lab: Lab;
    scope: string;
    watch: ReturnType<typeof useWallWatch>;
    rows: Observation[];
}) {
    const [pins, set] = useState<Pin[]>([]);
    const [selected, choose] = useState('');
    useEffect(() => {
        const refresh = () => {
            try {
                set(readPins(scope));
            } catch {
                set([]);
            }
        };
        refresh();
        window.addEventListener('btc-wall-pins', refresh);
        window.addEventListener('storage', refresh);
        return () => {
            window.removeEventListener('btc-wall-pins', refresh);
            window.removeEventListener('storage', refresh);
        };
    }, [scope]);
    const active = pins.find((p) => p.kind + p.id === selected) ?? pins[0];
    return (
        <details className="rounded-lg border border-[var(--border-strong)] p-2">
            <summary className="cursor-pointer font-semibold">Plan history &amp; alerts · {pins.length} pins</summary>
            <div className="flex flex-wrap items-center gap-3 py-2">
                <button
                    className="font-semibold text-[var(--accent)]"
                    onClick={() => {
                        const t = Date.now();
                        savePin(pin(lab, scope, 'Setup', String(t), t));
                        choose('');
                    }}
                >
                    Save setup
                </button>
                <label>
                    Confirm after{' '}
                    <select
                        className="bg-[var(--bg-surface)]"
                        value={watch.prefs.count}
                        onChange={(e) => watch.set({ ...watch.prefs, count: +e.target.value })}
                    >
                        {[1, 2, 3].map((n) => (
                            <option key={n} value={n}>
                                {n} reading{n === 1 ? '' : 's'}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    Repeat after{' '}
                    <select
                        className="bg-[var(--bg-surface)]"
                        value={watch.prefs.minutes}
                        onChange={(e) => watch.set({ ...watch.prefs, minutes: +e.target.value })}
                    >
                        {[0, 5, 15, 60].map((n) => (
                            <option key={n} value={n}>
                                {n} min
                            </option>
                        ))}
                    </select>
                </label>
            </div>
            <p>
                Alerts appear beside Options. Cooldown applies to repeated alerts only. First observed pair each UTC day
                and accepted paper orders with fresh data are saved locally. Latest 500 pins per filter.
            </p>
            {watch.failed && <p role="alert">Local plan storage unavailable</p>}
            {active && (
                <>
                    <select
                        aria-label="Saved wall plan"
                        className="my-2 w-full bg-[var(--bg-surface)]"
                        value={active.kind + active.id}
                        onChange={(e) => choose(e.target.value)}
                    >
                        {pins.map((p) => (
                            <option key={p.kind + p.id} value={p.kind + p.id}>
                                {p.kind} · {new Date(p.at).toISOString()} · {p.id}
                            </option>
                        ))}
                    </select>
                    <p title={active.expiries.join(', ')}>
                        {active.model} · Spot {active.spot} · {active.expiries.length} expiries · observed{' '}
                        {new Date(active.observed).toISOString()}
                    </p>
                    {sides.map((k) => {
                        const original = active[k]?.leader;
                        if (!original) return <p key={k}>{k} unavailable at pin</p>;
                        const current = lab.interest.find((r) => r[0] === original.strike)?.[k === 'call' ? 1 : 2];
                        const changes = [15, 60].map((n) => {
                            const target = lab.asOf - n * 60000,
                                r = rows.findLast((x) => x.at <= target);
                            const oi = r?.interest.find((i) => i[0] === original.strike)?.[k === 'call' ? 1 : 2];
                            return r && target - r.at <= 120000 && oi != null && current != null
                                ? (current - oi).toFixed(2)
                                : '—';
                        });
                        return (
                            <p key={k}>
                                {k} {original.strike} → {lab[k].ranking?.leader.strike ?? '—'} · Original gap{' '}
                                {active[k]?.margin?.toFixed(1) ?? '—'}% · Distance{' '}
                                {((original.strike / lab.spot - 1) * 100).toFixed(2)}% · Original strike OI{' '}
                                {original.oi.toFixed(2)} BTC · Δ since pin{' '}
                                {current == null ? '—' : (current - original.oi).toFixed(2)} · 15m {changes[0]} · 1h{' '}
                                {changes[1]}
                            </p>
                        );
                    })}
                </>
            )}
        </details>
    );
}
