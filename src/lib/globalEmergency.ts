// Auto-maps local emergency numbers worldwide from approximate GPS coordinates.
// Falls back safely to 112 (international GSM emergency standard).

export interface LocalEmergencyNumbers {
  region: string;
  emergency: string;
  disaster: string;
}

export function resolveEmergencyNumbers(lat?: number | null, lng?: number | null): LocalEmergencyNumbers {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { region: 'India', emergency: '112', disaster: '1070' };
  }
  // India bounding box
  if (lat >= 6 && lat <= 37.5 && lng >= 67.5 && lng <= 98) {
    return { region: 'India', emergency: '112', disaster: '1070' };
  }
  // US / Canada
  if (lat >= 24 && lat <= 72 && lng >= -170 && lng <= -52) {
    return { region: 'North America', emergency: '911', disaster: '911' };
  }
  // United Kingdom
  if (lat >= 49.5 && lat <= 61 && lng >= -8.5 && lng <= 2) {
    return { region: 'United Kingdom', emergency: '999', disaster: '999' };
  }
  // Australia
  if (lat >= -44 && lat <= -10 && lng >= 112 && lng <= 155) {
    return { region: 'Australia', emergency: '000', disaster: '132500' };
  }
  // International GSM standard
  return { region: 'International', emergency: '112', disaster: '112' };
}

export function googleMapsDirectionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;
}
