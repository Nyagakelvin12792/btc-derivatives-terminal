import { calculateBlack76Greeks, normalPDF, normalCDF } from '../quant/engine';
import type { Lab } from './options-lab';
export function premium(f: number, k: number, t: number, v: number, put: boolean) {
    const w = v * Math.sqrt(t),
        s = put ? -1 : 1;
    const d = Math.log(f / k) / w + w / 2;
    return {
        price: s * (f * normalCDF(s * d) - k * normalCDF(s * (d - w))),
        vega: (f * normalPDF(d) * Math.sqrt(t)) / 100,
    };
}
// Cash delta changes valued at initial spot isolate the change in BTC hedge units.
export function portfolio(lab: Lab, crossings: number[]) {
    const { spot, factors } = lab;
    if (!factors?.length) return null;
    const byExpiry = new Map<number, number>();
    const shocks = [
        [0.99, 0, 0],
        [1.01, 0, 0],
        [0.97, 0.05, 1],
        [1.03, -0.05, 1],
    ].map(([ratio, iv, days]) => ({ ratio, iv, days, delta: 0, expired: 0, linear: 0 }));
    let net = 0,
        gross = 0,
        local = 0,
        vega = 0;
    const cuts = [
        0.7 * spot,
        ...crossings.filter((n) => n > spot * 0.7 && n < spot * 1.3).sort((a, b) => a - b),
        1.3 * spot,
    ];
    const intervals = cuts.slice(1).map((end, i) => ({ start: cuts[i], end, net: 0, gross: 0 }));
    for (const [k, put, expiry, oi, iv, basis, t] of factors) {
        if (!oi) continue;
        const type = put ? 'put' : 'call',
            f = spot * basis,
            signed = (put ? -1 : 1) * spot * oi;
        const base = calculateBlack76Greeks(f, k, t, iv, 0, type);
        const g = base.gamma * signed * f * 0.01;
        net += g;
        gross += Math.abs(g);
        if (Math.abs(k / spot - 1) <= 0.025) local += g;
        vega += premium(f, k, t, iv, !!put).vega * oi * (put ? -1 : 1);
        byExpiry.set(expiry, (byExpiry.get(expiry) ?? 0) + g);
        for (const x of shocks) {
            const years = t - x.days / 365;
            if (years <= 0) x.expired++;
            const d =
                years <= 0
                    ? 0
                    : calculateBlack76Greeks(f * x.ratio, k, years, Math.max(0.0001, iv + x.iv), 0, type).delta;
            x.delta += signed * (d - base.delta);
            x.linear += signed * (base.gamma * f * (x.ratio - 1) + base.vanna * x.iv + (base.charm * x.days) / 365);
        }
        for (const i of intervals) {
            const price = (i.start + i.end) / 2;
            const score =
                ((calculateBlack76Greeks(price * basis, k, t, iv, 0, type).gamma * price * basis * signed * price) /
                    spot) *
                0.01;
            i.net += score;
            i.gross += Math.abs(score);
        }
    }
    return { net, gross, local, vega, shocks, intervals, expiries: [...byExpiry].sort(([a], [b]) => a - b) };
}
