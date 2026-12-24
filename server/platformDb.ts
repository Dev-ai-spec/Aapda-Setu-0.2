import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Database } from 'sql.js';
import { executeWrite, queryAll, queryOne, saveDb, withTransaction } from './db.ts';

export type UserRole = 'CITIZEN' | 'VOLUNTEER' | 'RESPONDER' | 'ADMIN';

export interface PlatformUser {
  id: number;
  google_sub: string | null;
  email: string;
  display_name: string;
  avatar_url: string | null;
  role: UserRole;
  preferred_lang: string;
}

export interface LiveShelterRow {
  id: number;
  name: string;
  region_code: string;
  region_name: string;
  emergency_phone: string;
  lat: number;
  lng: number;
  max_capacity: number;
  occupied_beds: number;
  available_beds: number;
  status: 'OPEN' | 'FILLING_FAST' | 'FULL' | 'CLOSED';
  verified: number;
  has_medical: number;
  has_water: number;
  has_food: number;
  wheelchair_accessible: number;
  contact_phone: string;
  updated_at: string;
}

export interface SosRequestRow {
  id: number;
  ticket_code: string;
  user_id: number | null;
  hazard_type: string;
  people_count: number;
  lat: number;
  lng: number;
  accuracy_m: number | null;
  region_code: string | null;
  note_original: string;
  note_english: string;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'DISPATCHED' | 'RESOLVED' | 'CANCELLED';
  assigned_responder_id: number | null;
  responder_name: string | null;
  responder_eta_min: number | null;
  created_at: string;
  updated_at: string;
}

export interface ReservationLookupRow {
  id: number;
  shelter_id: number;
  ticket_code: string;
  party_size: number;
  status: 'RESERVED' | 'CHECKED_IN' | 'RELEASED' | 'EXPIRED';
  expires_at: string;
  created_at: string;
  shelter_name: string;
  region_name: string;
}

let migrated = false;

const REGION_SEEDS: Array<[string, string, string, string, string, string]> = [
  ['IN-AS', 'Assam', 'IN', '112', '1070', 'CRITICAL'],
  ['IN-OD', 'Odisha', 'IN', '112', '1070', 'CRITICAL'],
  ['IN-WB', 'West Bengal', 'IN', '112', '1070', 'ALERT'],
  ['IN-UK', 'Uttarakhand', 'IN', '112', '1070', 'ALERT'],
  ['IN-HP', 'Himachal Pradesh', 'IN', '112', '1070', 'WATCH'],
  ['IN-KL', 'Kerala', 'IN', '112', '1070', 'CRITICAL'],
  ['IN-TN', 'Tamil Nadu', 'IN', '112', '1070', 'SAFE'],
  ['IN-AP', 'Andhra Pradesh', 'IN', '112', '1070', 'WATCH'],
  ['IN-TG', 'Telangana', 'IN', '112', '1070', 'SAFE'],
  ['IN-GJ', 'Gujarat', 'IN', '112', '1070', 'WATCH'],
  ['IN-MH', 'Maharashtra', 'IN', '112', '1070', 'WATCH'],
  ['IN-BR', 'Bihar', 'IN', '112', '1070', 'ALERT'],
  ['IN-RJ', 'Rajasthan', 'IN', '112', '1070', 'SAFE'],
  ['IN-SK', 'Sikkim', 'IN', '112', '1070', 'WATCH'],
  ['IN-UP', 'Uttar Pradesh', 'IN', '112', '1070', 'SAFE'],
  ['IN-DL', 'Delhi', 'IN', '112', '1077', 'SAFE'],
  ['IN-KA', 'Karnataka', 'IN', '112', '1070', 'SAFE'],
  ['US', 'United States', 'US', '911', '911', 'SAFE'],
  ['CA', 'Canada', 'CA', '911', '911', 'SAFE'],
  ['GB', 'United Kingdom', 'GB', '999', '999', 'SAFE'],
  ['AU', 'Australia', 'AU', '000', '000', 'SAFE'],
  ['INTL', 'International Default', 'XX', '112', '112', 'SAFE'],
];

