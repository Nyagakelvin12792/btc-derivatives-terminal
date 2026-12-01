import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import type { MarketVenue } from './types';

export interface NormalizedHistoricalAggTrade {
    id: string;
    aggTradeId: number;
    timestampMs: number;
    price: number;
    quantity: number;
    notionalUsd: number;
    side: 'BUY' | 'SELL';
    isBuyerMaker: boolean;
}

export function normalizeBinanceAggTrades(
    payload: unknown,
    venue: MarketVenue,
): ClassifiedTradeV1[] {
    if (!Array.isArray(payload)) {
        throw new TypeError('Binance aggTrades payload must be an array');
    }

    const out: ClassifiedTradeV1[] = [];
    for (const raw of payload) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as Record<string, unknown>;
        const aggTradeId = Number(item.a);
        const rawFirstTradeId = Number(item.f ?? aggTradeId);
        const rawLastTradeId = Number(item.l ?? aggTradeId);
        const firstTradeId = Number.isSafeInteger(rawFirstTradeId) && rawFirstTradeId >= 0 ? rawFirstTradeId : aggTradeId;
        const lastTradeId = Number.isSafeInteger(rawLastTradeId) && rawLastTradeId >= firstTradeId ? rawLastTradeId : Math.max(firstTradeId, aggTradeId);
        const price = Number(item.p);
        const quantity = Number(item.q);
        const timestamp = Number(item.T);
        const isBuyerMaker = Boolean(item.m);
        if (
            !Number.isSafeInteger(aggTradeId) ||
            aggTradeId < 0 ||
            !Number.isFinite(price) ||
            price <= 0 ||
            !Number.isFinite(quantity) ||
            quantity <= 0 ||
            !Number.isSafeInteger(timestamp) ||
            timestamp <= 0
        ) {
            continue;
        }
        const aggressor = isBuyerMaker ? 'SELL' : 'BUY';
        out.push({
            schemaVersion: 1,
            venue,
            symbol: 'BTCUSDT',
            aggregateTradeId: aggTradeId,
            firstTradeId,
            lastTradeId,
            eventTime: timestamp,
            tradeTime: timestamp,
            price,
            quantityBtc: quantity,
            notionalUsd: price * quantity,
            aggressor,
            buyerIsMaker: isBuyerMaker,
        });
    }
    return out.sort((a, b) => a.tradeTime - b.tradeTime || a.aggregateTradeId - b.aggregateTradeId);
}
