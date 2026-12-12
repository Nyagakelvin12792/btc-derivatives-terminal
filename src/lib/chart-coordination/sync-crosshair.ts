import type { IChartApi } from 'lightweight-charts';

// A data update can replay the pointer before the receiving pane has any
// visible prices. Never ask Lightweight Charts for a synthetic point then.
export function syncCrosshair(chart: IChartApi, ...args: Parameters<IChartApi['setCrosshairPosition']>) {
    const [price, time, series] = args;
    if (!Number.isFinite(price) || !Number.isFinite(Number(time))) return false;
    if (chart.timeScale().timeToCoordinate(time) == null || series.priceToCoordinate(price) == null) return false;
    try {
        chart.setCrosshairPosition(...args);
        return true;
    } catch (error) {
        // The pane's default scale can still be empty when the target series
        // uses another scale. Retry on the next pointer event after layout.
        if (error instanceof Error && error.message === 'Value is null') return false;
        throw error;
    }
}
