-- Aapada Setu — Production PostgreSQL + PostGIS Schema (3NF)
-- Compatible with Supabase, Neon, AWS RDS, Railway Postgres, and self-hosted Postgres 15+

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  google_sub TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'CITIZEN'
    CHECK (role IN ('CITIZEN', 'VOLUNTEER', 'RESPONDER', 'ADMIN')),
  preferred_lang TEXT NOT NULL DEFAULT 'en',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS regions (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'IN',
  emergency_phone TEXT NOT NULL DEFAULT '112',
  disaster_phone TEXT NOT NULL DEFAULT '1070',
  status TEXT NOT NULL DEFAULT 'SAFE'
    CHECK (status IN ('SAFE', 'WATCH', 'ALERT', 'CRITICAL')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shelters (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  region_code TEXT NOT NULL REFERENCES regions(code) ON DELETE RESTRICT,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  geom GEOGRAPHY(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED,
  max_capacity INTEGER NOT NULL CHECK (max_capacity > 0),
  occupied_beds INTEGER NOT NULL DEFAULT 0 CHECK (occupied_beds >= 0),
  status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'FILLING_FAST', 'FULL', 'CLOSED')),
  verified BOOLEAN NOT NULL DEFAULT TRUE,
  has_medical BOOLEAN NOT NULL DEFAULT FALSE,
  has_water BOOLEAN NOT NULL DEFAULT TRUE,
  has_food BOOLEAN NOT NULL DEFAULT TRUE,
  wheelchair_accessible BOOLEAN NOT NULL DEFAULT FALSE,
  contact_phone TEXT NOT NULL,
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shelters_geom ON shelters USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_shelters_status ON shelters (status, region_code);
CREATE INDEX IF NOT EXISTS idx_shelters_lat_lng ON shelters (lat, lng);

CREATE TABLE IF NOT EXISTS shelter_reservations (
  id BIGSERIAL PRIMARY KEY,
  shelter_id BIGINT NOT NULL REFERENCES shelters(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ticket_code TEXT NOT NULL UNIQUE,
  party_size INTEGER NOT NULL CHECK (party_size > 0 AND party_size <= 20),
  status TEXT NOT NULL DEFAULT 'RESERVED'
    CHECK (status IN ('RESERVED', 'CHECKED_IN', 'RELEASED')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sos_requests (
  id BIGSERIAL PRIMARY KEY,
  ticket_code TEXT NOT NULL UNIQUE,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  hazard_type TEXT NOT NULL,
  people_count INTEGER NOT NULL DEFAULT 1 CHECK (people_count > 0),
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  geom GEOGRAPHY(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED,
  accuracy_m REAL,
  region_code TEXT REFERENCES regions(code) ON DELETE SET NULL,
  note_original TEXT NOT NULL DEFAULT '',
  note_english TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'DISPATCHED', 'RESOLVED', 'CANCELLED')),
  assigned_responder_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  responder_eta_min INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sos_status_created ON sos_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sos_lat_lng ON sos_requests (lat, lng);
CREATE INDEX IF NOT EXISTS idx_sos_geom ON sos_requests USING GIST (geom);

CREATE TABLE IF NOT EXISTS sos_updates (
  id BIGSERIAL PRIMARY KEY,
  sos_id BIGINT NOT NULL REFERENCES sos_requests(id) ON DELETE CASCADE,
  author_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  author_role TEXT NOT NULL DEFAULT 'CITIZEN',
  message TEXT NOT NULL,
  eta_min INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trusted_contacts (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS access_requests (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_role TEXT NOT NULL CHECK (requested_role IN ('VOLUNTEER', 'RESPONDER')),
  organization TEXT NOT NULL,
  district_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  old_json JSONB,
  new_json JSONB,
  actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Auto-flip shelter status when occupied_beds changes
CREATE OR REPLACE FUNCTION fn_sync_shelter_status() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status <> 'CLOSED' THEN
    IF NEW.occupied_beds >= NEW.max_capacity THEN
      NEW.status := 'FULL';
    ELSIF NEW.occupied_beds::DOUBLE PRECISION / GREATEST(NEW.max_capacity, 1) >= 0.8 THEN
      NEW.status := 'FILLING_FAST';
    ELSE
      NEW.status := 'OPEN';
    END IF;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_shelter_status ON shelters;
CREATE TRIGGER trg_sync_shelter_status
  BEFORE UPDATE OF occupied_beds, max_capacity ON shelters
  FOR EACH ROW EXECUTE FUNCTION fn_sync_shelter_status();

-- Auto-audit shelter & SOS mutations
CREATE OR REPLACE FUNCTION fn_audit_mutation() RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO audit_logs (entity_type, entity_id, action, old_json, new_json)
  VALUES (
    TG_TABLE_NAME,
    COALESCE(NEW.id::TEXT, OLD.id::TEXT),
    TG_OP,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
  );
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_shelters ON shelters;
CREATE TRIGGER trg_audit_shelters
  AFTER INSERT OR UPDATE OR DELETE ON shelters
  FOR EACH ROW EXECUTE FUNCTION fn_audit_mutation();

DROP TRIGGER IF EXISTS trg_audit_sos ON sos_requests;
CREATE TRIGGER trg_audit_sos
  AFTER INSERT OR UPDATE OR DELETE ON sos_requests
  FOR EACH ROW EXECUTE FUNCTION fn_audit_mutation();

-- Live operational views
CREATE OR REPLACE VIEW v_open_shelters_live AS
SELECT
  s.*,
  r.name AS region_name,
  r.emergency_phone,
  (s.max_capacity - s.occupied_beds) AS available_beds
FROM shelters s
JOIN regions r ON r.code = s.region_code
WHERE s.status IN ('OPEN', 'FILLING_FAST')
ORDER BY available_beds DESC;

CREATE OR REPLACE VIEW v_active_sos_queue AS
SELECT
  sr.*,
  u.display_name AS responder_name
FROM sos_requests sr
LEFT JOIN users u ON u.id = sr.assigned_responder_id
WHERE sr.status IN ('OPEN', 'ACKNOWLEDGED', 'DISPATCHED')
ORDER BY sr.created_at DESC;

-- Atomic, row-locked shelter bed reservation (auto-rolls back on error)
CREATE OR REPLACE FUNCTION fn_reserve_shelter_beds(
  p_shelter_id BIGINT,
  p_party_size INTEGER,
  p_ticket_code TEXT,
  p_user_id BIGINT DEFAULT NULL,
  p_hold_minutes INTEGER DEFAULT 60
) RETURNS TABLE (
  reservation_id BIGINT,
  ticket_code TEXT,
  shelter_id BIGINT,
  remaining_beds INTEGER,
  shelter_status TEXT,
  expires_at TIMESTAMPTZ
) AS $$
DECLARE
  v_shelter shelters%ROWTYPE;
  v_available INTEGER;
  v_expires TIMESTAMPTZ;
  v_res_id BIGINT;
BEGIN
  IF p_party_size IS NULL OR p_party_size <= 0 OR p_party_size > 20 THEN
    RAISE EXCEPTION 'party_size must be between 1 and 20' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_shelter
  FROM shelters
  WHERE id = p_shelter_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'shelter % not found', p_shelter_id USING ERRCODE = 'P0002';
  END IF;

  IF v_shelter.status = 'CLOSED' THEN
    RAISE EXCEPTION 'shelter % is closed', p_shelter_id USING ERRCODE = 'P0001';
  END IF;

  v_available := v_shelter.max_capacity - v_shelter.occupied_beds;
  IF v_available < p_party_size THEN
    RAISE EXCEPTION 'insufficient beds: % available, % requested', v_available, p_party_size
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE shelters
  SET occupied_beds = occupied_beds + p_party_size
  WHERE id = p_shelter_id
  RETURNING * INTO v_shelter;

  v_expires := NOW() + make_interval(mins => GREATEST(COALESCE(p_hold_minutes, 60), 5));

  INSERT INTO shelter_reservations (shelter_id, user_id, ticket_code, party_size, status, expires_at)
  VALUES (p_shelter_id, p_user_id, p_ticket_code, p_party_size, 'RESERVED', v_expires)
  RETURNING id INTO v_res_id;

  RETURN QUERY
  SELECT
    v_res_id,
    p_ticket_code,
    v_shelter.id,
    (v_shelter.max_capacity - v_shelter.occupied_beds),
    v_shelter.status,
    v_expires;
END;
$$ LANGUAGE plpgsql;

-- Atomic reservation release (idempotent once RELEASED, row-locked)
CREATE OR REPLACE FUNCTION fn_release_shelter_reservation(
  p_ticket_code TEXT
) RETURNS TABLE (
  ticket_code TEXT,
  shelter_id BIGINT,
  released_beds INTEGER,
  remaining_beds INTEGER,
  shelter_status TEXT
) AS $$
DECLARE
  v_res shelter_reservations%ROWTYPE;
  v_shelter shelters%ROWTYPE;
BEGIN
  SELECT * INTO v_res
  FROM shelter_reservations
  WHERE shelter_reservations.ticket_code = p_ticket_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'reservation % not found', p_ticket_code USING ERRCODE = 'P0002';
  END IF;

  IF v_res.status = 'RELEASED' THEN
    SELECT * INTO v_shelter FROM shelters WHERE id = v_res.shelter_id;
    RETURN QUERY
    SELECT v_res.ticket_code, v_res.shelter_id, 0, (v_shelter.max_capacity - v_shelter.occupied_beds), v_shelter.status;
    RETURN;
  END IF;

  SELECT * INTO v_shelter
  FROM shelters
  WHERE id = v_res.shelter_id
  FOR UPDATE;

  UPDATE shelters
  SET occupied_beds = GREATEST(0, occupied_beds - v_res.party_size)
  WHERE id = v_res.shelter_id
  RETURNING * INTO v_shelter;

  UPDATE shelter_reservations
  SET status = 'RELEASED'
  WHERE id = v_res.id;

  RETURN QUERY
  SELECT
    v_res.ticket_code,
    v_res.shelter_id,
    v_res.party_size,
    (v_shelter.max_capacity - v_shelter.occupied_beds),
    v_shelter.status;
END;
$$ LANGUAGE plpgsql;

