import { describe, expect, it } from 'vitest';
import { buildPreviousExtremes, attachHistoricalReferences, compactHistoricalLabels, describeHistoricalConfluence } from '../previous-extremes';
import { utcDayOpen } from '../study-basis';
import { evaluateJevLevelCard, type JevLevelFrame } from '../jev-level-watch';
import { AmtVisitAnalyzer, type AmtReadingEvent } from '../amt-visit-analyzer';
import type { BinanceMarketBar } from '../../binance/types';
import type { ClassifiedTradeV1 } from '../../orderflow/contracts';

const HOUR = 3_600_000;
const DAY = HOUR * 24;
const now = Date.UTC(2026, 11, 2, 12);
const bars = Array.from({ length: 24 * 24 }, (_, i) => {
    const t = Date.UTC(2026, 10, 10) + i * HOUR;
    return { time: t / 1000, closeTime: t + HOUR - 1, open: 100_000, high: 100_010 + i,
        low: 99_990 - i, close: 100_000, volume: 1, takerBuyVolume: 0.5, takerSellVolume: 0.5, trades: 10, delta: 0 } as BinanceMarketBar;
});

describe('completed UTC prior extremes', () => {
    it('anchors expected moves to the exact UTC open in the fixed study feed', () => {
        expect(utcDayOpen(bars, now)).toBe(100_000);
        expect(utcDayOpen(bars.filter((b) => b.time * 1000 !== Date.UTC(2026, 11, 2)), now)).toBeUndefined();
        expect(utcDayOpen([], now)).toBeUndefined();
    });
    it('uses exactly yesterday and the completed Monday-to-Monday week', () => {
        const c = buildPreviousExtremes(bars, now, true);
        expect(c.dayComplete).toBe(true);
        expect(c.weekComplete).toBe(true);
        const yesterday = Date.UTC(2026, 11, 1);
        const weekStart = Date.UTC(2026, 10, 23);
        const dayBars = bars.filter((b) => b.time * 1000 >= yesterday && b.time * 1000 < yesterday + DAY);
        const weekBars = bars.filter((b) => b.time * 1000 >= weekStart && b.time * 1000 < weekStart + 7 * DAY);
        expect(c.references.find((r) => r.label === 'PDH')?.price).toBe(Math.max(...dayBars.map((b) => b.high)));
        expect(c.references.find((r) => r.label === 'PWL')?.price).toBe(Math.min(...weekBars.map((b) => b.low)));
        expect(c.references.find((r) => r.label === 'PWH')?.periodEndMs).toBe(Date.UTC(2026, 10, 30));
    });
    it('does not let the current day/week or future extremes rewrite completed periods', () => {
        const baseline = buildPreviousExtremes(bars, now, true);
        const changed = bars.map((b) => b.time * 1000 >= Date.UTC(2026, 11, 2)
            ? { ...b, high: 999_999, low: 1 } : b);
        expect(buildPreviousExtremes(changed, now, true)).toEqual(baseline);
    });
    it('rejects gaps, duplicates, wrong duration and malformed candles rather than guessing', () => {
        const dayStart = Date.UTC(2026, 11, 1);
        const target = bars.findIndex((b) => b.time * 1000 === dayStart);
        for (const input of [bars.filter((_, i) => i !== target), [...bars, bars[target]],
            bars.map((b, i) => i === target ? { ...b, high: NaN } : b),
            bars.map((b, i) => i === target ? { ...b, closeTime: b.closeTime + HOUR } : b)]) {
            const c = buildPreviousExtremes(input, now, true);
            expect(c.dayComplete).toBe(false);
            expect(c.references.some((r) => r.label === 'PDH' || r.label === 'PDL')).toBe(false);
        }
        expect(buildPreviousExtremes(bars, now, false).references).toEqual([]);
    });
    it('rolls weeks at Monday 00:00 UTC without daylight-saving ambiguity', () => {
        const monday = Date.UTC(2026, 10, 30);
        const before = buildPreviousExtremes(bars, monday - 1, true).references.find((r) => r.label === 'PWH');
        const after = buildPreviousExtremes(bars, monday, true).references.find((r) => r.label === 'PWH');
        expect(before?.periodEndMs).toBe(Date.UTC(2026, 10, 23));
        expect(after?.periodEndMs).toBe(monday);
    });
});

