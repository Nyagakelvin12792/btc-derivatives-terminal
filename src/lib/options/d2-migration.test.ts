import { describe, expect, it } from 'vitest';
import {
    MONITORING_BAND_STATUS,
    WALL_TRACKER_SCHEMA_VERSION,
    attributeGexChange,
    buildWallScopeKey,
    createWallTrackerState,
    deserializeWallTracker,
    evaluateWallCompetition,
    recordWallSnapshot,
    serializeWallTracker,
    type GexAttributionContract,
    type GexAttributionFrame,
    type WallSnapshotInput,
} from './d2-migration';

const BASE_TS = Date.UTC(2026, 0, 15, 8, 0, 0);
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function makeContract(overrides: Partial<GexAttributionContract> = {}): GexAttributionContract {
    return {
        strike: 50_000,
        expiryStr: '27MAR26',
        expiryTimestampMs: BASE_TS + 30 * DAY_MS,
        type: 'call',
        openInterest: 1_000,
        ivDecimal: 0.6,
        tte: 30 / 365,
        forwardPrice: 50_500,
        ...overrides,
    };
}

function makeFrame(overrides: Partial<GexAttributionFrame> = {}): GexAttributionFrame {
    return {
        asOfMs: BASE_TS,
        spot: 50_000,
        expiryScope: 'ALL_ACTIVE',
        contracts: [makeContract()],
        oiAgeHours: 1,
        ...overrides,
    };
}

describe('D2.08 — evaluateWallCompetition', () => {
    it('classifies all monitoring band boundaries explicitly as unvalidated', () => {
        const cases: Array<{
            first: number | null | undefined;
            second: number | null | undefined;
            band: string;
            ratio: number | null;
            warning: boolean;
        }> = [
            { first: 100, second: 49, band: 'DOMINANT', ratio: 0.49, warning: false },
            { first: 100, second: 50, band: 'MEANINGFUL', ratio: 0.5, warning: false },
            { first: 1000, second: 749, band: 'MEANINGFUL', ratio: 0.749, warning: false },
            { first: 100, second: 75, band: 'INCREASING', ratio: 0.75, warning: true },
            { first: 100, second: 90, band: 'INCREASING', ratio: 0.9, warning: true },
            { first: 1000, second: 901, band: 'CLOSELY_COMPETING', ratio: 0.901, warning: true },
            { first: 200, second: 200, band: 'TIE', ratio: 1, warning: true },
            { first: 200, second: null, band: 'SINGLE_STRIKE', ratio: null, warning: false },
            { first: 200, second: undefined, band: 'SINGLE_STRIKE', ratio: null, warning: false },
            { first: 0, second: 50, band: 'UNAVAILABLE', ratio: null, warning: false },
            { first: -10, second: 5, band: 'UNAVAILABLE', ratio: null, warning: false },
            { first: Number.NaN, second: 50, band: 'UNAVAILABLE', ratio: null, warning: false },
            { first: null, second: 50, band: 'UNAVAILABLE', ratio: null, warning: false },
            { first: undefined, second: 50, band: 'UNAVAILABLE', ratio: null, warning: false },
        ];

        for (const c of cases) {
            const res = evaluateWallCompetition(c.first, c.second);
            expect(res.monitoringBandStatus).toBe(MONITORING_BAND_STATUS);
            expect(res.band).toBe(c.band);
            expect(res.isWarningBand).toBe(c.warning);
            if (c.ratio === null) {
                expect(res.ratio).toBeNull();
            } else {
                expect(res.ratio).toBeCloseTo(c.ratio, 12);
            }
        }
    });

    it('handles zero runner as DOMINANT and negative/non-finite runner as UNAVAILABLE', () => {
        const zeroRunner = evaluateWallCompetition(100, 0);
        expect(zeroRunner.band).toBe('DOMINANT');
        expect(zeroRunner.ratio).toBe(0);

        const negRunner = evaluateWallCompetition(100, -5);
        expect(negRunner.band).toBe('UNAVAILABLE');
        expect(negRunner.ratio).toBeNull();

        const infRunner = evaluateWallCompetition(100, Number.POSITIVE_INFINITY);
        expect(infRunner.band).toBe('UNAVAILABLE');
        expect(infRunner.ratio).toBeNull();
    });
});

