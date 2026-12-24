-- =============================================================================
-- BHARAT-DRISHTI 3D: Idempotent Realistic Indian Disaster Seed Dataset
-- Safe to execute repeatedly (ON CONFLICT DO NOTHING / natural-key lookups).
-- Note: Demo credentials below are strictly for local offline academic viva use.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. DEMO RBAC USERS (bcrypt hashed via pgcrypto)
-- -----------------------------------------------------------------------------
INSERT INTO users (username, email, password_hash, role, full_name, badge_code)
VALUES
    ('admin_cmd',    'admin@bharat-drishti.local',   crypt('Admin@Demo123!', gen_salt('bf', 10)), 'ADMIN',        'NDMA Command Director', 'NDMA-001'),
    ('ndrf_officer', 'ndrf@bharat-drishti.local',    crypt('Ndrf@Demo123!',  gen_salt('bf', 10)), 'NDRF_OFFICER', 'Commandant Vikram Nair', 'NDRF-04BN'),
    ('citizen_demo', 'citizen@bharat-drishti.local', crypt('Citizen@123!',   gen_salt('bf', 10)), 'CITIZEN',      'Aarav Menon',            NULL)
ON CONFLICT (username) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. FOUR INDIAN DISASTER REGIONS
-- -----------------------------------------------------------------------------
INSERT INTO regions (
    slug, name, state_name, primary_hazard, center_lat, center_lng,
    bbox_geom, default_camera_pos, default_water_level_m,
    terrain_elevation_min_m, terrain_elevation_max_m, description
)
VALUES
(
    'kerala-floodplains',
    'Kerala Floodplains (Wayanad / Alappuzha)',
    'Kerala',
    'FLOOD',
    11.55, 76.12,
    ST_MakeEnvelope(75.80, 11.25, 76.45, 11.85, 4326),
    '{"x": -12, "y": 48, "z": 74}'::jsonb,
    8.5, 2.0, 2100.0,
    'High-rainfall Western Ghats drainage corridor combining Wayanad hillside runoff with low-lying backwater floodplains.'
),
(
    'uttarakhand-chamoli',
    'Uttarakhand Landslide Zone (Chamoli)',
    'Uttarakhand',
    'LANDSLIDE',
    30.41, 79.32,
    ST_MakeEnvelope(79.05, 30.18, 79.60, 30.65, 4326),
    '{"x": 18, "y": 62, "z": 78}'::jsonb,
    0.0, 950.0, 4200.0,
    'Steep Himalayan valley prone to cloudburst debris flows, rockfalls, and glacial-river surge alerts along Alaknanda.'
),
(
    'odisha-cyclone-coast',
    'Odisha Cyclone Coast (Puri / Cuttack)',
    'Odisha',
    'CYCLONE',
    19.81, 85.83,
    ST_MakeEnvelope(85.50, 19.65, 86.25, 20.55, 4326),
    '{"x": 22, "y": 44, "z": 82}'::jsonb,
    3.2, 0.0, 140.0,
    'Bay of Bengal landfall belt subject to severe cyclonic storm surge, gale winds, and Mahanadi delta flooding.'
),
(
    'telangana-musi-basin',
    'Telangana Urban Flood Basin (Hyderabad / Musi)',
    'Telangana',
    'URBAN_FLOOD',
    17.37, 78.47,
    ST_MakeEnvelope(78.25, 17.24, 78.68, 17.52, 4326),
    '{"x": 0, "y": 42, "z": 70}'::jsonb,
    4.0, 480.0, 620.0,
    'Dense urban catchment along the Musi River channel and Osmansagar/Himayatsagar outflow corridors.'
)
ON CONFLICT (slug) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. EDITABLE GIS LAYERS (3 per region = 12 layers)
-- -----------------------------------------------------------------------------
WITH admin_u AS (SELECT user_id FROM users WHERE username = 'admin_cmd' LIMIT 1),
layer_seed (slug, layer_key, name, layer_type, color_hex, opacity, draw_order) AS (
    VALUES
        ('kerala-floodplains',   'kerala-infra',    'Shelters, Hospitals & NDRF', 'MARKER',  '#38BDF8', 0.95, 1),
        ('kerala-floodplains',   'kerala-routes',   'High-Ground Evacuation',     'ROUTE',   '#22C55E', 0.95, 2),
        ('kerala-floodplains',   'kerala-hazards',  'Flood & Runoff Zones',       'POLYGON', '#EF4444', 0.40, 3),

        ('uttarakhand-chamoli',  'uk-infra',        'Helipads & Command Posts',   'MARKER',  '#F59E0B', 0.95, 1),
        ('uttarakhand-chamoli',  'uk-routes',       'Ridge Bypass Corridors',     'ROUTE',   '#22C55E', 0.95, 2),
        ('uttarakhand-chamoli',  'uk-hazards',      'Landslide Scarp Zones',      'POLYGON', '#DC2626', 0.45, 3),

        ('odisha-cyclone-coast', 'odisha-infra',    'Cyclone Shelters & Bases',   'MARKER',  '#38BDF8', 0.95, 1),
        ('odisha-cyclone-coast', 'odisha-routes',   'Coastal Inland Routes',      'ROUTE',   '#10B981', 0.95, 2),
        ('odisha-cyclone-coast', 'odisha-hazards',  'Storm Surge Envelope',       'POLYGON', '#F97316', 0.42, 3),

        ('telangana-musi-basin', 'hyd-infra',       'Urban Shelters & Sensors',   'MARKER',  '#A78BFA', 0.95, 1),
        ('telangana-musi-basin', 'hyd-routes',      'Musi River Safe Corridors',  'ROUTE',   '#22C55E', 0.95, 2),
        ('telangana-musi-basin', 'hyd-hazards',     'Low-Lying Overflow Zones',   'POLYGON', '#EF4444', 0.38, 3)
)
INSERT INTO gis_layers (region_id, layer_key, name, layer_type, color_hex, opacity, draw_order, created_by)
SELECT r.region_id, ls.layer_key, ls.name, ls.layer_type, ls.color_hex, ls.opacity, ls.draw_order, (SELECT user_id FROM admin_u)
FROM layer_seed ls
JOIN regions r ON r.slug = ls.slug
ON CONFLICT (region_id, layer_key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. SPATIAL ENTITIES (24 realistic Indian locations across all 4 regions)
-- -----------------------------------------------------------------------------
WITH ndrf_u AS (SELECT user_id FROM users WHERE username = 'ndrf_officer' LIMIT 1),
entity_seed (region_slug, layer_key, entity_code, entity_type, name, description, x, y, z, lat, lng, elev_m, severity, is_submerged) AS (
    VALUES
        -- Kerala Floodplains
        ('kerala-floodplains', 'kerala-infra', 'KL-NDRF-01', 'NDRF_BASE',   '4th Bn NDRF Staging Base (Kalpetta)', 'Boat launch and aerial rescue command.', -14, 18,  8, 11.610, 76.082, 780, 'SAFE',     FALSE),
        ('kerala-floodplains', 'kerala-infra', 'KL-CAMP-01', 'RELIEF_CAMP', 'Kalpetta Govt High School Camp',      'Primary dry-ground school shelter.',      -6, 15,  4, 11.605, 76.091, 760, 'HIGH',     FALSE),
        ('kerala-floodplains', 'kerala-infra', 'KL-CAMP-02', 'RELIEF_CAMP', 'Meppadi Community Hall Shelter',      'Hillside relief hall near Chooralmala.',  12, 11, -6, 11.553, 76.135, 810, 'CRITICAL', FALSE),
        ('kerala-floodplains', 'kerala-infra', 'KL-CAMP-03', 'RELIEF_CAMP', 'Vythiri Valley Field Camp',           'Low-bank tent camp at flood risk.',      -20,  5, 18, 11.540, 76.040, 690, 'CRITICAL', TRUE),
        ('kerala-floodplains', 'kerala-infra', 'KL-HOSP-01', 'HOSPITAL',    'Wayanad District General Hospital',   'Emergency trauma and waterborne ward.',   -2, 19,  0, 11.622, 76.077, 795, 'MODERATE', FALSE),
        ('kerala-floodplains', 'kerala-infra', 'KL-SENS-01', 'SENSOR_NODE', 'Kabini Tributary Gauge #04',          'Ultrasonic river level telemetry node.',   8,  6, 14, 11.591, 76.165, 705, 'HIGH',     FALSE),

        -- Uttarakhand Landslide Zone
        ('uttarakhand-chamoli', 'uk-infra', 'UK-NDRF-01', 'NDRF_BASE',   '15th Bn NDRF Post (Gopeshwar)',        'High-altitude mountain rescue hub.',     -18, 28, 10, 30.408, 79.319, 1540, 'SAFE',     FALSE),
        ('uttarakhand-chamoli', 'uk-infra', 'UK-CAMP-01', 'RELIEF_CAMP', 'Joshimath Relief Stadium',             'Stabilized plateau shelter ground.',      15, 36,-12, 30.556, 79.566, 1890, 'HIGH',     FALSE),
        ('uttarakhand-chamoli', 'uk-infra', 'UK-CAMP-02', 'RELIEF_CAMP', 'Pipalkoti Transit Hall',               'Highway-side evacuation transit camp.',   -4, 22, 16, 30.431, 79.427, 1340, 'MODERATE', FALSE),
        ('uttarakhand-chamoli', 'uk-infra', 'UK-HELI-01', 'HELIPAD',     'Gauchar Airstrip Helipad',             'MI-17 heavy-lift landing pad.',          -24, 18, 22, 30.291, 79.156,  860, 'SAFE',     FALSE),
        ('uttarakhand-chamoli', 'uk-infra', 'UK-SOS-01',  'SOS_ALERT',   'Raini Village Slope Failure SOS',      'Blocked NH-07 approach corridor.',        22, 31, -4, 30.487, 79.689, 2010, 'CRITICAL', FALSE),
        ('uttarakhand-chamoli', 'uk-infra', 'UK-SENS-01', 'SENSOR_NODE', 'Alaknanda Pore-Pressure Node #11',     'Slope tilt & rainfall sensor.',            8, 29,  2, 30.462, 79.485, 1680, 'HIGH',     FALSE),

        -- Odisha Cyclone Coast
        ('odisha-cyclone-coast', 'odisha-infra', 'OD-NDRF-01', 'NDRF_BASE',   '3rd Bn NDRF Mundali HQ (Cuttack)',   'Coastal cyclone rapid-response HQ.',     -16, 11,-18, 20.449, 85.752,  34, 'SAFE',     FALSE),
        ('odisha-cyclone-coast', 'odisha-infra', 'OD-CAMP-01', 'RELIEF_CAMP', 'Puri Multi-Purpose Cyclone Shelter', 'Reinforced RCC shelter 4km inland.',      10,  7, 14, 19.832, 85.818,  18, 'HIGH',     FALSE),
        ('odisha-cyclone-coast', 'odisha-infra', 'OD-CAMP-02', 'RELIEF_CAMP', 'Konark Marine Drive Camp',           'Coastal relief cluster near surge line.', 22,  2,  8, 19.887, 86.094,   6, 'CRITICAL', TRUE),
        ('odisha-cyclone-coast', 'odisha-infra', 'OD-CAMP-03', 'RELIEF_CAMP', 'Bhubaneswar Kalinga Stadium Hub',    'Mega inland staging and medical depot.',  -8, 14,-10, 20.290, 85.824,  45, 'SAFE',     FALSE),
        ('odisha-cyclone-coast', 'odisha-infra', 'OD-HOSP-01', 'HOSPITAL',    'AIIMS Bhubaneswar Trauma Block',     'Regional referral hospital.',            -12, 13, -6, 20.231, 85.775,  42, 'SAFE',     FALSE),
        ('odisha-cyclone-coast', 'odisha-infra', 'OD-SENS-01', 'SENSOR_NODE', 'Bay Coast Anemometer Tower #03',     'Live wind gust & pressure telemetry.',    26,  4, 18, 19.798, 85.850,  11, 'CRITICAL', FALSE),

        -- Telangana Urban Flood Basin
        ('telangana-musi-basin', 'hyd-infra', 'TS-NDRF-01', 'NDRF_BASE',   '10th Bn NDRF Urban Base (Musi East)',  'Inflatable boats & swift-water team.',    16, 12,  4, 17.368, 78.528, 512, 'SAFE',     FALSE),
        ('telangana-musi-basin', 'hyd-infra', 'TS-CAMP-01', 'RELIEF_CAMP', 'LB Stadium Emergency Relief Hub',      'Central city mass shelter.',              -4, 15, -8, 17.400, 78.471, 526, 'MODERATE', FALSE),
        ('telangana-musi-basin', 'hyd-infra', 'TS-CAMP-02', 'RELIEF_CAMP', 'Chaderghat Riverside Relief Hall',     'Bridge-side shelter watching crest.',      6,  6,  8, 17.372, 78.497, 496, 'HIGH',     FALSE),
        ('telangana-musi-basin', 'hyd-infra', 'TS-HOSP-01', 'HOSPITAL',    'Osmania General Hospital Emergency',   'Major riverfront trauma center.',          0, 10,  2, 17.375, 78.475, 504, 'HIGH',     FALSE),
        ('telangana-musi-basin', 'hyd-infra', 'TS-DEPOT-01','DEPOT',       'Rajendranagar Relief Logistics Depot', 'Food packets, tankers & generators.',    -18, 13, 14, 17.326, 78.401, 535, 'SAFE',     FALSE),
        ('telangana-musi-basin', 'hyd-infra', 'TS-SENS-01', 'SENSOR_NODE', 'Osmansagar Outflow Gauge #07',         'Urban catchment discharge monitor.',     -22,  9, 10, 17.376, 78.299, 542, 'HIGH',     FALSE)
)
INSERT INTO spatial_entities (
    region_id, layer_id, entity_code, entity_type, name, description,
    x, y, z, lat, lng, geom, elevation_m, severity, is_submerged, created_by
)
SELECT
    r.region_id,
    gl.layer_id,
    es.entity_code,
    es.entity_type,
    es.name,
    es.description,
    es.x, es.y, es.z, es.lat, es.lng,
    ST_SetSRID(ST_MakePoint(es.lng, es.lat), 4326),
    es.elev_m,
    es.severity,
    es.is_submerged,
    (SELECT user_id FROM ndrf_u)
FROM entity_seed es
JOIN regions r ON r.slug = es.region_slug
JOIN gis_layers gl ON gl.region_id = r.region_id AND gl.layer_key = es.layer_key
ON CONFLICT (entity_code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 5. RELIEF CAMPS (10 camps; includes FULL & SUBMERGED demos for trigger/view showcase)
-- -----------------------------------------------------------------------------
WITH camp_seed (entity_code, camp_code, camp_type, max_capacity, current_occupancy, status, phone) AS (
    VALUES
        ('KL-CAMP-01', 'RC-KL-001', 'SCHOOL',         600, 480, 'OPEN',      '+91-4936-202101'),
        ('KL-CAMP-02', 'RC-KL-002', 'COMMUNITY_HALL', 350, 350, 'OPEN',      '+91-4936-282411'), -- Trigger auto-sets FULL!
        ('KL-CAMP-03', 'RC-KL-003', 'FIELD_TENT',     250, 120, 'SUBMERGED', '+91-4936-256108'),
        ('UK-CAMP-01', 'RC-UK-001', 'STADIUM',        800, 520, 'OPEN',      '+91-1389-222300'),
        ('UK-CAMP-02', 'RC-UK-002', 'COMMUNITY_HALL', 300, 165, 'OPEN',      '+91-1372-265210'),
        ('OD-CAMP-01', 'RC-OD-001', 'COMMUNITY_HALL', 750, 610, 'OPEN',      '+91-6752-223199'),
        ('OD-CAMP-02', 'RC-OD-002', 'FIELD_TENT',     400, 190, 'SUBMERGED', '+91-6758-236880'),
        ('OD-CAMP-03', 'RC-OD-003', 'STADIUM',       2000, 740, 'OPEN',      '+91-674-2501122'),
        ('TS-CAMP-01', 'RC-TS-001', 'STADIUM',       1500, 680, 'OPEN',      '+91-40-23234567'),
        ('TS-CAMP-02', 'RC-TS-002', 'COMMUNITY_HALL', 450, 410, 'OPEN',      '+91-40-24557890')
)
INSERT INTO relief_camps (
    entity_id, region_id, camp_code, name, camp_type, max_capacity, current_occupancy, status, contact_phone
)
SELECT se.entity_id, se.region_id, cs.camp_code, se.name, cs.camp_type, cs.max_capacity, cs.current_occupancy, cs.status, cs.phone
FROM camp_seed cs
JOIN spatial_entities se ON se.entity_code = cs.entity_code
ON CONFLICT (camp_code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 6. DISASTERS & INCIDENTS (includes USGS-style external_source_id dedupe rows)
-- -----------------------------------------------------------------------------
WITH admin_u AS (SELECT user_id FROM users WHERE username = 'admin_cmd' LIMIT 1),
inc_seed (region_slug, entity_code, ext_id, source_system, hazard_type, title, severity, status, magnitude, affected, lat, lng) AS (
    VALUES
        ('kerala-floodplains',   'KL-CAMP-02', 'MANUAL-KL-2026-01', 'MANUAL',      'FLOOD',       'Meppadi-Chooralmala Flash Surge',          'CRITICAL', 'ACTIVE',     NULL, 14500, 11.553, 76.135),
        ('kerala-floodplains',   'KL-SENS-01', 'OM-KL-FLOOD-01',    'OPEN_METEO',  'FLOOD',       'Kabini Tributary Stage-3 Overflow',        'HIGH',     'ACTIVE',     NULL,  6200, 11.591, 76.165),
        ('uttarakhand-chamoli',  'UK-SOS-01',  'MANUAL-UK-2026-01', 'CITIZEN_SOS', 'LANDSLIDE',   'Raini Approach Debris Slide (NH-07)',      'CRITICAL', 'ACTIVE',     NULL,  2800, 30.487, 79.689),
        ('uttarakhand-chamoli',  NULL,         'us7000demo_uk42',   'USGS',        'EARTHQUAKE',  'M 4.2 — 18km NE of Chamoli, Uttarakhand',  'MODERATE', 'MONITORING',  4.2,   900, 30.520, 79.460),
        ('odisha-cyclone-coast', 'OD-SENS-01', 'MANUAL-OD-2026-01', 'OPEN_METEO',  'CYCLONE',     'Severe Cyclonic Surge Warning (Puri)',     'CRITICAL', 'ACTIVE',     NULL, 38000, 19.798, 85.850),
        ('odisha-cyclone-coast', 'OD-CAMP-02', 'MANUAL-OD-2026-02', 'MANUAL',      'CYCLONE',     'Konark Coastal Embankment Inundation',     'HIGH',     'ACTIVE',     NULL,  9400, 19.887, 86.094),
        ('telangana-musi-basin', 'TS-CAMP-02', 'MANUAL-TS-2026-01', 'OPEN_METEO',  'URBAN_FLOOD', 'Chaderghat Bridge Musi Crest Alert',       'HIGH',     'ACTIVE',     NULL, 11200, 17.372, 78.497),
        ('telangana-musi-basin', NULL,         'us7000demo_ts38',   'USGS',        'EARTHQUAKE',  'M 3.8 — Deccan Micro-Tremor (Telangana)',  'SAFE',     'RESOLVED',    3.8,   120, 17.440, 78.390)
)
INSERT INTO disasters_incidents (
    region_id, entity_id, external_source_id, source_system, hazard_type,
    title, severity, status, magnitude, affected_count, reported_by, geom
)
SELECT
    r.region_id,
    se.entity_id,
    i.ext_id,
    i.source_system,
    i.hazard_type,
    i.title,
    i.severity,
    i.status,
    i.magnitude,
    i.affected,
    (SELECT user_id FROM admin_u),
    ST_SetSRID(ST_MakePoint(i.lng, i.lat), 4326)
FROM inc_seed i
JOIN regions r ON r.slug = i.region_slug
LEFT JOIN spatial_entities se ON se.entity_code = i.entity_code
ON CONFLICT (external_source_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 7. RESOURCES INVENTORY (deliberate low-stock items for shortage view)
-- -----------------------------------------------------------------------------
WITH res_seed (region_slug, sku_code, resource_type, item_name, unit, qty_total, qty_avail, reorder_thresh) AS (
    VALUES
        ('kerala-floodplains',   'SKU-KL-BOAT-01', 'BOAT',         'Inflatable Motorized Rescue Boats', 'boats',   20,  14, 15),
        ('kerala-floodplains',   'SKU-KL-MED-01',  'MEDICAL_KIT',  'Waterborne Trauma Medical Kits',    'kits',   200,  70, 80),
        ('kerala-floodplains',   'SKU-KL-FOOD-01', 'FOOD_PACKET',  'Ready-to-Eat Ration Packs',         'packs', 5000, 3200, 1200),
        ('kerala-floodplains',   'SKU-KL-AMB-01',  'AMBULANCE',    '4x4 Hill Emergency Ambulances',     'units',   12,   4,  6),

        ('uttarakhand-chamoli',  'SKU-UK-DRON-01', 'RESCUE_DRONE', 'Thermal Search Drones',             'drones',   8,   2,  4),
        ('uttarakhand-chamoli',  'SKU-UK-MED-01',  'MEDICAL_KIT',  'High-Altitude Trauma Kits',         'kits',   150,  95, 50),
        ('uttarakhand-chamoli',  'SKU-UK-GEN-01',  'GENERATOR',    'Portable Diesel Generators 10kVA',  'units',   18,   5,  8),
        ('uttarakhand-chamoli',  'SKU-UK-TARP-01', 'TARPAULIN',    'Reinforced Weather Tarpaulins',     'sheets', 400, 260, 150),

        ('odisha-cyclone-coast', 'SKU-OD-BOAT-01', 'BOAT',         'Coastal FRP Rescue Crafts',         'boats',   35,  10, 18),
        ('odisha-cyclone-coast', 'SKU-OD-WATR-01', 'WATER_TANKER', 'Potable Water Tankers 6000L',       'tankers', 16,  11,  6),
        ('odisha-cyclone-coast', 'SKU-OD-FOOD-01', 'FOOD_PACKET',  'Cyclone Dry Ration Kits',           'kits',  8000, 5600, 2500),
        ('odisha-cyclone-coast', 'SKU-OD-GEN-01',  'GENERATOR',    'Shelter Backup Generators 25kVA',   'units',   14,   3,  6),

        ('telangana-musi-basin', 'SKU-TS-BOAT-01', 'BOAT',         'Urban Swift-Water Dinghies',        'boats',   18,  13,  8),
        ('telangana-musi-basin', 'SKU-TS-AMB-01',  'AMBULANCE',    'ALS Emergency Ambulances',          'units',   22,  15,  8),
        ('telangana-musi-basin', 'SKU-TS-WATR-01', 'WATER_TANKER', 'Municipal Water Tankers',           'tankers', 20,   6, 10),
        ('telangana-musi-basin', 'SKU-TS-FOOD-01', 'FOOD_PACKET',  'Cooked Meal Relief Containers',     'boxes', 3500, 2400, 900)
)
INSERT INTO resources_inventory (
    region_id, sku_code, resource_type, item_name, unit, quantity_total, quantity_available, reorder_threshold
)
SELECT r.region_id, rs.sku_code, rs.resource_type, rs.item_name, rs.unit, rs.qty_total, rs.qty_avail, rs.reorder_thresh
FROM res_seed rs
JOIN regions r ON r.slug = rs.region_slug
ON CONFLICT (sku_code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 8. SAMPLE IDEMPOTENT RESOURCE ALLOCATIONS (fires ACID stock deduction trigger)
-- -----------------------------------------------------------------------------
WITH alloc_seed (alloc_ref, sku_code, ext_inc_id, camp_code, qty, notes) AS (
    VALUES
        ('ALLOC-SEED-001', 'SKU-KL-BOAT-01', 'MANUAL-KL-2026-01', 'RC-KL-001', 4, 'Initial Wayanad swift-water dispatch'),
        ('ALLOC-SEED-002', 'SKU-OD-BOAT-01', 'MANUAL-OD-2026-01', 'RC-OD-001', 6, 'Pre-landfall Puri coastal staging'),
        ('ALLOC-SEED-003', 'SKU-UK-DRON-01', 'MANUAL-UK-2026-01', 'RC-UK-001', 1, 'Raini ridge thermal sweep'),
        ('ALLOC-SEED-004', 'SKU-TS-WATR-01', 'MANUAL-TS-2026-01', 'RC-TS-002', 2, 'Safe potable supply to Chaderghat')
)
INSERT INTO resource_allocations (
    allocation_ref, resource_id, incident_id, camp_id, quantity_allocated, allocated_by, allocation_status, notes
)
SELECT
    a.alloc_ref,
    ri.resource_id,
    di.incident_id,
    rc.camp_id,
    a.qty,
    (SELECT user_id FROM users WHERE username = 'ndrf_officer' LIMIT 1),
    'DISPATCHED',
    a.notes
FROM alloc_seed a
JOIN resources_inventory ri ON ri.sku_code = a.sku_code
LEFT JOIN disasters_incidents di ON di.external_source_id = a.ext_inc_id
LEFT JOIN relief_camps rc ON rc.camp_code = a.camp_code
WHERE NOT EXISTS (
    SELECT 1 FROM resource_allocations existing WHERE existing.allocation_ref = a.alloc_ref
);

-- -----------------------------------------------------------------------------
-- 9. EVACUATION ROUTES (4 initial NetworkX-ready safe corridors)
-- -----------------------------------------------------------------------------
WITH route_seed (region_slug, layer_key, route_code, name, wkt, waypoints, dist_m, eta_min, risk_score) AS (
    VALUES
        (
            'kerala-floodplains', 'kerala-routes', 'RT-KL-01',
            'Meppadi to Kalpetta High-Ground Corridor',
            'LINESTRING(76.135 11.553, 76.112 11.580, 76.091 11.605)',
            '[{"x":12,"y":12,"z":-6},{"x":3,"y":15,"z":-1},{"x":-6,"y":16,"z":4}]'::jsonb,
            7850, 19.5, 22.4
        ),
        (
            'uttarakhand-chamoli', 'uk-routes', 'RT-UK-01',
            'Pipalkoti to Joshimath Bypass Ridge',
            'LINESTRING(79.427 30.431, 79.490 30.492, 79.566 30.556)',
            '[{"x":-4,"y":23,"z":16},{"x":6,"y":31,"z":2},{"x":15,"y":37,"z":-12}]'::jsonb,
            19400, 42.0, 31.8
        ),
        (
            'odisha-cyclone-coast', 'odisha-routes', 'RT-OD-01',
            'Puri Shelter Inland Express Link',
            'LINESTRING(85.818 19.832, 85.820 20.060, 85.824 20.290)',
            '[{"x":10,"y":8,"z":14},{"x":1,"y":12,"z":2},{"x":-8,"y":15,"z":-10}]'::jsonb,
            51200, 68.0, 18.5
        ),
        (
            'telangana-musi-basin', 'hyd-routes', 'RT-TS-01',
            'Chaderghat to LB Stadium Safe Route',
            'LINESTRING(78.497 17.372, 78.485 17.388, 78.471 17.400)',
            '[{"x":6,"y":7,"z":8},{"x":1,"y":12,"z":0},{"x":-4,"y":16,"z":-8}]'::jsonb,
            4350, 14.0, 15.2
        )
)
INSERT INTO evacuation_routes (
    region_id, layer_id, route_code, name, route_geom, waypoints_3d, distance_m, estimated_eta_min, risk_score
)
SELECT
    r.region_id, gl.layer_id, rs.route_code, rs.name,
    ST_GeomFromText(rs.wkt, 4326),
    rs.waypoints, rs.dist_m, rs.eta_min, rs.risk_score
FROM route_seed rs
JOIN regions r ON r.slug = rs.region_slug
JOIN gis_layers gl ON gl.region_id = r.region_id AND gl.layer_key = rs.layer_key
ON CONFLICT (route_code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 10. OFFLINE WEATHER & RIVER FLOOD SNAPSHOTS (Open-Meteo schema parity)
-- -----------------------------------------------------------------------------
INSERT INTO weather_snapshots (
    region_id, source, rainfall_mm_hr, wind_speed_kmh, wind_gust_kmh,
    humidity_pct, surface_pressure_hpa, river_discharge_m3s, soil_saturation_pct,
    ml_risk_score, ml_risk_class
)
SELECT r.region_id, ws.source, ws.rain, ws.wind, ws.gust, ws.hum, ws.press, ws.disch, ws.soil, ws.score, ws.cls
FROM (
    VALUES
        ('kerala-floodplains',   'OFFLINE_CACHE', 42.6, 36.0, 58.0, 94.0,  998.4, 2450.0, 92.0, 86.5, 'CRITICAL'),
        ('uttarakhand-chamoli',  'OFFLINE_CACHE', 28.4, 24.0, 44.0, 84.0,  892.0,  680.0, 81.0, 74.2, 'HIGH'),
        ('odisha-cyclone-coast', 'OFFLINE_CACHE', 55.2, 118.0,152.0,96.0,  964.2, 4120.0, 89.0, 93.8, 'CRITICAL'),
        ('telangana-musi-basin', 'OFFLINE_CACHE', 31.8, 28.5, 46.0, 88.0,  996.0,  890.0, 76.0, 68.4, 'HIGH')
) AS ws(slug, source, rain, wind, gust, hum, press, disch, soil, score, cls)
JOIN regions r ON r.slug = ws.slug
WHERE NOT EXISTS (
    SELECT 1 FROM weather_snapshots existing
    WHERE existing.region_id = r.region_id AND existing.source = 'OFFLINE_CACHE'
);
