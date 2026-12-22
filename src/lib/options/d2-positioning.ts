import type { OptionType } from '../deribit/types';
import { calculateBlack76Greeks } from '../quant/engine';

export type DealerSignAssumption =
    | 'CALL_POS_PUT_NEG_ASSUMPTION'
    | 'INVERTED_CALL_NEG_PUT_POS'
    | 'ALL_LONG_POSITIVE';

export type CurrencyBasis = 'BTC' | 'USD';
export type SettlementBasis = 'INVERSE_BTC_SETTLED' | 'LINEAR_USD_SETTLED';
export type ContractGexStatus = 'OK' | 'EXPIRED' | 'MISSING';
export type MissingExposureStatus = 'OBSERVED' | 'ZERO' | 'MISSING';
export type ConcentrationStatus = 'OK' | 'UNAVAILABLE';
export type RankingMetric = 'OI' | 'GROSS_SIDE_GEX' | 'NET_GEX';
export type RankingStatus = 'OK' | 'EMPTY' | 'UNAVAILABLE';

export const UNVERIFIED_DEALER_SIGN_LABEL = 'ASSUMED_DEALER_SIGN_UNVERIFIED_INVENTORY' as const;

export interface OptionContractInput {
    readonly strike: number;
    readonly type: OptionType;
    readonly openInterest: number | null | undefined;
    readonly ivDecimal?: number | null;
    readonly ivPercent?: number | null;
    readonly tte: number | null | undefined;
    readonly underlyingPrice?: number | null;
    readonly expiryStr?: string;
    readonly contractMultiplier?: number;
    readonly currency?: CurrencyBasis;
}

export interface DollarGammaResult {
    readonly status: ContractGexStatus;
    readonly reason: string | null;
    readonly strike: number | null;
    readonly side: OptionType;
    readonly expiryStr: string | null;
    readonly currency: CurrencyBasis;
    readonly settlementBasis: SettlementBasis;
    readonly contractMultiplier: number | null;
    readonly normalizedOi: number | null;
    readonly ivDecimal: number | null;
    readonly ivSource: 'ivDecimal' | 'ivPercent' | null;
    readonly tte: number | null;
    readonly forward: number | null;
    readonly usedSpotFallback: boolean;
    readonly spot: number | null;
    readonly gamma: number | null;
    readonly dollarGammaPer1Pct: number | null;
    readonly grossDollarGammaPer1Pct: number | null;
    /** Both long calls and long puts have strictly non-negative gamma. */
    readonly isLongGammaPositive: true;
}

export interface SeparatedDealerExposure {
    readonly side: OptionType;
    readonly assumption: DealerSignAssumption;
    readonly assumptionLabel: string;
    readonly signMultiplier: 1 | -1;
    /** Market-derived gross exposure in USD (always >= 0 when observed). */
    readonly grossExposureUsd: number | null;
    /** Model-assumed dealer net exposure in USD (NOT observed inventory). */
    readonly estimatedDealerNetUsd: number | null;
    readonly inventoryObserved: false;
    readonly uncertaintyLabel: typeof UNVERIFIED_DEALER_SIGN_LABEL;
    readonly missingStatus: MissingExposureStatus;
    /** Positioning levels are monitoring references, never validated S/R claims. */
    readonly isSupportOrResistanceClaim: false;
}

export type ExpiryScope =
    | 'ALL'
    | string
    | readonly string[]
    | {
          readonly label: string;
          readonly expiries: ReadonlySet<string> | readonly string[];
      }
    | {
          readonly label: string;
          readonly predicate: (expiryStr: string, contract: OptionContractInput) => boolean;
      };

export interface ExpiryContribution {
    readonly expiryStr: string;
    readonly grossDollarGammaPer1Pct: number;
    readonly oi: number;
}

export interface StrikeSideAggregate {
    readonly strike: number;
    readonly side: OptionType;
    readonly oi: number;
    readonly grossDollarGammaPer1Pct: number;
    readonly estimatedDealerNetUsd: number;
    readonly contractCount: number;
    readonly expiryContributions: readonly ExpiryContribution[];
    readonly concentrationPct: number | null;
    readonly concentrationStatus: ConcentrationStatus;
}

