/**
 * Unified Causal Replay Clock & Multi-Pane Slicer (E.04).
 *
 * Strictly causal (no look-ahead leakage), deterministic (no Date.now/Math.random),
 * immutable state transitions, and honest UNKNOWN states when observations are
 * missing, stale, or inside a recorded gap.
 */

export type UnifiedReplaySpeed = 0.5 | 1 | 2 | 4 | 10;

export const UNIFIED_REPLAY_SPEEDS: readonly UnifiedReplaySpeed[] = Object.freeze([
    0.5, 1, 2, 4, 10,
]);

export interface ReplayBookmark {
    readonly id: string;
    readonly label: string;
    readonly timestampMs: number;
    readonly note?: string;
    readonly createdAtMs: number;
}

export interface ReplayEvent {
    readonly id: string;
    readonly timestampMs: number;
    readonly kind: string;
    readonly label: string;
    readonly metadata?: Readonly<Record<string, string | number | boolean | null>>;
}

export interface UnifiedReplayClockState {
    readonly version: 1;
    readonly cursorMs: number;
    readonly minMs: number;
    readonly maxMs: number;
    readonly isPlaying: boolean;
    readonly speed: UnifiedReplaySpeed;
    readonly bookmarks: readonly ReplayBookmark[];
    readonly nextBookmarkSeq: number;
}

export interface CreateUnifiedReplayClockParams {
    readonly startMs: number;
    readonly minMs: number;
    readonly maxMs: number;
    readonly speed?: UnifiedReplaySpeed;
}

export interface AddBookmarkParams {
    readonly id?: string;
    readonly label: string;
    readonly timestampMs?: number;
    readonly note?: string;
}

export interface CausalCandleRevision {
    readonly observedAtMs: number;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    readonly volume: number;
}

export interface CausalCandleBar {
    readonly openTimeMs: number;
    readonly closeTimeMs: number;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    readonly volume: number;
    readonly revisions?: readonly CausalCandleRevision[];
}

export interface SlicedCandleBar {
    readonly openTimeMs: number;
    readonly closeTimeMs: number;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    readonly volume: number;
    readonly isClosed: boolean;
    readonly observedAtMs: number;
    readonly revisionCountObserved: number;
}

export interface CausalTradePrint {
    readonly id: string;
    readonly timestampMs: number;
    readonly price: number;
    readonly size: number;
    readonly side: 'BUY' | 'SELL';
}

export interface TimestampedFrame<T> {
    readonly observedAtMs: number;
    readonly data: T;
}

export interface MissingInterval {
    readonly startMs: number;
    readonly endMs: number;
    readonly reason?: string;
}

export interface CausalPivotCandidate {
    readonly id: string;
    readonly type: 'HIGH' | 'LOW';
    readonly price: number;
    readonly pivotTimeMs: number;
    readonly pivotBarOpenTimeMs: number;
    readonly confirmRightBars?: number;
}

export interface ConfirmedPivot {
    readonly id: string;
    readonly type: 'HIGH' | 'LOW';
    readonly price: number;
    readonly pivotTimeMs: number;
    readonly pivotBarOpenTimeMs: number;
    readonly confirmRightBars: number;
    readonly confirmedAtMs: number;
}

export type CausalPaneFrame<T> =
    | {
          readonly status: 'OBSERVED';
          readonly observedAtMs: number;
          readonly ageMs: number;
          readonly data: T;
      }
    | {
          readonly status: 'UNKNOWN';
          readonly reason: 'NO_FRAME_YET' | 'STALE_FRAME' | 'MISSING_INTERVAL';
          readonly observedAtMs: null;
          readonly ageMs: null;
          readonly data: null;
      };

export interface CausalMultiPaneDataset<TOptions = unknown, TDepth = unknown> {
    readonly candles: readonly CausalCandleBar[];
    readonly trades: readonly CausalTradePrint[];
    readonly optionsFrames: readonly TimestampedFrame<TOptions>[];
    readonly depthFrames: readonly TimestampedFrame<TDepth>[];
    readonly optionsMissingIntervals?: readonly MissingInterval[];
    readonly depthMissingIntervals?: readonly MissingInterval[];
    readonly pivots?: readonly CausalPivotCandidate[];
}

