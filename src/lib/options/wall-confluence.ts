import type { BinanceMarketBar } from '../binance/types';
export const minute = 60000;
export function closedMinutes(bars: readonly BinanceMarketBar[], at: number) {
    const end = Math.floor(at / minute) * minute;
    const closed = bars.filter((b) => b.closeTime < end && b.time * 1000 >= end - 15 * minute);
    if (
        closed.length !== 15 ||
        closed.some(
            (b, i) =>
                b.time * 1000 !== end - (15 - i) * minute ||
                b.closeTime !== b.time * 1000 + minute - 1 ||
                ![b.close, b.high, b.low, b.delta, b.volume].every(Number.isFinite) ||
                b.low <= 0 ||
                b.low > b.close ||
                b.high < b.close ||
                Math.abs(b.delta) > b.volume + 1e-8,
        )
    )
        return null;
    return { bars: closed, delta: closed.reduce((sum, b) => sum + b.delta, 0), close: closed[14].close };
}