export interface NetStrikeAggregate {
    readonly strike: number;
    readonly callOi: number;
    readonly putOi: number;
    readonly callGrossGexUsd: number;
    readonly putGrossGexUsd: number;
    readonly callEstimatedDealerNetUsd: number;
    readonly putEstimatedDealerNetUsd: number;
    readonly netGexUsd: number;
    readonly expiryContributions: readonly ExpiryContribution[];
}

export interface SideAggregateSummary {
    readonly side: OptionType;
    readonly rows: readonly StrikeSideAggregate[];
    readonly totalOi: number;
    readonly totalGrossGexUsd: number;
    readonly concentrationStatus: ConcentrationStatus;
}

export interface StrikeSideAggregationResult {
    readonly expiryScope: string;
    readonly assumption: DealerSignAssumption;
    readonly assumptionLabel: string;
    readonly inventoryObserved: false;
    readonly uncertaintyLabel: typeof UNVERIFIED_DEALER_SIGN_LABEL;
    readonly isSupportOrResistanceClaim: false;
    readonly spot: number;
    readonly totalInputContracts: number;
    readonly matchedScopeContracts: number;
    readonly eligibleContracts: number;
    readonly expiredExcluded: number;
    readonly missingExcluded: number;
    readonly spotFallbackCount: number;
    readonly call: SideAggregateSummary;
    readonly put: SideAggregateSummary;
    readonly netByStrike: readonly NetStrikeAggregate[];
}

export interface RankedStrikeItem {
    readonly rank: number;
    readonly strike: number;
    readonly side: OptionType;
    readonly metric: RankingMetric;
    /** Non-negative magnitude used for ranking. */
    readonly value: number;
    /** Signed value (negative for short-assumed dealer net gamma). */
    readonly signedValue: number;
    readonly oi: number;
    readonly grossDollarGammaPer1Pct: number;
    readonly concentrationPct: number | null;
    readonly concentrationStatus: ConcentrationStatus;
    readonly expiryContributions: readonly ExpiryContribution[];
}

export interface SideMetricRanking {
    readonly metric: RankingMetric;
    readonly metricLabel: string;
    readonly side: OptionType;
    readonly expiryScope: string;
    readonly signAssumption: DealerSignAssumption | null;
    readonly assumptionLabel: string | null;
    readonly inventoryObserved: false;
    readonly uncertaintyLabel: typeof UNVERIFIED_DEALER_SIGN_LABEL | null;
    readonly isSupportOrResistanceClaim: false;
    readonly status: RankingStatus;
    readonly ranked: readonly RankedStrikeItem[];
    readonly leader: RankedStrikeItem | null;
    readonly runner: RankedStrikeItem | null;
    readonly third: RankedStrikeItem | null;
    readonly totalSideMagnitude: number;
    readonly concentrationStatus: ConcentrationStatus;
    readonly marginTop2Pct: number | null;
}

export interface IndependentRankingOptions {
    readonly expiryScope?: ExpiryScope;
    readonly assumption?: DealerSignAssumption;
}

export interface IndependentRankingsResult {
    readonly expiryScope: string;
    readonly assumption: DealerSignAssumption;
    readonly spot: number;
    readonly aggregation: StrikeSideAggregationResult;
    readonly call: {
        readonly oi: SideMetricRanking;
        readonly grossSideGex: SideMetricRanking;
        readonly netGex: SideMetricRanking;
    };
    readonly put: {
        readonly oi: SideMetricRanking;
        readonly grossSideGex: SideMetricRanking;
        readonly netGex: SideMetricRanking;
    };
}

function isPositiveFinite(value: number | null | undefined): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isNonNegativeFinite(value: number | null | undefined): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function normalizeZero(value: number): number {
    return Object.is(value, -0) ? 0 : value;
}

function getSettlementBasis(currency: CurrencyBasis): SettlementBasis {
    return currency === 'BTC' ? 'INVERSE_BTC_SETTLED' : 'LINEAR_USD_SETTLED';
}

