import { logicalIndexToTime, timeToLogicalIndex } from './drawing-model';

export function translateRange(
    range: { from: number; to: number },
    source: readonly number[],
    target: readonly number[],
    step: number,
    otherStep: number,
) {
    if (!source.length || !target.length) return null;
    const translate = (index: number) => {
        const utc = logicalIndexToTime(source, index, step);
        return utc === null ? null : timeToLogicalIndex(target, utc, otherStep);
    };
    const from = translate(range.from),
        to = translate(range.to);
    if (from === null || to === null || to <= from || to < 0 || from > target.length) return null;
    return { from, to };
}

// A strict five-bar pivot is visible only after both right-hand bars close.
export function confirmedOrigins<T extends { time: number; high: number; low: number }>(
    bars: readonly T[],
    seconds: number,
    asOf: number,
) {
    const result: { side: 'high' | 'low'; time: number; price: number }[] = [];
    for (const side of ['high', 'low'] as const) {
        for (let i = bars.length - 3; i >= 2; i--) {
            const pivot = bars[i];
            if (bars[i + 2].time + seconds > asOf) continue;
            if (
                [-2, -1, 1, 2].every((offset) => {
                    const b = bars[i + offset];
                    return (
                        b.time === pivot.time + offset * seconds &&
                        (side === 'high' ? b.high < pivot.high : b.low > pivot.low)
                    );
                })
            ) {
                result.push({ side, time: pivot.time, price: pivot[side] });
                break;
            }
        }
    }
    return result;
}

export function reorder<T>(stack: T[], from: T, to: T) {
    const result = stack.slice();
    if (!stack.includes(from) || !stack.includes(to)) return result;
    result.splice(stack.indexOf(from), 1);
    result.splice(stack.indexOf(to), 0, from);
    return result;
}
