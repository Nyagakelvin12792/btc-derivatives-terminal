
/** Manual anchors are timestamps. Reject missing coverage rather than silently clamping the anchor. */
export function hasAnchoredCoverage(bars: readonly { time: number; closeTime?: number }[], anchorSec: number): boolean {
    return Number.isFinite(anchorSec) && anchorSec > 0 && bars.length > 0 &&
        Number(bars[0].time) <= anchorSec && (bars[bars.length - 1].closeTime ?? (Number(bars[bars.length - 1].time) + 3600) * 1000 - 1) >= anchorSec * 1000;
}

/** One-hour analysis bounds remain identical when only display resolution changes. */
export function anchoredProfileBounds(startSec: number, endSec: number): { startSec: number; endSec: number } {
    const last = Math.max(startSec, endSec);
    // Session presets store the final second; manual ranges store the final candle open.
    return { startSec: Math.min(startSec, endSec), endSec: last + (last % 3600 === 3599 ? 1 : 3600) };
}

/** The expected-move anchor uses the fixed study feed, never the displayed timeframe's loading state. */
export function utcDayOpen(bars: readonly { time: number; open: number }[], asOfMs: number): number | undefined {
    const startSec = Math.floor(asOfMs / 86_400_000) * 86_400;
    const open = bars.find((bar) => Number(bar.time) === startSec)?.open;
    return open !== undefined && Number.isFinite(open) && open > 0 ? open : undefined;
}
