'use client';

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
    BarChart3,
    Boxes,
    CircleHelp,
    Command as CommandIcon,
    Eye,
    EyeOff,
    Layers3,
    LayoutDashboard,
    Moon,
    Mountain,
    PanelRightOpen,
    Pause,
    Pin,
    Play,
    RotateCcw,
    Search,
    Settings,
    ShieldCheck,
    SlidersHorizontal,
    Sparkles,
    Sun,
    Waves,
    X,
} from 'lucide-react';
import {
    BrandBtcMark,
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
import SimulatorOrderTicket from './SimulatorOrderTicket';
import SimulatorPerformanceView from './SimulatorPerformanceView';
import TipsEducationDrawer, { type TipsEducationSection } from './TipsEducationDrawer';
import TradingBottomDrawer, { type TradingBottomTab } from './TradingBottomDrawer';
import { usePropSimulatorStore } from '../../lib/simulator/use-prop-simulator-store';
import { SlidersHorizontal as DiagnosticsIcon, HelpCircle as TipsIcon, ShieldCheck as SimulatorTabIcon } from 'lucide-react';
import StrategyTesterDock from './StrategyTesterDock';
import JevAssistantInspector from './JevAssistantInspector';
import OptionsStrikeExpiryMatrix from './OptionsStrikeExpiryMatrix';
import ExpiryCountdownControl from './ExpiryCountdownControl';
import TerminalChartLoader from './TerminalChartLoader';

const IntegratedDealerTerrain = dynamic(
    () => import('../three/IntegratedDealerTerrain'),
    { ssr: false },
);
import type { TerrainDataContractV2 } from '../../lib/terrain/types';
import type { TrueFlowSnapshotV1 } from '../../lib/orderflow/true-flow-contracts';
import type { WorkspaceTab } from '../../lib/dashboard/types';
import { useShallow } from 'zustand/react/shallow';
import { useTerminalStore, useUx21Store } from '../../lib/dashboard/store';
import { cn } from '../../lib/ui/cn';
import { DERIBIT_DTE_FILTERS, type DeribitDteFilter } from '../../lib/deribit/dte-filter';
import { prefetchBinanceMarketInterval, useBinanceMarketFeed } from '../../lib/binance/use-market-feed';
import { useBinanceLiquidityHeatmap } from '../../lib/binance/use-liquidity-heatmap';
import { useBinanceAggregateTradeCapture } from '../../lib/orderflow/use-aggregate-trade-capture';
import { useNetDrift } from '../../lib/options/use-net-drift';
import { getVenueShortLabel, type BinanceInterval, type MarketVenue } from '../../lib/binance/types';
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
import ToolsDrawer from './ToolsDrawer';
import type { ChartSplitLayoutMode, FootprintPresetId, OverlayDensityMode, PriceScaleFitMode, WorkspacePresetId } from '../../lib/ui/design-tokens';
import { BUILTIN_WORKSPACE_PRESETS } from '../../lib/workspace/presets';
import DataIntegrityStrip from './DataIntegrityStrip';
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
    { id: 'vertical', label: 'Vertical line', icon: TvVertLineIcon },
    { id: 'rectangle', label: 'Rectangle', icon: TvRectIcon },
    { id: 'fibonacci', label: 'Fibonacci retracement', icon: TvFibIcon },
    { id: 'long-position', label: 'Long position', icon: TvLongPosIcon, tone: 'long' },
    { id: 'short-position', label: 'Short position', icon: TvShortPosIcon, tone: 'short' },
    { id: 'text', label: 'Text note', icon: TvTextIcon },
];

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