export function getDealerSign(side: OptionType, assumption: DealerSignAssumption): 1 | -1 {
    switch (assumption) {
        case 'CALL_POS_PUT_NEG_ASSUMPTION':
            return side === 'call' ? 1 : -1;
        case 'INVERTED_CALL_NEG_PUT_POS':
            return side === 'call' ? -1 : 1;
        case 'ALL_LONG_POSITIVE':
            return 1;
    }
}

export function getDealerAssumptionLabel(assumption: DealerSignAssumption): string {
    switch (assumption) {
        case 'CALL_POS_PUT_NEG_ASSUMPTION':
            return 'Assumed dealer sign: calls +1, puts -1 (unverified inventory)';
        case 'INVERTED_CALL_NEG_PUT_POS':
            return 'Assumed dealer sign: calls -1, puts +1 (inverted, unverified inventory)';
        case 'ALL_LONG_POSITIVE':
            return 'Assumed dealer sign: calls +1, puts +1 (all-long positive gamma)';
    }
}

function getMetricLabel(metric: RankingMetric): string {
    switch (metric) {
        case 'OI':
            return 'Open Interest (underlying-equivalent quantity)';
        case 'GROSS_SIDE_GEX':
            return 'Gross Side Dollar Gamma per 1% Move (unsigned)';
        case 'NET_GEX':
            return 'Estimated Net Dollar Gamma per 1% Move (assumed dealer sign)';
    }
}

function normalizeExpiryScope(scope: ExpiryScope): {
    readonly label: string;
    readonly matches: (expiryStr: string, contract: OptionContractInput) => boolean;
} {
    if (scope === 'ALL') {
        return { label: 'ALL', matches: () => true };
    }
    if (typeof scope === 'string') {
        return { label: scope, matches: (expiryStr) => expiryStr === scope };
    }
    if (Array.isArray(scope)) {
        const set = new Set(scope);
        const label = scope.length ? [...set].sort().join(',') : 'EMPTY_EXPIRY_SET';
        return { label, matches: (expiryStr) => set.has(expiryStr) };
    }
    const objScope = scope as {
        readonly label: string;
        readonly predicate?: (expiryStr: string, contract: OptionContractInput) => boolean;
        readonly expiries?: readonly string[] | ReadonlySet<string>;
    };
    if (objScope.predicate) {
        return { label: objScope.label, matches: objScope.predicate };
    }
    const exp = objScope.expiries ?? [];
    const set = exp instanceof Set ? exp : new Set(exp);
    return { label: objScope.label, matches: (expiryStr) => set.has(expiryStr) };
}

/**
 * D2.03: Recompute unsigned gross dollar gamma per 1% spot move for a single option contract.
 *
 * Uses Black-76 with r = 0 via `calculateBlack76Greeks` on the forward basis (`underlyingPrice`
 * when positive finite, otherwise `spot` with `usedSpotFallback: true`):
 *
 *   grossDollarGammaPer1Pct = gamma * (openInterest * contractMultiplier) * spot^2 * 0.01
 *
 * Note on settlement basis:
 * - For Deribit inverse BTC-settled contracts (`currency: 'BTC'`), `openInterest` is in BTC
 *   notional units (1 BTC per unit), so `gamma * normalizedOi * spot^2 * 0.01` gives USD delta
 *   change per 1% underlying move.
 * - For linear USD-settled contracts (`currency: 'USD'`), `contractMultiplier` scales contract
 *   count to BTC-equivalent units prior to computing dollar gamma per 1% move.
 */