export interface SlicePanesOptions {
    readonly maxAgeMs?: number;
    readonly optionsMaxAgeMs?: number;
    readonly depthMaxAgeMs?: number;
    readonly confirmRightBars?: number;
}

export interface UnifiedPaneSlice<TOptions = unknown, TDepth = unknown> {
    readonly cursorMs: number;
    readonly candles: readonly SlicedCandleBar[];
    readonly trades: readonly CausalTradePrint[];
    readonly options: CausalPaneFrame<TOptions>;
    readonly depth: CausalPaneFrame<TDepth>;
    readonly pivots: readonly ConfirmedPivot[];
}

const DEFAULT_OPTIONS_MAX_AGE_MS = 30_000;
const DEFAULT_DEPTH_MAX_AGE_MS = 15_000;
const DEFAULT_CONFIRM_RIGHT_BARS = 2;

function assertFiniteNumber(value: unknown, label: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`${label} must be a finite number.`);
    }
    return value;
}

function assertValidSpeed(speed: unknown): UnifiedReplaySpeed {
    if (!UNIFIED_REPLAY_SPEEDS.includes(speed as UnifiedReplaySpeed)) {
        throw new Error(
            `Invalid replay speed: ${String(speed)}. Expected one of ${UNIFIED_REPLAY_SPEEDS.join(', ')}.`
        );
    }
    return speed as UnifiedReplaySpeed;
}

function clampMs(value: number, minMs: number, maxMs: number): number {
    if (value < minMs) return minMs;
    if (value > maxMs) return maxMs;
    return value;
}

function freezeBookmark(bm: ReplayBookmark): ReplayBookmark {
    if (bm.note !== undefined) {
        return Object.freeze({
            id: bm.id,
            label: bm.label,
            timestampMs: bm.timestampMs,
            note: bm.note,
            createdAtMs: bm.createdAtMs,
        });
    }
    return Object.freeze({
        id: bm.id,
        label: bm.label,
        timestampMs: bm.timestampMs,
        createdAtMs: bm.createdAtMs,
    });
}

function freezeClockState(state: UnifiedReplayClockState): UnifiedReplayClockState {
    const sortedBookmarks = [...state.bookmarks]
        .sort((a, b) => a.timestampMs - b.timestampMs || a.id.localeCompare(b.id))
        .map(freezeBookmark);

    return Object.freeze({
        version: 1,
        cursorMs: state.cursorMs,
        minMs: state.minMs,
        maxMs: state.maxMs,
        isPlaying: state.isPlaying,
        speed: state.speed,
        bookmarks: Object.freeze(sortedBookmarks),
        nextBookmarkSeq: state.nextBookmarkSeq,
    });
}

export function createUnifiedReplayClock(
    params: CreateUnifiedReplayClockParams
): UnifiedReplayClockState {
    const minMs = assertFiniteNumber(params.minMs, 'minMs');
    const maxMs = assertFiniteNumber(params.maxMs, 'maxMs');
    if (minMs > maxMs) {
        throw new Error(`Invalid clock bounds: minMs (${minMs}) > maxMs (${maxMs}).`);
    }
    const startMs = assertFiniteNumber(params.startMs, 'startMs');
    const speed = assertValidSpeed(params.speed ?? 1);

    return freezeClockState({
        version: 1,
        cursorMs: clampMs(startMs, minMs, maxMs),
        minMs,
        maxMs,
        isPlaying: false,
        speed,
        bookmarks: [],
        nextBookmarkSeq: 1,
    });
}

export function playClock(state: UnifiedReplayClockState): UnifiedReplayClockState {
    if (state.isPlaying) return state;
    return freezeClockState({ ...state, isPlaying: true });
}

export function pauseClock(state: UnifiedReplayClockState): UnifiedReplayClockState {
    if (!state.isPlaying) return state;
    return freezeClockState({ ...state, isPlaying: false });
}

export function setClockSpeed(
    state: UnifiedReplayClockState,
    speed: UnifiedReplaySpeed
): UnifiedReplayClockState {
    const validSpeed = assertValidSpeed(speed);
    if (state.speed === validSpeed) return state;
    return freezeClockState({ ...state, speed: validSpeed });
}

