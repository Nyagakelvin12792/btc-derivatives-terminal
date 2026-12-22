'use client';
import { syncCrosshair } from '../../lib/chart-coordination/sync-crosshair';
import {matchesCandle} from '../../lib/orderflow/desk-metrics';
import { createPortal } from 'react-dom';
import { IndicatorShelf, studyNames, type StudyKey } from './IndicatorShelf';
import type { FlowControls } from './FlowLayers';
import FlowResearch from './FlowResearch';
import {FlowDesk,useDesk} from './FlowDesk';
import {PriorLabels} from './Momentum';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
    CandlestickSeries,
    ColorType,
    createChart,
    createSeriesMarkers,
    CrosshairMode,
    HistogramSeries,
    LineSeries,
    LineStyle,
    LineType,
    type IChartApi,
    type IPriceLine,
    type ISeriesApi,
    type ISeriesMarkersPluginApi,
    type LogicalRange,
    type SeriesMarker,
    type Time,
} from 'lightweight-charts';
import { getChartThemeColors } from './terminal-theme';
import TpoAndDeltaProfileCanvas, { type TpoAndDeltaHandle } from './TpoAndDeltaProfileCanvas';
import DeltaProfileCanvas, { type DeltaProfileHandle } from './DeltaProfileCanvas';
import { JumpToLatestIcon } from '../icons/TerminalIcons';
import { computeMultiBandAvwapFromPrefixSums } from '../../lib/indicators/avwap-prefix-sums';
import {
    buildIvWallSnapshotFromContract,
    type HistoricalDvolPoint,
    type IvWallHistoricalAnalysisV1,
    type IvWallShiftEventV1,
    type IvWallSnapshotV1,
} from '../../lib/options/iv-walls';
import {
    calculateBarApproximatedVolumeProfile,
    calculateDeltaProfile,
    calculateDevelopingVolumeProfile,
    calculateVolumeProfileLevels as computeProfileLevels,
} from '../../lib/indicators/volume-profile';
import {
    calculateCompleteTpoProfiles,
    calculateFixedRangeTpoProfile,
    type TpoBarInput,
} from '../../lib/indicators/tpo-profile';
import {
    captureChartScaleSnapshot,
    clearPersistedChartScale,
    computeRestoredLogicalRange,
    loadPersistedChartScale,
    savePersistedChartScale,
} from '../../lib/chart-coordination/chart-scale-persistence';
import { Copy, Eye, EyeOff, Lock, Move, Settings, Trash2, TrendingUp, Type as TypeIcon, Undo2, Unlock, X } from 'lucide-react';
import { publishGammaRegimeHud, publishOhlcHud } from '../../lib/workspace/hover-bus';
import {
    applyStudyTemplate,
    cloneStudyForDuplicate,
    deleteStudyTemplate,
    listStudyTemplates,
    reorderStudyByStep,
    resolveStudyKind,
    saveStudyTemplate,
    type StudyTemplateRecord,
} from '../../lib/workspace/study-templates';
import type { TerrainDataContractV2 } from '../../lib/terrain/types';
import {auctionWindow,sessions as auctionSessions} from '../../lib/indicators/auction-window';
import DriftWindow from './DriftWindow';
import RightNetDriftSidebar from './RightNetDriftSidebar';
import IndicatorSettingsModal from './IndicatorSettingsModal';
import {confirmedOrigins,reorder} from './workspace-grid';
import ComparisonChart, {type TileLine,type TileProjection} from './ComparisonChart';
import { buildCvdBars, buildDeltaHistogram, selectLiquidityLevels, type CvdAnchor } from '../../lib/binance/analytics';
import { useBinanceMarketFeed, type BinanceMarketFeed } from '../../lib/binance/use-market-feed';
import { buildPreviousExtremes, attachHistoricalReferences } from '../../lib/amt/previous-extremes';
import { buildJevOptionsContext } from '../../lib/amt/jev-options-context';
import { useJevClock } from '../../lib/amt/use-jev-clock';
import { useJevLevelStore } from '../../lib/amt/jev-level-store';
import { anchoredProfileBounds, hasAnchoredCoverage, utcDayOpen } from '../../lib/amt/study-basis';
import type { BinanceMarketBar } from '../../lib/binance/types';
import type { ClassifiedTradeV1 } from '../../lib/orderflow/contracts';
import type { ReplayPrecisionMode } from '../../lib/replay/historical-replay-engine';
import type { BinanceLiquidityHeatmapFeed } from '../../lib/binance/use-liquidity-heatmap';
import type { BinanceAggregateTradeFeed } from '../../lib/orderflow/use-aggregate-trade-capture';
import { useAmtAnalyzer } from '../../lib/amt/use-amt-analyzer';
import type { AmtLevelInput } from '../../lib/amt/amt-visit-analyzer';
import { OrderDraftOverlay, type OrderDraft } from './OrderDraftOverlay';
import { candleSamples } from './chart-reactions';
import AmtAnalyzerLane from './AmtAnalyzerLane';
import type { TrueFlowSnapshotV1 } from '../../lib/orderflow/true-flow-contracts';
import type { NetDriftSummaryV1 } from '../../lib/options/net-drift';
import { isCvdBar, projectCapturedCvdToChartTimes, type FlowCvdPoint } from './true-cvd-chart-data';
import { useBinanceVolumeProfile } from '../../lib/binance/use-volume-profile';
import { useShallow } from 'zustand/react/shallow';
import { useTerminalStore, useUx21Store, type CoordinateRangeUpdater } from '../../lib/dashboard/store';
import { cn } from '../../lib/ui/cn';
import {
    calculateVolumeProfileLevels,
    createDemoAvwapBands,
    createDemoCvd,
    createDemoMarketBars,
    createDemoVolumeProfile,
    type DemoMarketBar,
} from '../../lib/ui/market-fixtures';
import { buildAvwapPrefixSums } from '../../lib/indicators/avwap-prefix-sums';
import {
    loadPersistedAvwapSettings,
    savePersistedAvwapSettings,
    DEFAULT_AVWAP_SETTINGS,
    type AvwapSettings,
    type AvwapAnchorMode,
    type AvwapPriceSource,
} from '../../lib/indicators/avwap-settings';
import {
    avwapReducer,
    findNearestBarIndexByTime,
    loadPersistedAvwapAnchor,
    savePersistedAvwapAnchor,
    type AvwapAnchorConfig,
} from '../../lib/indicators/avwap-state-machine';
import { TIMEFRAME_SECONDS, type ChartTimeframe, type ChartTool } from './types';
import ChartDrawingLayer from './ChartDrawingLayer';
import ChartSimulatorPositionsOverlay, { type ChartSimulatorPositionsHandle } from './ChartSimulatorPositionsOverlay';
import BracketConfirmDialog, { type BracketAmendmentProposal } from './BracketConfirmDialog';
import BarCloseCountdownBadge from './BarCloseCountdownBadge';
import LiquidityHeatmapOverlay, {
    projectLiquidityHeatmapFrames,
    type LiquidityHeatmapCell,
} from './LiquidityHeatmapOverlay';
import CandleFootprintCanvasOverlay, {
    projectFootprintBarsToChart,
    type ProjectedCandleFootprintBar,
    type ProjectedTradeVpLayout,
} from './CandleFootprintCanvasOverlay';
import LeftFootprintExecutionPane from './LeftFootprintExecutionPane';
import { resolveRightEdgeLabels, type RightEdgeLevelInput } from '../../lib/market-structure/label-layout';
import {
    computeIndependentRankings,
    contractsFromLabFactors,
    selectWallLevels,
} from '../../lib/options/options-lab';
import type { OverlayDensityMode, PriceScaleFitMode } from '../../lib/ui/design-tokens';
import FixedRangeVolumeProfileCanvas, { type FixedRangeVolumeProfileHandle } from './FixedRangeVolumeProfileCanvas';
import TradingSessionsOverlay, { type TradingSessionsOverlayHandle } from './TradingSessionsOverlay';
import { calculateLuxSessions, calculateTradingSessions } from '../../lib/orderflow/trading-sessions';
import ChartStudyLegend from './ChartStudyLegend';
import RightScaleAmtDeltaStrip, { type RightScaleAmtDeltaStripHandle } from './RightScaleAmtDeltaStrip';
import { calculateAmtDeltaTape, type AmtDeltaTapeResult } from '../../lib/indicators/amt-delta-tape';
import {
    buildDeduplicatedAoiLevels,
    detectAoiOrderflowSignals,
} from '../../lib/indicators/aoi-orderflow-signals';
import TerminalChartLoader from './TerminalChartLoader';
import type { FootprintZoomLevel } from './FootprintChartOverlay';
import type { LiquidityDensityMode } from '../../lib/binance/liquidity-surface-contracts';
import {
    applyDrawingDrag,
    cloneDrawing,
    createDefaultRectangleSettings,
    createDefaultTextSettings,
    createDrawing,
    createPositionDrawing,
    drawingInvalidated,
    drawingLabel,
    drawingsEqual,
    duplicateDrawing,
    EMPTY_HISTORY,
    isPositionType,
    logicalIndexToTime,
    nudgeDrawing,
    projectDrawing,
    pushHistory,
    redoHistory,
    sanitizePersistedDrawings,
    timeToLogicalIndex,
    undoHistory,
    POSITION_DEFAULT_EXTENT_BARS,
    type ChartProjector,
    type DrawingDragTarget,
    type DrawingHistory,
    type DrawingLineStyle,
    type DrawingObject,
    type DrawingPoint,
    type DrawingType,
    type DrawingView,
    type FibonacciLevelSetting,
    type FibonacciSettings,
    type PositionPrices,
    type RectangleSettings,
    type TextSettings,
} from './drawing-model';
import {
    evaluatePositionRiskForDrawing,
    readPersistedRiskSettings,
    type PositionRiskSettings,
} from './RiskTerminal';
import type { PositionRiskResult } from '../../lib/quant/position-risk';
import LowerStudyDock from './LowerStudyDock';
import LowerStudyPane, {
    clampStudyPaneHeight,
    readPersistedStudyPaneHeight,
    STUDY_PANE_DEFAULT_HEIGHT,
    STUDY_PANE_MAX_HEIGHT,
    writePersistedStudyPaneHeight,
    type CvdAnchorOption,
    type CvdSourceMode,
} from './LowerStudyPane';
import {
    loadPersistedStudySettings,
    savePersistedStudySettings,
    type LowerStudySettings,
} from './study-pane-settings';
import { getVenueDisplayLabel } from '../../lib/binance/types';
import { computeAvailableRiskAndSize } from '../../lib/simulator/prop-firm-engine';
import { usePropSimulatorStore } from '../../lib/simulator/use-prop-simulator-store';

// During a pan update the small SVG subtree without rebuilding the workspace.
function PanDrawings({stream,cutoff,views,...props}:React.ComponentProps<typeof ChartDrawingLayer>&{
    stream:React.MutableRefObject<((v:DrawingView[])=>void)|null>;cutoff:number;
}){
    const [frame,setFrame]=useState<{base:DrawingView[];items:DrawingView[]}|null>(null);
    React.useLayoutEffect(()=>{
        stream.current=items=>setFrame({base:views,items});
        return ()=>{stream.current=null};
    },[stream,views]);
    const current=frame?.base===views?frame.items:views;
    return <ChartDrawingLayer {...props} views={Number.isFinite(cutoff)?current.filter(v=>v.drawing.points.every(p=>p.time*1000<=cutoff)):current}/>;
}

type PriceSeries = ISeriesApi<'Candlestick'>;
type LineSeriesApi = ISeriesApi<'Line'>;
type HistogramSeriesApi = ISeriesApi<'Histogram'>;

const EMPTY_DEMO_BARS: DemoMarketBar[] = [];

function studyHexToRgba(hex: string, alpha: number): string {
    const clean = hex.replace('#', '').trim();
    const clampedAlpha = Math.max(0.1, Math.min(1, alpha));
    if (clean.length === 3) {
        const r = Number.parseInt(clean[0] + clean[0], 16);
        const g = Number.parseInt(clean[1] + clean[1], 16);
        const b = Number.parseInt(clean[2] + clean[2], 16);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
            return `rgba(${r}, ${g}, ${b}, ${clampedAlpha.toFixed(2)})`;
        }
    }
    if (clean.length === 6) {
        const r = Number.parseInt(clean.slice(0, 2), 16);
        const g = Number.parseInt(clean.slice(2, 4), 16);
        const b = Number.parseInt(clean.slice(4, 6), 16);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
            return `rgba(${r}, ${g}, ${b}, ${clampedAlpha.toFixed(2)})`;
        }
    }
    return `rgba(39, 211, 170, ${clampedAlpha.toFixed(2)})`;
}

interface ProfileRange {
    startTime: number;
    endTime: number;
}

interface MarketStructureChartProps {
    replayFootprintSnapshot?: TrueFlowSnapshotV1 | null;
    flowControls?: FlowControls;
    shelfHost?: HTMLElement | null;
    closeShelf?: () => void;
    zoomHost?: HTMLElement | null;
    data: TerrainDataContractV2;
    marketFeed: BinanceMarketFeed;
    liquidityFeed: BinanceLiquidityHeatmapFeed;
    aggregateTradeFeed?: BinanceAggregateTradeFeed;
    observationTradeFeed?: BinanceAggregateTradeFeed;
    activeTool: ChartTool;
    keepDrawing?: boolean;
    timeframe: ChartTimeframe;
    replayActive: boolean;
    replayBars?: BinanceMarketBar[];
    replayTrades?: ClassifiedTradeV1[];
    replayCursorMs?: number;
    replaySessionId?: string;
    replayPrecisionMode?: ReplayPrecisionMode;
    replayPickStartBarMode?: boolean;
    replayLoading?: boolean;
    replayCoverageSummary?: string;
    onPickReplayStartBar?: (timestampMs: number) => void;
    onActiveToolChange: (tool: ChartTool) => void;
    onOpenAmtGuide?: () => void;
    onSimulatedTradePlaced?: (tab: 'POSITIONS' | 'ORDERS') => void;
    selectedDrawing?: DrawingObject | null;
    orderDraft?: OrderDraft | null;
    onSelectedDrawingChange?: (drawing: DrawingObject | null) => void;
    onRegisterPositionUpdater?: (updater: ((prices: PositionPrices, drawingId?: string) => void) | null) => void;
    riskSettings?: PositionRiskSettings;
    trueFlowSnapshot?: TrueFlowSnapshotV1 | null;
    netDrift?: NetDriftSummaryV1 | null;
    netDriftLoading?: boolean;
    priceScaleFit?: PriceScaleFitMode;
    overlayDensity?: OverlayDensityMode;
    showSessionHighLowLines?: boolean;
    showSessionOpeningRange?: boolean;
    valuationPrice?: number;
    hideChartTools?: boolean;
    showBarCloseCountdown?: boolean;
}

interface OverlayLevel {
    price: number;
    y: number;
}

interface OverlayLayout {
    width: number;
    height: number;
    flipY: number;
    callY: number | null;
    putY: number | null;
    maxPainY: number | null;
    anchorX: number | null;
    anchorY: number | null;
    profileLeftX: number | null;
    profileRightX: number | null;
    deltaLeftX: number | null;
    deltaRightX: number | null;
    tpoLeftX: number | null;
    tpoRightX: number | null;
    secondaryRows: Array<OverlayLevel & { dte: number }>;
    vahY: number | null;
    pocY: number | null;
    valY: number | null;
    heatmapCells: LiquidityHeatmapCell[];
    footprintBars: ProjectedCandleFootprintBar[];
    tradeVpLayout: ProjectedTradeVpLayout | null;
}

interface DrawingDragState {
    copied?: boolean;
    drawingId: string;
    target: DrawingDragTarget;
    clientX:number;clientY:number;
    startPoint: DrawingPoint;
    startIndex: number;
    original: DrawingObject;
}

export function constrainToolbarPosition(
    anchor: { x: number; y: number },
    bounds: { width: number; height: number },
): { left: number; top: number } {
    const minLeft = 96;
    const maxLeft = Math.max(minLeft, bounds.width - 96);
    const minTop = 44;
    const maxTop = Math.max(minTop, bounds.height - 44);
    return {
        left: Math.round(Math.max(minLeft, Math.min(maxLeft, anchor.x))),
        top: Math.round(Math.max(minTop, Math.min(maxTop, anchor.y - 40))),
    };
}

const chartOptions = {
    autoSize: true,
    layout: {
        background: { type: ColorType.Solid, color: '#080d14' },
        textColor: '#8a97aa',
        fontFamily: '"IBM Plex Mono", ui-monospace, monospace',
        fontSize: 12,
        attributionLogo: false,
    },
    grid: {
        vertLines: { color: 'rgba(55, 70, 91, 0.22)' },
        horzLines: { color: 'rgba(55, 70, 91, 0.22)' },
    },
    crosshair: { mode: CrosshairMode.Normal },
    rightPriceScale: { borderColor: '#263346', scaleMargins: { top: 0.08, bottom: 0.08 } },
    timeScale: { borderColor: '#263346', timeVisible: true, secondsVisible: false, rightOffset: 24 },
    handleScroll: true,
    handleScale: true,
};
const INITIAL_VISIBLE_BAR_COUNT = 180;

function showRecentBars(chart: IChartApi, barCount: number) {
    chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, barCount - INITIAL_VISIBLE_BAR_COUNT),
        to: Math.max(1, barCount - 1) + 5,
    });
}

function nearestBarIndex(bars: DemoMarketBar[], time: number): number {
    if (!bars.length) return 0;
    let low = 0;
    let high = bars.length - 1;
    while (low <= high) {
        const middle = Math.floor((low + high) / 2);
        const candidate = Number(bars[middle].time);
        if (candidate === time) return middle;
        if (candidate < time) low = middle + 1;
        else high = middle - 1;
    }
    if (low >= bars.length) return bars.length - 1;
    if (high < 0) return 0;
    return Math.abs(Number(bars[low].time) - time) < Math.abs(Number(bars[high].time) - time) ? low : high;
}

function findByTime<T extends { time: unknown }>(arr: readonly T[], targetSec: number): T | undefined {
    let low = 0;
    let high = arr.length - 1;
    while (low <= high) {
        const mid = (low + high) >> 1;
        const t = Number(arr[mid].time);
        if (t === targetSec) return arr[mid];
        if (t < targetSec) low = mid + 1;
        else high = mid - 1;
    }
    return undefined;
}

function money(value: number) {
    return `$${Math.round(value).toLocaleString()}`;
}

function numeric(value: unknown, fallback?: number): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function levelStrike(value: unknown): number | undefined {
    if (typeof value === 'number') return numeric(value);
    if (value && typeof value === 'object') return numeric((value as { strike?: unknown }).strike);
    return undefined;
}

export default function MarketStructureChart({
    shelfHost, closeShelf, zoomHost, flowControls, replayFootprintSnapshot,
    data,
    marketFeed,
    liquidityFeed,
    aggregateTradeFeed,
    observationTradeFeed,
    activeTool,
    keepDrawing = false,
    timeframe,
    replayActive,
    replayBars,
    replayTrades,
    replayCursorMs,
    replaySessionId,
    replayPrecisionMode = 'BAR_ONLY',
    replayPickStartBarMode = false,
    replayLoading = false,
    replayCoverageSummary,
    onPickReplayStartBar,
    onActiveToolChange,
    onOpenAmtGuide,
    onSimulatedTradePlaced,
    orderDraft,
    onSelectedDrawingChange,
    onRegisterPositionUpdater,
    riskSettings: propRiskSettings,
    trueFlowSnapshot,
    netDrift = null,
    netDriftLoading = false,
    priceScaleFit = 'CANDLE_FIT',
    overlayDensity = 'STANDARD',
    showSessionHighLowLines = false,
    showSessionOpeningRange = false,
    valuationPrice,
    hideChartTools = false,
    showBarCloseCountdown = true,
}: MarketStructureChartProps) {
    const [inspectPrint, requestPrint] = useState<{ time: number } | null>(null);
    const [pendingDrawingEdit, setPendingDrawingEdit] = useState<{
        proposal: BracketAmendmentProposal;
        previousDrawing: DrawingObject;
    } | null>(null);
    const workspaceContainerRef = useRef<HTMLDivElement>(null);
    const chartHostRef = useRef<HTMLDivElement>(null);
    const chartSurfaceRef = useRef<HTMLDivElement>(null);
    const orderFlowPaneRef = useRef<HTMLDivElement>(null);
    const cvdHostRef = useRef<HTMLDivElement>(null);
    const deltaHostRef = useRef<HTMLDivElement>(null);
    const priceChartRef = useRef<IChartApi | null>(null);
    const cvdChartRef = useRef<IChartApi | null>(null);
    const deltaChartRef = useRef<IChartApi | null>(null);
    const priceSeriesRef = useRef<PriceSeries | null>(null);
    const boundsSeriesRef = useRef<LineSeriesApi | null>(null);
    const cvdSeriesRef = useRef<PriceSeries | null>(null);
    const deltaSeriesRef = useRef<HistogramSeriesApi | null>(null);
    const avwapSeriesRef = useRef<LineSeriesApi | null>(null);
    const upperBandSeriesRef = useRef<LineSeriesApi | null>(null);
    const lowerBandSeriesRef = useRef<LineSeriesApi | null>(null);
    const upperBand2SeriesRef = useRef<LineSeriesApi | null>(null);
    const lowerBand2SeriesRef = useRef<LineSeriesApi | null>(null);
    const upperBand3SeriesRef = useRef<LineSeriesApi | null>(null);
    const lowerBand3SeriesRef = useRef<LineSeriesApi | null>(null);
    const histCallWallSeriesRef = useRef<LineSeriesApi | null>(null);
    const histPutWallSeriesRef = useRef<LineSeriesApi | null>(null);
    const dvolUpperSeriesRef = useRef<LineSeriesApi | null>(null);
    const dvolLowerSeriesRef = useRef<LineSeriesApi | null>(null);
    const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
    const chartHostRectRef = useRef<{ left: number; top: number; width: number; height: number }>({
        left: 0, top: 0, width: 800, height: 460,
    });
    const workspaceRectRef = useRef<{ left: number; top: number; width: number; height: number }>({
        left: 0, top: 0, width: 1000, height: 600,
    });
    const vpCanvasRef = useRef<FixedRangeVolumeProfileHandle | null>(null);
    const deltaCanvasRef = useRef<DeltaProfileHandle | null>(null);
    const tpoDeltaCanvasRef = useRef<TpoAndDeltaHandle | null>(null);
    const sessionsCanvasRef = useRef<TradingSessionsOverlayHandle | null>(null);
    const amtStripRef = useRef<RightScaleAmtDeltaStripHandle | null>(null);
    const simPositionsOverlayRef = useRef<ChartSimulatorPositionsHandle | null>(null);
    const amtDataRef = useRef<AmtDeltaTapeResult | null>(null);
    const initialZoomRevealDoneRef = useRef<boolean>(false);
    const zoomAnimRafRef = useRef<number | null>(null);
    const gammaTopRef = useRef<HTMLDivElement | null>(null);
    const gammaBottomRef = useRef<HTMLDivElement | null>(null);
    const callWallBannerRef = useRef<HTMLDivElement | null>(null);
    const putWallBannerRef = useRef<HTMLDivElement | null>(null);
    const maxPainBannerRef = useRef<HTMLDivElement | null>(null);
    const avwapAnchorRef = useRef<HTMLDivElement | null>(null);
    const vpHandlesBoxRef = useRef<HTMLDivElement | null>(null);
    const deltaHandlesBoxRef = useRef<HTMLDivElement | null>(null);
    const tpoHandlesBoxRef = useRef<HTMLDivElement | null>(null);
    const ivOhlcSummaryRef = useRef<string | null>(null);
    const crosshairHoveringRef = useRef<boolean>(false);
    const imperativeRafRef = useRef<number | null>(null);
    const wheelSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const showLeftExecutionPaneRef = useRef<boolean>(false);
    const isManualPriceScaleRef = useRef<boolean>(false);
    const isAwayFromLatestRef = useRef<boolean>(false);
    const firstBarTimeRef = useRef<number>(0);
    const lastBarTimeRef = useRef<number>(0);
    const userInteractedScaleRef = useRef<boolean>(false);
    const scaleContextKeyRef = useRef<string>('LIVE:1H');
    const committedScaleKeyRef = useRef<string>('');
    const committedBarsRef = useRef<DemoMarketBar[]>([]);
    const committedReplayRef = useRef<boolean>(replayActive);
    const persistScaleRef = useRef<() => void>(() => undefined);
    const latestPaintDataRef = useRef<{
        bars: DemoMarketBar[];
        gammaFlip: number;
        callWall: number;
        putWall: number;
        maxPain: number;
        anchorIndex: number;
        profileStartIndex: number;
        profileEndIndex: number;
        extendLeft: boolean;
        extendRight: boolean;
        deltaStartIndex: number;
        deltaEndIndex: number;
        deltaExtendLeft: boolean;
        deltaExtendRight: boolean;
        tpoStartIndex: number;
        tpoEndIndex: number;
        tpoExtendLeft: boolean;
        tpoExtendRight: boolean;
    }>({
        bars: [],
        gammaFlip: 0,
        callWall: 0,
        putWall: 0,
        maxPain: 0,
        anchorIndex: 0,
        profileStartIndex: 0,
        profileEndIndex: 0,
        extendLeft: false,
        extendRight: false,
        deltaStartIndex: 0,
        deltaEndIndex: 0,
        deltaExtendLeft: false,
        deltaExtendRight: false,
        tpoStartIndex: 0,
        tpoEndIndex: 0,
        tpoExtendLeft: false,
        tpoExtendRight: false,
    });
    const priceLinesRef = useRef<IPriceLine[]>([]);
    const profileRef = useRef<ReturnType<typeof createDemoVolumeProfile>>([]);
    const barsRef = useRef<DemoMarketBar[]>([]);
    const barTimesRef = useRef<number[]>([]);
    const committedBarTimesRef = useRef<number[]>([]);
    const committedTimeframeRef = useRef<ChartTimeframe>(timeframe);
    const timeframeRef = useRef<ChartTimeframe>(timeframe);
    timeframeRef.current = timeframe;
    const cvdBarsRef = useRef<FlowCvdPoint[]>([]);
    const deltaBarsRef = useRef<Array<{ time: DemoMarketBar['time']; value: number }>>([]);
    const updateOverlayRef = useRef<() => void>(() => undefined);
    const paintImperativeRef = useRef<() => void>(() => undefined);
    const overlayFrameRef = useRef<number | null>(null);
    const isDraggingChartRef = useRef(false);
    const chartContextRef = useRef('');
    const previousBarCountRef = useRef(0);
    const previousCvdCountRef = useRef(0);
    const previousDeltaCountRef = useRef(0);
    const prevBoundsRef = useRef<{ low: number; high: number; len: number; first: number; last: number } | null>(null);
    const prevAvwapSigRef = useRef('');
    const prevAvwapLenRef = useRef(0);
    const prevCvdContextRef = useRef<{ sig: string; len: number; first: number; last: number }>({ sig: '', len: 0, first: 0, last: 0 });
    const prevDeltaContextRef = useRef<{ sig: string; len: number; first: number; last: number }>({ sig: '', len: 0, first: 0, last: 0 });
    const barTimesCacheRef = useRef<{ len: number; first: number; last: number; times: number[] }>({ len: 0, first: 0, last: 0, times: [] });
    const cvdCacheRef = useRef<{ sig: string; first: number; last: number; len: number; data: FlowCvdPoint[] } | null>(null);
    const deltaCacheRef = useRef<{ sig: string; first: number; last: number; len: number; data: Array<{ time: DemoMarketBar['time']; value: number; color: string }> } | null>(null);
    const chartGenerationRef = useRef(0);
    const rangeSyncRef = useRef(false);
    const crosshairSyncRef = useRef(false);
    const lowerPaneHoverActiveRef = useRef(false);
    const lastKnownLogicalRangeRef = useRef<LogicalRange | null>(null);
    const updateCvdResetMarkersRef = useRef<() => void>(() => undefined);
    const [overlayLayout, setOverlayLayout] = useState<OverlayLayout>({
        width: 800, height: 460, flipY: 230, callY: null, putY: null, maxPainY: null, anchorX: null, anchorY: null,
        profileLeftX: null, profileRightX: null, deltaLeftX: null, deltaRightX: null, tpoLeftX: null, tpoRightX: null,
        secondaryRows: [], vahY: null, pocY: null, valY: null, heatmapCells: [],
        footprintBars: [], tradeVpLayout: null,
    });
    const [studyPaneHeight, setStudyPaneHeight] = useState<number>(() => readPersistedStudyPaneHeight());
    const [deltaApproachMode, setDeltaApproachMode] = useState<'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD'>('FREE_HOLD');
    const [tpoApproachMode, setTpoApproachMode] = useState<'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD'>('DAILY');
    const [isAwayFromLatest, setIsAwayFromLatest] = useState<boolean>(false);
    const [avwapConfig, setAvwapConfig] = useState<AvwapAnchorConfig>(() => {
        const persisted = loadPersistedAvwapAnchor();
        return {
            anchorTime: persisted?.anchorTime ?? 0,
            isManual: persisted?.isManual ?? false,
            interactionState: 'IDLE',
            provisionalTime: null,
        };
    });
    const [onChartFootprintZoom, setOnChartFootprintZoom] = useState<'AUTO' | FootprintZoomLevel>('AUTO');
    const [tradeVpPlacement, setTradeVpPlacement] = useState<'LEFT' | 'RIGHT'>('RIGHT');
    const [onChartFlowOpacity, setOnChartFlowOpacity] = useState(85);
    const [syncedHoverPrice, setSyncedHoverPrice] = useState<number | null>(null);
    const [syncedHoverTime, setSyncedHoverTime] = useState<number | null>(null);
    const driftPointerTime = useRef<((x:number)=>number|null) | null>(null);
    const [sharedCrosshairTimeSec, setSharedCrosshairTimeSec] = useState<number | null>(null);
    const [crosshairFromLowerPane, setCrosshairFromLowerPane] = useState<boolean>(false);
    const [visibleTimeBounds, setVisibleTimeBounds] = useState<{ fromSec: number; toSec: number } | null>(null);
    const [workspaceHeight, setWorkspaceHeight] = useState<number>(640);
    const [hiddenPanes, setHiddenPanes] = useState<Record<string,boolean>>({});
    const [studyMaximized, setStudyMaximized] = useState<boolean>(false);
    const [studySettings, setStudySettings] = useState<LowerStudySettings>(() => loadPersistedStudySettings());
    const [visibleLogicalRangeState, setVisibleLogicalRangeState] = useState<{ from: number; to: number } | null>(null);
    const [leftPaneWidthPercent, setLeftPaneWidthPercent] = useState<number>(42);
    const [isResizingLeftPane, setIsResizingLeftPane] = useState<boolean>(false);
    const [cvdAnchor, setCvdAnchor] = useState<CvdAnchorOption>(() => loadPersistedStudySettings().cvdAnchor);
    const [cvdSourceMode, setCvdSourceMode] = useState<CvdSourceMode>(() => loadPersistedStudySettings().cvdSourceMode);
    const lowerCrosshairRafRef = useRef<number | null>(null);
    const rangeBoundsRafRef = useRef<number | null>(null);
    const [cvdResetMarkers, setCvdResetMarkers] = useState<Array<{ time: number; x: number }>>([]);
    const [profileQueryRange, setProfileQueryRange] = useState<{ startTimeSeconds: number; endTimeSeconds: number; displayBarSeconds: number } | null>(null);
    const [showAvwapBands, setShowAvwapBands] = useState(true);
    const {
        theme,
        liquidityHeatmapSettings,
        setLiquidityHeatmapSettings,
        ivWallsOnlyMode,
        showHistoricalIvWalls,
        showAoiSignals,
        showTpoProfile,
        setShowTpoProfile,
        showDeltaProfile,
        setShowDeltaProfile,
        showStrategyMarkers,
        strategyMarkers,
        tpoSettings,
        setTpoSettings,
        storeTpoRange,
        setTpoRange,
        tpoActionRequest,
        storeAvwapSettings,
        storeVpSettings,
        setVpSettings,
        storeVpRange,
        setVpRange,
        vpActionRequest,
        deltaSettings,
        setDeltaSettings,
        storeDeltaRange,
        setDeltaRange,
        deltaActionRequest,
        luxSessionsSettings,
        amtDeltaSettings,
        setAmtDeltaSettings,
        setSavedRiskPosition,
        setActiveSettingsModal,
        objectsManagerOpen,
        setObjectsManagerOpen,
        sidePaneWidths,
        setSidePaneWidth,
        optionsWallMetric,
        optionsCallWallCount,
        optionsPutWallCount,
        optionsShowOriginalWall,
    } = useUx21Store(
        useShallow((s) => ({
            theme: s.theme,
            liquidityHeatmapSettings: s.liquidityHeatmapSettings,
            setLiquidityHeatmapSettings: s.setLiquidityHeatmapSettings,
            ivWallsOnlyMode: s.ivWallsOnlyMode,
            showHistoricalIvWalls: s.showHistoricalIvWalls,
            showAoiSignals: s.showAoiSignals,
            showTpoProfile: s.showTpoProfile,
            setShowTpoProfile: s.setShowTpoProfile,
            showDeltaProfile: s.showDeltaProfile,
            setShowDeltaProfile: s.setShowDeltaProfile,
            showStrategyMarkers: s.showStrategyMarkers,
            strategyMarkers: s.strategyMarkers,
            tpoSettings: s.tpoSettings,
            setTpoSettings: s.setTpoSettings,
            storeTpoRange: s.tpoRange,
            setTpoRange: s.setTpoRange,
            tpoActionRequest: s.tpoActionRequest,
            storeAvwapSettings: s.avwapSettings,
            storeVpSettings: s.vpSettings,
            setVpSettings: s.setVpSettings,
            storeVpRange: s.vpRange,
            setVpRange: s.setVpRange,
            vpActionRequest: s.vpActionRequest,
            deltaSettings: s.deltaSettings,
            setDeltaSettings: s.setDeltaSettings,
            storeDeltaRange: s.deltaRange,
            setDeltaRange: s.setDeltaRange,
            deltaActionRequest: s.deltaActionRequest,
            luxSessionsSettings: s.luxSessionsSettings,
            amtDeltaSettings: s.amtDeltaSettings,
            setAmtDeltaSettings: s.setAmtDeltaSettings,
            setSavedRiskPosition: s.setSavedRiskPosition,
            setActiveSettingsModal: s.setActiveSettingsModal,
            objectsManagerOpen: s.objectsManagerOpen,
            setObjectsManagerOpen: s.setObjectsManagerOpen,
            sidePaneWidths: s.sidePaneWidths,
            setSidePaneWidth: s.setSidePaneWidth,
            optionsWallMetric: s.optionsWallMetric,
            optionsCallWallCount: s.optionsCallWallCount,
            optionsPutWallCount: s.optionsPutWallCount,
            optionsShowOriginalWall: s.optionsShowOriginalWall,
        })),
    );
    const range = storeVpRange;
    const setRange = setVpRange;
    const deltaLocalRange = storeDeltaRange;
    const setDeltaLocalRange = setDeltaRange;
    const tpoLocalRange = storeTpoRange;
    const setTpoLocalRange = setTpoRange;
    const [avwapSettings, setAvwapSettings] = useState<AvwapSettings>(() => loadPersistedAvwapSettings());
    const [ivHistory, setIvHistory] = useState<{
        observedWalls: Pick<IvWallSnapshotV1,'timestampMs'|'callIvWall'|'putIvWall'>[];
        reactions: IvWallHistoricalAnalysisV1;
        dvolCorridor?: HistoricalDvolPoint[];
        wallShifts?: IvWallShiftEventV1[];
    } | null>(null);
    const [hasEverHydrated, setHasEverHydrated] = useState(false);
    useEffect(() => {
        setAvwapSettings(storeAvwapSettings);
    }, [storeAvwapSettings]);
    const [isAvwapHovered, setIsAvwapHovered] = useState<boolean>(false);
    const [selectedObject, setSelectedObject] = useState<'VP' | 'DELTA' | 'TPO' | 'AVWAP' | null>(null);
    const [objectLocked, setObjectLocked] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [dragTarget, setDragTarget] = useState<
        'range-start' | 'range-end' | 'range-body' | 'delta-start' | 'delta-end' | 'delta-body' | 'tpo-start' | 'tpo-end' | 'tpo-body' | 'anchor' | null
    >(null);
    const [drawings, setDrawings] = useState<DrawingObject[]>(() => {
        if (typeof window === 'undefined') return [];
        try {
            const raw = window.localStorage.getItem('btc-terminal-drawings-v1');
            return raw ? sanitizePersistedDrawings(JSON.parse(raw)) : [];
        } catch {
            return [];
        }
    });
    const [history, setHistory] = useState<DrawingHistory>(EMPTY_HISTORY);
    const projectTimeRef = useRef<(time:number)=>number|null>(()=>null);
    const panStream=useRef<((v:DrawingView[])=>void)|null>(null);
    const repaintDrawings = useRef<()=>void>(()=>{});
    const [drawingViews, setDrawingViews] = useState<DrawingView[]>([]);
    const [drawingDraft, setDrawingDraft] = useState<DrawingObject | null>(null);
    const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
    const [drawingDrag, setDrawingDrag] = useState<DrawingDragState | null>(null);
    const [lastDeletedDrawing, setLastDeletedDrawing] = useState<DrawingObject | null>(null);
    const [fibSettingsOpen, setFibSettingsOpen] = useState(false);
    const [rectSettingsOpen, setRectSettingsOpen] = useState(false);
    const [textEditorOpen, setTextEditorOpen] = useState(false);
    const [rightGutterPx, setRightGutterPx] = useState(68);
    const [pricePlotWidthPx, setPricePlotWidthPx] = useState<number | null>(null);
    const flowPaint=useRef<(()=>void)|null>(null);
    const [chartViewportVersion, setChartViewportVersion] = useState(0);
    const syncChartPlotMetricsRef = useRef<() => void>(() => {});
    const readChartPlotWidth = useCallback((chart: IChartApi | null): number | null => {
        if (!chart) return null;
        const paneW = chart.paneSize().width;
        if (Number.isFinite(paneW) && paneW > 40) return paneW;
        const tsW = chart.timeScale().width();
        if (Number.isFinite(tsW) && tsW > 40) return tsW;
        const hostW = chartHostRef.current?.clientWidth ?? 0;
        const rightW = chart.priceScale('right').width();
        const fallback = hostW - (Number.isFinite(rightW) ? rightW : 0);
        return Number.isFinite(fallback) && fallback > 40 ? fallback : null;
    }, []);
    const activeDragElementRef = useRef<{ el: Element; pointerId: number } | null>(null);
    const [drawingStatus, setDrawingStatus] = useState('');
    const dragOriginRef = useRef<{ logical: number; start: number; end: number } | null>(null);
    const dragTargetRafRef = useRef<number | null>(null);
    const pendingDragPointerRef = useRef<number | null>(null);
    const pendingHoverRafRef = useRef<number | null>(null);
    const drawingDragRafRef = useRef<number | null>(null);
    const pendingDrawingDragPointRef = useRef<{ clientX: number; clientY: number; shift:boolean } | null>(null);

    useEffect(() => {
        if (drawingDrag || typeof window === 'undefined') return;
        try {
            window.localStorage.setItem('btc-terminal-drawings-v1', JSON.stringify(drawings));
        } catch {
            // ignore
        }
    }, [drawings, drawingDrag]);

    useEffect(() => {
        const found = drawings.find((d) => d.id === selectedDrawingId) ?? null;
        onSelectedDrawingChange?.(found);
        if (!drawingDrag && found && isPositionType(found.type) && found.position) {
            setSavedRiskPosition({
                drawingId: found.id,
                side: found.type === 'long-position' ? 'LONG' : 'SHORT',
                entry: found.position.entry,
                stop: found.position.stop,
                target: found.position.target,
                updatedAtMs: Date.now(),
            });
        }
    }, [drawingDrag, drawings, onSelectedDrawingChange, selectedDrawingId, setSavedRiskPosition]);

    useEffect(() => {
        if (!onRegisterPositionUpdater) return;
        onRegisterPositionUpdater((prices: PositionPrices, drawingId?: string) => {
            const targetId = drawingId ?? selectedDrawingId;
            if (!targetId) return;
            setDrawings((current) => {
                const next = current.map((d) => {
                    if (d.id !== targetId || !isPositionType(d.type) || !d.position) return d;
                    const nextPoints = d.points.map((pt) => ({ ...pt, price: prices.entry }));
                    return {
                        ...d,
                        points: nextPoints,
                        position: { ...prices },
                    };
                });
                if (!drawingsEqual(current, next)) {
                    setHistory((h) => pushHistory(h, current));
                }
                return next;
            });
        });
        return () => onRegisterPositionUpdater(null);
    }, [onRegisterPositionUpdater, selectedDrawingId]);

    const riskSettings = propRiskSettings ?? readPersistedRiskSettings();
    const riskResults = useMemo<Record<string, PositionRiskResult | null>>(() => {
        const map: Record<string, PositionRiskResult | null> = {};
        for (const drawing of drawings) {
            if (isPositionType(drawing.type)) {
                map[drawing.id] = evaluatePositionRiskForDrawing(drawing, riskSettings);
            }
        }
        return map;
    }, [drawings, riskSettings]);

    const updateFibonacciSettings = useCallback((drawingId: string, patch: Partial<FibonacciSettings>) => {
        setDrawings((current) => {
            const next = current.map((d) => {
                if (d.id !== drawingId || !d.fibonacci) return d;
                return {
                    ...d,
                    fibonacci: { ...d.fibonacci, ...patch },
                };
            });
            if (!drawingsEqual(current, next)) {
                setHistory((h) => pushHistory(h, current));
            }
            return next;
        });
    }, []);

    const updateFibonacciLevel = useCallback((drawingId: string, levelIndex: number, patch: Partial<FibonacciLevelSetting>) => {
        setDrawings((current) => {
            const next = current.map((d) => {
                if (d.id !== drawingId || !d.fibonacci) return d;
                const nextLevels = d.fibonacci.levels.map((lvl, idx) => idx === levelIndex ? { ...lvl, ...patch } : lvl);
                return {
                    ...d,
                    fibonacci: { ...d.fibonacci, levels: nextLevels },
                };
            });
            if (!drawingsEqual(current, next)) {
                setHistory((h) => pushHistory(h, current));
            }
            return next;
        });
    }, []);

    const {
        activeWorkspace,
        dataMode,
        marketVenue,
        selectedAmtLevelId,
        setSelectedAmtLevelId,
        chartLayers,
        activeOrderFlowStudy,
        studyPaneOpen,
        dteFilter,
        toggleChartLayer,
        setActiveOrderFlowStudy,
        setStudyPaneOpen,
        vpApproachMode,
        setVpApproachMode,
    } = useTerminalStore(
        useShallow((s) => ({
            activeWorkspace: s.activeWorkspace,
            dataMode: s.dataMode,
            marketVenue: s.marketVenue,
            selectedAmtLevelId: s.selectedAmtLevelId,
            setSelectedAmtLevelId: s.setSelectedAmtLevelId,
            chartLayers: s.chartLayers,
            activeOrderFlowStudy: s.activeOrderFlowStudy,
            studyPaneOpen: s.studyPaneOpen,
            dteFilter: s.dteFilter,
            toggleChartLayer: s.toggleChartLayer,
            setActiveOrderFlowStudy: s.setActiveOrderFlowStudy,
            setStudyPaneOpen: s.setStudyPaneOpen,
            vpApproachMode: s.vpApproachMode,
            setVpApproachMode: s.setVpApproachMode,
        })),
    );

    const handleUpdateStudySettings = useCallback((next: LowerStudySettings) => {
        setStudySettings(next);
        setCvdAnchor(next.cvdAnchor);
        setCvdSourceMode(next.cvdSourceMode);
        savePersistedStudySettings(next);
    }, []);

    type Study=typeof activeOrderFlowStudy;
    const [layout,setLayout]=useState({intervals:{} as Record<number,ChartTimeframe|undefined>,grid:1,replay:true,snap:true,session:"New York" as keyof typeof auctionSessions,time:true,cursor:true,drawings:false,levels:false,stack:[] as Study[],sizes:{} as Record<string,number>});
    const [templateName,setTemplateName]=useState('Default');
    const [loadedLayout,loadLayout]=useState(false);
    const [maxPane,maximize]=useState<Study|null>(null);
    useEffect(()=>{
        try{
            const l=JSON.parse(localStorage.getItem('btc-chart-layout-b1')||'null');
            if(l&&[1,2,4].includes(l.grid)&&Array.isArray(l.stack)&&l.sizes)setLayout(current=>({...current,...l}));
        }catch{}
        loadLayout(true);
    },[]);
    useEffect(()=>{if(loadedLayout)try{localStorage.setItem('btc-chart-layout-b1',JSON.stringify(layout))}catch{setDrawingStatus('Layout storage unavailable')}},[layout,loadedLayout]);
    const paneList=Array.from(new Set([...layout.stack,activeOrderFlowStudy]));
    const shownPanes=maxPane&&paneList.includes(maxPane)?[maxPane]:paneList;
    const paneKey=shownPanes.join(',');
    const handleResizeStudyPane = useCallback((nextHeight: number) => {
        const containerHeight = workspaceContainerRef.current?.clientHeight;
        if (studyMaximized) setStudyMaximized(false);
        const clamped = clampStudyPaneHeight(nextHeight, containerHeight);
        setStudyPaneHeight(clamped);
        writePersistedStudyPaneHeight(clamped);
    }, [studyMaximized]);

    useEffect(() => {
        const el = workspaceContainerRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const measure = () => {
            if (el.clientHeight > 0) setWorkspaceHeight(el.clientHeight);
        };
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        measure();
        return () => ro.disconnect();
    }, []);

    const summary = data.summary as unknown as Record<string, unknown>;
    const keyLevels = (data.keyLevels || {}) as unknown as Record<string, unknown>;
    const liveSpotFallback = numeric(data.spotPrice, numeric(summary.spotPrice, 68_000)) ?? 68_000;
    const spot = replayActive && replayBars && replayBars.length > 0
        ? replayBars[replayBars.length - 1].close
        : liveSpotFallback;
    const demoBars = useMemo(
        () => (dataMode === 'DEMO' ? createDemoMarketBars(spot, 1_200, TIMEFRAME_SECONDS[timeframe]) : []),
        [dataMode, spot, timeframe],
    );
    // Fixed study and confirmation clocks, independent of the displayed candles.
    const hourFeed = useBinanceMarketFeed('1h', dataMode === 'LIVE' && !replayActive && timeframe !== '1H', marketVenue);
    const confirmationFeed = useBinanceMarketFeed('15m', dataMode === 'LIVE' && !replayActive && timeframe !== '15m', marketVenue);
    const observationNowMs = useJevClock();
    const observationAsOfMs = replayActive ? (replayCursorMs ?? 0) : observationNowMs;
    const studyBars = (replayActive ? (replayBars ?? [])
        : dataMode === 'LIVE' ? (timeframe === '1H' ? marketFeed.candles : hourFeed.candles) : demoBars) as DemoMarketBar[];
    const confirmationBars = replayActive ? (timeframe === '15m' ? replayBars ?? [] : [])
        : timeframe === '15m' ? marketFeed.candles : confirmationFeed.candles;
    const liveBars = marketFeed.candles as unknown as DemoMarketBar[];
    const allBars = dataMode === 'DEMO' ? demoBars : liveBars;
    const bars = useMemo(
        () => (replayActive ? ((replayBars ?? []) as unknown as DemoMarketBar[]) : allBars),
        [allBars, replayActive, replayBars],
    );
    const footprintSnapshot = replayActive ? replayFootprintSnapshot : trueFlowSnapshot;
    // Reproject after the chart commits its visible range, including when the
    // lower pane owns the time axis or a saved layout changes the plot width.
    useEffect(() => {
        if (!chartLayers.footprint && !chartLayers.liquidityHeatmap) return;
        const id = requestAnimationFrame(() => updateOverlayRef.current());
        return () => cancelAnimationFrame(id);
    }, [chartViewportVersion, chartLayers.footprint, chartLayers.liquidityHeatmap]);
    const chartFootprints=useMemo(()=>{
        if(!chartLayers.footprint||!footprintSnapshot||footprintSnapshot.interval!==timeframe.toLowerCase())return [];
        const byTime=new Map(bars.map(b=>[Number(b.time),b]));
        // Avoid painting two overlapping sets of numbers across a capture gap.
        if (footprintSnapshot.coverage.venue !== marketVenue) return [];
        const latest = new Map(footprintSnapshot.footprintBars.map(seg=>[seg.footprint.openTime,seg]));
        return [...latest.values()].map(segment=>{
            const fp=segment.footprint;
            const candle=byTime.get(fp.openTime/1000);
            if(candle&&candle!==bars.at(-1)&&matchesCandle(fp.cells,candle))return segment;
            return {...segment,footprint:{...fp,cells:fp.cells.map(c=>({...c,buyImbalance:false,sellImbalance:false}))}};
        });
    },[chartLayers.footprint,footprintSnapshot,bars,timeframe,marketVenue]);
    const barTimes = useMemo(() => {
        const len = bars.length;
        const first = len > 0 ? Number(bars[0].time) : 0;
        const last = len > 0 ? Number(bars[len - 1].time) : 0;
        const cached = barTimesCacheRef.current;
        if (cached.len === len && cached.first === first && cached.last === last) {
            return cached.times;
        }
        const times = bars.map((b) => Number(b.time));
        barTimesCacheRef.current = { len, first, last, times };
        return times;
    }, [bars]);
    const resolvedCvdAnchor = useMemo<CvdAnchor>(() => {
        if (cvdAnchor !== 'AUTO') return cvdAnchor;
        if (timeframe === '1D') return 'UTC_MONTH';
        if (timeframe === '4H') return 'UTC_WEEK';
        return 'UTC_DAY';
    }, [cvdAnchor, timeframe]);
    const hasTrueCvd = !replayActive
        && dataMode === 'LIVE'
        && trueFlowSnapshot !== null
        && trueFlowSnapshot !== undefined
        && trueFlowSnapshot.interval === timeframe.toLowerCase()
        && trueFlowSnapshot.cvdSegments.length > 0;
    const useCapturedCvdInPane = hasTrueCvd && cvdSourceMode === 'CAPTURED';
    const cvdBars = useMemo<FlowCvdPoint[]>(() => {
        if (!replayActive && dataMode === 'DEMO') return createDemoCvd(bars).map((bar, index) => ({ ...bar, reset: index === 0 }));
        if (useCapturedCvdInPane && trueFlowSnapshot) {
            return projectCapturedCvdToChartTimes(bars.map((bar) => bar.time), trueFlowSnapshot);
        }
        const sig = `${dataMode}:${replayActive ? 'REPLAY' : 'LIVE'}:${resolvedCvdAnchor}:${useCapturedCvdInPane}`;
        const len = bars.length;
        const first = len > 0 ? Number(bars[0].time) : 0;
        const last = len > 0 ? Number(bars[len - 1].time) : 0;
        const cache = cvdCacheRef.current;
        if (cache && cache.sig === sig && cache.len === len && cache.first === first && cache.last === last && len >= 2) {
            const tail = cache.data[len - 1];
            const penult = cache.data[len - 2];
            if (isCvdBar(tail) && isCvdBar(penult)) {
                const nextOpen = tail.open;
                const delta = bars[len - 1].delta ?? 0;
                const nextClose = nextOpen + delta;
                const updated: FlowCvdPoint = {
                    time: bars[len - 1].time,
                    open: nextOpen,
                    high: Math.max(nextOpen, nextClose),
                    low: Math.min(nextOpen, nextClose),
                    close: nextClose,
                    reset: tail.reset,
                };
                const next = cache.data.slice();
                next[len - 1] = updated;
                cache.data = next;
                return next;
            }
        }
        const built = buildCvdBars(bars, resolvedCvdAnchor);
        cvdCacheRef.current = { sig, first, last, len, data: built };
        return built;
    }, [bars, dataMode, resolvedCvdAnchor, trueFlowSnapshot, useCapturedCvdInPane]);
    const deltaBars = useMemo(() => {
        const alpha = Math.max(0.15, Math.min(1, studySettings.style.opacityPct / 100));
        const upBarColor = studyHexToRgba(studySettings.style.upColor, alpha);
        const downBarColor = studyHexToRgba(studySettings.style.downColor, alpha);
        if (!replayActive && dataMode === 'DEMO') {
            return cvdBars.filter(isCvdBar).map((bar) => ({
                time: bar.time,
                value: bar.close - bar.open,
                color: bar.close >= bar.open ? upBarColor : downBarColor,
            }));
        }
        const sig = `${dataMode}:${replayActive ? 'REPLAY' : 'LIVE'}:${upBarColor}:${downBarColor}`;
        const len = bars.length;
        const first = len > 0 ? Number(bars[0].time) : 0;
        const last = len > 0 ? Number(bars[len - 1].time) : 0;
        const cache = deltaCacheRef.current;
        if (cache && cache.sig === sig && cache.len === len && cache.first === first && cache.last === last && len >= 2) {
            const delta = bars[len - 1].delta ?? 0;
            const next = cache.data.slice();
            next[len - 1] = {
                time: bars[len - 1].time,
                value: delta,
                color: delta >= 0 ? upBarColor : downBarColor,
            };
            cache.data = next;
            return next;
        }
        const built = (buildDeltaHistogram(bars) as Array<{ time: DemoMarketBar['time']; value: number; color: string }>).map((point) => ({
            ...point,
            color: point.value >= 0 ? upBarColor : downBarColor,
        }));
        deltaCacheRef.current = { sig, first, last, len, data: built };
        return built;
    }, [bars, cvdBars, dataMode, studySettings.style.downColor, studySettings.style.opacityPct, studySettings.style.upColor]);
    const liquidityLevels = useMemo(() => selectLiquidityLevels(marketFeed.book), [marketFeed.book]);
    const barsFirstSec = bars.length > 0 ? Number(bars[0].time) : 0;
    const barsLastSec = bars.length > 0 ? Number(bars[bars.length - 1].time) : 0;
    const replayVpOutOfSpan =
        replayActive &&
        bars.length >= 2 &&
        (!range || range.endTime < barsFirstSec || range.startTime > barsLastSec);
    const rangeStartIndex = replayVpOutOfSpan
        ? Math.max(0, bars.length - 60)
        : range
          ? nearestBarIndex(bars, range.startTime)
          : 0;
    const rangeEndIndex = replayVpOutOfSpan
        ? Math.max(0, bars.length - 1)
        : range
          ? nearestBarIndex(bars, range.endTime)
          : Math.max(0, bars.length - 1);
    const profileStartIndex = storeVpSettings.extendLeft ? 0 : Math.min(rangeStartIndex, rangeEndIndex);
    const profileEndIndex = storeVpSettings.extendRight ? Math.max(0, bars.length - 1) : Math.max(rangeStartIndex, rangeEndIndex);
    const selectedBarCount = bars.length ? profileEndIndex - profileStartIndex + 1 : 0;
    const tfVisibilityKey = timeframe.toLowerCase() as keyof typeof storeVpSettings.visibleTimeframes;
    const vpVisibleOnTimeframe = storeVpSettings.visibleTimeframes?.[tfVisibilityKey] ?? true;
    const vpVisible = chartLayers.volumeProfile && !ivWallsOnlyMode && !hideChartTools && vpVisibleOnTimeframe;

    useEffect(() => {
        if (!vpVisible) {
            setSelectedObject((prev) => (prev === 'VP' ? null : prev));
        }
    }, [vpVisible]);

    const replayDeltaOutOfSpan =
        replayActive &&
        bars.length >= 2 &&
        deltaLocalRange !== null &&
        (deltaLocalRange.endTime < barsFirstSec || deltaLocalRange.startTime > barsLastSec);
    const deltaRangeStartRaw =
        deltaLocalRange && !replayDeltaOutOfSpan ? nearestBarIndex(bars, deltaLocalRange.startTime) : profileStartIndex;
    const deltaRangeEndRaw =
        deltaLocalRange && !replayDeltaOutOfSpan ? nearestBarIndex(bars, deltaLocalRange.endTime) : profileEndIndex;
    const deltaStartIndex = deltaSettings.extendLeft ? 0 : Math.min(deltaRangeStartRaw, deltaRangeEndRaw);
    const deltaEndIndex = deltaSettings.extendRight ? Math.max(0, bars.length - 1) : Math.max(deltaRangeStartRaw, deltaRangeEndRaw);
    const deltaSelectedBarCount = bars.length ? deltaEndIndex - deltaStartIndex + 1 : 0;
    const deltaVisibleOnTf = deltaSettings.visibleTimeframes?.[tfVisibilityKey] ?? true;
    const deltaVisible = showDeltaProfile && !ivWallsOnlyMode && !hideChartTools && deltaVisibleOnTf;

    const replayTpoOutOfSpan =
        replayActive &&
        bars.length >= 2 &&
        (!tpoLocalRange || tpoLocalRange.endTime < barsFirstSec || tpoLocalRange.startTime > barsLastSec);
    const tpoRangeStartRaw = replayTpoOutOfSpan
        ? Math.max(0, bars.length - 24)
        : tpoLocalRange
          ? nearestBarIndex(bars, tpoLocalRange.startTime)
          : Math.max(0, bars.length - 24);
    const tpoRangeEndRaw = replayTpoOutOfSpan
        ? Math.max(0, bars.length - 1)
        : tpoLocalRange
          ? nearestBarIndex(bars, tpoLocalRange.endTime)
          : Math.max(0, bars.length - 1);
    const tpoStartIndex = tpoSettings.extendLeft ? 0 : Math.min(tpoRangeStartRaw, tpoRangeEndRaw);
    const tpoEndIndex = tpoSettings.extendRight ? Math.max(0, bars.length - 1) : Math.max(tpoRangeStartRaw, tpoRangeEndRaw);
    const tpoSelectedBarCount = bars.length ? tpoEndIndex - tpoStartIndex + 1 : 0;
    const tpoVisibleOnTf = tpoSettings.visibleTimeframes?.[tfVisibilityKey] ?? true;
    const tpoVisible = showTpoProfile && !ivWallsOnlyMode && !hideChartTools && tpoVisibleOnTf;
    const rawAnchorTime = avwapConfig.provisionalTime ?? avwapConfig.anchorTime;
    const activeAnchorTime =
        replayActive &&
        bars.length >= 2 &&
        rawAnchorTime > 0 &&
        (rawAnchorTime < barsFirstSec || rawAnchorTime > barsLastSec)
            ? 0
            : rawAnchorTime;
    const resolveStudyAnchor = useCallback((mode:AvwapSettings["anchorMode"],activeAnchorTime:number) => {
        if (!studyBars.length) return 0;

        if (mode === 'SWING_LOW') {
            const end = studyBars.length - 1;
            const start = Math.max(0, end - 60);
            let minLow = Infinity;
            let minIdx = Math.max(0, end - 35);
            for (let i = start; i <= end - 5; i++) {
                if (studyBars[i].low < minLow) {
                    minLow = studyBars[i].low;
                    minIdx = i;
                }
            }
            return minIdx;
        }
        if (mode === 'SWING_HIGH') {
            const end = studyBars.length - 1;
            const start = Math.max(0, end - 60);
            let maxHigh = -Infinity;
            let maxIdx = Math.max(0, end - 35);
            for (let i = start; i <= end - 5; i++) {
                if (studyBars[i].high > maxHigh) {
                    maxHigh = studyBars[i].high;
                    maxIdx = i;
                }
            }
            return maxIdx;
        }
        if (mode === 'SESSION_OPEN') {
            const latestBar = studyBars[studyBars.length - 1];
            const latestDayStart = Math.floor(Number(latestBar.time) / 86400) * 86400;
            return findNearestBarIndexByTime(studyBars, latestDayStart);
        }
        if (mode === 'WEEK_OPEN') {
            const latestBar = studyBars[studyBars.length - 1];
            const d = new Date(Number(latestBar.time) * 1000);
            const dayOfWeek = d.getUTCDay();
            const daysSinceMonday = (dayOfWeek + 6) % 7;
            const mondayMs = d.getTime() - daysSinceMonday * 86400 * 1000;
            const mondayStartSec = Math.floor(mondayMs / (86400 * 1000)) * 86400;
            return findNearestBarIndexByTime(studyBars, mondayStartSec);
        }
        if (activeAnchorTime === 0) {
            const end = studyBars.length - 1;
            const start = Math.max(0, end - 60);
            let minLow = Infinity;
            let minIdx = Math.max(0, end - 35);
            for (let i = start; i <= end - 5; i++) {
                if (studyBars[i].low < minLow) {
                    minLow = studyBars[i].low;
                    minIdx = i;
                }
            }
            return minIdx;
        }
        return findNearestBarIndexByTime(studyBars, activeAnchorTime);
    }, [studyBars]);
    const studyAnchorIndex = useMemo(()=>resolveStudyAnchor(avwapSettings.anchorMode,activeAnchorTime),[resolveStudyAnchor,activeAnchorTime,avwapSettings.anchorMode]);

    useEffect(() => {
        if (replayActive || !chartLayers.avwap || rawAnchorTime || avwapSettings.anchorMode !== 'MANUAL' || studyBars.length < 2) return;
        const t = Number(studyBars[studyAnchorIndex]?.time);
        if (!(t > 0)) return;
        savePersistedAvwapAnchor(t);
        setAvwapConfig(prev=>({...prev,anchorTime:t,isManual:true}));
    },[replayActive,chartLayers.avwap,rawAnchorTime,avwapSettings.anchorMode,studyBars,studyAnchorIndex]);

    // O(N) precomputed prefix sums table + O(1) per bar evaluation
    const avwapPrefixSums = useMemo(() => buildAvwapPrefixSums(studyBars, avwapSettings.priceSource), [studyBars, avwapSettings.priceSource]);
    const multiBandAvwap = useMemo(() => {
        if (rawAnchorTime > 0 && avwapSettings.anchorMode === 'MANUAL' && !hasAnchoredCoverage(studyBars, rawAnchorTime)) {
            return { center: [], band1Upper: [], band1Lower: [], band2Upper: [], band2Lower: [], band3Upper: [], band3Lower: [] };
        }
        return computeMultiBandAvwapFromPrefixSums(
        avwapPrefixSums,
        studyAnchorIndex,
        avwapSettings,
        studyBars,
    );
    }, [avwapPrefixSums, studyAnchorIndex, avwapSettings, studyBars, rawAnchorTime]);
    const anchorIndex = studyBars[studyAnchorIndex]
        ? findNearestBarIndexByTime(bars, Number(studyBars[studyAnchorIndex].time)) : 0;

    const todayUtcOpen = useMemo(() => utcDayOpen(studyBars, observationAsOfMs), [studyBars, observationAsOfMs]);

    const ivWallSnapshot = useMemo(
        () => buildIvWallSnapshotFromContract(data, dteFilter, todayUtcOpen),
        [data, dteFilter, todayUtcOpen],
    );
    useEffect(() => {
        let active = true;
        let retryTimer: ReturnType<typeof setTimeout> | null = null;
        const fetchHistory = (allowRetry: boolean) => {
            fetch(`/api/options/iv-walls/history?dte=${encodeURIComponent(dteFilter)}&limit=168`)
                .then((r) => (r.ok ? r.json() : null))
                .then((json: {
                    snapshots?: IvWallSnapshotV1[];
                    observedWalls?: Pick<IvWallSnapshotV1,'timestampMs'|'callIvWall'|'putIvWall'>[];
                    reactions?: IvWallHistoricalAnalysisV1;
                    dvolCorridor?: HistoricalDvolPoint[];
                    wallShifts?: IvWallShiftEventV1[];
                } | null) => {
                    if (!active) return;
                    if (json?.snapshots) {
                        setIvHistory({
                            observedWalls: json.observedWalls ?? json.snapshots.filter(s=>s.source==='DERIBIT_LIVE'),
                            reactions: json.reactions ?? { events: [], totalTests: 0, heldCount: 0, wallHoldRatePct: 0 },
                            dvolCorridor: json.dvolCorridor ?? [],
                            wallShifts: json.wallShifts ?? [],
                        });
                    }
                    if (allowRetry && (!json || (json.dvolCorridor ?? []).length === 0)) {
                        retryTimer = setTimeout(() => {
                            if (active) fetchHistory(false);
                        }, 2500);
                    }
                })
                .catch(() => {
                    if (active && allowRetry) {
                        retryTimer = setTimeout(() => {
                            if (active) fetchHistory(false);
                        }, 2500);
                    }
                });
        };
        fetchHistory(true);
        return () => {
            active = false;
            if (retryTimer !== null) clearTimeout(retryTimer);
        };
    }, [dteFilter]);
    const fixedProfileBounds = range ? anchoredProfileBounds(range.startTime, range.endTime) : null;
    const selectedStartTime = storeVpSettings.extendLeft
        ? Number(studyBars[0]?.time) || null : fixedProfileBounds?.startSec ?? null;
    const selectedEndTime = storeVpSettings.extendRight
        ? Number(studyBars.at(-1)?.time) || null : fixedProfileBounds ? fixedProfileBounds.endSec - 3600 : null;

    useEffect(() => {
        if (
            dragTarget === 'range-start' ||
            dragTarget === 'range-end' ||
            dragTarget === 'range-body' ||
            dataMode !== 'LIVE' ||
            bars.length < 2 ||
            selectedStartTime === null ||
            selectedEndTime === null ||
            selectedEndTime <= selectedStartTime
        ) {
            return;
        }
        const timer = setTimeout(() => setProfileQueryRange({
            startTimeSeconds: selectedStartTime,
            endTimeSeconds: selectedEndTime,
            displayBarSeconds: 3600,
        }), 300);
        return () => clearTimeout(timer);
    }, [bars.length, dataMode, dragTarget, selectedEndTime, selectedStartTime, timeframe]);

    const intrabarProfile = useBinanceVolumeProfile(profileQueryRange, dataMode === 'LIVE' && !replayActive, marketVenue);
    const intrabarProfileCandles = intrabarProfile.candles.length > 0 ? intrabarProfile.candles : null;
    const intrabarProfileBars = useMemo<DemoMarketBar[]>(
        () =>
            intrabarProfileCandles
                ? intrabarProfileCandles.map((bar) => ({ ...bar, time: bar.time as DemoMarketBar['time'] }))
                : EMPTY_DEMO_BARS,
        [intrabarProfileCandles],
    );
    const profileSourceBars = !replayActive && dataMode === 'LIVE' ? intrabarProfileBars : bars;
    const profileSourceStart = profileSourceBars === bars ? profileStartIndex : 0;
    const profileSourceEnd = profileSourceBars === bars ? profileEndIndex : Math.max(0, profileSourceBars.length - 1);
    const profile = useMemo(
        () =>
            calculateBarApproximatedVolumeProfile(
                profileSourceBars,
                profileSourceStart,
                profileSourceEnd,
                { rowsLayout: storeVpSettings.rowsLayout, rowSize: storeVpSettings.rowSize },
            ),
        [profileSourceBars, profileSourceEnd, profileSourceStart, storeVpSettings.rowSize, storeVpSettings.rowsLayout],
    );
    const profileLevels = useMemo(
        () => computeProfileLevels(profile, storeVpSettings.valueAreaPercent / 100),
        [profile, storeVpSettings.valueAreaPercent],
    );
    const deltaSummary = useMemo(() => {
        if (!deltaVisible || !bars.length) return null;
        if (deltaSettings.anchorMode !== 'INDEPENDENT' && deltaSettings.syncRowsWithVp) {
            return calculateDeltaProfile(profile, profileLevels, {
                imbalanceThresholdPct: deltaSettings.imbalanceThresholdPct,
                valueAreaFraction: deltaSettings.valueAreaPercent / 100,
            });
        }
        const sourceRows =
            deltaSettings.anchorMode !== 'INDEPENDENT'
                ? calculateBarApproximatedVolumeProfile(profileSourceBars, profileSourceStart, profileSourceEnd, {
                      rowsLayout: deltaSettings.rowsLayout,
                      rowSize: deltaSettings.rowSize,
                  })
                : calculateBarApproximatedVolumeProfile(bars, deltaStartIndex, deltaEndIndex, {
                      rowsLayout: deltaSettings.rowsLayout,
                      rowSize: deltaSettings.rowSize,
                  });
        const customLevels = computeProfileLevels(sourceRows, deltaSettings.valueAreaPercent / 100);
        return calculateDeltaProfile(sourceRows, customLevels, {
            imbalanceThresholdPct: deltaSettings.imbalanceThresholdPct,
            valueAreaFraction: deltaSettings.valueAreaPercent / 100,
        });
    }, [
        bars,
        deltaEndIndex,
        deltaSettings.anchorMode,
        deltaSettings.imbalanceThresholdPct,
        deltaSettings.rowSize,
        deltaSettings.rowsLayout,
        deltaSettings.syncRowsWithVp,
        deltaSettings.valueAreaPercent,
        deltaStartIndex,
        deltaVisible,
        profile,
        profileLevels,
        profileSourceBars,
        profileSourceEnd,
        profileSourceStart,
    ]);

    const tpoFixedProfile = useMemo(() => {
        if (!tpoVisible || tpoSettings.anchorMode !== 'FIXED_RANGE' || bars.length < 2) return null;
        const loIdx = Math.max(0, Math.min(bars.length - 1, Math.min(tpoStartIndex, tpoEndIndex)));
        const hiIdx = Math.max(loIdx, Math.min(bars.length - 1, Math.max(tpoStartIndex, tpoEndIndex)));
        const sliced: TpoBarInput[] = [];
        for (let i = loIdx; i <= hiIdx; i++) {
            const b = bars[i];
            sliced.push({
                time: Number(b.time),
                open: b.open,
                high: b.high,
                low: b.low,
                close: b.close,
            });
        }
        return calculateFixedRangeTpoProfile(sliced, 0, sliced.length - 1, tpoSettings);
    }, [bars, tpoEndIndex, tpoSettings, tpoStartIndex, tpoVisible]);

    const tpoComposite = useMemo(() => {
        if (!tpoVisible || tpoSettings.anchorMode !== 'AUTO_SESSIONS' || bars.length < 4) return null;
        const recent = bars.slice(-240);
        const input: TpoBarInput[] = recent.map((b) => ({
            time: Number(b.time),
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
        }));
        return calculateCompleteTpoProfiles(input, tpoSettings);
    }, [bars, tpoSettings, tpoVisible]);

    const developingPoints = useMemo(() => {
        if (!storeVpSettings.showDevelopingPoc && !storeVpSettings.showDevelopingVa) return [];
        return calculateDevelopingVolumeProfile(
            profileSourceBars,
            profileSourceStart,
            profileSourceEnd,
            { rowsLayout: storeVpSettings.rowsLayout, rowSize: storeVpSettings.rowSize },
            storeVpSettings.valueAreaPercent / 100,
        );
    }, [
        profileSourceBars,
        profileSourceEnd,
        profileSourceStart,
        storeVpSettings.rowSize,
        storeVpSettings.rowsLayout,
        storeVpSettings.showDevelopingPoc,
        storeVpSettings.showDevelopingVa,
        storeVpSettings.valueAreaPercent,
    ]);

    const callWall = levelStrike(keyLevels.callWall) ?? numeric(summary.topPositiveGexStrike) ?? numeric(summary.callWall) ?? spot * 1.05;
    const putWall = levelStrike(keyLevels.putWall) ?? numeric(summary.topNegativeGexStrike) ?? numeric(summary.putWall) ?? spot * 0.95;
    const gammaFlip = levelStrike(keyLevels.gammaFlip) ?? numeric(summary.gammaFlip) ?? spot;
    const maxPain = levelStrike(keyLevels.primaryMaxPain) ?? numeric(summary.maxPainStrike) ?? spot;
    const positiveGamma = (numeric(summary.netGex, 0) ?? 0) >= 0;
    const localSpotGexVal = numeric(summary.localSpotGex, 0) ?? 0;
    const charmHedgeFlowVal = numeric(summary.charmHedgeFlowUsdPerDay, -(numeric(summary.totalCharmExposure, 0) ?? 0)) ?? 0;
    const localPinActive = !positiveGamma && (localSpotGexVal >= 0 || charmHedgeFlowVal > 10_000_000);

    const optionsDegraded = (dataMode === 'LIVE' && data.dataMode !== 'LIVE') || (replayActive && (data.keyContracts?.length ?? 0) === 0);
    const aoiLevels = useMemo(
        () =>
            buildDeduplicatedAoiLevels({
                callWall: optionsDegraded || hideChartTools ? undefined : callWall,
                putWall: optionsDegraded || hideChartTools ? undefined : putWall,
                upper1Sigma: optionsDegraded || hideChartTools ? undefined : ivWallSnapshot.upper1Sigma,
                lower1Sigma: optionsDegraded || hideChartTools ? undefined : ivWallSnapshot.lower1Sigma,
                vah: vpVisible ? profileLevels?.vah : undefined,
                val: vpVisible ? profileLevels?.val : undefined,
                spot,
            }),
        [callWall, hideChartTools, ivWallSnapshot.lower1Sigma, ivWallSnapshot.upper1Sigma, optionsDegraded, profileLevels?.vah, profileLevels?.val, putWall, spot, vpVisible],
    );

    const liveTrueFlowDeltaBtc = useMemo(() => {
        if (!trueFlowSnapshot) return undefined;
        const rawBtc = trueFlowSnapshot.totals.buyVolumeBtc - trueFlowSnapshot.totals.sellVolumeBtc;
        if (Number.isFinite(rawBtc) && rawBtc !== 0) return rawBtc;
        const rawUsd = trueFlowSnapshot.totals.deltaNotionalUsd;
        if (Number.isFinite(rawUsd) && rawUsd !== 0 && spot > 0) return rawUsd / spot;
        return undefined;
    }, [spot, trueFlowSnapshot]);

    const aoiFlow = useMemo(
        () =>
            showAoiSignals && !ivWallsOnlyMode
                ? detectAoiOrderflowSignals(bars, aoiLevels, liveTrueFlowDeltaBtc)
                : {
                      liveSignal: null,
                      recentSignals: [],
                      monitoredLevels: aoiLevels,
                      nearestAoi: null,
                  },
        [aoiLevels, bars, ivWallsOnlyMode, liveTrueFlowDeltaBtc, showAoiSignals],
    );

    const secondaryLevels = useMemo(() => {
        const lowerBound = Math.min(putWall, gammaFlip||spot, spot) * 0.99;
        const upperBound = Math.max(callWall, spot) * 1.02;
        const candidates = (data.confluenceLevels || [])
            .filter((level) => Math.abs(level.strike - callWall) > 1 && Math.abs(level.strike - putWall) > 1)
            .filter((level) => level.strike >= lowerBound && level.strike <= upperBound)
            .sort((a, b) => Math.abs(a.strike - spot) - Math.abs(b.strike - spot))
            .slice(0, 2)
            .map((level) => ({ price: level.strike, dte: level.dte }));
        if (dataMode !== 'DEMO' || candidates.length >= 2) return candidates;
        const levelSpan = Math.max(callWall - putWall, spot * 0.02);
        const demoFallbacks = [
            { price: callWall + levelSpan * 0.12, dte: 7 },
            { price: putWall + levelSpan * 0.12, dte: 7 },
        ];
        return [...candidates, ...demoFallbacks]
            .filter((level, index, rows) => rows.findIndex((row) => Math.abs(row.price - level.price) < 1) === index)
            .slice(0, 2);
    }, [callWall, data.confluenceLevels, dataMode, gammaFlip, putWall, spot]);
    const latestBar = bars.at(-1) ?? null;
    ivOhlcSummaryRef.current =
        ivWallsOnlyMode || showHistoricalIvWalls
            ? `IV C $${Math.round(ivWallSnapshot.callIvWall).toLocaleString()} · P $${Math.round(ivWallSnapshot.putIvWall).toLocaleString()}${
                  ivHistory && (ivHistory.reactions.observedTests ?? 0) > 0
                      ? ` · ${ivHistory.reactions.observedHoldRatePct?.toFixed(0)}% observed holds (${ivHistory.reactions.observedTests})`
                      : ivHistory?.dvolCorridor && ivHistory.dvolCorridor.length > 0
                        ? ` · DVOL ${ivHistory.dvolCorridor[ivHistory.dvolCorridor.length - 1].dvolPct.toFixed(0)}%`
                        : ''
              }`
            : null;
    const writeOhlcPill = useCallback((bar: DemoMarketBar, isHovered = false) => {
        const diff = bar.close - bar.open;
        const changePct = bar.open > 0 ? (diff / bar.open) * 100 : 0;
        publishOhlcHud({
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            delta: diff,
            changePct,
            isHovered,
            timeSec: Number(bar.time),
            ivSummary: ivOhlcSummaryRef.current,
        });
    }, []);
    useEffect(() => {
        if (latestBar && !crosshairHoveringRef.current) {
            writeOhlcPill(latestBar, false);
        }
    }, [latestBar, writeOhlcPill, ivWallsOnlyMode, showHistoricalIvWalls, ivWallSnapshot.callIvWall, ivWallSnapshot.putIvWall]);
    const gammaCrossingsCount = data.keyLevels?.gammaFlip?.crossings?.length ?? 0;
    useEffect(() => {
        const hostH = overlayLayout.height || chartHostRectRef.current.height || 460;
        const flipCoord = priceSeriesRef.current && gammaFlip > 0 ? priceSeriesRef.current.priceToCoordinate(gammaFlip) : null;
        let flipPosition: 'IN_VIEW' | 'ABOVE_VIEW' | 'BELOW_VIEW' | 'UNKNOWN' = 'UNKNOWN';
        if (!optionsDegraded && gammaFlip > 0) {
            if (flipCoord !== null && flipCoord !== undefined) {
                const y = Number(flipCoord);
                flipPosition = y < 0 ? 'ABOVE_VIEW' : y > hostH ? 'BELOW_VIEW' : 'IN_VIEW';
            } else {
                flipPosition = spot > gammaFlip ? 'BELOW_VIEW' : 'ABOVE_VIEW';
            }
        }
        publishGammaRegimeHud({
            regime: optionsDegraded ? 'UNKNOWN' : positiveGamma ? 'POSITIVE' : 'NEGATIVE',
            gammaFlip: !optionsDegraded && gammaFlip > 0 ? gammaFlip : null,
            flipPosition,
            localPinActive: !optionsDegraded && localPinActive,
            crossingsCount: gammaCrossingsCount,
            optionsDegraded,
            spot,
        });
    }, [
        gammaCrossingsCount,
        gammaFlip,
        localPinActive,
        optionsDegraded,
        overlayLayout.flipY,
        overlayLayout.height,
        positiveGamma,
        spot,
    ]);
    const lastCvd = useCapturedCvdInPane
        ? trueFlowSnapshot?.cvdSegments.at(-1)?.finalCumulativeDeltaNotionalUsd ?? 0
        : cvdBars.findLast(isCvdBar)?.close ?? 0;
    const lastDelta = deltaBars.at(-1)?.value ?? 0;
    const profileSourceLabel = dataMode === 'LIVE'
        ? intrabarProfile.state === 'LIVE' && intrabarProfile.interval ? `${intrabarProfile.interval}` : timeframe
        : timeframe;
    const scaleContextKey = `${marketVenue}:${dataMode}:${timeframe}`;
    scaleContextKeyRef.current = scaleContextKey;
    const chartContextKey = `${marketVenue}:${dataMode}:${timeframe}:${replayActive ? 'REPLAY' : 'LIVE'}`;
    const hasChartData = bars.length >= 2;

    useEffect(() => {
        if (hasChartData && !hasEverHydrated) {
            setHasEverHydrated(true);
        }
    }, [hasChartData, hasEverHydrated]);

    const persistCurrentChartScale = useCallback(() => {
        if (document.documentElement.dataset.restoringLayout) return;
        if (committedReplayRef.current) return;
        const chart = priceChartRef.current;
        const currentBars = committedBarsRef.current;
        const targetScaleKey = committedScaleKeyRef.current;
        const series = priceSeriesRef.current;
        if (!chart || !targetScaleKey || currentBars.length < 2) return;
        const snap = captureChartScaleSnapshot(
            chart,
            currentBars,
            chartHostRectRef.current.height,
            series
                ? (y) => {
                      const p = series.coordinateToPrice(y);
                      return p === null ? null : Number(p);
                  }
                : undefined,
        );
        if (snap) {
            savePersistedChartScale(targetScaleKey, snap);
        }
    }, []);
    persistScaleRef.current = persistCurrentChartScale;

    useEffect(() => {
        if (committedScaleKeyRef.current && committedScaleKeyRef.current !== scaleContextKey) {
            persistScaleRef.current();
        }
    }, [scaleContextKey]);

    useEffect(() => {
        const handlePageHide = () => persistScaleRef.current();
        const handleVisibility = () => {
            if (document.visibilityState === 'hidden') persistScaleRef.current();
        };
        window.addEventListener('beforeunload', handlePageHide);
        window.addEventListener('pagehide', handlePageHide);
        document.addEventListener('visibilitychange', handleVisibility);
        return () => {
            window.removeEventListener('beforeunload', handlePageHide);
            window.removeEventListener('pagehide', handlePageHide);
            document.removeEventListener('visibilitychange', handleVisibility);
        };
    }, []);

    useEffect(() => {
        barsRef.current = bars;
        barTimesRef.current = barTimes;
        cvdBarsRef.current = cvdBars;
        deltaBarsRef.current = deltaBars;
        profileRef.current = profile;
    }, [barTimes, bars, cvdBars, deltaBars, profile]);

    latestPaintDataRef.current = {
        bars,
        gammaFlip,
        callWall,
        putWall,
        maxPain,
        anchorIndex,
        profileStartIndex,
        profileEndIndex,
        extendLeft: storeVpSettings.extendLeft,
        extendRight: storeVpSettings.extendRight,
        deltaStartIndex,
        deltaEndIndex,
        deltaExtendLeft: deltaSettings.extendLeft,
        deltaExtendRight: deltaSettings.extendRight,
        tpoStartIndex,
        tpoEndIndex,
        tpoExtendLeft: tpoSettings.extendLeft,
        tpoExtendRight: tpoSettings.extendRight,
    };

    const calculateRangeForApproach = useCallback((mode: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD', currentBars: DemoMarketBar[]): ProfileRange | null => {
        if (!currentBars.length) return null;
        const nowSec = Number(currentBars[currentBars.length - 1].time);
        if (mode === 'DAILY') {
            const startOfDaySec = Math.floor(nowSec / 86400) * 86400;
            return { startTime: startOfDaySec, endTime: nowSec };
        }
        if (mode === 'WEEKLY') {
            const d = new Date(nowSec * 1000);
            const dayOfWeek = (d.getUTCDay() + 6) % 7; // Monday = 0
            const startOfWeekSec = Math.floor((nowSec - dayOfWeek * 86400) / 86400) * 86400;
            return { startTime: startOfWeekSec, endTime: nowSec };
        }
        if (mode === 'PREV_SESSION') {
            const startOfTodaySec = Math.floor(nowSec / 86400) * 86400;
            const startOfYesterdaySec = startOfTodaySec - 86400;
            const endOfYesterdaySec = startOfTodaySec - 1;
            return { startTime: startOfYesterdaySec, endTime: endOfYesterdaySec };
        }
        // FREE_HOLD: default 120 bars window
        const end = currentBars.length - 1;
        const start = Math.max(0, end - 119);
        return { startTime: Number(currentBars[start].time), endTime: Number(currentBars[end].time) };
    }, []);

    const syncRangeState = useCallback(
        (
            mode: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD',
            extendRight: boolean,
            current: ProfileRange | null,
            setter: (next: CoordinateRangeUpdater) => void,
            defaultBarsBack = 119,
            basisBars = bars,
        ) => {
            if (!basisBars.length) return;
            const nowSec = Number(basisBars[basisBars.length - 1].time);
            if (mode !== 'FREE_HOLD') {
                const next = calculateRangeForApproach(mode, basisBars);
                if (next) {
                    setter((prev) => (prev && prev.startTime === next.startTime && prev.endTime === next.endTime ? prev : next));
                }
                return;
            }
            if (basisBars.length < 2) return;
            // A shorter initial history page must never replace a saved anchor.
            if (current && current.startTime > nowSec) return;
            if (!current) {
                const end = basisBars.length - 1;
                const start = Math.max(0, end - defaultBarsBack);
                const nextStart = Number(basisBars[start].time);
                const nextEnd = Number(basisBars[end].time);
                setter((prev) => (prev && prev.startTime === nextStart && prev.endTime === nextEnd ? prev : { startTime: nextStart, endTime: nextEnd }));
            } else if (extendRight) {
                setter((prev) => (!prev || prev.endTime === nowSec ? prev : { ...prev, endTime: nowSec }));
            }
        },
        [bars, calculateRangeForApproach],
    );

    const vpRangeMissing = range === null;
    const deltaRangeMissing = deltaLocalRange === null;
    const tpoRangeMissing = tpoLocalRange === null;

    useEffect(() => {
        if (dragTarget !== null || replayActive) return;
        syncRangeState(vpApproachMode, storeVpSettings.extendRight, useUx21Store.getState().vpRange, setVpRange, 119, studyBars);
    }, [dragTarget, replayActive, setVpRange, storeVpSettings.extendRight, syncRangeState, vpApproachMode, vpRangeMissing, studyBars]);

    useEffect(() => {
        if (dragTarget !== null || replayActive) return;
        syncRangeState(deltaApproachMode, deltaSettings.extendRight, useUx21Store.getState().deltaRange, setDeltaRange, 72);
    }, [deltaApproachMode, deltaRangeMissing, deltaSettings.extendRight, dragTarget, replayActive, setDeltaRange, syncRangeState]);

    useEffect(() => {
        if (dragTarget !== null || replayActive) return;
        syncRangeState(tpoApproachMode, tpoSettings.extendRight, useUx21Store.getState().tpoRange, setTpoRange, 48);
    }, [dragTarget, replayActive, setTpoRange, syncRangeState, tpoApproachMode, tpoRangeMissing, tpoSettings.extendRight]);

    useEffect(() => {
        const hostEl = chartHostRef.current;
        if (!hostEl) return;
        const chart = createChart(hostEl, chartOptions);
        const scheduleImperativePaint = () => {
            if (imperativeRafRef.current !== null) return;
            imperativeRafRef.current = requestAnimationFrame(() => {
                imperativeRafRef.current = null;
                paintImperativeRef.current();
                if (isDraggingChartRef.current) repaintDrawings.current();
            });
        };
        const scheduleOverlayUpdate = () => {
            if (isDraggingChartRef.current || overlayFrameRef.current !== null) return;
            overlayFrameRef.current = requestAnimationFrame(() => {
                overlayFrameRef.current = null;
                if (isDraggingChartRef.current) return;
                updateOverlayRef.current();
                const latestRange = lastKnownLogicalRangeRef.current;
                if (latestRange && showLeftExecutionPaneRef.current) {
                    setVisibleLogicalRangeState((prev) =>
                        prev && Math.abs(prev.from - latestRange.from) < 1e-4 && Math.abs(prev.to - latestRange.to) < 1e-4
                            ? prev
                            : { from: latestRange.from, to: latestRange.to },
                    );
                }
            });
        };
        const onHostPointerDown = () => {
            isDraggingChartRef.current = true;
            userInteractedScaleRef.current = true;
            if (zoomAnimRafRef.current !== null) {
                cancelAnimationFrame(zoomAnimRafRef.current);
                zoomAnimRafRef.current = null;
            }
        };
        const onHostPointerMove = () => {
            lowerPaneHoverActiveRef.current = false;
            // Repaints FRVP, Delta, TPO, Sessions & option walls at 60-120 FPS during BOTH X-pan and Y-price-scale drags
            if (isDraggingChartRef.current) {
                scheduleImperativePaint();
            }
        };
        const onHostWheel = () => {
            userInteractedScaleRef.current = true;
            if (zoomAnimRafRef.current !== null) {
                cancelAnimationFrame(zoomAnimRafRef.current);
                zoomAnimRafRef.current = null;
            }
            scheduleImperativePaint();
            if (wheelSettleTimerRef.current !== null) clearTimeout(wheelSettleTimerRef.current);
            wheelSettleTimerRef.current = setTimeout(() => {
                wheelSettleTimerRef.current = null;
                const psAuto = Boolean(chart.priceScale('right').options().autoScale);
                isManualPriceScaleRef.current = !psAuto;
                updateOverlayRef.current();
                updateCvdResetMarkersRef.current();
                persistScaleRef.current();
            }, 120);
        };
        hostEl.addEventListener('pointerdown', onHostPointerDown, { capture: true });
        hostEl.addEventListener('pointermove', onHostPointerMove, { passive: true });
        hostEl.addEventListener('wheel', onHostWheel, { passive: true });
        chartGenerationRef.current += 1;
        if (chartSurfaceRef.current) chartSurfaceRef.current.dataset.chartGeneration = String(chartGenerationRef.current);
        const candles = chart.addSeries(CandlestickSeries, {
            upColor: '#27d3aa', downColor: '#ef5d73', borderVisible: false,
            wickUpColor: '#27d3aa', wickDownColor: '#ef5d73', priceLineVisible: true,
            priceLineColor: '#27d3aa', lastValueVisible: true,
        });
        const bounds = chart.addSeries(LineSeries, {
            color: 'rgba(0,0,0,0)', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        const avwapSeries = chart.addSeries(LineSeries, {
            color: '#32aef4', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        const upperBand = chart.addSeries(LineSeries, {
            color: 'rgba(115, 190, 235, 0.55)', lineWidth: 1, lineStyle: LineStyle.Dashed,
            priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        const lowerBand = chart.addSeries(LineSeries, {
            color: 'rgba(115, 190, 235, 0.55)', lineWidth: 1, lineStyle: LineStyle.Dashed,
            priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        const upperBand2 = chart.addSeries(LineSeries, {
            color: 'rgba(168, 85, 247, 0.45)', lineWidth: 1, lineStyle: LineStyle.Dotted,
            priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        const lowerBand2 = chart.addSeries(LineSeries, {
            color: 'rgba(168, 85, 247, 0.45)', lineWidth: 1, lineStyle: LineStyle.Dotted,
            priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        const upperBand3 = chart.addSeries(LineSeries, {
            color: 'rgba(240, 185, 11, 0.35)', lineWidth: 1, lineStyle: LineStyle.Dotted,
            priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        const lowerBand3 = chart.addSeries(LineSeries, {
            color: 'rgba(240, 185, 11, 0.35)', lineWidth: 1, lineStyle: LineStyle.Dotted,
            priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        const histCallWallSeries = chart.addSeries(LineSeries, {
            color: '#F0B90B', lineWidth: 2, lineStyle: LineStyle.Solid, lineType: LineType.WithSteps,
            priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: true,
        });
        const histPutWallSeries = chart.addSeries(LineSeries, {
            color: '#38BDF8', lineWidth: 2, lineStyle: LineStyle.Solid, lineType: LineType.WithSteps,
            priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: true,
        });
        const dvolUpperSeries = chart.addSeries(LineSeries, {
            color: 'rgba(240, 185, 11, 0.52)', lineWidth: 1, lineStyle: LineStyle.Dashed, lineType: LineType.WithSteps,
            priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        const dvolLowerSeries = chart.addSeries(LineSeries, {
            color: 'rgba(56, 189, 248, 0.52)', lineWidth: 1, lineStyle: LineStyle.Dashed, lineType: LineType.WithSteps,
            priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
        const seriesMarkersPlugin = createSeriesMarkers(candles, []);
        const refreshCachedRects = () => {
            if (chartHostRef.current) {
                const r = chartHostRef.current.getBoundingClientRect();
                chartHostRectRef.current = { left: r.left, top: r.top, width: r.width, height: r.height };
            }
            if (workspaceContainerRef.current) {
                const wr = workspaceContainerRef.current.getBoundingClientRect();
                workspaceRectRef.current = { left: wr.left, top: wr.top, width: wr.width, height: wr.height };
            }
        };
        const handleVisibleRangeChange = (rangeValue: LogicalRange | null) => {
            if (rangeValue) {
                lastKnownLogicalRangeRef.current = rangeValue;
                if (chartSurfaceRef.current) {
                    chartSurfaceRef.current.dataset.visibleFrom = rangeValue.from.toFixed(4);
                    chartSurfaceRef.current.dataset.visibleTo = rangeValue.to.toFixed(4);
                }
                const curLen = barsRef.current.length;
                const psAuto = Boolean(chart.priceScale('right').options().autoScale);
                const away = curLen > 2 && (rangeValue.to < curLen - 5 || !psAuto);
                if (away !== isAwayFromLatestRef.current) {
                    isAwayFromLatestRef.current = away;
                    setIsAwayFromLatest(away);
                }
            }
            flowPaint.current?.();
            // Always repaint canvas overlays & DOM banners during drag/zoom with ZERO React state churn
            scheduleImperativePaint();
            if (!isDraggingChartRef.current) {
                scheduleOverlayUpdate();
            }
            if (rangeValue && !isDraggingChartRef.current && rangeBoundsRafRef.current === null) {
                rangeBoundsRafRef.current = requestAnimationFrame(() => {
                    rangeBoundsRafRef.current = null;
                    syncChartPlotMetricsRef.current();
                    setChartViewportVersion((v) => v + 1);
                    const useCommitted = committedBarTimesRef.current.length > 0;
                    const curTimes = useCommitted
                        ? committedBarTimesRef.current
                        : barTimesRef.current.length === barsRef.current.length
                            ? barTimesRef.current
                            : barsRef.current.map((b) => Number(b.time));
                    const curTfSec = TIMEFRAME_SECONDS[useCommitted ? committedTimeframeRef.current : timeframeRef.current];
                    const fromSec = logicalIndexToTime(curTimes, (lastKnownLogicalRangeRef.current??rangeValue).from, curTfSec);
                    const toSec = logicalIndexToTime(curTimes, (lastKnownLogicalRangeRef.current??rangeValue).to, curTfSec);
                    if (fromSec !== null && toSec !== null) {
                        setVisibleTimeBounds({ fromSec, toSec });
                    }
                });
            }
            if (rangeValue && !rangeSyncRef.current) {
                rangeSyncRef.current = true;
                cvdChartRef.current?.timeScale().setVisibleLogicalRange(rangeValue);
                deltaChartRef.current?.timeScale().setVisibleLogicalRange(rangeValue);
                queueMicrotask(() => { rangeSyncRef.current = false; });
            }
        };
        const handleCrosshairMove: Parameters<IChartApi['subscribeCrosshairMove']>[0] = (param) => {
            if (isDraggingChartRef.current) return;
            const point = param.seriesData.get(candles) as DemoMarketBar | undefined;
            const activeTime = param.time ? Number(param.time) : (point?.time ? Number(point.time) : null);
            crosshairHoveringRef.current = Boolean(param.time && point);
            const activeBar = point ?? barsRef.current.at(-1) ?? null;

            if (activeBar) {
                writeOhlcPill(activeBar, Boolean(param.time && point));
            }

            let nextPrice: number | null = point?.close ?? null;
            if (param.point && priceSeriesRef.current) {
                const p = priceSeriesRef.current.coordinateToPrice(param.point.y);
                if (p !== null && Number.isFinite(p)) nextPrice = Number(p);
            }
            if (!lowerPaneHoverActiveRef.current) {
                if (chartSurfaceRef.current) chartSurfaceRef.current.dataset.crosshairTime = activeTime ? String(activeTime) : '';
                if (orderFlowPaneRef.current) orderFlowPaneRef.current.dataset.crosshairTime = activeTime ? String(activeTime) : '';
            }

            if (!crosshairSyncRef.current && !lowerPaneHoverActiveRef.current) {
                if (lowerCrosshairRafRef.current !== null) cancelAnimationFrame(lowerCrosshairRafRef.current);
                const syncedTime = param.point && driftPointerTime.current
                    ? driftPointerTime.current(param.point.x)
                    : param.time ? Number(param.time) : null;
                lowerCrosshairRafRef.current = requestAnimationFrame(() => {
                    lowerCrosshairRafRef.current = null;
                    if (lowerPaneHoverActiveRef.current) return;
                    setCrosshairFromLowerPane(false);
                    setSharedCrosshairTimeSec(syncedTime);
                });
            }

            if (showLeftExecutionPaneRef.current && pendingHoverRafRef.current === null) {
                pendingHoverRafRef.current = requestAnimationFrame(() => {
                    pendingHoverRafRef.current = null;
                    if (isDraggingChartRef.current) return;
                    setSyncedHoverPrice(nextPrice);
                    setSyncedHoverTime(activeTime);
                });
            }

            if (crosshairSyncRef.current) return;
            if (!param.time) {
                cvdChartRef.current?.clearCrosshairPosition();
                deltaChartRef.current?.clearCrosshairPosition();
                return;
            }
            crosshairSyncRef.current = true;
            const targetSec = Number(param.time);
            const cvdPoint = findByTime(cvdBarsRef.current, targetSec);
            if (cvdPoint && isCvdBar(cvdPoint) && cvdSeriesRef.current && cvdChartRef.current) {
                syncCrosshair(cvdChartRef.current, cvdPoint.close, param.time, cvdSeriesRef.current);
            }
            const deltaPoint = findByTime(deltaBarsRef.current, targetSec);
            if (deltaPoint && deltaSeriesRef.current && deltaChartRef.current) {
                syncCrosshair(deltaChartRef.current, deltaPoint.value, param.time, deltaSeriesRef.current);
            }
            queueMicrotask(() => { crosshairSyncRef.current = false; });
        };
        chart.timeScale().subscribeVisibleLogicalRangeChange(handleVisibleRangeChange);
        chart.subscribeCrosshairMove(handleCrosshairMove);
        priceChartRef.current = chart;
        priceSeriesRef.current = candles;
        boundsSeriesRef.current = bounds;
        avwapSeriesRef.current = avwapSeries;
        upperBandSeriesRef.current = upperBand;
        lowerBandSeriesRef.current = lowerBand;
        upperBand2SeriesRef.current = upperBand2;
        lowerBand2SeriesRef.current = lowerBand2;
        upperBand3SeriesRef.current = upperBand3;
        lowerBand3SeriesRef.current = lowerBand3;
        histCallWallSeriesRef.current = histCallWallSeries;
        histPutWallSeriesRef.current = histPutWallSeries;
        dvolUpperSeriesRef.current = dvolUpperSeries;
        dvolLowerSeriesRef.current = dvolLowerSeries;
        markersPluginRef.current = seriesMarkersPlugin;
        refreshCachedRects();
        const syncChartPlotMetrics = () => {
            const rightW = chart.priceScale('right').width();
            const plotW = readChartPlotWidth(chart);
            if (Number.isFinite(rightW) && rightW > 16) {
                const roundedRight = Math.round(rightW * 100) / 100;
                setRightGutterPx((prev) => (prev === roundedRight ? prev : roundedRight));
            }
            if (plotW !== null && Number.isFinite(plotW) && plotW > 40) {
                const roundedPlot = Math.round(plotW * 100) / 100;
                setPricePlotWidthPx((prev) => (prev === roundedPlot ? prev : roundedPlot));
            }
        };
        syncChartPlotMetricsRef.current = syncChartPlotMetrics;
        syncChartPlotMetrics();
        const observer = new ResizeObserver(() => {
            refreshCachedRects();
            syncChartPlotMetrics();
            setChartViewportVersion((v) => v + 1);
            scheduleImperativePaint();
            scheduleOverlayUpdate();
            requestAnimationFrame(() => simPositionsOverlayRef.current?.syncCoords());
        });
        observer.observe(hostEl);
        scheduleImperativePaint();
        scheduleOverlayUpdate();

        return () => {
            persistScaleRef.current();
            hostEl.removeEventListener('pointerdown', onHostPointerDown, { capture: true });
            hostEl.removeEventListener('pointermove', onHostPointerMove);
            hostEl.removeEventListener('wheel', onHostWheel);
            observer.disconnect();
            chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleVisibleRangeChange);
            chart.unsubscribeCrosshairMove(handleCrosshairMove);
            if (overlayFrameRef.current !== null) cancelAnimationFrame(overlayFrameRef.current);
            if (imperativeRafRef.current !== null) cancelAnimationFrame(imperativeRafRef.current);
            if (pendingHoverRafRef.current !== null) cancelAnimationFrame(pendingHoverRafRef.current);
            if (lowerCrosshairRafRef.current !== null) {
                cancelAnimationFrame(lowerCrosshairRafRef.current);
                lowerCrosshairRafRef.current = null;
            }
            lowerPaneHoverActiveRef.current = false;
            if (zoomAnimRafRef.current !== null) {
                cancelAnimationFrame(zoomAnimRafRef.current);
                zoomAnimRafRef.current = null;
            }
            if (wheelSettleTimerRef.current !== null) clearTimeout(wheelSettleTimerRef.current);
            syncChartPlotMetricsRef.current = () => {};
            chart.remove(); priceChartRef.current = null; priceSeriesRef.current = null;
            boundsSeriesRef.current = null; priceLinesRef.current = [];
            prevBoundsRef.current = null; prevAvwapSigRef.current = ''; prevAvwapLenRef.current = 0; previousBarCountRef.current = 0;
            firstBarTimeRef.current = 0; lastBarTimeRef.current = 0; committedBarsRef.current = []; committedBarTimesRef.current = []; committedTimeframeRef.current = timeframeRef.current; committedScaleKeyRef.current = '';
            avwapSeriesRef.current = null; upperBandSeriesRef.current = null; lowerBandSeriesRef.current = null;
            upperBand2SeriesRef.current = null; lowerBand2SeriesRef.current = null;
            upperBand3SeriesRef.current = null; lowerBand3SeriesRef.current = null;
            histCallWallSeriesRef.current = null; histPutWallSeriesRef.current = null;
            dvolUpperSeriesRef.current = null; dvolLowerSeriesRef.current = null;
            markersPluginRef.current = null;
        };
    }, [writeOhlcPill]);

    // Theme reactivity (Dark / Light mode) without tearing down chart instance
    useEffect(() => {
        const chart = priceChartRef.current;
        const candles = priceSeriesRef.current;
        if (!chart || !candles) return;
        const palette = getChartThemeColors(theme);
        const gridColor = theme === 'light' ? 'rgba(15, 23, 42, 0.06)' : 'rgba(55, 70, 91, 0.22)';
        const themeOptions = {
            layout: {
                background: { type: ColorType.Solid, color: palette.canvas },
                textColor: theme === 'light' ? palette.textPrimary : palette.textSecondary,
            },
            grid: {
                vertLines: { color: gridColor },
                horzLines: { color: gridColor },
            },
            rightPriceScale: { borderColor: palette.border },
            timeScale: { borderColor: palette.border },
        };
        chart.applyOptions(themeOptions);
        cvdChartRef.current?.applyOptions(themeOptions);
        deltaChartRef.current?.applyOptions(themeOptions);
        candles.applyOptions({
            upColor: palette.bull,
            downColor: palette.bear,
            wickUpColor: palette.bull,
            wickDownColor: palette.bear,
            priceLineColor: palette.bull,
        });
        cvdSeriesRef.current?.applyOptions({
            upColor: studySettings.style.upColor,
            downColor: studySettings.style.downColor,
            wickUpColor: studySettings.style.upColor,
            wickDownColor: studySettings.style.downColor,
        });
    }, [theme, hasEverHydrated, studyPaneOpen, activeOrderFlowStudy, studySettings.style.upColor, studySettings.style.downColor]);

    useEffect(() => {
        const chart = priceChartRef.current;
        const candles = priceSeriesRef.current;
        if (!chart || !candles || bars.length < 1) return;
        const previousRange = chart.timeScale().getVisibleLogicalRange();
        const previousCount = previousBarCountRef.current;
        const prevFirstSec = firstBarTimeRef.current;
        const prevLastSec = lastBarTimeRef.current;
        const newFirstSec = Number(bars[0].time);
        const newLastSec = Number(bars[bars.length - 1].time);
        const contextChanged = chartContextRef.current !== chartContextKey;
        const didPrependHistory = !contextChanged && prevFirstSec > 0 && newFirstSec < prevFirstSec;
        const wasAtRealtimeEdge = previousRange !== null && previousRange.to >= previousCount - 1.5;

        if (contextChanged || didPrependHistory || bars.length !== previousCount) {
            if (zoomAnimRafRef.current !== null) {
                cancelAnimationFrame(zoomAnimRafRef.current);
                zoomAnimRafRef.current = null;
            }
        }
        if (contextChanged) {
            userInteractedScaleRef.current = false;
        }

        const canIncrementalUpdate =
            !contextChanged &&
            bars.length > 0 &&
            prevFirstSec === newFirstSec &&
            (
                (previousCount === bars.length && newLastSec >= prevLastSec) ||
                (bars.length === previousCount + 1 && newLastSec > prevLastSec)
            );

        if (canIncrementalUpdate) {
            candles.update(bars[bars.length - 1]);
        } else {
            candles.setData(bars);
        }

        const savedScale = !replayActive ? loadPersistedChartScale(scaleContextKey) : null;
        if (contextChanged || previousRange === null || (didPrependHistory && !userInteractedScaleRef.current && savedScale)) {
            chartContextRef.current = chartContextKey;
            if (savedScale) {
                if (Number.isFinite(savedScale.barSpacing) && savedScale.barSpacing > 0) {
                    chart.timeScale().applyOptions({ barSpacing: savedScale.barSpacing });
                }
                const restored = computeRestoredLogicalRange(savedScale, bars);
                rangeSyncRef.current = true;
                chart.timeScale().setVisibleLogicalRange(restored);
                lastKnownLogicalRangeRef.current = restored;
                cvdChartRef.current?.timeScale().setVisibleLogicalRange(restored);
                deltaChartRef.current?.timeScale().setVisibleLogicalRange(restored);
                queueMicrotask(() => { rangeSyncRef.current = false; });
                if (
                    !savedScale.autoScale &&
                    savedScale.priceFrom !== null &&
                    savedScale.priceTo !== null &&
                    savedScale.priceTo > savedScale.priceFrom
                ) {
                    const pFrom = savedScale.priceFrom;
                    const pTo = savedScale.priceTo;
                    isManualPriceScaleRef.current = true;
                    chart.priceScale('right').setAutoScale(false);
                    chart.priceScale('right').setVisibleRange({ from: pFrom, to: pTo });
                    requestAnimationFrame(() => {
                        const c = priceChartRef.current;
                        if (c && isManualPriceScaleRef.current) {
                            c.priceScale('right').setAutoScale(false);
                            c.priceScale('right').setVisibleRange({ from: pFrom, to: pTo });
                        }
                    });
                } else {
                    isManualPriceScaleRef.current = false;
                    chart.priceScale('right').setAutoScale(true);
                }
            } else {
                isManualPriceScaleRef.current = false;
                chart.priceScale('right').setAutoScale(true);
                const reducedMotion =
                    typeof window !== 'undefined' &&
                    typeof window.matchMedia === 'function' &&
                    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                if (!initialZoomRevealDoneRef.current && !userInteractedScaleRef.current && !reducedMotion && bars.length > 20) {
                    initialZoomRevealDoneRef.current = true;
                    const targetFrom = Math.max(0, bars.length - INITIAL_VISIBLE_BAR_COUNT);
                    const targetTo = Math.max(1, bars.length - 1) + 5;
                    const startFrom = Math.max(0, targetFrom - Math.round(INITIAL_VISIBLE_BAR_COUNT * 0.36));
                    const startTo = targetTo + 8;
                    if (zoomAnimRafRef.current !== null) cancelAnimationFrame(zoomAnimRafRef.current);
                    const startTs = performance.now();
                    const durationMs = 360;
                    const step = (nowTs: number) => {
                        const c = priceChartRef.current;
                        if (!c || userInteractedScaleRef.current) {
                            zoomAnimRafRef.current = null;
                            return;
                        }
                        const t = Math.min(1, (nowTs - startTs) / durationMs);
                        const eased = 1 - (1 - t) ** 3;
                        const curFrom = startFrom + (targetFrom - startFrom) * eased;
                        const curTo = startTo + (targetTo - startTo) * eased;
                        c.timeScale().setVisibleLogicalRange({ from: curFrom, to: curTo });
                        simPositionsOverlayRef.current?.syncCoords();
                        if (t < 1) {
                            zoomAnimRafRef.current = requestAnimationFrame(step);
                        } else {
                            zoomAnimRafRef.current = null;
                            paintImperativeRef.current();
                        }
                    };
                    chart.timeScale().setVisibleLogicalRange({ from: startFrom, to: startTo });
                    zoomAnimRafRef.current = requestAnimationFrame(step);
                } else {
                    initialZoomRevealDoneRef.current = true;
                    showRecentBars(chart, bars.length);
                }
            }
        } else if (didPrependHistory && !userInteractedScaleRef.current) {
            showRecentBars(chart, bars.length);
        } else if (didPrependHistory && bars.length > previousCount) {
            const prependShift = nearestBarIndex(bars, prevFirstSec);
            const appendedDelta = wasAtRealtimeEdge ? Math.max(0, bars.length - previousCount - prependShift) : 0;
            const totalShift = prependShift + appendedDelta;
            chart.timeScale().setVisibleLogicalRange({
                from: previousRange.from + totalShift,
                to: previousRange.to + totalShift,
            });
        } else if (wasAtRealtimeEdge && bars.length > previousCount) {
            chart.timeScale().setVisibleLogicalRange({
                from: previousRange.from + (bars.length - previousCount),
                to: previousRange.to + (bars.length - previousCount),
            });
        } else {
            chart.timeScale().setVisibleLogicalRange(previousRange);
        }
        const barWindowChanged =
            contextChanged ||
            bars.length !== previousCount ||
            newFirstSec !== prevFirstSec ||
            newLastSec !== prevLastSec;
        committedBarsRef.current = bars;
        committedBarTimesRef.current = barTimes;
        committedTimeframeRef.current = timeframe;
        committedScaleKeyRef.current = scaleContextKey;
        committedReplayRef.current = replayActive;
        firstBarTimeRef.current = newFirstSec;
        lastBarTimeRef.current = newLastSec;
        previousBarCountRef.current = bars.length;
        paintImperativeRef.current();
        if (barWindowChanged) {
            syncChartPlotMetricsRef.current();
            setChartViewportVersion((v) => v + 1);
        }
        requestAnimationFrame(() => {
            syncChartPlotMetricsRef.current();
            setChartViewportVersion((v) => v + 1);
            if (barWindowChanged) {
                updateOverlayRef.current();
            }
        });
    }, [bars, chartContextKey, replayActive, scaleContextKey]);

    useEffect(() => {
        const bounds = boundsSeriesRef.current;
        const chart = priceChartRef.current;
        if (!bounds || !chart || bars.length < 1) return;
        if (isManualPriceScaleRef.current || !chart.priceScale('right').options().autoScale) {
            return;
        }
        const recentBars = bars.slice(-Math.min(INITIAL_VISIBLE_BAR_COUNT + 60, bars.length));
        const candleLow = Math.min(...recentBars.map((bar) => bar.low));
        const candleHigh = Math.max(...recentBars.map((bar) => bar.high));
        let lowBound: number;
        let highBound: number;
        if (!optionsDegraded && priceScaleFit === 'INCLUDE_WALLS') {
            const visibleLevels = [callWall, putWall, gammaFlip, maxPain, ...secondaryLevels.map((level) => level.price)].filter((lvl) => Number.isFinite(lvl) && lvl > 0);
            lowBound = visibleLevels.length ? Math.min(candleLow, ...visibleLevels) * 0.998 : candleLow * 0.999;
            highBound = visibleLevels.length ? Math.max(candleHigh, ...visibleLevels) * 1.002 : candleHigh * 1.001;
        } else {
            lowBound = candleLow * 0.999;
            highBound = candleHigh * 1.001;
        }
        const firstT = Number(recentBars[0].time);
        const lastT = Number(recentBars[recentBars.length - 1].time);
        const prev = prevBoundsRef.current;
        if (
            prev &&
            prev.len === recentBars.length &&
            prev.first === firstT &&
            prev.last === lastT &&
            Math.abs(prev.low - lowBound) <= 1 &&
            Math.abs(prev.high - highBound) <= 1
        ) {
            return;
        }
        prevBoundsRef.current = { low: lowBound, high: highBound, len: recentBars.length, first: firstT, last: lastT };
        bounds.setData([{ time: recentBars[0].time, value: lowBound }, { time: recentBars[recentBars.length - 1].time, value: highBound }]);
    }, [bars, callWall, gammaFlip, maxPain, priceScaleFit, putWall, secondaryLevels]);

    const d2WallLevels = useMemo(() => {
        if (!data.lab || !Array.isArray(data.lab.factors) || data.lab.factors.length === 0) return null;
        const rankings = computeIndependentRankings(contractsFromLabFactors(data.lab), data.lab.spot, {
            expiryScope: { label: 'ACTIVE', predicate: () => true },
            assumption: 'CALL_POS_PUT_NEG_ASSUMPTION',
        });
        const callRanking =
            optionsWallMetric === 'OI'
                ? rankings.call.oi
                : optionsWallMetric === 'NET_GEX'
                  ? rankings.call.netGex
                  : rankings.call.grossSideGex;
        const putRanking =
            optionsWallMetric === 'OI'
                ? rankings.put.oi
                : optionsWallMetric === 'NET_GEX'
                  ? rankings.put.netGex
                  : rankings.put.grossSideGex;
        return {
            calls: selectWallLevels(callRanking, optionsCallWallCount),
            puts: selectWallLevels(putRanking, optionsPutWallCount),
            metricTag:
                optionsWallMetric === 'OI' ? 'OI' : optionsWallMetric === 'NET_GEX' ? 'NET' : 'GEX',
        };
    }, [data.lab, optionsCallWallCount, optionsPutWallCount, optionsWallMetric]);

    useEffect(() => {
        const candles = priceSeriesRef.current;
        if (!candles) return;
        priceLinesRef.current.forEach((line) => candles.removePriceLine(line));
        const lines: IPriceLine[] = [];

        if (optionsDegraded || hideChartTools) {
            priceLinesRef.current = lines;
            requestAnimationFrame(() => updateOverlayRef.current());
            return;
        }

        if (ivWallsOnlyMode) {
            // Focus preset: render ONLY crisp IV Call/Put Walls & 1σ Expected Move Envelope
            lines.push(candles.createPriceLine({ price: ivWallSnapshot.callIvWall, color: '#F0B90B', lineWidth: 2, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: `CALL IV WALL (${ivWallSnapshot.atmIvPct.toFixed(0)}%)` }));
            lines.push(candles.createPriceLine({ price: ivWallSnapshot.putIvWall, color: '#38BDF8', lineWidth: 2, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: 'PUT IV WALL' }));
            lines.push(candles.createPriceLine({ price: ivWallSnapshot.upper1Sigma, color: 'rgba(240, 185, 11, 0.55)', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: '+1σ EM' }));
            lines.push(candles.createPriceLine({ price: ivWallSnapshot.lower1Sigma, color: 'rgba(56, 189, 248, 0.55)', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: '-1σ EM' }));
        } else {
            if (chartLayers.walls) {
                if (d2WallLevels) {
                    d2WallLevels.calls.forEach((lvl) => {
                        const pctLabel =
                            lvl.concentrationPct != null ? ` ${Math.round(lvl.concentrationPct)}%` : '';
                        lines.push(
                            candles.createPriceLine({
                                price: lvl.strike,
                                color: lvl.rank === 1 ? '#2fd8af' : 'rgba(47, 216, 175, 0.72)',
                                lineWidth: lvl.rank === 1 ? 2 : 1,
                                lineStyle: lvl.rank === 1 ? LineStyle.Solid : LineStyle.Dashed,
                                axisLabelVisible: true,
                                title: `C${lvl.rank} ${d2WallLevels.metricTag}${pctLabel}`,
                            }),
                        );
                    });
                    d2WallLevels.puts.forEach((lvl) => {
                        const pctLabel =
                            lvl.concentrationPct != null ? ` ${Math.round(lvl.concentrationPct)}%` : '';
                        lines.push(
                            candles.createPriceLine({
                                price: lvl.strike,
                                color: lvl.rank === 1 ? '#f05c73' : 'rgba(240, 92, 115, 0.72)',
                                lineWidth: lvl.rank === 1 ? 2 : 1,
                                lineStyle: lvl.rank === 1 ? LineStyle.Solid : LineStyle.Dashed,
                                axisLabelVisible: true,
                                title: `P${lvl.rank} ${d2WallLevels.metricTag}${pctLabel}`,
                            }),
                        );
                    });
                    if (optionsShowOriginalWall) {
                        if (callWall > 0 && d2WallLevels.calls[0] && Math.abs(callWall - d2WallLevels.calls[0].strike) > 1) {
                            lines.push(
                                candles.createPriceLine({
                                    price: callWall,
                                    color: 'rgba(47, 216, 175, 0.45)',
                                    lineWidth: 1,
                                    lineStyle: LineStyle.Dotted,
                                    axisLabelVisible: false,
                                    title: 'ORIG C1',
                                }),
                            );
                        }
                        if (putWall > 0 && d2WallLevels.puts[0] && Math.abs(putWall - d2WallLevels.puts[0].strike) > 1) {
                            lines.push(
                                candles.createPriceLine({
                                    price: putWall,
                                    color: 'rgba(240, 92, 115, 0.45)',
                                    lineWidth: 1,
                                    lineStyle: LineStyle.Dotted,
                                    axisLabelVisible: false,
                                    title: 'ORIG P1',
                                }),
                            );
                        }
                    }
                } else {
                    lines.push(candles.createPriceLine({ price: callWall, color: '#2fd8af', lineWidth: 2, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: 'CALL GEX · OI −8h' }));
                    lines.push(candles.createPriceLine({ price: putWall, color: '#f05c73', lineWidth: 2, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: 'PUT GEX · OI −8h' }));
                }
            }
            if (chartLayers.secondaryWalls) secondaryLevels.forEach((level) => lines.push(candles.createPriceLine({
                price: level.price, color: 'rgba(180, 192, 209, 0.7)', lineWidth: 1,
                lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `${level.dte}D`,
            })));
            if (chartLayers.gammaFlip && gammaFlip>0) lines.push(candles.createPriceLine({ price: gammaFlip, color: '#3da7ff', lineWidth: 2, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'GAMMA FLIP' }));
            if (chartLayers.maxPain) lines.push(candles.createPriceLine({ price: maxPain, color: '#d6dae1', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: 'MAX PAIN' }));
            if (showHistoricalIvWalls) {
                lines.push(candles.createPriceLine({ price: ivWallSnapshot.upper1Sigma, color: 'rgba(240, 185, 11, 0.55)', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: '+1σ IV' }));
                lines.push(candles.createPriceLine({ price: ivWallSnapshot.lower1Sigma, color: 'rgba(56, 189, 248, 0.55)', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: '-1σ IV' }));
            }
        }
        priceLinesRef.current = lines;
        requestAnimationFrame(() => updateOverlayRef.current());
    }, [callWall, chartLayers.gammaFlip, chartLayers.maxPain, chartLayers.secondaryWalls, chartLayers.walls, d2WallLevels, gammaFlip, hideChartTools, ivWallSnapshot, ivWallsOnlyMode, maxPain, optionsDegraded, optionsShowOriginalWall, putWall, secondaryLevels, showHistoricalIvWalls]);

    useEffect(() => {
        const showAvwap = chartLayers.avwap && !ivWallsOnlyMode && !hideChartTools;
        const sample = (points:typeof multiBandAvwap.center) =>
            candleSamples(points,barTimes,TIMEFRAME_SECONDS[timeframe],replayActive ? (replayCursorMs ?? 0)/1000 : Infinity);
        avwapSeriesRef.current?.setData(showAvwap ? sample(multiBandAvwap.center) : []);
        upperBandSeriesRef.current?.setData(showAvwap && showAvwapBands && avwapSettings.band1.enabled ? sample(multiBandAvwap.band1Upper) : []);
        lowerBandSeriesRef.current?.setData(showAvwap && showAvwapBands && avwapSettings.band1.enabled ? sample(multiBandAvwap.band1Lower) : []);
        upperBand2SeriesRef.current?.setData(showAvwap && showAvwapBands && avwapSettings.band2.enabled ? sample(multiBandAvwap.band2Upper) : []);
        lowerBand2SeriesRef.current?.setData(showAvwap && showAvwapBands && avwapSettings.band2.enabled ? sample(multiBandAvwap.band2Lower) : []);
        upperBand3SeriesRef.current?.setData(showAvwap && showAvwapBands && avwapSettings.band3.enabled ? sample(multiBandAvwap.band3Upper) : []);
        lowerBand3SeriesRef.current?.setData(showAvwap && showAvwapBands && avwapSettings.band3.enabled ? sample(multiBandAvwap.band3Lower) : []);
    }, [replayActive,replayCursorMs,barTimes, timeframe, anchorIndex, avwapSettings, chartContextKey, chartLayers.avwap, hideChartTools, ivWallsOnlyMode, multiBandAvwap, showAvwapBands]);

    type ExtraAnchor={tile?:number,onlyTf?:string,width?:1|2|3|4,opacity?:number,dash?:0|1|2,av?:AvwapSettings,vp?:typeof storeVpSettings,dp?:typeof deltaSettings,tp?:typeof tpoSettings,id:string,venue:string,time:number,hidden:boolean,end?:number,profile?:boolean,locked?:boolean,name?:string,color?:string,bands?:boolean,group?:string,deleted?:boolean,source?:typeof avwapSettings.priceSource,period?:typeof tpoSettings.periodMinutes,clock?:boolean,rows?:number,kind?:"delta"|"tpo"|"cvd",va?:number,sd?:number,watch?:boolean,favorite?:boolean,trail?:boolean};
    const [floating,setFloating]=useState(false);
    const rightSidebarPanel = useUx21Store((s) => s.rightSidebarPanel);
    const setRightSidebarPanel = useUx21Store((s) => s.setRightSidebarPanel);
    const liquidityDensityMode = liquidityHeatmapSettings.densityMode;
    const setLiquidityDensityMode = useCallback(
        (mode: LiquidityDensityMode | ((prev: LiquidityDensityMode) => LiquidityDensityMode)) => {
            const resolved = typeof mode === 'function' ? mode(liquidityHeatmapSettings.densityMode) : mode;
            setLiquidityHeatmapSettings({ densityMode: resolved });
        },
        [liquidityHeatmapSettings.densityMode, setLiquidityHeatmapSettings],
    );
    const [editing,editStudy]=useState<string|null>(null);
    const [extras,setExtras]=useState<ExtraAnchor[]>([]);
    const [anchorsReady,setAnchorsReady]=useState(false);
    const [studyTemplates,setStudyTemplates]=useState<StudyTemplateRecord[]>([]);
    const [studyTemplateName,setStudyTemplateName]=useState('');
    const [selectedTemplateByStudy,setSelectedTemplateByStudy]=useState<Record<string,string>>({});
    useEffect(()=>{
        try {
            const rows=JSON.parse(localStorage.getItem('btc-extra-anchors-v1') || '[]');
            setExtras(Array.isArray(rows)?rows.filter(x=>x && typeof x.id==='string' && Number.isFinite(x.time)):[]);
            setStudyTemplates(listStudyTemplates());
            setAnchorsReady(true);
        } catch {setDrawingStatus('Saved anchors unavailable');}
    },[]);
    useEffect(()=>{if(!anchorsReady)return;try{localStorage.setItem('btc-extra-anchors-v1',JSON.stringify(extras));}
        catch{setDrawingStatus('Could not save additional VWAP anchors');}},[extras,anchorsReady]);
    const [pickAnchor,setPickAnchor]=useState<string|null>(null);
    const session=useMemo(()=>auctionWindow(bars,layout.session,TIMEFRAME_SECONDS[timeframe]),[bars,layout.session,timeframe]);
    const origins=useMemo(()=>confirmedOrigins(bars,TIMEFRAME_SECONDS[timeframe],observationAsOfMs/1000),[bars,timeframe,observationAsOfMs]);
    const [filterTf,setFilterTf]=useState('');
    const paneDrag=useRef<Study|null>(null);
    const [selection,selectStudies]=useState<string[]>([]);
    const [drawingClipboard,copyDrawings]=useState<DrawingObject[]>([]);
    const [drawingIds,setDrawingIds]=useState<string[]>([]);
    const [favorites,showFavorites]=useState(false);
    const [clipboard,copyStudies]=useState<ExtraAnchor[]>([]);
    useEffect(()=>{
        const cancel=(e:KeyboardEvent)=>{if(e.key==='Escape')setPickAnchor(null)};
        window.addEventListener('keydown',cancel);
        return ()=>window.removeEventListener('keydown',cancel);
    },[]);
    const [objectSearch,setObjectSearch]=useState('');
    const [pastExtras,setPastExtras]=useState<ExtraAnchor[][]>([]);
    function editExtras(next:ExtraAnchor[]){
        setPastExtras(h=>[...h.slice(-39),extras]);
        setExtras(next);
    }
    const updateExtra=(id:string,patch:Partial<ExtraAnchor>)=>editExtras(extras.map(x=>x.id===id?{...x,...patch}:x));
    const configFor = useCallback((x:ExtraAnchor)=>({
        av:x.av??{...avwapSettings,anchorMode:'MANUAL' as const,anchorTime:x.time,locked:false,priceSource:x.source??avwapSettings.priceSource,lineColor:x.color??avwapSettings.lineColor,bandsEnabled:x.bands??false,band1:{...avwapSettings.band1,multiplier:x.sd??avwapSettings.band1.multiplier}},
        vp:x.vp?{...x.vp,extendRight:!x.end}:{...storeVpSettings,extendRight:!x.end,extendLeft:false,rowSize:x.rows??storeVpSettings.rowSize,valueAreaPercent:x.va??storeVpSettings.valueAreaPercent,pocColor:x.color??storeVpSettings.pocColor},
        dp:x.dp?{...x.dp,extendRight:!x.end}:{...deltaSettings,anchorMode:'INDEPENDENT' as const,extendRight:!x.end,extendLeft:false,rowSize:x.rows??deltaSettings.rowSize,valueAreaPercent:x.va??deltaSettings.valueAreaPercent},
        tp:x.tp?{...x.tp,extendRight:!x.end}:{...tpoSettings,enabled:true,anchorMode:'FIXED_RANGE' as const,extendRight:!x.end,extendLeft:false,periodMinutes:x.period??tpoSettings.periodMinutes,valueAreaPercent:x.va??tpoSettings.valueAreaPercent},
    }),[avwapSettings,storeVpSettings,deltaSettings,tpoSettings]);
    function freezeStudy(x:ExtraAnchor):ExtraAnchor {
        const {av,vp,dp,tp}=configFor(x);
        return {...x,...(x.kind==='cvd'?{}:x.kind==='delta'?{dp}:x.kind==='tpo'?{tp}:x.profile?{vp}:{av})};
    }
    const onChart = extras.filter(x => x.venue === marketVenue && !x.deleted && x.kind !== 'cvd' && (x.tile ?? 1) === 1);
    function addStudy(key: StudyKey) {
        const source = key === 'tpo' ? bars : studyBars;
        if (!source.length) return;
        const visible = visibleTimeBounds ? source.filter(row =>
            Number(row.time) >= visibleTimeBounds.fromSec && Number(row.time) <= visibleTimeBounds.toSec) : [];
        const range = visible.length > 1 ? visible : source.slice(-100);
        const n = extras.filter(x => x.venue === marketVenue && x.name?.startsWith(studyNames[key]+' #')).length;
        const palette = ['#26d5c1','#ffb35b','#ab94ff','#59baff','#fa819c','#b4e068'];
        const profile = key !== 'vw' && key !== 'av';
        // A new fixed-range profile starts in its own part of the viewport.
        const span = Math.max(1, Math.ceil(range.length / 3));
        const stop = profile ? Math.max(0, range.length - 1 - (n % 3) * span) : range.length - 1;
        const start = profile ? Math.max(0, stop - span + 1) : Math.floor(stop * (n % 6) / 7);
        const item = freezeStudy({
            id: crypto.randomUUID(), name: studyNames[key]+' #'+(n+1), venue: marketVenue,
            time: Number(range[start].time), end: profile ? Number(range[stop].time) : undefined,
            profile, kind: key === 'delta' || key === 'tpo' ? key : undefined,
            bands: key === 'av', hidden: false, color: palette[onChart.length % palette.length],
        });
        if (item.vp) item.vp = {...item.vp, showPriceLabels:false};
        editExtras([...extras, item]);
    }
    const studyShelf = shelfHost && createPortal(<IndicatorShelf
        ready={anchorsReady && studyBars.length > 0}
        rows={onChart.map(x => ({ ...x, name:x.name || (x.profile ? 'Profile' : 'VWAP'),
            color: x.profile ? x.vp?.pocColor ?? x.color ?? '#9d8df8' : configFor(x).av.lineColor }))}
        add={addStudy}
        act={(id,action)=>{
            const item = onChart.find(x=>x.id === id);
            if (!item) return;
            if (action === 'toggle') return updateExtra(id,{hidden:!item.hidden});
            if (action === 'copy') {
                const copy = cloneStudyForDuplicate(freezeStudy(item),crypto.randomUUID(),
                    {group:undefined,name:(item.name || 'Study')+' copy '+(extras.length+1)});
                return editExtras([...extras,copy]);
            }
            if (item.locked) return;
            if (action === 'remove') return updateExtra(id,{deleted:true,watch:false});
            closeShelf?.();
            if (action === 'settings') editStudy(id);
            else setPickAnchor(action === 'end' ? 'end:'+id : id);
        }}
    />,shelfHost);
    function pasteStudies(tile:number){
                            const groups=new Map<string,string>();
                            const pasted=clipboard.map(x=>{
                                if(x.group&&!groups.has(x.group))groups.set(x.group,crypto.randomUUID());
                                return {...freezeStudy(x),tile,id:crypto.randomUUID(),group:x.group?groups.get(x.group):undefined,watch:false,locked:false,venue:marketVenue};
                            });
                            editExtras([...extras,...pasted]);selectStudies([]);
    }
    const selectedCopies=()=>extras.filter(x=>!x.deleted&&x.venue===marketVenue&&(selection.includes(x.id)||x.group&&extras.some(y=>selection.includes(y.id)&&y.group===x.group))).map(freezeStudy);
    function duplicateAt(x:ExtraAnchor,time=x.time){
        const group=x.group?crypto.randomUUID():undefined;
        const members=extras.filter(r=>r===x||x.group&&r.group===x.group&&!r.deleted);
        const copies=members.map(r=>{
            const moved=time!==x.time;
            const original=freezeStudy(r);
            const cloned=cloneStudyForDuplicate(original,crypto.randomUUID(),{
                group,
                time,
                end:r.end===undefined?undefined:time+r.end-r.time,
                name:(r.name||r.kind||(r.profile?'Profile':'VWAP'))+' copy',
            });
            if(moved&&cloned.av){
                cloned.av={...cloned.av,anchorMode:'MANUAL' as const,anchorTime:time};
            }
            return cloned;
        });
        editExtras([...extras,...copies]);
    }
    function linkSelection(){
        const selected=extras.filter(x=>selection.includes(x.id)&&x.venue===marketVenue&&!x.deleted);
        if(selected.length<2||selected.some(x=>x.locked)){setDrawingStatus('Select at least two unlocked studies');return}
        const {time}=selected[0],group=crypto.randomUUID();
        editExtras(extras.map(x=>!selected.includes(x)?x:{...x,group,time,end:x.end?x.end+time-x.time:undefined,av:x.av?{...x.av,anchorTime:time,anchorMode:'MANUAL'}:undefined}));
    }
    function newPair(time:number,side:string){
        const group=crypto.randomUUID();
        editExtras([...extras,...[false,true].map(profile=>freezeStudy({id:crypto.randomUUID(),group,venue:marketVenue,time,hidden:false,profile,name:'Swing '+side+(profile?' · Profile':' · VWAP')}))]);
    }
    function scope(value:string|undefined,change:(value:string|undefined)=>void,disabled=false){
        return <select disabled={disabled} className="min-w-0 bg-[var(--bg-surface)]" aria-label="Show on timeframe" value={value??''} onChange={e=>change(e.target.value||undefined)}>
            <option value="">All intervals</option>{Object.keys(TIMEFRAME_SECONDS).map(t=><option key={t}>{t}</option>)}
        </select>;
    }
    const selectedStudy=extras.find(x=>x.id===editing&&!x.deleted&&x.venue===marketVenue);
    const profileRefs=useRef(new Map<string,{draw:()=>void}>());
    function settingsFor(x:ExtraAnchor){
        const {av,vp,dp,tp}=configFor(x);
        const range={startTime:x.time,endTime:x.end??Number(bars.at(-1)?.time??x.time)};
        function updateRange(next:CoordinateRangeUpdater){
            const result=typeof next==='function'?next(range):next;
            if(!result)return;
            const linked=extras.filter(other=>other.id===x.id||x.group&&other.group===x.group);
            if(linked.some(other=>other.locked))return;
            editExtras(extras.map(other=>!linked.includes(other)?other:{...other,time:result.startTime,end:other===x?result.endTime:other.end?other.end+result.startTime-x.time:undefined}));
        }
        const preset:ReturnType<typeof useUx21Store.getState>['requestVpAction']=(action,key)=>{
            const last=Number(bars.at(-1)?.time);
            if(!last||key==='FREE_HOLD')return;
            const day=Math.floor(last/86400)*86400;
            const start=action==='FIT_VISIBLE'?visibleTimeBounds?.fromSec:key==='PREV_SESSION'?day-86400:key==='WEEKLY'?day-((new Date(day*1000).getUTCDay()+6)%7)*86400:day;
            if(start)updateRange({startTime:Math.floor(start),endTime:action==='FIT_VISIBLE'?Math.floor(visibleTimeBounds?.toSec??last):key==='PREV_SESSION'?day-1:last});
        };
        const applyRange=(right:boolean)=>({end:right?undefined:x.end??range.endTime});
        return <IndicatorSettingsModal key={x.id} instanceName={x.name||'Copy '+(extras.indexOf(x)+1)} riskSettings={riskSettings} onRiskSettingsChange={()=>{}} instance={{
            activeSettingsModal:x.kind==='tpo'?'TPO':x.kind==='delta'?'DELTA':x.profile?'VP':'AVWAP',
            setActiveSettingsModal:()=>editStudy(null),
            avwapSettings:av,setAvwapSettings:next=>updateExtra(x.id,{av:next}),
            vpSettings:vp,setVpSettings:next=>updateExtra(x.id,{vp:next,...applyRange(next.extendRight)}),
            deltaSettings:dp,setDeltaSettings:next=>updateExtra(x.id,{dp:next,...applyRange(next.extendRight)}),
            tpoSettings:tp,setTpoSettings:next=>updateExtra(x.id,{tp:next,...applyRange(next.extendRight)}),
            vpRange:range,deltaRange:range,tpoRange:range,setVpRange:updateRange,setDeltaRange:updateRange,setTpoRange:updateRange,
            requestVpAction:preset,requestDeltaAction:preset,requestTpoAction:preset,
        }}/>;
    }
    const profileCanvas=useRef<HTMLCanvasElement>(null);
    const allProfiles=useMemo(()=>extras.filter(x=>x.profile && !x.deleted && !x.hidden && x.venue===marketVenue && !hideChartTools && !ivWallsOnlyMode).flatMap(x=>{
        const {vp,dp,tp}=configFor(x);
        const cfg=x.kind==='delta'?dp:x.kind==='tpo'?tp:vp;

        const profileBars=x.clock||x.kind==='tpo'?bars:studyBars;
        const start=cfg.extendLeft?Number(profileBars[0]?.time):x.time;
        if(!hasAnchoredCoverage(profileBars,start))return [];
        const selected=profileBars.filter(b=>Number(b.time)>=start && Number(b.time)<=(x.end??Infinity) && (!replayActive || Number(b.time)*1000<=(replayCursorMs??0)));
        if(!selected.length)return [];
        const va=cfg.valueAreaPercent;
        const tpo=x.kind==='tpo'?calculateFixedRangeTpoProfile(selected,0,selected.length-1,tp):null;
        if(x.kind==='tpo'&&!tpo)return [];
        const composite=tpo&&tp.anchorMode==='AUTO_SESSIONS'?calculateCompleteTpoProfiles(selected,tp):null;
        const grid=x.kind==='delta'?dp:vp;
        const rows=calculateBarApproximatedVolumeProfile(selected,0,selected.length-1,grid);
        const levels=tpo?{poc:tpo.tpoPoc,vah:tpo.tpoVah,val:tpo.tpoVal}:computeProfileLevels(rows,va/100);
        const summary=x.kind==='delta'?calculateDeltaProfile(rows,levels,{valueAreaFraction:va/100}):null;
        const begin=Math.max(0,barTimes.findLastIndex(t=>t<=start));
        const finish=x.end?barTimes.findLastIndex(t=>t<=x.end!):bars.length-1;
        const dominant=rows.reduce<typeof rows[number]|undefined>((a,b)=>Math.abs(b.delta)>Math.abs(a?.delta??0)?b:a,undefined);
        const trail=(x.trail||vp.showDevelopingPoc||vp.showDevelopingVa)&&!tpo?calculateDevelopingVolumeProfile(selected,0,selected.length-1,grid,va/100):[];
        const tested=new Set<number>();
        if(x.end&&levels){
            const prices=[levels.poc,levels.val,levels.vah,dominant?.price];
            for(const b of profileBars){
                if(Number(b.time)<=x.end||(replayActive&&Number(b.time)*1000>(replayCursorMs??0)))continue;
                for(const price of prices)if(price!==undefined&&b.low<=price&&b.high>=price)tested.add(price);
            }
        }
        return levels?[{x,rows,levels,trail,tested,dominant,summary,begin,finish,tpo,composite,vp,dp,tp}]:[];
    }),[configFor,tfVisibilityKey,barTimes,bars,tpoSettings,extras,marketVenue,hideChartTools,ivWallsOnlyMode,studyBars,replayActive,replayCursorMs,storeVpSettings.valueAreaPercent]);
    function profileVisible({x,vp,dp,tp}:typeof allProfiles[number],tile:number,tf:ChartTimeframe){
        const config=x.kind==='delta'?dp:x.kind==='tpo'?tp:vp;
        return (x.tile??1)===tile&&(!x.onlyTf||x.onlyTf===tf)&&config.visibleTimeframes?.[tf.toLowerCase() as typeof tfVisibilityKey]!==false;
    }
    const extraProfiles=useMemo(()=>allProfiles.filter(p=>profileVisible(p,1,timeframe)),[allProfiles,timeframe]);
    useEffect(()=>{
        const canvas=profileCanvas.current;
        const ctx=canvas?.getContext('2d');
        if(!canvas||!ctx||!extraProfiles.length)return;
        let frame=0,last='';
        function draw(){
            frame=requestAnimationFrame(draw);
            const series=priceSeriesRef.current,chart=priceChartRef.current;
            if(!series||!chart||!canvas||!ctx)return;
            const w=canvas.clientWidth,h=canvas.clientHeight,d=window.devicePixelRatio||1;
            const range=chart.timeScale().getVisibleLogicalRange();
            const signature=[w,h,d,range?.from,range?.to,series.coordinateToPrice(0),series.coordinateToPrice(h),chart.timeScale().width()].join('/');
            if(last===signature)return;
            last=signature;
            canvas.width=w*d;canvas.height=h*d;ctx.scale(d,d);
            for(const {x,levels,trail,dominant,tested} of extraProfiles){
                profileRefs.current.get(x.id)?.draw();
                const index=barTimes.findLastIndex(t=>t<=x.time);
                const left=chart.timeScale().logicalToCoordinate(Math.max(0,index) as import('lightweight-charts').Logical);
                if(left===null)continue;
                const right=x.end?chart.timeScale().logicalToCoordinate(barTimes.findLastIndex(t=>t<=x.end!) as import('lightweight-charts').Logical):chart.timeScale().width();
                if(right===null||right<0||left>w)continue;
                const start=Math.max(0,left);
                const color=x.color??'#38bdf8';
                ctx.fillStyle=color;ctx.font='11px sans-serif';
                if(!x.trail&&!x.end)continue;
                for(const field of ['poc','vah','val','deltaPoc','vwap'] as const){
                    if(!x.trail||!trail.length)break;
                    ctx.strokeStyle=field==='deltaPoc'?'#fb923c':field==='vwap'?'#a78bfa':color;
                    ctx.beginPath();
                    for(const point of trail){
                        const price=point[field];
                        if(price==null)continue;
                        const px=chart.timeScale().logicalToCoordinate(barTimes.findLastIndex(t=>t<=point.time) as import('lightweight-charts').Logical);
                        const py=series.priceToCoordinate(price);
                        if(px!==null&&py!==null)ctx.lineTo(px,py);
                    }
                    ctx.stroke();
                }
                if (x.vp && !x.vp.showPriceLabels) continue;
                const labels:[string,number][]=[['VAH',levels.vah],['POC',levels.poc],['VAL',levels.val]];
                if(x.kind==='delta'&&dominant)labels.push(['Δ POC',dominant.price]);
                for(const [label,value] of labels){
                    const y=series.priceToCoordinate(value);
                    if(y===null)continue;
                    if(!x.end)continue;
                    ctx.fillText((x.name||x.kind?.toUpperCase()||'VP')+' '+label+' '+value.toFixed(1)+(x.end&&x.end<barTimes.at(-1)!?(tested.has(value)?' tested':' untouched'):''),start+3,y-3);
                }
            }
        }
        draw();return ()=>cancelAnimationFrame(frame);
    },[extraProfiles,barTimes,chartContextKey]);
    const extraAvwap=useCallback((item:ExtraAnchor,idx:number)=>{
        const {av}=configFor(item);
        const sums=av.priceSource===avwapSettings.priceSource?avwapPrefixSums:buildAvwapPrefixSums(studyBars,av.priceSource);
        return computeMultiBandAvwapFromPrefixSums(sums,idx,av,studyBars);
    },[configFor,avwapPrefixSums,studyBars,avwapSettings]);
    const extraLines=useRef(new Map<string,LineSeriesApi>());
    useEffect(()=>{
        const chart=priceChartRef.current;
        const lines=extraLines.current;
        return ()=>{
            if(chart && chart===priceChartRef.current) for(const line of lines.values()) chart.removeSeries(line);
            lines.clear();
        };
    },[chartContextKey]);
    useEffect(()=>{
        const chart=priceChartRef.current;
        if(!chart)return;
        const lines=extraLines.current;
        const used=new Set<string>();
        for(const item of extras){
            if((item.tile??1)!==1||item.onlyTf&&item.onlyTf!==timeframe||item.profile||item.deleted||item.hidden||item.venue!==marketVenue||hideChartTools||ivWallsOnlyMode)continue;
            const {av}=configFor(item);
            const idx=resolveStudyAnchor(av.anchorMode,item.time);
            if(idx<0 || av.anchorMode==='MANUAL'&&!hasAnchoredCoverage(studyBars,item.time))continue;
            if(item.kind==='cvd')continue;
            const values=extraAvwap(item,idx);
            const keys: (keyof typeof values)[]=['center'];
            if(av.bandsEnabled){
                if(av.band1.enabled)keys.push('band1Upper','band1Lower');
                if(av.band2.enabled)keys.push('band2Upper','band2Lower');
                if(av.band3.enabled)keys.push('band3Upper','band3Lower');
            }
            for(const key of keys){
                const id=item.id+key;
                used.add(id);
                let line=lines.get(id);
                if(!line){
                    line=chart.addSeries(LineSeries,{lineWidth:key==='center'?2:1,lineStyle:key==='center'?0:2,priceLineVisible:false,lastValueVisible:false});
                    lines.set(id,line);
                }
                const style=key==='center'?{color:av.lineColor,lineWidth:av.lineWidth,lineStyle:av.lineStyle}:key.startsWith('band1')?av.band1:key.startsWith('band2')?av.band2:av.band3;
                line.applyOptions({color:style.color,lineWidth:style.lineWidth as 1|2|3|4,lineStyle:style.lineStyle==='DASHED'?2:style.lineStyle==='DOTTED'?1:0,title:item.name||'AVWAP '+(extras.indexOf(item)+1)});
                line.setData(candleSamples(values[key],barTimes,TIMEFRAME_SECONDS[timeframe],replayActive?(replayCursorMs??0)/1000:Infinity));
            }
        }
        for(const [id,line] of lines)if(!used.has(id)){chart.removeSeries(line);lines.delete(id);}
    },[extras,marketVenue,hideChartTools,ivWallsOnlyMode,studyBars,avwapPrefixSums,avwapSettings,barTimes,timeframe,replayActive,replayCursorMs,chartContextKey]);
    const tileLines=useMemo(()=>{
        const result:Record<number,TileLine[]>={2:[],3:[],4:[]};
        if(hideChartTools||ivWallsOnlyMode)return result;
        for(const x of extras){
            if(!x.tile||x.tile<2||x.tile>layout.grid||x.hidden||x.deleted||x.profile||x.venue!==marketVenue)continue;
            const tf=replayActive?timeframe:layout.intervals?.[x.tile]??timeframe;
            if(x.onlyTf&&x.onlyTf!==tf)continue;
            const lines=result[x.tile];
            if(x.kind==='cvd'){
                if(!bars.length||Number(bars[0].time)>x.time)continue;
                let value=0;
                lines.push({cvd:true,points:deltaBars.filter(b=>Number(b.time)>=x.time).map(b=>({time:b.time,value:value+=b.value})),options:{title:x.name||'Anchored Δ',color:studyHexToRgba(x.color??'#a78bfa',(x.opacity??100)/100),lineWidth:x.width??2,lineStyle:x.dash??0}});
                continue;
            }
            const {av}=configFor(x);
            const idx=resolveStudyAnchor(av.anchorMode,x.time);
            if(idx<0||!studyBars.length||av.anchorMode==='MANUAL'&&!hasAnchoredCoverage(studyBars,x.time))continue;
            const values=extraAvwap(x,idx);
            const add=(key:keyof typeof values,style:Pick<typeof av.band1,'color'|'lineWidth'|'lineStyle'>)=>{
                lines.push({points:values[key],options:{title:x.name||'AVWAP',color:style.color,lineWidth:style.lineWidth as 1|2|3|4,lineStyle:style.lineStyle==='DASHED'?2:style.lineStyle==='DOTTED'?1:0}});
            };
            add('center',{color:av.lineColor,lineWidth:av.lineWidth,lineStyle:av.lineStyle});
            if(av.bandsEnabled)for(const k of ['band1','band2','band3'] as const){
                if(av[k].enabled){add(`${k}Upper`,av[k]);add(`${k}Lower`,av[k])}
            }
        }
        return result;
    },[layout.grid,layout.intervals,extras,marketVenue,hideChartTools,ivWallsOnlyMode,bars,deltaBars,studyBars,configFor,extraAvwap,resolveStudyAnchor,replayActive,timeframe]);
    function tileProfiles(tile:number,view:TileProjection){
        const {chartRef,priceSeriesRef,bars,times,tf}=view;
        return allProfiles.filter(p=>profileVisible(p,tile,tf)).map(({x,rows,levels,trail,vp,dp,tp,tpo,composite,summary})=>{
                    const common={chartRef,priceSeriesRef,bars,theme};
                    const begin=times.findLastIndex(t=>t<=x.time),finish=x.end?times.findLastIndex(t=>t<=x.end!):times.length-1;
                    if(begin<0||finish<begin||x.time>=times[times.length-1]+TIMEFRAME_SECONDS[tf])return null;
                    const register=(handle:{draw:()=>void}|null)=>{view.register(x.id,handle)};
                    if(tpo)return <TpoAndDeltaProfileCanvas key={x.id} ref={register} {...common} tpoSettings={tp} tpoProfile={tpo} tpoComposite={composite} tpoRangeStartIndex={begin} tpoRangeEndIndex={finish} showTpo/>;
                    if(summary)return <DeltaProfileCanvas key={x.id} ref={register} {...common} deltaSummary={summary} vpRangeStartIndex={begin} vpRangeEndIndex={finish} vpSettings={vp} deltaRangeStartIndex={begin} deltaRangeEndIndex={finish} settings={dp} visible/>;
                    return <FixedRangeVolumeProfileCanvas key={x.id} ref={register} {...common} barTimes={times} timeframeSeconds={TIMEFRAME_SECONDS[tf]} profile={rows} profileLevels={levels} developingPoints={trail} rangeStartIndex={begin} rangeEndIndex={finish} settings={vp} visible/>;
                });
    }
    function anchorAt(clientX:number){
        const host=chartHostRef.current;
        if(!host)return null;
        const t=Number(priceChartRef.current?.timeScale().coordinateToTime(clientX-host.getBoundingClientRect().left));
        return Number.isFinite(t)&&t>0?t:null;
    }
    function saveExtra(id:string,time:number){
        if(id.startsWith('split:')){
            const x=extras.find(r=>r.id===id.slice(6));
            if(!x||x.locked||time<=x.time||time>(x.end??Infinity)){setDrawingStatus('Pick a candle inside this profile');return;}
            const before=(x.clock||x.kind==='tpo'?bars:studyBars).findLast(b=>Number(b.time)<time&&Number(b.time)>=x.time);
            if(!before){setDrawingStatus('Select a later split');return;}
            editExtras([...extras,{...x,id:crypto.randomUUID(),end:Number(before.time),group:undefined,watch:false,name:'Split A'},{...x,id:crypto.randomUUID(),time,group:undefined,watch:false,name:'Split B'}]);
        }else if(id.startsWith('end:')){
            const x=extras.find(r=>r.id===id.slice(4));
            if(x && time>=x.time)updateExtra(x.id,{end:time});
            else {setDrawingStatus('Choose an end after the anchor');return;}
        }else{
            const old=extras.find(x=>x.id===id);
            if(old){
                const linked=extras.filter(x=>x.id===id || (old.group && x.group===old.group));
                if(linked.some(x=>x.locked)){setDrawingStatus('Unlock linked anchors first');setPickAnchor(null);return;}
                editExtras(extras.map(x=>linked.includes(x)?{...x,av:x.av?{...x.av,anchorTime:time,anchorMode:'MANUAL'}:undefined,time,end:x.end?time+x.end-x.time:undefined}:x));
            }else editExtras([...extras,freezeStudy({id,time,bands:id.startsWith('center:')?false:avwapSettings.bandsEnabled,venue:marketVenue,hidden:false,profile:/^(vp|delta|tpo):/.test(id),kind:id.startsWith('delta:')?'delta':id.startsWith('tpo:')?'tpo':id.startsWith('cvd:')?'cvd':undefined})]);
        }
        setPickAnchor(null);
    }

    const firstBarTime = bars[0]?.time;
    const lastBarTime = bars[bars.length - 1]?.time;
    const barCount = bars.length;

    // Initial boot animation and curtain are owned at full-mainframe level in CalmMarketTerminal.tsx
    // so header, chart, lower dock, and right drawers all reveal and zoom in together seamlessly.

    // Hybrid Historical IV Walls: stepped observed OI walls strictly forward + Deribit DVOL +-1 sigma corridor
    useEffect(() => {
        const callSeries = histCallWallSeriesRef.current;
        const putSeries = histPutWallSeriesRef.current;
        const dvolUpper = dvolUpperSeriesRef.current;
        const dvolLower = dvolLowerSeriesRef.current;
        const currentBars = barsRef.current;
        if (!callSeries || !putSeries || !dvolUpper || !dvolLower || !currentBars.length) return;
        const shouldShow = !optionsDegraded && !hideChartTools && (showHistoricalIvWalls || ivWallsOnlyMode) && ivHistory;
        if (!shouldShow || !ivHistory) {
            callSeries.setData([]);
            putSeries.setData([]);
            dvolUpper.setData([]);
            dvolLower.setData([]);
            return;
        }

        const contiguousSnaps = [...ivHistory.observedWalls]
            .sort((a,b)=>a.timestampMs-b.timestampMs);
        const callPts: Array<{ time: DemoMarketBar['time']; value: number } | { time: DemoMarketBar['time'] }> = [];
        const putPts: Array<{ time: DemoMarketBar['time']; value: number } | { time: DemoMarketBar['time'] }> = [];

        if (contiguousSnaps.length > 0) {
            const firstSnapMs = contiguousSnaps[0].timestampMs;
            let sIdx = 0;
            for (const bar of currentBars) {
                const rawTime = Number(bar.time);
                const barMs = rawTime > 1e11 ? rawTime : rawTime * 1000;
                if (barMs < firstSnapMs) continue; // Strict forward projection only
                while (sIdx + 1 < contiguousSnaps.length && contiguousSnaps[sIdx + 1].timestampMs <= barMs) sIdx++;
                const active = contiguousSnaps[sIdx];
                if (!active || barMs - active.timestampMs > 90 * 60000) {
                    callPts.push({time:bar.time});
                    putPts.push({time:bar.time});
                    continue;
                }
                if (active.callIvWall > 0) callPts.push({ time: bar.time, value: active.callIvWall });
                if (active.putIvWall > 0) putPts.push({ time: bar.time, value: active.putIvWall });
            }
        }
        callSeries.setData(callPts);
        putSeries.setData(putPts);

        const corridor = [...(ivHistory.dvolCorridor ?? [])].sort((a,b)=>a.timestampMs-b.timestampMs);
        const dvolUpPts: Array<{ time: DemoMarketBar['time']; value: number } | { time: DemoMarketBar['time'] }> = [];
        const dvolLowPts: Array<{ time: DemoMarketBar['time']; value: number } | { time: DemoMarketBar['time'] }> = [];
        if (corridor.length > 0) {
            const firstDvolMs = corridor[0].timestampMs;
            let dIdx = 0;
            for (const bar of currentBars) {
                const rawTime = Number(bar.time);
                const barMs = rawTime > 1e11 ? rawTime : rawTime * 1000;
                if (barMs < firstDvolMs) continue;
                while (dIdx + 1 < corridor.length && corridor[dIdx + 1].timestampMs <= barMs) dIdx++;
                const pt = corridor[dIdx];
                if (!pt || barMs - pt.timestampMs >= 3600000) {
                    dvolUpPts.push({time:bar.time});
                    dvolLowPts.push({time:bar.time});
                    continue;
                }
                if (pt.upper1Sigma > 0) dvolUpPts.push({ time: bar.time, value: pt.upper1Sigma });
                if (pt.lower1Sigma > 0) dvolLowPts.push({ time: bar.time, value: pt.lower1Sigma });
            }
        }
        dvolUpper.setData(dvolUpPts);
        dvolLower.setData(dvolLowPts);
    }, [barCount, firstBarTime, hideChartTools, lastBarTime, ivHistory, ivWallSnapshot, ivWallsOnlyMode, optionsDegraded, showHistoricalIvWalls]);

    // Native Strategy + Historical IV Wall Shift & Reaction Markers
    useEffect(() => {
        const plugin = markersPluginRef.current;
        const currentBars = barsRef.current;
        if (!plugin || !currentBars.length) return;
        if (hideChartTools) {
            plugin.setMarkers([]);
            return;
        }
        const markers: SeriesMarker<Time>[] = [];
        const firstTime = Number(currentBars[0].time);
        const lastTime = Number(currentBars[currentBars.length - 1].time);

        if (showStrategyMarkers && strategyMarkers.length > 0) {
            for (const m of strategyMarkers) {
                if (m.time < firstTime - 86_400 || m.time > lastTime + 86_400) continue;
                const nearest = currentBars[nearestBarIndex(currentBars, m.time)];
                if (!nearest) continue;
                const isLongEntry = m.type === 'LONG_ENTRY';
                const isShortEntry = m.type === 'SHORT_ENTRY';
                const isWin = m.type === 'TP1' || m.type === 'TP2';
                markers.push({
                    time: nearest.time,
                    position: isLongEntry ? 'belowBar' : isShortEntry ? 'aboveBar' : isWin ? 'aboveBar' : 'belowBar',
                    color: isLongEntry || isWin ? '#0ECB81' : m.type === 'SL' || isShortEntry ? '#F6465D' : '#F0B90B',
                    shape: isLongEntry ? 'arrowUp' : isShortEntry ? 'arrowDown' : 'circle',
                    text: m.pnlUsd !== undefined ? `${m.label} (${m.pnlUsd >= 0 ? '+' : ''}$${m.pnlUsd.toFixed(0)})` : m.label,
                });
            }
        }

        if ((showHistoricalIvWalls || ivWallsOnlyMode) && ivHistory) {
            const shifts = (ivHistory.wallShifts ?? []).slice(-6);
            for (const sh of shifts) {
                const sec = Math.ceil(sh.timestampMs / 1000);
                if (sec < firstTime || sec > lastTime) continue;
                const nearest = currentBars.find(bar=>Number(bar.time)>=sec);
                if (!nearest) continue;
                const upShift = sh.deltaStrike > 0;
                const wallShort = sh.wallType === 'CALL_IV_WALL' ? 'C-WALL' : 'P-WALL';
                markers.push({
                    time: nearest.time,
                    position: sh.wallType === 'CALL_IV_WALL' ? 'aboveBar' : 'belowBar',
                    color: '#F0B90B',
                    shape: upShift ? 'arrowUp' : 'arrowDown',
                    text: `${wallShort} ${upShift ? '↑' : '↓'} $${Math.round(sh.nextStrike / 1000)}k`,
                });
            }

            const recentEvents = (ivHistory.reactions?.events ?? []).slice(-12);
            for (const ev of recentEvents) {
                const sec = Math.ceil(ev.timestampMs / 1000);
                if (sec < firstTime || sec > lastTime) continue;
                const nearest = currentBars.find(bar=>Number(bar.time)>=sec);
                if (!nearest) continue;
                const isCall = ev.wallType === 'CALL_IV_WALL';
                const shortLabel =
                    ev.reaction === 'SWEEP_RECLAIM'
                        ? 'SWEEP'
                        : ev.reaction === 'BOUNCE'
                          ? 'HOLD'
                          : 'BREAK';
                markers.push({
                    time: nearest.time,
                    position: isCall ? 'aboveBar' : 'belowBar',
                    color:
                        ev.reaction === 'BREAKOUT_CLOSE'
                            ? '#F43F5E'
                            : ev.reaction === 'SWEEP_RECLAIM'
                              ? '#06B6D4'
                              : '#10B981',
                    shape: isCall ? 'arrowDown' : 'arrowUp',
                    text: `${isCall ? 'C' : 'P'} ${shortLabel}`,
                });
            }
        }

        if (showAoiSignals && !ivWallsOnlyMode && aoiFlow.recentSignals.length > 0) {
            for (const sig of aoiFlow.recentSignals) {
                if (sig.timeSec < firstTime - 86_400 || sig.timeSec > lastTime + 86_400) continue;
                const nearest = currentBars[nearestBarIndex(currentBars, sig.timeSec)];
                if (!nearest) continue;
                const isBull = sig.bias === 'BULLISH';
                const color =
                    sig.kind === 'ABSORPTION'
                        ? isBull
                            ? '#06B6D4'
                            : '#F59E0B'
                        : sig.kind === 'REJECTION'
                          ? isBull
                              ? '#10B981'
                              : '#F43F5E'
                          : '#A855F7';
                markers.push({
                    time: nearest.time,
                    position: isBull ? 'belowBar' : 'aboveBar',
                    color,
                    shape: sig.kind === 'REJECTION' ? (isBull ? 'arrowUp' : 'arrowDown') : 'circle',
                    text: sig.badgeText,
                });
            }
        }

        markers.sort((a, b) => Number(a.time) - Number(b.time));
        plugin.setMarkers(markers);
    }, [aoiFlow.recentSignals, barCount, firstBarTime, hideChartTools, lastBarTime, ivHistory, ivWallsOnlyMode, showAoiSignals, showHistoricalIvWalls, showStrategyMarkers, strategyMarkers]);

    const paintImperativeOverlays = useCallback(() => {
        vpCanvasRef.current?.draw();
        deltaCanvasRef.current?.draw();
        tpoDeltaCanvasRef.current?.draw();
        sessionsCanvasRef.current?.draw();
        amtStripRef.current?.draw();

        const chart = priceChartRef.current;
        const candles = priceSeriesRef.current;
        const d = latestPaintDataRef.current;
        if (!chart || !candles || !d.bars.length) return;

        const hostW = chartHostRectRef.current.width || 800;
        const hostH = chartHostRectRef.current.height || 460;

        const flipCoord = candles.priceToCoordinate(d.gammaFlip);
        const resolvedFlipY = flipCoord !== null ? Number(flipCoord) : hostH * 0.52;
        if (gammaTopRef.current) gammaTopRef.current.style.height = `${Math.max(0, resolvedFlipY)}px`;
        if (gammaBottomRef.current) gammaBottomRef.current.style.top = `${Math.max(0, resolvedFlipY)}px`;

        const callY = candles.priceToCoordinate(d.callWall);
        if (callWallBannerRef.current) {
            if (callY !== null) {
                callWallBannerRef.current.style.top = `${Number(callY)}px`;
                callWallBannerRef.current.style.display = '';
            } else {
                callWallBannerRef.current.style.display = 'none';
            }
        }
        const putY = candles.priceToCoordinate(d.putWall);
        if (putWallBannerRef.current) {
            if (putY !== null) {
                putWallBannerRef.current.style.top = `${Number(putY)}px`;
                putWallBannerRef.current.style.display = '';
            } else {
                putWallBannerRef.current.style.display = 'none';
            }
        }
        const mpY = candles.priceToCoordinate(d.maxPain);
        if (maxPainBannerRef.current) {
            if (mpY !== null) {
                maxPainBannerRef.current.style.top = `${Number(mpY)}px`;
                maxPainBannerRef.current.style.display = '';
            } else {
                maxPainBannerRef.current.style.display = 'none';
            }
        }

        if (avwapAnchorRef.current) {
            const bar = d.bars[Math.min(d.anchorIndex, d.bars.length - 1)];
            const ax = bar ? chart.timeScale().timeToCoordinate(bar.time) : null;
            const ay = bar ? candles.priceToCoordinate(bar.low) : null;
            if (ax !== null && ay !== null && Number(ax) >= 0 && Number(ax) <= hostW) {
                avwapAnchorRef.current.style.left = `${Number(ax)}px`;
                avwapAnchorRef.current.style.top = `${Number(ay)}px`;
                avwapAnchorRef.current.style.display = '';
            } else {
                avwapAnchorRef.current.style.display = 'none';
            }
        }

        const ts = chart.timeScale();
        const projectBoxX = (startRaw: number, endRaw: number, extendLeft: boolean, extendRight: boolean) => {
            const sIdx = Math.max(0, Math.min(d.bars.length - 1, startRaw));
            const eIdx = Math.max(sIdx, Math.min(d.bars.length - 1, endRaw));
            let sx = ts.logicalToCoordinate(sIdx as never);
            let ex = ts.logicalToCoordinate(eIdx as never);
            if (sx === null && d.bars[sIdx]) sx = ts.timeToCoordinate(d.bars[sIdx].time as never);
            if (ex === null && d.bars[eIdx]) ex = ts.timeToCoordinate(d.bars[eIdx].time as never);
            if (sx === null || ex === null) return null;
            const spacing = eIdx > sIdx ? Math.abs(Number(ex) - Number(sx)) / (eIdx - sIdx) : 6;
            const half = Math.max(1.5, Math.min(18, spacing * 0.5));
            const leftPx = extendLeft ? 0 : Math.min(Number(sx), Number(ex)) - half;
            const rightPx = extendRight ? hostW - 64 : Math.max(Number(sx), Number(ex)) + half;
            return { leftPx, rightPx, clampedW: Math.max(4, rightPx - leftPx) };
        };

        const syncBoxElements = (
            boxEl: HTMLDivElement | null,
            hudEl: HTMLDivElement | null,
            proj: { leftPx: number; clampedW: number } | null,
        ) => {
            if (!proj) return;
            if (boxEl) {
                boxEl.style.left = `${proj.leftPx}px`;
                boxEl.style.width = `${proj.clampedW}px`;
            }
            if (hudEl) {
                const hudLeft = Math.max(12, Math.min(Math.max(12, hostW - 420), proj.leftPx));
                hudEl.style.left = `${hudLeft}px`;
            }
        };

        syncBoxElements(vpHandlesBoxRef.current, null, projectBoxX(d.profileStartIndex, d.profileEndIndex, d.extendLeft, d.extendRight));
        syncBoxElements(deltaHandlesBoxRef.current, null, projectBoxX(d.deltaStartIndex, d.deltaEndIndex, d.deltaExtendLeft, d.deltaExtendRight));
        syncBoxElements(tpoHandlesBoxRef.current, null, projectBoxX(d.tpoStartIndex, d.tpoEndIndex, d.tpoExtendLeft, d.tpoExtendRight));
        simPositionsOverlayRef.current?.syncCoords();
    }, []);

    paintImperativeRef.current = paintImperativeOverlays;

    useEffect(() => {
        updateOverlayRef.current = () => {
            paintImperativeOverlays();
            const chart = priceChartRef.current;
            const candles = priceSeriesRef.current;
            const currentBars = barsRef.current;
            const hostHeight = chartHostRectRef.current.height || 460;
            const hostWidth = chartHostRectRef.current.width || 800;
            if (!chart || !candles || !currentBars.length) return;
            const coordinate = (price: number) => {
                const y = candles.priceToCoordinate(price);
                return y === null ? null : Number(y);
            };
            const tfSec = TIMEFRAME_SECONDS[timeframe];
            const continuousTimeToX = (time:number) => projectTimeRef.current(time);
            const anchorBar = currentBars[Math.min(anchorIndex, currentBars.length - 1)];
            const projectRangeEnds = (sIdx: number, eIdx: number) => {
                const sC = chart.timeScale().logicalToCoordinate(sIdx as never)
                    ?? (currentBars[sIdx] ? chart.timeScale().timeToCoordinate(currentBars[sIdx].time) : null);
                const eC = chart.timeScale().logicalToCoordinate(eIdx as never)
                    ?? (currentBars[eIdx] ? chart.timeScale().timeToCoordinate(currentBars[eIdx].time) : null);
                const sp = sC !== null && eC !== null && eIdx > sIdx
                    ? Math.abs(Number(eC) - Number(sC)) / (eIdx - sIdx)
                    : 5;
                return {
                    left: sC === null ? null : Number(sC) - sp / 2,
                    right: eC === null ? null : Number(eC) + sp / 2,
                };
            };
            const vpEnds = projectRangeEnds(profileStartIndex, profileEndIndex);
            const deltaEnds = projectRangeEnds(deltaStartIndex, deltaEndIndex);
            const tpoEnds = projectRangeEnds(tpoStartIndex, tpoEndIndex);
            const anchorX = anchorBar ? chart.timeScale().timeToCoordinate(anchorBar.time) : null;
            setOverlayLayout({
                width: hostWidth,
                height: hostHeight,
                flipY: coordinate(gammaFlip) ?? hostHeight * 0.52,
                callY: coordinate(callWall), putY: coordinate(putWall), maxPainY: coordinate(maxPain),
                anchorX: anchorX === null ? null : Number(anchorX),
                anchorY: anchorBar ? coordinate(anchorBar.low) : null,
                profileLeftX: vpEnds.left,
                profileRightX: vpEnds.right,
                deltaLeftX: deltaEnds.left,
                deltaRightX: deltaEnds.right,
                tpoLeftX: tpoEnds.left,
                tpoRightX: tpoEnds.right,
                secondaryRows: secondaryLevels.flatMap((level) => {
                    const y = coordinate(level.price); return y === null ? [] : [{ ...level, y }];
                }),
                vahY: profileLevels ? coordinate(profileLevels.vah) : null,
                pocY: profileLevels ? coordinate(profileLevels.poc) : null,
                valY: profileLevels ? coordinate(profileLevels.val) : null,
                heatmapCells: Boolean(chartLayers.liquidityHeatmap)
                    ? projectLiquidityHeatmapFrames(liquidityFeed.frames, {
                        width: hostWidth,
                        height: hostHeight,
                        priceToY: coordinate,
                        timeToX: continuousTimeToX,
                        timeframeSeconds: TIMEFRAME_SECONDS[timeframe],
                        densityMode: liquidityHeatmapSettings.densityMode,
                        minNotionalUsd: liquidityHeatmapSettings.minNotionalUsd,
                        minPersistenceFrames: liquidityHeatmapSettings.minPersistenceFrames,
                    })
                    : [],
                footprintBars: chartLayers.footprint && chartFootprints.length
                    ? projectFootprintBarsToChart(chartFootprints, {
                        barSpacing: Math.abs(Number(chart.timeScale().logicalToCoordinate(1 as never)) -
                            Number(chart.timeScale().logicalToCoordinate(0 as never))) || chart.timeScale().options().barSpacing,
                        width: hostWidth,
                        height: hostHeight,
                        timeframeSeconds: TIMEFRAME_SECONDS[timeframe],
                        timeToX: (timeSeconds: number) => {
                            const coord = chart.timeScale().timeToCoordinate(timeSeconds as DemoMarketBar['time']);
                            return coord === null ? null : Number(coord);
                        },
                        priceToY: coordinate,
                    })
                    : [],
                tradeVpLayout: null,
            });
            if (drawings.length === 0 && !drawingDraft) {
                setDrawingViews((prev) => (prev.length === 0 ? prev : []));
                return;
            }
            const projector: ChartProjector = {
                timeToX: continuousTimeToX,
                priceToY: (price: number) => {
                    const coord = candles.priceToCoordinate(price);
                    return coord === null ? null : Number(coord);
                },
                width: hostWidth,
                height: hostHeight,
            };
            const drawingSource = drawingDraft ? [...drawings, drawingDraft] : drawings;
            setDrawingViews(drawingSource.flatMap((drawing) => {
                if(drawing.onlyTf&&drawing.onlyTf!==timeframe)return [];
                const view = projectDrawing(drawing, projector, drawing.id === 'drawing-preview');
                return view ? [view] : [];
            }));
        };
        const frame = requestAnimationFrame(() => updateOverlayRef.current());
        return () => {
            cancelAnimationFrame(frame);
        };
    }, [chartFootprints, anchorIndex, barCount, barTimes, callWall, chartLayers.footprint, chartLayers.liquidityHeatmap, chartLayers.tradeVolumeProfile, deltaEndIndex, deltaStartIndex, drawingDraft, drawings, firstBarTime, gammaFlip, lastBarTime, liquidityHeatmapSettings.densityMode, liquidityHeatmapSettings.minNotionalUsd, liquidityHeatmapSettings.minPersistenceFrames, liquidityFeed.frames, maxPain, paintImperativeOverlays, profile, profileEndIndex, profileLevels, profileStartIndex, putWall, secondaryLevels, timeframe, tpoEndIndex, tpoStartIndex, trueFlowSnapshot]);

    const refreshDrawings = useCallback(() => {
        if (drawings.length === 0 && !drawingDraft) {
            setDrawingViews((prev) => (prev.length === 0 ? prev : []));
            return;
        }
        const chart = priceChartRef.current;
        const candles = priceSeriesRef.current;
        if (!chart || !candles || !barsRef.current.length) return;
        const hostWidth = chartHostRectRef.current.width || overlayLayout.width || 800;
        const hostHeight = chartHostRectRef.current.height || overlayLayout.height || 460;
        const tfSec = TIMEFRAME_SECONDS[timeframe];
        const continuousTimeToX = (time:number) => projectTimeRef.current(time);
        const projector: ChartProjector = {
            timeToX: continuousTimeToX,
            priceToY: (price: number) => {
                const coord = candles.priceToCoordinate(price);
                return coord === null ? null : Number(coord);
            },
            width: hostWidth,
            height: hostHeight,
        };
        const drawingSource = drawingDraft ? [...drawings, drawingDraft] : drawings;
        const projected=drawingSource.flatMap((drawing) => {
            if(drawing.onlyTf&&drawing.onlyTf!==timeframe)return [];
            const view = projectDrawing(drawing, projector, drawing.id === 'drawing-preview');
            return view ? [view] : [];
        });
        if(isDraggingChartRef.current&&panStream.current)panStream.current(projected);
        else setDrawingViews(projected);
    }, [barCount, barTimes, drawingDraft, drawings, firstBarTime, lastBarTime, overlayLayout.height, overlayLayout.width, timeframe, visibleLogicalRangeState]);
    useEffect(() => {
        repaintDrawings.current = refreshDrawings;
        refreshDrawings();
    }, [refreshDrawings]);


    useEffect(() => {
        if (!studyPaneOpen) return;
        const syncMainRange = (rangeValue: LogicalRange | null) => {
            const main = priceChartRef.current;
            if (!rangeValue || !main || rangeSyncRef.current) return;
            rangeSyncRef.current = true;
            main.timeScale().setVisibleLogicalRange(rangeValue);
            for(const chart of [cvdChartRef.current,deltaChartRef.current]){
                const r=chart?.timeScale().getVisibleLogicalRange();
                if(r&&(Math.abs(r.from-rangeValue.from)>0.001||Math.abs(r.to-rangeValue.to)>0.001))
                    chart?.timeScale().setVisibleLogicalRange(rangeValue);
            }
            queueMicrotask(() => { rangeSyncRef.current = false; });
        };
        const syncMainCrosshair: Parameters<IChartApi['subscribeCrosshairMove']>[0] = (param) => {
            const main = priceChartRef.current;
            const candles = priceSeriesRef.current;
            if (!main || !candles || crosshairSyncRef.current) return;
            if (lowerCrosshairRafRef.current !== null) {
                cancelAnimationFrame(lowerCrosshairRafRef.current);
                lowerCrosshairRafRef.current = null;
            }
            if (!param.time) {
                lowerPaneHoverActiveRef.current = false;
                main.clearCrosshairPosition();
                setCrosshairFromLowerPane(false);
                setSharedCrosshairTimeSec(null);
                return;
            }
            const targetSec = Number(param.time);
            const bar = findByTime(barsRef.current, targetSec);
            if (!bar) return;
            lowerPaneHoverActiveRef.current = true;
            crosshairSyncRef.current = true;
            syncCrosshair(main, bar.close, param.time, candles);
            if (chartSurfaceRef.current) chartSurfaceRef.current.dataset.crosshairTime = String(param.time);
            if (orderFlowPaneRef.current) orderFlowPaneRef.current.dataset.crosshairTime = String(param.time);
            setCrosshairFromLowerPane(true);
            setSharedCrosshairTimeSec(targetSec);
            queueMicrotask(() => { crosshairSyncRef.current = false; });
        };

        const cleanups:Array<()=>void>=[];
        if (shownPanes.includes('CVD') && cvdHostRef.current) {
            const palette = getChartThemeColors(useUx21Store.getState().theme);
            const chart = createChart(cvdHostRef.current, {
                ...chartOptions,
                layout: { ...chartOptions.layout, background: { type: ColorType.Solid, color: palette.canvas }, textColor: palette.textSecondary },
                rightPriceScale: { borderColor: palette.border, scaleMargins: { top: 0.16, bottom: 0.14 } },
                timeScale: { ...chartOptions.timeScale, borderColor: palette.border, visible: true },
            });
            const series = chart.addSeries(CandlestickSeries, {
                upColor: studySettings.style.upColor,
                downColor: studySettings.style.downColor,
                borderVisible: false,
                wickUpColor: studySettings.style.upColor,
                wickDownColor: studySettings.style.downColor,
                priceLineVisible: false,
                lastValueVisible: true,
            });
            series.setData(cvdBarsRef.current);
            previousCvdCountRef.current = cvdBarsRef.current.length;
            prevCvdContextRef.current = {
                sig: `${chartContextKey}:${resolvedCvdAnchor}:${useCapturedCvdInPane}`,
                len: cvdBarsRef.current.length,
                first: cvdBarsRef.current.length ? Number(cvdBarsRef.current[0].time) : 0,
                last: cvdBarsRef.current.length ? Number(cvdBarsRef.current[cvdBarsRef.current.length - 1].time) : 0,
            };
            series.createPriceLine({ price: 0, color: '#657287', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: 'ZERO' });
            cvdChartRef.current = chart;
            cvdSeriesRef.current = series;
            const updateResetMarkers = () => {
                const width = cvdHostRef.current?.clientWidth ?? 0;
                const markers = cvdBarsRef.current.slice(1).flatMap((bar) => {
                    if (!isCvdBar(bar) || !bar.reset) return [];
                    const coordinate = chart.timeScale().timeToCoordinate(bar.time);
                    if (coordinate === null || coordinate < 0 || coordinate > width) return [];
                    return [{ time: Number(bar.time), x: Number(coordinate) }];
                });
                setCvdResetMarkers(markers);
            };
            updateCvdResetMarkersRef.current = updateResetMarkers;
            const mainRange = lastKnownLogicalRangeRef.current ?? priceChartRef.current?.timeScale().getVisibleLogicalRange();
            if (mainRange) {
                rangeSyncRef.current = true;
                chart.timeScale().setVisibleLogicalRange(mainRange);
                queueMicrotask(() => { rangeSyncRef.current = false; });
            }
            const handleCvdRange = (rangeValue: LogicalRange | null) => {
                syncMainRange(rangeValue);
                if (!isDraggingChartRef.current) {
                    requestAnimationFrame(updateResetMarkers);
                }
            };
            const resizeObserver = new ResizeObserver(updateResetMarkers);
            resizeObserver.observe(cvdHostRef.current);
            chart.timeScale().subscribeVisibleLogicalRangeChange(handleCvdRange);
            chart.subscribeCrosshairMove(syncMainCrosshair);
            requestAnimationFrame(updateResetMarkers);
            cleanups.push(() => {
                resizeObserver.disconnect();
                chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleCvdRange);
                chart.unsubscribeCrosshairMove(syncMainCrosshair);
                chart.remove();
                cvdChartRef.current = null;
                cvdSeriesRef.current = null;
                previousCvdCountRef.current = 0;
                prevCvdContextRef.current = { sig: '', len: 0, first: 0, last: 0 };
                updateCvdResetMarkersRef.current = () => undefined;
                setCvdResetMarkers([]);
            });
        }
        if (shownPanes.includes('DELTA') && deltaHostRef.current) {
            const palette = getChartThemeColors(useUx21Store.getState().theme);
            const chart = createChart(deltaHostRef.current, {
                ...chartOptions,
                layout: { ...chartOptions.layout, background: { type: ColorType.Solid, color: palette.canvas }, textColor: palette.textSecondary },
                rightPriceScale: { borderColor: palette.border, scaleMargins: { top: 0.12, bottom: 0.12 } },
                timeScale: { ...chartOptions.timeScale, borderColor: palette.border, visible: true },
            });
            const series = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: true, base: 0 });
            series.setData(deltaBarsRef.current);
            previousDeltaCountRef.current = deltaBarsRef.current.length;
            prevDeltaContextRef.current = {
                sig: chartContextKey,
                len: deltaBarsRef.current.length,
                first: deltaBarsRef.current.length ? Number(deltaBarsRef.current[0].time) : 0,
                last: deltaBarsRef.current.length ? Number(deltaBarsRef.current[deltaBarsRef.current.length - 1].time) : 0,
            };
            deltaChartRef.current = chart;
            deltaSeriesRef.current = series;
            const mainRange = lastKnownLogicalRangeRef.current ?? priceChartRef.current?.timeScale().getVisibleLogicalRange();
            if (mainRange) {
                rangeSyncRef.current = true;
                chart.timeScale().setVisibleLogicalRange(mainRange);
                queueMicrotask(() => { rangeSyncRef.current = false; });
            }
            chart.timeScale().subscribeVisibleLogicalRangeChange(syncMainRange);
            chart.subscribeCrosshairMove(syncMainCrosshair);
            cleanups.push(() => {
                chart.timeScale().unsubscribeVisibleLogicalRangeChange(syncMainRange);
                chart.unsubscribeCrosshairMove(syncMainCrosshair);
                chart.remove();
                deltaChartRef.current = null;
                deltaSeriesRef.current = null;
                previousDeltaCountRef.current = 0;
                prevDeltaContextRef.current = { sig: '', len: 0, first: 0, last: 0 };
            });
        }
        return ()=>cleanups.forEach(f=>f());
    }, [paneKey, studyPaneOpen]);

    useEffect(()=>{
        const chart=cvdChartRef.current;
        if(!chart||useCapturedCvdInPane||hideChartTools||ivWallsOnlyMode)return;
        const lines=extras.filter(x=>(x.tile??1)===1&&(!x.onlyTf||x.onlyTf===timeframe)&&x.kind==='cvd'&&x.venue===marketVenue&&!x.hidden&&!x.deleted&&bars.length&&Number(bars[0].time)<=x.time).map(x=>{
            const line=chart.addSeries(LineSeries,{title:x.name||'Anchored Δ · bars',color:studyHexToRgba(x.color??'#a78bfa',(x.opacity??100)/100),lineWidth:x.width??2,lineStyle:x.dash??0,priceLineVisible:false});
            let sum=0;
            line.setData(deltaBars.filter(b=>Number(b.time)>=x.time&&(!replayActive||Number(b.time)*1000<=(replayCursorMs??0))).map(b=>({time:b.time,value:sum+=b.value})));
            return line;
        });
        return ()=>{if(chart===cvdChartRef.current)lines.forEach(l=>chart.removeSeries(l))};
    },[paneKey,studyPaneOpen,useCapturedCvdInPane,hideChartTools,ivWallsOnlyMode,extras,timeframe,marketVenue,bars,deltaBars,replayActive,replayCursorMs]);

    useEffect(() => {
        const series = cvdSeriesRef.current;
        const chart = cvdChartRef.current;
        if (!series || !chart || !cvdBars.length) return;
        const mainRange = lastKnownLogicalRangeRef.current ?? priceChartRef.current?.timeScale().getVisibleLogicalRange();
        const sig = `${chartContextKey}:${resolvedCvdAnchor}:${useCapturedCvdInPane}`;
        const firstSec = Number(cvdBars[0].time);
        const lastSec = Number(cvdBars[cvdBars.length - 1].time);
        const prev = prevCvdContextRef.current;
        const canUpdate =
            prev.sig === sig &&
            prev.first === firstSec &&
            ((prev.len === cvdBars.length && lastSec >= prev.last) ||
                (cvdBars.length === prev.len + 1 && lastSec > prev.last));
        if (canUpdate) {
            series.update(cvdBars[cvdBars.length - 1] as any);
        } else {
            rangeSyncRef.current = true;
            series.setData(cvdBars);
            if (mainRange) chart.timeScale().setVisibleLogicalRange(mainRange);
            queueMicrotask(() => { rangeSyncRef.current = false; });
        }
        previousCvdCountRef.current = cvdBars.length;
        prevCvdContextRef.current = { sig, len: cvdBars.length, first: firstSec, last: lastSec };
        requestAnimationFrame(() => updateCvdResetMarkersRef.current());
    }, [chartContextKey, cvdBars, resolvedCvdAnchor, useCapturedCvdInPane]);

    useEffect(() => {
        const series = deltaSeriesRef.current;
        const chart = deltaChartRef.current;
        if (!series || !chart || !deltaBars.length) return;
        const mainRange = lastKnownLogicalRangeRef.current ?? priceChartRef.current?.timeScale().getVisibleLogicalRange();
        const firstSec = Number(deltaBars[0].time);
        const lastSec = Number(deltaBars[deltaBars.length - 1].time);
        const prev = prevDeltaContextRef.current;
        const canUpdate =
            prev.sig === chartContextKey &&
            prev.first === firstSec &&
            ((prev.len === deltaBars.length && lastSec >= prev.last) ||
                (deltaBars.length === prev.len + 1 && lastSec > prev.last));
        if (canUpdate) {
            series.update(deltaBars[deltaBars.length - 1]);
        } else {
            rangeSyncRef.current = true;
            series.setData(deltaBars);
            if (mainRange) chart.timeScale().setVisibleLogicalRange(mainRange);
            queueMicrotask(() => { rangeSyncRef.current = false; });
        }
        previousDeltaCountRef.current = deltaBars.length;
        prevDeltaContextRef.current = { sig: chartContextKey, len: deltaBars.length, first: firstSec, last: lastSec };
    }, [chartContextKey, deltaBars]);

    useEffect(() => {
        const chart = priceChartRef.current;
        const preservedRange = lastKnownLogicalRangeRef.current ?? chart?.timeScale().getVisibleLogicalRange() ?? null;
        const lowerPaneOwnsTimeAxis = studyPaneOpen;
        if (chart) {
            rangeSyncRef.current = true;
            chart.applyOptions({
                timeScale: { visible: !lowerPaneOwnsTimeAxis },
            });
            if (preservedRange) {
                chart.timeScale().setVisibleLogicalRange(preservedRange);
                const curTimes = barsRef.current.map((b) => Number(b.time));
                const curTfSec = TIMEFRAME_SECONDS[timeframe];
                const fromSec = logicalIndexToTime(curTimes, preservedRange.from, curTfSec);
                const toSec = logicalIndexToTime(curTimes, preservedRange.to, curTfSec);
                if (fromSec !== null && toSec !== null) {
                    setVisibleTimeBounds({ fromSec, toSec });
                }
            }
            queueMicrotask(() => { rangeSyncRef.current = false; });
        }
        if (chartSurfaceRef.current) {
            chartSurfaceRef.current.dataset.timeAxis = lowerPaneOwnsTimeAxis ? 'lower-pane' : 'price-chart';
        }
        const frame = requestAnimationFrame(() => {
            if (priceChartRef.current && preservedRange) {
                rangeSyncRef.current = true;
                priceChartRef.current.timeScale().setVisibleLogicalRange(preservedRange);
                queueMicrotask(() => { rangeSyncRef.current = false; });
            }
            syncChartPlotMetricsRef.current();
            updateOverlayRef.current();
        });
        return () => cancelAnimationFrame(frame);
    }, [activeOrderFlowStudy, hasEverHydrated, studyPaneHeight, studyPaneOpen]);

    useEffect(() => {
        lowerPaneHoverActiveRef.current = false;
        if (!studyPaneOpen) {
            if (lowerCrosshairRafRef.current !== null) {
                cancelAnimationFrame(lowerCrosshairRafRef.current);
                lowerCrosshairRafRef.current = null;
            }
            setCrosshairFromLowerPane(false);
        }
    }, [activeOrderFlowStudy, studyPaneOpen]);

    useEffect(() => {
        if (!dragTarget || objectLocked) return;
        const applyDrag = (clientX: number) => {
            const host = chartHostRef.current;
            const chart = priceChartRef.current;
            const d = latestPaintDataRef.current;
            const currentBars = d.bars;
            if (!host || !chart || currentBars.length < 2) return;
            const lastIdx = currentBars.length - 1;
            const rect = chartHostRectRef.current;
            const logical = chart.timeScale().coordinateToLogical(clientX - rect.left);
            if (logical === null || !Number.isFinite(logical)) return;
            const index = Math.max(0, Math.min(lastIdx, Math.round(logical)));

            const updateStartHandle = (
                setter: (next: CoordinateRangeUpdater) => void,
                endIdx: number,
            ) => {
                const clampedEnd = Math.max(1, Math.min(lastIdx, endIdx));
                const next = Math.max(0, Math.min(index, clampedEnd - 1));
                const fallbackEndTime = Number(currentBars[clampedEnd].time);
                const nextStartTime = Number(currentBars[next].time);
                setter((current) => ({
                    startTime: nextStartTime,
                    endTime: current && current.endTime > nextStartTime ? current.endTime : fallbackEndTime,
                }));
            };

            const updateEndHandle = (
                setter: (next: CoordinateRangeUpdater) => void,
                startIdx: number,
            ) => {
                const clampedStart = Math.max(0, Math.min(lastIdx - 1, startIdx));
                const next = Math.min(lastIdx, Math.max(index, clampedStart + 1));
                const fallbackStartTime = Number(currentBars[clampedStart].time);
                const nextEndTime = Number(currentBars[next].time);
                setter((current) => ({
                    startTime: current && current.startTime < nextEndTime ? current.startTime : fallbackStartTime,
                    endTime: nextEndTime,
                }));
            };

            const updateBodyDrag = (setter: (next: CoordinateRangeUpdater) => void) => {
                if (!dragOriginRef.current) return;
                const delta = Math.round(logical - dragOriginRef.current.logical);
                const width = Math.max(1, Math.min(lastIdx, dragOriginRef.current.end - dragOriginRef.current.start));
                const start = Math.max(0, Math.min(lastIdx - width, dragOriginRef.current.start + delta));
                const end = Math.min(lastIdx, start + width);
                setter({
                    startTime: Number(currentBars[start].time),
                    endTime: Number(currentBars[end].time),
                });
            };

            if (dragTarget === 'range-start' && !d.extendLeft) {
                updateStartHandle(setVpRange, d.profileEndIndex);
            } else if (dragTarget === 'range-end' && !d.extendRight) {
                updateEndHandle(setVpRange, d.profileStartIndex);
            } else if (dragTarget === 'range-body') {
                updateBodyDrag(setVpRange);
            } else if (dragTarget === 'delta-start' && !d.deltaExtendLeft) {
                updateStartHandle(setDeltaRange, d.deltaEndIndex);
            } else if (dragTarget === 'delta-end' && !d.deltaExtendRight) {
                updateEndHandle(setDeltaRange, d.deltaStartIndex);
            } else if (dragTarget === 'delta-body') {
                updateBodyDrag(setDeltaRange);
            } else if (dragTarget === 'tpo-start' && !d.tpoExtendLeft) {
                updateStartHandle(setTpoRange, d.tpoEndIndex);
            } else if (dragTarget === 'tpo-end' && !d.tpoExtendRight) {
                updateEndHandle(setTpoRange, d.tpoStartIndex);
            } else if (dragTarget === 'tpo-body') {
                updateBodyDrag(setTpoRange);
            } else if (dragTarget === 'anchor') {
                const nextAnchorTime = Number(currentBars[index].time);
                setAvwapConfig((prev) => avwapReducer(prev, { type: 'DRAG_MOVE', timestamp: nextAnchorTime }));
            }
        };
        const move = (event: PointerEvent) => {
            pendingDragPointerRef.current = event.clientX;
            if (dragTargetRafRef.current !== null) return;
            dragTargetRafRef.current = requestAnimationFrame(() => {
                dragTargetRafRef.current = null;
                if (pendingDragPointerRef.current !== null) {
                    applyDrag(pendingDragPointerRef.current);
                }
            });
        };
        const up = () => {
            if (dragTargetRafRef.current !== null) {
                cancelAnimationFrame(dragTargetRafRef.current);
                dragTargetRafRef.current = null;
            }
            if (dragTarget === 'anchor') {
                setAvwapConfig((prev) => {
                    const finalTime = prev.provisionalTime ?? prev.anchorTime;
                    savePersistedAvwapAnchor(finalTime);
                    return {
                        ...prev,
                        anchorTime: finalTime,
                        isManual: true,
                        interactionState: 'COMMITTED',
                        provisionalTime: null,
                    };
                });
            }
            setDragTarget(null);
            dragOriginRef.current = null;
            pendingDragPointerRef.current = null;
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        return () => {
            if (dragTargetRafRef.current !== null) {
                cancelAnimationFrame(dragTargetRafRef.current);
                dragTargetRafRef.current = null;
            }
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
        };
    }, [dragTarget, objectLocked, setDeltaRange, setTpoRange, setVpRange]);

    function beginAvwapDrag(event: React.PointerEvent<HTMLElement>) {
        event.preventDefault();
        event.stopPropagation();
        setSelectedObject('AVWAP');
        setSelectedDrawingId(null);
        if (objectLocked || !bars.length) return;
        const currentAnchorTime = Number(studyBars[studyAnchorIndex]?.time ?? bars[anchorIndex].time);
        useUx21Store.getState().setAvwapSettings({...avwapSettings, anchorMode:'MANUAL'});
        setAvwapConfig((prev) => ({
            ...prev,
            anchorTime: currentAnchorTime,
            isManual: true,
            interactionState: 'DRAGGING',
            provisionalTime: currentAnchorTime,
        }));
        setDragTarget('anchor');
    }

    function beginProfileDrag(event: React.PointerEvent<HTMLElement>, target: 'range-start' | 'range-end' | 'range-body') {
        event.preventDefault();
        event.stopPropagation();
        setVpApproachMode('FREE_HOLD');
        setSelectedObject('VP');
        setSelectedDrawingId(null);
        if (objectLocked || !chartHostRef.current || !priceChartRef.current) return;
        const rect = chartHostRef.current.getBoundingClientRect();
        chartHostRectRef.current = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
        const logical = priceChartRef.current.timeScale().coordinateToLogical(event.clientX - rect.left);
        if (logical === null || !Number.isFinite(logical)) return;
        dragOriginRef.current = { logical, start: profileStartIndex, end: profileEndIndex };
        setDragTarget(target);
    }

    function beginDeltaDrag(event: React.PointerEvent<HTMLElement>, target: 'delta-start' | 'delta-end' | 'delta-body') {
        event.preventDefault();
        event.stopPropagation();
        setDeltaApproachMode('FREE_HOLD');
        setSelectedObject('DELTA');
        setSelectedDrawingId(null);
        if (objectLocked || !chartHostRef.current || !priceChartRef.current) return;
        const rect = chartHostRef.current.getBoundingClientRect();
        chartHostRectRef.current = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
        const logical = priceChartRef.current.timeScale().coordinateToLogical(event.clientX - rect.left);
        if (logical === null || !Number.isFinite(logical)) return;
        dragOriginRef.current = { logical, start: deltaStartIndex, end: deltaEndIndex };
        setDragTarget(target);
    }

    function beginTpoDrag(event: React.PointerEvent<HTMLElement>, target: 'tpo-start' | 'tpo-end' | 'tpo-body') {
        event.preventDefault();
        event.stopPropagation();
        setTpoApproachMode('FREE_HOLD');
        setSelectedObject('TPO');
        setSelectedDrawingId(null);
        if (objectLocked || !chartHostRef.current || !priceChartRef.current) return;
        const rect = chartHostRef.current.getBoundingClientRect();
        chartHostRectRef.current = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
        const logical = priceChartRef.current.timeScale().coordinateToLogical(event.clientX - rect.left);
        if (logical === null || !Number.isFinite(logical)) return;
        dragOriginRef.current = { logical, start: tpoStartIndex, end: tpoEndIndex };
        setDragTarget(target);
    }

    const handleJumpToLatestCandle = useCallback(() => {
        const chart = priceChartRef.current;
        if (!chart || !bars.length) return;
        isManualPriceScaleRef.current = false;
        chart.priceScale('right').setAutoScale(true);
        const cur = chart.timeScale().getVisibleLogicalRange();
        const span = cur && Number.isFinite(cur.to - cur.from)
            ? Math.max(20, Math.min(Math.max(bars.length + 20, 400), cur.to - cur.from))
            : INITIAL_VISIBLE_BAR_COUNT;
        const nextTo = bars.length - 1 + 5;
        chart.timeScale().setVisibleLogicalRange({
            from: nextTo - span,
            to: nextTo,
        });
        isAwayFromLatestRef.current = false;
        setIsAwayFromLatest(false);
        requestAnimationFrame(() => {
            paintImperativeRef.current();
            updateOverlayRef.current();
            persistScaleRef.current();
        });
    }, [bars.length]);

    function resetChartViewAndObjects() {
        const end = bars.length - 1;
        const start = Math.max(0, end - 999);
        setRange({ startTime: Number(bars[start].time), endTime: Number(bars[end].time) });
        if (bars.length) {
            const resetTime = Number(bars[Math.max(0, end - 126)].time);
            setAvwapConfig({
                anchorTime: resetTime,
                isManual: false,
                interactionState: 'IDLE',
                provisionalTime: null,
            });
            savePersistedAvwapAnchor(resetTime);
        }
        setDrawings([]);
        setDrawingDraft(null);
        setSelectedDrawingId(null);
        setSelectedObject(null);
        setLastDeletedDrawing(null);
        setStudyPaneHeight(STUDY_PANE_DEFAULT_HEIGHT);
        writePersistedStudyPaneHeight(STUDY_PANE_DEFAULT_HEIGHT);
        clearPersistedChartScale(scaleContextKey);
        isManualPriceScaleRef.current = false;
        isAwayFromLatestRef.current = false;
        setIsAwayFromLatest(false);
        if (priceChartRef.current) {
            priceChartRef.current.priceScale('right').setAutoScale(true);
            showRecentBars(priceChartRef.current, bars.length);
        }
        requestAnimationFrame(() => updateOverlayRef.current());
    }

    function withSavedStyle(d:DrawingObject){
        try{
            const raw=localStorage.getItem('btc-style-b1:'+d.type);
            if(!raw)return d;
            const {color,rectangle,fibonacci,positionDisplay}=JSON.parse(raw);
            return sanitizePersistedDrawings([{...d,color,rectangle,fibonacci,positionDisplay}])[0]??d;
        }catch{return d}
    }
    const drawingPointFromClient = useCallback((clientX: number, clientY: number): DrawingPoint | null => {
        const host = chartHostRef.current;
        const chart = priceChartRef.current;
        const candles = priceSeriesRef.current;
        if (!host || !chart || !candles || !bars.length) return null;
        const rect = chartHostRectRef.current;
        const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
        const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
        const logical = chart.timeScale().coordinateToLogical(x);
        const rawPrice = candles.coordinateToPrice(y);
        if (logical === null || rawPrice === null || !Number.isFinite(rawPrice)) return null;
        const roundedLogical = Math.round(logical);
        const tfSec = TIMEFRAME_SECONDS[timeframe];
        const clampedIndex = Math.max(0, Math.min(bars.length - 1, roundedLogical));
        const bar = bars[clampedIndex];
        let resolvedTime = Number(bar.time);
        if (roundedLogical > bars.length - 1) {
            resolvedTime = Number(bars[bars.length - 1].time) + (roundedLogical - (bars.length - 1)) * tfSec;
        } else if (roundedLogical < 0) {
            resolvedTime = Number(bars[0].time) + roundedLogical * tfSec;
        }
        let price = Number(rawPrice);
        if (roundedLogical >= 0 && roundedLogical <= bars.length - 1) {
            const magnet = [bar.open, bar.high, bar.low, bar.close]
                .map((candidate) => ({ candidate, coordinate: candles.priceToCoordinate(candidate) }))
                .filter((candidate) => candidate.coordinate !== null)
                .sort((left, right) => Math.abs(Number(left.coordinate) - y) - Math.abs(Number(right.coordinate) - y))[0];
            if (layout.snap && magnet && Math.abs(Number(magnet.coordinate) - y) <= 8) price = magnet.candidate;
        }
        return { time: resolvedTime, price };
    }, [bars, timeframe,layout.snap]);

    const handleLeftPaneCrosshair = useCallback((point: { price: number | null; time: number | null }) => {
        setSyncedHoverPrice(point.price);
        setSyncedHoverTime(point.time);

        const main = priceChartRef.current;
        const candles = priceSeriesRef.current;
        if (!main || !candles) return;

        if (point.price === null && point.time === null) {
            main.clearCrosshairPosition();
            cvdChartRef.current?.clearCrosshairPosition();
            deltaChartRef.current?.clearCrosshairPosition();
            if (chartSurfaceRef.current) chartSurfaceRef.current.dataset.crosshairTime = '';
            if (orderFlowPaneRef.current) orderFlowPaneRef.current.dataset.crosshairTime = '';
            return;
        }

        crosshairSyncRef.current = true;
        if (point.price !== null && point.time !== null) {
            syncCrosshair(main, point.price, point.time as any, candles);
            if (chartSurfaceRef.current) chartSurfaceRef.current.dataset.crosshairTime = String(point.time);
            if (orderFlowPaneRef.current) orderFlowPaneRef.current.dataset.crosshairTime = String(point.time);

            const targetSec = Number(point.time);
            const cvdPoint = findByTime(cvdBarsRef.current, targetSec);
            if (cvdPoint && isCvdBar(cvdPoint) && cvdSeriesRef.current && cvdChartRef.current) {
                syncCrosshair(cvdChartRef.current, cvdPoint.close, point.time as any, cvdSeriesRef.current);
            }
            const deltaPoint = findByTime(deltaBarsRef.current, targetSec);
            if (deltaPoint && deltaSeriesRef.current && deltaChartRef.current) {
                syncCrosshair(deltaChartRef.current, deltaPoint.value, point.time as any, deltaSeriesRef.current);
            }
        }
        queueMicrotask(() => { crosshairSyncRef.current = false; });
    }, []);

    const handlePanRangeFromLeftPane = useCallback((deltaBars: number) => {
        const main = priceChartRef.current;
        if (!main) return;
        const currentRange = main.timeScale().getVisibleLogicalRange();
        if (!currentRange) return;
        main.timeScale().setVisibleLogicalRange({
            from: currentRange.from + deltaBars,
            to: currentRange.to + deltaBars,
        });
    }, []);

    const handleZoomBarsFromLeftPane = useCallback((deltaZoom: number) => {
        const main = priceChartRef.current;
        if (!main) return;
        const currentRange = main.timeScale().getVisibleLogicalRange();
        if (!currentRange) return;
        const span = currentRange.to - currentRange.from;
        const zoomStep = Math.max(1, Math.round(span * 0.15));
        const change = deltaZoom > 0 ? zoomStep : -zoomStep;
        const newFrom = currentRange.from - change;
        const newTo = currentRange.to + change;
        if (newTo - newFrom >= 4) {
            main.timeScale().setVisibleLogicalRange({ from: newFrom, to: newTo });
        }
    }, []);

    const luxSessionsTfKey = timeframe.toLowerCase() as keyof typeof luxSessionsSettings.visibleTimeframes;
    const luxVisibleForTf = luxSessionsSettings.visibleTimeframes[luxSessionsTfKey] ?? true;
    const sessions = useMemo(
        () => (luxSessionsSettings.enabled && luxVisibleForTf ? [] : calculateTradingSessions(bars.slice(-360))),
        [bars, luxSessionsSettings.enabled, luxVisibleForTf],
    );
    const luxSessionsResult = useMemo(
        () =>
            luxSessionsSettings.enabled && luxVisibleForTf && bars.length > 0
                ? calculateLuxSessions(bars.slice(-1500), luxSessionsSettings)
                : null,
        [bars, luxSessionsSettings, luxVisibleForTf],
    );
    const amtSnapshot = useMemo(
        () => (amtDeltaSettings.enabled && bars.length > 0 ? calculateAmtDeltaTape(bars, amtDeltaSettings) : null),
        [bars, amtDeltaSettings],
    );
    amtDataRef.current = amtSnapshot;

    const jevMarketContext = useMemo(() => buildJevOptionsContext(data, ivWallSnapshot, netDrift,
        dteFilter, observationAsOfMs, dataMode === 'LIVE' && !replayActive && todayUtcOpen !== undefined),
        [data, ivWallSnapshot, netDrift, dteFilter, observationAsOfMs, dataMode, replayActive, todayUtcOpen]);
    const previousExtremes = useMemo(() => buildPreviousExtremes(studyBars as unknown as BinanceMarketBar[],
        observationAsOfMs, dataMode === 'LIVE' && !replayActive), [studyBars, observationAsOfMs, dataMode, replayActive]);
    const amtInputLevels = useMemo<AmtLevelInput[]>(() => {
        const out: AmtLevelInput[] = [];
        const rows = profile;
        const binSize = rows[0] ? Math.abs(rows[0].high - rows[0].low) : undefined;
        const findRowStats = (price: number) => {
            if (!rows.length) return { buy: 0, sell: 0 };
            let best = rows[0];
            let dist = Math.abs(best.price - price);
            for (const row of rows) {
                const d = Math.abs(row.price - price);
                if (d < dist) {
                    best = row;
                    dist = d;
                }
            }
            return { buy: best.upVolume, sell: best.downVolume };
        };

        if (chartLayers.volumeProfile && profileLevels) {
            const pocStats = findRowStats(profileLevels.poc);
            out.push({
                id: 'vp-poc',
                source: 'POC',
                label: 'POC',
                price: profileLevels.poc,
                anchorLabel: `VP (${vpApproachMode})`,
                profileBuyBtc: pocStats.buy,
                profileSellBtc: pocStats.sell,
                profileBinSize: binSize,
                userSelected: selectedAmtLevelId === 'vp-poc',
            });
            const vahStats = findRowStats(profileLevels.vah);
            out.push({
                id: 'vp-vah',
                source: 'VAH',
                label: 'VAH',
                price: profileLevels.vah,
                anchorLabel: `VP (${vpApproachMode})`,
                profileBuyBtc: vahStats.buy,
                profileSellBtc: vahStats.sell,
                profileBinSize: binSize,
                userSelected: selectedAmtLevelId === 'vp-vah',
            });
            const valStats = findRowStats(profileLevels.val);
            out.push({
                id: 'vp-val',
                source: 'VAL',
                label: 'VAL',
                price: profileLevels.val,
                anchorLabel: `VP (${vpApproachMode})`,
                profileBuyBtc: valStats.buy,
                profileSellBtc: valStats.sell,
                profileBinSize: binSize,
                userSelected: selectedAmtLevelId === 'vp-val',
            });
        }

        // Top 2 High-Volume Nodes distinct from POC
        if (chartLayers.volumeProfile && rows.length > 0 && profileLevels) {
            const hvns = [...rows]
                .filter((r) => Math.abs(r.price - profileLevels.poc) > (binSize ?? 10) * 2)
                .sort((a, b) => b.volume - a.volume)
                .slice(0, 2);
            hvns.forEach((hvn, idx) => {
                const id = `vp-hvn-${idx + 1}`;
                out.push({
                    id,
                    source: 'HVN',
                    label: `HVN ${idx + 1}`,
                    price: hvn.price,
                    bandLow: hvn.low,
                    bandHigh: hvn.high,
                    anchorLabel: `VP (${vpApproachMode})`,
                    profileBuyBtc: hvn.upVolume,
                    profileSellBtc: hvn.downVolume,
                    profileBinSize: binSize,
                    userSelected: selectedAmtLevelId === id,
                });
            });
        }

        const latestAvwap = multiBandAvwap.center.at(-1)?.value;
        if (chartLayers.avwap && latestAvwap && Number.isFinite(latestAvwap)) {
            out.push({
                id: 'avwap-center',
                source: 'AVWAP',
                label: 'AVWAP',
                price: Number(latestAvwap),

                anchorLabel: `AVWAP (${avwapSettings.anchorMode})`,
                userSelected: selectedAmtLevelId === 'avwap-center',
            });
        }

        if (chartLayers.avwap) {
            for (const [id, label, points] of [
                ['avwap-upper-1', 'AVWAP +1 SD', multiBandAvwap.band1Upper],
                ['avwap-lower-1', 'AVWAP -1 SD', multiBandAvwap.band1Lower],
                ['avwap-upper-2', 'AVWAP +2 SD', multiBandAvwap.band2Upper],
                ['avwap-lower-2', 'AVWAP -2 SD', multiBandAvwap.band2Lower],
            ] as const) {
                const price = points.at(-1)?.value;
                if (price && Number.isFinite(price)) out.push({ id, source: 'AVWAP', label, price,
                    anchorLabel: `AVWAP (${avwapSettings.anchorMode})`, userSelected: selectedAmtLevelId === id });
            }
        }
        for (const d of drawings) {
            if ((!d.onlyTf||d.onlyTf===timeframe) && d.type === 'horizontal' && (!replayActive||d.points.every(p=>p.time*1000<=(replayCursorMs??0))) && !drawingInvalidated(d,bars) && !d.hidden && d.points[0]) {
                out.push({
                    id: `user-${d.id}`,
                    source: 'USER',
                    label: 'Marked Level',
                    price: d.points[0].price,
                    anchorLabel: 'User Horizontal Line',
                    userSelected: selectedAmtLevelId === `user-${d.id}` || d.id === selectedDrawingId,
                });
            }
        }
        for(const {x,levels} of extraProfiles){
            if(!x.watch)continue;
            for(const source of ['POC','VAL','VAH'] as const){
                out.push({id:x.id+source,source,label:(x.name||x.kind||'VP')+' '+source,price:levels[source.toLowerCase() as 'poc'|'val'|'vah'],anchorLabel:'Extra profile · bar estimate',userSelected:true});
            }
        }
        for(const x of extras){
            if((x.tile??1)!==1||x.onlyTf&&x.onlyTf!==timeframe||!x.watch||x.deleted||x.hidden||x.venue!==marketVenue||x.profile||x.kind||hideChartTools||ivWallsOnlyMode||!hasAnchoredCoverage(studyBars,x.time))continue;
            const idx=resolveStudyAnchor(configFor(x).av.anchorMode,x.time);
            if(idx<0)continue;
            const price=extraAvwap(x,idx).center.findLast(p=>!replayActive||Number(p.time)*1000<=(replayCursorMs??0))?.value;
            if(price)out.push({id:x.id,source:'AVWAP',label:x.name||'Extra AVWAP',price,anchorLabel:'Manual AVWAP',userSelected:true});
        }
        out.push(...jevMarketContext.levels);
        return out.map((level) => attachHistoricalReferences(level, previousExtremes));
    }, [bars,extraAvwap,extras,extraProfiles,marketVenue,hideChartTools,ivWallsOnlyMode,studyBars,avwapPrefixSums,avwapSettings,replayActive,replayCursorMs,previousExtremes, jevMarketContext.levels, avwapSettings.anchorMode, chartLayers.avwap, chartLayers.volumeProfile, drawings, multiBandAvwap, profile, profileLevels, selectedAmtLevelId, selectedDrawingId, vpApproachMode]);

    const deskExpiry=useTerminalStore(s=>s.selectedExpiryFilter);
    const deskScope=dteFilter+':'+(deskExpiry??'');
    const deskLevels=useMemo(()=>[
        ...amtInputLevels,
        ...previousExtremes.references.map(r=>({id:'prior-'+r.label,label:r.label,price:r.price})),
        ...drawings.flatMap(d=>{
            if(d.hidden||d.onlyTf&&d.onlyTf!==timeframe||!d.points[0]||d.type==='horizontal'||drawingInvalidated(d,bars))return [];
            const price=d.points[0].price;
            if(d.type==='rectangle'&&d.points[1]){
                const other=d.points[1].price;
                return [{id:'zone-'+d.id,label:'Zone '+Math.round(price),price:(price+other)/2,bandLow:Math.min(price,other),bandHigh:Math.max(price,other)}];
            }
            return d.points.map((pt,i)=>({id:'point-'+d.id+'-'+i,label:d.type+' '+(i+1),price:pt.price}));
        }),
        ...(jevMarketContext.available&&gammaFlip>0?[{id:'gamma-flip',label:'Gamma flip',price:gammaFlip}]:[]),
    ],[amtInputLevels,previousExtremes,drawings,bars,timeframe,jevMarketContext.available,gammaFlip]);
    const amtTradeFeed = observationTradeFeed ?? aggregateTradeFeed;
    const causalReplayTrades = useMemo(() => {
        if (!replayActive) return amtTradeFeed?.trades ?? [];
        const raw = replayTrades ?? [];
        if (replayCursorMs === undefined) return raw;
        return raw.filter((t) => t.tradeTime <= replayCursorMs);
    }, [amtTradeFeed?.trades, replayActive, replayCursorMs, replayTrades]);

    const amtAnalyzer = useAmtAnalyzer({
        venue: marketVenue,
        levels: amtInputLevels,
        selectedLevelId: selectedAmtLevelId,
        closedBars: confirmationBars,
        trades: causalReplayTrades,
        topBook: replayActive ? null : liquidityFeed.topBook,
        sequenceState: replayActive ? 'OFFLINE' : liquidityFeed.sequence.state,
        resyncRequired: replayActive ? false : liquidityFeed.resyncRequired,
        tradeConnected: replayActive ? replayPrecisionMode === 'TRADE' : Boolean(amtTradeFeed?.connected),
        resetKey: `${replayActive ? `replay:${replaySessionId ?? 'default'}` : 'LIVE'}:${dteFilter}:${rawAnchorTime}:${range?.startTime ?? ''}:${storeVpSettings.extendRight || vpApproachMode !== 'FREE_HOLD' ? 'developing' : range?.endTime ?? ''}`,
        asOfMs: observationAsOfMs,
        tradeGapCount: amtTradeFeed?.coverage.gapCount ?? 0,
    });

    const jevContextKey = `${marketVenue}:${replayActive ? `REPLAY:${replaySessionId ?? 'default'}` : dataMode}`;
    useEffect(() => {
        const latestTrade = causalReplayTrades.at(-1);
        const coverage = amtTradeFeed?.coverage;
        const studyCovered = hasAnchoredCoverage(studyBars, rawAnchorTime || Number(studyBars[studyAnchorIndex]?.time));
        useJevLevelStore.getState().publish({
            contextKey: jevContextKey, venue: marketVenue, asOfMs: observationAsOfMs,
            spot: replayActive ? bars.at(-1)?.close ?? 0 : marketFeed.ticker?.lastPrice ?? bars.at(-1)?.close ?? 0,
            studyReady: !replayActive && dataMode === 'LIVE' && studyCovered &&
                (timeframe === '1H' ? marketFeed.state === 'LIVE' : hourFeed.state === 'LIVE') &&
                (!chartLayers.volumeProfile || intrabarProfile.state === 'LIVE'),
            tradeHealthy: !replayActive && Boolean(amtTradeFeed?.connected) &&
                coverage?.quality !== 'UNAVAILABLE' && coverage?.sequenceState === 'LIVE' &&
                Boolean(latestTrade && observationAsOfMs - latestTrade.tradeTime <= 10_000),
            confirmationHealthy: !replayActive && (timeframe === '15m' ? marketFeed.state === 'LIVE' : confirmationFeed.state === 'LIVE'),
            feedIssues: [
                ...(coverage?.sequenceState !== 'LIVE' || !amtTradeFeed?.connected
                    ? [`Trade tape: ${coverage?.sequenceState ?? 'unavailable'}. Waiting for valid, continuous live trades.`] : []),
                ...((timeframe === '15m' ? marketFeed.state : confirmationFeed.state) !== 'LIVE'
                    ? [`15-minute candles: ${timeframe === '15m' ? marketFeed.state : confirmationFeed.state}. Waiting for a current candle update.`] : []),
                ...(latestTrade && observationAsOfMs - latestTrade.tradeTime > 10_000
                    ? ['Latest observed trade is over 10 seconds old.'] : []),
            ],
            levels: amtInputLevels, events: amtAnalyzer.events, marketContext: jevMarketContext, previousExtremes,
            anchorTimeSec: Number(studyBars[studyAnchorIndex]?.time) || null,
            profileStartSec: selectedStartTime, profileEndSec: selectedEndTime === null || selectedStartTime === null ? null : anchoredProfileBounds(selectedStartTime, selectedEndTime).endSec,
        });
    }, [amtTradeFeed?.connected, amtTradeFeed?.coverage, amtAnalyzer.events, amtInputLevels, bars,
        causalReplayTrades, chartLayers.volumeProfile, confirmationFeed.state, dataMode, hourFeed.state,
        intrabarProfile.state, jevContextKey, jevMarketContext, previousExtremes, marketFeed.state, marketFeed.ticker?.lastPrice, marketVenue,
        observationAsOfMs, rawAnchorTime, replayActive, selectedEndTime, selectedStartTime, studyAnchorIndex, studyBars, timeframe]);
    useEffect(() => () => useJevLevelStore.getState().clear(jevContextKey), [jevContextKey]);

    const handleSelectVpApproach = useCallback((mode: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD') => {
        setVpApproachMode(mode);
        if (storeVpSettings.extendLeft || storeVpSettings.extendRight) {
            setVpSettings({ ...storeVpSettings, extendLeft: false, extendRight: false });
        }
        if (!bars.length) return;
        const newRange = calculateRangeForApproach(mode, studyBars);
        if (newRange) {
            setRange(newRange);
        }
    }, [bars, studyBars, calculateRangeForApproach, setVpApproachMode, setVpSettings, storeVpSettings]);

    const handleFitVpToVisibleViewport = useCallback(() => {
        if (!bars.length || !priceChartRef.current) return;
        const logicalRange = priceChartRef.current.timeScale().getVisibleLogicalRange();
        if (!logicalRange) return;
        const startIdx = Math.max(0, Math.min(bars.length - 1, Math.floor(logicalRange.from)));
        const endIdx = Math.max(startIdx + 1, Math.min(bars.length - 1, Math.ceil(logicalRange.to)));
        if (storeVpSettings.extendLeft || storeVpSettings.extendRight) {
            setVpSettings({ ...storeVpSettings, extendLeft: false, extendRight: false });
        }
        setRange({ startTime: Number(bars[startIdx].time), endTime: Number(bars[endIdx].time) });
        setVpApproachMode('FREE_HOLD');
    }, [bars, setVpApproachMode, setVpSettings, storeVpSettings]);

    useEffect(() => {
        if (!vpActionRequest) return;
        if (vpActionRequest.type === 'FIT_VISIBLE') {
            handleFitVpToVisibleViewport();
        } else if (vpActionRequest.type === 'PRESET' && vpActionRequest.preset) {
            handleSelectVpApproach(vpActionRequest.preset);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [vpActionRequest?.nonce]);

    const handleSelectDeltaApproach = useCallback((mode: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD') => {
        setDeltaApproachMode(mode);
        if (deltaSettings.extendLeft || deltaSettings.extendRight) {
            setDeltaSettings({ ...deltaSettings, extendLeft: false, extendRight: false });
        }
        if (!bars.length) return;
        const newRange = calculateRangeForApproach(mode, bars);
        if (newRange) setDeltaLocalRange(newRange);
    }, [bars, calculateRangeForApproach, deltaSettings, setDeltaSettings]);

    const handleFitDeltaToVisibleViewport = useCallback(() => {
        if (!bars.length || !priceChartRef.current) return;
        const logicalRange = priceChartRef.current.timeScale().getVisibleLogicalRange();
        if (!logicalRange) return;
        const startIdx = Math.max(0, Math.min(bars.length - 1, Math.floor(logicalRange.from)));
        const endIdx = Math.max(startIdx + 1, Math.min(bars.length - 1, Math.ceil(logicalRange.to)));
        if (deltaSettings.extendLeft || deltaSettings.extendRight) {
            setDeltaSettings({ ...deltaSettings, extendLeft: false, extendRight: false });
        }
        setDeltaLocalRange({ startTime: Number(bars[startIdx].time), endTime: Number(bars[endIdx].time) });
        setDeltaApproachMode('FREE_HOLD');
    }, [bars, deltaSettings, setDeltaSettings]);

    useEffect(() => {
        if (!deltaActionRequest) return;
        if (deltaActionRequest.type === 'FIT_VISIBLE') {
            handleFitDeltaToVisibleViewport();
        } else if (deltaActionRequest.type === 'PRESET' && deltaActionRequest.preset) {
            handleSelectDeltaApproach(deltaActionRequest.preset);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deltaActionRequest?.nonce]);

    const handleSelectTpoApproach = useCallback((mode: 'DAILY' | 'WEEKLY' | 'PREV_SESSION' | 'FREE_HOLD') => {
        setTpoApproachMode(mode);
        if (tpoSettings.extendLeft || tpoSettings.extendRight) {
            setTpoSettings({ ...tpoSettings, extendLeft: false, extendRight: false });
        }
        if (!bars.length) return;
        const newRange = calculateRangeForApproach(mode, bars);
        if (newRange) setTpoLocalRange(newRange);
    }, [bars, calculateRangeForApproach, setTpoSettings, tpoSettings]);

    const handleFitTpoToVisibleViewport = useCallback(() => {
        if (!bars.length || !priceChartRef.current) return;
        const logicalRange = priceChartRef.current.timeScale().getVisibleLogicalRange();
        if (!logicalRange) return;
        const startIdx = Math.max(0, Math.min(bars.length - 1, Math.floor(logicalRange.from)));
        const endIdx = Math.max(startIdx + 1, Math.min(bars.length - 1, Math.ceil(logicalRange.to)));
        if (tpoSettings.extendLeft || tpoSettings.extendRight) {
            setTpoSettings({ ...tpoSettings, extendLeft: false, extendRight: false });
        }
        setTpoLocalRange({ startTime: Number(bars[startIdx].time), endTime: Number(bars[endIdx].time) });
        setTpoApproachMode('FREE_HOLD');
    }, [bars, setTpoSettings, tpoSettings]);

    useEffect(() => {
        if (!tpoActionRequest) return;
        if (tpoActionRequest.type === 'FIT_VISIBLE') {
            handleFitTpoToVisibleViewport();
        } else if (tpoActionRequest.type === 'PRESET' && tpoActionRequest.preset) {
            handleSelectTpoApproach(tpoActionRequest.preset);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tpoActionRequest?.nonce]);

    const sessionTimeToX = useCallback((time: number): number | null => {
        const chart = priceChartRef.current;
        const b = barsRef.current;
        if (!chart || !b.length) return null;
        const logical = timeToLogicalIndex(barTimesRef.current, time, TIMEFRAME_SECONDS[timeframe]);
        if (logical !== null) {
            const coord = chart.timeScale().logicalToCoordinate(logical as any);
            if (coord !== null && Number.isFinite(Number(coord))) return Number(coord);
        }
        const coord = chart.timeScale().timeToCoordinate(time as any);
        return coord === null ? null : Number(coord);
    }, [timeframe]);

    const sessionPriceToY = useCallback((price: number): number | null => {
        const coord = priceSeriesRef.current?.priceToCoordinate(price);
        return coord === null || coord === undefined ? null : Number(coord);
    }, []);

    const sessionYToPrice = useCallback((yPx: number): number | null => {
        const price = priceSeriesRef.current?.coordinateToPrice(yPx as any);
        return price === null || price === undefined || !Number.isFinite(Number(price)) ? null : Number(price);
    }, []);

    const handleSimBracketDraggingChange = useCallback((dragging: boolean) => {
        priceChartRef.current?.applyOptions({
            handleScroll: !dragging,
            handleScale: !dragging,
        });
    }, []);

    function handleDrawing(event: React.PointerEvent<HTMLDivElement>) {
        if (replayPickStartBarMode && onPickReplayStartBar) {
            const point = drawingPointFromClient(event.clientX, event.clientY);
            if (point) {
                onPickReplayStartBar(point.time * 1000);
                setDrawingStatus(`Replay cursor moved to ${new Date(point.time * 1000).toISOString().slice(0, 19)} UTC`);
            }
            return;
        }
        if (activeTool === 'cursor') return;
        const point = drawingPointFromClient(event.clientX, event.clientY);
        if (!point) return;
        const tool = activeTool as DrawingType;

        if (isPositionType(tool)) {
            const tfSec = TIMEFRAME_SECONDS[timeframe];
            const lastBarTime = Number(bars[bars.length - 1]?.time ?? point.time);
            const startIndex = nearestBarIndex(bars, point.time);
            const targetIndex = startIndex + POSITION_DEFAULT_EXTENT_BARS;
            const rightTime = point.time >= lastBarTime
                ? point.time + POSITION_DEFAULT_EXTENT_BARS * tfSec
                : targetIndex <= bars.length - 1
                    ? Number(bars[targetIndex].time)
                    : lastBarTime + (targetIndex - (bars.length - 1)) * tfSec;
            const newDrawing = withSavedStyle(createPositionDrawing(crypto.randomUUID(), tool, point, rightTime));
            setDrawings((current) => {
                const next = [...current, newDrawing];
                setHistory((h) => pushHistory(h, current));
                return next;
            });
            setSelectedDrawingId(newDrawing.id);
            setSelectedObject(null);
            if (newDrawing.position) {
                setSavedRiskPosition({
                    drawingId: newDrawing.id,
                    side: tool === 'long-position' ? 'LONG' : 'SHORT',
                    entry: newDrawing.position.entry,
                    stop: newDrawing.position.stop,
                    target: newDrawing.position.target,
                    updatedAtMs: Date.now(),
                });
            }
            setLastDeletedDrawing(null);
            setDrawingStatus(`${drawingLabel(tool)} added`);
            requestAnimationFrame(() => persistScaleRef.current());
            if (!keepDrawing) onActiveToolChange('cursor');
            return;
        }

        if (tool === 'horizontal' || tool === 'horizontal-ray' || tool === 'vertical' || tool === 'text') {
            const newDrawing = withSavedStyle(createDrawing(crypto.randomUUID(), tool, [point]));
            setDrawings((current) => {
                const next = [...current, newDrawing];
                setHistory((h) => pushHistory(h, current));
                return next;
            });
            setSelectedDrawingId(tool === 'text' ? newDrawing.id : null);
            setTextEditorOpen(tool === 'text');
            setSelectedObject(null);
            setLastDeletedDrawing(null);
            setDrawingStatus(`${drawingLabel(tool)} added`);
            requestAnimationFrame(() => persistScaleRef.current());
            if (!keepDrawing) onActiveToolChange('cursor');
            return;
        }

        if (!drawingDraft || drawingDraft.type !== tool) {
            const draft = withSavedStyle(createDrawing('drawing-preview', tool, [point, point]));
            setDrawingDraft(draft);
            setSelectedDrawingId(null);
            setSelectedObject(null);
            setDrawingStatus('Select the second point');
            return;
        }

        if (tool === 'parallel-channel' && drawingDraft.points.length === 2) {
            setDrawingDraft({
                ...drawingDraft,
                points: [drawingDraft.points[0], point, point],
            });
            setDrawingStatus('Move cursor and click to set channel width');
            return;
        }

        const finalizedPoints =
            tool === 'parallel-channel' && drawingDraft.points.length === 3
                ? [drawingDraft.points[0], drawingDraft.points[1], point]
                : [drawingDraft.points[0], point];
        const newDrawing: DrawingObject = {
            ...drawingDraft,
            id: crypto.randomUUID(),
            points: finalizedPoints,
        };
        setDrawings((current) => {
            const next = [...current, newDrawing];
            setHistory((h) => pushHistory(h, current));
            return next;
        });
        setDrawingDraft(null);
        setSelectedDrawingId(tool === 'rectangle' || tool === 'parallel-channel' ? newDrawing.id : null);
        setSelectedObject(null);
        setLastDeletedDrawing(null);
        setDrawingStatus(`${drawingLabel(tool)} added`);
        requestAnimationFrame(() => persistScaleRef.current());
        if (!keepDrawing) onActiveToolChange('cursor');
    }

    function handleDrawingPointerMove(event: React.PointerEvent<HTMLDivElement>) {
        if (!drawingDraft) return;
        const point = drawingPointFromClient(event.clientX, event.clientY);
        if (!point) return;
        setDrawingDraft((current) => {
            if (!current) return null;
            if (current.points.length >= 3) {
                return { ...current, points: [current.points[0], current.points[1], point] };
            }
            return { ...current, points: [current.points[0], point] };
        });
    }

    function beginDrawingDrag(event: React.PointerEvent<SVGElement>, drawingId: string, target: DrawingDragTarget) {
        event.preventDefault();
        event.stopPropagation();
        const original = drawings.find((drawing) => drawing.id === drawingId);
        setSelectedDrawingId(drawingId);
        setSelectedObject(null);
        if (!original || original.locked || event.button !== 0) return;
        const startPoint = drawingPointFromClient(event.clientX, event.clientY);
        if (!startPoint) return;
        try {
            event.currentTarget.setPointerCapture?.(event.pointerId);
            activeDragElementRef.current = { el: event.currentTarget, pointerId: event.pointerId };
        } catch {
            activeDragElementRef.current = null;
        }
        setHistory((h) => pushHistory(h, drawings));
        const copied=event.ctrlKey || event.metaKey;
        const moving=copied ? duplicateDrawing(original,crypto.randomUUID()) : cloneDrawing(original);
        if(copied){
            setDrawings(current=>[...current,moving]);
            setSelectedDrawingId(moving.id);
        }
        setDrawingDrag({
            copied,
            drawingId:moving.id,
            target:copied ? {kind:'body'} : target,
            clientX:event.clientX,clientY:event.clientY,startPoint,
            startIndex: nearestBarIndex(bars, startPoint.time),
            original: moving,
        });
    }

    const removeDrawing = useCallback((drawingId: string) => {
        const drawing = drawings.find((candidate) => candidate.id === drawingId);
        if (!drawing || drawing.locked) return;
        setDrawings((current) => {
            const next = current.filter((candidate) => candidate.id !== drawingId);
            setHistory((h) => pushHistory(h, current));
            return next;
        });
        setLastDeletedDrawing(drawing);
        setSelectedDrawingId(null);
        setDrawingStatus(`${drawingLabel(drawing.type)} removed. Undo is available.`);
    }, [drawings]);

    function restoreLastDeletedDrawing() {
        if (!lastDeletedDrawing) return;
        setDrawings((current) => {
            const next = [...current.filter((drawing) => drawing.id !== lastDeletedDrawing.id), lastDeletedDrawing];
            setHistory((h) => pushHistory(h, current));
            return next;
        });
        setSelectedDrawingId(null);
        setLastDeletedDrawing(null);
        setDrawingStatus('Drawing restored');
    }

    useEffect(() => {
        const endDrag = () => {
            if (!isDraggingChartRef.current) return;
            isDraggingChartRef.current = false;
            const settled=lastKnownLogicalRangeRef.current;
            if(settled){
                const times=committedBarTimesRef.current.length?committedBarTimesRef.current:barTimesRef.current;
                const step=TIMEFRAME_SECONDS[committedTimeframeRef.current];
                const fromSec=logicalIndexToTime(times,settled.from,step),toSec=logicalIndexToTime(times,settled.to,step);
                if(fromSec!==null&&toSec!==null)setVisibleTimeBounds({fromSec,toSec});
                setChartViewportVersion(v=>v+1);
            }
            const chart = priceChartRef.current;
            if (chart) {
                const psAuto = Boolean(chart.priceScale('right').options().autoScale);
                isManualPriceScaleRef.current = !psAuto;
                const lr = lastKnownLogicalRangeRef.current;
                const curLen = barsRef.current.length;
                const away = curLen > 2 && ((lr !== null && lr.to < curLen - 5) || !psAuto);
                if (away !== isAwayFromLatestRef.current) {
                    isAwayFromLatestRef.current = away;
                    setIsAwayFromLatest(away);
                }
            }
            persistScaleRef.current();
            requestAnimationFrame(() => {
                paintImperativeRef.current();
                updateOverlayRef.current();
                updateCvdResetMarkersRef.current();
                const latestRange = lastKnownLogicalRangeRef.current;
                if (latestRange && showLeftExecutionPaneRef.current) {
                    setVisibleLogicalRangeState((prev) =>
                        prev && Math.abs(prev.from - latestRange.from) < 1e-4 && Math.abs(prev.to - latestRange.to) < 1e-4
                            ? prev
                            : { from: latestRange.from, to: latestRange.to },
                    );
                }
            });
        };
        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', endDrag);
        return () => {
            window.removeEventListener('pointerup', endDrag);
            window.removeEventListener('pointercancel', endDrag);
        };
    }, []);

    function handleBlankChartPointerDown() {
        isDraggingChartRef.current = true;
        if (selectedDrawingId !== null) setSelectedDrawingId(null);
        if (selectedObject !== null) setSelectedObject(null);
        if (settingsOpen) setSettingsOpen(false);
        if (fibSettingsOpen) setFibSettingsOpen(false);
    }

    useEffect(() => {
        if (!drawingDrag) return;
        const applyPoint = (clientX: number, clientY: number,shift:boolean): DrawingObject | null => {
            if(shift&&drawingDrag.target.kind==='body'){
                if(Math.abs(clientX-drawingDrag.clientX)>Math.abs(clientY-drawingDrag.clientY))clientY=drawingDrag.clientY;
                else clientX=drawingDrag.clientX;
            }
            const point = drawingPointFromClient(clientX, clientY);
            if (!point) return null;
            const tfSec = TIMEFRAME_SECONDS[timeframe];
            const currentLogical = timeToLogicalIndex(barTimes, point.time, tfSec) ?? nearestBarIndex(bars, point.time);
            const startLogical = timeToLogicalIndex(barTimes, drawingDrag.startPoint.time, tfSec) ?? drawingDrag.startIndex;
            const logicalDelta = Math.round(currentLogical - startLogical);
            const priceDelta = point.price - drawingDrag.startPoint.price;
            const shiftTime = (time: number) => {
                const origLogical = Math.round(timeToLogicalIndex(barTimes, time, tfSec) ?? nearestBarIndex(bars, time));
                const nextLogical = origLogical + logicalDelta;
                if (nextLogical >= 0 && nextLogical <= bars.length - 1) {
                    return Number(bars[nextLogical].time);
                }
                if (nextLogical > bars.length - 1) {
                    return Number(bars[bars.length - 1].time) + (nextLogical - (bars.length - 1)) * tfSec;
                }
                return Number(bars[0].time) + nextLogical * tfSec;
            };
            const updatedDrawing = applyDrawingDrag(drawingDrag.original, drawingDrag.target, {
                current: point,
                priceDelta,
                shiftTime,
            });
            setDrawings((current) => current.map((d) => (d.id === drawingDrag.drawingId ? updatedDrawing : d)));
            return updatedDrawing;
        };
        const move = (event: PointerEvent) => {
            pendingDrawingDragPointRef.current = { shift:event.shiftKey,clientX: event.clientX, clientY: event.clientY };
            if (drawingDragRafRef.current !== null) return;
            drawingDragRafRef.current = requestAnimationFrame(() => {
                drawingDragRafRef.current = null;
                const pending = pendingDrawingDragPointRef.current;
                if (pending) applyPoint(pending.clientX, pending.clientY,pending.shift);
            });
        };
        const cleanupDrag = () => {
            if (drawingDragRafRef.current !== null) {
                cancelAnimationFrame(drawingDragRafRef.current);
                drawingDragRafRef.current = null;
            }
            if (activeDragElementRef.current) {
                try {
                    activeDragElementRef.current.el.releasePointerCapture?.(activeDragElementRef.current.pointerId);
                } catch {
                    // ignore
                }
                activeDragElementRef.current = null;
            }
            pendingDrawingDragPointRef.current = null;
            setDrawingDrag(null);
        };
        const cancelDrag = () => {
            cleanupDrag();
            setDrawings(current=>drawingDrag.copied ? current.filter(d=>d.id!==drawingDrag.drawingId) : current.map(d=>d.id===drawingDrag.drawingId ? drawingDrag.original : d));
            setDrawingStatus('Drawing edit cancelled');
        };
        const up = (event: PointerEvent) => {
            const finalDrawing = applyPoint(event.clientX, event.clientY,event.shiftKey);
            cleanupDrag();
            if (
                finalDrawing &&
                drawingDrag.target.kind === 'position-line' &&
                (drawingDrag.target.line === 'stop' || drawingDrag.target.line === 'target') &&
                isPositionType(finalDrawing.type) &&
                finalDrawing.position &&
                drawingDrag.original.position
            ) {
                const field = drawingDrag.target.line === 'target' ? 'targetPrice' : 'stopPrice';
                const oldPrice =
                    drawingDrag.target.line === 'target'
                        ? drawingDrag.original.position.target
                        : drawingDrag.original.position.stop;
                const proposedPrice =
                    drawingDrag.target.line === 'target'
                        ? finalDrawing.position.target
                        : finalDrawing.position.stop;
                if (Math.abs(proposedPrice - oldPrice) >= 0.1) {
                    setPendingDrawingEdit({
                        previousDrawing: drawingDrag.original,
                        proposal: {
                            kind: 'DRAWING',
                            id: finalDrawing.id,
                            field,
                            fieldLabel: drawingDrag.target.line === 'target' ? 'Take Profit' : 'Stop Loss',
                            side: finalDrawing.type === 'long-position' ? 'LONG' : 'SHORT',
                            oldPrice,
                            proposedPrice,
                            isDrawingEdit: true,
                        },
                    });
                    return;
                }
            }
            setDrawingStatus('Drawing updated');
            requestAnimationFrame(() => persistScaleRef.current());
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up, { once: true });
        window.addEventListener('pointercancel', cancelDrag, { once: true });
        return () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', cancelDrag);
            if (drawingDragRafRef.current !== null) {
                cancelAnimationFrame(drawingDragRafRef.current);
                drawingDragRafRef.current = null;
            }
        };
    }, [barTimes, bars, drawingDrag, drawingPointFromClient, timeframe]);

    useEffect(() => {
        const handler = (event: KeyboardEvent) => {
            const target = event.target;
            if (target instanceof Element && target.matches('input, textarea, select, [contenteditable="true"]')) return;
            if (event.key === 'Escape') {
                setDrawingDraft(null);
                setSelectedDrawingId(null);
                setSelectedObject(null);
                setSettingsOpen(false);
                setFibSettingsOpen(false);
                setDrawingStatus('Selection cleared');
                return;
            }
            if ((event.key === 'Delete' || event.key === 'Backspace') && selectedDrawingId) {
                const selected = drawings.find((drawing) => drawing.id === selectedDrawingId);
                if (!selected || selected.locked) return;
                event.preventDefault();
                removeDrawing(selectedDrawingId);
                return;
            }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd' && selectedDrawingId) {
                const selected = drawings.find((d) => d.id === selectedDrawingId);
                if (!selected) return;
                event.preventDefault();
                const copy = duplicateDrawing(selected, crypto.randomUUID(), TIMEFRAME_SECONDS[timeframe] * 2);
                setDrawings((current) => {
                    const next = [...current, copy];
                    setHistory((h) => pushHistory(h, current));
                    return next;
                });
                setSelectedDrawingId(copy.id);
                setDrawingStatus(`${drawingLabel(copy.type)} duplicated`);
                return;
            }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
                event.preventDefault();
                const result = undoHistory(history, drawings);
                if (result) {
                    setHistory(result.history);
                    setDrawings(result.drawings);
                    setSelectedDrawingId(null);
                    setDrawingStatus('Undo');
                }
                return;
            }
            if (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') ||
                ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && event.shiftKey)) {
                event.preventDefault();
                const result = redoHistory(history, drawings);
                if (result) {
                    setHistory(result.history);
                    setDrawings(result.drawings);
                    setSelectedDrawingId(null);
                    setDrawingStatus('Redo');
                }
                return;
            }
            if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key) && selectedDrawingId) {
                const selected = drawings.find((d) => d.id === selectedDrawingId);
                if (!selected || selected.locked) return;
                event.preventDefault();
                const mult = event.shiftKey ? 10 : 1;
                const barStep = (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0) * mult;
                const priceStep = (event.key === 'ArrowUp' ? 5 : event.key === 'ArrowDown' ? -5 : 0) * mult;
                const shiftTime = (time: number) => {
                    const idx = nearestBarIndex(bars, time);
                    const nextIdx = Math.max(0, Math.min(bars.length - 1, idx + barStep));
                    return Number(bars[nextIdx].time);
                };
                const next = nudgeDrawing(selected, priceStep, shiftTime);
                setDrawings((curr) => {
                    const updated = curr.map((d) => d.id === selected.id ? next : d);
                    setHistory((h) => pushHistory(h, curr));
                    return updated;
                });
                return;
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [bars, drawings, history, lastDeletedDrawing, removeDrawing, selectedDrawingId]);

    useEffect(() => {
        if (activeTool === 'cursor') {
            queueMicrotask(() => setDrawingDraft(null));
            return;
        }
        queueMicrotask(() => {
            setSelectedDrawingId(null);
            setSelectedObject(null);
        });
    }, [activeTool]);

    useEffect(() => {
        queueMicrotask(() => {
            setSelectedDrawingId(null);
            setSelectedObject(null);
            setDrawingDraft(null);
        });
    }, [activeWorkspace, replayActive]);

    const selectedDrawing = drawings.find((drawing) => drawing.id === selectedDrawingId) ?? null;
    const selectedDrawingView = drawingViews.find((view) => view.drawing.id === selectedDrawingId && !view.preview) ?? null;

    const profileLeft = overlayLayout.profileLeftX === null || overlayLayout.profileRightX === null
        ? null
        : Math.min(overlayLayout.profileLeftX, overlayLayout.profileRightX);
    const profileWidth = overlayLayout.profileLeftX === null || overlayLayout.profileRightX === null
        ? 0
        : Math.max(4, Math.abs(overlayLayout.profileRightX - overlayLayout.profileLeftX));
    const deltaLeft = overlayLayout.deltaLeftX === null || overlayLayout.deltaRightX === null
        ? null
        : Math.min(overlayLayout.deltaLeftX, overlayLayout.deltaRightX);
    const deltaWidth = overlayLayout.deltaLeftX === null || overlayLayout.deltaRightX === null
        ? 0
        : Math.max(4, Math.abs(overlayLayout.deltaRightX - overlayLayout.deltaLeftX));
    const tpoLeft = overlayLayout.tpoLeftX === null || overlayLayout.tpoRightX === null
        ? null
        : Math.min(overlayLayout.tpoLeftX, overlayLayout.tpoRightX);
    const tpoWidth = overlayLayout.tpoLeftX === null || overlayLayout.tpoRightX === null
        ? 0
        : Math.max(4, Math.abs(overlayLayout.tpoRightX - overlayLayout.tpoLeftX));
    const selectedDrawingAnchor = selectedDrawingView
        ? selectedDrawingView.points.length >= 2
            ? {
                x: (selectedDrawingView.points[0].x + selectedDrawingView.points[1].x) / 2,
                y: Math.min(selectedDrawingView.points[0].y, selectedDrawingView.points[1].y),
            }
            : selectedDrawingView.drawing.type === 'horizontal'
                ? { x: overlayLayout.width * 0.5, y: selectedDrawingView.points[0].y }
                : selectedDrawingView.drawing.type === 'vertical'
                    ? { x: selectedDrawingView.points[0].x, y: overlayLayout.height * 0.35 }
                    : selectedDrawingView.points[0]
        : null;
    const toolbarPosition = selectedDrawingAnchor
        ? constrainToolbarPosition(selectedDrawingAnchor, overlayLayout)
        : { left: 0, top: 0 };
    const showLeftExecutionPane = false;
    const sharedTimeToX = useCallback((timeSec: number): number | null => {
        const chart = priceChartRef.current;
        if (!chart || !barsRef.current.length || !Number.isFinite(timeSec)) return null;
        const useCommitted = committedBarTimesRef.current.length > 0;
        const curTimes = useCommitted
            ? committedBarTimesRef.current
            : barTimesRef.current.length === barsRef.current.length
                ? barTimesRef.current
                : barsRef.current.map((b) => Number(b.time));
        const tfSec = TIMEFRAME_SECONDS[useCommitted ? committedTimeframeRef.current : timeframeRef.current];
        const logical = timeToLogicalIndex(curTimes, timeSec, tfSec);
        if (logical !== null && Number.isFinite(logical)) {
            const ts = chart.timeScale();
            const lastIdx = curTimes.length - 1;
            const loIdx = Math.max(0, Math.min(lastIdx - 1, Math.floor(logical)));
            const hiIdx = Math.min(lastIdx, loIdx + 1);
            const loCoord = ts.logicalToCoordinate(loIdx as any);
            const hiCoord = ts.logicalToCoordinate(hiIdx as any);
            if (
                loCoord !== null &&
                hiCoord !== null &&
                Number.isFinite(Number(loCoord)) &&
                Number.isFinite(Number(hiCoord)) &&
                hiIdx > loIdx
            ) {
                const pxPerBar = (Number(hiCoord) - Number(loCoord)) / (hiIdx - loIdx);
                return Number(loCoord) + (logical - loIdx) * pxPerBar;
            }
            if (loCoord !== null && Number.isFinite(Number(loCoord)) && lastIdx === 0) {
                return Number(loCoord);
            }
        }
        const direct = chart.timeScale().timeToCoordinate(timeSec as DemoMarketBar['time']);
        return direct === null ? null : Number(direct);
    }, [timeframe]);

    React.useLayoutEffect(()=>{projectTimeRef.current=sharedTimeToX},[sharedTimeToX]);
    const sharedXToTimeSec = useCallback((xPx: number): number | null => {
        const chart = priceChartRef.current;
        if (!chart || !barsRef.current.length || !Number.isFinite(xPx) || xPx < 0) return null;
        const ts = chart.timeScale();
        const plotW = readChartPlotWidth(chart);
        if (plotW !== null && xPx > plotW) return null;
        const logical = ts.coordinateToLogical(xPx as any);
        if (logical === null || !Number.isFinite(Number(logical))) return null;
        const useCommitted = committedBarTimesRef.current.length > 0;
        const curTimes = useCommitted
            ? committedBarTimesRef.current
            : barTimesRef.current.length === barsRef.current.length
                ? barTimesRef.current
                : barsRef.current.map((b) => Number(b.time));
        const tfSec = TIMEFRAME_SECONDS[useCommitted ? committedTimeframeRef.current : timeframeRef.current];
        // coordinateToLogical rounds to a bar. Invert the same fractional scale
        // used by sharedTimeToX so intrabar movement remains continuous.
        const a = ts.logicalToCoordinate(0 as any);
        const b = ts.logicalToCoordinate(1 as any);
        const index = a !== null && b !== null && b > a ? (xPx-a)/(b-a) : Number(logical);
        return logicalIndexToTime(curTimes, index, tfSec);
    }, [readChartPlotWidth, timeframe]);

    useEffect(() => {
        driftPointerTime.current = activeOrderFlowStudy === 'NET_DRIFT' ? sharedXToTimeSec : null;
    }, [activeOrderFlowStudy, sharedXToTimeSec]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const win = window as unknown as {
            __BTC_PRICE_CHART_TIME_TO_X__?: {
                timeToX: (timeSec: number) => number | null;
                xToTimeSec: (xPx: number) => number | null;
                plotWidthPx: () => number | null;
                rightGutterPx: () => number | null;
                visibleTimeBounds: () => { fromSec: number; toSec: number } | null;
                barTimeRange: () => { firstSec: number; lastSec: number; count: number; timeframe: ChartTimeframe } | null;
            };
        };
        win.__BTC_PRICE_CHART_TIME_TO_X__ = {
            timeToX: sharedTimeToX,
            xToTimeSec: sharedXToTimeSec,
            plotWidthPx: () => readChartPlotWidth(priceChartRef.current),
            rightGutterPx: () => {
                const w = priceChartRef.current?.priceScale('right').width();
                return w !== undefined && Number.isFinite(w) ? Number(w) : null;
            },
            visibleTimeBounds: () => visibleTimeBounds,
            barTimeRange: () => {
                const useCommitted = committedBarsRef.current.length > 0;
                const list = useCommitted ? committedBarsRef.current : barsRef.current;
                if (!list.length) return null;
                return {
                    firstSec: Number(list[0].time),
                    lastSec: Number(list[list.length - 1].time),
                    count: list.length,
                    timeframe: useCommitted ? committedTimeframeRef.current : timeframeRef.current,
                };
            },
        };
        return () => {
            delete win.__BTC_PRICE_CHART_TIME_TO_X__;
        };
    }, [sharedTimeToX, sharedXToTimeSec, timeframe, visibleTimeBounds]);

    const priceAtTimeSec = useCallback((timeSec: number): number | null => {
        const bar = findByTime(barsRef.current, Math.floor(timeSec));
        if (bar) return bar.close;
        const list = barsRef.current;
        for (let i = list.length - 1; i >= 0; i--) {
            if (Number(list[i].time) <= timeSec) return list[i].close;
        }
        return list[0]?.close ?? null;
    }, []);

    const driftHistory=useDesk(netDrift,dataMode==='LIVE'&&!replayActive);
    const flowVisible=floating||studyPaneOpen&&(activeOrderFlowStudy==='NET_DRIFT'||layout.stack.includes('NET_DRIFT'));
    const minuteFeed=useBinanceMarketFeed('1m',flowVisible&&dataMode==='LIVE'&&!replayActive&&timeframe!=='1m'&&studySettings.style.showPriceOverlay!==false,marketVenue);
    const flowPrices=useMemo(()=>dataMode!=='LIVE'||replayActive?[]:(timeframe==='1m'?bars:minuteFeed.candles)
        .filter(b=>Number.isFinite(b.close)&&b.close>0).map(b=>({time:Number(b.time),close:b.close})),[dataMode,replayActive,timeframe,bars,minuteFeed.candles]);
    // Archive quotes are closed hourly candles, timestamped at their close.
    // Keep the recent one-minute tail for live comparison.
    const plotPrices=useMemo(()=>{
        if(!driftHistory.days||dataMode!=='LIVE'||replayActive)return flowPrices;
        const cutoff=flowPrices[0]?.time??observationAsOfMs/1000;
        return [...studyBars.map(b=>({time:Number(b.time)+3600,close:b.close,step:3600})).filter(b=>b.time<cutoff),...flowPrices];
    },[flowPrices,driftHistory.days,studyBars,dataMode,replayActive,observationAsOfMs]);
    const priceOverlayBars = useMemo(
        () => bars.map((b) => ({ time: Number(b.time), open: b.open, high: b.high, low: b.low, close: b.close })),
        [bars],
    );

    const handleZoomToTimeWindow = useCallback((fromSec: number, toSec: number) => {
        const chart = priceChartRef.current;
        if (!chart || !barsRef.current.length) return;
        const times = barTimesRef.current.length ? barTimesRef.current : barsRef.current.map((b) => Number(b.time));
        const tfSec = TIMEFRAME_SECONDS[timeframe];
        const lo = timeToLogicalIndex(times, fromSec, tfSec);
        const hi = timeToLogicalIndex(times, toSec, tfSec);
        if (lo === null || hi === null) return;
        const nextFrom = Math.max(0, Math.floor(lo) - 2);
        const nextTo = Math.min(barsRef.current.length + 6, Math.ceil(hi) + 4);
        if (nextTo > nextFrom + 2) {
            userInteractedScaleRef.current = true;
            chart.timeScale().setVisibleLogicalRange({ from: nextFrom, to: nextTo });
        }
    }, [timeframe]);

    const handleHoverTimeFromLowerPane = useCallback((timeSec: number | null) => {
        const main = priceChartRef.current;
        const candles = priceSeriesRef.current;
        if (!main || !candles) return;
        if (lowerCrosshairRafRef.current !== null) {
            cancelAnimationFrame(lowerCrosshairRafRef.current);
            lowerCrosshairRafRef.current = null;
        }
        if (timeSec === null) {
            lowerPaneHoverActiveRef.current = false;
            crosshairSyncRef.current = true;
            main.clearCrosshairPosition();
            setCrosshairFromLowerPane(false);
            setSharedCrosshairTimeSec(null);
            if (chartSurfaceRef.current) chartSurfaceRef.current.dataset.crosshairTime = '';
            if (orderFlowPaneRef.current) orderFlowPaneRef.current.dataset.crosshairTime = '';
            queueMicrotask(() => { crosshairSyncRef.current = false; });
            return;
        }
        lowerPaneHoverActiveRef.current = true;
        const clampedSec = Math.floor(timeSec);
        // The continuous UTC overlay below is exact between candles. A native
        // series crosshair would snap to a second, different timestamp.
        crosshairSyncRef.current = true;
        main.clearCrosshairPosition();
        if (chartSurfaceRef.current) chartSurfaceRef.current.dataset.crosshairTime = String(clampedSec);
        if (orderFlowPaneRef.current) orderFlowPaneRef.current.dataset.crosshairTime = String(clampedSec);
        setCrosshairFromLowerPane(true);
        setSharedCrosshairTimeSec(clampedSec);
        queueMicrotask(() => { crosshairSyncRef.current = false; });
    }, [priceAtTimeSec]);

    showLeftExecutionPaneRef.current = false;

    const moveFlow=useCallback((from:number,to:number)=>{
        const times=barTimesRef.current,step=TIMEFRAME_SECONDS[timeframe];
        const a=timeToLogicalIndex(times,from,step),b=timeToLogicalIndex(times,to,step);
        if(a===null||b===null||b-a<2)return;
        userInteractedScaleRef.current=true;
        priceChartRef.current?.timeScale().setVisibleLogicalRange({from:a,to:b});
    },[timeframe]);
    return (
        <FlowDesk.Provider value={{...driftHistory,levels:amtInputLevels,draw:flowPaint,move:moveFlow}}>
        {studyShelf}
        {zoomHost && chartLayers.footprint && createPortal(<>
            <button type="button" data-testid="zoom-footprint" title="Zoom to bid × ask volume at the latest captured candle" onClick={()=>{
                const chart=priceChartRef.current;
                if (!chart || !bars.length) return;
                const time=chartFootprints.at(-1)?.footprint.openTime;
                const last=bars.findLastIndex(b=>Number(b.time)*1000===time);
                const to=(last < 0 ? bars.length-1 : last)+1;
                userInteractedScaleRef.current=true;
                chart.timeScale().setVisibleLogicalRange({from:to-Math.max(1.5,(readChartPlotWidth(chart) ?? 660)/112-1),to});
                setOnChartFootprintZoom('AUTO');
            }}>Bid × Ask</button>
            <button type="button" onClick={()=>{priceChartRef.current?.timeScale().fitContent();setOnChartFootprintZoom('AUTO');}}>Fit</button>
        </>,zoomHost)}
        <div ref={workspaceContainerRef} className="flex h-full min-h-0 flex-col bg-[#080d14]">
            <div
                className="relative flex min-h-[180px] flex-1 overflow-hidden"
                onPointerMove={(event) => {
                    if (!isResizingLeftPane || !workspaceContainerRef.current) return;
                    const rect = workspaceRectRef.current;
                    const nextPct = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 100;
                    setLeftPaneWidthPercent(Math.max(24, Math.min(62, Math.round(nextPct))));
                }}
                onPointerUp={() => { if (isResizingLeftPane) setIsResizingLeftPane(false); }}
            >
                {showLeftExecutionPane && (
                    <>
                        <div
                            style={{ width: `${leftPaneWidthPercent}%` }}
                            className="h-full shrink-0 overflow-hidden"
                            data-testid="left-execution-pane-wrapper"
                        >
                            <LeftFootprintExecutionPane
                                bars={bars}
                                timeframeSeconds={TIMEFRAME_SECONDS[timeframe]}
                                trueFlowSnapshot={trueFlowSnapshot}
                                liquidityFrames={replayActive||dataMode!=='LIVE'?undefined:liquidityFeed.frames}
                                visibleLogicalRange={visibleLogicalRangeState}
                                mainChartPriceRange={(() => {
                                    const hostH = chartHostRectRef.current.height || overlayLayout.height || 460;
                                    const candles = priceSeriesRef.current;
                                    if (!candles) return null;
                                    const pBottom = candles.coordinateToPrice(hostH as any);
                                    const pTop = candles.coordinateToPrice(0 as any);
                                    if (pBottom === null || pTop === null || !Number.isFinite(pBottom) || !Number.isFinite(pTop)) return null;
                                    return {
                                        min: Math.min(Number(pBottom), Number(pTop)),
                                        max: Math.max(Number(pBottom), Number(pTop)),
                                    };
                                })()}
                                hoveredPrice={syncedHoverPrice}
                                hoveredTime={syncedHoverTime}
                                onHoverCrosshair={handleLeftPaneCrosshair}
                                onPanRange={handlePanRangeFromLeftPane}
                                onZoomBars={handleZoomBarsFromLeftPane}
                                onInspectCandle={time => requestPrint({time})}
                                onClosePane={() => toggleChartLayer('leftExecutionPane')}
                            />
                        </div>
                        <div
                            role="separator"
                            aria-orientation="vertical"
                            aria-label="Resize Left Footprint Execution Pane"
                            data-testid="left-execution-pane-resizer"
                            onPointerDown={(event) => {
                                event.preventDefault();
                                setIsResizingLeftPane(true);
                            }}
                            className="group relative z-50 w-1.5 shrink-0 cursor-col-resize bg-[#18212C] transition-colors hover:bg-[#39A9F5]/60"
                        >
                            <span className="absolute inset-y-0 -left-1 -right-1" />
                        </div>
                    </>
                )}

            <div className="grid min-w-0 flex-1" style={{gridTemplateColumns:layout.grid===1?'1fr':'repeat(2,minmax(0,1fr))',gridTemplateRows:layout.grid===4?'repeat(2,minmax(0,1fr))':'1fr'}}>
            <div
                ref={chartSurfaceRef}
                className="relative grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto_42px] grid-rows-[42px_42px_1fr] overflow-hidden"
                role="group"
                aria-label={`${dataMode === 'LIVE' ? 'Live' : 'Demo'} BTC price chart with options structure overlays`}
                data-drawing-count={drawings.length}
                data-selected-drawing-id={selectedDrawingId ?? ''}
                data-volume-panel="hidden"
            >
                <div className="relative col-start-1 row-span-full h-full min-h-0 min-w-0 overflow-hidden">
                <div
                    ref={chartHostRef}
                    onDragOver={e=>{if(e.dataTransfer.types.includes('application/x-study'))e.preventDefault()}}
                    onDrop={e=>{
                        const data=e.dataTransfer.getData('application/x-study');
                        if(!data)return;
                        e.preventDefault();
                        try{
                            const {id,copy}=JSON.parse(data);
                            const x=extras.find(item=>item.id===id&&!item.deleted&&item.venue===marketVenue);
                            const time=anchorAt(e.clientX);
                            if(!x||!time||x.locked)return;
                            if(copy||e.ctrlKey||e.metaKey)duplicateAt(x,time);else saveExtra(id,time);
                        }catch{setDrawingStatus('Unable to move study')}
                    }}
                    className="absolute inset-0"
                    onPointerDown={handleBlankChartPointerDown}
                    onPointerLeave={() => {
                        crosshairHoveringRef.current = false;
                        const tail = barsRef.current.at(-1);
                        if (tail) writeOhlcPill(tail, false);
                    }}
                />
                {extraProfiles.map(({x,begin,finish,rows,levels,trail,vp,dp,tp,tpo,composite,summary})=>{
                    const common={chartRef:priceChartRef,priceSeriesRef,bars,theme};
                    const register=(handle:{draw:()=>void}|null)=>{if(handle)profileRefs.current.set(x.id,handle);else profileRefs.current.delete(x.id)};
                    if(tpo)return <TpoAndDeltaProfileCanvas key={x.id} ref={register} {...common} tpoSettings={tp} tpoProfile={tpo} tpoComposite={composite} tpoRangeStartIndex={begin} tpoRangeEndIndex={finish} showTpo/>;
                    if(summary)return <DeltaProfileCanvas key={x.id} ref={register} {...common} deltaSummary={summary} vpRangeStartIndex={begin} vpRangeEndIndex={finish} vpSettings={vp} deltaRangeStartIndex={begin} deltaRangeEndIndex={finish} settings={dp} visible/>;
                    return <FixedRangeVolumeProfileCanvas key={x.id} ref={register} {...common} barTimes={barTimes} timeframeSeconds={TIMEFRAME_SECONDS[timeframe]} profile={rows} profileLevels={levels} developingPoints={trail} rangeStartIndex={begin} rangeEndIndex={finish} settings={vp} visible/>;
                })}
                {selectedStudy&&settingsFor(selectedStudy)}
                {extraProfiles.length>0 && <canvas ref={profileCanvas} className="absolute inset-0 z-10 h-full w-full pointer-events-none"/>}
                {floating&&<DriftWindow prices={plotPrices} venue={getVenueDisplayLabel(marketVenue)} light={theme==='light'}
                    style={studySettings.style} change={patch=>handleUpdateStudySettings({...studySettings,style:{...studySettings.style,...patch}})}
                    time={sharedCrosshairTimeSec} hover={handleHoverTimeFromLowerPane} bounds={visibleTimeBounds} data={netDrift} unavailable={replayActive?'Historical options unavailable in replay':dataMode!=='LIVE'?'Switch to Live to see Deribit trades':netDriftLoading&&!netDrift?'Loading Deribit trades…':''} onClose={()=>setFloating(false)} onDock={()=>{maximize(null);setActiveOrderFlowStudy('NET_DRIFT');setStudyPaneOpen(true);setFloating(false)}}/>}
                {anchorsReady && !hideChartTools && objectsManagerOpen && (
                    <aside
                        id="objects-manager-panel"
                        data-testid="objects-manager-panel"
                        role="dialog"
                        aria-label="Objects"
                        onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                                e.stopPropagation();
                                setObjectsManagerOpen(false);
                            }
                        }}
                        className="absolute left-2 top-2 z-[45] flex max-h-[88%] w-[min(396px,calc(100vw-60px))] flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] shadow-2xl"
                    >
                        <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3 py-2">
                            <span className="font-semibold tracking-tight text-[var(--text-primary)]">Objects &amp; Layout</span>
                            <button
                                type="button"
                                aria-label="Close Objects"
                                onClick={() => setObjectsManagerOpen(false)}
                                className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                                <X className="size-3.5" aria-hidden="true" />
                            </button>
                        </div>
                        <div className="flex-1 overflow-auto p-2.5 space-y-2">
                            <p className="text-[var(--text-secondary)]">Add a study, then click a candle to anchor it. Settings apply to one copy. Link moves two anchors together. JEV includes this study in level analysis.</p>
                        <details><summary className="cursor-pointer font-semibold text-[var(--accent)]">Chart layout and stacked panels</summary>
                        <div className="flex flex-wrap gap-2 border-b border-slate-700 pb-2">
                            <input placeholder="Template name" className="w-24" value={templateName} onChange={e=>setTemplateName(e.target.value)}/>
                            <button disabled={!templateName.trim()} onClick={()=>{
                                try{localStorage.setItem('btc-template-b1:'+templateName.trim(),JSON.stringify({layout,activeOrderFlowStudy,studyPaneOpen}));setDrawingStatus('Saved layout '+templateName)}
                                catch{setDrawingStatus('Could not save layout')}
                            }}>Save layout</button>
                            <button onClick={()=>{
                                try{
                                    const t=JSON.parse(localStorage.getItem('btc-template-b1:'+templateName.trim())||'null');
                                    if(!t?.layout?.sizes||![1,2,4].includes(t.layout.grid)||!Array.isArray(t.layout.stack))throw Error();
                                    maximize(null);setLayout(t.layout);setActiveOrderFlowStudy(t.activeOrderFlowStudy);setStudyPaneOpen(t.studyPaneOpen);
                                }catch{setDrawingStatus('Template unavailable')}
                            }}>Load layout</button>
                            {[1,2,4].map(n=><button key={n} className={layout.grid===n?'text-sky-300':''} onClick={()=>setLayout({...layout,grid:n})}>{n} chart{n>1?'s':''}</button>)}
                            {(['time','cursor','drawings','levels','replay'] as const).map(k=><label key={k}><input type="checkbox" checked={layout[k]} onChange={()=>setLayout({...layout,[k]:!layout[k]})}/> {k}</label>)}
                            <span className="w-full text-slate-400">Pin studies · replay off freezes comparison bars</span>
                            {(['CVD','DELTA','TDI','NET_DRIFT'] as Study[]).map(k=><button key={k} aria-pressed={layout.stack.includes(k)} className={layout.stack.includes(k)?'text-sky-300':''} onClick={()=>{maximize(null);setStudyPaneOpen(true);setLayout({...layout,stack:layout.stack.includes(k)?layout.stack.filter(x=>x!==k):[...layout.stack,k]})}}>{k}</button>)}
                        </div>
                        </details>
                        <details><summary className="cursor-pointer">Swing anchors · {timeframe}</summary>
                            <p>Two closed bars on each side. Add a linked VWAP and profile without moving existing anchors.</p>
                            {origins.length===0&&<p>No confirmed swing in view history</p>}
                            {origins.map(o=><button key={o.side} className="block py-1 text-[var(--accent)]" onClick={()=>newPair(o.time,o.side)}>+ Swing {o.side} · {o.price.toFixed(1)} · {new Date(o.time*1000).toISOString().slice(5,16).replace('T',' ')} UTC</button>)}
                        </details>
                        <label>Filter objects <select aria-label="Filter by timeframe" value={filterTf} onChange={e=>setFilterTf(e.target.value)}><option value="">All</option>{Object.keys(TIMEFRAME_SECONDS).map(t=><option key={t}>{t}</option>)}</select></label>
                        <div className="font-semibold">Add to chart</div>
                        <button className="block font-semibold text-[var(--accent)]" onClick={()=>{const id=crypto.randomUUID();setPickAnchor(id);setObjectsManagerOpen(false);}}>+ Anchored VWAP · current settings</button>
                        <button onClick={()=>{setPickAnchor('center:'+crypto.randomUUID());setObjectsManagerOpen(false);}}>+ Anchored VWAP · center line</button>
                        <button className="block" onClick={()=>{setPickAnchor('vp:'+crypto.randomUUID());setObjectsManagerOpen(false);}}>+ Volume Profile · bar estimate</button>
                        {['delta','tpo','cvd'].map(k=><button key={k} className="block" onClick={()=>{setPickAnchor(k+':'+crypto.randomUUID());setObjectsManagerOpen(false);}}>+ {k==='delta'?'Delta Profile · bar estimate':k==='cvd'?'Anchored CVD · CVD pane':'TPO · bar estimate'}</button>)}
                        <div className="flex flex-wrap gap-2 text-sky-300">
                        <button onClick={()=>showFavorites(!favorites)}>{favorites?'Show all':'Favorites'}</button>
                        <button onClick={()=>copyStudies(selectedCopies())}>Copy selected</button>
                        <button disabled={selection.length<2} onClick={linkSelection}>Link selected</button>
                        <button disabled={!clipboard.length} onClick={()=>{
                            pasteStudies(1);
                        }}>Paste ({clipboard.length})</button>
                        <button onClick={()=>editExtras(extras.map(x=>selection.includes(x.id)&&x.venue===marketVenue&&!x.locked?{...x,hidden:!x.hidden}:x))}>Toggle selected</button>
                        </div>
                        <button className="block text-sky-300" onClick={()=>{
                            const selected=extras.filter(x=>selection.includes(x.id)&&x.profile&&!x.deleted&&x.venue===marketVenue);
                            if(selected.length<2){setDrawingStatus('Select at least two profiles');return;}
                            const end=Math.max(...selected.map(x=>x.end??Infinity));
                            editExtras([...extras,{id:crypto.randomUUID(),profile:true,venue:marketVenue,hidden:false,name:'Composite VP',time:Math.min(...selected.map(x=>x.time)),end:Number.isFinite(end)?end:undefined}]);
                        }}>Merge span into new VP · includes gaps</button>
                        <label><input type="checkbox" checked={layout.snap} onChange={()=>setLayout({...layout,snap:!layout.snap})}/> Snap drawings to OHLC · Shift-drag locks one axis</label>
                        <div className="flex flex-wrap gap-2 border-y border-slate-700 py-2">
                            <select aria-label="Session clock" value={layout.session} onChange={e=>setLayout({...layout,session:e.target.value as keyof typeof auctionSessions})}>{Object.keys(auctionSessions).map(n=><option key={n}>{n}</option>)}</select>
                            {session?<><span>{session.state}</span>
                            <span>15m open {session.opening?session.opening.low+' – '+session.opening.high:'pending'}</span>
                            <span>1h balance {session.balance?session.balance.low+' – '+session.balance.high:'pending'}</span>
                            <button onClick={()=>editExtras([...extras,{id:crypto.randomUUID(),venue:marketVenue,time:session.start,end:session.end,clock:true,profile:true,hidden:false,name:layout.session+' snapshot'}])}>Save session VP range</button></>:<span>Requires continuous 1m, 5m or 15m bars from open</span>}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <input placeholder="Search studies or drawings" value={objectSearch} onChange={e=>setObjectSearch(e.target.value)}/>
                            <input data-testid="study-template-name-input" aria-label="New study template name" placeholder="Template name" className="w-28" value={studyTemplateName} onChange={e=>setStudyTemplateName(e.target.value)}/>
                            <button disabled={!pastExtras.length} onClick={()=>{setExtras(pastExtras[pastExtras.length-1]);setPastExtras(pastExtras.slice(0,-1));}}>Undo study edit</button>
                        </div>
                        {extras.map((x,i)=>{
                            if(filterTf&&x.onlyTf&&filterTf!==x.onlyTf)return null;if(favorites&&!x.favorite)return null;const label=x.name||(x.kind?x.kind.toUpperCase()+' ':x.profile?'Profile ':'AVWAP ')+(i+1);
                            if(x.venue!==marketVenue||!label.toLowerCase().includes(objectSearch.toLowerCase()))return null;
                            if(x.deleted)return <button key={x.id} className="block" onClick={()=>updateExtra(x.id,{deleted:false})}>Restore {label}</button>;
                            const studyKind=resolveStudyKind(x);
                            const matchingTemplates=studyTemplates.filter(t=>t.kind===studyKind);
                            const chosenTplId=selectedTemplateByStudy[x.id]&&matchingTemplates.some(t=>t.id===selectedTemplateByStudy[x.id])?selectedTemplateByStudy[x.id]:matchingTemplates[0]?.id??'';
                            const chosenTpl=matchingTemplates.find(t=>t.id===chosenTplId)??null;
                            return <div key={x.id} data-testid={`study-object-row-${x.id}`} tabIndex={0} aria-label={label+' controls'}
                                 onKeyDown={e=>{
                                    if(e.target!==e.currentTarget||!(e.ctrlKey||e.metaKey))return;
                                    if(e.key.toLowerCase()==='d'){e.preventDefault();e.stopPropagation();duplicateAt(x)}
                                    if(e.key.toLowerCase()==='z'&&pastExtras.length){e.preventDefault();e.stopPropagation();setExtras(pastExtras[pastExtras.length-1]);setPastExtras(pastExtras.slice(0,-1))}
                                 }}
                                 onContextMenu={e=>{
                                    if(e.target instanceof HTMLInputElement)return;
                                    e.preventDefault();e.currentTarget.querySelector('details[data-actions]')?.toggleAttribute('open');
                                 }}
                                 className="grid grid-cols-3 gap-2 border-t border-slate-700 pt-2">
                                <details data-actions className="col-span-3"><summary className="cursor-pointer">Study actions · Ctrl+D</summary>
                                    <button onClick={()=>duplicateAt(x)}>Duplicate linked set</button>
                                    <label className="block">Start UTC <input type="datetime-local" key={x.time} disabled={x.locked} defaultValue={new Date(x.time*1000).toISOString().slice(0,16)} onBlur={e=>{const t=e.target.valueAsNumber/1000;if(Number.isFinite(t)&&t>0&&t!==x.time)saveExtra(x.id,t)}}/></label>
                                </details>
                                <input type="checkbox" aria-label={'Select '+label} checked={selection.includes(x.id)} onChange={e=>selectStudies(e.target.checked?[...selection,x.id]:selection.filter(id=>id!==x.id))}/>
                                {scope(x.onlyTf,onlyTf=>updateExtra(x.id,{onlyTf}),x.locked)}
                                <select aria-label="Study chart" disabled={x.locked} value={x.tile??1} onChange={e=>{
                                    const tile=Number(e.target.value);
                                    const members=extras.filter(r=>r===x||x.group&&r.group===x.group&&!r.deleted);
                                    if(members.some(r=>r.locked)){setDrawingStatus('Unlock linked anchors first');return}
                                    editExtras(extras.map(r=>members.includes(r)?{...r,tile,watch:false}:r));
                                }}>{[1,2,3,4].filter(n=>n<=layout.grid||x.tile===n).map(n=><option key={n} value={n}>Chart {n}</option>)}</select>
                                <button onClick={()=>updateExtra(x.id,{favorite:!x.favorite})}>{x.favorite?'★ Favorite':'☆ Favorite'}</button>
                                {(x.tile??1)===1&&x.kind!=='cvd'&&<button disabled={x.locked} aria-pressed={!!x.watch} onClick={()=>updateExtra(x.id,{watch:!x.watch})}>{x.watch?'JEV on':'JEV off'}</button>}
                                <input aria-label="Study name" placeholder={label} disabled={x.locked} value={x.name??''} onChange={e=>updateExtra(x.id,{name:e.target.value})}/>
                                {x.kind!=='cvd'?<button disabled={x.locked} className="font-semibold text-[var(--accent)]" onClick={()=>editStudy(x.id)}>Settings</button>:<details><summary className="cursor-pointer font-semibold text-[var(--accent)]">Settings</summary>
                                    <fieldset disabled={x.locked} className="space-y-1">
                                        <label>Line <input type="color" value={x.color??'#a78bfa'} onChange={e=>updateExtra(x.id,{color:e.target.value})}/></label>
                                        <label>Width <select value={x.width??2} onChange={e=>updateExtra(x.id,{width:Number(e.target.value) as ExtraAnchor['width']})}>{[1,2,3,4].map(n=><option key={n}>{n}</option>)}</select></label>
                                        <label>Style <select value={x.dash??0} onChange={e=>updateExtra(x.id,{dash:Number(e.target.value) as ExtraAnchor['dash']})}>{['Solid','Dotted','Dashed'].map((n,i)=><option key={n} value={i}>{n}</option>)}</select></label>
                                        <label>Opacity <input className="w-full" type="range" min="15" max="100" value={x.opacity??100} onChange={e=>updateExtra(x.id,{opacity:Number(e.target.value)})}/></label>
                                    </fieldset>
                                </details>}
                                <button onClick={()=>updateExtra(x.id,{locked:!x.locked})}>{x.locked?'Unlock':'Lock'}</button>
                                <span className="col-span-3">{label} · {new Date(x.time*1000).toISOString().slice(0,16)} UTC {x.end?'to '+new Date(x.end*1000).toISOString().slice(0,16):'· developing'}</span>
                                <button disabled={x.locked} title="Click then pick a candle, or drag here onto the main chart. Ctrl or Command drag copies the group."
                                    draggable onDragStart={e=>{e.dataTransfer.setData('application/x-study',JSON.stringify({id:x.id,copy:e.ctrlKey||e.metaKey}));e.dataTransfer.effectAllowed='copyMove'}}
                                    onClick={()=>{setPickAnchor(x.id);setObjectsManagerOpen(false);}}>Move</button>
                                <button onClick={()=>updateExtra(x.id,{hidden:!x.hidden})}>{x.hidden?'Show':'Hide'}</button>
                                <button disabled={x.locked} onClick={()=>updateExtra(x.id,{deleted:true})}>Remove</button>
                                {x.group&&<button onClick={()=>{
                                    duplicateAt(x);
                                }}>Copy group</button>}
                                <button disabled={x.locked||!i} onClick={()=>editExtras(reorderStudyByStep(extras,i,-1))}>Move up</button>
                                <button disabled={x.locked||i===extras.length-1} onClick={()=>editExtras(reorderStudyByStep(extras,i,1))}>Move down</button>
                                <button onClick={()=>editExtras([...extras,cloneStudyForDuplicate(freezeStudy(x),crypto.randomUUID(),{group:undefined,name:label+' copy'})])}>Copy</button>
                                <div className="col-span-3 flex flex-wrap items-center gap-1.5 rounded border border-[var(--border-subtle)]/70 bg-[var(--bg-canvas)]/50 px-1.5 py-1">
                                    <button type="button" onClick={()=>{
                                        const name=(studyTemplateName.trim()||`${label} preset`);
                                        setStudyTemplates(saveStudyTemplate(name,freezeStudy(x)));
                                        setDrawingStatus(`Saved study template "${name}"`);
                                    }}>Save template</button>
                                    {matchingTemplates.length>0&&<>
                                        <select aria-label={`Templates for ${label}`} value={chosenTplId} onChange={e=>setSelectedTemplateByStudy(prev=>({...prev,[x.id]:e.target.value}))} className="min-w-0 max-w-[140px] rounded bg-[var(--bg-surface)] px-1 py-0.5">
                                            {matchingTemplates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
                                        </select>
                                        <button type="button" disabled={x.locked||!chosenTpl} onClick={()=>{
                                            if(!chosenTpl)return;
                                            editExtras(extras.map((item,idx)=>idx===i?applyStudyTemplate(item,chosenTpl):item));
                                            setDrawingStatus(`Applied template "${chosenTpl.name}"`);
                                        }}>Apply</button>
                                        <button type="button" disabled={!chosenTpl} aria-label={`Delete template ${chosenTpl?.name??''}`} onClick={()=>{
                                            if(!chosenTpl)return;
                                            setStudyTemplates(deleteStudyTemplate(chosenTpl.id));
                                        }}>Del</button>
                                    </>}
                                </div>
                                <button disabled={x.locked} onClick={()=>{
                                    const group=x.group||crypto.randomUUID();
                                    editExtras([...extras.map(r=>r===x?{...r,group}:r),{id:crypto.randomUUID(),venue:x.venue,tile:x.tile,onlyTf:x.onlyTf,time:x.time,profile:!x.profile,group,hidden:false}]);
                                }}>Link {x.profile?'VWAP':'profile'}</button>
                                {x.group&&<button disabled={x.locked} onClick={()=>updateExtra(x.id,{group:undefined})}>Unlink</button>}
                                {x.profile&&<>
                                    <button disabled={x.locked} onClick={()=>{setPickAnchor('split:'+x.id);setObjectsManagerOpen(false);}}>Split copies</button>
                                    <button disabled={x.locked} onClick={()=>{setPickAnchor('end:'+x.id);setObjectsManagerOpen(false);}}>Set end</button>
                                    <button disabled={x.locked} onClick={()=>updateExtra(x.id,{end:undefined})}>Extend live</button>
                                    {x.kind!=='tpo'&&<button disabled={x.locked} onClick={()=>updateExtra(x.id,{trail:!x.trail})}>{x.trail?'Static levels':'Developing trail'}</button>}
                                </>}
                            </div>;
                        })}
                        {drawingClipboard.length>0&&<button onClick={()=>{
                            setHistory(h=>pushHistory(h,drawings));
                            setDrawings(rows=>[...rows,...drawingClipboard.map(d=>duplicateDrawing(d,crypto.randomUUID(),0))]);
                        }}>Paste drawings here</button>}
                        {drawingIds.length>0&&<div className="flex gap-2">
                            {(['hidden','locked'] as const).map(k=><button key={k} onClick={()=>{
                                setHistory(h=>pushHistory(h,drawings));
                                const value=!drawings.filter(d=>drawingIds.includes(d.id)).every(d=>d[k]);
                                setDrawings(drawings.map(d=>drawingIds.includes(d.id)?{...d,[k]:value}:d))
                            }}>Toggle {k}</button>)}
                            <button onClick={()=>copyDrawings(drawings.filter(d=>drawingIds.includes(d.id)))}>Copy</button>
                            <button onClick={()=>setDrawingIds([])}>Deselect</button>
                        </div>}
                        {drawings.map((d,i)=>{
                            const label=d.name||drawingLabel(d.type)+' '+(i+1);
                            if(filterTf&&d.onlyTf&&filterTf!==d.onlyTf)return null;if((favorites&&!d.favorite)||!label.toLowerCase().includes(objectSearch.toLowerCase()))return null;
                            const edit=(patch:Partial<DrawingObject>)=>{
                                setHistory(h=>pushHistory(h,drawings));
                                setDrawings(rows=>rows.map(r=>r.id===d.id?{...r,...patch}:r));
                            };
                            return <div key={d.id} className="grid grid-cols-3 gap-2 border-t border-slate-700 py-2">
                            <input type="checkbox" aria-label={'Select '+label} checked={drawingIds.includes(d.id)} onChange={e=>setDrawingIds(e.target.checked?[...drawingIds,d.id]:drawingIds.filter(id=>id!==d.id))}/>
                            {scope(d.onlyTf,onlyTf=>edit({onlyTf}),d.locked)}
                            <button onClick={()=>setSelectedDrawingId(d.id)}>{label}</button>
                            <input disabled={d.locked} aria-label="Drawing name" placeholder="Rename" value={d.name??''} onChange={e=>edit({name:e.target.value})}/>
                            <button onClick={()=>edit({favorite:!d.favorite})}>{d.favorite?'★':'☆'} Favorite</button>
                            {['trendline','rectangle'].includes(d.type)&&<button disabled={d.locked} onClick={()=>edit({extend:!d.extend})}>{d.extend?'End at point':'Extend right'}</button>}
                            {['horizontal','horizontal-ray','trendline','rectangle'].includes(d.type)&&<select aria-label="Invalidation direction" disabled={d.locked} value={d.invalidate??''} onChange={e=>edit({invalidate:e.target.value as DrawingObject['invalidate']})}><option value="">No invalidation</option><option value="above">Close above</option><option value="below">Close below</option></select>}
                            {d.invalidate&&<span className="col-span-3">{drawingInvalidated(d,bars)?'Invalidated by closed bar':'No observed invalidation'}</span>}
                            <button onClick={()=>edit({hidden:!d.hidden})}>{d.hidden?'Show':'Hide'}</button>
                            <button onClick={()=>edit({locked:!d.locked})}>{d.locked?'Unlock':'Lock'}</button>
                            <button onClick={()=>{setHistory(h=>pushHistory(h,drawings));setDrawings(rows=>[...rows,duplicateDrawing(d,crypto.randomUUID(),TIMEFRAME_SECONDS[timeframe]*2)]);}}>Copy</button>
                            <button disabled={d.locked} onClick={()=>removeDrawing(d.id)}>Remove</button>
                            <button disabled={!i||d.locked} onClick={()=>{const next=drawings.slice();[next[i-1],next[i]]=[next[i],next[i-1]];setHistory(h=>pushHistory(h,drawings));setDrawings(next)}}>Move up</button>
                            {['horizontal','horizontal-ray','vertical','trendline'].includes(d.type)&&<input aria-label="Line color" type="color" disabled={d.locked} value={d.color??'#79d5ff'} onChange={e=>edit({color:e.target.value})}/>}
                            <button onClick={()=>{
                                const {color,rectangle,fibonacci,positionDisplay}=d;
                                try{localStorage.setItem('btc-style-b1:'+d.type,JSON.stringify({color,rectangle,fibonacci,positionDisplay}));setDrawingStatus('Style saved')}catch{setDrawingStatus('Style unavailable')}
                            }}>Save style as default</button>
                            <button disabled={d.locked} onClick={()=>{
                                try{
                                    const {color,rectangle,fibonacci,positionDisplay}=JSON.parse(localStorage.getItem('btc-style-b1:'+d.type)||'null');
                                    edit({color,rectangle,fibonacci,positionDisplay})
                                }catch{setDrawingStatus('No saved style')}
                            }}>Apply style</button>
                            {!isPositionType(d.type)&&d.points.map((pt,j)=><div className="col-span-3 flex gap-2" key={j+':'+pt.time+':'+pt.price}>
                                <input aria-label="Time UTC" disabled={d.locked} type="datetime-local" defaultValue={new Date(pt.time*1000).toISOString().slice(0,16)} onBlur={e=>{const time=e.target.valueAsNumber/1000;if(time>0&&time!==pt.time)edit({points:d.points.map((v,k)=>k===j?{...v,time}:v)})}}/>
                                <input className="w-24" aria-label="Price" disabled={d.locked} type="number" defaultValue={pt.price} onBlur={e=>{const price=e.target.valueAsNumber;if(price>0&&price!==pt.price)edit({points:d.points.map((v,k)=>k===j?{...v,price}:v)})}}/>
                            </div>)}
                        </div>})}
                    </div>
                </aside>
                )}
                {pickAnchor && <div className="absolute inset-0 z-50 cursor-crosshair" onClick={e=>{const t=anchorAt(e.clientX);if(t)saveExtra(pickAnchor,t);}}>
                    <button className="rounded bg-slate-900 p-2 text-xs text-white" onClick={e=>{e.stopPropagation();setPickAnchor(null);}}>Select an anchor candle · Cancel</button>
                </div>}
                {orderDraft && <OrderDraftOverlay draft={orderDraft}
                    toY={price=>priceSeriesRef.current?.priceToCoordinate(price)}
                    toPrice={y=>priceSeriesRef.current?.coordinateToPrice(y)} />}
                {hasEverHydrated && marketFeed.state === 'OFFLINE' && bars.length === 0 && (
                    <div className="pointer-events-auto absolute inset-0 z-[55]">
                        <TerminalChartLoader
                            feedState={marketFeed.state}
                            isOffline={true}
                            onOpenDemo={() => useTerminalStore.getState().setDataMode('DEMO')}
                            exiting={false}
                            historyLoadedCount={0}
                        />
                    </div>
                )}
                {hasEverHydrated && marketFeed.isSwitchingInterval && (
                    <div
                        data-testid="tf-switching-pill"
                        className="pointer-events-none absolute left-1/2 top-2 z-[45] flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)]/92 px-3 py-1 font-mono text-[10px] font-semibold text-[var(--text-primary)] shadow-lg backdrop-blur-md"
                    >
                        <span className="size-1.5 animate-pulse rounded-full bg-[var(--accent)]" />
                        <span>Loading {timeframe}…</span>
                    </div>
                )}

                {!hideChartTools && (
                <ChartStudyLegend
                    theme={theme}
                    vpSummary={`${selectedBarCount}B · $${Math.round(profileLevels?.poc ?? latestBar?.close ?? 0).toLocaleString()}`}
                    deltaSummary={`${deltaSettings.syncRowsWithVp ? storeVpSettings.rowSize : deltaSettings.rowSize}R · ${deltaSettings.anchorMode === 'ATTACHED_OPPOSITE_SIDE' ? 'Side' : 'Free'}`}
                    tpoSummary={`${tpoSettings.periodMinutes}m · ${tpoSettings.anchorMode === 'AUTO_SESSIONS' ? 'Sess' : `${tpoSelectedBarCount}B`}`}
                    sessionsSummary={
                        luxSessionsResult?.dashboardRows.find((r) => r.enabled && r.status === 'ACTIVE')?.label ??
                        luxSessionsSettings.timezone
                    }
                    priorLevelsSummary={
                        previousExtremes.references.length > 0
                            ? previousExtremes.references.slice(0, 2).map((r) => r.label).join('/')
                            : undefined
                    }
                    amtSummary={
                        amtSnapshot
                            ? `ΔΔ ${amtSnapshot.deltaChange >= 0 ? '+' : ''}${Math.round(amtSnapshot.deltaChange)}`
                            : 'Off'
                    }
                    optionsWallsSummary={
                        !optionsDegraded && (callWall > 0 || putWall > 0)
                            ? `C $${Math.round(callWall / 1000)}k / P $${Math.round(putWall / 1000)}k`
                            : 'Unavailable'
                    }
                    ivWallsSummary={`C $${Math.round(ivWallSnapshot.callIvWall / 1000)}k / P $${Math.round(ivWallSnapshot.putIvWall / 1000)}k`}
                    aoiSummary={
                        !showAoiSignals
                            ? 'Off'
                            : aoiFlow.liveSignal
                              ? `LIVE ${aoiFlow.liveSignal.badgeText}`
                              : aoiFlow.recentSignals.length > 0
                                ? `${aoiFlow.recentSignals.length} sigs · ${aoiFlow.monitoredLevels.length} AOIs`
                                : `Watching ${aoiFlow.monitoredLevels.length} AOIs`
                    }
                    extraAvwapItems={extras
                        .filter((x) => !x.deleted && x.kind !== "cvd" && x.venue === marketVenue && (x.tile??1)===1)
                        .map((x) => ({
                            id: x.id,
                            name: x.name || (x.profile ? 'Profile' : 'Extra AVWAP'),
                            visible: !x.hidden,
                            color: (x.profile ? x.vp?.pocColor ?? x.color : configFor(x).av.lineColor) || '#38BDF8',
                            summary: new Date(x.time * 1000).toISOString().slice(5, 16).replace('T', ' '),
                            onToggleVisible: () => updateExtra(x.id, { hidden: !x.hidden }),
                            onOpenSettings: () => editStudy(x.id),
                            onRemove: x.locked ? undefined : () => updateExtra(x.id,{deleted:true,watch:false}),
                        }))}
                    onRequestVpFit={handleFitVpToVisibleViewport}
                    onRequestDeltaFit={handleFitDeltaToVisibleViewport}
                    onRequestTpoFit={handleFitTpoToVisibleViewport}
                />
                )}

                {!hideChartTools && showAoiSignals && !ivWallsOnlyMode && aoiFlow.liveSignal && (
                    <div
                        data-testid="live-aoi-signal-pill"
                        title={aoiFlow.liveSignal.reason}
                        className={cn(
                            'pointer-events-auto absolute left-3 z-40 flex max-w-[min(78vw,460px)] items-center gap-2 rounded-lg border px-2.5 py-1 font-mono text-[9.5px] shadow-lg backdrop-blur-md',
                            replayActive ? 'bottom-[68px]' : 'bottom-9',
                            aoiFlow.liveSignal.kind === 'ABSORPTION'
                                ? aoiFlow.liveSignal.bias === 'BULLISH'
                                    ? 'border-cyan-500/50 bg-[var(--bg-surface)]/92 text-cyan-400'
                                    : 'border-amber-500/50 bg-[var(--bg-surface)]/92 text-amber-400'
                                : aoiFlow.liveSignal.kind === 'REJECTION'
                                  ? aoiFlow.liveSignal.bias === 'BULLISH'
                                      ? 'border-emerald-500/50 bg-[var(--bg-surface)]/92 text-emerald-400'
                                      : 'border-rose-500/50 bg-[var(--bg-surface)]/92 text-rose-400'
                                  : 'border-violet-500/50 bg-[var(--bg-surface)]/92 text-violet-400',
                        )}
                    >
                        <span className="size-2 shrink-0 animate-pulse rounded-full bg-current" />
                        <span className="shrink-0 font-bold">
                            LIVE {aoiFlow.liveSignal.kind} · {aoiFlow.liveSignal.aoiShortTag}
                        </span>
                        <span className="truncate text-[var(--text-secondary)]">
                            {aoiFlow.liveSignal.reason}
                        </span>
                    </div>
                )}

                {!hideChartTools && !ivWallsOnlyMode && (
                    <AmtAnalyzerLane
                        theme={theme}
                        height={overlayLayout.height}
                        rightGutterPx={rightGutterPx}
                        priceToY={sessionPriceToY}
                        events={amtAnalyzer.events}
                        replenishment={amtAnalyzer.replenishment}
                        dataSource={amtAnalyzer.dataSource}
                        onSelectLevel={(levelId) => setSelectedAmtLevelId(levelId)}
                        onOpenGuide={onOpenAmtGuide}
                        replayCursorMs={replayActive ? replayCursorMs : undefined}
                    />
                )}

                <TpoAndDeltaProfileCanvas
                    ref={tpoDeltaCanvasRef}
                    chartRef={priceChartRef}
                    priceSeriesRef={priceSeriesRef}
                    bars={bars}
                    tpoSettings={tpoSettings}
                    tpoProfile={tpoFixedProfile}
                    tpoComposite={tpoComposite}
                    tpoRangeStartIndex={tpoStartIndex}
                    tpoRangeEndIndex={tpoEndIndex}
                    showTpo={tpoVisible}
                    theme={theme}
                />

                <DeltaProfileCanvas
                    ref={deltaCanvasRef}
                    chartRef={priceChartRef}
                    priceSeriesRef={priceSeriesRef}
                    bars={bars}
                    deltaSummary={deltaSummary}
                    vpRangeStartIndex={profileStartIndex}
                    vpRangeEndIndex={profileEndIndex}
                    vpSettings={storeVpSettings}
                    deltaRangeStartIndex={deltaStartIndex}
                    deltaRangeEndIndex={deltaEndIndex}
                    settings={deltaSettings}
                    visible={deltaVisible}
                    theme={theme}
                />

                {!hideChartTools && !ivWallsOnlyMode && chartLayers.sessions !== false && (
                    <TradingSessionsOverlay
                        ref={sessionsCanvasRef}
                        sessions={sessions}
                        luxResult={luxSessionsResult}
                        luxSettings={luxSessionsSettings}
                        theme={theme}
                        visible={luxSessionsSettings.enabled && luxVisibleForTf}
                        onOpenSettings={() => setActiveSettingsModal('SESSIONS')}
                        timeToX={sessionTimeToX}
                        priceToY={sessionPriceToY}
                        showHighLowLines={showSessionHighLowLines}
                        showOpeningRange={showSessionOpeningRange}
                        width={overlayLayout.width}
                        height={overlayLayout.height}
                    />
                )}

                {!hideChartTools&&!replayActive&&dataMode==='LIVE'&&chartLayers.liquidityHeatmap&&<LiquidityHeatmapOverlay
                    cells={liquidityFeed.sequence.state==='LIVE'&&!liquidityFeed.resyncRequired?overlayLayout.heatmapCells:[]}
                    frames={liquidityFeed.frames}
                    venue={marketVenue}
                    gapCount={liquidityFeed.sequence.gapCount}
                    startedAtMs={liquidityFeed.coverage.startedAt}
                    endedAtMs={liquidityFeed.coverage.endedAt}
                    width={overlayLayout.width} height={overlayLayout.height} state={liquidityFeed.sequence.state} connected={liquidityFeed.connected}
                    paused={liquidityFeed.paused} frameCount={liquidityFeed.frames.length} warmupPercent={liquidityFeed.coverage.warmupPercent}
                    densityMode={liquidityHeatmapSettings.densityMode}
                    opacity={liquidityHeatmapSettings.opacity}
                    colorTheme={liquidityHeatmapSettings.colorTheme}
                    minNotionalUsd={liquidityHeatmapSettings.minNotionalUsd}
                    minPersistenceFrames={liquidityHeatmapSettings.minPersistenceFrames}
                    onUpdateSettings={setLiquidityHeatmapSettings}
                    errorMessage={liquidityFeed.error?.message}/>}

                {!hideChartTools && !ivWallsOnlyMode && chartLayers.footprint && (
                    <CandleFootprintCanvasOverlay
                        projectedBars={overlayLayout.footprintBars}
                        segmented={!!footprintSnapshot?.coverage.gapCount}
                        replay={replayActive}
                        projectedTradeVp={null}
                        showFootprint={Boolean(chartLayers.footprint)}
                        showTradeVp={false}
                        width={overlayLayout.width}
                        height={overlayLayout.height}
                        zoomMode={onChartFootprintZoom}
                        onCycleZoomMode={() => setOnChartFootprintZoom((prev) => prev === 'AUTO' ? 'DETAILED' : prev === 'DETAILED' ? 'COMPACT' : prev === 'COMPACT' ? 'OVERVIEW' : 'AUTO')}
                        tradeVpPlacement={tradeVpPlacement}
                        onToggleTradeVpPlacement={() => setTradeVpPlacement((prev) => prev === 'RIGHT' ? 'LEFT' : 'RIGHT')}
                        overlayOpacity={onChartFlowOpacity}
                        onOverlayOpacityChange={setOnChartFlowOpacity}
                    />
                )}

                {!hideChartTools && !optionsDegraded && chartLayers.gammaRegime && data.keyLevels?.gammaFlip?.crossings?.length===1 && (data.keyLevels.gammaFlip.curve?.at(-1)?.gexExposure??0)>0 && <div className="pointer-events-none absolute inset-0 z-10">
                    <div ref={gammaTopRef} className={cn('absolute inset-x-0 top-0 border-b border-emerald-400/25 bg-emerald-400/[0.035]', positiveGamma && 'bg-emerald-400/[0.06]')} style={{ height: Math.max(0, overlayLayout.flipY) }} />
                    <div ref={gammaBottomRef} className={cn('absolute inset-x-0 bottom-0 border-t border-rose-400/20 bg-rose-400/[0.03]', !positiveGamma && 'bg-rose-400/[0.055]')} style={{ top: Math.max(0, overlayLayout.flipY) }} />
                </div>}

                {!hideChartTools && !ivWallsOnlyMode && chartLayers.walls && overlayLayout.callY !== null && <div ref={callWallBannerRef} className="pointer-events-none absolute inset-x-0 z-20 h-2 -translate-y-1/2 border-y border-emerald-300/35 bg-emerald-400/15" style={{ top: overlayLayout.callY }} />}
                {!hideChartTools && !ivWallsOnlyMode && chartLayers.walls && overlayLayout.putY !== null && <div ref={putWallBannerRef} className="pointer-events-none absolute inset-x-0 z-20 h-2 -translate-y-1/2 border-y border-rose-300/35 bg-rose-400/15" style={{ top: overlayLayout.putY }} />}
                {!hideChartTools && !ivWallsOnlyMode && chartLayers.secondaryWalls && overlayLayout.secondaryRows.map((level) => <div key={`${level.price}-${level.dte}`} className="pointer-events-none absolute inset-x-0 z-20 border-t border-dashed border-zinc-400/45" style={{ top: level.y }} />)}
                {!hideChartTools && !ivWallsOnlyMode && chartLayers.maxPain && overlayLayout.maxPainY !== null && <div ref={maxPainBannerRef} className="pointer-events-none absolute inset-x-0 z-20 border-t border-dotted border-zinc-300/45" style={{ top: overlayLayout.maxPainY }} />}
                {!hideChartTools && !ivWallsOnlyMode && (() => {
                    const rightInputs: RightEdgeLevelInput[] = [];
                    if (chartLayers.walls && overlayLayout.callY !== null) {
                        rightInputs.push({
                            id: 'call-wall',
                            tag: `CALL GEX · ${dteFilter} · OI −8h`,
                            price: callWall,
                            y: overlayLayout.callY,
                            tier: 'PRIMARY',
                            priority: 95,
                            color: '#10b981',
                        });
                    }
                    if (chartLayers.walls && overlayLayout.putY !== null) {
                        rightInputs.push({
                            id: 'put-wall',
                            tag: `PUT GEX · ${dteFilter} · OI −8h`,
                            price: putWall,
                            y: overlayLayout.putY,
                            tier: 'PRIMARY',
                            priority: 94,
                            color: '#f43f5e',
                        });
                    }
                    if (chartLayers.secondaryWalls) {
                        overlayLayout.secondaryRows.forEach((level, idx) => {
                            rightInputs.push({
                                id: `sec-${level.price}-${level.dte}`,
                                tag: `${level.dte}D`,
                                price: level.price,
                                y: level.y,
                                tier: 'SECONDARY',
                                priority: 60 - idx,
                                color: '#94a3b8',
                            });
                        });
                    }
                    if (chartLayers.maxPain && overlayLayout.maxPainY !== null) {
                        rightInputs.push({
                            id: 'max-pain',
                            tag: 'MAX PAIN',
                            price: maxPain,
                            y: overlayLayout.maxPainY,
                            tier: 'SECONDARY',
                            priority: 50,
                            color: '#cbd5e1',
                        });
                    }
                    const resolved = resolveRightEdgeLabels(rightInputs, {
                        plotHeight: overlayLayout.height || 460,
                        minGapPx: 22,
                        mergeDistancePx: 8,
                        mergeThresholdBps: 5,
                        densityMode: 'DETAILED',
                    });
                    const rightOffset = Math.max(rightGutterPx + 8, 72);
                    return resolved.map((lbl) => (
                        <React.Fragment key={lbl.id}>
                            {lbl.isOffset && (
                                <div
                                    data-testid="right-edge-label-connector"
                                    aria-hidden="true"
                                    className="pointer-events-none absolute z-20 w-2 border-r border-t border-b border-dashed"
                                    style={{
                                        right: rightOffset - 4,
                                        top: Math.min(lbl.anchorY, lbl.displayY),
                                        height: Math.max(1, Math.abs(lbl.displayY - lbl.anchorY)),
                                        borderColor: lbl.color,
                                        opacity: 0.55,
                                    }}
                                />
                            )}
                            <span
                                data-testid="right-edge-resolved-label"
                                className="pointer-events-none absolute z-20 -translate-y-1/2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-1.5 py-0.5 font-mono text-[9px] font-semibold tabular-nums shadow-sm"
                                style={{
                                    right: rightOffset,
                                    top: lbl.displayY,
                                    color: lbl.id === 'call-wall' ? 'var(--bull)' : lbl.id === 'put-wall' ? 'var(--bear)' : 'var(--text-secondary)',
                                }}
                            >
                                {lbl.combinedTag} ${lbl.formattedPrice}
                            </span>
                        </React.Fragment>
                    ));
                })()}

                <FixedRangeVolumeProfileCanvas
                    ref={vpCanvasRef}
                    chartRef={priceChartRef}
                    priceSeriesRef={priceSeriesRef}
                    bars={bars}
                    barTimes={barTimes}
                    timeframeSeconds={TIMEFRAME_SECONDS[timeframe]}
                    profile={profile}
                    profileLevels={profileLevels}
                    developingPoints={developingPoints}
                    rangeStartIndex={profileStartIndex}
                    rangeEndIndex={profileEndIndex}
                    settings={storeVpSettings}
                    visible={vpVisible}
                    theme={theme}
                />

                {vpVisible && profileLeft !== null && (
                    <div
                        ref={vpHandlesBoxRef}
                        className={cn(
                            'pointer-events-none absolute bottom-7 top-0',
                            selectedObject === 'VP' ? 'z-[26] ring-1 ring-inset ring-[#2962FF]/45' : 'z-20',
                        )}
                        style={{ left: profileLeft, width: profileWidth }}
                        data-testid="fixed-range-volume-profile"
                        data-selected-bars={selectedBarCount}
                        data-row-count={storeVpSettings.rowSize}
                        data-start-index={profileStartIndex}
                        data-end-index={profileEndIndex}
                        data-placement={storeVpSettings.placement}
                        data-opacity={storeVpSettings.valueAreaUpOpacity}
                        data-left-coordinate={overlayLayout.profileLeftX ?? ''}
                        data-right-coordinate={overlayLayout.profileRightX ?? ''}
                    >
                        {!objectLocked && (
                            <>
                                {!storeVpSettings.extendLeft && (
                                    <div
                                        role="separator"
                                        aria-label="Adjust volume profile start"
                                        title="Drag to adjust FRVP start anchor"
                                        onPointerDown={(event) => beginProfileDrag(event, 'range-start')}
                                        className="pointer-events-auto absolute bottom-0 top-[42px] -left-2 z-30 w-4 cursor-ew-resize transition-colors hover:bg-[#2962FF]/20"
                                    />
                                )}
                                {!storeVpSettings.extendRight && (
                                    <div
                                        role="separator"
                                        aria-label="Adjust volume profile end"
                                        title="Drag to adjust FRVP end anchor"
                                        onPointerDown={(event) => beginProfileDrag(event, 'range-end')}
                                        className="pointer-events-auto absolute bottom-0 top-[42px] -right-2 z-30 w-4 cursor-ew-resize transition-colors hover:bg-[#2962FF]/20"
                                    />
                                )}
                                <div
                                    role="button"
                                    tabIndex={0}
                                    aria-label="Drag volume profile range"
                                    title="Drag to slide FRVP range (double-click for TradingView Settings)"
                                    onClick={(event) => { event.stopPropagation(); setSelectedObject('VP'); setSelectedDrawingId(null); }}
                                    onDoubleClick={(event) => { event.stopPropagation(); setSelectedObject('VP'); setActiveSettingsModal('VP'); }}
                                    onPointerDown={(event) => beginProfileDrag(event, 'range-body')}
                                    className="pointer-events-auto absolute inset-x-2 top-0 z-20 h-[14px] cursor-move transition-colors hover:bg-[#2962FF]/10"
                                />
                            </>
                        )}
                    </div>
                )}

                {deltaVisible && deltaSettings.anchorMode === 'INDEPENDENT' && deltaLeft !== null && (
                    <div
                        ref={deltaHandlesBoxRef}
                        className={cn(
                            'pointer-events-none absolute bottom-7 top-0',
                            selectedObject === 'DELTA' ? 'z-[26] ring-1 ring-inset ring-[#0ECB81]/50' : 'z-[19]',
                        )}
                        style={{ left: deltaLeft, width: deltaWidth }}
                        data-testid="independent-delta-profile"
                        data-selected-bars={deltaSelectedBarCount}
                        data-row-count={deltaSettings.rowSize}
                        data-start-index={deltaStartIndex}
                        data-end-index={deltaEndIndex}
                    >
                        {!objectLocked && (
                            <>
                                {!deltaSettings.extendLeft && (
                                    <div
                                        role="separator"
                                        aria-label="Adjust delta profile start"
                                        title="Drag to adjust Delta Profile start anchor"
                                        onPointerDown={(event) => beginDeltaDrag(event, 'delta-start')}
                                        className="pointer-events-auto absolute bottom-0 top-[42px] -left-2 z-30 w-4 cursor-ew-resize transition-colors hover:bg-[#0ECB81]/20"
                                    />
                                )}
                                {!deltaSettings.extendRight && (
                                    <div
                                        role="separator"
                                        aria-label="Adjust delta profile end"
                                        title="Drag to adjust Delta Profile end anchor"
                                        onPointerDown={(event) => beginDeltaDrag(event, 'delta-end')}
                                        className="pointer-events-auto absolute bottom-0 top-[42px] -right-2 z-30 w-4 cursor-ew-resize transition-colors hover:bg-[#0ECB81]/20"
                                    />
                                )}
                                <div
                                    role="button"
                                    tabIndex={0}
                                    aria-label="Drag delta profile range"
                                    title="Drag to slide Delta Profile range (double-click for Settings)"
                                    onClick={(event) => { event.stopPropagation(); setSelectedObject('DELTA'); setSelectedDrawingId(null); }}
                                    onDoubleClick={(event) => { event.stopPropagation(); setSelectedObject('DELTA'); setActiveSettingsModal('DELTA'); }}
                                    onPointerDown={(event) => beginDeltaDrag(event, 'delta-body')}
                                    className="pointer-events-auto absolute inset-x-2 top-[14px] z-20 h-[14px] cursor-move transition-colors hover:bg-[#0ECB81]/10"
                                />
                            </>
                        )}
                    </div>
                )}

                {tpoVisible && tpoSettings.anchorMode === 'FIXED_RANGE' && tpoLeft !== null && (
                    <div
                        ref={tpoHandlesBoxRef}
                        className={cn(
                            'pointer-events-none absolute bottom-7 top-0',
                            selectedObject === 'TPO' ? 'z-[26] ring-1 ring-inset ring-sky-400/50' : 'z-[15]',
                        )}
                        style={{ left: tpoLeft, width: tpoWidth }}
                        data-testid="independent-tpo-profile"
                        data-selected-bars={tpoSelectedBarCount}
                        data-row-count={tpoSettings.rowSize}
                        data-start-index={tpoStartIndex}
                        data-end-index={tpoEndIndex}
                    >
                        {!objectLocked && (
                            <>
                                {!tpoSettings.extendLeft && (
                                    <div
                                        role="separator"
                                        aria-label="Adjust TPO start"
                                        title="Drag to adjust TPO start anchor"
                                        onPointerDown={(event) => beginTpoDrag(event, 'tpo-start')}
                                        className="pointer-events-auto absolute bottom-0 top-[42px] -left-2 z-30 w-4 cursor-ew-resize transition-colors hover:bg-sky-400/20"
                                    />
                                )}
                                {!tpoSettings.extendRight && (
                                    <div
                                        role="separator"
                                        aria-label="Adjust TPO end"
                                        title="Drag to adjust TPO end anchor"
                                        onPointerDown={(event) => beginTpoDrag(event, 'tpo-end')}
                                        className="pointer-events-auto absolute bottom-0 top-[42px] -right-2 z-30 w-4 cursor-ew-resize transition-colors hover:bg-sky-400/20"
                                    />
                                )}
                                <div
                                    role="button"
                                    tabIndex={0}
                                    aria-label="Drag TPO range"
                                    title="Drag to slide TPO Market Profile range (double-click for Settings)"
                                    onClick={(event) => { event.stopPropagation(); setSelectedObject('TPO'); setSelectedDrawingId(null); }}
                                    onDoubleClick={(event) => { event.stopPropagation(); setSelectedObject('TPO'); setActiveSettingsModal('TPO'); }}
                                    onPointerDown={(event) => beginTpoDrag(event, 'tpo-body')}
                                    className="pointer-events-auto absolute inset-x-2 top-[28px] z-20 h-[14px] cursor-move transition-colors hover:bg-sky-400/10"
                                />
                            </>
                        )}
                    </div>
                )}

                {!hideChartTools && chartLayers.avwap && !ivWallsOnlyMode && overlayLayout.anchorX !== null && overlayLayout.anchorY !== null && overlayLayout.anchorX >= 0 && overlayLayout.anchorX <= (chartHostRef.current?.clientWidth || 800) && (
                    <div
                        ref={avwapAnchorRef}
                        className="group absolute z-40"
                        style={{ left: overlayLayout.anchorX, top: overlayLayout.anchorY }}
                        onMouseEnter={() => setIsAvwapHovered(true)}
                        onMouseLeave={() => setIsAvwapHovered(false)}
                    >
                        <button
                            type="button"
                            aria-label="Move anchored VWAP anchor"
                            onClick={(event) => {
                                event.stopPropagation();
                                setSelectedObject('AVWAP');
                                setSelectedDrawingId(null);
                            }}
                            onPointerDown={event=>{
                                if(!event.ctrlKey && !event.metaKey){beginAvwapDrag(event);return;}
                                event.preventDefault();event.stopPropagation();
                                const id=crypto.randomUUID();
                                const finish=(e:PointerEvent)=>{
                                    cleanup();
                                    const t=anchorAt(e.clientX);
                                    if(t)saveExtra(id,t);
                                };
                                const cleanup=()=>{window.removeEventListener('pointerup',finish);window.removeEventListener('pointercancel',cleanup);};
                                window.addEventListener('pointerup',finish);
                                window.addEventListener('pointercancel',cleanup);
                            }}
                            className="flex size-6 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full bg-transparent p-0 transition-transform active:scale-95"
                            title="Drag to re-anchor. Ctrl or Command drag copies the center line."
                        >
                            <span className="flex size-2.5 items-center justify-center rounded-full border border-sky-400 bg-[#081320] shadow-[0_0_8px_rgba(56,189,248,0.5)] group-hover:scale-125 transition-transform">
                                <span className="size-1 rounded-full bg-sky-300" />
                            </span>
                        </button>
                        {(selectedObject === 'AVWAP' || isAvwapHovered) && (
                            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 whitespace-nowrap rounded border border-sky-400/40 bg-[#07111c]/95 px-2 py-0.5 text-[8.5px] font-medium text-sky-200 shadow-md backdrop-blur">
                                AVWAP · {avwapSettings.anchorMode.replace('_', ' ')}
                            </span>
                        )}
                    </div>
                )}

                {!hideChartTools && selectedObject && (
                    (selectedObject === 'VP' && chartLayers.volumeProfile) ||
                    (selectedObject === 'DELTA' && deltaVisible) ||
                    (selectedObject === 'TPO' && tpoVisible) ||
                    (selectedObject === 'AVWAP' && chartLayers.avwap)
                ) && <div
                    data-testid="selected-study-toolbar"
                    className="absolute bottom-9 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 p-1 shadow-xl backdrop-blur-md"
                    role="toolbar"
                    aria-label={`${selectedObject} controls`}
                    onPointerDown={(event) => event.stopPropagation()}
                >
                    <span className="px-1.5 font-mono text-[9.5px] font-bold text-[var(--accent)]">
                        {selectedObject}
                    </span>
                    {(selectedObject === 'VP' || selectedObject === 'DELTA' || selectedObject === 'TPO') && (
                        <>
                            <div className="flex items-center gap-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
                                {(['DAILY', 'WEEKLY', 'PREV_SESSION', 'FREE_HOLD'] as const).map((mode) => {
                                    const activeMode =
                                        selectedObject === 'VP'
                                            ? vpApproachMode
                                            : selectedObject === 'DELTA'
                                              ? deltaApproachMode
                                              : tpoApproachMode;
                                    return (
                                        <button
                                            key={mode}
                                            type="button"
                                            data-testid={`selected-${selectedObject.toLowerCase()}-mode-${mode.toLowerCase()}`}
                                            onClick={() => {
                                                if (selectedObject === 'VP') handleSelectVpApproach(mode);
                                                else if (selectedObject === 'DELTA') handleSelectDeltaApproach(mode);
                                                else handleSelectTpoApproach(mode);
                                            }}
                                            className={cn(
                                                'rounded px-1.5 py-0.5 font-mono text-[8.5px] font-semibold transition-colors cursor-pointer',
                                                activeMode === mode
                                                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                                            )}
                                        >
                                            {mode === 'PREV_SESSION' ? 'PREV' : mode === 'FREE_HOLD' ? 'FREE' : mode}
                                        </button>
                                    );
                                })}
                            </div>
                            <button
                                type="button"
                                data-testid="selected-study-fit-view"
                                onClick={() => {
                                    if (selectedObject === 'VP') handleFitVpToVisibleViewport();
                                    else if (selectedObject === 'DELTA') handleFitDeltaToVisibleViewport();
                                    else handleFitTpoToVisibleViewport();
                                }}
                                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[8.5px] font-semibold text-[var(--accent)] hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                                FIT VIEW
                            </button>
                            <button
                                type="button"
                                data-testid="selected-study-placement"
                                onClick={() => {
                                    if (selectedObject === 'VP') {
                                        setVpSettings({
                                            ...storeVpSettings,
                                            placement: storeVpSettings.placement === 'RIGHT' ? 'LEFT' : 'RIGHT',
                                        });
                                    } else if (selectedObject === 'DELTA') {
                                        setDeltaSettings({
                                            ...deltaSettings,
                                            placement: deltaSettings.placement === 'RIGHT' ? 'LEFT' : 'RIGHT',
                                        });
                                    } else {
                                        setTpoSettings({
                                            ...tpoSettings,
                                            placement: tpoSettings.placement === 'RIGHT' ? 'LEFT' : 'RIGHT',
                                        });
                                    }
                                }}
                                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[8.5px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                                {selectedObject === 'VP'
                                    ? storeVpSettings.placement
                                    : selectedObject === 'DELTA'
                                      ? deltaSettings.placement
                                      : tpoSettings.placement}
                            </button>
                        </>
                    )}
                    <button
                        type="button"
                        aria-label={`Move ${selectedObject}`}
                        onPointerDown={(event) => {
                            if (selectedObject === 'VP') beginProfileDrag(event, 'range-body');
                            else if (selectedObject === 'DELTA' && deltaSettings.anchorMode === 'INDEPENDENT') beginDeltaDrag(event, 'delta-body');
                            else if (selectedObject === 'TPO' && tpoSettings.anchorMode === 'FIXED_RANGE') beginTpoDrag(event, 'tpo-body');
                            else if (selectedObject === 'AVWAP') beginAvwapDrag(event);
                        }}
                        className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                        <Move className="size-3.5" />
                    </button>
                    <button type="button" aria-label={objectLocked ? `Unlock ${selectedObject}` : `Lock ${selectedObject}`} onClick={() => setObjectLocked((locked) => !locked)} className="rounded p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100">{objectLocked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}</button>
                    {selectedObject === 'VP' || selectedObject === 'DELTA' || selectedObject === 'TPO' ? (
                        <button
                            type="button"
                            aria-label={`${selectedObject} settings`}
                            onClick={() => setActiveSettingsModal(selectedObject)}
                            className="rounded p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                        >
                            <Settings className="size-3.5" />
                        </button>
                    ) : (
                    <Popover.Root open={settingsOpen} onOpenChange={setSettingsOpen}>
                        <Popover.Trigger asChild><button type="button" aria-label={`${selectedObject} settings`} className="rounded p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100"><Settings className="size-3.5" /></button></Popover.Trigger>
                        <Popover.Portal><Popover.Content side="bottom" align="center" sideOffset={8} className="z-50 w-72 rounded-md border border-[#33445a] bg-[#0b121c] p-3 text-[10px] text-zinc-300 shadow-lg">
                            {(
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between">
                                        <span className="font-semibold text-zinc-100">Anchored VWAP Settings</span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setAvwapSettings(DEFAULT_AVWAP_SETTINGS);
                                                useUx21Store.getState().setAvwapSettings(DEFAULT_AVWAP_SETTINGS);
                                            }}
                                            className="text-[9px] text-cyan-400 hover:underline"
                                        >
                                            Reset
                                        </button>
                                    </div>
                                    <div>
                                        <span className="text-[9px] text-zinc-400 mb-1 block">Anchor Mode</span>
                                        <div className="grid grid-cols-3 gap-1">
                                            {[
                                                { id: 'SWING_LOW', label: 'Swing Low' },
                                                { id: 'SWING_HIGH', label: 'Swing High' },
                                                { id: 'SESSION_OPEN', label: 'Session' },
                                                { id: 'WEEK_OPEN', label: 'Week' },
                                                { id: 'MANUAL', label: 'Manual' },
                                            ].map((opt) => (
                                                <button
                                                    key={opt.id}
                                                    type="button"
                                                    onClick={() => {
                                                        const next = { ...avwapSettings, anchorMode: opt.id as AvwapAnchorMode };
                                                        setAvwapSettings(next);
                                                        useUx21Store.getState().setAvwapSettings(next);
                                                    }}
                                                    className={`rounded border px-1 py-1 text-center font-medium transition-colors ${
                                                        avwapSettings.anchorMode === opt.id
                                                            ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                                                            : 'border-[#33445a] hover:bg-white/5 text-zinc-400'
                                                    }`}
                                                >
                                                    {opt.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <label htmlFor="avwap-price-source" className="grid grid-cols-[1fr_112px] items-center gap-3">
                                        <span className="text-zinc-400">Price Source</span>
                                        <select
                                            id="avwap-price-source"
                                            value={avwapSettings.priceSource}
                                            onChange={(e) => {
                                                const next = { ...avwapSettings, priceSource: e.target.value as AvwapPriceSource };
                                                setAvwapSettings(next);
                                                useUx21Store.getState().setAvwapSettings(next);
                                            }}
                                            className="h-8 rounded border border-[#33445a] bg-[#080d14] px-2 text-zinc-200"
                                        >
                                            <option value="HLC3">HLC3 (Typical)</option>
                                            <option value="HL2">HL2 (Median)</option>
                                            <option value="OHLC4">OHLC4</option>
                                            <option value="CLOSE">Close</option>
                                            <option value="OPEN">Open</option>
                                        </select>
                                    </label>
                                    <div className="border-t border-[#223042] pt-2 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <span className="text-zinc-300 font-medium">StdDev Bands</span>
                                            <input
                                                type="checkbox"
                                                checked={avwapSettings.bandsEnabled}
                                                onChange={(e) => {
                                                    const next = { ...avwapSettings, bandsEnabled: e.target.checked };
                                                    setAvwapSettings(next);
                                                    useUx21Store.getState().setAvwapSettings(next);
                                                    setShowAvwapBands(e.target.checked);
                                                }}
                                                className="size-4 accent-cyan-400"
                                            />
                                        </div>
                                        {avwapSettings.bandsEnabled && (
                                            <div className="space-y-2 text-[9px]">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-zinc-400">Band 1 (±{avwapSettings.band1.multiplier}σ)</span>
                                                    <input
                                                        type="number"
                                                        min="0.5"
                                                        max="5.0"
                                                        step="0.5"
                                                        value={avwapSettings.band1.multiplier}
                                                        onChange={(e) => {
                                                            const val = parseFloat(e.target.value) || 1.0;
                                                            const next = { ...avwapSettings, band1: { ...avwapSettings.band1, multiplier: val } };
                                                            setAvwapSettings(next);
                                                            useUx21Store.getState().setAvwapSettings(next);
                                                        }}
                                                        className="w-16 rounded border border-[#33445a] bg-[#080d14] px-1.5 py-0.5 font-mono text-zinc-200"
                                                    />
                                                </div>
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-zinc-400">Band 2 (±{avwapSettings.band2.multiplier}σ)</span>
                                                    <input
                                                        type="number"
                                                        min="1.0"
                                                        max="5.0"
                                                        step="0.5"
                                                        value={avwapSettings.band2.multiplier}
                                                        onChange={(e) => {
                                                            const val = parseFloat(e.target.value) || 2.0;
                                                            const next = { ...avwapSettings, band2: { ...avwapSettings.band2, multiplier: val } };
                                                            setAvwapSettings(next);
                                                            useUx21Store.getState().setAvwapSettings(next);
                                                        }}
                                                        className="w-16 rounded border border-[#33445a] bg-[#080d14] px-1.5 py-0.5 font-mono text-zinc-200"
                                                    />
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                            <Popover.Arrow className="fill-[#33445a]" />
                        </Popover.Content></Popover.Portal>
                    </Popover.Root>
                    )}
                    <button
                        type="button"
                        aria-label={`Hide ${selectedObject}`}
                        onClick={() => {
                            if (selectedObject === 'VP') toggleChartLayer('volumeProfile');
                            else if (selectedObject === 'DELTA') setShowDeltaProfile(false);
                            else if (selectedObject === 'TPO') setShowTpoProfile(false);
                            else toggleChartLayer('avwap');
                        }}
                        className="rounded p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                    >
                        <Eye className="size-3.5" />
                    </button>
                    <button
                        type="button"
                        aria-label={`Remove ${selectedObject}`}
                        onClick={() => {
                            if (selectedObject === 'VP') toggleChartLayer('volumeProfile');
                            else if (selectedObject === 'DELTA') setShowDeltaProfile(false);
                            else if (selectedObject === 'TPO') setShowTpoProfile(false);
                            else toggleChartLayer('avwap');
                            setSelectedObject(null);
                        }}
                        className="rounded p-1.5 text-rose-300 hover:bg-rose-400/10"
                    >
                        <Trash2 className="size-3.5" />
                    </button>
                </div>}

                {!hideChartTools && (
                    <PanDrawings stream={panStream} cutoff={replayActive?replayCursorMs??0:Infinity} views={drawingViews}
                        selectedId={selectedDrawingId}
                        onSelect={(drawingId) => { setSelectedDrawingId(drawingId); setSelectedObject(null); }}
                        onStartDrag={beginDrawingDrag}
                        onEditText={(drawingId) => { setSelectedDrawingId(drawingId); setTextEditorOpen(true); }}
                        riskResults={riskResults}
                    />
                )}
                <ChartSimulatorPositionsOverlay
                    ref={simPositionsOverlayRef}
                    priceToY={sessionPriceToY}
                    yToPrice={sessionYToPrice}
                    chartWidth={overlayLayout.width}
                    chartHeight={overlayLayout.height}
                    rightGutterPx={rightGutterPx}
                    markPrice={valuationPrice && valuationPrice > 0 ? valuationPrice : (bars.at(-1)?.close ?? spot)}
                    replayActive={replayActive}
                    replayCursorMs={replayCursorMs}
                    replaySessionId={replaySessionId}
                    overlayRevision={Math.round(overlayLayout.flipY * 10 + overlayLayout.width + overlayLayout.height) + bars.length}
                    hidden={hideChartTools}
                    onDraggingChange={handleSimBracketDraggingChange}
                />
                {showBarCloseCountdown && latestBar && (() => {
                    const priceY = sessionPriceToY(latestBar.close);
                    if (priceY === null || !Number.isFinite(priceY)) return null;
                    const maxBadgeTop = Math.max(24, overlayLayout.height - 46);
                    const badgeTop = Math.max(18, Math.min(maxBadgeTop, priceY + 12));
                    return (
                        <BarCloseCountdownBadge
                            timeframe={timeframe}
                            replayActive={replayActive}
                            replayCursorMs={replayCursorMs}
                            lastBarOpenSec={Number(latestBar.time)}
                            topPx={badgeTop}
                            widthPx={Math.max(54, rightGutterPx - 6)}
                            isBull={latestBar.close >= latestBar.open}
                        />
                    );
                })()}
                <BracketConfirmDialog
                    proposal={pendingDrawingEdit?.proposal ?? null}
                    onConfirm={() => {
                        setPendingDrawingEdit(null);
                        setDrawingStatus('Drawing updated');
                        requestAnimationFrame(() => persistScaleRef.current());
                    }}
                    onCancel={() => {
                        if (pendingDrawingEdit) {
                            const prev = pendingDrawingEdit.previousDrawing;
                            setDrawings((curr) => curr.map((d) => (d.id === prev.id ? prev : d)));
                            setDrawingStatus('Drawing edit cancelled');
                        }
                        setPendingDrawingEdit(null);
                    }}
                />
                {!hideChartTools && selectedDrawing && selectedDrawingView && <div
                    className="absolute z-50 flex -translate-x-1/2 items-center gap-1 rounded-md border border-[#33445a] bg-[#0b121c] p-1 shadow-lg"
                    style={{ left: toolbarPosition.left, top: toolbarPosition.top }}
                    role="toolbar"
                    aria-label="Drawing controls"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => event.stopPropagation()}
                >
                    <span className="px-1.5 text-[9px] font-semibold capitalize text-zinc-300">{selectedDrawing.type.replace('-', ' ')}</span>
                    {isPositionType(selectedDrawing.type) && selectedDrawing.position && (
                        <>
                            {riskResults[selectedDrawing.id] && (
                                <span
                                    className={cn(
                                        'rounded px-1.5 py-0.5 font-mono text-[8px] font-bold',
                                        riskResults[selectedDrawing.id]?.status === 'ready'
                                            ? 'bg-emerald-500/20 text-emerald-300'
                                            : riskResults[selectedDrawing.id]?.status === 'invalid'
                                            ? 'bg-rose-500/20 text-rose-300'
                                            : 'bg-amber-500/20 text-amber-300',
                                    )}
                                >
                                    {riskResults[selectedDrawing.id]?.status.toUpperCase()}
                                </span>
                            )}
                            <button
                                type="button"
                                data-testid="drawing-simulate-market-btn"
                                title="Execute instant Market Entry into $10k Prop Simulator using this tool's SL/TP (Replay stays paused if paused)"
                                onClick={() => {
                                    const pos = selectedDrawing.position;
                                    if (!pos) return;
                                    const simStore = usePropSimulatorStore.getState();
                                    const side = selectedDrawing.type === 'long-position' ? 'LONG' : 'SHORT';
                                    const curMarket = bars.at(-1)?.close ?? pos.entry;
                                    const sizing = computeAvailableRiskAndSize({
                                        evalState: simStore.activeEvaluation,
                                        markPrice: curMarket,
                                        entryPrice: curMarket,
                                        stopPrice: pos.stop,
                                    });
                                    const qty = sizing.recommendedQuantityBtc > 0 ? sizing.recommendedQuantityBtc : 0.05;
                                    simStore.placeOrder({
                                        orderType: 'MARKET',
                                        side,
                                        quantityBtc: qty,
                                        marketPrice: curMarket,
                                        stopPrice: pos.stop,
                                        targetPrice: pos.target,
                                        plannedRiskUsd: sizing.effectiveRiskUsd,
                                        timeframe,
                                        executionMode: replayActive ? 'REPLAY' : 'LIVE_PAPER',
                                        sessionId: replayActive ? (replaySessionId ?? 'replay-default') : 'live-paper',
                                        timestampMs: replayActive && replayCursorMs !== undefined ? replayCursorMs : Date.now(),
                                        amtContext: {
                                            amtEventType: 'MANUAL',
                                            levelSource: 'USER',
                                            levelLabel: 'Position Tool',
                                            ruleVersion: 'manual',
                                            timeframe,
                                        },
                                    });
                                    onSimulatedTradePlaced?.('POSITIONS');
                                }}
                                className="rounded bg-[#0ECB81]/20 border border-[#0ECB81]/50 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-[#0ECB81] hover:bg-[#0ECB81]/30 cursor-pointer"
                            >
                                Simulate MKT
                            </button>
                            <button
                                type="button"
                                data-testid="drawing-simulate-limit-btn"
                                title="Place Limit Entry at drawing entry price with SL & TP brackets"
                                onClick={() => {
                                    const pos = selectedDrawing.position;
                                    if (!pos) return;
                                    const simStore = usePropSimulatorStore.getState();
                                    const side = selectedDrawing.type === 'long-position' ? 'LONG' : 'SHORT';
                                    const curMarket = bars.at(-1)?.close ?? pos.entry;
                                    const sizing = computeAvailableRiskAndSize({
                                        evalState: simStore.activeEvaluation,
                                        markPrice: curMarket,
                                        entryPrice: pos.entry,
                                        stopPrice: pos.stop,
                                    });
                                    const qty = sizing.recommendedQuantityBtc > 0 ? sizing.recommendedQuantityBtc : 0.05;
                                    simStore.placeOrder({
                                        orderType: 'LIMIT',
                                        side,
                                        quantityBtc: qty,
                                        marketPrice: curMarket,
                                        limitOrStopPrice: pos.entry,
                                        stopPrice: pos.stop,
                                        targetPrice: pos.target,
                                        plannedRiskUsd: sizing.effectiveRiskUsd,
                                        timeframe,
                                        executionMode: replayActive ? 'REPLAY' : 'LIVE_PAPER',
                                        sessionId: replayActive ? (replaySessionId ?? 'replay-default') : 'live-paper',
                                        timestampMs: replayActive && replayCursorMs !== undefined ? replayCursorMs : Date.now(),
                                        amtContext: {
                                            amtEventType: 'MANUAL',
                                            levelSource: 'USER',
                                            levelLabel: 'Position Tool',
                                            ruleVersion: 'manual',
                                            timeframe,
                                        },
                                    });
                                    onSimulatedTradePlaced?.('ORDERS');
                                }}
                                className="rounded bg-[#38BDF8]/15 border border-[#38BDF8]/45 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-[#38BDF8] hover:bg-[#38BDF8]/25 cursor-pointer"
                            >
                                Place Limit
                            </button>
                        </>
                    )}
                    {selectedDrawing.type === 'fibonacci' && selectedDrawing.fibonacci && (
                        <Popover.Root open={fibSettingsOpen} onOpenChange={setFibSettingsOpen}>
                            <Popover.Trigger asChild>
                                <button
                                    type="button"
                                    aria-label="Fibonacci settings"
                                    title="Fibonacci settings"
                                    className="rounded p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                                >
                                    <Settings className="size-3.5" />
                                </button>
                            </Popover.Trigger>
                            <Popover.Portal>
                                <Popover.Content
                                    side="bottom"
                                    align="center"
                                    sideOffset={8}
                                    className="z-50 w-72 rounded-md border border-[#33445a] bg-[#0b121c] p-3 text-[10px] text-zinc-300 shadow-xl"
                                    onPointerDown={(e) => e.stopPropagation()}
                                >
                                    <div className="flex items-center justify-between border-b border-[#263346] pb-2 font-semibold text-zinc-100">
                                        <span>Fibonacci Retracement</span>
                                        <span className="font-mono text-[9px] text-zinc-500">Linear Price Space</span>
                                    </div>
                                    <div className="mt-2 space-y-1.5">
                                        <div className="text-[9px] font-semibold text-zinc-400">Levels</div>
                                        <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                                            {selectedDrawing.fibonacci.levels.map((lvl, index) => (
                                                <label key={lvl.value} className="flex items-center justify-between gap-1 rounded px-1 py-0.5 hover:bg-white/5">
                                                    <span className="flex items-center gap-1.5">
                                                        <input
                                                            type="checkbox"
                                                            checked={lvl.enabled}
                                                            onChange={(e) => updateFibonacciLevel(selectedDrawing.id, index, { enabled: e.target.checked })}
                                                            className="size-3 accent-cyan-400"
                                                        />
                                                        <span className="font-mono text-zinc-200">{lvl.value}</span>
                                                    </span>
                                                    <span className="size-2 rounded-full" style={{ backgroundColor: lvl.color }} />
                                                </label>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="mt-2 space-y-1.5 border-t border-[#263346] pt-2">
                                        <label className="flex items-center justify-between">
                                            <span>Reverse</span>
                                            <input
                                                type="checkbox"
                                                checked={selectedDrawing.fibonacci.reverse}
                                                onChange={(e) => updateFibonacciSettings(selectedDrawing.id, { reverse: e.target.checked })}
                                                className="size-3.5 accent-cyan-400"
                                            />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span>Extend Left</span>
                                            <input
                                                type="checkbox"
                                                checked={selectedDrawing.fibonacci.extendLeft}
                                                onChange={(e) => updateFibonacciSettings(selectedDrawing.id, { extendLeft: e.target.checked })}
                                                className="size-3.5 accent-cyan-400"
                                            />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span>Extend Right</span>
                                            <input
                                                type="checkbox"
                                                checked={selectedDrawing.fibonacci.extendRight}
                                                onChange={(e) => updateFibonacciSettings(selectedDrawing.id, { extendRight: e.target.checked })}
                                                className="size-3.5 accent-cyan-400"
                                            />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span>Show Labels</span>
                                            <input
                                                type="checkbox"
                                                checked={selectedDrawing.fibonacci.showLabels}
                                                onChange={(e) => updateFibonacciSettings(selectedDrawing.id, { showLabels: e.target.checked })}
                                                className="size-3.5 accent-cyan-400"
                                            />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span>Show Prices</span>
                                            <input
                                                type="checkbox"
                                                checked={selectedDrawing.fibonacci.showPrices}
                                                onChange={(e) => updateFibonacciSettings(selectedDrawing.id, { showPrices: e.target.checked })}
                                                className="size-3.5 accent-cyan-400"
                                            />
                                        </label>
                                        <label className="flex items-center justify-between">
                                            <span>Line Style</span>
                                            <select
                                                value={selectedDrawing.fibonacci.lineStyle}
                                                onChange={(e) => updateFibonacciSettings(selectedDrawing.id, { lineStyle: e.target.value as DrawingLineStyle })}
                                                className="h-6 rounded border border-[#33445a] bg-[#080d14] px-1 text-[9px]"
                                            >
                                                <option value="solid">Solid</option>
                                                <option value="dashed">Dashed</option>
                                                <option value="dotted">Dotted</option>
                                            </select>
                                        </label>
                                    </div>
                                    <div className="mt-2 rounded border border-amber-500/30 bg-amber-500/10 p-1.5 text-[8.5px] leading-relaxed text-amber-200">
                                        Fibonacci levels are computed linearly in price space.
                                    </div>
                                    <Popover.Arrow className="fill-[#33445a]" />
                                </Popover.Content>
                            </Popover.Portal>
                        </Popover.Root>
                    )}
                    {selectedDrawing.type === 'rectangle' && (
                        <Popover.Root open={rectSettingsOpen} onOpenChange={setRectSettingsOpen}>
                            <Popover.Trigger asChild>
                                <button
                                    type="button"
                                    aria-label="Rectangle style"
                                    title="Rectangle style & label"
                                    className="rounded p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                                >
                                    <Settings className="size-3.5" />
                                </button>
                            </Popover.Trigger>
                            <Popover.Portal>
                                <Popover.Content
                                    side="bottom"
                                    align="center"
                                    sideOffset={8}
                                    className="z-50 w-64 rounded-md border border-[#2B3139] bg-[#181A20] p-3 text-xs text-[#EAECEF] shadow-xl"
                                    onPointerDown={(e) => e.stopPropagation()}
                                >
                                    <div className="border-b border-[#2B3139] pb-1.5 font-semibold">Rectangle Style</div>
                                    <div className="mt-2 space-y-2">
                                        <label className="block">
                                            <span className="text-[11px] text-[#848E9C]">Label</span>
                                            <input
                                                type="text"
                                                value={selectedDrawing.rectangle?.label ?? ''}
                                                placeholder="e.g. Demand Zone"
                                                onChange={(e) => {
                                                    const label = e.target.value;
                                                    setDrawings((curr) => curr.map((d) => d.id === selectedDrawing.id
                                                        ? { ...d, rectangle: { ...createDefaultRectangleSettings(), ...d.rectangle, label } }
                                                        : d));
                                                }}
                                                className="mt-1 h-7 w-full rounded border border-[#2B3139] bg-[#0B0E11] px-2 text-xs"
                                            />
                                        </label>
                                        <div className="flex items-center justify-between gap-2">
                                            <label className="flex items-center gap-1.5 text-[11px]">
                                                <span>Color</span>
                                                <input
                                                    type="color"
                                                    value={selectedDrawing.rectangle?.borderColor ?? '#38bdf8'}
                                                    onChange={(e) => {
                                                        const color = e.target.value;
                                                        setDrawings((curr) => curr.map((d) => d.id === selectedDrawing.id
                                                            ? { ...d, rectangle: { ...createDefaultRectangleSettings(), ...d.rectangle, borderColor: color, fillColor: color } }
                                                            : d));
                                                    }}
                                                    className="h-6 w-8 cursor-pointer bg-transparent"
                                                />
                                            </label>
                                            <label className="flex items-center gap-1.5 text-[11px]">
                                                <span>Style</span>
                                                <select
                                                    value={selectedDrawing.rectangle?.lineStyle ?? 'solid'}
                                                    onChange={(e) => {
                                                        const lineStyle = e.target.value as DrawingLineStyle;
                                                        setDrawings((curr) => curr.map((d) => d.id === selectedDrawing.id
                                                            ? { ...d, rectangle: { ...createDefaultRectangleSettings(), ...d.rectangle, lineStyle } }
                                                            : d));
                                                    }}
                                                    className="h-6 rounded border border-[#2B3139] bg-[#0B0E11] px-1 text-[11px]"
                                                >
                                                    <option value="solid">Solid</option>
                                                    <option value="dashed">Dashed</option>
                                                    <option value="dotted">Dotted</option>
                                                </select>
                                            </label>
                                        </div>
                                        <label className="flex items-center justify-between text-[11px]">
                                            <span>Fill Opacity</span>
                                            <input
                                                type="range"
                                                min={0}
                                                max={0.5}
                                                step={0.05}
                                                value={selectedDrawing.rectangle?.fillOpacity ?? 0.1}
                                                onChange={(e) => {
                                                    const fillOpacity = Number(e.target.value);
                                                    setDrawings((curr) => curr.map((d) => d.id === selectedDrawing.id
                                                        ? { ...d, rectangle: { ...createDefaultRectangleSettings(), ...d.rectangle, fillOpacity } }
                                                        : d));
                                                }}
                                            />
                                        </label>
                                    </div>
                                </Popover.Content>
                            </Popover.Portal>
                        </Popover.Root>
                    )}
                    {selectedDrawing.type === 'text' && (
                        <Popover.Root open={textEditorOpen} onOpenChange={setTextEditorOpen}>
                            <Popover.Trigger asChild>
                                <button
                                    type="button"
                                    aria-label="Edit text note"
                                    title="Edit text content & style"
                                    className="rounded p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                                >
                                    <TypeIcon className="size-3.5" />
                                </button>
                            </Popover.Trigger>
                            <Popover.Portal>
                                <Popover.Content
                                    side="bottom"
                                    align="center"
                                    sideOffset={8}
                                    className="z-50 w-64 rounded-md border border-[#2B3139] bg-[#181A20] p-3 text-xs text-[#EAECEF] shadow-xl"
                                    onPointerDown={(e) => e.stopPropagation()}
                                >
                                    <div className="border-b border-[#2B3139] pb-1.5 font-semibold">Edit Text Annotation</div>
                                    <div className="mt-2 space-y-2">
                                        <input
                                            type="text"
                                            data-testid="drawing-text-input"
                                            value={selectedDrawing.text?.content ?? 'Text note'}
                                            onChange={(e) => {
                                                const content = e.target.value;
                                                setDrawings((curr) => curr.map((d) => d.id === selectedDrawing.id
                                                    ? { ...d, text: { ...createDefaultTextSettings(), ...d.text, content } }
                                                    : d));
                                            }}
                                            className="h-7 w-full rounded border border-[#2B3139] bg-[#0B0E11] px-2 text-xs"
                                        />
                                        <div className="flex items-center justify-between gap-2 text-[11px]">
                                            <label className="flex items-center gap-1.5">
                                                <span>Size</span>
                                                <select
                                                    value={selectedDrawing.text?.fontSize ?? 12}
                                                    onChange={(e) => {
                                                        const fontSize = Number(e.target.value);
                                                        setDrawings((curr) => curr.map((d) => d.id === selectedDrawing.id
                                                            ? { ...d, text: { ...createDefaultTextSettings(), ...d.text, fontSize } }
                                                            : d));
                                                    }}
                                                    className="h-6 rounded border border-[#2B3139] bg-[#0B0E11] px-1 text-[11px]"
                                                >
                                                    <option value={11}>11px</option>
                                                    <option value={12}>12px</option>
                                                    <option value={14}>14px</option>
                                                    <option value={16}>16px</option>
                                                </select>
                                            </label>
                                            <label className="flex items-center gap-1.5">
                                                <span>Color</span>
                                                <input
                                                    type="color"
                                                    value={selectedDrawing.text?.color ?? '#EAECEF'}
                                                    onChange={(e) => {
                                                        const color = e.target.value;
                                                        setDrawings((curr) => curr.map((d) => d.id === selectedDrawing.id
                                                            ? { ...d, text: { ...createDefaultTextSettings(), ...d.text, color } }
                                                            : d));
                                                    }}
                                                    className="h-6 w-8 cursor-pointer bg-transparent"
                                                />
                                            </label>
                                        </div>
                                    </div>
                                </Popover.Content>
                            </Popover.Portal>
                        </Popover.Root>
                    )}
                    <button
                        type="button"
                        aria-label="Duplicate selected drawing"
                        title="Duplicate drawing (Ctrl+D)"
                        onClick={() => {
                            const copy = duplicateDrawing(selectedDrawing, crypto.randomUUID(), TIMEFRAME_SECONDS[timeframe] * 2);
                            setDrawings((current) => {
                                const next = [...current, copy];
                                setHistory((h) => pushHistory(h, current));
                                return next;
                            });
                            setSelectedDrawingId(copy.id);
                            setDrawingStatus(`${drawingLabel(copy.type)} duplicated`);
                        }}
                        className="rounded p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                    >
                        <Copy className="size-3.5" />
                    </button>
                    <button
                        type="button"
                        aria-label={selectedDrawing.hidden ? 'Show selected drawing' : 'Hide selected drawing'}
                        aria-pressed={selectedDrawing.hidden}
                        onClick={() => {
                            setDrawings((current) => {
                                const next = current.map((drawing) => drawing.id === selectedDrawing.id ? { ...drawing, hidden: !drawing.hidden } : drawing);
                                setHistory((h) => pushHistory(h, current));
                                return next;
                            });
                        }}
                        className="rounded p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                    >
                        {selectedDrawing.hidden ? <EyeOff className="size-3.5 text-zinc-500" /> : <Eye className="size-3.5" />}
                    </button>
                    <button
                        type="button"
                        aria-label={selectedDrawing.locked ? 'Unlock selected drawing' : 'Lock selected drawing'}
                        aria-pressed={selectedDrawing.locked}
                        onClick={() => {
                            setDrawings((current) => {
                                const next = current.map((drawing) => drawing.id === selectedDrawing.id ? { ...drawing, locked: !drawing.locked } : drawing);
                                setHistory((h) => pushHistory(h, current));
                                return next;
                            });
                        }}
                        className="rounded p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                    >
                        {selectedDrawing.locked ? <Lock className="size-3.5 text-amber-300" /> : <Unlock className="size-3.5" />}
                    </button>
                    <button
                        type="button"
                        aria-label="Delete selected drawing"
                        disabled={selectedDrawing.locked}
                        onClick={() => removeDrawing(selectedDrawing.id)}
                        className="rounded p-1.5 text-rose-300 hover:bg-rose-400/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        <Trash2 className="size-3.5" />
                    </button>
                </div>}
                {lastDeletedDrawing && <div className="absolute bottom-3 left-3 z-50 flex items-center gap-2 rounded border border-[#33445a] bg-[#0b121c] px-2 py-1.5 text-[9px] text-zinc-300 shadow-lg" role="status"><span>Drawing removed</span><button type="button" onClick={restoreLastDeletedDrawing} className="flex items-center gap-1 rounded px-1.5 py-1 font-semibold text-cyan-300 hover:bg-white/5"><Undo2 className="size-3" />Undo</button></div>}
                <div
                    className={cn('absolute inset-0 z-40', activeTool === 'cursor' && !replayPickStartBarMode ? 'pointer-events-none' : 'cursor-crosshair')}
                    onPointerDown={handleDrawing}
                    onPointerMove={handleDrawingPointerMove}
                    aria-hidden={activeTool === 'cursor' && !replayPickStartBarMode}
                />
                <span className="sr-only" aria-live="polite">{drawingStatus}</span>
                <button
                    type="button"
                    data-testid="jump-to-latest-candle-btn"
                    onClick={(event) => {
                        event.stopPropagation();
                        handleJumpToLatestCandle();
                    }}
                    title={isAwayFromLatest ? 'Jump to latest candle & restore price auto-scale' : 'Snap to latest candle'}
                    className={cn(
                        'absolute bottom-9 right-[76px] z-40 flex h-7 items-center gap-1 rounded-md border px-2 font-mono text-[10px] font-semibold shadow-md backdrop-blur-sm transition-all',
                        isAwayFromLatest
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white hover:opacity-95'
                            : 'border-[var(--border-strong)] bg-[var(--bg-surface)]/90 text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    )}
                >
                    <JumpToLatestIcon className="size-3.5" />
                    {isAwayFromLatest && <span>Latest</span>}
                </button>
                {!hideChartTools && !ivWallsOnlyMode && dataMode !== 'DEMO' && <PriorLabels venue={marketVenue} asOf={replayActive ? replayCursorMs ?? 0 : Date.now()} height={overlayLayout.height} y={p=>priceSeriesRef.current?.priceToCoordinate(p)}/>}
                {crosshairFromLowerPane && sharedCrosshairTimeSec !== null && (() => {
                    const hx = sharedTimeToX(sharedCrosshairTimeSec);
                    const maxPlotX = pricePlotWidthPx ?? (overlayLayout.width || 1800);
                    if (hx === null || hx < 0 || hx > maxPlotX) return null;
                    return (
                        <div
                            data-testid="synced-price-crosshair-line"
                            style={{ left: Math.round(hx) }}
                            className="pointer-events-none absolute inset-y-0 z-30 w-px border-l border-dashed border-[var(--text-primary)]/55"
                        />
                    );
                })()}
                {replayActive && (
                    <div
                        data-testid="replay-chart-badge"
                        className="absolute bottom-10 left-3 z-40 rounded border border-amber-400/35 bg-[#181307]/90 px-2 py-1 text-[11px] font-medium text-amber-200"
                    >
                        {replayLoading
                            ? 'LOADING HISTORICAL REPLAY...'
                            : replayCoverageSummary ?? `REPLAY · ${getVenueDisplayLabel(marketVenue)} · ${replayPrecisionMode}`}
                    </div>
                )}
                </div>
                <div
                    data-testid="right-analytical-rail"
                    aria-hidden="true"
                    className="pointer-events-none col-start-3 row-span-full border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]/95"
                />
                <FlowResearch
                    flow={flowControls}
                    externalOpen={rightSidebarPanel === 'ORDER_FLOW'}
                    onOpenChange={(next) => setRightSidebarPanel(next ? 'ORDER_FLOW' : 'NONE')}
                    sidebarWidth={sidePaneWidths.analyticalSidebar}
                    onResizeSidebarWidth={(w) => setSidePaneWidth('analyticalSidebar', w)}
                    inspectPrint={inspectPrint}
                    candlesLive={marketFeed.state === 'LIVE'}
                    key={jevContextKey + deskScope + timeframe}
                    live={!replayActive && dataMode === 'LIVE'}
                    venue={marketVenue}
                    scope={deskScope}
                    tf={timeframe}
                    step={TIMEFRAME_SECONDS[timeframe]}
                    bars={bars}
                    now={observationAsOfMs}
                    levels={deskLevels}
                    trades={causalReplayTrades}
                    healthy={!!amtTradeFeed?.connected && amtTradeFeed.coverage.sequenceState === 'LIVE' && amtTradeFeed.coverage.quality !== 'UNAVAILABLE' && causalReplayTrades.at(-1)?.venue === marketVenue && Math.abs(observationAsOfMs - (causalReplayTrades.at(-1)?.tradeTime ?? 0)) < 10000}
                    gap={amtTradeFeed?.coverage.gapCount ?? 0}
                    depthGap={liquidityFeed.sequence.gapCount}
                    book={!liquidityFeed.resyncRequired && liquidityFeed.sequence.state === 'LIVE' && liquidityFeed.connected && liquidityFeed.topBook?.venue === marketVenue && Math.abs(observationAsOfMs - liquidityFeed.topBook.eventTime) < 3500 ? liquidityFeed.topBook : null}
                    ctx={{ observed: jevMarketContext.observedAtMs, driftAt: jevMarketContext.drift.sampleEndMs, drift: jevMarketContext.drift.signedPremiumUsd, liquidity: null, skew: jevMarketContext.available ? data.lab?.terms[0]?.rr25 ?? null : null, expiry: data.lab?.terms[0]?.expiry ?? '' }}
                    showFoot={!!chartLayers.footprint}
                    showDepth={!!chartLayers.liquidityHeatmap}
                    toggle={toggleChartLayer}
                    host={() => chartHostRef.current}
                    price={(y) => priceSeriesRef.current?.coordinateToPrice(y) ?? null}
                    xy={(t, p) => [t ? sharedTimeToX(t) : null, priceSeriesRef.current?.priceToCoordinate(p) ?? null]}
                    go={(t) => { const i = bars.findIndex((b) => Number(b.time) === t); if (i >= 0) priceChartRef.current?.timeScale().setVisibleLogicalRange({ from: i - 30, to: i + 15 }); else setDrawingStatus('Candle outside loaded range'); }}
                />
                <button
                    type="button"
                    data-testid="right-rail-net-drift-btn"
                    aria-label="Net Drift"
                    aria-expanded={rightSidebarPanel === 'NET_DRIFT'}
                    title="Net Drift (Deribit USD options flow)"
                    onClick={() => setRightSidebarPanel((prev) => (prev === 'NET_DRIFT' ? 'NONE' : 'NET_DRIFT'))}
                    className={cn(
                        'col-start-3 row-start-2 justify-self-center self-start mt-1.5 z-30 flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border transition-colors cursor-pointer',
                        rightSidebarPanel === 'NET_DRIFT'
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]',
                    )}
                >
                    <TrendingUp className="size-4" aria-hidden="true" />
                </button>
                {rightSidebarPanel === 'NET_DRIFT' && (
                    <RightNetDriftSidebar
                        width={sidePaneWidths.analyticalSidebar}
                        onResizeWidth={(w) => setSidePaneWidth('analyticalSidebar', w)}
                        onClose={() => setRightSidebarPanel('NONE')}
                        light={theme === 'light'}
                        venueLabel={getVenueDisplayLabel(marketVenue)}
                        dteFilterLabel={dteFilter}
                        data={netDrift}
                        unavailableReason={
                            replayActive
                                ? 'Historical options unavailable in replay'
                                : dataMode !== 'LIVE'
                                  ? 'Switch to Live to see Deribit trades'
                                  : netDriftLoading && !netDrift
                                    ? 'Loading Deribit trades…'
                                    : ''
                        }
                        style={studySettings.style}
                        onStyleChange={(patch) => handleUpdateStudySettings({ ...studySettings, style: { ...studySettings.style, ...patch } })}
                        prices={plotPrices}
                        sharedCrosshairTimeSec={sharedCrosshairTimeSec}
                        floatingOpen={floating}
                        onToggleFloating={() => {
                            const next = !floating;
                            setFloating(next);
                            if (next) setRightSidebarPanel('NONE');
                        }}
                        onDockBelow={() => {
                            maximize(null);
                            setActiveOrderFlowStudy('NET_DRIFT');
                            setStudyPaneOpen(true);
                            setFloating(false);
                        }}
                    />
                )}
            </div>
            {Array.from({length:layout.grid-1},(_,i)=><ComparisonChart primaryTf={timeframe} interval={layout.intervals?.[i+2]} setIntervalForTile={tf=>setLayout(prev=>({...prev,intervals:{...prev.intervals,[i+2]:tf}}))}
                demo={dataMode==='DEMO'} lines={tileLines[i+2]} studyCount={clipboard.length} pasteStudies={()=>pasteStudies(i+2)} renderProfiles={view=>tileProfiles(i+2,view)} theme={theme} asOf={replayActive?(replayCursorMs??0)/1000:Infinity} key={i} tile={i+2} venue={marketVenue} clipboard={drawingClipboard} onCopy={copyDrawings} main={priceChartRef} bars={bars} linkTime={layout.time} followReplay={layout.replay||!replayActive} context={chartContextKey} cursor={sharedCrosshairTimeSec} hover={handleHoverTimeFromLowerPane} linkCursor={layout.cursor} drawings={layout.drawings?drawings:[]} levels={layout.levels?amtInputLevels:[]}/>)}
            </div>
            </div>

            {studyPaneOpen && <div className="shrink-0 overflow-y-auto" style={{maxHeight:maxPane?'75%':'55%'}}>
            {shownPanes.map((pane,index)=>(
                <div key={pane} className="relative" data-pane-slot={pane}>
                {shownPanes.length>1&&<button aria-label={'Drag '+pane} title="Drag to reorder panels" className="absolute right-8 top-7 z-40 touch-none cursor-grab rounded bg-slate-900 px-2 text-slate-100"
                    onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);paneDrag.current=pane}}
                    onPointerCancel={()=>{paneDrag.current=null}}
                    onPointerUp={e=>{
                        const target=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-pane-slot]')?.dataset.paneSlot as Study;
                        if(paneDrag.current===pane&&paneList.includes(target))setLayout({...layout,stack:reorder(paneList,pane,target)});
                        paneDrag.current=null;
                    }}>⠿</button>}
                {shownPanes.length>1&&<button aria-label={'Move '+pane+' up'} className="absolute right-1 top-7 z-40 bg-slate-900 px-2 text-xs" onClick={()=>{
                    const stack=paneList.slice();const to=index?index-1:stack.length-1;
                    stack.splice(index,1);stack.splice(to,0,pane);setLayout({...layout,stack});
                }}>↑</button>}
                <LowerStudyPane
                    orderFlowPaneRef={index===0?orderFlowPaneRef:{current:null}}
                    cvdHostRef={cvdHostRef}
                    deltaHostRef={deltaHostRef}
                    activeStudy={pane}
                    dataMode={dataMode}
                    timeframe={timeframe}
                    workspaceHeight={workspaceHeight}
                    marketFeed={marketFeed}
                    liquidityLevels={liquidityLevels}
                    lastCvd={lastCvd}
                    lastDelta={lastDelta}
                    cvdAnchor={cvdAnchor}
                    resolvedCvdAnchor={resolvedCvdAnchor}
                    cvdResetMarkers={cvdResetMarkers}
                    paneHeight={layout.sizes[pane]??(shownPanes.length>1?155:studyPaneHeight)}
                    maxPaneHeight={STUDY_PANE_MAX_HEIGHT}
                    onCvdAnchorChange={(nextAnchor) => {
                        setCvdAnchor(nextAnchor);
                        handleUpdateStudySettings({ ...studySettings, cvdAnchor: nextAnchor });
                    }}
                    cvdSourceMode={cvdSourceMode}
                    onCvdSourceModeChange={(nextSource) => {
                        setCvdSourceMode(nextSource);
                        handleUpdateStudySettings({ ...studySettings, cvdSourceMode: nextSource });
                    }}
                    studySettings={studySettings}
                    onStudySettingsChange={handleUpdateStudySettings}
                    studyHidden={!!hiddenPanes[pane]}
                    onToggleStudyHidden={() => setHiddenPanes(h=>({...h,[pane]:!h[pane]}))}
                    isMaximized={pane===maxPane}
                    onToggleMaximize={()=>maximize(maxPane?null:pane)}
                    onCollapsePane={()=>{
                        maximize(null);
                        const rest=paneList.filter(k=>k!==pane);
                        setLayout({...layout,stack:rest});
                        if(!rest.length)setStudyPaneOpen(false);
                        else if(activeOrderFlowStudy===pane)setActiveOrderFlowStudy(rest[0]);
                    }}
                    onResizeHeight={h=>{maximize(null);handleResizeStudyPane(h);setLayout(prev=>({...prev,sizes:{...prev.sizes,[pane]:h}}))}}
                    onResetChartAndObjects={resetChartViewAndObjects}
                    trueFlowSnapshot={hasTrueCvd ? trueFlowSnapshot : null}
                    netDrift={netDrift}
                    netDriftLoading={netDriftLoading}
                    theme={theme}
                    timeToX={sharedTimeToX}
                    xToTimeSec={sharedXToTimeSec}
                    visibleTimeBounds={visibleTimeBounds}
                    rightGutterPx={rightGutterPx}
                    pricePlotWidthPx={pricePlotWidthPx}
                    chartViewportVersion={chartViewportVersion}
                    sharedCrosshairTimeSec={sharedCrosshairTimeSec}
                    onHoverTimeSec={handleHoverTimeFromLowerPane}
                    venueLabel={getVenueDisplayLabel(marketVenue)}
                    priceAtTimeSec={priceAtTimeSec}
                    flowPrices={plotPrices} priceBars={priceOverlayBars}
                    onZoomToTimeWindow={handleZoomToTimeWindow}
                    replayCursorMs={replayActive ? replayCursorMs : undefined}
                />
            </div>))}</div>}

            <LowerStudyDock
                activeStudy={activeOrderFlowStudy}
                studyPaneOpen={studyPaneOpen}
                dataMode={dataMode}
                historyBarCount={marketFeed.historyBarCount}
                historyLoading={marketFeed.historyLoading}
                onSelectStudy={k=>{maximize(null);setActiveOrderFlowStudy(k)}}
                onToggleOpen={setStudyPaneOpen}
            />
        </div>
        </FlowDesk.Provider>
    );
}
