import { rankSample } from './wall-motion';
import { observeRanks } from './wall-validation';
import { trainResearch, validResearchRow } from './wall-research';
import type { BinanceMarketBar, BinanceDepthSnapshot } from '../binance/types';
import type { ClassifiedTradeV1 } from '../orderflow/contracts';
import { rankOptionSnapshot } from './call-walls';
import { exposureFrame, isZeroDteLab, type Frame, type WallFlow } from './major-walls';
import type { Lab } from './options-lab';
import { closedMinutes, minute } from './wall-confluence';
import { advance, emptyBook, freeze, snapshot, train, type Book, type Fit } from './wall-validation';

export const cloudDte = '0D' as const;
type State = Omit<Book, 'events'> & { scope: typeof cloudDte; trained: number; fit: Fit; chainAt: number };
export type Claim = {
    slot: number;
    state: Partial<State>;
    history: Frame[];
    events: Book['events'];
};
export type CloudReport = Pick<State, 'fit' | 'last'> & {
    scope: typeof cloudDte;
    started: number;
    missed: number;
    total: number;
    minutes: number;
    flows: number;
    events: Book['events'];
};

export function collectMinute(
    claim: Claim,
    lab: Lab,
    bars: BinanceMarketBar[],
    flows: WallFlow[] | null,
    trades: ClassifiedTradeV1[],
    captured: number,
    depthSnapshot?: BinanceDepthSnapshot,
) {
    const { slot, state } = claim;
    const events = claim.events.filter(validResearchRow);
    if (
        slot % minute ||
        captured < slot ||
        captured >= slot + minute ||
        (state.last ?? 0) >= slot ||
        !Number.isFinite(lab.asOf) ||
        lab.asOf < slot ||
        lab.asOf > captured
    )
        throw Error('Stale observation');
    const expiry = lab.factors[0]?.[2];
    if (!isZeroDteLab(lab, captured) || (state.last && state.scope !== cloudDte)) {
        throw Error('Expected one live 0DTE expiry');
    }
    const tape = closedMinutes(bars, slot);
    const rankings = rankOptionSnapshot(lab, cloudDte);
    if (!tape || !rankings) throw Error('Missing closed bars or rankings');
    const frame = exposureFrame(lab, rankings, cloudDte);
    const elapsed = frame.at - (state.chainAt ?? 0);
    const session = (t: number) => Math.floor((t - 28800000) / 86400000);
    const history =
        state.last === slot - minute &&
        elapsed >= 30000 &&
        elapsed <= 90000 &&
        session(frame.at) === session(state.last)
            ? claim.history
            : [];
    if (expiry > slot - 15 * minute + 86400000) flows = null;
    const rows = snapshot(frame, history, rankings, { call: 2, put: 2 }, lab.spot, tape, flows);
    if (!rows.some((r) => r.side === 'put') || !rows.some((r) => r.side === 'call'))
        throw Error('Missing wall side');
    const trained = Math.floor(slot / 86400000);
    // Claim supplies all events on the first tick of a UTC day. Only unfinished
    // cases need to travel between the worker and the store on other ticks.
    const fit = state.trained === trained ? (state.fit ?? null) : train(events, captured);
    const research =
        state.trained === trained && state.research ? state.research : trainResearch(events, captured);
    const pending = events.filter((e) => e.checked < 60);
    const book: Book = {
        ...emptyBook(),
        ...state,
        queue: (state.queue ?? []).filter(validResearchRow),
        research,
        events: pending,
    };
    const rawRanks = rankSample(frame,expiry);
    observeRanks(book,rows,rawRanks);
    advance(
        book,
        bars,
        slot,
        freeze(rows, captured, frame.at, fit, research),
        captured,
        trades,
        'BINANCE_PERP',
        rows,
        depthSnapshot,
    );
    const { last, queue, blocked } = book;
    // Keep both sides of monitored strikes for exact 5/15m comparisons.
    // New ranks without a matching historical frame warm up from scratch.
    const levels: Frame['levels'] = {};
    for (const { strike } of rows) {
        for (const key of ['call/' + strike, 'put/' + strike]) {
            const level = frame.levels[key];
            if (level) levels[key] = { ...level, expiries: [] };
        }
    }
    return {
        state: {
            scope: cloudDte,
            ranks:book.ranks,
            monitored: book.monitored,
            last,
            queue,
            blocked,
            trained,
            fit,
            research,
            depth: book.depth,
            chainAt: frame.at,
        },
        frame: { ...frame, levels },
        events: book.events,
        flow: flows !== null,
        observation: {
            rawRanks,
            captured,
            expiry,
            cvd: tape.delta,
            close: tape.close,
            spot: lab.spot,
            walls: rows.map(({ side, strike, strength, flow, baseline }) => ({
                side,
                strike,
                strength,
                flow,
                baseline,
            })),
        },
    };
}
