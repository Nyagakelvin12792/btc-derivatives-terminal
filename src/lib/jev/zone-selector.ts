export type JevZoneLevelKind =
  | 'VAH'
  | 'VAL'
  | 'POC'
  | 'VWAP_BAND'
  | 'PRIOR_EXTREME'
  | 'USER_ZONE'
  | 'GAMMA_CONCENTRATION'
  | 'EXPECTED_MOVE';

export type JevEvidenceFamily =
  | 'AUCTION_PROFILE'
  | 'ANCHORED_MEAN'
  | 'PRIOR_STRUCTURE'
  | 'USER_LEVEL'
  | 'OPTIONS_POSITIONING';

export type JevZoneSide = 'ABOVE' | 'BELOW' | 'AT_SPOT';

export const DEFAULT_MAX_DISTANCE_BPS = 400;
export const DEFAULT_CLUSTER_GAP_USD = 250;
export const DEFAULT_MAX_ZONES = 3;

/**
 * F.03: Maps each raw level kind into its independent evidence family so
 * correlated levels (e.g., VAH + POC, or Call Wall + Expected Move) cannot
 * masquerade as multiple independent votes.
 */
export const JEV_LEVEL_FAMILY_MAP: Readonly<
  Record<JevZoneLevelKind, JevEvidenceFamily>
> = {
  VAH: 'AUCTION_PROFILE',
  VAL: 'AUCTION_PROFILE',
  POC: 'AUCTION_PROFILE',
  VWAP_BAND: 'ANCHORED_MEAN',
  PRIOR_EXTREME: 'PRIOR_STRUCTURE',
  USER_ZONE: 'USER_LEVEL',
  GAMMA_CONCENTRATION: 'OPTIONS_POSITIONING',
  EXPECTED_MOVE: 'OPTIONS_POSITIONING',
};

export interface JevZoneLevelInput {
  readonly id?: string;
  readonly label: string;
  readonly kind: JevZoneLevelKind;
  readonly price: number;
  readonly source?: string;
  readonly timestampMs?: number;
}

export interface NormalizedZoneLevel {
  readonly id: string;
  readonly label: string;
  readonly kind: JevZoneLevelKind;
  readonly evidenceFamily: JevEvidenceFamily;
  readonly price: number;
  readonly source: string | null;
  readonly timestampMs: number | null;
}

export interface SelectZonesOptions {
  /** Maximum distance from spot in basis points (default: 400 bps = 4%). */
  readonly maxDistanceBps?: number;
  /** Maximum adjacent gap in USD when clustering sorted levels (default: 250). */
  readonly clusterGapUsd?: number;
  /**
   * Optional adjacent clustering gap expressed in basis points relative to spot.
   * When provided as a finite non-negative number, takes precedence over clusterGapUsd.
   */
  readonly clusterGapBps?: number;
  /** Maximum number of zones returned (default: 3). Never invents fake zones. */
  readonly maxZones?: number;
  /** Minimum independent evidence families required to keep a zone (default: 1). */
  readonly minVotes?: number;
}

export interface SelectedZone {
  readonly zoneId: string;
  readonly zoneLow: number;
  readonly zoneHigh: number;
  readonly centerPrice: number;
  readonly distanceBps: number;
  readonly side: JevZoneSide;
  readonly contributingLevels: readonly NormalizedZoneLevel[];
  readonly independentEvidenceFamilies: readonly JevEvidenceFamily[];
  readonly independentVoteCount: number;
  readonly correlatedLevelsCollapsed: number;
  readonly summary: string;
}

export function getEvidenceFamilyForLevelKind(
  kind: JevZoneLevelKind,
): JevEvidenceFamily {
  return JEV_LEVEL_FAMILY_MAP[kind];
}

function isValidLevelKind(kind: unknown): kind is JevZoneLevelKind {
  return (
    typeof kind === 'string' &&
    Object.prototype.hasOwnProperty.call(JEV_LEVEL_FAMILY_MAP, kind)
  );
}

function normalizePrice(price: number): number {
  return Object.is(price, -0) ? 0 : price;
}

