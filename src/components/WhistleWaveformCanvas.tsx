import { useEffect, useRef, useState } from 'react';
import {
  getRescueWhistleAnalyser,
  getRescueWhistlePhase,
  WHISTLE_FREQ_A,
  WHISTLE_FREQ_B,
} from '../services/rescueTools.ts';

interface WhistleWaveformCanvasProps {
  active: boolean;
  oledMode: boolean;
}

export default function WhistleWaveformCanvas({ active, oledMode }: WhistleWaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phaseLabel, setPhaseLabel] = useState('LISTENING PAUSE');
  const [levelPct, setLevelPct] = useState(0);
  const [burstIdx, setBurstIdx] = useState<0 | 1 | 2 | 3>(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let pauseTimerId: number | null = null;
    let disposed = false;
    let simPhase = 0;
    let lastLabelUpdate = 0;
    const sampleBuf = new Uint8Array(512);
    const freqBuf = new Uint8Array(512);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(220, Math.round(rect.width));
      const h = Math.max(88, Math.round(rect.height));
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    resize();
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
    resizeObserver?.observe(canvas);
    window.addEventListener('resize', resize);

    const render = (now: number) => {
      if (disposed) return;
      if (document.hidden) {
        pauseTimerId = window.setTimeout(() => {
          pauseTimerId = null;
          if (!disposed) rafId = requestAnimationFrame(render);
        }, 250);
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const w = rect.width || 300;
      const h = rect.height || 92;
      const specHeight = 16;
      const waveBottom = h - specHeight - 4;
      const midY = waveBottom / 2;

      const phase = getRescueWhistlePhase();
      const analyser = getRescueWhistleAnalyser();

      let peak = 0;
      let hasLiveSamples = false;
      if (analyser) {
        const len = Math.min(sampleBuf.length, analyser.frequencyBinCount);
        const view = sampleBuf.subarray(0, len);
        analyser.getByteTimeDomainData(view);
        for (let i = 0; i < len; i++) {
          const deviation = Math.abs(view[i] - 128) / 128;
          if (deviation > peak) peak = deviation;
        }
        hasLiveSamples = peak > 0.015;
        analyser.getByteFrequencyData(freqBuf.subarray(0, len));
      }

      const visualPeak = hasLiveSamples ? Math.min(1, peak * 1.45) : phase.burstActive ? 0.82 : 0.05;

      if (now - lastLabelUpdate > 70) {
        lastLabelUpdate = now;
        setBurstIdx(phase.burstIndex);
        setPhaseLabel(phase.burstActive ? `BURST ${phase.burstIndex} / 3` : 'LISTENING PAUSE');
        setLevelPct(Math.round(visualPeak * 100));
      }

      // Background
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = oledMode ? '#050507' : '#0F172A';
      ctx.fillRect(0, 0, w, h);

      // Subtle calibration gridlines
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      for (let gx = 1; gx < 6; gx++) {
        const x = (w / 6) * gx;
        ctx.beginPath();
        ctx.moveTo(x, 6);
        ctx.lineTo(x, waveBottom - 4);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();

      // Secondary dual-tone harmonic envelope (3480 Hz triangle accent)
      simPhase += reduceMotion ? 0.04 : 0.22;
      const amp = (waveBottom * 0.38) * visualPeak;

      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = phase.burstActive ? 'rgba(245, 158, 11, 0.62)' : 'rgba(16, 185, 129, 0.34)';
      ctx.lineWidth = 1.6;
      const steps = 120;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = t * w;
        const windowFade = Math.sin(t * Math.PI);
        const y =
          midY +
          Math.sin(t * Math.PI * 16 + simPhase * 1.12) * amp * 0.65 * windowFade +
          Math.sin(t * Math.PI * 26 - simPhase * 0.7) * amp * 0.25 * windowFade;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // Primary live waveform trace from AnalyserNode (or synthesized dual-tone carrier fallback)
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = phase.burstActive ? '#EF4444' : '#10B981';
      ctx.shadowColor = phase.burstActive ? 'rgba(220, 38, 38, 0.75)' : 'rgba(16, 185, 129, 0.45)';
      ctx.shadowBlur = phase.burstActive ? 10 : 4;
      ctx.lineWidth = 2.2;

      if (hasLiveSamples && analyser) {
        const len = Math.min(sampleBuf.length, analyser.frequencyBinCount);
        for (let i = 0; i < len; i++) {
          const x = (i / (len - 1)) * w;
          const v = (sampleBuf[i] - 128) / 128;
          const y = midY + v * waveBottom * 0.46;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      } else {
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = t * w;
          const windowFade = Math.sin(t * Math.PI);
          const dual =
            Math.sin(t * Math.PI * 12 + simPhase) * 0.58 +
            Math.sin(t * Math.PI * 14.3 + simPhase * 1.105) * 0.42;
          const y = midY + dual * amp * windowFade;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();

      // Live dual-tone FFT spectrum strip highlighting 3150 Hz + 3480 Hz energy
      const barCount = 28;
      const barGap = 2;
      const barW = Math.max(2, (w - barGap * (barCount - 1)) / barCount);
      for (let b = 0; b < barCount; b++) {
        let energy = 0;
        if (hasLiveSamples && analyser) {
          const binStart = Math.floor((b / barCount) * 140);
          const binEnd = Math.max(binStart + 1, Math.floor(((b + 1) / barCount) * 140));
          let maxBin = 0;
          for (let k = binStart; k < binEnd && k < freqBuf.length; k++) {
            if (freqBuf[k] > maxBin) maxBin = freqBuf[k];
          }
          energy = maxBin / 255;
        } else {
          // Emphasize upper-mid rescue whistle bands cleanly
          const distA = Math.abs(b - 13) / 3.5;
          const distB = Math.abs(b - 16) / 3.5;
          const carrier = Math.max(Math.exp(-distA * distA), Math.exp(-distB * distB));
          energy = phase.burstActive ? Math.max(0.1, carrier * (0.7 + 0.25 * Math.sin(simPhase + b))) : 0.08;
        }
        const bh = Math.max(2, energy * specHeight);
        const isToneBand = b >= 11 && b <= 18;
        ctx.fillStyle = phase.burstActive
          ? isToneBand
            ? '#F59E0B'
            : 'rgba(239, 68, 68, 0.5)'
          : 'rgba(16, 185, 129, 0.35)';
        ctx.fillRect(b * (barW + barGap), h - bh - 2, barW, bh);
      }

      if (!reduceMotion) {
        rafId = requestAnimationFrame(render);
      }
    };

    rafId = requestAnimationFrame(render);
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (pauseTimerId !== null) window.clearTimeout(pauseTimerId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [active, oledMode]);

  if (!active) return null;

  return (
    <div
      className={`mt-3 overflow-hidden rounded-2xl border p-3 ${
        oledMode ? 'border-[#DC2626]/50 bg-[#050507]' : 'border-[#DC2626]/35 bg-[#0F172A]'
      }`}
      aria-live="polite"
      aria-label="Live dual-tone SOS whistle waveform visualizer"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <div className="flex items-center gap-1.5 font-mono font-bold text-white">
          <span
            className={`h-2 w-2 rounded-full ${
              burstIdx > 0 ? 'bg-[#EF4444]' : 'bg-[#10B981]'
            }`}
          />
          <span>{WHISTLE_FREQ_A} Hz + {WHISTLE_FREQ_B} Hz</span>
        </div>
        <div className="flex items-center gap-2 font-mono">
          <span className={burstIdx > 0 ? 'font-bold text-red-400' : 'text-emerald-400'}>
            {phaseLabel}
          </span>
          <span className="text-slate-400">{levelPct}%</span>
        </div>
      </div>

      <canvas
        ref={canvasRef}
        className="block h-[96px] w-full rounded-xl"
      />

      <div className="mt-2 flex items-center gap-1.5">
        {[1, 2, 3].map((slot) => (
          <div
            key={slot}
            className={`h-1.5 flex-1 rounded-full transition-colors ${
              burstIdx === slot ? 'bg-[#EF4444]' : 'bg-slate-700'
            }`}
          />
        ))}
        <span className="ms-1 font-mono text-[9px] uppercase tracking-wider text-slate-400">
          SOS Beacon
        </span>
      </div>
    </div>
  );
}