describe('D2.09 — wall migration tracking & persistence', () => {
    const baseScope = {
        venue: 'deribit',
        expiryScope: 'ALL_ACTIVE',
        rankingMetric: 'GEX',
        side: 'call' as const,
    };

    it('replays the exact $50k vs $52k sequence with accurate warnings, migration, and immutable history', () => {
        const state0 = createWallTrackerState();

        // Step 1: $50k: $220M, $52k: $110M -> ratio 0.50 (MEANINGFUL)
        const r1 = recordWallSnapshot(state0, {
            ...baseScope,
            timestampMs: BASE_TS,
            leaderStrike: 50_000,
            leaderMagnitude: 220_000_000,
            runnerStrike: 52_000,
            runnerMagnitude: 110_000_000,
            spot: 50_200,
        });
        expect(r1.accepted).toBe(true);
        expect(r1.competition?.ratio).toBeCloseTo(0.5, 12);
        expect(r1.competition?.band).toBe('MEANINGFUL');
        expect(r1.warning).toBeNull();
        expect(r1.migration).toBeNull();
        expect(r1.scope?.originalStrike).toBe(50_000);
        expect(r1.scope?.previousStrike).toBeNull();
        expect(r1.scope?.currentStrike).toBe(50_000);
        expect(r1.scope?.competingStrike).toBe(52_000);
        expect(r1.scope?.competitionWarnings).toHaveLength(0);
        expect(r1.scope?.migrations).toHaveLength(0);

        const obs1Snapshot = JSON.stringify(r1.scope?.observations[0]);

        // Step 2: $50k: $205M, $52k: $190M -> ratio 0.9268 (CLOSELY_COMPETING), exactly 1 warning, 0 migrations
        const r2 = recordWallSnapshot(r1.state, {
            ...baseScope,
            timestampMs: BASE_TS + HOUR_MS,
            leaderStrike: 50_000,
            leaderMagnitude: 205_000_000,
            runnerStrike: 52_000,
            runnerMagnitude: 190_000_000,
            spot: 50_900,
        });
        expect(r2.accepted).toBe(true);
        expect(r2.competition?.ratio).toBeCloseTo(190 / 205, 4);
        expect(r2.competition?.band).toBe('CLOSELY_COMPETING');
        expect(r2.warning).not.toBeNull();
        expect(r2.warning?.monitoringBandStatus).toBe(MONITORING_BAND_STATUS);
        expect(r2.migration).toBeNull();
        expect(r2.scope?.currentStrike).toBe(50_000);
        expect(r2.scope?.originalStrike).toBe(50_000);
        expect(r2.scope?.competitionWarnings).toHaveLength(1);
        expect(r2.scope?.migrations).toHaveLength(0);

        // Repeat identical CLOSELY_COMPETING state for same strike pair -> no duplicate warning
        const r2Repeat = recordWallSnapshot(r2.state, {
            ...baseScope,
            timestampMs: BASE_TS + 1.5 * HOUR_MS,
            leaderStrike: 50_000,
            leaderMagnitude: 204_000_000,
            runnerStrike: 52_000,
            runnerMagnitude: 190_000_000,
            spot: 51_000,
        });
        expect(r2Repeat.accepted).toBe(true);
        expect(r2Repeat.competition?.band).toBe('CLOSELY_COMPETING');
        expect(r2Repeat.warning).toBeNull();
        expect(r2Repeat.scope?.competitionWarnings).toHaveLength(1);
        expect(r2Repeat.scope?.migrations).toHaveLength(0);

        // Step 3: $50k: $185M, $52k: $245M -> rank reversal migration 50000 -> 52000
        const r3 = recordWallSnapshot(r2Repeat.state, {
            ...baseScope,
            timestampMs: BASE_TS + 2 * HOUR_MS,
            leaderStrike: 52_000,
            leaderMagnitude: 245_000_000,
            runnerStrike: 50_000,
            runnerMagnitude: 185_000_000,
            spot: 51_800,
        });
        expect(r3.accepted).toBe(true);
        expect(r3.migration).not.toBeNull();
        expect(r3.migration?.originalStrike).toBe(50_000);
        expect(r3.migration?.fromStrike).toBe(50_000);
        expect(r3.migration?.toStrike).toBe(52_000);
        expect(r3.scope?.originalStrike).toBe(50_000);
        expect(r3.scope?.previousStrike).toBe(50_000);
        expect(r3.scope?.currentStrike).toBe(52_000);
        expect(r3.scope?.competingStrike).toBe(50_000);
        expect(r3.scope?.migrations).toHaveLength(1);

        // Earlier observation snapshot preserved verbatim
        expect(JSON.stringify(r3.scope?.observations[0])).toBe(obs1Snapshot);
        // Prior immutable state not mutated
        expect(r1.scope?.observations).toHaveLength(1);
        expect(r2.scope?.migrations).toHaveLength(0);
    });

    it('round-trips tracker state cleanly through JSON serialize/deserialize', () => {
        let state = createWallTrackerState();
        const s1: WallSnapshotInput = {
            ...baseScope,
            timestampMs: BASE_TS,
            leaderStrike: 50_000,
            leaderMagnitude: 220_000_000,
            runnerStrike: 52_000,
            runnerMagnitude: 110_000_000,
        };
        const s2: WallSnapshotInput = {
            ...baseScope,
            timestampMs: BASE_TS + HOUR_MS,
            leaderStrike: 50_000,
            leaderMagnitude: 205_000_000,
            runnerStrike: 52_000,
            runnerMagnitude: 190_000_000,
        };
        state = recordWallSnapshot(state, s1).state;
        state = recordWallSnapshot(state, s2).state;

        const raw = serializeWallTracker(state);
        const restored = deserializeWallTracker(raw);

        expect(restored.schemaVersion).toBe(WALL_TRACKER_SCHEMA_VERSION);
        expect(restored).toEqual(state);

        // Post-reload duplicate ignored; migration continues with originalStrike intact
        const dup = recordWallSnapshot(restored, s2);
        expect(dup.accepted).toBe(false);
        expect(dup.ignoredReason).toBe('DUPLICATE_OR_OUT_OF_ORDER');

        const s3 = recordWallSnapshot(restored, {
            ...baseScope,
            timestampMs: BASE_TS + 2 * HOUR_MS,
            leaderStrike: 52_000,
            leaderMagnitude: 245_000_000,
            runnerStrike: 50_000,
            runnerMagnitude: 185_000_000,
        });
        expect(s3.migration?.originalStrike).toBe(50_000);
        expect(s3.migration?.fromStrike).toBe(50_000);
        expect(s3.migration?.toStrike).toBe(52_000);
    });

    it('rejects duplicate, out-of-order, and stale snapshots without false events', () => {
        const initial = recordWallSnapshot(createWallTrackerState(), {
            ...baseScope,
            timestampMs: BASE_TS + HOUR_MS,
            leaderStrike: 50_000,
            leaderMagnitude: 220_000_000,
            runnerStrike: 52_000,
            runnerMagnitude: 100_000_000,
        });

        const dup = recordWallSnapshot(initial.state, {
            ...baseScope,
            timestampMs: BASE_TS + HOUR_MS,
            leaderStrike: 52_000,
            leaderMagnitude: 300_000_000,
            runnerStrike: 50_000,
            runnerMagnitude: 220_000_000,
        });
        expect(dup.accepted).toBe(false);
        expect(dup.ignoredReason).toBe('DUPLICATE_OR_OUT_OF_ORDER');
        expect(dup.migration).toBeNull();
        expect(dup.warning).toBeNull();

        const outOfOrder = recordWallSnapshot(initial.state, {
            ...baseScope,
            timestampMs: BASE_TS,
            leaderStrike: 55_000,
            leaderMagnitude: 400_000_000,
            runnerStrike: 50_000,
            runnerMagnitude: 220_000_000,
        });
        expect(outOfOrder.accepted).toBe(false);
        expect(outOfOrder.ignoredReason).toBe('DUPLICATE_OR_OUT_OF_ORDER');
        expect(outOfOrder.migration).toBeNull();

        const stale = recordWallSnapshot(initial.state, {
            ...baseScope,
            timestampMs: BASE_TS + 2 * HOUR_MS,
            leaderStrike: 55_000,
            leaderMagnitude: 400_000_000,
            runnerStrike: 50_000,
            runnerMagnitude: 390_000_000,
            stale: true,
        });
        expect(stale.accepted).toBe(false);
        expect(stale.ignoredReason).toBe('STALE_SNAPSHOT');
        expect(stale.warning).toBeNull();
        expect(stale.migration).toBeNull();
        expect(stale.scope?.observations).toHaveLength(1);
    });

    it('isolates venue, expiryScope, rankingMetric, and side changes into distinct scopes', () => {
        let state = createWallTrackerState();

        const r1 = recordWallSnapshot(state, {
            ...baseScope,
            timestampMs: BASE_TS,
            leaderStrike: 50_000,
            leaderMagnitude: 200_000_000,
        });
        state = r1.state;

        const diffVenue = recordWallSnapshot(state, {
            ...baseScope,
            venue: 'binance',
            timestampMs: BASE_TS + HOUR_MS,
            leaderStrike: 60_000,
            leaderMagnitude: 250_000_000,
        });
        state = diffVenue.state;

        const diffExpiry = recordWallSnapshot(state, {
            ...baseScope,
            expiryScope: '7D',
            timestampMs: BASE_TS + HOUR_MS,
            leaderStrike: 58_000,
            leaderMagnitude: 150_000_000,
        });
        state = diffExpiry.state;

        const diffMetric = recordWallSnapshot(state, {
            ...baseScope,
            rankingMetric: 'OI',
            timestampMs: BASE_TS + HOUR_MS,
            leaderStrike: 70_000,
            leaderMagnitude: 180_000_000,
        });
        state = diffMetric.state;

        const diffSide = recordWallSnapshot(state, {
            ...baseScope,
            side: 'put',
            timestampMs: BASE_TS + HOUR_MS,
            leaderStrike: 45_000,
            leaderMagnitude: 190_000_000,
        });
        state = diffSide.state;

        for (const res of [diffVenue, diffExpiry, diffMetric, diffSide]) {
            expect(res.accepted).toBe(true);
            expect(res.migration).toBeNull();
            expect(res.scope?.migrations).toHaveLength(0);
            expect(res.scope?.observations).toHaveLength(1);
        }

        expect(Object.keys(state.scopes)).toHaveLength(5);
        expect(buildWallScopeKey(baseScope)).not.toBe(
            buildWallScopeKey({ ...baseScope, expiryScope: '7D' }),
        );
    });

    it('rejects corrupted or wrong-schema serialized payloads', () => {
        expect(() => deserializeWallTracker('not-json')).toThrow();
        expect(() => deserializeWallTracker(JSON.stringify({ schemaVersion: 99, scopes: {} }))).toThrow();
    });
});

