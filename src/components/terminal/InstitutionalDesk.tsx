import { memo, useMemo } from 'react';
import {
    Activity,
    ArrowUpRight,
    ChartCandlestick,
    ChartNoAxesCombined,
    Command,
    Globe2,
    Layers3,
    PanelRight,
    ScanEye,
    WalletCards,
    X,
} from 'lucide-react';
import type { TerrainDataContractV2 } from '../../lib/terrain/types';
import type { TopWorkspaceTab } from '../../lib/dashboard/ux21-store';
import type { ClassifiedTradeV1 } from '../../lib/orderflow/contracts';
import type { Liquidation } from '../../lib/orderflow/observed-liquidations';

const areas = [
    ['CHART', 'Chart', ChartCandlestick],
    ['OPTIONS_3D', 'Options', Layers3],
    ['MACRO', 'Macro', Globe2],
    ['SIMULATOR', 'Journal', WalletCards],
] as const;
export function DeskNav({
    active,
    go,
    insights,
    flow,
    jev,
    onInsights,
    onFlow,
    onJev,
    commands,
}: {
    active: TopWorkspaceTab;
    go: (id: TopWorkspaceTab) => void;
    insights: boolean;
    flow: boolean;
    jev: boolean;
    onInsights: () => void;
    onFlow: () => void;
    onJev: () => void;
    commands: () => void;
}) {
    return (
        <nav className="v2-nav" aria-label="Terminal shortcuts">
            {areas.map(([id, label, Icon]) => (
                <button type="button" key={id} aria-current={active === id ? 'page' : undefined} onClick={() => go(id)}>
                    <Icon />
                    {label}
                </button>
            ))}
            <hr />
            <button type="button" aria-pressed={insights} onClick={onInsights}>
                <PanelRight />
                Insights
            </button>
            <button type="button" aria-pressed={flow} onClick={onFlow}>
                <Activity />
                Flow
            </button>
            <button type="button" aria-pressed={jev} onClick={onJev}>
                <ScanEye />
                JEV
            </button>
            <button type="button" onClick={commands}>
                <Command />
                Tools
            </button>
        </nav>
    );
}

const shortUsd = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 2,
});
const quote = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const utc = (at: number) => new Date(at).toISOString().slice(11, 19);
const GammaMesh = memo(function GammaMesh({ data, spot }: { data: TerrainDataContractV2; spot: number }) {
    const paths = useMemo(() => {
        const cells = (data.surfaceGrid ?? []).flat().filter((c) => c.observed && Number.isFinite(c.gexExposure));
        if (!cells.length) return [];
        const values = new Map(cells.map((c) => [c.expiry + '/' + c.strike, c.gexExposure]));
        const strikes = [...new Set(cells.map((c) => c.strike))]
            .sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot))
            .slice(0, 38)
            .sort((a, b) => a - b);
        const expiry = [...new Set(cells.sort((a, b) => a.dte - b.dte).map((c) => c.expiry))].slice(0, 16);
        const peak = Math.max(1, ...cells.map((c) => Math.abs(c.gexExposure)));
        const points = expiry.map((e, j) =>
            strikes.map((s, i) => {
                const v = values.get(e + '/' + s);
                if (v === undefined) return null;
                const x = i / Math.max(1, strikes.length - 1),
                    depth = j / Math.max(1, expiry.length - 1);
                return (
                    (6 + 185 * x + 61 * depth).toFixed(1) +
                    ',' +
                    (84 + 13 * x - 40 * depth - 39 * Math.sign(v) * Math.sqrt(Math.abs(v) / peak)).toFixed(1)
                );
            }),
        );
        // Start a new path at missing contracts instead of filling the gap.
        const line = (row: (string | null)[]) => row.map((pt, i) => (pt ? (row[i - 1] ? 'L' : 'M') + pt : '')).join('');
        return [...points.map(line), ...strikes.map((_, i) => line(points.map((row) => row[i])))];
    }, [data, spot]);
    return paths.length ? (
        <svg
            viewBox="0 0 260 140"
            role="img"
            aria-label="Modeled gamma exposure by strike and expiry, square-root scale"
        >
            <defs>
                <linearGradient id="v2-mesh" x1="0" y1="0" x2="1" y2="0.4">
                    <stop stopColor="#21daca" />
                    <stop offset=".48" stopColor="#4a9fff" />
                    <stop offset="1" stopColor="#ae87ff" />
                </linearGradient>
            </defs>
            {paths.map((path, i) => (
                <path key={i} d={path} fill="none" stroke="url(#v2-mesh)" strokeWidth={1} opacity={0.85} />
            ))}
        </svg>
    ) : (
        <p>Surface unavailable</p>
    );
});

