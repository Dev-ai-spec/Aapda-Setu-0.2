export type DisasterType =
  | 'Flood'
  | 'Cyclone'
  | 'Earthquake'
  | 'Landslide'
  | 'Heatwave'
  | 'Drought'
  | 'Industrial';

export type Severity = 'Critical' | 'High' | 'Moderate' | 'Low';
export type IncidentStatus = 'Active' | 'Monitoring' | 'Contained' | 'Resolved';
export type TeamAvailability = 'Available' | 'Deployed' | 'Standby';
export type AlertLevel = 'Red' | 'Orange' | 'Yellow';

export interface StateRecord {
  state_id: number;
  code: string;
  name: string;
  region: string;
  seismic_zone: string;
  lat: number;
  lon: number;
  population_millions: number;
  baseline_risk_index: number;
}

export interface DisasterRecord {
  disaster_id: number;
  title: string;
  disaster_type: DisasterType;
  severity: Severity;
  status: IncidentStatus;
  state_id: number;
  state_name?: string;
  state_code?: string;
  region?: string;
  district: string;
  lat: number;
  lon: number;
  affected_count: number;
  casualties: number;
  reported_at: string;
  summary: string;
}

export interface NdrfTeamRecord {
  team_id: number;
  battalion_code: string;
  base_city: string;
  state_id: number;
  state_name?: string;
  personnel_count: number;
  specialty: string;
  availability: TeamAvailability;
  active_disaster_id?: number | null;
  active_disaster_title?: string | null;
  deployment_id?: number | null;
}

export interface ReliefCampRecord {
  camp_id: number;
  name: string;
  state_id: number;
  state_name?: string;
  disaster_id: number | null;
  disaster_title?: string | null;
  capacity: number;
  current_occupancy: number;
  lat: number;
  lon: number;
  coordinator_name: string;
  contact_phone: string;
}

export interface ResourceRecord {
  resource_id: number;
  item_name: string;
  category: string;
  quantity_available: number;
  quantity_allocated: number;
  unit: string;
  depot_city: string;
  state_id: number;
  state_name?: string;
  reorder_threshold: number;
}

export interface DeploymentRecord {
  deployment_id: number;
  disaster_id: number;
  disaster_title?: string;
  team_id: number;
  battalion_code?: string;
  base_city?: string;
  personnel_count?: number;
  specialty?: string;
  deployed_at: string;
  mission_notes: string;
  mission_status: 'En Route' | 'On Station' | 'Returning' | 'Completed';
}

export interface AlertRecord {
  alert_id: number;
  disaster_id: number | null;
  disaster_title?: string | null;
  state_id: number;
  state_name?: string;
  agency: 'IMD' | 'NDMA' | 'CWC' | 'INCOIS' | 'SDMA';
  level: AlertLevel;
  message: string;
  issued_at: string;
  is_active: number;
}

export interface DisasterDetailResponse {
  disaster: DisasterRecord;
  state: StateRecord;
  deployments: DeploymentRecord[];
  camps: ReliefCampRecord[];
  alerts: AlertRecord[];
}

export interface OverviewStats {
  active_incidents: number;
  critical_incidents: number;
  total_affected: number;
  deployed_teams: number;
  total_teams: number;
  camp_occupancy: number;
  camp_capacity: number;
  low_stock_items: number;
  active_alerts: number;
  by_type: Array<{ disaster_type: string; count: number; affected: number }>;
  by_region: Array<{ region: string; count: number; affected: number }>;
}

export interface TableSchemaInfo {
  name: string;
  row_count: number;
  sql: string;
  columns: Array<{
    cid: number;
    name: string;
    type: string;
    notnull: number;
    pk: number;
    dflt_value: string | null;
  }>;
  foreign_keys: Array<{
    from: string;
    table: string;
    to: string;
  }>;
}

export interface SqlQueryResult {
  columns: string[];
  rows: Array<Record<string, string | number | null>>;
  row_count: number;
  truncated: boolean;
  execution_ms: number;
}

export interface BundleFile {
  path: string;
  language: 'sql' | 'python' | 'html' | 'text' | 'markdown';
  description: string;
  content: string;
}

export type AppTab = 'home' | 'map' | 'incidents' | 'resources' | 'svg' | 'python';
export type AppMode = 'command' | 'sos';

export type RiskClass = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export interface RiskAssessment {
  risk_score: number;
  risk_class: RiskClass;
  contributions: Array<{
    factor: string;
    weight_pct: number;
    value_label: string;
  }>;
}

export interface LiveRegionWeather {
  slug: string;
  name: string;
  stateCode: string;
  lat: number;
  lon: number;
  primaryHazard: string;
  rainfall_mm_hr: number;
  wind_speed_kmh: number;
  wind_gust_kmh: number;
  humidity_pct: number;
  surface_pressure_hpa: number;
  river_discharge_m3s: number;
  soil_saturation_pct: number;
  risk: RiskAssessment;
}

export interface UsgsQuakeEntry {
  id: string;
  title: string;
  magnitude: number;
  lat: number;
  lon: number;
  time_iso: string;
  place: string;
}

export interface LiveFeedsPayload {
  mode: 'LIVE' | 'OFFLINE_CACHE';
  fetched_at: string;
  ingested_earthquakes: number;
  regions: LiveRegionWeather[];
  earthquakes: UsgsQuakeEntry[];
}

export interface SafeRouteResponse {
  origin: { lat: number; lon: number };
  assigned_camp: ReliefCampRecord & { available_slots: number; is_submerged: boolean };
  waypoints: Array<{ lat: number; lon: number; elevation_score: number }>;
  distance_km: number;
  estimated_eta_min: number;
  risk_score: number;
  avoided_hazards: number;
  submerged_camps_skipped: number;
  algorithm: 'A_STAR_HAZARD_WEIGHTED';
}
