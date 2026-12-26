import { useState, useMemo } from 'react';
import { stabilize, type Display } from '../../lib/options/wall-motion';
import type { RankedStrikeItem } from '../../lib/options/d2-positioning';

export function useStableWalls(
    raw: readonly RankedStrikeItem[],
    count: number,
    key: string,
    at: number,
    live: boolean,
) {
    const [last, save] = useState<Display>();
    const current =
        !live || !Number.isFinite(at) || !raw.length
            ? undefined
            : last?.key === key && last.at === at
              ? last
              : stabilize(last, key, at, raw, count);
    if (current !== last) save(current);
    return useMemo(
        () =>
            !current
                ? raw.slice(0, count)
                : current.seats.flatMap(({ strike }, i) => {
                      const item = raw.find((r) => r.strike === strike);
                      return item ? [{ ...item, rank: i + 1 }] : [];
                  }),
        [current, raw, count],
    );
}