export function recomputeDollarGammaPer1Pct(
    contract: OptionContractInput,
    spot: number,
): DollarGammaResult {
    const currency: CurrencyBasis = contract.currency ?? 'BTC';
    const settlementBasis = getSettlementBasis(currency);
    const expiryStr = contract.expiryStr ?? null;
    const rawMultiplier = contract.contractMultiplier ?? 1;
    const rawStrike = isPositiveFinite(contract.strike) ? contract.strike : null;
    const rawTte = typeof contract.tte === 'number' && Number.isFinite(contract.tte) ? contract.tte : null;
    const validSpot = isPositiveFinite(spot) ? spot : null;

    const makeResult = (
        status: ContractGexStatus,
        reason: string | null,
        overrides: Partial<DollarGammaResult> = {},
    ): DollarGammaResult => ({
        status,
        reason,
        strike: rawStrike,
        side: contract.type,
        expiryStr,
        currency,
        settlementBasis,
        contractMultiplier: isPositiveFinite(rawMultiplier) ? rawMultiplier : null,
        normalizedOi: null,
        ivDecimal: null,
        ivSource: null,
        tte: rawTte,
        forward: null,
        usedSpotFallback: false,
        spot: validSpot,
        gamma: status === 'EXPIRED' ? 0 : null,
        dollarGammaPer1Pct: status === 'EXPIRED' ? 0 : null,
        grossDollarGammaPer1Pct: status === 'EXPIRED' ? 0 : null,
        isLongGammaPositive: true,
        ...overrides,
    });

    if (validSpot === null) {
        return makeResult('MISSING', 'INVALID_SPOT');
    }
    if (rawStrike === null) {
        return makeResult('MISSING', 'INVALID_STRIKE');
    }
    if (!isPositiveFinite(rawMultiplier)) {
        return makeResult('MISSING', 'INVALID_CONTRACT_MULTIPLIER');
    }
    if (rawTte === null) {
        return makeResult('MISSING', 'MISSING_TTE');
    }

    const usedSpotFallback = !isPositiveFinite(contract.underlyingPrice);
    const forward = usedSpotFallback ? validSpot : contract.underlyingPrice!;

    if (rawTte <= 0) {
        const validOi = isNonNegativeFinite(contract.openInterest)
            ? normalizeZero(contract.openInterest * rawMultiplier)
            : null;
        return makeResult('EXPIRED', 'CONTRACT_EXPIRED', {
            normalizedOi: validOi,
            forward,
            usedSpotFallback,
        });
    }

    if (!isNonNegativeFinite(contract.openInterest)) {
        return makeResult('MISSING', 'INVALID_OPEN_INTEREST', { forward, usedSpotFallback });
    }
    const normalizedOi = normalizeZero(contract.openInterest * rawMultiplier);

    let ivDecimal: number | null = null;
    let ivSource: 'ivDecimal' | 'ivPercent' | null = null;

    if (typeof contract.ivDecimal === 'number' && Number.isFinite(contract.ivDecimal)) {
        if (contract.ivDecimal <= 0) {
            return makeResult('MISSING', 'NON_POSITIVE_IV', { normalizedOi, forward, usedSpotFallback });
        }
        ivDecimal = contract.ivDecimal;
        ivSource = 'ivDecimal';
    } else if (typeof contract.ivPercent === 'number' && Number.isFinite(contract.ivPercent)) {
        if (contract.ivPercent <= 0) {
            return makeResult('MISSING', 'NON_POSITIVE_IV', { normalizedOi, forward, usedSpotFallback });
        }
        ivDecimal = contract.ivPercent / 100;
        ivSource = 'ivPercent';
    } else {
        return makeResult('MISSING', 'MISSING_IV', { normalizedOi, forward, usedSpotFallback });
    }

    const greeks = calculateBlack76Greeks(forward, rawStrike, rawTte, ivDecimal, 0, contract.type);
    const gamma = normalizeZero(Math.max(0, greeks.gamma));
    const grossDollarGammaPer1Pct = normalizeZero(gamma * normalizedOi * validSpot * validSpot * 0.01);

    if (!Number.isFinite(gamma) || !Number.isFinite(grossDollarGammaPer1Pct)) {
        return makeResult('MISSING', 'NON_FINITE_GEX', {
            normalizedOi,
            ivDecimal,
            ivSource,
            forward,
            usedSpotFallback,
        });
    }

    return makeResult('OK', null, {
        normalizedOi,
        ivDecimal,
        ivSource,
        forward,
        usedSpotFallback,
        gamma,
        dollarGammaPer1Pct: grossDollarGammaPer1Pct,
        grossDollarGammaPer1Pct,
    });
}

