// Zero-asset Web Audio API synthesizer for ambient severe-weather alert cues.
// Works completely offline with no external MP3 downloads or paid APIs.

import type { AlertSeverityLevel } from './alertAudio.ts';

export type AmbientWeatherCue = 'auto' | 'rain' | 'wind' | 'thunder' | 'storm' | 'coastal' | 'off';

export interface AmbientAudioSettings {
  enabled: boolean;
  cue: AmbientWeatherCue;
  volume: number; // 0..100
  durationSec: number; // 2..10
  severeOnly: boolean; // When true, only Red & Orange warnings trigger ambient bed
}

export const AMBIENT_AUDIO_STORAGE_KEY = 'aapada_setu_ambient_weather_audio_v1';

export const AMBIENT_CUE_OPTIONS: Array<{
  id: AmbientWeatherCue;
  label: string;
  hint: string;
}> = [
  { id: 'auto', label: 'Auto-match', hint: 'Matches rain, wind, thunder, or coastal alerts' },
  { id: 'rain', label: 'Heavy Rain', hint: 'Filtered downpour wash' },
  { id: 'wind', label: 'Cyclone Wind', hint: 'Sweeping gust swells' },
  { id: 'thunder', label: 'Thunder', hint: 'Low distant rumble' },
  { id: 'storm', label: 'Severe Storm', hint: 'Layered rain, wind & rumble' },
  { id: 'coastal', label: 'Coastal Surge', hint: 'Rhythmic wave swell' },
  { id: 'off', label: 'Off', hint: 'Play alert tone only' },
];

export const DEFAULT_AMBIENT_AUDIO_SETTINGS: AmbientAudioSettings = {
  enabled: true,
  cue: 'auto',
  volume: 42,
  durationSec: 4,
  severeOnly: true,
};

const VALID_CUES = new Set<AmbientWeatherCue>(['auto', 'rain', 'wind', 'thunder', 'storm', 'coastal', 'off']);

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function loadAmbientAudioSettings(): AmbientAudioSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_AMBIENT_AUDIO_SETTINGS };
  try {
    const raw = window.localStorage.getItem(AMBIENT_AUDIO_STORAGE_KEY);
    if (!raw || raw.length > 2048) return { ...DEFAULT_AMBIENT_AUDIO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AmbientAudioSettings>;
    const cue =
      typeof parsed.cue === 'string' && VALID_CUES.has(parsed.cue as AmbientWeatherCue)
        ? (parsed.cue as AmbientWeatherCue)
        : DEFAULT_AMBIENT_AUDIO_SETTINGS.cue;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_AMBIENT_AUDIO_SETTINGS.enabled,
      cue,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? clamp(Math.round(parsed.volume), 0, 100)
          : DEFAULT_AMBIENT_AUDIO_SETTINGS.volume,
      durationSec:
        typeof parsed.durationSec === 'number' && Number.isFinite(parsed.durationSec)
          ? clamp(Math.round(parsed.durationSec), 2, 10)
          : DEFAULT_AMBIENT_AUDIO_SETTINGS.durationSec,
      severeOnly:
        typeof parsed.severeOnly === 'boolean'
          ? parsed.severeOnly
          : DEFAULT_AMBIENT_AUDIO_SETTINGS.severeOnly,
    };
  } catch {
    return { ...DEFAULT_AMBIENT_AUDIO_SETTINGS };
  }
}

