import { describe, expect, it, vi } from 'vitest';
import { useUx21Store } from './ux21-store';

describe('UX21 Store Single-Source Profile Ranges', () => {
    it('supports direct and functional updates with equality bail-out across VP, Delta, and TPO ranges', () => {
        useUx21Store.setState({
            vpRange: null,
            deltaRange: null,
            tpoRange: null,
        });

        const initial = { startTime: 1_700_000_000, endTime: 1_700_086_400 };
        useUx21Store.getState().setVpRange(initial);
        useUx21Store.getState().setDeltaRange(initial);
        useUx21Store.getState().setTpoRange(initial);

        const listener = vi.fn();
        const unsubscribe = useUx21Store.subscribe(listener);

        // Equivalent objects must preserve state identity and emit zero store notifications
        useUx21Store.getState().setVpRange({ startTime: 1_700_000_000, endTime: 1_700_086_400 });
        useUx21Store.getState().setDeltaRange((prev) =>
            prev ? { startTime: prev.startTime, endTime: prev.endTime } : null,
        );
        useUx21Store.getState().setTpoRange({ ...initial });

        expect(listener).not.toHaveBeenCalled();
        expect(useUx21Store.getState().vpRange).toBe(initial);
        expect(useUx21Store.getState().deltaRange).toBe(initial);
        expect(useUx21Store.getState().tpoRange).toBe(initial);

        // Functional updater mutating startTime notifies once and applies exact bounds
        useUx21Store.getState().setVpRange((prev) =>
            prev ? { startTime: prev.startTime + 3600, endTime: prev.endTime } : null,
        );
        expect(listener).toHaveBeenCalledTimes(1);
        expect(useUx21Store.getState().vpRange).toEqual({
            startTime: 1_700_003_600,
            endTime: 1_700_086_400,
        });

        unsubscribe();
    });

    it('handles 200 rapid range drag updates cleanly without recursion or loops', () => {
        const baseStart = 1_700_000_000;
        const baseEnd = 1_700_200_000;
        useUx21Store.getState().setVpRange({ startTime: baseStart, endTime: baseEnd });
        useUx21Store.getState().setDeltaRange({ startTime: baseStart, endTime: baseEnd });
        useUx21Store.getState().setTpoRange({ startTime: baseStart, endTime: baseEnd });

        const notifications = vi.fn();
        const unsubscribe = useUx21Store.subscribe(notifications);

        for (let step = 1; step <= 200; step++) {
            useUx21Store.getState().setVpRange((prev) => ({
                startTime: baseStart + step * 60,
                endTime: prev ? prev.endTime : baseEnd,
            }));
            useUx21Store.getState().setDeltaRange((prev) => ({
                startTime: baseStart + step * 60,
                endTime: prev ? prev.endTime : baseEnd,
            }));
            useUx21Store.getState().setTpoRange((prev) => ({
                startTime: baseStart + step * 60,
                endTime: prev ? prev.endTime : baseEnd,
            }));
        }

        expect(notifications).toHaveBeenCalledTimes(600);
        expect(useUx21Store.getState().vpRange).toEqual({
            startTime: baseStart + 200 * 60,
            endTime: baseEnd,
        });
        expect(useUx21Store.getState().deltaRange).toEqual({
            startTime: baseStart + 200 * 60,
            endTime: baseEnd,
        });
        expect(useUx21Store.getState().tpoRange).toEqual({
            startTime: baseStart + 200 * 60,
            endTime: baseEnd,
        });

        unsubscribe();
    });

    it('manages mutually exclusive Risk/Jev drawers, savedRiskPosition lifecycle, LuxAlgo sessions & AMT settings', () => {
        const s = useUx21Store.getState();
        s.setJevDrawerOpen(true);
        expect(useUx21Store.getState().jevDrawerOpen).toBe(true);
        expect(useUx21Store.getState().riskDrawerOpen).toBe(false);

        s.toggleRiskDrawer();
        expect(useUx21Store.getState().riskDrawerOpen).toBe(true);
        expect(useUx21Store.getState().jevDrawerOpen).toBe(false);

        const pos = {
            drawingId: 'pos-long-1',
            side: 'LONG' as const,
            entry: 66_000,
            stop: 65_200,
            target: 68_400,
            updatedAtMs: 1_795_000_000_000,
        };
        s.setSavedRiskPosition(pos);
        expect(useUx21Store.getState().savedRiskPosition?.drawingId).toBe('pos-long-1');

        const listener = vi.fn();
        const unsub = useUx21Store.subscribe(listener);
        s.setSavedRiskPosition({ ...pos, updatedAtMs: pos.updatedAtMs + 500 });
        expect(listener).not.toHaveBeenCalled(); // Equality bail-out on unchanged prices/id
        unsub();

        s.clearSavedRiskPosition();
        expect(useUx21Store.getState().savedRiskPosition).toBeNull();

        s.setAmtDeltaSettings({
            ...useUx21Store.getState().amtDeltaSettings,
            scope: 'WEEKLY',
        });
        expect(useUx21Store.getState().amtDeltaSettings.scope).toBe('WEEKLY');
    });
});

it('includes all manual profile coordinates in the persisted workspace', async () => {
    vi.stubGlobal('localStorage', {getItem:()=>null,setItem:vi.fn(),removeItem:vi.fn()});
    vi.stubGlobal('window',{localStorage:globalThis.localStorage});
    vi.resetModules();
    const {useUx21Store}=await import('./ux21-store');
    vi.unstubAllGlobals();
    const saved = {startTime:1700000000,endTime:1700086400};
    const ranges = {vpRange:saved,deltaRange:saved,tpoRange:saved};
    const {partialize,merge} = useUx21Store.persist.getOptions();
    const state = useUx21Store.getState();
    const stored = JSON.parse(JSON.stringify(partialize!({...state,...ranges})));
    expect(stored).toMatchObject(ranges);
    expect(merge!(stored,{...state,vpRange:null,deltaRange:null,tpoRange:null})).toMatchObject(ranges);
});