/**
 * D2.04: Strictly separate market-derived gross exposure from unverified dealer-sign assumptions.
 *
 * Explicitly distinguishes:
 * - `OBSERVED`: positive finite gross exposure with observed OI
 * - `ZERO`: explicit zero gross exposure with observed OI
 * - `MISSING`: missing/invalid gross exposure or `hasObservedOi === false`
 */
export function separateExposureAndDealerAssumptions(
    grossExposureUsd: number | null | undefined,
    side: OptionType,
    assumption: DealerSignAssumption = 'CALL_POS_PUT_NEG_ASSUMPTION',
    hasObservedOi?: boolean,
): SeparatedDealerExposure {
    const signMultiplier = getDealerSign(side, assumption);
    const assumptionLabel = getDealerAssumptionLabel(assumption);
    const isValidGross = isNonNegativeFinite(grossExposureUsd);
    const observed = hasObservedOi === undefined ? isValidGross : hasObservedOi && isValidGross;

    if (!observed) {
        return {
            side,
            assumption,
            assumptionLabel,
            signMultiplier,
            grossExposureUsd: null,
            estimatedDealerNetUsd: null,
            inventoryObserved: false,
            uncertaintyLabel: UNVERIFIED_DEALER_SIGN_LABEL,
            missingStatus: 'MISSING',
            isSupportOrResistanceClaim: false,
        };
    }

    const cleanGross = normalizeZero(grossExposureUsd!);
    const estimatedDealerNetUsd = normalizeZero(signMultiplier * cleanGross);
    return {
        side,
        assumption,
        assumptionLabel,
        signMultiplier,
        grossExposureUsd: cleanGross,
        estimatedDealerNetUsd,
        inventoryObserved: false,
        uncertaintyLabel: UNVERIFIED_DEALER_SIGN_LABEL,
        missingStatus: cleanGross === 0 ? 'ZERO' : 'OBSERVED',
        isSupportOrResistanceClaim: false,
    };
}

/**
 * D2.05: Filter contracts by expiry scope and aggregate by (strike, side) with concentration
 * shares and deterministic tie-breaking (metric descending, then strike ascending).
 */
