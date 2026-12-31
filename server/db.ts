import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'aapdasetu.sqlite');
const BACKUP_PATH = path.join(DATA_DIR, 'aapdasetu.sqlite.bak');

export const SCHEMA_SQL = `PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS states (
  state_id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  region TEXT NOT NULL,
  seismic_zone TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  population_millions REAL NOT NULL,
  baseline_risk_index REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS disasters (
  disaster_id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  disaster_type TEXT NOT NULL CHECK (disaster_type IN ('Flood','Cyclone','Earthquake','Landslide','Heatwave','Drought','Industrial')),
  severity TEXT NOT NULL CHECK (severity IN ('Critical','High','Moderate','Low')),
  status TEXT NOT NULL CHECK (status IN ('Active','Monitoring','Contained','Resolved')),
  state_id INTEGER NOT NULL,
  district TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  affected_count INTEGER NOT NULL DEFAULT 0 CHECK (affected_count >= 0),
  casualties INTEGER NOT NULL DEFAULT 0 CHECK (casualties >= 0),
  reported_at TEXT NOT NULL,
  summary TEXT NOT NULL,
  FOREIGN KEY (state_id) REFERENCES states(state_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS ndrf_teams (
  team_id INTEGER PRIMARY KEY AUTOINCREMENT,
  battalion_code TEXT NOT NULL UNIQUE,
  base_city TEXT NOT NULL,
  state_id INTEGER NOT NULL,
  personnel_count INTEGER NOT NULL CHECK (personnel_count > 0),
  specialty TEXT NOT NULL,
  availability TEXT NOT NULL CHECK (availability IN ('Available','Deployed','Standby')),
  FOREIGN KEY (state_id) REFERENCES states(state_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS relief_camps (
  camp_id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  state_id INTEGER NOT NULL,
  disaster_id INTEGER,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  current_occupancy INTEGER NOT NULL DEFAULT 0 CHECK (current_occupancy >= 0),
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  coordinator_name TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  FOREIGN KEY (state_id) REFERENCES states(state_id) ON DELETE RESTRICT,
  FOREIGN KEY (disaster_id) REFERENCES disasters(disaster_id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS resources (
  resource_id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_name TEXT NOT NULL,
  category TEXT NOT NULL,
  quantity_available INTEGER NOT NULL DEFAULT 0 CHECK (quantity_available >= 0),
  quantity_allocated INTEGER NOT NULL DEFAULT 0 CHECK (quantity_allocated >= 0),
  unit TEXT NOT NULL,
  depot_city TEXT NOT NULL,
  state_id INTEGER NOT NULL,
  reorder_threshold INTEGER NOT NULL DEFAULT 10,
  FOREIGN KEY (state_id) REFERENCES states(state_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS deployments (
  deployment_id INTEGER PRIMARY KEY AUTOINCREMENT,
  disaster_id INTEGER NOT NULL,
  team_id INTEGER NOT NULL,
  deployed_at TEXT NOT NULL,
  mission_notes TEXT NOT NULL,
  mission_status TEXT NOT NULL CHECK (mission_status IN ('En Route','On Station','Returning','Completed')),
  FOREIGN KEY (disaster_id) REFERENCES disasters(disaster_id) ON DELETE CASCADE,
  FOREIGN KEY (team_id) REFERENCES ndrf_teams(team_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS alerts (
  alert_id INTEGER PRIMARY KEY AUTOINCREMENT,
  disaster_id INTEGER,
  state_id INTEGER NOT NULL,
  agency TEXT NOT NULL CHECK (agency IN ('IMD','NDMA','CWC','INCOIS','SDMA')),
  level TEXT NOT NULL CHECK (level IN ('Red','Orange','Yellow')),
  message TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  FOREIGN KEY (disaster_id) REFERENCES disasters(disaster_id) ON DELETE SET NULL,
  FOREIGN KEY (state_id) REFERENCES states(state_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_disasters_state ON disasters(state_id);
CREATE INDEX IF NOT EXISTS idx_disasters_status ON disasters(status);
CREATE INDEX IF NOT EXISTS idx_disasters_type ON disasters(disaster_type);
CREATE INDEX IF NOT EXISTS idx_deployments_disaster ON deployments(disaster_id);
CREATE INDEX IF NOT EXISTS idx_camps_disaster ON relief_camps(disaster_id);
CREATE INDEX IF NOT EXISTS idx_alerts_active ON alerts(is_active);
`;

