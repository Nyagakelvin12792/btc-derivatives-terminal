import { expect, it, vi } from 'vitest';
import { syncCrosshair } from './sync-crosshair';
it('skips unloaded panes, resumes at zero and surfaces unrelated errors', () => {
    const set = vi.fn();
    let x: number | null = null;
    let y: number | null = null;
    const move = () => syncCrosshair(
        { timeScale: () => ({ timeToCoordinate: () => x }), setCrosshairPosition: set } as unknown as Parameters<typeof syncCrosshair>[0],
        0, 1797107820 as Parameters<typeof syncCrosshair>[2],
        { priceToCoordinate: () => y } as unknown as Parameters<typeof syncCrosshair>[3],
    );
    expect(move()).toBe(false);
    x = 0;
    expect(move()).toBe(false);
    expect(set).not.toHaveBeenCalled();
    y = 0;
    set.mockImplementationOnce(() => { throw new Error('Value is null') });
    expect(move()).toBe(false);
    expect(move()).toBe(true);
    set.mockImplementationOnce(() => { throw new Error('unexpected') });
    expect(move).toThrow('unexpected');
});
