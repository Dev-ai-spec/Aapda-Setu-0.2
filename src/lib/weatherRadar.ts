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
  weatherCode: number;
}

export interface RadarSnapshot {
  cells: RadarCell[];
  source: 'LIVE' | 'CACHE' | 'FEEDS';
  fetchedAt: string;
  peakMmHr: number;
  rainingStations: number;
}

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

const RADAR_CACHE_KEY = 'aapada_setu_weather_radar_v1';

export function buildSnapshot(
  cells: RadarCell[],
  source: RadarSnapshot['source'],
  fetchedAt = new Date().toISOString()
): RadarSnapshot {
  let peak = 0;
  let raining = 0;
  for (const c of cells) {
    if (c.precipMmHr > peak) peak = c.precipMmHr;
    if (c.precipMmHr >= 0.2) raining += 1;
  }
  return {
    cells,
    source,
    fetchedAt,
    peakMmHr: Number(peak.toFixed(1)),
    rainingStations: raining,
  };
}

export function seedRadarFromLiveFeeds(liveFeeds: LiveFeedsPayload | null): RadarSnapshot | null {
  if (!liveFeeds || !Array.isArray(liveFeeds.regions) || liveFeeds.regions.length === 0) {
    return null;
  }
  const cells: RadarCell[] = liveFeeds.regions.map((r) => ({
    slug: r.slug,
    name: r.name,
    state: r.stateCode,
    lat: r.lat,
    lon: r.lon,
    precipMmHr: Number((r.rainfall_mm_hr ?? 0).toFixed(2)),
    cloudPct: Math.min(100, Math.round((r.humidity_pct ?? 40) * 0.9)),
    windKmh: Number((r.wind_speed_kmh ?? 0).toFixed(1)),
    weatherCode: r.rainfall_mm_hr > 5 ? 65 : r.rainfall_mm_hr > 0.2 ? 61 : 2,
  }));
  return buildSnapshot(cells, 'FEEDS', liveFeeds.fetched_at || new Date().toISOString());
}

