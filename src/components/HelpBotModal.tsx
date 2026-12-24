import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Globe,
  Maximize2,
  Mic,
  MicOff,
  Phone,
  Send,
  ShieldAlert,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  matchOfflineIntent,
  type LocalePack,
} from '../lib/i18n.ts';
import {
  EMERGENCY_PHRASES,
  TRANSLATION_LANGUAGES,
  getLangMeta,
  getOnDeviceAvailability,
  translateText,
  type TranslationTier,
} from '../services/translator.ts';
import {
  checkLocalSpeechStatus,
  getSpeechRecognitionCtor,
  installLocalSpeechPack,
  mapSpeechError,
  speakWithBestVoice,
  stopSpeaking,
  type SpeechRecognitionLike,
} from '../services/speech.ts';
import { useLanguage } from '../context/LanguageContext.tsx';

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  intent?: string;
}

interface HelpBotModalProps {
  open: boolean;
  initialTab?: 'chat' | 'translator';
  autoStartVoice?: boolean;
  onClose: () => void;
  oledMode: boolean;
  locale: LocalePack;
  onChangeLanguage: (code: string) => void;
  onTriggerSos: (prefillNote?: string) => void;
  onFindShelter: () => void;
  onAnnounce: (msg: string, assertive?: boolean) => void;
}

const CIVIC_SPRING = { type: 'spring' as const, stiffness: 260, damping: 28 };