export function aggregateByStrikeAndSide(
    contracts: readonly OptionContractInput[],
    spot: number,
    expiryScope: ExpiryScope = 'ALL',
    assumption: DealerSignAssumption = 'CALL_POS_PUT_NEG_ASSUMPTION',
): StrikeSideAggregationResult {
    const scope = normalizeExpiryScope(expiryScope);
    const assumptionLabel = getDealerAssumptionLabel(assumption);

    interface MutableGroup {
        strike: number;
        side: OptionType;
        oi: number;
        grossDollarGammaPer1Pct: number;
        contractCount: number;
        byExpiry: Map<string, { grossDollarGammaPer1Pct: number; oi: number }>;
    }

    const callGroups = new Map<number, MutableGroup>();
    const putGroups = new Map<number, MutableGroup>();

    let matchedScopeContracts = 0;
    let eligibleContracts = 0;
    let expiredExcluded = 0;
    let missingExcluded = 0;
    let spotFallbackCount = 0;

    for (const contract of contracts) {
        const expiryStr = contract.expiryStr ?? 'UNKNOWN';
        if (!scope.matches(expiryStr, contract)) continue;
        matchedScopeContracts += 1;

        const computed = recomputeDollarGammaPer1Pct(contract, spot);
        if (computed.status === 'EXPIRED') {
            expiredExcluded += 1;
            continue;
        }
        if (computed.status === 'MISSING' || computed.strike === null || computed.grossDollarGammaPer1Pct === null || computed.normalizedOi === null) {
            missingExcluded += 1;
            continue;
        }

        eligibleContracts += 1;
        if (computed.usedSpotFallback) {
            spotFallbackCount += 1;
        }

        const bucket = computed.side === 'call' ? callGroups : putGroups;
        let group = bucket.get(computed.strike);
        if (!group) {
            group = {
                strike: computed.strike,
                side: computed.side,
                oi: 0,
                grossDollarGammaPer1Pct: 0,
                contractCount: 0,
                byExpiry: new Map(),
            };
            bucket.set(computed.strike, group);
        }

        group.oi = normalizeZero(group.oi + computed.normalizedOi);
        group.grossDollarGammaPer1Pct = normalizeZero(group.grossDollarGammaPer1Pct + computed.grossDollarGammaPer1Pct);
        group.contractCount += 1;

        const prevExpiry = group.byExpiry.get(expiryStr) ?? { grossDollarGammaPer1Pct: 0, oi: 0 };
        prevExpiry.grossDollarGammaPer1Pct = normalizeZero(prevExpiry.grossDollarGammaPer1Pct + computed.grossDollarGammaPer1Pct);
        prevExpiry.oi = normalizeZero(prevExpiry.oi + computed.normalizedOi);
        group.byExpiry.set(expiryStr, prevExpiry);
    }

    const finalizeSide = (side: OptionType, groups: Map<number, MutableGroup>): SideAggregateSummary => {
        const totalOi = normalizeZero([...groups.values()].reduce((sum, g) => sum + g.oi, 0));
        const totalGrossGexUsd = normalizeZero(
            [...groups.values()].reduce((sum, g) => sum + g.grossDollarGammaPer1Pct, 0),
        );
        const concentrationStatus: ConcentrationStatus = totalGrossGexUsd > 0 ? 'OK' : 'UNAVAILABLE';

        const rows: StrikeSideAggregate[] = [...groups.values()]
            .map((g) => {
                const separated = separateExposureAndDealerAssumptions(
                    g.grossDollarGammaPer1Pct,
                    side,
                    assumption,
                    true,
                );
                const expiryContributions: ExpiryContribution[] = [...g.byExpiry.entries()]
                    .map(([expiryStr, contrib]) => ({
                        expiryStr,
                        grossDollarGammaPer1Pct: contrib.grossDollarGammaPer1Pct,
                        oi: contrib.oi,
                    }))
                    .sort(
                        (a, b) =>
                            b.grossDollarGammaPer1Pct - a.grossDollarGammaPer1Pct ||
                            a.expiryStr.localeCompare(b.expiryStr),
                    );
                const concentrationPct =
                    totalGrossGexUsd > 0 ? (100 * Math.abs(g.grossDollarGammaPer1Pct)) / totalGrossGexUsd : null;

                return {
                    strike: g.strike,
                    side,
                    oi: g.oi,
                    grossDollarGammaPer1Pct: g.grossDollarGammaPer1Pct,
                    estimatedDealerNetUsd: separated.estimatedDealerNetUsd ?? 0,
                    contractCount: g.contractCount,
                    expiryContributions,
                    concentrationPct,
                    concentrationStatus,
                };
            })
            .sort((a, b) => b.grossDollarGammaPer1Pct - a.grossDollarGammaPer1Pct || a.strike - b.strike);

        return {
            side,
            rows,
            totalOi,
            totalGrossGexUsd,
            concentrationStatus,
        };
    };

    const call = finalizeSide('call', callGroups);
    const put = finalizeSide('put', putGroups);

    const allStrikes = new Set<number>([...callGroups.keys(), ...putGroups.keys()]);
    const callByStrike = new Map(call.rows.map((r) => [r.strike, r]));
    const putByStrike = new Map(put.rows.map((r) => [r.strike, r]));

    const netByStrike: NetStrikeAggregate[] = [...allStrikes]
        .sort((a, b) => a - b)
        .map((strike) => {
            const c = callByStrike.get(strike);
            const p = putByStrike.get(strike);
            const mergedExpiries = new Map<string, { grossDollarGammaPer1Pct: number; oi: number }>();
            for (const row of [c, p]) {
                if (!row) continue;
                for (const contrib of row.expiryContributions) {
                    const prev = mergedExpiries.get(contrib.expiryStr) ?? { grossDollarGammaPer1Pct: 0, oi: 0 };
                    prev.grossDollarGammaPer1Pct = normalizeZero(
                        prev.grossDollarGammaPer1Pct + contrib.grossDollarGammaPer1Pct,
                    );
                    prev.oi = normalizeZero(prev.oi + contrib.oi);
                    mergedExpiries.set(contrib.expiryStr, prev);
                }
            }
            const expiryContributions: ExpiryContribution[] = [...mergedExpiries.entries()]
                .map(([expiryStr, v]) => ({ expiryStr, grossDollarGammaPer1Pct: v.grossDollarGammaPer1Pct, oi: v.oi }))
                .sort(
                    (a, b) =>
                        b.grossDollarGammaPer1Pct - a.grossDollarGammaPer1Pct ||
                        a.expiryStr.localeCompare(b.expiryStr),
                );

            const callNet = c?.estimatedDealerNetUsd ?? 0;
            const putNet = p?.estimatedDealerNetUsd ?? 0;
            return {
                strike,
                callOi: c?.oi ?? 0,
                putOi: p?.oi ?? 0,
                callGrossGexUsd: c?.grossDollarGammaPer1Pct ?? 0,
                putGrossGexUsd: p?.grossDollarGammaPer1Pct ?? 0,
                callEstimatedDealerNetUsd: callNet,
                putEstimatedDealerNetUsd: putNet,
                netGexUsd: normalizeZero(callNet + putNet),
                expiryContributions,
            };
        });

    return {
        expiryScope: scope.label,
        assumption,
        assumptionLabel,
        inventoryObserved: false,
        uncertaintyLabel: UNVERIFIED_DEALER_SIGN_LABEL,
        isSupportOrResistanceClaim: false,
        spot: isPositiveFinite(spot) ? spot : Number.NaN,
        totalInputContracts: contracts.length,
        matchedScopeContracts,
        eligibleContracts,
        expiredExcluded,
        missingExcluded,
        spotFallbackCount,
        call,
        put,
        netByStrike,
    };
}

