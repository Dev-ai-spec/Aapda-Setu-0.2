import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import {
  getDb,
  queryAll,
  queryOne,
  executeWrite,
  runSafeSelectQuery,
  getSchemaOverview,
} from './server/db.ts';
import { buildPythonBundleFiles, buildPythonBundleZip } from './server/pythonBundle.ts';
import { getLiveFeeds } from './server/liveFeeds.ts';
import { findSafestRouteToOpenCamp, type CampCandidate, type HazardPoint } from './server/intelligence.ts';
import { generateSituationReportPdf, type SituationReportPayload } from './server/situationReport.ts';
import { registerPlatformRoutes } from './server/platformRoutes.ts';
import { isSafeMutationOrigin } from './server/auth.ts';

const VALID_TYPES = new Set([
  'Flood',
  'Cyclone',
  'Earthquake',
  'Landslide',
  'Heatwave',
  'Drought',
  'Industrial',
]);
const VALID_SEVERITIES = new Set(['Critical', 'High', 'Moderate', 'Low']);
const VALID_STATUSES = new Set(['Active', 'Monitoring', 'Contained', 'Resolved']);
const VALID_MISSION_STATUSES = new Set(['En Route', 'On Station', 'Returning', 'Completed']);
const VALID_AGENCIES = new Set(['IMD', 'NDMA', 'CWC', 'INCOIS', 'SDMA']);
const VALID_ALERT_LEVELS = new Set(['Red', 'Orange', 'Yellow']);

