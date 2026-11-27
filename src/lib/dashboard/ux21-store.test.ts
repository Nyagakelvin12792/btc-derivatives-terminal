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
});
