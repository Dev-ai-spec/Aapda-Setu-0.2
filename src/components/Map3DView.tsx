import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  CloudRain,
  Compass,
  Crosshair,
  Droplets,
  Layers,
  LocateFixed,
  RefreshCw,
  RotateCcw,
  Route,
  Wind,
  X,
} from 'lucide-react';
import type {
  AppMode,
  DisasterRecord,
  LiveFeedsPayload,
  NdrfTeamRecord,
  OverviewStats,
  ReliefCampRecord,
  SafeRouteResponse,
  StateRecord,
} from '../types.ts';
import {
  ANDAMAN_POLYS,
  CAMERA_PRESETS,
  HAZARD_COLORS,
  INDIA_MAINLAND_POLY,
  SRI_LANKA_POLY,
  isCampSubmergedAtLevel,
  latLonToWorld,
  sampleElevation,
  worldToLatLon,
} from './indiaGeo.ts';
import {
  buildPrecipitationTexture,
  createDopplerRadarSweepMaterial,
  createPrecipitationOverlayMaterial,
  fetchLiveRadarSnapshot,
  getIndiaRadarBounds,
  precipBandLabel,
  precipColorRgba,
  seedRadarFromLiveFeeds,
  type RadarSnapshot,
} from '../lib/weatherRadar.ts';

interface Map3DViewProps {
  disasters: DisasterRecord[];
  camps: ReliefCampRecord[];
  teams: NdrfTeamRecord[];
  states: StateRecord[];
  overview: OverviewStats | null;
  selectedDisasterId: number | null;
  onSelectDisaster: (id: number | null) => void;
  appMode?: AppMode;
  publicView?: boolean;
  userLocation?: { lat: number; lon: number; accuracy?: number } | null;
  floodLevel?: number;
  onFloodLevelChange?: (val: number) => void;
  liveFeeds?: LiveFeedsPayload | null;
  sosPin?: { lat: number; lon: number } | null;
  safeRoute?: SafeRouteResponse | null;
  routeLoading?: boolean;
  routeError?: string | null;
  targetCampId?: number | null;
  onSelectTargetCamp?: (campId: number | null) => void;
  onClearRoute?: () => void;
  onDropSosPin?: (lat: number, lon: number, targetCampId?: number | null) => void;
}

function createEvacRouteMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uDashCount: { value: 14.0 },
      uBase: { value: new THREE.Color('#10B981') },
      uGlow: { value: new THREE.Color('#6EE7B7') },
      uTip: { value: new THREE.Color('#ECFEFF') },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime;
      uniform float uDashCount;
      uniform vec3 uBase;
      uniform vec3 uGlow;
      uniform vec3 uTip;
      varying vec2 vUv;
      void main(){
        float phase = fract(vUv.x * uDashCount - uTime * 1.25);
        float dashMask = smoothstep(0.06, 0.14, phase) * (1.0 - smoothstep(0.58, 0.68, phase));
        if (dashMask < 0.01) discard;
        float tip = smoothstep(0.36, 0.60, phase);
        float breathe = 0.88 + 0.12 * sin(uTime * 3.4 - vUv.x * 6.0);
        vec3 col = mix(uBase, uGlow, smoothstep(0.12, 0.48, phase));
        col = mix(col, uTip, tip * 0.72);
        gl_FragColor = vec4(col * (1.0 + 0.42 * tip) * breathe, dashMask * 0.98);
      }
    `,
  });
}

function createEvacRouteGlowMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uDashCount: { value: 14.0 },
      uHalo: { value: new THREE.Color('#14B8A6') },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime;
      uniform float uDashCount;
      uniform vec3 uHalo;
      varying vec2 vUv;
      void main(){
        float phase = fract(vUv.x * uDashCount - uTime * 1.25);
        float softDash = smoothstep(0.0, 0.18, phase) * (1.0 - smoothstep(0.52, 0.78, phase));
        float pulse = 0.8 + 0.2 * sin(uTime * 3.4 - vUv.x * 4.5);
        float alpha = softDash * 0.48 * pulse;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uHalo, alpha);
      }
    `,
  });
}

const HAZARD_FILTERS = ['All', 'Flood', 'Cyclone', 'Landslide', 'Earthquake', 'Heatwave', 'Drought'] as const;

