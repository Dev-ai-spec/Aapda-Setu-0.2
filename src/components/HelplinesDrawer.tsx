import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, PhoneCall, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import {
  isWakeLockSupported,
  releaseScreenWakeLock,
  requestScreenWakeLock,
  startRescueWhistle,
  stopRescueWhistle,
} from '../services/rescueTools.ts';
import WhistleWaveformCanvas from './WhistleWaveformCanvas.tsx';
import { copyTextVerified } from '../lib/clipboard.ts';

interface HelplinesDrawerProps {
  open: boolean;
  onClose: () => void;
  oledMode: boolean;
  onAnnounce: (msg: string) => void;
}

const CIVIC_SPRING = { type: 'spring' as const, stiffness: 260, damping: 28 };

export const INDIA_HELPLINES = [
  { number: '112', label: 'National Emergency', note: 'Single pan-India number for police, fire, ambulance & rescue', badge: '24/7 FREE' },
  { number: '1070', label: 'State Disaster Helpline', note: 'State emergency operations, floods, cyclones & advisories', badge: 'NDMA' },
  { number: '1077', label: 'District Helpline', note: 'Local relief shelters, boats, food & evacuation support', badge: 'LOCAL' },
  { number: '108', label: 'Ambulance & Medical', note: 'Free emergency medical transport and trauma care', badge: 'MEDICAL' },
  { number: '101', label: 'Fire & Rescue', note: 'Fire hazards, collapsed buildings & urgent extrication', badge: 'RESCUE' },
  { number: '1098', label: 'Child Helpline', note: 'Emergency shelter, safety & protection for children', badge: 'CARE' },
] as const;

