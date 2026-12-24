-- =============================================================================
-- BHARAT-DRISHTI 3D: Zero-API-Key 3D GIS Disaster Management System
-- Phase 1 — Production-Grade 3NF PostgreSQL (16–19) + PostGIS (3.7) Schema
-- Idempotent: Safe to execute multiple times without breaking existing state.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. USERS & RBAC
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    user_id       BIGSERIAL PRIMARY KEY,
    username      VARCHAR(64)  NOT NULL UNIQUE,
    email         VARCHAR(180) NOT NULL UNIQUE,
    password_hash TEXT         NOT NULL,
    role          VARCHAR(20)  NOT NULL CHECK (role IN ('ADMIN', 'NDRF_OFFICER', 'CITIZEN')),
    full_name     VARCHAR(120) NOT NULL,
    badge_code    VARCHAR(40),
    is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_users_username_len CHECK (char_length(trim(username)) >= 3),
    CONSTRAINT chk_users_email_fmt    CHECK (position('@' IN email) > 1)
);

-- -----------------------------------------------------------------------------
-- 2. INDIAN DISASTER REGIONS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS regions (
    region_id               BIGSERIAL PRIMARY KEY,
    slug                    VARCHAR(64)   NOT NULL UNIQUE,
    name                    VARCHAR(140)  NOT NULL,
    state_name              VARCHAR(80)   NOT NULL,
    primary_hazard          VARCHAR(30)   NOT NULL CHECK (primary_hazard IN ('FLOOD', 'LANDSLIDE', 'CYCLONE', 'URBAN_FLOOD', 'EARTHQUAKE')),
    center_lat              DOUBLE PRECISION NOT NULL CHECK (center_lat BETWEEN 5.0 AND 38.5),
    center_lng              DOUBLE PRECISION NOT NULL CHECK (center_lng BETWEEN 67.0 AND 98.5),
    bbox_geom               GEOMETRY(Polygon, 4326) NOT NULL,
    default_camera_pos      JSONB         NOT NULL DEFAULT '{"x": 0, "y": 55, "z": 78}'::jsonb,
    default_water_level_m   DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    terrain_elevation_min_m DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    terrain_elevation_max_m DOUBLE PRECISION NOT NULL DEFAULT 100.0,
    description             TEXT          NOT NULL DEFAULT '',
    created_at              TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_regions_elev_range CHECK (terrain_elevation_max_m >= terrain_elevation_min_m)
);

