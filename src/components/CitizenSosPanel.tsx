import { AlertTriangle, Clock, MapPin, Navigation, Phone, ShieldAlert } from 'lucide-react';
import type { LiveFeedsPayload, SafeRouteResponse } from '../types.ts';

interface CitizenSosPanelProps {
  sosPin: { lat: number; lon: number } | null;
  safeRoute: SafeRouteResponse | null;
  routeLoading: boolean;
  routeError: string | null;
  floodLevel: number;
  liveFeeds: LiveFeedsPayload | null;
  onSelectQuickLocation: (lat: number, lon: number, label: string) => void;
  onDispatchSos: () => void;
  dispatching: boolean;
}

const QUICK_SPOTS = [
  { label: 'Wayanad, KL', lat: 11.55, lon: 76.12 },
  { label: 'Chamoli, UK', lat: 30.41, lon: 79.32 },
  { label: 'Puri, OD', lat: 19.81, lon: 85.83 },
  { label: 'Musi Basin, TG', lat: 17.37, lon: 78.47 },
];

export default function CitizenSosPanel({
  sosPin,
  safeRoute,
  routeLoading,
  routeError,
  floodLevel,
  liveFeeds,
  onSelectQuickLocation,
  onDispatchSos,
  dispatching,
}: CitizenSosPanelProps) {
  return (
    <aside className="absolute top-16 right-6 z-20 w-[min(340px,calc(100vw-48px))] border border-rose-500/45 bg-[#0F172A]/95 p-4 text-slate-100 shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-rose-400" />
          <h2 className="font-display text-sm font-semibold text-white">Citizen SOS Mode</h2>
        </div>
        <span className="font-mono text-[10px] text-slate-400">
          {floodLevel > 0.1 ? `Flood ${floodLevel.toFixed(1)}m` : 'Dry baseline'}
        </span>
      </div>

      <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
        Click any point on the <strong className="text-white">3D India map</strong> or pick a
        region below to compute the nearest open, non-submerged relief camp and safest route.
      </p>

      <div className="mt-3 grid grid-cols-2 gap-1.5">
        {QUICK_SPOTS.map((spot) => (
          <button
            key={spot.label}
            type="button"
            onClick={() => onSelectQuickLocation(spot.lat, spot.lon, spot.label)}
            className="border border-slate-700 bg-[#0B111A] px-2.5 py-1.5 text-left text-xs text-slate-200 transition-colors hover:border-rose-400 hover:text-white"
          >
            {spot.label}
          </button>
        ))}
      </div>

      {sosPin && (
        <div className="mt-3 border border-slate-800 bg-[#0B111A] px-3 py-2 font-mono text-[11px] text-slate-300 tabular-nums">
          SOS Pin: <strong className="text-rose-300">{sosPin.lat.toFixed(3)}°N, {sosPin.lon.toFixed(3)}°E</strong>
        </div>
      )}

      {routeLoading && (
        <div className="mt-3 text-xs text-sky-300">Calculating A* hazard-avoiding route…</div>
      )}

      {routeError && (
        <div className="mt-3 flex items-start gap-2 border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{routeError}</span>
        </div>
      )}

      {safeRoute && (
        <div className="mt-3 space-y-2.5 border border-emerald-500/40 bg-emerald-950/25 p-3 text-xs">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-400">
              Nearest Open Shelter
            </div>
            <div className="mt-0.5 text-sm font-semibold text-white">
              {safeRoute.assigned_camp.name}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-300 tabular-nums">
              {safeRoute.assigned_camp.available_slots.toLocaleString('en-IN')} open slots
              {safeRoute.submerged_camps_skipped > 0
                ? ` · skipped ${safeRoute.submerged_camps_skipped} flooded`
                : ''}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 border-t border-emerald-500/20 pt-2 font-mono tabular-nums">
            <div>
              <div className="flex items-center gap-1 font-sans text-[10px] text-slate-400">
                <Navigation className="h-3 w-3 text-emerald-400" /> Distance
              </div>
              <div className="font-semibold text-white">{safeRoute.distance_km} km</div>
            </div>
            <div>
              <div className="flex items-center gap-1 font-sans text-[10px] text-slate-400">
                <Clock className="h-3 w-3 text-emerald-400" /> ETA
              </div>
              <div className="font-semibold text-white">{safeRoute.estimated_eta_min} min</div>
            </div>
            <div>
              <div className="flex items-center gap-1 font-sans text-[10px] text-slate-400">
                <MapPin className="h-3 w-3 text-amber-400" /> Avoided
              </div>
              <div className="font-semibold text-amber-300">{safeRoute.avoided_hazards} hazard</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 border-t border-emerald-500/20 pt-2 text-[11px] text-slate-300">
            <Phone className="h-3 w-3 text-emerald-400" />
            <span>
              {safeRoute.assigned_camp.coordinator_name} · {safeRoute.assigned_camp.contact_phone}
            </span>
          </div>

          <button
            type="button"
            disabled={dispatching}
            onClick={onDispatchSos}
            className="w-full bg-rose-500 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-400 disabled:opacity-60"
          >
            {dispatching ? 'Sending SOS Alert…' : 'Dispatch SOS Alert to Command Center'}
          </button>
        </div>
      )}

      {liveFeeds && liveFeeds.regions.length > 0 && (
        <div className="mt-3 border-t border-slate-800 pt-2.5 text-[11px] text-slate-400">
          Emergency helpline in India: <strong className="text-white">112</strong> · Weather source:{' '}
          <span className={liveFeeds.mode === 'LIVE' ? 'text-emerald-300' : 'text-amber-300'}>
            {liveFeeds.mode === 'LIVE' ? 'LIVE' : 'OFFLINE CACHE'}
          </span>
        </div>
      )}
    </aside>
  );
}
