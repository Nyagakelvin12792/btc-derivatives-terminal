import { expect, it } from 'vitest';
import { drawingInvalidated, sanitizePersistedDrawings } from './drawing-model';
it('checks invalidation against closed bars and preserves drawing metadata', () => {
    const [d] = sanitizePersistedDrawings([
        {
            type: 'horizontal',
            id: 'x',
            name: 'VAL',
            favorite: true,
            points: [{ time: 100, price: 90 }],
            invalidate: 'below',
        },
    ]);
    expect(d).toMatchObject({ name: 'VAL', favorite: true, invalidate: 'below' });
    const rows = [
        { time: 100, close: 88 },
        { time: 200, close: 89 },
        { time: 300, close: 99 },
    ];
    expect(drawingInvalidated(d, rows.slice(0, 2))).toBe(false);
    expect(drawingInvalidated(d, rows)).toBe(true);
});