const SEED_DATA = {
  states: [
    ['AS', 'Assam', 'North-East', 'Zone V', 26.2, 92.93, 35.6, 8.9],
    ['OD', 'Odisha', 'East', 'Zone III', 20.95, 85.1, 46.4, 8.6],
    ['WB', 'West Bengal', 'East', 'Zone IV', 22.99, 87.86, 99.6, 7.8],
    ['UK', 'Uttarakhand', 'North', 'Zone V', 30.07, 79.02, 11.7, 8.4],
    ['HP', 'Himachal Pradesh', 'North', 'Zone V', 31.1, 77.17, 7.5, 8.1],
    ['KL', 'Kerala', 'South', 'Zone III', 10.85, 76.27, 35.7, 7.6],
    ['TN', 'Tamil Nadu', 'South', 'Zone III', 11.13, 78.66, 77.8, 7.2],
    ['AP', 'Andhra Pradesh', 'South', 'Zone III', 15.91, 79.74, 53.4, 7.5],
    ['GJ', 'Gujarat', 'West', 'Zone V', 22.26, 71.19, 71.5, 7.9],
    ['MH', 'Maharashtra', 'West', 'Zone IV', 19.75, 75.71, 126.4, 7.4],
    ['BR', 'Bihar', 'East', 'Zone V', 25.1, 85.31, 127.1, 8.5],
    ['RJ', 'Rajasthan', 'West', 'Zone III', 27.02, 74.22, 81.0, 6.8],
    ['SK', 'Sikkim', 'North-East', 'Zone IV', 27.53, 88.51, 0.7, 7.9],
    ['JK', 'Jammu & Kashmir', 'North', 'Zone V', 33.78, 76.58, 13.6, 8.2],
    ['TG', 'Telangana', 'South', 'Zone II', 18.11, 79.02, 38.2, 5.9],
    ['UP', 'Uttar Pradesh', 'North', 'Zone IV', 26.85, 80.95, 235.7, 7.1],
  ] as const,
  disasters: [
    ['Brahmaputra Basin Monsoon Floods', 'Flood', 'Critical', 'Active', 1, 'Kaziranga & Nagaon', 26.58, 93.17, 412000, 14, '2026-07-18T06:30:00Z', 'Sustained upstream rainfall pushed Brahmaputra tributaries above danger mark across lower Assam embankments.'],
    ['Cyclone Vayu-II Landfall Track', 'Cyclone', 'Critical', 'Active', 2, 'Kendrapara & Puri', 20.15, 86.38, 680000, 6, '2026-08-04T02:15:00Z', 'Very severe cyclonic storm approaching Odisha coast with 145 km/h sustained winds and 2.8m storm surge forecast.'],
    ['Sundarbans Tidal Embankment Breach', 'Flood', 'High', 'Active', 3, 'South 24 Parganas', 21.95, 88.88, 148000, 3, '2026-08-04T05:10:00Z', 'High-tide storm bands breached earthen river bunds across four delta islands; boat evacuation underway.'],
    ['Chamoli Slope Instability & Landslide', 'Landslide', 'High', 'Active', 4, 'Chamoli', 30.4, 79.32, 18500, 5, '2026-07-22T09:40:00Z', 'Continuous cloudburst activity triggered debris flow blocking NH-07 along Alaknanda corridor.'],
    ['Kullu Valley Flash Flood', 'Flood', 'High', 'Monitoring', 5, 'Kullu & Mandi', 31.96, 77.11, 34200, 4, '2026-07-20T14:20:00Z', 'Beas river surged following intense catchment downpour; suspension footbridges closed as precaution.'],
    ['Wayanad Ridge Mudslide', 'Landslide', 'Critical', 'Active', 6, 'Wayanad', 11.61, 76.08, 42600, 18, '2026-07-30T04:05:00Z', 'Heavy Western Ghats precipitation saturated hillside regolith, isolating three tea-estate hamlets.'],
    ['Kutch Seismic Swarm (M 5.4)', 'Earthquake', 'Moderate', 'Monitoring', 9, 'Bhachau', 23.29, 70.35, 29000, 0, '2026-06-14T18:52:00Z', 'Moderate tremor recorded along the Allah Bund fault line; structural audits underway on rural masonry schools.'],
    ['Saurashtra Severe Heatwave', 'Heatwave', 'High', 'Monitoring', 9, 'Surendranagar', 22.72, 71.64, 520000, 11, '2026-05-19T11:30:00Z', 'Daytime temperatures sustained above 46.2°C for four consecutive days; cooling shelters activated.'],
    ['Kosi Floodplain Inundation', 'Flood', 'High', 'Active', 11, 'Supaul & Saharsa', 26.12, 86.6, 295000, 9, '2026-07-26T08:00:00Z', 'High discharge released from Nepal barrages inundated low-lying panchayats inside eastern embankment.'],
    ['Western Rajasthan Drought Stress', 'Drought', 'Moderate', 'Active', 12, 'Barmer & Jaisalmer', 25.75, 71.4, 380000, 0, '2026-05-08T10:00:00Z', 'Deficient soil moisture and depleted surface tanks prompted mobile drinking-water tanker operations.'],
    ['Konkan Coastal Heavy Rainfall', 'Flood', 'Moderate', 'Contained', 10, 'Ratnagiri', 16.99, 73.3, 64000, 2, '2026-07-11T16:45:00Z', 'Drainage levels receding after 48-hour red alert; power restored to 92% of coastal feeders.'],
    ['Visakhapatnam Chemical Leak Drill', 'Industrial', 'Moderate', 'Contained', 8, 'Visakhapatnam', 17.69, 83.22, 8200, 0, '2026-06-29T07:20:00Z', 'Containment valve tripped during transfer; perimeter air-quality sensors cleared surrounding residential wards.'],
    ['North Sikkim Glacial Lake Surge', 'Flood', 'High', 'Monitoring', 13, 'Mangan', 27.51, 88.53, 12400, 2, '2026-07-15T03:15:00Z', 'Elevated lake water levels detected via satellite telemetry; downstream siren checkpoints manned continuously.'],
    ['Marathwada Kharif Water Deficit', 'Drought', 'Low', 'Resolved', 10, 'Latur', 18.4, 76.56, 95000, 0, '2026-04-02T09:00:00Z', 'Emergency rail-fed water supply completed after early June monsoon onset replenished Manjara reservoir.'],
  ] as const,
  ndrf_teams: [
    ['1-BN-GHY', 'Guwahati', 1, 145, 'Swift Water Rescue', 'Deployed'],
    ['3-BN-MDG', 'Mundali (Cuttack)', 2, 160, 'Cyclone & Urban SAR', 'Deployed'],
    ['2-BN-HRG', 'Haringhata (Kolkata)', 3, 138, 'Coastal Boat Operations', 'Deployed'],
    ['15-BN-GDR', 'Gadarpur (Rudrapur)', 4, 120, 'Mountain & Landslide SAR', 'Deployed'],
    ['14-BN-NRP', 'Nurpur (Kangra)', 5, 115, 'High-Altitude Rescue', 'Available'],
    ['4-BN-ARK', 'Arakkonam (Chennai)', 7, 155, 'Collapsed Structure SAR', 'Deployed'],
    ['6-BN-VDR', 'Vadodara', 9, 130, 'Seismic & HazMat Response', 'Standby'],
    ['9-BN-BHT', 'Bihta (Patna)', 11, 142, 'Flood Evacuation', 'Deployed'],
    ['10-BN-GNT', 'Guntur', 8, 128, 'Industrial & CBRN', 'Available'],
    ['5-BN-PNE', 'Sudumbare (Pune)', 10, 140, 'Multi-Hazard Rapid Unit', 'Standby'],
  ] as const,
  relief_camps: [
    ['Kaziranga Higher Secondary Shelter', 1, 1, 2500, 2140, 26.64, 93.36, 'Bimala Das', '+91-94350-11201'],
    ['Nagaon Stadium Relief Hub', 1, 1, 4000, 3290, 26.35, 92.68, 'Ranjan Kalita', '+91-94350-11244'],
    ['Puri Cyclone Shelter Cluster A', 2, 2, 5500, 4820, 19.81, 85.83, 'Subhasis Mohanty', '+91-94370-22110'],
    ['Kendrapara Multipurpose Hall', 2, 2, 3200, 2760, 20.5, 86.42, 'Priyanka Swain', '+91-94370-22185'],
    ['Kakdwip Delta Transit Camp', 3, 3, 1800, 1420, 21.88, 88.18, 'Arindam Sen', '+91-94340-33902'],
    ['Joshimath Transit Lodge Camp', 4, 4, 900, 620, 30.55, 79.56, 'Harish Rawat', '+91-94120-44510'],
    ['Mandi Community Center', 5, 5, 1200, 780, 31.71, 76.93, 'Kavita Sharma', '+91-94180-55023'],
    ['Kalpetta Relief School Camp', 6, 6, 2200, 1980, 11.61, 76.08, 'Meera Nair', '+91-94470-66201'],
    ['Supaul High School Shelter', 11, 9, 3000, 2640, 26.12, 86.6, 'Manoj Jha', '+91-94310-77315'],
    ['Barmer Water Distribution Camp', 12, 10, 1500, 890, 25.75, 71.4, 'Mahendra Rathore', '+91-94140-88402'],
    ['Ratnagiri Civic Hall', 10, 11, 1100, 310, 16.99, 73.3, 'Snehal Kulkarni', '+91-94220-99114'],
    ['Mangan Hill Transit Camp', 13, 13, 750, 410, 27.51, 88.53, 'Tenzing Lepcha', '+91-94340-10488'],
  ] as const,
  resources: [
    ['Inflatable Rescue Boats (IRB)', 'Marine', 38, 112, 'units', 'Guwahati Depot', 1, 45],
    ['Life Jackets (SOLAS Grade)', 'Marine', 1420, 3580, 'pcs', 'Kolkata Depot', 3, 1500],
    ['Emergency Medical Trauma Kits', 'Medical', 640, 1860, 'kits', 'Bhubaneswar Hub', 2, 700],
    ['Water Purification Tablets', 'Sanitation', 48000, 112000, 'strips', 'Patna Central Store', 11, 50000],
    ['Family Relief Tents (6-Person)', 'Shelter', 520, 2180, 'tents', 'Dehradun Warehouse', 4, 600],
    ['High-Energy Ration Packs', 'Food', 18500, 64500, 'packs', 'Cuttack Logistics', 2, 20000],
    ['Diesel Dewatering Pumps', 'Engineering', 42, 68, 'units', 'Chennai Depot', 7, 30],
    ['Satellite Phones (Iridium)', 'Comms', 26, 74, 'devices', 'New Delhi Reserve', 16, 20],
    ['Mobile Water Tankers (10KL)', 'Sanitation', 18, 52, 'vehicles', 'Jodhpur Base', 12, 25],
    ['ORS & Hydration Pouches', 'Medical', 62000, 94000, 'pouches', 'Ahmedabad Hub', 9, 40000],
    ['Hydraulic Concrete Cutters', 'Engineering', 31, 19, 'units', 'Vadodara Base', 9, 15],
    ['Solar Lantern Kits', 'Energy', 2400, 4100, 'kits', 'Pune Depot', 10, 1800],
    ['Thermal Imaging Cameras', 'Search', 14, 22, 'units', 'Kochi Staging', 6, 12],
    ['Portable Oxygen Concentrators', 'Medical', 84, 46, 'units', 'Visakhapatnam Store', 8, 50],
  ] as const,
  deployments: [
    [1, 1, '2026-07-18T08:00:00Z', 'Boat rescue corridors along Kaziranga southern range.', 'On Station'],
    [2, 2, '2026-08-04T03:00:00Z', 'Pre-landfall evacuation & power-line clearing teams.', 'On Station'],
    [3, 3, '2026-08-04T06:00:00Z', 'Sandbagging breached tidal dykes and ferrying elders.', 'En Route'],
    [4, 4, '2026-07-22T11:30:00Z', 'Rope-rescue support and NH-07 landslide clearance.', 'On Station'],
    [6, 6, '2026-07-30T05:30:00Z', 'K9 search units deployed to landslide debris sector.', 'On Station'],
    [9, 8, '2026-07-26T10:15:00Z', 'Flood relief boat sorties in Supaul riverine villages.', 'On Station'],
    [11, 10, '2026-07-12T04:00:00Z', 'Dewatering coastal wards — preparing stand-down.', 'Returning'],
  ] as const,
  alerts: [
    [1, 1, 'CWC', 'Red', 'Brahmaputra gauge at Neamatighat 1.4m above danger level; severe flood advisory for 6 districts.', '2026-08-04T06:00:00Z', 1],
    [2, 2, 'IMD', 'Red', 'Cyclone Vayu-II landfall expected within 18 hours between Puri and Paradip. Total coastal evacuation ordered.', '2026-08-04T04:45:00Z', 1],
    [3, 3, 'INCOIS', 'Orange', 'High swell waves up to 3.8m forecast along West Bengal coastline until midnight.', '2026-08-04T05:30:00Z', 1],
    [4, 4, 'NDMA', 'Orange', 'Secondary slope slips possible on NH-07 Chamoli sector following continuous precipitation.', '2026-08-03T20:15:00Z', 1],
    [6, 6, 'IMD', 'Red', 'Extremely heavy rainfall (>204 mm) likely over Wayanad and Kozhikode ghat sections.', '2026-08-04T01:20:00Z', 1],
    [7, 9, 'NDMA', 'Yellow', 'Aftershock preparedness bulletin issued for Kutch region following M 5.4 event.', '2026-06-14T20:00:00Z', 1],
    [9, 11, 'CWC', 'Orange', 'Kosi barrage discharge exceeds 2.8 lakh cusecs; riverine islands advised immediate relocation.', '2026-08-03T18:10:00Z', 1],
    [10, 12, 'SDMA', 'Yellow', 'Water rationing schedule extended across western Barmer panchayats through mid-August.', '2026-08-01T09:00:00Z', 1],
    [13, 13, 'NDMA', 'Orange', 'Continuous satellite watch active on South Lhonak basin; night movement restricted near Teesta bank.', '2026-08-02T14:30:00Z', 1],
    [11, 10, 'IMD', 'Yellow', 'Rainfall intensity easing across Konkan; watch downgraded to coastal advisory.', '2026-07-13T12:00:00Z', 0],
  ] as const,
};

