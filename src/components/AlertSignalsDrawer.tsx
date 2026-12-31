import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  BellRing,
  CheckCircle2,
  ChevronDown,
  CloudRain,
  ExternalLink,
  Play,
  Radio,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import type { LiveAlertSignal, NotificationPermState } from '../hooks/useSystemAlerts.ts';
import {
  SEVERITY_META,
  TONE_STYLE_LABELS,
  type AlertAudioSettings,
  type AlertSeverityLevel,
  type AlertToneStyle,
  type SeverityAudioProfile,
} from '../lib/alertAudio.ts';
import {
  AMBIENT_CUE_OPTIONS,
  type AmbientAudioSettings,
  type AmbientWeatherCue,
} from '../lib/ambientWeatherAudio.ts';
import { formatRelativeAge, type OfficialLiveFeedResponse } from '../lib/validators.ts';

interface AlertSignalsDrawerProps {
  open: boolean;
  onClose: () => void;
  oledMode: boolean;
  permission: NotificationPermState;
  soundEnabled: boolean;
  audioSettings?: AlertAudioSettings;
  ambientSettings?: AmbientAudioSettings;
  ambientPreviewActive?: boolean;
  officialFeed?: OfficialLiveFeedResponse | null;
  signals: LiveAlertSignal[];
  onEnableNotifications: () => void;
  onToggleSound: () => void;
  onUpdateAudioProfile?: (level: AlertSeverityLevel, patch: Partial<SeverityAudioProfile>) => void;
  onPreviewAudio?: (level: AlertSeverityLevel) => void;
  onResetAudio?: () => void;
  onUpdateAmbientSettings?: (patch: Partial<AmbientAudioSettings>) => void;
  onPreviewAmbient?: (cue?: AmbientWeatherCue) => void;
  onStopAmbientPreview?: () => void;
  onResetAmbient?: () => void;
  onSendTestSignal: (level?: AlertSeverityLevel) => void;
  onFocusRegion: (regionName: string) => void;
}

const CIVIC_SPRING = { type: 'spring' as const, stiffness: 260, damping: 28 };
const LEVELS: AlertSeverityLevel[] = ['Red', 'Orange', 'Yellow', 'Safe'];
const TONES: AlertToneStyle[] = ['siren', 'double', 'chime', 'horn', 'sos'];

