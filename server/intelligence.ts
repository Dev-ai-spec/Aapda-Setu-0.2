export type RiskClass = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export interface RiskContribution {
  factor: string;
  weight_pct: number;
  value_label: string;
}

export interface RiskAssessment {
  risk_score: number;
  risk_class: RiskClass;
  contributions: RiskContribution[];
}

export interface HazardPoint {
  disaster_id: number;
  title: string;
  disaster_type: string;
  severity: string;
  status: string;
  lat: number;
  lon: number;
}

export interface CampCandidate {
  camp_id: number;
  name: string;
  state_name?: string;
  capacity: number;
  current_occupancy: number;
  lat: number;
  lon: number;
  coordinator_name: string;
  contact_phone: string;
}

export interface RouteWaypoint {
  lat: number;
  lon: number;
  elevation_score: number;
}

export interface SafeRouteResult {
  origin: { lat: number; lon: number };
  assigned_camp: CampCandidate & { available_slots: number; is_submerged: boolean };
  waypoints: RouteWaypoint[];
  distance_km: number;
  estimated_eta_min: number;
  risk_score: number;
  avoided_hazards: number;
  submerged_camps_skipped: number;
  algorithm: 'A_STAR_HAZARD_WEIGHTED';
}

// Lightweight India elevation estimate (mirrors src/components/indiaGeo.ts relief ridges)
const RIDGES = [
  { lat: 34.5, lon: 76.8, height: 2.35, sigmaLat: 2.2, sigmaLon: 3.1 },
  { lat: 31.6, lon: 78.2, height: 2.2, sigmaLat: 1.8, sigmaLon: 2.4 },
  { lat: 29.8, lon: 80.5, height: 1.85, sigmaLat: 1.4, sigmaLon: 2.2 },
  { lat: 28.0, lon: 94.0, height: 2.05, sigmaLat: 1.5, sigmaLon: 2.8 },
  { lat: 27.6, lon: 88.6, height: 1.6, sigmaLat: 1.0, sigmaLon: 1.2 },
  { lat: 17.5, lon: 73.7, height: 0.72, sigmaLat: 3.2, sigmaLon: 0.9 },
  { lat: 12.2, lon: 75.9, height: 0.85, sigmaLat: 2.5, sigmaLon: 0.85 },
  { lat: 17.8, lon: 77.6, height: 0.42, sigmaLat: 4.5, sigmaLon: 3.8 },
  { lat: 25.5, lon: 73.6, height: 0.55, sigmaLat: 2.3, sigmaLon: 0.95 },
  { lat: 22.3, lon: 78.4, height: 0.52, sigmaLat: 1.4, sigmaLon: 3.8 },
  { lat: 18.8, lon: 83.2, height: 0.46, sigmaLat: 2.6, sigmaLon: 1.1 },
];

export function estimateElevationNorm(lat: number, lon: number): number {
  let h = 0.08;
  for (const r of RIDGES) {
    const dLat = (lat - r.lat) / r.sigmaLat;
    const dLon = (lon - r.lon) / r.sigmaLon;
    h += r.height * Math.exp(-0.5 * (dLat * dLat + dLon * dLon));
  }
  return h;
}

// Mirrors the 3D water-plane threshold used in Map3DView so backend routing & 3D visuals match
export function isCampSubmergedAtLevel(campLat: number, campLon: number, floodLevelM: number): boolean {
  if (floodLevelM <= 0.1) return false;
  const approxElevationMeters = estimateElevationNorm(campLat, campLon) * 18;
  return approxElevationMeters < floodLevelM;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeRegionRisk(input: {
  rainfallMmHr: number;
  riverDischargeM3s: number;
  windSpeedKmh: number;
  slopeDeg: number;
  soilSaturationPct: number;
  activeIncidentCount: number;
}): RiskAssessment {
  const rainScore = Math.min(100, (input.rainfallMmHr / 45) * 100);
  const riverScore = Math.min(100, (input.riverDischargeM3s / 3000) * 100);
  const windScore = Math.min(100, (input.windSpeedKmh / 110) * 100);
  const slopeScore = Math.min(100, (input.slopeDeg / 42) * 100);
  const soilScore = Math.min(100, input.soilSaturationPct);
  const incScore = Math.min(100, input.activeIncidentCount * 22);

  const weighted = [
    { factor: 'Rainfall', val: rainScore * 0.24, label: `${input.rainfallMmHr.toFixed(1)} mm/h` },
    { factor: 'River Discharge', val: riverScore * 0.22, label: `${Math.round(input.riverDischargeM3s)} m³/s` },
    { factor: 'Wind Speed', val: windScore * 0.16, label: `${input.windSpeedKmh.toFixed(0)} km/h` },
    { factor: 'Terrain Slope', val: slopeScore * 0.14, label: `${input.slopeDeg.toFixed(0)}°` },
    { factor: 'Soil Saturation', val: soilScore * 0.12, label: `${Math.round(input.soilSaturationPct)}%` },
    { factor: 'Active Incidents', val: incScore * 0.12, label: `${input.activeIncidentCount} open` },
  ];

  const total = Math.round(Math.min(100, weighted.reduce((sum, w) => sum + w.val, 0)) * 10) / 10;
  const risk_class: RiskClass =
    total >= 75 ? 'CRITICAL' : total >= 50 ? 'HIGH' : total >= 25 ? 'MODERATE' : 'LOW';

  const contributions = weighted
    .sort((a, b) => b.val - a.val)
    .slice(0, 3)
    .map((w) => ({
      factor: w.factor,
      weight_pct: total > 0 ? Math.round((w.val / total) * 100) : 0,
      value_label: w.label,
    }));

  return { risk_score: total, risk_class, contributions };
}

function pointToSegmentDistKm(
  pLat: number,
  pLon: number,
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number
): number {
  const dx = bLon - aLon;
  const dy = bLat - aLat;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 1e-9) {
    t = Math.max(0, Math.min(1, ((pLon - aLon) * dx + (pLat - aLat) * dy) / lenSq));
  }
  return haversineKm(pLat, pLon, aLat + t * dy, aLon + t * dx);
}