const REGION_CENTROIDS: Array<[string, number, number]> = [
  ['IN-AS', 26.2, 92.93],
  ['IN-OD', 20.95, 85.1],
  ['IN-WB', 22.99, 87.86],
  ['IN-UK', 30.07, 79.02],
  ['IN-HP', 31.1, 77.17],
  ['IN-KL', 10.85, 76.27],
  ['IN-TN', 11.13, 78.66],
  ['IN-AP', 15.91, 79.74],
  ['IN-TG', 18.11, 79.02],
  ['IN-GJ', 22.26, 71.19],
  ['IN-MH', 19.75, 75.71],
  ['IN-BR', 25.1, 85.31],
  ['IN-RJ', 27.02, 74.22],
  ['IN-SK', 27.53, 88.51],
  ['IN-UP', 26.85, 80.95],
  ['IN-DL', 28.61, 77.21],
  ['IN-KA', 15.32, 75.71],
];

const SHELTER_SEEDS: Array<[string, string, number, number, number, number, number, number, number, number, string]> = [
  ['Puri Cyclone Shelter Cluster A', 'IN-OD', 19.8135, 85.8312, 120, 74, 1, 1, 1, 1, '+91-94370-22110'],
  ['Kendrapara Multipurpose Hall', 'IN-OD', 20.5002, 86.4220, 90, 62, 1, 1, 1, 0, '+91-94370-22185'],
  ['Kaziranga Higher Secondary Shelter', 'IN-AS', 26.6400, 93.3600, 80, 66, 1, 1, 1, 0, '+91-94350-11201'],
  ['Nagaon Stadium Relief Hub', 'IN-AS', 26.3500, 92.6800, 150, 98, 1, 1, 1, 1, '+91-94350-11244'],
  ['Kalpetta Relief School Camp', 'IN-KL', 11.6100, 76.0800, 100, 86, 1, 1, 1, 1, '+91-94470-66201'],
  ['Hyderabad Secunderabad Civic Shelter', 'IN-TG', 17.4401, 78.4983, 110, 32, 1, 1, 1, 1, '+91-40-2345-1077'],
  ['Joshimath Transit Lodge Camp', 'IN-UK', 30.5506, 79.5660, 60, 28, 0, 1, 1, 0, '+91-94120-44510'],
  ['Supaul High School Shelter', 'IN-BR', 26.1200, 86.6000, 130, 108, 1, 1, 1, 0, '+91-94310-77315'],
  ['Kakdwip Delta Transit Camp', 'IN-WB', 21.8800, 88.1800, 85, 44, 1, 1, 1, 0, '+91-94340-33902'],
  ['Delhi Yamuna Sports Relief Hub', 'IN-DL', 28.6519, 77.2910, 160, 40, 1, 1, 1, 1, '+91-11-2338-1077'],
];

/**
 * Infers the closest Indian state region code for a GPS fix, or INTL outside India.
 */
export function inferRegionCode(lat: number, lng: number): string {
  // Bounding box roughly covering India
  if (lat >= 6 && lat <= 37.5 && lng >= 67 && lng <= 98) {
    let bestCode = 'IN-DL';
    let bestDist = Infinity;
    for (const [code, rLat, rLng] of REGION_CENTROIDS) {
      const d = Math.hypot(rLat - lat, rLng - lng);
      if (d < bestDist) {
        bestDist = d;
        bestCode = code;
      }
    }
    return bestCode;
  }
  if (lat >= 49.5 && lat <= 60.5 && lng >= -8.5 && lng <= 2) return 'GB';
  if (lat >= -44 && lat <= -10 && lng >= 112 && lng <= 155) return 'AU';
  if (lat >= 24 && lat <= 49.5 && lng >= -125 && lng <= -66) return 'US';
  if (lat >= 49.5 && lat <= 84 && lng >= -141 && lng <= -52) return 'CA';
  return 'INTL';
}

