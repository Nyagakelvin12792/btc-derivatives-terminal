'use client';
import {orderPin,savePin} from '../../lib/options/wall-plans';
import OptionsLab from './OptionsLab';
import LayoutFile from './LayoutFile';
import HeaderOhlcReadout from './HeaderOhlcReadout';
import HeaderGammaRegimeBadge from './HeaderGammaRegimeBadge';
import MetricTooltip from './MetricTooltip';

import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import * as Switch from '@radix-ui/react-switch';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Command } from 'cmdk';
import { Group, Panel, Separator } from 'react-resizable-panels';
import {
    Activity,
    Anchor,
    BarChart3,
    Boxes,
    Briefcase,
    ChevronDown,
    CircleHelp,
    Columns,
    Command as CommandIcon,
    Eye,
    EyeOff,
    LayoutDashboard,
    Maximize2,
    Minimize2,
    Moon,
    Mountain,
    MoveRight,
    PanelRightOpen,
    Pause,
    Pin,
    Play,
    RotateCcw,
    Ruler,
    Search,
    Settings,
    ShieldCheck,
    Sparkles,
    Sun,
    Waves,
    X,
} from 'lucide-react';
import {
    CandlesTabIcon,
    IndicatorsFxIcon,
    JevReticleIcon,
    LayersStackIcon,
    MacroYieldTabIcon,
    StrategyCurveIcon,
    SurfaceMeshTabIcon,
    TvCrosshairIcon,
    TvFibIcon,
    TvHorizLineIcon,
    TvLongPosIcon,
    TvRectIcon,
    TvShortPosIcon,
    TvTextIcon,
    TvTrendlineIcon,
    TvVertLineIcon,
    TvVolumeProfileIcon,
} from '../icons/TerminalIcons';
import IndicatorSettingsModal from './IndicatorSettingsModal';
import MacroSvafWorkspace from './MacroSvafWorkspace';
import CandleDiagnosticsModal from './CandleDiagnosticsModal';
import type { OrderDraft } from './OrderDraftOverlay';
import WorkspaceAccount from './WorkspaceAccount';
import SimulatorOrderTicket from './SimulatorOrderTicket';
import SimulatorPerformanceView from './SimulatorPerformanceView';
import TipsEducationDrawer, { type TipsEducationSection } from './TipsEducationDrawer';
import TradingBottomDrawer, { type TradingBottomTab } from './TradingBottomDrawer';
import OrderReceiptToast from './OrderReceiptToast';
import SidePaneResizeDivider from './SidePaneResizeDivider';
import { readPersistedStudyPaneHeight, writePersistedStudyPaneHeight } from './LowerStudyPane';
import { usePropSimulatorStore } from '../../lib/simulator/use-prop-simulator-store';
import {
    resolveLiveValuationQuote,
    resolveReplayValuationQuote,
    type SimulatorValuationQuote,
} from '../../lib/simulator/valuation-quote';
import { useVenueLastPrice } from '../../lib/binance/use-venue-last-price';
import { useReplayStore } from '../../lib/replay/use-replay-store';
import { buildCausalCandlesAtCursor } from '../../lib/replay/historical-replay-engine';
import ReplayControlBar from './ReplayControlBar';
import { SlidersHorizontal as DiagnosticsIcon, HelpCircle as TipsIcon, ShieldCheck as SimulatorTabIcon } from 'lucide-react';
import StrategyTesterDock from './StrategyTesterDock';
import JevAssistantInspector from './JevAssistantInspector';
import OptionsStrikeExpiryMatrix from './OptionsStrikeExpiryMatrix';
import ExpiryCountdownControl from './ExpiryCountdownControl';

const IntegratedDealerTerrain = dynamic(
    () => import('../three/IntegratedDealerTerrain'),
    { ssr: false },
);
import type { TerrainDataContractV2 } from '../../lib/terrain/types';
import type { TrueFlowSnapshotV1 } from '../../lib/orderflow/true-flow-contracts';
import type { WorkspaceTab } from '../../lib/dashboard/types';
import { useShallow } from 'zustand/react/shallow';
import { useTerminalStore, useUx21Store } from '../../lib/dashboard/store';
import {
    resolveWorkspacePresetPatch,
    WORKSPACE_PRESET_LABELS,
    type WorkspacePresetId,
    type WorkspacePresetSnapshot,
} from '../../lib/dashboard/workspace-presets';
import { cn } from '../../lib/ui/cn';
import { DERIBIT_DTE_FILTERS, type DeribitDteFilter } from '../../lib/deribit/dte-filter';
import { prefetchBinanceMarketInterval, useBinanceMarketFeed } from '../../lib/binance/use-market-feed';
import { useBinanceLiquidityHeatmap } from '../../lib/binance/use-liquidity-heatmap';
import { useBinanceAggregateTradeCapture } from '../../lib/orderflow/use-aggregate-trade-capture';
import { useNetDrift } from '../../lib/options/use-net-drift';
import { getVenueShortLabel, type BinanceInterval, type MarketVenue } from '../../lib/binance/types';
import { replayFootprint } from '../../lib/orderflow/replay-footprint';
import { DeskNav, MarketInsights } from './InstitutionalDesk';
import './institutional.css';
import { FlowLayers, useFlowLayers } from './FlowLayers';
import MarketStructureChart from './MarketStructureChart';
import type { ChartTimeframe, ChartTool } from './types';
import RiskTerminal, {
    DEFAULT_RISK_SETTINGS,
    type PositionRiskSettings,
    readPersistedRiskSettings,
    subscribePersistedRiskSettings,
    writePersistedRiskSettings,
} from './RiskTerminal';
import type { DrawingObject, PositionPrices } from './drawing-model';
import DecisionDock from './DecisionDock';
import type { OverlayDensityMode, PriceScaleFitMode } from '../../lib/ui/design-tokens';
import { getAggregateTradeIntegrityStatus } from './trade-integrity-status';
import { ORDERFLOW_SCHEMA_VERSION, type DataIntegritySourceV1 } from '../../lib/orderflow/contracts';
import { createCaptureCoverageV1 } from '../../lib/orderflow/provenance';

interface MarketTerminalProps {
    data: TerrainDataContractV2;
    isError: boolean;
    trueFlowSnapshot?: TrueFlowSnapshotV1 | null;
}

interface MarketMetrics {
    spot: number;
    callWall: number;
    putWall: number;
    gammaFlip: number;
    maxPain: number;
    netGex: number;
    totalCallGex?: number;
    totalPutGex?: number;
    contractsCount?: number;
    putCallRatio?: number;
    atmIv?: number;
    callOi: number;
    putOi: number;
    longGamma: boolean;
}

const WORKSPACES: Array<{ id: WorkspaceTab; label: string; icon: React.ElementType }> = [
    { id: 'MARKET STRUCTURE', label: 'Market Structure', icon: BarChart3 },
    { id: 'SURFACE MAP', label: '3D Surface', icon: Mountain },
    { id: 'DASHBOARD', label: 'Overview', icon: LayoutDashboard },
    { id: 'GEX ANALYSIS', label: 'GEX Analysis', icon: Activity },
    { id: 'VANNA', label: 'Vanna', icon: Waves },
    { id: 'CHARM', label: 'Charm', icon: Sparkles },
    { id: 'OPEN INTEREST', label: 'Open Interest', icon: Boxes },
];

const OPTIONS_DTE_BUTTONS: readonly DeribitDteFilter[] = ['0D', '1D', '2D', '3D', '7D', '14D', '30D', 'ALL'];
const ORDER_FLOW_TABS = ['CVD', 'DELTA', 'NET_DRIFT'] as const;
const TIMEFRAMES: ChartTimeframe[] = ['1m', '5m', '15m', '1H', '4H', '1D'];
const BINANCE_INTERVALS: Record<ChartTimeframe, BinanceInterval> = { '1m': '1m', '5m': '5m', '15m': '15m', '1H': '1h', '4H': '4h', '1D': '1d' };

export const DRAWING_TOOLS: Array<{ id: ChartTool; label: string; icon: React.ElementType; tone?: 'long' | 'short' }> = [
    { id: 'cursor', label: 'Cursor', icon: TvCrosshairIcon },
    { id: 'trendline', label: 'Trend line', icon: TvTrendlineIcon },
    { id: 'horizontal', label: 'Horizontal line', icon: TvHorizLineIcon },
    { id: 'horizontal-ray', label: 'Horizontal ray', icon: MoveRight },
    { id: 'vertical', label: 'Vertical line', icon: TvVertLineIcon },
    { id: 'parallel-channel', label: 'Parallel channel', icon: Columns },
    { id: 'price-time-range', label: 'Price & date range', icon: Ruler },
    { id: 'rectangle', label: 'Rectangle', icon: TvRectIcon },
    { id: 'fibonacci', label: 'Fibonacci retracement', icon: TvFibIcon },
    { id: 'long-position', label: 'Long position', icon: TvLongPosIcon, tone: 'long' },
    { id: 'short-position', label: 'Short position', icon: TvShortPosIcon, tone: 'short' },
    { id: 'text', label: 'Text note', icon: TvTextIcon },
];

function subscribeWideDesk(callback: () => void) {
    const media = window.matchMedia('(min-width: 1280px)');
    media.addEventListener('change',callback);
    return () => media.removeEventListener('change',callback);
}

function subscribeDesktop(callback: () => void) {
    const media = window.matchMedia('(min-width: 768px)');
    media.addEventListener('change', callback);
    return () => media.removeEventListener('change', callback);
}

function getDesktopSnapshot() {
    return window.matchMedia('(min-width: 768px)').matches;
}

function compact(value: number | null | undefined, prefix = '') {
    if (value === null || value === undefined || !Number.isFinite(value)) return '—';
    const absolute = Math.abs(value);
    const sign = value < 0 ? '−' : '';
    if (absolute >= 1e9) return `${sign}${prefix}${(absolute / 1e9).toFixed(2)}B`;
    if (absolute >= 1e6) return `${sign}${prefix}${(absolute / 1e6).toFixed(2)}M`;
    if (absolute >= 1e3) return `${sign}${prefix}${(absolute / 1e3).toFixed(1)}K`;
    return `${sign}${prefix}${absolute.toFixed(2)}`;
}

function numeric(value: unknown, fallback?: number): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function levelStrike(value: unknown): number | undefined {
    if (typeof value === 'number') return numeric(value);
    if (value && typeof value === 'object') return numeric((value as { strike?: unknown }).strike);
    return undefined;
}

function LayerToggle({ label, checked, onCheckedChange, compact: isCompact = false, testId, extra }: { label: string; checked: boolean; onCheckedChange: () => void; compact?: boolean; testId?: string; extra?: React.ReactNode }) {
    return <div className={cn('flex items-center justify-between gap-2', isCompact ? 'py-1' : 'py-1.5')}><span className={cn('flex min-w-0 items-center gap-1 truncate text-[var(--text-primary)]', isCompact ? 'text-[10px]' : 'text-[12px]')}>{label}{extra}</span><Switch.Root data-testid={testId} aria-label={`Toggle ${label}`} checked={checked} onCheckedChange={onCheckedChange} className="relative h-5 w-9 shrink-0 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] data-[state=checked]:border-[var(--accent)]/60 data-[state=checked]:bg-[var(--accent)]/30"><Switch.Thumb className="block size-3.5 translate-x-0.5 rounded-full bg-[var(--text-muted)] transition-transform duration-150 data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-[var(--accent)] motion-reduce:transition-none" /></Switch.Root></div>;
}

function InspectorMetric({ label, value, tone = 'neutral' }: { label: string; value: string; tone?: 'neutral' | 'positive' | 'negative' }) {
    const color = tone === 'positive' ? 'text-[#2CC7A0]' : tone === 'negative' ? 'text-[#E06379]' : 'text-[#D8DEE8]';
    return <div className="flex min-w-0 items-center justify-between gap-2 rounded border border-[#18212C] bg-[#070A0F] px-2 py-2"><span className="truncate text-[10px] text-[#8390A0]">{label}</span><span className={cn('shrink-0 font-mono text-[11px] font-semibold tabular-nums', color)}>{value}</span></div>;
}

function SourceChip({ label, state, tone }: { label: string; state: string; tone: 'live' | 'shadow' | 'demo' | 'off' }) {
    const dot = tone === 'live' ? 'bg-[#2CC7A0]' : tone === 'shadow' ? 'bg-[#39A9F5]' : tone === 'demo' ? 'bg-[#E6B450]' : 'bg-[#5C697A]';
    const textTone = tone === 'live' ? 'text-[#2CC7A0]' : tone === 'shadow' ? 'text-[#39A9F5]' : tone === 'demo' ? 'text-[#E6B450]' : 'text-[#8390A0]';
    return <div className="hidden h-8 items-center gap-2 rounded border border-[#18212C] bg-[#070A0F] px-2.5 text-[9px] font-mono lg:flex"><span className={cn('size-1.5 rounded-full', dot)} /><span className="font-semibold text-[#D8DEE8]">{label}</span><span className={cn('font-bold uppercase', textTone)}>{state}</span></div>;
}

function StudyChip({ label, visible, onToggle, description }: { label: string; visible: boolean; onToggle: () => void; description: string }) {
    return <div className="flex h-7 shrink-0 items-center rounded border border-[#18212C] bg-[#0C1118] text-[9px] font-mono font-semibold text-[#39A9F5]"><span className="px-2 text-[#D8DEE8]">{label}</span><button type="button" aria-label={`${visible ? 'Hide' : 'Show'} ${label}`} onClick={onToggle} className="border-l border-[#18212C] p-1.5 text-[#8390A0] hover:text-[#D8DEE8]">{visible ? <Eye className="size-3 text-[#39A9F5]" /> : <EyeOff className="size-3" />}</button><Popover.Root><Popover.Trigger asChild><button type="button" aria-label={`${label} settings`} className="border-l border-[#18212C] p-1.5 text-[#8390A0] hover:text-[#D8DEE8]"><Settings className="size-3" /></button></Popover.Trigger><Popover.Portal><Popover.Content sideOffset={6} className="z-50 w-56 rounded border border-[#18212C] bg-[#0C1118] p-3 text-[10px] text-[#D8DEE8] shadow-xl"><div className="font-semibold text-[#D8DEE8]">{label}</div><p className="mt-1 text-pretty leading-relaxed text-[#8390A0]">{description}</p><Popover.Arrow className="fill-[#18212C]" /></Popover.Content></Popover.Portal></Popover.Root><button type="button" aria-label={`Remove ${label}`} onClick={onToggle} className="border-l border-[#18212C] p-1.5 text-[#8390A0] hover:text-[#E06379]"><X className="size-3" /></button></div>;
}

