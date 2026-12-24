const OLC_ALPHABET = '23456789CFGHJMPQRVWX';
const TRUSTED_CONTACTS_KEY = 'aapada_setu_trusted_contacts_v1';
const LAST_GPS_KEY = 'aapada_setu_last_gps_v1';

export interface TrustedContact {
  id: string;
  name: string;
  phone: string;
}

export interface StoredGpsFix {
  lat: number;
  lon: number;
  accuracy?: number;
  updatedAt: number;
}

/**
 * Pure offline Open Location Code (Plus Code) encoder (10-character precision, ~14m x 14m).
 * Lets stranded callers read a short, unambiguous code aloud to 112 operators without internet.
 */
export function encodePlusCode(lat: number, lon: number): string {
  const clampedLat = Math.max(-90, Math.min(89.999999, lat)) + 90;
  let normLon = lon;
  while (normLon < -180) normLon += 360;
  while (normLon >= 180) normLon -= 360;
  const shiftedLon = normLon + 180;

  let latVal = Math.floor(clampedLat * 8000);
  let lonVal = Math.floor(shiftedLon * 8000);

  const digits: string[] = [];
  for (let i = 0; i < 5; i++) {
    const latDigit = latVal % 20;
    const lonDigit = lonVal % 20;
    latVal = Math.floor(latVal / 20);
    lonVal = Math.floor(lonVal / 20);
    digits.unshift(OLC_ALPHABET[lonDigit]);
    digits.unshift(OLC_ALPHABET[latDigit]);
  }
  return digits.slice(0, 8).join('') + '+' + digits.slice(8, 10).join('');
}

export function formatCoordsText(lat: number, lon: number, accuracy?: number): string {
  const acc = typeof accuracy === 'number' && Number.isFinite(accuracy) ? ` (±${Math.round(accuracy)}m)` : '';
  return `${lat.toFixed(4)}° N, ${lon.toFixed(4)}° E${acc}`;
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function buildSmsSosBody(params: {
  emergencyType: string;
  peopleLabel: string;
  lat?: number | null;
  lon?: number | null;
  accuracy?: number;
  stateName?: string;
  note?: string;
}): string {
  const parts = [
    'SOS AAPADA SETU',
    `Type: ${params.emergencyType || 'Emergency'}`,
    `People: ${params.peopleLabel || '1'}`,
  ];
  if (typeof params.lat === 'number' && typeof params.lon === 'number') {
    parts.push(`GPS: ${params.lat.toFixed(4)},${params.lon.toFixed(4)}${params.accuracy ? ` (±${Math.round(params.accuracy)}m)` : ''}`);
    parts.push(`Code: ${encodePlusCode(params.lat, params.lon)}`);
  }
  if (params.stateName) parts.push(`State: ${params.stateName}`);
  if (params.note?.trim()) parts.push(`Note: ${params.note.trim().slice(0, 90)}`);
  return parts.join(' | ');
}

export function buildImSafeMessage(params: {
  lat?: number | null;
  lon?: number | null;
  stateName?: string;
}): string {
  const timeStr = new Intl.DateTimeFormat('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: 'short',
  }).format(new Date());
  const loc =
    params.stateName
      ? params.stateName
      : typeof params.lat === 'number' && typeof params.lon === 'number'
        ? `${params.lat.toFixed(4)}°N, ${params.lon.toFixed(4)}°E`
        : 'India';
  return `I am SAFE • ${loc} • ${timeStr} (sent via Aapada Setu)`;
}

/**
 * Cross-platform SMS URI builder:
 * Android uses `sms:{num}?body=...`, iOS uses `sms:{num}&body=...`.
 */
export function buildSmsSosUri(recipientPhone: string, body: string): string {
  const cleanNumber = recipientPhone.replace(/[^+\d]/g, '') || '112';
  const sep = isIosDevice() ? '&' : '?';
  return `sms:${cleanNumber}${sep}body=${encodeURIComponent(body)}`;
}

export function loadTrustedContacts(): TrustedContact[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TRUSTED_CONTACTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (c): c is TrustedContact =>
          typeof c === 'object' && c !== null && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.phone === 'string'
      )
      .slice(0, 5);
  } catch {
    return [];
  }
}

export function saveTrustedContacts(contacts: TrustedContact[]): void {
  try {
    window.localStorage.setItem(TRUSTED_CONTACTS_KEY, JSON.stringify(contacts.slice(0, 5)));
  } catch {
    // Ignore storage error
  }
}

export function saveLastKnownGps(fix: StoredGpsFix): void {
  try {
    window.localStorage.setItem(LAST_GPS_KEY, JSON.stringify(fix));
  } catch {
    // Ignore storage error
  }
}

export function loadLastKnownGps(): StoredGpsFix | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_GPS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredGpsFix>;
    if (typeof parsed.lat === 'number' && typeof parsed.lon === 'number' && typeof parsed.updatedAt === 'number') {
      return {
        lat: parsed.lat,
        lon: parsed.lon,
        accuracy: typeof parsed.accuracy === 'number' ? parsed.accuracy : undefined,
        updatedAt: parsed.updatedAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}