function generateUniqueTicketCode(
  db: Database,
  table: 'shelter_reservations' | 'sos_requests',
  prefix: 'SH' | 'AS'
): string {
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = `${prefix}-${crypto.randomInt(100000, 999999)}`;
    const exists = queryOne<{ cnt: number }>(
      db,
      `SELECT COUNT(*) AS cnt FROM ${table} WHERE ticket_code = ?;`,
      [candidate]
    );
    if (Number(exists?.cnt ?? 0) === 0) return candidate;
  }
  return `${prefix}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export function ensurePlatformSchema(db: Database): void {
  if (migrated) {
    // Lightweight sanity check in case database was re-created/recovered
    const hasRegions = queryOne<{ cnt: number }>(
      db,
      "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name = 'regions';"
    );
    if (Number(hasRegions?.cnt ?? 0) > 0) return;
    migrated = false;
  }

  const schemaPath = path.resolve(process.cwd(), 'server/sql/sqlite_schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  db.run(sql);

  const regionCount = Number(queryOne<{ cnt: number }>(db, 'SELECT COUNT(*) AS cnt FROM regions;')?.cnt ?? 0);
  if (regionCount === 0) {
    withTransaction(
      db,
      () => {
        const insRegion = db.prepare(
          'INSERT INTO regions (code, name, country_code, emergency_phone, disaster_phone, status) VALUES (?, ?, ?, ?, ?, ?);'
        );
        for (const r of REGION_SEEDS) insRegion.run([...r]);
        insRegion.free();

        const insShelter = db.prepare(
          `INSERT INTO shelters (name, region_code, lat, lng, max_capacity, occupied_beds, has_medical, has_water, has_food, wheelchair_accessible, contact_phone)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`
        );
        for (const s of SHELTER_SEEDS) insShelter.run([...s]);
        insShelter.free();

        db.run(`
          UPDATE shelters SET status = CASE
            WHEN occupied_beds >= max_capacity THEN 'FULL'
            WHEN CAST(occupied_beds AS REAL) / MAX(max_capacity, 1) >= 0.8 THEN 'FILLING_FAST'
            ELSE 'OPEN'
          END;
        `);
      },
      { persist: false }
    );
    saveDb(db);
  }

  migrated = true;
}

export function listLiveShelters(db: Database, regionCode?: string): LiveShelterRow[] {
  ensurePlatformSchema(db);
  if (regionCode) {
    return queryAll<LiveShelterRow>(
      db,
      `SELECT s.*, r.name AS region_name, r.emergency_phone, MAX(0, s.max_capacity - s.occupied_beds) AS available_beds
       FROM shelters s JOIN regions r ON r.code = s.region_code
       WHERE s.region_code = ? ORDER BY available_beds DESC;`,
      [regionCode]
    );
  }
  return queryAll<LiveShelterRow>(
    db,
    `SELECT s.*, r.name AS region_name, r.emergency_phone, MAX(0, s.max_capacity - s.occupied_beds) AS available_beds
     FROM shelters s JOIN regions r ON r.code = s.region_code
     ORDER BY s.status = 'FULL', available_beds DESC;`
  );
}

export function getReservationByCode(db: Database, ticketCode: string): ReservationLookupRow | null {
  ensurePlatformSchema(db);
  return queryOne<ReservationLookupRow>(
    db,
    `SELECT sr.id, sr.shelter_id, sr.ticket_code, sr.party_size, sr.status, sr.expires_at, sr.created_at,
            s.name AS shelter_name, r.name AS region_name
     FROM shelter_reservations sr
     JOIN shelters s ON s.id = sr.shelter_id
     JOIN regions r ON r.code = s.region_code
     WHERE sr.ticket_code = ?;`,
    [ticketCode]
  );
}

/**
 * Atomic SQL transaction preventing double-booking during mass emergencies.
 */
export function atomicReserveShelterBeds(
  db: Database,
  shelterId: number,
  partySize: number,
  userId: number | null
): { ticketCode: string; shelter: LiveShelterRow; expiresAt: string } {
  ensurePlatformSchema(db);
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 20) {
    throw new Error('Party size must be between 1 and 20.');
  }

  return withTransaction(db, () => {
    const row = queryOne<{ id: number; max_capacity: number; occupied_beds: number; status: string }>(
      db,
      'SELECT id, max_capacity, occupied_beds, status FROM shelters WHERE id = ?;',
      [shelterId]
    );
    if (!row) throw new Error('Shelter not found.');
    if (row.status === 'CLOSED') throw new Error('This shelter is currently closed.');
    if (row.occupied_beds + partySize > row.max_capacity) {
      throw new Error(`Only ${Math.max(0, row.max_capacity - row.occupied_beds)} spots remaining at this shelter.`);
    }

    const ticketCode = generateUniqueTicketCode(db, 'shelter_reservations', 'SH');
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

    const { changes } = executeWrite(
      db,
      'UPDATE shelters SET occupied_beds = occupied_beds + ?, updated_by = ? WHERE id = ? AND occupied_beds + ? <= max_capacity;',
      [partySize, userId, shelterId, partySize],
      { skipPersist: true }
    );
    if (changes === 0) {
      throw new Error('Beds were just filled by another request. Please pick another open camp.');
    }

    executeWrite(
      db,
      'INSERT INTO shelter_reservations (shelter_id, user_id, ticket_code, party_size, status, expires_at) VALUES (?, ?, ?, ?, ?, ?);',
      [shelterId, userId, ticketCode, partySize, 'RESERVED', expiresAt],
      { skipPersist: true }
    );

    const shelter = queryOne<LiveShelterRow>(
      db,
      `SELECT s.*, r.name AS region_name, r.emergency_phone, MAX(0, s.max_capacity - s.occupied_beds) AS available_beds
       FROM shelters s JOIN regions r ON r.code = s.region_code WHERE s.id = ?;`,
      [shelterId]
    );
    if (!shelter) throw new Error('Failed to load updated shelter.');
    return { ticketCode, shelter, expiresAt };
  });
}

export function atomicReleaseReservation(
  db: Database,
  ticketCode: string,
  action: 'CHECKED_IN' | 'RELEASED',
  actorId: number | null
): { shelter: LiveShelterRow; status: string } {
  ensurePlatformSchema(db);
  return withTransaction(db, () => {
    const resRow = queryOne<{ id: number; shelter_id: number; party_size: number; status: string }>(
      db,
      'SELECT id, shelter_id, party_size, status FROM shelter_reservations WHERE ticket_code = ?;',
      [ticketCode]
    );
    if (!resRow) throw new Error('Reservation ticket not found.');
    if (resRow.status === 'RELEASED') throw new Error('Reservation was already released.');

    executeWrite(
      db,
      'UPDATE shelter_reservations SET status = ? WHERE id = ?;',
      [action, resRow.id],
      { skipPersist: true }
    );

    if (action === 'RELEASED') {
      executeWrite(
        db,
        'UPDATE shelters SET occupied_beds = MAX(0, occupied_beds - ?), updated_by = ? WHERE id = ?;',
        [resRow.party_size, actorId, resRow.shelter_id],
        { skipPersist: true }
      );
    }

    const shelter = queryOne<LiveShelterRow>(
      db,
      `SELECT s.*, r.name AS region_name, r.emergency_phone, MAX(0, s.max_capacity - s.occupied_beds) AS available_beds
       FROM shelters s JOIN regions r ON r.code = s.region_code WHERE s.id = ?;`,
      [resRow.shelter_id]
    );
    if (!shelter) throw new Error('Shelter not found.');
    return { shelter, status: action };
  });
}

export function createSosRequest(
  db: Database,
  params: {
    userId: number | null;
    hazardType: string;
    peopleCount: number;
    lat: number;
    lng: number;
    accuracyM?: number | null;
    regionCode?: string | null;
    noteOriginal: string;
    noteEnglish: string;
  }
): SosRequestRow {
  ensurePlatformSchema(db);
  return withTransaction(db, () => {
    const ticketCode = generateUniqueTicketCode(db, 'sos_requests', 'AS');
    const resolvedRegion = params.regionCode?.trim() || inferRegionCode(params.lat, params.lng);
    executeWrite(
      db,
      `INSERT INTO sos_requests (ticket_code, user_id, hazard_type, people_count, lat, lng, accuracy_m, region_code, note_original, note_english, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN');`,
      [
        ticketCode,
        params.userId,
        params.hazardType.slice(0, 60),
        Math.max(1, Math.min(50, Math.round(params.peopleCount))),
        params.lat,
        params.lng,
        params.accuracyM ?? null,
        resolvedRegion,
        params.noteOriginal.slice(0, 320),
        params.noteEnglish.slice(0, 320),
      ],
      { skipPersist: true }
    );
    const created = queryOne<SosRequestRow>(
      db,
      `SELECT sr.*, u.display_name AS responder_name
       FROM sos_requests sr LEFT JOIN users u ON u.id = sr.assigned_responder_id
       WHERE sr.ticket_code = ?;`,
      [ticketCode]
    );
    if (!created) throw new Error('Failed to retrieve created SOS ticket.');
    return created;
  });
}

