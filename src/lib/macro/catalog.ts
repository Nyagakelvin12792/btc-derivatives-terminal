import { sessionDates } from './macro-calendar';

export type MacroGroup =
    | 'Liquidity'
    | 'Rates & credit'
    | 'Demand'
    | 'Fundamentals'
    | 'Positioning'
    | 'Reference';

export interface MacroMetricDefinition {
    id: string;
    name: string;
    short: string;
    group: MacroGroup;
    unit: string;
    rawUnit: string;
    provider: string;
    series?: string;
    cadence: string;
    maxAgeDays: number;
    sourceUrl: string;
    direction: 'positive' | 'negative' | 'context';
    min: number;
    max: number;
    definition: string;
    mechanism: string;
    reading: string;
    limitation: string;
    formula: string;
}

export interface MacroObservation {
    id?: string;
    metric: string;
    provider: string;
    asOf: string;
    retrievedAt: string;
    raw: number;
    value: number;
    rawUnit: string;
    unit: string;
    url: string;
    origin: 'publisher' | 'derived' | 'manual' | 'demo';
    method: string;
    metadata: Record<string, unknown>;
}

function metric(
    id: string,
    name: string,
    group: MacroGroup,
    unit: string,
    provider: string,
    definition: string,
    mechanism: string,
    reading: string,
    limitation: string,
    extra: Partial<MacroMetricDefinition> = {},
): MacroMetricDefinition {
    return {
        id,
        name,
        short: name,
        group,
        unit,
        rawUnit: unit,
        provider,
        cadence: 'daily',
        maxAgeDays: 5,
        sourceUrl: '',
        direction: 'context',
        min: -1e12,
        max: 1e12,
        definition,
        mechanism,
        reading,
        limitation,
        formula: 'Published observation; no transformation unless stated.',
        ...extra,
    };
}

const fred = (series: string, extra: Partial<MacroMetricDefinition> = {}): Partial<MacroMetricDefinition> => ({
    series,
    sourceUrl: `https://fred.stlouisfed.org/series/${series}`,
    ...extra,
});

/**
 * Unified BTC-Macros SVAF Catalog (18 core series) + UX21 Institutional Alpha Streams (4 series).
 */
