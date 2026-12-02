import type { PreviousExtremesContext } from './previous-extremes';
import type { JevOptionsContext } from './jev-options-context';
import type { MarketVenue } from '../binance/types';
import type { AmtLevelInput, AmtReadingEvent } from './amt-visit-analyzer';

export interface JevLevelFrame {
    contextKey: string;
    venue: MarketVenue;
    asOfMs: number;
    spot: number;
    studyReady: boolean;
    tradeHealthy: boolean;
    confirmationHealthy: boolean;
    feedIssues?: readonly string[];
    levels: readonly AmtLevelInput[];
    events: readonly AmtReadingEvent[];
    anchorTimeSec: number | null;
    profileStartSec: number | null;
    profileEndSec: number | null;
    marketContext?: JevOptionsContext;
    previousExtremes?: PreviousExtremesContext;
}

export interface JevLevelCard {
    state: 'WATCHING' | 'FORMING' | 'CONFIRMED' | 'INVALIDATED' | 'EXPIRED' | 'INSUFFICIENT_DATA';
    reaction: string;
    confirmation: string;
    direction: 'LONG' | 'SHORT' | null;
    reference: number | null;
    invalidation: number | null;
    target: number | null;
    rewardRisk: number | null;
    event: AmtReadingEvent | null;
}

/** Read observations, never invent a setup from a score or price/estimated-delta correlation. */
export function evaluateJevLevelCard(
    frame: JevLevelFrame | null,
    selectedLevelId: string | null,
    nowMs: number,
    expectedContextKey: string,
): JevLevelCard {
    const base: JevLevelCard = {
        state: 'WATCHING', reaction: 'Select a chart level to watch.',
        confirmation: 'One-hour study basis. Confirmation uses completed 15-minute candles.',
        direction: null, reference: null, invalidation: null, target: null, rewardRisk: null, event: null,
    };
    if (!frame || frame.contextKey !== expectedContextKey || !frame.studyReady ||
        nowMs - frame.asOfMs > 15_000 || frame.asOfMs > nowMs || !Number.isFinite(frame.spot) || frame.spot <= 0) {
        return { ...base, state: 'INSUFFICIENT_DATA', reaction: 'Waiting for current chart studies in this market/session.' };
    }
    const level = frame.levels.find((l) => l.id === selectedLevelId);
    if (!level) return selectedLevelId?.startsWith('options-') || selectedLevelId?.startsWith('iv-em-')
        ? { ...base, state: 'INSUFFICIENT_DATA', reaction: 'Selected options level is unavailable or stale. Wait for a current observed snapshot.' } : base;
    if (!frame.tradeHealthy || !frame.confirmationHealthy) {
        return { ...base, state: 'INSUFFICIENT_DATA', reference: level.price,
            reaction: frame.feedIssues?.length ? frame.feedIssues.join(' ') : 'Trade coverage or the 15-minute confirmation feed is unavailable, stale, or recovering.',
            confirmation: 'No order-flow confirmation until both feeds recover. Candle approximations are not confirmations.' };
    }
    const event = frame.events.filter((e) => e.contributingLevels.some((l) => l.id === level.id) &&
        e.triggeredAtMs <= nowMs).sort((a, b) => b.triggeredAtMs - a.triggeredAtMs)[0];
    if (!event) return { ...base, reference: level.price, reaction: `Watching ${level.label} for a new reaction.` };
    const result = { ...base, event, reference: event.anchorPrice, reaction: event.plainLanguageSummary };
    if (event.expiresAtMs < nowMs) return { ...result, state: 'EXPIRED', confirmation: 'Observation expired. Wait for a new visit.' };
    if (event.subType === 'FAILED_HOLD') return { ...result, state: 'INVALIDATED', confirmation: 'Acceptance failed. Reassess the level.' };
    if (event.currentVisit.dataSource !== 'AGG_TRADE_LIVE' || !Number.isFinite(event.currentVisit.tradeCount) ||
        event.currentVisit.tradeCount < 5 || !Number.isFinite(event.currentVisit.aggressiveBuyBtc) ||
        !Number.isFinite(event.currentVisit.aggressiveSellBtc) ||
        event.currentVisit.aggressiveBuyBtc + event.currentVisit.aggressiveSellBtc < 0.8) {
        return { ...result, state: 'INSUFFICIENT_DATA', confirmation: event.currentVisit.dataSource !== 'AGG_TRADE_LIVE'
            ? 'This visit used candle approximations. Live trade confirmation is required.'
            : 'Live trades observed, but this visit needs at least 5 trades and 0.8 BTC before confirmation.' };
    }
    if (event.direction === 'NEUTRAL' || event.status !== 'CONFIRMED') {
        return { ...result, state: 'FORMING', confirmation: 'Developing observation. Wait for rejection or retest confirmation on the fixed 15-minute feed.' };
    }
    // Acceptance is context. Only a confirmed rejection or pullback retest qualifies for review.
    if (event.type !== 'REJECTION' && event.type !== 'PULLBACK_RETEST') {
        return { ...result, state: 'FORMING', confirmation: 'Acceptance observed. Wait for a confirmed pullback retest.' };
    }
    const long = event.direction === 'BULLISH';
    const reference = frame.spot;
    const buffer = Math.max(5, (event.frozenZoneHigh - event.frozenZoneLow) * 0.25);
    const invalidation = Number.isFinite(event.invalidationPrice) ? event.invalidationPrice!
        : long ? event.frozenZoneLow - buffer : event.frozenZoneHigh + buffer;
    if ((long && reference <= invalidation) || (!long && reference >= invalidation)) {
        return { ...result, state: 'INVALIDATED', invalidation, confirmation: 'Price crossed the structural invalidation.' };
    }
    const target = frame.levels.filter((l) => Number.isFinite(l.price) &&
        !event.contributingLevels.some((c) => c.id === l.id) &&
        (long ? l.price > Math.max(reference, event.frozenZoneHigh) : l.price < Math.min(reference, event.frozenZoneLow)))
        .sort((a, b) => Math.abs(a.price - reference) - Math.abs(b.price - reference))[0]?.price ?? null;
    // Explicit conservative illustrative round-trip cost. No position or order is created here.
    const risk = Math.abs(reference - invalidation) + (reference + invalidation) * 0.0006;
    const reward = target === null ? null : Math.abs(target - reference) - (reference + target) * 0.0006;
    const rewardRisk = reward === null ? null : Math.max(0, reward / risk);
    return { ...result, reference, invalidation, target, rewardRisk, direction: long ? 'LONG' : 'SHORT',
        state: target !== null && rewardRisk !== null && rewardRisk >= 2 ? 'CONFIRMED' : 'FORMING',
        confirmation: target !== null && rewardRisk !== null && rewardRisk >= 2
            ? 'Reaction confirmed. Candidate for manual paper review, not an execution instruction.'
            : 'Reaction confirmed, but no structural target with at least 2R after estimated costs. Wait.' };
}
