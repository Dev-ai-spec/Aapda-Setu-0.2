import { useMemo } from 'react';
import { LocateFixed, Navigation, ShieldCheck } from 'lucide-react';
import type { DisasterRecord, ReliefCampRecord } from '../types.ts';
import type { UserLocation } from '../hooks/useUserLocation.ts';

interface LowBattery2DViewProps {
  disasters: DisasterRecord[];
  camps: ReliefCampRecord[];
  userLocation: UserLocation | null;
  onRequestLocation: () => void;
  onSelectDisaster: (id: number) => void;
  onRouteToShelter: (originLat: number, originLon: number, targetCampId?: number | null) => void;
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
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function LowBattery2DView({
  disasters,
  camps,
  userLocation,
  onRequestLocation,
  onSelectDisaster,
  onRouteToShelter,
}: LowBattery2DViewProps) {
  const totalDead = useMemo(
    () => disasters.reduce((sum, d) => sum + (d.casualties || 0), 0),
    [disasters]
  );

  const sortedDisasters = useMemo(() => {
    const active = disasters.filter((d) => d.status !== 'Resolved');
    if (!userLocation) {
      return active.sort((a, b) => (b.severity === 'Critical' ? 1 : 0) - (a.severity === 'Critical' ? 1 : 0));
    }
    return [...active].sort(
      (a, b) =>
        haversineKm(userLocation.lat, userLocation.lon, a.lat, a.lon) -
        haversineKm(userLocation.lat, userLocation.lon, b.lat, b.lon)
    );
  }, [disasters, userLocation]);

  const sortedCamps = useMemo(() => {
    const open = camps.filter((c) => c.current_occupancy < c.capacity);
    if (!userLocation) return open;
    return [...open].sort(
      (a, b) =>
        haversineKm(userLocation.lat, userLocation.lon, a.lat, a.lon) -
        haversineKm(userLocation.lat, userLocation.lon, b.lat, b.lon)
    );
  }, [camps, userLocation]);

  return (
    <div className="h-full overflow-y-auto bg-[#000000] px-4 pt-5 pb-32 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-6">
        {/* Battery-Saver Status Header */}
        <div className="border border-[#1F1F1F] bg-[#0A0A0A] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#10B981]">
                Low-Battery 2D Mode · WebGL Off
              </div>
              <h1 className="mt-1 text-xl font-semibold text-white">
                Live Disasters & Nearest Shelters
              </h1>
            </div>
            <button
              type="button"
              onClick={onRequestLocation}
              className="flex min-h-[44px] items-center gap-2 border border-[#1F1F1F] bg-[#000000] px-3.5 text-xs font-medium text-white hover:border-[#10B981]"
            >
              <LocateFixed className="h-4 w-4 text-[#10B981]" />
              {userLocation ? 'Refresh GPS' : 'Enable GPS'}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#1F1F1F] pt-3 font-mono text-xs tabular-nums">
            <span className="text-[#A1A1AA]">
              Active: <strong className="text-white">{sortedDisasters.length}</strong>
            </span>
            <span className="text-[#A1A1AA]">
              Deaths: <strong className="text-[#FF2D2D]">{totalDead.toLocaleString('en-IN')}</strong>
            </span>
            <span className="text-[#A1A1AA]">
              GPS:{' '}
              <strong className={userLocation ? 'text-[#10B981]' : 'text-[#F59E0B]'}>
                {userLocation
                  ? `${userLocation.lat.toFixed(4)}°N, ${userLocation.lon.toFixed(4)}°E`
                  : 'Waiting for location'}
              </strong>
            </span>
          </div>
        </div>

        {/* Nearest Open Shelters */}
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-[#10B981]">
            <ShieldCheck className="h-4 w-4" />
            Open Relief Shelters ({sortedCamps.length})
          </h2>
          <div className="space-y-2.5">
            {sortedCamps.slice(0, 5).map((c) => {
              const dist = userLocation
                ? Math.round(haversineKm(userLocation.lat, userLocation.lon, c.lat, c.lon))
                : null;
              const openBeds = Math.max(0, c.capacity - c.current_occupancy);
              return (
                <div
                  key={c.camp_id}
                  className="flex flex-wrap items-center justify-between gap-3 border border-[#1F1F1F] bg-[#0A0A0A] p-4"
                >
                  <div>
                    <div className="text-sm font-semibold text-white">{c.name}</div>
                    <div className="mt-1 font-mono text-xs text-[#A1A1AA] tabular-nums">
                      {c.state_name} · <span className="text-[#10B981]">{openBeds.toLocaleString('en-IN')} open beds</span>
                      {dist !== null && ` · ${dist} km away`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const origin = userLocation
                        ? { lat: userLocation.lat, lon: userLocation.lon }
                        : { lat: 20.2961, lon: 85.8245 };
                      onRouteToShelter(origin.lat, origin.lon, c.camp_id);
                    }}
                    className="flex min-h-[44px] items-center gap-1.5 border border-[#10B981] px-3.5 text-xs font-semibold text-[#10B981] hover:bg-[#10B981] hover:text-black"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    Safe Route
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Active Disasters List with Pulsing Critical Indicators & Casualties */}
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-white">
            Active Disasters ({sortedDisasters.length})
          </h2>
          <div className="space-y-2.5">
            {sortedDisasters.map((d) => {
              const isCritical = d.severity === 'Critical';
              const dist = userLocation
                ? Math.round(haversineKm(userLocation.lat, userLocation.lon, d.lat, d.lon))
                : null;
              return (
                <button
                  key={d.disaster_id}
                  type="button"
                  onClick={() => onSelectDisaster(d.disaster_id)}
                  className="flex w-full items-start justify-between gap-3 border border-[#1F1F1F] bg-[#0A0A0A] p-4 text-left transition-colors hover:border-[#FF2D2D]/60"
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-1.5 inline-block h-3 w-3 shrink-0 rounded-full ${
                        isCritical
                          ? 'marker-pulse-critical bg-[#FF2D2D]'
                          : d.severity === 'High'
                            ? 'bg-[#F59E0B]'
                            : 'bg-[#A1A1AA]'
                      }`}
                      aria-hidden="true"
                    />
                    <div>
                      <div className="text-sm font-semibold text-white">{d.title}</div>
                      <div className="mt-1 font-mono text-xs text-[#A1A1AA] tabular-nums">
                        {d.disaster_type} · {d.district}, {d.state_name}
                        {dist !== null && ` · ${dist} km`}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <div className={`text-sm font-bold ${d.casualties > 0 ? 'text-[#FF2D2D]' : 'text-[#A1A1AA]'}`}>
                      {d.casualties.toLocaleString('en-IN')} dead
                    </div>
                    <div className="text-[11px] text-[#A1A1AA]">
                      {d.affected_count.toLocaleString('en-IN')} affected
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
