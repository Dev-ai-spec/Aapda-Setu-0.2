// Authentic simplified India geographic polygon & projection helpers
// Coordinates are [lon, lat] ordered counter-clockwise.

export const CENTER_LAT = 22.5;
export const CENTER_LON = 80.5;
export const MAP_SCALE = 1.0; // 1 degree ~ 1 world unit (adjusted slightly for mercator feel)

export function latLonToWorld(lat: number, lon: number): { x: number; z: number } {
  const x = (lon - CENTER_LON) * 0.92;
  const z = -(lat - CENTER_LAT) * 1.0;
  return { x, z };
}

export function worldToLatLon(x: number, z: number): { lat: number; lon: number } {
  const lon = x / 0.92 + CENTER_LON;
  const lat = -z + CENTER_LAT;
  return { lat, lon };
}

// Detailed yet clean mainland India boundary [lon, lat]
export const INDIA_MAINLAND_POLY: Array<[number, number]> = [
  [68.2, 23.6], [69.0, 22.5], [69.0, 21.8], [70.4, 20.8], [71.8, 20.9],
  [72.6, 21.6], [72.8, 20.2], [72.9, 18.9], [73.3, 17.0], [73.9, 15.2],
  [74.7, 13.4], [75.8, 11.4], [76.5, 9.5], [77.5, 8.1],
  [78.2, 8.8], [79.1, 9.4], [79.9, 10.6], [80.3, 13.1], [80.2, 14.8],
  [81.1, 15.9], [82.3, 16.9], [83.3, 17.7], [84.8, 19.2], [86.0, 19.9],
  [87.1, 21.3], [88.3, 21.7], [89.0, 22.1], [88.7, 23.4], [88.1, 24.4],
  [88.8, 25.3], [89.8, 25.9], [90.2, 26.7], [92.1, 26.9], [91.5, 25.5],
  [92.4, 24.8], [92.9, 22.2], [93.2, 22.1], [93.8, 23.8], [94.7, 24.5],
  [95.3, 26.0], [96.5, 27.2], [97.4, 28.0], [96.1, 29.0], [94.3, 29.0],
  [92.0, 27.8], [91.6, 27.0], [89.8, 26.8], [88.9, 27.9], [88.1, 27.8],
  [88.0, 26.4], [85.2, 26.6], [83.5, 27.4], [81.2, 28.4], [80.2, 29.4],
  [81.0, 30.2], [79.9, 30.9], [78.8, 31.4], [77.8, 32.5], [79.0, 32.7],
  [79.4, 34.0], [78.3, 35.1], [76.8, 35.7], [75.3, 36.8], [73.9, 36.2],
  [73.5, 34.5], [74.4, 33.0], [74.9, 32.1], [73.9, 31.1], [73.4, 29.9],
  [72.2, 28.9], [70.6, 27.9], [69.5, 26.6], [70.2, 25.4], [69.4, 24.5],
  [68.4, 24.0],
];

// Sri Lanka for geographic realism
export const SRI_LANKA_POLY: Array<[number, number]> = [
  [80.0, 9.8], [80.9, 9.0], [81.8, 7.6], [81.5, 6.2], [80.3, 5.9],
  [79.7, 7.1], [79.8, 8.6],
];

// Subtle Andaman & Nicobar island chain
export const ANDAMAN_POLYS: Array<Array<[number, number]>> = [
  [[92.6, 13.5], [93.0, 13.3], [92.9, 12.1], [92.5, 12.3]],
  [[92.4, 11.9], [92.8, 11.7], [92.7, 10.9], [92.3, 11.1]],
  [[93.6, 7.3], [93.9, 7.2], [93.8, 6.7], [93.5, 6.9]],
];

// Simplified heightfield peaks for India's topographic relief ridges
export interface ReliefRidge {
  lat: number;
  lon: number;
  height: number;
  sigmaLat: number;
  sigmaLon: number;
}