export function seekClock(
    state: UnifiedReplayClockState,
    targetMs: number
): UnifiedReplayClockState {
    const target = assertFiniteNumber(targetMs, 'targetMs');
    const clamped = clampMs(target, state.minMs, state.maxMs);
    if (clamped === state.cursorMs) return state;
    return freezeClockState({ ...state, cursorMs: clamped });
}

export function stepClockForward(
    state: UnifiedReplayClockState,
    stepMs: number
): UnifiedReplayClockState {
    const delta = assertFiniteNumber(stepMs, 'stepMs');
    if (delta < 0) {
        throw new Error(`stepMs must be non-negative, received ${delta}.`);
    }
    return seekClock(state, state.cursorMs + delta);
}

export function stepClockBackward(
    state: UnifiedReplayClockState,
    stepMs: number
): UnifiedReplayClockState {
    const delta = assertFiniteNumber(stepMs, 'stepMs');
    if (delta < 0) {
        throw new Error(`stepMs must be non-negative, received ${delta}.`);
    }
    return seekClock(state, state.cursorMs - delta);
}

function matchesKindFilter(kind: string, kindFilter?: string | readonly string[]): boolean {
    if (kindFilter === undefined) return true;
    if (typeof kindFilter === 'string') return kind === kindFilter;
    return kindFilter.includes(kind);
}

export function jumpToEvent(
    state: UnifiedReplayClockState,
    events: readonly ReplayEvent[],
    direction: 'NEXT' | 'PREV',
    kindFilter?: string | readonly string[]
): UnifiedReplayClockState {
    const sorted = [...events]
        .filter((ev) => matchesKindFilter(ev.kind, kindFilter))
        .filter((ev) => ev.timestampMs >= state.minMs && ev.timestampMs <= state.maxMs)
        .sort((a, b) => a.timestampMs - b.timestampMs || a.id.localeCompare(b.id));

    if (direction === 'NEXT') {
        const next = sorted.find((ev) => ev.timestampMs > state.cursorMs);
        return next ? seekClock(state, next.timestampMs) : state;
    }

    for (let i = sorted.length - 1; i >= 0; i--) {
        if (sorted[i].timestampMs < state.cursorMs) {
            return seekClock(state, sorted[i].timestampMs);
        }
    }
    return state;
}

export function jumpToEventId(
    state: UnifiedReplayClockState,
    events: readonly ReplayEvent[],
    eventId: string
): UnifiedReplayClockState {
    const match = events.find((ev) => ev.id === eventId);
    if (!match) return state;
    return seekClock(state, match.timestampMs);
}

export function addBookmark(
    state: UnifiedReplayClockState,
    params: AddBookmarkParams
): UnifiedReplayClockState {
    const trimmedLabel = params.label.trim();
    if (trimmedLabel.length === 0) {
        throw new Error('Bookmark label must be non-empty.');
    }

    const rawTimestamp = params.timestampMs ?? state.cursorMs;
    const timestampMs = clampMs(
        assertFiniteNumber(rawTimestamp, 'bookmark.timestampMs'),
        state.minMs,
        state.maxMs
    );

    const existingIds = new Set(state.bookmarks.map((bm) => bm.id));
    let seq = state.nextBookmarkSeq;
    let id: string;

    if (params.id !== undefined) {
        const trimmedId = params.id.trim();
        if (trimmedId.length === 0) {
            throw new Error('Bookmark id must be non-empty when provided.');
        }
        if (existingIds.has(trimmedId)) {
            throw new Error(`Bookmark id already exists: ${trimmedId}`);
        }
        id = trimmedId;
    } else {
        while (existingIds.has(`bm-${seq}`)) {
            seq++;
        }
        id = `bm-${seq}`;
        seq++;
    }

    const trimmedNote = params.note !== undefined ? params.note.trim() : undefined;
    const bookmark: ReplayBookmark =
        trimmedNote !== undefined && trimmedNote.length > 0
            ? {
                  id,
                  label: trimmedLabel,
                  timestampMs,
                  note: trimmedNote,
                  createdAtMs: state.cursorMs,
              }
            : {
                  id,
                  label: trimmedLabel,
                  timestampMs,
                  createdAtMs: state.cursorMs,
              };

    return freezeClockState({
        ...state,
        bookmarks: [...state.bookmarks, bookmark],
        nextBookmarkSeq: seq,
    });
}

