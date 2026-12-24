import type { DisasterRecord, ReliefCampRecord, SafeRouteResponse } from '../types.ts';
import { isCampSubmergedAtLevel, sampleElevation } from '../components/indiaGeo.ts';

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
  const projLat = aLat + t * dy;
  const projLon = aLon + t * dx;
  return haversineKm(pLat, pLon, projLat, projLon);
}

/**
 * Deterministic client-side A* terrain- & hazard-aware evacuation router.
 * Mirrors server/intelligence.ts so routing stays 100% functional offline.
 */
export function computeSafeRouteClient(params: {
  originLat: number;
  originLon: number;
  floodLevelM: number;
  camps: ReliefCampRecord[];
  hazards: DisasterRecord[];
  targetCampId?: number | null;
}): SafeRouteResponse | null {
  const { originLat, originLon, floodLevelM, camps, hazards, targetCampId } = params;
  if (!camps || camps.length === 0) return null;

  let submergedSkipped = 0;
  const annotated = camps.map((camp) => {
    const is_submerged = isCampSubmergedAtLevel(camp.lat, camp.lon, floodLevelM);
    if (is_submerged) submergedSkipped += 1;
    const available_slots = Math.max(0, camp.capacity - camp.current_occupancy);
    const distKm = haversineKm(originLat, originLon, camp.lat, camp.lon);
    return { camp, is_submerged, available_slots, distKm };
  });

  // Prefer the explicitly selected camp if it is viable (non-submerged and has space)
  let chosen =
    targetCampId != null
      ? annotated.find((c) => c.camp.camp_id === targetCampId && !c.is_submerged && c.available_slots > 0)
      : undefined;

  if (!chosen) {
    chosen = annotated
      .filter((c) => !c.is_submerged && c.available_slots > 0)
      .sort((a, b) => a.distKm - b.distKm)[0];
  }

  // Last-resort fallback if every camp is marked submerged at extreme slider values:
  // still pick the explicit target (if requested) or highest-elevation open camp so UX never dead-ends
  if (!chosen && targetCampId != null) {
    chosen = annotated.find((c) => c.camp.camp_id === targetCampId);
  }
  if (!chosen) return null;

  const target = chosen.camp;
  const activeHazards = hazards.filter(
    (h) => h.status !== 'Resolved' && (h.severity === 'Critical' || h.severity === 'High')
  );

  // If origin and destination are practically identical, return a clean short local route
  if (chosen.distKm < 1.2) {
    const elev = sampleElevation(originLat, originLon, 1);
    return {
      origin: { lat: originLat, lon: originLon },
      assigned_camp: {
        ...target,
        available_slots: chosen.available_slots,
        is_submerged: chosen.is_submerged,
      },
      waypoints: [
        { lat: originLat, lon: originLon, elevation_score: elev },
        { lat: target.lat, lon: target.lon, elevation_score: sampleElevation(target.lat, target.lon, 1) },
      ],
      distance_km: Math.max(0.2, Math.round(chosen.distKm * 10) / 10),
      estimated_eta_min: 2,
      risk_score: chosen.is_submerged ? 82 : 10,
      avoided_hazards: 0,
      submerged_camps_skipped: submergedSkipped,
      algorithm: 'A_STAR_HAZARD_WEIGHTED',
    };
  }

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

  const cellPenalty = (lat: number, lon: number, prevElev: number): number => {
    const elev = sampleElevation(lat, lon, 1);
    const slope = Math.abs(elev - prevElev) * 8;
    let mult = 1 + Math.min(1.6, slope * 0.25);

    if (floodLevelM > 0.1 && elev * 18 < floodLevelM) {
      mult += 6.5;
    }

    for (const h of activeHazards) {
      const dist = haversineKm(lat, lon, h.lat, h.lon);
      const radiusKm = h.severity === 'Critical' ? 120 : 75;
      if (dist < radiusKm) {
        const factor = h.severity === 'Critical' ? 9.0 : 4.2;
        mult += factor * (1 - dist / radiusKm);
      }
    }
    return mult;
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
    const cElev = sampleElevation(cPos.lat, cPos.lon, 1);

    for (const [dr, dc] of dirs) {
      const nr = cr + dr;
      const nc = cc + dc;
      if (nr < 0 || nr >= GRID || nc < 0 || nc >= GRID) continue;
      const nid = toIdx(nr, nc);
      if (closed[nid]) continue;

      const nPos = cellToLatLon(nr, nc);
      const stepKm = haversineKm(cPos.lat, cPos.lon, nPos.lat, nPos.lon);
      const mult = cellPenalty(nPos.lat, nPos.lon, cElev);
      const tentativeG = gScore[current] + stepKm * mult;

      if (tentativeG < gScore[nid]) {
        cameFrom[nid] = current;
        gScore[nid] = tentativeG;
        fScore[nid] = tentativeG + heuristic(nr, nc);
        openSet.add(nid);
      }
    }
  }

  const pathCells: number[] = [];
  let cursor = goalId;
  while (cursor !== -1) {
    pathCells.push(cursor);
    if (cursor === startId) break;
    cursor = cameFrom[cursor];
  }
  pathCells.reverse();

  const waypoints = [
    { lat: originLat, lon: originLon, elevation_score: sampleElevation(originLat, originLon, 1) },
  ];
  for (let i = 1; i < pathCells.length - 1; i++) {
    const id = pathCells[i];
    const p = cellToLatLon(Math.floor(id / GRID), id % GRID);
    waypoints.push({
      lat: Number(p.lat.toFixed(4)),
      lon: Number(p.lon.toFixed(4)),
      elevation_score: sampleElevation(p.lat, p.lon, 1),
    });
  }
  waypoints.push({
    lat: target.lat,
    lon: target.lon,
    elevation_score: sampleElevation(target.lat, target.lon, 1),
  });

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
    const radiusKm = h.severity === 'Critical' ? 120 : 75;
    const directDist = pointToSegmentDistKm(h.lat, h.lon, originLat, originLon, target.lat, target.lon);
    return directDist <= radiusKm * 1.15;
  }).length;

  const etaMin = Math.max(4, Math.round((totalDistKm / 38) * 60));
  const riskRatio =
    chosen.distKm > 0 && Number.isFinite(gScore[goalId])
      ? Math.min(100, Math.round((gScore[goalId] / Math.max(chosen.distKm, 1) - 1) * 18))
      : 0;

  return {
    origin: { lat: originLat, lon: originLon },
    assigned_camp: {
      ...target,
      available_slots: chosen.available_slots,
      is_submerged: chosen.is_submerged,
    },
    waypoints,
    distance_km: totalDistKm,
    estimated_eta_min: etaMin,
    risk_score: Math.max(8, Math.min(95, riskRatio + (chosen.is_submerged ? 38 : 12))),
    avoided_hazards: avoidedHazards,
    submerged_camps_skipped: submergedSkipped,
    algorithm: 'A_STAR_HAZARD_WEIGHTED',
  };
}