export const MACRO_CATALOG: readonly MacroMetricDefinition[] = [
    metric(
        'net_liquidity',
        'US Net Liquidity Proxy',
        'Liquidity',
        '$B',
        'derived',
        'US Federal Reserve balance sheet assets minus Treasury General Account and Overnight Reverse Repo take-up.',
        'Central-bank operations, Treasury cash balances, and RRP allocation adjust bank reserves available to markets.',
        'Track the 90-day trajectory alongside component drivers; sustained expansion supports risk appetite.',
        'Not total global M2 or dedicated BTC inflows; mixed weekly/daily cadences.',
        {
            short: 'Net Liq',
            direction: 'positive',
            min: 0,
            max: 30000,
            cadence: 'weekly aligned',
            maxAgeDays: 14,
            sourceUrl: 'https://fred.stlouisfed.org/',
            formula: 'WALCL/1000 - WTREGEN/1000 - RRPONTSYD (at each WALCL date using latest prior component).',
        },
    ),
    metric(
        'walcl',
        'Fed Total Assets',
        'Liquidity',
        '$B',
        'fred',
        'Total Federal Reserve balance sheet assets reported weekly.',
        'QE asset purchases expand reserves while QT runoff drains system liquidity.',
        'Track sustained directional slope with TGA and RRP.',
        'Weekly H.4.1 release lag.',
        fred('WALCL', { short: 'WALCL', direction: 'positive', rawUnit: '$M', cadence: 'weekly', maxAgeDays: 14, min: 0, max: 30000, formula: 'WALCL ($M) / 1000' }),
    ),
    metric(
        'wtregen',
        'Treasury Cash (TGA)',
        'Liquidity',
        '$B',
        'fred',
        'Weekly average balance of the US Treasury General Account at the Federal Reserve.',
        'Treasury cash accumulation withdraws bank reserves; Treasury spending releases reserves.',
        'Rising TGA drains liquidity (-); falling TGA injects liquidity (+).',
        'Weekly average Wednesday close.',
        fred('WTREGEN', { short: 'TGA', direction: 'negative', rawUnit: '$M', cadence: 'weekly', maxAgeDays: 14, min: 0, max: 5000, formula: 'WTREGEN ($M) / 1000' }),
    ),
    metric(
        'rrponsl',
        'Overnight Reverse Repo',
        'Liquidity',
        '$B',
        'fred',
        'Federal Reserve overnight reverse-repurchase facility take-up.',
        'Sterilizes money-market liquidity; drains re-enter T-bills and collateral markets.',
        'Draining RRP cushions QT; rapid spikes absorb market cash.',
        'Cash draining RRP may stay in Treasury bills rather than crypto.',
        fred('RRPONTSYD', { short: 'ON RRP', direction: 'negative', maxAgeDays: 10, min: 0, max: 5000 }),
    ),
    metric(
        'dfii10',
        '10Y Real Yield',
        'Rates & credit',
        '%',
        'fred',
        '10-Year US Treasury inflation-indexed real yield.',
        'Higher real risk-free yields tighten financial conditions across long-duration assets.',
        '28d change > +25 bps triggers Layer 0 restrictive override.',
        'Correlates across regimes; subject to bond liquidity shocks.',
        fred('DFII10', { short: '10Y Real', direction: 'negative', maxAgeDays: 10, min: -10, max: 50 }),
    ),
    metric(
        'hy_oas',
        'US High-Yield OAS',
        'Rates & credit',
        '%',
        'fred',
        'ICE BofA US High Yield Index option-adjusted credit spread.',
        'Widening spreads signal corporate credit stress and institutional de-risking.',
        'Tight/falling spreads support risk; > +50 bps 28d widening or > 5.0% triggers Layer 0 caution/halt.',
        'Corporate bond credit proxy rather than pure crypto leverage.',
        fred('BAMLH0A0HYM2', { short: 'HY OAS', direction: 'negative', maxAgeDays: 10, min: 0, max: 100 }),
    ),
    metric(
        'dgs10',
        '10Y Treasury Yield',
        'Rates & credit',
        '%',
        'fred',
        'Nominal constant-maturity 10-year US Treasury yield.',
        'Combines real rate and breakeven inflation expectations.',
        'Compare against 10Y real yield and 10Y breakeven.',
        'Nominal increases due to growth differ from inflation scares.',
        fred('DGS10', { short: '10Y Nom', maxAgeDays: 10, min: -10, max: 50 }),
    ),
    metric(
        't10yie',
        '10Y Breakeven Inflation',
        'Rates & credit',
        '%',
        'fred',
        '10-Year Treasury market-implied inflation compensation.',
        'Captures bond-market inflation risk pricing.',
        'Track alongside nominal vs real yields.',
        'Includes inflation risk and TIPS liquidity premia.',
        fred('T10YIE', { short: '10Y BEI', maxAgeDays: 10, min: -10, max: 50 }),
    ),
    metric(
        'us_dollar',
        'Broad US Dollar Index',
        'Rates & credit',
        'index',
        'fred',
        'Federal Reserve nominal broad trade-weighted US dollar index (DTWEXBGS).',
        'Stronger USD tightens global offshore dollar funding conditions.',
        'Sustained 28d DTWEXBGS rise acts as restrictive drag.',
        'Trade-weighted index, not ICE DXY.',
        fred('DTWEXBGS', { short: 'USD Broad', direction: 'negative', maxAgeDays: 12, min: 0, max: 1000 }),
    ),
    metric(
        'btc_etf_flows',
        'US Spot BTC ETF Flows',
        'Demand',
        '$M',
        'farside',
        'Net daily USD inflows/outflows across 12 US spot Bitcoin ETF issuers.',
        'Creations absorb physical BTC supply via AP arbitrage; redemptions release supply.',
        '5-session cumulative flow > +$100M is supportive; < -$100M is restrictive.',
        'Source HTML may require manual/server refresh if Cloudflare blocks automated fetches.',
        {
            short: 'Spot ETF',
            direction: 'positive',
            cadence: 'US sessions',
            maxAgeDays: 7,
            min: -100000,
            max: 100000,
            sourceUrl: 'https://farside.co.uk/btc/',
            formula: 'Sum of 12 documented US Spot ETF issuer net flows per completed US session.',
        },
    ),
    metric(
        'stablecoin_mcap',
        'USD Stablecoin Supply',
        'Demand',
        '$B',
        'defillama',
        'Circulating market cap of USD-pegged stablecoins on DefiLlama.',
        'Expanding dry-powder stablecoin capitalization increases on-exchange settlement capacity.',
        'Read 28-day growth velocity (+ >2% constructive).',
        'Includes bridged/non-exchange supply.',
        {
            short: 'Stables',
            direction: 'positive',
            rawUnit: 'USD',
            maxAgeDays: 7,
            min: 0,
            max: 10000,
            sourceUrl: 'https://defillama.com/stablecoins',
            formula: 'DefiLlama totalCirculatingUSD.peggedUSD / 1e9',
        },
    ),
    metric(
        'coinbase_premium_bps',
        'Coinbase Premium Index',
        'Demand',
        'bps',
        'coinbase_vs_binance',
        'Spot spread between Coinbase BTC-USD and Binance BTCUSDT in basis points.',
        'Positive spread indicates US institutional/spot ETF desk bid outpacing offshore flows.',
        '> +8 bps confirms spot accumulation; < -8 bps warns US spot selling.',
        'Sensitive to temporary USD vs USDT peg shifts.',
        {
            short: 'CB Prem',
            direction: 'positive',
            maxAgeDays: 1,
            min: -500,
            max: 500,
            sourceUrl: 'https://api.exchange.coinbase.com/products/BTC-USD/ticker',
            formula: '((CoinbaseMid - BinanceSpot) / BinanceSpot) * 10000',
        },
    ),
    metric(
        'hashrate',
        'Bitcoin Network Hashrate',
        'Fundamentals',
        'TH/s',
        'coinmetrics',
        'Estimated computational work securing Bitcoin from Coin Metrics Community.',
        'Tracks miner hardware deployment and network security budget.',
        'Compare 30d vs 60d trend.',
        'Block interval variance creates short-term noise.',
        { short: 'Hashrate', maxAgeDays: 7, min: 0, max: 1e12, sourceUrl: 'https://community-api.coinmetrics.io/' },
    ),
    metric(
        'hash_ribbons',
        'Hash Ribbons Ratio (30d/60d)',
        'Fundamentals',
        'ratio',
        'derived',
        'Ratio of trailing 30-day to 60-day mean network hashrate.',
        'Recovery above 1.0 signals post-capitulation miner expansion.',
        '> 1.02 supportive; < 0.98 miner stress.',
        'Lagging multi-week health filter.',
        {
            short: 'Hash Ribbon',
            direction: 'positive',
            maxAgeDays: 7,
            min: 0,
            max: 10,
            sourceUrl: 'https://docs.coinmetrics.io/',
            formula: 'SMA30(HashRate) / SMA60(HashRate)',
        },
    ),
    metric(
        'mvrv',
        'MVRV Ratio',
        'Fundamentals',
        'ratio',
        'coinmetrics',
        'Market capitalization divided by on-chain realized capitalization (CapMVRVCur).',
        'Measures aggregate unrealized profit multiple across UTXO age bands.',
        '< 1.0 deep value zone; > 3.5 heated cycle euphoria.',
        'Provider methodology depends on UTXO entity heuristics.',
        { short: 'MVRV', maxAgeDays: 7, min: 0, max: 50, sourceUrl: 'https://docs.coinmetrics.io/' },
    ),
    metric(
        'realized_price',
        'On-Chain Realized Price proxy',
        'Fundamentals',
        'USD',
        'derived',
        'Reference BTC price divided by MVRV ratio (MarketCap / RealizedCap inverted back into spot basis).',
        'Approximates aggregate on-chain cost basis across circulating supply.',
        'Spot well above realized price reflects healthy bull cost basis support.',
        'Derived from Coin Metrics CapMVRVCur + PriceUSD.',
        { short: 'Realized Px', maxAgeDays: 7, min: 0, max: 1e7, formula: 'PriceUSD / MVRV' },
    ),
    metric(
        'miner_reserve_change',
        'Miner Outflow / Revenue Impulse',
        'Fundamentals',
        'index',
        'coinmetrics',
        'Optional manual or provider-supplied miner reserve metric; marked N/A when gated.',
        'Miner inventory liquidation vs accumulation cycles.',
        'Reviewed contextually when supplied.',
        'Automated free reserve flow requires paid Glassnode/CryptoQuant endpoint.',
        { short: 'Miner Res', maxAgeDays: 7, min: -1e7, max: 1e7, sourceUrl: 'https://cryptoquant.com/' },
    ),
    metric(
        'funding_rate',
        'Perpetual Funding (8h)',
        'Positioning',
        '%/8h',
        'okx',
        'Realized 8-hour BTC perpetual swap funding rate (OKX BTC-USDT-SWAP).',
        'Measures leveraged directional crowding between longs and shorts.',
        '|Funding| > 0.025% flags crowded leverage; > 0.05% triggers Layer 0 caution.',
        'Single major venue benchmark.',
        { short: 'Funding', rawUnit: 'fraction', maxAgeDays: 1, min: -5, max: 5, cadence: '8h', sourceUrl: 'https://www.okx.com/docs-v5/en/' },
    ),
    metric(
        'futures_open_interest',
        'Perpetual Open Interest',
        'Positioning',
        '$B',
        'okx',
        'USD notional open interest across OKX + Binance BTC perpetual swaps.',
        'Measures aggregate futures leverage inventory.',
        'Rising OI with flat/negative spot delta warns squeeze/liquidation build-up.',
        'Covers tracked venues rather than every global exchange.',
        { short: 'Perp OI', rawUnit: 'USD', maxAgeDays: 1, min: 0, max: 10000, sourceUrl: 'https://www.okx.com/docs-v5/en/' },
    ),
    metric(
        'perp_spot_basis_bps',
        'Perp-Spot Annualized Basis',
        'Positioning',
        'bps',
        'binance_futures',
        'Mark-to-index perpetual premium on Binance BTCUSDT futures.',
        'Quantifies speculative leverage appetite relative to spot index.',
        'Healthy bull carry +2..+15 bps; extreme spikes warn crowded leverage.',
        'Instantaneous snapshot across futures orderbook.',
        { short: 'Perp Basis', maxAgeDays: 1, min: -1000, max: 1000, formula: '((MarkPrice - IndexPrice) / IndexPrice) * 10000' },
    ),
    metric(
        'cme_cot_net_leveraged',
        'CME COT Leveraged Net % OI',
        'Positioning',
        '% OI',
        'cftc',
        'Weekly CFTC Commitments of Traders (CME Bitcoin Futures contract 133741) non-commercial & leveraged net positioning.',
        'Captures regulated hedge-fund/CME basis desk positioning.',
        'Positive extreme = net long positioning; large negative = CME cash-and-carry short basis.',
        'Tuesday snapshot published Fridays (3-day regulatory lag).',
        { short: 'CME COT', cadence: 'weekly', maxAgeDays: 12, min: -100, max: 100, sourceUrl: 'https://publicreporting.cftc.gov/' },
    ),
    metric(
        'fear_greed',
        'Fear & Greed Index',
        'Positioning',
        '/ 100',
        'alternative',
        'Alternative.me composite Bitcoin sentiment index (0–100).',
        'Captures retail & momentum crowd sentiment extremes.',
        '<= 25 fearful contrarian; >= 75 greedy caution.',
        'Derived partially from trailing volatility/momentum.',
        { short: 'Fear/Greed', maxAgeDays: 3, min: 0, max: 100, sourceUrl: 'https://alternative.me/crypto/fear-and-greed-index/' },
    ),
    metric(
        'btc_price',
        'BTC Reference Price',
        'Reference',
        'USD',
        'coinmetrics',
        'Coin Metrics daily BTC USD close reference.',
        'Baseline valuation anchor for realized price and MVRV comparisons.',
        'Context reference alongside live spot execution price.',
        'Daily reference close rather than live tick quote.',
        { short: 'BTC Ref', maxAgeDays: 5, min: 0, max: 1e7, sourceUrl: 'https://docs.coinmetrics.io/' },
    ),
];