function buildSideRanking(
    metric: RankingMetric,
    side: OptionType,
    expiryScope: string,
    signAssumption: DealerSignAssumption | null,
    candidates: readonly {
        strike: number;
        value: number;
        signedValue: number;
        oi: number;
        grossDollarGammaPer1Pct: number;
        expiryContributions: readonly ExpiryContribution[];
    }[],
    totalSideMagnitude: number,
    hasEligibleData: boolean,
): SideMetricRanking {
    const cleanTotal = normalizeZero(Math.max(0, totalSideMagnitude));
    const concentrationStatus: ConcentrationStatus = cleanTotal > 0 ? 'OK' : 'UNAVAILABLE';

    const sorted = candidates
        .filter((c) => c.value > 0)
        .slice()
        .sort((a, b) => b.value - a.value || a.strike - b.strike);

    const ranked: RankedStrikeItem[] = sorted.map((item, idx) => ({
        rank: idx + 1,
        strike: item.strike,
        side,
        metric,
        value: normalizeZero(item.value),
        signedValue: normalizeZero(item.signedValue),
        oi: item.oi,
        grossDollarGammaPer1Pct: item.grossDollarGammaPer1Pct,
        concentrationPct: cleanTotal > 0 ? (100 * item.value) / cleanTotal : null,
        concentrationStatus,
        expiryContributions: item.expiryContributions,
    }));

    const leader = ranked[0] ?? null;
    const runner = ranked[1] ?? null;
    const third = ranked[2] ?? null;
    const marginTop2Pct = leader && runner && leader.value > 0 ? ((leader.value - runner.value) / leader.value) * 100 : null;
    const status: RankingStatus = !hasEligibleData ? 'UNAVAILABLE' : ranked.length > 0 ? 'OK' : 'EMPTY';

    return {
        metric,
        metricLabel: getMetricLabel(metric),
        side,
        expiryScope,
        signAssumption,
        assumptionLabel: signAssumption ? getDealerAssumptionLabel(signAssumption) : null,
        inventoryObserved: false,
        uncertaintyLabel: signAssumption ? UNVERIFIED_DEALER_SIGN_LABEL : null,
        isSupportOrResistanceClaim: false,
        status,
        ranked,
        leader,
        runner,
        third,
        totalSideMagnitude: cleanTotal,
        concentrationStatus,
        marginTop2Pct,
    };
}