export function readCachedRadar(): RadarSnapshot | null {
  try {
    const raw = window.localStorage.getItem(RADAR_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RadarSnapshot;
    if (!Array.isArray(parsed.cells) || parsed.cells.length === 0) return null;
    return { ...parsed, source: 'CACHE' };
  } catch {
    return null;
  }
}

export async function fetchLiveRadarSnapshot(
  liveFeeds?: LiveFeedsPayload | null
): Promise<RadarSnapshot> {
  const lats = RADAR_STATIONS.map((s) => s.lat.toFixed(4)).join(',');
  const lons = RADAR_STATIONS.map((s) => s.lon.toFixed(4)).join(',');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=precipitation,rain,cloud_cover,wind_speed_10m,weather_code&timezone=auto`;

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
          weather_code?: number;
        };
      };
      const cur = entry.current ?? {};
      const precip = Math.max(cur.precipitation ?? 0, cur.rain ?? 0);
      return {
        ...st,
        precipMmHr: Number(precip.toFixed(2)),
        cloudPct: Math.round(cur.cloud_cover ?? 0),
        windKmh: Number((cur.wind_speed_10m ?? 0).toFixed(1)),
        weatherCode: cur.weather_code ?? 0,
      };
    });

    // Merge extra focus regions from server liveFeeds if present so regional spikes show up too
    if (liveFeeds?.regions?.length) {
      for (const r of liveFeeds.regions) {
        if (cells.some((c) => Math.hypot(c.lat - r.lat, c.lon - r.lon) < 1.0)) continue;
        cells.push({
          slug: r.slug,
          name: r.name,
          state: r.stateCode,
          lat: r.lat,
          lon: r.lon,
          precipMmHr: Number((r.rainfall_mm_hr ?? 0).toFixed(2)),
          cloudPct: Math.min(100, Math.round((r.humidity_pct ?? 45) * 0.85)),
          windKmh: Number((r.wind_speed_kmh ?? 0).toFixed(1)),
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
    // Honest zero-rain baseline when offline with no prior cache
    const baseline = RADAR_STATIONS.map((s) => ({
      ...s,
      precipMmHr: 0,
      cloudPct: 0,
      windKmh: 0,
      weatherCode: 0,
    }));
    return buildSnapshot(baseline, 'CACHE', new Date().toISOString());
  }
}

// Authentic meteorological precipitation color ramp (IMD / NEXRAD-inspired, calm civic tuning)
export function precipColorRgba(mmHr: number): [number, number, number, number] {
  if (mmHr < 0.15) return [0, 0, 0, 0];
  if (mmHr < 1.5) return [56, 189, 248, Math.round(68 + (mmHr / 1.5) * 70)]; // Light cyan drizzle
  if (mmHr < 4.5) return [16, 185, 129, Math.round(125 + ((mmHr - 1.5) / 3.0) * 55)]; // Moderate teal-green
  if (mmHr < 10.0) return [245, 158, 11, Math.round(165 + ((mmHr - 4.5) / 5.5) * 45)]; // Heavy amber
  if (mmHr < 22.0) return [239, 68, 68, Math.round(195 + ((mmHr - 10.0) / 12.0) * 40)]; // Severe crimson
  return [217, 70, 239, 232]; // Extreme cloudburst magenta
}

export function precipBandLabel(mmHr: number): string {
  if (mmHr < 0.15) return 'Clear';
  if (mmHr < 1.5) return 'Light';
  if (mmHr < 4.5) return 'Moderate';
  if (mmHr < 10.0) return 'Heavy';
  if (mmHr < 22.0) return 'Severe';
  return 'Extreme';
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

  // Gaussian kernel radius in pixels (smooth regional precipitation bands)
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
        // Subtle cool meteorological cloud veil where skies are overcast with zero rain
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
 * Animated precipitation overlay shader that subtly drifts cloud/rain shimmer over time.
 */
export function createPrecipitationOverlayMaterial(
  tex: THREE.CanvasTexture,
  oledMode: boolean
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: tex },
      uTime: { value: 0 },
      uOpacity: { value: oledMode ? 0.82 : 0.72 },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      void main(){
        // Subtle atmospheric shimmer & edge fade
        vec4 s = texture2D(uMap, vUv);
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
export function createDopplerRadarSweepMaterial(oledMode: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: oledMode ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(oledMode ? '#38BDF8' : '#0284C7') },
      uAccent: { value: new THREE.Color(oledMode ? '#34D399' : '#0F766E') },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec2 vUv;
      void main(){
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        // Concentric radar range rings (33%, 66%, 98%)
        float ring1 = 1.0 - smoothstep(0.0, 0.011, abs(r - 0.33));
        float ring2 = 1.0 - smoothstep(0.0, 0.011, abs(r - 0.66));
        float ring3 = 1.0 - smoothstep(0.0, 0.014, abs(r - 0.985));
        float rings = max(ring1 * 0.45, max(ring2 * 0.45, ring3 * 0.65));

        // Faint cardinal crosshair lines
        float cross = max(
          (1.0 - smoothstep(0.0, 0.008, abs(p.x))) * 0.16,
          (1.0 - smoothstep(0.0, 0.008, abs(p.y))) * 0.16
        );

        // Smooth clockwise Doppler sweep beam + soft phosphor trail wedge
        float angle = atan(p.y, p.x); // -PI..PI
        float sweepAngle = mod(-uTime * 0.95, 6.2831853) - 3.1415926;
        float delta = mod(sweepAngle - angle + 6.2831853, 6.2831853);
        float trail = (1.0 - smoothstep(0.0, 1.05, delta)) * (1.0 - r * 0.35);
        float leadingEdge = (1.0 - smoothstep(0.0, 0.045, delta)) * 0.65;

        float alpha = rings * 0.42 + cross + trail * 0.22 + leadingEdge * 0.45;
        alpha *= smoothstep(1.0, 0.95, r);
        if (alpha < 0.01) discard;

        vec3 col = mix(uColor, uAccent, leadingEdge * 0.7 + trail * 0.35);
        gl_FragColor = vec4(col, min(0.85, alpha));
      }
    `,
  });
}
