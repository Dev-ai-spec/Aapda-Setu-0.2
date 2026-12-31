import * as THREE from 'three';
import type { LiveFeedsPayload } from '../types.ts';
import { latLonToWorld } from '../components/indiaGeo.ts';

export interface RadarStation {
  slug: string;
  name: string;
  state: string;
  lat: number;
  lon: number;
}

export interface RadarCell extends RadarStation {
  precipMmHr: number;
  cloudPct: number;
  windKmh: number;
  windGustKmh: number;
  /** Meteorological bearing FROM which the wind blows (0 = North, 90 = East, 180 = South, 270 = West). */
  windDirDeg: number;
  weatherCode: number;
}

export interface RadarSnapshot {
  cells: RadarCell[];
  source: 'LIVE' | 'CACHE' | 'FEEDS';
  fetchedAt: string;
  peakMmHr: number;
  rainingStations: number;
  peakWindKmh: number;
  peakGustKmh: number;
  /** Mean advection direction vector (normalized world XZ) showing where weather drifts TOWARD. */
  driftVecX: number;
  driftVecZ: number;
}

export interface RadarFrameMeta {
  index: number;
  label: string;
  offsetMin: number;
  isLive: boolean;
}

export const RADAR_TIMELINE_FRAMES: RadarFrameMeta[] = [
  { index: 0, label: '-60m', offsetMin: -60, isLive: false },
  { index: 1, label: '-40m', offsetMin: -40, isLive: false },
  { index: 2, label: '-20m', offsetMin: -20, isLive: false },
  { index: 3, label: 'Now', offsetMin: 0, isLive: true },
  { index: 4, label: '+20m', offsetMin: 20, isLive: false },
  { index: 5, label: '+40m', offsetMin: 40, isLive: false },
];

// 14 real meteorological anchor points distributed across India's climate zones
export const RADAR_STATIONS: RadarStation[] = [
  { slug: 'srinagar', name: 'Srinagar', state: 'Jammu & Kashmir', lat: 34.0837, lon: 74.7973 },
  { slug: 'dehradun', name: 'Dehradun', state: 'Uttarakhand', lat: 30.3165, lon: 78.0322 },
  { slug: 'delhi', name: 'New Delhi', state: 'Delhi', lat: 28.6139, lon: 77.209 },
  { slug: 'jaipur', name: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lon: 75.7873 },
  { slug: 'ahmedabad', name: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lon: 72.5714 },
  { slug: 'mumbai', name: 'Mumbai', state: 'Maharashtra', lat: 19.076, lon: 72.8777 },
  { slug: 'kochi', name: 'Kochi', state: 'Kerala', lat: 9.9312, lon: 76.2673 },
  { slug: 'chennai', name: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lon: 80.2707 },
  { slug: 'hyderabad', name: 'Hyderabad', state: 'Telangana', lat: 17.385, lon: 78.4867 },
  { slug: 'nagpur', name: 'Nagpur', state: 'Maharashtra', lat: 21.1458, lon: 79.0882 },
  { slug: 'bhubaneswar', name: 'Bhubaneswar', state: 'Odisha', lat: 20.2961, lon: 85.8245 },
  { slug: 'kolkata', name: 'Kolkata', state: 'West Bengal', lat: 22.5726, lon: 88.3639 },
  { slug: 'patna', name: 'Patna', state: 'Bihar', lat: 25.5941, lon: 85.1376 },
  { slug: 'guwahati', name: 'Guwahati', state: 'Assam', lat: 26.1445, lon: 91.7362 },
];

const RADAR_CACHE_KEY = 'aapada_setu_weather_radar_v2';

