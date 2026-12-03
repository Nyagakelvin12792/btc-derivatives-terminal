import type { NetDriftPoint } from './net-drift';
/** A negative total can have a positive change. Never borrow an observation after the window start. */
export function driftChange(series: readonly NetDriftPoint[], minutes: number, asOfMs?: number): number | null {
    const last = series.at(-1);
    if (!last) return null;
    const end = asOfMs ?? last.timestampMs;
    if (!Number.isFinite(end) || end < last.timestampMs || end - last.timestampMs > 5 * 60_000) return null;
    const cutoff = end - minutes * 60_000;
    const baseline = series.findLast(p => p.timestampMs <= cutoff);
    if (!baseline || cutoff - baseline.timestampMs > 5 * 60_000) return null;
    return last.netDriftUsd - baseline.netDriftUsd;
}
