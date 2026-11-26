import {
    buildObservation,
    deriveHashRibbons,
    deriveLiquidity,
    MACRO_DEFINITIONS,
    parseFredCsv,
    reviewEtfHtml,
    type MacroObservation,
} from './catalog';
import {
    assessMacroSvaf,
    type MetricViewV1,
    type SvafOptionsHandoffV1,
} from './svaf-engine';

const CACHE_TTL_MS = 300_000;
const REQUEST_TIMEOUT_MS = 6_000;
const HISTORY_START = '2024-01-01';

export interface MacroSvafSnapshotPayload {
    views: MetricViewV1[];
    handoff: SvafOptionsHandoffV1;
    healthCounts: { usable: number; total: number; stale: number; unavailable: number };
    fetchedAt: string;
    cached: boolean;
    sourceErrors: Record<string, string>;
}

let cachedSnapshot: { expiresAtMs: number; data: Omit<MacroSvafSnapshotPayload, 'cached'> } | null = null;
let inFlightPromise: Promise<Omit<MacroSvafSnapshotPayload, 'cached'>> | null = null;

function timeoutSignal(ms = REQUEST_TIMEOUT_MS): AbortSignal | undefined {
    const asAny = AbortSignal as typeof AbortSignal & { timeout?: (duration: number) => AbortSignal };
    return asAny.timeout?.(ms);
}

async function fetchText(url: string): Promise<string> {
    const response = await fetch(url, {
        headers: { accept: 'application/json, text/csv, text/html, */*' },
        signal: timeoutSignal(),
    });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    const text = await response.text();
    if (text.length > 8_000_000) {
        throw new Error('Upstream payload exceeded 8MB safety ceiling');
    }
    return text;
}

async function fetchJson<T = unknown>(url: string): Promise<T> {
    const text = await fetchText(url);
    return JSON.parse(text) as T;
}

export async function fetchLiveMacroSvafSnapshot(forceRefresh = false): Promise<MacroSvafSnapshotPayload> {
    const nowMs = Date.now();
    if (!forceRefresh && cachedSnapshot && cachedSnapshot.expiresAtMs > nowMs) {
        return { ...cachedSnapshot.data, cached: true };
    }

    if (inFlightPromise) {
        const result = await inFlightPromise;
        return { ...result, cached: false };
    }

    inFlightPromise = collectMacroSnapshot(nowMs)
        .then((data) => {
            cachedSnapshot = {
                data,
                expiresAtMs: Date.now() + CACHE_TTL_MS,
            };
            return data;
        })
        .finally(() => {
            inFlightPromise = null;
        });

    const fresh = await inFlightPromise;
    return { ...fresh, cached: false };
}