export function removeBookmark(
    state: UnifiedReplayClockState,
    id: string
): UnifiedReplayClockState {
    const filtered = state.bookmarks.filter((bm) => bm.id !== id);
    if (filtered.length === state.bookmarks.length) return state;
    return freezeClockState({ ...state, bookmarks: filtered });
}

export function jumpToBookmark(
    state: UnifiedReplayClockState,
    id: string
): UnifiedReplayClockState {
    const bm = state.bookmarks.find((item) => item.id === id);
    if (!bm) return state;
    return seekClock(state, bm.timestampMs);
}

export function serializeUnifiedReplayClock(state: UnifiedReplayClockState): string {
    const orderedBookmarks = [...state.bookmarks]
        .sort((a, b) => a.timestampMs - b.timestampMs || a.id.localeCompare(b.id))
        .map((bm) =>
            bm.note !== undefined
                ? {
                      id: bm.id,
                      label: bm.label,
                      timestampMs: bm.timestampMs,
                      note: bm.note,
                      createdAtMs: bm.createdAtMs,
                  }
                : {
                      id: bm.id,
                      label: bm.label,
                      timestampMs: bm.timestampMs,
                      createdAtMs: bm.createdAtMs,
                  }
        );

    return JSON.stringify({
        version: 1,
        cursorMs: state.cursorMs,
        minMs: state.minMs,
        maxMs: state.maxMs,
        isPlaying: state.isPlaying,
        speed: state.speed,
        bookmarks: orderedBookmarks,
        nextBookmarkSeq: state.nextBookmarkSeq,
    });
}

export function deserializeUnifiedReplayClock(json: string): UnifiedReplayClockState {
    if (typeof json !== 'string' || json.trim().length === 0) {
        throw new Error('Cannot deserialize empty unified replay clock payload.');
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(json);
    } catch (err) {
        throw new Error(`Invalid unified replay clock JSON: ${err instanceof Error ? err.message : String(err)}`);
    }

    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Unified replay clock payload must be a JSON object.');
    }

    const record = parsed as Record<string, unknown>;
    if (record.version !== 1) {
        throw new Error(`Unsupported unified replay clock version: ${String(record.version)}.`);
    }

    const minMs = assertFiniteNumber(record.minMs, 'minMs');
    const maxMs = assertFiniteNumber(record.maxMs, 'maxMs');
    if (minMs > maxMs) {
        throw new Error(`Invalid deserialized clock bounds: minMs (${minMs}) > maxMs (${maxMs}).`);
    }

    const cursorMs = assertFiniteNumber(record.cursorMs, 'cursorMs');
    if (cursorMs < minMs || cursorMs > maxMs) {
        throw new Error(`Deserialized cursorMs (${cursorMs}) is outside [${minMs}, ${maxMs}].`);
    }

    if (typeof record.isPlaying !== 'boolean') {
        throw new Error('isPlaying must be a boolean.');
    }

    const speed = assertValidSpeed(record.speed);

    const nextBookmarkSeq = assertFiniteNumber(record.nextBookmarkSeq, 'nextBookmarkSeq');
    if (!Number.isInteger(nextBookmarkSeq) || nextBookmarkSeq < 1) {
        throw new Error('nextBookmarkSeq must be a positive integer.');
    }

    if (!Array.isArray(record.bookmarks)) {
        throw new Error('bookmarks must be an array.');
    }

    const seenIds = new Set<string>();
    const bookmarks: ReplayBookmark[] = [];
    for (const rawItem of record.bookmarks) {
        if (rawItem === null || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
            throw new Error('Each bookmark must be an object.');
        }
        const item = rawItem as Record<string, unknown>;
        if (typeof item.id !== 'string' || item.id.trim().length === 0) {
            throw new Error('Bookmark id must be a non-empty string.');
        }
        if (seenIds.has(item.id)) {
            throw new Error(`Duplicate bookmark id in serialized payload: ${item.id}`);
        }
        seenIds.add(item.id);

        if (typeof item.label !== 'string' || item.label.trim().length === 0) {
            throw new Error('Bookmark label must be a non-empty string.');
        }

        const timestampMs = assertFiniteNumber(item.timestampMs, `bookmark[${item.id}].timestampMs`);
        if (timestampMs < minMs || timestampMs > maxMs) {
            throw new Error(
                `Bookmark ${item.id} timestampMs (${timestampMs}) is outside [${minMs}, ${maxMs}].`
            );
        }

        const createdAtMs = assertFiniteNumber(item.createdAtMs, `bookmark[${item.id}].createdAtMs`);
        if (item.note !== undefined && typeof item.note !== 'string') {
            throw new Error(`Bookmark ${item.id} note must be a string when present.`);
        }

        bookmarks.push({
            id: item.id,
            label: item.label,
            timestampMs,
            note: item.note,
            createdAtMs,
        });
    }

    return freezeClockState({
        version: 1,
        cursorMs,
        minMs,
        maxMs,
        isPlaying: record.isPlaying,
        speed,
        bookmarks,
        nextBookmarkSeq,
    });
}