export const MACRO_DEFINITIONS: Record<string, MacroMetricDefinition> = Object.fromEntries(
    MACRO_CATALOG.map((def) => [def.id, def]),
);

export const MACRO_METHOD_VERSION = 'btc-macros-svaf-2.1.0';

export function buildObservation(
    metricId: string,
    provider: string,
    asOf: string,
    raw: number,
    value: number,
    url: string,
    metadata: Record<string, unknown> = {},
    origin: MacroObservation['origin'] = 'publisher',
): MacroObservation {
    const def = MACRO_DEFINITIONS[metricId];
    return {
        id: `${metricId}:${provider}:${asOf}`,
        metric: metricId,
        provider,
        asOf,
        retrievedAt: new Date().toISOString(),
        raw,
        value,
        rawUnit: def?.rawUnit ?? '',
        unit: def?.unit ?? '',
        url,
        origin,
        method: MACRO_METHOD_VERSION,
        metadata,
    };
}

export function parseFredCsv(text: string, metricId: string): MacroObservation[] {
    const def = MACRO_DEFINITIONS[metricId];
    if (!def || def.provider !== 'fred') throw new Error(`Unknown FRED series: ${metricId}`);
    const lines = text.trim().replace(/^\uFEFF/, '').split(/\r?\n/);
    const header = lines[0]?.split(',') ?? [];
    if (!['observation_date', 'DATE'].includes(header[0]) || header[1] !== def.series) {
        throw new Error(`FRED header mismatch for ${metricId}`);
    }
    const seen = new Set<string>();
    const rows: MacroObservation[] = [];
    for (const line of lines.slice(1)) {
        const parts = line.split(',');
        if (parts.length !== 2) throw new Error('Malformed FRED CSV row');
        const [date, rawText] = parts;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || seen.has(date)) {
            throw new Error(`Invalid or duplicate FRED date: ${date}`);
        }
        seen.add(date);
        if (rawText === '.' || rawText === '') continue;
        if (!/^-?\d+(\.\d+)?$/.test(rawText)) throw new Error(`Non-numeric FRED observation: ${rawText}`);
        const raw = Number(rawText);
        const value = def.rawUnit === '$M' ? raw / 1000 : raw;
        rows.push(
            buildObservation(metricId, 'fred', date, raw, value, def.sourceUrl, {
                series: def.series,
                vintage: 'latest revised',
            }),
        );
    }
    if (rows.length === 0) throw new Error(`No usable FRED observations for ${metricId}`);
    return rows;
}

