import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Crosshair,
  Droplets,
  ExternalLink,
  LocateFixed,
  Minus,
  Navigation,
  Phone,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Route,
  Share2,
  ShieldCheck,
  Thermometer,
  Wind,
  X,
} from 'lucide-react';
import type { DisasterRecord, ReliefCampRecord, SafeRouteResponse } from '../types.ts';
import type { LocalePack } from '../lib/i18n.ts';
import type { UserLocation } from '../hooks/useUserLocation.ts';
import type { SosTicket } from '../lib/sosTickets.ts';
import {
  INDIA_STATES_DATA,
  findStateFeatureByName,
  type IndiaStateFeature,
} from '../data/indiaStatesData.ts';
import { isCampSubmergedAtLevel, latLonToWorld, worldToLatLon } from './indiaGeo.ts';
import { useLanguage } from '../context/LanguageContext.tsx';
import { copyTextVerified } from '../lib/clipboard.ts';
import WeatherOverlayControls from './WeatherOverlayControls.tsx';
import {
  RADAR_TIMELINE_FRAMES,
  buildPrecipitationTexture,
  createDopplerRadarSweepMaterial,
  createPrecipitationOverlayMaterial,
  createWindStreamSystem,
  fetchLiveRadarSnapshot,
  getIndiaRadarBounds,
  precipColorRgba,
  windDirToWorldFlow,
  windSpeedColorHex,
  type RadarSnapshot,
  type WindStreamState,
} from '../lib/weatherRadar.ts';

interface IndiaStates3DMapProps {
  disasters: DisasterRecord[];
  camps: ReliefCampRecord[];
  locale: LocalePack;
  oledMode: boolean;
  lowBattery2D: boolean;
  simulatedOffline?: boolean;
  onToggle2D: () => void;
  userLocation: UserLocation | null;
  liveSosTickets?: SosTicket[];
  sosPin?: { lat: number; lon: number } | null;
  safeRoute: SafeRouteResponse | null;
  routeLoading?: boolean;
  routeError?: string | null;
  floodLevel?: number;
  onFloodLevelChange?: (val: number) => void;
  targetCampId?: number | null;
  onSelectTargetCamp?: (campId: number | null) => void;
  onRouteFromCoords: (lat: number, lon: number, targetCampId?: number | null) => void;
  onClearRoute?: () => void;
  onSendSosAtCoords: (lat: number, lon: number, stateName: string) => void;
  focusRegionCode?: string | null;
  triggerHazardDemo?: 'OD' | 'EQ' | null;
  onFocusHandled?: () => void;
  onAnnounce?: (msg: string) => void;
}

type RegionStatus = 'Safe' | 'Watch' | 'Alert';
type HazardFilterId = 'all' | 'AS' | 'BR' | 'OD' | 'KL' | 'EQ';

interface StateWeather {
  tempC: number;
  windKmh: number;
  rainMm: number;
  source: 'LIVE' | 'CACHE';
}

interface StateMeshMeta {
  feature: IndiaStateFeature;
  mesh: THREE.Mesh;
  edge: THREE.LineSegments;
  mat: THREE.MeshStandardMaterial;
  edgeMat: THREE.LineBasicMaterial;
  status: RegionStatus;
  baseY: number;
  currentLift: number;
}

interface FilterOption {
  id: HazardFilterId;
  label: string;
  code: string | null;
  dot: string;
}

const REGION_FILTERS: FilterOption[] = [
  { id: 'all', label: 'All Regions', code: null, dot: '#10B981' },
  { id: 'AS', label: 'Assam (Flood)', code: 'AS', dot: '#0EA5E9' },
  { id: 'BR', label: 'Bihar (Surge)', code: 'BR', dot: '#14B8A6' },
  { id: 'OD', label: 'Odisha (Cyclone)', code: 'OD', dot: '#EA580C' },
  { id: 'KL', label: 'Kerala (Landslide)', code: 'KL', dot: '#F59E0B' },
  { id: 'EQ', label: 'Tremor (Quake)', code: 'UK', dot: '#DC2626' },
];

const DEFAULT_CAM_POS = new THREE.Vector3(0.8, 22.8, 20.8);
const DEFAULT_LOOK_AT = new THREE.Vector3(0.8, 0.15, 0.1);
const CIVIC_SPRING = { type: 'spring' as const, stiffness: 260, damping: 28 };
const _tmpVec = new THREE.Vector3();

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function projectToSvg(lon: number, lat: number): [number, number] {
  const x = ((lon - 67) / (98.5 - 67)) * 380 + 10;
  const y = ((38 - lat) / (38 - 6.2)) * 410 + 10;
  return [x, y];
}

function buildStateGeometry(poly: Array<[number, number]>, depth: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  poly.forEach(([lon, lat], idx) => {
    const { x, z } = latLonToWorld(lat, lon);
    if (idx === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.03,
    bevelSegments: 2,
    curveSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function disposeGroup(g: THREE.Group) {
  while (g.children.length > 0) {
    const c = g.children[0];
    c.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
        else m.material.dispose();
      }
    });
    g.remove(c);
  }
}

function createCycloneSpiralMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color('#0EA5E9') },
      uColorB: { value: new THREE.Color('#EA580C') },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uColorA; uniform vec3 uColorB; varying vec2 vUv;
      void main(){
        vec2 p=(vUv-0.5)*2.0; float r=length(p); if(r>1.0||r<0.08) discard;
        float spiral=sin(atan(p.y,p.x)*3.0 - r*11.5 - uTime*1.45);
        float band=smoothstep(0.05,0.85,spiral);
        float fade=(1.0-smoothstep(0.55,1.0,r))*smoothstep(0.08,0.24,r);
        gl_FragColor=vec4(mix(uColorB,uColorA,smoothstep(0.18,0.78,r)), band*fade*0.42);
      }
    `,
  });
}

function createFloodSheenMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#0EA5E9') } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        vec2 p=(vUv-0.5)*2.0; float r=length(p); if(r>1.0) discard;
        float wave=0.5+0.5*sin(r*16.0 - uTime*2.1);
        float sheen=(1.0-smoothstep(0.25,1.0,r))*(0.24+0.14*wave);
        gl_FragColor=vec4(mix(uColor,vec3(0.56,0.91,0.98),wave*0.4), sheen);
      }
    `,
  });
}

function createLandslideContourMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uColorA: { value: new THREE.Color('#F59E0B') }, uColorB: { value: new THREE.Color('#F97316') } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uColorA; uniform vec3 uColorB; varying vec2 vUv;
      void main(){
        vec2 p=(vUv-0.5)*2.0; float r=length(p); if(r>1.0) discard;
        float band=smoothstep(0.25,0.85,sin(p.y*12.0 + p.x*5.0 - uTime*1.6));
        float fade=1.0-smoothstep(0.35,1.0,r);
        gl_FragColor=vec4(mix(uColorA,uColorB,0.5+0.5*sin(p.y*4.0+uTime)), band*fade*0.48);
      }
    `,
  });
}

function createAnimatedRouteMaterial(oledMode: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uDashCount: { value: 14.0 },
      uBaseColor: { value: new THREE.Color(oledMode ? '#10B981' : '#0F766E') },
      uGlowColor: { value: new THREE.Color(oledMode ? '#6EE7B7' : '#2DD4BF') },
      uTipColor: { value: new THREE.Color(oledMode ? '#ECFEFF' : '#99F6E4') },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime;
      uniform float uDashCount;
      uniform vec3 uBaseColor;
      uniform vec3 uGlowColor;
      uniform vec3 uTipColor;
      varying vec2 vUv;
      void main(){
        float phase = fract(vUv.x * uDashCount - uTime * 1.15);
        // Crisp anti-aliased glowing dash with clear gap between dashes
        float dashMask = smoothstep(0.06, 0.14, phase) * (1.0 - smoothstep(0.58, 0.68, phase));
        if (dashMask < 0.01) discard;
        // Bright leading tip sweeping toward the safe relief camp
        float tip = smoothstep(0.36, 0.60, phase);
        float breathe = 0.88 + 0.12 * sin(uTime * 3.2 - vUv.x * 6.0);
        vec3 col = mix(uBaseColor, uGlowColor, smoothstep(0.12, 0.48, phase));
        col = mix(col, uTipColor, tip * 0.72);
        gl_FragColor = vec4(col * (1.0 + 0.38 * tip) * breathe, dashMask * 0.98);
      }
    `,
  });
}