describe('quiet contextual integration', () => {
    const references = [
        { label: 'PDH' as const, price: 100_000, periodStartMs: now - DAY, periodEndMs: now },
        { label: 'PWH' as const, price: 100_000, periodStartMs: now - 7 * DAY, periodEndMs: now },
        { label: 'PDL' as const, price: 99_990, periodStartMs: now - DAY, periodEndMs: now },
        { label: 'PWL' as const, price: 98_000, periodStartMs: now - 7 * DAY, periodEndMs: now },
    ];
    const context = { references, dayComplete: true, weekComplete: true, calendar: 'UTC / Monday week' as const };
    it('merges coincident labels and shows at most two nearby context chips', () => {
        const compact = compactHistoricalLabels(context, 100_000);
        expect(compact).toHaveLength(2);
        expect(compact[0].labels).toBe('PDH / PWH');
        expect(compact.some((l) => l.labels.includes('PWL'))).toBe(false);
        expect(compactHistoricalLabels(context, 80_000)).toEqual([]);
    });
    it('adds metadata without changing watch identity, price or creating new watches', () => {
        const level = { id: 'vp-vah', price: 100_000 };
        const annotated = attachHistoricalReferences(level, context);
        expect(annotated.id).toBe(level.id);
        expect(annotated.price).toBe(level.price);
        expect(annotated.historicalReferences.map((r) => r.label)).toEqual(['PDH', 'PWH', 'PDL']);
        expect(describeHistoricalConfluence(annotated.historicalReferences, 'CANDIDATE_SELL_ABSORPTION')).toContain('Current absorption');
        expect(describeHistoricalConfluence([], 'REJECTION')).toContain('does not weaken or reject');
    });
    it('preserves frozen historical context across a reference update', () => {
        const a = new AmtVisitAnalyzer();
        const level = attachHistoricalReferences({ id: 'vp-vah', source: 'VAH' as const,
            label: 'VAH', price: 100_000, anchorLabel: 'Profile' }, context);
        a.updateLevels([level]);
        a.ingestTrade({ aggregateTradeId: 1, tradeTime: now, price: 100_000, quantityBtc: 0.2, aggressor: 'BUY' } as ClassifiedTradeV1);
        a.updateLevels([attachHistoricalReferences(level, { ...context, references: [] })]);
        expect(a.getActiveVisits()[0].contributingLevels[0].historicalReferences).toEqual(level.historicalReferences);
    });
    it('never changes qualification, invalidation or target based on historical overlap', () => {
        const level = { id: 'vp-val', source: 'VAL' as const, label: 'VAL', price: 100_000, anchorLabel: 'Profile' };
        const event = { id: 'e', type: 'REJECTION', status: 'CONFIRMED', direction: 'BULLISH',
            anchorPrice: 100_000, frozenZoneLow: 99_990, frozenZoneHigh: 100_010,
            contributingLevels: [level], triggeredAtMs: now - 1000, expiresAtMs: now + 60_000,
            currentVisit: { dataSource: 'AGG_TRADE_LIVE', tradeCount: 10, aggressiveBuyBtc: 0.5, aggressiveSellBtc: 2 },
            plainLanguageSummary: 'Rejection' } as unknown as AmtReadingEvent;
        const frame = { contextKey: 'test', asOfMs: now, spot: 100_020, studyReady: true,
            tradeHealthy: true, confirmationHealthy: true, levels: [level, { ...level, id: 'target', price: 101_000 }],
            events: [event] } as unknown as JevLevelFrame;
        const baseline = evaluateJevLevelCard(frame, level.id, now, 'test');
        const enriched = evaluateJevLevelCard({ ...frame, previousExtremes: context,
            levels: frame.levels.map((l) => attachHistoricalReferences(l, context)) }, level.id, now, 'test');
        expect(enriched).toEqual(baseline);
        expect(enriched.state).toBe('CONFIRMED');
    });
});
