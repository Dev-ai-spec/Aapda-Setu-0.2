export type AlertSeverityLevel = 'Red' | 'Orange' | 'Yellow' | 'Safe';

export type AlertToneStyle = 'siren' | 'double' | 'chime' | 'horn' | 'sos';

export interface SeverityAudioProfile {
  enabled: boolean;
  tone: AlertToneStyle;
  volume: number; // 0..100
  pitchHz: number; // 240..1200
  vibrate: boolean;
}

export type AlertAudioSettings = Record<AlertSeverityLevel, SeverityAudioProfile>;

export const ALERT_AUDIO_STORAGE_KEY = 'aapada_setu_alert_audio_v1';

export const TONE_STYLE_LABELS: Record<AlertToneStyle, string> = {
  siren: 'Siren Sweep',
  double: 'Twin Pulse',
  chime: 'Soft Chime',
  horn: 'Low Horn',
  sos: 'Morse SOS',
};

export const SEVERITY_META: Record<
  AlertSeverityLevel,
  { label: string; hint: string; vibratePattern: number[] }
> = {
  Red: {
    label: 'Red · Critical',
    hint: 'Immediate danger, cyclones, flash floods, SOS',
    vibratePattern: [220, 90, 220, 90, 320],
  },
  Orange: {
    label: 'Orange · High Watch',
    hint: 'Severe weather watch & preparedness warnings',
    vibratePattern: [160, 80, 160],
  },
  Yellow: {
    label: 'Yellow · Advisory',
    hint: 'Moderate rain, localized updates & forecasts',
    vibratePattern: [110],
  },
  Safe: {
    label: 'System · All-Clear',
    hint: 'Confirmation tones & all-clear signals',
    vibratePattern: [60, 60, 60],
  },
};

export const DEFAULT_AUDIO_SETTINGS: AlertAudioSettings = {
  Red: { enabled: true, tone: 'siren', volume: 78, pitchHz: 840, vibrate: true },
  Orange: { enabled: true, tone: 'double', volume: 58, pitchHz: 620, vibrate: true },
  Yellow: { enabled: true, tone: 'chime', volume: 42, pitchHz: 500, vibrate: false },
  Safe: { enabled: true, tone: 'chime', volume: 34, pitchHz: 660, vibrate: false },
};

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function isValidTone(value: unknown): value is AlertToneStyle {
  return value === 'siren' || value === 'double' || value === 'chime' || value === 'horn' || value === 'sos';
}

export function loadAlertAudioSettings(): AlertAudioSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_AUDIO_SETTINGS };
  try {
    const raw = window.localStorage.getItem(ALERT_AUDIO_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Record<AlertSeverityLevel, Partial<SeverityAudioProfile>>>;
    const levels: AlertSeverityLevel[] = ['Red', 'Orange', 'Yellow', 'Safe'];
    const result = {} as AlertAudioSettings;
    for (const lvl of levels) {
      const def = DEFAULT_AUDIO_SETTINGS[lvl];
      const saved = parsed[lvl];
      result[lvl] = {
        enabled: typeof saved?.enabled === 'boolean' ? saved.enabled : def.enabled,
        tone: isValidTone(saved?.tone) ? saved.tone : def.tone,
        volume: typeof saved?.volume === 'number' ? clamp(Math.round(saved.volume), 0, 100) : def.volume,
        pitchHz: typeof saved?.pitchHz === 'number' ? clamp(Math.round(saved.pitchHz), 240, 1200) : def.pitchHz,
        vibrate: typeof saved?.vibrate === 'boolean' ? saved.vibrate : def.vibrate,
      };
    }
    return result;
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

export function saveAlertAudioSettings(settings: AlertAudioSettings): void {
  try {
    window.localStorage.setItem(ALERT_AUDIO_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable (private mode or quota full)
  }
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startAt: number,
  duration: number,
  peakGain: number,
  wave: OscillatorType,
  endFreq?: number
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, startAt);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(120, endFreq), startAt + duration);
  }
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peakGain), startAt + Math.min(0.025, duration * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.02);
}

/**
 * Plays a synthesized hazard alert tone tailored to the configured severity profile.
 * Safe in browsers with autoplay restrictions or missing Web Audio support.
 */
export function playSeverityAlertAudio(
  level: AlertSeverityLevel,
  profile: SeverityAudioProfile,
  forcePreview = false
): void {
  if (!forcePreview && !profile.enabled) return;
  if (profile.volume <= 0 && !forcePreview) return;

  if (profile.vibrate && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(SEVERITY_META[level].vibratePattern);
    } catch {
      // Vibration blocked or unsupported
    }
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime + 0.01;
    const peak = Math.max(0.02, (profile.volume / 100) * 0.22);
    const f = clamp(profile.pitchHz, 240, 1200);
    let endAt = now + 0.5;

    switch (profile.tone) {
      case 'siren':
        scheduleTone(ctx, f * 0.72, now, 0.26, peak, 'sawtooth', f * 1.18);
        scheduleTone(ctx, f * 1.18, now + 0.27, 0.28, peak, 'sawtooth', f * 0.72);
        endAt = now + 0.6;
        break;
      case 'double':
        scheduleTone(ctx, f, now, 0.14, peak, 'triangle', f * 0.92);
        scheduleTone(ctx, f * 1.08, now + 0.2, 0.18, peak, 'triangle', f * 0.85);
        endAt = now + 0.44;
        break;
      case 'horn':
        scheduleTone(ctx, Math.max(180, f * 0.52), now, 0.48, peak * 1.05, 'square', Math.max(150, f * 0.46));
        endAt = now + 0.54;
        break;
      case 'sos': {
        // Short · · ·  — — —  · · · cadence scaled down for quick alert delivery
        let cursor = now;
        const unit = 0.065;
        const pattern = [1, 1, 1, 2.6, 2.6, 2.6, 1, 1, 1];
        for (const mult of pattern) {
          scheduleTone(ctx, f, cursor, unit * mult, peak * 0.95, 'sine');
          cursor += unit * mult + 0.055;
        }
        endAt = cursor + 0.05;
        break;
      }
      case 'chime':
      default:
        scheduleTone(ctx, f, now, 0.22, peak * 0.85, 'sine', f * 0.82);
        scheduleTone(ctx, f * 1.25, now + 0.1, 0.26, peak * 0.65, 'sine', f * 1.02);
        endAt = now + 0.42;
        break;
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {
        // Ignore close failure if already closed
      });
    }, Math.ceil((endAt - now) * 1000) + 120);
  } catch {
    // Web Audio blocked until user gesture
  }
}