/**
 * D2.02: Compute strictly independent, explicitly labeled rankings per side for:
 * - `OI` (outstanding underlying-equivalent quantity)
 * - `GROSS_SIDE_GEX` (unsigned gross gamma exposure by option side)
 * - `NET_GEX` (signed net gamma exposure under the selected dealer assumption)
 *
 * Performs ZERO silent fallback between metrics or expiry scopes.
 */
export function computeIndependentRankings(
    contracts: readonly OptionContractInput[],
    spot: number,
    options: IndependentRankingOptions = {},
): IndependentRankingsResult {
    const expiryScope = options.expiryScope ?? 'ALL';
    const assumption = options.assumption ?? 'CALL_POS_PUT_NEG_ASSUMPTION';
    const aggregation = aggregateByStrikeAndSide(contracts, spot, expiryScope, assumption);
    const hasEligibleData = aggregation.eligibleContracts > 0;

    const buildForSide = (side: OptionType) => {
        const sideAgg = side === 'call' ? aggregation.call : aggregation.put;
        const sideSign = getDealerSign(side, assumption);

        const oi = buildSideRanking(
            'OI',
            side,
            aggregation.expiryScope,
            null,
            sideAgg.rows.map((r) => ({
                strike: r.strike,
                value: r.oi,
                signedValue: r.oi,
                oi: r.oi,
                grossDollarGammaPer1Pct: r.grossDollarGammaPer1Pct,
                expiryContributions: r.expiryContributions,
            })),
            sideAgg.totalOi,
            hasEligibleData,
        );

        const grossSideGex = buildSideRanking(
            'GROSS_SIDE_GEX',
            side,
            aggregation.expiryScope,
            null,
            sideAgg.rows.map((r) => ({
                strike: r.strike,
                value: r.grossDollarGammaPer1Pct,
                signedValue: r.grossDollarGammaPer1Pct,
                oi: r.oi,
                grossDollarGammaPer1Pct: r.grossDollarGammaPer1Pct,
                expiryContributions: r.expiryContributions,
            })),
            sideAgg.totalGrossGexUsd,
            hasEligibleData,
        );

        const netCandidates = aggregation.netByStrike
            .map((r) => {
                const directionalScore = normalizeZero(sideSign * r.netGexUsd);
                return {
                    strike: r.strike,
                    value: directionalScore,
                    signedValue: r.netGexUsd,
                    oi: side === 'call' ? r.callOi : r.putOi,
                    grossDollarGammaPer1Pct: side === 'call' ? r.callGrossGexUsd : r.putGrossGexUsd,
                    expiryContributions: r.expiryContributions,
                };
            })
            .filter((r) => r.value > 0);

        const netTotal = netCandidates.reduce((sum, r) => sum + r.value, 0);

        const netGex = buildSideRanking(
            'NET_GEX',
            side,
            aggregation.expiryScope,
            assumption,
            netCandidates,
            netTotal,
            hasEligibleData,
        );

        return { oi, grossSideGex, netGex };
    };

    return {
        expiryScope: aggregation.expiryScope,
        assumption,
        spot: aggregation.spot,
        aggregation,
        call: buildForSide('call'),
        put: buildForSide('put'),
    };
}

/**
 * Select up to `count` (clamped to 0..3) wall levels from a ranking without fabricating
 * placeholders when fewer eligible strikes exist.
 */
export function selectWallLevels(ranking: SideMetricRanking, count = 3): readonly RankedStrikeItem[] {
    if (!Number.isFinite(count) || count <= 0) return [];
    const clamped = Math.min(3, Math.floor(count));
    return ranking.ranked.slice(0, clamped);
}
