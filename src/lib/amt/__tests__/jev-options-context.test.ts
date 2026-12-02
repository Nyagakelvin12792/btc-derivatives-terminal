import { describe, expect, it } from 'vitest';
import { buildJevOptionsContext, describeJevOptionsContext } from '../jev-options-context';
import { AmtVisitAnalyzer } from '../amt-visit-analyzer';
import { evaluateJevLevelCard, type JevLevelFrame } from '../jev-level-watch';
import type { TerrainDataContractV2 } from '../../terrain/types';
import type { IvWallSnapshotV1 } from '../../options/iv-walls';
import type { NetDriftSummaryV1 } from '../../options/net-drift';
import type { ClassifiedTradeV1 } from '../../orderflow/contracts';

const now = 1_800_000_000_000;
const data = (patch: Partial<TerrainDataContractV2> = {}) => ({
    dataMode: 'LIVE', timestamp: new Date(now).toISOString(), spotPrice: 100_000,
    keyLevels: { callWall: { strike: 101_000 }, putWall: { strike: 99_000 } },
    surfaceGrid: [[{ observed: true, strike: 100_000, iv: 60, openInterestBtc: 10 }]], ...patch,
} as TerrainDataContractV2);
const iv = (patch: Partial<IvWallSnapshotV1> = {}) => ({ source: 'DERIBIT_LIVE', timestampMs: now,
    dteBucket: '7D', atmIvPct: 60, expectedMove1SigmaUsd: 1000, upper1Sigma: 101_000, lower1Sigma: 99_000,
    upper2Sigma: 102_000, lower2Sigma: 98_000, ...patch,
} as IvWallSnapshotV1);
const drift = (patch: Partial<NetDriftSummaryV1> = {}) => ({ dteBucket: '7D', fetchedAt: new Date(now).toISOString(),
    netDriftUsd: 10_000, tradeCount: 20, recentPrints: [{ timestampMs: now - 1000 }],
    series: [{ timestampMs: now - 60_000 }, { timestampMs: now - 1000 }], ...patch,
} as NetDriftSummaryV1);
const context = () => buildJevOptionsContext(data(), iv(), drift(), '7D', now, true);

describe('observed options watch levels', () => {
    it('exposes call/put concentrations and four separately named expected-move levels', () => {
        const result = context();
        expect(result.levels.map((l) => l.id)).toEqual(['options-call-wall', 'options-put-wall',
            'iv-em-upper-1', 'iv-em-lower-1', 'iv-em-upper-2', 'iv-em-lower-2']);
        expect(result.levels.every((l) => l.observedAtMs === now && l.dteBucket === '7D')).toBe(true);
        expect(result.optionsSummary).toContain('8-hour');
        expect(result.optionsSummary).toContain('mixed-maturity');
    });
    it('omits all option levels for stale, future, synthetic, disabled, and replay inputs', () => {
        for (const d of [data({ dataMode: 'DEMO' }), data({ dataMode: 'DEGRADED' }),
            data({ timestamp: new Date(now - 121_000).toISOString() }), data({ timestamp: new Date(now + 1).toISOString() })]) {
            expect(buildJevOptionsContext(d, iv(), drift(), '7D', now, true).levels).toEqual([]);
        }
        expect(buildJevOptionsContext(data(), iv(), drift(), '7D', now, false).levels).toEqual([]);
    });
    it('never promotes the default 55% IV fallback or mismatched/stale IV snapshot into a watch', () => {
        const missing = buildJevOptionsContext(data({ surfaceGrid: [] }), iv({ atmIvPct: 55 }), drift(), '7D', now, true);
        expect(missing.levels).toHaveLength(2);
        for (const snapshot of [iv({ source: 'DEMO' }), iv({ dteBucket: '30D' }), iv({ timestampMs: now - 121_000 })]) {
            expect(buildJevOptionsContext(data(), snapshot, drift(), '7D', now, true).levels).toHaveLength(2);
        }
    });
    it('does not reuse callIvWall fallback as another independent concentration', () => {
        const result = buildJevOptionsContext(data({ keyLevels: {} } as Partial<TerrainDataContractV2>),
            iv({ callIvWall: 103_000, putIvWall: 97_000 }), drift(), '7D', now, true);
        expect(result.levels.some((l) => l.source === 'OPTIONS_CALL' || l.source === 'OPTIONS_PUT')).toBe(false);
    });
    it('freezes the observed wall, expiry and source timestamp when a live visit starts', () => {
        const a = new AmtVisitAnalyzer();
        const c = context();
        a.updateLevels(c.levels, 'options-call-wall');
        a.ingestTrade({ aggregateTradeId: 1, tradeTime: now, price: 101_000, quantityBtc: 0.2, aggressor: 'BUY' } as ClassifiedTradeV1);
        const shifted = buildJevOptionsContext(data({ keyLevels: { callWall: { strike: 103_000 }, putWall: { strike: 99_000 } } } as Partial<TerrainDataContractV2>), iv(), drift(), '7D', now + 1000, true);
        a.updateLevels(shifted.levels, 'options-call-wall');
        const frozen = a.getActiveVisits()[0].contributingLevels.find((l) => l.id === 'options-call-wall');
        expect(frozen?.price).toBe(101_000);
        expect(frozen?.observedAtMs).toBe(now);
        expect(frozen?.dteBucket).toBe('7D');
    });
});