export default function AlertSignalsDrawer({
  open,
  onClose,
  oledMode,
  permission,
  soundEnabled,
  audioSettings,
  ambientSettings,
  ambientPreviewActive = false,
  officialFeed,
  signals,
  onEnableNotifications,
  onToggleSound,
  onUpdateAudioProfile,
  onPreviewAudio,
  onResetAudio,
  onUpdateAmbientSettings,
  onPreviewAmbient,
  onStopAmbientPreview,
  onResetAmbient,
  onSendTestSignal,
  onFocusRegion,
}: AlertSignalsDrawerProps) {
  const [showAudioCustomizer, setShowAudioCustomizer] = useState(false);
  const [showAmbientCustomizer, setShowAmbientCustomizer] = useState(false);

  useEffect(() => {
    if (!open) {
      onStopAmbientPreview?.();
    }
  }, [open, onStopAmbientPreview]);

  const activeAmbientOption = ambientSettings
    ? AMBIENT_CUE_OPTIONS.find((opt) => opt.id === ambientSettings.cue)
    : undefined;

  const surface = oledMode
    ? 'border-[#1F1F1F] bg-[#0A0A0A] text-[#FFFFFF]'
    : 'border-[#E5E7EB] bg-white text-[#0F172A] civic-shadow-lg';
  const well = oledMode
    ? 'border-[#1F1F1F] bg-black'
    : 'border-[#E5E7EB] bg-[#F4F6F8]';
  const muted = oledMode ? 'text-[#A1A1AA]' : 'text-[#475569]';
  const divider = oledMode ? 'border-[#1F1F1F]' : 'border-[#E5E7EB]';

  const provLabel = officialFeed
    ? officialFeed.provenance === 'OFFICIAL LIVE'
      ? `OFFICIAL LIVE • ${formatRelativeAge(officialFeed.fetched_at)}`
      : officialFeed.provenance === 'CACHED'
        ? `CACHED • ${formatRelativeAge(officialFeed.fetched_at)}`
        : 'SAMPLE REFERENCE'
    : null;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className={`fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-start sm:justify-end sm:p-5 ${
            oledMode ? 'bg-black/80' : 'bg-slate-900/35 backdrop-blur-sm'
          }`}
          role="dialog"
          aria-modal="true"
          aria-label="Live alert signals"
          onClick={onClose}
        >
          <motion.div
            initial={{ x: 28, y: 18, opacity: 0, scale: 0.985 }}
            animate={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            exit={{ x: 24, y: 12, opacity: 0, scale: 0.985 }}
            transition={CIVIC_SPRING}
            onClick={(e) => e.stopPropagation()}
            className={`flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border sm:mt-16 sm:rounded-3xl ${surface}`}
          >
            <div className="h-1 shrink-0 bg-gradient-to-r from-[#DC2626] via-[#F59E0B] to-[#0F766E]" aria-hidden="true" />

            <div className={`flex items-center justify-between gap-2 border-b px-5 py-4 ${divider}`}>
              <div className="flex items-center gap-2.5">
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-full ${
                    oledMode ? 'bg-[#EA580C]/20 text-orange-400' : 'bg-[#FFF7ED] text-[#B45309]'
                  }`}
                >
                  <BellRing className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-base font-bold tracking-tight">Live Alert Signals</h2>
                  <p className={`text-[11px] ${muted}`}>
                    Mobile notifications &amp; per-severity audio tones
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                  oledMode
                    ? 'border-[#1F1F1F] text-[#A1A1AA] hover:text-white'
                    : 'border-[#E5E7EB] text-[#475569] hover:bg-[#F4F6F8] hover:text-[#0F172A]'
                }`}
                aria-label="Close alerts drawer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Scrollable Body (Controls + Signal Feed) */}
            <div className="flex-1 overflow-y-auto">
            {/* Notification Controls */}
            <div className={`border-b p-4 ${divider} ${well}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {permission === 'granted' ? (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                      oledMode ? 'bg-[#10B981]/20 text-[#10B981]' : 'bg-[#E6F4F1] text-[#065F46]'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    System Alerts Active
                  </span>
                ) : permission === 'denied' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1.5 text-xs font-semibold text-[#DC2626]">
                    Blocked in Browser Settings
                  </span>
                ) : permission === 'unsupported' ? (
                  <span className={`text-xs font-medium ${muted}`}>In-app alert signals active</span>
                ) : (
                  <button
                    type="button"
                    onClick={onEnableNotifications}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-white transition-colors ${
                      oledMode ? 'bg-[#10B981] text-black hover:bg-emerald-400' : 'bg-[#0F766E] hover:bg-[#0D625C]'
                    }`}
                  >
                    <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                    Enable Device Alerts
                  </button>
                )}

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleSound}
                    className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                      soundEnabled
                        ? oledMode
                          ? 'border-[#10B981] bg-[#10B981]/15 text-[#10B981]'
                          : 'border-[#0F766E] bg-[#E6F4F1] text-[#0F766E]'
                        : oledMode
                          ? 'border-[#1F1F1F] bg-[#0A0A0A] text-[#A1A1AA]'
                          : 'border-[#E5E7EB] bg-white text-[#64748B]'
                    }`}
                    aria-label={soundEnabled ? 'Mute all alert tones' : 'Unmute alert tones'}
                    title={soundEnabled ? 'Mute all alert tones' : 'Unmute alert tones'}
                  >
                    {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => onSendTestSignal('Orange')}
                    className={`inline-flex h-9 items-center gap-1 rounded-full border px-3 text-[11px] font-semibold transition-colors ${
                      oledMode
                        ? 'border-[#1F1F1F] bg-[#0A0A0A] text-white hover:border-[#F59E0B]'
                        : 'border-[#E5E7EB] bg-white text-[#0F172A] hover:border-[#B45309] hover:text-[#B45309]'
                    }`}
                  >
                    <Radio className="h-3 w-3 text-[#B45309]" aria-hidden="true" />
                    Test Signal
                  </button>
                </div>
              </div>

              {/* Official Feed Provenance Strip */}
              {officialFeed && provLabel && (
                <div className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[10px] ${divider}`}>
                  <span
                    className={`font-bold uppercase tracking-wide ${
                      officialFeed.provenance === 'OFFICIAL LIVE'
                        ? oledMode ? 'text-[#10B981]' : 'text-[#065F46]'
                        : officialFeed.provenance === 'CACHED'
                          ? 'text-[#B45309]'
                          : muted
                    }`}
                  >
                    {provLabel}
                  </span>
                  <a
                    href={officialFeed.attribution_url}
                    target="_blank"
                    rel="noreferrer"
                    className={`inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline ${
                      oledMode ? 'text-[#10B981]' : 'text-[#1D4ED8]'
                    }`}
                  >
                    sachet.ndma.gov.in
                    <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                  </a>
                </div>
              )}

              {/* Granular Audio Customizer Toggle */}
              {audioSettings && onUpdateAudioProfile && onPreviewAudio && (
                <button
                  type="button"
                  aria-expanded={showAudioCustomizer}
                  onClick={() => setShowAudioCustomizer((v) => !v)}
                  className={`mt-3 flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                    oledMode
                      ? 'border-[#1F1F1F] bg-[#0A0A0A] text-white hover:border-[#10B981]'
                      : 'border-[#E5E7EB] bg-white text-[#0F172A] hover:border-[#0F766E]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                    Audio Customizer by Severity
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${showAudioCustomizer ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              )}

              {showAudioCustomizer && audioSettings && onUpdateAudioProfile && onPreviewAudio && (
                <div className="mt-2.5 space-y-2.5">
                  {LEVELS.map((lvl) => {
                    const prof = audioSettings[lvl];
                    const meta = SEVERITY_META[lvl];
                    const accentText =
                      lvl === 'Red'
                        ? 'text-[#DC2626]'
                        : lvl === 'Orange'
                          ? 'text-[#B45309]'
                          : lvl === 'Safe'
                            ? oledMode ? 'text-[#10B981]' : 'text-[#065F46]'
                            : oledMode ? 'text-amber-300' : 'text-amber-800';
                    return (
                      <div key={lvl} className={`rounded-2xl border p-3 ${oledMode ? 'border-[#1F1F1F] bg-[#0A0A0A]' : 'border-[#E5E7EB] bg-white'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className={`text-xs font-bold ${accentText}`}>{meta.label}</div>
                            <div className={`text-[10px] ${muted}`}>{meta.hint}</div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onPreviewAudio(lvl)}
                              aria-label={`Preview ${meta.label} tone`}
                              className={`flex h-8 items-center gap-1 rounded-full border px-2.5 text-[10px] font-bold ${
                                oledMode ? 'border-[#1F1F1F] text-[#10B981]' : 'border-[#E5E7EB] text-[#0F766E]'
                              }`}
                            >
                              <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                              Play
                            </button>
                            <button
                              type="button"
                              aria-pressed={prof.enabled}
                              onClick={() => onUpdateAudioProfile(lvl, { enabled: !prof.enabled })}
                              className={`flex h-8 w-8 items-center justify-center rounded-full border ${
                                prof.enabled
                                  ? 'border-[#0F766E] bg-[#E6F4F1] text-[#065F46]'
                                  : oledMode ? 'border-[#1F1F1F] text-[#A1A1AA]' : 'border-[#E5E7EB] text-[#64748B]'
                              }`}
                              aria-label={prof.enabled ? `Mute ${lvl} alerts` : `Enable ${lvl} alerts`}
                            >
                              {prof.enabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                            </button>
                          </div>
                        </div>

                        <div className="mt-2.5 grid grid-cols-2 gap-2 text-[10px]">
                          <label className="block">
                            <span className={`font-semibold ${muted}`}>Tone style</span>
                            <select
                              value={prof.tone}
                              onChange={(e) => onUpdateAudioProfile(lvl, { tone: e.target.value as AlertToneStyle })}
                              className={`mt-1 w-full rounded-lg border px-2 py-1 text-[11px] font-medium ${
                                oledMode ? 'border-[#1F1F1F] bg-black text-white' : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#0F172A]'
                              }`}
                            >
                              {TONES.map((toneKey) => (
                                <option key={toneKey} value={toneKey}>
                                  {TONE_STYLE_LABELS[toneKey]}
                                </option>
                              ))}
                            </select>
                          </label>
                          <div className="flex items-end pb-0.5">
                            <button
                              type="button"
                              aria-pressed={prof.vibrate}
                              onClick={() => onUpdateAudioProfile(lvl, { vibrate: !prof.vibrate })}
                              className={`w-full rounded-lg border px-2 py-1.5 text-[10px] font-bold transition-colors ${
                                prof.vibrate
                                  ? oledMode ? 'border-[#10B981] bg-[#10B981]/15 text-[#10B981]' : 'border-[#0F766E] bg-[#E6F4F1] text-[#065F46]'
                                  : oledMode ? 'border-[#1F1F1F] text-[#A1A1AA]' : 'border-[#E5E7EB] text-[#64748B]'
                              }`}
                            >
                              Vibrate: {prof.vibrate ? 'ON' : 'OFF'}
                            </button>
                          </div>
                        </div>

                        <div className="mt-2 grid grid-cols-2 gap-3 text-[10px]">
                          <label className="block">
                            <span className={`flex justify-between font-semibold ${muted}`}>
                              <span>Volume</span>
                              <span className="font-mono">{prof.volume}%</span>
                            </span>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={prof.volume}
                              onChange={(e) => onUpdateAudioProfile(lvl, { volume: Number(e.target.value) })}
                              className="mt-1 w-full accent-[#0F766E]"
                            />
                          </label>
                          <label className="block">
                            <span className={`flex justify-between font-semibold ${muted}`}>
                              <span>Pitch</span>
                              <span className="font-mono">{prof.pitchHz} Hz</span>
                            </span>
                            <input
                              type="range"
                              min={240}
                              max={1200}
                              step={20}
                              value={prof.pitchHz}
                              onChange={(e) => onUpdateAudioProfile(lvl, { pitchHz: Number(e.target.value) })}
                              className="mt-1 w-full accent-[#0F766E]"
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })}

                  {onResetAudio && (
                    <button
                      type="button"
                      onClick={onResetAudio}
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${muted} hover:underline`}
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      Reset audio defaults
                    </button>
                  )}
                </div>
              )}
              {/* Ambient Weather Cues Customizer */}
              {ambientSettings && onUpdateAmbientSettings && onPreviewAmbient && (
                <>
                  <button
                    type="button"
                    aria-expanded={showAmbientCustomizer}
                    onClick={() => setShowAmbientCustomizer((v) => !v)}
                    className={`mt-2.5 flex min-h-[44px] w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                      oledMode
                        ? 'border-[#1F1F1F] bg-[#0A0A0A] text-white hover:border-[#10B981]'
                        : 'border-[#E5E7EB] bg-white text-[#0F172A] hover:border-[#0F766E]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <CloudRain
                        className={`h-3.5 w-3.5 ${oledMode ? 'text-[#10B981]' : 'text-[#0F766E]'}`}
                        aria-hidden="true"
                      />
                      Ambient Weather Cues
                    </span>
                    <span className="inline-flex items-center gap-2">
                      <span
                        className={`text-[10px] font-medium ${
                          ambientSettings.enabled && ambientSettings.cue !== 'off'
                            ? oledMode
                              ? 'text-[#10B981]'
                              : 'text-[#0F766E]'
                            : muted
                        }`}
                      >
                        {ambientSettings.enabled && ambientSettings.cue !== 'off'
                          ? activeAmbientOption?.label ?? 'Auto-match'
                          : 'Off'}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${showAmbientCustomizer ? 'rotate-180' : ''}`}
                        aria-hidden="true"
                      />
                    </span>
                  </button>

                  {showAmbientCustomizer && (
                    <div
                      className={`mt-2.5 space-y-3 rounded-2xl border p-3.5 ${
                        oledMode ? 'border-[#1F1F1F] bg-[#0A0A0A]' : 'border-[#E5E7EB] bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 text-xs font-bold">
                            <Wind
                              className={`h-3.5 w-3.5 ${oledMode ? 'text-[#10B981]' : 'text-[#0F766E]'}`}
                              aria-hidden="true"
                            />
                            Severe Weather Soundscapes
                          </div>
                          <p className={`mt-0.5 text-[10px] leading-relaxed ${muted}`}>
                            Synthesized offline via Web Audio when alerts arrive. Zero downloads.
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-pressed={ambientSettings.enabled}
                          onClick={() =>
                            onUpdateAmbientSettings({ enabled: !ambientSettings.enabled })
                          }
                          className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11px] font-bold transition-colors ${
                            ambientSettings.enabled
                              ? oledMode
                                ? 'border-[#10B981] bg-[#10B981]/15 text-[#10B981]'
                                : 'border-[#0F766E] bg-[#E6F4F1] text-[#065F46]'
                              : oledMode
                                ? 'border-[#1F1F1F] bg-black text-[#A1A1AA]'
                                : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#64748B]'
                          }`}
                        >
                          {ambientSettings.enabled ? (
                            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {ambientSettings.enabled ? 'Enabled' : 'Muted'}
                        </button>
                      </div>

                      {/* Cue Selector Grid */}
                      <div>
                        <div className={`mb-1.5 text-[10px] font-semibold uppercase tracking-wide ${muted}`}>
                          Sound Profile
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                          {AMBIENT_CUE_OPTIONS.map((opt) => {
                            const selected = ambientSettings.cue === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => onUpdateAmbientSettings({ cue: opt.id })}
                                className={`min-h-[36px] rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-semibold transition-colors ${
                                  selected
                                    ? oledMode
                                      ? 'border-[#10B981] bg-[#10B981]/15 text-[#10B981]'
                                      : 'border-[#0F766E] bg-[#E6F4F1] text-[#065F46]'
                                    : oledMode
                                      ? 'border-[#1F1F1F] bg-black text-[#D4D4D8] hover:border-[#3F3F46]'
                                      : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#334155] hover:border-[#0F766E]/40'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                        {activeAmbientOption && (
                          <p className={`mt-1.5 text-[10px] ${muted}`}>{activeAmbientOption.hint}</p>
                        )}
                      </div>

                      {/* Severity Trigger Scope */}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          aria-pressed={ambientSettings.severeOnly}
                          onClick={() => onUpdateAmbientSettings({ severeOnly: true })}
                          className={`min-h-[40px] rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                            ambientSettings.severeOnly
                              ? oledMode
                                ? 'border-[#EA580C] bg-[#EA580C]/15 text-orange-300'
                                : 'border-[#B45309] bg-[#FFF7ED] text-[#B45309]'
                              : oledMode
                                ? 'border-[#1F1F1F] bg-black text-[#A1A1AA]'
                                : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#475569]'
                          }`}
                        >
                          Red &amp; Orange Only
                        </button>
                        <button
                          type="button"
                          aria-pressed={!ambientSettings.severeOnly}
                          onClick={() => onUpdateAmbientSettings({ severeOnly: false })}
                          className={`min-h-[40px] rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                            !ambientSettings.severeOnly
                              ? oledMode
                                ? 'border-[#10B981] bg-[#10B981]/15 text-[#10B981]'
                                : 'border-[#0F766E] bg-[#E6F4F1] text-[#065F46]'
                              : oledMode
                                ? 'border-[#1F1F1F] bg-black text-[#A1A1AA]'
                                : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#475569]'
                          }`}
                        >
                          All Warning Levels
                        </button>
                      </div>

                      {/* Volume & Duration Sliders */}
                      <div className="grid grid-cols-2 gap-3 text-[10px]">
                        <label className="block">
                          <span className={`flex justify-between font-semibold ${muted}`}>
                            <span>Volume</span>
                            <span className="font-mono">{ambientSettings.volume}%</span>
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={ambientSettings.volume}
                            onChange={(e) =>
                              onUpdateAmbientSettings({ volume: Number(e.target.value) })
                            }
                            aria-label="Ambient weather cue volume"
                            className={`mt-1.5 w-full ${oledMode ? 'accent-[#10B981]' : 'accent-[#0F766E]'}`}
                          />
                        </label>
                        <label className="block">
                          <span className={`flex justify-between font-semibold ${muted}`}>
                            <span>Duration</span>
                            <span className="font-mono">{ambientSettings.durationSec}s</span>
                          </span>
                          <input
                            type="range"
                            min={2}
                            max={10}
                            step={1}
                            value={ambientSettings.durationSec}
                            onChange={(e) =>
                              onUpdateAmbientSettings({ durationSec: Number(e.target.value) })
                            }
                            aria-label="Ambient weather cue duration"
                            className={`mt-1.5 w-full ${oledMode ? 'accent-[#10B981]' : 'accent-[#0F766E]'}`}
                          />
                        </label>
                      </div>

                      {/* Preview & Reset */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={
                            ambientSettings.cue === 'off' || ambientSettings.volume <= 0
                          }
                          onClick={() => {
                            if (ambientPreviewActive) {
                              onStopAmbientPreview?.();
                            } else {
                              onPreviewAmbient(ambientSettings.cue);
                            }
                          }}
                          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                            ambientPreviewActive
                              ? oledMode
                                ? 'border-[#DC2626] bg-[#DC2626]/20 text-red-300'
                                : 'border-[#DC2626] bg-red-50 text-[#DC2626]'
                              : oledMode
                                ? 'border-[#10B981] bg-[#10B981]/15 text-[#10B981] hover:bg-[#10B981]/25'
                                : 'border-[#0F766E] bg-[#0F766E] text-white hover:bg-[#0D625C]'
                          }`}
                        >
                          {ambientPreviewActive ? (
                            <>
                              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                              Stop Preview
                            </>
                          ) : (
                            <>
                              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                              Preview Cue
                            </>
                          )}
                        </button>

                        {onResetAmbient && (
                          <button
                            type="button"
                            onClick={onResetAmbient}
                            className={`inline-flex min-h-[36px] items-center gap-1 px-1 text-[11px] font-semibold ${muted} hover:underline`}
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            Reset ambient defaults
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Signal Feed */}
            <div className="space-y-2.5 p-4">
              {officialFeed && officialFeed.earthquakes.length > 0 && (
                <div className={`rounded-2xl border p-3 ${oledMode ? 'border-[#1F1F1F] bg-black' : 'border-[#E5E7EB] bg-[#F8FAFC]'}`}>
                  <div className={`text-[10px] font-bold uppercase tracking-wider ${muted}`}>
                    USGS India Earthquakes (M3.5+)
                  </div>
                  <div className="mt-1.5 space-y-1.5">
                    {officialFeed.earthquakes.slice(0, 3).map((eq) => (
                      <a
                        key={eq.id}
                        href={eq.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-2 text-[11px] hover:underline"
                      >
                        <span className="truncate font-semibold">{eq.title}</span>
                        <span className={`shrink-0 font-mono text-[10px] ${muted}`}>{formatRelativeAge(eq.timeIso)}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {signals.length === 0 ? (
                <div className={`rounded-2xl border p-6 text-center text-xs ${well} ${muted}`}>
                  No active emergency signals right now. We will notify you here immediately when an
                  advisory is issued.
                </div>
              ) : (
                signals.map((sig) => {
                  const badgeCls =
                    sig.level === 'Red'
                      ? oledMode ? 'bg-[#DC2626]/20 text-red-400' : 'bg-red-50 text-[#DC2626]'
                      : sig.level === 'Orange'
                        ? oledMode ? 'bg-[#EA580C]/20 text-orange-300' : 'bg-[#FFF7ED] text-[#B45309]'
                        : sig.level === 'Safe'
                          ? oledMode ? 'bg-[#10B981]/20 text-[#10B981]' : 'bg-[#E6F4F1] text-[#065F46]'
                          : oledMode ? 'bg-[#F59E0B]/20 text-amber-300' : 'bg-amber-50 text-amber-800';
                  return (
                    <button
                      key={sig.id}
                      type="button"
                      onClick={() => {
                        onFocusRegion(sig.region);
                        onClose();
                      }}
                      className={`w-full rounded-2xl border p-3.5 text-left transition-colors ${
                        oledMode
                          ? 'border-[#1F1F1F] bg-black hover:border-[#10B981]'
                          : 'border-[#E5E7EB] bg-[#F8FAFC] hover:border-[#0F766E]/50 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${badgeCls}`}>
                          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                          {sig.level === 'Safe' ? 'System' : sig.level}
                        </span>
                        <span className={`font-mono text-[10px] ${muted}`}>{sig.timestamp}</span>
                      </div>
                      <div className="mt-2 text-xs font-bold">{sig.title}</div>
                      <div className={`mt-1 text-[11px] leading-relaxed ${muted}`}>{sig.body}</div>
                      <div className={`mt-1.5 text-[10px] font-semibold ${oledMode ? 'text-[#10B981]' : 'text-[#0F766E]'}`}>
                        {sig.region} →
                      </div>
                    </button>
                  );
                })
              )}
            </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