let dbInstance: Database | null = null;
let initPromise: Promise<Database> | null = null;
let totalWrites = 0;
let lastPersistAt: string | null = null;
let lastPersistMs = 0;
let totalPersistMs = 0;
let persistCount = 0;
let recoveryCount = 0;
let lastRecoverySource: 'none' | 'backup' | 'fresh-seed' = 'none';
let lastBackupAt: string | null = null;
let lastPersistError: string | null = null;

function atomicWriteFile(targetPath: string, bytes: Uint8Array): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;
  const fd = fs.openSync(tmpPath, 'w');
  try {
    fs.writeSync(fd, bytes);
    try {
      fs.fsyncSync(fd);
    } catch {
      // Some virtual filesystems skip fsync
    }
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(tmpPath, targetPath);
  } catch {
    fs.writeFileSync(targetPath, Buffer.from(bytes));
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
  }
}

function writeBackupSnapshot(bytes: Uint8Array): boolean {
  try {
    atomicWriteFile(BACKUP_PATH, bytes);
    lastBackupAt = new Date().toISOString();
    return true;
  } catch (err) {
    lastPersistError = err instanceof Error ? err.message : 'Backup write failed';
    return false;
  }
}

function persistDb(db: Database, options?: { updateBackup?: boolean }): void {
  const started = performance.now();
  const bytes = db.export();
  try {
    atomicWriteFile(DB_PATH, bytes);
    lastPersistError = null;
  } catch (firstErr) {
    // One automatic retry for transient filesystem lock/busy conditions
    try {
      atomicWriteFile(DB_PATH, bytes);
      lastPersistError = null;
    } catch (retryErr) {
      const msg = retryErr instanceof Error ? retryErr.message : String(firstErr);
      lastPersistError = msg;
      throw new Error(`Database persistence failed: ${msg}`);
    }
  }

  // Keep verified backup refreshed on startup, explicit verify, or every 5th write
  if (options?.updateBackup || persistCount === 0 || persistCount % 5 === 0) {
    writeBackupSnapshot(bytes);
  }

  const elapsed = Math.round((performance.now() - started) * 100) / 100;
  lastPersistMs = elapsed;
  totalPersistMs += elapsed;
  persistCount += 1;
  lastPersistAt = new Date().toISOString();
}