/**
 * Atomic responder ticket claim (prevents duplicate dispatch when two responders tap simultaneously).
 */
export function atomicClaimSosTicket(
  db: Database,
  ticketCode: string,
  responderId: number,
  etaMin: number
): SosRequestRow {
  ensurePlatformSchema(db);
  const clampedEta = Math.max(1, Math.min(240, Math.round(etaMin)));
  return withTransaction(db, () => {
    const { changes } = executeWrite(
      db,
      `UPDATE sos_requests
       SET status = 'ACKNOWLEDGED', assigned_responder_id = ?, responder_eta_min = ?, updated_at = datetime('now')
       WHERE ticket_code = ? AND status = 'OPEN';`,
      [responderId, clampedEta, ticketCode],
      { skipPersist: true }
    );

    if (changes === 0) {
      throw new Error('This SOS ticket was already claimed or resolved.');
    }

    const row = queryOne<{ id: number }>(db, 'SELECT id FROM sos_requests WHERE ticket_code = ?;', [ticketCode]);
    if (row) {
      executeWrite(
        db,
        'INSERT INTO sos_updates (sos_id, author_id, author_role, message, eta_min) VALUES (?, ?, ?, ?, ?);',
        [row.id, responderId, 'RESPONDER', `Responder claimed ticket. Estimated arrival: ${clampedEta} min.`, clampedEta],
        { skipPersist: true }
      );
    }

    const updated = queryOne<SosRequestRow>(
      db,
      `SELECT sr.*, u.display_name AS responder_name
       FROM sos_requests sr LEFT JOIN users u ON u.id = sr.assigned_responder_id
       WHERE sr.ticket_code = ?;`,
      [ticketCode]
    );
    if (!updated) throw new Error('Ticket not found after claim.');
    return updated;
  });
}

export function getPublicSosSummary(db: Database): Array<{ region_code: string; active_count: number }> {
  ensurePlatformSchema(db);
  return queryAll<{ region_code: string; active_count: number }>(
    db,
    `SELECT COALESCE(region_code, 'IN-OTHER') AS region_code, COUNT(*) AS active_count
     FROM sos_requests
     WHERE status IN ('OPEN', 'ACKNOWLEDGED', 'DISPATCHED')
     GROUP BY region_code;`
  );
}