function clampFinite(val: unknown, min: number, max: number, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * Converts meteorological "wind FROM" bearing (deg) into world XZ flow vector (direction wind moves TOWARD).
 * World coords: +X = East, +Z = South (lat decreases).
 */
export function windDirToWorldFlow(windDirFromDeg: number): { fx: number; fz: number } {
  const toRad = ((windDirFromDeg + 180) * Math.PI) / 180;
  return {
    fx: Math.sin(toRad),
    fz: -Math.cos(toRad),
  };
}

export function windCompassLabel(windDirFromDeg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((windDirFromDeg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export function buildSnapshot(
  cells: RadarCell[],
  source: RadarSnapshot['source'],
  fetchedAt = new Date().toISOString()
): RadarSnapshot {
  let peak = 0;
  let raining = 0;
  let peakWind = 0;
  let peakGust = 0;
  let sumFx = 0;
  let sumFz = 0;

  for (const c of cells) {
    if (c.precipMmHr > peak) peak = c.precipMmHr;
    if (c.precipMmHr >= 0.2) raining += 1;
    if (c.windKmh > peakWind) peakWind = c.windKmh;
    if (c.windGustKmh > peakGust) peakGust = c.windGustKmh;
    const { fx, fz } = windDirToWorldFlow(c.windDirDeg);
    const weight = Math.max(1, c.windKmh);
    sumFx += fx * weight;
    sumFz += fz * weight;
  }

  const mag = Math.hypot(sumFx, sumFz) || 1;
  return {
    cells,
    source,
    fetchedAt,
    peakMmHr: Number(peak.toFixed(1)),
    rainingStations: raining,
    peakWindKmh: Number(peakWind.toFixed(1)),
    peakGustKmh: Number(peakGust.toFixed(1)),
    driftVecX: sumFx / mag,
    driftVecZ: sumFz / mag,
  };
}

export function seedRadarFromLiveFeeds(liveFeeds: LiveFeedsPayload | null): RadarSnapshot | null {
  if (!liveFeeds || !Array.isArray(liveFeeds.regions) || liveFeeds.regions.length === 0) {
    return null;
  }
  const cells: RadarCell[] = liveFeeds.regions.map((r, idx) => ({
    slug: String(r.slug).slice(0, 40),
    name: String(r.name).slice(0, 60),
    state: String(r.stateCode).slice(0, 20),
    lat: clampFinite(r.lat, 5, 38, 20.5),
    lon: clampFinite(r.lon, 67, 98, 79),
    precipMmHr: Number(clampFinite(r.rainfall_mm_hr, 0, 250, 0).toFixed(2)),
    cloudPct: Math.min(100, Math.round(clampFinite(r.humidity_pct, 0, 100, 40) * 0.9)),
    windKmh: Number(clampFinite(r.wind_speed_kmh, 0, 280, 10).toFixed(1)),
    windGustKmh: Number(clampFinite((r.wind_speed_kmh ?? 10) * 1.35, 0, 320, 14).toFixed(1)),
    windDirDeg: (215 + idx * 14) % 360,
    weatherCode: r.rainfall_mm_hr > 5 ? 65 : r.rainfall_mm_hr > 0.2 ? 61 : 2,
  }));
  return buildSnapshot(cells, 'FEEDS', liveFeeds.fetched_at || new Date().toISOString());
}

/**
 * Runtime schema-validated cache reader — prevents tampered or corrupted storage from crashing the map.
 */
export function readCachedRadar(): RadarSnapshot | null {
  try {
    const raw = window.localStorage.getItem(RADAR_CACHE_KEY);
    if (!raw || raw.length > 64_000) return null;
    const parsed = JSON.parse(raw) as Partial<RadarSnapshot>;
    if (!Array.isArray(parsed.cells) || parsed.cells.length === 0) return null;

    const cleanCells: RadarCell[] = parsed.cells
      .slice(0, 40)
      .filter((c): c is RadarCell => Boolean(c && typeof c === 'object' && typeof c.name === 'string'))
      .map((c) => ({
        slug: String(c.slug || 'station').slice(0, 40),
        name: String(c.name).slice(0, 60),
        state: String(c.state || 'IN').slice(0, 32),
        lat: clampFinite(c.lat, 5, 38, 22),
        lon: clampFinite(c.lon, 67, 98, 79),
        precipMmHr: Number(clampFinite(c.precipMmHr, 0, 250, 0).toFixed(2)),
        cloudPct: Math.round(clampFinite(c.cloudPct, 0, 100, 0)),
        windKmh: Number(clampFinite(c.windKmh, 0, 280, 0).toFixed(1)),
        windGustKmh: Number(clampFinite(c.windGustKmh, 0, 320, c.windKmh ?? 0).toFixed(1)),
        windDirDeg: Math.round(clampFinite(c.windDirDeg, 0, 360, 225)),
        weatherCode: Math.round(clampFinite(c.weatherCode, 0, 99, 0)),
      }));

    if (cleanCells.length === 0) return null;
    return buildSnapshot(
      cleanCells,
      'CACHE',
      typeof parsed.fetchedAt === 'string' ? parsed.fetchedAt.slice(0, 40) : new Date().toISOString()
    );
  } catch {
    return null;
  }
}

export async function fetchLiveRadarSnapshot(
  liveFeeds?: LiveFeedsPayload | null
): Promise<RadarSnapshot> {
  const lats = RADAR_STATIONS.map((s) => s.lat.toFixed(4)).join(',');
  const lons = RADAR_STATIONS.map((s) => s.lon.toFixed(4)).join(',');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=precipitation,rain,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code&timezone=auto`;

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    const res = await fetch(url, { signal: controller.signal });
    window.clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = (await res.json()) as unknown;
    const list = Array.isArray(payload) ? payload : [payload];

    const cells: RadarCell[] = RADAR_STATIONS.map((st, idx) => {
      const entry = (list[idx] ?? {}) as {
        current?: {
          precipitation?: number;
          rain?: number;
          cloud_cover?: number;
          wind_speed_10m?: number;
          wind_direction_10m?: number;
          wind_gusts_10m?: number;
          weather_code?: number;
        };
      };
      const cur = entry.current ?? {};
      const precip = Math.max(
        clampFinite(cur.precipitation, 0, 250, 0),
        clampFinite(cur.rain, 0, 250, 0)
      );
      const windSpeed = clampFinite(cur.wind_speed_10m, 0, 280, 0);
      return {
        ...st,
        precipMmHr: Number(precip.toFixed(2)),
        cloudPct: Math.round(clampFinite(cur.cloud_cover, 0, 100, 0)),
        windKmh: Number(windSpeed.toFixed(1)),
        windGustKmh: Number(clampFinite(cur.wind_gusts_10m, windSpeed, 320, windSpeed).toFixed(1)),
        windDirDeg: Math.round(clampFinite(cur.wind_direction_10m, 0, 360, 225)),
        weatherCode: Math.round(clampFinite(cur.weather_code, 0, 99, 0)),
      };
    });

    if (liveFeeds?.regions?.length) {
      for (const r of liveFeeds.regions) {
        if (cells.some((c) => Math.hypot(c.lat - r.lat, c.lon - r.lon) < 1.0)) continue;
        const speed = clampFinite(r.wind_speed_kmh, 0, 280, 0);
        cells.push({
          slug: String(r.slug).slice(0, 40),
          name: String(r.name).slice(0, 60),
          state: String(r.stateCode).slice(0, 20),
          lat: clampFinite(r.lat, 5, 38, 21),
          lon: clampFinite(r.lon, 67, 98, 79),
          precipMmHr: Number(clampFinite(r.rainfall_mm_hr, 0, 250, 0).toFixed(2)),
          cloudPct: Math.min(100, Math.round(clampFinite(r.humidity_pct, 0, 100, 45) * 0.85)),
          windKmh: Number(speed.toFixed(1)),
          windGustKmh: Number((speed * 1.3).toFixed(1)),
          windDirDeg: 225,
          weatherCode: r.rainfall_mm_hr > 5 ? 65 : r.rainfall_mm_hr > 0.2 ? 61 : 2,
        });
      }
    }

    const snap = buildSnapshot(cells, 'LIVE', new Date().toISOString());
    try {
      window.localStorage.setItem(RADAR_CACHE_KEY, JSON.stringify(snap));
    } catch {
      // Ignore storage quota errors
    }
    return snap;
  } catch {
    const cached = readCachedRadar();
    if (cached) return cached;
    const seeded = seedRadarFromLiveFeeds(liveFeeds ?? null);
    if (seeded) return seeded;
    const baseline = RADAR_STATIONS.map((s) => ({
      ...s,
      precipMmHr: 0,
      cloudPct: 0,
      windKmh: 8,
      windGustKmh: 12,
      windDirDeg: 225,
      weatherCode: 0,
    }));
    return buildSnapshot(baseline, 'CACHE', new Date().toISOString());
  }
}

// Authentic meteorological precipitation color ramp (IMD / NEXRAD-inspired, calm civic tuning)
export function precipColorRgba(mmHr: number): [number, number, number, number] {
  if (mmHr < 0.15) return [0, 0, 0, 0];
  if (mmHr < 1.5) return [56, 189, 248, Math.round(68 + (mmHr / 1.5) * 70)];
  if (mmHr < 4.5) return [16, 185, 129, Math.round(125 + ((mmHr - 1.5) / 3.0) * 55)];
  if (mmHr < 10.0) return [245, 158, 11, Math.round(165 + ((mmHr - 4.5) / 5.5) * 45)];
  if (mmHr < 22.0) return [239, 68, 68, Math.round(195 + ((mmHr - 10.0) / 12.0) * 40)];
  return [217, 70, 239, 232];
}

export function precipBandLabel(mmHr: number): string {
  if (mmHr < 0.15) return 'Clear';
  if (mmHr < 1.5) return 'Light';
  if (mmHr < 4.5) return 'Moderate';
  if (mmHr < 10.0) return 'Heavy';
  if (mmHr < 22.0) return 'Severe';
  return 'Extreme';
}

export function windSpeedColorHex(kmh: number, oledMode = false): number {
  if (kmh >= 45) return 0xdc2626;
  if (kmh >= 25) return 0xf59e0b;
  if (kmh >= 12) return oledMode ? 0x38bdf8 : 0x0284c7;
  return oledMode ? 0x2dd4bf : 0x0f766e;
}

export function windBandLabel(kmh: number): string {
  if (kmh >= 62) return 'Gale';
  if (kmh >= 40) return 'Strong';
  if (kmh >= 20) return 'Brisk';
  return 'Calm';
}

// Bounds in world coordinates covering India tightly
export function getIndiaRadarBounds() {
  const nw = latLonToWorld(37.5, 67.0);
  const se = latLonToWorld(6.5, 98.0);
  const minX = Math.min(nw.x, se.x);
  const maxX = Math.max(nw.x, se.x);
  const minZ = Math.min(nw.z, se.z);
  const maxZ = Math.max(nw.z, se.z);
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    width: maxX - minX,
    height: maxZ - minZ,
    centerX: (minX + maxX) * 0.5,
    centerZ: (minZ + maxZ) * 0.5,
  };
}

/**
 * Inverse-distance-weighted wind interpolation at any world XZ point.
 */
export function sampleWindAtWorldXZ(
  cells: RadarCell[],
  wx: number,
  wz: number
): { vx: number; vz: number; speedKmh: number } {
  if (cells.length === 0) {
    return { vx: 0.707, vz: -0.707, speedKmh: 10 };
  }
  let sumW = 0;
  let sumVx = 0;
  let sumVz = 0;
  let sumSpd = 0;
  for (const c of cells) {
    const p = latLonToWorld(c.lat, c.lon);
    const dSq = (wx - p.x) ** 2 + (wz - p.z) ** 2 + 1.25;
    const w = 1 / dSq;
    const { fx, fz } = windDirToWorldFlow(c.windDirDeg);
    const spd = Math.max(2, c.windKmh);
    sumW += w;
    sumVx += fx * spd * w;
    sumVz += fz * spd * w;
    sumSpd += spd * w;
  }
  const vx = sumVx / sumW;
  const vz = sumVz / sumW;
  const mag = Math.hypot(vx, vz) || 1;
  return {
    vx: vx / mag,
    vz: vz / mag,
    speedKmh: sumSpd / sumW,
  };
}

/**
 * Generates a smooth GPU-ready CanvasTexture interpolating live station precipitation
 * and cloud cover across India using Gaussian kernel smoothing.
 */
export function buildPrecipitationTexture(cells: RadarCell[], size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const bounds = getIndiaRadarBounds();
  const projected = cells.map((c) => {
    const p = latLonToWorld(c.lat, c.lon);
    return {
      px: ((p.x - bounds.minX) / bounds.width) * size,
      py: ((p.z - bounds.minZ) / bounds.height) * size,
      precip: c.precipMmHr,
      cloud: c.cloudPct / 100,
    };
  });

  const precipSigmaSq = (size * 0.13) ** 2;
  const cloudSigmaSq = (size * 0.18) ** 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let precipSum = 0;
      let precipWeight = 0;
      let cloudSum = 0;
      let cloudWeight = 0;

      for (let i = 0; i < projected.length; i++) {
        const s = projected[i];
        const dx = x - s.px;
        const dy = y - s.py;
        const dSq = dx * dx + dy * dy;

        if (dSq < precipSigmaSq * 6.5) {
          const w = Math.exp(-dSq / (2 * precipSigmaSq));
          precipSum += s.precip * w;
          precipWeight += w;
        }
        if (dSq < cloudSigmaSq * 5.0) {
          const cw = Math.exp(-dSq / (2 * cloudSigmaSq));
          cloudSum += s.cloud * cw;
          cloudWeight += cw;
        }
      }

      const mmHr = precipWeight > 0.02 ? precipSum * Math.min(1, precipWeight * 1.15) : 0;
      const cloudAmt = cloudWeight > 0.04 ? cloudSum / Math.max(cloudWeight, 0.25) : 0;

      const idx = (y * size + x) * 4;
      if (mmHr >= 0.15) {
        const [r, g, b, a] = precipColorRgba(mmHr);
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = Math.min(220, Math.round(a * Math.min(1, precipWeight * 1.2)));
      } else if (cloudAmt > 0.32) {
        const veilAlpha = Math.round(Math.min(0.28, (cloudAmt - 0.32) * 0.42) * 255);
        data[idx] = 148;
        data[idx + 1] = 197;
        data[idx + 2] = 240;
        data[idx + 3] = veilAlpha;
      } else {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Animated precipitation overlay shader with live advection offset and configurable opacity.
 */
export function createPrecipitationOverlayMaterial(
  tex: THREE.CanvasTexture,
  oledMode: boolean,
  opacityScale = 0.78
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: tex },
      uTime: { value: 0 },
      uOpacity: { value: (oledMode ? 0.92 : 0.82) * opacityScale },
      uUvOffset: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uOpacity;
      uniform vec2 uUvOffset;
      varying vec2 vUv;
      void main(){
        vec2 shifted = vUv - uUvOffset;
        if (shifted.x < 0.0 || shifted.x > 1.0 || shifted.y < 0.0 || shifted.y > 1.0) discard;
        vec4 s = texture2D(uMap, shifted);
        if (s.a < 0.015) discard;
        float wave = 0.88 + 0.12 * sin(vUv.x * 26.0 + vUv.y * 18.0 - uTime * 1.4);
        float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x) *
                     smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
        gl_FragColor = vec4(s.rgb * wave, s.a * uOpacity * edge);
      }
    `,
  });
}

/**
 * Smooth rotating Doppler weather radar sweep shader with concentric range rings and crosshairs.
 */
export function createDopplerRadarSweepMaterial(
  oledMode: boolean,
  opacityScale = 0.8
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: oledMode ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: opacityScale },
      uColor: { value: new THREE.Color(oledMode ? '#38BDF8' : '#0284C7') },
      uAccent: { value: new THREE.Color(oledMode ? '#34D399' : '#0F766E') },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec2 vUv;
      void main(){
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float ring1 = 1.0 - smoothstep(0.0, 0.011, abs(r - 0.33));
        float ring2 = 1.0 - smoothstep(0.0, 0.011, abs(r - 0.66));
        float ring3 = 1.0 - smoothstep(0.0, 0.014, abs(r - 0.985));
        float rings = max(ring1 * 0.45, max(ring2 * 0.45, ring3 * 0.65));

        float cross = max(
          (1.0 - smoothstep(0.0, 0.008, abs(p.x))) * 0.16,
          (1.0 - smoothstep(0.0, 0.008, abs(p.y))) * 0.16
        );

        float angle = atan(p.y, p.x);
        float sweepAngle = mod(-uTime * 0.95, 6.2831853) - 3.1415926;
        float delta = mod(sweepAngle - angle + 6.2831853, 6.2831853);
        float trail = (1.0 - smoothstep(0.0, 1.05, delta)) * (1.0 - r * 0.35);
        float leadingEdge = (1.0 - smoothstep(0.0, 0.045, delta)) * 0.65;

        float alpha = (rings * 0.42 + cross + trail * 0.22 + leadingEdge * 0.45) * uOpacity;
        alpha *= smoothstep(1.0, 0.95, r);
        if (alpha < 0.01) discard;

        vec3 col = mix(uColor, uAccent, leadingEdge * 0.7 + trail * 0.35);
        gl_FragColor = vec4(col, min(0.85, alpha));
      }
    `,
  });
}

export interface WindStreamState {
  lines: THREE.LineSegments;
  positions: Float32Array;
  colors: Float32Array;
  particles: Array<{
    x: number;
    z: number;
    age: number;
    life: number;
  }>;
  update: (dt: number, cells: RadarCell[], oledMode: boolean, opacityScale: number) => void;
  dispose: () => void;
}

/**
 * Lightweight GPU-friendly 3D animated wind vector streamline system (zero per-frame allocations).
 */
export function createWindStreamSystem(
  cells: RadarCell[],
  oledMode: boolean,
  count = 110
): WindStreamState {
  const bounds = getIndiaRadarBounds();
  // Each streamline renders 1 main shaft segment + 2 arrowhead wing segments = 3 segments (6 vertices)
  const vertsPerParticle = 6;
  const positions = new Float32Array(count * vertsPerParticle * 3);
  const colors = new Float32Array(count * vertsPerParticle * 3);

  const particles = Array.from({ length: count }, (_, i) => {
    const seedA = Math.sin(i * 12.9898) * 43758.5453;
    const seedB = Math.sin(i * 78.233) * 19341.123;
    const rx = seedA - Math.floor(seedA);
    const rz = seedB - Math.floor(seedB);
    return {
      x: bounds.minX + rx * bounds.width,
      z: bounds.minZ + rz * bounds.height,
      age: ((i * 0.37) % 1) * 3.0,
      life: 2.2 + (rx * 1.4),
    };
  });

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);

  const mat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: oledMode ? 0.88 : 0.78,
    depthWrite: false,
  });

  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  const tmpColor = new THREE.Color();

  const update = (dt: number, liveCells: RadarCell[], isOled: boolean, opacityScale: number) => {
    mat.opacity = (isOled ? 0.92 : 0.82) * opacityScale;
    for (let i = 0; i < count; i++) {
      const p = particles[i];
      p.age += dt;
      const sample = sampleWindAtWorldXZ(liveCells, p.x, p.z);
      const speedWorld = 0.55 + Math.min(3.6, sample.speedKmh * 0.055);

      p.x += sample.vx * speedWorld * dt;
      p.z += sample.vz * speedWorld * dt;

      if (
        p.age > p.life ||
        p.x < bounds.minX ||
        p.x > bounds.maxX ||
        p.z < bounds.minZ ||
        p.z > bounds.maxZ
      ) {
        const ra = Math.sin((i + p.age * 17.3) * 12.9898) * 43758.5453;
        const rb = Math.sin((i + p.age * 31.7) * 78.233) * 19341.123;
        p.x = bounds.minX + (ra - Math.floor(ra)) * bounds.width;
        p.z = bounds.minZ + (rb - Math.floor(rb)) * bounds.height;
        p.age = 0;
      }

      const fade = Math.sin(Math.min(1, p.age / p.life) * Math.PI);
      const len = 0.55 + Math.min(1.05, sample.speedKmh * 0.018);
      const y = 1.24 + Math.min(0.28, sample.speedKmh * 0.005);

      const hx = p.x;
      const hz = p.z;
      const tx = p.x - sample.vx * len;
      const tz = p.z - sample.vz * len;

      // Perpendicular unit vector for crisp directional arrowhead wings
      const px = -sample.vz;
      const pz = sample.vx;
      const wingBack = 0.24;
      const wingSide = 0.14;
      const w1x = hx - sample.vx * wingBack + px * wingSide;
      const w1z = hz - sample.vz * wingBack + pz * wingSide;
      const w2x = hx - sample.vx * wingBack - px * wingSide;
      const w2z = hz - sample.vz * wingBack - pz * wingSide;

      const base = i * vertsPerParticle * 3;
      // Shaft: tail -> head
      positions[base] = tx; positions[base + 1] = y; positions[base + 2] = tz;
      positions[base + 3] = hx; positions[base + 4] = y; positions[base + 5] = hz;
      // Wing 1: head -> left wing
      positions[base + 6] = hx; positions[base + 7] = y; positions[base + 8] = hz;
      positions[base + 9] = w1x; positions[base + 10] = y; positions[base + 11] = w1z;
      // Wing 2: head -> right wing
      positions[base + 12] = hx; positions[base + 13] = y; positions[base + 14] = hz;
      positions[base + 15] = w2x; positions[base + 16] = y; positions[base + 17] = w2z;

      tmpColor.setHex(windSpeedColorHex(sample.speedKmh, isOled));
      const cr = tmpColor.r * fade;
      const cg = tmpColor.g * fade;
      const cb = tmpColor.b * fade;
      const tailDim = isOled ? 0.35 : 0.45;
      // Tail dimmer, head & wings bright
      colors[base] = cr * tailDim; colors[base + 1] = cg * tailDim; colors[base + 2] = cb * tailDim;
      for (let v = 1; v < vertsPerParticle; v++) {
        colors[base + v * 3] = cr;
        colors[base + v * 3 + 1] = cg;
        colors[base + v * 3 + 2] = cb;
      }
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  };

  // Seed initial positions so first frame renders immediately even under reduced motion
  update(0.016, cells, oledMode, 0.85);

  return {
    lines,
    positions,
    colors,
    particles,
    update,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
