'use client';

import React, { useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { python } from '@codemirror/lang-python';
import {
    Activity,
    BarChart2,
    ChevronDown,
    Eye,
    EyeOff,
    Play,
    ShieldCheck,
    X,
} from 'lucide-react';
import { StrategyCurveIcon } from '../icons/TerminalIcons';
import type { BinanceInterval } from '../../lib/binance/types';
import { useUx21Store } from '../../lib/dashboard/store';
import { formatProfitFactor } from '../../lib/execution/portfolio-analytics';
import {
    runUnifiedStrategyBacktest,
    simulateOrdersWithLedger,
    type InstitutionalBacktestReportV1,
    type OhlcvBacktestBar,
    type SimulatedOrderIntent,
    computeCausalFeatureSeries,
} from '../../lib/strategy/backtest-runner';
import {
    generateSyntheticBacktestBars,
    loadMultiPageBinanceHistory,
} from '../../lib/strategy/history-loader';
import {
    AMT_GEX_SVAF_PINE_TEMPLATE,
    AMT_GEX_SVAF_PYTHON_TEMPLATE,
    runPineStrategyBacktest,
} from '../../lib/strategy/pine-engine';

const CodeMirror = dynamic(() => import('@uiw/react-codemirror'), {
    ssr: false,
    loading: () => (
        <div className="h-44 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
            Loading editor...
        </div>
    ),
});

type EngineLanguage = 'UNIFIED' | 'PINE' | 'PYTHON';
type AnalyticsTab = 'OVERVIEW' | 'METRICS' | 'ABLATION' | 'TRADES' | 'MONTE_CARLO';

function EquityCurveSvg({
    points,
    startCap,
}: {
    points: Array<{ time: number; equityUsdt: number; drawdownPct: number }>;
    startCap: number;
}) {
    if (points.length < 2) {
        return (
            <div className="h-36 flex items-center justify-center text-xs font-mono text-[var(--text-muted)]">
                Run backtest to plot equity & drawdown curve
            </div>
        );
    }
    const eqs = points.map((p) => p.equityUsdt);
    const minEq = Math.min(startCap, ...eqs);
    const maxEq = Math.max(startCap + 1, ...eqs);
    const span = Math.max(1, maxEq - minEq);
    const eqPath = points
        .map((p, i) => {
            const x = (i / (points.length - 1)) * 600;
            const y = 110 - ((p.equityUsdt - minEq) / span) * 95;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
    const baselineY = 110 - ((startCap - minEq) / span) * 95;
    const isUp = (eqs.at(-1) ?? startCap) >= startCap;

    return (
        <svg viewBox="0 0 600 120" className="w-full h-36 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-1">
            <line x1="0" y1={baselineY} x2="600" y2={baselineY} stroke="var(--border-strong)" strokeDasharray="4 4" strokeWidth="1" />
            <polyline
                fill="none"
                stroke={isUp ? 'var(--bull)' : 'var(--bear)'}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={eqPath}
            />
        </svg>
    );
}

export default function StrategyTesterDock() {
    const theme = useUx21Store((s) => s.theme);
    const setStrategyDrawerOpen = useUx21Store((s) => s.setStrategyDrawerOpen);
    const showStrategyMarkers = useUx21Store((s) => s.showStrategyMarkers);
    const setShowStrategyMarkers = useUx21Store((s) => s.setShowStrategyMarkers);
    const setStrategyMarkers = useUx21Store((s) => s.setStrategyMarkers);

    const [language, setLanguage] = useState<EngineLanguage>('PINE');
    const [pineCode, setPineCode] = useState<string>(AMT_GEX_SVAF_PINE_TEMPLATE);
    const [pythonCode, setPythonCode] = useState<string>(AMT_GEX_SVAF_PYTHON_TEMPLATE);
    const [interval, setInterval] = useState<BinanceInterval>('1h');
    const [barCount, setBarCount] = useState<number>(1000);
    const [activeTab, setActiveTab] = useState<AnalyticsTab>('OVERVIEW');
    const [running, setRunning] = useState(false);
    const [statusMsg, setStatusMsg] = useState<string>('Ready · Causal bar[i] → bar[i+1].open fill engine');
    const [report, setReport] = useState<InstitutionalBacktestReportV1>(() =>
        runUnifiedStrategyBacktest({ bars: generateSyntheticBacktestBars(360, 61_000, 3_600) }),
    );
    const [editorCollapsed, setEditorCollapsed] = useState<boolean>(false);
    const workerRef = useRef<Worker | null>(null);

    const activeCode = language === 'PYTHON' ? pythonCode : pineCode;
    const setActiveCode = (val: string) => {
        if (language === 'PYTHON') setPythonCode(val);
        else setPineCode(val);
    };

    const pythonExtensions = useMemo(() => (language === 'PYTHON' ? [python()] : []), [language]);

    const applyMarkersIfEnabled = (nextReport: InstitutionalBacktestReportV1) => {
        setReport(nextReport);
        if (showStrategyMarkers) {
            setStrategyMarkers(nextReport.markers);
        }
    };

    const handleTogglePlotOnChart = () => {
        const next = !showStrategyMarkers;
        setShowStrategyMarkers(next);
        setStrategyMarkers(next ? report.markers : []);
    };

    const handleRunBacktest = async () => {
        setRunning(true);
        setStatusMsg(`Loading ${barCount} ${interval} BTCUSDT bars...`);
        let bars: OhlcvBacktestBar[];
        let dataSourceLabel = 'Binance Live Klines';
        try {
            bars = await loadMultiPageBinanceHistory(interval, barCount);
            if (bars.length < 60) {
                bars = generateSyntheticBacktestBars(barCount, 61_000, 3_600);
                dataSourceLabel = 'Offline Synthetic Fallback';
            }
        } catch {
            bars = generateSyntheticBacktestBars(barCount, 61_000, 3_600);
            dataSourceLabel = 'Offline Synthetic Fallback';
        }

        try {
            if (language === 'UNIFIED') {
                const res = runUnifiedStrategyBacktest({ bars, startingCapitalUsdt: 10_000 });
                applyMarkersIfEnabled(res);
                setStatusMsg(`Unified 4-Pillar complete (${bars.length} bars · ${dataSourceLabel})`);
                setRunning(false);
                return;
            }

            if (language === 'PINE') {
                const res = runPineStrategyBacktest({ script: pineCode, bars, startingCapitalUsdt: 10_000 });
                applyMarkersIfEnabled(res);
                setStatusMsg(`Pine v5 complete (${res.journal.length} trades · ${dataSourceLabel})`);
                setRunning(false);
                return;
            }

            // Python Pyodide Worker execution
            setStatusMsg('Initializing Pyodide WebAssembly Worker...');
            const features = computeCausalFeatureSeries(bars);
            const worker = workerRef.current ?? new Worker('/workers/python-backtest.worker.js');
            workerRef.current = worker;

            const requestId = `py-${Date.now()}`;
            const workerResult = await new Promise<{ ok: boolean; orders: SimulatedOrderIntent[]; error?: string }>((resolve) => {
                const onMsg = (ev: MessageEvent) => {
                    if (ev.data?.requestId !== requestId) return;
                    worker.removeEventListener('message', onMsg);
                    resolve(ev.data);
                };
                worker.addEventListener('message', onMsg);
                worker.postMessage({
                    requestId,
                    script: pythonCode,
                    bars,
                    features: {
                        amt: { poc: features.vpPoc, vah: features.vpVah, val: features.vpVal },
                        gex: { is_positive: features.isPositiveGex, call_wall: features.callWall, put_wall: features.putWall },
                        macro: { svaf_score: features.svafScore, layer0_ok: features.layer0Ok },
                        flow: {
                            cvd_slope: features.cvdSlope.map((c) => (c === 'RISING' ? 1 : c === 'FALLING' ? -1 : 0)),
                            cb_premium_bps: features.coinbasePremiumBps,
                        },
                    },
                });
            });

            if (!workerResult.ok) {
                throw new Error(workerResult.error ?? 'Python execution failed');
            }

            const pyReport = simulateOrdersWithLedger({
                strategyName: 'Custom Python Strategy',
                language: 'PYTHON',
                bars,
                intents: workerResult.orders,
                startingCapitalUsdt: 10_000,
            });
            applyMarkersIfEnabled(pyReport);
            setStatusMsg(`Python Pyodide complete (${pyReport.journal.length} trades · ${dataSourceLabel})`);
        } catch (err) {
            setStatusMsg(`Error: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
            setRunning(false);
        }
    };

    const q = report.quantMetrics;

    return (
        <div className="border-t border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] flex flex-col max-h-[52vh] min-h-[290px] z-30 shadow-2xl font-sans">
            {/* Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                <div className="flex items-center gap-2">
                    <StrategyCurveIcon className="w-4 h-4 text-[var(--gold)]" />
                    <span className="text-xs font-bold">Strategy Tester</span>
                    <div className="flex items-center rounded-lg bg-[var(--bg-canvas)] p-0.5 border border-[var(--border-subtle)] text-[11px] font-mono">
                        {([
                            { id: 'PINE', label: 'Pine v5' },
                            { id: 'PYTHON', label: 'Python (Pyodide)' },
                            { id: 'UNIFIED', label: 'Unified 4-Pillar' },
                        ] as const).map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setLanguage(item.id)}
                                className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                                    language === item.id
                                        ? 'bg-[var(--accent)] text-white'
                                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                    <select
                        value={interval}
                        onChange={(e) => setInterval(e.target.value as BinanceInterval)}
                        className="px-2 py-1 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                        aria-label="Backtest interval"
                    >
                        {(['5m', '15m', '1h', '4h', '1d'] as const).map((tf) => (
                            <option key={tf} value={tf}>{tf}</option>
                        ))}
                    </select>
                    <select
                        value={barCount}
                        onChange={(e) => setBarCount(Number(e.target.value))}
                        className="px-2 py-1 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                        aria-label="Backtest history bars"
                    >
                        <option value={500}>500 bars</option>
                        <option value={1000}>1,000 bars</option>
                        <option value={2500}>2,500 bars</option>
                        <option value={5000}>5,000 bars</option>
                    </select>
                    <button
                        type="button"
                        onClick={handleRunBacktest}
                        disabled={running}
                        className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[var(--bull)] text-black font-bold hover:opacity-90 disabled:opacity-50"
                    >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        {running ? 'Running...' : 'Run Backtest'}
                    </button>
                    <button
                        type="button"
                        onClick={handleTogglePlotOnChart}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${
                            showStrategyMarkers
                                ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]'
                                : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                    >
                        {showStrategyMarkers ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        Plot Trades
                    </button>
                    {language !== 'UNIFIED' && (
                        <button
                            type="button"
                            onClick={() => setEditorCollapsed((v) => !v)}
                            className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]"
                        >
                            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${editorCollapsed ? 'rotate-180' : ''}`} />
                            {editorCollapsed ? 'Show Script' : 'Hide Script'}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setStrategyDrawerOpen(false)}
                        className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                        aria-label="Close Strategy Tester"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {/* Body Split: Code Editor (left) + 5-Tab Quant Report (right) */}
            <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
                {language !== 'UNIFIED' && !editorCollapsed && (
                    <div className="lg:w-[44%] border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)] flex flex-col min-h-[160px] overflow-hidden">
                        <div className="px-3 py-1 text-[10px] font-mono text-[var(--text-muted)] border-b border-[var(--border-subtle)] flex justify-between">
                            <span>{language === 'PYTHON' ? 'amt_gex_svaf_unified.py' : 'amt_gex_svaf_unified.pine'}</span>
                            <span>{statusMsg}</span>
                        </div>
                        <div className="flex-1 overflow-auto text-xs">
                            <CodeMirror
                                value={activeCode}
                                height="100%"
                                theme={theme === 'light' ? 'light' : 'dark'}
                                extensions={pythonExtensions}
                                onChange={setActiveCode}
                            />
                        </div>
                    </div>
                )}

                <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
                    {/* Analytics Tab Bar + Status */}
                    <div className="flex items-center justify-between px-3 pt-1.5 border-b border-[var(--border-subtle)] text-[11px] font-semibold">
                        <div className="flex gap-4">
                            {([
                                { id: 'OVERVIEW', label: 'Overview & Equity' },
                                { id: 'METRICS', label: 'Quant & DSR/PBO' },
                                { id: 'ABLATION', label: 'Ablations & 2× Stress' },
                                { id: 'TRADES', label: `Trades (${report.journal.length})` },
                                { id: 'MONTE_CARLO', label: 'Monte Carlo' },
                            ] as const).map((t) => (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => setActiveTab(t.id)}
                                    className={`pb-1.5 border-b-2 transition-colors ${
                                        activeTab === t.id
                                            ? 'border-[var(--accent)] text-[var(--text-primary)]'
                                            : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                    }`}
                                >
                                    {t.label}
                                </button>
                            ))}
                        </div>
                        <span className="hidden xl:inline text-[10px] font-mono text-[var(--text-muted)]">{statusMsg}</span>
                    </div>

                    {/* Tab Panels */}
                    <div className="flex-1 overflow-y-auto p-3 font-mono text-xs">
                        {activeTab === 'OVERVIEW' && (
                            <div className="space-y-3">
                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                                    <div className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        <div className="text-[10px] text-[var(--text-muted)]">Net Return</div>
                                        <div className={`text-sm font-bold ${q.netProfitPct >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>
                                            {q.netProfitPct >= 0 ? '+' : ''}{q.netProfitPct.toFixed(2)}%
                                        </div>
                                        <div className="text-[10px] text-[var(--text-secondary)]">${q.netProfitUsdt.toFixed(0)} vs B&H {q.buyAndHoldReturnPct}%</div>
                                    </div>
                                    <div className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        <div className="text-[10px] text-[var(--text-muted)]">Profit Factor</div>
                                        <div className="text-sm font-bold text-[var(--text-primary)]">{formatProfitFactor(q.profitFactor)}</div>
                                        <div className="text-[10px] text-[var(--text-secondary)]">Payoff {formatProfitFactor(q.payoffRatio)}</div>
                                    </div>
                                    <div className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        <div className="text-[10px] text-[var(--text-muted)]">Win Rate / Trades</div>
                                        <div className="text-sm font-bold text-[var(--text-primary)]">{q.winRatePct}% ({q.tradeCount})</div>
                                        <div className="text-[10px] text-[var(--text-secondary)]">Exp {q.expectancyR.toFixed(3)}R</div>
                                    </div>
                                    <div className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        <div className="text-[10px] text-[var(--text-muted)]">True Max DD</div>
                                        <div className="text-sm font-bold text-[var(--bear)]">-{q.maxDrawdownPct.toFixed(2)}%</div>
                                        <div className="text-[10px] text-[var(--text-secondary)]">-${q.maxDrawdownUsdt.toFixed(0)} peak-trough</div>
                                    </div>
                                    <div className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        <div className="text-[10px] text-[var(--text-muted)]">Sharpe / Sortino</div>
                                        <div className="text-sm font-bold text-sky-400">{q.sharpeRatio.toFixed(2)} / {q.sortinoRatio.toFixed(2)}</div>
                                        <div className="text-[10px] text-[var(--text-secondary)]">Calmar {q.calmarRatio.toFixed(2)}</div>
                                    </div>
                                    <div className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        <div className="text-[10px] text-[var(--text-muted)]">DSR / PBO</div>
                                        <div className="text-sm font-bold text-[var(--gold)]">{q.deflatedSharpeRatio.toFixed(2)} / {(q.pboProbability * 100).toFixed(0)}%</div>
                                        <div className="text-[10px] text-[var(--text-secondary)]">OOS ({report.outOfSampleBarCount}b)</div>
                                    </div>
                                </div>
                                <EquityCurveSvg points={report.equityCurve} startCap={report.startingCapitalUsdt} />
                            </div>
                        )}

                        {activeTab === 'METRICS' && (
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px]">
                                {[
                                    ['Sharpe Ratio', q.sharpeRatio.toFixed(2)],
                                    ['Sortino Ratio', q.sortinoRatio.toFixed(2)],
                                    ['Calmar Ratio', q.calmarRatio.toFixed(2)],
                                    ['Omega Ratio', formatProfitFactor(q.omegaRatio)],
                                    ['Recovery Factor', q.recoveryFactor.toFixed(2)],
                                    ['Ulcer Index %', `${q.ulcerIndexPct.toFixed(2)}%`],
                                    ['Martin Ratio', q.martinRatio.toFixed(2)],
                                    ['SQN (Van Tharp)', q.sqn.toFixed(2)],
                                    ['Skewness / Kurtosis', `${q.skewness.toFixed(2)} / ${q.excessKurtosis.toFixed(2)}`],
                                    ['Tail Ratio (95/5)', q.tailRatio.toFixed(2)],
                                    ['Max Consec W / L', `${q.maxConsecutiveWins} / ${q.maxConsecutiveLosses}`],
                                    ['Time in Market', `${q.timeInMarketPct}%`],
                                    ['Long Split', `${q.longSplit.trades}tr · ${q.longSplit.winRatePct}% · $${q.longSplit.netPnlUsdt.toFixed(0)}`],
                                    ['Short Split', `${q.shortSplit.trades}tr · ${q.shortSplit.winRatePct}% · $${q.shortSplit.netPnlUsdt.toFixed(0)}`],
                                    ['Deflated Sharpe (p)', `${q.deflatedSharpeRatio.toFixed(3)} (p=${q.deflatedSharpePValue.toFixed(3)})`],
                                    ['CSCV PBO Overfit Prob', `${(q.pboProbability * 100).toFixed(1)}%`],
                                ].map(([k, v]) => (
                                    <div key={k} className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex justify-between gap-2">
                                        <span className="text-[var(--text-secondary)]">{k}</span>
                                        <span className="font-bold text-[var(--text-primary)]">{v}</span>
                                    </div>
                                ))}
                            </div>
                        )}

                        {activeTab === 'ABLATION' && (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] text-[10px]">
                                            <th className="py-1.5 pr-3">Pillar / Stress Mode</th>
                                            <th className="py-1.5 px-2">Trades</th>
                                            <th className="py-1.5 px-2">Win %</th>
                                            <th className="py-1.5 px-2">PF</th>
                                            <th className="py-1.5 px-2">Expectancy R</th>
                                            <th className="py-1.5 px-2">Boot 95% LB</th>
                                            <th className="py-1.5 px-2">Max DD %</th>
                                            <th className="py-1.5 pl-2">Net Return %</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {report.ablationMatrix.map((row) => (
                                            <tr key={row.ablationId} className="border-b border-[var(--border-subtle)]/50">
                                                <td className="py-1.5 pr-3 font-bold text-[var(--text-primary)]">{row.ablationId}</td>
                                                <td className="py-1.5 px-2">{row.tradeCount}</td>
                                                <td className="py-1.5 px-2">{row.winRatePct}%</td>
                                                <td className="py-1.5 px-2">{formatProfitFactor(row.profitFactor)}</td>
                                                <td className={`py-1.5 px-2 font-bold ${row.expectancyR >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>
                                                    {row.expectancyR.toFixed(3)}R
                                                </td>
                                                <td className="py-1.5 px-2">{row.bootstrapLower95ExpectancyR.toFixed(3)}R</td>
                                                <td className="py-1.5 px-2 text-[var(--bear)]">-{row.maxDrawdownPct.toFixed(2)}%</td>
                                                <td className={`py-1.5 pl-2 font-bold ${row.netReturnPct >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>
                                                    {row.netReturnPct >= 0 ? '+' : ''}{row.netReturnPct.toFixed(2)}%
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        {activeTab === 'TRADES' && (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] text-[10px]">
                                            <th className="py-1 pr-2">Side</th>
                                            <th className="py-1 px-2">Entry $</th>
                                            <th className="py-1 px-2">Exit $</th>
                                            <th className="py-1 px-2">Qty BTC</th>
                                            <th className="py-1 px-2">R Mult</th>
                                            <th className="py-1 px-2">Net PnL $</th>
                                            <th className="py-1 px-2">Reason</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {report.journal.slice(-60).reverse().map((tr) => (
                                            <tr key={tr.tradeId} className="border-b border-[var(--border-subtle)]/50">
                                                <td className={`py-1 pr-2 font-bold ${tr.side === 'LONG' ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>{tr.side}</td>
                                                <td className="py-1 px-2">${tr.entryPrice.toFixed(1)}</td>
                                                <td className="py-1 px-2">${tr.exitPrice.toFixed(1)}</td>
                                                <td className="py-1 px-2">{tr.quantityBtc.toFixed(4)}</td>
                                                <td className={`py-1 px-2 font-bold ${tr.rMultipleNet >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>
                                                    {tr.rMultipleNet >= 0 ? '+' : ''}{tr.rMultipleNet.toFixed(2)}R
                                                </td>
                                                <td className={`py-1 px-2 font-bold ${tr.netPnlUsdt >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>
                                                    {tr.netPnlUsdt >= 0 ? '+' : ''}${tr.netPnlUsdt.toFixed(2)}
                                                </td>
                                                <td className="py-1 px-2 text-[var(--text-secondary)]">{tr.exitReason}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        {activeTab === 'MONTE_CARLO' && (
                            <div className="space-y-2.5">
                                <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-2">
                                    <BarChart2 className="w-4 h-4 text-sky-400" />
                                    <span>Politis-Romano Geometric Stationary Block Bootstrap ({q.monteCarlo.runs} runs, mean block length L={q.monteCarlo.meanExpectedBlockLen})</span>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                                    <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        <div className="text-[10px] text-[var(--text-muted)]">5th Pctl Equity</div>
                                        <div className="text-sm font-bold">${q.monteCarlo.p5EquityUsdt.toLocaleString()}</div>
                                    </div>
                                    <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        <div className="text-[10px] text-[var(--text-muted)]">Median Equity</div>
                                        <div className="text-sm font-bold text-sky-400">${q.monteCarlo.p50EquityUsdt.toLocaleString()}</div>
                                    </div>
                                    <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        <div className="text-[10px] text-[var(--text-muted)]">95th Pctl Equity</div>
                                        <div className="text-sm font-bold text-[var(--bull)]">${q.monteCarlo.p95EquityUsdt.toLocaleString()}</div>
                                    </div>
                                    <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        <div className="text-[10px] text-[var(--text-muted)]">95% Worst DD</div>
                                        <div className="text-sm font-bold text-[var(--gold)]">-{q.monteCarlo.dd95Pct.toFixed(2)}%</div>
                                    </div>
                                    <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        <div className="text-[10px] text-[var(--text-muted)]">99% Tail DD</div>
                                        <div className="text-sm font-bold text-[var(--bear)]">-{q.monteCarlo.dd99Pct.toFixed(2)}%</div>
                                    </div>
                                    <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                                        <div className="text-[10px] text-[var(--text-muted)]">Risk of 20% Ruin</div>
                                        <div className="text-sm font-bold text-[var(--text-primary)]">{q.monteCarlo.riskOfRuinPct.toFixed(2)}%</div>
                                    </div>
                                </div>
                                <div className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center gap-2 text-[11px]">
                                    <ShieldCheck className={`w-4 h-4 ${report.researchGate.passed ? 'text-[var(--bull)]' : 'text-[var(--gold)]'}`} />
                                    <span>
                                        Research Gate Status: <strong>{report.researchGate.passed ? 'PASSED' : 'RESEARCH / PAPER ONLY'}</strong>
                                        {report.researchGate.reasons[0] ? ` — ${report.researchGate.reasons[0]}` : ''}
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
