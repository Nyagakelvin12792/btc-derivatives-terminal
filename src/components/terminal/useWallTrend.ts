import { useEffect, useRef, useState } from 'react';
import type { IndependentRankingsResult } from '../../lib/options/options-lab';
import { recordTrend, type WallTrend } from '../../lib/options/wall-trend';
import { validFlow } from '../../lib/options/flow-freshness';
import { useUx21Store } from '../../lib/dashboard/ux21-store';

const key = 'beatcoin-call-trend-v1';
export function useWallTrend(rankings: IndependentRankingsResult | null, scope: string, at?: number) {
    const metric = useUx21Store((s) => s.optionsWallMetric);
    const id = scope + '|' + metric;
    const previous = useRef<WallTrend | null>(null);
    const [trend, setTrend] = useState<WallTrend | null>(null);
    useEffect(() => {
        const call = rankings?.call;
        const leader = (metric === 'OI' ? call?.oi : metric === 'NET_GEX' ? call?.netGex : call?.grossSideGex)?.leader;
        if (!at || !call || !leader || !validFlow(new Date(at).toISOString(), Date.now(), true)) {
            setTrend(null);
            return;
        }
        let next: WallTrend;
        try {
            const saved = previous.current ?? JSON.parse(sessionStorage.getItem(key) ?? 'null');
            next = recordTrend(saved, id, at, leader.strike, call.grossSideGex.ranked);
        } catch {
            next = recordTrend(null, id, at, leader.strike, call.grossSideGex.ranked);
        }
        previous.current = next;
        setTrend(next);
        try {
            sessionStorage.setItem(key, JSON.stringify(next));
        } catch {
            /* Memory still works without storage. */
        }
    }, [rankings, id, metric, at]);
    return trend?.scope === id && trend.at === at ? trend : null;
}
