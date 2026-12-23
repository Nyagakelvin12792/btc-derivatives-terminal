import { expect, it } from 'vitest';
import { gexChange, recordTrend, type WallTrend } from './wall-trend';
const t = Date.UTC(2026, 0, 1, 9);
const sample = (previous: WallTrend | null, minute: number, leader = 1, scope = 'ALL') =>
    recordTrend(previous, scope, t + minute * 60000, leader, [{ strike: 1, value: 100 }] as Parameters<
        typeof recordTrend
    >[4]);
it('compares the same strike to a complete 15 minute baseline across rank changes', () => {
    let trend = sample(null, 0);
    for (let i = 1; i < 15; i++) trend = sample(trend, i);
    expect(gexChange(trend, 1, 120)).toBeNull();
    trend = sample(trend, 15, 2);
    expect(trend.since).toEqual(trend.at);
    expect(gexChange(trend, 1, 120)).toBeCloseTo(20);
    expect(gexChange(trend, 1, 90)).toBeCloseTo(-10);
    expect(gexChange(trend, 2, 90)).toBeNull();
});
it('resets on gaps, scope changes and UTC settlement', () => {
    const first = sample(null, 0);
    expect(sample(first, 1).since).toEqual(t);
    for (const next of [sample(first, 2), sample(first, 1, 1, '7D'), sample(sample(null, -61), -60)]) {
        expect(next.since).toEqual(next.at);
        expect(next.samples).toHaveLength(1);
    }
});