function atOrBefore(rows: readonly MacroObservation[], targetMs: number): MacroObservation | undefined {
    let lo = 0;
    let hi = rows.length - 1;
    let best: MacroObservation | undefined;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (Date.parse(rows[mid].asOf) <= targetMs) {
            best = rows[mid];
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return best;
}

export function deriveLiquidity(
    walcl: readonly MacroObservation[],
    wtregen: readonly MacroObservation[],
    rrponsl: readonly MacroObservation[],
): MacroObservation[] {
    const rows: MacroObservation[] = [];
    for (const w of walcl) {
        const wMs = Date.parse(w.asOf);
        const t = atOrBefore(wtregen, wMs);
        const r = atOrBefore(rrponsl, wMs);
        if (!t || !r || wMs - Date.parse(t.asOf) > 10 * 86_400_000 || wMs - Date.parse(r.asOf) > 7 * 86_400_000) {
            continue;
        }
        const value = Number((w.value - t.value - r.value).toFixed(3));
        rows.push(
            buildObservation(
                'net_liquidity',
                'derived',
                w.asOf,
                value,
                value,
                'https://fred.stlouisfed.org/',
                { inputs: [w.id, t.id, r.id], inputDates: [w.asOf, t.asOf, r.asOf] },
                'derived',
            ),
        );
    }
    return rows;
}

export function deriveHashRibbons(history: readonly MacroObservation[]): MacroObservation[] {
    const rows: MacroObservation[] = [];
    for (let i = 59; i < history.length; i++) {
        const window = history.slice(i - 59, i + 1);
        let contiguous = true;
        for (let k = 1; k < window.length; k++) {
            const gap = Date.parse(window[k].asOf) - Date.parse(window[k - 1].asOf);
            if (gap !== 86_400_000) {
                contiguous = false;
                break;
            }
        }
        if (!contiguous) continue;
        const longMean = window.reduce((s, row) => s + row.value, 0) / 60;
        const shortMean = window.slice(30).reduce((s, row) => s + row.value, 0) / 30;
        if (longMean <= 0) continue;
        const ratio = Number((shortMean / longMean).toFixed(5));
        rows.push(
            buildObservation(
                'hash_ribbons',
                'derived',
                history[i].asOf,
                ratio,
                ratio,
                MACRO_DEFINITIONS.hash_ribbons.sourceUrl,
                { window: 60 },
                'derived',
            ),
        );
    }
    return rows;
}

export function parseVintageCsv(text: string, series: string, vintageDate: string) {
    if (!/^[A-Z][A-Z0-9]*$/.test(series)) throw new Error('Invalid series');
    const isValidDate = (value: string) =>
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        Number.isFinite(Date.parse(value)) &&
        new Date(value).toISOString().slice(0, 10) === value;
    if (!isValidDate(vintageDate)) throw new Error('Invalid vintage date');
    const lines = text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    if (lines.shift() !== `observation_date,${series}_${vintageDate.replaceAll('-', '')}`) {
        throw new Error('Vintage header mismatch; current-vintage fallback forbidden');
    }
    let previous = '';
    const rows: { observationDate: string; rawValue: number }[] = [];
    for (const line of lines) {
        const [date, value, ...extra] = line.split(',');
        if (extra.length || !isValidDate(date) || date <= previous || date > vintageDate) {
            throw new Error('Invalid, unordered, duplicate or future observation');
        }
        previous = date;
        if (value === '.' || value === '') continue;
        if (!/^-?\d+(\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) {
            throw new Error('Invalid vintage value');
        }
        rows.push({ observationDate: date, rawValue: Number(value) });
    }
    if (rows.length === 0) throw new Error('Empty vintage');
    return {
        series,
        vintageDate,
        rows,
        earliestResearchUse: new Date(Date.parse(vintageDate) + 86_400_000).toISOString(),
    };
}

export const ETF_FUNDS = ['IBIT', 'FBTC', 'BITB', 'ARKB', 'BTCO', 'EZBC', 'BRRR', 'HODL', 'BTCW', 'MSBT', 'GBTC', 'BTC'] as const;

export function reviewEtfHtml(html: string, today: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || new Date(today).toISOString().slice(0, 10) !== today) {
        throw new Error('Invalid reference date');
    }
    const clean = (cellHtml: string) => cellHtml.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/g, ' ').trim();
    const rowCells = (rowHtml: string) =>
        [...rowHtml.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => clean(m[1]));

    const tables = [...html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)].map((m) => m[0]);
    const candidates = tables.filter((table) =>
        [...table.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)].some(
            (row) => JSON.stringify(rowCells(row[0]).slice(1, -1)) === JSON.stringify(ETF_FUNDS),
        ),
    );
    if (candidates.length !== 1) throw new Error('Expected single Farside 12-issuer ETF table');

    const parseFlow = (text: string) => {
        if (!/^(?:\d+\.\d|\(\d+\.\d\))$/.test(text)) throw new Error(`Invalid issuer flow: ${text}`);
        return text.startsWith('(') ? -Number(text.slice(1, -1)) : Number(text);
    };

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const rows: { date: string; value: number; issuerSum: number }[] = [];
    const seen = new Set<string>();

    for (const match of candidates[0].matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
        const values = rowCells(match[0]);
        const dateParts = /^(\d{2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(values[0] || '');
        if (!dateParts) continue;
        const month = months.indexOf(dateParts[2]);
        const date = `${dateParts[3]}-${String(month + 1).padStart(2, '0')}-${dateParts[1]}`;
        if (month < 0 || new Date(date).toISOString().slice(0, 10) !== date || seen.has(date)) {
            throw new Error(`Invalid or duplicate ETF date: ${date}`);
        }
        seen.add(date);
        if (values.length !== 14) throw new Error('ETF issuer column count changed');
        if (date >= today || values.slice(1).includes('-')) continue;
        const flows = values.slice(1, -1).map(parseFlow);
        const total = parseFlow(values.at(-1)!);
        const sum = flows.reduce((a, b) => a + b, 0);
        if (Math.abs(sum - total) > 0.650001) {
            throw new Error('ETF issuer sum does not reconcile with total');
        }
        rows.push({ date, value: total, issuerSum: Number(sum.toFixed(1)) });
    }

    const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
    const expected = sessionDates(yesterday, 5);
    const recent = expected ? expected.map((d) => rows.find((r) => r.date === d)).filter(Boolean) : [];
    return {
        rows: rows.sort((a, b) => a.date.localeCompare(b.date)),
        recentFiveSum: recent.length === 5 ? recent.reduce((s, r) => s + r!.value, 0) : null,
    };
}
