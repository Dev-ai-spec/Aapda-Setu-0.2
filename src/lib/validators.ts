// Runtime schema guards so corrupted external feeds or cached snapshots never crash the UI.

export type DataProvenance = 'OFFICIAL LIVE' | 'CACHED' | 'SAMPLE REFERENCE';

export interface OfficialAlertItem {
  id: string;
  title: string;
  agency: string;
  severity: 'Red' | 'Orange' | 'Yellow' | 'Safe';
  region: string;
  summary: string;
  issuedAt: string;
  expiresAt?: string;
  sourceUrl: string;
}

export interface EarthquakeEventItem {
  id: string;
  title: string;
  magnitude: number;
  lat: number;
  lon: number;
  depthKm: number;
  timeIso: string;
  url: string;
}

export interface OfficialLiveFeedResponse {
  mode: 'Official Live Feed' | 'Offline Cached Snapshot' | 'Sample Reference';
  provenance: DataProvenance;
  fetched_at: string;
  attribution_url: string;
  etag?: string;
  sachet_alerts: OfficialAlertItem[];
  earthquakes: EarthquakeEventItem[];
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function safeHttpsUrl(raw: unknown, fallback = 'https://sachet.ndma.gov.in'): string {
  if (typeof raw !== 'string') return fallback;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : fallback;
  } catch {
    return fallback;
  }
}

export function parseOfficialLiveFeed(raw: unknown): OfficialLiveFeedResponse | null {
  if (!isRecord(raw)) return null;
  const fetchedAt = typeof raw.fetched_at === 'string' ? raw.fetched_at : new Date().toISOString();
  const modeRaw = raw.mode;
  const mode: OfficialLiveFeedResponse['mode'] =
    modeRaw === 'Official Live Feed'
      ? 'Official Live Feed'
      : modeRaw === 'Offline Cached Snapshot'
        ? 'Offline Cached Snapshot'
        : 'Sample Reference';
  const provenance: DataProvenance =
    mode === 'Official Live Feed'
      ? 'OFFICIAL LIVE'
      : mode === 'Offline Cached Snapshot'
        ? 'CACHED'
        : 'SAMPLE REFERENCE';

  const sachetAlerts: OfficialAlertItem[] = [];
  if (Array.isArray(raw.sachet_alerts)) {
    for (const item of raw.sachet_alerts) {
      if (!isRecord(item) || typeof item.id !== 'string' || typeof item.title !== 'string') continue;
      const sev =
        item.severity === 'Red' || item.severity === 'Orange' || item.severity === 'Yellow' || item.severity === 'Safe'
          ? item.severity
          : 'Orange';
      sachetAlerts.push({
        id: item.id,
        title: item.title,
        agency: typeof item.agency === 'string' ? item.agency : 'NDMA SACHET',
        severity: sev,
        region: typeof item.region === 'string' ? item.region : 'India',
        summary: typeof item.summary === 'string' ? item.summary : item.title,
        issuedAt: typeof item.issuedAt === 'string' ? item.issuedAt : fetchedAt,
        expiresAt: typeof item.expiresAt === 'string' ? item.expiresAt : undefined,
        sourceUrl: safeHttpsUrl(item.sourceUrl),
      });
    }
  }

  const earthquakes: EarthquakeEventItem[] = [];
  if (Array.isArray(raw.earthquakes)) {
    for (const eq of raw.earthquakes) {
      if (!isRecord(eq) || typeof eq.id !== 'string' || typeof eq.magnitude !== 'number') continue;
      if (typeof eq.lat !== 'number' || typeof eq.lon !== 'number') continue;
      earthquakes.push({
        id: eq.id,
        title: typeof eq.title === 'string' ? eq.title : `M${eq.magnitude.toFixed(1)} Earthquake`,
        magnitude: eq.magnitude,
        lat: eq.lat,
        lon: eq.lon,
        depthKm: typeof eq.depthKm === 'number' ? eq.depthKm : 10,
        timeIso: typeof eq.timeIso === 'string' ? eq.timeIso : fetchedAt,
        url: safeHttpsUrl(eq.url, 'https://earthquake.usgs.gov'),
      });
    }
  }

  return {
    mode,
    provenance,
    fetched_at: fetchedAt,
    attribution_url: safeHttpsUrl(raw.attribution_url),
    etag: typeof raw.etag === 'string' ? raw.etag : undefined,
    sachet_alerts: sachetAlerts,
    earthquakes,
  };
}

export function formatRelativeAge(isoOrMs: string | number): string {
  const ts = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(ts)) return 'just now';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  return `${diffHr}h ago`;
}
