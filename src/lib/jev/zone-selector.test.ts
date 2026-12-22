import { describe, expect, it } from 'vitest';
import {
  getEvidenceFamilyForLevelKind,
  selectSignificantNearbyZones,
  type JevZoneLevelInput,
} from './zone-selector';

describe('F.03 zone-selector', () => {
  it('maps every supported level kind to its exact evidence family', () => {
    expect(getEvidenceFamilyForLevelKind('VAH')).toBe('AUCTION_PROFILE');
    expect(getEvidenceFamilyForLevelKind('VAL')).toBe('AUCTION_PROFILE');
    expect(getEvidenceFamilyForLevelKind('POC')).toBe('AUCTION_PROFILE');
    expect(getEvidenceFamilyForLevelKind('VWAP_BAND')).toBe('ANCHORED_MEAN');
    expect(getEvidenceFamilyForLevelKind('PRIOR_EXTREME')).toBe('PRIOR_STRUCTURE');
    expect(getEvidenceFamilyForLevelKind('USER_ZONE')).toBe('USER_LEVEL');
    expect(getEvidenceFamilyForLevelKind('GAMMA_CONCENTRATION')).toBe(
      'OPTIONS_POSITIONING',
    );
    expect(getEvidenceFamilyForLevelKind('EXPECTED_MOVE')).toBe(
      'OPTIONS_POSITIONING',
    );
  });

  it('clusters the $51,950–$52,150 confluence into one explainable zone with 4 independent families', () => {
    const levels: JevZoneLevelInput[] = [
      { label: 'PDL', kind: 'PRIOR_EXTREME', price: 51_950 },
      { label: 'P2', kind: 'USER_ZONE', price: 52_000 },
      { label: 'VAL', kind: 'VAL', price: 52_050 },
      { label: 'VWAP -1 SD', kind: 'VWAP_BAND', price: 52_150 },
    ];
    const snapshot = JSON.stringify(levels);

    const zones = selectSignificantNearbyZones(levels, 52_400);

    expect(zones).toHaveLength(1);
    const zone = zones[0];
    expect(zone.zoneLow).toBe(51_950);
    expect(zone.zoneHigh).toBe(52_150);
    expect(zone.centerPrice).toBe(52_050);
    expect(zone.side).toBe('BELOW');
    expect(zone.contributingLevels).toHaveLength(4);
    expect(zone.independentEvidenceFamilies).toEqual([
      'ANCHORED_MEAN',
      'AUCTION_PROFILE',
      'PRIOR_STRUCTURE',
      'USER_LEVEL',
    ]);
    expect(zone.independentVoteCount).toBe(4);
    expect(zone.correlatedLevelsCollapsed).toBe(0);
    expect(zone.summary).toContain('$51,950–$52,150');
    expect(zone.summary).toContain('4 independent families');
    expect(JSON.stringify(levels)).toBe(snapshot);
  });

  it('collapses correlated VAL + POC into 1 independent AUCTION_PROFILE vote', () => {
    const zones = selectSignificantNearbyZones(
      [
        { label: 'VAL', kind: 'VAL', price: 52_000 },
        { label: 'POC', kind: 'POC', price: 52_120 },
      ],
      52_500,
    );

    expect(zones).toHaveLength(1);
    expect(zones[0].independentEvidenceFamilies).toEqual(['AUCTION_PROFILE']);
    expect(zones[0].independentVoteCount).toBe(1);
    expect(zones[0].correlatedLevelsCollapsed).toBe(1);
    expect(zones[0].contributingLevels).toHaveLength(2);
    expect(zones[0].summary).toContain('1 correlated collapsed');
  });

  it('collapses correlated Call Wall + Expected Move into 1 independent OPTIONS_POSITIONING vote', () => {
    const zones = selectSignificantNearbyZones(
      [
        { label: 'Call Wall', kind: 'GAMMA_CONCENTRATION', price: 53_500 },
        { label: 'Expected Move +1SD', kind: 'EXPECTED_MOVE', price: 53_650 },
      ],
      52_500,
    );

    expect(zones).toHaveLength(1);
    expect(zones[0].side).toBe('ABOVE');
    expect(zones[0].independentEvidenceFamilies).toEqual(['OPTIONS_POSITIONING']);
    expect(zones[0].independentVoteCount).toBe(1);
    expect(zones[0].correlatedLevelsCollapsed).toBe(1);
    expect(zones[0].contributingLevels).toHaveLength(2);
  });

  it('returns [] or fewer than 3 zones honestly when inputs are empty, invalid, or far away', () => {
    expect(selectSignificantNearbyZones([], 52_000)).toEqual([]);
    expect(selectSignificantNearbyZones([{ label: 'Far', kind: 'POC', price: 60_000 }], 52_000)).toEqual([]);
    expect(selectSignificantNearbyZones([{ label: 'NaN', kind: 'POC', price: Number.NaN }], 52_000)).toEqual([]);
    expect(selectSignificantNearbyZones([{ label: 'Neg', kind: 'POC', price: -100 }], 52_000)).toEqual([]);
    expect(selectSignificantNearbyZones([{ label: 'Valid', kind: 'POC', price: 52_000 }], 0)).toEqual([]);

    const twoZones = selectSignificantNearbyZones(
      [
        { label: 'Below', kind: 'VAL', price: 51_200 },
        { label: 'Above', kind: 'VAH', price: 52_800 },
        { label: 'Too Far', kind: 'PRIOR_EXTREME', price: 65_000 },
      ],
      52_000,
    );
    expect(twoZones).toHaveLength(2);
  });

  it('supports clusterGapBps, AT_SPOT detection, maxZones cap, and deterministic ordering', () => {
    const levels: JevZoneLevelInput[] = [
      // AT_SPOT cluster (within 50 bps of 50,000 = $250)
      { label: 'POC', kind: 'POC', price: 49_950 },
      { label: 'VWAP', kind: 'VWAP_BAND', price: 50_100 },
      // Strong 3-family cluster above spot
      { label: 'PDH', kind: 'PRIOR_EXTREME', price: 51_000 },
      { label: 'User', kind: 'USER_ZONE', price: 51_100 },
      { label: 'Call Wall', kind: 'GAMMA_CONCENTRATION', price: 51_200 },
      // Two weak 1-family zones below spot
      { label: 'Z1', kind: 'VAL', price: 49_000 },
      { label: 'Z2', kind: 'USER_ZONE', price: 48_300 },
    ];

    const forward = selectSignificantNearbyZones(levels, 50_000, {
      clusterGapBps: 50,
      maxZones: 3,
    });
    const reversed = selectSignificantNearbyZones([...levels].reverse(), 50_000, {
      clusterGapBps: 50,
      maxZones: 3,
    });

    expect(JSON.stringify(forward)).toBe(JSON.stringify(reversed));
    expect(forward).toHaveLength(3);
    // Ranked by independentVoteCount descending, then distanceBps ascending
    expect(forward[0].independentVoteCount).toBe(3);
    expect(forward[0].side).toBe('ABOVE');
    expect(forward[1].independentVoteCount).toBe(2);
    expect(forward[1].side).toBe('AT_SPOT');
    expect(forward[1].distanceBps).toBe(0);
    expect(forward[2].independentVoteCount).toBe(1);
    expect(forward[2].side).toBe('BELOW');
  });
});
