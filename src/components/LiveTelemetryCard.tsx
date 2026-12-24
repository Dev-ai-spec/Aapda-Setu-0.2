import { useState } from 'react';
import { ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import type { LiveFeedsPayload } from '../types.ts';

interface LiveTelemetryCardProps {
  feeds: LiveFeedsPayload | null;
  refreshing: boolean;
  onRefresh: () => void;
}

const RISK_TEXT_CLASS: Record<string, string> = {
  CRITICAL: 'text-red-400',
  HIGH: 'text-amber-400',
  MODERATE: 'text-sky-400',
  LOW: 'text-emerald-400',
};

export default function LiveTelemetryCard({
  feeds,
  refreshing,
  onRefresh,
}: LiveTelemetryCardProps) {
  const [open, setOpen] = useState(true);
  if (!feeds) return null;

  return (
    <aside className="absolute top-16 right-6 z-10 w-[min(280px,calc(100vw-48px))] border border-slate-700/80 bg-[#0F172A]/95 text-slate-100 shadow-xl">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1.5 text-xs font-semibold text-white hover:text-amber-300"
        >
          {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          Weather & Risk Feeds
        </button>
        <div className="flex items-center gap-2">
          <span
            className={`font-mono text-[10px] font-semibold ${
              feeds.mode === 'LIVE' ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {feeds.mode === 'LIVE' ? 'LIVE' : 'OFFLINE CACHE'}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="p-0.5 text-slate-400 hover:text-white disabled:opacity-40"
            title="Refresh Open-Meteo and USGS feeds"
            aria-label="Refresh live weather and seismic feeds"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {open && (
        <div className="divide-y divide-slate-800/80 px-3 py-1">
          {feeds.regions.map((r) => (
            <div key={r.slug} className="py-2 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-100">{r.name}</span>
                <span className={`font-mono font-semibold tabular-nums ${RISK_TEXT_CLASS[r.risk.risk_class] || 'text-slate-300'}`}>
                  {r.risk.risk_score} · {r.risk.risk_class}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-2 font-mono text-[10px] text-slate-400 tabular-nums">
                <span>{r.rainfall_mm_hr} mm/h</span>
                <span aria-hidden="true">·</span>
                <span>{r.wind_speed_kmh} km/h</span>
                <span aria-hidden="true">·</span>
                <span>{r.river_discharge_m3s} m³/s</span>
              </div>
            </div>
          ))}
          <div className="flex items-center justify-between py-2 font-mono text-[10px] text-slate-400 tabular-nums">
            <span>USGS Earthquakes (M≥3.5)</span>
            <span className="text-slate-200">{feeds.earthquakes.length}</span>
          </div>
        </div>
      )}
    </aside>
  );
}
