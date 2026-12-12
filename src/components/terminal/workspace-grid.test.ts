import { expect, it } from 'vitest';
import { confirmedOrigins, reorder, translateRange } from './workspace-grid';
import { sanitizePersistedDrawings } from './drawing-model';

it('maps UTC ranges across Daily, 4H, 15m and 5m clocks with unequal starts', () => {
    const day = 86400;
    const daily = [day, day * 2, day * 3, day * 4];
    for (const step of [14400, 900, 300]) {
        const target = Array.from({ length: (5 * day) / step }, (_, i) => i * step);
        const range = translateRange({ from: 0.25, to: 2.5 }, daily, target, day, step)!;
        expect(range).toEqual({ from: (day * 1.25) / step, to: (day * 3.5) / step });
        expect(translateRange(range, target, daily, step, day)).toEqual({ from: 0.25, to: 2.5 });
    }
    expect(translateRange({ from: 0, to: 1 }, daily, [8 * day, 9 * day], day, day)).toBeNull();
});
it('requires a closed right wing and contiguous timestamps for a suggestion', () => {
    const bars = [1, 2, 5, 3, 2].map((high, i) => ({ time: 60 * i, high, low: 10 - high }));
    expect(confirmedOrigins(bars, 60, 299)).toEqual([]);
    expect(confirmedOrigins(bars, 60, 300).map((b) => b.side)).toEqual(['high', 'low']);
    bars[0].time = -60;
    expect(confirmedOrigins(bars, 60, 360)).toEqual([]);
});
it('moves a panel in either direction without changing the source template', () => {
    const a = ['TDI', 'CVD', 'DELTA'];
    expect(reorder(a, 'DELTA', 'TDI')).toEqual(['DELTA', 'TDI', 'CVD']);
    expect(reorder(a, 'TDI', 'DELTA')).toEqual(['CVD', 'DELTA', 'TDI']);
    expect(a[0]).toBe('TDI');
});
it('preserves drawing interval restrictions through local restore', () => {
    const d = { id: 'line', type: 'horizontal', points: [{ time: 1234, price: 42000 }], onlyTf: '4H' };
    expect(sanitizePersistedDrawings([d])[0]?.onlyTf).toBe('4H');
    expect(sanitizePersistedDrawings([{ ...d, onlyTf: 'bogus' }])[0]?.onlyTf).toBeUndefined();
});
