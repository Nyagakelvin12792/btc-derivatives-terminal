import * as THREE from 'three';
import { calculateBlack76Greeks } from '../../lib/quant/engine';
import type { TerrainDataContractV2 } from '../../lib/terrain/types';

export type DealerScenarioId = 'LIVE' | 'SPOT_-5' | 'SPOT_+5' | 'SPOT_-10' | 'VOL_+20' | 'DECAY_-1D';

export const DEALER_SCENARIOS: ReadonlyArray<{
    id: DealerScenarioId;
    label: string;
    shortLabel: string;
    spotShiftPct: number;
    ivShiftVolPts: number;
    dteShiftDays: number;
}> = [
    { id: 'LIVE', label: 'Live Baseline', shortLabel: 'Live', spotShiftPct: 0, ivShiftVolPts: 0, dteShiftDays: 0 },
    { id: 'SPOT_-5', label: 'Spot -5%', shortLabel: '-5% Spot', spotShiftPct: -5, ivShiftVolPts: 4, dteShiftDays: 0 },
    { id: 'SPOT_+5', label: 'Spot +5%', shortLabel: '+5% Spot', spotShiftPct: 5, ivShiftVolPts: -2, dteShiftDays: 0 },
    { id: 'SPOT_-10', label: 'Crash -10%', shortLabel: '-10% Crash', spotShiftPct: -10, ivShiftVolPts: 12, dteShiftDays: 0 },
    { id: 'VOL_+20', label: 'IV Spike +20%', shortLabel: '+20% IV', spotShiftPct: 0, ivShiftVolPts: 20, dteShiftDays: 0 },
    { id: 'DECAY_-1D', label: '1D Time Decay', shortLabel: '-1D Theta', spotShiftPct: 0, ivShiftVolPts: 0, dteShiftDays: 1 },
];

/**
 * Dynamically projects a TerrainDataContractV2 under a what-if Black-76 stress scenario
 * (spot shock, IV regime spike, or 1D charm/theta decay) without mutating cached upstream data.
 */
export function applyScenarioToTerrainData(
    base: TerrainDataContractV2,
    scenarioId: DealerScenarioId,
): TerrainDataContractV2 {
    if (scenarioId === 'LIVE') return base;
    const scenario = DEALER_SCENARIOS.find((s) => s.id === scenarioId);
    if (!scenario) return base;

    const spotMult = 1 + scenario.spotShiftPct / 100;
    const shockedSpot = Math.max(1000, base.spotPrice * spotMult);
    const ivMult = Math.max(0.4, 1 + scenario.ivShiftVolPts / 100);

    let netGex = 0;
    let totalVanna = 0;
    let totalCharm = 0;

    const nextGrid = base.surfaceGrid.map((row) =>
        row.map((cell) => {
            if (!cell.observed) return cell;
            const dteDays = Math.max(0.25, cell.dte - scenario.dteShiftDays);
            const tte = dteDays / 365;
            const ivDecimal = Math.max(0.08, ((cell.iv ?? 50) / 100) * ivMult);

            const callGreeks = calculateBlack76Greeks(shockedSpot, cell.strike, tte, ivDecimal, 0.0, 'call');
            const putGreeks = calculateBlack76Greeks(shockedSpot, cell.strike, tte, ivDecimal, 0.0, 'put');

            // Preserve signed OI split proportionality across call vs put open interest
            const callSign = cell.callGex >= 0 ? 1 : -1;
            const putSign = cell.putGex >= 0 ? 1 : -1;
            const absCall = Math.abs(cell.callGex);
            const absPut = Math.abs(cell.putGex);
            const gexWeightSum = absCall + absPut;
            const callShare = gexWeightSum > 0 ? absCall / gexWeightSum : 0.5;
            const callOi = cell.openInterestBtc * callShare;
            const putOi = cell.openInterestBtc * (1 - callShare);

            const callGex = callSign * callGreeks.gamma * callOi * shockedSpot * shockedSpot * 0.01;
            const putGex = putSign * putGreeks.gamma * putOi * shockedSpot * shockedSpot * 0.01;
            const gexExposure = callGex + putGex;

            const vannaExposure =
                (callSign * callGreeks.vanna * callOi + putSign * putGreeks.vanna * putOi) * shockedSpot * 0.01;
            const charmExposure =
                ((callSign * callGreeks.charm * callOi + putSign * putGreeks.charm * putOi) * shockedSpot) / 365;

            netGex += gexExposure;
            totalVanna += vannaExposure;
            totalCharm += charmExposure;

            return {
                ...cell,
                dte: dteDays,
                iv: Number((ivDecimal * 100).toFixed(2)),
                callGex,
                putGex,
                gexExposure,
                vannaExposure,
                charmExposure,
            };
        }),
    );

    return {
        ...base,
        spotPrice: Number(shockedSpot.toFixed(2)),
        surfaceGrid: nextGrid,
        summary: {
            ...base.summary,
            netGex: Number(netGex.toFixed(2)),
            totalVannaExposure: Number(totalVanna.toFixed(2)),
            totalCharmExposure: Number(totalCharm.toFixed(2)),
        },
    };
}

const TERRAIN_VERTEX_SHADER = /* glsl */ `
attribute float aHeightNorm;
varying float vHeightNorm;
varying vec2 vUv;
varying vec3 vNormalWorld;
varying vec3 vWorldPos;

void main() {
    vHeightNorm = aHeightNorm;
    vUv = uv;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

const TERRAIN_FRAGMENT_SHADER = /* glsl */ `
uniform int uMetricMode;
uniform float uIsLightTheme;
uniform float uShowWireGrid;
uniform float uExposureScale;

varying float vHeightNorm;
varying vec2 vUv;
varying vec3 vNormalWorld;
varying vec3 vWorldPos;