describe('D2.10 — attributeGexChange', () => {
    it('attributes a spot-only move entirely to mechanical repricing with zero OI change', () => {
        const prevSpot = 50_000;
        const nextSpot = 53_000;
        const ratio = nextSpot / prevSpot;

        const prev = makeFrame({
            asOfMs: BASE_TS,
            spot: prevSpot,
            contracts: [
                makeContract({
                    strike: 52_000,
                    type: 'call',
                    openInterest: 1_500,
                    ivDecimal: 0.65,
                    tte: 30 / 365,
                    forwardPrice: 50_500,
                }),
            ],
        });
        const next = makeFrame({
            asOfMs: BASE_TS + HOUR_MS,
            spot: nextSpot,
            contracts: [
                makeContract({
                    strike: 52_000,
                    type: 'call',
                    openInterest: 1_500,
                    ivDecimal: 0.65,
                    tte: 30 / 365,
                    forwardPrice: 50_500 * ratio,
                }),
            ],
        });

        const result = attributeGexChange(prev, next);

        expect(result.unidentifiable).toBe(false);
        expect(result.delayedOiWarning).toBe(false);
        expect(result.components.oi).toBe(0);
        expect(result.observedOiChange).toBe(0);
        expect(result.components.iv).toBe(0);
        expect(result.components.timeDecay).toBe(0);
        expect(result.components.expiringContracts).toBe(0);
        expect(result.components.expirySelection).toBe(0);
        expect(result.components.interaction).toBeCloseTo(0, 9);
        expect(result.components.residual).toBeCloseTo(0, 9);
        expect(result.mechanicalRepricing).toBeCloseTo(result.totalDelta, 9);
        expect(result.components.spot).toBeCloseTo(result.totalDelta, 9);
        expect(result.reconciliationError).toBeLessThanOrEqual(1e-6);
        expect(result.reconciled).toBe(true);
    });

    it('reconciles combined spot, IV, time decay, OI, expiring contract, and added expiry moves exactly', () => {
        const t0 = BASE_TS;
        const t1 = BASE_TS + DAY_MS;

        const prevSpot = 50_000;
        const nextSpot = 54_000;
        const ratio = nextSpot / prevSpot;

        const prev = makeFrame({
            asOfMs: t0,
            spot: prevSpot,
            contracts: [
                makeContract({
                    strike: 50_000,
                    expiryStr: '27MAR26',
                    expiryTimestampMs: t0 + 30 * DAY_MS,
                    type: 'call',
                    openInterest: 1_200,
                    ivDecimal: 0.55,
                    tte: 30 / 365,
                    forwardPrice: 50_400,
                }),
                makeContract({
                    strike: 48_000,
                    expiryStr: '27MAR26',
                    expiryTimestampMs: t0 + 30 * DAY_MS,
                    type: 'put',
                    openInterest: 900,
                    ivDecimal: 0.62,
                    tte: 30 / 365,
                    forwardPrice: 50_400,
                }),
                // Expires before t1
                makeContract({
                    strike: 51_000,
                    expiryStr: '16JAN26',
                    expiryTimestampMs: t0 + 12 * HOUR_MS,
                    type: 'call',
                    openInterest: 500,
                    ivDecimal: 0.7,
                    tte: 0.5 / 365,
                    forwardPrice: 50_050,
                }),
            ],
        });

        const next = makeFrame({
            asOfMs: t1,
            spot: nextSpot,
            contracts: [
                makeContract({
                    strike: 50_000,
                    expiryStr: '27MAR26',
                    expiryTimestampMs: t0 + 30 * DAY_MS,
                    type: 'call',
                    openInterest: 1_650,
                    ivDecimal: 0.68,
                    tte: 29 / 365,
                    forwardPrice: 50_400 * ratio + 120, // slight basis drift
                }),
                makeContract({
                    strike: 48_000,
                    expiryStr: '27MAR26',
                    expiryTimestampMs: t0 + 30 * DAY_MS,
                    type: 'put',
                    openInterest: 750,
                    ivDecimal: 0.58,
                    tte: 29 / 365,
                    forwardPrice: 50_400 * ratio,
                }),
                // Newly added far expiry (not expiration)
                makeContract({
                    strike: 60_000,
                    expiryStr: '26JUN26',
                    expiryTimestampMs: t0 + 150 * DAY_MS,
                    type: 'call',
                    openInterest: 800,
                    ivDecimal: 0.72,
                    tte: 149 / 365,
                    forwardPrice: 56_000,
                }),
            ],
        });

        const result = attributeGexChange(prev, next);

        expect(result.unidentifiable).toBe(false);
        expect(result.matchedContractCount).toBe(2);
        expect(result.expiredContractCount).toBe(1);
        expect(result.selectionDeltaContractCount).toBe(1);

        expect(result.components.spot).not.toBe(0);
        expect(result.components.iv).not.toBe(0);
        expect(result.components.timeDecay).not.toBe(0);
        expect(result.components.oi).not.toBe(0);
        expect(result.components.expiringContracts).toBeLessThan(0); // dropped call GEX
        expect(result.components.expirySelection).toBeGreaterThan(0); // added call GEX
        expect(result.components.interaction).not.toBe(0);
        expect(result.components.residual).toBeCloseTo(result.basisResidual, 9);

        const sum =
            result.components.spot +
            result.components.iv +
            result.components.timeDecay +
            result.components.oi +
            result.components.expiringContracts +
            result.components.expirySelection +
            result.components.interaction +
            result.components.residual;

        expect(Math.abs(sum - result.totalDelta)).toBeLessThanOrEqual(1e-6);
        expect(result.reconciled).toBe(true);
        expect(result.mechanicalRepricing).toBeCloseTo(
            result.components.spot +
                result.components.iv +
                result.components.timeDecay +
                result.components.interaction,
            12,
        );
        expect(result.observedOiChange).toBe(result.components.oi);
    });

    it('flags 8h+ delayed OI warning via oiAgeHours or oiObservedAtMs and flags scope mismatch as unidentifiable', () => {
        const prev = makeFrame({
            asOfMs: BASE_TS,
            expiryScope: 'ALL_ACTIVE',
            oiAgeHours: 2,
        });
        const nextDelayedByAge = makeFrame({
            asOfMs: BASE_TS + HOUR_MS,
            expiryScope: 'ALL_ACTIVE',
            oiAgeHours: 8,
        });
        const rAge = attributeGexChange(prev, nextDelayedByAge);
        expect(rAge.delayedOiWarning).toBe(true);
        expect(rAge.unidentifiable).toBe(false);

        const nextDelayedByTs = makeFrame({
            asOfMs: BASE_TS + 10 * HOUR_MS,
            expiryScope: 'ALL_ACTIVE',
            oiAgeHours: null,
            oiObservedAtMs: BASE_TS + HOUR_MS, // 9h lag
        });
        const rTs = attributeGexChange(prev, nextDelayedByTs);
        expect(rTs.delayedOiWarning).toBe(true);
        expect(rTs.nextOiAgeHours).toBeCloseTo(9, 12);

        const nextMismatch = makeFrame({
            asOfMs: BASE_TS + HOUR_MS,
            expiryScope: '7D_ONLY',
            oiAgeHours: 1,
        });
        const rMismatch = attributeGexChange(prev, nextMismatch);
        expect(rMismatch.unidentifiable).toBe(true);
        expect(rMismatch.unidentifiableReasons).toContain('EXPIRY_SCOPE_MISMATCH');
        expect(rMismatch.reconciled).toBe(true);
    });

    it('supports GROSS sign mode, sideFilter, and strikeFilter', () => {
        const prev = makeFrame({
            asOfMs: BASE_TS,
            contracts: [
                makeContract({ strike: 50_000, type: 'call', openInterest: 1_000 }),
                makeContract({ strike: 50_000, type: 'put', openInterest: 1_000 }),
                makeContract({ strike: 55_000, type: 'put', openInterest: 500 }),
            ],
        });
        const next = makeFrame({
            asOfMs: BASE_TS + HOUR_MS,
            contracts: [
                makeContract({ strike: 50_000, type: 'call', openInterest: 1_200 }),
                makeContract({ strike: 50_000, type: 'put', openInterest: 1_200 }),
                makeContract({ strike: 55_000, type: 'put', openInterest: 700 }),
            ],
        });

        const netAll = attributeGexChange(prev, next, {
            signMode: 'ASSUMED_NET',
            strikeFilter: 50_000,
        });
        expect(netAll.signModeStatus).toBe('ASSUMED_DEALER_SIGN');
        expect(netAll.prevTotal).toBeCloseTo(0, 9);
        expect(netAll.nextTotal).toBeCloseTo(0, 9);

        const grossPut50k = attributeGexChange(prev, next, {
            signMode: 'GROSS',
            sideFilter: 'put',
            strikeFilter: 50_000,
        });
        expect(grossPut50k.signModeStatus).toBe('GROSS_UNSIGNED');
        expect(grossPut50k.prevTotal).toBeGreaterThan(0);
        expect(grossPut50k.totalDelta).toBeGreaterThan(0);
        expect(grossPut50k.reconciled).toBe(true);
    });
});
