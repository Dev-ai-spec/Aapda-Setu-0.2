import { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileText, Share2, ShieldCheck, Smartphone, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';

interface InstallModalProps {
  open: boolean;
  onClose: () => void;
  oledMode: boolean;
  canPromptInstall: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstallPWA: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  onAnnounce: (msg: string) => void;
}

export default function InstallModal({
  open,
  onClose,
  oledMode,
  canPromptInstall,
  isInstalled,
  isIOS,
  onInstallPWA,
  onAnnounce,
}: InstallModalProps) {
  const { t } = useLanguage();
  const [apkAvailable, setApkAvailable] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch('/downloads/aapada-setu.apk', { method: 'HEAD' })
      .then((res) => {
        if (active) setApkAvailable(res.ok);
      })
      .catch(() => {
        if (active) setApkAvailable(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const downloadOfflineGuide = () => {
    const content = [
      'AAPADA SETU — FREE OFFLINE EMERGENCY GUIDE',
      '==========================================',
      '',
      'VERIFIED 24/7 TOLL-FREE HELPLINES (India):',
      '- National Emergency (All-in-One): 112',
      '- State Disaster Relief (NDMA):    1070',
      '- District Control Room:           1077',
      '- Ambulance & Medical Care:        108',
      '- Fire & Rescue:                   101',
      '- Child Helpline:                  1098',
      '',
      'HOW TO INSTALL ON YOUR PHONE (FREE, NO LOGIN):',
      '1. Android (Chrome): Open menu (3 dots) -> "Install app" or "Add to Home screen".',
      '2. iPhone/iPad (Safari): Tap Share -> "Add to Home Screen".',
      '',
      'OFFLINE RESILIENCE:',
      '- Your SOS tickets save locally inside your browser and sync automatically once signal returns.',
      '- All 13 Indian languages include built-in offline emergency phrases.',
      '',
      'Stay calm and stay safe.',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aapada-setu-offline-info.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onAnnounce('Downloaded offline emergency guide');
  };

  const surface = oledMode
    ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]'
    : 'border-[#E5E7EB] bg-white text-[#0F172A] civic-shadow-lg';
  const well = oledMode
    ? 'border-[#1E1E22] bg-black text-[#F5F5F7]'
    : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F172A]';
  const muted = oledMode ? 'text-[#8E8E93]' : 'text-[#475569]';
  const divider = oledMode ? 'border-[#1E1E22]' : 'border-[#E5E7EB]';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4 ${
        oledMode ? 'bg-black/85' : 'bg-slate-900/45 backdrop-blur-sm'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={t('install.title')}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`animate-soft-up w-full max-w-md rounded-t-3xl border p-5 sm:rounded-3xl sm:p-6 ${surface}`}
      >
        <div
          className="-mx-5 -mt-5 mb-4 h-1 rounded-t-3xl bg-gradient-to-r from-[#0F766E] via-[#14B8A6] to-[#F59E0B] sm:-mx-6 sm:-mt-6"
          aria-hidden="true"
        />

        <div className={`flex items-start justify-between gap-3 border-b pb-4 ${divider}`}>
          <div>
            <span
              className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                oledMode ? 'bg-[#10B981]/20 text-[#10B981]' : 'bg-[#E6F4F1] text-[#065F46]'
              }`}
            >
              {t('install.pwaReady')}
            </span>
            <h2 className="mt-2 text-xl font-bold leading-snug tracking-tight">{t('install.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border transition-colors ${
              oledMode
                ? 'border-[#1E1E22] text-[#8E8E93] hover:text-white'
                : 'border-[#E5E7EB] text-[#475569] hover:bg-[#F4F6F8] hover:text-[#0F172A]'
            }`}
            aria-label={t('a11y.closeDialog')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-3.5">
          {/* Option 1: Install as PWA */}
          <div className={`rounded-2xl border p-4 ${well}`}>
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Smartphone className={`h-4 w-4 ${oledMode ? 'text-[#10B981]' : 'text-[#0F766E]'}`} />
              Add to Home Screen (Instant)
            </div>
            <p className={`mt-1.5 text-xs leading-relaxed ${muted}`}>
              {t('install.subtitle')}
            </p>

            {isInstalled ? (
              <div
                className={`mt-3 flex min-h-[46px] items-center justify-center gap-2 rounded-full border text-xs font-semibold ${
                  oledMode
                    ? 'border-[#10B981]/50 text-[#10B981]'
                    : 'border-emerald-200 bg-[#E6F4F1] text-[#065F46]'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {t('install.installed')}
              </div>
            ) : isIOS ? (
              <div
                className={`mt-3 space-y-1.5 rounded-xl border p-3 text-xs ${
                  oledMode ? 'border-[#1E1E22] bg-[#0B0B0D]' : 'border-[#E5E7EB] bg-white'
                }`}
              >
                <div className={`flex items-center gap-2 font-semibold ${oledMode ? 'text-[#10B981]' : 'text-[#0F766E]'}`}>
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('install.iosTitle')}
                </div>
                <ol className={`list-decimal space-y-1 ps-4 ${muted}`}>
                  <li>{t('install.iosStep1')}</li>
                  <li>{t('install.iosStep2')}</li>
                </ol>
              </div>
            ) : canPromptInstall ? (
              <button
                type="button"
                onClick={() => void onInstallPWA()}
                className={`mt-3 min-h-[48px] w-full rounded-full text-sm font-semibold transition-colors ${
                  oledMode ? 'bg-[#10B981] text-black hover:bg-emerald-400' : 'bg-[#0F766E] text-white hover:bg-[#0D625C]'
                }`}
              >
                {t('install.btn')}
              </button>
            ) : (
              <div
                className={`mt-3 rounded-xl border p-3 text-xs ${
                  oledMode ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#8E8E93]' : 'border-[#E5E7EB] bg-white text-[#475569]'
                }`}
              >
                Open your browser menu (<strong className={oledMode ? 'text-white' : 'text-[#0F172A]'}>⋮</strong>) and tap{' '}
                <strong className={oledMode ? 'text-white' : 'text-[#0F172A]'}>Install app</strong> or{' '}
                <strong className={oledMode ? 'text-white' : 'text-[#0F172A]'}>Add to Home screen</strong>.
              </div>
            )}
          </div>

          {/* Option 2: Zero-404 Android APK or Offline Emergency Info Guide */}
          <div className={`rounded-2xl border p-4 ${well}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <Download className="h-4 w-4 text-[#EA580C]" />
                {apkAvailable ? 'Download Android APK' : 'Offline Pocket Guide'}
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${oledMode ? 'bg-[#10B981]/20 text-[#10B981]' : 'bg-[#E6F4F1] text-[#065F46]'}`}>
                PWA Ready
              </span>
            </div>

            <div className={`mt-1.5 flex items-start gap-1.5 text-[11px] ${muted}`}>
              <ShieldCheck className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${oledMode ? 'text-[#10B981]' : 'text-[#0F766E]'}`} />
              <span>
                {apkAvailable
                  ? 'Signed free public Android package ready for direct install.'
                  : 'Standalone APK binary is optional in web preview — install as a PWA above or save the offline emergency guide below.'}
              </span>
            </div>

            {apkAvailable ? (
              <a
                href="/downloads/aapada-setu.apk"
                download="aapada-setu.apk"
                className={`mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full border text-xs font-semibold transition-colors ${
                  oledMode
                    ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7] hover:border-[#EA580C]'
                    : 'border-[#E5E7EB] bg-white text-[#0F172A] hover:border-[#EA580C] hover:text-[#EA580C]'
                }`}
              >
                <Download className="h-4 w-4 text-[#EA580C]" />
                Download Android APK (Free)
              </a>
            ) : (
              <button
                type="button"
                onClick={downloadOfflineGuide}
                className={`mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full border text-xs font-semibold transition-colors ${
                  oledMode
                    ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7] hover:border-[#10B981]'
                    : 'border-[#E5E7EB] bg-white text-[#0F172A] hover:border-[#0F766E] hover:text-[#0F766E]'
                }`}
              >
                <FileText className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                {t('install.offlineGuide')} (.txt)
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
