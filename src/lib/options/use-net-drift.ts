'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeribitDteFilter } from '../deribit/dte-filter';
import type { NetDriftSummaryV1 } from './net-drift';

export interface UseNetDriftResult {
  data: NetDriftSummaryV1 | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

/**
 * Live polling hook for real-time Deribit Call/Put/Net Options Drift (UX23).
 */
export function useNetDrift(dteFilter: DeribitDteFilter, enabled: boolean): UseNetDriftResult {
  const [data, setData] = useState<NetDriftSummaryV1 | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchDrift = useCallback(async () => {
    if (!enabled) return;
    setLoading((prev) => prev || data === null);
    try {
      const res = await fetch(`/api/options/net-drift?dte=${encodeURIComponent(dteFilter)}&count=2500`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as NetDriftSummaryV1;
      if (mountedRef.current) {
        setData(json);
        setError(null);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Failed to fetch options net drift');
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [dteFilter, enabled, data]);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    let timer: ReturnType<typeof setInterval> | null = null;
    void fetchDrift();
    timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void fetchDrift();
      }
    }, 15_000);
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [dteFilter, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    data,
    loading,
    error,
    refresh: fetchDrift,
  };
}
