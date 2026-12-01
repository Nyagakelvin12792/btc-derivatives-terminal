'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RotateCcw, Compass, ShieldAlert, TrendingUp } from 'lucide-react';
import type { TerrainDataContractV2, TerrainSurfaceCell } from '@/lib/terrain/types';
import { createLinearMapperFromDomain } from './terrain/axes';
import { buildInterpolatedRenderGrid, nearestCell, type RenderGrid } from './terrain/interpolation';
import { getMetricConfig, type TerrainMetric } from './terrain/metric';
import {
    createTerrainViewportModel,
    zoomTerrainViewport,
    type TerrainViewportModel,
} from './terrain/viewport';
import { formatGex } from '@/lib/dashboard/adapters';
import { useUx21Store } from '../../lib/dashboard/store';
import { buildIvWallSnapshotFromContract, type IvWallHistoricalAnalysisV1 } from '../../lib/options/iv-walls';
import { publishHoverCell } from '../../lib/workspace/hover-bus';
import {
    applyScenarioToTerrainData,
    createGlslTerrainMaterial,
    DEALER_SCENARIOS,
    type DealerScenarioId,
} from './glslSurfaceShader';
import OptionsExpirySliceChart from '../terminal/OptionsExpirySliceChart';

interface IntegratedDealerTerrainProps {
    data: TerrainDataContractV2;
    selectedStrike?: number | null;
    selectedDte?: number | null;
    onSelectStrike?: (strike: number) => void;
    onSelectPoint?: (cell: TerrainSurfaceCell) => void;
    onViewportChange?: (viewport: TerrainViewportModel) => void;
}

interface HoverState {
    cell: TerrainSurfaceCell;
    metricValue: number;
    screenX: number;
    screenY: number;
    isObserved: boolean;
}

type CameraMode = '3d' | 'top' | 'front';

const WORLD_WIDTH = 24;
const WORLD_DEPTH = 16;
const WORLD_HEIGHT = 5.6;
const FLOOR_Y = -WORLD_HEIGHT - 1.2;

function formatCompactStrike(val: number): string {
    return val > 0 ? `$${Math.round(val).toLocaleString()}` : 'N/A';
}