export const INDIA_RELIEF_RIDGES: ReliefRidge[] = [
  // Western & Central Himalayas + Ladakh
  { lat: 34.5, lon: 76.8, height: 2.35, sigmaLat: 2.2, sigmaLon: 3.1 },
  { lat: 31.6, lon: 78.2, height: 2.2, sigmaLat: 1.8, sigmaLon: 2.4 },
  { lat: 29.8, lon: 80.5, height: 1.85, sigmaLat: 1.4, sigmaLon: 2.2 },
  // Eastern Himalayas / Arunachal
  { lat: 28.0, lon: 94.0, height: 2.05, sigmaLat: 1.5, sigmaLon: 2.8 },
  { lat: 27.6, lon: 88.6, height: 1.6, sigmaLat: 1.0, sigmaLon: 1.2 },
  // Western Ghats spine
  { lat: 17.5, lon: 73.7, height: 0.72, sigmaLat: 3.2, sigmaLon: 0.9 },
  { lat: 12.2, lon: 75.9, height: 0.85, sigmaLat: 2.5, sigmaLon: 0.85 },
  // Deccan Plateau broad lift
  { lat: 17.8, lon: 77.6, height: 0.42, sigmaLat: 4.5, sigmaLon: 3.8 },
  // Aravalli Range
  { lat: 25.5, lon: 73.6, height: 0.55, sigmaLat: 2.3, sigmaLon: 0.95 },
  // Vindhya & Satpura central belt
  { lat: 22.3, lon: 78.4, height: 0.52, sigmaLat: 1.4, sigmaLon: 3.8 },
  // Eastern Ghats gentle ridge
  { lat: 18.8, lon: 83.2, height: 0.46, sigmaLat: 2.6, sigmaLon: 1.1 },
];

export function sampleElevation(lat: number, lon: number, reliefScale = 1): number {
  let h = 0.08;
  for (const r of INDIA_RELIEF_RIDGES) {
    const dLat = (lat - r.lat) / r.sigmaLat;
    const dLon = (lon - r.lon) / r.sigmaLon;
    h += r.height * Math.exp(-0.5 * (dLat * dLat + dLon * dLon));
  }
  return h * reliefScale;
}

export function isCampSubmergedAtLevel(lat: number, lon: number, floodLevelM: number): boolean {
  if (floodLevelM <= 0.1) return false;
  return sampleElevation(lat, lon, 1) * 18 < floodLevelM;
}

export const HAZARD_COLORS: Record<string, string> = {
  Flood: '#38BDF8',
  Cyclone: '#A78BFA',
  Earthquake: '#F59E0B',
  Landslide: '#FB923C',
  Heatwave: '#EF4444',
  Drought: '#EAB308',
  Industrial: '#14B8A6',
};

export const SEVERITY_COLORS: Record<string, string> = {
  Critical: '#EF4444',
  High: '#F59E0B',
  Moderate: '#38BDF8',
  Low: '#22C55E',
};

export interface CameraPreset {
  id: string;
  label: string;
  slug?: string;
  lat?: number;
  lon?: number;
  pos: [number, number, number];
  target: [number, number, number];
}

export const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'overview', label: 'All India', pos: [0.5, 21.5, 25.5], target: [0.5, 0.4, 0.2] },
  {
    id: 'kerala',
    label: 'Kerala (Wayanad)',
    slug: 'kerala-wayanad',
    lat: 11.55,
    lon: 76.12,
    pos: [-4.8, 7.6, 17.8],
    target: [-4.0, 0.9, 10.95],
  },
  {
    id: 'uttarakhand',
    label: 'Uttarakhand (Chamoli)',
    slug: 'uttarakhand-chamoli',
    lat: 30.41,
    lon: 79.32,
    pos: [-0.2, 8.8, -0.8],
    target: [-1.1, 1.35, -7.9],
  },
  {
    id: 'odisha',
    label: 'Odisha (Puri)',
    slug: 'odisha-puri',
    lat: 19.81,
    lon: 85.83,
    pos: [11.2, 7.2, 9.6],
    target: [4.9, 0.9, 2.7],
  },
  {
    id: 'telangana',
    label: 'Telangana (Musi)',
    slug: 'telangana-musi',
    lat: 17.37,
    lon: 78.47,
    pos: [-2.4, 7.8, 12.2],
    target: [-1.9, 0.95, 5.1],
  },
];