describe('Net Drift explanatory context', () => {
    it('describes supporting and opposing premium flow without changing entry rules', () => {
        const c = context();
        expect(describeJevOptionsContext(c, 'LONG', 101_000)).toContain('supports');
        expect(describeJevOptionsContext(c, 'SHORT', 101_000)).toContain('opposes');
        expect(describeJevOptionsContext(c, null, 101_000)).toContain('Nearby current context within 0.10%');
        expect(c.drift.summary).toContain('expiry filtering is not verified');
        expect(c.drift.summary).toContain('not delta exposure');
        const frame = { contextKey: 'test', venue: 'BINANCE_PERP', asOfMs: now, spot: 100_000,
            studyReady: true, tradeHealthy: true, confirmationHealthy: true, levels: c.levels, events: [],
            anchorTimeSec: null, profileStartSec: null, profileEndSec: null, marketContext: c } as JevLevelFrame;
        expect(evaluateJevLevelCard(frame, 'options-call-wall', now, 'test').state).toBe('WATCHING');
        expect(evaluateJevLevelCard({ ...frame, marketContext: { ...c, drift: { ...c.drift, bias: 'NEGATIVE' } } }, 'options-call-wall', now, 'test').state).toBe('WATCHING');
    });
    it('does not veto a qualified price/flow candidate when premium flow opposes it', () => {
        const c = context();
        const event = { id: 'qualified', type: 'REJECTION', status: 'CONFIRMED', direction: 'BULLISH',
            anchorPrice: 101_000, frozenZoneLow: 100_990, frozenZoneHigh: 101_010,
            contributingLevels: [c.levels[0]], triggeredAtMs: now - 1000, expiresAtMs: now + 60_000,
            currentVisit: { dataSource: 'AGG_TRADE_LIVE', tradeCount: 10, aggressiveBuyBtc: 0.5, aggressiveSellBtc: 2 },
            plainLanguageSummary: 'Confirmed rejection' };
        const frame = { contextKey: 'test', asOfMs: now, spot: 101_020, studyReady: true,
            tradeHealthy: true, confirmationHealthy: true, levels: c.levels, events: [event],
            marketContext: c } as unknown as JevLevelFrame;
        expect(evaluateJevLevelCard(frame, 'options-call-wall', now, 'test').state).toBe('CONFIRMED');
        expect(evaluateJevLevelCard({ ...frame, marketContext: { ...c, drift: { ...c.drift, bias: 'NEGATIVE' } } },
            'options-call-wall', now, 'test').state).toBe('CONFIRMED');
    });
    it('rejects old actual trades despite a fresh fetch, future samples, empty samples, and wrong buckets', () => {
        for (const d of [drift({ recentPrints: [{ timestampMs: now - 121_000 }] as NetDriftSummaryV1['recentPrints'] }),
            drift({ series: [{ timestampMs: now + 1 }] as NetDriftSummaryV1['series'] }), drift({ series: [] }),
            drift({ dteBucket: 'ALL' }), drift({ netDriftUsd: NaN }), drift({ recentPrints: [] })]) {
            expect(buildJevOptionsContext(data(), iv(), d, '7D', now, true).drift.available).toBe(false);
        }
    });
    it('labels balanced flow and missing data explicitly', () => {
        expect(buildJevOptionsContext(data(), iv(), drift({ netDriftUsd: 0 }), '7D', now, true).drift.bias).toBe('BALANCED');
        expect(buildJevOptionsContext(data(), iv(), null, '7D', now, true).drift.bias).toBe('UNAVAILABLE');
    });
    it('blocks a selected wall which is no longer available', () => {
        const frame = { contextKey: 'test', asOfMs: now, spot: 100_000, studyReady: true,
            tradeHealthy: true, confirmationHealthy: true, levels: [], events: [] } as unknown as JevLevelFrame;
        expect(evaluateJevLevelCard(frame, 'options-call-wall', now, 'test').state).toBe('INSUFFICIENT_DATA');
    });
});
