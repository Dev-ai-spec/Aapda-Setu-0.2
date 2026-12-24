-- Aapada Setu — Zero-Config SQLite Schema (3NF, mirrors postgres_schema.sql)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  google_sub TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'CITIZEN'
    CHECK (role IN ('CITIZEN', 'VOLUNTEER', 'RESPONDER', 'ADMIN')),
  preferred_lang TEXT NOT NULL DEFAULT 'en',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS regions (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'IN',
  emergency_phone TEXT NOT NULL DEFAULT '112',
  disaster_phone TEXT NOT NULL DEFAULT '1070',
  status TEXT NOT NULL DEFAULT 'SAFE'
    CHECK (status IN ('SAFE', 'WATCH', 'ALERT', 'CRITICAL')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS shelters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  region_code TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  max_capacity INTEGER NOT NULL CHECK (max_capacity > 0),
  occupied_beds INTEGER NOT NULL DEFAULT 0 CHECK (occupied_beds >= 0),
  status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'FILLING_FAST', 'FULL', 'CLOSED')),
  verified INTEGER NOT NULL DEFAULT 1 CHECK (verified IN (0, 1)),
  has_medical INTEGER NOT NULL DEFAULT 0 CHECK (has_medical IN (0, 1)),
  has_water INTEGER NOT NULL DEFAULT 1 CHECK (has_water IN (0, 1)),
  has_food INTEGER NOT NULL DEFAULT 1 CHECK (has_food IN (0, 1)),
  wheelchair_accessible INTEGER NOT NULL DEFAULT 0 CHECK (wheelchair_accessible IN (0, 1)),
  contact_phone TEXT NOT NULL,
  updated_by INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (region_code) REFERENCES regions(code) ON DELETE RESTRICT,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_shelters_status_region ON shelters(status, region_code);
CREATE INDEX IF NOT EXISTS idx_shelters_lat_lng ON shelters(lat, lng);

CREATE TABLE IF NOT EXISTS shelter_reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shelter_id INTEGER NOT NULL,
  user_id INTEGER,
  ticket_code TEXT NOT NULL UNIQUE,
  party_size INTEGER NOT NULL CHECK (party_size > 0 AND party_size <= 20),
  status TEXT NOT NULL DEFAULT 'RESERVED'
    CHECK (status IN ('RESERVED', 'CHECKED_IN', 'RELEASED')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (shelter_id) REFERENCES shelters(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS sos_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_code TEXT NOT NULL UNIQUE,
  user_id INTEGER,
  hazard_type TEXT NOT NULL,
  people_count INTEGER NOT NULL DEFAULT 1 CHECK (people_count > 0),
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  accuracy_m REAL,
  region_code TEXT,
  note_original TEXT NOT NULL DEFAULT '',
  note_english TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'DISPATCHED', 'RESOLVED', 'CANCELLED')),
  assigned_responder_id INTEGER,
  responder_eta_min INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (region_code) REFERENCES regions(code) ON DELETE SET NULL,
  FOREIGN KEY (assigned_responder_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_sos_status_created ON sos_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sos_lat_lng ON sos_requests(lat, lng);

CREATE TABLE IF NOT EXISTS sos_updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sos_id INTEGER NOT NULL,
  author_id INTEGER,
  author_role TEXT NOT NULL DEFAULT 'CITIZEN',
  message TEXT NOT NULL,
  eta_min INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (sos_id) REFERENCES sos_requests(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS trusted_contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS access_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  requested_role TEXT NOT NULL CHECK (requested_role IN ('VOLUNTEER', 'RESPONDER')),
  organization TEXT NOT NULL,
  district_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  old_json TEXT,
  new_json TEXT,
  actor_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
);

-- Auto-flip shelter status when occupied_beds changes
CREATE TRIGGER IF NOT EXISTS trg_shelters_sync_status
AFTER UPDATE OF occupied_beds, max_capacity ON shelters
WHEN NEW.status != 'CLOSED'
BEGIN
  UPDATE shelters
  SET status = CASE
    WHEN NEW.occupied_beds >= NEW.max_capacity THEN 'FULL'
    WHEN CAST(NEW.occupied_beds AS REAL) / MAX(NEW.max_capacity, 1) >= 0.8 THEN 'FILLING_FAST'
    ELSE 'OPEN'
  END,
  updated_at = datetime('now')
  WHERE id = NEW.id;
END;

-- Auto-record mutations into audit_logs
CREATE TRIGGER IF NOT EXISTS trg_audit_shelters_update
AFTER UPDATE OF occupied_beds, status ON shelters
BEGIN
  INSERT INTO audit_logs (entity_type, entity_id, action, old_json, new_json, actor_id)
  VALUES (
    'shelters',
    CAST(NEW.id AS TEXT),
    'UPDATE',
    json_object('occupied_beds', OLD.occupied_beds, 'status', OLD.status),
    json_object('occupied_beds', NEW.occupied_beds, 'status', NEW.status),
    NEW.updated_by
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_sos_insert
AFTER INSERT ON sos_requests
BEGIN
  INSERT INTO audit_logs (entity_type, entity_id, action, old_json, new_json, actor_id)
  VALUES (
    'sos_requests',
    NEW.ticket_code,
    'INSERT',
    NULL,
    json_object('status', NEW.status, 'hazard_type', NEW.hazard_type, 'people_count', NEW.people_count),
    NEW.user_id
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_sos_update
AFTER UPDATE OF status, assigned_responder_id ON sos_requests
BEGIN
  INSERT INTO audit_logs (entity_type, entity_id, action, old_json, new_json, actor_id)
  VALUES (
    'sos_requests',
    NEW.ticket_code,
    'UPDATE',
    json_object('status', OLD.status, 'assigned_responder_id', OLD.assigned_responder_id),
    json_object('status', NEW.status, 'assigned_responder_id', NEW.assigned_responder_id),
    NEW.assigned_responder_id
  );
END;

-- Live operational views
CREATE VIEW IF NOT EXISTS v_open_shelters_live AS
SELECT
  s.*,
  r.name AS region_name,
  r.emergency_phone,
  (s.max_capacity - s.occupied_beds) AS available_beds
FROM shelters s
JOIN regions r ON r.code = s.region_code
WHERE s.status IN ('OPEN', 'FILLING_FAST')
ORDER BY available_beds DESC;

CREATE VIEW IF NOT EXISTS v_active_sos_queue AS
SELECT
  sr.*,
  u.display_name AS responder_name
FROM sos_requests sr
LEFT JOIN users u ON u.id = sr.assigned_responder_id
WHERE sr.status IN ('OPEN', 'ACKNOWLEDGED', 'DISPATCHED')
ORDER BY sr.created_at DESC;