function isInsideMissingInterval(
    timestampMs: number,
    intervals: readonly MissingInterval[] | undefined
): boolean {
    if (!intervals || intervals.length === 0) return false;
    for (const interval of intervals) {
        if (timestampMs >= interval.startMs && timestampMs <= interval.endMs) {
            return true;
        }
    }
    return false;
}

function sliceTimestampedFrame<T>(
    frames: readonly TimestampedFrame<T>[],
    cursorMs: number,
    maxAgeMs: number,
    missingIntervals: readonly MissingInterval[] | undefined
): CausalPaneFrame<T> {
    if (isInsideMissingInterval(cursorMs, missingIntervals)) {
        return Object.freeze({
            status: 'UNKNOWN',
            reason: 'MISSING_INTERVAL',
            observedAtMs: null,
            ageMs: null,
            data: null,
        });
    }

    let latest: TimestampedFrame<T> | null = null;
    for (const frame of frames) {
        if (frame.observedAtMs > cursorMs) continue;
        if (isInsideMissingInterval(frame.observedAtMs, missingIntervals)) continue;
        if (latest === null || frame.observedAtMs >= latest.observedAtMs) {
            latest = frame;
        }
    }

    if (latest === null) {
        return Object.freeze({
            status: 'UNKNOWN',
            reason: 'NO_FRAME_YET',
            observedAtMs: null,
            ageMs: null,
            data: null,
        });
    }

    const ageMs = cursorMs - latest.observedAtMs;
    if (ageMs > maxAgeMs) {
        return Object.freeze({
            status: 'UNKNOWN',
            reason: 'STALE_FRAME',
            observedAtMs: null,
            ageMs: null,
            data: null,
        });
    }

    return Object.freeze({
        status: 'OBSERVED',
        observedAtMs: latest.observedAtMs,
        ageMs,
        data: latest.data,
    });
}

function sliceCandlesCausally(
    candles: readonly CausalCandleBar[],
    visibleTrades: readonly CausalTradePrint[],
    cursorMs: number
): readonly SlicedCandleBar[] {
    const sortedCandles = [...candles].sort((a, b) => a.openTimeMs - b.openTimeMs);
    const result: SlicedCandleBar[] = [];

    for (const bar of sortedCandles) {
        // Strictly hide future bars.
        if (bar.openTimeMs > cursorMs) continue;

        const isClosed = bar.closeTimeMs <= cursorMs;

        if (bar.revisions && bar.revisions.length > 0) {
            // Only revisions observed at or before cursorMs may ever be exposed.
            const observedRevisions = bar.revisions
                .map((rev, index) => ({ rev, index }))
                .filter(({ rev }) => rev.observedAtMs <= cursorMs)
                .sort((a, b) => a.rev.observedAtMs - b.rev.observedAtMs || a.index - b.index);

            if (observedRevisions.length === 0) {
                // First observation is strictly in the future; hide completely.
                continue;
            }

            const latest = observedRevisions[observedRevisions.length - 1].rev;
            result.push(
                Object.freeze({
                    openTimeMs: bar.openTimeMs,
                    closeTimeMs: bar.closeTimeMs,
                    open: latest.open,
                    high: latest.high,
                    low: latest.low,
                    close: latest.close,
                    volume: latest.volume,
                    isClosed,
                    observedAtMs: latest.observedAtMs,
                    revisionCountObserved: observedRevisions.length,
                })
            );
            continue;
        }

        if (isClosed) {
            result.push(
                Object.freeze({
                    openTimeMs: bar.openTimeMs,
                    closeTimeMs: bar.closeTimeMs,
                    open: bar.open,
                    high: bar.high,
                    low: bar.low,
                    close: bar.close,
                    volume: bar.volume,
                    isClosed: true,
                    observedAtMs: bar.closeTimeMs,
                    revisionCountObserved: 0,
                })
            );
            continue;
        }

        // Unclosed bar without explicit revisions: reconstruct solely from causal
        // trades observed in [bar.openTimeMs, cursorMs]. Never expose future OHLCV.
        let high = bar.open;
        let low = bar.open;
        let close = bar.open;
        let volume = 0;
        let observedAtMs = bar.openTimeMs;

        for (const trade of visibleTrades) {
            if (trade.timestampMs < bar.openTimeMs || trade.timestampMs > cursorMs) continue;
            if (trade.price > high) high = trade.price;
            if (trade.price < low) low = trade.price;
            close = trade.price;
            volume += trade.size;
            if (trade.timestampMs > observedAtMs) {
                observedAtMs = trade.timestampMs;
            }
        }

        result.push(
            Object.freeze({
                openTimeMs: bar.openTimeMs,
                closeTimeMs: bar.closeTimeMs,
                open: bar.open,
                high,
                low,
                close,
                volume,
                isClosed: false,
                observedAtMs,
                revisionCountObserved: 0,
            })
        );
    }

    return Object.freeze(result);
}

