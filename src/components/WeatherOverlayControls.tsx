import { CloudRain, Pause, Play, RefreshCw, Wind } from 'lucide-react';
import {
  RADAR_TIMELINE_FRAMES,
  precipBandLabel,
  windBandLabel,
  windCompassLabel,
  type RadarSnapshot,
} from '../lib/weatherRadar.ts';

interface WeatherOverlayControlsProps {
  oledMode: boolean;
  showRadar: boolean;
  showWind: boolean;
  onToggleRadar: () => void;
  onToggleWind: () => void;
  radarSnap: RadarSnapshot | null;
  radarLoading: boolean;
  onRefresh: () => void;
  playing: boolean;
  onTogglePlay: () => void;
  frameIdx: number;
  onFrameChange: (idx: number) => void;
  opacity: number;
  onOpacityChange: (val: number) => void;
}

/**
 * Compact overlay control panel mounted directly on the 2.5D India map
 * for live animated rain radar playback, wind vector flow, and layer opacity.
 */
export default function WeatherOverlayControls({
  oledMode,
  showRadar,
  showWind,
  onToggleRadar,
  onToggleWind,
  radarSnap,
  radarLoading,
  onRefresh,
  playing,
  onTogglePlay,
  frameIdx,
  onFrameChange,
  opacity,
  onOpacityChange,
}: WeatherOverlayControlsProps) {
  const frame = RADAR_TIMELINE_FRAMES[frameIdx] ?? RADAR_TIMELINE_FRAMES[3];

  const topRain = radarSnap
    ? [...radarSnap.cells]
        .filter((c) => c.precipMmHr >= 0.2)
        .sort((a, b) => b.precipMmHr - a.precipMmHr)
        .slice(0, 2)
    : [];

  const topWind = radarSnap
    ? [...radarSnap.cells].sort((a, b) => b.windKmh - a.windKmh).slice(0, 2)
    : [];

  return (
    <div
      className={`absolute bottom-3 left-3 z-10 w-[min(272px,calc(100%-24px))] rounded-2xl border p-3 backdrop-blur-xs ${
        oledMode
          ? 'border-[#1E1E22] bg-[#0B0B0D]/95 text-[#F5F5F7]'
          : 'civic-shadow border-[#E5E7EB] bg-white/95 text-[#0F172A]'
      }`}
      role="region"
      aria-label="Rain radar and wind vector overlay controls"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold">
          {showRadar && (
            <span className="inline-flex items-center gap-1 text-[#0284C7]">
              <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />
              Radar
            </span>
          )}
          {showRadar && showWind && <span className="opacity-30">•</span>}
          {showWind && (
            <span className="inline-flex items-center gap-1 text-[#0F766E]">
              <Wind className="h-3.5 w-3.5" aria-hidden="true" />
              Wind
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <span
            className={`rounded-full px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
              radarSnap?.source === 'LIVE'
                ? 'bg-emerald-500/15 text-[#065F46]'
                : 'bg-amber-500/15 text-[#B45309]'
            } ${oledMode && radarSnap?.source === 'LIVE' ? 'text-emerald-300' : ''}`}
          >
            {radarSnap?.source === 'LIVE' ? 'Live' : 'Cache'}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={radarLoading}
            className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-slate-400/20 disabled:opacity-50"
            aria-label="Refresh live radar and wind observations"
            title="Refresh live weather"
          >
            <RefreshCw className={`h-3 w-3 ${radarLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Quick layer toggles */}
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          aria-pressed={showRadar}
          onClick={onToggleRadar}
          className={`flex min-h-[28px] items-center justify-center gap-1 rounded-full border text-[10.5px] font-bold transition-colors ${
            showRadar
              ? 'border-[#0284C7] bg-[#0284C7] text-white'
              : oledMode
                ? 'border-[#27272A] text-[#A1A1AA] hover:text-white'
                : 'border-[#E5E7EB] text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          <CloudRain className="h-3 w-3" aria-hidden="true" />
          Rain Radar
        </button>
        <button
          type="button"
          aria-pressed={showWind}
          onClick={onToggleWind}
          className={`flex min-h-[28px] items-center justify-center gap-1 rounded-full border text-[10.5px] font-bold transition-colors ${
            showWind
              ? 'border-[#0F766E] bg-[#0F766E] text-white'
              : oledMode
                ? 'border-[#27272A] text-[#A1A1AA] hover:text-white'
                : 'border-[#E5E7EB] text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          <Wind className="h-3 w-3" aria-hidden="true" />
          Wind Flow
        </button>
      </div>

      {/* Animated Timeline Playback */}
      <div className="mt-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={playing ? 'Pause radar animation' : 'Play radar animation'}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors ${
            playing
              ? 'border-[#0F766E] bg-[#0F766E] text-white'
              : oledMode
                ? 'border-[#27272A] bg-black text-white hover:border-[#0F766E]'
                : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] hover:border-[#0F766E]'
          }`}
        >
          {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3 translate-x-[0.5px]" />}
        </button>
        <div className="min-w-0 flex-1">
          <input
            type="range"
            min={0}
            max={RADAR_TIMELINE_FRAMES.length - 1}
            step={1}
            value={frameIdx}
            onChange={(e) => onFrameChange(Number(e.target.value))}
            aria-label="Weather radar timeline offset"
            className="w-full accent-[#0284C7]"
          />
          <div className={`flex justify-between font-mono text-[9.5px] tabular-nums ${oledMode ? 'text-[#8E8E93]' : 'text-[#475569]'}`}>
            <span>-60m</span>
            <span className={frame.isLive ? 'font-bold text-[#0F766E]' : 'font-semibold'}>
              {frame.isLive ? 'Now (Live)' : `${frame.label} est.`}
            </span>
            <span>+40m</span>
          </div>
        </div>
      </div>

      {/* Opacity Control */}
      <label className="mt-2 flex items-center gap-2 text-[10px] font-medium">
        <span className={oledMode ? 'text-[#A1A1AA]' : 'text-[#475569]'}>Opacity</span>
        <input
          type="range"
          min={30}
          max={100}
          step={5}
          value={Math.round(opacity * 100)}
          onChange={(e) => onOpacityChange(Number(e.target.value) / 100)}
          aria-label="Weather overlay opacity"
          className="flex-1 accent-[#0F766E]"
        />
        <span className="w-7 text-right font-mono tabular-nums">{Math.round(opacity * 100)}%</span>
      </label>

      {/* Rain Intensity Legend */}
      {showRadar && (
        <div className="mt-2 border-t border-current/10 pt-1.5">
          <div className={`flex justify-between text-[10px] tabular-nums ${oledMode ? 'text-[#8E8E93]' : 'text-[#475569]'}`}>
            <span>{radarLoading ? 'Scanning…' : `${radarSnap?.rainingStations ?? 0} rain cell${radarSnap?.rainingStations === 1 ? '' : 's'}`}</span>
            <span className="font-mono font-semibold text-[#0284C7]">
              Peak {radarSnap ? `${radarSnap.peakMmHr.toFixed(1)} mm/h` : '—'}
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full rounded-full bg-[linear-gradient(90deg,#38bdf8_0%,#10b981_28%,#f59e0b_56%,#ef4444_80%,#d946ef_100%)]" />
          <div className={`mt-0.5 flex justify-between font-mono text-[9px] tabular-nums ${oledMode ? 'text-[#8E8E93]' : 'text-[#475569]'}`}>
            <span>Light</span>
            <span>Mod</span>
            <span>Heavy</span>
            <span>Extreme</span>
          </div>
          {topRain.length > 0 && (
            <div className="mt-1 space-y-0.5 text-[10px] tabular-nums">
              {topRain.map((c) => (
                <div key={c.slug} className="flex justify-between gap-2">
                  <span className="truncate">{c.name}</span>
                  <span className="shrink-0 font-mono text-[#0284C7]">
                    {c.precipMmHr.toFixed(1)} · {precipBandLabel(c.precipMmHr)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Wind Vector Legend */}
      {showWind && (
        <div className="mt-2 border-t border-current/10 pt-1.5">
          <div className={`flex justify-between text-[10px] tabular-nums ${oledMode ? 'text-[#8E8E93]' : 'text-[#475569]'}`}>
            <span>Peak Wind / Gust</span>
            <span className="font-mono font-semibold text-[#0F766E]">
              {radarSnap ? `${radarSnap.peakWindKmh.toFixed(0)} / ${radarSnap.peakGustKmh.toFixed(0)} km/h` : '—'}
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full rounded-full bg-[linear-gradient(90deg,#0f766e_0%,#0284c7_35%,#f59e0b_70%,#dc2626_100%)]" />
          <div className={`mt-0.5 flex justify-between font-mono text-[9px] tabular-nums ${oledMode ? 'text-[#8E8E93]' : 'text-[#475569]'}`}>
            <span>Calm</span>
            <span>Brisk</span>
            <span>Strong</span>
            <span>Gale</span>
          </div>
          {topWind.length > 0 && (
            <div className="mt-1 space-y-0.5 text-[10px] tabular-nums">
              {topWind.map((c) => (
                <div key={`w-${c.slug}`} className="flex justify-between gap-2">
                  <span className="truncate">{c.name}</span>
                  <span className="shrink-0 font-mono text-[#0F766E]">
                    {c.windKmh.toFixed(0)} km/h {windCompassLabel(c.windDirDeg)} · {windBandLabel(c.windKmh)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