async function collectMacroSnapshot(nowMs: number): Promise<Omit<MacroSvafSnapshotPayload, 'cached'>> {
    const histories: Record<string, MacroObservation[]> = {};
    const errors = new Map<string, string>();
    const todayIso = new Date(nowMs).toISOString().slice(0, 10);

    const pushRows = (metricId: string, rows: MacroObservation[]) => {
        if (!histories[metricId]) histories[metricId] = [];
        histories[metricId].push(...rows);
    };

    const fredIds = ['walcl', 'wtregen', 'rrponsl', 'dfii10', 'hy_oas', 'dgs10', 't10yie', 'us_dollar'] as const;
    const fredTasks = fredIds.map(async (metricId) => {
        const series = MACRO_DEFINITIONS[metricId].series!;
        try {
            const csv = await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${series}&cosd=${HISTORY_START}`);
            const rows = parseFredCsv(csv, metricId);
            pushRows(metricId, rows.slice(-180));
        } catch (err) {
            errors.set(metricId, err instanceof Error ? err.message : 'FRED failed');
        }
    });

    const stablecoinTask = (async () => {
        try {
            const payload = await fetchJson<Array<{ date?: number | string; totalCirculatingUSD?: { peggedUSD?: number } }>>(
                'https://stablecoins.llama.fi/stablecoincharts/all',
            );
            if (!Array.isArray(payload)) throw new Error('Invalid DefiLlama response');
            const rows: MacroObservation[] = [];
            for (const item of payload) {
                const tsSec = Number(item.date);
                const raw = item.totalCirculatingUSD?.peggedUSD;
                if (!Number.isFinite(tsSec) || typeof raw !== 'number' || !Number.isFinite(raw)) continue;
                const asOf = new Date(tsSec * 1000).toISOString().slice(0, 10);
                if (asOf < HISTORY_START) continue;
                rows.push(buildObservation('stablecoin_mcap', 'defillama', asOf, raw, raw / 1e9, MACRO_DEFINITIONS.stablecoin_mcap.sourceUrl));
            }
            pushRows('stablecoin_mcap', rows.slice(-180));
        } catch (err) {
            errors.set('stablecoin_mcap', err instanceof Error ? err.message : 'DefiLlama failed');
        }
    })();

    const coinMetricsCoreTask = (async () => {
        try {
            const res = await fetchJson<{ data?: Array<Record<string, unknown>> }>(
                `https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=HashRate,PriceUSD&frequency=1d&start_time=${HISTORY_START}&page_size=2000`,
            );
            if (!Array.isArray(res.data)) throw new Error('Invalid CoinMetrics payload');
            const hashRows: MacroObservation[] = [];
            const priceRows: MacroObservation[] = [];
            for (const pt of res.data) {
                const asOf = String(pt.time ?? '').slice(0, 10);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) continue;
                const hr = Number(pt.HashRate);
                const px = Number(pt.PriceUSD);
                if (Number.isFinite(hr) && hr > 0) {
                    hashRows.push(buildObservation('hashrate', 'coinmetrics', asOf, hr, hr, MACRO_DEFINITIONS.hashrate.sourceUrl));
                }
                if (Number.isFinite(px) && px > 0) {
                    priceRows.push(buildObservation('btc_price', 'coinmetrics', asOf, px, px, MACRO_DEFINITIONS.btc_price.sourceUrl));
                }
            }
            pushRows('hashrate', hashRows.slice(-180));
            pushRows('btc_price', priceRows.slice(-180));
        } catch (err) {
            errors.set('hashrate', err instanceof Error ? err.message : 'CoinMetrics failed');
            errors.set('btc_price', err instanceof Error ? err.message : 'CoinMetrics failed');
        }
    })();

    const coinMetricsMvrvTask = (async () => {
        try {
            const res = await fetchJson<{ data?: Array<Record<string, unknown>> }>(
                `https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=CapMVRVCur&frequency=1d&start_time=${HISTORY_START}&page_size=2000`,
            );
            if (!Array.isArray(res.data)) throw new Error('MVRV unavailable on community endpoint');
            const mvrvRows: MacroObservation[] = [];
            for (const pt of res.data) {
                const asOf = String(pt.time ?? '').slice(0, 10);
                const val = Number(pt.CapMVRVCur);
                if (/^\d{4}-\d{2}-\d{2}$/.test(asOf) && Number.isFinite(val) && val > 0) {
                    mvrvRows.push(buildObservation('mvrv', 'coinmetrics', asOf, val, val, MACRO_DEFINITIONS.mvrv.sourceUrl));
                }
            }
            if (mvrvRows.length === 0) throw new Error('MVRV returned 0 community rows');
            pushRows('mvrv', mvrvRows.slice(-180));
        } catch (err) {
            errors.set('mvrv', err instanceof Error ? err.message : 'MVRV unavailable');
        }
    })();

    const fearGreedTask = (async () => {
        try {
            const res = await fetchJson<{ data?: Array<{ timestamp?: string; value?: string; value_classification?: string }> }>(
                'https://api.alternative.me/fng/?limit=90',
            );
            if (!Array.isArray(res.data)) throw new Error('Invalid Alternative.me response');
            const rows: MacroObservation[] = [];
            for (const pt of res.data) {
                const ts = Number(pt.timestamp) * 1000;
                const val = Number(pt.value);
                if (!Number.isFinite(ts) || !Number.isFinite(val)) continue;
                rows.push(
                    buildObservation('fear_greed', 'alternative', new Date(ts).toISOString().slice(0, 10), val, val, MACRO_DEFINITIONS.fear_greed.sourceUrl, {
                        classification: pt.value_classification ?? '',
                    }),
                );
            }
            rows.sort((a, b) => a.asOf.localeCompare(b.asOf));
            pushRows('fear_greed', rows);
        } catch (err) {
            errors.set('fear_greed', err instanceof Error ? err.message : 'Fear & Greed failed');
        }
    })();

    const okxTask = (async () => {
        try {
            const [fundRes, oiRes] = await Promise.all([
                fetchJson<{ code?: string; data?: Array<{ realizedRate?: string; fundingRate?: string; fundingTime?: string }> }>(
                    'https://www.okx.com/api/v5/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=60',
                ),
                fetchJson<{ code?: string; data?: Array<{ oiUsd?: string; ts?: string; instId?: string }> }>(
                    'https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=BTC-USDT-SWAP',
                ),
            ]);
            if (fundRes.code === '0' && Array.isArray(fundRes.data)) {
                const fRows = [...fundRes.data]
                    .sort((a, b) => Number(a.fundingTime) - Number(b.fundingTime))
                    .map((p) => {
                        const raw = Number(p.realizedRate ?? p.fundingRate);
                        const asOf = new Date(Number(p.fundingTime)).toISOString();
                        return buildObservation('funding_rate', 'okx', asOf, raw, raw * 100, MACRO_DEFINITIONS.funding_rate.sourceUrl, {
                            intervalHours: 8,
                        });
                    })
                    .filter((r) => Number.isFinite(r.value));
                pushRows('funding_rate', fRows);
            }
            const oiPoint = oiRes.data?.[0];
            if (oiRes.code === '0' && oiPoint?.oiUsd) {
                const raw = Number(oiPoint.oiUsd);
                if (Number.isFinite(raw)) {
                    pushRows('futures_open_interest', [
                        buildObservation(
                            'futures_open_interest',
                            'okx',
                            new Date(Number(oiPoint.ts)).toISOString(),
                            raw,
                            raw / 1e9,
                            MACRO_DEFINITIONS.futures_open_interest.sourceUrl,
                        ),
                    ]);
                }
            }
        } catch (err) {
            errors.set('funding_rate', err instanceof Error ? err.message : 'OKX failed');
            errors.set('futures_open_interest', err instanceof Error ? err.message : 'OKX failed');
        }
    })();

    const coinbasePremiumAndBasisTask = (async () => {
        try {
            const [cbTicker, binSpot] = await Promise.all([
                fetchJson<{ price?: string; bid?: string; ask?: string }>('https://api.exchange.coinbase.com/products/BTC-USD/ticker'),
                fetchJson<{ price?: string }>('https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT'),
            ]);
            const cbPrice = Number(cbTicker.price);
            const bnPrice = Number(binSpot.price);
            if (Number.isFinite(cbPrice) && Number.isFinite(bnPrice) && bnPrice > 0) {
                const premBps = ((cbPrice - bnPrice) / bnPrice) * 10_000;
                pushRows('coinbase_premium_bps', [
                    buildObservation(
                        'coinbase_premium_bps',
                        'coinbase_vs_binance',
                        todayIso,
                        premBps,
                        Number(premBps.toFixed(2)),
                        MACRO_DEFINITIONS.coinbase_premium_bps.sourceUrl,
                        { coinbasePrice: cbPrice, binancePrice: bnPrice },
                    ),
                ]);
            }
        } catch (err) {
            errors.set('coinbase_premium_bps', err instanceof Error ? err.message : 'Coinbase/Binance spot spread failed');
        }

        try {
            const premIdx = await fetchJson<{ markPrice?: string; indexPrice?: string; lastFundingRate?: string }>(
                'https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT',
            );
            const mark = Number(premIdx.markPrice);
            const index = Number(premIdx.indexPrice);
            if (Number.isFinite(mark) && Number.isFinite(index) && index > 0) {
                const basisBps = ((mark - index) / index) * 10_000;
                pushRows('perp_spot_basis_bps', [
                    buildObservation(
                        'perp_spot_basis_bps',
                        'binance_futures',
                        todayIso,
                        basisBps,
                        Number(basisBps.toFixed(2)),
                        MACRO_DEFINITIONS.perp_spot_basis_bps.sourceUrl,
                        { markPrice: mark, indexPrice: index },
                    ),
                ]);
            }
        } catch (err) {
            errors.set('perp_spot_basis_bps', err instanceof Error ? err.message : 'Binance futures basis failed');
        }
    })();

    const cftcCotTask = (async () => {
        try {
            const url =
                "https://publicreporting.cftc.gov/resource/gpe5-46if.json?$where=cftc_contract_market_code='133741'&$order=report_date_as_yyyy_mm_dd%20DESC&$limit=16";
            const cotRows = await fetchJson<Array<Record<string, string>>>(url);
            if (!Array.isArray(cotRows)) throw new Error('Invalid CFTC Socrata payload');
            const parsed: MacroObservation[] = [];
            for (const row of cotRows) {
                const asOf = String(row.report_date_as_yyyy_mm_dd ?? '').slice(0, 10);
                const longPos = Number(row.noncomm_positions_long_all);
                const shortPos = Number(row.noncomm_positions_short_all);
                const oi = Number(row.open_interest_all);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || !Number.isFinite(longPos) || !Number.isFinite(shortPos) || !Number.isFinite(oi) || oi <= 0) {
                    continue;
                }
                const netPct = ((longPos - shortPos) / oi) * 100;
                parsed.push(
                    buildObservation('cme_cot_net_leveraged', 'cftc', asOf, netPct, Number(netPct.toFixed(2)), MACRO_DEFINITIONS.cme_cot_net_leveraged.sourceUrl, {
                        longPos,
                        shortPos,
                        openInterest: oi,
                    }),
                );
            }
            parsed.sort((a, b) => a.asOf.localeCompare(b.asOf));
            pushRows('cme_cot_net_leveraged', parsed);
        } catch (err) {
            errors.set('cme_cot_net_leveraged', err instanceof Error ? err.message : 'CFTC COT failed');
        }
    })();

    const farsideEtfTask = (async () => {
        try {
            const html = await fetchText('https://farside.co.uk/btc/');
            const reviewed = reviewEtfHtml(html, todayIso);
            const rows = reviewed.rows
                .slice(-60)
                .map((pt) => buildObservation('btc_etf_flows', 'farside', pt.date, pt.value, pt.value, MACRO_DEFINITIONS.btc_etf_flows.sourceUrl, { issuerSum: pt.issuerSum }));
            pushRows('btc_etf_flows', rows);
        } catch (err) {
            errors.set('btc_etf_flows', err instanceof Error ? err.message : 'Farside ETF table unavailable');
        }
    })();

    await Promise.allSettled([
        ...fredTasks,
        stablecoinTask,
        coinMetricsCoreTask,
        coinMetricsMvrvTask,
        fearGreedTask,
        okxTask,
        coinbasePremiumAndBasisTask,
        cftcCotTask,
        farsideEtfTask,
    ]);

    // Derived series: Net Liquidity, Hash Ribbons, and On-Chain Realized Price proxy
    if (histories.walcl?.length && histories.wtregen?.length && histories.rrponsl?.length) {
        histories.net_liquidity = deriveLiquidity(histories.walcl, histories.wtregen, histories.rrponsl);
    }
    if (histories.hashrate?.length >= 60) {
        histories.hash_ribbons = deriveHashRibbons(histories.hashrate);
    }
    if (histories.btc_price?.length && histories.mvrv?.length) {
        const mvrvByDate = new Map(histories.mvrv.map((m) => [m.asOf, m.value]));
        const rpRows: MacroObservation[] = [];
        for (const p of histories.btc_price) {
            const mv = mvrvByDate.get(p.asOf);
            if (mv && mv > 0) {
                const rp = p.value / mv;
                rpRows.push(buildObservation('realized_price', 'derived', p.asOf, rp, Number(rp.toFixed(2)), MACRO_DEFINITIONS.realized_price.sourceUrl, {}, 'derived'));
            }
        }
        if (rpRows.length > 0) histories.realized_price = rpRows;
    }

    const assessed = assessMacroSvaf(histories, nowMs, errors);
    return {
        ...assessed,
        fetchedAt: new Date(nowMs).toISOString(),
        sourceErrors: Object.fromEntries(errors.entries()),
    };
}