function createRouteGlowMaterial(oledMode: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: oledMode ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uDashCount: { value: 14.0 },
      uHaloColor: { value: new THREE.Color(oledMode ? '#14B8A6' : '#0D9488') },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime;
      uniform float uDashCount;
      uniform vec3 uHaloColor;
      varying vec2 vUv;
      void main(){
        float phase = fract(vUv.x * uDashCount - uTime * 1.15);
        float softDash = smoothstep(0.0, 0.18, phase) * (1.0 - smoothstep(0.52, 0.78, phase));
        float pulse = 0.78 + 0.22 * sin(uTime * 3.2 - vUv.x * 4.5);
        float alpha = softDash * (0.44 * pulse);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uHaloColor, alpha);
      }
    `,
  });
}

export default function IndiaStates3DMap({
  disasters,
  camps,
  locale,
  oledMode,
  lowBattery2D,
  simulatedOffline = false,
  onToggle2D,
  userLocation,
  liveSosTickets = [],
  sosPin = null,
  safeRoute,
  routeLoading = false,
  routeError = null,
  floodLevel = 0,
  onFloodLevelChange,
  targetCampId = null,
  onSelectTargetCamp,
  onRouteFromCoords,
  onClearRoute,
  onSendSosAtCoords,
  focusRegionCode,
  triggerHazardDemo,
  onFocusHandled,
  onAnnounce,
}: IndiaStates3DMapProps) {
  const { t } = useLanguage();
  const prefersReducedMotion = useReducedMotion();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [features, setFeatures] = useState<IndiaStateFeature[]>(INDIA_STATES_DATA);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<HazardFilterId>('all');
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);
  const [hoveredCampId, setHoveredCampId] = useState<number | null>(null);
  const [isZoomed, setIsZoomed] = useState(false);
  const [routePickMode, setRoutePickMode] = useState(false);
  const [routePanelOpen, setRoutePanelOpen] = useState(true);
  const [sceneVersion, setSceneVersion] = useState(0);

  // Live Open-Meteo & USGS state
  const [refreshing, setRefreshing] = useState(false);
  const [feedHealth, setFeedHealth] = useState<'LIVE' | 'CACHE'>('CACHE');
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [quakeCount, setQuakeCount] = useState<number>(0);
  const [stateWeather, setStateWeather] = useState<Record<string, StateWeather>>({});
  const [showRadar, setShowRadar] = useState(false);
  const [showWind, setShowWind] = useState(false);
  const [radarSnap, setRadarSnap] = useState<RadarSnapshot | null>(null);
  const [radarLoading, setRadarLoading] = useState(false);
  const [radarPlaying, setRadarPlaying] = useState(true);
  const [radarFrameIdx, setRadarFrameIdx] = useState(3); // Default to 'Now'
  const [radarOpacity, setRadarOpacity] = useState(0.8);

  const motionPaused = lowBattery2D || Boolean(prefersReducedMotion);
  const weatherActive = showRadar || showWind;

  const selectedFeature = useMemo(
    () => features.find((f) => f.code === selectedCode) ?? null,
    [features, selectedCode]
  );
  const hoveredCamp = useMemo(
    () => (hoveredCampId !== null ? camps.find((c) => c.camp_id === hoveredCampId) ?? null : null),
    [camps, hoveredCampId]
  );
  const routePickModeRef = useRef(routePickMode);
  routePickModeRef.current = routePickMode;
  const userLocationRef = useRef(userLocation);
  userLocationRef.current = userLocation;
  const sosPinRef = useRef(sosPin);
  sosPinRef.current = sosPin;
  const onRouteFromCoordsRef = useRef(onRouteFromCoords);
  onRouteFromCoordsRef.current = onRouteFromCoords;
  const onSelectTargetCampRef = useRef(onSelectTargetCamp);
  onSelectTargetCampRef.current = onSelectTargetCamp;

  // Fetch live Open-Meteo weather + USGS India earthquakes (5s AbortController timeout)
  const refreshLiveExternalData = useCallback(
    async (lat = 20.3, lon = 85.8, stateCode = 'OD') => {
      if (simulatedOffline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        setFeedHealth('CACHE');
        setLastUpdated(new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }));
        onAnnounce?.('Offline mode — showing cached weather and earthquake data.');
        return;
      }

      setRefreshing(true);
      let gotLive = false;
      try {
        const wCtrl = new AbortController();
        const wTimer = window.setTimeout(() => wCtrl.abort(), 5000);
        try {
          const wRes = await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,precipitation,wind_speed_10m`,
            { signal: wCtrl.signal }
          );
          if (wRes.ok) {
            const wJson = (await wRes.json()) as {
              current?: { temperature_2m?: number; precipitation?: number; wind_speed_10m?: number };
            };
            if (wJson.current) {
              gotLive = true;
              setStateWeather((prev) => ({
                ...prev,
                [stateCode]: {
                  tempC: Math.round(wJson.current?.temperature_2m ?? 29),
                  rainMm: Number((wJson.current?.precipitation ?? 0).toFixed(1)),
                  windKmh: Math.round(wJson.current?.wind_speed_10m ?? 12),
                  source: 'LIVE',
                },
              }));
            }
          }
        } finally {
          window.clearTimeout(wTimer);
        }

        const qCtrl = new AbortController();
        const qTimer = window.setTimeout(() => qCtrl.abort(), 5000);
        try {
          const qRes = await fetch(
            'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minlatitude=6&maxlatitude=37&minlongitude=68&maxlongitude=98&minmagnitude=3.5&limit=8',
            { signal: qCtrl.signal }
          );
          if (qRes.ok) {
            const qJson = (await qRes.json()) as { features?: unknown[] };
            setQuakeCount(qJson.features?.length ?? 0);
            gotLive = true;
          }
        } finally {
          window.clearTimeout(qTimer);
        }
      } catch {
        gotLive = false;
      } finally {
        setRefreshing(false);
        setFeedHealth(gotLive ? 'LIVE' : 'CACHE');
        const ts = new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
        setLastUpdated(ts);
        onAnnounce?.(
          gotLive
            ? `Live weather and earthquake data updated at ${ts}`
            : `Offline cache active (${ts})`
        );
      }
    },
    [simulatedOffline, onAnnounce]
  );

  useEffect(() => {
    void refreshLiveExternalData(20.3, 85.8, 'OD');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load state weather automatically when user selects a state
  useEffect(() => {
    if (!selectedFeature || stateWeather[selectedFeature.code]) return;
    void refreshLiveExternalData(
      selectedFeature.center[0],
      selectedFeature.center[1],
      selectedFeature.code
    );
  }, [selectedFeature, stateWeather, refreshLiveExternalData]);

  // Sync external focus requests (e.g., clicking alert signal or rotating pill)
  useEffect(() => {
    if (!focusRegionCode) return;
    setSelectedCode(focusRegionCode);
    const matching = REGION_FILTERS.find((f) => f.code === focusRegionCode);
    setActiveFilter(matching ? matching.id : 'all');
    onFocusHandled?.();
  }, [focusRegionCode, onFocusHandled]);

  useEffect(() => {
    if (!triggerHazardDemo) return;
    setActiveFilter(triggerHazardDemo);
    setSelectedCode(triggerHazardDemo === 'OD' ? 'OD' : 'UK');
  }, [triggerHazardDemo]);

  // Load local offline GeoJSON if available
  useEffect(() => {
    let active = true;
    fetch('/data/india_states.geojson')
      .then((r) => (r.ok ? r.json() : null))
      .then((geo) => {
        if (!active || !geo?.features?.length) return;
        const parsed: IndiaStateFeature[] = geo.features.map(
          (f: {
            properties: {
              code: string;
              name: string;
              type: 'State' | 'UT';
              helpline: string;
              capital: string;
              center: [number, number];
            };
            geometry: { coordinates: Array<Array<[number, number]>> };
          }) => ({
            code: f.properties.code,
            name: f.properties.name,
            type: f.properties.type,
            helpline: f.properties.helpline,
            capital: f.properties.capital,
            center: f.properties.center,
            polygon: f.geometry.coordinates[0].slice(0, -1),
          })
        );
        setFeatures(parsed);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const statusByCode = useMemo(() => {
    const map = new Map<string, RegionStatus>();
    map.set('AS', 'Alert');
    map.set('KL', 'Alert');
    map.set('OD', 'Alert');
    map.set('BR', 'Watch');
    map.set('UK', 'Watch');

    for (const d of disasters) {
      if (d.status === 'Resolved') continue;
      const feat = findStateFeatureByName(d.state_name || d.state_code);
      if (!feat) continue;
      const prev = map.get(feat.code);
      if (d.severity === 'Critical') map.set(feat.code, 'Alert');
      else if ((d.severity === 'High' || d.severity === 'Moderate') && prev !== 'Alert') {
        map.set(feat.code, 'Watch');
      }
    }
    return map;
  }, [disasters]);

  const selectedStatus: RegionStatus = selectedFeature
    ? statusByCode.get(selectedFeature.code) ?? 'Safe'
    : 'Safe';

  const nearestOpenCamp = useMemo(() => {
    if (!selectedFeature) return null;
    const open = camps.filter((c) => c.current_occupancy < c.capacity);
    if (open.length === 0) return null;
    let best = open[0];
    let bestDist = Infinity;
    for (const c of open) {
      const dist = haversineKm(selectedFeature.center[0], selectedFeature.center[1], c.lat, c.lon);
      if (dist < bestDist) {
        bestDist = dist;
        best = c;
      }
    }
    return { camp: best, distanceKm: Math.round(bestDist) };
  }, [selectedFeature, camps]);

  const sceneState = useRef<{
    stateMeshes: StateMeshMeta[];
    campHitTargets: THREE.Object3D[];
    selectedCode: string | null;
    hoveredCode: string | null;
    activeFilter: HazardFilterId;
    motionPaused: boolean;
    targetCamPos: THREE.Vector3 | null;
    targetLookAt: THREE.Vector3 | null;
    camera: THREE.PerspectiveCamera | null;
    controls: OrbitControls | null;
    routeGroup: THREE.Group | null;
    campGroup: THREE.Group | null;
    beaconGroup: THREE.Group | null;
    hazardFxGroup: THREE.Group | null;
    floodMesh: THREE.Mesh | null;
    floodLevel: number;
    routeShaderMat: THREE.ShaderMaterial | null;
    routeGlowMat: THREE.ShaderMaterial | null;
    routeDestHalo: THREE.Mesh | null;
    routePulseBeads: Array<{ mesh: THREE.Mesh; offset: number; curve: THREE.CatmullRomCurve3 }>;
    radarGroup: THREE.Group | null;
    windGroup: THREE.Group | null;
    windStream: WindStreamState | null;
    radarSweepMat: THREE.ShaderMaterial | null;
    precipMat: THREE.ShaderMaterial | null;
    precipTex: THREE.CanvasTexture | null;
    radarCells: RadarSnapshot['cells'];
    radarOpacity: number;
    radarFrameIdx: number;
    radarDriftX: number;
    radarDriftZ: number;
    fxMaterials: THREE.ShaderMaterial[];
    fxRings: Array<{ mesh: THREE.Mesh; phase: number; maxScale: number; speed: number; baseOpacity: number }>;
  }>({
    stateMeshes: [],
    campHitTargets: [],
    selectedCode: null,
    hoveredCode: null,
    activeFilter: 'all',
    motionPaused: false,
    targetCamPos: null,
    targetLookAt: null,
    camera: null,
    controls: null,
    routeGroup: null,
    campGroup: null,
    beaconGroup: null,
    hazardFxGroup: null,
    floodMesh: null,
    floodLevel: 0,
    routeShaderMat: null,
    routeGlowMat: null,
    routeDestHalo: null,
    routePulseBeads: [],
    radarGroup: null,
    windGroup: null,
    windStream: null,
    radarSweepMat: null,
    precipMat: null,
    precipTex: null,
    radarCells: [],
    radarOpacity: 0.8,
    radarFrameIdx: 3,
    radarDriftX: 0.707,
    radarDriftZ: -0.707,
    fxMaterials: [],
    fxRings: [],
  });

  useEffect(() => { sceneState.current.selectedCode = selectedCode; }, [selectedCode]);
  useEffect(() => { sceneState.current.hoveredCode = hoveredCode; }, [hoveredCode]);
  useEffect(() => { sceneState.current.motionPaused = motionPaused; }, [motionPaused]);
  useEffect(() => { sceneState.current.activeFilter = activeFilter; }, [activeFilter]);
  useEffect(() => { sceneState.current.floodLevel = floodLevel; }, [floodLevel]);
  useEffect(() => { sceneState.current.radarOpacity = radarOpacity; }, [radarOpacity]);
  useEffect(() => { sceneState.current.radarFrameIdx = radarFrameIdx; }, [radarFrameIdx]);
  useEffect(() => {
    sceneState.current.radarCells = radarSnap?.cells ?? [];
    sceneState.current.radarDriftX = radarSnap?.driftVecX ?? 0.707;
    sceneState.current.radarDriftZ = radarSnap?.driftVecZ ?? -0.707;
  }, [radarSnap]);

  useEffect(() => {
    if (!selectedFeature) return;
    const { x, z } = latLonToWorld(selectedFeature.center[0], selectedFeature.center[1]);
    const isCyclone = activeFilter === 'OD';
    const isLandslide = activeFilter === 'KL';
    sceneState.current.targetCamPos = new THREE.Vector3(
      x + (isCyclone ? 1.8 : 0.4),
      isCyclone ? 10.6 : isLandslide ? 9.8 : 11.4,
      z + (isCyclone ? 11.8 : isLandslide ? 10.2 : 10.6)
    );
    sceneState.current.targetLookAt = new THREE.Vector3(x, 0.35, z);
    setIsZoomed(true);
  }, [selectedFeature, activeFilter]);

  // Real camera zoom + / - helpers (essential without scroll wheel / pinch)
  const handleZoom = (factor: number) => {
    const cam = sceneState.current.camera;
    const ctrl = sceneState.current.controls;
    if (!cam || !ctrl) return;
    const dir = new THREE.Vector3().subVectors(cam.position, ctrl.target);
    const nextLen = THREE.MathUtils.clamp(dir.length() * factor, 8, 42);
    dir.setLength(nextLen);
    sceneState.current.targetCamPos = new THREE.Vector3().addVectors(ctrl.target, dir);
    sceneState.current.targetLookAt = ctrl.target.clone();
    setIsZoomed(true);
  };

  // Build Three.js choropleth 3D India map
  useEffect(() => {
    if (lowBattery2D) return;
    const container = mountRef.current;
    if (!container) return;

    const isSoft = detectSoftwareWebGL();
    const width = container.clientWidth || 640;
    const height = container.clientHeight || 460;

    const renderer = new THREE.WebGLRenderer({ antialias: !isSoft, powerPreference: 'high-performance', alpha: false });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = oledMode ? 1.05 : 1.08;
    const dprCap = window.innerWidth < 768 ? 1.5 : 2;
    renderer.setPixelRatio(isSoft ? 1 : Math.min(window.devicePixelRatio, dprCap));
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      onToggle2D();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(oledMode ? '#000000' : '#F8FAFC');

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.5, 160);
    camera.position.copy(DEFAULT_CAM_POS);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoft;
    controls.dampingFactor = 0.06;
    controls.minDistance = 8;
    controls.maxDistance = 42;
    controls.maxPolarAngle = Math.PI * 0.44;
    controls.target.copy(DEFAULT_LOOK_AT);
    controls.addEventListener('start', () => {
      sceneState.current.targetCamPos = null;
      sceneState.current.targetLookAt = null;
    });

    sceneState.current.camera = camera;
    sceneState.current.controls = controls;

    scene.add(new THREE.HemisphereLight(oledMode ? '#e2e8f0' : '#ffffff', oledMode ? '#09090b' : '#cbd5e1', oledMode ? 0.92 : 1.15));
    const key = new THREE.DirectionalLight('#ffffff', oledMode ? 1.35 : 0.95);
    key.position.set(14, 28, 16);
    scene.add(key);

    const grid = new THREE.GridHelper(64, 24, oledMode ? 0x161618 : 0xe2e8f0, oledMode ? 0x0d0d10 : 0xf1f5f9);
    grid.position.y = -0.06;
    scene.add(grid);

    const statesGroup = new THREE.Group();
    const hazardFxGroup = new THREE.Group();
    const campGroup = new THREE.Group();
    const routeGroup = new THREE.Group();
    const beaconGroup = new THREE.Group();
    const floodMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.MeshStandardMaterial({
        color: '#0284c7',
        emissive: '#0c4a6e',
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0.34,
        roughness: 0.18,
        metalness: 0.3,
        depthWrite: false,
      })
    );
    const radarGroup = new THREE.Group();
    const windGroup = new THREE.Group();
    floodMesh.rotation.x = -Math.PI / 2;
    floodMesh.position.set(0.8, 0.56, 0.1);
    floodMesh.visible = false;
    scene.add(statesGroup, floodMesh, hazardFxGroup, campGroup, routeGroup, beaconGroup, radarGroup, windGroup);
    sceneState.current.hazardFxGroup = hazardFxGroup;
    sceneState.current.campGroup = campGroup;
    sceneState.current.routeGroup = routeGroup;
    sceneState.current.beaconGroup = beaconGroup;
    sceneState.current.radarGroup = radarGroup;
    sceneState.current.windGroup = windGroup;
    sceneState.current.floodMesh = floodMesh;

    const stateMeshes: StateMeshMeta[] = [];
    features.forEach((feat, idx) => {
      const status = statusByCode.get(feat.code) ?? 'Safe';
      const depth = feat.type === 'UT' ? 0.42 : status === 'Alert' ? 0.44 : status === 'Watch' ? 0.39 : 0.34;
      const geo = buildStateGeometry(feat.polygon, depth);
      const baseColor =
        status === 'Alert'
          ? idx % 2 === 0 ? 0xfca5a5 : 0xfdba74
          : status === 'Watch'
            ? 0xfde68a
            : oledMode ? 0x1e293b : 0x334155;

      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.65,
        metalness: 0.08,
        emissive: 0x0f766e,
        emissiveIntensity: 0,
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData = { code: feat.code };

      const edgeMat = new THREE.LineBasicMaterial({
        color: oledMode ? 0x09090b : 0xffffff,
        transparent: true,
        opacity: oledMode ? 0.72 : 0.92,
      });
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 18), edgeMat);
      mesh.add(edge);

      statesGroup.add(mesh);
      stateMeshes.push({ feature: feat, mesh, edge, mat, edgeMat, status, baseY: 0, currentLift: 0 });
    });
    sceneState.current.stateMeshes = stateMeshes;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };
    let lastHover = 0;

    const castPointer = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
    };

    const getHitCampId = (clientX: number, clientY: number): number | null => {
      if (sceneState.current.campHitTargets.length === 0) return null;
      castPointer(clientX, clientY);
      const hits = raycaster.intersectObjects(sceneState.current.campHitTargets, false);
      return hits.length > 0 ? (hits[0].object.userData.campId as number) : null;
    };

    const getHitState = (clientX: number, clientY: number): { code: string; point: THREE.Vector3 } | null => {
      castPointer(clientX, clientY);
      const hits = raycaster.intersectObjects(stateMeshes.map((s) => s.mesh), false);
      return hits.length > 0
        ? { code: hits[0].object.userData.code as string, point: hits[0].point.clone() }
        : null;
    };

    const onPointerDown = (e: PointerEvent) => { downPos = { x: e.clientX, y: e.clientY }; };
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHover < 30) return;
      lastHover = now;
      const campId = getHitCampId(e.clientX, e.clientY);
      if (campId !== null) {
        renderer.domElement.style.cursor = 'pointer';
        setHoveredCampId(campId);
        setHoveredCode(null);
        return;
      }
      setHoveredCampId(null);
      const hit = getHitState(e.clientX, e.clientY);
      renderer.domElement.style.cursor = routePickModeRef.current
        ? 'crosshair'
        : hit ? 'pointer' : 'grab';
      setHoveredCode(hit?.code ?? null);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 7) return;
      // Clicking any 3D relief camp pin immediately plots a safe evacuation route to it
      const campId = getHitCampId(e.clientX, e.clientY);
      if (campId !== null) {
        const origin = sosPinRef.current ?? userLocationRef.current ?? { lat: 20.2961, lon: 85.8245 };
        onSelectTargetCampRef.current?.(campId);
        onRouteFromCoordsRef.current(origin.lat, origin.lon, campId);
        setSelectedCode(null);
        setRoutePickMode(false);
        setRoutePanelOpen(true);
        return;
      }

      const hit = getHitState(e.clientX, e.clientY);
      if (!hit) return;

      if (routePickModeRef.current) {
        const { lat, lon } = worldToLatLon(hit.point.x, hit.point.z);
        const clampedLat = Math.max(6, Math.min(37, Number(lat.toFixed(4))));
        const clampedLon = Math.max(68, Math.min(97.5, Number(lon.toFixed(4))));
        onRouteFromCoordsRef.current(clampedLat, clampedLon, null);
        setSelectedCode(null);
        setRoutePickMode(false);
        setRoutePanelOpen(true);
        return;
      }

      setSelectedCode(hit.code);
      const match = REGION_FILTERS.find((f) => f.code === hit.code);
      setActiveFilter(match ? match.id : 'all');
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 460;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let disposed = false;
    let elapsed = 0;
    const clock = new THREE.Clock();

    const tick = () => {
      if (disposed) return;
      if (document.hidden) {
        frameId = window.setTimeout(tick, 400);
        return;
      }
      const dt = Math.min(clock.getDelta(), 0.06);
      if (!sceneState.current.motionPaused) elapsed += dt;

      const { targetCamPos, targetLookAt } = sceneState.current;
      if (targetCamPos && targetLookAt) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, 4.8, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, 4.8, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, 4.8, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, targetLookAt.x, 4.8, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, targetLookAt.y, 4.8, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, targetLookAt.z, 4.8, dt);
        if (
          _tmpVec.copy(camera.position).distanceTo(targetCamPos) < 0.06 &&
          _tmpVec.copy(controls.target).distanceTo(targetLookAt) < 0.06
        ) {
          sceneState.current.targetCamPos = null;
          sceneState.current.targetLookAt = null;
        }
      }

      const sel = sceneState.current.selectedCode;
      const hov = sceneState.current.hoveredCode;
      for (const item of sceneState.current.stateMeshes) {
        const isSel = item.feature.code === sel;
        const isHov = item.feature.code === hov;
        item.currentLift = THREE.MathUtils.damp(item.currentLift, isSel ? 0.5 : isHov ? 0.25 : 0, 7.5, dt);
        item.mesh.position.y = item.baseY + item.currentLift;
        item.mat.emissiveIntensity = isSel ? 0.28 : isHov ? 0.14 : 0;
        item.edgeMat.color.setHex(isSel ? 0x0f766e : oledMode ? 0x09090b : 0xffffff);
      }

      for (const mat of sceneState.current.fxMaterials) {
        if (mat.uniforms?.uTime) mat.uniforms.uTime.value = elapsed;
      }
      if (sceneState.current.routeShaderMat) {
        sceneState.current.routeShaderMat.uniforms.uTime.value = elapsed;
      }
      if (sceneState.current.routeGlowMat) {
        sceneState.current.routeGlowMat.uniforms.uTime.value = elapsed;
      }
      if (sceneState.current.routeDestHalo) {
        const pulse = (elapsed * 0.65) % 1;
        const s = 0.72 + pulse * 1.15;
        sceneState.current.routeDestHalo.scale.set(s, s, 1);
        const hMat = sceneState.current.routeDestHalo.material as THREE.MeshBasicMaterial;
        hMat.opacity = (1 - pulse) * 0.85;
      }
      for (const bead of sceneState.current.routePulseBeads) {
        const u = (elapsed * 0.34 + bead.offset) % 1;
        bead.curve.getPointAt(u, _tmpVec);
        bead.mesh.position.copy(_tmpVec);
      }
      if (sceneState.current.radarSweepMat) {
        sceneState.current.radarSweepMat.uniforms.uTime.value = elapsed;
        sceneState.current.radarSweepMat.uniforms.uOpacity.value = sceneState.current.radarOpacity;
      }
      if (sceneState.current.precipMat) {
        const frame = RADAR_TIMELINE_FRAMES[sceneState.current.radarFrameIdx] ?? RADAR_TIMELINE_FRAMES[3];
        const driftScale = (frame.offsetMin / 60) * 0.11;
        sceneState.current.precipMat.uniforms.uTime.value = elapsed;
        sceneState.current.precipMat.uniforms.uOpacity.value = (oledMode ? 0.92 : 0.82) * sceneState.current.radarOpacity;
        sceneState.current.precipMat.uniforms.uUvOffset.value.set(
          sceneState.current.radarDriftX * driftScale,
          -sceneState.current.radarDriftZ * driftScale
        );
      }
      if (sceneState.current.windStream && !sceneState.current.motionPaused) {
        sceneState.current.windStream.update(
          dt,
          sceneState.current.radarCells,
          oledMode,
          sceneState.current.radarOpacity
        );
      }
      const fMesh = sceneState.current.floodMesh;
      if (fMesh) {
        const fl = sceneState.current.floodLevel;
        fMesh.visible = fl > 0.1;
        if (fMesh.visible) {
          fMesh.position.y = 0.50 + (fl / 12) * 0.34 + Math.sin(elapsed * 1.5) * 0.01;
        }
      }
      for (const r of sceneState.current.fxRings) {
        const cycle = (elapsed * r.speed + r.phase) % 1;
        const scale = 0.25 + cycle * r.maxScale;
        r.mesh.scale.set(scale, scale, 1);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.sin(cycle * Math.PI) * r.baseOpacity;
      }

      controls.update();
      renderer.render(scene, camera);
      frameId = isSoft ? window.setTimeout(tick, 75) : requestAnimationFrame(tick);
    };

    setSceneVersion((v) => v + 1);
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      disposeGroup(hazardFxGroup);
      disposeGroup(campGroup);
      disposeGroup(routeGroup);
      disposeGroup(beaconGroup);
      disposeGroup(radarGroup);
      if (sceneState.current.windStream) {
        windGroup.remove(sceneState.current.windStream.lines);
        sceneState.current.windStream.dispose();
        sceneState.current.windStream = null;
      }
      disposeGroup(windGroup);
      if (sceneState.current.precipTex) {
        sceneState.current.precipTex.dispose();
        sceneState.current.precipTex = null;
      }
      floodMesh.geometry.dispose();
      (floodMesh.material as THREE.Material).dispose();
      stateMeshes.forEach((s) => {
        s.mesh.geometry.dispose();
        s.edge.geometry.dispose();
        s.mat.dispose();
        s.edgeMat.dispose();
      });
      sceneState.current.camera = null;
      sceneState.current.controls = null;
      sceneState.current.campGroup = null;
      sceneState.current.routeGroup = null;
      sceneState.current.beaconGroup = null;
      sceneState.current.hazardFxGroup = null;
      sceneState.current.radarGroup = null;
      sceneState.current.windGroup = null;
      sceneState.current.radarSweepMat = null;
      sceneState.current.precipMat = null;
      sceneState.current.floodMesh = null;
      sceneState.current.campHitTargets = [];
      sceneState.current.routeShaderMat = null;
      sceneState.current.routeGlowMat = null;
      sceneState.current.routeDestHalo = null;
      sceneState.current.routePulseBeads = [];
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [features, statusByCode, oledMode, lowBattery2D]);

  const handleRefreshRadar = useCallback(async () => {
    setRadarLoading(true);
    const snap = await fetchLiveRadarSnapshot(null);
    setRadarSnap(snap);
    setRadarLoading(false);
  }, []);

  useEffect(() => {
    if (!weatherActive) return;
    let active = true;
    setRadarLoading(true);
    void fetchLiveRadarSnapshot(null).then((snap) => {
      if (!active) return;
      setRadarSnap(snap);
      setRadarLoading(false);
    });
    return () => {
      active = false;
    };
  }, [weatherActive]);

  // Animated timeline playback loop (-60m -> Now -> +40m) when Radar or Wind overlay is active
  useEffect(() => {
    if (!weatherActive || !radarPlaying || motionPaused) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setRadarFrameIdx((prev) => (prev + 1) % RADAR_TIMELINE_FRAMES.length);
    }, 1100);
    return () => window.clearInterval(id);
  }, [weatherActive, radarPlaying, motionPaused]);

  // Render live 3D Doppler radar sweep and precipitation intensity heatmap layer
  useEffect(() => {
    const rGrp = sceneState.current.radarGroup;
    if (!rGrp || lowBattery2D) return;
    disposeGroup(rGrp);
    if (sceneState.current.precipTex) {
      sceneState.current.precipTex.dispose();
      sceneState.current.precipTex = null;
    }
    sceneState.current.radarSweepMat = null;
    sceneState.current.precipMat = null;
    if (!showRadar) return;

    const bounds = getIndiaRadarBounds();
    const cells = radarSnap?.cells ?? [];

    if (cells.length > 0) {
      const tex = buildPrecipitationTexture(cells, 256);
      const precipMat = createPrecipitationOverlayMaterial(tex, oledMode, radarOpacity);
      const precipPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(bounds.width * 1.12, bounds.height * 1.12),
        precipMat
      );
      precipPlane.rotation.x = -Math.PI / 2;
      precipPlane.position.set(bounds.centerX, 1.12, bounds.centerZ);
      rGrp.add(precipPlane);
      sceneState.current.precipTex = tex;
      sceneState.current.precipMat = precipMat;

      for (const cell of cells) {
        if (cell.precipMmHr < 0.2) continue;
        const { x, z } = latLonToWorld(cell.lat, cell.lon);
        const [r, g, b] = precipColorRgba(cell.precipMmHr);
        const colColor = new THREE.Color(r / 255, g / 255, b / 255);
        const h = Math.min(2.4, 0.3 + cell.precipMmHr * 0.13);
        const col = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.18, h, 10),
          new THREE.MeshBasicMaterial({
            color: colColor,
            transparent: true,
            opacity: (oledMode ? 0.72 : 0.62) * radarOpacity,
            depthWrite: false,
          })
        );
        col.position.set(x, 0.92 + h * 0.5, z);
        rGrp.add(col);
      }
    }

    const sweepSize = Math.max(bounds.width, bounds.height) * 1.14;
    const sweepMat = createDopplerRadarSweepMaterial(oledMode, radarOpacity);
    const sweepDisc = new THREE.Mesh(new THREE.PlaneGeometry(sweepSize, sweepSize), sweepMat);
    sweepDisc.rotation.x = -Math.PI / 2;
    sweepDisc.position.set(bounds.centerX, 1.18, bounds.centerZ);
    rGrp.add(sweepDisc);
    sceneState.current.radarSweepMat = sweepMat;
  }, [showRadar, radarSnap, oledMode, lowBattery2D, sceneVersion, radarOpacity]);

  // Render live animated 3D Wind Vector streamline arrows across India
  useEffect(() => {
    const wGrp = sceneState.current.windGroup;
    if (!wGrp || lowBattery2D) return;
    if (sceneState.current.windStream) {
      wGrp.remove(sceneState.current.windStream.lines);
      sceneState.current.windStream.dispose();
      sceneState.current.windStream = null;
    }
    disposeGroup(wGrp);
    if (!showWind || !radarSnap?.cells.length) return;

    const windStream = createWindStreamSystem(radarSnap.cells, oledMode, 110);
    wGrp.add(windStream.lines);
    sceneState.current.windStream = windStream;
  }, [showWind, radarSnap, oledMode, lowBattery2D, sceneVersion]);

  // Build disaster-specific 3D animations synced to activeFilter
  useEffect(() => {
    const fxGrp = sceneState.current.hazardFxGroup;
    if (!fxGrp || lowBattery2D) return;
    disposeGroup(fxGrp);
    sceneState.current.fxMaterials = [];
    sceneState.current.fxRings = [];

    const addRing = (x: number, y: number, z: number, color: string, maxScale: number, phase: number, speed: number, baseOpacity: number) => {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.84, 1.0, 48),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: baseOpacity, side: THREE.DoubleSide, depthWrite: false })
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, y, z);
      fxGrp.add(mesh);
      sceneState.current.fxRings.push({ mesh, phase, maxScale, speed, baseOpacity });
    };

    if (activeFilter === 'OD') {
      const { x, z } = latLonToWorld(19.9, 86.2);
      const mat = createCycloneSpiralMaterial();
      const disc = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 8.8), mat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(x + 0.9, 1.05, z + 0.45);
      fxGrp.add(disc);
      sceneState.current.fxMaterials.push(mat);
      addRing(x + 0.9, 1.02, z + 0.45, '#EA580C', 4.6, 0, 0.28, 0.42);
      addRing(x + 0.9, 1.0, z + 0.45, '#0EA5E9', 5.2, 0.5, 0.24, 0.3);
    } else if (activeFilter === 'AS' || activeFilter === 'BR') {
      const { x, z } = latLonToWorld(activeFilter === 'AS' ? 26.2 : 25.6, activeFilter === 'AS' ? 92.8 : 85.4);
      const mat = createFloodSheenMaterial();
      const sheen = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 4.8), mat);
      sheen.rotation.x = -Math.PI / 2;
      sheen.position.set(x, 0.98, z);
      fxGrp.add(sheen);
      sceneState.current.fxMaterials.push(mat);
      addRing(x, 1.02, z, '#0EA5E9', 2.8, 0, 0.32, 0.45);
      addRing(x, 1.02, z, '#14B8A6', 3.4, 0.33, 0.32, 0.36);
      addRing(x, 1.02, z, '#38BDF8', 4.0, 0.66, 0.32, 0.28);
    } else if (activeFilter === 'KL') {
      const { x, z } = latLonToWorld(10.5, 76.6);
      const mat = createLandslideContourMaterial();
      const ridge = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 5.4), mat);
      ridge.rotation.x = -Math.PI / 2;
      ridge.position.set(x, 1.04, z);
      fxGrp.add(ridge);
      sceneState.current.fxMaterials.push(mat);
      addRing(x, 1.06, z, '#F59E0B', 2.3, 0, 0.3, 0.42);
    } else if (activeFilter === 'EQ') {
      const { x, z } = latLonToWorld(30.4, 79.4);
      const epicenter = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 16), new THREE.MeshBasicMaterial({ color: 0xdc2626 }));
      epicenter.position.set(x, 1.02, z);
      fxGrp.add(epicenter);
      addRing(x, 0.98, z, '#DC2626', 6.2, 0, 0.31, 0.68);
    }
  }, [activeFilter, lowBattery2D, sceneVersion]);

  // Render clickable 3D Relief Camp tent pins (emerald = open, amber = filling, red ring = submerged)
  useEffect(() => {
    const cGrp = sceneState.current.campGroup;
    if (!cGrp || lowBattery2D) return;
    disposeGroup(cGrp);
    sceneState.current.campHitTargets = [];

    for (const camp of camps) {
      const { x, z } = latLonToWorld(camp.lat, camp.lon);
      const isSubmerged = isCampSubmergedAtLevel(camp.lat, camp.lon, floodLevel);
      const isFull = camp.current_occupancy >= camp.capacity;
      const isTarget = safeRoute?.assigned_camp?.camp_id === camp.camp_id;
      const color = isSubmerged ? 0xdc2626 : isFull ? 0x64748b : isTarget ? 0x10b981 : 0x059669;

      const cg = new THREE.Group();
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(isTarget ? 0.34 : 0.24, isTarget ? 0.38 : 0.28, 0.08, 8),
        new THREE.MeshStandardMaterial({ color: oledMode ? 0x111827 : 0x0f172a, roughness: 0.8 })
      );
      pad.position.y = 0.04;
      cg.add(pad);

      const tent = new THREE.Mesh(
        new THREE.ConeGeometry(isTarget ? 0.24 : 0.17, isTarget ? 0.38 : 0.28, 4),
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: isTarget ? 0.65 : isSubmerged ? 0.55 : 0.22,
          roughness: 0.4,
        })
      );
      tent.position.y = isTarget ? 0.27 : 0.21;
      tent.rotation.y = Math.PI / 4;
      cg.add(tent);

      if (isTarget || isSubmerged) {
        const halo = new THREE.Mesh(
          new THREE.TorusGeometry(isTarget ? 0.44 : 0.34, 0.032, 8, 24),
          new THREE.MeshBasicMaterial({
            color: isSubmerged ? 0xdc2626 : 0x10b981,
            transparent: true,
            opacity: 0.88,
          })
        );
        halo.rotation.x = Math.PI / 2;
        halo.position.y = 0.1;
        cg.add(halo);
      }

      const hit = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.48, 0.9, 8),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hit.position.y = 0.45;
      hit.userData = { campId: camp.camp_id };
      cg.add(hit);
      sceneState.current.campHitTargets.push(hit);

      cg.position.set(x, 0.54, z);
      cGrp.add(cg);
    }
  }, [camps, floodLevel, safeRoute, oledMode, lowBattery2D, sceneVersion]);

  // Render live GPS beacon, SOS pin, BroadcastChannel SOS beacons, and animated evacuation route
  useEffect(() => {
    const rGrp = sceneState.current.routeGroup;
    const bGrp = sceneState.current.beaconGroup;
    if (!rGrp || !bGrp) return;
    disposeGroup(rGrp);
    disposeGroup(bGrp);
    sceneState.current.routeShaderMat = null;
    sceneState.current.routeGlowMat = null;
    sceneState.current.routeDestHalo = null;
    sceneState.current.routePulseBeads = [];

    if (userLocation) {
      const { x, z } = latLonToWorld(userLocation.lat, userLocation.lon);
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0x0f766e })
      );
      dot.position.set(x, 0.96, z);
      bGrp.add(dot);
      const gpsRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.03, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0x14b8a6, transparent: true, opacity: 0.8 })
      );
      gpsRing.rotation.x = Math.PI / 2;
      gpsRing.position.set(x, 0.88, z);
      bGrp.add(gpsRing);
    }

    if (sosPin) {
      const { x, z } = latLonToWorld(sosPin.lat, sosPin.lon);
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.08, 0.85, 10),
        new THREE.MeshBasicMaterial({ color: 0xea580c })
      );
      stem.position.set(x, 0.98, z);
      bGrp.add(stem);
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0xf97316 })
      );
      head.position.set(x, 1.48, z);
      bGrp.add(head);
    }

    // Active live SOS ticket beacons from localStorage / BroadcastChannel
    for (const tk of liveSosTickets) {
      if (tk.status === 'safe') continue;
      const { x, z } = latLonToWorld(tk.lat, tk.lon);
      const pin = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 14, 14),
        new THREE.MeshBasicMaterial({ color: 0xdc2626 })
      );
      pin.position.set(x, 1.02, z);
      bGrp.add(pin);
    }

    if (safeRoute && safeRoute.waypoints.length >= 2) {
      const pts = safeRoute.waypoints.map((wp, idx) => {
        const { x, z } = latLonToWorld(wp.lat, wp.lon);
        const tFrac = idx / Math.max(1, safeRoute.waypoints.length - 1);
        const arcLift = Math.sin(tFrac * Math.PI) * 0.95;
        return new THREE.Vector3(x, 0.98 + arcLift, z);
      });
      const curve = new THREE.CatmullRomCurve3(pts);
      const curveLen = Math.max(2.0, curve.getLength());
      const dashCount = THREE.MathUtils.clamp(Math.round(curveLen * 1.45), 6, 30);
      const tubularSegs = Math.max(48, Math.round(curveLen * 12));

      // Subtle ground-hugging dashed shadow reference vector
      const groundPts = curve.getPoints(48).map((p) => new THREE.Vector3(p.x, 0.89, p.z));
      const groundGeo = new THREE.BufferGeometry().setFromPoints(groundPts);
      const groundLine = new THREE.Line(
        groundGeo,
        new THREE.LineDashedMaterial({
          color: oledMode ? 0x10b981 : 0x0f766e,
          dashSize: 0.34,
          gapSize: 0.24,
          transparent: true,
          opacity: oledMode ? 0.35 : 0.28,
        })
      );
      groundLine.computeLineDistances();
      rGrp.add(groundLine);

      // Outer volumetric glowing dashed halo tube
      const glowMat = createRouteGlowMaterial(oledMode);
      glowMat.uniforms.uDashCount.value = dashCount;
      sceneState.current.routeGlowMat = glowMat;
      rGrp.add(new THREE.Mesh(new THREE.TubeGeometry(curve, tubularSegs, 0.22, 8, false), glowMat));

      // Crisp inner glowing dashed route vector
      const routeMat = createAnimatedRouteMaterial(oledMode);
      routeMat.uniforms.uDashCount.value = dashCount;
      sceneState.current.routeShaderMat = routeMat;
      rGrp.add(new THREE.Mesh(new THREE.TubeGeometry(curve, tubularSegs, 0.09, 8, false), routeMat));

      // Moving direction beads gliding from origin -> safe camp with soft glow collar
      const beadGeo = new THREE.SphereGeometry(0.13, 12, 12);
      const beadMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const beadHaloGeo = new THREE.SphereGeometry(0.24, 10, 10);
      const beadHaloMat = new THREE.MeshBasicMaterial({
        color: oledMode ? 0x34d399 : 0x14b8a6,
        transparent: true,
        opacity: 0.38,
        blending: oledMode ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false,
      });
      for (let i = 0; i < 3; i++) {
        const bead = new THREE.Mesh(beadGeo, beadMat);
        bead.add(new THREE.Mesh(beadHaloGeo, beadHaloMat));
        rGrp.add(bead);
        sceneState.current.routePulseBeads.push({ mesh: bead, offset: i / 3, curve });
      }

      const startPt = pts[0];
      const originPin = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0xea580c })
      );
      originPin.position.copy(startPt);
      rGrp.add(originPin);

      const endPt = pts[pts.length - 1];
      const campMarker = new THREE.Mesh(
        new THREE.ConeGeometry(0.28, 0.62, 4),
        new THREE.MeshBasicMaterial({ color: 0x10b981 })
      );
      campMarker.position.set(endPt.x, endPt.y + 0.34, endPt.z);
      campMarker.rotation.z = Math.PI;
      rGrp.add(campMarker);

      const destHalo = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.56, 32),
        new THREE.MeshBasicMaterial({
          color: 0x10b981,
          transparent: true,
          opacity: 0.78,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      destHalo.rotation.x = -Math.PI / 2;
      destHalo.position.set(endPt.x, 0.92, endPt.z);
      rGrp.add(destHalo);
      sceneState.current.routeDestHalo = destHalo;

      // Smoothly frame the calculated evacuation route in view
      const mid = curve.getPointAt(0.5);
      const span = Math.max(startPt.distanceTo(endPt), 2.5);
      const dist = THREE.MathUtils.clamp(span * 1.45 + 7.5, 9.5, 24);
      sceneState.current.targetLookAt = new THREE.Vector3(mid.x, 0.5, mid.z);
      sceneState.current.targetCamPos = new THREE.Vector3(mid.x + 0.9, dist * 0.72, mid.z + dist * 0.88);
      setIsZoomed(true);
    }
  }, [userLocation, sosPin, safeRoute, liveSosTickets, sceneVersion]);

  const handleResetView = () => {
    setSelectedCode(null);
    setActiveFilter('all');
    setIsZoomed(false);
    sceneState.current.targetCamPos = DEFAULT_CAM_POS.clone();
    sceneState.current.targetLookAt = DEFAULT_LOOK_AT.clone();
  };

  const handleFilterClick = (f: FilterOption) => {
    setActiveFilter(f.id);
    if (!f.code) {
      handleResetView();
      return;
    }
    setSelectedCode(f.code);
  };

  const handleShareState = async (feat: IndiaStateFeature) => {
    const wx = stateWeather[feat.code];
    const text = `Aapada Setu • ${feat.name} Status: ${selectedStatus}. Emergency Helpline: 112 / ${feat.helpline}.${wx ? ` Weather: ${wx.tempC}°C, Wind ${wx.windKmh} km/h.` : ''}${nearestOpenCamp ? ` Nearest Open Shelter: ${nearestOpenCamp.camp.name} (${nearestOpenCamp.distanceKm} km).` : ''}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${feat.name} Alert Info`, text });
        onAnnounce?.(`Shared ${feat.name} status`);
        return;
      }
      const copied = await copyTextVerified(text);
      onAnnounce?.(
        copied
          ? `Copied ${feat.name} coordinates and status`
          : `Ready to share ${feat.name} helpline ${feat.helpline}`
      );
    } catch {
      onAnnounce?.(`Ready to share ${feat.name} helpline ${feat.helpline}`);
    }
  };

  const hoveredFeature = features.find((f) => f.code === hoveredCode) ?? null;
  const activeWeather = selectedFeature ? stateWeather[selectedFeature.code] : stateWeather.OD;
  const osmDirectionsUrl = safeRoute
    ? `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${safeRoute.waypoints[0].lat}%2C${safeRoute.waypoints[0].lon}%3B${safeRoute.assigned_camp.lat}%2C${safeRoute.assigned_camp.lon}`
    : null;

  return (
    <div
      className={`overflow-hidden rounded-3xl border transition-colors ${
        oledMode ? 'border-[#1E1E22] bg-[#0B0B0D]' : 'civic-shadow-lg border-[#E5E7EB] bg-white'
      }`}
    >
      {/* Top gradient bar */}
      <div
        className="h-[3px] w-full"
        style={{ background: 'linear-gradient(90deg, #0F766E 0%, #14B8A6 48%, #F59E0B 100%)' }}
        aria-hidden="true"
      />

      {/* Dark Slate Header Bar */}
      <div className="bg-[#1E293B] px-4 pt-3.5 pb-3 text-white sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`inline-block h-2.5 w-2.5 rounded-full ${
                feedHealth === 'LIVE' ? 'bg-[#10B981]' : 'bg-[#F59E0B]'
              } ${motionPaused ? '' : 'animate-civic-pulse'}`}
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold tracking-tight text-white">
              {t('map.headerTitle')}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                feedHealth === 'LIVE'
                  ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                  : 'border-amber-400/30 bg-amber-500/15 text-amber-200'
              }`}
            >
              {feedHealth === 'LIVE' ? `${t('map.liveFeed')}${lastUpdated ? ` • ${lastUpdated}` : ''}` : t('map.offlineCache')}
            </span>

            <button
              type="button"
              disabled={refreshing}
              onClick={() =>
                void refreshLiveExternalData(
                  selectedFeature?.center[0] ?? 20.3,
                  selectedFeature?.center[1] ?? 85.8,
                  selectedFeature?.code ?? 'OD'
                )
              }
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full border border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              title={t('map.refreshFeeds')}
              aria-label={t('map.refreshFeeds')}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Accessible Keyboard State Selector + Filter Pills */}
        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
            {REGION_FILTERS.map((f) => {
              const active = activeFilter === f.id;
              const filterLabel =
                f.id === 'all'
                  ? t('map.filterAll')
                  : f.id === 'AS'
                    ? t('map.filterAssam')
                    : f.id === 'BR'
                      ? t('map.filterBihar')
                      : f.id === 'OD'
                        ? t('map.filterOdisha')
                        : f.id === 'KL'
                          ? t('map.filterKerala')
                          : t('map.filterQuake');
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => handleFilterClick(f)}
                  className={`relative flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active ? 'text-[#0F172A]' : 'border border-slate-600/80 bg-slate-800/70 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="mapFilterPill"
                      transition={CIVIC_SPRING}
                      className="absolute inset-0 rounded-full bg-white"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: f.dot }} aria-hidden="true" />
                  <span className="relative z-10">{filterLabel}</span>
                </button>
              );
            })}
          </div>

          <label className="sr-only" htmlFor="state-quick-select">Select any Indian state or union territory</label>
          <select
            id="state-quick-select"
            value={selectedCode ?? ''}
            onChange={(e) => {
              const code = e.target.value || null;
              if (!code) handleResetView();
              else {
                setSelectedCode(code);
                const m = REGION_FILTERS.find((f) => f.code === code);
                setActiveFilter(m ? m.id : 'all');
              }
            }}
            className="min-h-[34px] rounded-full border border-slate-600 bg-slate-800 px-3 text-xs font-medium text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 sm:max-w-[155px]"
          >
            <option value="">{t('map.selectState')}</option>
            {features.map((f) => (
              <option key={f.code} value={f.code}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Map Stage */}
      <div className={`relative h-[430px] w-full overflow-hidden sm:h-[475px] ${oledMode ? 'bg-[#000000]' : 'bg-[#F8FAFC]'}`}>
        {!motionPaused && (
          <div className="pointer-events-none absolute inset-0 z-[5] overflow-hidden opacity-[0.09]" aria-hidden="true">
            <div
              className="absolute top-1/2 left-1/2 h-[145%] w-[145%] -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{
                background: 'conic-gradient(from 0deg, transparent 0deg, transparent 318deg, rgba(15,118,110,0.95) 356deg, transparent 360deg)',
                animation: 'civicRadarSpin 9.5s linear infinite',
              }}
            />
          </div>
        )}

        {lowBattery2D ? (
          /* Lightweight Interactive SVG India Map (Zero WebGL — All 36 States/UTs Clickable) */
          <svg
            viewBox="0 0 400 430"
            className="h-full w-full p-2"
            role="img"
            aria-label="Interactive 2D SVG map of India with all 36 states and union territories"
          >
            {features.map((feat) => {
              const st = statusByCode.get(feat.code) ?? 'Safe';
              const active = selectedCode === feat.code;
              const d = feat.polygon
                .map(([lon, lat], idx) => {
                  const [px, py] = projectToSvg(lon, lat);
                  return `${idx === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
                })
                .join(' ') + ' Z';
              const fill = active
                ? '#0F766E'
                : st === 'Alert'
                  ? '#FCA5A5'
                  : st === 'Watch'
                    ? '#FDE68A'
                    : oledMode ? '#1E293B' : '#334155';
              return (
                <path
                  key={feat.code}
                  d={d}
                  fill={fill}
                  stroke={oledMode ? '#000000' : '#FFFFFF'}
                  strokeWidth={active ? 1.8 : 0.9}
                  className="cursor-pointer transition-colors hover:opacity-85 focus:outline-none"
                  tabIndex={0}
                  role="button"
                  aria-label={`${feat.name}, status ${st}`}
                  onClick={() => setSelectedCode(feat.code)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedCode(feat.code);
                    }
                  }}
                />
              );
            })}

            {showRadar &&
              (radarSnap?.cells ?? [])
                .filter((c) => c.precipMmHr >= 0.2)
                .map((c) => {
                  const frame = RADAR_TIMELINE_FRAMES[radarFrameIdx] ?? RADAR_TIMELINE_FRAMES[3];
                  const shift = (frame.offsetMin / 60) * 18;
                  const [px, py] = projectToSvg(c.lon, c.lat);
                  const [r, g, b] = precipColorRgba(c.precipMmHr);
                  const rad = Math.min(34, 10 + c.precipMmHr * 1.8);
                  return (
                    <circle
                      key={`rain-${c.slug}`}
                      cx={px + (radarSnap?.driftVecX ?? 0.7) * shift}
                      cy={py + (radarSnap?.driftVecZ ?? -0.7) * shift}
                      r={rad}
                      fill={`rgba(${r},${g},${b},${(0.38 * radarOpacity).toFixed(2)})`}
                      stroke={`rgba(${r},${g},${b},${(0.76 * radarOpacity).toFixed(2)})`}
                      strokeWidth={1}
                    />
                  );
                })}

            {showWind &&
              (radarSnap?.cells ?? []).map((c) => {
                const [px, py] = projectToSvg(c.lon, c.lat);
                const { fx, fz } = windDirToWorldFlow(c.windDirDeg);
                const len = Math.min(24, 10 + c.windKmh * 0.32);
                const ex = px + fx * len;
                const ey = py + fz * len;
                const hx = ex - fx * 5 - fz * 3.5;
                const hy = ey - fz * 5 + fx * 3.5;
                const hx2 = ex - fx * 5 + fz * 3.5;
                const hy2 = ey - fz * 5 - fx * 3.5;
                const hex = `#${windSpeedColorHex(c.windKmh, oledMode).toString(16).padStart(6, '0')}`;
                return (
                  <g key={`wind-${c.slug}`} opacity={radarOpacity}>
                    <line x1={px} y1={py} x2={ex} y2={ey} stroke={hex} strokeWidth={1.8} strokeLinecap="round" />
                    <polyline
                      points={`${hx.toFixed(1)},${hy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)} ${hx2.toFixed(1)},${hy2.toFixed(1)}`}
                      fill="none"
                      stroke={hex}
                      strokeWidth={1.6}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                );
              })}

            {camps.map((c) => {
              const [cx, cy] = projectToSvg(c.lon, c.lat);
              const sub = isCampSubmergedAtLevel(c.lat, c.lon, floodLevel);
              const target = safeRoute?.assigned_camp?.camp_id === c.camp_id;
              return (
                <circle
                  key={c.camp_id}
                  cx={cx}
                  cy={cy}
                  r={target ? 6 : 4}
                  fill={sub ? '#DC2626' : '#10B981'}
                  stroke="#FFFFFF"
                  strokeWidth={target ? 2 : 1.2}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  aria-label={`Route to ${c.name}`}
                  onClick={() => {
                    const orig = sosPin ?? userLocation ?? { lat: 20.2961, lon: 85.8245 };
                    onSelectTargetCamp?.(c.camp_id);
                    onRouteFromCoords(orig.lat, orig.lon, c.camp_id);
                    setSelectedCode(null);
                    setRoutePanelOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      const orig = sosPin ?? userLocation ?? { lat: 20.2961, lon: 85.8245 };
                      onSelectTargetCamp?.(c.camp_id);
                      onRouteFromCoords(orig.lat, orig.lon, c.camp_id);
                      setSelectedCode(null);
                      setRoutePanelOpen(true);
                    }
                  }}
                />
              );
            })}

            {liveSosTickets
              .filter((tk) => tk.status !== 'safe')
              .map((tk) => {
                const [px, py] = projectToSvg(tk.lon, tk.lat);
                return <circle key={tk.id} cx={px} cy={py} r={5} fill="#DC2626" stroke="#FFFFFF" strokeWidth={1.5} />;
              })}

            {sosPin && (() => {
              const [sx, sy] = projectToSvg(sosPin.lon, sosPin.lat);
              return <circle cx={sx} cy={sy} r={5.5} fill="#EA580C" stroke="#FFFFFF" strokeWidth={1.5} />;
            })()}

            {safeRoute && safeRoute.waypoints.length >= 2 && (
              <polyline
                fill="none"
                stroke="#10B981"
                strokeWidth={3}
                strokeDasharray="6 4"
                points={safeRoute.waypoints.map((w) => projectToSvg(w.lon, w.lat).join(',')).join(' ')}
              />
            )}
          </svg>
        ) : (
          <div ref={mountRef} className="h-full w-full" aria-label="Interactive 3D India map covering all 28 states and 8 union territories" />
        )}

        {/* Top-right Radar, Route Mode, Zoom +, -, Reset & 3D/2D Controls */}
        <div className="absolute top-3 right-3 z-10 flex flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            aria-pressed={showRadar}
            onClick={() => setShowRadar((v) => !v)}
            className={`flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold transition-colors ${
              showRadar
                ? 'border-[#0284C7] bg-[#0284C7] text-white'
                : oledMode
                  ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#38BDF8] hover:border-[#38BDF8]'
                  : 'civic-shadow border-[#E5E7EB] bg-white text-[#0284C7] hover:border-[#0284C7]'
            }`}
            title="Toggle animated rain radar and precipitation intensity layer"
          >
            <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Radar</span>
          </button>

          <button
            type="button"
            aria-pressed={showWind}
            onClick={() => setShowWind((v) => !v)}
            className={`flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold transition-colors ${
              showWind
                ? 'border-[#0F766E] bg-[#0F766E] text-white'
                : oledMode
                  ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#2DD4BF] hover:border-[#2DD4BF]'
                  : 'civic-shadow border-[#E5E7EB] bg-white text-[#0F766E] hover:border-[#0F766E]'
            }`}
            title="Toggle live animated wind vector streamlines"
          >
            <Wind className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Wind</span>
          </button>

          {!lowBattery2D && (
            <button
              type="button"
              aria-pressed={routePickMode}
              onClick={() => {
                setRoutePickMode((v) => !v);
                setSelectedCode(null);
              }}
              className={`flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold transition-colors ${
                routePickMode
                  ? 'border-[#EA580C] bg-[#EA580C] text-white'
                  : oledMode
                    ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#10B981] hover:border-[#10B981]'
                    : 'civic-shadow border-[#E5E7EB] bg-white text-[#0F766E] hover:border-[#0F766E]'
              }`}
              title="Tap anywhere on India to set evacuation start pin"
            >
              <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{routePickMode ? 'Tap Map…' : 'Set Origin'}</span>
            </button>
          )}

          {!lowBattery2D && (
            <div className={`flex items-center overflow-hidden rounded-full border ${oledMode ? 'border-[#1E1E22] bg-[#0B0B0D]' : 'civic-shadow border-[#E5E7EB] bg-white'}`}>
              <button
                type="button"
                onClick={() => handleZoom(0.8)}
                className="flex min-h-[36px] min-w-[36px] items-center justify-center hover:bg-slate-100/20"
                aria-label="Zoom in map"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleZoom(1.25)}
                className="flex min-h-[36px] min-w-[36px] items-center justify-center hover:bg-slate-100/20"
                aria-label="Zoom out map"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {isZoomed && !lowBattery2D && (
            <button
              type="button"
              onClick={handleResetView}
              className={`flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium ${oledMode ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]' : 'civic-shadow border-[#E5E7EB] bg-white text-[#0F172A]'}`}
            >
              <RotateCcw className="h-3 w-3" />
              {locale.ui.resetView}
            </button>
          )}

          <button
            type="button"
            aria-pressed={lowBattery2D}
            onClick={onToggle2D}
            className={`min-h-[36px] rounded-full border px-2.5 text-[11px] font-bold ${
              lowBattery2D
                ? 'border-[#0F766E] bg-[#0F766E] text-white'
                : oledMode ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]' : 'civic-shadow border-[#E5E7EB] bg-white text-[#0F172A]'
            }`}
          >
            {lowBattery2D ? '2D SVG' : '3D / 2D'}
          </button>
        </div>

        {/* Route Pick Mode Banner / Hover Pills */}
        <AnimatePresence>
          {routePickMode && !lowBattery2D && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="pointer-events-none absolute top-3 left-3 z-10 rounded-full border border-[#EA580C] bg-[#EA580C] px-3 py-1 text-xs font-semibold text-white"
            >
              Click any point on India to plot safe route
            </motion.div>
          )}
          {!routePickMode && hoveredCamp && !lowBattery2D && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className={`pointer-events-none absolute top-3 left-3 z-10 rounded-full border px-3 py-1 text-xs font-medium ${oledMode ? 'border-[#10B981]/50 bg-[#0B0B0D] text-[#F5F5F7]' : 'civic-shadow border-emerald-200 bg-white text-[#0F172A]'}`}
            >
              <span className="font-bold text-[#0F766E]">Camp:</span> {hoveredCamp.name}
              <span className="ml-1.5 font-mono text-[11px] opacity-80">
                · {Math.max(0, hoveredCamp.capacity - hoveredCamp.current_occupancy)} open · Click to route
              </span>
            </motion.div>
          )}
          {!routePickMode && !hoveredCamp && hoveredFeature && !selectedFeature && !lowBattery2D && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className={`pointer-events-none absolute top-3 left-3 z-10 rounded-full border px-3 py-1 text-xs font-medium ${oledMode ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]' : 'civic-shadow border-[#E5E7EB] bg-white text-[#0F172A]'}`}
            >
              {hoveredFeature.name}
              <span className="ml-1.5 font-semibold text-[#0F766E]">
                · {(statusByCode.get(hoveredFeature.code) === 'Alert' ? t('map.statusAlert') : statusByCode.get(hoveredFeature.code) === 'Watch' ? t('map.statusWatch') : t('map.statusSafe'))}
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Interactive Evacuation Routing Overlay Card */}
        <AnimatePresence>
          {(safeRoute || routeLoading || routeError) && !selectedFeature && (
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={CIVIC_SPRING}
              className={`absolute right-3 bottom-3 left-3 z-20 rounded-2xl border p-3 sm:max-w-[390px] ${
                oledMode ? 'border-[#10B981]/50 bg-[#0B0B0D] text-[#F5F5F7]' : 'civic-shadow-lg border-emerald-200 bg-white text-[#0F172A]'
              }`}
              role="region"
              aria-label="Interactive evacuation routing overlay"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#0F766E]">
                    <Route className="h-3.5 w-3.5 shrink-0" />
                    {routeLoading
                      ? 'Calculating Safe Path…'
                      : routeError
                        ? 'Route Alert'
                        : 'Safe Evacuation Path Active'}
                  </div>
                  {safeRoute && !routeLoading && (
                    <div className="mt-0.5 truncate text-sm font-bold leading-tight">
                      {safeRoute.assigned_camp.name}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setRoutePanelOpen((v) => !v)}
                    className="rounded-full p-1 hover:bg-slate-200/30"
                    aria-label={routePanelOpen ? 'Collapse route details' : 'Expand route details'}
                  >
                    {routePanelOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                  </button>
                  {onClearRoute && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTargetCamp?.(null);
                        onClearRoute();
                      }}
                      className="rounded-full p-1 hover:bg-slate-200/30"
                      aria-label={t('map.clearRoute')}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {routeError && (
                <div className="mt-2 flex items-start gap-1.5 rounded-xl border border-red-300 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-[#DC2626]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{routeError}</span>
                </div>
              )}

              {routePanelOpen && safeRoute && !routeLoading && (
                <div className="mt-2.5 space-y-2.5">
                  {/* Compact Route Metrics */}
                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px] tabular-nums">
                    <div className={`rounded-xl px-2 py-1.5 ${oledMode ? 'bg-black' : 'bg-[#F4F6F8]'}`}>
                      <div className="font-sans text-[9px] font-semibold uppercase opacity-60">Dist / ETA</div>
                      <div className="font-bold">{safeRoute.distance_km} km</div>
                      <div className="text-[10px] text-[#0F766E]">~{safeRoute.estimated_eta_min} min</div>
                    </div>
                    <div className={`rounded-xl px-2 py-1.5 ${oledMode ? 'bg-black' : 'bg-[#F4F6F8]'}`}>
                      <div className="font-sans text-[9px] font-semibold uppercase opacity-60">Risk / Safe</div>
                      <div className={`font-bold ${safeRoute.risk_score > 60 ? 'text-[#EA580C]' : 'text-[#0F766E]'}`}>
                        {safeRoute.risk_score}/100
                      </div>
                      <div className="text-[10px] opacity-75">{safeRoute.avoided_hazards} avoided</div>
                    </div>
                    <div className={`rounded-xl px-2 py-1.5 ${oledMode ? 'bg-black' : 'bg-[#F4F6F8]'}`}>
                      <div className="font-sans text-[9px] font-semibold uppercase opacity-60">Open Beds</div>
                      <div className="font-bold text-[#0F766E]">
                        {safeRoute.assigned_camp.available_slots.toLocaleString('en-IN')}
                      </div>
                      <div className="text-[10px] opacity-75">
                        {safeRoute.submerged_camps_skipped > 0
                          ? `${safeRoute.submerged_camps_skipped} flooded`
                          : 'Clear'}
                      </div>
                    </div>
                  </div>

                  {/* Destination Relief Camp Switcher */}
                  <label className="block">
                    <span className="sr-only">Choose target relief camp</span>
                    <select
                      value={targetCampId ?? ''}
                      onChange={(e) => {
                        const val = e.target.value ? Number(e.target.value) : null;
                        onSelectTargetCamp?.(val);
                        const orig = sosPin ?? safeRoute.origin ?? userLocation ?? { lat: 20.2961, lon: 85.8245 };
                        onRouteFromCoords(orig.lat, orig.lon, val);
                      }}
                      className={`min-h-[34px] w-full rounded-xl border px-2.5 text-[11px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                        oledMode ? 'border-[#1E1E22] bg-black text-[#F5F5F7]' : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#0F172A]'
                      }`}
                    >
                      <option value="">Nearest Open Safe Camp (Auto)</option>
                      {camps.map((c) => {
                        const sub = isCampSubmergedAtLevel(c.lat, c.lon, floodLevel);
                        const beds = Math.max(0, c.capacity - c.current_occupancy);
                        return (
                          <option key={c.camp_id} value={c.camp_id}>
                            {c.name} ({beds} free{sub ? ' • Flooded' : ''})
                          </option>
                        );
                      })}
                    </select>
                  </label>

                  {/* Interactive Flood Water Level Slider */}
                  {onFloodLevelChange && (
                    <label className="flex items-center gap-2 text-[11px] font-medium">
                      <Droplets className={`h-3.5 w-3.5 shrink-0 ${floodLevel > 0.1 ? 'text-[#0EA5E9]' : 'opacity-50'}`} />
                      <span className="shrink-0 opacity-80">Flood</span>
                      <input
                        type="range"
                        min="0"
                        max="12"
                        step="0.5"
                        value={floodLevel}
                        onChange={(e) => onFloodLevelChange(Number(e.target.value))}
                        className="flex-1 accent-[#0F766E]"
                        aria-label="Simulate flood water level in meters"
                      />
                      <span className="w-9 text-right font-mono font-semibold tabular-nums">
                        {floodLevel.toFixed(1)}m
                      </span>
                    </label>
                  )}

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] font-semibold">
                    <div className="flex items-center gap-2">
                      {osmDirectionsUrl && (
                        <a
                          href={osmDirectionsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-full bg-[#E6F4F1] px-2.5 py-1 text-[#065F46] hover:bg-emerald-100"
                        >
                          <ShieldCheck className="h-3 w-3" />
                          {t('map.openMaps')}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {userLocation && (
                        <button
                          type="button"
                          onClick={() => onRouteFromCoords(userLocation.lat, userLocation.lon, targetCampId)}
                          className="inline-flex items-center gap-1 rounded-full border border-current/20 px-2.5 py-1 hover:bg-slate-100/30"
                        >
                          <LocateFixed className="h-3 w-3" />
                          GPS
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const o = safeRoute.origin;
                        onSendSosAtCoords(o.lat, o.lon, safeRoute.assigned_camp.state_name || 'India');
                      }}
                      className="inline-flex items-center gap-1 font-bold text-[#DC2626] hover:underline"
                    >
                      <Radio className="h-3 w-3" />
                      SOS
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bottom-left animated Rain Radar & Wind Vector Overlay Controls */}
        {weatherActive && !selectedFeature && !safeRoute && !routeLoading && !routeError && (
          <WeatherOverlayControls
            oledMode={oledMode}
            showRadar={showRadar}
            showWind={showWind}
            onToggleRadar={() => setShowRadar((v) => !v)}
            onToggleWind={() => setShowWind((v) => !v)}
            radarSnap={radarSnap}
            radarLoading={radarLoading}
            onRefresh={() => void handleRefreshRadar()}
            playing={radarPlaying && !motionPaused}
            onTogglePlay={() => setRadarPlaying((v) => !v)}
            frameIdx={radarFrameIdx}
            onFrameChange={(idx) => {
              setRadarPlaying(false);
              setRadarFrameIdx(idx);
            }}
            opacity={radarOpacity}
            onOpacityChange={setRadarOpacity}
          />
        )}

        {!weatherActive && !selectedFeature && !safeRoute && !routeLoading && !routeError && (
          <div className={`pointer-events-none absolute bottom-3 left-3 z-10 rounded-2xl border px-3.5 py-2 ${oledMode ? 'border-[#1E1E22] bg-[#0B0B0D]' : 'civic-shadow border-[#E5E7EB] bg-white/95'}`}>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#0F766E]">
              <Activity className="h-3 w-3" />
              {quakeCount > 0 ? `${quakeCount} Recent Quakes (USGS)` : 'Tap any camp to route'}
            </div>
            <div className={`text-xs font-semibold ${oledMode ? 'text-[#F5F5F7]' : 'text-[#0F172A]'}`}>
              {activeWeather
                ? `${activeWeather.tempC}°C • ${t('map.wind')} ${activeWeather.windKmh} km/h`
                : t('map.badgeGrid')}
            </div>
          </div>
        )}

        {/* Slide-Up State Drawer with Live Open-Meteo Weather, Share, Route & SOS */}
        <AnimatePresence>
          {selectedFeature && (
            <motion.div
              key={selectedFeature.code}
              initial={{ opacity: 0, y: 20, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.985 }}
              transition={CIVIC_SPRING}
              className={`absolute right-3 bottom-3 left-3 z-20 rounded-2xl border p-4 ${oledMode ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]' : 'civic-shadow-lg border-[#E5E7EB] bg-white text-[#0F172A]'}`}
              role="region"
              aria-label={selectedFeature.name}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold leading-snug">{selectedFeature.name}</h3>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        selectedStatus === 'Alert'
                          ? 'bg-red-50 text-[#DC2626]'
                          : selectedStatus === 'Watch'
                            ? 'bg-[#FFF7ED] text-[#EA580C]'
                            : 'bg-[#E6F4F1] text-[#065F46]'
                      }`}
                    >
                      {selectedStatus === 'Alert'
                        ? t('map.statusAlert')
                        : selectedStatus === 'Watch'
                          ? t('map.statusWatch')
                          : t('map.statusSafe')}
                    </span>
                  </div>

                  {stateWeather[selectedFeature.code] && (
                    <div className={`mt-1 flex flex-wrap items-center gap-3 text-[11px] font-medium ${oledMode ? 'text-[#8E8E93]' : 'text-[#475569]'}`}>
                      <span className="inline-flex items-center gap-1">
                        <Thermometer className="h-3 w-3 text-[#EA580C]" aria-hidden="true" />
                        {t('map.temp')}: {stateWeather[selectedFeature.code].tempC}°C
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <CloudRain className="h-3 w-3 text-[#0EA5E9]" aria-hidden="true" />
                        {t('map.rain')}: {stateWeather[selectedFeature.code].rainMm} mm
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Wind className="h-3 w-3 text-[#0F766E]" aria-hidden="true" />
                        {t('map.wind')}: {stateWeather[selectedFeature.code].windKmh} km/h
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleShareState(selectedFeature)}
                    className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full border border-current/15 hover:bg-slate-100/20"
                    aria-label={t('map.shareStatus')}
                  >
                    <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={handleResetView}
                    className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full border border-current/15 hover:bg-slate-100/20"
                    aria-label={t('a11y.closeDialog')}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className={`mt-3 grid grid-cols-1 gap-2 border-t pt-2.5 text-xs sm:grid-cols-2 ${oledMode ? 'border-[#1E1E22]' : 'border-[#E5E7EB]'}`}>
                <div>
                  <div className={oledMode ? 'text-[#8E8E93]' : 'text-[#475569]'}>{t('map.helplineLabel')}</div>
                  <div className="mt-0.5 flex items-center gap-2 font-mono font-semibold">
                    <a href="tel:112" className="inline-flex items-center gap-1 text-[#2563EB] hover:underline">
                      <Phone className="h-3 w-3" /> 112
                    </a>
                    <span className="opacity-30">•</span>
                    <a href={`tel:${selectedFeature.helpline}`} className="text-[#0F766E] hover:underline">
                      {selectedFeature.helpline}
                    </a>
                  </div>
                </div>
                <div>
                  <div className={oledMode ? 'text-[#8E8E93]' : 'text-[#475569]'}>Nearest Open Shelter</div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="truncate font-medium">
                      {nearestOpenCamp ? `${nearestOpenCamp.camp.name} (${nearestOpenCamp.distanceKm} km)` : 'Check shelter list'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTargetCamp?.(null);
                        onRouteFromCoords(selectedFeature.center[0], selectedFeature.center[1], null);
                        setRoutePanelOpen(true);
                        setSelectedCode(null);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 font-bold text-[#0F766E] hover:underline"
                    >
                      <Navigation className="h-3 w-3" /> Plot Route
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSendSosAtCoords(selectedFeature.center[0], selectedFeature.center[1], selectedFeature.name)}
                className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#DC2626] text-xs font-semibold text-white hover:bg-red-700"
              >
                <Radio className="h-4 w-4" />
                {locale.ui.sendSosHere}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
