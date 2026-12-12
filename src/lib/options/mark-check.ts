import { premium } from './portfolio-check';
import type { NormalizedDeribitOption as Option } from '../deribit/types';
// Inverse BTC option premium in BTC. Implied carry discounts the forward price by S/F before conversion to BTC.
export function markCheck(options: Option[], asOf: number) {
    const tolerance = 0.0001;
    let checked = 0,
        outside = 0,
        sum = 0,
        floored = 0,
        clipped = 0;
    let worst: {
        instrument: string;
        mark: number;
        model: number;
        forward: number;
        error: number;
        timestamp: number | null;
    } | null = null;
    for (const o of options) {
        const f = o.underlyingPrice,
            mark = o.markBtc;
        if (o.clipped) clipped++;
        if (+o.expiryDate - asOf < 900000) floored++;
        if (!f || mark == null || !Number.isFinite(mark) || mark < 0 || o.clipped || +o.expiryDate - asOf < 900000)
            continue;
        const model = premium(f, o.strike, o.tte, o.ivDecimal, o.type === 'put').price / f;
        const error = Math.abs(mark - model);
        if (!Number.isFinite(error)) continue;
        checked++;
        sum += error;
        if (error > tolerance) outside++;
        if (!worst || worst.error < error)
            worst = { instrument: o.instrument, mark, model, forward: f, error, timestamp: o.markTime ?? null };
    }
    return {
        checked,
        outside,
        tolerance,
        mean: checked ? sum / checked : null,
        worst,
        clipped,
        floored,
        skipped: options.length - checked,
    };
}