-- -----------------------------------------------------------------------------
-- 3. EDITABLE GIS LAYERS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS gis_layers (
    layer_id    BIGSERIAL PRIMARY KEY,
    region_id   BIGINT      NOT NULL REFERENCES regions(region_id) ON DELETE CASCADE,
    layer_key   VARCHAR(64) NOT NULL,
    name        VARCHAR(120) NOT NULL,
    layer_type  VARCHAR(16) NOT NULL CHECK (layer_type IN ('MARKER', 'ROUTE', 'POLYGON')),
    color_hex   VARCHAR(7)  NOT NULL DEFAULT '#38BDF8' CHECK (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
    opacity     NUMERIC(3,2) NOT NULL DEFAULT 0.90 CHECK (opacity >= 0.00 AND opacity <= 1.00),
    is_visible  BOOLEAN     NOT NULL DEFAULT TRUE,
    is_locked   BOOLEAN     NOT NULL DEFAULT FALSE,
    draw_order  INTEGER     NOT NULL DEFAULT 10 CHECK (draw_order >= 0),
    created_by  BIGINT      REFERENCES users(user_id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_gis_layers_region_key UNIQUE (region_id, layer_key)
);

-- -----------------------------------------------------------------------------
-- 4. SPATIAL ENTITIES (3D Coordinates + WGS84 PostGIS Geometry)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS spatial_entities (
    entity_id    BIGSERIAL PRIMARY KEY,
    region_id    BIGINT           NOT NULL REFERENCES regions(region_id) ON DELETE CASCADE,
    layer_id     BIGINT           NOT NULL REFERENCES gis_layers(layer_id) ON DELETE CASCADE,
    entity_code  VARCHAR(64)      UNIQUE,
    entity_type  VARCHAR(24)      NOT NULL CHECK (entity_type IN (
                     'NDRF_BASE', 'RELIEF_CAMP', 'HOSPITAL', 'HELIPAD',
                     'SOS_ALERT', 'SENSOR_NODE', 'HAZARD_ZONE', 'DEPOT'
                 )),
    name         VARCHAR(160)     NOT NULL,
    description  TEXT             NOT NULL DEFAULT '',
    x            DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    y            DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    z            DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    lat          DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN 5.0 AND 38.5),
    lng          DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN 67.0 AND 98.5),
    geom         GEOMETRY(Geometry, 4326) NOT NULL,
    elevation_m  DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    severity     VARCHAR(16)      NOT NULL DEFAULT 'SAFE' CHECK (severity IN ('CRITICAL', 'HIGH', 'MODERATE', 'SAFE')),
    is_submerged BOOLEAN          NOT NULL DEFAULT FALSE,
    metadata     JSONB            NOT NULL DEFAULT '{}'::jsonb,
    created_by   BIGINT           REFERENCES users(user_id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ      NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ      NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 5. RELIEF CAMPS (1:1 specialization of spatial_entities)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS relief_camps (
    camp_id           BIGSERIAL PRIMARY KEY,
    entity_id         BIGINT       NOT NULL UNIQUE REFERENCES spatial_entities(entity_id) ON DELETE CASCADE,
    region_id         BIGINT       NOT NULL REFERENCES regions(region_id) ON DELETE CASCADE,
    camp_code         VARCHAR(48)  NOT NULL UNIQUE,
    name              VARCHAR(160) NOT NULL,
    camp_type         VARCHAR(24)  NOT NULL CHECK (camp_type IN ('SCHOOL', 'STADIUM', 'COMMUNITY_HALL', 'FIELD_TENT', 'HOSPITAL_ANNEX')),
    max_capacity      INTEGER      NOT NULL CHECK (max_capacity > 0),
    current_occupancy INTEGER      NOT NULL DEFAULT 0 CHECK (current_occupancy >= 0),
    status            VARCHAR(16)  NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'FULL', 'SUBMERGED', 'CLOSED')),
    contact_phone     VARCHAR(24)  NOT NULL DEFAULT '',
    manager_user_id   BIGINT       REFERENCES users(user_id) ON DELETE SET NULL,
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_camp_occupancy_le_cap CHECK (current_occupancy <= max_capacity)
);

-- -----------------------------------------------------------------------------
-- 6. DISASTERS & INCIDENTS (with USGS external_source_id dedupe)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS disasters_incidents (
    incident_id        BIGSERIAL PRIMARY KEY,
    region_id          BIGINT           NOT NULL REFERENCES regions(region_id) ON DELETE CASCADE,
    entity_id          BIGINT           REFERENCES spatial_entities(entity_id) ON DELETE SET NULL,
    external_source_id VARCHAR(100)     UNIQUE,
    source_system      VARCHAR(20)      NOT NULL DEFAULT 'MANUAL' CHECK (source_system IN ('MANUAL', 'USGS', 'OPEN_METEO', 'CITIZEN_SOS', 'SIMULATION')),
    hazard_type        VARCHAR(20)      NOT NULL CHECK (hazard_type IN ('FLOOD', 'LANDSLIDE', 'CYCLONE', 'EARTHQUAKE', 'URBAN_FLOOD', 'HEATWAVE', 'OTHER')),
    title              VARCHAR(180)     NOT NULL,
    severity           VARCHAR(16)      NOT NULL CHECK (severity IN ('CRITICAL', 'HIGH', 'MODERATE', 'SAFE')),
    status             VARCHAR(16)      NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'MONITORING', 'CONTAINED', 'RESOLVED')),
    magnitude          NUMERIC(5,2),
    affected_count     INTEGER          NOT NULL DEFAULT 0 CHECK (affected_count >= 0),
    assigned_camp_id   BIGINT           REFERENCES relief_camps(camp_id) ON DELETE SET NULL,
    reported_by        BIGINT           REFERENCES users(user_id) ON DELETE SET NULL,
    geom               GEOMETRY(Point, 4326) NOT NULL,
    details            JSONB            NOT NULL DEFAULT '{}'::jsonb,
    reported_at        TIMESTAMPTZ      NOT NULL DEFAULT NOW(),
    resolved_at        TIMESTAMPTZ,
    CONSTRAINT chk_incident_resolved_after_report CHECK (resolved_at IS NULL OR resolved_at >= reported_at)
);

