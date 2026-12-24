// Zero-asset browser survival tools:
// 1. Web Audio API dual-tone 3.1-3.5 kHz SOS Rescue Whistle (3 short bursts, pause) + AnalyserNode
// 2. Screen Wake Lock manager to keep maps/instructions visible during power outages

let whistleTimer: number | null = null;
let whistleCtx: AudioContext | null = null;
let whistleAnalyser: AnalyserNode | null = null;
let whistleActive = false;
let whistleCycleStartMs = 0;

const CYCLE_DURATION_MS = 2200;

export const WHISTLE_FREQ_A = 3080;
export const WHISTLE_FREQ_B = 3320;

export interface WhistlePhase {
  active: boolean;
  burstIndex: 0 | 1 | 2 | 3; // 1..3 during active burst, 0 during listening pause
  burstActive: boolean;
  cycleProgress: number; // 0..1
}

function playDualToneBurst(
  ctx: AudioContext,
  destination: AudioNode,
  startAt: number,
  duration: number
) {
  const oscA = ctx.createOscillator();
  const oscB = ctx.createOscillator();
  const gain = ctx.createGain();
  oscA.type = 'sine';
  oscB.type = 'triangle';
  oscA.frequency.setValueAtTime(WHISTLE_FREQ_A, startAt);
  oscB.frequency.setValueAtTime(WHISTLE_FREQ_B, startAt);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(0.32, startAt + 0.02);
  gain.gain.setValueAtTime(0.32, startAt + Math.max(0.03, duration - 0.03));
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  oscA.connect(gain);
  oscB.connect(gain);
  gain.connect(destination);

  oscA.start(startAt);
  oscB.start(startAt);
  oscA.stop(startAt + duration + 0.02);
  oscB.stop(startAt + duration + 0.02);
}

function scheduleSosCycle() {
  if (!whistleActive || !whistleCtx) return;
  const target = whistleAnalyser ?? whistleCtx.destination;
  const now = whistleCtx.currentTime + 0.02;
  whistleCycleStartMs = performance.now();
  // 3 penetrating short rescue bursts + clear listening pause
  playDualToneBurst(whistleCtx, target, now, 0.24);
  playDualToneBurst(whistleCtx, target, now + 0.36, 0.24);
  playDualToneBurst(whistleCtx, target, now + 0.72, 0.24);
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([160, 100, 160, 100, 160]);
    } catch {
      // Vibration unsupported or blocked
    }
  }
  whistleTimer = window.setTimeout(scheduleSosCycle, CYCLE_DURATION_MS);
}

export function startRescueWhistle(): boolean {
  if (whistleActive) return true;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Browser may require gesture retry
      });
    }
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.72;
    analyser.connect(ctx.destination);

    whistleCtx = ctx;
    whistleAnalyser = analyser;
    whistleActive = true;
    scheduleSosCycle();
    return true;
  } catch {
    whistleActive = false;
    whistleAnalyser = null;
    return false;
  }
}

export function stopRescueWhistle(): void {
  whistleActive = false;
  if (whistleTimer !== null) {
    window.clearTimeout(whistleTimer);
    whistleTimer = null;
  }
  if (whistleAnalyser) {
    try {
      whistleAnalyser.disconnect();
    } catch {
      // Already disconnected
    }
    whistleAnalyser = null;
  }
  if (whistleCtx) {
    const ctx = whistleCtx;
    whistleCtx = null;
    void ctx.close().catch(() => {
      // Already closed
    });
  }
}

export function isRescueWhistleActive(): boolean {
  return whistleActive;
}

export function getRescueWhistleAnalyser(): AnalyserNode | null {
  return whistleAnalyser;
}

export function getRescueWhistlePhase(): WhistlePhase {
  if (!whistleActive) {
    return { active: false, burstIndex: 0, burstActive: false, cycleProgress: 0 };
  }
  const elapsed = (performance.now() - whistleCycleStartMs) % CYCLE_DURATION_MS;
  const cycleProgress = Math.max(0, Math.min(1, elapsed / CYCLE_DURATION_MS));
  if (elapsed >= 20 && elapsed <= 260) return { active: true, burstIndex: 1, burstActive: true, cycleProgress };
  if (elapsed >= 360 && elapsed <= 600) return { active: true, burstIndex: 2, burstActive: true, cycleProgress };
  if (elapsed >= 720 && elapsed <= 960) return { active: true, burstIndex: 3, burstActive: true, cycleProgress };
  return { active: true, burstIndex: 0, burstActive: false, cycleProgress };
}

// Wake Lock API wrapper
interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
}

let activeWakeLock: WakeLockSentinelLike | null = null;

export function isWakeLockSupported(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

export async function requestScreenWakeLock(onRelease?: () => void): Promise<boolean> {
  if (!isWakeLockSupported()) return false;
  try {
    const nav = navigator as Navigator & {
      wakeLock: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    activeWakeLock = await nav.wakeLock.request('screen');
    activeWakeLock.addEventListener?.('release', () => {
      activeWakeLock = null;
      onRelease?.();
    });
    return true;
  } catch {
    activeWakeLock = null;
    return false;
  }
}

export async function releaseScreenWakeLock(): Promise<void> {
  if (!activeWakeLock) return;
  try {
    await activeWakeLock.release();
  } catch {
    // Already released
  } finally {
    activeWakeLock = null;
  }
}