function OptionsContent({ metrics, data, isError }: { metrics: MarketMetrics; data: TerrainDataContractV2; isError: boolean }) {
    const { dataMode, dteFilter, setDteFilter, chartLayers, toggleChartLayer, setInspectorTab } = useTerminalStore(
        useShallow((s) => ({
            dataMode: s.dataMode,
            dteFilter: s.dteFilter,
            setDteFilter: s.setDteFilter,
            chartLayers: s.chartLayers,
            toggleChartLayer: s.toggleChartLayer,
            setInspectorTab: s.setInspectorTab,
        })),
    );
    const decisionReason = Math.abs((metrics.spot - metrics.gammaFlip) / metrics.spot) < 0.012 ? 'Wait for Gamma Flip confirmation' : 'Wait for retest confirmation';
    return <div className="space-y-2 p-2.5 font-sans">
        <div className="grid min-h-[92px] grid-cols-[1.25fr_1fr_0.8fr] divide-x divide-[#18212C] rounded border border-[#18212C] bg-[#070A0F] p-3"><div><div className="text-[10px] font-mono text-[#8390A0]">Gamma Regime</div><div className={cn('mt-1.5 text-xl font-bold leading-none font-mono', metrics.longGamma ? 'text-[#2CC7A0]' : 'text-[#E06379]')}>{metrics.longGamma ? 'POSITIVE' : 'NEGATIVE'}</div><div className="mt-2 text-[10px] text-[#8390A0]">{metrics.longGamma ? 'mean-reversion' : 'expansion'}</div></div><div className="pl-3"><div className="text-[10px] font-mono text-[#8390A0]">Net GEX</div><div className={cn('mt-3 font-mono text-base font-bold tabular-nums', metrics.longGamma ? 'text-[#2CC7A0]' : 'text-[#E06379]')}>{compact(metrics.netGex, '$')}</div></div><div className="pl-3"><div className="text-[10px] font-mono text-[#8390A0]">Flip</div><div className="mt-3 font-mono text-[13px] font-bold tabular-nums text-[#39A9F5]">{Math.round(metrics.gammaFlip).toLocaleString()}</div></div></div>
        <div className="rounded border border-[#18212C] bg-[#070A0F] p-2.5"><div className="mb-2 text-[10px] font-mono font-semibold text-[#8390A0]">DTE (Days to Expiry)</div><div className="grid grid-cols-4 gap-1">{OPTIONS_DTE_BUTTONS.map((filter) => <button key={filter} type="button" onClick={() => setDteFilter(filter)} title={filter === 'ALL' ? 'All expiries' : filter === '0D' ? '0DTE front expiry only' : `Expiries up to ${filter.replace('D', '')} days`} className={cn('h-7 rounded border font-mono text-[9px] font-bold transition-colors', dteFilter === filter ? 'border-[#39A9F5]/60 bg-[#39A9F5]/15 text-[#39A9F5]' : 'border-[#18212C] text-[#8390A0] hover:text-[#D8DEE8]')}>{filter}</button>)}</div><div className="mt-2 grid grid-cols-2 gap-1.5"><InspectorMetric label="Call Wall" value={Math.round(metrics.callWall).toLocaleString()} tone="positive" /><InspectorMetric label="Put Wall" value={Math.round(metrics.putWall).toLocaleString()} tone="negative" /><InspectorMetric label="Max Pain" value={Math.round(metrics.maxPain).toLocaleString()} /><InspectorMetric label="Key P/C" value={metrics.putCallRatio === undefined ? '—' : metrics.putCallRatio.toFixed(2)} /><InspectorMetric label="Near-ATM IV" value={metrics.atmIv === undefined ? '—' : `${(metrics.atmIv > 3 ? metrics.atmIv : metrics.atmIv * 100).toFixed(1)}%`} /><InspectorMetric label="IV Rank" value="N/A" /><InspectorMetric label="Key Call OI" value={compact(metrics.callOi)} /><InspectorMetric label="Key Put OI" value={compact(metrics.putOi)} /></div></div>
        <div className="grid grid-cols-[1fr_0.92fr] gap-1.5"><div className="rounded border border-[#18212C] bg-[#070A0F] p-2.5"><div className="mb-0.5 text-[10px] font-mono font-semibold text-[#8390A0]">Show on chart</div><LayerToggle compact label="Walls" checked={chartLayers.walls} onCheckedChange={() => toggleChartLayer('walls')} /><LayerToggle compact label="Gamma Regime" checked={chartLayers.gammaRegime} onCheckedChange={() => toggleChartLayer('gammaRegime')} /><LayerToggle compact label="Gamma Flip" checked={chartLayers.gammaFlip} onCheckedChange={() => toggleChartLayer('gammaFlip')} /><LayerToggle compact label="Max Pain" checked={chartLayers.maxPain} onCheckedChange={() => toggleChartLayer('maxPain')} /><LayerToggle compact label="Secondary GEX" checked={chartLayers.secondaryWalls} onCheckedChange={() => toggleChartLayer('secondaryWalls')} />
<LayerToggle compact label="Trading Sessions" checked={Boolean(chartLayers.sessions)} onCheckedChange={() => toggleChartLayer('sessions')} /></div><div className="rounded border border-[#18212C] bg-[#070A0F] p-2.5"><div className="text-[10px] font-mono font-semibold text-[#8390A0]">Display</div><div className="mt-2 grid grid-cols-2 gap-1">{(['GEX', 'OI'] as const).map((display) => <button key={display} type="button" disabled={display === 'OI'} title={display === 'OI' ? 'Requires a full-chain call/put OI wall contract' : 'Gamma exposure walls'} className={cn('h-7 rounded border font-mono text-[9px] font-bold disabled:cursor-not-allowed disabled:opacity-40 transition-colors', display === 'GEX' ? 'border-[#39A9F5]/60 bg-[#39A9F5]/15 text-[#39A9F5]' : 'border-[#18212C] text-[#8390A0]')}>{display}</button>)}</div><div className="mt-4 space-y-2.5 text-[9px] font-mono text-[#8390A0]"><div className="flex items-center gap-1.5"><span className="h-1 w-4 bg-[#2CC7A0]" />Primary Wall</div><div className="flex items-center gap-1.5"><span className="w-4 border-t border-dashed border-[#8390A0]" />Secondary Wall</div><div className="flex items-center gap-1.5"><span className="w-4 border-t border-dotted border-[#5C697A]" />Max Pain</div></div></div></div>
        <div className="min-h-[110px] rounded border border-[#18212C] bg-[#070A0F] p-3"><div className="flex items-center justify-between"><span className="font-mono text-[10px] font-semibold text-[#8390A0]">Decision State</span><button type="button" onClick={() => setInspectorTab('DECISION')} className="rounded border border-[#39A9F5]/40 px-2.5 py-1 font-mono text-[9px] font-semibold text-[#39A9F5] hover:bg-[#39A9F5]/10">Open →</button></div><div className="mt-2 font-mono text-xl font-black text-[#D8DEE8]">NO TRADE</div><p className="mt-1 text-pretty text-[10px] text-[#8390A0]">{decisionReason}</p></div>
        <p className="border-t border-[#18212C] px-0.5 pt-2 text-pretty text-[8px] leading-relaxed text-[#5C697A]">Dealer positioning uses {data.assumptionModel}. It is not directly observed inventory. {isError && dataMode === 'LIVE' ? 'Live feed unavailable.' : ''}</p>
    </div>;
}

const UtcClock = React.memo(function UtcClock() {
    const [utcNow, setUtcNow] = useState('--:--:--');
    useEffect(() => {
        const updateClock = () => setUtcNow(new Date().toISOString().slice(11, 19));
        updateClock();
        const timer = window.setInterval(updateClock, 1000);
        return () => window.clearInterval(timer);
    }, []);
    return <span className="hidden sm:inline">UTC {utcNow}</span>;
});