export function saveAmbientAudioSettings(settings: AmbientAudioSettings): void {
  try {
    window.localStorage.setItem(AMBIENT_AUDIO_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function resolveAmbientCue(
  selected: AmbientWeatherCue,
  alertText: string
): Exclude<AmbientWeatherCue, 'auto' | 'off'> | null {
  if (selected === 'off') return null;
  if (selected !== 'auto') return selected;

  const low = alertText.toLowerCase();
  if (/cyclone|storm|super cyclonic|gale|squall|typhoon/.test(low)) return 'storm';
  if (/swell|surge|tsunami|wave|coast|tide|incois/.test(low)) return 'coastal';
  if (/thunder|lightning|cloudburst|quake|earthquake|tremor/.test(low)) return 'thunder';
  if (/wind|dust|gust/.test(low)) return 'wind';
  if (/rain|flood|monsoon|downpour|landslide|mudslide|cwc/.test(low)) return 'rain';
  return 'storm';
}

export function shouldTriggerAmbientForLevel(
  settings: AmbientAudioSettings,
  level: AlertSeverityLevel
): boolean {
  if (!settings.enabled || settings.cue === 'off' || settings.volume <= 0) return false;
  if (level === 'Safe') return false;
  if (settings.severeOnly) {
    return level === 'Red' || level === 'Orange';
  }
  return true;
}

// Track active ambient graph so previews can adjust live volume or stop cleanly without overlap.
let activeCtx: AudioContext | null = null;
let activeMasterGain: GainNode | null = null;
let activeStopTimer: number | null = null;
let activeCuePlaying: Exclude<AmbientWeatherCue, 'auto' | 'off'> | null = null;
let activeOnEnd: (() => void) | null = null;

function createNoiseBuffer(ctx: AudioContext, seconds = 2.5, pink = true): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  if (!pink) {
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  // Paul Kellet pink-noise approximation for warm, non-harsh rain/wind/thunder texture
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
    b6 = white * 0.115926;
  }
  return buffer;
}

function addFilteredLoop(
  ctx: AudioContext,
  buffer: AudioBuffer,
  dest: AudioNode,
  opts: {
    filterType: BiquadFilterType;
    frequency: number;
    Q?: number;
    gain: number;
    lfoFreq?: number;
    lfoDepth?: number;
    lfoTarget?: 'frequency' | 'gain';
  }
) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType;
  filter.frequency.value = opts.frequency;
  filter.Q.value = opts.Q ?? 0.9;

  const gainNode = ctx.createGain();
  gainNode.gain.value = opts.gain;

  src.connect(filter);
  filter.connect(gainNode);
  gainNode.connect(dest);

  if (opts.lfoFreq && opts.lfoDepth) {
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = opts.lfoFreq;
    lfoGain.gain.value = opts.lfoDepth;
    lfo.connect(lfoGain);
    if (opts.lfoTarget === 'gain') {
      lfoGain.connect(gainNode.gain);
    } else {
      lfoGain.connect(filter.frequency);
    }
    lfo.start();
  }

  src.start();
}

export function stopAmbientWeatherCue(): void {
  if (activeStopTimer !== null) {
    window.clearTimeout(activeStopTimer);
    activeStopTimer = null;
  }
  const onEnd = activeOnEnd;
  activeOnEnd = null;
  activeCuePlaying = null;

  const gain = activeMasterGain;
  const ctx = activeCtx;
  activeMasterGain = null;
  activeCtx = null;

  if (gain && ctx) {
    try {
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      window.setTimeout(() => {
        void ctx.close().catch(() => {
          // Already closed
        });
      }, 200);
    } catch {
      void ctx.close().catch(() => {
        // Already closed
      });
    }
  } else if (ctx) {
    void ctx.close().catch(() => {
      // Already closed
    });
  }

  onEnd?.();
}

export function updateActiveAmbientVolume(volume: number): void {
  if (!activeMasterGain || !activeCtx) return;
  const target = Math.max(0.0001, (clamp(volume, 0, 100) / 100) * 0.45);
  try {
    activeMasterGain.gain.setTargetAtTime(target, activeCtx.currentTime, 0.08);
  } catch {
    // Ignore audio context state races
  }
}

export function getActiveAmbientCue(): Exclude<AmbientWeatherCue, 'auto' | 'off'> | null {
  return activeCuePlaying;
}

/**
 * Plays a synthesized ambient severe weather cue for the configured duration.
 * Automatically stops any previously playing cue so layers never stack harshly.
 */
export function playAmbientWeatherCue(
  cue: Exclude<AmbientWeatherCue, 'auto' | 'off'>,
  volume: number,
  durationSec: number,
  onEnd?: () => void
): boolean {
  stopAmbientWeatherCue();
  if (volume <= 0) return false;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Autoplay restriction until user gesture
      });
    }

    const dur = clamp(durationSec, 2, 10);
    const peak = Math.max(0.005, (clamp(volume, 0, 100) / 100) * 0.45);
    const now = ctx.currentTime + 0.01;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(peak, now + Math.min(0.45, dur * 0.2));
    master.gain.setValueAtTime(peak, Math.max(now + 0.5, now + dur - 0.85));
    master.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    master.connect(ctx.destination);

    const pinkBuf = createNoiseBuffer(ctx, 2.8, true);

    switch (cue) {
      case 'rain':
        addFilteredLoop(ctx, pinkBuf, master, {
          filterType: 'bandpass',
          frequency: 1350,
          Q: 0.65,
          gain: 0.85,
        });
        addFilteredLoop(ctx, pinkBuf, master, {
          filterType: 'highpass',
          frequency: 2600,
          Q: 0.5,
          gain: 0.22,
          lfoFreq: 0.35,
          lfoDepth: 0.08,
          lfoTarget: 'gain',
        });
        break;
      case 'wind':
        addFilteredLoop(ctx, pinkBuf, master, {
          filterType: 'bandpass',
          frequency: 360,
          Q: 2.4,
          gain: 1.05,
          lfoFreq: 0.28,
          lfoDepth: 220,
          lfoTarget: 'frequency',
        });
        addFilteredLoop(ctx, pinkBuf, master, {
          filterType: 'lowpass',
          frequency: 220,
          Q: 1.0,
          gain: 0.55,
          lfoFreq: 0.18,
          lfoDepth: 0.25,
          lfoTarget: 'gain',
        });
        break;
      case 'thunder':
        addFilteredLoop(ctx, pinkBuf, master, {
          filterType: 'lowpass',
          frequency: 135,
          Q: 1.2,
          gain: 1.5,
          lfoFreq: 0.42,
          lfoDepth: 0.6,
          lfoTarget: 'gain',
        });
        addFilteredLoop(ctx, pinkBuf, master, {
          filterType: 'bandpass',
          frequency: 95,
          Q: 0.8,
          gain: 1.1,
        });
        break;
      case 'coastal':
        addFilteredLoop(ctx, pinkBuf, master, {
          filterType: 'lowpass',
          frequency: 520,
          Q: 0.85,
          gain: 0.95,
          lfoFreq: 0.22,
          lfoDepth: 280,
          lfoTarget: 'frequency',
        });
        addFilteredLoop(ctx, pinkBuf, master, {
          filterType: 'bandpass',
          frequency: 900,
          Q: 0.6,
          gain: 0.35,
          lfoFreq: 0.22,
          lfoDepth: 0.22,
          lfoTarget: 'gain',
        });
        break;
      case 'storm':
      default:
        addFilteredLoop(ctx, pinkBuf, master, {
          filterType: 'bandpass',
          frequency: 1150,
          Q: 0.7,
          gain: 0.62,
        });
        addFilteredLoop(ctx, pinkBuf, master, {
          filterType: 'bandpass',
          frequency: 340,
          Q: 2.0,
          gain: 0.65,
          lfoFreq: 0.32,
          lfoDepth: 190,
          lfoTarget: 'frequency',
        });
        addFilteredLoop(ctx, pinkBuf, master, {
          filterType: 'lowpass',
          frequency: 120,
          Q: 1.1,
          gain: 0.95,
          lfoFreq: 0.38,
          lfoDepth: 0.35,
          lfoTarget: 'gain',
        });
        break;
    }

    activeCtx = ctx;
    activeMasterGain = master;
    activeCuePlaying = cue;
    activeOnEnd = onEnd ?? null;

    activeStopTimer = window.setTimeout(() => {
      stopAmbientWeatherCue();
    }, Math.ceil(dur * 1000) + 120);

    return true;
  } catch {
    activeCtx = null;
    activeMasterGain = null;
    activeCuePlaying = null;
    activeOnEnd = null;
    return false;
  }
}
