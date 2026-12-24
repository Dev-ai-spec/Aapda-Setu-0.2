import fs from 'node:fs';
import path from 'node:path';
import type { Database } from 'sql.js';
import { executeWrite, queryAll, queryOne } from './db.ts';
import { computeRegionRisk, type RiskAssessment } from './intelligence.ts';

const SNAPSHOT_DIR = path.resolve(process.cwd(), 'data', 'offline_snapshots');
const SNAPSHOT_PATH = path.join(SNAPSHOT_DIR, 'live_feeds.json');

export interface FocusRegionDef {
  slug: string;
  name: string;
  stateCode: string;
  lat: number;
  lon: number;
  primaryHazard: 'Flood' | 'Landslide' | 'Cyclone' | 'Urban Flood';
  slopeDeg: number;
  defaultSoilPct: number;
}

export const FOCUS_REGIONS: FocusRegionDef[] = [
  {
    slug: 'kerala-wayanad',
    name: 'Kerala (Wayanad)',
    stateCode: 'KL',
    lat: 11.55,
    lon: 76.12,
    primaryHazard: 'Flood',
    slopeDeg: 22,
    defaultSoilPct: 84,
  },
  {
    slug: 'uttarakhand-chamoli',
    name: 'Uttarakhand (Chamoli)',
    stateCode: 'UK',
    lat: 30.41,
    lon: 79.32,
    primaryHazard: 'Landslide',
    slopeDeg: 36,
    defaultSoilPct: 72,
  },
  {
    slug: 'odisha-puri',
    name: 'Odisha (Puri Coast)',
    stateCode: 'OD',
    lat: 19.81,
    lon: 85.83,
    primaryHazard: 'Cyclone',
    slopeDeg: 6,
    defaultSoilPct: 78,
  },
  {
    slug: 'telangana-musi',
    name: 'Telangana (Musi Basin)',
    stateCode: 'TG',
    lat: 17.37,
    lon: 78.47,
    primaryHazard: 'Urban Flood',
    slopeDeg: 9,
    defaultSoilPct: 68,
  },
];

export interface LiveRegionWeather {
  slug: string;
  name: string;
  stateCode: string;
  lat: number;
  lon: number;
  primaryHazard: string;
  rainfall_mm_hr: number;
  wind_speed_kmh: number;
  wind_gust_kmh: number;
  humidity_pct: number;
  surface_pressure_hpa: number;
  river_discharge_m3s: number;
  soil_saturation_pct: number;
  risk: RiskAssessment;
}

export interface UsgsQuakeEntry {
  id: string;
  title: string;
  magnitude: number;
  lat: number;
  lon: number;
  time_iso: string;
  place: string;
}

export interface LiveFeedsPayload {
  mode: 'LIVE' | 'OFFLINE_CACHE';
  fetched_at: string;
  ingested_earthquakes: number;
  regions: LiveRegionWeather[];
  earthquakes: UsgsQuakeEntry[];
}

function buildBundledFallback(db: Database): LiveFeedsPayload {
  const activeCountByCode = new Map<string, number>();
  const rows = queryAll<{ code: string; cnt: number }>(
    db,
    `SELECT s.code, COUNT(d.disaster_id) AS cnt
     FROM states s
     LEFT JOIN disasters d ON d.state_id = s.state_id AND d.status != 'Resolved'
     GROUP BY s.code;`
  );
  for (const r of rows) activeCountByCode.set(r.code, Number(r.cnt));

  const defaults: Record<string, { rain: number; wind: number; gust: number; hum: number; press: number; disch: number }> = {
    'kerala-wayanad': { rain: 28.4, wind: 32, gust: 51, hum: 91, press: 999.2, disch: 1840 },
    'uttarakhand-chamoli': { rain: 19.2, wind: 21, gust: 38, hum: 82, press: 894.5, disch: 610 },
    'odisha-puri': { rain: 34.8, wind: 78, gust: 108, hum: 93, press: 978.4, disch: 2920 },
    'telangana-musi': { rain: 16.5, wind: 24, gust: 40, hum: 84, press: 997.8, disch: 740 },
  };

  return {
    mode: 'OFFLINE_CACHE',
    fetched_at: new Date().toISOString(),
    ingested_earthquakes: 0,
    regions: FOCUS_REGIONS.map((reg) => {
      const d = defaults[reg.slug];
      const activeCount = activeCountByCode.get(reg.stateCode) ?? 1;
      return {
        slug: reg.slug,
        name: reg.name,
        stateCode: reg.stateCode,
        lat: reg.lat,
        lon: reg.lon,
        primaryHazard: reg.primaryHazard,
        rainfall_mm_hr: d.rain,
        wind_speed_kmh: d.wind,
        wind_gust_kmh: d.gust,
        humidity_pct: d.hum,
        surface_pressure_hpa: d.press,
        river_discharge_m3s: d.disch,
        soil_saturation_pct: reg.defaultSoilPct,
        risk: computeRegionRisk({
          rainfallMmHr: d.rain,
          riverDischargeM3s: d.disch,
          windSpeedKmh: d.wind,
          slopeDeg: reg.slopeDeg,
          soilSaturationPct: reg.defaultSoilPct,
          activeIncidentCount: activeCount,
        }),
      };
    }),
    earthquakes: [],
  };
}