export default function MarketTerminal({ data, isError, trueFlowSnapshot }: MarketTerminalProps) {
    const [deskOpen,setDeskOpen] = useState<boolean | null>(null);
    const [shelfHost, setShelfHost] = useState<HTMLDivElement|null>(null);
    const [zoomHost, setZoomHost] = useState<HTMLDivElement|null>(null);
    const [indicatorsOpen, setIndicatorsOpen] = useState(false);
    const queryClient = useQueryClient();
    const [paletteOpen, setPaletteOpen] = useState(false);
    const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
    const [savedAt, setSavedAt] = useState<string | null>(null);
    const [activeTool, setActiveTool] = useState<ChartTool>('cursor');
    const [keepDrawing, setKeepDrawing] = useState(false);
    const [selectedDrawing, setSelectedDrawing] = useState<DrawingObject | null>(null);
    const jevTriggerRef = useRef<HTMLButtonElement | null>(null);
    const positionUpdateRef = useRef<((prices: PositionPrices, drawingId?: string) => void) | null>(null);

    const handleRegisterPositionUpdater = useCallback((updater: ((prices: PositionPrices, drawingId?: string) => void) | null) => {
        positionUpdateRef.current = updater;
    }, []);

    const handleUpdatePositionPrices = useCallback((prices: PositionPrices, drawingId?: string) => {
        positionUpdateRef.current?.(prices, drawingId);
    }, []);
    const timeframe = useTerminalStore((s) => s.timeframe);
    const setTimeframe = useTerminalStore((s) => s.setTimeframe);
    const marketVenue = useTerminalStore((s) => s.marketVenue);
    const setMarketVenue = useTerminalStore((s) => s.setMarketVenue);
    const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
    const [tipsOpen, setTipsOpen] = useState(false);
    const [tipsSection, setTipsSection] = useState<TipsEducationSection>('IV_WALLS');
    const [orderDraft,setOrderDraft] = useState<OrderDraft | null>(null);
    const [compactTicket,setCompactTicket] = useState(false);
    const [orderTicketOpen, setOrderTicketOpen] = useState(false);
    const replayActive = useReplayStore((s) => s.replayActive);
    const replayIsPlaying = useReplayStore((s) => s.isPlaying);
    const replayCursorMs = useReplayStore((s) => s.cursorTimeMs);
    const replaySessionId = useReplayStore((s) => s.sessionId);
    const replayPrecisionMode = useReplayStore((s) => s.precisionMode);
    const replayPickStartBarMode = useReplayStore((s) => s.pickStartBarMode);
    const replayLoading = useReplayStore((s) => s.loading);
    const replayVenue = useReplayStore((s) => s.venue);
    const replayBase1mBars = useReplayStore((s) => s.base1mBars);
    const replayTfContextBars = useReplayStore((s) => s.tfContextBars);
    const replayTrades = useReplayStore((s) => s.trades);
    const replayCoverage = useReplayStore((s) => s.coverage);
    const enterReplay = useReplayStore((s) => s.enterReplay);
    const exitReplay = useReplayStore((s) => s.exitReplay);
    const seekReplayTo = useReplayStore((s) => s.seekTo);
    const tickReplayAdvance = useReplayStore((s) => s.tickAdvance);
    const ensureReplayTimeframeContext = useReplayStore((s) => s.ensureTimeframeContext);
    const hydrateReplayDataset = useReplayStore((s) => s.hydrateDatasetForCursor);
    const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
    const [showStudyChipsStrip, setShowStudyChipsStrip] = useState(false);
    const [overlayDensity] = useState<OverlayDensityMode>('STANDARD');
    const [priceScaleFit, setPriceScaleFit] = useState<PriceScaleFitMode>('CANDLE_FIT');
    const [showSessionHighLowLines, setShowSessionHighLowLines] = useState(false);
    const [showSessionOpeningRange, setShowSessionOpeningRange] = useState(false);
    const riskSettings = useSyncExternalStore(
        subscribePersistedRiskSettings,
        readPersistedRiskSettings,
        () => DEFAULT_RISK_SETTINGS,
    );

    const handleRiskSettingsChange = useCallback((next: PositionRiskSettings) => {
        writePersistedRiskSettings(next);
    }, []);
    const isDesktop = useSyncExternalStore(subscribeDesktop, getDesktopSnapshot, () => false);
    const {
        workspaceMode,
        setWorkspaceMode,
        setActiveWorkspace,
        dataMode,
        setDataMode,
        inspectorOpen,
        setInspectorOpen,
        setInspectorTab,
        studyPaneOpen,
        setStudyPaneOpen,
        activeOrderFlowStudy,
        setActiveOrderFlowStudy,
        dteFilter,
        setDteFilter,
        selectedExpiryFilter,
        setSelectedExpiryFilter,
        chartLayers,
        toggleChartLayer,
        setChartLayers,
        resetWorkspaceUi,
        vpApproachMode,
        setVpApproachMode,
    } = useTerminalStore(
        useShallow((s) => ({
            workspaceMode: s.workspaceMode,
            setWorkspaceMode: s.setWorkspaceMode,
            setActiveWorkspace: s.setActiveWorkspace,
            dataMode: s.dataMode,
            setDataMode: s.setDataMode,
            inspectorOpen: s.inspectorOpen,
            setInspectorOpen: s.setInspectorOpen,
            setInspectorTab: s.setInspectorTab,
            studyPaneOpen: s.studyPaneOpen,
            setStudyPaneOpen: s.setStudyPaneOpen,
            activeOrderFlowStudy: s.activeOrderFlowStudy,
            setActiveOrderFlowStudy: s.setActiveOrderFlowStudy,
            dteFilter: s.dteFilter,
            setDteFilter: s.setDteFilter,
            selectedExpiryFilter: s.selectedExpiryFilter,
            setSelectedExpiryFilter: s.setSelectedExpiryFilter,
            chartLayers: s.chartLayers,
            toggleChartLayer: s.toggleChartLayer,
            setChartLayers: s.setChartLayers,
            resetWorkspaceUi: s.resetWorkspaceUi,
            vpApproachMode: s.vpApproachMode,
            setVpApproachMode: s.setVpApproachMode,
        })),
    );
    const {
        theme,
        toggleTheme,
        densityMode,
        setDensityMode,
        topWorkspace,
        setTopWorkspace,
        ivWallsOnlyMode,
        toggleIvWallsOnlyMode,
        showHistoricalIvWalls,
        setShowHistoricalIvWalls,
        showAoiSignals,
        setShowAoiSignals,
        showTpoProfile,
        setShowTpoProfile,
        showDeltaProfile,
        setShowDeltaProfile,
        strategyDrawerOpen,
        setStrategyDrawerOpen,
        jevDrawerOpen,
        setJevDrawerOpen,
        riskDrawerOpen,
        setRiskDrawerOpen,
        toggleRiskDrawer,
        setActiveSettingsModal,
        vpSettings,
        setVpSettings,
        luxSessionsSettings,
        setLuxSessionsSettings,
        amtDeltaSettings,
        setAmtDeltaSettings,
        tradingBottomOpen,
        setTradingBottomOpen,
        tradingBottomTab,
        setTradingBottomTab,
        tradingDrawerHeight,
        setTradingDrawerHeight,
        sidePaneWidths,
        setSidePaneWidth,
        showBarCloseCountdown,
        setShowBarCloseCountdown,
        chartToolsHidden,
        hiddenToolsSnapshot,
        setChartToolsHidden,
        objectsManagerOpen,
        toggleObjectsManagerOpen,
        workspacePreset,
        setWorkspacePreset,
        customWorkspaceSnapshot,
        setCustomWorkspaceSnapshot,
        rightSidebarPanel,
        setRightSidebarPanel,
        focusMode,
        focusModePriorState,
        setFocusMode,
    } = useUx21Store(
        useShallow((s) => ({
            theme: s.theme,
            toggleTheme: s.toggleTheme,
            densityMode: s.densityMode,
            setDensityMode: s.setDensityMode,
            topWorkspace: s.topWorkspace,
            setTopWorkspace: s.setTopWorkspace,
            ivWallsOnlyMode: s.ivWallsOnlyMode,
            toggleIvWallsOnlyMode: s.toggleIvWallsOnlyMode,
            showHistoricalIvWalls: s.showHistoricalIvWalls,
            setShowHistoricalIvWalls: s.setShowHistoricalIvWalls,
            showAoiSignals: s.showAoiSignals,
            setShowAoiSignals: s.setShowAoiSignals,
            showTpoProfile: s.showTpoProfile,
            setShowTpoProfile: s.setShowTpoProfile,
            showDeltaProfile: s.showDeltaProfile,
            setShowDeltaProfile: s.setShowDeltaProfile,
            strategyDrawerOpen: s.strategyDrawerOpen,
            setStrategyDrawerOpen: s.setStrategyDrawerOpen,
            jevDrawerOpen: s.jevDrawerOpen,
            setJevDrawerOpen: s.setJevDrawerOpen,
            riskDrawerOpen: s.riskDrawerOpen,
            setRiskDrawerOpen: s.setRiskDrawerOpen,
            toggleRiskDrawer: s.toggleRiskDrawer,
            setActiveSettingsModal: s.setActiveSettingsModal,
            vpSettings: s.vpSettings,
            setVpSettings: s.setVpSettings,
            luxSessionsSettings: s.luxSessionsSettings,
            setLuxSessionsSettings: s.setLuxSessionsSettings,
            amtDeltaSettings: s.amtDeltaSettings,
            setAmtDeltaSettings: s.setAmtDeltaSettings,
            tradingBottomOpen: s.tradingDrawerOpen,
            setTradingBottomOpen: s.setTradingDrawerOpen,
            tradingBottomTab: s.tradingDrawerTab,
            setTradingBottomTab: s.setTradingDrawerTab,
            tradingDrawerHeight: s.tradingDrawerHeight,
            setTradingDrawerHeight: s.setTradingDrawerHeight,
            sidePaneWidths: s.sidePaneWidths,
            setSidePaneWidth: s.setSidePaneWidth,
            showBarCloseCountdown: s.showBarCloseCountdown,
            setShowBarCloseCountdown: s.setShowBarCloseCountdown,
            chartToolsHidden: s.chartToolsHidden,
            hiddenToolsSnapshot: s.hiddenToolsSnapshot,
            setChartToolsHidden: s.setChartToolsHidden,
            objectsManagerOpen: s.objectsManagerOpen,
            toggleObjectsManagerOpen: s.toggleObjectsManagerOpen,
            workspacePreset: s.workspacePreset,
            setWorkspacePreset: s.setWorkspacePreset,
            customWorkspaceSnapshot: s.customWorkspaceSnapshot,
            setCustomWorkspaceSnapshot: s.setCustomWorkspaceSnapshot,
            rightSidebarPanel: s.rightSidebarPanel,
            setRightSidebarPanel: s.setRightSidebarPanel,
            focusMode: s.focusMode,
            focusModePriorState: s.focusModePriorState,
            setFocusMode: s.setFocusMode,
        })),
    );
    const applyWorkspacePreset = useCallback(
        (nextPreset: WorkspacePresetId) => {
            if (topWorkspace !== 'CHART') setTopWorkspace('CHART');
            const currentSnap: WorkspacePresetSnapshot = {
                chartLayers: { ...chartLayers },
                studyPaneOpen,
                activeOrderFlowStudy,
                rightSidebarPanel,
                jevDrawerOpen,
                showDeltaProfile,
                showTpoProfile,
                showHistoricalIvWalls,
            };
            if (workspacePreset === 'CUSTOM' && nextPreset !== 'CUSTOM') {
                setCustomWorkspaceSnapshot(currentSnap);
            }
            const nextSnap = resolveWorkspacePresetPatch(nextPreset, customWorkspaceSnapshot, currentSnap);
            setChartLayers(nextSnap.chartLayers);
            setStudyPaneOpen(nextSnap.studyPaneOpen);
            setActiveOrderFlowStudy(nextSnap.activeOrderFlowStudy);
            setRightSidebarPanel(nextSnap.rightSidebarPanel);
            setJevDrawerOpen(nextSnap.jevDrawerOpen);
            setShowDeltaProfile(nextSnap.showDeltaProfile);
            setShowTpoProfile(nextSnap.showTpoProfile);
            setShowHistoricalIvWalls(nextSnap.showHistoricalIvWalls);
            setWorkspacePreset(nextPreset);
        },
        [
            activeOrderFlowStudy,
            chartLayers,
            customWorkspaceSnapshot,
            jevDrawerOpen,
            rightSidebarPanel,
            setActiveOrderFlowStudy,
            setChartLayers,
            setCustomWorkspaceSnapshot,
            setJevDrawerOpen,
            setRightSidebarPanel,
            setShowDeltaProfile,
            setShowHistoricalIvWalls,
            setShowTpoProfile,
            setStudyPaneOpen,
            setTopWorkspace,
            setWorkspacePreset,
            showDeltaProfile,
            showHistoricalIvWalls,
            showTpoProfile,
            studyPaneOpen,
            topWorkspace,
            workspacePreset,
        ],
    );
    const toggleFocusMode = useCallback(() => {
        if (!focusMode) {
            setFocusMode(true, {
                rightSidebarPanel,
                jevDrawerOpen,
                riskDrawerOpen,
                strategyDrawerOpen,
                studyPaneOpen,
                orderTicketOpen,
                tradingBottomOpen,
                diagnosticsOpen,
                tipsOpen,
            });
            setRightSidebarPanel('NONE');
            setJevDrawerOpen(false);
            setRiskDrawerOpen(false);
            setStrategyDrawerOpen(false);
            setStudyPaneOpen(false);
            setOrderTicketOpen(false);
            setTradingBottomOpen(false);
            setDiagnosticsOpen(false);
            setTipsOpen(false);
            return;
        }
        const prior = focusModePriorState;
        setFocusMode(false, null);
        if (prior) {
            setRightSidebarPanel(prior.rightSidebarPanel);
            setJevDrawerOpen(prior.jevDrawerOpen);
            setRiskDrawerOpen(prior.riskDrawerOpen);
            setStrategyDrawerOpen(prior.strategyDrawerOpen);
            setStudyPaneOpen(prior.studyPaneOpen);
            setOrderTicketOpen(prior.orderTicketOpen);
            setTradingBottomOpen(prior.tradingBottomOpen);
            setDiagnosticsOpen(prior.diagnosticsOpen);
            setTipsOpen(prior.tipsOpen);
        }
    }, [
        diagnosticsOpen,
        focusMode,
        focusModePriorState,
        jevDrawerOpen,
        orderTicketOpen,
        rightSidebarPanel,
        riskDrawerOpen,
        setFocusMode,
        setJevDrawerOpen,
        setRightSidebarPanel,
        setRiskDrawerOpen,
        setStrategyDrawerOpen,
        setStudyPaneOpen,
        setTradingBottomOpen,
        strategyDrawerOpen,
        studyPaneOpen,
        tipsOpen,
        tradingBottomOpen,
    ]);
    useEffect(() => {
        if (typeof document !== 'undefined') {
            document.documentElement.dataset.theme = theme;
            document.documentElement.dataset.density = densityMode;
        }
    }, [theme, densityMode]);
    const flow = useFlowLayers(dataMode === 'LIVE' && !replayActive, marketVenue === 'BINANCE_PERP');
    const marketFeed = useBinanceMarketFeed(BINANCE_INTERVALS[timeframe], dataMode === 'LIVE' && !replayActive, marketVenue);
    const venueQuote = useVenueLastPrice(marketVenue, dataMode === 'LIVE' && !replayActive);
    const liquidityFeed = useBinanceLiquidityHeatmap(dataMode === 'LIVE', {
        venue: marketVenue,
        heatmap: {
            tickSize: 10,
            visibleDepthBps: 100,
            minNotionalUsd: 0,
            maxFrames: 600,
            bucketMs: 1_000,
            maxLevelsPerSide: 400,
        },
        maxClientFrames: 600,
    });
    const aggregateTradeFeed = useBinanceAggregateTradeCapture(
        dataMode === 'LIVE',
        {
            venue: marketVenue,
            trueFlowInterval: BINANCE_INTERVALS[timeframe],
        },
        { bypassServerGate: true },
    );
    // A fixed observation stream keeps level visits intact when display aggregation changes.
    // Bounded independently from the chart's full footprint session accumulator.
    const jevObservationFeed = useBinanceAggregateTradeCapture(dataMode === 'LIVE' && !replayActive, {
        venue: marketVenue, trueFlowInterval: '15m', maxTrades: 20_000, maxDerivedBars: 120,
    }, { bypassServerGate: true });
    const activeEvaluation = usePropSimulatorStore((s) => s.activeEvaluation);
    const simLastReceipt = usePropSimulatorStore((s) => s.lastReceipt);
    const dismissSimReceipt = usePropSimulatorStore((s) => s.dismissReceipt);
    const processSimulatorTick = usePropSimulatorStore((s) => s.processPriceTick);
    const prevReplayCursorMsRef = useRef<number>(replayCursorMs);
    const lastValidValuationRef = useRef<SimulatorValuationQuote | null>(null);
    const processedLiveQuoteKeyRef = useRef<string | null>(null);
    const hasTradesInCurrentReplaySession = useMemo(
        () =>
            activeEvaluation.journal.some((j) => j.sessionId === replaySessionId) ||
            activeEvaluation.openPositions.some((p) => (p.executionMode ?? 'LIVE_PAPER') === 'REPLAY' && p.sessionId === replaySessionId) ||
            activeEvaluation.fills.some((f) => f.sessionId === replaySessionId),
        [activeEvaluation.fills, activeEvaluation.journal, activeEvaluation.openPositions, replaySessionId],
    );

    const replayBars = useMemo(() => {
        if (!replayActive || replayBase1mBars.length === 0) return [];
        return buildCausalCandlesAtCursor({
            base1mBars: replayBase1mBars,
            baseTimeframeBars: replayTfContextBars[timeframe] ?? [],
            trades: replayTrades,
            timeframe,
            cursorTimeMs: replayCursorMs,
            precisionMode: replayPrecisionMode,
        });
    }, [replayActive, replayBase1mBars, replayCursorMs, replayPrecisionMode, replayTfContextBars, replayTrades, timeframe]);

    // Hydrate persisted replay session on reload or venue/timeframe change while keeping cursorTimeMs exact
    useEffect(() => {
        if (!replayActive) return;
        const activeCursorMs = useReplayStore.getState().cursorTimeMs;
        if ((replayBase1mBars.length === 0 || replayVenue !== marketVenue) && !replayLoading) {
            void hydrateReplayDataset(activeCursorMs, marketVenue, timeframe);
            return;
        }
        void ensureReplayTimeframeContext(timeframe, marketVenue);
    }, [
        ensureReplayTimeframeContext,
        hydrateReplayDataset,
        marketVenue,
        replayActive,
        replayBase1mBars.length,
        replayLoading,
        replayVenue,
        timeframe,
    ]);

    // Causal Replay timer loop (500ms tick cadence scaled by replay speed)
    useEffect(() => {
        if (!replayActive || !replayIsPlaying) return;
        const id = window.setInterval(() => {
            tickReplayAdvance(timeframe);
        }, 500);
        return () => window.clearInterval(id);
    }, [replayActive, replayIsPlaying, tickReplayAdvance, timeframe]);

    // Canonical Simulator Valuation Quote: strictly independent of selected chart timeframe
    const fallbackTickPrice =
        dataMode === 'LIVE'
            ? marketFeed.ticker?.lastPrice ?? null
            : data.spotPrice > 0
              ? data.spotPrice
              : 68_000;
    const valuationQuote = useMemo<SimulatorValuationQuote>(() => {
        if (venueQuote.overrideQuote) {
            return {
                price: venueQuote.overrideQuote.price,
                timestampMs: venueQuote.overrideQuote.timestampMs,
                source: 'OVERRIDE',
                sourceLabel: `Injected Quote (${getVenueShortLabel(marketVenue)})`,
                venue: marketVenue,
                executionMode: replayActive ? 'REPLAY' : 'LIVE_PAPER',
                sessionId: replayActive ? replaySessionId : 'live-paper',
                stale: Boolean(venueQuote.overrideQuote.stale),
                eventId: venueQuote.overrideQuote.tradeId,
            };
        }
        if (replayActive) {
            return resolveReplayValuationQuote({
                replayTrades,
                replayBase1mBars,
                replayCursorMs,
                replayPrecisionMode,
                venue: marketVenue,
                sessionId: replaySessionId,
                previousValid: lastValidValuationRef.current,
            });
        }
        return resolveLiveValuationQuote({
            lastTradePrice: venueQuote.price,
            lastTradeTimeMs: venueQuote.timestampMs,
            lastTradeId: venueQuote.tradeId,
            tickerLastPrice: dataMode === 'LIVE' ? marketFeed.ticker?.lastPrice ?? null : null,
            tickerTimeMs: marketFeed.lastEventAt,
            venue: marketVenue,
            feedState: marketFeed.state,
            streamStale: venueQuote.stale,
            previousValid: lastValidValuationRef.current,
            fallbackDemoPrice: fallbackTickPrice ?? 68_000,
            isDemo: dataMode === 'DEMO',
        });
    }, [
        dataMode,
        fallbackTickPrice,
        marketFeed.lastEventAt,
        marketFeed.state,
        marketFeed.ticker?.lastPrice,
        marketVenue,
        replayActive,
        replayBase1mBars,
        replayCursorMs,
        replayPrecisionMode,
        replaySessionId,
        replayTrades,
        venueQuote.overrideQuote,
        venueQuote.price,
        venueQuote.stale,
        venueQuote.timestampMs,
        venueQuote.tradeId,
    ]);

    useEffect(() => {
        if (valuationQuote.price > 0 && !valuationQuote.stale) {
            lastValidValuationRef.current = valuationQuote;
        }
    }, [valuationQuote]);

    // Strict isolation: LIVE_PAPER execution ONLY reacts to newly arrived venue trades/overrides (never chart candles!)
    useEffect(() => {
        if (venueQuote.overrideQuote?.tradeId) {
            const ov = venueQuote.overrideQuote;
            const ovKey = `ov-${replayActive ? 'R' : 'L'}-${ov.tradeId}-${ov.price}`;
            if (processedLiveQuoteKeyRef.current !== ovKey) {
                processedLiveQuoteKeyRef.current = ovKey;
                processSimulatorTick(ov.price, ov.price, ov.price, ov.timestampMs, {
                    executionMode: replayActive ? 'REPLAY' : 'LIVE_PAPER',
                    sessionId: replayActive ? replaySessionId : 'live-paper',
                    eventKey: ovKey,
                });
            }
            return;
        }
        if (replayActive || dataMode !== 'LIVE') return;
        if (venueQuote.price === null || !Number.isFinite(venueQuote.price) || venueQuote.price <= 0) return;
        const ts = venueQuote.timestampMs ?? Date.now();
        const eventKey = `live-${marketVenue}-${venueQuote.tradeId ?? ts}`;
        if (processedLiveQuoteKeyRef.current === eventKey) return;
        processedLiveQuoteKeyRef.current = eventKey;
        processSimulatorTick(venueQuote.price, venueQuote.price, venueQuote.price, ts, {
            executionMode: 'LIVE_PAPER',
            eventKey,
        });
    }, [
        dataMode,
        marketVenue,
        processSimulatorTick,
        replayActive,
        replaySessionId,
        venueQuote.overrideQuote,
        venueQuote.price,
        venueQuote.timestampMs,
        venueQuote.tradeId,
    ]);

    // Replay ticks evaluate ONLY REPLAY orders/positions strictly on causal base-resolution advances (never higher-TF highs/lows)
    useEffect(() => {
        if (!replayActive) {
            prevReplayCursorMsRef.current = replayCursorMs;
            return;
        }
        const prevMs = prevReplayCursorMsRef.current;
        if (replayCursorMs <= prevMs) {
            prevReplayCursorMsRef.current = replayCursorMs;
            return;
        }
        prevReplayCursorMsRef.current = replayCursorMs;

        const causalStepTrades =
            replayPrecisionMode === 'TRADE'
                ? replayTrades.filter((t) => t.tradeTime > prevMs && t.tradeTime <= replayCursorMs)
                : [];
        const stepped1mBars = replayBase1mBars.filter(
            (b) => b.closeTime > prevMs && b.closeTime <= replayCursorMs,
        );
        const lastBaseQuote = resolveReplayValuationQuote({
            replayTrades,
            replayBase1mBars,
            replayCursorMs,
            replayPrecisionMode,
            venue: marketVenue,
            sessionId: replaySessionId,
        });
        const markClose = lastBaseQuote.price;
        if (markClose <= 0) return;

        const lowAcrossStep = stepped1mBars.length
            ? Math.min(...stepped1mBars.map((b) => b.low))
            : markClose;
        const highAcrossStep = stepped1mBars.length
            ? Math.max(...stepped1mBars.map((b) => b.high))
            : markClose;
        const earliestBarOpenMs = stepped1mBars.length
            ? Math.min(...stepped1mBars.map((b) => b.time * 1000))
            : replayCursorMs;

        processSimulatorTick(
            markClose,
            lowAcrossStep,
            highAcrossStep,
            replayCursorMs,
            {
                barOpenTimeMs: earliestBarOpenMs,
                executionMode: 'REPLAY',
                sessionId: replaySessionId,
                eventKey: `rstep-${replaySessionId}-${prevMs}-${replayCursorMs}`,
                tradeSequence: causalStepTrades.length
                    ? causalStepTrades.map((t) => ({ price: t.price, timestampMs: t.tradeTime }))
                    : undefined,
            },
        );
    }, [
        marketVenue,
        processSimulatorTick,
        replayActive,
        replayBase1mBars,
        replayCursorMs,
        replayPrecisionMode,
        replaySessionId,
        replayTrades,
    ]);

    const exactFlow=selectedExpiryFilter&&!DERIBIT_DTE_FILTERS.includes(selectedExpiryFilter as DeribitDteFilter)?selectedExpiryFilter:null;
    const netDrift = useNetDrift(dteFilter, dataMode === 'LIVE'&&!replayActive,exactFlow);
    const replayFlow = useMemo(() => replayActive && replayPrecisionMode === 'TRADE' && chartLayers.footprint
        ? replayFootprint(replayTrades, replayCursorMs, marketVenue, BINANCE_INTERVALS[timeframe])
        : null, [chartLayers.footprint, replayActive, replayPrecisionMode, replayTrades, replayCursorMs, marketVenue, timeframe]);
    const activeTrueFlow = replayActive ? null : trueFlowSnapshot
        ?? (dataMode === 'LIVE' && aggregateTradeFeed.capability === 'ENABLED'
            ? aggregateTradeFeed.trueFlow
            : null);

    useEffect(() => {
        if (typeof window === 'undefined' || window.innerWidth >= 768) return;
        if (riskDrawerOpen) {
            setOrderTicketOpen(false);
            setTradingBottomOpen(false);
            setDiagnosticsOpen(false);
            setTipsOpen(false);
            setStrategyDrawerOpen(false);
            setJevDrawerOpen(false);
        }
    }, [riskDrawerOpen, setJevDrawerOpen, setStrategyDrawerOpen]);

    useEffect(() => {
        const handler = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                setPaletteOpen((open) => !open);
                return;
            }
            if (event.key === 'Escape') {
                setActiveTool('cursor');
                return;
            }
            const tag = (event.target as HTMLElement | null)?.tagName?.toLowerCase();
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || (event.target as HTMLElement | null)?.isContentEditable) {
                return;
            }
            if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'r') {
                event.preventDefault();
                toggleRiskDrawer();
                return;
            }
            if (!event.ctrlKey && !event.metaKey && !event.altKey && event.shiftKey && event.key.toLowerCase() === 'f') {
                event.preventDefault();
                toggleFocusMode();
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [toggleFocusMode, toggleRiskDrawer]);

    const isLiveOptionsUnavailable = (dataMode === 'LIVE' && (isError || data.dataMode !== 'LIVE')) || replayActive;

    const effectiveOptionsData = useMemo<TerrainDataContractV2>(() => {
        if (isLiveOptionsUnavailable) {
            return {
                ...data,
                dataMode: 'DEGRADED',
                keyLevels: {} as TerrainDataContractV2['keyLevels'],
                keyContracts: [],
                confluenceLevels: [],
                maxPainByExpiry: [],
                surfaceGrid: [],
                summary: {
                    ...data.summary,
                    totalCallGex: 0,
                    totalPutGex: 0,
                    netGex: 0,
                    totalOpenInterest: 0,
                    contractsCount: 0,
                },
            };
        }
        const exactExpiry =
            selectedExpiryFilter && !DERIBIT_DTE_FILTERS.includes(selectedExpiryFilter as (typeof DERIBIT_DTE_FILTERS)[number])
                ? selectedExpiryFilter
                : null;
        if (!exactExpiry) return data;

        const filteredContracts = (data.keyContracts || []).filter((c) => {
            const cExp = String((c as { expiration?: string; expiry?: string }).expiration ?? (c as { expiry?: string }).expiry ?? '');
            return cExp === exactExpiry || cExp.startsWith(exactExpiry);
        });
        const filteredMaxPain = (data.maxPainByExpiry || []).filter((mp) => {
            const mpExp = String((mp as { expiration?: string; expiry?: string }).expiration ?? (mp as { expiry?: string }).expiry ?? '');
            return mpExp === exactExpiry || mpExp.startsWith(exactExpiry);
        });
        if (filteredContracts.length === 0 && filteredMaxPain.length === 0) {
            return data;
        }
        return {
            ...data,
            keyContracts: filteredContracts.length > 0 ? filteredContracts : data.keyContracts,
            maxPainByExpiry: filteredMaxPain.length > 0 ? filteredMaxPain : data.maxPainByExpiry,
        };
    }, [data, isLiveOptionsUnavailable, selectedExpiryFilter]);

    const metrics = useMemo<MarketMetrics>(() => {
        const summary = effectiveOptionsData.summary as unknown as Record<string, unknown>;
        const keyLevels = (effectiveOptionsData.keyLevels || {}) as unknown as Record<string, unknown>;
        const spot = numeric(effectiveOptionsData.spotPrice, numeric(summary.spotPrice, 68_000)) ?? 68_000;
        const callWall = isLiveOptionsUnavailable ? 0 : (levelStrike(keyLevels.callWall) ?? numeric(summary.topPositiveGexStrike) ?? spot * 1.05);
        const putWall = isLiveOptionsUnavailable ? 0 : (levelStrike(keyLevels.putWall) ?? numeric(summary.topNegativeGexStrike) ?? spot * 0.95);
        const gammaFlip = isLiveOptionsUnavailable ? 0 : (levelStrike(keyLevels.gammaFlip) ?? numeric(summary.gammaFlip) ?? spot);
        const maxPain = isLiveOptionsUnavailable ? 0 : (levelStrike(keyLevels.primaryMaxPain) ?? numeric(summary.maxPainStrike) ?? spot);
        const netGex = numeric(summary.netGex, 0) ?? 0;
        const calls = (effectiveOptionsData.keyContracts || []).filter((contract) => contract.type === 'call');
        const puts = (effectiveOptionsData.keyContracts || []).filter((contract) => contract.type === 'put');
        const callOi = calls.reduce((sum, contract) => sum + contract.openInterest, 0);
        const putOi = puts.reduce((sum, contract) => sum + contract.openInterest, 0);
        const nearest = [...(effectiveOptionsData.keyContracts || [])].sort((a, b) => Math.abs(a.strike - spot) - Math.abs(b.strike - spot))[0];
        return { spot, callWall, putWall, gammaFlip, maxPain, netGex, totalCallGex: numeric(summary.totalCallGex), totalPutGex: numeric(summary.totalPutGex), contractsCount: numeric(summary.contractsCount), putCallRatio: callOi > 0 ? putOi / callOi : undefined, atmIv: nearest?.iv, callOi, putOi, longGamma: netGex >= 0 };
    }, [effectiveOptionsData, isLiveOptionsUnavailable]);

    const liveSpot = venueQuote.overrideQuote?.price
        ?? (replayActive
            ? (valuationQuote.price > 0 ? valuationQuote.price : replayBars.at(-1)?.close)
            : dataMode === 'LIVE'
              ? venueQuote.price ?? marketFeed.ticker?.lastPrice ?? marketFeed.candles.at(-1)?.close
              : undefined);
    const displayedSpot = liveSpot ?? metrics.spot;
    const simulatorMarkPrice = valuationQuote.price > 0 ? valuationQuote.price : displayedSpot;
    const changePct = dataMode === 'LIVE' ? marketFeed.ticker?.priceChangePercent : numeric((data.summary as unknown as Record<string, unknown>).spot24hChangePct);
    const rawExpiry = selectedExpiryFilter ?? data.expirations?.[0];
    const parsedExpiry = rawExpiry ? Date.parse(rawExpiry) : Number.NaN;
    const expiryLabel = selectedExpiryFilter && DERIBIT_DTE_FILTERS.includes(selectedExpiryFilter as DeribitDteFilter)
        ? `DTE · ${selectedExpiryFilter}`
        : rawExpiry
            ? Number.isFinite(parsedExpiry)
                ? new Date(parsedExpiry).toLocaleDateString(undefined, { day: '2-digit', month: 'short' }).toUpperCase()
                : rawExpiry
            : 'EXPIRY';

    const deribitState = dataMode === 'LIVE' ? (isError || data.dataMode !== 'LIVE' ? 'OFFLINE' : 'LIVE') : 'DEMO';
    const binanceState = dataMode === 'DEMO' ? 'DEMO' : marketFeed.state;

    function saveLayout() {
        localStorage.setItem('btc-terminal-layout-snapshot', JSON.stringify({ timeframe, replayActive, activeOrderFlowStudy, dteFilter, chartLayers, savedAt: new Date().toISOString() }));
        setSavedAt(new Date().toLocaleTimeString());
    }

    const integrityDomains = useMemo<DataIntegritySourceV1[]>(() => {
        const replayTimestamp = Date.parse(data.timestamp);
        const safeReplayTimestamp = Number.isSafeInteger(replayTimestamp) && replayTimestamp >= 0 ? replayTimestamp : 0;
        const capturedAt = Math.max(
            safeReplayTimestamp,
            marketFeed.lastEventAt ?? 0,
            liquidityFeed.sequence.lastEventTime ?? 0,
            aggregateTradeFeed.coverage.capturedAt,
        );
        const replayCoverage = (precision: 'BAR' | 'STRUCTURAL') => createCaptureCoverageV1({
            dataMode: 'REPLAY',
            source: 'UX16_FIXTURE',
            venue: precision === 'BAR' ? marketVenue : 'DERIBIT',
            symbol: 'BTCUSDT',
            capturedAt: safeReplayTimestamp,
            eventTime: safeReplayTimestamp,
            coverageStart: null,
            coverageEnd: null,
            sequenceState: 'NOT_APPLICABLE',
            gapCount: 0,
            precision,
            approximation: precision === 'BAR' ? 'BAR_DERIVED' : 'NONE',
            quality: 'UNAVAILABLE',
        });
        const venueLabel = getVenueShortLabel(marketVenue);
        const offlineCoverage = (source: MarketVenue | 'ORDERFLOW_DERIVED', precision: 'TRADE' | 'DEPTH_BUCKET' | 'STRUCTURAL') => createCaptureCoverageV1({
            dataMode: 'LIVE',
            source: source === 'ORDERFLOW_DERIVED' ? 'ORDERFLOW_DERIVED' : 'BINANCE_SPOT',
            venue: source === 'ORDERFLOW_DERIVED' ? 'NOT_APPLICABLE' : source,
            symbol: 'BTCUSDT',
            capturedAt,
            eventTime: capturedAt,
            coverageStart: null,
            coverageEnd: null,
            sequenceState: 'OFFLINE',
            gapCount: 0,
            precision,
            approximation: 'NONE',
            quality: 'UNAVAILABLE',
        });

        const candleEventTime = marketFeed.lastEventAt ?? capturedAt;
        const candleCapturedAt = candleEventTime + Math.max(0, Math.round(marketFeed.latencyMs ?? 0));
        const candleCoverage = dataMode === 'DEMO' ? replayCoverage('BAR') : createCaptureCoverageV1({
            dataMode: 'LIVE',
            source: marketVenue,
            venue: marketVenue,
            symbol: 'BTCUSDT',
            capturedAt: Math.max(capturedAt, candleCapturedAt),
            eventTime: candleEventTime,
            coverageStart: marketFeed.lastEventAt,
            coverageEnd: marketFeed.lastEventAt,
            sequenceState: marketFeed.state === 'CONNECTING' ? 'BUFFERING' : marketFeed.state,
            gapCount: marketFeed.gapCount,
            precision: 'BAR',
            approximation: 'BAR_DERIVED',
        });
        const optionsEventTime = Number.isSafeInteger(replayTimestamp) && replayTimestamp >= 0 ? replayTimestamp : capturedAt;
        const optionsCoverage = dataMode === 'DEMO' ? replayCoverage('STRUCTURAL') : createCaptureCoverageV1({
            dataMode: 'LIVE',
            source: 'DERIBIT_OPTIONS',
            venue: 'DERIBIT',
            symbol: 'BTCUSDT',
            capturedAt: Math.max(capturedAt, optionsEventTime),
            eventTime: optionsEventTime,
            coverageStart: isError ? null : optionsEventTime,
            coverageEnd: isError ? null : optionsEventTime,
            sequenceState: isError ? 'OFFLINE' : 'NOT_APPLICABLE',
            gapCount: 0,
            precision: 'STRUCTURAL',
            approximation: 'NONE',
        });
        const depthEventTime = liquidityFeed.sequence.lastEventTime ?? capturedAt;
        const depthCoverage = dataMode === 'DEMO' ? offlineCoverage(marketVenue, 'DEPTH_BUCKET') : createCaptureCoverageV1({
            dataMode: 'LIVE',
            source: marketVenue,
            venue: marketVenue,
            symbol: 'BTCUSDT',
            capturedAt: Math.max(capturedAt, depthEventTime),
            eventTime: depthEventTime,
            coverageStart: liquidityFeed.coverage.startedAt,
            coverageEnd: liquidityFeed.coverage.endedAt,
            sequenceState: liquidityFeed.sequence.state,
            gapCount: liquidityFeed.sequence.gapCount,
            precision: 'DEPTH_BUCKET',
            approximation: 'NONE',
        });
        const depthStatus = dataMode === 'DEMO'
            ? 'UNAVAILABLE'
            : liquidityFeed.sequence.state === 'LIVE' ? 'READY'
                : liquidityFeed.sequence.state === 'BUFFERING' ? 'LOADING'
                    : liquidityFeed.sequence.state === 'GAP' ? 'PARTIAL'
                        : liquidityFeed.sequence.state === 'STALE' ? 'STALE' : 'UNAVAILABLE';
        const tradeCoverage = dataMode === 'DEMO'
            ? offlineCoverage(marketVenue, 'TRADE')
            : aggregateTradeFeed.coverage;
        const tradeStatus = getAggregateTradeIntegrityStatus({
            capability: aggregateTradeFeed.capability,
            coverage: aggregateTradeFeed.coverage,
            error: aggregateTradeFeed.error,
            stats: { acceptedCount: aggregateTradeFeed.stats.acceptedCount },
        }, dataMode);
        const tradeDetail = dataMode === 'DEMO'
            ? 'No replay tape is presented as observed live data.'
            : aggregateTradeFeed.capability === 'DISABLED'
                ? 'Shadow aggregate-trade capture is disabled by the server feature flag.'
                : aggregateTradeFeed.capability === 'CHECKING'
                    ? 'Checking the shadow aggregate-trade capture capability.'
                    : aggregateTradeFeed.capability === 'ERROR'
                        ? aggregateTradeFeed.error?.message ?? 'Shadow aggregate-trade capture is unavailable.'
                        : activeTrueFlow && activeTrueFlow.cvdSegments.length > 0
                            ? `${venueLabel} aggregate trades; ${aggregateTradeFeed.stats.acceptedCount.toLocaleString()} captured; true trade-derived CVD available with ${activeTrueFlow.cvdSegments.length} continuity segment(s).`
                            : `${venueLabel} aggregate trades; ${aggregateTradeFeed.stats.acceptedCount.toLocaleString()} captured; true-flow derivation awaiting valid coverage.`;

        return [
            {
                schemaVersion: ORDERFLOW_SCHEMA_VERSION,
                key: 'CANDLES',
                label: 'CANDLES',
                status: dataMode === 'DEMO' ? 'REPLAY' : marketFeed.state === 'LIVE' ? 'READY' : marketFeed.state === 'CONNECTING' ? 'LOADING' : marketFeed.state === 'STALE' ? 'STALE' : 'UNAVAILABLE',
                detail: dataMode === 'DEMO' ? 'UX16 demo fixture; not live market data.' : `${venueLabel} ${timeframe} Last-Traded Standard bars.`,
                coverage: candleCoverage,
            },
            {
                schemaVersion: ORDERFLOW_SCHEMA_VERSION,
                key: 'OPTIONS',
                label: 'OPTIONS',
                status: dataMode === 'DEMO' ? 'REPLAY' : isError || data.dataMode !== 'LIVE' ? 'UNAVAILABLE' : 'READY',
                detail: dataMode === 'DEMO' ? 'UX16 demo fixture; not live market data.' : 'Deribit public options structure.',
                coverage: optionsCoverage,
            },
            {
                schemaVersion: ORDERFLOW_SCHEMA_VERSION,
                key: 'DEPTH',
                label: 'L2 DEPTH',
                status: depthStatus,
                detail: dataMode === 'DEMO' ? 'No demo depth is presented as observed.' : `Sequence-validated ${venueLabel} diff-depth reconstruction.`,
                coverage: depthCoverage,
            },
            {
                schemaVersion: ORDERFLOW_SCHEMA_VERSION,
                key: 'TRADES',
                label: marketVenue === 'BINANCE_PERP' ? 'PERP TAPE' : 'SPOT TAPE',
                status: tradeStatus,
                detail: tradeDetail,
                coverage: tradeCoverage,
            },
            {
                schemaVersion: ORDERFLOW_SCHEMA_VERSION,
                key: 'SETUP',
                label: 'SETUP',
                status: dataMode === 'LIVE' && activeTrueFlow && activeTrueFlow.cvdSegments.length > 0 ? 'READY' : 'UNAVAILABLE',
                detail: dataMode === 'LIVE' && activeTrueFlow && activeTrueFlow.cvdSegments.length > 0
                    ? 'Deterministic 9-state setup engine active with live order-flow coverage (calibrated 12/12).'
                    : 'Deterministic setup engine awaiting live order-flow coverage (calibrated 12/12).',
                coverage: dataMode === 'LIVE' && activeTrueFlow ? activeTrueFlow.coverage : offlineCoverage('ORDERFLOW_DERIVED', 'STRUCTURAL'),
            },
            {
                schemaVersion: ORDERFLOW_SCHEMA_VERSION,
                key: 'JEV',
                label: 'JEV',
                status: dataMode === 'DEMO'
                    ? 'REPLAY'
                    : marketFeed.state === 'LIVE' && data.dataMode === 'LIVE' && !isError
                        ? 'PARTIAL'
                        : marketFeed.state === 'CONNECTING'
                            ? 'LOADING'
                            : 'PARTIAL',
                detail: dataMode === 'DEMO'
                    ? 'JEV level card does not qualify demo observations for execution.'
                    : marketFeed.state === 'LIVE' && data.dataMode === 'LIVE' && !isError
                        ? 'JEV reads shared chart levels. Check the Setup Card for per-watch feed health and confirmation. Thresholds are uncalibrated.'
                        : 'JEV level card awaiting live chart and trade data.',
                coverage: dataMode === 'DEMO'
                    ? replayCoverage('STRUCTURAL')
                    : createCaptureCoverageV1({
                          dataMode: 'LIVE',
                          source: 'ORDERFLOW_DERIVED',
                          venue: 'MIXED',
                          symbol: 'BTCUSDT',
                          capturedAt: Math.max(capturedAt, candleCapturedAt),
                          eventTime: Math.max(candleEventTime, optionsEventTime),
                          coverageStart: marketFeed.lastEventAt,
                          coverageEnd: marketFeed.lastEventAt,
                          sequenceState: marketFeed.state === 'LIVE' ? 'LIVE' : marketFeed.state === 'CONNECTING' ? 'BUFFERING' : 'STALE',
                          gapCount: marketFeed.gapCount,
                          precision: 'STRUCTURAL',
                          approximation: 'BAR_DERIVED',
                      }),
            },
        ];
    }, [activeTrueFlow, aggregateTradeFeed.capability, aggregateTradeFeed.coverage, aggregateTradeFeed.error, aggregateTradeFeed.stats.acceptedCount, data.dataMode, data.timestamp, dataMode, isError, liquidityFeed.coverage.endedAt, liquidityFeed.coverage.startedAt, liquidityFeed.sequence.gapCount, liquidityFeed.sequence.lastEventTime, liquidityFeed.sequence.state, marketFeed.gapCount, marketFeed.lastEventAt, marketFeed.latencyMs, marketFeed.state, marketVenue, timeframe]);

    const wideDesk = useSyncExternalStore(subscribeWideDesk, () => window.matchMedia('(min-width: 1280px)').matches, () => false);
    const showInsights = (deskOpen ?? wideDesk) && topWorkspace === 'CHART' && !focusMode
        && !riskDrawerOpen && !jevDrawerOpen && !orderTicketOpen && !diagnosticsOpen && !tipsOpen
        && rightSidebarPanel === 'NONE';
    const openFlow = () => {
        setTopWorkspace('CHART');
        setDeskOpen(false);
        setRightSidebarPanel(rightSidebarPanel === 'ORDER_FLOW' ? 'NONE' : 'ORDER_FLOW');
    };
    const activeWorkspaceLabel =
        topWorkspace === 'OPTIONS_3D'
            ? 'Options & 3D'
            : topWorkspace === 'MACRO'
              ? 'Macro SVAF'
              : topWorkspace === 'SIMULATOR'
                ? 'Simulator'
                : 'Chart';

    return (
        <Tooltip.Provider delayDuration={300}>
            <div className="v2-terminal ux21-theme-shell relative h-dvh min-h-[620px] overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] font-sans">
                <div
                    data-testid="terminal-mainframe"
                    data-booted="true"
                    className="flex h-full w-full flex-col overflow-hidden font-sans"
                >
                {!focusMode && <DeskNav active={topWorkspace} go={setTopWorkspace}
                    insights={showInsights} flow={rightSidebarPanel==='ORDER_FLOW' && topWorkspace==='CHART'}
                    jev={jevDrawerOpen} onJev={()=>jevTriggerRef.current?.click()}
                    commands={()=>setPaletteOpen(true)} onFlow={openFlow}
                    onInsights={()=>{
                        setTopWorkspace('CHART');
                        if(!showInsights){
                            setRightSidebarPanel('NONE');setJevDrawerOpen(false);setRiskDrawerOpen(false);
                            setDiagnosticsOpen(false);setTipsOpen(false);setOrderTicketOpen(false);
                        }
                        setDeskOpen(!showInsights);
                    }}/>}
                {/* Clean Header Bar */}
                <header
                    data-testid="terminal-header"
                    className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 sm:px-3 py-1"
                >
                    {/* Left: Brand + Venue + Live/Replay Price + Top-Toolbar OHLC */}
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
                        <div className="v2-brand"><i/><i/><i/><b>BEATCOIN</b></div>
                        <span className="hidden whitespace-nowrap text-[13px] font-bold tracking-tight sm:inline">BTCUSDT</span>
                        <div
                            className="inline-flex shrink-0 items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-[11px] sm:text-[12px]"
                            role="group"
                            aria-label="Market Venue"
                        >
                            {(['BINANCE_PERP', 'BINANCE_SPOT'] as const).map((venue) => (
                                <button
                                    key={venue}
                                    type="button"
                                    data-testid={venue === 'BINANCE_PERP' ? 'venue-switch-perp' : 'venue-switch-spot'}
                                    onClick={() => setMarketVenue(venue)}
                                    className={cn(
                                        'whitespace-nowrap rounded px-1.5 sm:px-2 py-0.5 font-medium transition-colors',
                                        marketVenue === venue
                                            ? 'bg-[var(--bg-elevated)] text-[var(--gold)]'
                                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                                    )}
                                >
                                    {venue === 'BINANCE_PERP' ? 'Perp' : 'Spot'}
                                </button>
                            ))}
                        </div>
                        <span data-testid="header-spot-price" className="truncate whitespace-nowrap font-mono text-[13px] font-semibold tabular-nums sm:text-base">
                            {displayedSpot.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                        </span>
                        <span className={cn('hidden whitespace-nowrap font-mono text-[12px] font-semibold tabular-nums sm:inline', changePct === undefined ? 'text-[var(--text-secondary)]' : changePct >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]')}>
                            {changePct === undefined ? '—' : `${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%`}
                        </span>
                        <span className="v2-mode">{replayActive?'Replay':dataMode==='LIVE'?marketFeed.state:'Demo'}</span>
                        <HeaderOhlcReadout />
                        <HeaderGammaRegimeBadge />
                    </div>

                    {/* Right: Presets, New York Clock, Focus Mode, Workspaces, Sim Trade & Settings */}
                    <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 ml-auto">
                        {!focusMode && (
                            <div
                                data-testid="workspace-preset-switcher"
                                role="group"
                                aria-label="Workspace presets"
                                className="hidden xl:inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-[12px]"
                            >
                                {(['ANALYSIS', 'EXECUTION', 'RESEARCH', 'CUSTOM'] as const).map((presetId) => {
                                    const active = workspacePreset === presetId;
                                    const meta = WORKSPACE_PRESET_LABELS[presetId];
                                    return (
                                        <button
                                            key={presetId}
                                            type="button"
                                            data-testid={`preset-btn-${presetId.toLowerCase()}`}
                                            aria-pressed={active}
                                            title={meta.description}
                                            onClick={() => applyWorkspacePreset(presetId)}
                                            className={cn(
                                                'rounded px-2 py-0.5 font-medium transition-colors cursor-pointer',
                                                active
                                                    ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                                                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                                            )}
                                        >
                                            {meta.label}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                        <NewYorkClock />
                        <button
                            type="button"
                            data-testid="header-focus-mode-btn"
                            aria-pressed={focusMode}
                            title={focusMode ? 'Exit Focus Mode (Shift+F)' : 'Enter Focus Mode (Shift+F)'}
                            onClick={toggleFocusMode}
                            className={cn(
                                'flex shrink-0 whitespace-nowrap h-8 items-center gap-1 rounded-md border px-2 text-[12px] font-medium transition-colors cursor-pointer',
                                focusMode
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                            )}
                        >
                            {focusMode ? <Minimize2 className="size-3.5" aria-hidden="true" /> : <Maximize2 className="size-3.5" aria-hidden="true" />}
                            <span className={cn(focusMode ? 'inline' : 'hidden sm:inline')}>{focusMode ? 'Exit Focus' : 'Focus'}</span>
                        </button>
                        {!focusMode && <LayoutFile />}
                        {!focusMode && (
                        <Popover.Root open={workspaceMenuOpen} onOpenChange={setWorkspaceMenuOpen}>
                            <Popover.Trigger asChild>
                                <button
                                    type="button"
                                    data-testid="workspace-switcher-trigger"
                                    aria-expanded={workspaceMenuOpen}
                                    className="flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                                >
                                    <span>{activeWorkspaceLabel}</span>
                                    <ChevronDown className="size-3.5 text-[var(--text-secondary)]" />
                                </button>
                            </Popover.Trigger>
                            <Popover.Portal>
                                <Popover.Content
                                    align="end"
                                    sideOffset={6}
                                    data-testid="workspace-switcher-menu"
                                    className="z-[80] w-64 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 font-sans text-[13px] shadow-2xl"
                                >
                                    <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                                        Workspaces
                                    </div>
                                    <div className="space-y-0.5 pb-2 border-b border-[var(--border-subtle)]">
                                        {([
                                            { id: 'CHART', label: 'Chart Terminal', icon: CandlesTabIcon },
                                            { id: 'OPTIONS_3D', label: 'Options & 3D Surface', icon: SurfaceMeshTabIcon },
                                            { id: 'MACRO', label: 'Macro SVAF', icon: MacroYieldTabIcon },
                                            { id: 'SIMULATOR', label: 'Prop Simulator Journal', icon: SimulatorTabIcon },
                                        ] as const).map(({ id, label, icon: Icon }) => {
                                            const active = topWorkspace === id;
                                            return (
                                                <button
                                                    key={id}
                                                    type="button"
                                                    data-testid={`top-tab-${id.toLowerCase()}`}
                                                    onClick={() => {
                                                        setTopWorkspace(id);
                                                        setWorkspaceMenuOpen(false);
                                                    }}
                                                    className={cn(
                                                        'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] transition-colors',
                                                        active
                                                            ? 'bg-[var(--bg-elevated)] font-semibold text-[var(--gold)]'
                                                            : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]',
                                                    )}
                                                >
                                                    <Icon className="size-3.5 shrink-0" />
                                                    <span>{label}</span>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    <div className="px-2 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                                        Workspace Presets
                                    </div>
                                    <div className="grid grid-cols-2 gap-1 pb-2 border-b border-[var(--border-subtle)]">
                                        {(['ANALYSIS', 'EXECUTION', 'RESEARCH', 'CUSTOM'] as const).map((presetId) => {
                                            const active = workspacePreset === presetId;
                                            const meta = WORKSPACE_PRESET_LABELS[presetId];
                                            return (
                                                <button
                                                    key={presetId}
                                                    type="button"
                                                    data-testid={`menu-preset-btn-${presetId.toLowerCase()}`}
                                                    aria-pressed={active}
                                                    onClick={() => {
                                                        applyWorkspacePreset(presetId);
                                                        setWorkspaceMenuOpen(false);
                                                    }}
                                                    className={cn(
                                                        'rounded px-2 py-1 text-left text-[12px] font-medium border transition-colors cursor-pointer',
                                                        active
                                                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]',
                                                    )}
                                                >
                                                    {meta.label}
                                                </button>
                                            );
                                        })}
                                    </div>

                                    <div className="px-2 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                                        Panels &amp; Tools
                                    </div>
                                    <div className="space-y-0.5">
                                        <button
                                            type="button"
                                            data-testid="toggle-jev-assistant"
                                            onClick={() => {
                                                setJevDrawerOpen(!jevDrawerOpen);
                                                setWorkspaceMenuOpen(false);
                                            }}
                                            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[13px] hover:bg-[var(--bg-hover)]"
                                        >
                                            <span className="flex items-center gap-2"><JevReticleIcon className="size-3.5 text-[var(--gold)]" />JEV Assistant</span>
                                            <span className="text-[11px] text-[var(--text-secondary)]">{jevDrawerOpen ? 'On' : 'Off'}</span>
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="toggle-risk-drawer"
                                            onClick={() => {
                                                toggleRiskDrawer();
                                                setWorkspaceMenuOpen(false);
                                            }}
                                            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[13px] hover:bg-[var(--bg-hover)]"
                                        >
                                            <span className="flex items-center gap-2"><ShieldCheck className="size-3.5 text-emerald-400" />Risk Calculator</span>
                                            <span className="text-[11px] text-[var(--text-secondary)]">{riskDrawerOpen ? 'On' : 'Off'}</span>
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="toggle-strategy-tester"
                                            onClick={() => {
                                                if (topWorkspace !== 'CHART') setTopWorkspace('CHART');
                                                setStrategyDrawerOpen(!strategyDrawerOpen);
                                                setWorkspaceMenuOpen(false);
                                            }}
                                            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[13px] hover:bg-[var(--bg-hover)]"
                                        >
                                            <span className="flex items-center gap-2"><StrategyCurveIcon className="size-3.5" />Strategy Tester</span>
                                            <span className="text-[11px] text-[var(--text-secondary)]">{strategyDrawerOpen ? 'On' : 'Off'}</span>
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="toggle-candle-diagnostics"
                                            onClick={() => {
                                                setDiagnosticsOpen(!diagnosticsOpen);
                                                setWorkspaceMenuOpen(false);
                                            }}
                                            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[13px] hover:bg-[var(--bg-hover)]"
                                        >
                                            <span className="flex items-center gap-2"><DiagnosticsIcon className="size-3.5" />Candle &amp; Feed Diagnostics</span>
                                            <span className="text-[11px] text-[var(--text-secondary)]">{diagnosticsOpen ? 'Open' : ''}</span>
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="toggle-tips-drawer"
                                            onClick={() => {
                                                setTipsSection('IV_WALLS');
                                                setTipsOpen(true);
                                                setWorkspaceMenuOpen(false);
                                            }}
                                            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] hover:bg-[var(--bg-hover)]"
                                        >
                                            <TipsIcon className="size-3.5 text-[var(--gold)]" />Market Mechanics &amp; Playbook Tips
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="iv-walls-only-toggle"
                                            onClick={() => {
                                                toggleIvWallsOnlyMode();
                                                setWorkspaceMenuOpen(false);
                                            }}
                                            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[13px] hover:bg-[var(--bg-hover)]"
                                        >
                                            <span>IV Walls Focus Mode</span>
                                            <span className="text-[11px] text-[var(--text-secondary)]">{ivWallsOnlyMode ? 'On' : 'Off'}</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setDataMode(dataMode === 'LIVE' ? 'DEMO' : 'LIVE');
                                                setWorkspaceMenuOpen(false);
                                            }}
                                            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[13px] hover:bg-[var(--bg-hover)]"
                                        >
                                            <span>Feed Mode</span>
                                            <span className="text-[11px] font-semibold text-[var(--bull)]">{dataMode}</span>
                                        </button>
                                    </div>
                                </Popover.Content>
                            </Popover.Portal>
                        </Popover.Root>
                        )}

                        {!focusMode && <OptionsLab data={effectiveOptionsData} replay={replayActive} scope={exactFlow?dteFilter+" · "+exactFlow:dteFilter} drift={netDrift.data} bars={marketFeed.candles} tf={timeframe} venue={marketVenue}/>}
                        {!focusMode && <WorkspaceAccount />}
                        <button
                            type="button"
                            ref={jevTriggerRef}
                            data-testid="header-jev-toggle-btn"
                            aria-expanded={jevDrawerOpen}
                            onClick={() => {
                                if (topWorkspace !== 'CHART') setTopWorkspace('CHART');
                                const next = !jevDrawerOpen;
                                if (next && typeof window !== 'undefined' && window.innerWidth < 768) {
                                    setRiskDrawerOpen(false);
                                    setOrderTicketOpen(false);
                                    setTradingBottomOpen(false);
                                    setDiagnosticsOpen(false);
                                    setTipsOpen(false);
                                    setStrategyDrawerOpen(false);
                                }
                                setJevDrawerOpen(next);
                            }}
                            title="Toggle JEV Setup Card assistant"
                            className={cn(
                                'flex shrink-0 whitespace-nowrap h-8 items-center gap-1 px-2.5 rounded-md border text-[13px] font-medium transition-colors cursor-pointer',
                                jevDrawerOpen
                                    ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]'
                                    : 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--gold)]/60',
                            )}
                        >
                            <JevReticleIcon className="size-3.5" aria-hidden="true" />
                            <span>JEV</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                if (topWorkspace !== 'CHART') setTopWorkspace('CHART');
                                const next = !orderTicketOpen;
                                if (next && typeof window !== 'undefined' && window.innerWidth < 768) {
                                    setRiskDrawerOpen(false);
                                    setTradingBottomOpen(false);
                                    setDiagnosticsOpen(false);
                                    setTipsOpen(false);
                                    setStrategyDrawerOpen(false);
                                    setJevDrawerOpen(false);
                                }
                                setOrderTicketOpen(next);
                            }}
                            data-testid="toggle-order-ticket"
                            title="Toggle $10k Prop-Firm Sim Trade Ticket"
                            className={cn(
                                'flex shrink-0 whitespace-nowrap h-8 items-center gap-1 px-2.5 rounded-md border text-[13px] font-semibold transition-colors cursor-pointer',
                                orderTicketOpen
                                    ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]'
                                    : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--gold)]/60',
                            )}
                        >
                            <span>Sim Trade</span>
                        </button>

                        <Popover.Root>
                            <Popover.Trigger asChild>
                                <button
                                    type="button"
                                    data-testid="header-chart-settings-btn"
                                    aria-label="Chart settings and display density"
                                    title="Chart appearance, density & scale settings"
                                    className="flex size-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                    <Settings className="size-3.5" aria-hidden="true" />
                                </button>
                            </Popover.Trigger>
                            <Popover.Portal>
                                <Popover.Content
                                    align="end"
                                    sideOffset={6}
                                    data-testid="header-chart-settings-popover"
                                    className="z-[80] w-64 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 font-sans text-[13px] shadow-2xl space-y-2.5"
                                >
                                    <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-1.5">
                                        <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                                            Chart &amp; Display Settings
                                        </span>
                                    </div>
                                    <div>
                                        <div className="mb-1 text-[11px] font-medium text-[var(--text-secondary)]">
                                            Interface Density
                                        </div>
                                        <div className="grid grid-cols-3 gap-1" role="group" aria-label="Interface density">
                                            {(['compact', 'standard', 'detailed'] as const).map((mode) => (
                                                <button
                                                    key={mode}
                                                    type="button"
                                                    data-testid={`density-option-${mode}`}
                                                    aria-pressed={densityMode === mode}
                                                    onClick={() => setDensityMode(mode)}
                                                    className={cn(
                                                        'rounded px-2 py-1 text-[11px] font-medium capitalize border transition-colors cursor-pointer',
                                                        densityMode === mode
                                                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                                                    )}
                                                >
                                                    {mode}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="space-y-1 border-t border-[var(--border-subtle)] pt-2">
                                        <LayerToggle
                                            label="Countdown to bar close"
                                            checked={showBarCloseCountdown}
                                            onCheckedChange={() => setShowBarCloseCountdown(!showBarCloseCountdown)}
                                        />
                                        <LayerToggle
                                            label="Fit Scale to Candles Only"
                                            checked={priceScaleFit === 'CANDLE_FIT'}
                                            onCheckedChange={() =>
                                                setPriceScaleFit((prev) => (prev === 'CANDLE_FIT' ? 'INCLUDE_WALLS' : 'CANDLE_FIT'))
                                            }
                                        />
                                    </div>
                                </Popover.Content>
                            </Popover.Portal>
                        </Popover.Root>

                        <button
                            type="button"
                            onClick={toggleTheme}
                            data-testid="theme-toggle-button"
                            aria-label="Toggle Light and Dark theme"
                            className="flex size-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            {theme === 'light' ? <Moon className="size-3.5" /> : <Sun className="size-3.5 text-[var(--gold)]" />}
                        </button>

                        <button
                            type="button"
                            onClick={() => setPaletteOpen(true)}
                            aria-label="Open command palette CTRL K"
                            className="hidden md:flex h-8 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            <Search className="size-3.5" />
                        </button>
                    </div>
                </header>

                {/* Chart Sub-Toolbar (cleanly hidden when viewing Options 3D, Macro, or Footprint tabs) */}
                {topWorkspace === 'CHART' && (
                <div
                    className="flex h-9 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono"
                    role="toolbar"
                    aria-label="Chart navigation and workspace actions"
                    data-testid="chart-upper-toolbar"
                >
                    <div className="v2-primary-row">
                    <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                        {TIMEFRAMES.map((item) => (
                            <button
                                key={item}
                                type="button"
                                onClick={() => startTransition(() => setTimeframe(item))}
                                onMouseEnter={() => {
                                    if (replayActive) void ensureReplayTimeframeContext(item, marketVenue);
                                    else if (dataMode === 'LIVE') prefetchBinanceMarketInterval(queryClient, BINANCE_INTERVALS[item], marketVenue);
                                }}
                                onFocus={() => {
                                    if (replayActive) void ensureReplayTimeframeContext(item, marketVenue);
                                    else if (dataMode === 'LIVE') prefetchBinanceMarketInterval(queryClient, BINANCE_INTERVALS[item], marketVenue);
                                }}
                                className={cn('h-6 min-w-8 px-2 text-[10px] text-[var(--text-secondary)] transition-colors', timeframe === item && 'bg-[var(--bg-elevated)] text-[var(--accent)] font-bold')}
                            >
                                {item}
                            </button>
                        ))}
                    </div>

                    {/* Unified TradingView Indicators & 3-Tab Settings Launcher */}
                    <Popover.Root open={indicatorsOpen} onOpenChange={setIndicatorsOpen}>
                        <Popover.Trigger asChild>
                            <button data-testid="indicator-launcher" type="button" className="flex h-7 shrink-0 items-center gap-1.5 rounded px-2 text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
                                <IndicatorsFxIcon className="size-3.5 text-[var(--accent)]" />Indicators
                            </button>
                        </Popover.Trigger>
                        <Popover.Portal>
                            <Popover.Content sideOffset={6} className="z-50 w-[360px] max-w-[96vw] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 shadow-2xl space-y-1.5 text-xs">
                                <div ref={setShelfHost}/>
                                {[
                                    { id: 'vp', label: 'Fixed Range Volume Profile', active: chartLayers.volumeProfile, onToggle: () => toggleChartLayer('volumeProfile'), settingsKey: 'VP' as const },
                                    { id: 'delta', label: 'Delta Profile (Side-by-Side / Free)', active: showDeltaProfile, onToggle: () => setShowDeltaProfile(!showDeltaProfile), settingsKey: 'DELTA' as const },
                                    { id: 'tpo', label: 'TPO Market Profile', active: showTpoProfile, onToggle: () => setShowTpoProfile(!showTpoProfile), settingsKey: 'TPO' as const },
                                    { id: 'sessions', label: 'LuxAlgo Trading Sessions', active: luxSessionsSettings.enabled, onToggle: () => setLuxSessionsSettings({ ...luxSessionsSettings, enabled: !luxSessionsSettings.enabled }), settingsKey: 'SESSIONS' as const },
                                    { id: 'avwap', label: 'Anchored VWAP (1σ/2σ/3σ)', active: chartLayers.avwap, onToggle: () => toggleChartLayer('avwap'), settingsKey: 'AVWAP' as const },
                                    { id: 'position', label: 'Position Simulator & Risk', active: true, onToggle: () => setActiveSettingsModal('POSITION'), settingsKey: 'POSITION' as const },
                                ].map((item) => (
                                    <div key={item.label} className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                                        <label className="flex items-center gap-2 cursor-pointer text-[var(--text-primary)]">
                                            <input type="checkbox" checked={item.active} onChange={item.onToggle} />
                                            <span>{item.label}</span>
                                        </label>
                                        <button
                                            type="button"
                                            data-testid={`indicator-settings-btn-${item.id}`}
                                            onClick={() => setActiveSettingsModal(item.settingsKey)}
                                            className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                            title={`${item.label} settings`}
                                        >
                                            <Settings className="size-3.5" />
                                        </button>
                                    </div>
                                ))}
                                <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                                    <label className="flex items-center gap-2 cursor-pointer text-[var(--text-primary)]">
                                        <input
                                            type="checkbox"
                                            checked={amtDeltaSettings.enabled}
                                            onChange={(e) => setAmtDeltaSettings({ ...amtDeltaSettings, enabled: e.target.checked })}
                                        />
                                        <span>AMT Right-Scale Live Delta Strip</span>
                                    </label>
                                </div>
                                <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                                    <label className="flex items-center gap-2 cursor-pointer text-[var(--text-primary)]">
                                        <input type="checkbox" checked={showHistoricalIvWalls} onChange={(e) => setShowHistoricalIvWalls(e.target.checked)} />
                                        <span>Historical IV Walls + DVOL Overlay</span>
                                    </label>
                                </div>
                                <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                                    <label className="flex items-center gap-2 cursor-pointer text-[var(--text-primary)]">
                                        <input type="checkbox" checked={showAoiSignals} onChange={(e) => setShowAoiSignals(e.target.checked)} />
                                        <span>AOI Flow Signals (Abs / Rej / Exh)</span>
                                    </label>
                                </div>
                            </Popover.Content>
                        </Popover.Portal>
                    </Popover.Root>

                    <Popover.Root>
                        <Popover.Trigger asChild>
                            <button type="button" className="flex h-7 shrink-0 items-center gap-1.5 rounded px-2 text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
                                <LayersStackIcon className="size-3.5 text-[var(--accent)]" />Layers
                            </button>
                        </Popover.Trigger>
                        <Popover.Portal>
                            <Popover.Content sideOffset={6} className="z-50 w-64 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 shadow-2xl">
                                <div className="mb-2 flex items-center justify-between">
                                    <span className="text-[9px] font-bold text-[var(--text-secondary)]">CHART OVERLAYS</span>
                                    <button type="button" aria-label="Reset layers" onClick={resetWorkspaceUi}>
                                        <RotateCcw className="size-3.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" />
                                    </button>
                                </div>
                                <LayerToggle label="Primary walls" checked={chartLayers.walls} onCheckedChange={() => toggleChartLayer('walls')} />
                                <LayerToggle label="Secondary walls" checked={chartLayers.secondaryWalls} onCheckedChange={() => toggleChartLayer('secondaryWalls')} />
                                <LayerToggle label="Gamma regime" checked={chartLayers.gammaRegime} onCheckedChange={() => toggleChartLayer('gammaRegime')} />
                                <LayerToggle label="Gamma Flip" checked={chartLayers.gammaFlip} onCheckedChange={() => toggleChartLayer('gammaFlip')} />
                                <LayerToggle label="Max Pain" checked={chartLayers.maxPain} onCheckedChange={() => toggleChartLayer('maxPain')} />

                                <LayerToggle label="Anchored VWAP" checked={chartLayers.avwap} onCheckedChange={() => toggleChartLayer('avwap')} />
                                <LayerToggle
                                    label="Depth Heatmap (resting L2)"
                                    testId="layer-toggle-liquidity-heatmap"
                                    extra={<MetricTooltip metricId="LIQUIDITY_HEATMAP" label="Depth Heatmap info" />}
                                    checked={Boolean(chartLayers.liquidityHeatmap)}
                                    onCheckedChange={() => toggleChartLayer('liquidityHeatmap')}
                                />
                                <LayerToggle
                                    label="Countdown to bar close"
                                    checked={showBarCloseCountdown}
                                    onCheckedChange={() => setShowBarCloseCountdown(!showBarCloseCountdown)}
                                />
                                <LayerToggle
                                    label="Fit Scale to Candles Only"
                                    checked={priceScaleFit === 'CANDLE_FIT'}
                                    onCheckedChange={() => setPriceScaleFit((prev) => (prev === 'CANDLE_FIT' ? 'INCLUDE_WALLS' : 'CANDLE_FIT'))}
                                />
                            </Popover.Content>
                        </Popover.Portal>
                    </Popover.Root>

                    <button
                        type="button"
                        data-testid="toggle-replay-button"
                        aria-pressed={replayActive}
                        onClick={() => {
                            if (replayActive) {
                                exitReplay();
                            } else {
                                if (topWorkspace !== 'CHART') setTopWorkspace('CHART');
                                void enterReplay({ venue: marketVenue, timeframe });
                            }
                        }}
                        className={cn('flex h-7 shrink-0 items-center gap-1 rounded px-2 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]', replayActive && 'bg-[var(--gold-soft)] text-[var(--gold)]')}
                    >
                        {replayActive ? <Pause className="size-3" /> : <Play className="size-3" />}Replay
                    </button>

                    <ExpiryCountdownControl
                        dteFilter={dteFilter}
                        onSelectDte={setDteFilter}
                        selectedExpiry={selectedExpiryFilter}
                        onSelectExpiry={setSelectedExpiryFilter}
                        expirations={data.expirations ?? []}
                        dtes={data.dtes ?? []}
                        keyContracts={data.keyContracts ?? []}
                    />
                    </div>
                    <div className="v2-flow-row"><FlowLayers flow={flow} footprint={!!chartLayers.footprint} depth={!!chartLayers.liquidityHeatmap}
                        toggle={toggleChartLayer} zoomHost={setZoomHost}
                        hasTrades={!!(replayFlow ?? activeTrueFlow)?.footprintBars.length}
                        hasTape={flow.live && jevObservationFeed.connected && jevObservationFeed.coverage.sequenceState==='LIVE'}
                        hasDepth={flow.live && liquidityFeed.connected && liquidityFeed.sequence.state==='LIVE'} /></div>

                </div>
                )}

                {isError && dataMode === 'LIVE' && (
                    <div className="flex h-7 shrink-0 items-center justify-between border-b border-[#E06379]/30 bg-[#E06379]/10 px-3 text-[9px] font-mono text-[#E06379]">
                        <span>LIVE OPTIONS FEED OFFLINE · no demo values are presented as live</span>
                        <button type="button" onClick={() => setDataMode('DEMO')} className="font-bold underline underline-offset-2">OPEN DEMO</button>
                    </div>
                )}

                {/* Main Work Area: Dynamic 4-Workspace Router (CHART | OPTIONS_3D | MACRO | FOOTPRINT) */}
                <main className="min-h-0 flex-1 flex flex-col overflow-hidden">
                    {topWorkspace === 'OPTIONS_3D' ? (
                        <div className="flex-1 overflow-y-auto p-3 lg:p-4 space-y-4">
                            <IntegratedDealerTerrain data={effectiveOptionsData} />
                            <OptionsStrikeExpiryMatrix
                                contract={effectiveOptionsData}
                                spotPrice={displayedSpot}
                                callWall={metrics.callWall}
                                putWall={metrics.putWall}
                                gammaFlip={metrics.gammaFlip}
                            />
                        </div>
                    ) : topWorkspace === 'MACRO' ? (
                        <div className="flex-1 min-h-0 overflow-hidden">
                            <MacroSvafWorkspace />
                        </div>
                    ) : topWorkspace === 'SIMULATOR' ? (
                        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                            <SimulatorPerformanceView />
                        </div>
                    ) : (
                        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                            <ReplayControlBar
                                theme={theme}
                                venue={marketVenue}
                                timeframe={timeframe}
                                hasTradesInCurrentSession={hasTradesInCurrentReplaySession}
                                onSeekCompleted={(targetMs) => {
                                    prevReplayCursorMsRef.current = targetMs;
                                }}
                                onExitReplay={exitReplay}
                            />
                            <div className="flex-1 min-h-0 flex overflow-hidden">
                                {/* Left Drawing Tools Rail + Main Chart Canvas */}
                                <div className="v2-chart flex-1 min-w-0 flex overflow-hidden">
                                    {/* Left Drawing Tools Rail */}
                                    <nav
                                        className="flex w-10 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 md:w-11"
                                        aria-label="Chart drawing tools"
                                        data-testid="drawing-tools-rail"
                                    >
                                        {DRAWING_TOOLS.map(({ id, label, icon: Icon, tone }) => (
                                            <Tooltip.Root key={id}>
                                                <Tooltip.Trigger asChild>
                                                    <button
                                                        type="button"
                                                        aria-label={label}
                                                        aria-pressed={activeTool === id}
                                                        title={label}
                                                        onClick={() => {
                                                            if (id !== 'cursor') {
                                                                useReplayStore.getState().setPickStartBarMode(false);
                                                            }
                                                            setActiveTool(id);
                                                        }}
                                                        className={cn(
                                                            'flex size-8 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors',
                                                            tone === 'long' && 'text-[var(--bull)]',
                                                            tone === 'short' && 'text-[var(--bear)]',
                                                            activeTool === id && 'bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/40',
                                                        )}
                                                    >
                                                        <Icon className="size-3.5" />
                                                    </button>
                                                </Tooltip.Trigger>
                                                <Tooltip.Portal>
                                                    <Tooltip.Content side="right" sideOffset={8} className="z-50 rounded bg-[var(--text-primary)] px-2 py-1 text-[10px] font-medium text-[var(--bg-canvas)]">
                                                        {label}
                                                    </Tooltip.Content>
                                                </Tooltip.Portal>
                                            </Tooltip.Root>
                                        ))}
                                        <div className="my-1 h-px w-6 shrink-0 bg-[var(--border-subtle)]" />
                                        <button
                                            type="button"
                                            aria-label="Keep drawing mode"
                                            aria-pressed={keepDrawing}
                                            title="Keep drawing mode"
                                            onClick={() => setKeepDrawing((current) => !current)}
                                            className={cn(
                                                'flex size-8 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
                                                keepDrawing && 'bg-[var(--accent-soft)] text-[var(--accent)]',
                                            )}
                                        >
                                            <Pin className="size-3" />
                                        </button>
                                        <button
                                            type="button"
                                            aria-label="Anchored VWAP Shortcut"
                                            aria-pressed={chartLayers.avwap}
                                            title="Toggle Anchored VWAP directly on chart (configure via Indicators → gear)"
                                            onClick={() => {
                                                toggleChartLayer('avwap');
                                            }}
                                            className={cn(
                                                'flex size-8 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                                                chartLayers.avwap && 'text-[var(--gold)]',
                                            )}
                                        >
                                            <Anchor className="size-3.5" />
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="left-rail-set-vp-range-btn"
                                            aria-label="Set profile range"
                                            title="Set profile range (fits FRVP anchors to visible chart range)"
                                            onClick={() => {
                                                if (!chartLayers.volumeProfile) {
                                                    toggleChartLayer('volumeProfile');
                                                }
                                                useUx21Store.getState().requestVpAction('FIT_VISIBLE');
                                            }}
                                            className={cn(
                                                'flex size-8 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                                                chartLayers.volumeProfile && 'text-[var(--accent)]',
                                            )}
                                        >
                                            <TvVolumeProfileIcon className="size-3.5" />
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="toggle-hide-chart-tools-btn"
                                            aria-label={chartToolsHidden ? 'Restore chart tools' : 'Hide chart tools'}
                                            aria-pressed={chartToolsHidden}
                                            title={chartToolsHidden ? 'Restore chart tools' : 'Hide chart tools'}
                                            onClick={() => {
                                                if (!chartToolsHidden) {
                                                    setChartToolsHidden(true, {
                                                        studyPaneOpen,
                                                        studyPaneHeight: readPersistedStudyPaneHeight(),
                                                    });
                                                    setStudyPaneOpen(false);
                                                } else {
                                                    if (hiddenToolsSnapshot?.studyPaneHeight) {
                                                        writePersistedStudyPaneHeight(hiddenToolsSnapshot.studyPaneHeight);
                                                    }
                                                    setStudyPaneOpen(hiddenToolsSnapshot?.studyPaneOpen ?? true);
                                                    setChartToolsHidden(false, null);
                                                }
                                            }}
                                            className={cn(
                                                'flex size-8 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
                                                chartToolsHidden && 'bg-[var(--gold-soft)] text-[var(--gold)] ring-1 ring-[var(--gold)]/45',
                                            )}
                                        >
                                            {chartToolsHidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="left-rail-objects-btn"
                                            aria-label="Objects"
                                            aria-expanded={objectsManagerOpen}
                                            aria-controls="objects-manager-panel"
                                            title="Objects & layout manager (studies, drawings, templates)"
                                            onClick={toggleObjectsManagerOpen}
                                            className={cn(
                                                'flex size-8 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer',
                                                objectsManagerOpen && 'bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/40',
                                            )}
                                        >
                                            <LayersStackIcon className="size-3.5" aria-hidden="true" />
                                        </button>
                                        <div className="my-1 h-px w-6 shrink-0 bg-[var(--border-subtle)]" />
                                        <button
                                            type="button"
                                            data-testid="left-rail-trading-btn"
                                            aria-label="Trading"
                                            aria-pressed={tradingBottomOpen}
                                            title={tradingBottomOpen ? 'Collapse Trading panel (Positions / Orders / Fills / Journal)' : 'Open Trading panel (Positions / Orders / Fills / Journal)'}
                                            onClick={() => {
                                                const nextOpen = !tradingBottomOpen;
                                                if (nextOpen && typeof window !== 'undefined' && window.innerWidth < 768) {
                                                    setRiskDrawerOpen(false);
                                                    setOrderTicketOpen(false);
                                                    setDiagnosticsOpen(false);
                                                    setTipsOpen(false);
                                                    setStrategyDrawerOpen(false);
                                                    setJevDrawerOpen(false);
                                                }
                                                setTradingBottomOpen(nextOpen);
                                            }}
                                            className={cn(
                                                'relative flex size-8 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors',
                                                tradingBottomOpen && 'bg-[var(--gold-soft)] text-[var(--gold)] ring-1 ring-[var(--gold)]/45',
                                            )}
                                        >
                                            <Briefcase className="size-3.5" />
                                            {activeEvaluation.openPositions.some(
                                                (p) => (p.executionMode ?? 'LIVE_PAPER') === (replayActive ? 'REPLAY' : 'LIVE_PAPER'),
                                            ) && (
                                                <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-[var(--bull)]" />
                                            )}
                                        </button>
                                    </nav>

                                    {/* Chart Surface */}
                                    <div className="relative min-w-0 flex-1">
                                        <MarketStructureChart
                                            replayFootprintSnapshot={replayFlow} flowControls={flow} shelfHost={shelfHost} closeShelf={() => setIndicatorsOpen(false)} zoomHost={zoomHost}
                                            data={effectiveOptionsData}
                                            marketFeed={marketFeed}
                                            liquidityFeed={liquidityFeed}
                                            activeTool={activeTool}
                                            keepDrawing={keepDrawing}
                                            timeframe={timeframe}
                                            replayActive={replayActive}
                                            replayBars={replayBars}
                                            replayTrades={replayTrades}
                                            replayCursorMs={replayCursorMs}
                                            replaySessionId={replaySessionId}
                                            replayPrecisionMode={replayPrecisionMode}
                                            replayPickStartBarMode={replayPickStartBarMode}
                                            replayLoading={replayLoading}
                                            replayCoverageSummary={replayCoverage.disclosureSummary}
                                            valuationPrice={simulatorMarkPrice}
                                            hideChartTools={chartToolsHidden}
                                            showBarCloseCountdown={showBarCloseCountdown}
                                            onPickReplayStartBar={(targetMs) => {
                                                prevReplayCursorMsRef.current = targetMs;
                                                void seekReplayTo(targetMs, {
                                                    hasTradesInCurrentSession: hasTradesInCurrentReplaySession,
                                                    venue: marketVenue,
                                                    timeframe,
                                                });
                                            }}
                                            onActiveToolChange={setActiveTool}
                                            onSimulatedTradePlaced={() => {
                                                // Order receipt toast provides one-click View position / View order without forcing bottom drawer open
                                            }}
                                            selectedDrawing={selectedDrawing}
                                            orderDraft={orderTicketOpen ? orderDraft : null}
                                            onSelectedDrawingChange={setSelectedDrawing}
                                            onRegisterPositionUpdater={handleRegisterPositionUpdater}
                                            riskSettings={riskSettings}
                                            trueFlowSnapshot={activeTrueFlow}
                                            aggregateTradeFeed={aggregateTradeFeed}
                                            observationTradeFeed={jevObservationFeed}
                                            netDrift={netDrift.data}
                                            netDriftLoading={netDrift.loading}
                                            priceScaleFit={priceScaleFit}
                                            overlayDensity={overlayDensity}
                                            showSessionHighLowLines={showSessionHighLowLines}
                                            showSessionOpeningRange={showSessionOpeningRange}
                                            onOpenAmtGuide={() => {
                                                if (typeof window !== 'undefined' && window.innerWidth < 768) {
                                                    setRiskDrawerOpen(false);
                                                    setOrderTicketOpen(false);
                                                    setTradingBottomOpen(false);
                                                    setDiagnosticsOpen(false);
                                                    setStrategyDrawerOpen(false);
                                                    setJevDrawerOpen(false);
                                                }
                                                setTipsSection('AMT');
                                                setTipsOpen(true);
                                            }}
                                        />
                                        <OrderReceiptToast
                                            receipt={simLastReceipt}
                                            onViewTarget={(tab) => {
                                                setTradingBottomTab(tab);
                                                setTradingBottomOpen(true);
                                            }}
                                            onDismiss={dismissSimReceipt}
                                        />
                                    </div>
                                </div>

                                {showInsights && <MarketInsights data={effectiveOptionsData} metrics={metrics}
                                    available={!isLiveOptionsUnavailable} mode={replayActive?'Replay':deribitState}
                                    tape={flow.live && jevObservationFeed.connected && jevObservationFeed.coverage.sequenceState==='LIVE'
                                        && jevObservationFeed.trades.at(-1)?.venue===marketVenue ? jevObservationFeed.trades : []}
                                    liqs={flow.liquidations} close={()=>setDeskOpen(false)}
                                    options={()=>setTopWorkspace('OPTIONS_3D')} openFlow={openFlow}/>}
                                {/* Right Collapsible Risk & Position Sizing Drawer */}
                                {riskDrawerOpen && (
                                    <>
                                        <SidePaneResizeDivider
                                            width={sidePaneWidths.risk}
                                            paneLabel="Risk Terminal"
                                            onChangeWidth={(w) => setSidePaneWidth('risk', w)}
                                        />
                                        <aside
                                            data-testid="risk-drawer-panel"
                                            style={isDesktop ? { width: sidePaneWidths.risk } : undefined}
                                            className="fixed right-0 top-10 bottom-7 z-40 flex w-[348px] max-w-[95vw] lg:static lg:z-auto shrink-0 flex-col bg-[var(--bg-surface)] overflow-hidden shadow-2xl lg:shadow-none"
                                        >
                                            <div className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3">
                                                <div className="flex items-center gap-2">
                                                    <ShieldCheck className="size-3.5 text-emerald-400" />
                                                    <span className="font-mono text-[10.5px] font-bold tracking-wide text-[var(--text-primary)]">
                                                        RISK TERMINAL
                                                    </span>
                                                    <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1 font-mono text-[8.5px] text-[var(--text-muted)]">
                                                        R
                                                    </span>
                                                </div>
                                                <button
                                                    type="button"
                                                    data-testid="close-risk-drawer"
                                                    onClick={() => setRiskDrawerOpen(false)}
                                                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                                                    aria-label="Close Risk Drawer"
                                                >
                                                    <X className="size-3.5" />
                                                </button>
                                            </div>
                                            <div className="flex-1 overflow-y-auto">
                                                <RiskTerminal
                                                    selectedDrawing={selectedDrawing}
                                                    onUpdatePositionPrices={handleUpdatePositionPrices}
                                                    onSelectDrawingType={(type) => {
                                                        if (topWorkspace !== 'CHART') setTopWorkspace('CHART');
                                                        setActiveTool(type);
                                                    }}
                                                    onResetPosition={() => setSelectedDrawing(null)}
                                                    riskSettings={riskSettings}
                                                    onSettingsChange={handleRiskSettingsChange}
                                                />
                                            </div>
                                        </aside>
                                    </>
                                )}

                                {/* Right Collapsible $10k Prop-Firm Order Ticket */}
                                {orderTicketOpen && (
                                    <>
                                        <SidePaneResizeDivider
                                            width={sidePaneWidths.simTrade}
                                            paneLabel="Sim Trade"
                                            onChangeWidth={(w) => setSidePaneWidth('simTrade', w)}
                                        />
                                        <aside
                                            data-testid="simulator-order-aside"
                                            style={isDesktop ? { width: sidePaneWidths.simTrade } : undefined}
                                            className={cn('fixed inset-x-0 bottom-7 z-40 flex w-full lg:static lg:z-auto shrink-0 flex-col bg-[var(--bg-surface)] overflow-hidden shadow-2xl lg:shadow-none lg:h-auto',
                                                compactTicket ? 'h-10' : 'h-[44dvh]')}
                                        >
                                            <button type="button" className="lg:hidden shrink-0 h-10 text-xs border-t border-[var(--border-subtle)]"
                                                aria-expanded={!compactTicket} onClick={()=>setCompactTicket(v=>!v)}>
                                                {compactTicket ? 'Show ticket' : 'Collapse to adjust chart'} · {orderDraft?.Stop ? 'SL $'+orderDraft.Stop.toFixed(1)+' · '+orderDraft.quantity.toFixed(4)+' BTC' : 'Simulated'}
                                            </button>
                                            <div className={cn('min-h-0 flex-1',compactTicket && 'hidden lg:block')}>
                                            <SimulatorOrderTicket
                                                onDraft={setOrderDraft}
                                                onOrderSubmitted={receipt=>{
                                                    if (!replayActive && effectiveOptionsData.dataMode==='LIVE' && effectiveOptionsData.lab)
                                                        savePin(orderPin(effectiveOptionsData.lab,exactFlow?dteFilter+" · "+exactFlow:dteFilter,receipt));
                                                }}
                                                marketPrice={simulatorMarkPrice}
                                                valuationQuote={valuationQuote}
                                                timeframe={timeframe}
                                                selectedDrawing={selectedDrawing}
                                                replayActive={replayActive}
                                                replayPaused={replayActive && !replayIsPlaying}
                                                replayCursorMs={replayCursorMs}
                                                replaySessionId={replaySessionId}
                                                onClose={() => setOrderTicketOpen(false)}
                                            />
                                            </div>
                                        </aside>
                                    </>
                                )}

                                {/* Right Collapsible Jev Trading Analysis Assistant & Paper Risk Dock */}
                                {jevDrawerOpen && (
                                    <>
                                        <SidePaneResizeDivider
                                            width={sidePaneWidths.jev}
                                            paneLabel="Jev Assistant"
                                            onChangeWidth={(w) => setSidePaneWidth('jev', w)}
                                        />
                                        <div
                                            data-testid="jev-assistant-aside"
                                            style={{ '--jev-w': `${sidePaneWidths.jev}px` } as React.CSSProperties}
                                            className="w-full shrink-0 h-full lg:w-[var(--jev-w)] max-lg:fixed max-lg:inset-0 max-lg:z-50 max-lg:bg-[var(--bg-surface)] [&>aside]:w-full [&>aside]:lg:w-full"
                                        >
                                            <JevAssistantInspector
                                                data={effectiveOptionsData}
                                                marketFeed={marketFeed}
                                                trueFlowSnapshot={activeTrueFlow}
                                                netDrift={netDrift.data}
                                                dteFilter={dteFilter}
                                                dataMode={dataMode}
                                                replayActive={replayActive}
                                                replayPaused={replayActive && !replayIsPlaying}
                                                replayBars={replayBars}
                                                replayCursorMs={replayCursorMs}
                                                replaySessionId={replaySessionId}
                                                onOpenSimulatorTicket={() => setOrderTicketOpen(true)}
                                                onClose={() => {
                                                    setJevDrawerOpen(false);
                                                    requestAnimationFrame(() => jevTriggerRef.current?.focus());
                                                }}
                                            />
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* Bottom Collapsible Prop-Firm Simulator Execution Drawer */}
                            <TradingBottomDrawer
                                marketPrice={simulatorMarkPrice}
                                valuationQuote={valuationQuote}
                                open={tradingBottomOpen}
                                heightPx={tradingDrawerHeight}
                                onChangeHeightPx={setTradingDrawerHeight}
                                replayActive={replayActive}
                                replayCursorMs={replayCursorMs}
                                onToggleOpen={(nextOpen) => {
                                    if (nextOpen && typeof window !== 'undefined' && window.innerWidth < 768) {
                                        setRiskDrawerOpen(false);
                                        setOrderTicketOpen(false);
                                        setDiagnosticsOpen(false);
                                        setTipsOpen(false);
                                        setStrategyDrawerOpen(false);
                                        setJevDrawerOpen(false);
                                    }
                                    setTradingBottomOpen(nextOpen);
                                }}
                                activeTab={tradingBottomTab}
                                onSelectTab={setTradingBottomTab}
                            />

                            {/* Bottom Collapsible Strategy Tester Dock (Pine Script + Python + Unified 4-Pillar) */}
                            {strategyDrawerOpen && <StrategyTesterDock />}
                        </div>
                    )}
                </main>

                {/* Quiet inline feed-issue notice ONLY when degraded or historical gap applies */}
                {((dataMode === 'LIVE' && (marketFeed.state === 'OFFLINE' || isError || data.dataMode !== 'LIVE')) || replayActive) && (
                    <div
                        data-testid="degraded-feed-notice"
                        className="flex h-6 shrink-0 items-center justify-between border-t border-amber-500/25 bg-amber-500/10 px-3 font-sans text-[12px] text-[var(--gold)] font-semibold"
                    >
                        <span>
                            {replayActive
                                ? replayCoverage.disclosureSummary
                                : marketFeed.state === 'OFFLINE'
                                  ? 'Candles offline — reconnecting to Binance feed.'
                                  : 'Deribit options feed degraded — check diagnostics for details.'}
                        </span>
                        <button
                            type="button"
                            onClick={() => setDiagnosticsOpen(true)}
                            className="font-medium underline underline-offset-2 hover:text-[var(--text-primary)]"
                        >
                            Diagnostics
                        </button>
                    </div>
                )}

                {/* Footer Status Bar */}
                <footer
                    data-testid="terminal-footer"
                    className="flex h-7 shrink-0 items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-sans text-[var(--text-secondary)]"
                >
                    <div
                        data-testid="footer-feed-status"
                        className="flex min-w-0 flex-1 items-center gap-3 overflow-x-auto whitespace-nowrap tabular-nums"
                    >
                        <span className="shrink-0 font-bold text-[var(--bear)]">NO LIVE EXECUTION</span>
                        <span data-testid="footer-venue-label" className="shrink-0 font-medium text-[var(--text-primary)]">
                            {getVenueShortLabel(marketVenue)}
                        </span>
                        <span data-testid="footer-candles-status" className="inline-flex shrink-0 items-center gap-1">
                            <span
                                className={cn(
                                    'size-1.5 rounded-full',
                                    binanceState === 'LIVE'
                                        ? 'bg-[var(--bull)]'
                                        : binanceState === 'DEMO'
                                          ? 'bg-[var(--gold)]'
                                          : binanceState === 'STALE'
                                            ? 'bg-[var(--warning)]'
                                            : 'bg-[var(--text-disabled)]',
                                )}
                            />
                            Candles {binanceState === 'OFFLINE' ? 'unavailable' : binanceState.toLowerCase()}
                        </span>
                        <span data-testid="footer-options-status" className="inline-flex shrink-0 items-center gap-1">
                            <span
                                className={cn(
                                    'size-1.5 rounded-full',
                                    deribitState === 'LIVE'
                                        ? 'bg-[var(--bull)]'
                                        : deribitState === 'DEMO'
                                          ? 'bg-[var(--gold)]'
                                          : 'bg-[var(--text-disabled)]',
                                )}
                            />
                            Options {deribitState === 'OFFLINE' ? 'unavailable' : deribitState.toLowerCase()}
                        </span>
                        <span data-testid="footer-tape-status" className="inline-flex shrink-0 items-center gap-1">
                            <span
                                className={cn(
                                    'size-1.5 rounded-full',
                                    dataMode === 'LIVE' &&
                                        aggregateTradeFeed.capability === 'ENABLED' &&
                                        aggregateTradeFeed.coverage.sequenceState === 'LIVE' &&
                                        aggregateTradeFeed.stats.acceptedCount > 0
                                        ? 'bg-[var(--bull)]'
                                        : dataMode === 'LIVE' && aggregateTradeFeed.capability === 'ENABLED'
                                          ? 'bg-[var(--flow-blue)]'
                                          : 'bg-[var(--text-disabled)]',
                                )}
                            />
                            {dataMode === 'LIVE' &&
                            aggregateTradeFeed.capability === 'ENABLED' &&
                            aggregateTradeFeed.stats.acceptedCount > 0
                                ? aggregateTradeFeed.coverage.gapCount > 0 && aggregateTradeFeed.coverage.sequenceState === 'LIVE'
                                    ? `Tape recovered (${aggregateTradeFeed.stats.acceptedCount.toLocaleString()})`
                                    : `Tape ${aggregateTradeFeed.coverage.sequenceState.toLowerCase()} (${aggregateTradeFeed.stats.acceptedCount.toLocaleString()})`
                                : dataMode === 'LIVE' &&
                                    aggregateTradeFeed.capability === 'ENABLED' &&
                                    aggregateTradeFeed.coverage.sequenceState === 'BUFFERING'
                                  ? 'Tape buffering'
                                  : 'Tape unavailable'}
                        </span>
                        {(() => {
                            const depthLabel = replayActive
                                ? 'replay'
                                : dataMode !== 'LIVE'
                                  ? 'unavailable'
                                  : liquidityFeed.resyncRequired ||
                                      liquidityFeed.sequence.state === 'GAP' ||
                                      liquidityFeed.sequence.state === 'OFFLINE'
                                    ? liquidityFeed.resyncRequired
                                        ? 'resync'
                                        : 'unavailable'
                                    : liquidityFeed.sequence.state === 'STALE'
                                      ? 'stale'
                                      : liquidityFeed.paused
                                        ? 'paused'
                                        : liquidityFeed.sequence.state === 'LIVE'
                                          ? liquidityFeed.sequence.gapCount > 0
                                              ? 'recovered'
                                              : 'live'
                                          : liquidityFeed.sequence.state.toLowerCase();
                            const depthDot =
                                depthLabel === 'live' || depthLabel === 'recovered'
                                    ? 'bg-[var(--bull)]'
                                    : depthLabel === 'resync' || depthLabel === 'stale' || depthLabel === 'buffering'
                                      ? 'bg-[var(--warning)]'
                                      : 'bg-[var(--text-disabled)]';
                            return (
                                <span
                                    data-testid="footer-depth-status"
                                    title={
                                        liquidityFeed.error?.message ??
                                        `Depth: ${depthLabel} · ${liquidityFeed.coverage.frameCount.toLocaleString()} frames · ${liquidityFeed.sequence.gapCount} gap(s)`
                                    }
                                    className="inline-flex shrink-0 items-center gap-1"
                                >
                                    <span className={cn('size-1.5 rounded-full', depthDot)} />
                                    Depth {depthLabel}
                                </span>
                            );
                        })()}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                        <a href="/project-control" className="hidden sm:inline text-[var(--text-secondary)] hover:text-[var(--text-primary)]">PROJECT CONTROL</a>
                        <UtcClock />
                        <span className="hidden lg:inline">Latency {marketFeed.latencyMs === null ? '—' : `${marketFeed.latencyMs} ms`}</span>
                        <button type="button" onClick={saveLayout} className="hidden sm:inline hover:text-[var(--text-primary)] transition-colors">SAVE LAYOUT</button>
                        {savedAt && <span className="hidden text-[var(--bull)] xl:inline">Saved {savedAt}</span>}
                        <button
                            type="button"
                            onClick={() => setDataMode(dataMode === 'DEMO' ? 'LIVE' : 'DEMO')}
                            className={cn('font-bold transition-colors', dataMode === 'DEMO' ? 'text-[var(--gold)]' : 'text-[var(--bull)]')}
                        >
                            ● {dataMode}
                        </button>
                        <CircleHelp className="hidden sm:inline size-3 text-[var(--text-muted)]" />
                    </div>
                </footer>

                {/* Command Palette */}
                <Dialog.Root open={paletteOpen} onOpenChange={setPaletteOpen}>
                    <Dialog.Portal>
                        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
                        <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-[18%] z-50 w-[min(92vw,620px)] -translate-x-1/2 overflow-hidden rounded-xl border border-[#18212C] bg-[#0C1118] shadow-2xl">
                            <Dialog.Title className="sr-only">Terminal command palette</Dialog.Title>
                            <Command className="bg-transparent text-[#D8DEE8]">
                                <div className="flex items-center border-b border-[#18212C] px-3">
                                    <CommandIcon className="size-4 text-[#8390A0]" />
                                    <Command.Input autoFocus placeholder="Search workspaces and actions…" className="h-12 w-full bg-transparent px-3 font-sans text-sm outline-none placeholder:text-[#5C697A]" />
                                </div>
                                <Command.List className="max-h-[360px] overflow-y-auto p-2">
                                    <Command.Empty className="p-6 text-center text-xs text-[#8390A0]">No command found.</Command.Empty>
                                    <Command.Group heading="Workspaces" className="text-[9px] font-mono text-[#8390A0]">
                                        {WORKSPACES.map(({ id, label, icon: Icon }) => (
                                            <Command.Item key={id} value={label} onSelect={() => { setActiveWorkspace(id); setPaletteOpen(false); }} className="mt-1 flex cursor-default items-center gap-2 rounded px-3 py-2 text-xs text-[#D8DEE8] data-[selected=true]:bg-[#39A9F5]/10 data-[selected=true]:text-[#39A9F5]">
                                                <Icon className="size-4" />{label}
                                            </Command.Item>
                                        ))}
                                    </Command.Group>
                                    <Command.Group heading="Modes" className="mt-2 text-[9px] font-mono text-[#8390A0]">
                                        {(['CONTEXT', 'FLOW', 'SETUP'] as const).map((mode) => (
                                            <Command.Item key={mode} value={`Mode: ${mode}`} onSelect={() => { setWorkspaceMode(mode); setPaletteOpen(false); }} className="mt-1 flex cursor-default items-center gap-2 rounded px-3 py-2 text-xs text-[#D8DEE8] data-[selected=true]:bg-[#39A9F5]/10 data-[selected=true]:text-[#39A9F5]">
                                                <Activity className="size-4" />Switch to {mode} Mode
                                            </Command.Item>
                                        ))}
                                    </Command.Group>
                                    <Command.Group heading="Actions" className="mt-2 text-[9px] font-mono text-[#8390A0]">
                                        <Command.Item onSelect={() => { setInspectorOpen(true); setPaletteOpen(false); }} className="mt-1 flex cursor-default items-center gap-2 rounded px-3 py-2 text-xs text-[#D8DEE8] data-[selected=true]:bg-[#39A9F5]/10 data-[selected=true]:text-[#39A9F5]">
                                            <PanelRightOpen className="size-4" />Open Decision Dock &amp; Metrics
                                        </Command.Item>
                                        <Command.Item onSelect={() => { resetWorkspaceUi(); setPaletteOpen(false); }} className="mt-1 flex cursor-default items-center gap-2 rounded px-3 py-2 text-xs text-[#D8DEE8] data-[selected=true]:bg-[#39A9F5]/10 data-[selected=true]:text-[#39A9F5]">
                                            <RotateCcw className="size-4" />Reset Workspace layout
                                        </Command.Item>
                                    </Command.Group>
                                </Command.List>
                            </Command>
                        </Dialog.Content>
                    </Dialog.Portal>
                </Dialog.Root>

                {/* Mobile Inspector Drawer */}
                <Dialog.Root open={mobileInspectorOpen} onOpenChange={setMobileInspectorOpen}>
                    <Dialog.Portal>
                        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 md:hidden" />
                        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 max-h-[86dvh] overflow-y-auto rounded-t-xl border border-[#18212C] bg-[#0C1118] pb-[env(safe-area-inset-bottom)] md:hidden">
                            <Dialog.Title className="sr-only">Decision Dock &amp; Options</Dialog.Title>
                            <DecisionDock
                                metrics={metrics}
                                data={data}
                                marketFeed={marketFeed}
                                liquidityFeed={liquidityFeed}
                                isError={isError}
                                onClose={() => setMobileInspectorOpen(false)}
                                selectedDrawing={selectedDrawing}
                                onUpdatePositionPrices={handleUpdatePositionPrices}
                                onSelectDrawingType={(type) => setActiveTool(type)}
                                riskSettings={riskSettings}
                                onSettingsChange={handleRiskSettingsChange}
                                optionsContent={<OptionsContent metrics={metrics} data={data} isError={isError} />}
                                trueFlowSnapshot={activeTrueFlow}
                            />
                        </Dialog.Content>
                    </Dialog.Portal>
                </Dialog.Root>
                <IndicatorSettingsModal
                    riskSettings={riskSettings}
                    onRiskSettingsChange={handleRiskSettingsChange}
                />
                <CandleDiagnosticsModal
                    open={diagnosticsOpen}
                    onClose={() => setDiagnosticsOpen(false)}
                    marketFeed={marketFeed}
                    timeframe={timeframe}
                    integrityDomains={integrityDomains}
                />
                {tipsOpen && (
                    <TipsEducationDrawer
                        open={tipsOpen}
                        onClose={() => setTipsOpen(false)}
                        initialSection={tipsSection}
                    />
                )}
                </div>
            </div>
        </Tooltip.Provider>
    );
}

const nyTime = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hourCycle: 'h23',
    hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
});

function NewYorkClock() {
    const [clock, setClock] = useState('--:--:-- ET');
    useEffect(() => {
        const tick = () => setClock(nyTime.format(new Date()));
        tick();
        const timer = window.setInterval(tick, 1000);
        return () => window.clearInterval(timer);
    }, []);
    return (
        <time data-testid="new-york-clock" title="Current New York time, including during replay"
            className="shrink-0 whitespace-nowrap text-[11px] font-medium tabular-nums sm:text-xs">
            <span className="text-[var(--gold)]">N<span className="hidden md:inline">ew </span>Y<span className="hidden md:inline">ork</span></span>{' '}
            {clock.slice(0,5)}<span className="hidden sm:inline">{clock.slice(5)}</span>
        </time>
    );
}
