import type { Lab, Observation } from './options-lab';
import type { OrderSubmissionReceipt } from '../simulator/prop-firm-engine';
import { validFlow } from './flow-freshness';
export const sides = ['put', 'call'] as const;
type Side = (typeof sides)[number];
export function pin(lab: Lab, scope: string, kind: 'Session' | 'Setup' | 'Order', id: string, at: number) {
    if (
        !Number.isFinite(lab.asOf) ||
        lab.asOf > at ||
        !validFlow(new Date(lab.asOf).toISOString(), at, true) ||
        !lab.terms.length
    )
        return null;
    return {
        id,
        kind,
        scope,
        at,
        observed: lab.asOf,
        spot: lab.spot,
        model: 'Black-76 C+ P− v1',
        expiries: lab.terms.map((t) => t.expiry),
        put: lab.put.ranking,
        call: lab.call.ranking,
    };
}
export type Pin = NonNullable<ReturnType<typeof pin>>;
export function orderPin(lab: Lab, scope: string, r: OrderSubmissionReceipt) {
    if (r.status === 'REJECTED' || r.executionMode !== 'LIVE_PAPER') return null;
    return pin(lab, scope, 'Order', r.orderId || r.positionId || r.id, r.timestampMs);
}
export const planKey = (scope: string) => 'btc-wall-plans-v1:' + scope;
export function readPins(scope: string): Pin[] {
    const list = JSON.parse(localStorage.getItem(planKey(scope)) ?? '[]');
    if (!Array.isArray(list)) throw Error('Invalid plan store');
    return list.filter((p) => p?.scope === scope && Array.isArray(p.expiries) && Number.isFinite(p.at));
}
export function savePin(p: Pin | null) {
    if (!p) return;
    try {
        const list = readPins(p.scope);
        if (list.some((x) => x.kind === p.kind && x.id === p.id)) return;
        localStorage.setItem(planKey(p.scope), JSON.stringify([p, ...list].slice(0, 500)));
        window.dispatchEvent(new Event('btc-wall-pins'));
    } catch {
        window.dispatchEvent(new Event('btc-wall-pin-failed'));
    }
}
type Candidate = { key: string; count: number; sent: boolean };
export type Watch = {
    scope: string;
    last: Observation;
    pending: Partial<Record<Side, Candidate>>;
    sent: Record<string, number>;
};
export function advance(
    prev: Watch | undefined,
    scope: string,
    row: Observation,
    persistence: number,
    cooldownMs: number,
) {
    const notices: string[] = [];
    const state: Watch = { scope, last: row, pending: {}, sent: {} };
    if (!prev || prev.scope !== scope || prev.last.expiry !== row.expiry || row.at - prev.last.at > 120000) {
        if (prev?.scope && prev.scope !== scope) notices.push('Scope changed · ' + scope);
        else if (prev && prev.last.expiry !== row.expiry) notices.push('Front expiry changed');
        return { state, notices };
    }
    if (row.at <= prev.last.at) return { state: prev, notices };
    state.sent = { ...prev.sent };
    for (const side of sides) {
        const a = prev.last[side],
            b = row[side],
            from = a?.leader.strike,
            to = b?.leader.strike;
        const close = (b?.margin ?? 100) <= 10;
        const last = prev.pending[side];
        const event =
            from !== to
                ? !to
                    ? 'disappeared'
                    : !from
                      ? 'returned'
                      : 'moved to ' + to
                : last && !last.sent && !last.key.includes('close')
                  ? last.key
                  : close
                    ? 'close contest at ' + to
                    : null;
        if (!event) continue;
        const candidate =
            last?.key === event ? { ...last, count: last.count + 1 } : { key: event, count: 1, sent: false };
        const key = side + ':' + event;
        if (!candidate.sent && candidate.count >= persistence) {
            if (row.at - (state.sent[key] ?? -Infinity) >= cooldownMs) {
                notices.push(side + ' ' + event);
                state.sent[key] = row.at;
            }
            candidate.sent = true;
        }
        state.pending[side] = candidate;
    }
    return { state, notices };
}
