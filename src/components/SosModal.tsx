import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Droplets,
  HeartPulse,
  LifeBuoy,
  LocateFixed,
  MessageSquareWarning,
  Mic,
  MicOff,
  Mountain,
  PhoneCall,
  Share2,
  Trash2,
  Utensils,
  WifiOff,
  X,
} from 'lucide-react';
import type { UserLocation } from '../hooks/useUserLocation.ts';
import type { SafeRouteResponse } from '../types.ts';
import type { SosTicket } from '../lib/sosTickets.ts';
import {
  buildImSafeMessage,
  buildSmsSosBody,
  buildSmsSosUri,
  encodePlusCode,
  loadTrustedContacts,
  saveTrustedContacts,
} from '../lib/emergencyUtils.ts';
import { formatRelativeAge } from '../lib/validators.ts';
import { detectEmergencyIntent, getLangMeta, translateText } from '../services/translator.ts';
import { getSpeechRecognitionCtor, mapSpeechError, type SpeechRecognitionLike } from '../services/speech.ts';
import { useLanguage } from '../context/LanguageContext.tsx';
import { copyTextVerified } from '../lib/clipboard.ts';

export interface SosSubmitPayload {
  emergencyType: string;
  peopleLabel: string;
  peopleCount: number;
  note: string;
  lat: number;
  lon: number;
  stateName?: string;
}

export interface SosSubmitResult {
  id: string;
  offline: boolean;
  shelterName?: string;
}

interface SosModalProps {
  open: boolean;
  onClose: () => void;
  oledMode: boolean;
  langCode: string;
  prefillNote?: string;
  prefillStateName?: string;
  userLocation: UserLocation | null;
  sosPin: { lat: number; lon: number } | null;
  locationError: string | null;
  isOnline: boolean;
  safeRoute: SafeRouteResponse | null;
  tickets: SosTicket[];
  onMarkTicketSafe: (id: string) => void;
  onDeleteTicket: (id: string) => void;
  onRequestLocation: () => void;
  onPickOnMap: () => void;
  onSubmit: (payload: SosSubmitPayload) => Promise<SosSubmitResult>;
  onAnnounce: (msg: string, assertive?: boolean) => void;
}

const REASON_CHIPS = [
  { id: 'Flood', label: 'Flood', icon: Droplets },
  { id: 'Medical', label: 'Medical', icon: HeartPulse },
  { id: 'Landslide', label: 'Landslide', icon: Mountain },
  { id: 'Food / Water', label: 'Food / Water', icon: Utensils },
  { id: 'Trapped', label: 'Trapped', icon: LifeBuoy },
] as const;

const PEOPLE_OPTIONS = [
  { label: '1', count: 1 },
  { label: '2–4', count: 3 },
  { label: '5+', count: 6 },
] as const;

