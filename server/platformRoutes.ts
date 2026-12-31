import type express from 'express';
import { getDb, executeWrite, getDbHealth, queryAll, queryOne, verifyAndBackupDb } from './db.ts';
import {
  atomicClaimSosTicket,
  atomicReleaseReservation,
  atomicReserveShelterBeds,
  createSosRequest,
  ensurePlatformSchema,
  getPublicSosSummary,
  getReservationByCode,
  inferRegionCode,
  listLiveShelters,
  type SosRequestRow,
} from './platformDb.ts';
import {
  clearSessionCookie,
  getAuthUser,
  isSafeMutationOrigin,
  setSessionCookie,
  signSessionToken,
  upsertGoogleUser,
  verifyGoogleIdToken,
} from './auth.ts';

// ── In-memory Server-Sent Events (SSE) broadcaster ──────────────────────────
const sseClients = new Set<express.Response>();

function broadcastSse(event: string, payload: unknown): void {
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(frame);
    } catch {
      sseClients.delete(res);
    }
  }
}

// ── Lightweight per-IP rate limiter (zero extra deps) ───────────────────────
const buckets = new Map<string, { count: number; resetAt: number }>();
const MAX_BUCKETS = 2000;

function rateLimit(key: string, maxPerMin: number): boolean {
  const now = Date.now();
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, v] of buckets) {
      if (now > v.resetAt) buckets.delete(k);
    }
    if (buckets.size > MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey) buckets.delete(oldestKey);
    }
  }
  const entry = buckets.get(key);
  if (!entry || now > entry.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= maxPerMin) return false;
  entry.count += 1;
  return true;
}