function LayerToggle({ label, checked, onCheckedChange, compact: isCompact = false }: { label: string; checked: boolean; onCheckedChange: () => void; compact?: boolean }) {
    return <div className={cn('flex items-center justify-between gap-3', isCompact ? 'py-1' : 'py-1.5')}><span className={cn('truncate text-[#D8DEE8]', isCompact ? 'text-[10px]' : 'text-[11px]')}>{label}</span><Switch.Root aria-label={`Toggle ${label}`} checked={checked} onCheckedChange={onCheckedChange} className="relative h-5 w-9 shrink-0 rounded-full border border-[#18212C] bg-[#141B24] data-[state=checked]:border-[#39A9F5]/60 data-[state=checked]:bg-[#39A9F5]/30"><Switch.Thumb className="block size-3.5 translate-x-0.5 rounded-full bg-[#8390A0] transition-transform duration-150 data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-[#39A9F5] motion-reduce:transition-none" /></Switch.Root></div>;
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
    const queryClient = useQueryClient();
    const [paletteOpen, setPaletteOpen] = useState(false);
    const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
    const [savedAt, setSavedAt] = useState<string | null>(null);
    const [activeTool, setActiveTool] = useState<ChartTool>('cursor');
    const [keepDrawing, setKeepDrawing] = useState(false);
    const [selectedDrawing, setSelectedDrawing] = useState<DrawingObject | null>(null);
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
    const [orderTicketOpen, setOrderTicketOpen] = useState(false);
    const [tradingBottomOpen, setTradingBottomOpen] = useState(false);
    const [tradingBottomTab, setTradingBottomTab] = useState<TradingBottomTab>('POSITIONS');
    const [replayActive, setReplayActive] = useState(false);
    const [toolsDrawerOpen, setToolsDrawerOpen] = useState(false);
    const [showStudyChipsStrip, setShowStudyChipsStrip] = useState(false);
    const [activeWorkspacePreset, setActiveWorkspacePreset] = useState<WorkspacePresetId>('TRADE_EXECUTION');
    const [overlayDensity, setOverlayDensity] = useState<OverlayDensityMode>('STANDARD');
    const [splitLayoutMode, setSplitLayoutMode] = useState<ChartSplitLayoutMode>('MODE_A_CANDLE_ONLY');
    const [priceScaleFit, setPriceScaleFit] = useState<PriceScaleFitMode>('CANDLE_FIT');
    const [footprintPreset, setFootprintPreset] = useState<FootprintPresetId>('DELTA_IMBALANCE');
    const [showSessionHighLowLines, setShowSessionHighLowLines] = useState(false);
    const [showSessionOpeningRange, setShowSessionOpeningRange] = useState(false);
    const [hasWorkspaceBooted, setHasWorkspaceBooted] = useState(false);
    const [bootLoaderMounted, setBootLoaderMounted] = useState(true);
    const [bootLoaderExiting, setBootLoaderExiting] = useState(false);
    const [mainframeRevealing, setMainframeRevealing] = useState(false);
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
            resetWorkspaceUi: s.resetWorkspaceUi,
            vpApproachMode: s.vpApproachMode,
            setVpApproachMode: s.setVpApproachMode,
        })),
    );
    const {
        theme,
        toggleTheme,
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
    } = useUx21Store(
        useShallow((s) => ({
            theme: s.theme,
            toggleTheme: s.toggleTheme,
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
        })),
    );
    useEffect(() => {
        if (typeof document !== 'undefined') {
            document.documentElement.dataset.theme = theme;
        }
    }, [theme]);
    const marketFeed = useBinanceMarketFeed(BINANCE_INTERVALS[timeframe], dataMode === 'LIVE', marketVenue);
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
    const processSimulatorTick = usePropSimulatorStore((s) => s.processPriceTick);
    useEffect(() => {
        const latest = marketFeed.candles.at(-1);
        if (!latest || !Number.isFinite(latest.close)) return;
        processSimulatorTick(latest.close, latest.low, latest.high, latest.time * 1000);
    }, [marketFeed.candles, processSimulatorTick]);

    const netDrift = useNetDrift(dteFilter, dataMode === 'LIVE');
    const activeTrueFlow = trueFlowSnapshot
        ?? (dataMode === 'LIVE' && aggregateTradeFeed.capability === 'ENABLED'
            ? aggregateTradeFeed.trueFlow
            : null);

    // Unified single boot sequence: keep full-viewport loader until initial candles hydrate (or 2.4s offline fallback),
    // then fade curtain while zooming the entire workspace mainframe in simultaneously.
    const initialFeedReady = dataMode === 'DEMO' || marketFeed.candles.length >= 2;
    useEffect(() => {
        if (hasWorkspaceBooted) return;
        if (initialFeedReady) {
            setHasWorkspaceBooted(true);
            return;
        }
        const safetyTimer = window.setTimeout(() => {
            setHasWorkspaceBooted(true);
        }, 2_400);
        return () => window.clearTimeout(safetyTimer);
    }, [hasWorkspaceBooted, initialFeedReady]);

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
        if (!hasWorkspaceBooted) return;
        setBootLoaderExiting(true);
        setMainframeRevealing(true);
        const unmountTimer = window.setTimeout(() => setBootLoaderMounted(false), 320);
        const revealDoneTimer = window.setTimeout(() => setMainframeRevealing(false), 500);
        return () => {
            window.clearTimeout(unmountTimer);
            window.clearTimeout(revealDoneTimer);
        };
    }, [hasWorkspaceBooted]);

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
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [toggleRiskDrawer]);

    const isLiveOptionsUnavailable = dataMode === 'LIVE' && (isError || data.dataMode !== 'LIVE');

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

    const liveSpot = dataMode === 'LIVE' ? marketFeed.ticker?.lastPrice ?? marketFeed.candles.at(-1)?.close : undefined;
    const displayedSpot = liveSpot ?? metrics.spot;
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

    const handleApplyWorkspacePreset = useCallback((presetId: WorkspacePresetId) => {
        setActiveWorkspacePreset(presetId);
        const preset = BUILTIN_WORKSPACE_PRESETS[presetId];
        setOverlayDensity(preset.overlayDensity);
        setSplitLayoutMode(preset.splitLayoutMode);
        setPriceScaleFit(preset.priceScaleFit);
        setFootprintPreset(preset.footprintPreset);
        setStudyPaneOpen(preset.indicators.showLowerStudy);
    }, [setStudyPaneOpen]);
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
            source: 'BINANCE_SPOT',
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
            source: 'BINANCE_SPOT',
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
                        ? 'READY'
                        : marketFeed.state === 'CONNECTING'
                            ? 'LOADING'
                            : 'PARTIAL',
                detail: dataMode === 'DEMO'
                    ? 'Jev AMT-GEX-SVAF cognitive engine running on demo fixture (advisory only · paper-gated).'
                    : marketFeed.state === 'LIVE' && data.dataMode === 'LIVE' && !isError
                        ? 'Jev AMT-GEX-SVAF cognitive engine active on live Binance + Deribit feeds (advisory only · paper-gated).'
                        : 'Jev cognitive engine awaiting full live Binance/Deribit feed hydration.',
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

    return (
        <Tooltip.Provider delayDuration={300}>
            <div className="ux21-theme-shell relative h-dvh min-h-[620px] overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
                {bootLoaderMounted && (
                    <div
                        data-testid="workspace-boot-curtain"
                        className={cn('fixed inset-0 z-[100]', bootLoaderExiting ? 'pointer-events-none' : 'pointer-events-auto')}
                    >
                        <TerminalChartLoader
                            feedState={marketFeed.state}
                            isOffline={marketFeed.state === 'OFFLINE'}
                            onOpenDemo={() => {
                                setDataMode('DEMO');
                                setHasWorkspaceBooted(true);
                            }}
                            exiting={bootLoaderExiting}
                            historyLoadedCount={marketFeed.candles.length}
                        />
                    </div>
                )}
                <div
                    data-testid="terminal-mainframe"
                    data-booted={hasWorkspaceBooted ? 'true' : 'false'}
                    className={cn(
                        'flex h-full w-full flex-col overflow-hidden transition-opacity duration-200',
                        !hasWorkspaceBooted
                            ? 'pointer-events-none opacity-0 scale-[0.984]'
                            : mainframeRevealing
                              ? 'ux22-mainframe-reveal'
                              : 'opacity-100 scale-100',
                    )}
                >
                {/* Apple × Binance Pro Top Header */}
                <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3">
                    {/* Left: Brand + Ticker + GEX Regime Pill */}
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-[var(--gold)]/15 text-[var(--gold)] border border-[var(--gold)]/35">
                            <BrandBtcMark className="size-4" />
                        </div>
                        <span className="hidden whitespace-nowrap text-xs font-bold tracking-tight sm:inline">BTCUSDT</span>
                        <div
                            className="inline-flex shrink-0 items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-[10px]"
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
                                        'whitespace-nowrap rounded px-1.5 py-0.5 font-semibold transition-colors',
                                        marketVenue === venue
                                            ? 'bg-[var(--bg-elevated)] text-[var(--gold)]'
                                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                                    )}
                                >
                                    {venue === 'BINANCE_PERP' ? 'Perp' : 'Spot'}
                                </button>
                            ))}
                        </div>
                        <span
                            data-testid="price-source-pill"
                            title="Last-Traded Standard OHLC Candles"
                            className="hidden xl:inline-flex shrink-0 whitespace-nowrap items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]"
                        >
                            Last · Standard
                        </span>
                        <span className="whitespace-nowrap font-mono text-sm font-semibold tabular-nums md:text-base">
                            {displayedSpot.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                        </span>
                        <span className={cn('hidden whitespace-nowrap font-mono text-xs font-semibold tabular-nums sm:inline', changePct === undefined ? 'text-[var(--text-secondary)]' : changePct >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]')}>
                            {changePct === undefined ? '—' : `${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%`}
                        </span>
                        <span
                            className={cn(
                                'hidden 2xl:inline-flex shrink-0 whitespace-nowrap items-center px-2 py-0.5 rounded font-mono text-[10px] font-bold',
                                metrics.longGamma ? 'bg-[var(--bull-soft)] text-[var(--bull)]' : 'bg-[var(--bear-soft)] text-[var(--bear)]',
                            )}
                        >
                            {metrics.longGamma ? '+Γ MEAN-REV' : '-Γ EXPAND'}
                        </span>
                        {dataMode === 'LIVE' && (
                            <button
                                type="button"
                                data-testid="top-net-drift-badge"
                                title={
                                    netDrift.data
                                        ? `Call Drift: ${Math.round(netDrift.data.callDriftUsd).toLocaleString()} USD | Put Drift: ${Math.round(netDrift.data.putDriftUsd).toLocaleString()} USD — Click to open Net Drift study`
                                        : 'Live Deribit Options Net Drift — Click to inspect'
                                }
                                onClick={() => {
                                    if (topWorkspace !== 'CHART') setTopWorkspace('CHART');
                                    setActiveOrderFlowStudy('NET_DRIFT');
                                    setStudyPaneOpen(true);
                                }}
                                className={cn(
                                    'hidden 2xl:inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-bold transition-colors cursor-pointer',
                                    !netDrift.data
                                        ? 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                                        : netDrift.data.netDriftUsd >= 0
                                          ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-400 hover:bg-emerald-500/20'
                                          : 'border-rose-500/35 bg-rose-500/12 text-rose-400 hover:bg-rose-500/20',
                                )}
                            >
                                <span>
                                    DRIFT{' '}
                                    {netDrift.data
                                        ? `${netDrift.data.netDriftUsd >= 0 ? '+' : '-'}$${
                                              Math.abs(netDrift.data.netDriftUsd) >= 1_000_000
                                                  ? `${(Math.abs(netDrift.data.netDriftUsd) / 1_000_000).toFixed(1)}M`
                                                  : Math.abs(netDrift.data.netDriftUsd) >= 1_000
                                                    ? `${(Math.abs(netDrift.data.netDriftUsd) / 1_000).toFixed(0)}K`
                                                    : Math.abs(netDrift.data.netDriftUsd).toFixed(0)
                                          }`
                                        : '…'}
                                </span>
                            </button>
                        )}
                    </div>

                    {/* Center: Primary 4 Segmented Workspaces */}
                    <nav
                        className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 gap-0.5"
                        role="tablist"
                        aria-label="Primary Terminal Workspaces"
                        data-testid="primary-workspace-tabs"
                    >
                        {([
                            { id: 'CHART', label: 'Chart', icon: CandlesTabIcon },
                            { id: 'OPTIONS_3D', label: 'Options & 3D', icon: SurfaceMeshTabIcon },
                            { id: 'MACRO', label: 'Macro', icon: MacroYieldTabIcon },
                            { id: 'SIMULATOR', label: 'Simulator', icon: SimulatorTabIcon },
                        ] as const).map(({ id, label, icon: Icon }) => {
                            const active = topWorkspace === id;
                            return (
                                <button
                                    key={id}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    data-testid={`top-tab-${id.toLowerCase()}`}
                                    onClick={() => setTopWorkspace(id)}
                                    className={cn(
                                        'flex shrink-0 whitespace-nowrap items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-semibold transition-all',
                                        active
                                            ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                                    )}
                                >
                                    <Icon className={cn('size-3.5 shrink-0', active && 'text-[var(--accent)]')} />
                                    <span className="hidden md:inline whitespace-nowrap">{label}</span>
                                </button>
                            );
                        })}
                    </nav>

                    {/* Right: Minimal High-Signal Action Pills */}
                    <div className="flex shrink-0 items-center gap-1.5">
                        {topWorkspace === 'CHART' && (
                            <button
                                type="button"
                                onClick={toggleIvWallsOnlyMode}
                                data-testid="iv-walls-only-toggle"
                                className={cn(
                                    'hidden sm:flex shrink-0 whitespace-nowrap h-7 items-center gap-1 px-2 rounded-md border text-[11px] font-semibold transition-colors',
                                    ivWallsOnlyMode
                                        ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]'
                                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                                )}
                            >
                                <span>IV Walls</span>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={() => {
                                if (topWorkspace !== 'CHART') setTopWorkspace('CHART');
                                const next = !strategyDrawerOpen;
                                if (next && typeof window !== 'undefined' && window.innerWidth < 768) {
                                    setOrderTicketOpen(false);
                                    setTradingBottomOpen(false);
                                    setDiagnosticsOpen(false);
                                    setTipsOpen(false);
                                    setRiskDrawerOpen(false);
                                    setJevDrawerOpen(false);
                                }
                                setStrategyDrawerOpen(next);
                            }}
                            data-testid="toggle-strategy-tester"
                            className={cn(
                                'flex shrink-0 whitespace-nowrap h-7 items-center gap-1 px-2 rounded-md border text-[11px] font-semibold transition-colors',
                                strategyDrawerOpen
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                            )}
                        >
                            <StrategyCurveIcon className="size-3.5" />
                            <span className="hidden lg:inline">Strategy</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                if (!riskDrawerOpen && typeof window !== 'undefined' && window.innerWidth < 768) {
                                    setOrderTicketOpen(false);
                                    setTradingBottomOpen(false);
                                    setDiagnosticsOpen(false);
                                    setTipsOpen(false);
                                    setStrategyDrawerOpen(false);
                                    setJevDrawerOpen(false);
                                }
                                toggleRiskDrawer();
                            }}
                            data-testid="toggle-risk-drawer"
                            title="Toggle Risk & Position Sizing Drawer (R)"
                            className={cn(
                                'flex shrink-0 whitespace-nowrap h-7 items-center gap-1 px-2 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer',
                                riskDrawerOpen
                                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-400'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                            )}
                        >
                            <ShieldCheck className="size-3.5" />
                            <span className="hidden lg:inline">Risk</span>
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
                            title="Toggle $10k Prop-Firm Order Ticket"
                            className={cn(
                                'flex shrink-0 whitespace-nowrap h-7 items-center gap-1 px-2 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer',
                                orderTicketOpen
                                    ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                            )}
                        >
                            <span className="font-semibold">Trade</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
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
                            data-testid="toggle-jev-assistant"
                            className={cn(
                                'flex shrink-0 whitespace-nowrap h-7 items-center gap-1 px-2 rounded-md border text-[11px] font-semibold transition-colors',
                                jevDrawerOpen
                                    ? 'border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                            )}
                        >
                            <JevReticleIcon className="size-3.5" />
                            <span className="hidden lg:inline">Jev</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                const next = !diagnosticsOpen;
                                if (next && typeof window !== 'undefined' && window.innerWidth < 768) {
                                    setRiskDrawerOpen(false);
                                    setOrderTicketOpen(false);
                                    setTradingBottomOpen(false);
                                    setTipsOpen(false);
                                    setStrategyDrawerOpen(false);
                                    setJevDrawerOpen(false);
                                }
                                setDiagnosticsOpen(next);
                            }}
                            data-testid="toggle-candle-diagnostics"
                            title="Candle Continuity & Reference Parity Diagnostics"
                            className={cn(
                                'hidden sm:flex shrink-0 whitespace-nowrap h-7 items-center gap-1 px-2 rounded-md border text-[11px] font-medium transition-colors',
                                diagnosticsOpen
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                            )}
                        >
                            <DiagnosticsIcon className="size-3.5" />
                            <span className="hidden xl:inline">Diagnostics</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                if (typeof window !== 'undefined' && window.innerWidth < 768) {
                                    setRiskDrawerOpen(false);
                                    setOrderTicketOpen(false);
                                    setTradingBottomOpen(false);
                                    setDiagnosticsOpen(false);
                                    setStrategyDrawerOpen(false);
                                    setJevDrawerOpen(false);
                                }
                                setTipsSection('IV_WALLS');
                                setTipsOpen(true);
                            }}
                            data-testid="toggle-tips-drawer"
                            title="Market Mechanics & Playbook Tips"
                            className="flex shrink-0 whitespace-nowrap h-7 items-center gap-1 px-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            <TipsIcon className="size-3.5 text-[var(--gold)]" />
                            <span className="hidden xl:inline">Tips</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => setDataMode(dataMode === 'LIVE' ? 'DEMO' : 'LIVE')}
                            className={cn(
                                'hidden sm:flex h-7 items-center px-2 rounded-md border font-mono text-[10px] font-bold',
                                dataMode === 'LIVE'
                                    ? 'border-[var(--bull)]/40 bg-[var(--bull-soft)] text-[var(--bull)]'
                                    : 'border-[var(--gold)]/40 bg-[var(--gold-soft)] text-[var(--gold)]',
                            )}
                        >
                            {dataMode}
                        </button>

                        <button
                            type="button"
                            onClick={toggleTheme}
                            data-testid="theme-toggle-button"
                            aria-label="Toggle Light and Dark theme"
                            className="flex size-7 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            {theme === 'light' ? <Moon className="size-3.5" /> : <Sun className="size-3.5 text-[var(--gold)]" />}
                        </button>

                        <button
                            type="button"
                            onClick={() => setPaletteOpen(true)}
                            aria-label="Open command palette CTRL K"
                            className="hidden md:flex h-7 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 font-mono text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            <Search className="size-3" />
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
                    <div className="flex items-center rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                        {TIMEFRAMES.map((item) => (
                            <button
                                key={item}
                                type="button"
                                onClick={() => startTransition(() => setTimeframe(item))}
                                onMouseEnter={() => {
                                    if (dataMode === 'LIVE') prefetchBinanceMarketInterval(queryClient, BINANCE_INTERVALS[item], marketVenue);
                                }}
                                onFocus={() => {
                                    if (dataMode === 'LIVE') prefetchBinanceMarketInterval(queryClient, BINANCE_INTERVALS[item], marketVenue);
                                }}
                                className={cn('h-6 min-w-8 px-2 text-[10px] text-[var(--text-secondary)] transition-colors', timeframe === item && 'bg-[var(--bg-elevated)] text-[var(--accent)] font-bold')}
                            >
                                {item}
                            </button>
                        ))}
                    </div>

                    {/* Unified TradingView Indicators & 3-Tab Settings Launcher */}
                    <Popover.Root>
                        <Popover.Trigger asChild>
                            <button type="button" className="flex h-7 shrink-0 items-center gap-1.5 rounded px-2 text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
                                <IndicatorsFxIcon className="size-3.5 text-[var(--accent)]" />Indicators
                            </button>
                        </Popover.Trigger>
                        <Popover.Portal>
                            <Popover.Content sideOffset={6} className="z-50 w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 shadow-2xl space-y-1.5 text-xs">
                                <div className="px-1.5 py-1 text-[10px] font-mono font-bold text-[var(--text-muted)] uppercase">TradingView Studies &amp; Settings</div>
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

                                <LayerToggle label="Fixed Range VP" checked={chartLayers.volumeProfile} onCheckedChange={() => toggleChartLayer('volumeProfile')} />
                                <LayerToggle label="Anchored VWAP" checked={chartLayers.avwap} onCheckedChange={() => toggleChartLayer('avwap')} />
                            </Popover.Content>
                        </Popover.Portal>
                    </Popover.Root>

                    <button
                        type="button"
                        aria-pressed={replayActive}
                        onClick={() => setReplayActive((active) => !active)}
                        className={cn('flex h-7 shrink-0 items-center gap-1 rounded px-2 text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]', replayActive && 'bg-[var(--gold-soft)] text-[var(--gold)]')}
                    >
                        {replayActive ? <Pause className="size-3" /> : <Play className="size-3" />}Replay
                    </button>

                    <button
                        type="button"
                        data-testid="open-tools-drawer-button"
                        aria-expanded={toolsDrawerOpen}
                        onClick={() => setToolsDrawerOpen((prev) => !prev)}
                        className={cn(
                            'flex h-7 shrink-0 items-center gap-1 rounded border px-2 text-[10px] font-bold transition-colors',
                            toolsDrawerOpen
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]',
                        )}
                    >
                        <SlidersHorizontal className="size-3 text-[var(--accent)]" />
                        <span>Tools</span>
                    </button>

                    <button
                        type="button"
                        data-testid="price-scale-fit-toggle"
                        onClick={() => setPriceScaleFit((prev) => prev === 'CANDLE_FIT' ? 'INCLUDE_WALLS' : 'CANDLE_FIT')}
                        className={cn(
                            'hidden h-7 shrink-0 items-center gap-1 rounded border px-2 text-[9px] font-bold lg:flex',
                            priceScaleFit === 'CANDLE_FIT'
                                ? 'border-[var(--bull)]/40 bg-[var(--bull-soft)] text-[var(--bull)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
                        )}
                    >
                        <span>SCALE: {priceScaleFit === 'CANDLE_FIT' ? 'CANDLE FIT' : 'ALL WALLS'}</span>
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
                            <div className="flex-1 min-h-0 flex overflow-hidden">
                                {/* Left Drawing Tools Rail + Main Chart Canvas */}
                                <div className="flex-1 min-w-0 flex overflow-hidden">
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
                                                        onClick={() => setActiveTool(id)}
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
                                            aria-label="Chart Object Settings"
                                            title="Fixed Range Volume Profile Settings (TradingView Style)"
                                            onClick={() => setActiveSettingsModal('VP')}
                                            className="flex size-8 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                                        >
                                            <TvVolumeProfileIcon className="size-3.5" />
                                        </button>
                                    </nav>

                                    {/* Chart Surface */}
                                    <div className="relative min-w-0 flex-1">
                                        <ToolsDrawer
                                            open={toolsDrawerOpen}
                                            onClose={() => setToolsDrawerOpen(false)}
                                            activeWorkspacePreset={activeWorkspacePreset}
                                            onApplyWorkspacePreset={handleApplyWorkspacePreset}
                                            overlayDensity={overlayDensity}
                                            onChangeOverlayDensity={setOverlayDensity}
                                            splitLayoutMode={splitLayoutMode}
                                            onChangeSplitLayoutMode={(mode) => {
                                                setSplitLayoutMode(mode);
                                                if (mode === 'MODE_A_CANDLE_ONLY' && chartLayers.leftExecutionPane !== false) {
                                                    toggleChartLayer('leftExecutionPane');
                                                } else if (mode !== 'MODE_A_CANDLE_ONLY' && chartLayers.leftExecutionPane === false) {
                                                    toggleChartLayer('leftExecutionPane');
                                                }
                                            }}
                                            priceScaleFit={priceScaleFit}
                                            onChangePriceScaleFit={setPriceScaleFit}
                                            showVolumeProfile={chartLayers.volumeProfile}
                                            onToggleVolumeProfile={() => toggleChartLayer('volumeProfile')}
                                            vpPreset={vpApproachMode === 'FREE_HOLD' ? 'FREE' : vpApproachMode}
                                            onSelectVpPreset={(preset) => setVpApproachMode(preset === 'FREE' ? 'FREE_HOLD' : preset)}
                                            vpSide={vpSettings.placement}
                                            onToggleVpSide={() =>
                                                setVpSettings({
                                                    ...vpSettings,
                                                    placement: vpSettings.placement === 'RIGHT' ? 'LEFT' : 'RIGHT',
                                                })
                                            }
                                            vpOpacityPct={vpSettings.valueAreaUpOpacity}
                                            onChangeVpOpacityPct={(pct) =>
                                                setVpSettings({
                                                    ...vpSettings,
                                                    valueAreaUpOpacity: pct,
                                                    valueAreaDownOpacity: pct,
                                                })
                                            }
                                            onStartTwoClickFreeVp={() => setVpApproachMode('FREE_HOLD')}
                                            isSelectingFreeVpRange={false}
                                            footprintPreset={footprintPreset}
                                            onSelectFootprintPreset={setFootprintPreset}
                                            showLowerStudy={studyPaneOpen}
                                            onToggleLowerStudy={() => setStudyPaneOpen(!studyPaneOpen)}
                                            showGammaRegime={chartLayers.gammaRegime}
                                            onToggleGammaRegime={() => toggleChartLayer('gammaRegime')}
                                            showOptionWalls={chartLayers.walls}
                                            onToggleOptionWalls={() => toggleChartLayer('walls')}
                                            showLiquidityHeatmap={chartLayers.liquidityHeatmap !== false}
                                            onToggleLiquidityHeatmap={() => toggleChartLayer('liquidityHeatmap')}
                                            liquidityDensityMode="FOCUSED"
                                            onToggleLiquidityDensityMode={() => undefined}
                                            liquidityOpacityPct={50}
                                            onChangeLiquidityOpacityPct={() => undefined}
                                            showAvwap={chartLayers.avwap}
                                            onToggleAvwap={() => toggleChartLayer('avwap')}
                                            showTradingSessions={chartLayers.sessions !== false}
                                            onToggleTradingSessions={() => toggleChartLayer('sessions')}
                                            showSessionHighLowLines={showSessionHighLowLines}
                                            onToggleSessionHighLowLines={() => setShowSessionHighLowLines((v) => !v)}
                                            showSessionOpeningRange={showSessionOpeningRange}
                                            onToggleSessionOpeningRange={() => setShowSessionOpeningRange((v) => !v)}
                                            onSelectDrawingTool={(tool) => setActiveTool(tool as ChartTool)}
                                            onClearDrawings={() => setActiveTool('cursor')}
                                            onResetAllDefaults={resetWorkspaceUi}
                                        />
                                        <MarketStructureChart
                                            data={effectiveOptionsData}
                                            marketFeed={marketFeed}
                                            liquidityFeed={liquidityFeed}
                                            activeTool={activeTool}
                                            keepDrawing={keepDrawing}
                                            timeframe={timeframe}
                                            replayActive={replayActive}
                                            onActiveToolChange={setActiveTool}
                                            selectedDrawing={selectedDrawing}
                                            onSelectedDrawingChange={setSelectedDrawing}
                                            onRegisterPositionUpdater={handleRegisterPositionUpdater}
                                            riskSettings={riskSettings}
                                            trueFlowSnapshot={activeTrueFlow}
                                            aggregateTradeFeed={aggregateTradeFeed}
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
                                    </div>
                                </div>

                                {/* Right Collapsible Risk & Position Sizing Drawer */}
                                {riskDrawerOpen && (
                                    <aside
                                        data-testid="risk-drawer-panel"
                                        className="fixed right-0 top-10 bottom-7 z-40 flex w-[348px] max-w-[95vw] lg:static lg:z-auto shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden transition-all duration-200 shadow-2xl lg:shadow-none"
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
                                )}

                                {/* Right Collapsible $10k Prop-Firm Order Ticket */}
                                {orderTicketOpen && (
                                    <aside
                                        data-testid="simulator-order-aside"
                                        className="fixed right-0 top-10 bottom-7 z-40 flex w-[348px] max-w-[95vw] lg:static lg:z-auto shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-y-auto shadow-2xl lg:shadow-none"
                                    >
                                        <SimulatorOrderTicket
                                            marketPrice={displayedSpot}
                                            timeframe={timeframe}
                                            selectedDrawing={selectedDrawing}
                                            onClose={() => setOrderTicketOpen(false)}
                                        />
                                    </aside>
                                )}

                                {/* Right Collapsible Jev Trading Analysis Assistant & Paper Risk Dock */}
                                {jevDrawerOpen && isDesktop && (
                                    <JevAssistantInspector
                                        data={effectiveOptionsData}
                                        marketFeed={marketFeed}
                                        trueFlowSnapshot={activeTrueFlow}
                                        netDrift={netDrift.data}
                                        dteFilter={dteFilter}
                                        dataMode={dataMode}
                                        onClose={() => setJevDrawerOpen(false)}
                                    />
                                )}
                            </div>

                            {/* Bottom Collapsible Prop-Firm Simulator Execution Drawer */}
                            <TradingBottomDrawer
                                marketPrice={displayedSpot}
                                open={tradingBottomOpen}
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

                {/* Data Integrity Strip */}
                <DataIntegrityStrip domains={integrityDomains} />

                {/* Footer Status Bar */}
                <footer className="flex h-7 shrink-0 items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[9px] font-mono text-[var(--text-secondary)]">
                    <div className="flex min-w-0 items-center gap-4">
                        <span className="font-bold text-[#E06379]">NO LIVE EXECUTION</span>
                        <span className="hidden items-center gap-1 sm:flex">
                            <span className={cn('size-1.5 rounded-full', binanceState === 'LIVE' ? 'bg-[#2CC7A0]' : binanceState === 'DEMO' ? 'bg-[#E6B450]' : 'bg-[#5C697A]')} />
                            Candles {binanceState.toLowerCase()}
                        </span>
                        <span className="hidden items-center gap-1 md:flex">
                            <span className={cn('size-1.5 rounded-full', deribitState === 'LIVE' ? 'bg-[#2CC7A0]' : deribitState === 'DEMO' ? 'bg-[#E6B450]' : 'bg-[#5C697A]')} />
                            Options {deribitState.toLowerCase()}
                        </span>
                        <span className="hidden items-center gap-1 lg:flex" data-testid="footer-tape-status">
                            <span className={cn(
                                'size-1.5 rounded-full',
                                dataMode === 'LIVE' && aggregateTradeFeed.capability === 'ENABLED' && aggregateTradeFeed.coverage.sequenceState === 'LIVE' && aggregateTradeFeed.stats.acceptedCount > 0
                                    ? 'bg-[#2CC7A0]'
                                    : dataMode === 'LIVE' && aggregateTradeFeed.capability === 'ENABLED'
                                        ? 'bg-[#39A9F5]'
                                        : 'bg-[#5C697A]',
                            )} />
                            {dataMode === 'LIVE' && aggregateTradeFeed.capability === 'ENABLED' && aggregateTradeFeed.stats.acceptedCount > 0
                                ? `Tape ${aggregateTradeFeed.coverage.sequenceState.toLowerCase()} (${aggregateTradeFeed.stats.acceptedCount.toLocaleString()})`
                                : dataMode === 'LIVE' && aggregateTradeFeed.capability === 'ENABLED' && aggregateTradeFeed.coverage.sequenceState === 'BUFFERING'
                                    ? 'Tape buffering'
                                    : 'Tape unavailable'}
                        </span>
                    </div>
                    <div className="flex items-center gap-3">
                        <a href="/project-control" className="text-[#8390A0] hover:text-[#D8DEE8]">PROJECT CONTROL</a>
                        <UtcClock />
                        <span className="hidden lg:inline">Latency {marketFeed.latencyMs === null ? '—' : `${marketFeed.latencyMs} ms`}</span>
                        <button type="button" onClick={saveLayout} className="hover:text-[#D8DEE8] transition-colors">SAVE LAYOUT</button>
                        {savedAt && <span className="hidden text-[#2CC7A0] xl:inline">Saved {savedAt}</span>}
                        <button
                            type="button"
                            onClick={() => setDataMode(dataMode === 'DEMO' ? 'LIVE' : 'DEMO')}
                            className={cn('font-bold transition-colors', dataMode === 'DEMO' ? 'text-[#E6B450]' : 'text-[#2CC7A0]')}
                        >
                            ● {dataMode}
                        </button>
                        <CircleHelp className="size-3 text-[#5C697A]" />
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