export default function SosModal({
  open,
  onClose,
  oledMode,
  langCode,
  prefillNote,
  prefillStateName,
  userLocation,
  sosPin,
  locationError,
  isOnline,
  safeRoute,
  tickets,
  onMarkTicketSafe,
  onDeleteTicket,
  onRequestLocation,
  onPickOnMap,
  onSubmit,
  onAnnounce,
}: SosModalProps) {
  const { t } = useLanguage();
  const [emergencyType, setEmergencyType] = useState<string>('Flood');
  const [peopleIdx, setPeopleIdx] = useState<number>(0);
  const [note, setNote] = useState('');
  const [urgentDetected, setUrgentDetected] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceMsg, setVoiceMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SosSubmitResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedGps, setCopiedGps] = useState(false);
  const [familyPhone, setFamilyPhone] = useState<string>(() => loadTrustedContacts()[0]?.phone ?? '');
  const [showTracker, setShowTracker] = useState(false);

  const recRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    if (!open) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    if (prefillNote) {
      setNote(prefillNote);
      const intent = detectEmergencyIntent(prefillNote);
      setEmergencyType(intent.category);
      setUrgentDetected(intent.urgent);
    }
  }, [open, prefillNote]);

  useEffect(() => () => recRef.current?.stop(), []);

  if (!open) return null;

  const activeCoords =
    sosPin || (userLocation ? { lat: userLocation.lat, lon: userLocation.lon } : null);

  const handleClose = () => {
    setResult(null);
    setError(null);
    setVoiceMsg(null);
    recRef.current?.stop();
    setListening(false);
    onClose();
  };

  const handleCopyTicket = async (id: string) => {
    const ok = await copyTextVerified(id);
    if (!ok) {
      onAnnounce(`Could not copy ticket ID. Please note down ${id}.`);
      return;
    }
    setCopiedId(id);
    onAnnounce(`Copied ticket ID ${id}`);
    window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 2000);
  };

  const plusCode = activeCoords ? encodePlusCode(activeCoords.lat, activeCoords.lon) : null;
  const peopleLabel = PEOPLE_OPTIONS[peopleIdx]?.label ?? '1';
  const smsBody = buildSmsSosBody({
    emergencyType,
    peopleLabel,
    lat: activeCoords?.lat ?? null,
    lon: activeCoords?.lon ?? null,
    accuracy: !sosPin ? userLocation?.accuracy : undefined,
    stateName: prefillStateName,
    note,
  });
  const sms112Href = buildSmsSosUri('112', smsBody);
  const cleanFamily = familyPhone.replace(/[^+\d]/g, '');
  const smsFamilyHref = cleanFamily.length >= 6 ? buildSmsSosUri(cleanFamily, smsBody) : null;
  const imSafeMsg = buildImSafeMessage({
    lat: activeCoords?.lat ?? null,
    lon: activeCoords?.lon ?? null,
    stateName: prefillStateName,
  });

  const handleCopyGps = async () => {
    if (!activeCoords || !plusCode) return;
    const text = `${activeCoords.lat.toFixed(4)}°N, ${activeCoords.lon.toFixed(4)}°E | Plus Code: ${plusCode}`;
    const ok = await copyTextVerified(text);
    if (!ok) {
      onAnnounce('Could not copy coordinates. Please write them down.');
      return;
    }
    setCopiedGps(true);
    onAnnounce('Copied GPS coordinates and offline Plus Code');
    window.setTimeout(() => setCopiedGps(false), 2000);
  };

  const handleShareSafe = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'I am Safe — Aapada Setu', text: imSafeMsg });
        onAnnounce('Shared "I am Safe" check-in message');
        return;
      } catch {
        // User cancelled or share unsupported; fall back to copy
      }
    }
    const ok = await copyTextVerified(imSafeMsg);
    onAnnounce(
      ok
        ? 'Copied "I am Safe" check-in message'
        : 'Could not copy message automatically. Use SMS instead.'
    );
  };

  const handleVoiceSos = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceMsg('Voice input unavailable in this browser. Please type a short landmark below.');
      return;
    }
    try {
      const meta = getLangMeta(langCode);
      const rec = new Ctor();
      rec.lang = meta.bcp47;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onresult = (ev) => {
        let finalStr = '';
        let interimStr = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const t = ev.results[i][0]?.transcript ?? '';
          if (ev.results[i].isFinal) finalStr += t;
          else interimStr += t;
        }
        const spoken = (finalStr || interimStr).trim();
        if (!spoken) return;

        const intent = detectEmergencyIntent(spoken);
        setEmergencyType(intent.category);
        setUrgentDetected(intent.urgent);
        setNote(spoken);

        if (finalStr) {
          onAnnounce(`Detected ${intent.category} emergency`, intent.urgent);
          if (langCode !== 'en') {
            void translateText(spoken, langCode, 'en').then((tx) => {
              if (tx.text && tx.text !== spoken) {
                setNote(`${spoken} [EN: ${tx.text}]`);
                const enIntent = detectEmergencyIntent(tx.text);
                if (enIntent.urgent) setUrgentDetected(true);
                setEmergencyType(enIntent.category);
              }
            });
          }
        }
      };
      rec.onerror = (ev) => {
        setListening(false);
        setVoiceMsg(mapSpeechError(ev.error));
      };
      rec.onend = () => setListening(false);
      recRef.current = rec;
      setVoiceMsg(null);
      setListening(true);
      onAnnounce(`Listening in ${meta.name} for your emergency`);
      rec.start();
    } catch {
      setListening(false);
      setVoiceMsg('Unable to start microphone.');
    }
  };

  const handleSend = async () => {
    if (!activeCoords) {
      const msg = 'Location needed first. Tap Detect Location or choose a state on the map.';
      setError(msg);
      onAnnounce(msg, true);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const choice = PEOPLE_OPTIONS[peopleIdx];
      const res = await onSubmit({
        emergencyType,
        peopleLabel: choice.label,
        peopleCount: choice.count,
        note: note.trim(),
        lat: activeCoords.lat,
        lon: activeCoords.lon,
        stateName: prefillStateName,
      });
      setResult(res);
      setNote('');
      onAnnounce(
        res.offline
          ? `Saved offline as ticket ${res.id}`
          : `Help request ${res.id} sent successfully`,
        true
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send help request.';
      setError(msg);
      onAnnounce(msg, true);
    } finally {
      setSubmitting(false);
    }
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
      aria-label="Request emergency help"
      onClick={handleClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`animate-soft-up max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl border p-5 sm:rounded-3xl sm:p-6 ${surface}`}
      >
        <div
          className="-mx-5 -mt-5 mb-4 h-1 rounded-t-3xl bg-gradient-to-r from-[#DC2626] via-[#EA580C] to-[#F59E0B] sm:-mx-6 sm:-mt-6"
          aria-hidden="true"
        />

        <div className={`flex items-start justify-between gap-3 border-b pb-4 ${divider}`}>
          <div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                oledMode ? 'bg-[#DC2626]/20 text-red-400' : 'bg-red-50 text-[#DC2626]'
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#DC2626] animate-civic-pulse" />
              {t('hero.badge')}
            </span>
            <h2 className="mt-2 text-xl font-bold leading-snug tracking-tight">{t('sos.title')}</h2>
            <p className={`mt-0.5 text-xs ${muted}`}>
              {prefillStateName
                ? `${prefillStateName} • ${t('sos.subtitle')}`
                : t('sos.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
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

        {/* Toggle between Request Form and My Active Requests */}
        {tickets.length > 0 && !result && (
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              aria-pressed={!showTracker}
              onClick={() => setShowTracker(false)}
              className={`flex-1 min-h-[44px] rounded-full text-xs font-bold transition-colors ${
                !showTracker
                  ? oledMode
                    ? 'bg-white text-black'
                    : 'bg-[#0F172A] text-white'
                  : well
              }`}
            >
              {t('sos.title')}
            </button>
            <button
              type="button"
              aria-pressed={showTracker}
              onClick={() => setShowTracker(true)}
              className={`flex-1 min-h-[44px] rounded-full text-xs font-bold transition-colors ${
                showTracker
                  ? oledMode
                    ? 'bg-[#10B981] text-black'
                    : 'bg-[#0F766E] text-white'
                  : well
              }`}
            >
              {t('sos.activeRequests')} ({tickets.length})
            </button>
          </div>
        )}

        {showTracker ? (
          <div className="mt-4 space-y-2.5">
            {tickets.map((tkt) => (
              <div
                key={tkt.id}
                className={`rounded-2xl border p-3.5 ${well}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold">{tkt.id}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      tkt.status === 'safe'
                        ? oledMode
                          ? 'bg-[#10B981]/20 text-[#10B981]'
                          : 'bg-[#E6F4F1] text-[#065F46]'
                        : tkt.status === 'offline-pending'
                          ? oledMode
                            ? 'bg-[#F59E0B]/20 text-[#F59E0B]'
                            : 'bg-[#FFF7ED] text-[#C2410C]'
                          : oledMode
                            ? 'bg-[#DC2626]/20 text-red-400'
                            : 'bg-red-50 text-[#DC2626]'
                    }`}
                  >
                    {tkt.status === 'safe'
                      ? t('sos.markSafe')
                      : tkt.status === 'offline-pending'
                        ? t('sos.offlineNote')
                        : 'Live'}
                  </span>
                </div>
                <div className="mt-1.5 text-xs font-semibold">
                  {tkt.emergencyType} • {tkt.peopleLabel}
                  {tkt.stateName ? ` • ${tkt.stateName}` : ''}
                </div>
                {tkt.note && <div className={`mt-1 text-[11px] ${muted}`}>{tkt.note}</div>}
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyTicket(tkt.id)}
                    className={`inline-flex min-h-[38px] items-center gap-1 rounded-full border px-3 text-[11px] font-semibold ${
                      oledMode ? 'border-[#1E1E22] bg-[#0B0B0D]' : 'border-[#E5E7EB] bg-white'
                    }`}
                  >
                    {copiedId === tkt.id ? <Check className="h-3 w-3 text-[#10B981]" /> : <Copy className="h-3 w-3" />}
                    {copiedId === tkt.id ? t('helplines.copied') : t('sos.copyId')}
                  </button>
                  {tkt.status !== 'safe' && (
                    <button
                      type="button"
                      onClick={() => onMarkTicketSafe(tkt.id)}
                      className={`inline-flex min-h-[40px] items-center gap-1 rounded-full px-3 text-[11px] font-bold ${
                        oledMode ? 'bg-[#10B981] text-black' : 'bg-[#0F766E] text-white'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      {t('sos.markSafe')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteTicket(tkt.id)}
                    className={`inline-flex min-h-[40px] items-center gap-1 rounded-full border px-3 text-[11px] font-semibold text-[#DC2626] ${
                      oledMode ? 'border-[#DC2626]/40 bg-[#0B0B0D]' : 'border-red-200 bg-red-50'
                    }`}
                    aria-label={`${t('sos.delete')} ${tkt.id}`}
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    {t('sos.delete')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : result ? (
          <div className="space-y-4 py-5">
            <div
              className={`flex items-start gap-3 rounded-2xl border p-4 ${
                result.offline
                  ? oledMode
                    ? 'border-[#F59E0B]/40 bg-black'
                    : 'border-amber-200 bg-[#FFF7ED]'
                  : oledMode
                    ? 'border-[#10B981]/40 bg-black'
                    : 'border-emerald-200 bg-[#E6F4F1]'
              }`}
            >
              {result.offline ? (
                <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-[#EA580C]" />
              ) : (
                <CheckCircle2
                  className={`mt-0.5 h-5 w-5 shrink-0 ${oledMode ? 'text-[#10B981]' : 'text-[#0F766E]'}`}
                />
              )}
              <div>
                <div className="text-sm font-semibold">
                  {result.offline
                    ? 'Pending Sync — Saved Offline. Will send automatically when signal returns.'
                    : 'Your help request has been synced live.'}
                </div>
                <div className={`mt-1.5 flex items-center gap-2 font-mono text-xs ${muted}`}>
                  <span>
                    Ticket: <strong className={oledMode ? 'text-white' : 'text-[#0F172A]'}>{result.id}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyTicket(result.id)}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-current/25 px-2 text-[10px] font-bold"
                  >
                    {copiedId === result.id ? t('helplines.copied') : t('sos.copyId')}
                  </button>
                </div>
                {(result.shelterName || safeRoute?.assigned_camp?.name) && (
                  <div className={`mt-2 text-xs font-medium ${oledMode ? 'text-[#10B981]' : 'text-[#065F46]'}`}>
                    Nearest open shelter:{' '}
                    <strong>{result.shelterName || safeRoute?.assigned_camp?.name}</strong>
                    {safeRoute ? ` (${safeRoute.distance_km} km away)` : ''}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleClose}
                className={`min-h-[50px] flex-1 rounded-full text-sm font-semibold ${
                  oledMode ? 'bg-[#10B981] text-black' : 'bg-[#0F766E] text-white'
                }`}
              >
                Show Safe Route on Map
              </button>
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setShowTracker(true);
                }}
                className={`min-h-[50px] rounded-full border px-4 text-xs font-semibold ${well}`}
              >
                Track
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {!isOnline && (
              <div
                className={`flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-medium ${
                  oledMode
                    ? 'border-[#F59E0B]/40 bg-black text-[#F59E0B]'
                    : 'border-amber-200 bg-[#FFF7ED] text-[#C2410C]'
                }`}
              >
                <WifiOff className="h-4 w-4 shrink-0" />
                Offline mode active. Your ticket saves locally and syncs automatically online.
              </div>
            )}

            {/* Urgent Call 112 Banner if danger keyword detected */}
            {urgentDetected && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626]">
                <span>Urgent danger detected — call 112 right away if able.</span>
                <a
                  href="tel:112"
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-full bg-[#DC2626] px-3 text-xs font-bold text-white"
                >
                  <PhoneCall className="h-3.5 w-3.5" />
                  112
                </a>
              </div>
            )}

            {/* Location well */}
            <div className={`rounded-2xl border p-3.5 ${well}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className={`text-[11px] font-medium ${muted}`}>Your location</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {activeCoords
                      ? `${activeCoords.lat.toFixed(4)}°N, ${activeCoords.lon.toFixed(4)}°E`
                      : 'Location not set yet'}
                  </div>
                  {plusCode && (
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="font-mono font-bold text-[#0F766E]">Code: {plusCode}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyGps()}
                        className="inline-flex items-center gap-0.5 rounded-full border border-current/25 px-1.5 py-0.5 font-semibold"
                      >
                        {copiedGps ? <Check className="h-2.5 w-2.5 text-[#10B981]" /> : <Copy className="h-2.5 w-2.5" />}
                        {copiedGps ? 'Copied' : 'Copy GPS'}
                      </button>
                    </div>
                  )}
                  {userLocation && !sosPin && (
                    <div className={`mt-0.5 text-[10px] ${muted}`}>
                      {userLocation.fromCache
                        ? `Last GPS fix ${formatRelativeAge(userLocation.updatedAt)}`
                        : 'Live GPS'}
                      {userLocation.accuracy ? ` • ±${Math.round(userLocation.accuracy)}m` : ''}
                    </div>
                  )}
                  {!activeCoords && locationError && (
                    <div className="mt-1 text-[11px] text-[#EA580C]">
                      Location blocked — tap a state on the map or retry GPS.
                    </div>
                  )}
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={onRequestLocation}
                    className={`flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${
                      oledMode
                        ? 'border-[#1F1F1F] bg-[#0A0A0A] text-[#10B981]'
                        : 'border-[#E5E7EB] bg-white text-[#0F766E]'
                    }`}
                  >
                    <LocateFixed className="h-3.5 w-3.5" />
                    {t('sos.detectLocation')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      onPickOnMap();
                    }}
                    className={`min-h-[44px] rounded-full border px-3 text-xs font-medium ${
                      oledMode
                        ? 'border-[#1F1F1F] bg-[#0A0A0A] text-[#F5F5F7]'
                        : 'border-[#E5E7EB] bg-white text-[#475569]'
                    }`}
                  >
                    {t('sos.pickOnMap')}
                  </button>
                </div>
              </div>
            </div>

            {/* Reason Chips */}
            <div>
              <div className={`mb-2 text-xs font-semibold ${muted}`}>{t('sos.reasonLabel')}</div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {REASON_CHIPS.map((chip) => {
                  const Icon = chip.icon;
                  const active = emergencyType === chip.id;
                  const chipLabel =
                    chip.id === 'Flood'
                      ? t('sos.reason.flood')
                      : chip.id === 'Medical'
                        ? t('sos.reason.medical')
                        : chip.id === 'Landslide'
                          ? t('sos.reason.landslide')
                          : chip.id === 'Food / Water'
                            ? t('sos.reason.food')
                            : t('sos.reason.trapped');
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setEmergencyType(chip.id)}
                      className={`flex min-h-[46px] items-center gap-2 rounded-2xl border px-3 text-start text-xs font-semibold transition-all ease-civic ${
                        active
                          ? 'border-[#DC2626] bg-[#DC2626] text-white shadow-sm'
                          : oledMode
                            ? 'border-[#1E1E22] bg-black text-[#F5F5F7]'
                            : 'border-[#E5E7EB] bg-white text-[#0F172A] hover:bg-[#F4F6F8]'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{chipLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* People Count */}
            <div>
              <div className={`mb-2 text-xs font-semibold ${muted}`}>{t('sos.peopleLabel')}</div>
              <div className="grid grid-cols-3 gap-2">
                {PEOPLE_OPTIONS.map((opt, idx) => (
                  <button
                    key={opt.label}
                    type="button"
                    aria-pressed={peopleIdx === idx}
                    onClick={() => setPeopleIdx(idx)}
                    className={`min-h-[46px] rounded-2xl border text-sm font-semibold transition-all ease-civic ${
                      peopleIdx === idx
                        ? oledMode
                          ? 'border-[#F5F5F7] bg-[#F5F5F7] text-black'
                          : 'border-[#0F766E] bg-[#0F766E] text-white shadow-sm'
                        : oledMode
                          ? 'border-[#1E1E22] bg-black text-[#F5F5F7]'
                          : 'border-[#E5E7EB] bg-white text-[#0F172A] hover:bg-[#F4F6F8]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Voice-to-SOS Smart Auto-Fill + Note Input */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  id="sos-note"
                  type="text"
                  maxLength={240}
                  value={note}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNote(val);
                    const intent = detectEmergencyIntent(val);
                    setUrgentDetected(intent.urgent);
                  }}
                  placeholder={t('sos.notePlaceholder')}
                  aria-label={t('sos.noteLabel')}
                  className={`min-h-[46px] min-w-0 flex-1 rounded-2xl border px-3.5 text-sm focus:outline-none ${
                    oledMode
                      ? 'border-[#1E1E22] bg-black text-[#F5F5F7] placeholder:text-[#8E8E93]'
                      : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F172A] placeholder:text-[#64748B] focus:bg-white'
                  }`}
                />
                <button
                  type="button"
                  aria-pressed={listening}
                  onClick={handleVoiceSos}
                  className={`flex min-h-[46px] shrink-0 items-center gap-1.5 rounded-2xl px-3 text-xs font-bold text-white ${
                    listening ? 'bg-[#DC2626]' : 'bg-[#0F766E]'
                  }`}
                  aria-label={listening ? t('sos.stopListening') : t('sos.speakEmergency')}
                >
                  {listening ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
                  <span className="hidden sm:inline">{listening ? t('bot.stop') : t('sos.speakEmergency')}</span>
                </button>
              </div>
              {voiceMsg && <div className="text-[11px] text-[#EA580C]">{voiceMsg}</div>}
            </div>

            {error && (
              <div
                role="alert"
                className={`rounded-2xl border px-3.5 py-2.5 text-xs font-medium ${
                  oledMode
                    ? 'border-[#DC2626]/60 bg-black text-red-400'
                    : 'border-red-200 bg-red-50 text-[#DC2626]'
                }`}
              >
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSend()}
              className="min-h-[54px] w-full rounded-full bg-[#DC2626] text-sm font-semibold tracking-wide text-white shadow-sm transition-colors hover:bg-[#B91C1C] disabled:opacity-60"
            >
              {submitting ? '…' : t('sos.submit')}
            </button>

            {/* Dead-Internet SMS SOS & Family Check-In */}
            <div className={`space-y-2.5 rounded-2xl border p-3.5 ${well}`}>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={sms112Href}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full border border-[#10B981] bg-[#065F46]/10 px-3 text-xs font-bold text-[#065F46] hover:bg-[#065F46] hover:text-white"
                >
                  <MessageSquareWarning className="h-3.5 w-3.5" aria-hidden="true" />
                  Send via SMS (112)
                </a>
                <button
                  type="button"
                  onClick={() => void handleShareSafe()}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-bold ${
                    oledMode ? 'border-[#1F1F1F] bg-[#0A0A0A] text-[#10B981]' : 'border-[#E5E7EB] bg-white text-[#0F766E]'
                  }`}
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  I&apos;m Safe
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="tel"
                  value={familyPhone}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFamilyPhone(val);
                    saveTrustedContacts(val.trim() ? [{ id: 'primary', name: 'Family', phone: val.trim() }] : []);
                  }}
                  placeholder="Optional family number (saved locally)"
                  aria-label="Trusted family phone number"
                  className={`min-h-[40px] min-w-0 flex-1 rounded-xl border px-3 text-xs focus:outline-none ${
                    oledMode
                      ? 'border-[#1F1F1F] bg-black text-white placeholder:text-[#A1A1AA]'
                      : 'border-[#E5E7EB] bg-white text-[#0F172A] placeholder:text-[#64748B]'
                  }`}
                />
                {smsFamilyHref && (
                  <a
                    href={smsFamilyHref}
                    className="inline-flex min-h-[40px] shrink-0 items-center rounded-xl bg-[#1D4ED8] px-3 text-[11px] font-bold text-white"
                  >
                    SMS Family
                  </a>
                )}
              </div>
              <p className={`text-[10px] leading-snug ${muted}`}>
                Works without mobile data. SMS to 112 varies by state/carrier — calling 112 is fastest when signal allows.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
