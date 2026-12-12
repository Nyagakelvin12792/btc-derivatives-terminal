import { expect, it } from 'vitest';
import { auctionWindow } from './auction-window';
import { calculateDevelopingVolumeProfile } from './volume-profile';
for (const utc of ['2026-03-06T14:30Z', '2026-03-09T13:30Z']) {
    it('resolves local New York opening at ' + utc, () => {
        const bars = Array.from({ length: 13 }, (_, i) => ({
            time: Date.parse(utc) / 1000 + i * 300,
            open: 100,
            close: 100 + i,
            high: 101 + i,
            low: 99,
            volume: 10,
        }));
        expect(auctionWindow(bars, 'New York', 300)).toMatchObject({
            opening: { high: 103, low: 99 },
            balance: { high: 112, low: 99 },
        });
        expect(auctionWindow(bars.slice(0, 12), 'New York', 300)?.balance).toBeNull();
        expect(auctionWindow(bars.slice(1), 'New York', 300)).toBeNull();
        expect(auctionWindow(bars, 'New York', 14400)).toBeNull();
    });
}
it('weights each prefix independently and excludes zero delta', () => {
    const bars = [100, 110].map((price, time) => ({
        time,
        open: price,
        close: price,
        high: price + 1,
        low: price - 1,
        volume: time ? 30 : 10,
        takerBuyVolume: time ? 15 : 5,
    }));
    const result = calculateDevelopingVolumeProfile(bars, 0, 1);
    expect(result.map((x) => x.vwap)).toEqual([100, 107.5]);
    expect(result.map((x) => x.deltaPoc)).toEqual([null, null]);
});
it('uses completed bars for range extensions', () => {
    const bars = Array.from({ length: 15 }, (_, i) => ({
        time: Date.parse('2026-03-09T13:30Z') / 1000 + i * 300,
        open: 100,
        high: i >= 12 ? 105 : 101,
        low: 99,
        close: i >= 12 ? 104 : 100,
        volume: 10,
    }));
    expect(auctionWindow(bars.slice(0, 13), 'New York', 300)?.state).toBe('Inside balance');
    expect(auctionWindow(bars.slice(0, 14), 'New York', 300)?.state).toBe('Upper extension');
    expect(auctionWindow(bars, 'New York', 300)?.state).toBe('Two closes above balance');
});
