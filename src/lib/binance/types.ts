export const BINANCE_MARKET_SCHEMA_VERSION = 1 as const;

export type MarketVenue = 'BINANCE_PERP' | 'BINANCE_SPOT';
export type MarketSource = MarketVenue;
export const DEFAULT_MARKET_VENUE: MarketVenue = 'BINANCE_PERP';

export type BinanceInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';
export type BinanceProfileInterval = '1s' | '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d';
export type MarketFeedState = 'CONNECTING' | 'LIVE' | 'STALE' | 'OFFLINE';
export type LiquiditySequenceState = 'BUFFERING' | 'LIVE' | 'STALE' | 'GAP' | 'OFFLINE';

export function normalizeMarketVenue(value: string | null | undefined, fallback: MarketVenue = DEFAULT_MARKET_VENUE): MarketVenue {
    if (!value) return fallback;
    const normalized = value.trim().toUpperCase();
    if (normalized === 'BINANCE_SPOT' || normalized === 'SPOT') return 'BINANCE_SPOT';
    if (normalized === 'BINANCE_PERP' || normalized === 'PERP' || normalized === 'FUTURES' || normalized === 'USDT_PERP') {
        return 'BINANCE_PERP';
    }
    return fallback;
}

export function getVenueDisplayLabel(venue: MarketVenue): string {
    return venue === 'BINANCE_PERP' ? 'Binance USDT-M Perp' : 'Binance Spot';
}

export function getVenueShortLabel(venue: MarketVenue): string {
    return venue === 'BINANCE_PERP' ? 'BTCUSDT.P · Last' : 'BTCUSDT · Spot Last';
}

export function getVenueTickSize(venue: MarketVenue): number {
    // Verified live against exchangeInfo for BTCUSDT on both Perp and Spot
    return venue === 'BINANCE_PERP' ? 0.1 : 0.01;
}

export interface BinanceMarketBar {
    time: number;
    closeTime: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    quoteVolume: number;
    trades: number;
    takerBuyVolume: number;
    takerSellVolume: number;
    delta: number;
}

export interface BinanceBookLevel {
    price: number;
    quantity: number;
    notionalUsd: number;
}

export interface BinanceOrderBook {
    lastUpdateId: number;
    bids: BinanceBookLevel[];
    asks: BinanceBookLevel[];
    bestBid: number;
    bestAsk: number;
    midPrice: number;
    spread: number;
    spreadBps: number;
    bidDepthUsd: number;
    askDepthUsd: number;
    imbalance: number;
}

export interface BinanceDepthSnapshot {
    schemaVersion: typeof BINANCE_MARKET_SCHEMA_VERSION;
    dataMode: 'LIVE';
    source: MarketSource;
    venue?: MarketVenue;
    symbol: 'BTCUSDT';
    timestamp: string;
    upstreamLatencyMs: number;
    depthLimit: number;
    book: BinanceOrderBook;
}

export interface BinanceDepthLevelUpdate {
    price: number;
    quantity: number;
}

export interface BinanceDepthDiffEvent {
    eventTime: number;
    symbol: 'BTCUSDT';
    firstUpdateId: number;
    finalUpdateId: number;
    pu?: number;
    bids: BinanceDepthLevelUpdate[];
    asks: BinanceDepthLevelUpdate[];
}

export interface LiquidityHeatmapLevel {
    side: 'BID' | 'ASK';
    price: number;
    quantity: number;
    notionalUsd: number;
}

export interface LiquidityHeatmapFrame {
    schemaVersion: typeof BINANCE_MARKET_SCHEMA_VERSION;
    source: MarketSource;
    symbol: 'BTCUSDT';
    venue: MarketVenue;
    capturedAt: number;
    eventTime: number;
    lastUpdateId: number;
    bestBid: number;
    bestAsk: number;
    midPrice: number;
    levels: LiquidityHeatmapLevel[];
}

export interface LiquidityHeatmapCoverage {
    startedAt: number | null;
    endedAt: number | null;
    frameCount: number;
    frameCapacity: number;
    warmupPercent: number;
}

export interface LiquiditySequenceStatus {
    state: LiquiditySequenceState;
    lastUpdateId: number | null;
    lastEventTime: number | null;
    bufferedEventCount: number;
    gapCount: number;
    successfulBootstrapCount: number;
}

export interface BinanceTicker24h {
    lastPrice: number;
    priceChange: number;
    priceChangePercent: number;
    highPrice: number;
    lowPrice: number;
    volume: number;
    quoteVolume: number;
    tradeCount: number;
    closeTime: number;
}

export interface BinanceMarketSnapshot {
    schemaVersion: typeof BINANCE_MARKET_SCHEMA_VERSION;
    dataMode: 'LIVE';
    source: MarketSource;
    venue?: MarketVenue;
    priceBasis?: 'LAST_TRADED';
    symbol: 'BTCUSDT';
    interval: BinanceInterval;
    timestamp: string;
    upstreamLatencyMs: number;
    candles: BinanceMarketBar[];
    book: BinanceOrderBook;
    ticker: BinanceTicker24h;
}

export interface BinanceHistorySnapshot {
    schemaVersion: typeof BINANCE_MARKET_SCHEMA_VERSION;
    dataMode: 'LIVE';
    source: MarketSource;
    venue?: MarketVenue;
    symbol: 'BTCUSDT';
    interval: BinanceInterval;
    timestamp: string;
    candles: BinanceMarketBar[];
    nextEndTime: number | null;
}

export interface BinanceVolumeProfileSnapshot {
    schemaVersion: typeof BINANCE_MARKET_SCHEMA_VERSION;
    dataMode: 'LIVE';
    source: MarketSource;
    venue?: MarketVenue;
    symbol: 'BTCUSDT';
    interval: BinanceProfileInterval;
    startTime: number;
    endTime: number;
    timestamp: string;
    candles: BinanceMarketBar[];
}

export interface BinanceKlineStreamEvent {
    eventTime: number;
    feedArrivalTime?: number;
    venue?: MarketVenue;
    bar: BinanceMarketBar;
}