function sliceConfirmedPivots(
    candidates: readonly CausalPivotCandidate[] | undefined,
    slicedCandles: readonly SlicedCandleBar[],
    defaultConfirmRightBars: number
): readonly ConfirmedPivot[] {
    if (!candidates || candidates.length === 0) return Object.freeze([]);

    const closedBars = slicedCandles.filter((c) => c.isClosed);
    const closedByOpenTime = new Map<number, SlicedCandleBar>();
    for (const bar of closedBars) {
        closedByOpenTime.set(bar.openTimeMs, bar);
    }

    const confirmed: ConfirmedPivot[] = [];
    for (const candidate of candidates) {
        const pivotBar = closedByOpenTime.get(candidate.pivotBarOpenTimeMs);
        if (!pivotBar) continue;

        const requiredRight = candidate.confirmRightBars ?? defaultConfirmRightBars;
        if (!Number.isInteger(requiredRight) || requiredRight < 1) {
            throw new Error(
                `confirmRightBars must be a positive integer, received ${requiredRight}.`
            );
        }

        const rightClosedBars = closedBars.filter(
            (bar) => bar.openTimeMs > candidate.pivotBarOpenTimeMs
        );
        if (rightClosedBars.length < requiredRight) continue;

        const confirmingBar = rightClosedBars[requiredRight - 1];
        confirmed.push(
            Object.freeze({
                id: candidate.id,
                type: candidate.type,
                price: candidate.price,
                pivotTimeMs: candidate.pivotTimeMs,
                pivotBarOpenTimeMs: candidate.pivotBarOpenTimeMs,
                confirmRightBars: requiredRight,
                confirmedAtMs: confirmingBar.closeTimeMs,
            })
        );
    }

    confirmed.sort((a, b) => a.confirmedAtMs - b.confirmedAtMs || a.id.localeCompare(b.id));
    return Object.freeze(confirmed);
}

/**
 * Pure causal pivot detector over already-sliced candles.
 * Only inspects closed bars and emits a pivot strictly after `rightBars`
 * subsequent bars have closed.
 */
