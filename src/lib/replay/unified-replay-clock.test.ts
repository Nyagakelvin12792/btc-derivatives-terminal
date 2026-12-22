import { describe, expect, it } from 'vitest';
import {
    addBookmark,
    createUnifiedReplayClock,
    deserializeUnifiedReplayClock,
    detectCausalPivots,
    jumpToBookmark,
    jumpToEvent,
    jumpToEventId,
    pauseClock,
    playClock,
    removeBookmark,
    seekClock,
    serializeUnifiedReplayClock,
    setClockSpeed,
    slicePanesCausally,
    stepClockBackward,
    stepClockForward,
    type CausalMultiPaneDataset,
    type ReplayEvent,
} from './unified-replay-clock';

interface MockOptionsFrame {
    readonly atmIv: number;
    readonly netGammaUsd: number;
}

interface MockDepthFrame {
    readonly bestBid: number;
    readonly bestAsk: number;
    readonly bidDepth: number;
    readonly askDepth: number;
}

const BASE_MS = 1_700_000_000_000;
const MIN_MS = BASE_MS;
const MAX_MS = BASE_MS + 300_000;

function buildSampleDataset(): CausalMultiPaneDataset<MockOptionsFrame, MockDepthFrame> {
    return {
        candles: [
            {
                openTimeMs: BASE_MS,
                closeTimeMs: BASE_MS + 60_000,
                open: 90_000,
                high: 90_200,
                low: 89_900,
                close: 90_100,
                volume: 100,
            },
            {
                openTimeMs: BASE_MS + 60_000,
                closeTimeMs: BASE_MS + 120_000,
                open: 90_100,
                high: 90_800, // peak bar (candidate high pivot)
                low: 90_050,
                close: 90_400,
                volume: 240,
            },
            {
                openTimeMs: BASE_MS + 120_000,
                closeTimeMs: BASE_MS + 180_000,
                open: 90_400,
                high: 90_500,
                low: 90_000,
                close: 90_050,
                volume: 180,
                revisions: [
                    {
                        observedAtMs: BASE_MS + 130_000,
                        open: 90_400,
                        high: 90_460,
                        low: 90_320,
                        close: 90_350,
                        volume: 42,
                    },
                    {
                        observedAtMs: BASE_MS + 150_000,
                        open: 90_400,
                        high: 90_500,
                        low: 90_210,
                        close: 90_220,
                        volume: 95,
                    },
                    {
                        observedAtMs: BASE_MS + 180_000,
                        open: 90_400,
                        high: 90_500,
                        low: 90_000,
                        close: 90_050,
                        volume: 180,
                    },
                ],
            },
            {
                openTimeMs: BASE_MS + 180_000,
                closeTimeMs: BASE_MS + 240_000,
                open: 90_050,
                high: 90_120,
                low: 89_800,
                close: 89_900,
                volume: 150,
            },
            {
                openTimeMs: BASE_MS + 240_000,
                closeTimeMs: BASE_MS + 300_000,
                open: 89_900,
                high: 90_000,
                low: 89_700,
                close: 89_950,
                volume: 110,
                revisions: [
                    {
                        // First revision strictly in the future relative to 240_000
                        observedAtMs: BASE_MS + 245_000,
                        open: 89_900,
                        high: 90_000,
                        low: 89_700,
                        close: 89_950,
                        volume: 110,
                    },
                ],
            },
        ],
        trades: [
            { id: 't1', timestampMs: BASE_MS + 20_000, price: 90_080, size: 1.2, side: 'BUY' },
            { id: 't2', timestampMs: BASE_MS + 75_000, price: 90_250, size: 2.0, side: 'BUY' },
            { id: 't3', timestampMs: BASE_MS + 90_000, price: 90_600, size: 3.5, side: 'BUY' },
            { id: 't4', timestampMs: BASE_MS + 110_000, price: 90_800, size: 1.5, side: 'SELL' },
            { id: 't5', timestampMs: BASE_MS + 140_000, price: 90_310, size: 0.8, side: 'SELL' },
            { id: 't6', timestampMs: BASE_MS + 200_000, price: 89_950, size: 1.1, side: 'SELL' },
        ],
        optionsFrames: [
            { observedAtMs: BASE_MS + 50_000, data: { atmIv: 0.52, netGammaUsd: -1_200_000 } },
            { observedAtMs: BASE_MS + 170_000, data: { atmIv: 0.55, netGammaUsd: -2_100_000 } },
            { observedAtMs: BASE_MS + 250_000, data: { atmIv: 0.51, netGammaUsd: -900_000 } },
        ],
        depthFrames: [
            {
                observedAtMs: BASE_MS + 55_000,
                data: { bestBid: 90_090, bestAsk: 90_091, bidDepth: 48, askDepth: 41 },
            },
            {
                observedAtMs: BASE_MS + 175_000,
                data: { bestBid: 90_060, bestAsk: 90_062, bidDepth: 32, askDepth: 66 },
            },
        ],
        optionsMissingIntervals: [
            { startMs: BASE_MS + 190_000, endMs: BASE_MS + 210_000, reason: 'feed_disconnect' },
        ],
        depthMissingIntervals: [
            { startMs: BASE_MS + 190_000, endMs: BASE_MS + 210_000, reason: 'l2_gap' },
        ],
        pivots: [
            {
                id: 'piv-high-1',
                type: 'HIGH',
                price: 90_800,
                pivotTimeMs: BASE_MS + 120_000,
                pivotBarOpenTimeMs: BASE_MS + 60_000,
                confirmRightBars: 2,
            },
        ],
    };
}