-- -----------------------------------------------------------------------------
-- 7. RESOURCES INVENTORY
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS resources_inventory (
    resource_id        BIGSERIAL PRIMARY KEY,
    region_id          BIGINT       NOT NULL REFERENCES regions(region_id) ON DELETE CASCADE,
    sku_code           VARCHAR(48)  NOT NULL UNIQUE,
    resource_type      VARCHAR(24)  NOT NULL CHECK (resource_type IN (
                           'BOAT', 'MEDICAL_KIT', 'FOOD_PACKET', 'AMBULANCE',
                           'WATER_TANKER', 'RESCUE_DRONE', 'GENERATOR', 'TARPAULIN'
                       )),
    item_name          VARCHAR(140) NOT NULL,
    unit               VARCHAR(24)  NOT NULL DEFAULT 'units',
    quantity_total     INTEGER      NOT NULL CHECK (quantity_total >= 0),
    quantity_available INTEGER      NOT NULL CHECK (quantity_available >= 0),
    reorder_threshold  INTEGER      NOT NULL DEFAULT 10 CHECK (reorder_threshold >= 0),
    depot_entity_id    BIGINT       REFERENCES spatial_entities(entity_id) ON DELETE SET NULL,
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_inventory_avail_le_total CHECK (quantity_available <= quantity_total)
);

-- -----------------------------------------------------------------------------
-- 8. RESOURCE ALLOCATIONS (ACID stock deduction via trigger)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS resource_allocations (
    allocation_id     BIGSERIAL PRIMARY KEY,
    allocation_ref    VARCHAR(64) UNIQUE,
    resource_id       BIGINT      NOT NULL REFERENCES resources_inventory(resource_id) ON DELETE RESTRICT,
    incident_id       BIGINT      REFERENCES disasters_incidents(incident_id) ON DELETE SET NULL,
    camp_id           BIGINT      REFERENCES relief_camps(camp_id) ON DELETE SET NULL,
    quantity_allocated INTEGER    NOT NULL CHECK (quantity_allocated > 0),
    allocated_by      BIGINT      REFERENCES users(user_id) ON DELETE SET NULL,
    allocation_status VARCHAR(16) NOT NULL DEFAULT 'DISPATCHED' CHECK (allocation_status IN ('DISPATCHED', 'DELIVERED', 'RETURNED', 'CANCELLED')),
    notes             TEXT        NOT NULL DEFAULT '',
    allocated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_alloc_target_present CHECK (incident_id IS NOT NULL OR camp_id IS NOT NULL)
);