export function detectCausalPivots(
    slicedCandles: readonly SlicedCandleBar[],
    params: { readonly leftBars?: number; readonly rightBars?: number } = {}
): readonly ConfirmedPivot[] {
    const leftBars = params.leftBars ?? 2;
    const rightBars = params.rightBars ?? DEFAULT_CONFIRM_RIGHT_BARS;
    if (!Number.isInteger(leftBars) || leftBars < 1) {
        throw new Error(`leftBars must be a positive integer, received ${leftBars}.`);
    }
    if (!Number.isInteger(rightBars) || rightBars < 1) {
        throw new Error(`rightBars must be a positive integer, received ${rightBars}.`);
    }

    const closed = [...slicedCandles]
        .filter((bar) => bar.isClosed)
        .sort((a, b) => a.openTimeMs - b.openTimeMs);

    const pivots: ConfirmedPivot[] = [];
    for (let i = leftBars; i + rightBars < closed.length; i++) {
        const center = closed[i];
        const confirmingBar = closed[i + rightBars];

        let isHigh = true;
        let isLow = true;

        for (let j = i - leftBars; j <= i + rightBars; j++) {
            if (j === i) continue;
            if (closed[j].high >= center.high) isHigh = false;
            if (closed[j].low <= center.low) isLow = false;
        }

        if (isHigh) {
            pivots.push(
                Object.freeze({
                    id: `pivot-high-${center.openTimeMs}`,
                    type: 'HIGH',
                    price: center.high,
                    pivotTimeMs: center.closeTimeMs,
                    pivotBarOpenTimeMs: center.openTimeMs,
                    confirmRightBars: rightBars,
                    confirmedAtMs: confirmingBar.closeTimeMs,
                })
            );
        }
        if (isLow) {
            pivots.push(
                Object.freeze({
                    id: `pivot-low-${center.openTimeMs}`,
                    type: 'LOW',
                    price: center.low,
                    pivotTimeMs: center.closeTimeMs,
                    pivotBarOpenTimeMs: center.openTimeMs,
                    confirmRightBars: rightBars,
                    confirmedAtMs: confirmingBar.closeTimeMs,
                })
            );
        }
    }

    return Object.freeze(pivots);
}

/**
 * Slices candles, trades, options, depth, and pivots strictly causally as of `cursorMs`.
 * Never reads future bars, future candle revisions, future trades, future options/depth
 * frames, or unconfirmed pivots.
 */
export function slicePanesCausally<TOptions = unknown, TDepth = unknown>(
    dataset: CausalMultiPaneDataset<TOptions, TDepth>,
    cursorMs: number,
    options: SlicePanesOptions = {}
): UnifiedPaneSlice<TOptions, TDepth> {
    const cursor = assertFiniteNumber(cursorMs, 'cursorMs');
    const optionsMaxAgeMs = assertFiniteNumber(
        options.optionsMaxAgeMs ?? options.maxAgeMs ?? DEFAULT_OPTIONS_MAX_AGE_MS,
        'optionsMaxAgeMs'
    );
    const depthMaxAgeMs = assertFiniteNumber(
        options.depthMaxAgeMs ?? options.maxAgeMs ?? DEFAULT_DEPTH_MAX_AGE_MS,
        'depthMaxAgeMs'
    );
    const confirmRightBars = options.confirmRightBars ?? DEFAULT_CONFIRM_RIGHT_BARS;

    if (optionsMaxAgeMs < 0) {
        throw new Error(`optionsMaxAgeMs must be non-negative, received ${optionsMaxAgeMs}.`);
    }
    if (depthMaxAgeMs < 0) {
        throw new Error(`depthMaxAgeMs must be non-negative, received ${depthMaxAgeMs}.`);
    }
    if (!Number.isInteger(confirmRightBars) || confirmRightBars < 1) {
        throw new Error(
            `confirmRightBars must be a positive integer, received ${confirmRightBars}.`
        );
    }

    const visibleTrades = Object.freeze(
        [...dataset.trades]
            .filter((trade) => trade.timestampMs <= cursor)
            .sort((a, b) => a.timestampMs - b.timestampMs || a.id.localeCompare(b.id))
            .map((trade) => Object.freeze({ ...trade }))
    );

    const visibleCandles = sliceCandlesCausally(dataset.candles, visibleTrades, cursor);
    const optionsFrame = sliceTimestampedFrame(
        dataset.optionsFrames,
        cursor,
        optionsMaxAgeMs,
        dataset.optionsMissingIntervals
    );
    const depthFrame = sliceTimestampedFrame(
        dataset.depthFrames,
        cursor,
        depthMaxAgeMs,
        dataset.depthMissingIntervals
    );
    const confirmedPivots = sliceConfirmedPivots(
        dataset.pivots,
        visibleCandles,
        confirmRightBars
    );

    return Object.freeze({
        cursorMs: cursor,
        candles: visibleCandles,
        trades: visibleTrades,
        options: optionsFrame,
        depth: depthFrame,
        pivots: confirmedPivots,
    });
}