function isValidTicketCode(raw: string): boolean {
  return /^[A-Za-z0-9_-]{4,24}$/.test(raw);
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function validLatLng(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return null;
  return { lat: la, lng: ln };
}

export function registerPlatformRoutes(app: express.Application): void {
  // ── SSE Real-Time Push Stream ──────────────────────────────────────────────
  app.get('/api/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
    sseClients.add(res);
    const ping = setInterval(() => {
      try {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        clearInterval(ping);
        sseClients.delete(res);
      }
    }, 25_000);
    req.on('close', () => {
      clearInterval(ping);
      sseClients.delete(res);
    });
  });

  // ── Live Platform SQL Health & Telemetry Summary ───────────────────────────
  app.get('/api/platform/status', async (_req, res) => {
    const db = await getDb();
    ensurePlatformSchema(db);
    const stats = queryOne<Record<string, number>>(
      db,
      `SELECT
        (SELECT COUNT(*) FROM regions) AS regions,
        (SELECT COUNT(*) FROM shelters) AS shelters,
        (SELECT COUNT(*) FROM shelters WHERE status IN ('OPEN','FILLING_FAST')) AS open_shelters,
        (SELECT COALESCE(SUM(MAX(0, max_capacity - occupied_beds)), 0) FROM shelters WHERE status != 'CLOSED') AS available_beds,
        (SELECT COUNT(*) FROM shelter_reservations WHERE status = 'RESERVED') AS active_reservations,
        (SELECT COUNT(*) FROM sos_requests WHERE status IN ('OPEN','ACKNOWLEDGED','DISPATCHED')) AS open_sos,
        (SELECT COUNT(*) FROM sos_requests) AS total_sos,
        (SELECT COUNT(*) FROM audit_logs) AS audit_logs;`
    );
    res.json({
      ok: true,
      db_engine: 'SQLite (sql.js WASM) • Postgres PostGIS Schema Ready',
      db_health: getDbHealth(db),
      sse_clients: sseClients.size,
      checked_at: new Date().toISOString(),
      counts: stats ?? {},
    });
  });

  app.post('/api/platform/db/verify', async (req, res) => {
    if (!isSafeMutationOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    if (!rateLimit(`dbverify:${req.ip}`, 20)) {
      res.status(429).json({ error: 'Please wait a moment before running another integrity check.' });
      return;
    }
    try {
      const db = await getDb();
      ensurePlatformSchema(db);
      const report = verifyAndBackupDb(db);
      res.status(report.ok ? 200 : 500).json(report);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Database verification failed.' });
    }
  });

  app.get('/api/admin/audit-logs', async (req, res) => {
    const db = await getDb();
    const user = getAuthUser(req, db);
    if (!user || (user.role !== 'RESPONDER' && user.role !== 'ADMIN')) {
      res.status(403).json({ error: 'Responder or Admin role required.' });
      return;
    }
    const logs = queryAll(db, 'SELECT id, entity_type, entity_id, action, old_json, new_json, actor_id, created_at FROM audit_logs ORDER BY id DESC LIMIT 40;');
    res.json({ logs });
  });

  // ── Worldwide Google Identity Services Auth ────────────────────────────────
  app.get('/api/auth/me', async (req, res) => {
    const db = await getDb();
    ensurePlatformSchema(db);
    const user = getAuthUser(req, db);
    const googleConfigured = Boolean(process.env.VITE_GOOGLE_CLIENT_ID?.trim());
    res.json({ user, googleConfigured });
  });

  app.post('/api/auth/google', async (req, res) => {
    if (!isSafeMutationOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    const clientId = process.env.VITE_GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
      res.status(503).json({ error: 'Google Sign-In is not configured (set VITE_GOOGLE_CLIENT_ID).' });
      return;
    }
    const credential = typeof req.body?.credential === 'string' ? req.body.credential.trim() : '';
    if (!credential) {
      res.status(400).json({ error: 'Missing Google ID token.' });
      return;
    }
    try {
      const claims = await verifyGoogleIdToken(credential, clientId);
      const db = await getDb();
      const user = upsertGoogleUser(db, claims);
      const token = signSessionToken(user);
      setSessionCookie(res, token);
      res.json({ user });
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Google verification failed.' });
    }
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.post('/api/auth/request-access', async (req, res) => {
    if (!isSafeMutationOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    const db = await getDb();
    const user = getAuthUser(req, db);
    if (!user) {
      res.status(401).json({ error: 'Please sign in first.' });
      return;
    }
    const role = req.body?.requested_role === 'RESPONDER' ? 'RESPONDER' : 'VOLUNTEER';
    const org = typeof req.body?.organization === 'string' ? req.body.organization.trim().slice(0, 120) : '';
    const notes = typeof req.body?.district_notes === 'string' ? req.body.district_notes.trim().slice(0, 240) : '';
    if (!org) {
      res.status(400).json({ error: 'Organization name is required.' });
      return;
    }
    executeWrite(
      db,
      'INSERT INTO access_requests (user_id, requested_role, organization, district_notes, status) VALUES (?, ?, ?, ?, ?);',
      [user.id, role, org, notes, 'PENDING']
    );
    res.status(201).json({ ok: true, status: 'PENDING' });
  });

  // ── Live Shelters API (Atomic Transactions) ────────────────────────────────
  app.get('/api/shelters/live', async (req, res) => {
    const db = await getDb();
    const region = typeof req.query.region === 'string' ? req.query.region.trim().slice(0, 16) : undefined;
    res.json({
      shelters: listLiveShelters(db, region || undefined),
      updated_at: new Date().toISOString(),
    });
  });

  app.post('/api/shelters/:id/reserve', async (req, res) => {
    if (!isSafeMutationOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    if (!rateLimit(`reserve:${req.ip}`, 30)) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    const shelterId = Number(req.params.id);
    const partySize = Number(req.body?.party_size ?? 1);
    if (!Number.isInteger(shelterId) || shelterId < 1) {
      res.status(400).json({ error: 'Invalid shelter ID.' });
      return;
    }
    try {
      const db = await getDb();
      const user = getAuthUser(req, db);
      const result = atomicReserveShelterBeds(db, shelterId, partySize, user?.id ?? null);
      broadcastSse('shelter_update', result.shelter);
      res.status(201).json(result);
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to reserve shelter beds.' });
    }
  });

  app.get('/api/reservations/:ticketCode', async (req, res) => {
    const db = await getDb();
    const code = String(req.params.ticketCode).trim();
    if (!isValidTicketCode(code)) {
      res.status(400).json({ error: 'Invalid reservation ticket format.' });
      return;
    }
    const reservation = getReservationByCode(db, code);
    if (!reservation) {
      res.status(404).json({ error: 'Reservation ticket not found.' });
      return;
    }
    res.json({ reservation });
  });

  app.post('/api/reservations/:ticketCode/action', async (req, res) => {
    if (!isSafeMutationOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    const action = req.body?.action === 'CHECKED_IN' ? 'CHECKED_IN' : req.body?.action === 'RELEASED' ? 'RELEASED' : null;
    if (!action) {
      res.status(400).json({ error: 'Action must be CHECKED_IN or RELEASED.' });
      return;
    }
    try {
      const db = await getDb();
      const user = getAuthUser(req, db);
      const result = atomicReleaseReservation(db, String(req.params.ticketCode).slice(0, 24), action, user?.id ?? null);
      broadcastSse('shelter_update', result.shelter);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update reservation.' });
    }
  });

  // ── Two-Way SOS API (Guest Instant + Responder RBAC) ───────────────────────
  app.get('/api/sos/public-summary', async (_req, res) => {
    const db = await getDb();
    res.json({ regions: getPublicSosSummary(db), updated_at: new Date().toISOString() });
  });

  app.post('/api/sos', async (req, res) => {
    if (!isSafeMutationOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    if (!rateLimit(`sos:${req.ip}`, 20)) {
      res.status(429).json({ error: 'Rate limit reached. If urgent, dial 112 immediately.' });
      return;
    }
    const coords = validLatLng(req.body?.lat, req.body?.lng ?? req.body?.lon);
    if (!coords) {
      res.status(400).json({ error: 'Valid GPS coordinates are required.' });
      return;
    }
    try {
      const db = await getDb();
      const user = getAuthUser(req, db);
      const ticket = createSosRequest(db, {
        userId: user?.id ?? null,
        hazardType: String(req.body?.hazard_type ?? req.body?.emergencyType ?? 'Emergency'),
        peopleCount: Number(req.body?.people_count ?? req.body?.peopleCount ?? 1),
        lat: coords.lat,
        lng: coords.lng,
        accuracyM: Number.isFinite(Number(req.body?.accuracy_m)) ? Number(req.body.accuracy_m) : null,
        regionCode:
          typeof req.body?.region_code === 'string' && req.body.region_code.trim()
            ? req.body.region_code.trim().slice(0, 12)
            : inferRegionCode(coords.lat, coords.lng),
        noteOriginal: String(req.body?.note_original ?? req.body?.note ?? ''),
        noteEnglish: String(req.body?.note_english ?? req.body?.note ?? ''),
      });
      // Only aggregate counts are pushed publicly (privacy safeguard)
      broadcastSse('sos_summary', { regions: getPublicSosSummary(db) });
      broadcastSse('sos_ticket', { ticket_code: ticket.ticket_code, status: ticket.status, eta: ticket.responder_eta_min });
      res.status(201).json({ ticket });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to save SOS ticket.' });
    }
  });

  app.get('/api/sos/ticket/:ticketCode', async (req, res) => {
    const db = await getDb();
    ensurePlatformSchema(db);
    const code = String(req.params.ticketCode).trim();
    if (!isValidTicketCode(code)) {
      res.status(400).json({ error: 'Invalid SOS ticket format.' });
      return;
    }
    const ticket = queryOne<SosRequestRow>(
      db,
      `SELECT sr.id, sr.ticket_code, sr.hazard_type, sr.people_count, sr.status, sr.responder_eta_min,
              sr.created_at, sr.updated_at, u.display_name AS responder_name
       FROM sos_requests sr LEFT JOIN users u ON u.id = sr.assigned_responder_id
       WHERE sr.ticket_code = ?;`,
      [code]
    );
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    const updates = queryAll(
      db,
      'SELECT id, author_role, message, eta_min, created_at FROM sos_updates WHERE sos_id = ? ORDER BY created_at ASC;',
      [ticket.id]
    );
    res.json({ ticket, updates });
  });

  app.get('/api/sos/queue', async (req, res) => {
    const db = await getDb();
    const user = getAuthUser(req, db);
    if (!user || (user.role !== 'RESPONDER' && user.role !== 'ADMIN')) {
      res.status(403).json({ error: 'Responder or Admin role required.' });
      return;
    }
    const queue = queryAll<SosRequestRow>(db, 'SELECT * FROM v_active_sos_queue;');
    res.json({ queue });
  });

  app.post('/api/sos/:ticketCode/claim', async (req, res) => {
    if (!isSafeMutationOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    const db = await getDb();
    const user = getAuthUser(req, db);
    if (!user || (user.role !== 'RESPONDER' && user.role !== 'ADMIN')) {
      res.status(403).json({ error: 'Responder or Admin role required.' });
      return;
    }
    const etaMin = Number(req.body?.eta_min ?? 15);
    try {
      const updated = atomicClaimSosTicket(db, String(req.params.ticketCode).slice(0, 24), user.id, etaMin);
      broadcastSse('sos_ticket', {
        ticket_code: updated.ticket_code,
        status: updated.status,
        eta: updated.responder_eta_min,
        responder_name: updated.responder_name,
      });
      res.json({ ticket: updated });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to claim ticket.' });
    }
  });

  app.post('/api/sos/:ticketCode/update', async (req, res) => {
    if (!isSafeMutationOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    const db = await getDb();
    const user = getAuthUser(req, db);
    if (!user || (user.role !== 'RESPONDER' && user.role !== 'ADMIN')) {
      res.status(403).json({ error: 'Responder or Admin role required.' });
      return;
    }
    const status = req.body?.status;
    const valid = ['ACKNOWLEDGED', 'DISPATCHED', 'RESOLVED', 'CANCELLED'];
    if (!valid.includes(status)) {
      res.status(400).json({ error: 'Invalid status transition.' });
      return;
    }
    const code = String(req.params.ticketCode).slice(0, 24);
    const note = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 240) : `Status updated to ${status}`;
    const eta = Number.isFinite(Number(req.body?.eta_min)) ? Math.max(0, Math.min(240, Math.round(Number(req.body.eta_min)))) : null;
    executeWrite(
      db,
      `UPDATE sos_requests SET status = ?, responder_eta_min = COALESCE(?, responder_eta_min), updated_at = datetime('now') WHERE ticket_code = ?;`,
      [status, eta, code]
    );
    const row = queryOne<{ id: number }>(db, 'SELECT id FROM sos_requests WHERE ticket_code = ?;', [code]);
    if (row) {
      executeWrite(
        db,
        'INSERT INTO sos_updates (sos_id, author_id, author_role, message, eta_min) VALUES (?, ?, ?, ?, ?);',
        [row.id, user.id, user.role, note, eta]
      );
    }
    broadcastSse('sos_ticket', { ticket_code: code, status, eta, message: note });
    broadcastSse('sos_summary', { regions: getPublicSosSummary(db) });
    res.json({ ok: true, ticket_code: code, status, eta });
  });

  // ── Keyless Live OpenStreetMap Overpass Nearby Facilities Proxy ────────────
  const facilitiesCache = new Map<string, { ts: number; data: unknown }>();

  app.get('/api/facilities/nearby', async (req, res) => {
    if (!rateLimit(`ovp:${req.ip}`, 15)) {
      res.status(429).json({ error: 'Nearby lookup rate limited. Try again shortly.' });
      return;
    }
    const coords = validLatLng(req.query.lat, req.query.lng);
    if (!coords) {
      res.status(400).json({ error: 'Valid lat/lng query parameters required.' });
      return;
    }
    const radiusM = Math.max(1000, Math.min(10000, Math.round(Number(req.query.radius ?? 5000))));
    const cacheKey = `${coords.lat.toFixed(2)},${coords.lng.toFixed(2)},${radiusM}`;
    const hit = facilitiesCache.get(cacheKey);
    if (hit && Date.now() - hit.ts < 300_000) {
      res.json(hit.data);
      return;
    }

    const query = `[out:json][timeout:6];(
      node["amenity"~"hospital|clinic|pharmacy|police|fire_station|community_centre"](around:${radiusM},${coords.lat},${coords.lng});
      way["amenity"~"hospital|clinic|police|fire_station|community_centre"](around:${radiusM},${coords.lat},${coords.lng});
    );out center 24;`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      const ovpRes = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      if (!ovpRes.ok) throw new Error('Overpass API busy');
      const json = (await ovpRes.json()) as {
        elements?: Array<{
          id: number;
          lat?: number;
          lon?: number;
          center?: { lat: number; lon: number };
          tags?: Record<string, string>;
        }>;
      };
      const items = (json.elements ?? [])
        .map((el) => {
          const lat = el.lat ?? el.center?.lat;
          const lng = el.lon ?? el.center?.lon;
          const name = el.tags?.name || el.tags?.operator;
          const amenity = el.tags?.amenity || 'facility';
          if (typeof lat !== 'number' || typeof lng !== 'number' || !name) return null;
          return {
            id: `osm-${el.id}`,
            name,
            amenity,
            lat,
            lng,
            phone: el.tags?.phone || el.tags?.['contact:phone'] || null,
            distance_km: Number(haversineKm(coords.lat, coords.lng, lat, lng).toFixed(2)),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => a.distance_km - b.distance_km)
        .slice(0, 18);

      const payload = {
        mode: 'REAL MAP FACILITY',
        fetched_at: new Date().toISOString(),
        attribution: '© OpenStreetMap contributors',
        facilities: items,
      };
      facilitiesCache.set(cacheKey, { ts: Date.now(), data: payload });
      res.json(payload);
    } catch {
      res.json({
        mode: 'UNAVAILABLE',
        fetched_at: new Date().toISOString(),
        attribution: '© OpenStreetMap contributors',
        facilities: [],
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // ── Keyless OSRM Street-Following Routing Proxy (Haversine Fallback) ───────
  app.get('/api/route/osrm', async (req, res) => {
    const from = validLatLng(req.query.fromLat, req.query.fromLng);
    const to = validLatLng(req.query.toLat, req.query.toLng);
    if (!from || !to) {
      res.status(400).json({ error: 'Valid from/to coordinates required.' });
      return;
    }
    const mode = req.query.mode === 'driving' ? 'driving' : 'foot';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const url = `https://router.project-osrm.org/route/v1/${mode}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
      const r = await fetch(url, { signal: controller.signal });
      if (!r.ok) throw new Error('OSRM unavailable');
      const data = (await r.json()) as {
        routes?: Array<{ distance: number; duration: number; geometry: { type: 'LineString'; coordinates: number[][] } }>;
      };
      const best = data.routes?.[0];
      if (!best) throw new Error('No street route returned');
      res.json({
        source: 'OSRM',
        mode,
        distance_km: Number((best.distance / 1000).toFixed(2)),
        duration_min: Math.max(1, Math.round(best.duration / 60)),
        geometry: best.geometry,
      });
    } catch {
      const distKm = haversineKm(from.lat, from.lng, to.lat, to.lng);
      res.json({
        source: 'HAVERSINE_FALLBACK',
        mode,
        distance_km: Number(distKm.toFixed(2)),
        duration_min: Math.max(1, Math.round((distKm / (mode === 'driving' ? 32 : 4.5)) * 60)),
        geometry: {
          type: 'LineString',
          coordinates: [
            [from.lng, from.lat],
            [to.lng, to.lat],
          ],
        },
      });
    } finally {
      clearTimeout(timer);
    }
  });
}