-- -----------------------------------------------------------------------------
-- 9. EVACUATION ROUTES (NetworkX / Manual / pgRouting)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS evacuation_routes (
    route_id          BIGSERIAL PRIMARY KEY,
    region_id         BIGINT           NOT NULL REFERENCES regions(region_id) ON DELETE CASCADE,
    layer_id          BIGINT           NOT NULL REFERENCES gis_layers(layer_id) ON DELETE CASCADE,
    route_code        VARCHAR(64)      UNIQUE,
    name              VARCHAR(160)     NOT NULL,
    start_entity_id   BIGINT           REFERENCES spatial_entities(entity_id) ON DELETE SET NULL,
    end_entity_id     BIGINT           REFERENCES spatial_entities(entity_id) ON DELETE SET NULL,
    route_geom        GEOMETRY(LineString, 4326) NOT NULL,
    waypoints_3d      JSONB            NOT NULL DEFAULT '[]'::jsonb,
    distance_m        DOUBLE PRECISION NOT NULL CHECK (distance_m >= 0),
    estimated_eta_min DOUBLE PRECISION NOT NULL CHECK (estimated_eta_min >= 0),
    risk_score        NUMERIC(5,2)     NOT NULL DEFAULT 0.00 CHECK (risk_score BETWEEN 0 AND 100),
    computed_by       VARCHAR(24)      NOT NULL DEFAULT 'NETWORKX_DIJKSTRA' CHECK (computed_by IN ('NETWORKX_DIJKSTRA', 'NETWORKX_ASTAR', 'MANUAL_DRAW', 'PGROUTING')),
    is_active         BOOLEAN          NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ      NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 10. WEATHER & RIVER FLOOD TELEMETRY SNAPSHOTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS weather_snapshots (
    snapshot_id          BIGSERIAL PRIMARY KEY,
    region_id            BIGINT           NOT NULL REFERENCES regions(region_id) ON DELETE CASCADE,
    source               VARCHAR(24)      NOT NULL CHECK (source IN ('OPEN_METEO', 'OPEN_METEO_FLOOD', 'OFFLINE_CACHE', 'SIMULATION')),
    rainfall_mm_hr       DOUBLE PRECISION NOT NULL DEFAULT 0.0 CHECK (rainfall_mm_hr >= 0),
    wind_speed_kmh       DOUBLE PRECISION NOT NULL DEFAULT 0.0 CHECK (wind_speed_kmh >= 0),
    wind_gust_kmh        DOUBLE PRECISION NOT NULL DEFAULT 0.0 CHECK (wind_gust_kmh >= 0),
    humidity_pct         DOUBLE PRECISION NOT NULL DEFAULT 0.0 CHECK (humidity_pct BETWEEN 0 AND 100),
    surface_pressure_hpa DOUBLE PRECISION NOT NULL DEFAULT 1013.25 CHECK (surface_pressure_hpa BETWEEN 850 AND 1100),
    river_discharge_m3s  DOUBLE PRECISION NOT NULL DEFAULT 0.0 CHECK (river_discharge_m3s >= 0),
    soil_saturation_pct  DOUBLE PRECISION NOT NULL DEFAULT 0.0 CHECK (soil_saturation_pct BETWEEN 0 AND 100),
    ml_risk_score        NUMERIC(5,2)     NOT NULL DEFAULT 0.00 CHECK (ml_risk_score BETWEEN 0 AND 100),
    ml_risk_class        VARCHAR(12)      NOT NULL DEFAULT 'LOW' CHECK (ml_risk_class IN ('LOW', 'MODERATE', 'HIGH', 'CRITICAL')),
    raw_payload          JSONB            NOT NULL DEFAULT '{}'::jsonb,
    recorded_at          TIMESTAMPTZ      NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 11. IMMUTABLE AUDIT LOGS (JSONB before/after diffs)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
    audit_id      BIGSERIAL PRIMARY KEY,
    table_name    VARCHAR(64) NOT NULL,
    record_id     BIGINT      NOT NULL,
    operation     VARCHAR(10) NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
    actor_user_id BIGINT      REFERENCES users(user_id) ON DELETE SET NULL,
    old_data      JSONB,
    new_data      JSONB,
    changed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- INDEXING STRATEGY (B-Tree + GiST Spatial Indexes)
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_regions_bbox_gist
    ON regions USING GIST (bbox_geom);

CREATE INDEX IF NOT EXISTS idx_gis_layers_region_order
    ON gis_layers (region_id, draw_order);

CREATE INDEX IF NOT EXISTS idx_spatial_entities_geom_gist
    ON spatial_entities USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_spatial_entities_region_layer
    ON spatial_entities (region_id, layer_id);
CREATE INDEX IF NOT EXISTS idx_spatial_entities_severity_submerged
    ON spatial_entities (severity, is_submerged);

CREATE INDEX IF NOT EXISTS idx_relief_camps_region_status
    ON relief_camps (region_id, status);

CREATE INDEX IF NOT EXISTS idx_incidents_geom_gist
    ON disasters_incidents USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_incidents_region_status_sev
    ON disasters_incidents (region_id, status, severity);
CREATE INDEX IF NOT EXISTS idx_incidents_reported_at
    ON disasters_incidents (reported_at DESC);

CREATE INDEX IF NOT EXISTS idx_resources_region_type
    ON resources_inventory (region_id, resource_type);
CREATE INDEX IF NOT EXISTS idx_allocations_resource_status
    ON resource_allocations (resource_id, allocation_status);
CREATE INDEX IF NOT EXISTS idx_allocations_incident
    ON resource_allocations (incident_id);

CREATE INDEX IF NOT EXISTS idx_routes_geom_gist
    ON evacuation_routes USING GIST (route_geom);
CREATE INDEX IF NOT EXISTS idx_routes_region_active
    ON evacuation_routes (region_id, is_active);

CREATE INDEX IF NOT EXISTS idx_weather_region_time
    ON weather_snapshots (region_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_table_record_time
    ON audit_logs (table_name, record_id, changed_at DESC);

-- =============================================================================
-- REAL POSTGRESQL TRIGGERS
-- =============================================================================

-- Trigger 1: Keep spatial_entities.geom aligned with lng/lat & stamp updated_at
CREATE OR REPLACE FUNCTION fn_spatial_entities_sync_geom()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.geom IS NULL THEN
        NEW.geom := ST_SetSRID(ST_MakePoint(NEW.lng, NEW.lat), 4326);
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_spatial_entities_sync_geom ON spatial_entities;
CREATE TRIGGER trg_spatial_entities_sync_geom
BEFORE INSERT OR UPDATE ON spatial_entities
FOR EACH ROW EXECUTE FUNCTION fn_spatial_entities_sync_geom();

-- Trigger 2: Audit every INSERT, UPDATE, DELETE on spatial_entities into audit_logs
CREATE OR REPLACE FUNCTION fn_audit_spatial_entities()
RETURNS TRIGGER AS $$
DECLARE
    v_actor BIGINT;
BEGIN
    BEGIN
        v_actor := NULLIF(current_setting('app.current_user_id', TRUE), '')::BIGINT;
    EXCEPTION WHEN OTHERS THEN
        v_actor := NULL;
    END;

    IF TG_OP = 'INSERT' THEN
        INSERT INTO audit_logs (table_name, record_id, operation, actor_user_id, old_data, new_data)
        VALUES (
            TG_TABLE_NAME,
            NEW.entity_id,
            'INSERT',
            COALESCE(v_actor, NEW.created_by),
            NULL,
            to_jsonb(NEW) - 'geom'
        );
        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        INSERT INTO audit_logs (table_name, record_id, operation, actor_user_id, old_data, new_data)
        VALUES (
            TG_TABLE_NAME,
            NEW.entity_id,
            'UPDATE',
            COALESCE(v_actor, NEW.created_by),
            to_jsonb(OLD) - 'geom',
            to_jsonb(NEW) - 'geom'
        );
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        INSERT INTO audit_logs (table_name, record_id, operation, actor_user_id, old_data, new_data)
        VALUES (
            TG_TABLE_NAME,
            OLD.entity_id,
            'DELETE',
            COALESCE(v_actor, OLD.created_by),
            to_jsonb(OLD) - 'geom',
            NULL
        );
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_spatial_entities_audit ON spatial_entities;
CREATE TRIGGER trg_spatial_entities_audit
AFTER INSERT OR UPDATE OR DELETE ON spatial_entities
FOR EACH ROW EXECUTE FUNCTION fn_audit_spatial_entities();

-- Trigger 3: Auto-toggle relief_camps.status between FULL and OPEN on occupancy change
CREATE OR REPLACE FUNCTION fn_relief_camps_auto_status()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.current_occupancy > NEW.max_capacity THEN
        RAISE EXCEPTION 'Camp occupancy (%) exceeds max_capacity (%) for camp "%"',
            NEW.current_occupancy, NEW.max_capacity, NEW.name
            USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.status NOT IN ('SUBMERGED', 'CLOSED') THEN
        IF NEW.current_occupancy >= NEW.max_capacity THEN
            NEW.status := 'FULL';
        ELSIF NEW.status = 'FULL' AND NEW.current_occupancy < NEW.max_capacity THEN
            NEW.status := 'OPEN';
        END IF;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_relief_camps_auto_status ON relief_camps;
CREATE TRIGGER trg_relief_camps_auto_status
BEFORE INSERT OR UPDATE ON relief_camps
FOR EACH ROW EXECUTE FUNCTION fn_relief_camps_auto_status();

-- Trigger 4: ACID Stock Deduction & Restoration on resource_allocations
CREATE OR REPLACE FUNCTION fn_resource_allocations_stock()
RETURNS TRIGGER AS $$
DECLARE
    v_available INTEGER;
    v_item_name VARCHAR(140);
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.allocation_status IN ('DISPATCHED', 'DELIVERED') THEN
            SELECT quantity_available, item_name
              INTO v_available, v_item_name
              FROM resources_inventory
             WHERE resource_id = NEW.resource_id
               FOR UPDATE;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Resource ID % does not exist', NEW.resource_id;
            END IF;

            IF v_available < NEW.quantity_allocated THEN
                RAISE EXCEPTION 'Insufficient stock for "%" (available: %, requested: %)',
                    v_item_name, v_available, NEW.quantity_allocated
                    USING ERRCODE = 'check_violation';
            END IF;

            UPDATE resources_inventory
               SET quantity_available = quantity_available - NEW.quantity_allocated,
                   updated_at = NOW()
             WHERE resource_id = NEW.resource_id;
        END IF;
        NEW.updated_at := NOW();
        RETURN NEW;

    ELSIF TG_OP = 'UPDATE' THEN
        -- Restock if transitioning from active allocation to RETURNED / CANCELLED
        IF OLD.allocation_status IN ('DISPATCHED', 'DELIVERED')
           AND NEW.allocation_status IN ('RETURNED', 'CANCELLED') THEN
            UPDATE resources_inventory
               SET quantity_available = LEAST(quantity_total, quantity_available + OLD.quantity_allocated),
                   updated_at = NOW()
             WHERE resource_id = OLD.resource_id;
        -- Re-deduct if re-activated from CANCELLED / RETURNED
        ELSIF OLD.allocation_status IN ('RETURNED', 'CANCELLED')
              AND NEW.allocation_status IN ('DISPATCHED', 'DELIVERED') THEN
            SELECT quantity_available, item_name
              INTO v_available, v_item_name
              FROM resources_inventory
             WHERE resource_id = NEW.resource_id
               FOR UPDATE;

            IF v_available < NEW.quantity_allocated THEN
                RAISE EXCEPTION 'Insufficient stock to re-dispatch "%" (available: %, requested: %)',
                    v_item_name, v_available, NEW.quantity_allocated
                    USING ERRCODE = 'check_violation';
            END IF;

            UPDATE resources_inventory
               SET quantity_available = quantity_available - NEW.quantity_allocated,
                   updated_at = NOW()
             WHERE resource_id = NEW.resource_id;
        END IF;
        NEW.updated_at := NOW();
        RETURN NEW;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_resource_allocations_stock ON resource_allocations;
CREATE TRIGGER trg_resource_allocations_stock
BEFORE INSERT OR UPDATE ON resource_allocations
FOR EACH ROW EXECUTE FUNCTION fn_resource_allocations_stock();

-- =============================================================================
-- STORED FUNCTIONS & PROCEDURES (PostGIS Analytics)
-- =============================================================================

-- Function 1: Find & assign nearest open relief camp using PostGIS ST_Distance
CREATE OR REPLACE FUNCTION assign_nearest_open_camp(p_incident_id BIGINT)
RETURNS TABLE (
    assigned_camp_id BIGINT,
    camp_name        VARCHAR(160),
    distance_m       DOUBLE PRECISION,
    available_slots  INTEGER
) AS $$
DECLARE
    v_region_id BIGINT;
    v_inc_geom  GEOMETRY(Point, 4326);
    v_camp      RECORD;
BEGIN
    SELECT region_id, geom
      INTO v_region_id, v_inc_geom
      FROM disasters_incidents
     WHERE incident_id = p_incident_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Incident ID % not found', p_incident_id;
    END IF;

    SELECT rc.camp_id,
           rc.name,
           ST_Distance(v_inc_geom::geography, se.geom::geography) AS dist_m,
           (rc.max_capacity - rc.current_occupancy) AS slots
      INTO v_camp
      FROM relief_camps rc
      JOIN spatial_entities se ON se.entity_id = rc.entity_id
     WHERE rc.region_id = v_region_id
       AND rc.status = 'OPEN'
       AND se.is_submerged = FALSE
       AND rc.current_occupancy < rc.max_capacity
     ORDER BY v_inc_geom::geography <-> se.geom::geography
     LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No open non-submerged relief camp with capacity in region %', v_region_id;
    END IF;

    UPDATE disasters_incidents
       SET assigned_camp_id = v_camp.camp_id
     WHERE incident_id = p_incident_id;

    RETURN QUERY SELECT v_camp.camp_id, v_camp.name, ROUND(v_camp.dist_m::numeric, 1)::double precision, v_camp.slots;
END;
$$ LANGUAGE plpgsql;

-- Function 2: Calculate composite Region Risk Index (0–100)
CREATE OR REPLACE FUNCTION calculate_region_risk_index(p_region_id BIGINT)
RETURNS TABLE (
    region_id        BIGINT,
    region_name      VARCHAR(140),
    severity_score   NUMERIC(5,2),
    camp_util_pct    NUMERIC(5,2),
    submerged_pct    NUMERIC(5,2),
    composite_index  NUMERIC(5,2),
    risk_band        VARCHAR(12)
) AS $$
DECLARE
    v_region_name    VARCHAR(140);
    v_sev_score      NUMERIC := 0;
    v_camp_util      NUMERIC := 0;
    v_sub_pct        NUMERIC := 0;
    v_total_index    NUMERIC := 0;
    v_band           VARCHAR(12) := 'LOW';
BEGIN
    SELECT r.name INTO v_region_name FROM regions r WHERE r.region_id = p_region_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Region ID % not found', p_region_id;
    END IF;

    SELECT LEAST(100, COALESCE(SUM(
        CASE severity
            WHEN 'CRITICAL' THEN 28
            WHEN 'HIGH'     THEN 16
            WHEN 'MODERATE' THEN 8
            ELSE 2
        END
    ), 0))
      INTO v_sev_score
      FROM disasters_incidents
     WHERE disasters_incidents.region_id = p_region_id
       AND status IN ('ACTIVE', 'MONITORING');

    SELECT COALESCE(
        ROUND(100.0 * SUM(current_occupancy) / NULLIF(SUM(max_capacity), 0), 2), 0
    )
      INTO v_camp_util
      FROM relief_camps
     WHERE relief_camps.region_id = p_region_id;

    SELECT COALESCE(
        ROUND(100.0 * COUNT(*) FILTER (WHERE is_submerged) / NULLIF(COUNT(*), 0), 2), 0
    )
      INTO v_sub_pct
      FROM spatial_entities
     WHERE spatial_entities.region_id = p_region_id;

    v_total_index := ROUND(
        LEAST(100, (v_sev_score * 0.50) + (v_camp_util * 0.25) + (v_sub_pct * 0.25)), 2
    );

    v_band := CASE
        WHEN v_total_index >= 75 THEN 'CRITICAL'
        WHEN v_total_index >= 50 THEN 'HIGH'
        WHEN v_total_index >= 25 THEN 'MODERATE'
        ELSE 'LOW'
    END;

    RETURN QUERY SELECT
        p_region_id,
        v_region_name,
        ROUND(v_sev_score, 2),
        ROUND(v_camp_util, 2),
        ROUND(v_sub_pct, 2),
        v_total_index,
        v_band;
END;
$$ LANGUAGE plpgsql;

-- Atomic Stored Procedure: Assign camp + dispatch resource inside one transaction boundary
CREATE OR REPLACE PROCEDURE sp_dispatch_emergency_package(
    p_incident_id BIGINT,
    p_resource_id BIGINT,
    p_quantity    INTEGER,
    p_user_id     BIGINT,
    p_notes       TEXT DEFAULT 'Automated emergency dispatch'
)
LANGUAGE plpgsql AS $$
DECLARE
    v_camp RECORD;
BEGIN
    SELECT * INTO v_camp FROM assign_nearest_open_camp(p_incident_id);

    INSERT INTO resource_allocations (
        resource_id, incident_id, camp_id, quantity_allocated, allocated_by, allocation_status, notes
    ) VALUES (
        p_resource_id, p_incident_id, v_camp.assigned_camp_id, p_quantity, p_user_id, 'DISPATCHED', p_notes
    );
END;
$$;

-- =============================================================================
-- ANALYTICAL SQL VIEWS
-- =============================================================================

CREATE OR REPLACE VIEW v_active_critical_alerts AS
SELECT
    di.incident_id,
    r.slug          AS region_slug,
    r.name          AS region_name,
    di.title,
    di.hazard_type,
    di.severity,
    di.status,
    di.source_system,
    di.external_source_id,
    di.magnitude,
    di.affected_count,
    rc.name         AS assigned_camp_name,
    rc.status       AS assigned_camp_status,
    ST_Y(di.geom)   AS lat,
    ST_X(di.geom)   AS lng,
    di.reported_at
FROM disasters_incidents di
JOIN regions r ON r.region_id = di.region_id
LEFT JOIN relief_camps rc ON rc.camp_id = di.assigned_camp_id
WHERE di.status IN ('ACTIVE', 'MONITORING')
  AND di.severity IN ('CRITICAL', 'HIGH')
ORDER BY
    CASE di.severity WHEN 'CRITICAL' THEN 1 ELSE 2 END,
    di.reported_at DESC;

CREATE OR REPLACE VIEW v_resource_shortage_report AS
SELECT
    ri.resource_id,
    r.slug          AS region_slug,
    r.name          AS region_name,
    ri.sku_code,
    ri.resource_type,
    ri.item_name,
    ri.unit,
    ri.quantity_total,
    ri.quantity_available,
    ri.reorder_threshold,
    (ri.reorder_threshold - ri.quantity_available) AS deficit_qty,
    CASE
        WHEN ri.quantity_available = 0 THEN 'OUT_OF_STOCK'
        WHEN ri.quantity_available <= (ri.reorder_threshold / 2.0) THEN 'CRITICAL_LOW'
        ELSE 'LOW'
    END AS shortage_level
FROM resources_inventory ri
JOIN regions r ON r.region_id = ri.region_id
WHERE ri.quantity_available <= ri.reorder_threshold
ORDER BY deficit_qty DESC, ri.item_name ASC;

CREATE OR REPLACE VIEW v_layer_entity_summary AS
SELECT
    gl.layer_id,
    r.slug          AS region_slug,
    gl.name         AS layer_name,
    gl.layer_type,
    gl.color_hex,
    gl.is_visible,
    gl.is_locked,
    COUNT(se.entity_id) AS entity_count,
    COUNT(se.entity_id) FILTER (WHERE se.severity = 'CRITICAL') AS critical_count,
    COUNT(se.entity_id) FILTER (WHERE se.is_submerged) AS submerged_count
FROM gis_layers gl
JOIN regions r ON r.region_id = gl.region_id
LEFT JOIN spatial_entities se ON se.layer_id = gl.layer_id
GROUP BY gl.layer_id, r.slug, gl.name, gl.layer_type, gl.color_hex, gl.is_visible, gl.is_locked
ORDER BY r.slug, gl.draw_order;

CREATE OR REPLACE VIEW v_camp_occupancy_dashboard AS
SELECT
    rc.camp_id,
    r.slug          AS region_slug,
    r.name          AS region_name,
    rc.camp_code,
    rc.name         AS camp_name,
    rc.camp_type,
    rc.status,
    rc.max_capacity,
    rc.current_occupancy,
    (rc.max_capacity - rc.current_occupancy) AS available_slots,
    ROUND(100.0 * rc.current_occupancy / NULLIF(rc.max_capacity, 0), 1) AS utilization_pct,
    se.elevation_m,
    se.is_submerged,
    se.lat,
    se.lng
FROM relief_camps rc
JOIN regions r ON r.region_id = rc.region_id
JOIN spatial_entities se ON se.entity_id = rc.entity_id
ORDER BY utilization_pct DESC, rc.name ASC;
