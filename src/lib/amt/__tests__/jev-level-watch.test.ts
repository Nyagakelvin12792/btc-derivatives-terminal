import { describe, expect, it } from 'vitest';
import { evaluateJevLevelCard, type JevLevelFrame } from '../jev-level-watch';
import { hasAnchoredCoverage, anchoredProfileBounds } from '../study-basis';
import { useJevLevelStore } from '../jev-level-store';
import type { AmtReadingEvent } from '../amt-visit-analyzer';

const now = 1_800_000_000_000;
const level = { id: 'vp-val', source: 'VAL' as const, label: 'VAL', price: 100_000, anchorLabel: 'User profile' };
function event(patch: Partial<AmtReadingEvent> = {}): AmtReadingEvent {
    return {
        id: 'test', zoneId: level.id, type: 'REJECTION', status: 'CONFIRMED', direction: 'BULLISH',
        anchorPrice: 100_000, frozenZoneLow: 99_990, frozenZoneHigh: 100_010,
        contributingLevels: [level], triggeredAtMs: now - 1000, expiresAtMs: now + 60_000,
        currentVisit: { dataSource: 'AGG_TRADE_LIVE', tradeCount: 10, aggressiveBuyBtc: 0.5, aggressiveSellBtc: 2 }, plainLanguageSummary: 'Sell effort failed to push below VAL.',
        ...patch,
    } as AmtReadingEvent;
}
function frame(patch: Partial<JevLevelFrame> = {}): JevLevelFrame {
    return {
        contextKey: 'BINANCE_PERP:LIVE', venue: 'BINANCE_PERP', asOfMs: now, spot: 100_020,
        studyReady: true, tradeHealthy: true, confirmationHealthy: true,
        levels: [level, { ...level, id: 'vp-poc', label: 'POC', price: 101_000 }], events: [event()],
        anchorTimeSec: 1, profileStartSec: 1, profileEndSec: 2, ...patch,
    };
}
const evaluate = (f: JevLevelFrame | null, id: string | null = level.id) => evaluateJevLevelCard(f, id, now, 'BINANCE_PERP:LIVE');

describe('JEV consumes selected chart evidence', () => {
    it('requires explicit selection and a current matching chart context', () => {
        expect(evaluate(frame(), null).state).toBe('WATCHING');
        for (const f of [null, frame({ contextKey: 'BINANCE_SPOT:LIVE' }), frame({ asOfMs: now - 16_000 }), frame({ asOfMs: now + 1 }), frame({ studyReady: false })]) {
            expect(evaluate(f).state).toBe('INSUFFICIENT_DATA');
        }
    });
    it('blocks confirmation on missing flow, stale confirmation, and approximated visits', () => {
        expect(evaluate(frame({ tradeHealthy: false })).state).toBe('INSUFFICIENT_DATA');
        expect(evaluate(frame({ confirmationHealthy: false })).state).toBe('INSUFFICIENT_DATA');
        expect(evaluate(frame({ events: [event({ currentVisit: { dataSource: 'BAR_APPROXIMATION' } as AmtReadingEvent['currentVisit'] })] })).state).toBe('INSUFFICIENT_DATA');
    });
    it('identifies the failing feed and distinguishes small real visits from approximations', () => {
        expect(evaluate(frame({ tradeHealthy: false, feedIssues: ['Trade tape: STALE.'] })).reaction).toBe('Trade tape: STALE.');
        const small = event({ currentVisit: { dataSource: 'AGG_TRADE_LIVE', tradeCount: 2, aggressiveBuyBtc: 0.1, aggressiveSellBtc: 0.1 } as AmtReadingEvent['currentVisit'] });
        const result = evaluate(frame({ events: [small] }));
        expect(result.state).toBe('INSUFFICIENT_DATA');
        expect(result.confirmation).toContain('at least 5 trades and 0.8 BTC');
        expect(result.confirmation).not.toContain('approximations');
    });
    it('does not promote absorption, exhaustion, or acceptance into an entry trigger', () => {
        for (const type of ['CANDIDATE_BUY_ABSORPTION', 'CANDIDATE_SELL_EXHAUSTION', 'ACCEPTANCE_CONTINUATION'] as const) {
            expect(evaluate(frame({ events: [event({ type, status: type === 'ACCEPTANCE_CONTINUATION' ? 'CONFIRMED' : 'PROVISIONAL' })] })).state).toBe('FORMING');
        }
    });
    it('confirms a trade-backed rejection with a separate target after costs', () => {
        const result = evaluate(frame());
        expect(result.state).toBe('CONFIRMED');
        expect(result.direction).toBe('LONG');
        expect(result.target).toBe(101_000);
        expect(result.rewardRisk).toBeGreaterThan(2);
    });
    it('mirrors the bearish case and never treats the same-zone level as a target', () => {
        const result = evaluate(frame({ spot: 99_980, events: [event({ direction: 'BEARISH', type: 'PULLBACK_RETEST' })],
            levels: [level, { ...level, id: 'target', price: 99_000 }] }));
        expect(result.state).toBe('CONFIRMED');
        expect(result.direction).toBe('SHORT');
        expect(evaluate(frame({ levels: [level] })).target).toBeNull();
    });
    it('rejects future observations, expired reactions, failed holds, and crossed invalidation', () => {
        expect(evaluate(frame({ events: [event({ triggeredAtMs: now + 1 })] })).state).toBe('WATCHING');
        expect(evaluate(frame({ events: [event({ expiresAtMs: now - 1 })] })).state).toBe('EXPIRED');
        expect(evaluate(frame({ events: [event({ subType: 'FAILED_HOLD' })] })).state).toBe('INVALIDATED');
        expect(evaluate(frame({ spot: 99_000 })).state).toBe('INVALIDATED');
    });
    it('preserves the frozen reference when the developing profile moves', () => {
        const f = frame({ levels: [{ ...level, price: 100_500 }, { ...level, id: 'target', price: 101_000 }] });
        expect(evaluate(f).event?.anchorPrice).toBe(100_000);
        expect(evaluate(f).invalidation).toBe(99_985);
    });
    it('does not clear a new market frame during old-chart cleanup', () => {
        useJevLevelStore.getState().publish(frame());
        useJevLevelStore.getState().clear('BINANCE_SPOT:LIVE');
        expect(useJevLevelStore.getState().frame?.contextKey).toBe('BINANCE_PERP:LIVE');
        useJevLevelStore.getState().clear('BINANCE_PERP:LIVE');
        expect(useJevLevelStore.getState().frame).toBeNull();
    });
});

describe('timestamp anchored study coverage', () => {
    it('rejects unavailable anchors rather than silently moving them', () => {
        const bars = [{ time: 7200, closeTime: 10_799_999 }];
        expect(hasAnchoredCoverage(bars, 3600)).toBe(false);
        expect(hasAnchoredCoverage(bars, 7200)).toBe(true);
        expect(hasAnchoredCoverage(bars, 10_800)).toBe(false);
    });
    it('keeps one-hour analysis bounds fixed independently of display resolution', () => {
        expect(anchoredProfileBounds(7200, 10_800)).toEqual({ startSec: 7200, endSec: 14_400 });
        expect(anchoredProfileBounds(10_800, 7200)).toEqual(anchoredProfileBounds(7200, 10_800));
        expect(anchoredProfileBounds(86_400, 172_799).endSec).toBe(172_800);
    });
});