function applyPragmas(db: Database): void {
  db.run('PRAGMA foreign_keys = ON;');
  db.run('PRAGMA busy_timeout = 5000;');
  db.run('PRAGMA temp_store = MEMORY;');
}

function seedDatabase(db: Database): void {
  db.run('BEGIN TRANSACTION;');
  try {
    const insState = db.prepare(
      'INSERT INTO states (code, name, region, seismic_zone, lat, lon, population_millions, baseline_risk_index) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const row of SEED_DATA.states) insState.run([...row]);
    insState.free();

    const insDisaster = db.prepare(
      'INSERT INTO disasters (title, disaster_type, severity, status, state_id, district, lat, lon, affected_count, casualties, reported_at, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const row of SEED_DATA.disasters) insDisaster.run([...row]);
    insDisaster.free();

    const insTeam = db.prepare(
      'INSERT INTO ndrf_teams (battalion_code, base_city, state_id, personnel_count, specialty, availability) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const row of SEED_DATA.ndrf_teams) insTeam.run([...row]);
    insTeam.free();

    const insCamp = db.prepare(
      'INSERT INTO relief_camps (name, state_id, disaster_id, capacity, current_occupancy, lat, lon, coordinator_name, contact_phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const row of SEED_DATA.relief_camps) insCamp.run([...row]);
    insCamp.free();

    const insRes = db.prepare(
      'INSERT INTO resources (item_name, category, quantity_available, quantity_allocated, unit, depot_city, state_id, reorder_threshold) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const row of SEED_DATA.resources) insRes.run([...row]);
    insRes.free();

    const insDep = db.prepare(
      'INSERT INTO deployments (disaster_id, team_id, deployed_at, mission_notes, mission_status) VALUES (?, ?, ?, ?, ?)'
    );
    for (const row of SEED_DATA.deployments) insDep.run([...row]);
    insDep.free();

    const insAlert = db.prepare(
      'INSERT INTO alerts (disaster_id, state_id, agency, level, message, issued_at, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const row of SEED_DATA.alerts) insAlert.run([...row]);
    insAlert.free();

    db.run('COMMIT;');
  } catch (err) {
    db.run('ROLLBACK;');
    throw err;
  }
}

function checkIntegrityValue(db: Database): string {
  const checkRes = db.exec('PRAGMA quick_check(1);');
  return String(checkRes[0]?.values[0]?.[0] ?? 'unknown');
}

function tryOpenVerifiedDb(SQL: Awaited<ReturnType<typeof initSqlJs>>, filePath: string): Database | null {
  if (!fs.existsSync(filePath)) return null;
  const stat = fs.statSync(filePath);
  if (stat.size === 0) throw new Error('Database file is empty (0 bytes).');
  const buffer = fs.readFileSync(filePath);
  const candidate = new SQL.Database(buffer);
  const integrity = checkIntegrityValue(candidate);
  if (integrity.toLowerCase() !== 'ok') {
    candidate.close();
    throw new Error(`Integrity check returned: ${integrity}`);
  }
  return candidate;
}

export async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;
  if (!initPromise) {
    initPromise = (async () => {
      const wasmPath = path.resolve(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm');
      const SQL = await initSqlJs({
        locateFile: () => wasmPath,
      });

      let db: Database | null = null;
      let needsPersist = false;

      if (fs.existsSync(DB_PATH)) {
        try {
          db = tryOpenVerifiedDb(SQL, DB_PATH);
        } catch {
          // Quarantine corrupt primary file before attempting recovery
          const quarantinePath = `${DB_PATH}.corrupt.${Date.now()}`;
          try {
            fs.renameSync(DB_PATH, quarantinePath);
          } catch {
            // ignore rename failure
          }
          recoveryCount += 1;

          // Tier 2 recovery: restore from last verified backup snapshot
          if (fs.existsSync(BACKUP_PATH)) {
            try {
              db = tryOpenVerifiedDb(SQL, BACKUP_PATH);
              if (db) {
                lastRecoverySource = 'backup';
                needsPersist = true;
              }
            } catch {
              db = null;
            }
          }
        }
      }

      if (!db) {
        if (recoveryCount > 0 && lastRecoverySource === 'none') {
          lastRecoverySource = 'fresh-seed';
        }
        db = new SQL.Database();
        needsPersist = true;
      }

      applyPragmas(db);
      db.run(SCHEMA_SQL);

      // Idempotent migration for USGS deduplication column on existing DBs
      const cols = db.exec('PRAGMA table_info(disasters);');
      const hasExtId = (cols[0]?.values ?? []).some((row) => String(row[1]) === 'external_source_id');
      if (!hasExtId) {
        db.run('ALTER TABLE disasters ADD COLUMN external_source_id TEXT;');
        needsPersist = true;
      }
      db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_disasters_external_source ON disasters(external_source_id) WHERE external_source_id IS NOT NULL;');

      const countRes = db.exec('SELECT COUNT(*) FROM states;');
      const stateCount = Number(countRes[0]?.values[0]?.[0] ?? 0);
      if (stateCount === 0) {
        seedDatabase(db);
        needsPersist = true;
      }

      if (needsPersist || !fs.existsSync(BACKUP_PATH)) {
        persistDb(db, { updateBackup: true });
      }

      dbInstance = db;
      return db;
    })().catch((err) => {
      // Never poison initPromise on transient initialization failures
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export function queryAll<T = Record<string, unknown>>(
  db: Database,
  sql: string,
  params: SqlValue[] = []
): T[] {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

export function queryOne<T = Record<string, unknown>>(
  db: Database,
  sql: string,
  params: SqlValue[] = []
): T | null {
  const rows = queryAll<T>(db, sql, params);
  return rows[0] ?? null;
}

export function executeWrite(
  db: Database,
  sql: string,
  params: SqlValue[] = [],
  options?: { skipPersist?: boolean }
): { changes: number; lastId: number } {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    stmt.step();
  } finally {
    stmt.free();
  }
  const changes = db.getRowsModified();
  const idRes = db.exec('SELECT last_insert_rowid() AS id;');
  const lastId = Number(idRes[0]?.values[0]?.[0] ?? 0);
  totalWrites += changes > 0 ? 1 : 0;
  if (!options?.skipPersist) {
    persistDb(db);
  }
  return { changes, lastId };
}

export function withTransaction<T>(
  db: Database,
  fn: () => T,
  options?: { persist?: boolean }
): T {
  db.run('BEGIN IMMEDIATE TRANSACTION;');
  try {
    const result = fn();
    db.run('COMMIT;');
    if (options?.persist !== false) {
      persistDb(db);
    }
    return result;
  } catch (err) {
    try {
      db.run('ROLLBACK;');
    } catch {
      // ignore if SQLite already rolled back the transaction
    }
    throw err;
  }
}

export function saveDb(db: Database): void {
  persistDb(db);
}

export interface DbHealthMetrics {
  engine: string;
  atomic_persistence: boolean;
  file_exists: boolean;
  size_bytes: number;
  backup_exists: boolean;
  backup_size_bytes: number;
  last_backup_at: string | null;
  table_count: number;
  page_count: number;
  page_size: number;
  integrity: string;
  fk_violations: number;
  total_writes: number;
  persist_count: number;
  last_persist_at: string | null;
  last_persist_ms: number;
  avg_persist_ms: number;
  recovery_count: number;
  last_recovery_source: 'none' | 'backup' | 'fresh-seed';
  last_error: string | null;
}

export function getDbHealth(db: Database): DbHealthMetrics {
  let sizeBytes = 0;
  let backupSizeBytes = 0;
  const fileExists = fs.existsSync(DB_PATH);
  const backupExists = fs.existsSync(BACKUP_PATH);
  if (fileExists) {
    try {
      sizeBytes = fs.statSync(DB_PATH).size;
    } catch {
      sizeBytes = 0;
    }
  }
  if (backupExists) {
    try {
      backupSizeBytes = fs.statSync(BACKUP_PATH).size;
    } catch {
      backupSizeBytes = 0;
    }
  }
  const tableRow = queryOne<{ cnt: number }>(
    db,
    "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%';"
  );
  const pageCountRes = db.exec('PRAGMA page_count;');
  const pageSizeRes = db.exec('PRAGMA page_size;');
  const fkRes = db.exec('PRAGMA foreign_key_check;');
  const fkViolations = fkRes[0]?.values?.length ?? 0;

  return {
    engine: 'SQLite (sql.js WASM) • Postgres PostGIS Schema Ready',
    atomic_persistence: true,
    file_exists: fileExists,
    size_bytes: sizeBytes,
    backup_exists: backupExists,
    backup_size_bytes: backupSizeBytes,
    last_backup_at: lastBackupAt,
    table_count: Number(tableRow?.cnt ?? 0),
    page_count: Number(pageCountRes[0]?.values[0]?.[0] ?? 0),
    page_size: Number(pageSizeRes[0]?.values[0]?.[0] ?? 0),
    integrity: checkIntegrityValue(db),
    fk_violations: fkViolations,
    total_writes: totalWrites,
    persist_count: persistCount,
    last_persist_at: lastPersistAt,
    last_persist_ms: lastPersistMs,
    avg_persist_ms: persistCount > 0 ? Math.round((totalPersistMs / persistCount) * 100) / 100 : 0,
    recovery_count: recoveryCount,
    last_recovery_source: lastRecoverySource,
    last_error: lastPersistError,
  };
}

export function verifyAndBackupDb(db: Database): {
  ok: boolean;
  integrity: string;
  fk_violations: number;
  backup_created: boolean;
  backup_size_bytes: number;
  size_bytes: number;
  recovery_count: number;
  checked_at: string;
} {
  applyPragmas(db);
  const integrity = checkIntegrityValue(db);
  const fkRes = db.exec('PRAGMA foreign_key_check;');
  const fkViolations = fkRes[0]?.values?.length ?? 0;
  const bytes = db.export();
  const backupCreated = integrity.toLowerCase() === 'ok' ? writeBackupSnapshot(bytes) : false;
  if (integrity.toLowerCase() === 'ok') {
    atomicWriteFile(DB_PATH, bytes);
    lastPersistError = null;
  }
  const health = getDbHealth(db);
  return {
    ok: integrity.toLowerCase() === 'ok' && fkViolations === 0 && backupCreated,
    integrity,
    fk_violations: fkViolations,
    backup_created: backupCreated,
    backup_size_bytes: health.backup_size_bytes,
    size_bytes: health.size_bytes,
    recovery_count: health.recovery_count,
    checked_at: new Date().toISOString(),
  };
}

const FORBIDDEN_SQL_KEYWORDS =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|ATTACH|DETACH|VACUUM|REINDEX|PRAGMA|LOAD_EXTENSION|BEGIN|COMMIT|ROLLBACK)\b/i;

const BLOCKED_CONSOLE_TABLES =
  /\b(users|trusted_contacts|access_requests|audit_logs|sos_requests|sos_updates|shelter_reservations|v_active_sos_queue)\b/i;

export function runSafeSelectQuery(db: Database, rawSql: string) {
  if (rawSql.length > 2000) {
    throw new Error('Query exceeds maximum allowed length (2000 characters).');
  }
  const trimmed = rawSql.trim().replace(/;+\s*$/, '');
  if (!trimmed) {
    throw new Error('Query cannot be empty.');
  }
  if (trimmed.includes(';')) {
    throw new Error('Only a single SQL statement is allowed.');
  }
  // Strip SQL comments before checking leading verb, forbidden keywords, and private tables
  const stripped = trimmed
    .replace(/--.*$/gm, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim();

  if (!/^(SELECT|WITH|EXPLAIN)\b/i.test(stripped)) {
    throw new Error('Only read-only SELECT, WITH, or EXPLAIN queries are permitted.');
  }
  if (FORBIDDEN_SQL_KEYWORDS.test(stripped)) {
    throw new Error('Modifying or administrative SQL statements are blocked in the console.');
  }
  if (BLOCKED_CONSOLE_TABLES.test(stripped)) {
    throw new Error('Private user, SOS, reservation, and audit tables are protected and cannot be queried from the public console.');
  }

  const start = performance.now();
  const stmt = db.prepare(trimmed);
  try {
    const columns = stmt.getColumnNames();
    const rows: Array<Record<string, string | number | null>> = [];
    const MAX_ROWS = 200;
    let truncated = false;
    while (stmt.step()) {
      if (rows.length >= MAX_ROWS) {
        truncated = true;
        break;
      }
      const obj = stmt.getAsObject();
      const row: Record<string, string | number | null> = {};
      for (const col of columns) {
        const val = obj[col];
        if (val === null || val === undefined) {
          row[col] = null;
        } else if (typeof val === 'number' || typeof val === 'string') {
          row[col] = val;
        } else {
          row[col] = String(val);
        }
      }
      rows.push(row);
    }
    const execution_ms = Math.round((performance.now() - start) * 100) / 100;
    return {
      columns,
      rows,
      row_count: rows.length,
      truncated,
      execution_ms,
    };
  } finally {
    stmt.free();
  }
}

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return `'${String(val).replace(/'/g, "''")}'`;
}

export function generateSeedSql(db: Database): string {
  const tableOrder = [
    'states',
    'disasters',
    'ndrf_teams',
    'relief_camps',
    'resources',
    'deployments',
    'alerts',
  ];
  const lines: string[] = [
    '-- AapdaSetu Live SQLite Data Dump',
    `-- Generated at ${new Date().toISOString()}`,
    'PRAGMA foreign_keys = OFF;',
    'BEGIN TRANSACTION;',
    '',
  ];

  for (const table of tableOrder) {
    const rows = queryAll<Record<string, unknown>>(db, `SELECT * FROM ${table};`);
    if (rows.length === 0) continue;
    const cols = Object.keys(rows[0]);
    lines.push(`-- Table: ${table} (${rows.length} rows)`);
    for (const row of rows) {
      const vals = cols.map((c) => sqlLiteral(row[c])).join(', ');
      lines.push(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${vals});`);
    }
    lines.push('');
  }

  lines.push('COMMIT;');
  lines.push('PRAGMA foreign_keys = ON;');
  return lines.join('\n');
}

export function getSchemaOverview(db: Database) {
  const tables = queryAll<{ name: string; sql: string }>(
    db,
    "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
  );

  return tables.map((t) => {
    const safeName = t.name.replace(/[^a-zA-Z0-9_]/g, '');
    const countRow = queryOne<{ cnt: number }>(db, `SELECT COUNT(*) AS cnt FROM ${safeName};`);
    const columns = queryAll<{
      cid: number;
      name: string;
      type: string;
      notnull: number;
      pk: number;
      dflt_value: string | null;
    }>(db, `PRAGMA table_info(${safeName});`);
    const foreign_keys = queryAll<{ from: string; table: string; to: string }>(
      db,
      `PRAGMA foreign_key_list(${safeName});`
    );
    return {
      name: t.name,
      row_count: Number(countRow?.cnt ?? 0),
      sql: t.sql,
      columns,
      foreign_keys,
    };
  });
}