function readSnapshotIfPresent(): LiveFeedsPayload | null {
  try {
    if (!fs.existsSync(SNAPSHOT_PATH)) return null;
    const raw = fs.readFileSync(SNAPSHOT_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as LiveFeedsPayload;
    if (parsed && Array.isArray(parsed.regions) && parsed.regions.length > 0) {
      return { ...parsed, mode: 'OFFLINE_CACHE' };
    }
    return null;
  } catch {
    return null;
  }
}

function writeSnapshot(payload: LiveFeedsPayload) {
  try {
    if (!fs.existsSync(SNAPSHOT_DIR)) fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
    fs.writeFileSync(SNAPSHOT_PATH, JSON.stringify(payload, null, 2), 'utf-8');
  } catch {
    // Non-fatal cache write failure
  }
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function findNearestStateId(db: Database, lat: number, lon: number): number {
  const states = queryAll<{ state_id: number; lat: number; lon: number }>(
    db,
    'SELECT state_id, lat, lon FROM states;'
  );
  let bestId = states[0]?.state_id ?? 1;
  let bestDist = Infinity;
  for (const s of states) {
    const d = Math.hypot(s.lat - lat, s.lon - lon);
    if (d < bestDist) {
      bestDist = d;
      bestId = s.state_id;
    }
  }
  return bestId;
}

function ingestEarthquakes(db: Database, quakes: UsgsQuakeEntry[]): number {
  let added = 0;
  for (const q of quakes) {
    if (q.magnitude < 4.0) continue; // Keep map high-signal; still show all >=3.5 in feed list
    const exists = queryOne(db, 'SELECT disaster_id FROM disasters WHERE external_source_id = ?;', [q.id]);
    if (exists) continue;
    const stateId = findNearestStateId(db, q.lat, q.lon);
    const severity = q.magnitude >= 5.5 ? 'Critical' : q.magnitude >= 4.8 ? 'High' : 'Moderate';
    const district = q.place.slice(0, 75) || 'Regional Seismic Sector';
    executeWrite(
      db,
      `INSERT INTO disasters
        (title, disaster_type, severity, status, state_id, district, lat, lon, affected_count, casualties, reported_at, summary, external_source_id)
       VALUES (?, 'Earthquake', ?, 'Monitoring', ?, ?, ?, ?, ?, 0, ?, ?, ?);`,
      [
        `M ${q.magnitude.toFixed(1)} ${q.title.slice(0, 90)}`,
        severity,
        stateId,
        district,
        q.lat,
        q.lon,
        Math.round(q.magnitude * 250),
        q.time_iso,
        `Automatically ingested from keyless USGS GeoJSON seismic feed (${q.place}).`,
        q.id,
      ]
    );
    added += 1;
  }
  return added;
}

let cachedPayload: LiveFeedsPayload | null = null;

export async function getLiveFeeds(db: Database, forceRefresh = false): Promise<LiveFeedsPayload> {
  if (!forceRefresh && cachedPayload) {
    return cachedPayload;
  }

  const activeCountByCode = new Map<string, number>();
  const rows = queryAll<{ code: string; cnt: number }>(
    db,
    `SELECT s.code, COUNT(d.disaster_id) AS cnt
     FROM states s
     LEFT JOIN disasters d ON d.state_id = s.state_id AND d.status != 'Resolved'
     GROUP BY s.code;`
  );
  for (const r of rows) activeCountByCode.set(r.code, Number(r.cnt));

  let anyLiveSuccess = false;
  const fallbackBase = readSnapshotIfPresent() ?? buildBundledFallback(db);
  const regionResults: LiveRegionWeather[] = [];

  await Promise.all(
    FOCUS_REGIONS.map(async (reg) => {
      const fb = fallbackBase.regions.find((r) => r.slug === reg.slug);
      let rainfall = fb?.rainfall_mm_hr ?? 12;
      let wind = fb?.wind_speed_kmh ?? 18;
      let gust = fb?.wind_gust_kmh ?? 30;
      let humidity = fb?.humidity_pct ?? 80;
      let pressure = fb?.surface_pressure_hpa ?? 1002;
      let discharge = fb?.river_discharge_m3s ?? 500;

      try {
        const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${reg.lat}&longitude=${reg.lon}&current=precipitation,rain,relative_humidity_2m,pressure_msl,wind_speed_10m,wind_gusts_10m`;
        const w = await fetchJsonWithTimeout<{
          current?: {
            precipitation?: number;
            rain?: number;
            relative_humidity_2m?: number;
            pressure_msl?: number;
            wind_speed_10m?: number;
            wind_gusts_10m?: number;
          };
        }>(weatherUrl, 4500);
        if (w.current) {
          anyLiveSuccess = true;
          rainfall = Number(w.current.rain ?? w.current.precipitation ?? rainfall);
          wind = Number(w.current.wind_speed_10m ?? wind);
          gust = Number(w.current.wind_gusts_10m ?? gust);
          humidity = Number(w.current.relative_humidity_2m ?? humidity);
          pressure = Number(w.current.pressure_msl ?? pressure);
        }
      } catch {
        // Fallback silently to snapshot/default values
      }

      try {
        const floodUrl = `https://flood-api.open-meteo.com/v1/flood?latitude=${reg.lat}&longitude=${reg.lon}&daily=river_discharge&forecast_days=1`;
        const f = await fetchJsonWithTimeout<{ daily?: { river_discharge?: Array<number | null> } }>(floodUrl, 4500);
        const val = f.daily?.river_discharge?.[0];
        if (typeof val === 'number' && Number.isFinite(val)) {
          anyLiveSuccess = true;
          discharge = val;
        }
      } catch {
        // Fallback silently
      }

      const activeCount = activeCountByCode.get(reg.stateCode) ?? 1;
      regionResults.push({
        slug: reg.slug,
        name: reg.name,
        stateCode: reg.stateCode,
        lat: reg.lat,
        lon: reg.lon,
        primaryHazard: reg.primaryHazard,
        rainfall_mm_hr: Math.round(rainfall * 10) / 10,
        wind_speed_kmh: Math.round(wind * 10) / 10,
        wind_gust_kmh: Math.round(gust * 10) / 10,
        humidity_pct: Math.round(humidity),
        surface_pressure_hpa: Math.round(pressure * 10) / 10,
        river_discharge_m3s: Math.round(discharge * 10) / 10,
        soil_saturation_pct: reg.defaultSoilPct,
        risk: computeRegionRisk({
          rainfallMmHr: rainfall,
          riverDischargeM3s: discharge,
          windSpeedKmh: wind,
          slopeDeg: reg.slopeDeg,
          soilSaturationPct: reg.defaultSoilPct,
          activeIncidentCount: activeCount,
        }),
      });
    })
  );

  let earthquakes: UsgsQuakeEntry[] = fallbackBase.earthquakes || [];
  let ingestedCount = 0;

  try {
    const usgsUrl =
      'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minlatitude=6&maxlatitude=37&minlongitude=68&maxlongitude=98&minmagnitude=3.5&limit=12';
    const geo = await fetchJsonWithTimeout<{
      features?: Array<{
        id?: string;
        properties?: { title?: string; mag?: number; time?: number; place?: string };
        geometry?: { coordinates?: [number, number, number] };
      }>;
    }>(usgsUrl, 4500);
    if (Array.isArray(geo.features)) {
      anyLiveSuccess = true;
      earthquakes = geo.features
        .filter((f) => f.id && Array.isArray(f.geometry?.coordinates))
        .map((f) => ({
          id: String(f.id),
          title: String(f.properties?.place || f.properties?.title || 'India Seismic Event'),
          magnitude: Number(f.properties?.mag ?? 3.5),
          lon: Number(f.geometry!.coordinates![0]),
          lat: Number(f.geometry!.coordinates![1]),
          time_iso: new Date(Number(f.properties?.time ?? Date.now())).toISOString(),
          place: String(f.properties?.place || 'India'),
        }));
      ingestedCount = ingestEarthquakes(db, earthquakes);
    }
  } catch {
    // Keep cached earthquakes
  }

  // Keep consistent region ordering
  regionResults.sort(
    (a, b) =>
      FOCUS_REGIONS.findIndex((r) => r.slug === a.slug) -
      FOCUS_REGIONS.findIndex((r) => r.slug === b.slug)
  );

  const payload: LiveFeedsPayload = {
    mode: anyLiveSuccess ? 'LIVE' : 'OFFLINE_CACHE',
    fetched_at: new Date().toISOString(),
    ingested_earthquakes: ingestedCount,
    regions: regionResults,
    earthquakes,
  };

  if (anyLiveSuccess) {
    writeSnapshot(payload);
  }
  cachedPayload = payload;
  return payload;
}