export default function IntegratedDealerTerrain({
    data,
    onSelectStrike,
    onSelectPoint,
    onViewportChange,
}: IntegratedDealerTerrainProps) {
    const theme = useUx21Store((s) => s.theme);
    const isLightTheme = theme === 'light';

    const containerRef = useRef<HTMLDivElement>(null);
    const canvasContainerRef = useRef<HTMLDivElement>(null);
    const canvasRectRef = useRef<{ left: number; top: number; width: number; height: number }>({
        left: 0,
        top: 0,
        width: 800,
        height: 520,
    });

    const [activeMetric, setActiveMetric] = useState<TerrainMetric>('gex');
    const [scenarioId, setScenarioId] = useState<DealerScenarioId>('LIVE');
    const [cameraMode, setCameraMode] = useState<CameraMode>('3d');
    const [showWireframe, setShowWireframe] = useState<boolean>(true);
    const [isRotating] = useState(false);
    const [showZeroPlane] = useState(true);
    const [showVannaContours, setShowVannaContours] = useState(true);
    const [showCharmGlyphs, setShowCharmGlyphs] = useState(true);
    const [showConfluenceFloor, setShowConfluenceFloor] = useState(true);
    const [historicalStats, setHistoricalStats] = useState<IvWallHistoricalAnalysisV1 | null>(null);
    const [selectedSliceExpiry, setSelectedSliceExpiry] = useState<string | null>(null);

    const scenarioData = useMemo(
        () => applyScenarioToTerrainData(data, scenarioId),
        [data, scenarioId],
    );

    const ivSnap = useMemo(
        () => buildIvWallSnapshotFromContract(scenarioData, 'ALL'),
        [scenarioData],
    );

    const [viewport, setViewport] = useState<TerrainViewportModel>(() =>
        createTerrainViewportModel(scenarioData, activeMetric),
    );

    useEffect(() => {
        setViewport(createTerrainViewportModel(scenarioData, activeMetric));
    }, [scenarioData, activeMetric]);

    useEffect(() => {
        onViewportChange?.(viewport);
    }, [viewport, onViewportChange]);

    // Fetch companion Historical IV Wall Reaction stats
    useEffect(() => {
        let active = true;
        fetch('/api/options/iv-walls/history?dte=ALL&limit=168')
            .then((r) => (r.ok ? r.json() : null))
            .then((json: { reactions?: IvWallHistoricalAnalysisV1 } | null) => {
                if (active && json?.reactions) {
                    setHistoricalStats(json.reactions);
                }
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, []);

    const [hover, setHover] = useState<HoverState | null>(null);

    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const terrainMeshRef = useRef<THREE.Mesh | null>(null);
    const zeroPlaneGroupRef = useRef<THREE.Group>(new THREE.Group());
    const contoursGroupRef = useRef<THREE.Group>(new THREE.Group());
    const glyphsGroupRef = useRef<THREE.Group>(new THREE.Group());
    const floorGroupRef = useRef<THREE.Group>(new THREE.Group());
    const markersGroupRef = useRef<THREE.Group>(new THREE.Group());

    const metricConfig = useMemo(() => getMetricConfig(activeMetric), [activeMetric]);

    const strikeMapper = useMemo(
        () => createLinearMapperFromDomain(viewport.strikeDomain, WORLD_WIDTH),
        [viewport.strikeDomain],
    );
    const dteMapper = useMemo(
        () => createLinearMapperFromDomain(viewport.dteDomain, WORLD_DEPTH),
        [viewport.dteDomain],
    );
    const exposureBound = useMemo(
        () => Math.max(Math.abs(viewport.exposureDomain[0]), Math.abs(viewport.exposureDomain[1])) || 1e9,
        [viewport.exposureDomain],
    );

    const exposureToY = useCallback(
        (val: number) => Math.max(-1, Math.min(1, val / exposureBound)) * WORLD_HEIGHT,
        [exposureBound],
    );

    const strikeAxis = useMemo(() => scenarioData.surfaceGrid[0]?.map((c) => c.strike) || [], [scenarioData.surfaceGrid]);
    const dteAxis = useMemo(() => scenarioData.surfaceGrid.map((r) => r[0]?.dte ?? 0), [scenarioData.surfaceGrid]);

    const renderGrid = useMemo<RenderGrid>(() => {
        return buildInterpolatedRenderGrid(scenarioData.surfaceGrid, metricConfig, 56, 56);
    }, [scenarioData.surfaceGrid, metricConfig]);

    const handleWheel = useCallback(
        (event: WheelEvent) => {
            event.preventDefault();
            const factor = event.deltaY < 0 ? 1.15 : 0.87;
            setViewport((current) => zoomTerrainViewport(scenarioData, current, factor));
        },
        [scenarioData],
    );

    const handleReset = useCallback(() => {
        setScenarioId('LIVE');
        setViewport(createTerrainViewportModel(data, activeMetric, { zoomLevel: 1 }));
        if (cameraRef.current && controlsRef.current) {
            cameraRef.current.position.set(0, 14, 22);
            controlsRef.current.target.set(0, 0, 0);
            controlsRef.current.update();
            setCameraMode('3d');
        }
    }, [data, activeMetric]);

    const handleSetCameraMode = useCallback((mode: CameraMode) => {
        setCameraMode(mode);
        if (!cameraRef.current || !controlsRef.current) return;
        if (mode === '3d') {
            cameraRef.current.position.set(0, 14, 22);
            controlsRef.current.target.set(0, 0, 0);
        } else if (mode === 'top') {
            cameraRef.current.position.set(0, 26, 0.001);
            controlsRef.current.target.set(0, 0, 0);
        } else if (mode === 'front') {
            cameraRef.current.position.set(0, 0.5, 24);
            controlsRef.current.target.set(0, 0, 0);
        }
        controlsRef.current.update();
    }, []);

    // Setup Three.js WebGL2 scene & renderer
    useEffect(() => {
        const container = canvasContainerRef.current;
        if (!container) return;

        const rect = container.getBoundingClientRect();
        canvasRectRef.current = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
        const width = rect.width || 800;
        const height = rect.height || 500;

        const scene = new THREE.Scene();
        sceneRef.current = scene;
        scene.background = new THREE.Color(isLightTheme ? 0xf5f7fa : 0x0b0e11);

        const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 1000);
        camera.position.set(0, 14, 22);
        cameraRef.current = camera;

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
        renderer.setSize(width, height);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;
        rendererRef.current = renderer;

        container.replaceChildren(renderer.domElement);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.06;
        controls.enableZoom = false;
        controls.maxPolarAngle = Math.PI / 2 + 0.12;
        controlsRef.current = controls;

        scene.add(zeroPlaneGroupRef.current);
        scene.add(contoursGroupRef.current);
        scene.add(glyphsGroupRef.current);
        scene.add(floorGroupRef.current);
        scene.add(markersGroupRef.current);

        const canvasDom = renderer.domElement;
        canvasDom.addEventListener('wheel', handleWheel, { passive: false });

        let animationFrameId: number;
        const animate = () => {
            animationFrameId = requestAnimationFrame(animate);
            controls.autoRotate = isRotating;
            controls.update();
            renderer.render(scene, camera);
        };
        animate();

        const resizeObserver = new ResizeObserver((entries) => {
            const box = container.getBoundingClientRect();
            canvasRectRef.current = { left: box.left, top: box.top, width: box.width, height: box.height };
            for (const entry of entries) {
                const newWidth = entry.contentRect.width;
                const newHeight = entry.contentRect.height;
                if (newWidth > 0 && newHeight > 0 && cameraRef.current && rendererRef.current) {
                    cameraRef.current.aspect = newWidth / newHeight;
                    cameraRef.current.updateProjectionMatrix();
                    rendererRef.current.setSize(newWidth, newHeight);
                }
            }
        });
        resizeObserver.observe(container);

        return () => {
            canvasDom.removeEventListener('wheel', handleWheel);
            cancelAnimationFrame(animationFrameId);
            resizeObserver.disconnect();
            renderer.dispose();
        };
    }, [handleWheel, isRotating]); // theme background synced below cleanly

    useEffect(() => {
        if (sceneRef.current) {
            sceneRef.current.background = new THREE.Color(isLightTheme ? 0xf5f7fa : 0x0b0e11);
        }
    }, [isLightTheme]);

    // Build custom GLSL Terrain Surface Geometry & ShaderMaterial
    useEffect(() => {
        const scene = sceneRef.current;
        if (!scene) return;

        if (terrainMeshRef.current) {
            scene.remove(terrainMeshRef.current);
            terrainMeshRef.current.geometry.dispose();
            (terrainMeshRef.current.material as THREE.Material).dispose();
            terrainMeshRef.current = null;
        }

        const { samples, strikeSamples, dteSamples } = renderGrid;
        if (!samples.length || !strikeSamples.length || !dteSamples.length) return;

        const resolutionX = strikeSamples.length;
        const resolutionZ = dteSamples.length;

        const geometry = new THREE.PlaneGeometry(WORLD_WIDTH, WORLD_DEPTH, resolutionX - 1, resolutionZ - 1);
        geometry.rotateX(-Math.PI / 2);

        const positionAttr = geometry.attributes.position;
        const heightNormAttr = new THREE.BufferAttribute(new Float32Array(positionAttr.count), 1);

        for (let i = 0; i < positionAttr.count; i++) {
            const ix = i % resolutionX;
            const iz = Math.floor(i / resolutionX);
            const sample = samples[iz]?.[ix];
            const value = sample?.value ?? 0;
            const norm = Math.max(-1, Math.min(1, value / exposureBound));
            positionAttr.setY(i, norm * WORLD_HEIGHT);
            heightNormAttr.setX(i, norm);
        }

        geometry.setAttribute('aHeightNorm', heightNormAttr);
        geometry.computeVertexNormals();

        const shaderMaterial = createGlslTerrainMaterial({
            metricMode: activeMetric,
            isLightTheme,
            showWireGrid: showWireframe,
        });

        const mesh = new THREE.Mesh(geometry, shaderMaterial);
        mesh.userData = { isTerrain: true, renderGrid };
        scene.add(mesh);
        terrainMeshRef.current = mesh;
    }, [renderGrid, activeMetric, exposureBound, isLightTheme, showWireframe]);

    // Zero Plane & Border
    useEffect(() => {
        const group = zeroPlaneGroupRef.current;
        group.clear();
        if (!showZeroPlane) return;

        const zeroPlaneGeom = new THREE.PlaneGeometry(WORLD_WIDTH, WORLD_DEPTH);
        zeroPlaneGeom.rotateX(-Math.PI / 2);

        const zeroPlaneMat = new THREE.MeshBasicMaterial({
            color: isLightTheme ? 0xcbd5e1 : 0x162235,
            transparent: true,
            opacity: isLightTheme ? 0.35 : 0.45,
            side: THREE.DoubleSide,
            depthWrite: false,
        });
        group.add(new THREE.Mesh(zeroPlaneGeom, zeroPlaneMat));

        const edges = new THREE.EdgesGeometry(zeroPlaneGeom);
        const border = new THREE.LineSegments(
            edges,
            new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 }),
        );
        group.add(border);
    }, [showZeroPlane, isLightTheme]);

    // Vanna Contours, Charm Glyphs & Thermal Confluence Floor
    useEffect(() => {
        const contoursGroup = contoursGroupRef.current;
        const glyphsGroup = glyphsGroupRef.current;
        const floorGroup = floorGroupRef.current;
        contoursGroup.clear();
        glyphsGroup.clear();
        floorGroup.clear();

        if (activeMetric !== 'combined' && !showConfluenceFloor) return;

        if (activeMetric === 'combined' && showVannaContours && scenarioData.vannaContours?.length) {
            scenarioData.vannaContours.forEach((contour) => {
                if (!contour.points?.length) return;
                const color = contour.sign === 'POSITIVE' ? 0xec4899 : contour.sign === 'NEGATIVE' ? 0x6366f1 : 0xa855f7;
                const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.72 });
                const pts: THREE.Vector3[] = [];
                contour.points.forEach((p) => {
                    if (strikeMapper.inRange(p.strike) && p.dte >= dteMapper.min && p.dte <= dteMapper.max) {
                        const cell = nearestCell(scenarioData.surfaceGrid, strikeAxis, dteAxis, p.strike, p.dte);
                        pts.push(
                            new THREE.Vector3(
                                strikeMapper.toWorld(p.strike),
                                exposureToY(cell?.gexExposure ?? 0) + 0.1,
                                dteMapper.toWorld(p.dte),
                            ),
                        );
                    }
                });
                if (pts.length > 1) contoursGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
            });
        }

        if (activeMetric === 'combined' && showCharmGlyphs && scenarioData.charmGlyphs?.length) {
            scenarioData.charmGlyphs.forEach((glyph) => {
                if (strikeMapper.inRange(glyph.strike) && glyph.dte >= dteMapper.min && glyph.dte <= dteMapper.max) {
                    const x = strikeMapper.toWorld(glyph.strike);
                    const z = dteMapper.toWorld(glyph.dte);
                    const cell = nearestCell(scenarioData.surfaceGrid, strikeAxis, dteAxis, glyph.strike, glyph.dte);
                    const y = exposureToY(cell?.gexExposure ?? 0) + 0.12;
                    const isBuy = glyph.hedgeDirection === 'BUY_HEDGE';
                    const arrow = new THREE.ArrowHelper(
                        new THREE.Vector3(0, isBuy ? 1 : -1, 0),
                        new THREE.Vector3(x, y, z),
                        Math.max(0.4, Math.min(1.1, glyph.intensity * 1.1)),
                        isBuy ? 0x0ecb81 : 0xf6465d,
                        0.25,
                        0.15,
                    );
                    glyphsGroup.add(arrow);
                }
            });
        }

        if (activeMetric === 'combined' && showConfluenceFloor && scenarioData.confluenceFloor?.length) {
            const floorGeom = new THREE.PlaneGeometry(WORLD_WIDTH, WORLD_DEPTH, 24, 16);
            floorGeom.rotateX(-Math.PI / 2);
            floorGeom.translate(0, FLOOR_Y, 0);
            floorGroup.add(new THREE.Mesh(floorGeom, new THREE.MeshBasicMaterial({ color: isLightTheme ? 0xe2e8f0 : 0x090f1a, side: THREE.DoubleSide })));
            scenarioData.confluenceFloor.forEach((row) => {
                if (!Array.isArray(row)) return;
                row.forEach((cell) => {
                    if (cell && cell.confluenceScore >= 40 && strikeMapper.inRange(cell.strike) && cell.dte >= dteMapper.min && cell.dte <= dteMapper.max) {
                        const dotGeom = new THREE.CircleGeometry(Math.max(0.2, (cell.confluenceScore / 100) * 0.55), 14);
                        dotGeom.rotateX(-Math.PI / 2);
                        const dot = new THREE.Mesh(
                            dotGeom,
                            new THREE.MeshBasicMaterial({
                                color: cell.confluenceScore >= 80 ? 0xf6465d : cell.confluenceScore >= 60 ? 0xf0b90b : 0x38bdf8,
                                transparent: true,
                                opacity: cell.confluenceScore / 100,
                                depthWrite: false,
                            }),
                        );
                        dot.position.set(strikeMapper.toWorld(cell.strike), FLOOR_Y + 0.03, dteMapper.toWorld(cell.dte));
                        floorGroup.add(dot);
                    }
                });
            });
        }
    }, [activeMetric, scenarioData, showVannaContours, showCharmGlyphs, showConfluenceFloor, strikeMapper, dteMapper, strikeAxis, dteAxis, exposureToY, isLightTheme]);

    // Structural Landmarks (Spot, Gamma Flip, Call Wall, Put Wall)
    useEffect(() => {
        const group = markersGroupRef.current;
        group.clear();

        const levels = [
            { strike: scenarioData.spotPrice, color: isLightTheme ? 0x0f172a : 0xffffff, isSpot: true },
            { strike: scenarioData.keyLevels?.gammaFlip?.strike ?? ivSnap.gammaFlip, color: 0x38bdf8, isSpot: false },
            { strike: scenarioData.keyLevels?.callWall?.strike ?? ivSnap.callIvWall, color: 0x0ecb81, isSpot: false },
            { strike: scenarioData.keyLevels?.putWall?.strike ?? ivSnap.putIvWall, color: 0xf6465d, isSpot: false },
        ];

        levels.forEach((lvl) => {
            if (strikeMapper.inRange(lvl.strike)) {
                const x = strikeMapper.toWorld(lvl.strike);
                const geom = new THREE.BufferGeometry().setFromPoints([
                    new THREE.Vector3(x, -WORLD_HEIGHT - 0.3, WORLD_DEPTH / 2),
                    new THREE.Vector3(x, WORLD_HEIGHT + 0.8, WORLD_DEPTH / 2),
                ]);
                const mat = lvl.isSpot
                    ? new THREE.LineBasicMaterial({ color: lvl.color })
                    : new THREE.LineDashedMaterial({ color: lvl.color, dashSize: 0.3, gapSize: 0.2, transparent: true, opacity: 0.78 });
                const line = new THREE.Line(geom, mat);
                if (!lvl.isSpot) line.computeLineDistances();
                group.add(line);
            }
        });
    }, [scenarioData, strikeMapper, isLightTheme]);

    // Raycast hover using ResizeObserver-cached bounding rect (zero forced synchronous layout!)
    const handlePointerMove = useCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            const rect = canvasRectRef.current;
            if (!cameraRef.current || !terrainMeshRef.current || rect.width <= 0 || rect.height <= 0) return;

            const mouse = new THREE.Vector2(
                ((event.clientX - rect.left) / rect.width) * 2 - 1,
                -((event.clientY - rect.top) / rect.height) * 2 + 1,
            );

            const raycaster = new THREE.Raycaster();
            raycaster.setFromCamera(mouse, cameraRef.current);
            const intersects = raycaster.intersectObject(terrainMeshRef.current);
            if (intersects.length > 0) {
                const point = intersects[0].point;
                const strike = strikeMapper.fromWorld(point.x);
                const dte = dteMapper.fromWorld(point.z);
                const cell = nearestCell(scenarioData.surfaceGrid, strikeAxis, dteAxis, strike, dte);
                if (cell) {
                    const metricValue =
                        activeMetric === 'vanna'
                            ? cell.vannaExposure
                            : activeMetric === 'charm'
                              ? cell.charmExposure
                              : activeMetric === 'iv'
                                ? (cell.iv ?? 0)
                                : cell.gexExposure;
                    setHover({
                        cell,
                        metricValue,
                        screenX: event.clientX - rect.left,
                        screenY: event.clientY - rect.top,
                        isObserved: cell.observed ?? cell.openInterestBtc > 0,
                    });
                    publishHoverCell({
                        strike: cell.strike,
                        dte: cell.dte,
                        expiry: cell.expiry,
                        gex: cell.gexExposure,
                        vanna: cell.vannaExposure,
                        charm: cell.charmExposure,
                        iv: cell.iv ?? undefined,
                        source: '3D_SURFACE',
                    });
                    return;
                }
            }
            setHover(null);
            publishHoverCell(null);
        },
        [scenarioData.surfaceGrid, activeMetric, strikeMapper, dteMapper, strikeAxis, dteAxis],
    );

    const handlePointerLeave = useCallback(() => {
        setHover(null);
        publishHoverCell(null);
    }, []);

    const handleClick = useCallback(() => {
        if (hover?.cell) {
            onSelectStrike?.(hover.cell.strike);
            onSelectPoint?.(hover.cell);
        }
    }, [hover, onSelectStrike, onSelectPoint]);

    // Real computed extremes (NO hardcoded placeholder literals!)
    const peakExtrema = useMemo(() => {
        const flat = scenarioData.surfaceGrid.flat().filter((c) => c.observed);
        let peakVannaPos: TerrainSurfaceCell | null = null;
        let peakVannaNeg: TerrainSurfaceCell | null = null;
        let peakCharmPos: TerrainSurfaceCell | null = null;
        let peakCharmNeg: TerrainSurfaceCell | null = null;

        const gexByStrike = new Map<number, number>();
        for (const c of flat) {
            gexByStrike.set(c.strike, (gexByStrike.get(c.strike) ?? 0) + c.gexExposure);
            if (!peakVannaPos || c.vannaExposure > peakVannaPos.vannaExposure) peakVannaPos = c;
            if (!peakVannaNeg || c.vannaExposure < peakVannaNeg.vannaExposure) peakVannaNeg = c;
            if (!peakCharmPos || c.charmExposure > peakCharmPos.charmExposure) peakCharmPos = c;
            if (!peakCharmNeg || c.charmExposure < peakCharmNeg.charmExposure) peakCharmNeg = c;
        }

        const strikeProfile = [...gexByStrike.entries()]
            .sort((a, b) => a[0] - b[0])
            .filter(([k]) => Math.abs(k - scenarioData.spotPrice) / scenarioData.spotPrice <= 0.25)
            .slice(0, 12);

        return { peakVannaPos, peakVannaNeg, peakCharmPos, peakCharmNeg, strikeProfile };
    }, [scenarioData]);

    const summaryCardData = useMemo(() => {
        const { summary, keyLevels } = scenarioData;
        if (activeMetric === 'gex') {
            return {
                title: 'GEX & IV WALLS',
                items: [
                    { label: 'Net GEX', value: formatGex(summary.netGex), color: summary.netGex >= 0 ? 'text-[var(--bull)] font-bold' : 'text-[var(--bear)] font-bold' },
                    { label: 'Gamma Flip', value: formatCompactStrike(keyLevels?.gammaFlip?.strike ?? ivSnap.gammaFlip), color: 'text-sky-400' },
                    { label: 'Call GEX Wall', value: formatCompactStrike(keyLevels?.callWall?.strike ?? ivSnap.callIvWall), color: 'text-[var(--bull)]' },
                    { label: 'Put GEX Wall', value: formatCompactStrike(keyLevels?.putWall?.strike ?? ivSnap.putIvWall), color: 'text-[var(--bear)]' },
                    { label: 'IV Call / Put', value: `${formatCompactStrike(ivSnap.callIvWall)} / ${formatCompactStrike(ivSnap.putIvWall)}`, color: 'text-[var(--gold)]' },
                    { label: '1σ Move Band', value: `${formatCompactStrike(ivSnap.lower1Sigma)}–${formatCompactStrike(ivSnap.upper1Sigma)}`, color: 'text-[var(--text-primary)]' },
                    { label: 'ATM OI-Wtd IV', value: `${ivSnap.atmIvPct.toFixed(1)}% (25Δ ${ivSnap.skew25dPct >= 0 ? '+' : ''}${ivSnap.skew25dPct.toFixed(1)}%)`, color: 'text-[var(--text-secondary)]' },
                    { label: 'Max Pain', value: formatCompactStrike(keyLevels?.primaryMaxPain?.strike ?? ivSnap.maxPain), color: 'text-[var(--gold)]' },
                ],
            };
        }
        if (activeMetric === 'vanna') {
            return {
                title: 'VANNA SURFACE',
                items: [
                    { label: 'Net Vanna', value: formatGex(summary.totalVannaExposure), color: summary.totalVannaExposure >= 0 ? 'text-pink-400 font-bold' : 'text-indigo-400 font-bold' },
                    { label: 'Peak +Vanna', value: peakExtrema.peakVannaPos ? `${formatCompactStrike(peakExtrema.peakVannaPos.strike)} (${formatGex(peakExtrema.peakVannaPos.vannaExposure)})` : 'N/A', color: 'text-pink-400' },
                    { label: 'Peak -Vanna', value: peakExtrema.peakVannaNeg ? `${formatCompactStrike(peakExtrema.peakVannaNeg.strike)} (${formatGex(peakExtrema.peakVannaNeg.vannaExposure)})` : 'N/A', color: 'text-indigo-400' },
                    { label: 'Term Slope', value: `${ivSnap.termStructurePct >= 0 ? '+' : ''}${ivSnap.termStructurePct.toFixed(2)}%`, color: 'text-[var(--text-primary)]' },
                ],
            };
        }
        if (activeMetric === 'charm') {
            return {
                title: 'CHARM DECAY FLOW',
                items: [
                    { label: 'Net Charm / 24h', value: formatGex(summary.totalCharmExposure), color: 'text-[var(--gold)] font-bold' },
                    { label: 'Max +Charm', value: peakExtrema.peakCharmPos ? `${formatCompactStrike(peakExtrema.peakCharmPos.strike)} (${formatGex(peakExtrema.peakCharmPos.charmExposure)})` : 'N/A', color: 'text-[var(--bull)]' },
                    { label: 'Max -Charm', value: peakExtrema.peakCharmNeg ? `${formatCompactStrike(peakExtrema.peakCharmNeg.strike)} (${formatGex(peakExtrema.peakCharmNeg.charmExposure)})` : 'N/A', color: 'text-[var(--bear)]' },
                    { label: 'Open Interest', value: `${Math.round(summary.totalOpenInterest || 0).toLocaleString()} BTC`, color: 'text-[var(--text-primary)]' },
                ],
            };
        }
        if (activeMetric === 'iv') {
            const ivScale = metricConfig.scale(scenarioData);
            return {
                title: 'IMPLIED VOLATILITY SURFACE',
                items: [
                    { label: 'ATM OI-Wtd IV', value: `${ivSnap.atmIvPct.toFixed(1)}%`, color: 'text-[var(--gold)] font-bold' },
                    { label: 'Observed IV Range', value: `${ivScale.min.toFixed(1)}%–${ivScale.max.toFixed(1)}%`, color: 'text-[var(--text-primary)]' },
                    { label: '25Δ Call-Put Skew', value: `${ivSnap.skew25dPct >= 0 ? '+' : ''}${ivSnap.skew25dPct.toFixed(2)}%`, color: 'text-sky-400' },
                    { label: 'Term Slope (Far-Near)', value: `${ivSnap.termStructurePct >= 0 ? '+' : ''}${ivSnap.termStructurePct.toFixed(2)}%`, color: 'text-[var(--text-primary)]' },
                    { label: '1σ Move Band', value: `${formatCompactStrike(ivSnap.lower1Sigma)}–${formatCompactStrike(ivSnap.upper1Sigma)}`, color: 'text-[var(--bull)]' },
                ],
            };
        }
        return {
            title: 'COMBINED PRESSURE',
            items: [
                { label: 'Dealer Regime', value: summary.netGex >= 0 ? 'POSITIVE Γ (PINNING)' : 'NEGATIVE Γ (TREND)', color: summary.netGex >= 0 ? 'text-[var(--bull)] font-bold' : 'text-[var(--bear)] font-bold' },
                { label: 'Gamma Flip', value: formatCompactStrike(keyLevels?.gammaFlip?.strike ?? ivSnap.gammaFlip), color: 'text-sky-400' },
                { label: 'Net Vanna', value: formatGex(summary.totalVannaExposure), color: 'text-pink-400' },
                { label: 'Net Charm', value: formatGex(summary.totalCharmExposure), color: 'text-[var(--gold)]' },
                { label: 'IV 25Δ Skew', value: `${ivSnap.skew25dPct >= 0 ? '+' : ''}${ivSnap.skew25dPct.toFixed(1)}%`, color: 'text-[var(--text-primary)]' },
            ],
        };
    }, [scenarioData, activeMetric, ivSnap, peakExtrema, metricConfig]);

    const maxBarAbsGex = useMemo(
        () => Math.max(1, ...peakExtrema.strikeProfile.map(([, v]) => Math.abs(v))),
        [peakExtrema.strikeProfile],
    );

    return (
        <div
            ref={containerRef}
            className="w-full rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col select-none relative shadow-sm overflow-hidden font-mono"
            style={{ minHeight: '680px' }}
        >
            {/* Top Controls & Dealer Stress Scenario Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] z-20">
                <div className="flex items-center gap-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                        {activeMetric === 'gex' && 'GEX Surface · Black-76 (r=0) WebGL2'}
                        {activeMetric === 'vanna' && 'Vanna Volatility Sensitivity'}
                        {activeMetric === 'charm' && 'Charm Time-Decay Surface (/calendar day)'}
                        {activeMetric === 'iv' && 'Implied Volatility Surface (%)'}
                        {activeMetric === 'combined' && 'Combined Dealer Mechanics'}
                    </span>
                    <span className="text-[10px] text-[var(--text-secondary)] hidden xl:inline">{metricConfig.unit}</span>
                </div>

                {/* Dealer Stress Scenarios */}
                <div className="flex items-center gap-1 bg-[var(--bg-canvas)] p-0.5 rounded-lg border border-[var(--border-subtle)]">
                    <ShieldAlert className="w-3 h-3 ml-1.5 text-[var(--gold)]" />
                    {DEALER_SCENARIOS.map((sc) => (
                        <button
                            key={sc.id}
                            type="button"
                            onClick={() => setScenarioId(sc.id)}
                            title={sc.label}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                                scenarioId === sc.id
                                    ? 'bg-[var(--accent)] text-white'
                                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                        >
                            {sc.shortLabel}
                        </button>
                    ))}
                </div>

                {/* Metric Modes & Camera */}
                <div className="flex items-center gap-1 bg-[var(--bg-canvas)] p-0.5 rounded-lg border border-[var(--border-subtle)]">
                    {(['gex', 'vanna', 'charm', 'iv', 'combined'] as const).map((m) => (
                        <button
                            key={m}
                            type="button"
                            data-testid={`terrain-metric-${m}`}
                            onClick={() => setActiveMetric(m)}
                            className={`px-2.5 py-1 rounded text-[11px] font-bold uppercase transition-colors ${
                                activeMetric === m
                                    ? 'bg-[var(--bull-soft)] text-[var(--bull)] border border-[var(--bull)]/40'
                                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                        >
                            {m}
                        </button>
                    ))}
                    <div className="w-[1px] h-4 bg-[var(--border-subtle)] mx-1" />
                    {(['3d', 'top', 'front'] as const).map((cam) => (
                        <button
                            key={cam}
                            type="button"
                            onClick={() => handleSetCameraMode(cam)}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                cameraMode === cam
                                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                        >
                            {cam}
                        </button>
                    ))}
                    <button
                        type="button"
                        onClick={() => setShowWireframe((v) => !v)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            showWireframe ? 'text-sky-400' : 'text-[var(--text-muted)]'
                        }`}
                        title="Toggle Analytical Strike×DTE Grid"
                    >
                        GRID
                    </button>
                    <button
                        type="button"
                        data-testid="terrain-reset-camera"
                        onClick={handleReset}
                        className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                        title="Reset Scenario & Camera"
                    >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset Camera</span>
                    </button>
                </div>
            </div>

            {/* 3D WebGL Arena + Summary Sidebar */}
            <div className="flex-1 flex flex-col lg:flex-row relative min-h-[470px]">
                <div className="flex-1 relative overflow-hidden min-h-[450px]">
                    {/* Exposure Y-Axis */}
                    <div className="absolute top-14 left-3 bottom-12 flex flex-col justify-between pointer-events-none z-10 select-none text-[9px]">
                        {viewport.exposureTicks.slice().reverse().map((tick, idx) => (
                            <span
                                key={idx}
                                className={
                                    Math.abs(tick.value) < 1e-4
                                        ? 'font-bold text-[var(--text-primary)]'
                                        : tick.value > 0
                                          ? 'text-[var(--bull)]'
                                          : 'text-[var(--bear)]'
                                }
                            >
                                {tick.label}
                            </span>
                        ))}
                    </div>

                    {/* Non-overlapping Structural Callout Pins */}
                    <div className="absolute top-2.5 left-12 right-12 flex flex-wrap items-center justify-center gap-2 pointer-events-none z-10 text-[10px]">
                        <div className="px-2 py-0.5 rounded bg-[var(--bg-canvas)]/90 border border-[var(--bear)]/40">
                            <span className="text-[var(--bear)] font-bold">PUT WALL </span>
                            <span className="text-[var(--text-primary)]">{formatCompactStrike(scenarioData.keyLevels?.putWall?.strike ?? ivSnap.putIvWall)}</span>
                        </div>
                        <div className="px-2 py-0.5 rounded bg-[var(--bg-canvas)]/90 border border-sky-400/40">
                            <span className="text-sky-400 font-bold">FLIP </span>
                            <span className="text-[var(--text-primary)]">{formatCompactStrike(scenarioData.keyLevels?.gammaFlip?.strike ?? ivSnap.gammaFlip)}</span>
                        </div>
                        <div className="px-2.5 py-0.5 rounded bg-[var(--bg-canvas)]/95 border border-[var(--border-strong)] shadow">
                            <span className="text-[var(--text-secondary)] font-bold">SPOT </span>
                            <span className="text-[var(--bull)] font-bold">${scenarioData.spotPrice.toLocaleString()}</span>
                        </div>
                        <div className="px-2 py-0.5 rounded bg-[var(--bg-canvas)]/90 border border-[var(--bull)]/40">
                            <span className="text-[var(--bull)] font-bold">CALL WALL </span>
                            <span className="text-[var(--text-primary)]">{formatCompactStrike(scenarioData.keyLevels?.callWall?.strike ?? ivSnap.callIvWall)}</span>
                        </div>
                        <div className="px-2 py-0.5 rounded bg-[var(--bg-canvas)]/90 border border-[var(--gold)]/40">
                            <span className="text-[var(--gold)] font-bold">1σ MOVE </span>
                            <span className="text-[var(--text-primary)]">±${Math.round(ivSnap.expectedMove1SigmaUsd).toLocaleString()}</span>
                        </div>
                    </div>

                    {/* DTE Z-Axis Tick Labels */}
                    <div
                        data-testid="terrain-dte-axis"
                        className="absolute top-14 right-3 bottom-12 flex flex-col justify-between items-end pointer-events-none z-10 select-none text-[9px] text-[var(--text-secondary)]"
                    >
                        <span className="text-[8px] uppercase text-[var(--text-muted)]">DTE (Z)</span>
                        {viewport.dteTicks.slice().reverse().map((tick, idx) => (
                            <span key={idx} className="tabular-nums rounded bg-[var(--bg-canvas)]/75 px-1">
                                {tick.label}D
                            </span>
                        ))}
                    </div>

                    {/* Color Scale Legend & Snapshot Timestamp */}
                    <div
                        data-testid="terrain-color-legend"
                        className="pointer-events-none absolute bottom-7 left-14 z-10 flex items-center gap-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/90 px-2 py-1 text-[9px] text-[var(--text-secondary)]"
                    >
                        <div className="flex items-center gap-1.5">
                            <span className="tabular-nums">{metricConfig.negativeLabel}</span>
                            <div
                                className="h-2 w-24 rounded-sm"
                                style={{
                                    background:
                                        activeMetric === 'iv'
                                            ? 'linear-gradient(90deg, #1b2440 0%, #2ec2e0 48%, #f5b81f 100%)'
                                            : activeMetric === 'vanna'
                                              ? 'linear-gradient(90deg, #4f46e5 0%, #162235 50%, #ec4899 100%)'
                                              : activeMetric === 'charm'
                                                ? 'linear-gradient(90deg, #db4f14 0%, #162235 50%, #f5ba17 100%)'
                                                : 'linear-gradient(90deg, #f02e57 0%, #162235 50%, #0de0a8 100%)',
                                }}
                            />
                            <span className="tabular-nums">{metricConfig.positiveLabel}</span>
                        </div>
                        <span className="tabular-nums text-[var(--text-muted)]">
                            Range: {activeMetric === 'iv' ? `${Math.round(viewport.exposureDomain[0])}%..${Math.round(viewport.exposureDomain[1])}%` : `${formatGex(viewport.exposureDomain[0])}..${formatGex(viewport.exposureDomain[1])}`}
                        </span>
                        <span className="hidden sm:inline tabular-nums text-[var(--text-muted)]">
                            Snapshot: {scenarioData.timestamp.replace('T', ' ').slice(0, 19)} UTC
                        </span>
                    </div>

                    {/* Strike X-Axis */}
                    <div className="absolute bottom-2 left-14 right-14 flex justify-between text-[9px] text-[var(--text-secondary)] pointer-events-none z-10">
                        {viewport.strikeTicks.map((tick, idx) => (
                            <span key={idx}>{tick.label}</span>
                        ))}
                    </div>

                    {/* Three.js Canvas */}
                    <div
                        ref={canvasContainerRef}
                        onPointerMove={handlePointerMove}
                        onPointerLeave={handlePointerLeave}
                        onClick={handleClick}
                        className="w-full h-full min-h-[450px] cursor-crosshair"
                    />

                    {/* Tooltip */}
                    {hover && (
                        <div
                            data-testid="terrain-hover-tooltip"
                            className="absolute pointer-events-none z-30 bg-[var(--bg-canvas)]/95 border border-[var(--border-strong)] p-2.5 rounded-lg shadow-xl text-[10px] space-y-1.5 min-w-[235px]"
                            style={{
                                left: Math.max(12, Math.min((canvasRectRef.current.width || 600) - 250, hover.screenX + 14)),
                                top: Math.max(12, hover.screenY - 105),
                            }}
                        >
                            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-1">
                                <span className="font-bold text-[var(--text-primary)]">${hover.cell.strike.toLocaleString()}</span>
                                <span className="text-sky-400">{hover.cell.dte.toFixed(1)}D ({hover.cell.expiry})</span>
                                <span
                                    className={`rounded px-1 py-0.5 text-[8px] font-bold ${
                                        hover.isObserved
                                            ? 'bg-[var(--bull-soft)] text-[var(--bull)]'
                                            : 'bg-[var(--gold-soft)] text-[var(--gold)]'
                                    }`}
                                >
                                    {hover.isObserved ? 'OBSERVED' : 'INTERPOLATED'}
                                </span>
                            </div>
                            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[var(--text-secondary)] tabular-nums">
                                <span>IV: <strong className="text-[var(--gold)]">{hover.cell.iv !== null ? `${hover.cell.iv.toFixed(2)}%` : 'N/A'}</strong></span>
                                <span>GEX: <strong className={hover.cell.gexExposure >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}>{formatGex(hover.cell.gexExposure)}</strong></span>
                                <span>Vanna: <strong className="text-pink-400">{formatGex(hover.cell.vannaExposure)}</strong></span>
                                <span>Charm: <strong className="text-[var(--gold)]">{formatGex(hover.cell.charmExposure)}/d</strong></span>
                                <span>OI: <strong className="text-[var(--text-primary)]">{hover.cell.openInterestBtc.toFixed(1)} BTC</strong></span>
                                <span>{metricConfig.label}: <strong className="text-[var(--text-primary)]">{activeMetric === 'iv' ? `${hover.metricValue.toFixed(2)}%` : formatGex(hover.metricValue)}</strong></span>
                            </div>
                        </div>
                    )}
                </div>

                {/* Right Summary Sidebar */}
                <div className="w-full lg:w-72 bg-[var(--bg-elevated)] border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] p-3 flex flex-col justify-between gap-3">
                    <div>
                        <div className="border-b border-[var(--border-subtle)] pb-1.5 flex items-center justify-between mb-2">
                            <span className="text-[11px] font-bold text-[var(--text-primary)]">{summaryCardData.title}</span>
                            <span className="text-[9px] text-[var(--text-muted)]">{scenarioId}</span>
                        </div>
                        <div className="space-y-1.5 text-[10px]">
                            {summaryCardData.items.map((item, idx) => (
                                <div key={idx} className="flex items-center justify-between py-0.5 border-b border-[var(--border-subtle)]/60">
                                    <span className="text-[var(--text-secondary)]">{item.label}</span>
                                    <span className={item.color}>{item.value}</span>
                                </div>
                            ))}
                        </div>
                        {activeMetric === 'combined' && (
                            <div className="mt-3 p-2 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1 text-[10px]">
                                <div className="font-bold text-[var(--text-secondary)] text-[9px] uppercase">Layers</div>
                                <label className="flex items-center gap-1.5 cursor-pointer text-[var(--text-primary)]">
                                    <input type="checkbox" checked={showVannaContours} onChange={(e) => setShowVannaContours(e.target.checked)} />
                                    Vanna Contours
                                </label>
                                <label className="flex items-center gap-1.5 cursor-pointer text-[var(--text-primary)]">
                                    <input type="checkbox" checked={showCharmGlyphs} onChange={(e) => setShowCharmGlyphs(e.target.checked)} />
                                    Charm Vectors
                                </label>
                                <label className="flex items-center gap-1.5 cursor-pointer text-[var(--text-primary)]">
                                    <input type="checkbox" checked={showConfluenceFloor} onChange={(e) => setShowConfluenceFloor(e.target.checked)} />
                                    Thermal Floor
                                </label>
                            </div>
                        )}
                    </div>

                    <div className="pt-2 border-t border-[var(--border-subtle)] text-[9px] text-[var(--text-muted)] space-y-0.5">
                        <div className="flex items-center gap-1 text-[var(--text-secondary)] font-bold">
                            <Compass className="w-3 h-3 text-sky-400" />
                            <span>DRAG ORBIT · SCROLL ZOOM</span>
                        </div>
                        <p>Black-76 GLSL WebGL2 surface · Source: {scenarioData.dataMode}</p>
                    </div>
                </div>
            </div>

            {/* Companion 2D Analytics Strip (Strike GEX Profile · IV Envelope · Historical Wall Hold Rate) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 bg-[var(--bg-canvas)] border-t border-[var(--border-subtle)] text-[10px]">
                {/* Strike Net GEX Bars */}
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <div className="font-bold text-[var(--text-secondary)] mb-1.5 flex items-center justify-between">
                        <span>STRIKE NET GEX PROFILE</span>
                        <span className="text-[9px] text-[var(--text-muted)]">Nearest Spot</span>
                    </div>
                    <div className="space-y-1">
                        {peakExtrema.strikeProfile.slice(0, 6).map(([strike, gex]) => {
                            const pct = Math.min(100, Math.round((Math.abs(gex) / maxBarAbsGex) * 100));
                            return (
                                <div key={strike} className="flex items-center gap-2">
                                    <span className="w-12 text-right tabular-nums text-[var(--text-secondary)]">${(strike / 1000).toFixed(0)}k</span>
                                    <div className="flex-1 h-2 bg-[var(--bg-elevated)] rounded overflow-hidden">
                                        <div
                                            className={gex >= 0 ? 'h-full bg-[var(--bull)]' : 'h-full bg-[var(--bear)]'}
                                            style={{ width: `${pct}%` }}
                                        />
                                    </div>
                                    <span className={`w-14 text-right tabular-nums ${gex >= 0 ? 'text-[var(--bull)]' : 'text-[var(--bear)]'}`}>
                                        {formatGex(gex)}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Expected Move & Skew Card */}
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 flex flex-col justify-between">
                    <div className="font-bold text-[var(--text-secondary)] mb-1.5 flex items-center gap-1.5">
                        <TrendingUp className="w-3.5 h-3.5 text-sky-400" />
                        <span>IMPLIED VOLATILITY ENVELOPE</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                        <div className="p-1.5 rounded bg-[var(--bg-elevated)]">
                            <div className="text-[9px] text-[var(--text-muted)]">1σ Upper / Lower</div>
                            <div className="font-bold text-[var(--text-primary)]">${Math.round(ivSnap.upper1Sigma).toLocaleString()} / ${Math.round(ivSnap.lower1Sigma).toLocaleString()}</div>
                        </div>
                        <div className="p-1.5 rounded bg-[var(--bg-elevated)]">
                            <div className="text-[9px] text-[var(--text-muted)]">2σ Outer Envelope</div>
                            <div className="font-bold text-[var(--text-primary)]">${Math.round(ivSnap.upper2Sigma).toLocaleString()} / ${Math.round(ivSnap.lower2Sigma).toLocaleString()}</div>
                        </div>
                        <div className="p-1.5 rounded bg-[var(--bg-elevated)]">
                            <div className="text-[9px] text-[var(--text-muted)]">25Δ Call-Put Skew</div>
                            <div className="font-bold text-sky-400">{ivSnap.skew25dPct >= 0 ? '+' : ''}{ivSnap.skew25dPct.toFixed(2)}%</div>
                        </div>
                        <div className="p-1.5 rounded bg-[var(--bg-elevated)]">
                            <div className="text-[9px] text-[var(--text-muted)]">Term Slope (Far-Near)</div>
                            <div className="font-bold text-[var(--gold)]">{ivSnap.termStructurePct >= 0 ? '+' : ''}{ivSnap.termStructurePct.toFixed(2)}%</div>
                        </div>
                    </div>
                </div>

                {/* Historical IV Wall Hold-Rate Reaction Telemetry */}
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 flex flex-col justify-between">
                    <div className="font-bold text-[var(--text-secondary)] mb-1.5 flex items-center justify-between">
                        <span>HISTORICAL IV WALL REACTIONS</span>
                        <span className="text-[9px] text-[var(--bull)]">Supabase + Binance</span>
                    </div>
                    {historicalStats ? (
                        <div className="grid grid-cols-3 gap-1.5">
                            <div className="p-2 rounded bg-[var(--bg-elevated)] text-center">
                                <div className="text-[9px] text-[var(--text-muted)]">Wall Tests</div>
                                <div className="text-sm font-bold text-[var(--text-primary)]">{historicalStats.totalTests}</div>
                            </div>
                            <div className="p-2 rounded bg-[var(--bg-elevated)] text-center">
                                <div className="text-[9px] text-[var(--text-muted)]">Held Rate</div>
                                <div className="text-sm font-bold text-[var(--bull)]">{historicalStats.wallHoldRatePct.toFixed(1)}%</div>
                            </div>
                            <div className="p-2 rounded bg-[var(--bg-elevated)] text-center">
                                <div className="text-[9px] text-[var(--text-muted)]">Breakouts</div>
                                <div className="text-sm font-bold text-[var(--gold)]">{Math.max(0, historicalStats.totalTests - historicalStats.heldCount)}</div>
                            </div>
                        </div>
                    ) : (
                        <div className="text-[var(--text-muted)] py-3">Sampling historical IV wall touch reactions...</div>
                    )}
                    <div className="text-[9px] text-[var(--text-muted)] mt-1">
                        Monitors Call Wall ({formatCompactStrike(ivSnap.callIvWall)}) & Put Wall ({formatCompactStrike(ivSnap.putIvWall)}) bounces vs sweep reclaims.
                    </div>
                </div>
            </div>

            <OptionsExpirySliceChart
                data={scenarioData}
                selectedExpiry={selectedSliceExpiry}
                onSelectExpiry={setSelectedSliceExpiry}
            />
        </div>
    );
}