export default function HelpBotModal({
  open,
  initialTab = 'chat',
  autoStartVoice = false,
  onClose,
  oledMode,
  locale,
  onChangeLanguage,
  onTriggerSos,
  onFindShelter,
  onAnnounce,
}: HelpBotModalProps) {
  const { t } = useLanguage();
  const [tab, setTab] = useState<'chat' | 'translator'>(initialTab);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [speakReplies, setSpeakReplies] = useState(true);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [localSpeechStatus, setLocalSpeechStatus] = useState<'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unsupported'>('unavailable');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Two-Way Live Translator state
  const [srcLang, setSrcLang] = useState<string>(locale.code || 'hi');
  const [tgtLang, setTgtLang] = useState<string>(locale.code === 'en' ? 'hi' : 'en');
  const [txInput, setTxInput] = useState('');
  const [txOutput, setTxOutput] = useState('');
  const [txTier, setTxTier] = useState<TranslationTier | null>(null);
  const [txNote, setTxNote] = useState<string | null>(null);
  const [txBusy, setTxBusy] = useState(false);
  const [txListening, setTxListening] = useState(false);
  const [txInterim, setTxInterim] = useState('');
  const [txSpeaking, setTxSpeaking] = useState(false);
  const [txPackStatus, setTxPackStatus] = useState<'available' | 'downloadable' | 'downloading' | 'unavailable'>('unavailable');
  const [txDownloadPct, setTxDownloadPct] = useState<number | null>(null);
  const [fullscreenCard, setFullscreenCard] = useState<{ text: string; sub: string; lang: string; dir: 'ltr' | 'rtl' } | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const autoVoiceRanRef = useRef(false);

  useEffect(() => {
    if (!open) {
      autoVoiceRanRef.current = false;
      recognitionRef.current?.stop();
      stopSpeaking();
      setListening(false);
      setTxListening(false);
      return;
    }
    setTab(initialTab);
    setSrcLang(locale.code === 'en' ? 'hi' : locale.code);
    setTgtLang(locale.code === 'en' ? 'en' : 'en');
    const t = window.setTimeout(() => {
      if (initialTab === 'chat') chatInputRef.current?.focus();
    }, 180);
    return () => window.clearTimeout(t);
  }, [open, initialTab, locale.code]);

  useEffect(() => {
    if (!open) return;
    setMessages((prev) => {
      if (prev.length === 0 || (prev.length === 1 && prev[0].id.startsWith('greet-'))) {
        return [{ id: `greet-${locale.code}`, sender: 'bot', text: locale.ui.botGreeting }];
      }
      return prev;
    });
  }, [open, locale]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open, tab]);

  // Check on-device speech & translator availability
  useEffect(() => {
    if (!open) return;
    const activeLang = tab === 'translator' ? getLangMeta(srcLang).bcp47 : locale.speechLang;
    void checkLocalSpeechStatus(activeLang).then(setLocalSpeechStatus);
    void getOnDeviceAvailability(srcLang, tgtLang).then(setTxPackStatus);
  }, [open, tab, srcLang, tgtLang, locale.speechLang]);

  useEffect(() => {
    if (open && autoStartVoice && !autoVoiceRanRef.current && tab === 'chat') {
      autoVoiceRanRef.current = true;
      window.setTimeout(() => startChatVoice(), 260);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoStartVoice, tab]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      stopSpeaking();
    };
  }, []);

  if (!open) return null;

  const copyValue = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore
    }
    setCopiedKey(key);
    onAnnounce(`${label} copied`);
    window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 2000);
  };

  const handleInstallOfflineVoice = async () => {
    const meta = tab === 'translator' ? getLangMeta(srcLang) : getLangMeta(locale.code);
    setLocalSpeechStatus('downloading');
    onAnnounce(`Downloading offline voice pack for ${meta.name}`);
    const ok = await installLocalSpeechPack(meta.bcp47);
    setLocalSpeechStatus(ok ? 'available' : 'unavailable');
    onAnnounce(ok ? `Offline voice ready for ${meta.name}` : 'Offline voice download unavailable on this browser');
  };

  const handleSendChat = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    setInput('');
    setInterimText('');
    setVoiceNote(null);

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, sender: 'user', text: trimmed };
    const { intent, reply } = matchOfflineIntent(trimmed, locale);
    const botId = `b-${Date.now() + 1}`;
    const botMsg: ChatMessage = { id: botId, sender: 'bot', text: reply, intent };

    setMessages((prev) => [...prev, userMsg, botMsg]);
    if (speakReplies) {
      speakWithBestVoice(
        reply,
        locale.speechLang,
        () => setSpeakingId(botId),
        () => setSpeakingId(null)
      );
    }
  };

  const startChatVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceNote('Live voice input is not supported in this browser. Tap a quick chip below.');
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = locale.speechLang;
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 1;
      if (localSpeechStatus === 'available') rec.processLocally = true;

      let finalBuf = '';
      rec.onresult = (ev) => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const chunk = ev.results[i][0]?.transcript ?? '';
          if (ev.results[i].isFinal) finalBuf += ` ${chunk}`;
          else interim += chunk;
        }
        setInterimText(interim.trim());
        if (finalBuf.trim()) {
          const sendNow = finalBuf.trim();
          finalBuf = '';
          handleSendChat(sendNow);
          rec.stop();
        }
      };
      rec.onerror = (ev) => {
        setListening(false);
        setInterimText('');
        setVoiceNote(mapSpeechError(ev.error));
      };
      rec.onend = () => {
        setListening(false);
        setInterimText('');
      };
      recognitionRef.current = rec;
      setVoiceNote(null);
      setListening(true);
      onAnnounce(`Listening in ${getLangMeta(locale.code).name}`);
      rec.start();
    } catch {
      setListening(false);
      setVoiceNote('Could not start microphone. Please use quick chips or text.');
    }
  };

  const runTranslate = async (
    raw: string,
    src = srcLang,
    tgt = tgtLang,
    allowDownload = false
  ) => {
    const clean = raw.trim();
    if (!clean) {
      setTxOutput('');
      setTxTier(null);
      setTxNote(null);
      return;
    }
    setTxBusy(true);
    setTxNote(null);
    setTxDownloadPct(null);
    try {
      const res = await translateText(clean, src, tgt, {
        allowDownload,
        onDownloadProgress: (pct) => setTxDownloadPct(pct),
      });
      setTxOutput(res.text);
      setTxTier(res.tier);
      setTxNote(res.note ?? null);
      setTxDownloadPct(null);
      onAnnounce(`Translated to ${getLangMeta(tgt).name}`);
    } finally {
      setTxBusy(false);
    }
  };

  const toggleTranslatorVoice = () => {
    if (txListening) {
      recognitionRef.current?.stop();
      setTxListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setTxNote('Live voice input is unavailable in this browser. Type or tap an emergency phrase below.');
      return;
    }
    try {
      const meta = getLangMeta(srcLang);
      const rec = new Ctor();
      rec.lang = meta.bcp47;
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 1;
      if (localSpeechStatus === 'available') rec.processLocally = true;

      let accumulated = '';
      rec.onresult = (ev) => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const t = ev.results[i][0]?.transcript ?? '';
          if (ev.results[i].isFinal) accumulated += (accumulated ? ' ' : '') + t.trim();
          else interim += t;
        }
        setTxInterim(interim.trim());
        const combined = [accumulated, interim.trim()].filter(Boolean).join(' ');
        setTxInput(combined);
        if (ev.results[ev.results.length - 1]?.isFinal && accumulated) {
          void runTranslate(accumulated, srcLang, tgtLang, false);
        }
      };
      rec.onerror = (ev) => {
        setTxListening(false);
        setTxInterim('');
        setTxNote(mapSpeechError(ev.error));
      };
      rec.onend = () => {
        setTxListening(false);
        setTxInterim('');
      };
      recognitionRef.current = rec;
      setTxNote(null);
      setTxListening(true);
      onAnnounce(`Listening in ${meta.name}`);
      rec.start();
    } catch {
      setTxListening(false);
      setTxNote('Unable to start microphone right now.');
    }
  };

  const handleSwapLanguages = () => {
    const nextSrc = tgtLang;
    const nextTgt = srcLang;
    setSrcLang(nextSrc);
    setTgtLang(nextTgt);
    const prevOut = txOutput;
    setTxInput(prevOut);
    setTxOutput(txInput);
    if (prevOut) void runTranslate(prevOut, nextSrc, nextTgt, false);
    onAnnounce(`Swapped to ${getLangMeta(nextSrc).name} to ${getLangMeta(nextTgt).name}`);
  };

  const surface = oledMode
    ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]'
    : 'border-[#E5E7EB] bg-white text-[#0F172A] civic-shadow-lg';
  const divider = oledMode ? 'border-[#1E1E22]' : 'border-[#E5E7EB]';
  const muted = oledMode ? 'text-[#8E8E93]' : 'text-[#475569]';
  const srcMeta = getLangMeta(srcLang);
  const tgtMeta = getLangMeta(tgtLang);

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:justify-end sm:p-5 ${
        oledMode ? 'bg-black/85' : 'bg-slate-900/35 backdrop-blur-sm'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Help Bot and Live Emergency Translator"
      onClick={onClose}
    >
      {/* Fullscreen Show-to-Rescuer Card */}
      <AnimatePresence>
        {fullscreenCard && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={(e) => {
              e.stopPropagation();
              setFullscreenCard(null);
            }}
            className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-[#000000] p-6 text-center text-white"
            role="alertdialog"
            aria-label="Fullscreen translated emergency message"
          >
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-red-500/40 bg-red-600/20 px-4 py-1 text-xs font-bold uppercase tracking-wider text-red-300">
              <ShieldAlert className="h-4 w-4" />
              Show This Screen To Rescuer
            </div>
            <p
              lang={fullscreenCard.lang}
              dir={fullscreenCard.dir}
              className="max-w-2xl text-3xl font-extrabold leading-snug sm:text-5xl"
            >
              {fullscreenCard.text}
            </p>
            <p className="mt-5 max-w-xl text-base text-slate-300">{fullscreenCard.sub}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  speakWithBestVoice(fullscreenCard.text, fullscreenCard.lang);
                }}
                className="min-h-[52px] rounded-full bg-[#10B981] px-6 text-sm font-bold text-black"
              >
                Speak Aloud
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFullscreenCard(null);
                }}
                className="min-h-[52px] rounded-full border border-white/30 px-6 text-sm font-semibold text-white"
              >
                Close Fullscreen
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div
        initial={{ y: 18, opacity: 0, scale: 0.985 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        transition={CIVIC_SPRING}
        onClick={(e) => e.stopPropagation()}
        className={`flex h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border sm:h-[min(720px,92vh)] sm:rounded-3xl ${surface}`}
      >
        <div className="h-1 shrink-0 bg-gradient-to-r from-[#0F766E] via-[#14B8A6] to-[#F59E0B]" />

        {/* Header */}
        <div className={`flex items-center justify-between gap-2 border-b px-4 py-3 ${divider}`}>
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold tracking-tight">{locale.ui.botTitle}</h2>
            <p className={`text-[11px] font-medium ${oledMode ? 'text-[#10B981]' : 'text-[#0F766E]'}`}>
              13 Languages • Voice + Zero-Key Live Translation
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {tab === 'chat' && (
              <>
                <button
                  type="button"
                  aria-pressed={speakReplies}
                  onClick={() => {
                    setSpeakReplies((v) => {
                      if (v) stopSpeaking();
                      return !v;
                    });
                  }}
                  className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors ${
                    oledMode
                      ? 'border-[#1E1E22] bg-black text-[#8E8E93] hover:text-white'
                      : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#475569] hover:text-[#0F172A]'
                  }`}
                  aria-label={speakReplies ? 'Mute voice replies' : 'Read replies aloud'}
                >
                  {speakReplies ? (
                    <Volume2 className={`h-4 w-4 ${oledMode ? 'text-[#10B981]' : 'text-[#0F766E]'}`} />
                  ) : (
                    <VolumeX className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMessages([{ id: `greet-${locale.code}`, sender: 'bot', text: locale.ui.botGreeting }]);
                    onAnnounce('Chat cleared');
                  }}
                  className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors ${
                    oledMode
                      ? 'border-[#1E1E22] bg-black text-[#8E8E93] hover:text-white'
                      : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#475569] hover:text-[#0F172A]'
                  }`}
                  aria-label="Clear chat history"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors ${
                oledMode
                  ? 'border-[#1E1E22] bg-black text-[#8E8E93] hover:text-white'
                  : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#475569] hover:text-[#0F172A]'
              }`}
              aria-label="Close help assistant"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mode Switcher Tabs: Help Chat | Live Translator */}
        <div className={`grid grid-cols-2 gap-1.5 border-b p-2 ${divider} ${oledMode ? 'bg-black' : 'bg-[#F4F6F8]'}`}>
          {(
            [
              { id: 'chat', label: t('bot.tabChat') },
              { id: 'translator', label: t('bot.tabTranslator') },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  recognitionRef.current?.stop();
                  setListening(false);
                  setTxListening(false);
                  setTab(item.id);
                }}
                className={`relative min-h-[44px] rounded-full text-xs font-bold transition-colors ${
                  active
                    ? oledMode
                      ? 'text-black'
                      : 'text-white'
                    : muted
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="botTabPill"
                    transition={CIVIC_SPRING}
                    className={`absolute inset-0 rounded-full ${
                      oledMode ? 'bg-[#10B981]' : 'bg-[#0F766E]'
                    }`}
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* On-device offline speech pill */}
        {(localSpeechStatus === 'available' || localSpeechStatus === 'downloadable') && (
          <div className={`flex items-center justify-between gap-2 border-b px-4 py-1.5 text-[11px] ${divider}`}>
            <span className={oledMode ? 'text-[#10B981]' : 'text-[#0F766E]'}>
              {localSpeechStatus === 'available'
                ? 'On-Device Offline Voice Ready'
                : 'Offline voice pack available'}
            </span>
            {localSpeechStatus === 'downloadable' && (
              <button
                type="button"
                onClick={() => void handleInstallOfflineVoice()}
                className="min-h-[32px] rounded-full border border-[#0F766E]/40 px-2.5 text-[10px] font-bold text-[#0F766E]"
              >
                Enable Offline Voice
              </button>
            )}
          </div>
        )}

        {/* ==================== TAB 1: MULTILINGUAL HELP CHAT ==================== */}
        {tab === 'chat' ? (
          <>
            <div className={`flex items-center gap-2 border-b px-4 py-2 ${divider}`}>
              <Globe className={`h-4 w-4 shrink-0 ${muted}`} />
              <select
                value={locale.code}
                onChange={(e) => {
                  onChangeLanguage(e.target.value);
                  setMessages([]);
                  onAnnounce(`Switched language to ${getLangMeta(e.target.value).name}`);
                }}
                aria-label="Select chat language"
                className={`min-h-[40px] w-full rounded-xl border px-3 text-xs font-semibold focus:outline-none focus-visible:ring-2 ${
                  oledMode
                    ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]'
                    : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#0F172A]'
                }`}
              >
                {TRANSLATION_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.nativeName} — {lang.name}
                  </option>
                ))}
              </select>
            </div>

            <div
              className={`flex-1 space-y-3 overflow-y-auto px-4 py-4 ${
                oledMode ? 'bg-black' : 'bg-[#F8FAFC]'
              }`}
              dir={locale.dir}
              lang={locale.code}
            >
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl border px-3.5 py-2.5 text-sm leading-relaxed ${
                      m.sender === 'user'
                        ? oledMode
                          ? 'border-[#10B981] bg-[#10B981] font-medium text-black'
                          : 'border-[#0F766E] bg-[#0F766E] font-medium text-white'
                        : oledMode
                          ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]'
                          : 'border-[#E5E7EB] bg-white text-[#0F172A] civic-shadow'
                    }`}
                  >
                    <div>{m.text}</div>

                    {m.sender === 'bot' && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          aria-pressed={speakingId === m.id}
                          onClick={() => {
                            if (speakingId === m.id) {
                              stopSpeaking();
                              setSpeakingId(null);
                            } else {
                              speakWithBestVoice(
                                m.text,
                                locale.speechLang,
                                () => setSpeakingId(m.id),
                                () => setSpeakingId(null)
                              );
                            }
                          }}
                          className={`inline-flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold ${
                            oledMode ? 'border-[#1E1E22] bg-black text-[#10B981]' : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F766E]'
                          }`}
                        >
                          <Volume2 className="h-3 w-3" />
                          {speakingId === m.id ? 'Stop' : 'Listen'}
                        </button>

                        <button
                          type="button"
                          onClick={() => void copyValue(m.id, m.text, 'Reply')}
                          className={`inline-flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold ${
                            oledMode ? 'border-[#1E1E22] bg-black text-[#F5F5F7]' : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F172A]'
                          }`}
                        >
                          {copiedKey === m.id ? <Check className="h-3 w-3 text-[#10B981]" /> : <Copy className="h-3 w-3" />}
                          {copiedKey === m.id ? 'Copied' : 'Copy'}
                        </button>

                        {m.intent === 'medical_trapped' && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onTriggerSos();
                            }}
                            className="min-h-[36px] rounded-full bg-[#DC2626] px-3 text-[11px] font-bold text-white"
                          >
                            {locale.ui.sos}
                          </button>
                        )}
                        {(m.intent === 'flood' || m.intent === 'shelter_helpline') && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onFindShelter();
                            }}
                            className={`min-h-[36px] rounded-full px-3 text-[11px] font-bold ${
                              oledMode ? 'bg-[#10B981] text-black' : 'bg-[#0F766E] text-white'
                            }`}
                          >
                            {locale.ui.shelter}
                          </button>
                        )}
                        {(m.intent === 'medical_trapped' || m.intent === 'flood' || m.intent === 'shelter_helpline') && (
                          <a
                            href="tel:112"
                            className={`inline-flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold ${
                              oledMode ? 'border-[#DC2626]/60 bg-black text-red-400' : 'border-red-200 bg-red-50 text-[#DC2626]'
                            }`}
                          >
                            <Phone className="h-3 w-3" />
                            112
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <div ref={listEndRef} />
            </div>

            {/* Quick-Tap Prompt Chips */}
            <div className={`flex flex-wrap gap-1.5 border-t px-3.5 pt-2.5 pb-1.5 ${divider}`}>
              {locale.ui.chips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => handleSendChat(chip.query)}
                  className={`min-h-[40px] rounded-full border px-3 text-xs font-semibold transition-colors ${
                    oledMode
                      ? 'border-[#1E1E22] bg-black text-[#F5F5F7] hover:border-[#10B981]'
                      : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F172A] hover:border-[#0F766E] hover:bg-[#E6F4F1]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {(listening || voiceNote) && (
              <div className={`flex items-center gap-2 px-4 py-1.5 text-xs font-medium ${listening ? emeraldColor(oledMode) : 'text-[#EA580C]'}`}>
                {listening && (
                  <span className="flex h-3 items-end gap-0.5" aria-hidden="true">
                    <span className="h-2 w-0.5 animate-pulse bg-current" />
                    <span className="h-3 w-0.5 animate-pulse bg-current" />
                    <span className="h-1.5 w-0.5 animate-pulse bg-current" />
                    <span className="h-2.5 w-0.5 animate-pulse bg-current" />
                  </span>
                )}
                <span>{listening ? interimText || locale.ui.voiceListening : voiceNote}</span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendChat(input);
              }}
              className={`flex items-center gap-2 border-t p-3 ${divider}`}
              style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
            >
              <button
                type="button"
                aria-pressed={listening}
                onClick={startChatVoice}
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full border transition-colors ${
                  listening
                    ? 'border-[#DC2626] bg-[#DC2626] text-white'
                    : oledMode
                      ? 'border-[#1E1E22] bg-black text-[#F5F5F7] hover:border-[#10B981]'
                      : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F172A] hover:border-[#0F766E]'
                }`}
                aria-label={listening ? 'Stop voice input' : 'Start live voice input'}
              >
                {listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>

              <input
                ref={chatInputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={locale.ui.inputPlaceholder}
                className={`h-12 min-w-0 flex-1 rounded-full border px-4 text-sm focus:outline-none focus-visible:ring-2 ${
                  oledMode
                    ? 'border-[#1E1E22] bg-black text-[#F5F5F7] placeholder:text-[#8E8E93]'
                    : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F172A] placeholder:text-[#64748B] focus:bg-white'
                }`}
              />

              <button
                type="submit"
                disabled={!input.trim()}
                className={`flex h-12 shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-bold disabled:opacity-40 ${
                  oledMode ? 'bg-[#10B981] text-black' : 'bg-[#0F766E] text-white'
                }`}
                aria-label={locale.ui.send}
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </>
        ) : (
          /* ==================== TAB 2: TWO-WAY LIVE EMERGENCY TRANSLATOR ==================== */
          <div className="flex flex-1 flex-col overflow-y-auto p-4 space-y-3.5">
            {/* Language Pair Bar with 1-tap Swap */}
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <label className={`block text-[10px] font-bold uppercase tracking-wider mb-1 ${muted}`}>
                  {t('bot.myLanguage')}
                </label>
                <select
                  value={srcLang}
                  onChange={(e) => setSrcLang(e.target.value)}
                  aria-label="Source language"
                  className={`min-h-[44px] w-full rounded-xl border px-2.5 text-xs font-semibold ${
                    oledMode ? 'border-[#1E1E22] bg-black text-[#F5F5F7]' : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F172A]'
                  }`}
                >
                  {TRANSLATION_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.nativeName}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleSwapLanguages}
                className={`mt-5 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border transition-colors ${
                  oledMode
                    ? 'border-[#1E1E22] bg-black text-[#10B981] hover:border-[#10B981]'
                    : 'border-[#E5E7EB] bg-white text-[#0F766E] hover:bg-[#E6F4F1]'
                }`}
                aria-label={t('bot.swap')}
              >
                <ArrowLeftRight className="h-4 w-4" />
              </button>

              <div className="flex-1 min-w-0">
                <label className={`block text-[10px] font-bold uppercase tracking-wider mb-1 ${muted}`}>
                  {t('bot.responderLanguage')}
                </label>
                <select
                  value={tgtLang}
                  onChange={(e) => setTgtLang(e.target.value)}
                  aria-label="Target responder language"
                  className={`min-h-[44px] w-full rounded-xl border px-2.5 text-xs font-semibold ${
                    oledMode ? 'border-[#1E1E22] bg-black text-[#F5F5F7]' : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F172A]'
                  }`}
                >
                  {TRANSLATION_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.nativeName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Giant Hold or Tap to Speak Button */}
            <button
              type="button"
              aria-pressed={txListening}
              onClick={toggleTranslatorVoice}
              className={`flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-full text-sm font-bold text-white transition-colors shadow-sm ${
                txListening ? 'bg-[#DC2626] hover:bg-[#B91C1C]' : 'bg-[#0F766E] hover:bg-[#0D625C]'
              }`}
            >
              {txListening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              {txListening ? `${t('bot.stop')} (${srcMeta.nativeName})` : `${t('bot.tapToSpeak')} (${srcMeta.nativeName})`}
            </button>

            {/* Chrome On-Device Pack Download Progress / Offer */}
            {txPackStatus === 'downloadable' && txDownloadPct === null && (
              <button
                type="button"
                onClick={() => void runTranslate(txInput || 'Hello', srcLang, tgtLang, true)}
                className="min-h-[40px] w-full rounded-xl border border-[#0F766E]/40 bg-[#E6F4F1] px-3 text-xs font-semibold text-[#065F46]"
              >
                Download On-Device {srcMeta.name} ↔ {tgtMeta.name} Pack
              </button>
            )}
            {txDownloadPct !== null && (
              <div className="space-y-1">
                <div className={`text-[11px] font-medium ${muted}`}>
                  Downloading {tgtMeta.name} pack: {txDownloadPct}%
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div className="h-full bg-[#0F766E] transition-all" style={{ width: `${txDownloadPct}%` }} />
                </div>
              </div>
            )}

            {/* Original Input */}
            <div className="space-y-1.5">
              <textarea
                rows={2}
                value={txInput}
                onChange={(e) => setTxInput(e.target.value)}
                placeholder={`Type or speak in ${srcMeta.name}…`}
                lang={srcMeta.bcp47}
                dir={srcMeta.dir}
                className={`w-full rounded-2xl border p-3 text-sm focus:outline-none focus-visible:ring-2 ${
                  oledMode
                    ? 'border-[#1E1E22] bg-black text-[#F5F5F7] placeholder:text-[#8E8E93]'
                    : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#0F172A] placeholder:text-[#64748B]'
                }`}
              />
              {txInterim && (
                <div className={`text-xs italic ${muted}`}>Preview: {txInterim}</div>
              )}
              <button
                type="button"
                disabled={txBusy || !txInput.trim()}
                onClick={() => void runTranslate(txInput, srcLang, tgtLang, false)}
                className={`min-h-[44px] w-full rounded-full text-xs font-bold transition-colors disabled:opacity-40 ${
                  oledMode ? 'bg-[#F5F5F7] text-black' : 'bg-[#0F172A] text-white'
                }`}
              >
                {txBusy ? 'Translating…' : `Translate to ${tgtMeta.name}`}
              </button>
            </div>

            {/* Translated Output Card */}
            {(txOutput || txNote) && (
              <div
                className={`rounded-2xl border p-3.5 ${
                  oledMode
                    ? 'border-[#10B981]/40 bg-black'
                    : 'border-emerald-200 bg-[#E6F4F1]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider">
                  <span className={oledMode ? 'text-[#10B981]' : 'text-[#065F46]'}>
                    {tgtMeta.nativeName} Translation
                  </span>
                  {txTier && (
                    <span className={`rounded-full px-2 py-0.5 ${oledMode ? 'bg-[#1E1E22] text-[#F5F5F7]' : 'bg-white text-[#475569]'}`}>
                      {txTier === 'on-device'
                        ? 'On-Device'
                        : txTier === 'mymemory'
                          ? 'Live Web'
                          : txTier === 'cache'
                            ? 'Cached'
                            : 'Offline Dict'}
                    </span>
                  )}
                </div>

                {txOutput && (
                  <p
                    lang={tgtMeta.bcp47}
                    dir={tgtMeta.dir}
                    className="mt-2 text-base font-bold leading-snug"
                  >
                    {txOutput}
                  </p>
                )}

                {txNote && <p className="mt-1.5 text-[11px] text-[#EA580C]">{txNote}</p>}

                {txOutput && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      aria-pressed={txSpeaking}
                      onClick={() => {
                        if (txSpeaking) {
                          stopSpeaking();
                          setTxSpeaking(false);
                        } else {
                          speakWithBestVoice(
                            txOutput,
                            tgtMeta.bcp47,
                            () => setTxSpeaking(true),
                            () => setTxSpeaking(false)
                          );
                        }
                      }}
                      className={`inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 text-xs font-semibold text-white ${
                        txSpeaking ? 'bg-[#DC2626]' : 'bg-[#0F766E]'
                      }`}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      {txSpeaking ? t('bot.stop') : t('bot.listen')}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setFullscreenCard({
                          text: txOutput,
                          sub: txInput,
                          lang: tgtMeta.bcp47,
                          dir: tgtMeta.dir,
                        })
                      }
                      className={`inline-flex min-h-[44px] items-center gap-1 rounded-full border px-3 text-xs font-semibold ${
                        oledMode ? 'border-[#1E1E22] bg-[#0B0B0D] text-white' : 'border-[#E5E7EB] bg-white text-[#0F172A]'
                      }`}
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      {t('bot.showFullscreen')}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const combined = `${txInput} (${txOutput})`;
                        onClose();
                        onTriggerSos(combined);
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-[#DC2626] px-3 text-xs font-semibold text-white"
                    >
                      {t('bot.attachSos')}
                    </button>

                    <button
                      type="button"
                      onClick={() => void copyValue('tx-out', txOutput, 'Translation')}
                      className={`inline-flex min-h-[44px] items-center gap-1 rounded-full border px-3 text-xs font-semibold ${
                        oledMode ? 'border-[#1E1E22] bg-[#0B0B0D] text-white' : 'border-[#E5E7EB] bg-white text-[#0F172A]'
                      }`}
                    >
                      {copiedKey === 'tx-out' ? <Check className="h-3.5 w-3.5 text-[#10B981]" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedKey === 'tx-out' ? t('helplines.copied') : t('bot.copy')}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 1-Tap Emergency Phrase Bar */}
            <div>
              <div className={`mb-2 text-[10px] font-bold uppercase tracking-wider ${muted}`}>
                {t('bot.phrasesTitle')}
              </div>
              <div className="space-y-1.5">
                {EMERGENCY_PHRASES.map((p) => {
                  const srcPhrase = p.labels[srcLang] ?? p.labels.en;
                  const tgtPhrase = p.labels[tgtLang] ?? p.labels.en;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setTxInput(srcPhrase);
                        setTxOutput(tgtPhrase);
                        setTxTier('offline-dict');
                        setTxNote(null);
                        speakWithBestVoice(tgtPhrase, tgtMeta.bcp47);
                        onAnnounce(`Phrase translated: ${tgtPhrase}`);
                      }}
                      className={`w-full rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                        oledMode
                          ? 'border-[#1E1E22] bg-black text-[#F5F5F7] hover:border-[#10B981]'
                          : 'border-[#E5E7EB] bg-white text-[#0F172A] hover:border-[#0F766E] hover:bg-[#E6F4F1]/40'
                      }`}
                    >
                      <span lang={srcMeta.bcp47} dir={srcMeta.dir}>{srcPhrase}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}

function emeraldColor(oledMode: boolean) {
  return oledMode ? 'text-[#10B981]' : 'text-[#0F766E]';
}
