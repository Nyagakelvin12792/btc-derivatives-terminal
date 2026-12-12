import { it, expect } from 'vitest';
import { advance, orderPin, pin } from './wall-plans';
import { buildDemoTerrainDataContract } from '../terrain/engine';
import { observe } from './options-lab';
import { markCheck } from './mark-check';
import { normalizeBookSummaryPayload, normalizeDeribitOptionsStrict } from '../deribit/normalization';
import type { OrderSubmissionReceipt } from '../simulator/prop-firm-engine';
const t = Date.parse('2026-12-12T15:00Z');
const lab = buildDemoTerrainDataContract(53000, new Date(t)).lab!;
function row(i: number, k: number) {
    const x = structuredClone(observe(lab, lab.terms[0].expiry));
    x.at = t + i * 10000;
    x.call = null;
    if (!k) x.put = null;
    else {
        x.put!.leader.strike = k;
        x.put!.margin = 25;
    }
    return x;
}
it('delays alerts without suppressing snapshots, never mixes scopes', () => {
    const a = advance(undefined, '0D', row(0, 50000), 2, 300000);
    const b = advance(a.state, '0D', row(1, 52000), 2, 300000);
    expect(b.notices).toEqual([]);
    expect(b.state.last.put?.leader.strike).toBe(52000);
    const c = advance(b.state, '0D', row(2, 52000), 2, 300000);
    expect(c.notices).toEqual(['put moved to 52000']);
    expect(advance(c.state, 'ALL', row(3, 50000), 1, 0).notices).toEqual(['Scope changed · ALL']);
    const d = advance(c.state, '0D', row(3, 50000), 1, 300000);
    expect(advance(d.state, '0D', row(4, 52000), 1, 300000).notices).toEqual([]);
    expect(advance(d.state, '0D', row(4, 0), 1, 0).notices).toEqual(['put disappeared']);
    expect(advance(d.state, '0D', row(20, 52000), 1, 0).notices).toEqual([]);
});
it('pins all three accepted order types and rejects stale, replay and future evidence', () => {
    for (const orderType of ['MARKET', 'LIMIT', 'STOP']) {
        const r = {
            id: 'r',
            orderId: 'o',
            orderType,
            status: orderType === 'MARKET' ? 'FILLED' : 'WORKING',
            executionMode: 'LIVE_PAPER',
            timestampMs: t + 250,
        } as OrderSubmissionReceipt;
        expect(orderPin(lab, 'ALL', r)).toMatchObject({
            kind: 'Order',
            id: 'o',
            observed: t,
            put: lab.put.ranking,
            call: lab.call.ranking,
        });
        expect(orderPin(lab, 'ALL', { ...r, status: 'REJECTED' })).toBeNull();
        expect(orderPin(lab, 'ALL', { ...r, executionMode: 'REPLAY' })).toBeNull();
    }
    expect(pin(lab, 'ALL', 'Setup', 'id', t - 1)).toBeNull();
    expect(pin(lab, 'ALL', 'Setup', 'id', t + 91000)).toBeNull();
});
it('checks inverse BTC marks with forward discount and excludes clipped values', () => {
    const items = normalizeBookSummaryPayload({
        result: [50, 500].map((mark_iv) => ({
            mark_iv,
            mark_price: 0.08,
            creation_timestamp: t,
            underlying_price: 50000,
            instrument_name: 'BTC-25DEC26-50000-C',
            volume: 1,
            open_interest: 20,
        })),
    });
    const { options } = normalizeDeribitOptionsStrict(items, new Date(t));
    const result = markCheck(options, t);
    expect(result).toMatchObject({
        checked: 1,
        clipped: 1,
        skipped: 1,
        outside: 1,
        worst: { timestamp: t, mark: 0.08 },
    });
    expect(result.worst!.model).toBeCloseTo(0.03735, 3);
});
