import { describe, expect, it } from 'vitest';
import {
    OBSERVATION_KINDS,
    ObservationRecorder,
    buildScopeKey,
    createRecorderState,
    exportJsonl,
    importJsonl,
    ingestObservation,
    recordMissingInterval,
    type FeedQuality,
    type JsonObject,
    type ObservationKind,
    type ObservationRecord,
} from './observation-recorder';

function makeRecord(
    overrides: Partial<ObservationRecord> & { id: string; kind: ObservationKind; exchangeTimeMs: number },
): ObservationRecord {
    return {
        receiptTimeMs: overrides.exchangeTimeMs + 12,
        venue: 'BINANCE_PERP',
        expiryScope: 'PERP',
        timeframe: '1m',
        settingsSnapshot: {
            wallThresholdUsd: 5_000_000,
            atrPeriod: 14,
            nested: { mode: 'STRICT', flags: ['A', 'B'] },
        },
        originalWalls: [
            { side: 'BID', price: 88_000, sizeUsd: 6_500_000, tags: ['PERSISTENT'] },
            { side: 'ASK', price: 90_500, sizeUsd: 7_200_000, tags: ['CALL_WALL'] },
        ],
        featureVersion: 'e2.v1',
        feedQuality: 'LIVE',
        payload: { price: 89_100, note: 'baseline' },
        ...overrides,
    };
}

