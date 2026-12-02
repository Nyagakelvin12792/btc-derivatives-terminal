import type { MarketVenue } from './types';

/** Binance futures routes market and high-frequency public streams separately. */
export function binanceStreamUrl(venue: MarketVenue, stream: string, channel: 'market' | 'public', combined = true): string {
    const base = venue === 'BINANCE_PERP'
        ? `wss://fstream.binance.com/${channel}`
        : 'wss://stream.binance.com:9443';
    return combined ? `${base}/stream?streams=${stream}` : `${base}/ws/${stream}`;
}
