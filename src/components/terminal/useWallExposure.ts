import { useEffect, useMemo, useState } from 'react';
import type { Lab, IndependentRankingsResult } from '../../lib/options/options-lab';
import { exposureFrame, sampleFrames, type Frame } from '../../lib/options/major-walls';
import { validFlow } from '../../lib/options/flow-freshness';

// Kept at terminal level so the comparison warms while viewing the chart.
export function useWallExposure(lab: Lab | null | undefined, rankings: IndependentRankingsResult | null,
                                scope: string, live: boolean) {
    const frame = useMemo(() => lab && rankings && live ? exposureFrame(lab, rankings, scope) : null,
        [lab, rankings, scope, live]);
    const [history, setHistory] = useState<Frame[]>([]);
    useEffect(() => {
        if (!frame || !Number.isFinite(frame.at) || !validFlow(new Date(frame.at).toISOString(), Date.now(), true)) return;
        setHistory(old => sampleFrames(old, frame));
    }, [frame]);
    return {frame, history};
}
