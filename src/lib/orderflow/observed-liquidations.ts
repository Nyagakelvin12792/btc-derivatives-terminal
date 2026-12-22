export type Liquidation = { id: string; at: number; price: number; usd: number; side: 'Long' | 'Short' };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

export function readLiquidation(message: unknown): Liquidation | null {
    if (!isRecord(message) || message.e !== 'forceOrder' || !isRecord(message.o)) return null;
    const o = message.o;
    if (o.s !== 'BTCUSDT' || (o.S !== 'BUY' && o.S !== 'SELL') || o.st === 'CM') return null;
    // Use cumulative executed quantity at average execution price, never order quantity.
    const price = Number(o.ap),
        btc = Number(o.z),
        at = Number(o.T);
    if (!(price > 0 && btc > 0 && Number.isFinite(price * btc) && Number.isSafeInteger(at) && at > 0)) return null;
    return {
        id: [at, o.S, price, btc].join('-'),
        at,
        price,
        usd: price * btc,
        side: o.S === 'SELL' ? 'Long' : 'Short',
    };
}

export function recordLiquidation(rows: Liquidation[], row: Liquidation) {
    return rows.some((x) => x.id === row.id) ? rows : [row, ...rows].slice(0, 500);
}