void main() {
    float h = clamp(vHeightNorm, -1.0, 1.0);
    float absH = abs(h);
    float shaped = sign(h) * pow(absH, 0.72);

    vec3 negColor;
    vec3 zeroColor;
    vec3 posColor;

    if (uMetricMode == 1) {
        // VANNA: Indigo -> Neutral -> Neon Magenta
        negColor = vec3(0.31, 0.27, 0.90);
        zeroColor = mix(vec3(0.08, 0.11, 0.17), vec3(0.84, 0.88, 0.94), uIsLightTheme);
        posColor = vec3(0.93, 0.28, 0.60);
    } else if (uMetricMode == 2) {
        // CHARM: Deep Burnt Orange -> Neutral -> Bright Gold
        negColor = vec3(0.86, 0.31, 0.08);
        zeroColor = mix(vec3(0.08, 0.11, 0.17), vec3(0.84, 0.88, 0.94), uIsLightTheme);
        posColor = vec3(0.96, 0.73, 0.09);
    } else if (uMetricMode == 3) {
        // IV: Deep Slate-Violet (low IV) -> Cyan (ATM) -> Bright Amber/Gold (wing skew)
        negColor = vec3(0.24, 0.30, 0.68);
        zeroColor = mix(vec3(0.08, 0.12, 0.22), vec3(0.84, 0.88, 0.94), uIsLightTheme);
        posColor = mix(vec3(0.18, 0.76, 0.88), vec3(0.96, 0.72, 0.12), smoothstep(0.32, 0.95, absH));
    } else {
        // GEX / COMBINED: Deep Ruby Red -> Obsidian/Slate Zero Plane -> Electric Cyan-Teal
        negColor = vec3(0.94, 0.18, 0.34);
        zeroColor = mix(vec3(0.07, 0.10, 0.16), vec3(0.86, 0.90, 0.95), uIsLightTheme);
        posColor = vec3(0.05, 0.88, 0.66);
    }

    vec3 baseColor = uMetricMode == 3
        ? mix(zeroColor, posColor, clamp(h, 0.0, 1.0))
        : (shaped >= 0.0
            ? mix(zeroColor, posColor, abs(shaped))
            : mix(zeroColor, negColor, abs(shaped)));

    // Peak hotness shimmer at outer amplitude quartiles
    if (absH > 0.72) {
        vec3 highlight = shaped >= 0.0 ? vec3(0.45, 0.98, 0.92) : vec3(1.0, 0.45, 0.56);
        baseColor = mix(baseColor, highlight, (absH - 0.72) * 1.15);
    }

    // Dual-light 3D relief shading (key + cool rim)
    vec3 N = normalize(gl_FrontFacing ? vNormalWorld : -vNormalWorld);
    vec3 L1 = normalize(vec3(0.45, 0.85, 0.35));
    vec3 L2 = normalize(vec3(-0.6, 0.4, -0.5));
    float diff1 = max(dot(N, L1), 0.0);
    float diff2 = max(dot(N, L2), 0.0);
    float lit = 0.52 + diff1 * 0.42 + diff2 * 0.16;
    vec3 shaded = baseColor * lit;

    // Analytical sub-pixel topographic contour isolines using screen-space derivatives
    float levels = 12.0;
    float scaledH = vHeightNorm * levels;
    float df = max(fwidth(scaledH), 0.001);
    float isoline = smoothstep(0.0, 1.35 * df, abs(fract(scaledH - 0.5) - 0.5));
    float isoStrength = mix(0.28, 0.0, isoline) * smoothstep(0.04, 0.18, absH);

    // Subtle strike x expiry mesh grid when enabled
    float gridStrength = 0.0;
    if (uShowWireGrid > 0.5) {
        vec2 coord = vUv * vec2(26.0, 16.0);
        vec2 grid = abs(fract(coord - 0.5) - 0.5) / max(fwidth(coord), vec2(0.001));
        float line = min(grid.x, grid.y);
        gridStrength = (1.0 - min(line, 1.0)) * 0.18;
    }

    vec3 lineColor = uIsLightTheme > 0.5 ? vec3(0.15, 0.22, 0.34) : vec3(0.75, 0.92, 1.0);
    vec3 finalColor = mix(shaded, lineColor, clamp(isoStrength + gridStrength, 0.0, 0.48));

    // Crisp bright 0-Gamma transition seam ridge (disabled in IV mode)
    float zeroBand = uMetricMode == 3 ? 0.0 : (1.0 - smoothstep(0.0, 0.035, absH));
    finalColor = mix(finalColor, vec3(0.24, 0.72, 0.98), zeroBand * 0.16);

    gl_FragColor = vec4(finalColor, 0.97);
}
`;

export function createGlslTerrainMaterial(options: {
    metricMode: 'gex' | 'vanna' | 'charm' | 'iv' | 'combined';
    isLightTheme: boolean;
    showWireGrid: boolean;
}): THREE.ShaderMaterial {
    const modeInt =
        options.metricMode === 'vanna'
            ? 1
            : options.metricMode === 'charm'
              ? 2
              : options.metricMode === 'iv'
                ? 3
                : 0;
    return new THREE.ShaderMaterial({
        uniforms: {
            uMetricMode: { value: modeInt },
            uIsLightTheme: { value: options.isLightTheme ? 1.0 : 0.0 },
            uShowWireGrid: { value: options.showWireGrid ? 1.0 : 0.0 },
            uExposureScale: { value: 1.0 },
        },
        vertexShader: TERRAIN_VERTEX_SHADER,
        fragmentShader: TERRAIN_FRAGMENT_SHADER,
        side: THREE.DoubleSide,
        transparent: false,
    });
}