describe('unified-replay-clock (E.04)', () => {
    it('supports immutable play, pause, speed, step, and seek transitions with clamping', () => {
        const s0 = createUnifiedReplayClock({
            startMs: BASE_MS + 10_000,
            minMs: MIN_MS,
            maxMs: MAX_MS,
        });

        expect(s0.isPlaying).toBe(false);
        expect(s0.speed).toBe(1);
        expect(s0.cursorMs).toBe(BASE_MS + 10_000);
        expect(Object.isFrozen(s0)).toBe(true);

        const s1 = playClock(s0);
        expect(s1.isPlaying).toBe(true);
        expect(s0.isPlaying).toBe(false);

        const s2 = setClockSpeed(s1, 4);
        expect(s2.speed).toBe(4);
        expect(s1.speed).toBe(1);

        const s3 = stepClockForward(s2, 500_000);
        expect(s3.cursorMs).toBe(MAX_MS);

        const s4 = stepClockBackward(s3, 900_000);
        expect(s4.cursorMs).toBe(MIN_MS);

        const s5 = pauseClock(seekClock(s4, BASE_MS + 120_000));
        expect(s5.isPlaying).toBe(false);
        expect(s5.cursorMs).toBe(BASE_MS + 120_000);

        expect(() => setClockSpeed(s0, 3 as never)).toThrow(/Invalid replay speed/);
        expect(() => stepClockForward(s0, -1)).toThrow(/non-negative/);
        expect(() => stepClockBackward(s0, -5)).toThrow(/non-negative/);
    });

    it('jumps deterministically to NEXT/PREV events with kind filtering and by eventId', () => {
        const events: ReplayEvent[] = [
            { id: 'e3', timestampMs: BASE_MS + 180_000, kind: 'SETUP', label: 'Breakout' },
            { id: 'e1', timestampMs: BASE_MS + 60_000, kind: 'LIQUIDATION', label: 'Liq Spike' },
            { id: 'e2', timestampMs: BASE_MS + 120_000, kind: 'SETUP', label: 'Sweep' },
            { id: 'e4', timestampMs: BASE_MS + 240_000, kind: 'FUNDING', label: 'Funding print' },
            { id: 'e-out', timestampMs: MAX_MS + 50_000, kind: 'SETUP', label: 'Out of bounds' },
        ];

        let state = createUnifiedReplayClock({ startMs: MIN_MS, minMs: MIN_MS, maxMs: MAX_MS });
        state = jumpToEvent(state, events, 'NEXT', 'SETUP');
        expect(state.cursorMs).toBe(BASE_MS + 120_000);

        state = jumpToEvent(state, events, 'NEXT', ['SETUP', 'FUNDING']);
        expect(state.cursorMs).toBe(BASE_MS + 180_000);

        // No SETUP past 180_000 inside bounds -> stays at 180_000
        const unchanged = jumpToEvent(state, events, 'NEXT', 'SETUP');
        expect(unchanged).toBe(state);

        state = jumpToEvent(state, events, 'PREV');
        expect(state.cursorMs).toBe(BASE_MS + 120_000);

        state = jumpToEvent(state, events, 'PREV', 'LIQUIDATION');
        expect(state.cursorMs).toBe(BASE_MS + 60_000);

        state = jumpToEventId(state, events, 'e4');
        expect(state.cursorMs).toBe(BASE_MS + 240_000);

        const missingJump = jumpToEventId(state, events, 'does-not-exist');
        expect(missingJump).toBe(state);
    });

    it('manages deterministic bookmarks and round-trips cleanly through JSON serialization', () => {
        let state = createUnifiedReplayClock({
            startMs: BASE_MS + 60_000,
            minMs: MIN_MS,
            maxMs: MAX_MS,
            speed: 2,
        });

        state = addBookmark(state, { label: 'First Sweep', note: 'Absorption at 90k' });
        state = stepClockForward(state, 90_000);
        state = addBookmark(state, {
            id: 'bm-custom',
            label: 'Earlier Anchor',
            timestampMs: BASE_MS + 30_000,
        });
        state = playClock(state);

        // Sorted ascending by timestampMs
        expect(state.bookmarks.map((b) => b.id)).toEqual(['bm-custom', 'bm-1']);
        expect(state.bookmarks[1].createdAtMs).toBe(BASE_MS + 60_000);

        expect(() =>
            addBookmark(state, { id: 'bm-custom', label: 'Duplicate' })
        ).toThrow(/already exists/);

        const json = serializeUnifiedReplayClock(state);
        const restored = deserializeUnifiedReplayClock(json);
        expect(restored).toEqual(state);
        expect(Object.isFrozen(restored)).toBe(true);
        expect(Object.isFrozen(restored.bookmarks)).toBe(true);

        const jumped = jumpToBookmark(restored, 'bm-custom');
        expect(jumped.cursorMs).toBe(BASE_MS + 30_000);

        const removed = removeBookmark(jumped, 'bm-1');
        expect(removed.bookmarks).toHaveLength(1);
        expect(removed.bookmarks[0].id).toBe('bm-custom');

        expect(() => deserializeUnifiedReplayClock('not-json')).toThrow(/Invalid unified replay clock JSON/);
        expect(() =>
            deserializeUnifiedReplayClock(JSON.stringify({ version: 2 }))
        ).toThrow(/Unsupported unified replay clock version/);
    });

    it('matches a frozen live sample identically at cursorMs without look-ahead', () => {
        const dataset = buildSampleDataset();
        const frozenCursorMs = BASE_MS + 180_000;
        const slice = slicePanesCausally(dataset, frozenCursorMs, {
            optionsMaxAgeMs: 30_000,
            depthMaxAgeMs: 15_000,
            confirmRightBars: 2,
        });

        // Frozen live snapshot at t = BASE_MS + 180_000:
        // Bars 0, 1, 2 are closed; bar 3 just opened at 180_000 with no trades yet; bar 4 is hidden.
        expect(slice.candles.map((c) => ({ open: c.open, high: c.high, low: c.low, close: c.close, isClosed: c.isClosed }))).toEqual([
            { open: 90_000, high: 90_200, low: 89_900, close: 90_100, isClosed: true },
            { open: 90_100, high: 90_800, low: 90_050, close: 90_400, isClosed: true },
            { open: 90_400, high: 90_500, low: 90_000, close: 90_050, isClosed: true },
            { open: 90_050, high: 90_050, low: 90_050, close: 90_050, isClosed: false },
        ]);
        expect(slice.trades.map((t) => t.id)).toEqual(['t1', 't2', 't3', 't4', 't5']);
        expect(slice.options).toEqual({
            status: 'OBSERVED',
            observedAtMs: BASE_MS + 170_000,
            ageMs: 10_000,
            data: { atmIv: 0.55, netGammaUsd: -2_100_000 },
        });
        expect(slice.depth).toEqual({
            status: 'OBSERVED',
            observedAtMs: BASE_MS + 175_000,
            ageMs: 5_000,
            data: { bestBid: 90_060, bestAsk: 90_062, bidDepth: 32, askDepth: 66 },
        });
        // Only 1 right bar closed after bar 1 at 180_000, so 2-right-bar pivot stays hidden.
        expect(slice.pivots).toEqual([]);
    });

    it('hides future candle prices, future revisions, and bars whose first revision is in the future', () => {
        const dataset = buildSampleDataset();

        // Mid-way through bar 1 (no revisions): final high 90_800 and close 90_400 MUST NOT leak.
        const midBar1 = slicePanesCausally(dataset, BASE_MS + 80_000);
        const bar1 = midBar1.candles[1];
        expect(bar1.isClosed).toBe(false);
        expect(bar1.open).toBe(90_100);
        expect(bar1.high).toBe(90_250);
        expect(bar1.low).toBe(90_100);
        expect(bar1.close).toBe(90_250);
        expect(bar1.volume).toBe(2.0);
        expect(midBar1.candles).toHaveLength(2);

        // Mid-way through bar 2 (has revisions): only revision at 130_000 is visible at 140_000.
        const midBar2Early = slicePanesCausally(dataset, BASE_MS + 140_000);
        const bar2Early = midBar2Early.candles[2];
        expect(bar2Early.isClosed).toBe(false);
        expect(bar2Early.high).toBe(90_460);
        expect(bar2Early.low).toBe(90_320);
        expect(bar2Early.close).toBe(90_350);
        expect(bar2Early.volume).toBe(42);
        expect(bar2Early.revisionCountObserved).toBe(1);

        // At 160_000, second revision (150_000) is visible, third (180_000) is still hidden.
        const midBar2Late = slicePanesCausally(dataset, BASE_MS + 160_000);
        const bar2Late = midBar2Late.candles[2];
        expect(bar2Late.close).toBe(90_220);
        expect(bar2Late.volume).toBe(95);
        expect(bar2Late.revisionCountObserved).toBe(2);

        // At 240_000, bar 4 has openTimeMs === 240_000 but its first revision is at 245_000 -> hidden.
        const beforeFirstRev = slicePanesCausally(dataset, BASE_MS + 240_000);
        expect(beforeFirstRev.candles.find((c) => c.openTimeMs === BASE_MS + 240_000)).toBeUndefined();

        const afterFirstRev = slicePanesCausally(dataset, BASE_MS + 245_000);
        expect(afterFirstRev.candles.find((c) => c.openTimeMs === BASE_MS + 240_000)).toBeDefined();
    });

    it('hides unconfirmed pivots until confirmRightBars closed bars exist <= cursorMs', () => {
        const dataset = buildSampleDataset();

        const at180 = slicePanesCausally(dataset, BASE_MS + 180_000, { confirmRightBars: 2 });
        expect(at180.pivots).toEqual([]);
        expect(detectCausalPivots(at180.candles, { leftBars: 1, rightBars: 2 })).toEqual([]);

        // At 239_999, bar 3 is still unclosed -> still unconfirmed!
        const at239 = slicePanesCausally(dataset, BASE_MS + 239_999, { confirmRightBars: 2 });
        expect(at239.pivots).toEqual([]);
        expect(detectCausalPivots(at239.candles, { leftBars: 1, rightBars: 2 })).toEqual([]);

        // At 240_000, bars 2 and 3 are both closed -> confirmed with confirmedAtMs = 240_000!
        const at240 = slicePanesCausally(dataset, BASE_MS + 240_000, { confirmRightBars: 2 });
        expect(at240.pivots).toEqual([
            {
                id: 'piv-high-1',
                type: 'HIGH',
                price: 90_800,
                pivotTimeMs: BASE_MS + 120_000,
                pivotBarOpenTimeMs: BASE_MS + 60_000,
                confirmRightBars: 2,
                confirmedAtMs: BASE_MS + 240_000,
            },
        ]);

        const detected = detectCausalPivots(at240.candles, { leftBars: 1, rightBars: 2 });
        expect(detected).toHaveLength(1);
        expect(detected[0].type).toBe('HIGH');
        expect(detected[0].price).toBe(90_800);
        expect(detected[0].confirmedAtMs).toBe(BASE_MS + 240_000);
    });

    it('returns UNKNOWN for options and depth when missing, stale, or inside a missing interval', () => {
        const dataset = buildSampleDataset();

        // Before first options/depth frames (no future backfill).
        const early = slicePanesCausally(dataset, BASE_MS + 10_000);
        expect(early.options).toEqual({
            status: 'UNKNOWN',
            reason: 'NO_FRAME_YET',
            observedAtMs: null,
            ageMs: null,
            data: null,
        });
        expect(early.depth).toEqual({
            status: 'UNKNOWN',
            reason: 'NO_FRAME_YET',
            observedAtMs: null,
            ageMs: null,
            data: null,
        });

        // Stale frames past maxAgeMs.
        const stale = slicePanesCausally(dataset, BASE_MS + 100_000, {
            optionsMaxAgeMs: 30_000,
            depthMaxAgeMs: 15_000,
        });
        expect(stale.options.status).toBe('UNKNOWN');
        expect(stale.options.status === 'UNKNOWN' && stale.options.reason).toBe('STALE_FRAME');
        expect(stale.depth.status).toBe('UNKNOWN');
        expect(stale.depth.status === 'UNKNOWN' && stale.depth.reason).toBe('STALE_FRAME');

        // Inside explicit missing interval.
        const gap = slicePanesCausally(dataset, BASE_MS + 200_000, {
            optionsMaxAgeMs: 60_000,
            depthMaxAgeMs: 60_000,
        });
        expect(gap.options).toEqual({
            status: 'UNKNOWN',
            reason: 'MISSING_INTERVAL',
            observedAtMs: null,
            ageMs: null,
            data: null,
        });
        expect(gap.depth).toEqual({
            status: 'UNKNOWN',
            reason: 'MISSING_INTERVAL',
            observedAtMs: null,
            ageMs: null,
            data: null,
        });
    });
});