export default function HelplinesDrawer({
  open,
  onClose,
  oledMode,
  onAnnounce,
}: HelplinesDrawerProps) {
  const { t } = useLanguage();
  const [copiedNum, setCopiedNum] = useState<string | null>(null);
  const [whistleOn, setWhistleOn] = useState(false);
  const [wakeLockOn, setWakeLockOn] = useState(false);

  useEffect(() => {
    return () => {
      stopRescueWhistle();
      void releaseScreenWakeLock();
    };
  }, []);

  const toggleWhistle = () => {
    if (whistleOn) {
      stopRescueWhistle();
      setWhistleOn(false);
      onAnnounce('SOS whistle stopped');
    } else {
      const ok = startRescueWhistle();
      setWhistleOn(ok);
      onAnnounce(ok ? 'SOS 3.2 kHz dual-tone whistle active' : 'Audio blocked by browser');
    }
  };

  const toggleWakeLock = async () => {
    if (wakeLockOn) {
      await releaseScreenWakeLock();
      setWakeLockOn(false);
      onAnnounce('Screen wake lock released');
      return;
    }
    if (!isWakeLockSupported()) {
      onAnnounce('Screen wake lock is not supported in this browser');
      return;
    }
    const ok = await requestScreenWakeLock(() => setWakeLockOn(false));
    setWakeLockOn(ok);
    onAnnounce(ok ? 'Screen will stay awake during emergency' : 'Unable to lock screen awake');
  };

  const handleCopy = async (num: string, label: string) => {
    const ok = await copyTextVerified(num);
    if (!ok) {
      onAnnounce(`Could not copy ${label}. Please dial or write down ${num}.`);
      return;
    }
    setCopiedNum(num);
    onAnnounce(`${t('helplines.copied')} ${label} (${num})`);
    window.setTimeout(() => setCopiedNum((c) => (c === num ? null : c)), 2200);
  };

  const surface = oledMode
    ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]'
    : 'border-[#E5E7EB] bg-white text-[#0F172A] civic-shadow-lg';
  const muted = oledMode ? 'text-[#8E8E93]' : 'text-[#475569]';
  const divider = oledMode ? 'border-[#1E1E22]' : 'border-[#E5E7EB]';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className={`fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4 ${
            oledMode ? 'bg-black/85' : 'bg-slate-900/40 backdrop-blur-sm'
          }`}
          role="dialog"
          aria-modal="true"
          aria-label={t('helplines.drawerTitle')}
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 20, opacity: 0, scale: 0.985 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 14, opacity: 0, scale: 0.985 }}
            transition={CIVIC_SPRING}
            onClick={(e) => e.stopPropagation()}
            className={`flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border sm:rounded-3xl ${surface}`}
          >
            <div className="h-1 shrink-0 bg-gradient-to-r from-[#DC2626] via-[#2563EB] to-[#0F766E]" />

            <div className={`flex items-start justify-between gap-3 border-b px-5 py-4 ${divider}`}>
              <div>
                <span
                  className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    oledMode ? 'bg-blue-500/20 text-blue-300' : 'bg-[#EFF6FF] text-[#2563EB]'
                  }`}
                >
                  {t('helplines.badge')}
                </span>
                <h2 className="mt-1.5 text-lg font-bold leading-snug tracking-tight">{t('helplines.drawerTitle')}</h2>
                <p className={`text-xs ${muted}`}>{t('helplines.subtitle')}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors focus-visible:ring-2 ${
                  oledMode
                    ? 'border-[#1E1E22] text-[#8E8E93] hover:text-white focus-visible:ring-white'
                    : 'border-[#E5E7EB] text-[#475569] hover:bg-[#F4F6F8] hover:text-[#0F172A] focus-visible:ring-[#0F766E]'
                }`}
                aria-label={t('a11y.closeDialog')}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {INDIA_HELPLINES.map((line) => {
                const isPrimary = line.number === '112';
                const copied = copiedNum === line.number;
                const localizedLabel = t(`hl.${line.number}.label` as const);
                const localizedNote = t(`hl.${line.number}.note` as const);
                const localizedBadge = t(`hl.${line.number}.badge` as const);
                return (
                  <div
                    key={line.number}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
                      isPrimary
                        ? oledMode
                          ? 'border-[#DC2626]/60 bg-black'
                          : 'border-red-200 bg-red-50/40'
                        : oledMode
                          ? 'border-[#1E1E22] bg-black'
                          : 'border-[#E5E7EB] bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xl font-extrabold" dir="ltr">{line.number}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                            isPrimary
                              ? oledMode
                                ? 'bg-[#DC2626]/20 text-red-400'
                                : 'bg-red-100 text-[#DC2626]'
                              : oledMode
                                ? 'bg-[#1E1E22] text-[#F5F5F7]'
                                : 'bg-[#EFF6FF] text-[#2563EB]'
                          }`}
                        >
                          {localizedBadge}
                        </span>
                      </div>
                      <div className="mt-0.5 text-sm font-bold leading-snug">{localizedLabel}</div>
                      <div className={`mt-0.5 text-[11px] leading-snug ${muted}`}>{localizedNote}</div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopy(line.number, localizedLabel)}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:ring-2 ${
                          oledMode
                            ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7] hover:border-white focus-visible:ring-white'
                            : 'border-[#E5E7EB] bg-white text-[#0F172A] hover:border-[#0F766E] focus-visible:ring-[#0F766E]'
                        }`}
                        aria-label={`${t('helplines.copy')} ${localizedLabel} ${line.number}`}
                      >
                        {copied ? <Check className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                        {copied ? t('helplines.copied') : t('helplines.copy')}
                      </button>

                      <a
                        href={`tel:${line.number}`}
                        className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-full px-4 text-xs font-bold text-white transition-colors focus-visible:ring-2 ${
                          isPrimary
                            ? 'bg-[#DC2626] hover:bg-[#B91C1C] focus-visible:ring-[#DC2626]'
                            : 'bg-[#0F766E] hover:bg-[#0D625C] focus-visible:ring-[#0F766E]'
                        }`}
                      >
                        <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('shelters.call')}
                      </a>
                    </div>
                  </div>
                );
              })}

              {/* Zero-Asset Survival Tools */}
              <div className={`mt-3 rounded-2xl border p-4 ${oledMode ? 'border-[#1F1F1F] bg-black' : 'border-[#E5E7EB] bg-[#F4F6F8]'}`}>
                <div className="text-xs font-bold">Rescue Tools (Works Offline)</div>
                <p className={`mt-0.5 text-[11px] ${muted}`}>
                  Audio beacon &amp; screen lock built right into your browser—zero downloads needed.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={whistleOn}
                    onClick={toggleWhistle}
                    className={`min-h-[44px] rounded-full px-3 text-xs font-bold transition-colors ${
                      whistleOn
                        ? 'bg-[#DC2626] text-white'
                        : oledMode
                          ? 'border border-[#1F1F1F] bg-[#0A0A0A] text-white hover:border-[#F59E0B]'
                          : 'border border-[#E5E7EB] bg-white text-[#0F172A] hover:border-[#DC2626]'
                    }`}
                  >
                    {whistleOn ? 'Stop Whistle' : 'SOS Whistle (3.2 kHz)'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={wakeLockOn}
                    onClick={() => void toggleWakeLock()}
                    className={`min-h-[44px] rounded-full px-3 text-xs font-bold transition-colors ${
                      wakeLockOn
                        ? 'bg-[#0F766E] text-white'
                        : oledMode
                          ? 'border border-[#1F1F1F] bg-[#0A0A0A] text-white hover:border-[#10B981]'
                          : 'border border-[#E5E7EB] bg-white text-[#0F172A] hover:border-[#0F766E]'
                    }`}
                  >
                    {wakeLockOn ? 'Screen Kept On' : 'Keep Screen On'}
                  </button>
                </div>
                <WhistleWaveformCanvas active={whistleOn} oledMode={oledMode} />
              </div>

              <p className={`px-1 pt-1 text-center text-[11px] leading-relaxed ${muted}`}>
                Aapada Setu is a free public companion tool and does not replace calling <strong>112</strong>.
              </p>
              <div className={`mt-2 space-y-0.5 rounded-xl border px-3 py-2 text-[11px] leading-snug ${oledMode ? 'border-[#1F1F1F] bg-black text-[#A1A1AA]' : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#334155]'}`}>
                <div><strong className={oledMode ? 'text-white' : 'text-[#0F172A]'}>Team:</strong> Team Legends</div>
                <div><strong className={oledMode ? 'text-white' : 'text-[#0F172A]'}>Co-Founders:</strong> Mahaddev, Aswith, Vignesh &amp; Co-Founders</div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