describe('observation-recorder (E.02)', () => {
    it('accepts all 7 observation kinds and tracks each kind in its own scope', () => {
        const expectedKinds: readonly ObservationKind[] = [
            'CANDLE',
            'TRADE',
            'BOOK_CHANGE',
            'OPTIONS',
            'SKEW',
            'DRIFT',
            'SETUP_TRANSITION',
        ];
        expect(OBSERVATION_KINDS).toEqual(expectedKinds);

        const payloads: Record<ObservationKind, JsonObject> = {
            CANDLE: { open: 89_000, high: 89_200, low: 88_950, close: 89_150, volume: 42.5 },
            TRADE: { aggTradeId: 1001, price: 89_150, qty: 0.75, buyerIsMaker: false },
            BOOK_CHANGE: { side: 'BID', price: 89_100, deltaQty: 12.4, sequence: 55 },
            OPTIONS: { instrument: 'BTC-26DEC26-90000-C', markIv: 0.54, openInterest: 1850 },
            SKEW: { rr25d: -0.023, bf25d: 0.011, expiry: '2026-12-26' },
            DRIFT: { metric: 'BASIS_BPS', zScore: 1.85, baselineWindow: 240 },
            SETUP_TRANSITION: { from: 'WATCH_LONG', to: 'CONFIRMING_LONG', reason: 'ABSORPTION' },
        };

        const qualities: readonly FeedQuality[] = [
            'LIVE',
            'DELAYED',
            'STALE',
            'GAP',
            'DEGRADED',
            'SYNTHETIC',
        ];

        let state = createRecorderState({ gapThresholdMs: 30_000 });
        expectedKinds.forEach((kind, index) => {
            const res = ingestObservation(
                state,
                makeRecord({
                    id: `obs-${kind.toLowerCase()}`,
                    kind,
                    exchangeTimeMs: 1_700_000_000_000 + index * 100,
                    feedQuality: qualities[index % qualities.length],
                    payload: payloads[kind],
                }),
            );
            expect(res.status).toBe('ACCEPTED');
            expect(res.gapRecorded).toBeNull();
            expect(res.scopeKey).toBe(buildScopeKey('BINANCE_PERP', 'PERP', '1m', kind));
            state = res.state;
        });

        expect(state.records).toHaveLength(7);
        expect(state.stats.acceptedCount).toBe(7);
        expect(state.records.map((r) => r.kind)).toEqual(expectedKinds);
        expect(Object.keys(state.lastExchangeTimeMsByScope)).toHaveLength(7);
    });

    it('deduplicates repeated ids while keeping the original immutable record', () => {
        let state = createRecorderState();
        const first = makeRecord({
            id: 'dup-1',
            kind: 'TRADE',
            exchangeTimeMs: 1_700_000_001_000,
            payload: { price: 89_000, qty: 1.5 },
        });
        const r1 = ingestObservation(state, first);
        expect(r1.status).toBe('ACCEPTED');
        state = r1.state;

        // Re-ingest same id with mutated payload and earlier timestamp
        const r2 = ingestObservation(
            state,
            makeRecord({
                id: 'dup-1',
                kind: 'TRADE',
                exchangeTimeMs: 1_700_000_000_000,
                payload: { price: 99_999, qty: 999 },
            }),
        );

        expect(r2.status).toBe('DUPLICATE');
        expect(r2.record?.payload).toEqual({ price: 89_000, qty: 1.5 });
        expect(r2.state.records).toHaveLength(1);
        expect(r2.state.quarantined).toHaveLength(0);
        expect(r2.state.stats.duplicateCount).toBe(1);
        expect(r2.state.stats.outOfOrderCount).toBe(0);
        expect(r2.state.stats.acceptedCount).toBe(1);
    });

    it('quarantines out-of-order observations without mutating earlier records', () => {
        let state = createRecorderState();
        const first = ingestObservation(
            state,
            makeRecord({ id: 't1', kind: 'CANDLE', exchangeTimeMs: 1_700_000_060_000 }),
        );
        state = first.state;
        const originalRef = state.records[0];

        const second = ingestObservation(
            state,
            makeRecord({ id: 't2', kind: 'CANDLE', exchangeTimeMs: 1_700_000_060_000 }),
        );
        expect(second.status).toBe('ACCEPTED');
        state = second.state;

        const outOfOrder = ingestObservation(
            state,
            makeRecord({ id: 't3-late', kind: 'CANDLE', exchangeTimeMs: 1_700_000_059_999 }),
        );
        expect(outOfOrder.status).toBe('OUT_OF_ORDER');
        expect(outOfOrder.reason).toContain('Out-of-order');
        expect(outOfOrder.state.records).toHaveLength(2);
        expect(outOfOrder.state.records[0]).toBe(originalRef);
        expect(outOfOrder.state.quarantined).toHaveLength(1);
        expect(outOfOrder.state.quarantined[0].record.id).toBe('t3-late');
        expect(outOfOrder.state.stats.outOfOrderCount).toBe(1);
        expect(outOfOrder.state.lastExchangeTimeMsByScope['BINANCE_PERP|PERP|1m|CANDLE']).toBe(
            1_700_000_060_000,
        );
    });

    it('records automatic gap intervals above threshold and explicit reconnect/unavailable intervals', () => {
        let state = createRecorderState({ gapThresholdMs: 5_000 });
        state = ingestObservation(
            state,
            makeRecord({ id: 'g1', kind: 'TRADE', exchangeTimeMs: 1_700_000_000_000 }),
        ).state;

        // Within threshold (exact boundary 5000ms does NOT trigger gap)
        const within = ingestObservation(
            state,
            makeRecord({ id: 'g2', kind: 'TRADE', exchangeTimeMs: 1_700_000_005_000 }),
        );
        expect(within.gapRecorded).toBeNull();
        state = within.state;

        // Exceeds threshold (5001ms delta triggers GAP)
        const gapped = ingestObservation(
            state,
            makeRecord({
                id: 'g3',
                kind: 'TRADE',
                exchangeTimeMs: 1_700_000_010_001,
                feedQuality: 'GAP',
            }),
        );
        expect(gapped.status).toBe('ACCEPTED');
        expect(gapped.gapRecorded).toEqual({
            scopeKey: 'BINANCE_PERP|PERP|1m|TRADE',
            kind: 'TRADE',
            fromMs: 1_700_000_005_000,
            toMs: 1_700_000_010_001,
            reason: 'GAP',
        });
        state = gapped.state;

        // Explicit reconnect event
        state = recordMissingInterval(state, {
            scopeKey: 'BINANCE_PERP|PERP|1m|TRADE',
            kind: 'TRADE',
            fromMs: 1_700_000_020_000,
            toMs: 1_700_000_035_000,
            reason: 'RECONNECT',
        });
        // Re-recording identical interval is idempotent
        state = recordMissingInterval(state, {
            scopeKey: 'BINANCE_PERP|PERP|1m|TRADE',
            kind: 'TRADE',
            fromMs: 1_700_000_020_000,
            toMs: 1_700_000_035_000,
            reason: 'RECONNECT',
        });
        state = recordMissingInterval(state, {
            scopeKey: 'DERIBIT|2026-12-26|5m|OPTIONS',
            kind: 'OPTIONS',
            fromMs: 1_700_000_040_000,
            toMs: 1_700_000_050_000,
            reason: 'UNAVAILABLE',
        });

        expect(state.missingIntervals).toHaveLength(3);
        expect(state.stats.gapCount).toBe(1);
        expect(state.stats.reconnectCount).toBe(1);
        expect(state.stats.unavailableCount).toBe(1);
    });

    it('isolates scope changes across venue, expiryScope, timeframe, and kind', () => {
        let state = createRecorderState({ gapThresholdMs: 1_000 });

        const s1 = ingestObservation(
            state,
            makeRecord({
                id: 'scope-a',
                kind: 'OPTIONS',
                venue: 'DERIBIT',
                expiryScope: '2026-12-26',
                timeframe: '5m',
                exchangeTimeMs: 1_700_000_500_000,
            }),
        );
        expect(s1.status).toBe('ACCEPTED');
        state = s1.state;

        // Earlier timestamp but different expiryScope => accepted without out-of-order or gap
        const s2 = ingestObservation(
            state,
            makeRecord({
                id: 'scope-b',
                kind: 'OPTIONS',
                venue: 'DERIBIT',
                expiryScope: '2027-03-26',
                timeframe: '5m',
                exchangeTimeMs: 1_700_000_100_000,
            }),
        );
        expect(s2.status).toBe('ACCEPTED');
        expect(s2.gapRecorded).toBeNull();
        state = s2.state;

        // Earlier timestamp but different timeframe
        const s3 = ingestObservation(
            state,
            makeRecord({
                id: 'scope-c',
                kind: 'OPTIONS',
                venue: 'DERIBIT',
                expiryScope: '2026-12-26',
                timeframe: '1h',
                exchangeTimeMs: 1_700_000_050_000,
            }),
        );
        expect(s3.status).toBe('ACCEPTED');
        expect(s3.gapRecorded).toBeNull();
        state = s3.state;

        // Earlier timestamp but different venue
        const s4 = ingestObservation(
            state,
            makeRecord({
                id: 'scope-d',
                kind: 'OPTIONS',
                venue: 'BINANCE_OPTIONS',
                expiryScope: '2026-12-26',
                timeframe: '5m',
                exchangeTimeMs: 1_700_000_010_000,
            }),
        );
        expect(s4.status).toBe('ACCEPTED');
        expect(s4.gapRecorded).toBeNull();
        state = s4.state;

        // Earlier timestamp on same venue/expiry/timeframe/kind => OUT_OF_ORDER
        const s5 = ingestObservation(
            state,
            makeRecord({
                id: 'scope-a-late',
                kind: 'OPTIONS',
                venue: 'DERIBIT',
                expiryScope: '2026-12-26',
                timeframe: '5m',
                exchangeTimeMs: 1_700_000_499_999,
            }),
        );
        expect(s5.status).toBe('OUT_OF_ORDER');
        expect(s5.state.records).toHaveLength(4);
        expect(s5.state.quarantined).toHaveLength(1);
    });

    it('preserves originalWalls and settingsSnapshot immutably via deep clone and freeze', () => {
        const inputSettings = {
            wallThresholdUsd: 5_000_000,
            nested: { mode: 'STRICT', flags: ['A', 'B'] },
        };
        const inputWalls = [
            { side: 'BID', price: 88_000, sizeUsd: 6_500_000, tags: ['PERSISTENT'] },
        ];
        const inputPayload = { spot: 89_000, detail: { count: 3 } };

        const state = createRecorderState();
        const { state: next, record } = ingestObservation(
            state,
            makeRecord({
                id: 'immut-1',
                kind: 'BOOK_CHANGE',
                exchangeTimeMs: 1_700_000_000_000,
                settingsSnapshot: inputSettings,
                originalWalls: inputWalls,
                payload: inputPayload,
            }),
        );

        // Mutate caller inputs aggressively after ingestion
        inputSettings.wallThresholdUsd = 1;
        inputSettings.nested.mode = 'MUTATED';
        inputSettings.nested.flags.push('EVIL');
        inputWalls[0].price = 123;
        inputWalls[0].tags.push('TAMPERED');
        inputWalls.push({ side: 'ASK', price: 999_999, sizeUsd: 1, tags: [] });
        inputPayload.detail.count = 999;

        const stored = next.records[0];
        expect(stored).toBe(record);
        expect(stored.settingsSnapshot).toEqual({
            wallThresholdUsd: 5_000_000,
            nested: { mode: 'STRICT', flags: ['A', 'B'] },
        });
        expect(stored.originalWalls).toEqual([
            { side: 'BID', price: 88_000, sizeUsd: 6_500_000, tags: ['PERSISTENT'] },
        ]);
        expect(stored.payload).toEqual({ spot: 89_000, detail: { count: 3 } });

        // Stored state & nested objects are deeply frozen
        expect(Object.isFrozen(next)).toBe(true);
        expect(Object.isFrozen(next.records)).toBe(true);
        expect(Object.isFrozen(stored)).toBe(true);
        expect(Object.isFrozen(stored.settingsSnapshot)).toBe(true);
        expect(Object.isFrozen(stored.originalWalls)).toBe(true);
        expect(Object.isFrozen(stored.originalWalls[0])).toBe(true);
        expect(() => {
            (stored.originalWalls[0] as { price: number }).price = 1;
        }).toThrow(TypeError);
    });

    it('supports lossless JSONL archive export/import round-trip and facade immutability', () => {
        let recorder = new ObservationRecorder({ gapThresholdMs: 10_000 });
        recorder = recorder.ingest(
            makeRecord({
                id: 'rt-1',
                kind: 'CANDLE',
                exchangeTimeMs: 1_700_000_000_000,
                payload: { open: 88_000, close: 88_500, empty: {}, list: [1, null, true, 'ok'] },
            }),
        ).recorder;
        recorder = recorder.ingest(
            makeRecord({
                id: 'rt-1',
                kind: 'CANDLE',
                exchangeTimeMs: 1_700_000_000_000,
            }),
        ).recorder; // duplicate
        recorder = recorder.ingest(
            makeRecord({
                id: 'rt-2-gap',
                kind: 'CANDLE',
                exchangeTimeMs: 1_700_000_025_000,
                feedQuality: 'DEGRADED',
            }),
        ).recorder; // auto gap
        recorder = recorder.ingest(
            makeRecord({
                id: 'rt-3-ooo',
                kind: 'CANDLE',
                exchangeTimeMs: 1_700_000_010_000,
            }),
        ).recorder; // out-of-order quarantined
        recorder = recorder.recordMissing({
            scopeKey: 'BINANCE_PERP|PERP|1m|CANDLE',
            kind: 'CANDLE',
            fromMs: 1_700_000_030_000,
            toMs: 1_700_000_045_000,
            reason: 'RECONNECT',
        });

        const exported1 = exportJsonl(recorder.getState());
        const reimported = importJsonl(exported1);
        const exported2 = exportJsonl(reimported);

        expect(reimported).toEqual(recorder.getState());
        expect(exported2).toBe(exported1);
        expect(ObservationRecorder.fromJsonl(exported1).getState()).toEqual(recorder.getState());
        expect(Object.isFrozen(reimported.records[0].originalWalls)).toBe(true);
        expect(importJsonl('')).toEqual(createRecorderState());
    });

    it('rejects invalid records without corrupting prior state', () => {
        const state = createRecorderState();
        const bad = ingestObservation(state, {
            ...makeRecord({ id: 'bad-1', kind: 'CANDLE', exchangeTimeMs: 1_700_000_000_000 }),
            exchangeTimeMs: Number.NaN,
        });
        expect(bad.status).toBe('INVALID');
        expect(bad.state.records).toHaveLength(0);
        expect(bad.state.stats.invalidCount).toBe(1);

        const badPipe = ingestObservation(
            bad.state,
            makeRecord({
                id: 'bad-2',
                kind: 'CANDLE',
                venue: 'BAD|VENUE',
                exchangeTimeMs: 1_700_000_000_000,
            }),
        );
        expect(badPipe.status).toBe('INVALID');
        expect(badPipe.state.stats.invalidCount).toBe(2);
    });
});
