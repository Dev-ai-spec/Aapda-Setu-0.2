import { useState } from 'react';
import { Box, MapPin } from 'lucide-react';
import type {
  AppMode,
  DisasterRecord,
  LiveFeedsPayload,
  NdrfTeamRecord,
  OverviewStats,
  ReliefCampRecord,
  SafeRouteResponse,
  StateRecord,
} from '../types.ts';
import type { UserLocation } from '../hooks/useUserLocation.ts';
import type { LocalePack } from '../lib/i18n.ts';
import IndiaStates3DMap from './IndiaStates3DMap.tsx';
import Map3DView from './Map3DView.tsx';
import GoogleMapView, { type IncidentLocationPrefill } from './GoogleMapView.tsx';
import LowBattery2DView from './LowBattery2DView.tsx';
import CitizenSosPanel from './CitizenSosPanel.tsx';
import LiveTelemetryCard from './LiveTelemetryCard.tsx';
import type { SavedLocationCategory } from '../lib/firebase.ts';

interface MapWorkspaceProps {
  disasters: DisasterRecord[];
  camps: ReliefCampRecord[];
  teams: NdrfTeamRecord[];
  states: StateRecord[];
  overview: OverviewStats | null;
  selectedDisasterId: number | null;
  onSelectDisaster: (id: number | null) => void;
  onLogIncidentAtLocation?: (prefill: IncidentLocationPrefill) => void;
  onSaveRealLocation?: (loc: {
    placeId: string;
    label: string;
    category: SavedLocationCategory;
    notes: string;
  }) => Promise<void> | void;
  isSignedIn?: boolean;
  appMode: AppMode;
  publicView: boolean;
  oledMode: boolean;
  lowBattery2D: boolean;
  onToggle2D: () => void;
  locale: LocalePack;
  userLocation: UserLocation | null;
  onRequestLocation: () => void;
  onSendSosAtCoords: (lat: number, lon: number, stateName: string) => void;
  floodLevel: number;
  onFloodLevelChange: (val: number) => void;
  liveFeeds: LiveFeedsPayload | null;
  feedsRefreshing: boolean;
  onRefreshFeeds: () => void;
  sosPin: { lat: number; lon: number } | null;
  safeRoute: SafeRouteResponse | null;
  routeLoading: boolean;
  routeError: string | null;
  targetCampId?: number | null;
  onSelectTargetCamp?: (campId: number | null) => void;
  onClearRoute?: () => void;
  onDropSosPin: (lat: number, lon: number, targetCampId?: number | null) => void;
  onDispatchSos: () => void;
  sosDispatching: boolean;
}

export default function MapWorkspace(props: MapWorkspaceProps) {
  const [mode, setMode] = useState<'3d' | 'google'>('3d');

  // Calm, zero-bloatware Public All-India 28 States + 8 UTs 3D/2D Map Card
  if (props.publicView) {
    return (
      <IndiaStates3DMap
        disasters={props.disasters}
        camps={props.camps}
        locale={props.locale}
        oledMode={props.oledMode}
        lowBattery2D={props.lowBattery2D}
        onToggle2D={props.onToggle2D}
        userLocation={props.userLocation}
        sosPin={props.sosPin}
        safeRoute={props.safeRoute}
        routeLoading={props.routeLoading}
        routeError={props.routeError}
        floodLevel={props.floodLevel}
        onFloodLevelChange={props.onFloodLevelChange}
        targetCampId={props.targetCampId}
        onSelectTargetCamp={props.onSelectTargetCamp}
        onRouteFromCoords={(lat, lon, cid) => props.onDropSosPin(lat, lon, cid)}
        onClearRoute={props.onClearRoute}
        onSendSosAtCoords={props.onSendSosAtCoords}
      />
    );
  }

  // Battery-Saver 2D mode (zero WebGL) for Admin view
  if (props.lowBattery2D) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-[#000000]">
        <LowBattery2DView
          disasters={props.disasters}
          camps={props.camps}
          userLocation={props.userLocation}
          onRequestLocation={props.onRequestLocation}
          onSelectDisaster={(id) => props.onSelectDisaster(id)}
          onRouteToShelter={(lat, lon, targetCampId) => props.onDropSosPin(lat, lon, targetCampId)}
        />
      </div>
    );
  }

  // Admin full workspace (3D Hazard Map + Google Maps + Telemetry / Pin SOS)
  return (
    <div className="relative h-full w-full overflow-hidden bg-[#000000]">
      <div
        className="absolute top-4 right-4 z-20 flex items-center border border-[#1F1F1F] bg-[#0A0A0A] p-0.5 sm:right-6"
        role="group"
        aria-label="Map renderer mode"
      >
        <button
          type="button"
          onClick={() => setMode('3d')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            mode === '3d' ? 'bg-white text-black' : 'text-[#A1A1AA] hover:text-white'
          }`}
        >
          <Box className="h-3.5 w-3.5" />
          3D
        </button>
        <button
          type="button"
          onClick={() => setMode('google')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            mode === 'google' ? 'bg-white text-black' : 'text-[#A1A1AA] hover:text-white'
          }`}
        >
          <MapPin className="h-3.5 w-3.5" />
          Maps
        </button>
      </div>

      {mode === '3d' ? (
        <Map3DView
          disasters={props.disasters}
          camps={props.camps}
          teams={props.teams}
          states={props.states}
          overview={props.overview}
          selectedDisasterId={props.selectedDisasterId}
          onSelectDisaster={props.onSelectDisaster}
          appMode={props.appMode}
          publicView={false}
          userLocation={props.userLocation}
          floodLevel={props.floodLevel}
          onFloodLevelChange={props.onFloodLevelChange}
          liveFeeds={props.liveFeeds}
          sosPin={props.sosPin}
          safeRoute={props.safeRoute}
          routeLoading={props.routeLoading}
          routeError={props.routeError}
          targetCampId={props.targetCampId}
          onSelectTargetCamp={props.onSelectTargetCamp}
          onClearRoute={props.onClearRoute}
          onDropSosPin={props.onDropSosPin}
        />
      ) : (
        <GoogleMapView
          disasters={props.disasters}
          camps={props.camps}
          overview={props.overview}
          selectedDisasterId={props.selectedDisasterId}
          onSelectDisaster={props.onSelectDisaster}
          userLocation={props.userLocation}
          publicView={false}
          onLogIncidentAtLocation={props.onLogIncidentAtLocation}
          onSaveRealLocation={props.onSaveRealLocation}
          isSignedIn={props.isSignedIn}
        />
      )}

      {props.appMode === 'sos' ? (
        <CitizenSosPanel
          sosPin={props.sosPin}
          safeRoute={props.safeRoute}
          routeLoading={props.routeLoading}
          routeError={props.routeError}
          floodLevel={props.floodLevel}
          liveFeeds={props.liveFeeds}
          onSelectQuickLocation={(lat, lon) => {
            setMode('3d');
            props.onDropSosPin(lat, lon);
          }}
          onDispatchSos={props.onDispatchSos}
          dispatching={props.sosDispatching}
        />
      ) : (
        <LiveTelemetryCard
          feeds={props.liveFeeds}
          refreshing={props.feedsRefreshing}
          onRefresh={props.onRefreshFeeds}
        />
      )}
    </div>
  );
}