/**
 * Deterministic A* terrain- & hazard-aware route planner across India bounding box.
 * Selects the nearest non-full, non-submerged relief camp (or an explicitly requested target camp)
 * and routes around active Critical/High hazards.
 */
export function findSafestRouteToOpenCamp(params: {
  originLat: number;
  originLon: number;
  floodLevelM: number;
  camps: CampCandidate[];
  hazards: HazardPoint[];
  targetCampId?: number | null;
}): SafeRouteResult | null {
  const { originLat, originLon, floodLevelM, camps, hazards, targetCampId } = params;

  let submergedSkipped = 0;
  const annotated = camps.map((camp) => {
    const submerged = isCampSubmergedAtLevel(camp.lat, camp.lon, floodLevelM);
    if (submerged) submergedSkipped += 1;
    const slots = Math.max(0, camp.capacity - camp.current_occupancy);
    const distKm = haversineKm(originLat, originLon, camp.lat, camp.lon);
    return { camp, submerged, slots, distKm };
  });

  let chosen =
    targetCampId != null
      ? annotated.find((e) => e.camp.camp_id === targetCampId && !e.submerged && e.slots > 0)
      : undefined;

  if (!chosen) {
    chosen = annotated
      .filter((entry) => !entry.submerged && entry.slots > 0)
      .sort((a, b) => a.distKm - b.distKm)[0];
  }

  if (!chosen) return null;

  const target = chosen.camp;
  const activeHazards = hazards.filter(
    (h) => h.status !== 'Resolved' && (h.severity === 'Critical' || h.severity === 'High')
  );

  if (chosen.distKm < 1.2) {
    return {
      origin: { lat: originLat, lon: originLon },
      assigned_camp: {
        ...target,
        available_slots: chosen.slots,
        is_submerged: false,
      },
      waypoints: [
        { lat: originLat, lon: originLon, elevation_score: estimateElevationNorm(originLat, originLon) },
        { lat: target.lat, lon: target.lon, elevation_score: estimateElevationNorm(target.lat, target.lon) },
      ],
      distance_km: Math.max(0.2, Math.round(chosen.distKm * 10) / 10),
      estimated_eta_min: 2,
      risk_score: 10,
      avoided_hazards: 0,
      submerged_camps_skipped: submergedSkipped,
      algorithm: 'A_STAR_HAZARD_WEIGHTED',
    };
  }

  // Build local adaptive A* grid bounding origin & target with margin
  const padLat = Math.max(1.2, Math.abs(target.lat - originLat) * 0.38);
  const padLon = Math.max(1.2, Math.abs(target.lon - originLon) * 0.38);
  const minLat = Math.max(6.0, Math.min(originLat, target.lat) - padLat);
  const maxLat = Math.min(37.0, Math.max(originLat, target.lat) + padLat);
  const minLon = Math.max(68.0, Math.min(originLon, target.lon) - padLon);
  const maxLon = Math.min(97.5, Math.max(originLon, target.lon) + padLon);

  const GRID = 22;
  const dLatStep = (maxLat - minLat) / (GRID - 1);
  const dLonStep = (maxLon - minLon) / (GRID - 1);

  const toIdx = (r: number, c: number) => r * GRID + c;
  const cellToLatLon = (r: number, c: number) => ({
    lat: minLat + r * dLatStep,
    lon: minLon + c * dLonStep,
  });
  const snap = (lat: number, lon: number) => ({
    r: Math.max(0, Math.min(GRID - 1, Math.round((lat - minLat) / dLatStep))),
    c: Math.max(0, Math.min(GRID - 1, Math.round((lon - minLon) / dLonStep))),
  });

  const start = snap(originLat, originLon);
  const goal = snap(target.lat, target.lon);
  const startId = toIdx(start.r, start.c);
  const goalId = toIdx(goal.r, goal.c);

  const gScore = new Float64Array(GRID * GRID).fill(Infinity);
  const fScore = new Float64Array(GRID * GRID).fill(Infinity);
  const cameFrom = new Int32Array(GRID * GRID).fill(-1);
  const closed = new Uint8Array(GRID * GRID);
  const openSet = new Set<number>([startId]);

  const heuristic = (r: number, c: number) => {
    const p = cellToLatLon(r, c);
    return haversineKm(p.lat, p.lon, target.lat, target.lon);
  };

  const cellPenalty = (lat: number, lon: number, prevElev: number): { mult: number; elev: number } => {
    const elev = estimateElevationNorm(lat, lon);
    const slope = Math.abs(elev - prevElev) * 8;
    let mult = 1 + Math.min(1.6, slope * 0.25);

    if (floodLevelM > 0.1 && elev * 18 < floodLevelM) {
      mult += 6.5; // heavy floodwater avoidance penalty
    }

    for (const h of activeHazards) {
      const dist = haversineKm(lat, lon, h.lat, h.lon);
      const radiusKm = h.severity === 'Critical' ? 110 : 70;
      if (dist < radiusKm) {
        const factor = h.severity === 'Critical' ? 9.0 : 4.2;
        mult += factor * (1 - dist / radiusKm);
      }
    }
    return { mult, elev };
  };

  gScore[startId] = 0;
  fScore[startId] = heuristic(start.r, start.c);

  const dirs = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [-1, 1], [1, -1], [1, 1],
  ];

  while (openSet.size > 0) {
    let current = -1;
    let bestF = Infinity;
    for (const id of openSet) {
      if (fScore[id] < bestF) {
        bestF = fScore[id];
        current = id;
      }
    }
    if (current === goalId || current === -1) break;
    openSet.delete(current);
    closed[current] = 1;

    const cr = Math.floor(current / GRID);
    const cc = current % GRID;
    const cPos = cellToLatLon(cr, cc);
    const cElev = estimateElevationNorm(cPos.lat, cPos.lon);

    for (const [dr, dc] of dirs) {
      const nr = cr + dr;
      const nc = cc + dc;
      if (nr < 0 || nr >= GRID || nc < 0 || nc >= GRID) continue;
      const nid = toIdx(nr, nc);
      if (closed[nid]) continue;

      const nPos = cellToLatLon(nr, nc);
      const stepKm = haversineKm(cPos.lat, cPos.lon, nPos.lat, nPos.lon);
      const { mult } = cellPenalty(nPos.lat, nPos.lon, cElev);
      const tentativeG = gScore[current] + stepKm * mult;

      if (tentativeG < gScore[nid]) {
        cameFrom[nid] = current;
        gScore[nid] = tentativeG;
        fScore[nid] = tentativeG + heuristic(nr, nc);
        openSet.add(nid);
      }
    }
  }

  // Reconstruct route polyline
  const pathCells: number[] = [];
  let cursor = goalId;
  while (cursor !== -1) {
    pathCells.push(cursor);
    if (cursor === startId) break;
    cursor = cameFrom[cursor];
  }
  pathCells.reverse();

  const waypoints: RouteWaypoint[] = [
    { lat: originLat, lon: originLon, elevation_score: estimateElevationNorm(originLat, originLon) },
  ];
  for (let i = 1; i < pathCells.length - 1; i++) {
    const id = pathCells[i];
    const p = cellToLatLon(Math.floor(id / GRID), id % GRID);
    waypoints.push({ lat: Number(p.lat.toFixed(4)), lon: Number(p.lon.toFixed(4)), elevation_score: estimateElevationNorm(p.lat, p.lon) });
  }
  waypoints.push({ lat: target.lat, lon: target.lon, elevation_score: estimateElevationNorm(target.lat, target.lon) });

  let totalDistKm = 0;
  for (let i = 1; i < waypoints.length; i++) {
    totalDistKm += haversineKm(
      waypoints[i - 1].lat,
      waypoints[i - 1].lon,
      waypoints[i].lat,
      waypoints[i].lon
    );
  }
  totalDistKm = Math.round(totalDistKm * 10) / 10;

  // Accurately count Critical/High hazards near the direct corridor that the path avoided
  const avoidedHazards = activeHazards.filter((h) => {
    const radiusKm = h.severity === 'Critical' ? 115 : 75;
    return pointToSegmentDistKm(h.lat, h.lon, originLat, originLon, target.lat, target.lon) <= radiusKm * 1.15;
  }).length;

  // Estimate emergency evacuation ETA assuming ~38 km/h mixed rescue terrain speed
  const etaMin = Math.max(4, Math.round((totalDistKm / 38) * 60));
  const riskRatio =
    chosen.distKm > 0 && Number.isFinite(gScore[goalId])
      ? Math.min(100, Math.round((gScore[goalId] / Math.max(chosen.distKm, 1) - 1) * 18))
      : 0;

  return {
    origin: { lat: originLat, lon: originLon },
    assigned_camp: {
      ...target,
      available_slots: chosen.slots,
      is_submerged: false,
    },
    waypoints,
    distance_km: totalDistKm,
    estimated_eta_min: etaMin,
    risk_score: Math.max(8, Math.min(95, riskRatio + 12)),
    avoided_hazards: avoidedHazards,
    submerged_camps_skipped: submergedSkipped,
    algorithm: 'A_STAR_HAZARD_WEIGHTED',
  };
}