function parsePositiveInt(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parseFiniteNumber(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function asCleanString(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function safeHttpUrl(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : fallback;
  } catch {
    return fallback;
  }
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

const apiBuckets = new Map<string, { count: number; resetAt: number }>();
const MAX_API_BUCKETS = 2000;

function checkGlobalApiRateLimit(ip: string, maxPerMin = 180): boolean {
  const now = Date.now();
  if (apiBuckets.size > MAX_API_BUCKETS) {
    for (const [k, v] of apiBuckets) {
      if (now > v.resetAt) apiBuckets.delete(k);
    }
    if (apiBuckets.size > MAX_API_BUCKETS) {
      const oldestKey = apiBuckets.keys().next().value;
      if (oldestKey) apiBuckets.delete(oldestKey);
    }
  }
  const entry = apiBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    apiBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= maxPerMin) return false;
  entry.count += 1;
  return true;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline HTTP security headers (iframe-compatible: avoids X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), payment=(), usb=(), magnetometer=()');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Bounded global API rate limit against flooding / DoS
  app.use('/api', (req, res, next) => {
    if (req.path === '/stream') return next();
    const clientIp = req.ip || 'unknown';
    if (!checkGlobalApiRateLimit(clientIp, 180)) {
      res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
      return;
    }
    next();
  });

  // Origin check on all state-changing API requests (CSRF safeguard)
  app.use('/api', (req, res, next) => {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
      if (!isSafeMutationOrigin(req)) {
        res.status(403).json({ error: 'Cross-origin request rejected.' });
        return;
      }
    }
    next();
  });

  app.use(express.json({ limit: '256kb' }));
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    next(err);
  });

  // Warm up SQLite DB lazily on first request or before listening
  await getDb();

  app.get('/api/overview', async (_req, res) => {
    try {
      const db = await getDb();
      const summary = queryOne<Record<string, number>>(
        db,
        `
        SELECT
          COUNT(CASE WHEN status = 'Active' THEN 1 END) AS active_incidents,
          COUNT(CASE WHEN status != 'Resolved' AND severity = 'Critical' THEN 1 END) AS critical_incidents,
          COALESCE(SUM(CASE WHEN status != 'Resolved' THEN affected_count ELSE 0 END), 0) AS total_affected,
          (SELECT COUNT(*) FROM ndrf_teams WHERE availability = 'Deployed') AS deployed_teams,
          (SELECT COUNT(*) FROM ndrf_teams) AS total_teams,
          (SELECT COALESCE(SUM(current_occupancy), 0) FROM relief_camps) AS camp_occupancy,
          (SELECT COALESCE(SUM(capacity), 0) FROM relief_camps) AS camp_capacity,
          (SELECT COUNT(*) FROM resources WHERE quantity_available < reorder_threshold) AS low_stock_items,
          (SELECT COUNT(*) FROM alerts WHERE is_active = 1) AS active_alerts
        FROM disasters;
        `
      );
      const by_type = queryAll(
        db,
        `SELECT disaster_type, COUNT(*) AS count, COALESCE(SUM(affected_count), 0) AS affected
         FROM disasters WHERE status != 'Resolved'
         GROUP BY disaster_type ORDER BY affected DESC;`
      );
      const by_region = queryAll(
        db,
        `SELECT s.region, COUNT(d.disaster_id) AS count, COALESCE(SUM(d.affected_count), 0) AS affected
         FROM states s
         LEFT JOIN disasters d ON d.state_id = s.state_id AND d.status != 'Resolved'
         GROUP BY s.region ORDER BY affected DESC;`
      );
      res.json({ ...summary, by_type, by_region });
    } catch (err) {
      console.error('Overview error:', err);
      res.status(500).json({ error: 'Unable to load overview statistics.' });
    }
  });

  app.get('/api/states', async (_req, res) => {
    try {
      const db = await getDb();
      const states = queryAll(db, 'SELECT * FROM states ORDER BY name ASC;');
      res.json(states);
    } catch (err) {
      console.error('States error:', err);
      res.status(500).json({ error: 'Unable to load states.' });
    }
  });

  app.get('/api/disasters', async (req, res) => {
    try {
      const db = await getDb();
      const clauses: string[] = [];
      const params: Array<string | number> = [];

      const type = asCleanString(req.query.type, 40);
      if (type && VALID_TYPES.has(type)) {
        clauses.push('d.disaster_type = ?');
        params.push(type);
      }
      const severity = asCleanString(req.query.severity, 20);
      if (severity && VALID_SEVERITIES.has(severity)) {
        clauses.push('d.severity = ?');
        params.push(severity);
      }
      const status = asCleanString(req.query.status, 20);
      if (status && VALID_STATUSES.has(status)) {
        clauses.push('d.status = ?');
        params.push(status);
      }
      const stateId = parsePositiveInt(req.query.state_id);
      if (stateId) {
        clauses.push('d.state_id = ?');
        params.push(stateId);
      }
      const search = asCleanString(req.query.q, 80);
      if (search) {
        clauses.push("(d.title LIKE ? ESCAPE '\\' OR d.district LIKE ? ESCAPE '\\' OR s.name LIKE ? ESCAPE '\\')");
        const like = `%${escapeLikePattern(search)}%`;
        params.push(like, like, like);
      }

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = queryAll(
        db,
        `
        SELECT d.*, s.name AS state_name, s.code AS state_code, s.region
        FROM disasters d
        JOIN states s ON s.state_id = d.state_id
        ${whereSql}
        ORDER BY
          CASE d.status WHEN 'Active' THEN 1 WHEN 'Monitoring' THEN 2 WHEN 'Contained' THEN 3 ELSE 4 END,
          CASE d.severity WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 WHEN 'Moderate' THEN 3 ELSE 4 END,
          d.reported_at DESC;
        `,
        params
      );
      res.json(rows);
    } catch (err) {
      console.error('Disasters list error:', err);
      res.status(500).json({ error: 'Unable to load disaster records.' });
    }
  });

  app.get('/api/disasters/:id', async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid disaster ID.' });

      const db = await getDb();
      const disaster = queryOne<Record<string, unknown>>(
        db,
        `SELECT d.*, s.name AS state_name, s.code AS state_code, s.region
         FROM disasters d JOIN states s ON s.state_id = d.state_id
         WHERE d.disaster_id = ?;`,
        [id]
      );
      if (!disaster) return res.status(404).json({ error: 'Incident not found.' });

      const state = queryOne(db, 'SELECT * FROM states WHERE state_id = ?;', [
        Number(disaster.state_id),
      ]);
      const deployments = queryAll(
        db,
        `SELECT dp.*, t.battalion_code, t.base_city, t.personnel_count, t.specialty
         FROM deployments dp
         JOIN ndrf_teams t ON t.team_id = dp.team_id
         WHERE dp.disaster_id = ?
         ORDER BY dp.deployed_at DESC;`,
        [id]
      );
      const camps = queryAll(
        db,
        `SELECT c.*, s.name AS state_name
         FROM relief_camps c JOIN states s ON s.state_id = c.state_id
         WHERE c.disaster_id = ?
         ORDER BY c.current_occupancy DESC;`,
        [id]
      );
      const alerts = queryAll(
        db,
        `SELECT a.*, s.name AS state_name
         FROM alerts a JOIN states s ON s.state_id = a.state_id
         WHERE a.disaster_id = ?
         ORDER BY a.issued_at DESC;`,
        [id]
      );
      res.json({ disaster, state, deployments, camps, alerts });
    } catch (err) {
      console.error('Disaster detail error:', err);
      res.status(500).json({ error: 'Unable to load incident detail.' });
    }
  });

  app.post('/api/disasters', async (req, res) => {
    try {
      const title = asCleanString(req.body?.title, 120);
      const disaster_type = asCleanString(req.body?.disaster_type, 30);
      const severity = asCleanString(req.body?.severity, 20);
      const status = asCleanString(req.body?.status || 'Active', 20);
      const state_id = parsePositiveInt(req.body?.state_id);
      const district = asCleanString(req.body?.district, 80);
      const lat = parseFiniteNumber(req.body?.lat);
      const lon = parseFiniteNumber(req.body?.lon);
      const affected_count = Math.max(0, Math.round(Number(req.body?.affected_count ?? 0)));
      const casualties = Math.max(0, Math.round(Number(req.body?.casualties ?? 0)));
      const summary = asCleanString(req.body?.summary, 600) || 'Field incident logged for verification.';

      if (!title || !district || !state_id || lat === null || lon === null) {
        return res.status(400).json({ error: 'Title, district, state, latitude, and longitude are required.' });
      }
      if (!VALID_TYPES.has(disaster_type) || !VALID_SEVERITIES.has(severity) || !VALID_STATUSES.has(status)) {
        return res.status(400).json({ error: 'Invalid disaster type, severity, or status.' });
      }
      if (lat < 5 || lat > 38 || lon < 67 || lon > 98) {
        return res.status(400).json({ error: 'Coordinates must fall within India bounds (Lat 5–38, Lon 67–98).' });
      }
      if (!Number.isFinite(affected_count) || !Number.isFinite(casualties) || affected_count > 1_000_000_000 || casualties > 100_000_000) {
        return res.status(400).json({ error: 'Counts must be valid numbers within realistic bounds.' });
      }

      const db = await getDb();
      const stateExists = queryOne(db, 'SELECT state_id FROM states WHERE state_id = ?;', [state_id]);
      if (!stateExists) return res.status(400).json({ error: 'Selected state does not exist.' });

      const reported_at = new Date().toISOString();
      const { lastId } = executeWrite(
        db,
        `INSERT INTO disasters
          (title, disaster_type, severity, status, state_id, district, lat, lon, affected_count, casualties, reported_at, summary)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        [title, disaster_type, severity, status, state_id, district, lat, lon, affected_count, casualties, reported_at, summary]
      );

      const created = queryOne(
        db,
        `SELECT d.*, s.name AS state_name, s.code AS state_code, s.region
         FROM disasters d JOIN states s ON s.state_id = d.state_id
         WHERE d.disaster_id = ?;`,
        [lastId]
      );
      res.status(201).json(created);
    } catch (err) {
      console.error('Create disaster error:', err);
      res.status(500).json({ error: 'Unable to save incident.' });
    }
  });

  app.patch('/api/disasters/:id', async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid disaster ID.' });
      const db = await getDb();
      const existing = queryOne<Record<string, unknown>>(
        db,
        'SELECT * FROM disasters WHERE disaster_id = ?;',
        [id]
      );
      if (!existing) return res.status(404).json({ error: 'Incident not found.' });

      const title = req.body?.title !== undefined ? asCleanString(req.body.title, 120) : String(existing.title);
      const disaster_type =
        req.body?.disaster_type !== undefined
          ? asCleanString(req.body.disaster_type, 30)
          : String(existing.disaster_type);
      const severity =
        req.body?.severity !== undefined ? asCleanString(req.body.severity, 20) : String(existing.severity);
      const status =
        req.body?.status !== undefined ? asCleanString(req.body.status, 20) : String(existing.status);
      const state_id =
        req.body?.state_id !== undefined ? parsePositiveInt(req.body.state_id) : Number(existing.state_id);
      const district =
        req.body?.district !== undefined ? asCleanString(req.body.district, 80) : String(existing.district);
      const lat = req.body?.lat !== undefined ? parseFiniteNumber(req.body.lat) : Number(existing.lat);
      const lon = req.body?.lon !== undefined ? parseFiniteNumber(req.body.lon) : Number(existing.lon);
      const affected_count =
        req.body?.affected_count !== undefined
          ? Math.max(0, Math.round(Number(req.body.affected_count)))
          : Number(existing.affected_count);
      const casualties =
        req.body?.casualties !== undefined
          ? Math.max(0, Math.round(Number(req.body.casualties)))
          : Number(existing.casualties);
      const summary =
        req.body?.summary !== undefined ? asCleanString(req.body.summary, 600) : String(existing.summary);

      if (!title || !district || !state_id || lat === null || lon === null) {
        return res.status(400).json({ error: 'Invalid incident fields.' });
      }
      if (lat < 5 || lat > 38 || lon < 67 || lon > 98) {
        return res.status(400).json({ error: 'Coordinates must fall within India bounds (Lat 5–38, Lon 67–98).' });
      }
      if (!Number.isFinite(affected_count) || !Number.isFinite(casualties) || affected_count > 1_000_000_000 || casualties > 100_000_000) {
        return res.status(400).json({ error: 'Counts must be valid numbers within realistic bounds.' });
      }
      if (!VALID_TYPES.has(disaster_type) || !VALID_SEVERITIES.has(severity) || !VALID_STATUSES.has(status)) {
        return res.status(400).json({ error: 'Invalid enum value for type, severity, or status.' });
      }

      executeWrite(
        db,
        `UPDATE disasters
         SET title = ?, disaster_type = ?, severity = ?, status = ?, state_id = ?,
             district = ?, lat = ?, lon = ?, affected_count = ?, casualties = ?, summary = ?
         WHERE disaster_id = ?;`,
        [title, disaster_type, severity, status, state_id, district, lat, lon, affected_count, casualties, summary, id]
      );

      const updated = queryOne(
        db,
        `SELECT d.*, s.name AS state_name, s.code AS state_code, s.region
         FROM disasters d JOIN states s ON s.state_id = d.state_id
         WHERE d.disaster_id = ?;`,
        [id]
      );
      res.json(updated);
    } catch (err) {
      console.error('Update disaster error:', err);
      res.status(500).json({ error: 'Unable to update incident.' });
    }
  });

  app.delete('/api/disasters/:id', async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid disaster ID.' });
      const db = await getDb();
      const { changes } = executeWrite(db, 'DELETE FROM disasters WHERE disaster_id = ?;', [id]);
      if (changes === 0) return res.status(404).json({ error: 'Incident not found.' });
      res.json({ deleted: true, disaster_id: id });
    } catch (err) {
      console.error('Delete disaster error:', err);
      res.status(500).json({ error: 'Unable to delete incident.' });
    }
  });

  app.get('/api/ndrf-teams', async (_req, res) => {
    try {
      const db = await getDb();
      const rows = queryAll(
        db,
        `SELECT t.*, s.name AS state_name,
                dp.deployment_id,
                dp.disaster_id AS active_disaster_id,
                d.title AS active_disaster_title
         FROM ndrf_teams t
         JOIN states s ON s.state_id = t.state_id
         LEFT JOIN deployments dp ON dp.team_id = t.team_id AND dp.mission_status IN ('En Route', 'On Station')
         LEFT JOIN disasters d ON d.disaster_id = dp.disaster_id
         ORDER BY t.battalion_code ASC;`
      );
      res.json(rows);
    } catch (err) {
      console.error('NDRF list error:', err);
      res.status(500).json({ error: 'Unable to load NDRF battalions.' });
    }
  });

  app.post('/api/deployments', async (req, res) => {
    try {
      const disaster_id = parsePositiveInt(req.body?.disaster_id);
      const team_id = parsePositiveInt(req.body?.team_id);
      const mission_notes =
        asCleanString(req.body?.mission_notes, 300) || 'Rapid response deployment dispatched from control room.';
      if (!disaster_id || !team_id) {
        return res.status(400).json({ error: 'Both disaster_id and team_id are required.' });
      }
      const db = await getDb();
      const team = queryOne<{ availability: string }>(db, 'SELECT availability FROM ndrf_teams WHERE team_id = ?;', [team_id]);
      if (!team) return res.status(404).json({ error: 'NDRF team not found.' });
      const disaster = queryOne(db, 'SELECT disaster_id FROM disasters WHERE disaster_id = ?;', [disaster_id]);
      if (!disaster) return res.status(404).json({ error: 'Incident not found.' });

      const { lastId } = executeWrite(
        db,
        `INSERT INTO deployments (disaster_id, team_id, deployed_at, mission_notes, mission_status)
         VALUES (?, ?, ?, ?, 'En Route');`,
        [disaster_id, team_id, new Date().toISOString(), mission_notes]
      );
      executeWrite(db, "UPDATE ndrf_teams SET availability = 'Deployed' WHERE team_id = ?;", [team_id]);
      res.status(201).json({ deployment_id: lastId, disaster_id, team_id, mission_status: 'En Route' });
    } catch (err) {
      console.error('Create deployment error:', err);
      res.status(500).json({ error: 'Unable to dispatch NDRF team.' });
    }
  });

  app.patch('/api/deployments/:id', async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      const mission_status = asCleanString(req.body?.mission_status, 24);
      if (!id || !VALID_MISSION_STATUSES.has(mission_status)) {
        return res.status(400).json({ error: 'Invalid deployment ID or mission status.' });
      }
      const db = await getDb();
      const existing = queryOne<{ team_id: number }>(db, 'SELECT team_id FROM deployments WHERE deployment_id = ?;', [id]);
      if (!existing) return res.status(404).json({ error: 'Deployment not found.' });

      executeWrite(db, 'UPDATE deployments SET mission_status = ? WHERE deployment_id = ?;', [mission_status, id]);
      if (mission_status === 'Completed' || mission_status === 'Returning') {
        executeWrite(
          db,
          'UPDATE ndrf_teams SET availability = ? WHERE team_id = ?;',
          [mission_status === 'Completed' ? 'Available' : 'Standby', existing.team_id]
        );
      } else {
        executeWrite(db, "UPDATE ndrf_teams SET availability = 'Deployed' WHERE team_id = ?;", [existing.team_id]);
      }
      res.json({ deployment_id: id, mission_status });
    } catch (err) {
      console.error('Update deployment error:', err);
      res.status(500).json({ error: 'Unable to update deployment status.' });
    }
  });

  app.get('/api/camps', async (_req, res) => {
    try {
      const db = await getDb();
      const rows = queryAll(
        db,
        `SELECT c.*, s.name AS state_name, d.title AS disaster_title
         FROM relief_camps c
         JOIN states s ON s.state_id = c.state_id
         LEFT JOIN disasters d ON d.disaster_id = c.disaster_id
         ORDER BY (c.current_occupancy * 1.0 / c.capacity) DESC;`
      );
      res.json(rows);
    } catch (err) {
      console.error('Camps list error:', err);
      res.status(500).json({ error: 'Unable to load relief camps.' });
    }
  });

  app.patch('/api/camps/:id', async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid camp ID.' });
      const db = await getDb();
      const camp = queryOne<{ capacity: number }>(db, 'SELECT capacity FROM relief_camps WHERE camp_id = ?;', [id]);
      if (!camp) return res.status(404).json({ error: 'Relief camp not found.' });

      const occupancy = Math.round(Number(req.body?.current_occupancy));
      if (!Number.isFinite(occupancy) || occupancy < 0 || occupancy > camp.capacity) {
        return res.status(400).json({ error: `Occupancy must be between 0 and ${camp.capacity}.` });
      }
      executeWrite(db, 'UPDATE relief_camps SET current_occupancy = ? WHERE camp_id = ?;', [occupancy, id]);
      res.json({ camp_id: id, current_occupancy: occupancy });
    } catch (err) {
      console.error('Update camp error:', err);
      res.status(500).json({ error: 'Unable to update relief camp.' });
    }
  });

  app.get('/api/resources', async (_req, res) => {
    try {
      const db = await getDb();
      const rows = queryAll(
        db,
        `SELECT r.*, s.name AS state_name
         FROM resources r
         JOIN states s ON s.state_id = r.state_id
         ORDER BY (r.quantity_available < r.reorder_threshold) DESC, r.category ASC, r.item_name ASC;`
      );
      res.json(rows);
    } catch (err) {
      console.error('Resources list error:', err);
      res.status(500).json({ error: 'Unable to load depot resources.' });
    }
  });

  app.patch('/api/resources/:id', async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid resource ID.' });
      const db = await getDb();
      const existing = queryOne<{ quantity_available: number; quantity_allocated: number }>(
        db,
        'SELECT quantity_available, quantity_allocated FROM resources WHERE resource_id = ?;',
        [id]
      );
      if (!existing) return res.status(404).json({ error: 'Resource not found.' });

      const avail =
        req.body?.quantity_available !== undefined
          ? Math.max(0, Math.round(Number(req.body.quantity_available)))
          : existing.quantity_available;
      const alloc =
        req.body?.quantity_allocated !== undefined
          ? Math.max(0, Math.round(Number(req.body.quantity_allocated)))
          : existing.quantity_allocated;
      if (!Number.isFinite(avail) || !Number.isFinite(alloc) || avail > 1_000_000_000 || alloc > 1_000_000_000) {
        return res.status(400).json({ error: 'Stock values must be valid numbers.' });
      }
      executeWrite(
        db,
        'UPDATE resources SET quantity_available = ?, quantity_allocated = ? WHERE resource_id = ?;',
        [avail, alloc, id]
      );
      res.json({ resource_id: id, quantity_available: avail, quantity_allocated: alloc });
    } catch (err) {
      console.error('Update resource error:', err);
      res.status(500).json({ error: 'Unable to update stock.' });
    }
  });

  app.get('/api/alerts', async (_req, res) => {
    try {
      const db = await getDb();
      const rows = queryAll(
        db,
        `SELECT a.*, s.name AS state_name, d.title AS disaster_title
         FROM alerts a
         JOIN states s ON s.state_id = a.state_id
         LEFT JOIN disasters d ON d.disaster_id = a.disaster_id
         ORDER BY a.is_active DESC, a.issued_at DESC;`
      );
      res.json(rows);
    } catch (err) {
      console.error('Alerts list error:', err);
      res.status(500).json({ error: 'Unable to load alerts.' });
    }
  });

  app.post('/api/alerts', async (req, res) => {
    try {
      const state_id = parsePositiveInt(req.body?.state_id);
      const disaster_id = req.body?.disaster_id ? parsePositiveInt(req.body.disaster_id) : null;
      const agency = asCleanString(req.body?.agency, 12);
      const level = asCleanString(req.body?.level, 12);
      const message = asCleanString(req.body?.message, 400);
      if (!state_id || !message || !VALID_AGENCIES.has(agency) || !VALID_ALERT_LEVELS.has(level)) {
        return res.status(400).json({ error: 'Valid state, agency, level, and message are required.' });
      }
      const db = await getDb();
      const { lastId } = executeWrite(
        db,
        `INSERT INTO alerts (disaster_id, state_id, agency, level, message, issued_at, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1);`,
        [disaster_id, state_id, agency, level, message, new Date().toISOString()]
      );
      res.status(201).json({ alert_id: lastId });
    } catch (err) {
      console.error('Create alert error:', err);
      res.status(500).json({ error: 'Unable to create alert.' });
    }
  });

  app.patch('/api/alerts/:id', async (req, res) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid alert ID.' });
      const is_active = req.body?.is_active ? 1 : 0;
      const db = await getDb();
      executeWrite(db, 'UPDATE alerts SET is_active = ? WHERE alert_id = ?;', [is_active, id]);
      res.json({ alert_id: id, is_active });
    } catch (err) {
      console.error('Update alert error:', err);
      res.status(500).json({ error: 'Unable to update alert.' });
    }
  });

  app.get('/api/db/schema', async (_req, res) => {
    try {
      const db = await getDb();
      res.json(getSchemaOverview(db));
    } catch (err) {
      console.error('Schema error:', err);
      res.status(500).json({ error: 'Unable to inspect database schema.' });
    }
  });

  app.post('/api/db/query', async (req, res) => {
    try {
      const sql = typeof req.body?.sql === 'string' ? req.body.sql : '';
      const db = await getDb();
      const result = runSafeSelectQuery(db, sql);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Query failed.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/python-bundle/files', async (_req, res) => {
    try {
      const db = await getDb();
      res.json(buildPythonBundleFiles(db));
    } catch (err) {
      console.error('Bundle preview error:', err);
      res.status(500).json({ error: 'Unable to prepare Python bundle preview.' });
    }
  });

  app.get('/api/python-bundle/download', async (_req, res) => {
    try {
      const db = await getDb();
      const buffer = await buildPythonBundleZip(db);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="aapdasetu-python-sqlite-bundle.zip"');
      res.send(buffer);
    } catch (err) {
      console.error('Bundle download error:', err);
      res.status(500).json({ error: 'Unable to generate Python bundle archive.' });
    }
  });

  app.get('/api/live-feeds', async (_req, res) => {
    try {
      const db = await getDb();
      const payload = await getLiveFeeds(db, false);
      res.json(payload);
    } catch (err) {
      console.error('Live feeds error:', err);
      res.status(500).json({ error: 'Unable to load weather and seismic feeds.' });
    }
  });

  app.post('/api/live-feeds/refresh', async (_req, res) => {
    try {
      const db = await getDb();
      const payload = await getLiveFeeds(db, true);
      res.json(payload);
    } catch (err) {
      console.error('Live feeds refresh error:', err);
      res.status(500).json({ error: 'Unable to refresh live feeds.' });
    }
  });

  app.post('/api/routing/safest-route', async (req, res) => {
    try {
      const lat = parseFiniteNumber(req.body?.lat);
      const lon = parseFiniteNumber(req.body?.lon);
      const floodLevelM = Math.max(0, Math.min(20, parseFiniteNumber(req.body?.flood_level_m) ?? 0));
      const targetCampId = req.body?.target_camp_id ? parsePositiveInt(req.body.target_camp_id) : null;
      if (lat === null || lon === null || lat < 5 || lat > 38 || lon < 67 || lon > 98) {
        return res.status(400).json({ error: 'Provide valid India coordinates (Lat 5–38, Lon 67–98).' });
      }
      const db = await getDb();
      const camps = queryAll<CampCandidate>(
        db,
        `SELECT c.*, s.name AS state_name
         FROM relief_camps c
         JOIN states s ON s.state_id = c.state_id;`
      );
      const hazards = queryAll<HazardPoint>(
        db,
        `SELECT disaster_id, title, disaster_type, severity, status, lat, lon
         FROM disasters
         WHERE status != 'Resolved';`
      );
      const route = findSafestRouteToOpenCamp({
        originLat: lat,
        originLon: lon,
        floodLevelM,
        camps,
        hazards,
        targetCampId,
      });
      if (!route) {
        return res.status(404).json({ error: 'No open non-submerged relief camp available at this flood level.' });
      }
      res.json(route);
    } catch (err) {
      console.error('Safe route error:', err);
      res.status(500).json({ error: 'Unable to calculate safe evacuation route.' });
    }
  });

  app.get('/api/reports/situation-pdf', async (_req, res) => {
    try {
      const db = await getDb();
      const summaryRow = queryOne<Record<string, number>>(
        db,
        `
        SELECT
          COUNT(CASE WHEN status = 'Active' THEN 1 END) AS active_incidents,
          COUNT(CASE WHEN status != 'Resolved' AND severity = 'Critical' THEN 1 END) AS critical_incidents,
          COALESCE(SUM(CASE WHEN status != 'Resolved' THEN affected_count ELSE 0 END), 0) AS total_affected,
          (SELECT COUNT(*) FROM ndrf_teams WHERE availability = 'Deployed') AS deployed_teams,
          (SELECT COUNT(*) FROM ndrf_teams) AS total_teams,
          (SELECT COALESCE(SUM(current_occupancy), 0) FROM relief_camps) AS camp_occupancy,
          (SELECT COALESCE(SUM(capacity), 0) FROM relief_camps) AS camp_capacity,
          (SELECT COUNT(*) FROM resources WHERE quantity_available < reorder_threshold) AS low_stock_items,
          (SELECT COUNT(*) FROM alerts WHERE is_active = 1) AS active_alerts
        FROM disasters;
        `
      );
      const cap = Number(summaryRow?.camp_capacity ?? 0);
      const occ = Number(summaryRow?.camp_occupancy ?? 0);
      const payload: SituationReportPayload = {
        generated_at: new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC',
        summary: {
          active_incidents: Number(summaryRow?.active_incidents ?? 0),
          critical_incidents: Number(summaryRow?.critical_incidents ?? 0),
          total_affected: Number(summaryRow?.total_affected ?? 0),
          camp_occupancy: occ,
          camp_capacity: cap,
          occupancy_pct: cap > 0 ? Math.round((occ / cap) * 100) : 0,
          deployed_teams: Number(summaryRow?.deployed_teams ?? 0),
          total_teams: Number(summaryRow?.total_teams ?? 0),
          low_stock_items: Number(summaryRow?.low_stock_items ?? 0),
          active_alerts: Number(summaryRow?.active_alerts ?? 0),
        },
        disasters: queryAll(
          db,
          `SELECT d.title, s.name AS state_name, d.disaster_type, d.severity, d.status, d.affected_count
           FROM disasters d JOIN states s ON s.state_id = d.state_id
           WHERE d.status != 'Resolved'
           ORDER BY CASE d.severity WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 WHEN 'Moderate' THEN 3 ELSE 4 END, d.affected_count DESC;`
        ),
        camps: queryAll(
          db,
          `SELECT c.name, s.name AS state_name, c.current_occupancy, c.capacity, c.coordinator_name, c.contact_phone
           FROM relief_camps c JOIN states s ON s.state_id = c.state_id
           ORDER BY (CAST(c.current_occupancy AS FLOAT) / MAX(1, c.capacity)) DESC;`
        ),
        teams: queryAll(
          db,
          `SELECT t.battalion_code, t.base_city, s.name AS state_name, t.specialty, t.personnel_count, t.availability
           FROM ndrf_teams t JOIN states s ON s.state_id = t.state_id
           ORDER BY t.availability ASC, t.battalion_code ASC;`
        ),
        resources: queryAll(
          db,
          `SELECT r.item_name, r.depot_city, s.name AS state_name, r.quantity_available, r.reorder_threshold, r.unit
           FROM resources r JOIN states s ON s.state_id = r.state_id
           ORDER BY (r.quantity_available < r.reorder_threshold) DESC, r.item_name ASC;`
        ),
      };
      const { buffer, engine } = await generateSituationReportPdf(payload);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="aapada-setu-situation-report.pdf"');
      res.setHeader('X-PDF-Engine', engine);
      res.send(buffer);
    } catch (err) {
      console.error('Situation PDF export error:', err);
      res.status(500).json({ error: 'Unable to generate disaster situation report PDF.' });
    }
  });

  // ── Keyless Official India Live Alerts Proxy (NDMA SACHET RSS/CAP + USGS Earthquakes) ──
  interface CachedOfficialFeed {
    mode: 'Official Live Feed' | 'Offline Cached Snapshot' | 'Sample Reference';
    fetched_at: string;
    attribution_url: string;
    etag: string;
    sachet_alerts: Array<{
      id: string;
      title: string;
      agency: string;
      severity: 'Red' | 'Orange' | 'Yellow' | 'Safe';
      region: string;
      summary: string;
      issuedAt: string;
      sourceUrl: string;
    }>;
    earthquakes: Array<{
      id: string;
      title: string;
      magnitude: number;
      lat: number;
      lon: number;
      depthKm: number;
      timeIso: string;
      url: string;
    }>;
  }

  let officialFeedCache: CachedOfficialFeed | null = null;
  let officialFeedCacheTs = 0;
  let sachetUpstreamEtag: string | null = null;

  const stripXmlTags = (s: string) =>
    s
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, ' ')
      .trim();

  const extractTag = (block: string, tag: string) => {
    const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return m ? stripXmlTags(m[1]) : '';
  };

  const inferSeverity = (text: string): 'Red' | 'Orange' | 'Yellow' | 'Safe' => {
    const low = text.toLowerCase();
    if (/extreme|red alert|cyclone warning|flash flood|severe earthquake/.test(low)) return 'Red';
    if (/severe|orange|heavy rain|watch|storm/.test(low)) return 'Orange';
    return 'Yellow';
  };

  const handleOfficialLiveAlerts = async (req: express.Request, res: express.Response) => {
    const now = Date.now();
    // Return in-memory cache if under 3 minutes old
    if (officialFeedCache && now - officialFeedCacheTs < 180_000) {
      if (req.headers['if-none-match'] === officialFeedCache.etag) {
        res.status(304).end();
        return;
      }
      res.setHeader('ETag', officialFeedCache.etag);
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json(officialFeedCache);
      return;
    }

    const sachetAlerts: CachedOfficialFeed['sachet_alerts'] = [];
    const earthquakes: CachedOfficialFeed['earthquakes'] = [];
    let liveSuccess = false;

    const fetchWithTimeout = async (url: string, headers?: Record<string, string>) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        return await fetch(url, { signal: controller.signal, headers });
      } finally {
        clearTimeout(timer);
      }
    };

    const [sachetRes, usgsRes] = await Promise.allSettled([
      fetchWithTimeout(
        'https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml',
        sachetUpstreamEtag ? { 'If-None-Match': sachetUpstreamEtag } : undefined
      ),
      fetchWithTimeout(
        'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=3.5&minlatitude=6&maxlatitude=37&minlongitude=68&maxlongitude=98&limit=10'
      ),
    ]);

    if (sachetRes.status === 'fulfilled' && sachetRes.value.status === 304 && officialFeedCache) {
      sachetAlerts.push(...officialFeedCache.sachet_alerts);
      liveSuccess = true;
    } else if (sachetRes.status === 'fulfilled' && sachetRes.value.ok) {
      const etag = sachetRes.value.headers.get('etag');
      if (etag) sachetUpstreamEtag = etag;
      const rawXml = await sachetRes.value.text();
      const xml = rawXml.slice(0, 512_000);
      const items = xml.match(/<item[\s\S]*?<\/item>/gi) ?? [];
      for (const [idx, item] of items.slice(0, 12).entries()) {
        const title = extractTag(item, 'title');
        if (!title) continue;
        const description = extractTag(item, 'description') || title;
        const pubDate = extractTag(item, 'pubDate') || new Date().toISOString();
        const link = extractTag(item, 'link');
        const guid = extractTag(item, 'guid') || `sachet-${idx}-${title.slice(0, 16)}`;
        sachetAlerts.push({
          id: guid.slice(0, 120),
          title: title.slice(0, 140),
          agency: 'NDMA SACHET',
          severity: inferSeverity(`${title} ${description}`),
          region: 'India',
          summary: description.slice(0, 280),
          issuedAt: pubDate.slice(0, 64),
          sourceUrl: safeHttpUrl(link, 'https://sachet.ndma.gov.in'),
        });
      }
      liveSuccess = true;
    }

    if (usgsRes.status === 'fulfilled' && usgsRes.value.ok) {
      const data = (await usgsRes.value.json()) as {
        features?: Array<{
          id?: string;
          properties?: { mag?: number; place?: string; time?: number; url?: string };
          geometry?: { coordinates?: number[] };
        }>;
      };
      const seenEq = new Set<string>();
      for (const f of data.features ?? []) {
        const id = f.id;
        const coords = f.geometry?.coordinates;
        const mag = f.properties?.mag;
        if (!id || seenEq.has(id) || !Array.isArray(coords) || coords.length < 2 || typeof mag !== 'number') continue;
        seenEq.add(id);
        earthquakes.push({
          id,
          title: `M${mag.toFixed(1)} · ${f.properties?.place ?? 'India Region'}`,
          magnitude: mag,
          lon: Number(coords[0]),
          lat: Number(coords[1]),
          depthKm: typeof coords[2] === 'number' ? Math.round(coords[2]) : 10,
          timeIso: new Date(f.properties?.time ?? Date.now()).toISOString(),
          url: safeHttpUrl(f.properties?.url, 'https://earthquake.usgs.gov'),
        });
      }
      liveSuccess = true;
    }

    if (liveSuccess) {
      const fetchedAt = new Date().toISOString();
      const payload: CachedOfficialFeed = {
        mode: 'Official Live Feed',
        fetched_at: fetchedAt,
        attribution_url: 'https://sachet.ndma.gov.in',
        etag: `W/"as-live-${sachetAlerts.length}-${earthquakes.length}-${Math.floor(now / 60_000)}"`,
        sachet_alerts: sachetAlerts,
        earthquakes,
      };
      officialFeedCache = payload;
      officialFeedCacheTs = now;
      res.setHeader('ETag', payload.etag);
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json(payload);
      return;
    }

    if (officialFeedCache) {
      const fallback: CachedOfficialFeed = {
        ...officialFeedCache,
        mode: 'Offline Cached Snapshot',
      };
      res.setHeader('ETag', fallback.etag);
      res.json(fallback);
      return;
    }

    // Graceful sample reference fallback when running completely offline
    const db = await getDb();
    const fallbackAlerts = queryAll<{
      alert_id: number;
      agency: string;
      level: string;
      message: string;
      issued_at: string;
      state_name: string;
    }>(
      db,
      `SELECT a.alert_id, a.agency, a.level, a.message, a.issued_at, COALESCE(s.name, 'India') AS state_name
       FROM alerts a LEFT JOIN states s ON s.state_id = a.state_id
       WHERE a.is_active = 1 LIMIT 8;`
    );
    const refPayload: CachedOfficialFeed = {
      mode: 'Sample Reference',
      fetched_at: new Date().toISOString(),
      attribution_url: 'https://sachet.ndma.gov.in',
      etag: `W/"as-ref-${fallbackAlerts.length}"`,
      sachet_alerts: fallbackAlerts.map((a) => ({
        id: `ref-${a.alert_id}`,
        title: `${a.agency} ${a.level} Advisory`,
        agency: a.agency,
        severity:
          a.level === 'Red' || a.level === 'Orange' || a.level === 'Yellow' || a.level === 'Safe'
            ? a.level
            : 'Orange',
        region: a.state_name,
        summary: a.message,
        issuedAt: a.issued_at || new Date().toISOString(),
        sourceUrl: 'https://sachet.ndma.gov.in',
      })),
      earthquakes: [],
    };
    res.setHeader('ETag', refPayload.etag);
    res.json(refPayload);
  };

  app.get('/api/alerts/official-live', handleOfficialLiveAlerts);
  app.get('/api/alerts/live', handleOfficialLiveAlerts);

  // Mount real-time SSE, Google OAuth, live shelter transactions, RBAC SOS, Overpass & OSRM routes
  registerPlatformRoutes(app);

  // Mount Vite middleware in development, static dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const PORT = Number(process.env.PORT ?? 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AapdaSetu server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
