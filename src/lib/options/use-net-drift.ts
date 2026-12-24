'use client';
import { validFlow } from './flow-freshness';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeribitDteFilter } from '../deribit/dte-filter';
import type { NetDriftSummaryV1 } from './net-drift';
export interface UseNetDriftResult {
    data: NetDriftSummaryV1 | null;
    chart: NetDriftSummaryV1 | null;
    loading: boolean;
    error: string | null;
    refresh: () => void;
}
export function useNetDrift(
    dteFilter: DeribitDteFilter,
    enabled: boolean,
    exactExpiry: string | null = null,
): UseNetDriftResult {
    const [data, setData] = useState<NetDriftSummaryV1 | null>(null);
    const [cached, cacheChart] = useState<NetDriftSummaryV1 | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [revision, setRevision] = useState(0);
    const key = useRef(dteFilter);
    key.current = dteFilter;
    const refresh = useCallback(() => setRevision((v) => v + 1), []);
    useEffect(() => {
        cacheChart(null);
        setData(null);
        setError(null);
        if (!enabled) {
            setLoading(false);
            return;
        }
        const controller = new AbortController();
        let active = true;
        let busy = false;
        const fetchDrift = async () => {
            if (busy) return;
            busy = true;
            setLoading(true);
            try {
                const res = await fetch(
                    `/api/options/net-drift?dte=${encodeURIComponent(dteFilter)}&range=24h${exactExpiry ? '&expiry=' + encodeURIComponent(exactExpiry) : ''}`,
                    { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]) },
                );
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const json = (await res.json()) as NetDriftSummaryV1;
                if (!validFlow(json.fetchedAt, Date.now(), dteFilter !== 'ALL' || !!exactExpiry))
                    throw Error('Stale flow or expired selection');
                if (active && key.current === dteFilter) {
                    if (json.coverageStatus === 'UNAVAILABLE') throw Error('Options tape unavailable');
                    cacheChart(json);
                    setData(json);
                    setError(null);
                }
            } catch (err) {
                if (active) {
                    setData(null);
                    setError(err instanceof Error ? err.message : 'Flow unavailable');
                }
            } finally {
                busy = false;
                if (active) setLoading(false);
            }
        };
        void fetchDrift();
        const timer = setInterval(() => {
            if (document.visibilityState === 'visible') void fetchDrift();
        }, 15_000);
        const wake = () => {
            if (document.visibilityState === 'visible') {
                setData((old) =>
                    old && validFlow(old.fetchedAt, Date.now(), dteFilter !== 'ALL' || !!exactExpiry) ? old : null,
                );
                void fetchDrift();
            }
        };
        document.addEventListener('visibilitychange', wake);
        return () => {
            document.removeEventListener('visibilitychange', wake);
            active = false;
            controller.abort();
            clearInterval(timer);
        };
    }, [dteFilter, enabled, revision, exactExpiry]);
    // Cache is for drawing only. No previous signal or wall enters the live API.
    const held = enabled && error && cached?.dteBucket === dteFilter && (cached.exactExpiry ?? null) === exactExpiry
        ? {...cached,displayOnly:true,wallFlows15m:null,wallLevels:[],recentPrints:[],
            recent15mDriftUsd:null,recent60mDriftUsd:null,historyComplete:false} : null;
    return {
        chart: enabled && data?.dteBucket === dteFilter && (data.exactExpiry??null)===exactExpiry ? data : held,
        data: enabled && data?.dteBucket === dteFilter && (data.exactExpiry ?? null) === exactExpiry ? data : null,
        loading,
        error,
        refresh,
    };
}