export function MarketInsights({
    data,
    metrics,
    available,
    tape,
    liqs,
    mode,
    close,
    options,
    openFlow,
}: {
    data: TerrainDataContractV2;
    metrics: { netGex: number; spot: number; callWall: number; putWall: number; maxPain: number; gammaFlip: number };
    available: boolean;
    tape: readonly ClassifiedTradeV1[];
    liqs: Liquidation[];
    mode: string;
    close: () => void;
    options: () => void;
    openFlow: () => void;
}) {
    const levels = [
        ['Call wall', metrics.callWall, 'var(--bull)'],
        ['Gamma flip', metrics.gammaFlip, '#759bfb'],
        ['Max pain', metrics.maxPain, '#bd91ff'],
        ['Put wall', metrics.putWall, 'var(--bear)'],
    ] as const;
    return (
        <aside className="v2-insights" aria-label="Market insights">
            <div className="v2-cap">
                <ChartNoAxesCombined size={16} />
                Market insights<span>{mode}</span>
                <button type="button" onClick={close} aria-label="Close market insights">
                    <X size={16} />
                </button>
            </div>
            <section>
                <button type="button" onClick={options}>
                    Gamma surface <ArrowUpRight />
                </button>
                {available ? (
                    <>
                        <h2 style={{ color: metrics.netGex >= 0 ? 'var(--bull)' : 'var(--bear)' }}>
                            {shortUsd.format(metrics.netGex)} <small>Net GEX</small>
                        </h2>
                        <GammaMesh data={data} spot={metrics.spot} />
                        <div className="v2-duo">
                            <small>Strike × expiry</small>
                            <small>Modeled · Deribit</small>
                        </div>
                    </>
                ) : (
                    <p>Options surface unavailable in this session</p>
                )}
            </section>
            <section>
                <h3>Key levels</h3>
                {levels.map(([name, price, color]) => (
                    <div className="v2-level" key={name}>
                        <i style={{ background: color }} />
                        {name}
                        <b>{available && price > 0 ? quote.format(price) : '—'}</b>
                    </div>
                ))}
            </section>
            <section>
                <button type="button" onClick={openFlow}>
                    Recent trades <ArrowUpRight />
                </button>
                <div className="v2-print">
                    <small>UTC</small>
                    <small>Price</small>
                    <small>BTC</small>
                </div>
                {tape.length ? (
                    tape
                        .slice(-9)
                        .reverse()
                        .map((t) => (
                            <div key={t.aggregateTradeId} className="v2-print">
                                <time>{utc(t.tradeTime)}</time>
                                <span style={{ color: t.aggressor === 'BUY' ? 'var(--bull)' : 'var(--bear)' }}>
                                    {quote.format(t.price)}
                                </span>
                                <span>{t.quantityBtc.toFixed(3)}</span>
                            </div>
                        ))
                ) : (
                    <p>No trade prints available</p>
                )}
            </section>
            {!!liqs.length && (
                <section>
                    <h3>Liquidations · sampled</h3>
                    {liqs.slice(0, 5).map((row) => (
                        <div key={row.id} className="v2-print">
                            <time>{utc(row.at)}</time>
                            <span style={{ color: row.side === 'Long' ? '#f7ac43' : '#ac8cff' }}>{row.side}</span>
                            <span>{shortUsd.format(row.usd)}</span>
                        </div>
                    ))}
                </section>
            )}
        </aside>
    );
}