function formatUsdDeterministic(price: number): string {
  const isInteger = Number.isInteger(price);
  const fixed = isInteger ? String(price) : price.toFixed(2).replace(/\.?0+$/, '');
  const [intPart, decPart] = fixed.split('.');
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decPart !== undefined ? `$${withCommas}.${decPart}` : `$${withCommas}`;
}

function formatIdNumber(price: number): string {
  return Number.isInteger(price)
    ? String(price)
    : price.toFixed(2).replace(/\.?0+$/, '');
}

function roundBps(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareNormalizedLevels(
  a: NormalizedZoneLevel,
  b: NormalizedZoneLevel,
): number {
  if (a.price !== b.price) {
    return a.price - b.price;
  }
  const kindCmp = compareStrings(a.kind, b.kind);
  if (kindCmp !== 0) return kindCmp;
  const labelCmp = compareStrings(a.label, b.label);
  if (labelCmp !== 0) return labelCmp;
  const idCmp = compareStrings(a.id, b.id);
  if (idCmp !== 0) return idCmp;
  return compareStrings(a.source ?? '', b.source ?? '');
}

function resolveClusterGapUsd(
  spot: number,
  options: SelectZonesOptions | undefined,
): number {
  if (
    options?.clusterGapBps !== undefined &&
    Number.isFinite(options.clusterGapBps) &&
    options.clusterGapBps >= 0
  ) {
    return (spot * options.clusterGapBps) / 10_000;
  }
  if (
    options?.clusterGapUsd !== undefined &&
    Number.isFinite(options.clusterGapUsd) &&
    options.clusterGapUsd >= 0
  ) {
    return options.clusterGapUsd;
  }
  return DEFAULT_CLUSTER_GAP_USD;
}

function buildZoneSummary(
  zoneLow: number,
  zoneHigh: number,
  families: readonly JevEvidenceFamily[],
  levelCount: number,
  correlatedLevelsCollapsed: number,
): string {
  const rangeText =
    zoneLow === zoneHigh
      ? formatUsdDeterministic(zoneLow)
      : `${formatUsdDeterministic(zoneLow)}–${formatUsdDeterministic(zoneHigh)}`;
  const familyWord = families.length === 1 ? 'family' : 'families';
  const levelWord = levelCount === 1 ? 'level' : 'levels';
  const base = `${rangeText} · ${families.length} independent ${familyWord} (${families.join(', ')}) · ${levelCount} ${levelWord}`;
  if (correlatedLevelsCollapsed > 0) {
    return `${base} · ${correlatedLevelsCollapsed} correlated collapsed`;
  }
  return base;
}

/**
 * F.03: Clusters nearby finite positive levels around spot into explainable
 * confluence zones with deduplicated independent evidence family counts.
 * Fails closed to `[]` when spot or levels are invalid, empty, or too far away.
 */
export function selectSignificantNearbyZones(
  levels: readonly JevZoneLevelInput[] | null | undefined,
  spot: number,
  options?: SelectZonesOptions,
): SelectedZone[] {
  if (!Number.isFinite(spot) || spot <= 0) {
    return [];
  }
  if (!Array.isArray(levels) || levels.length === 0) {
    return [];
  }
  const safeLevels: readonly JevZoneLevelInput[] = levels;

  const maxDistanceBps =
    options?.maxDistanceBps !== undefined &&
    Number.isFinite(options.maxDistanceBps) &&
    options.maxDistanceBps >= 0
      ? options.maxDistanceBps
      : DEFAULT_MAX_DISTANCE_BPS;

  const maxZones =
    options?.maxZones !== undefined && Number.isFinite(options.maxZones)
      ? Math.floor(options.maxZones)
      : DEFAULT_MAX_ZONES;

  if (maxZones <= 0) {
    return [];
  }

  const minVotes =
    options?.minVotes !== undefined &&
    Number.isFinite(options.minVotes) &&
    options.minVotes >= 1
      ? Math.floor(options.minVotes)
      : 1;

  const clusterGapUsd = resolveClusterGapUsd(spot, options);

  const normalized: NormalizedZoneLevel[] = [];
  for (let i = 0; i < safeLevels.length; i += 1) {
    const raw = safeLevels[i];
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    if (!isValidLevelKind(raw.kind)) {
      continue;
    }
    if (typeof raw.price !== 'number' || !Number.isFinite(raw.price) || raw.price <= 0) {
      continue;
    }
    const price = normalizePrice(raw.price);
    const distBps = (Math.abs(price - spot) / spot) * 10_000;
    if (distBps > maxDistanceBps) {
      continue;
    }

    const label =
      typeof raw.label === 'string' && raw.label.trim().length > 0
        ? raw.label.trim()
        : raw.kind;
    const id =
      typeof raw.id === 'string' && raw.id.trim().length > 0
        ? raw.id.trim()
        : `${raw.kind}:${formatIdNumber(price)}:${label}`;
    const source =
      typeof raw.source === 'string' && raw.source.trim().length > 0
        ? raw.source.trim()
        : null;
    const timestampMs =
      typeof raw.timestampMs === 'number' && Number.isFinite(raw.timestampMs)
        ? Object.is(raw.timestampMs, -0)
          ? 0
          : raw.timestampMs
        : null;

    normalized.push({
      id,
      label,
      kind: raw.kind,
      evidenceFamily: JEV_LEVEL_FAMILY_MAP[raw.kind],
      price,
      source,
      timestampMs,
    });
  }

  if (normalized.length === 0) {
    return [];
  }

  normalized.sort(compareNormalizedLevels);

  const clusters: NormalizedZoneLevel[][] = [[normalized[0]]];
  for (let i = 1; i < normalized.length; i += 1) {
    const level = normalized[i];
    const currentCluster = clusters[clusters.length - 1];
    const previousLevel = currentCluster[currentCluster.length - 1];
    if (level.price - previousLevel.price <= clusterGapUsd) {
      currentCluster.push(level);
    } else {
      clusters.push([level]);
    }
  }

  const zones: SelectedZone[] = [];
  for (const cluster of clusters) {
    const zoneLow = cluster[0].price;
    const zoneHigh = cluster[cluster.length - 1].price;
    const centerPrice = normalizePrice((zoneLow + zoneHigh) / 2);

    const familySet = new Set<JevEvidenceFamily>();
    for (const level of cluster) {
      familySet.add(level.evidenceFamily);
    }
    const independentEvidenceFamilies = Array.from(familySet).sort(compareStrings);
    const independentVoteCount = independentEvidenceFamilies.length;

    if (independentVoteCount < minVotes) {
      continue;
    }

    const correlatedLevelsCollapsed = cluster.length - independentVoteCount;

    let side: JevZoneSide;
    let rawDistanceBps: number;
    if (zoneLow <= spot && spot <= zoneHigh) {
      side = 'AT_SPOT';
      rawDistanceBps = 0;
    } else if (zoneLow > spot) {
      side = 'ABOVE';
      rawDistanceBps = ((zoneLow - spot) / spot) * 10_000;
    } else {
      side = 'BELOW';
      rawDistanceBps = ((spot - zoneHigh) / spot) * 10_000;
    }

    const zoneId = `zone-${formatIdNumber(zoneLow)}-${formatIdNumber(zoneHigh)}-${independentEvidenceFamilies.join('+')}`;

    zones.push({
      zoneId,
      zoneLow,
      zoneHigh,
      centerPrice,
      distanceBps: roundBps(rawDistanceBps),
      side,
      contributingLevels: cluster,
      independentEvidenceFamilies,
      independentVoteCount,
      correlatedLevelsCollapsed,
      summary: buildZoneSummary(
        zoneLow,
        zoneHigh,
        independentEvidenceFamilies,
        cluster.length,
        correlatedLevelsCollapsed,
      ),
    });
  }

  zones.sort((a, b) => {
    if (a.independentVoteCount !== b.independentVoteCount) {
      return b.independentVoteCount - a.independentVoteCount;
    }
    if (a.distanceBps !== b.distanceBps) {
      return a.distanceBps - b.distanceBps;
    }
    if (a.contributingLevels.length !== b.contributingLevels.length) {
      return b.contributingLevels.length - a.contributingLevels.length;
    }
    return a.zoneLow - b.zoneLow;
  });

  return zones.slice(0, maxZones);
}