// Pre-allocated scratch math helpers (zero GC inside animation loop)
const _v3 = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createTerrainTextures(maxAniso: number) {
  // Subtle topographic grid + grain albedo & bump canvas textures
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d')!;
  actx.fillStyle = '#1d2b3d';
  actx.fillRect(0, 0, size, size);

  // Subtle contour grid lines
  actx.strokeStyle = 'rgba(148, 184, 224, 0.14)';
  actx.lineWidth = 1;
  for (let i = 0; i <= size; i += 32) {
    actx.beginPath();
    actx.moveTo(i, 0);
    actx.lineTo(i, size);
    actx.stroke();
    actx.beginPath();
    actx.moveTo(0, i);
    actx.lineTo(size, i);
    actx.stroke();
  }
  // Fine tactile grain
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = 0.03 + Math.random() * 0.06;
    actx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(8,14,24,${a})`;
    actx.fillRect(x, y, 2, 2);
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(0.08, 0.08);
  albedo.anisotropy = maxAniso;

  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sctx = shadowCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.2)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 128, 128);
  const contactShadowTex = new THREE.CanvasTexture(shadowCanvas);

  const helipadCanvas = document.createElement('canvas');
  helipadCanvas.width = 128;
  helipadCanvas.height = 128;
  const hctx = helipadCanvas.getContext('2d')!;
  hctx.fillStyle = '#1e293b';
  hctx.fillRect(0, 0, 128, 128);
  hctx.strokeStyle = '#38bdf8';
  hctx.lineWidth = 6;
  hctx.beginPath();
  hctx.arc(64, 64, 48, 0, Math.PI * 2);
  hctx.stroke();
  hctx.fillStyle = '#e2e8f0';
  hctx.fillRect(42, 34, 11, 60);
  hctx.fillRect(75, 34, 11, 60);
  hctx.fillRect(42, 58, 44, 11);
  const helipadTex = new THREE.CanvasTexture(helipadCanvas);
  helipadTex.colorSpace = THREE.SRGBColorSpace;
  helipadTex.anisotropy = maxAniso;

  return { albedo, contactShadowTex, helipadTex };
}

function buildExtrudedLandmass(
  poly: Array<[number, number]>,
  depth: number,
  bevelSize = 0.08
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  poly.forEach(([lon, lat], idx) => {
    const { x, z } = latLonToWorld(lat, lon);
    // RotateX(-Math.PI/2) maps shape (x, y) -> world (x, -y) so pass -z
    if (idx === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

// Composite 3–12 part procedural hazard beacons (bottom-center pivoted at y=0)
function buildHazardMarkerGroup(
  disaster: DisasterRecord,
  isSelected: boolean,
  shadowTex: THREE.Texture,
  geoms: {
    hexBase: THREE.CylinderGeometry;
    plinth: THREE.CylinderGeometry;
    mast: THREE.CylinderGeometry;
    ring: THREE.TorusGeometry;
    capSphere: THREE.SphereGeometry;
    wedge: THREE.ConeGeometry;
    tank: THREE.CylinderGeometry;
    shadowPlane: THREE.PlaneGeometry;
  }
): { group: THREE.Group; animRefs: { rings: THREE.Object3D[]; head?: THREE.Object3D; phase: number; isCritical?: boolean } } {
  const group = new THREE.Group();
  const baseHex = HAZARD_COLORS[disaster.disaster_type] || '#F59E0B';
  const accentColor = new THREE.Color(baseHex);
  const sevScale =
    disaster.severity === 'Critical'
      ? 1.25
      : disaster.severity === 'High'
        ? 1.05
        : disaster.severity === 'Moderate'
          ? 0.9
          : 0.78;
  const isResolved = disaster.status === 'Resolved';

  const metalDark = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.78,
    roughness: 0.34,
  });
  const collarMat = new THREE.MeshStandardMaterial({
    color: isSelected ? 0xfbbf24 : accentColor,
    metalness: 0.45,
    roughness: 0.35,
    emissive: accentColor,
    emissiveIntensity: isResolved ? 0.15 : isSelected ? 1.15 : 0.6,
  });
  const mattePlinthMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.15,
    roughness: 0.85,
  });
  const ringMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    metalness: 0.3,
    roughness: 0.25,
    transparent: true,
    opacity: isResolved ? 0.28 : 0.72,
    emissive: accentColor,
    emissiveIntensity: isResolved ? 0.08 : 0.55,
  });

  // Soft radial contact shadow flush with terrain
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.55,
  });
  const shadowMesh = new THREE.Mesh(geoms.shadowPlane, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.03;
  shadowMesh.scale.setScalar(1.35 * sevScale);
  group.add(shadowMesh);

  // Part 1: Grounded hexagonal foundation pad (y=0 bottom pivot)
  const pad = new THREE.Mesh(geoms.hexBase, mattePlinthMat);
  pad.position.y = 0.09;
  pad.castShadow = true;
  pad.receiveShadow = true;
  group.add(pad);

  // Part 2: Brushed steel stepped plinth
  const plinth = new THREE.Mesh(geoms.plinth, metalDark);
  plinth.position.y = 0.26;
  plinth.castShadow = true;
  group.add(plinth);

  const isCritical = disaster.severity === 'Critical' && !isResolved;
  const animRefs: { rings: THREE.Object3D[]; head?: THREE.Object3D; phase: number; isCritical?: boolean } = {
    rings: [],
    phase: (disaster.disaster_id * 1.37) % (Math.PI * 2),
    isCritical,
  };

  const beaconHeight = 1.45 * sevScale + Math.min(0.8, Math.log10(disaster.affected_count + 10) * 0.15);

  // Type-specific multi-part secondary silhouette + accent details
  if (disaster.disaster_type === 'Cyclone') {
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(geoms.ring, ringMat);
      r.rotation.x = Math.PI / 2 + (i - 1) * 0.12;
      r.position.y = 0.42 + i * 0.34;
      r.scale.setScalar(1.35 - i * 0.28);
      group.add(r);
      animRefs.rings.push(r);
    }
    const core = new THREE.Mesh(geoms.mast, metalDark);
    core.scale.set(1.2, beaconHeight * 0.85, 1.2);
    core.position.y = 0.25 + (beaconHeight * 0.85) * 0.5;
    group.add(core);
  } else if (disaster.disaster_type === 'Landslide') {
    // Beveled debris slope cone + retaining wall block + hazard spire
    const slope = new THREE.Mesh(geoms.wedge, mattePlinthMat);
    slope.position.set(-0.18, 0.42, 0.08);
    slope.rotation.z = 0.28;
    slope.scale.set(0.95, 0.72, 0.95);
    slope.castShadow = true;
    group.add(slope);
    const rock2 = new THREE.Mesh(geoms.wedge, metalDark);
    rock2.position.set(0.24, 0.32, -0.14);
    rock2.rotation.z = -0.35;
    rock2.scale.set(0.55, 0.48, 0.55);
    group.add(rock2);
    const mast = new THREE.Mesh(geoms.mast, metalDark);
    mast.scale.set(1, beaconHeight, 1);
    mast.position.y = 0.25 + beaconHeight * 0.5;
    group.add(mast);
  } else if (disaster.disaster_type === 'Industrial') {
    // Twin containment silos + vertical stack
    const siloA = new THREE.Mesh(geoms.tank, metalDark);
    siloA.position.set(-0.22, 0.45, 0);
    group.add(siloA);
    const siloB = new THREE.Mesh(geoms.tank, mattePlinthMat);
    siloB.position.set(0.22, 0.42, 0.08);
    siloB.scale.setScalar(0.85);
    group.add(siloB);
    const mast = new THREE.Mesh(geoms.mast, metalDark);
    mast.scale.set(0.95, beaconHeight, 0.95);
    mast.position.y = 0.25 + beaconHeight * 0.5;
    group.add(mast);
  } else {
    // Flood, Earthquake, Heatwave, Drought — vertical spire + dual concentric wave/thermal rings
    const mast = new THREE.Mesh(geoms.mast, metalDark);
    mast.scale.set(1, beaconHeight, 1);
    mast.position.y = 0.25 + beaconHeight * 0.5;
    mast.castShadow = true;
    group.add(mast);

    const ringCount = disaster.disaster_type === 'Earthquake' ? 3 : 2;
    for (let i = 0; i < ringCount; i++) {
      const r = new THREE.Mesh(geoms.ring, ringMat);
      r.rotation.x = Math.PI / 2;
      r.position.y = 0.14 + i * 0.22;
      r.scale.setScalar(0.9 + i * 0.48);
      group.add(r);
      animRefs.rings.push(r);
    }
  }

  // Accent collar + glowing top beacon sphere (primary read at any angle)
  const collar = new THREE.Mesh(geoms.plinth, collarMat);
  collar.position.y = 0.25 + beaconHeight * 0.96;
  collar.scale.set(0.7, 0.35, 0.7);
  group.add(collar);

  const head = new THREE.Mesh(geoms.capSphere, collarMat);
  head.position.y = 0.42 + beaconHeight;
  head.scale.setScalar(isSelected ? 1.38 : 1.0 * sevScale);
  head.castShadow = true;
  group.add(head);
  animRefs.head = head;

  // Dedicated crimson pulsing wave rings for Critical disasters
  if (disaster.severity === 'Critical' && !isResolved) {
    const critRingMat = new THREE.MeshBasicMaterial({
      color: 0xff2d2d,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    for (let i = 0; i < 2; i++) {
      const cWave = new THREE.Mesh(geoms.ring, critRingMat.clone());
      cWave.rotation.x = Math.PI / 2;
      cWave.position.y = 0.08 + i * 0.05;
      cWave.scale.setScalar(1.0 + i * 0.55);
      group.add(cWave);
      animRefs.rings.push(cWave);
    }
    critRingMat.dispose();
  }

  // Selection halo ring
  if (isSelected) {
    const selRing = new THREE.Mesh(
      geoms.ring,
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.95 })
    );
    selRing.rotation.x = Math.PI / 2;
    selRing.position.y = 0.12;
    selRing.scale.setScalar(1.65);
    group.add(selRing);
  }

  // Invisible wider hit proxy for crisp raycasting on layer 1
  const hitProxy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 0.95, beaconHeight + 1.0, 10),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitProxy.position.y = (beaconHeight + 1.0) * 0.5;
  hitProxy.userData = { disasterId: disaster.disaster_id };
  hitProxy.layers.set(1);
  group.add(hitProxy);

  return { group, animRefs };
}

export default function Map3DView({
  disasters,
  camps,
  teams,
  overview,
  selectedDisasterId,
  onSelectDisaster,
  appMode = 'command',
  publicView = true,
  userLocation = null,
  floodLevel = 0,
  onFloodLevelChange,
  liveFeeds = null,
  sosPin = null,
  safeRoute = null,
  routeLoading = false,
  routeError = null,
  targetCampId = null,
  onSelectTargetCamp,
  onClearRoute,
  onDropSosPin,
}: Map3DViewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [hazardFilter, setHazardFilter] = useState<string>('All');
  const [showCamps, setShowCamps] = useState(true);
  const [showNdrf, setShowNdrf] = useState(true);
  const [showWindRing, setShowWindRing] = useState(true);
  const [showRadar, setShowRadar] = useState(false);
  const [radarSnap, setRadarSnap] = useState<RadarSnapshot | null>(null);
  const [radarLoading, setRadarLoading] = useState(false);
  const [reliefScale, setReliefScale] = useState(1.0);
  const [activePreset, setActivePreset] = useState('overview');
  const [dockOpen, setDockOpen] = useState(!publicView);
  const [routePickMode, setRoutePickMode] = useState(false);
  const [hoveredTitle, setHoveredTitle] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const totalCasualties = useMemo(
    () => disasters.reduce((sum, d) => sum + (d.casualties || 0), 0),
    [disasters]
  );

  const onSelectRef = useRef(onSelectDisaster);
  onSelectRef.current = onSelectDisaster;
  const appModeRef = useRef(appMode);
  appModeRef.current = appMode;
  const routePickModeRef = useRef(routePickMode);
  routePickModeRef.current = routePickMode;
  const sosPinRef = useRef(sosPin);
  sosPinRef.current = sosPin;
  const userLocationRef = useRef(userLocation);
  userLocationRef.current = userLocation;
  const onDropSosPinRef = useRef(onDropSosPin);
  onDropSosPinRef.current = onDropSosPin;
  const onSelectTargetCampRef = useRef(onSelectTargetCamp);
  onSelectTargetCampRef.current = onSelectTargetCamp;

  const filteredDisasters = useMemo(() => {
    if (hazardFilter === 'All') return disasters;
    return disasters.filter((d) => d.disaster_type === hazardFilter);
  }, [disasters, hazardFilter]);

  const submergedCount = useMemo(
    () => camps.filter((c) => isCampSubmergedAtLevel(c.lat, c.lon, floodLevel)).length,
    [camps, floodLevel]
  );

  const odishaWindKmh = useMemo(() => {
    const od = liveFeeds?.regions.find((r) => r.slug === 'odisha-puri');
    return od?.wind_speed_kmh ?? 42;
  }, [liveFeeds]);

  // Ref bridge so React state updates never recreate the WebGL context
  const sceneRefs = useRef<{
    markerGroup: THREE.Group | null;
    campGroup: THREE.Group | null;
    ndrfGroup: THREE.Group | null;
    routeGroup: THREE.Group | null;
    floodMesh: THREE.Mesh | null;
    cycloneGroup: THREE.Group | null;
    mainlandMesh: THREE.Mesh | null;
    reliefMeshes: THREE.Mesh[];
    sharedGeoms: {
      hexBase: THREE.CylinderGeometry;
      plinth: THREE.CylinderGeometry;
      mast: THREE.CylinderGeometry;
      ring: THREE.TorusGeometry;
      capSphere: THREE.SphereGeometry;
      wedge: THREE.ConeGeometry;
      tank: THREE.CylinderGeometry;
      shadowPlane: THREE.PlaneGeometry;
    } | null;
    contactShadowTex: THREE.Texture | null;
    helipadTex: THREE.Texture | null;
    animItems: Array<{ rings: THREE.Object3D[]; head?: THREE.Object3D; phase: number; isCritical?: boolean }>;
    targetCamPos: THREE.Vector3 | null;
    targetLookAt: THREE.Vector3 | null;
    reliefScale: number;
    floodLevel: number;
    windSpeedKmh: number;
    showWindRing: boolean;
    requestTick?: () => void;
    hitTargets: THREE.Object3D[];
    campHitTargets: THREE.Object3D[];
    disasterTitleMap: Map<number, string>;
    campTitleMap: Map<number, string>;
    routeShaderMat: THREE.ShaderMaterial | null;
    routeGlowMat: THREE.ShaderMaterial | null;
    routeDestHalo: THREE.Mesh | null;
    routePulseBeads: Array<{ mesh: THREE.Mesh; offset: number; curve: THREE.CatmullRomCurve3 }>;
    radarGroup: THREE.Group | null;
    radarSweepMat: THREE.ShaderMaterial | null;
    precipMat: THREE.ShaderMaterial | null;
    precipTex: THREE.CanvasTexture | null;
  }>({
    markerGroup: null,
    campGroup: null,
    ndrfGroup: null,
    routeGroup: null,
    floodMesh: null,
    cycloneGroup: null,
    mainlandMesh: null,
    reliefMeshes: [],
    sharedGeoms: null,
    contactShadowTex: null,
    helipadTex: null,
    animItems: [],
    targetCamPos: null,
    targetLookAt: null,
    reliefScale: 1.0,
    floodLevel: 0,
    windSpeedKmh: 42,
    showWindRing: true,
    hitTargets: [],
    campHitTargets: [],
    disasterTitleMap: new Map(),
    campTitleMap: new Map(),
    routeShaderMat: null,
    routeGlowMat: null,
    routeDestHalo: null,
    routePulseBeads: [],
    radarGroup: null,
    radarSweepMat: null,
    precipMat: null,
    precipTex: null,
  });

  // Keyboard shortcut: H to toggle bottom control dock
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'h' || e.key === 'H') setDockOpen((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Initialize Three.js scene ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    const dprCap = window.innerWidth < 768 ? 1.5 : 2;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, dprCap));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#000000');
    scene.fog = new THREE.FogExp2('#000000', 0.0115);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 220);
    camera.position.set(0.5, 21.5, 25.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.minDistance = 8;
    controls.maxDistance = 58;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.target.set(0.5, 0.4, 0.2);

    controls.addEventListener('start', () => {
      sceneRefs.current.targetCamPos = null;
      sceneRefs.current.targetLookAt = null;
    });

    // Studio warm/cool 3-point lighting rig
    const hemi = new THREE.HemisphereLight('#8cb8f2', '#172133', 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffead0', 2.05);
    keyLight.position.set(16, 28, 18);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -22;
    keyLight.shadow.camera.right = 22;
    keyLight.shadow.camera.top = 22;
    keyLight.shadow.camera.bottom = -22;
    keyLight.shadow.camera.near = 4;
    keyLight.shadow.camera.far = 75;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.025;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#5aa9ff', 0.85);
    rimLight.position.set(-20, 14, -18);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const { albedo, contactShadowTex, helipadTex } = createTerrainTextures(maxAniso);
    sceneRefs.current.contactShadowTex = contactShadowTex;
    sceneRefs.current.helipadTex = helipadTex;

    // Endless Indian Ocean / surrounding water surface extending into horizon fog
    const oceanGeo = new THREE.PlaneGeometry(240, 240, 1, 1);
    const oceanMat = new THREE.MeshStandardMaterial({
      color: '#050505',
      roughness: 0.45,
      metalness: 0.4,
    });
    const ocean = new THREE.Mesh(oceanGeo, oceanMat);
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.y = -0.06;
    ocean.receiveShadow = true;
    scene.add(ocean);

    // Subtle ocean tactical graticule grid (polygonOffset prevents z-fighting)
    const grid = new THREE.GridHelper(120, 48, 0x264466, 0x162a42);
    grid.position.y = -0.02;
    const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material];
    gridMats.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.38;
      m.depthWrite = false;
    });
    scene.add(grid);

    // Mainland India extruded relief body
    const mainlandGeo = buildExtrudedLandmass(INDIA_MAINLAND_POLY, 0.72, 0.09);
    const landMat = new THREE.MeshStandardMaterial({
      map: albedo,
      color: '#2c415a',
      roughness: 0.72,
      metalness: 0.14,
    });
    const mainlandMesh = new THREE.Mesh(mainlandGeo, landMat);
    mainlandMesh.position.y = 0;
    mainlandMesh.castShadow = true;
    mainlandMesh.receiveShadow = true;
    scene.add(mainlandMesh);
    sceneRefs.current.mainlandMesh = mainlandMesh;

    // Interactive translucent floodwater plane raised dynamically by Flood Slider
    const floodGeo = new THREE.PlaneGeometry(38, 36, 1, 1);
    const floodMat = new THREE.MeshStandardMaterial({
      color: '#0284c7',
      emissive: '#0c4a6e',
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.42,
      roughness: 0.16,
      metalness: 0.35,
      depthWrite: false,
    });
    const floodMesh = new THREE.Mesh(floodGeo, floodMat);
    floodMesh.rotation.x = -Math.PI / 2;
    floodMesh.position.set(0.5, 0.72, 0.2);
    floodMesh.visible = false;
    scene.add(floodMesh);
    sceneRefs.current.floodMesh = floodMesh;

    // Rotating Cyclone Wind Ring over Odisha / Bay of Bengal
    const cycloneGroup = new THREE.Group();
    const odPos = latLonToWorld(19.81, 86.25);
    cycloneGroup.position.set(odPos.x, 1.38, odPos.z);
    for (let i = 0; i < 3; i++) {
      const cRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.95 + i * 0.72, 0.045, 8, 48, Math.PI * 1.45),
        new THREE.MeshBasicMaterial({
          color: i === 0 ? '#a78bfa' : '#38bdf8',
          transparent: true,
          opacity: 0.72 - i * 0.18,
        })
      );
      cRing.rotation.x = Math.PI / 2;
      cRing.rotation.z = i * 1.1;
      cycloneGroup.add(cRing);
    }
    scene.add(cycloneGroup);
    sceneRefs.current.cycloneGroup = cycloneGroup;

    // Crisp illuminated coastline border line seated just above top surface
    const borderPts = INDIA_MAINLAND_POLY.map(([lon, lat]) => {
      const { x, z } = latLonToWorld(lat, lon);
      return new THREE.Vector3(x, 0.88, z);
    });
    borderPts.push(borderPts[0].clone());
    const borderLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(borderPts),
      new THREE.LineBasicMaterial({ color: '#60a5fa', transparent: true, opacity: 0.72 })
    );
    scene.add(borderLine);

    // Elevated Topographic Relief Ridges (Himalayas, Western Ghats, Deccan, Vindhya, Aravalli)
    const reliefMeshes: THREE.Mesh[] = [];
    const ridgeConfigs: Array<{
      lat: number;
      lon: number;
      rx: number;
      rz: number;
      h: number;
      rot: number;
      color: string;
    }> = [
      // Ladakh / Jammu Kashmir / Himachal Himalayas
      { lat: 34.0, lon: 76.5, rx: 3.1, rz: 1.45, h: 2.3, rot: -0.45, color: '#64748b' },
      { lat: 31.3, lon: 78.5, rx: 2.7, rz: 1.15, h: 1.95, rot: -0.6, color: '#586c84' },
      { lat: 29.7, lon: 80.5, rx: 2.2, rz: 0.95, h: 1.65, rot: -0.35, color: '#586c84' },
      // Sikkim / Arunachal Himalayas
      { lat: 27.6, lon: 88.6, rx: 1.1, rz: 0.75, h: 1.45, rot: 0.1, color: '#64748b' },
      { lat: 28.0, lon: 94.0, rx: 2.8, rz: 1.0, h: 1.85, rot: 0.25, color: '#5b7088' },
      // Western Ghats spine
      { lat: 17.5, lon: 73.7, rx: 0.8, rz: 3.1, h: 0.65, rot: -0.18, color: '#3b536b' },
      { lat: 12.2, lon: 75.9, rx: 0.75, rz: 2.5, h: 0.78, rot: -0.35, color: '#3b536b' },
      // Deccan plateau terrace
      { lat: 17.8, lon: 77.5, rx: 3.4, rz: 3.5, h: 0.36, rot: 0.15, color: '#33485f' },
      // Aravalli hills
      { lat: 25.5, lon: 73.5, rx: 0.85, rz: 2.4, h: 0.52, rot: 0.48, color: '#45596e' },
      // Vindhya / Satpura
      { lat: 22.4, lon: 78.5, rx: 3.6, rz: 1.1, h: 0.48, rot: -0.08, color: '#3f546b' },
      // Eastern Ghats
      { lat: 18.8, lon: 83.2, rx: 0.9, rz: 2.4, h: 0.42, rot: 0.55, color: '#364b62' },
    ];

    const ridgeGeo = new THREE.ConeGeometry(1, 1, 7);
    ridgeGeo.translate(0, 0.5, 0);
    for (const rc of ridgeConfigs) {
      const { x, z } = latLonToWorld(rc.lat, rc.lon);
      const rMat = new THREE.MeshStandardMaterial({
        color: rc.color,
        roughness: 0.84,
        metalness: 0.08,
        flatShading: true,
      });
      const m = new THREE.Mesh(ridgeGeo, rMat);
      m.position.set(x, 0.82, z);
      m.scale.set(rc.rx, rc.h, rc.rz);
      m.rotation.y = rc.rot;
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.baseH = rc.h;
      scene.add(m);
      reliefMeshes.push(m);
    }
    sceneRefs.current.reliefMeshes = reliefMeshes;

    // Sri Lanka & Andaman/Nicobar islands
    const sriLanka = new THREE.Mesh(buildExtrudedLandmass(SRI_LANKA_POLY, 0.42, 0.05), landMat);
    sriLanka.receiveShadow = true;
    scene.add(sriLanka);

    ANDAMAN_POLYS.forEach((poly) => {
      const isl = new THREE.Mesh(buildExtrudedLandmass(poly, 0.32, 0.03), landMat);
      scene.add(isl);
    });

    // Shared geometries for instanced/composite markers
    const sharedGeoms = {
      hexBase: new THREE.CylinderGeometry(0.46, 0.54, 0.18, 6),
      plinth: new THREE.CylinderGeometry(0.32, 0.38, 0.18, 12),
      mast: new THREE.CylinderGeometry(0.065, 0.095, 1.0, 10),
      ring: new THREE.TorusGeometry(0.62, 0.04, 8, 28),
      capSphere: new THREE.SphereGeometry(0.24, 16, 16),
      wedge: new THREE.ConeGeometry(0.38, 0.8, 6),
      tank: new THREE.CylinderGeometry(0.16, 0.16, 0.46, 12),
      shadowPlane: new THREE.PlaneGeometry(1.5, 1.5),
    };
    sceneRefs.current.sharedGeoms = sharedGeoms;

    const markerGroup = new THREE.Group();
    const campGroup = new THREE.Group();
    const ndrfGroup = new THREE.Group();
    const routeGroup = new THREE.Group();
    const radarGroup = new THREE.Group();
    scene.add(markerGroup);
    scene.add(campGroup);
    scene.add(ndrfGroup);
    scene.add(routeGroup);
    scene.add(radarGroup);
    sceneRefs.current.markerGroup = markerGroup;
    sceneRefs.current.campGroup = campGroup;
    sceneRefs.current.ndrfGroup = ndrfGroup;
    sceneRefs.current.routeGroup = routeGroup;
    sceneRefs.current.radarGroup = radarGroup;

    // Raycaster on dedicated layer 1
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverTime = 0;

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTime < 45) return;
      lastHoverTime = now;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(sceneRefs.current.hitTargets, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData.disasterId as number;
        renderer.domElement.style.cursor = 'pointer';
        setHoveredTitle(sceneRefs.current.disasterTitleMap.get(id) ?? null);
        return;
      }
      const campHits = raycaster.intersectObjects(sceneRefs.current.campHitTargets, false);
      if (campHits.length > 0) {
        const cid = campHits[0].object.userData.campId as number;
        renderer.domElement.style.cursor = 'pointer';
        setHoveredTitle(sceneRefs.current.campTitleMap.get(cid) ?? null);
        return;
      }
      renderer.domElement.style.cursor =
        appModeRef.current === 'sos' || routePickModeRef.current ? 'crosshair' : 'grab';
      setHoveredTitle(null);
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, camera);
      // Clicking any 3D relief camp pin calculates a safe evacuation route to it
      const campHits = raycaster.intersectObjects(sceneRefs.current.campHitTargets, false);
      if (campHits.length > 0 && onDropSosPinRef.current) {
        const cid = campHits[0].object.userData.campId as number;
        const origin = sosPinRef.current ?? userLocationRef.current ?? { lat: 20.2961, lon: 85.8245 };
        onSelectTargetCampRef.current?.(cid);
        onDropSosPinRef.current(origin.lat, origin.lon, cid);
        setRoutePickMode(false);
        return;
      }

      if (
        (appModeRef.current === 'sos' || routePickModeRef.current) &&
        sceneRefs.current.mainlandMesh &&
        onDropSosPinRef.current
      ) {
        const terrainRay = new THREE.Raycaster();
        terrainRay.setFromCamera(pointer, camera);
        const landHits = terrainRay.intersectObject(sceneRefs.current.mainlandMesh, false);
        if (landHits.length > 0) {
          const p = landHits[0].point;
          const { lat, lon } = worldToLatLon(p.x, p.z);
          if (lat >= 5 && lat <= 38 && lon >= 67 && lon <= 98) {
            onSelectTargetCampRef.current?.(null);
            onDropSosPinRef.current(Number(lat.toFixed(3)), Number(lon.toFixed(3)), null);
            setRoutePickMode(false);
            return;
          }
        }
      }

      const hits = raycaster.intersectObjects(sceneRefs.current.hitTargets, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData.disasterId as number;
        onSelectRef.current(id);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      if (document.hidden) {
        frameId = window.setTimeout(tick, 400);
        return;
      }
      const dt = Math.min(clock.getDelta(), 0.08);
      const t = clock.elapsedTime;

      // Smooth exponential camera preset damping
      const { targetCamPos, targetLookAt } = sceneRefs.current;
      if (targetCamPos && targetLookAt) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, 5.2, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, 5.2, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, 5.2, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, targetLookAt.x, 5.2, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, targetLookAt.y, 5.2, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, targetLookAt.z, 5.2, dt);

        if (
          _v3.copy(camera.position).distanceTo(targetCamPos) < 0.06 &&
          _v3.copy(controls.target).distanceTo(targetLookAt) < 0.06
        ) {
          sceneRefs.current.targetCamPos = null;
          sceneRefs.current.targetLookAt = null;
        }
      }

      // Animate hazard rings (stronger crimson wave expand + beacon pulse for Critical)
      for (const item of sceneRefs.current.animItems) {
        const speed = item.isCritical ? 1.05 : 0.55;
        const maxExpand = item.isCritical ? 2.45 : 1.15;
        item.rings.forEach((ring, idx) => {
          const wave = ((t * speed + item.phase + idx * 0.33) % 1);
          const s = 0.65 + wave * maxExpand;
          ring.scale.set(s, s, 1);
          const mat = (ring as THREE.Mesh).material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
          if (mat && mat.transparent) {
            mat.opacity = Math.max(0.06, (1 - wave) * (item.isCritical ? 0.95 : 0.78));
          }
          ring.rotation.z = t * (0.4 + idx * 0.18);
        });
        if (item.isCritical && item.head) {
          const pulse = 1.0 + Math.sin(t * 5.2 + item.phase) * 0.22;
          item.head.scale.setScalar(1.25 * pulse);
        }
      }

      // Animate floodwater surface shimmer
      const fMesh = sceneRefs.current.floodMesh;
      if (fMesh) {
        const level = sceneRefs.current.floodLevel;
        fMesh.visible = level > 0.1;
        if (fMesh.visible) {
          const baseY = 0.80 + (level / 12) * 0.42;
          fMesh.position.y = baseY + Math.sin(t * 1.4) * 0.014;
        }
      }

      // Animate rotating Cyclone Wind Ring driven by live wind speed
      const cGrp = sceneRefs.current.cycloneGroup;
      if (cGrp) {
        cGrp.visible = sceneRefs.current.showWindRing;
        if (cGrp.visible) {
          const windFactor = Math.max(0.4, Math.min(2.8, sceneRefs.current.windSpeedKmh / 40));
          cGrp.rotation.y = -t * 0.65 * windFactor;
        }
      }

      // Animate glowing dashed safe evacuation route shaders, destination halo, and gliding beads
      if (sceneRefs.current.routeShaderMat) {
        sceneRefs.current.routeShaderMat.uniforms.uTime.value = t;
      }
      if (sceneRefs.current.routeGlowMat) {
        sceneRefs.current.routeGlowMat.uniforms.uTime.value = t;
      }
      if (sceneRefs.current.routeDestHalo) {
        const pulse = (t * 0.65) % 1;
        const s = 0.72 + pulse * 1.15;
        sceneRefs.current.routeDestHalo.scale.set(s, s, 1);
        const hMat = sceneRefs.current.routeDestHalo.material as THREE.MeshBasicMaterial;
        hMat.opacity = (1 - pulse) * 0.9;
      }
      for (const bead of sceneRefs.current.routePulseBeads) {
        const u = (t * 0.36 + bead.offset) % 1;
        bead.curve.getPointAt(u, _v3);
        bead.mesh.position.copy(_v3);
      }

      // Animate live Doppler weather radar sweep and precipitation heatmap shimmer
      if (sceneRefs.current.radarSweepMat) {
        sceneRefs.current.radarSweepMat.uniforms.uTime.value = t;
      }
      if (sceneRefs.current.precipMat) {
        sceneRefs.current.precipMat.uniforms.uTime.value = t;
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      [markerGroup, campGroup, ndrfGroup, routeGroup, cycloneGroup, radarGroup].forEach((grp) => {
        grp.traverse((n) => {
          const m = n as THREE.Mesh;
          if (m.geometry && !Object.values(sharedGeoms).includes(m.geometry as THREE.CylinderGeometry)) {
            m.geometry.dispose();
          }
          if (m.material) {
            if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
            else m.material.dispose();
          }
        });
      });
      if (sceneRefs.current.precipTex) {
        sceneRefs.current.precipTex.dispose();
        sceneRefs.current.precipTex = null;
      }
      sceneRefs.current.radarSweepMat = null;
      sceneRefs.current.precipMat = null;
      sceneRefs.current.radarGroup = null;
      floodGeo.dispose();
      floodMat.dispose();
      borderLine.geometry.dispose();
      (borderLine.material as THREE.Material).dispose();
      Object.values(sharedGeoms).forEach((g) => g.dispose());
      ridgeGeo.dispose();
      oceanGeo.dispose();
      oceanMat.dispose();
      mainlandGeo.dispose();
      landMat.dispose();
      albedo.dispose();
      contactShadowTex.dispose();
      helipadTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Update relief scale, flood level, and live wind speed refs smoothly
  useEffect(() => {
    sceneRefs.current.reliefScale = reliefScale;
    for (const mesh of sceneRefs.current.reliefMeshes) {
      const baseH = (mesh.userData.baseH as number) || 1;
      mesh.scale.y = Math.max(0.15, baseH * reliefScale);
    }
  }, [reliefScale]);

  useEffect(() => {
    sceneRefs.current.floodLevel = floodLevel;
    sceneRefs.current.windSpeedKmh = odishaWindKmh;
    sceneRefs.current.showWindRing = showWindRing;
  }, [floodLevel, odishaWindKmh, showWindRing]);

  const refreshRadarData = async () => {
    setRadarLoading(true);
    const snap = await fetchLiveRadarSnapshot(liveFeeds);
    setRadarSnap(snap);
    setRadarLoading(false);
  };

  // Seed instantly from liveFeeds & fetch batched Open-Meteo precipitation when radar toggles ON
  useEffect(() => {
    if (!showRadar) return;
    if (!radarSnap) {
      const seeded = seedRadarFromLiveFeeds(liveFeeds);
      if (seeded) setRadarSnap(seeded);
    }
    let active = true;
    setRadarLoading(true);
    void fetchLiveRadarSnapshot(liveFeeds).then((snap) => {
      if (!active) return;
      setRadarSnap(snap);
      setRadarLoading(false);
    });
    return () => {
      active = false;
    };
  }, [showRadar, liveFeeds]);

  // Build / dispose live Doppler weather radar sweep + Gaussian precipitation intensity layer
  useEffect(() => {
    const rGrp = sceneRefs.current.radarGroup;
    if (!rGrp) return;

    while (rGrp.children.length > 0) {
      const child = rGrp.children[0];
      child.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
          else m.material.dispose();
        }
      });
      rGrp.remove(child);
    }
    if (sceneRefs.current.precipTex) {
      sceneRefs.current.precipTex.dispose();
      sceneRefs.current.precipTex = null;
    }
    sceneRefs.current.radarSweepMat = null;
    sceneRefs.current.precipMat = null;

    if (!showRadar) return;

    const bounds = getIndiaRadarBounds();
    const cells = radarSnap?.cells ?? [];

    if (cells.length > 0) {
      const tex = buildPrecipitationTexture(cells, 256);
      const precipMat = createPrecipitationOverlayMaterial(tex, true);
      const precipPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(bounds.width * 1.12, bounds.height * 1.12),
        precipMat
      );
      precipPlane.rotation.x = -Math.PI / 2;
      precipPlane.position.set(bounds.centerX, 1.24, bounds.centerZ);
      rGrp.add(precipPlane);
      sceneRefs.current.precipTex = tex;
      sceneRefs.current.precipMat = precipMat;

      // Vertical rain intensity columns at stations with active precipitation
      for (const cell of cells) {
        if (cell.precipMmHr < 0.2) continue;
        const { x, z } = latLonToWorld(cell.lat, cell.lon);
        const [r, g, b] = precipColorRgba(cell.precipMmHr);
        const colColor = new THREE.Color(r / 255, g / 255, b / 255);
        const h = Math.min(2.6, 0.35 + cell.precipMmHr * 0.14);
        const col = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.2, h, 10),
          new THREE.MeshBasicMaterial({
            color: colColor,
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        col.position.set(x, 1.0 + h * 0.5, z);
        rGrp.add(col);
      }
    }

    // Rotating Doppler radar sweep disc centered across India
    const sweepSize = Math.max(bounds.width, bounds.height) * 1.18;
    const sweepMat = createDopplerRadarSweepMaterial(true);
    const sweepDisc = new THREE.Mesh(new THREE.PlaneGeometry(sweepSize, sweepSize), sweepMat);
    sweepDisc.rotation.x = -Math.PI / 2;
    sweepDisc.position.set(bounds.centerX, 1.32, bounds.centerZ);
    rGrp.add(sweepDisc);
    sceneRefs.current.radarSweepMat = sweepMat;
  }, [showRadar, radarSnap]);

  // Rebuild dynamic disaster markers, relief camps, and NDRF helipad bases when data/filters change
  useEffect(() => {
    const { markerGroup, campGroup, ndrfGroup, sharedGeoms, contactShadowTex, helipadTex } =
      sceneRefs.current;
    if (!markerGroup || !campGroup || !ndrfGroup || !sharedGeoms || !contactShadowTex || !helipadTex)
      return;

    const clearGroup = (g: THREE.Group) => {
      while (g.children.length > 0) {
        const child = g.children[0];
        child.traverse((node) => {
          if ((node as THREE.Mesh).isMesh) {
            const m = node as THREE.Mesh;
            if (!Object.values(sharedGeoms).includes(m.geometry as THREE.CylinderGeometry)) {
              m.geometry.dispose();
            }
            if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
            else m.material.dispose();
          }
        });
        g.remove(child);
      }
    };

    clearGroup(markerGroup);
    clearGroup(campGroup);
    clearGroup(ndrfGroup);
    sceneRefs.current.animItems = [];
    sceneRefs.current.hitTargets = [];
    sceneRefs.current.campHitTargets = [];
    const titleMap = new Map<number, string>();
    const campMap = new Map<number, string>();

    for (const d of filteredDisasters) {
      const { x, z } = latLonToWorld(d.lat, d.lon);
      const y = 0.86 + sampleElevation(d.lat, d.lon, reliefScale) * 0.18;
      const { group, animRefs } = buildHazardMarkerGroup(
        d,
        d.disaster_id === selectedDisasterId,
        contactShadowTex,
        sharedGeoms
      );
      group.position.set(x, y, z);
      markerGroup.add(group);
      sceneRefs.current.animItems.push(animRefs);
      titleMap.set(
        d.disaster_id,
        `${d.title} · ${d.severity} · ${d.casualties.toLocaleString('en-IN')} dead`
      );
      group.traverse((node) => {
        if ((node as THREE.Mesh).isMesh && node.userData.disasterId) {
          sceneRefs.current.hitTargets.push(node);
        }
      });
    }
    sceneRefs.current.disasterTitleMap = titleMap;

    // Relief Camp markers (composite A-frame tent clusters with LIVE submergence detection)
    if (showCamps) {
      const tentGeo = new THREE.ConeGeometry(0.22, 0.28, 4);
      const padMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9, metalness: 0.1 });
      const safeTentMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.6, metalness: 0.1 });
      const subTentMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xdc2626,
        emissiveIntensity: 0.65,
        roughness: 0.45,
        metalness: 0.15,
      });
      const ringGeo = new THREE.TorusGeometry(0.45, 0.035, 8, 24);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.85 });

      for (const c of camps) {
        const submerged = isCampSubmergedAtLevel(c.lat, c.lon, floodLevel);
        const { x, z } = latLonToWorld(c.lat, c.lon);
        const y = 0.86 + sampleElevation(c.lat, c.lon, reliefScale) * 0.18;
        const cg = new THREE.Group();
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.08, 8), padMat.clone());
        pad.position.y = 0.04;
        cg.add(pad);
        const activeMat = submerged ? subTentMat : safeTentMat;
        const t1 = new THREE.Mesh(tentGeo.clone(), activeMat.clone());
        t1.position.set(-0.08, 0.2, 0.05);
        t1.rotation.y = Math.PI / 4;
        cg.add(t1);
        const t2 = new THREE.Mesh(tentGeo.clone(), activeMat.clone());
        t2.position.set(0.12, 0.17, -0.08);
        t2.scale.setScalar(0.76);
        t2.rotation.y = Math.PI / 4;
        cg.add(t2);
        if (submerged) {
          const alertRing = new THREE.Mesh(ringGeo.clone(), ringMat.clone());
          alertRing.rotation.x = Math.PI / 2;
          alertRing.position.y = 0.16;
          cg.add(alertRing);
        }
        const campHit = new THREE.Mesh(
          new THREE.CylinderGeometry(0.55, 0.55, 1.0, 8),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        campHit.position.y = 0.45;
        campHit.userData = { campId: c.camp_id };
        campHit.layers.set(1);
        cg.add(campHit);
        sceneRefs.current.campHitTargets.push(campHit);
        const openBeds = Math.max(0, c.capacity - c.current_occupancy);
        campMap.set(
          c.camp_id,
          `Camp: ${c.name} · ${openBeds} open${submerged ? ' (Flooded)' : ''} · Click to route`
        );
        cg.position.set(x + 0.32, y, z + 0.28);
        campGroup.add(cg);
      }
      sceneRefs.current.campTitleMap = campMap;
      tentGeo.dispose();
      ringGeo.dispose();
      padMat.dispose();
      safeTentMat.dispose();
      subTentMat.dispose();
      ringMat.dispose();
    }

    // NDRF Helipad staging bases (offset neatly near state hub)
    if (showNdrf) {
      const heliGeo = new THREE.CylinderGeometry(0.34, 0.38, 0.1, 8);
      const topMat = new THREE.MeshStandardMaterial({ map: helipadTex, roughness: 0.55, metalness: 0.25 });
      const mastMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35, metalness: 0.65 });

      const seen = new Set<string>();
      const baseCoords: Record<string, [number, number]> = {
        Guwahati: [26.14, 91.74],
        'Mundali (Cuttack)': [20.46, 85.8],
        'Haringhata (Kolkata)': [22.95, 88.57],
        'Gadarpur (Rudrapur)': [29.05, 79.22],
        'Nurpur (Kangra)': [32.3, 75.88],
        'Arakkonam (Chennai)': [13.08, 79.67],
        Vadodara: [22.31, 73.18],
        'Bihta (Patna)': [25.56, 84.88],
        Guntur: [16.3, 80.44],
        'Sudumbare (Pune)': [18.73, 73.79],
      };

      for (const team of teams) {
        if (seen.has(team.base_city)) continue;
        seen.add(team.base_city);
        const ll = baseCoords[team.base_city];
        if (!ll) continue;
        const { x, z } = latLonToWorld(ll[0], ll[1]);
        const y = 0.86 + sampleElevation(ll[0], ll[1], reliefScale) * 0.18;
        const bg = new THREE.Group();
        const heli = new THREE.Mesh(heliGeo.clone(), topMat.clone());
        heli.position.y = 0.05;
        bg.add(heli);
        const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.45, 6), mastMat.clone());
        antenna.position.set(0.22, 0.28, -0.2);
        bg.add(antenna);
        bg.position.set(x - 0.34, y, z - 0.26);
        ndrfGroup.add(bg);
      }
      heliGeo.dispose();
      topMat.dispose();
      mastMat.dispose();
    }
  }, [filteredDisasters, camps, teams, showCamps, showNdrf, selectedDisasterId, reliefScale, floodLevel]);

  // Rebuild glowing 3D Safe Evacuation Route Spline + Citizen SOS Pin
  useEffect(() => {
    const { routeGroup } = sceneRefs.current;
    if (!routeGroup) return;

    while (routeGroup.children.length > 0) {
      const child = routeGroup.children[0];
      child.traverse((node) => {
        if ((node as THREE.Mesh).isMesh || (node as THREE.Line).isLine) {
          const m = node as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
          else m.material.dispose();
        }
      });
      routeGroup.remove(child);
    }

    if (sosPin) {
      const { x, z } = latLonToWorld(sosPin.lat, sosPin.lon);
      const y = 0.9 + sampleElevation(sosPin.lat, sosPin.lon, reliefScale) * 0.18;
      const pinGrp = new THREE.Group();
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.09, 1.35, 10),
        new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xe11d48, emissiveIntensity: 0.7 })
      );
      stem.position.y = 0.675;
      pinGrp.add(stem);
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 16, 16),
        new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf43f5e, emissiveIntensity: 1.2 })
      );
      orb.position.y = 1.45;
      pinGrp.add(orb);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.75, 0.055, 8, 28),
        new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.85 })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.16;
      pinGrp.add(ring);
      pinGrp.position.set(x, y, z);
      routeGroup.add(pinGrp);
    }

    // Render Live User GPS Beacon on 3D terrain (emerald dot + ring)
    if (userLocation) {
      const { x, z } = latLonToWorld(userLocation.lat, userLocation.lon);
      const y = 0.92 + sampleElevation(userLocation.lat, userLocation.lon, reliefScale) * 0.18;
      const gpsGrp = new THREE.Group();
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0x10b981 })
      );
      dot.position.y = 0.32;
      gpsGrp.add(dot);
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.58, 0.055, 8, 28),
        new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.9 })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.1;
      gpsGrp.add(halo);
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      core.position.y = 0.52;
      gpsGrp.add(core);
      gpsGrp.position.set(x, y, z);
      routeGroup.add(gpsGrp);
    }

    sceneRefs.current.routeShaderMat = null;
    sceneRefs.current.routeGlowMat = null;
    sceneRefs.current.routeDestHalo = null;
    sceneRefs.current.routePulseBeads = [];

    if (safeRoute && safeRoute.waypoints.length >= 2) {
      const pts = safeRoute.waypoints.map((wp, idx) => {
        const { x, z } = latLonToWorld(wp.lat, wp.lon);
        const tFrac = idx / Math.max(1, safeRoute.waypoints.length - 1);
        const arcLift = Math.sin(tFrac * Math.PI) * 0.85;
        const y = 1.15 + sampleElevation(wp.lat, wp.lon, reliefScale) * 0.22 + arcLift;
        return new THREE.Vector3(x, y, z);
      });
      const curve = new THREE.CatmullRomCurve3(pts);
      const curveLen = Math.max(2.0, curve.getLength());
      const dashCount = THREE.MathUtils.clamp(Math.round(curveLen * 1.45), 6, 32);
      const tubularSegs = Math.max(48, Math.round(curveLen * 12));

      // Ground-projected dashed shadow guide beneath the elevated route arc
      const groundPts = curve.getPoints(48).map((p) => {
        const { lat, lon } = worldToLatLon(p.x, p.z);
        return new THREE.Vector3(p.x, 1.05 + sampleElevation(lat, lon, reliefScale) * 0.22, p.z);
      });
      const groundGeo = new THREE.BufferGeometry().setFromPoints(groundPts);
      const groundLine = new THREE.Line(
        groundGeo,
        new THREE.LineDashedMaterial({
          color: 0x10b981,
          dashSize: 0.36,
          gapSize: 0.24,
          transparent: true,
          opacity: 0.38,
        })
      );
      groundLine.computeLineDistances();
      routeGroup.add(groundLine);

      // Soft additive volumetric glowing dashed outer halo
      const glowMat = createEvacRouteGlowMaterial();
      glowMat.uniforms.uDashCount.value = dashCount;
      sceneRefs.current.routeGlowMat = glowMat;
      routeGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, tubularSegs, 0.24, 8, false), glowMat));

      // Crisp inner glowing dashed route vector
      const routeMat = createEvacRouteMaterial();
      routeMat.uniforms.uDashCount.value = dashCount;
      sceneRefs.current.routeShaderMat = routeMat;
      routeGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, tubularSegs, 0.095, 8, false), routeMat));

      const beadGeo = new THREE.SphereGeometry(0.14, 12, 12);
      const beadMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const beadHaloGeo = new THREE.SphereGeometry(0.26, 10, 10);
      const beadHaloMat = new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      for (let i = 0; i < 3; i++) {
        const bead = new THREE.Mesh(beadGeo, beadMat);
        bead.add(new THREE.Mesh(beadHaloGeo, beadHaloMat));
        routeGroup.add(bead);
        sceneRefs.current.routePulseBeads.push({ mesh: bead, offset: i / 3, curve });
      }

      const endPt = pts[pts.length - 1];
      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.52, 0.72, 32),
        new THREE.MeshBasicMaterial({
          color: 0x10b981,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.set(endPt.x, endPt.y - 0.1, endPt.z);
      routeGroup.add(halo);
      sceneRefs.current.routeDestHalo = halo;

      // Smoothly frame the calculated evacuation path
      const mid = curve.getPointAt(0.5);
      const span = Math.max(pts[0].distanceTo(endPt), 2.5);
      const camDist = THREE.MathUtils.clamp(span * 1.4 + 8.5, 10, 26);
      sceneRefs.current.targetLookAt = new THREE.Vector3(mid.x, 0.65, mid.z);
      sceneRefs.current.targetCamPos = new THREE.Vector3(mid.x + 1.0, camDist * 0.72, mid.z + camDist * 0.9);
    }
  }, [sosPin, safeRoute, userLocation, reliefScale]);

  const applyCameraPreset = (presetId: string) => {
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setActivePreset(presetId);
    sceneRefs.current.targetCamPos = new THREE.Vector3(...preset.pos);
    sceneRefs.current.targetLookAt = new THREE.Vector3(...preset.target);
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#000000]">
      {/* Isolated WebGL canvas container */}
      <div ref={mountRef} className="h-full w-full" aria-label="Interactive 3D India Disaster Map" />

      {contextLost && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#000000]/95 p-6 text-center">
          <div className="max-w-sm border border-[#1F1F1F] bg-[#0A0A0A] p-6">
            <h2 className="font-display text-lg font-semibold text-white">3D Viewport Paused</h2>
            <p className="mt-2 text-sm text-[#A1A1AA]">
              WebGL context paused. Switch to Low-Battery 2D mode for instant emergency tracking.
            </p>
          </div>
        </div>
      )}

      {/* Minimal Top-Left Pure-Black Emergency HUD */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 max-w-md sm:left-6">
        <h1 className="font-display text-xl font-semibold tracking-tight text-white sm:text-2xl">
          {publicView ? 'Live Disaster Map' : 'National Hazard Relief Map'}
        </h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs text-[#A1A1AA] tabular-nums">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#FF2D2D]" aria-hidden="true" />
            <strong className="text-white">{overview?.active_incidents ?? 0}</strong> active
          </span>
          <span aria-hidden="true" className="text-[#262626]">·</span>
          <span>
            <strong className="text-[#FF2D2D]">{totalCasualties.toLocaleString('en-IN')}</strong> dead
          </span>
          <span aria-hidden="true" className="text-[#262626]">·</span>
          <span>
            <strong className="text-white">{(overview?.total_affected ?? 0).toLocaleString('en-IN')}</strong> affected
          </span>
          {userLocation && (
            <>
              <span aria-hidden="true" className="text-[#262626]">·</span>
              <span className="text-[#10B981]">
                GPS {userLocation.lat.toFixed(2)}°N, {userLocation.lon.toFixed(2)}°E
              </span>
            </>
          )}
          {floodLevel > 0.1 && (
            <>
              <span aria-hidden="true" className="text-[#262626]">·</span>
              <span className={submergedCount > 0 ? 'text-[#FF2D2D] font-semibold' : 'text-[#F59E0B]'}>
                {submergedCount} camp{submergedCount === 1 ? '' : 's'} submerged
              </span>
            </>
          )}
        </div>
        {(appMode === 'sos' || routePickMode) && (
          <div className="mt-2 inline-block border border-[#FF2D2D]/60 bg-[#0A0A0A] px-2.5 py-1 text-xs font-medium text-[#FF2D2D]">
            Tap anywhere on India to pin your location for safe shelter routing
          </div>
        )}
        {hoveredTitle && appMode !== 'sos' && !routePickMode && (
          <div className="mt-2 inline-block border border-[#1F1F1F] bg-[#0A0A0A] px-2.5 py-1 text-xs font-medium text-white">
            {hoveredTitle}
          </div>
        )}
      </div>

      {/* Live Weather Radar & Precipitation Intensity Legend */}
      {showRadar && (
        <aside
          aria-label="Weather radar precipitation intensity"
          className="absolute top-16 right-4 z-20 w-[238px] border border-white/[0.1] bg-[#0E0E12]/95 p-3 text-white sm:right-6"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
              <CloudRain className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Weather Radar
            </div>
            <button
              type="button"
              onClick={() => void refreshRadarData()}
              disabled={radarLoading}
              className="flex h-6 w-6 items-center justify-center rounded text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
              aria-label="Refresh precipitation radar"
              title="Refresh live radar"
            >
              <RefreshCw className={`h-3 w-3 ${radarLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
            <span>
              {radarLoading
                ? 'Scanning stations…'
                : `${radarSnap?.rainingStations ?? 0}/${radarSnap?.cells.length ?? 0} active rain`}
            </span>
            <span className="font-mono text-white">
              {radarSnap ? `${radarSnap.peakMmHr.toFixed(1)} mm/h` : '—'}
            </span>
          </div>

          {/* Precipitation Intensity Color Bar */}
          <div className="mt-2.5 h-2 w-full rounded-full bg-[linear-gradient(90deg,#38bdf8_0%,#10b981_28%,#f59e0b_56%,#ef4444_80%,#d946ef_100%)]" />
          <div className="mt-1 flex justify-between font-mono text-[9.5px] text-slate-400 tabular-nums">
            <span>0.2</span>
            <span>2</span>
            <span>5</span>
            <span>10</span>
            <span>22+ mm/h</span>
          </div>

          {radarSnap && radarSnap.cells.some((c) => c.precipMmHr >= 0.2) ? (
            <div className="mt-2.5 space-y-1 border-t border-white/[0.07] pt-2 text-[11px]">
              {[...radarSnap.cells]
                .filter((c) => c.precipMmHr >= 0.2)
                .sort((a, b) => b.precipMmHr - a.precipMmHr)
                .slice(0, 3)
                .map((c) => (
                  <div key={c.slug} className="flex items-center justify-between gap-2 tabular-nums">
                    <span className="truncate text-slate-200">{c.name}</span>
                    <span className="shrink-0 font-mono text-sky-300">
                      {c.precipMmHr.toFixed(1)} · {precipBandLabel(c.precipMmHr)}
                    </span>
                  </div>
                ))}
            </div>
          ) : (
            <div className="mt-2 border-t border-white/[0.07] pt-2 text-[10.5px] text-slate-400">
              {radarSnap?.source === 'LIVE'
                ? 'Clear across sampled IMD-grid stations.'
                : 'Cached baseline · Tap refresh when online.'}
            </div>
          )}

          <div className="mt-2 flex items-center justify-between border-t border-white/[0.06] pt-1.5 text-[10px] text-slate-500">
            <span>Open-Meteo Live</span>
            <span>{radarSnap?.source === 'LIVE' ? 'Live' : 'Cached'}</span>
          </div>
        </aside>
      )}

      {/* Interactive Evacuation Routing Overlay (Admin 3D Map) */}
      {(safeRoute || routeLoading || routeError) && appMode !== 'sos' && (
        <aside
          className="absolute top-24 left-4 z-20 w-[min(320px,calc(100vw-2rem))] border border-[#10B981]/50 bg-[#0A0A0A] p-3 text-white sm:left-6"
          aria-label="3D Evacuation Routing Overlay"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#10B981]">
                <Route className="h-3.5 w-3.5 shrink-0" />
                {routeLoading ? 'Calculating A* Path…' : routeError ? 'Routing Alert' : 'Safe Evacuation Route'}
              </div>
              {safeRoute && !routeLoading && (
                <div className="mt-0.5 truncate text-sm font-semibold">{safeRoute.assigned_camp.name}</div>
              )}
            </div>
            {onClearRoute && (
              <button
                type="button"
                onClick={() => {
                  onSelectTargetCamp?.(null);
                  onClearRoute();
                }}
                className="p-1 text-[#A1A1AA] hover:text-white"
                aria-label="Clear evacuation route"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {routeError && (
            <div className="mt-2 border border-red-500/40 bg-red-950/40 px-2.5 py-1.5 text-[11px] text-red-300">
              {routeError}
            </div>
          )}
          {safeRoute && !routeLoading && (
            <div className="mt-2 space-y-2">
              <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px] tabular-nums">
                <div className="border border-[#1F1F1F] bg-black px-2 py-1">
                  <div className="font-sans text-[9px] text-[#A1A1AA]">Dist</div>
                  <div className="font-bold text-white">{safeRoute.distance_km} km</div>
                </div>
                <div className="border border-[#1F1F1F] bg-black px-2 py-1">
                  <div className="font-sans text-[9px] text-[#A1A1AA]">ETA</div>
                  <div className="font-bold text-[#10B981]">~{safeRoute.estimated_eta_min}m</div>
                </div>
                <div className="border border-[#1F1F1F] bg-black px-2 py-1">
                  <div className="font-sans text-[9px] text-[#A1A1AA]">Risk</div>
                  <div className="font-bold text-amber-300">{safeRoute.risk_score}/100</div>
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#A1A1AA]">
                <span>{safeRoute.avoided_hazards} hazard(s) avoided</span>
                <span>{safeRoute.assigned_camp.available_slots} open beds</span>
              </div>
            </div>
          )}
        </aside>
      )}

      {/* Collapsible Bottom Legend / Map Controls Dock */}
      <div
        className={`pointer-events-none fixed left-1/2 z-20 flex w-[min(940px,94vw)] -translate-x-1/2 flex-col items-center ${
          publicView ? 'bottom-[88px] sm:bottom-[92px]' : 'bottom-4'
        }`}
      >
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="pointer-events-auto mb-1.5 flex items-center gap-1.5 border border-[#1F1F1F] bg-[#0A0A0A] px-3 py-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-[#FF2D2D]/60 hover:text-white whitespace-nowrap shrink-0"
          aria-expanded={dockOpen}
        >
          {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          {dockOpen ? 'Hide Controls' : 'Map Filters & Flood Slider'}
        </button>

        {dockOpen && (
          <div className="pointer-events-auto flex w-full flex-col gap-2.5 border border-[#1F1F1F] bg-[#0A0A0A] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Hazard filter buttons */}
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter hazards">
                {HAZARD_FILTERS.map((type) => {
                  const active = hazardFilter === type;
                  const swatch = type === 'All' ? '#F59E0B' : HAZARD_COLORS[type];
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setHazardFilter(type)}
                      className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-slate-800 text-white ring-1 ring-amber-500/70'
                          : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                      }`}
                    >
                      <span
                        className="inline-block h-2 w-2 rounded-xs shrink-0"
                        style={{ backgroundColor: swatch }}
                        aria-hidden="true"
                      />
                      {type}
                    </button>
                  );
                })}
              </div>

              {/* Layer toggles, flood slider & relief slider */}
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                <button
                  type="button"
                  onClick={() => setShowCamps((v) => !v)}
                  className={`flex items-center gap-1.5 px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    showCamps ? 'text-emerald-300' : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  Camps
                </button>
                <button
                  type="button"
                  onClick={() => setShowNdrf((v) => !v)}
                  className={`flex items-center gap-1.5 px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    showNdrf ? 'text-sky-300' : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <Compass className="h-3.5 w-3.5" />
                  NDRF
                </button>
                <button
                  type="button"
                  onClick={() => setShowWindRing((v) => !v)}
                  className={`flex items-center gap-1.5 px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    showWindRing ? 'text-violet-300' : 'text-slate-500 hover:text-slate-300'
                  }`}
                  title="Toggle rotating cyclone wind ring"
                >
                  <Wind className="h-3.5 w-3.5" />
                  Wind
                </button>
                <button
                  type="button"
                  aria-pressed={showRadar}
                  onClick={() => setShowRadar((v) => !v)}
                  className={`flex items-center gap-1.5 px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    showRadar ? 'text-sky-300 font-semibold' : 'text-slate-500 hover:text-slate-300'
                  }`}
                  title="Toggle live weather radar and precipitation intensity layer"
                >
                  <CloudRain className="h-3.5 w-3.5" />
                  Radar
                </button>
                {onDropSosPin && (
                  <button
                    type="button"
                    aria-pressed={routePickMode}
                    onClick={() => setRoutePickMode((v) => !v)}
                    className={`flex items-center gap-1.5 px-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                      routePickMode ? 'bg-emerald-500 text-black font-semibold' : 'text-emerald-300 hover:text-emerald-200'
                    }`}
                    title="Tap anywhere on India to calculate safe evacuation path"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    {routePickMode ? 'Tap Map…' : 'Set Route'}
                  </button>
                )}
                {userLocation && onDropSosPin && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTargetCamp?.(null);
                      onDropSosPin(userLocation.lat, userLocation.lon, null);
                    }}
                    className="flex items-center gap-1.5 px-2 py-1 text-sky-300 transition-colors hover:text-white whitespace-nowrap shrink-0"
                  >
                    <LocateFixed className="h-3.5 w-3.5" />
                    GPS Route
                  </button>
                )}
                {onFloodLevelChange && (
                  <label className="flex items-center gap-1.5 whitespace-nowrap shrink-0 font-mono">
                    <Droplets className={`h-3.5 w-3.5 ${floodLevel > 0.1 ? 'text-sky-400' : 'text-slate-500'}`} />
                    <span className="font-sans text-slate-400">Flood</span>
                    <input
                      type="range"
                      min="0"
                      max="12"
                      step="0.5"
                      value={floodLevel}
                      onChange={(e) => onFloodLevelChange(Number(e.target.value))}
                      className="dock-slider w-20"
                      aria-label="Flood water level in meters"
                    />
                    <span className={`w-8 text-right tabular-nums ${floodLevel > 0.1 ? 'text-sky-300' : 'text-slate-500'}`}>
                      {floodLevel.toFixed(1)}m
                    </span>
                  </label>
                )}
                <label className="hidden items-center gap-1.5 sm:flex whitespace-nowrap shrink-0">
                  <span className="text-slate-400">Relief</span>
                  <input
                    type="range"
                    min="0.3"
                    max="1.8"
                    step="0.1"
                    value={reliefScale}
                    onChange={(e) => setReliefScale(Number(e.target.value))}
                    className="dock-slider w-14"
                    aria-label="Terrain relief height"
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2">
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Camera presets">
                {CAMERA_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyCameraPreset(preset.id)}
                    className={`px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      activePreset === preset.id
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setHazardFilter('All');
                  setReliefScale(1.0);
                  onFloodLevelChange?.(0);
                  applyCameraPreset('overview');
                  onSelectDisaster(null);
                }}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-400 transition-colors hover:text-white whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset View
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
