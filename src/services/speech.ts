// Live Streaming Speech Recognition & Read-Aloud Service (Zero API Key)
// Prioritizes on-device local speech recognition when supported,
// with graceful fallback to standard Web Speech API and clear error recovery.

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    length: number;
    [index: number]: { transcript: string };
  }>;
}

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionStatic {
  new (): SpeechRecognitionLike;
  available?: (opts: { langs: string[]; processLocally?: boolean }) => Promise<
    'available' | 'downloadable' | 'downloading' | 'unavailable'
  >;
  install?: (opts: { langs: string[]; processLocally?: boolean }) => Promise<boolean>;
}

export function getSpeechRecognitionCtor(): SpeechRecognitionStatic | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionStatic;
    webkitSpeechRecognition?: SpeechRecognitionStatic;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export async function checkLocalSpeechStatus(
  bcp47: string
): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unsupported'> {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) return 'unsupported';
  if (typeof Ctor.available !== 'function') return 'unavailable';
  try {
    return await Ctor.available({ langs: [bcp47], processLocally: true });
  } catch {
    return 'unavailable';
  }
}

export async function installLocalSpeechPack(bcp47: string): Promise<boolean> {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor || typeof Ctor.install !== 'function') return false;
  try {
    return await Ctor.install({ langs: [bcp47], processLocally: true });
  } catch {
    return false;
  }
}

export function mapSpeechError(code?: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission blocked. Please allow mic access or tap a quick phrase below.';
    case 'no-speech':
      return 'No speech detected. Tap the mic and speak a little closer to your device.';
    case 'network':
      return 'Voice service needs signal right now. Use the offline emergency phrases below.';
    case 'audio-capture':
      return 'No microphone found on this device. You can type or tap a quick phrase below.';
    default:
      return 'Live voice input stopped. Tap again to retry or use the quick chips below.';
  }
}

export function speakWithBestVoice(
  text: string,
  bcp47: string,
  onStart?: () => void,
  onEnd?: () => void
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
    onEnd?.();
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = bcp47;
    utter.rate = 0.94;

    const voices = window.speechSynthesis.getVoices();
    const prefix = bcp47.split('-')[0].toLowerCase();
    const exact = voices.find((v) => v.lang.toLowerCase() === bcp47.toLowerCase());
    const partial = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (exact) utter.voice = exact;
    else if (partial) utter.voice = partial;

    utter.onstart = () => onStart?.();
    utter.onend = () => onEnd?.();
    utter.onerror = () => onEnd?.();

    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

export function stopSpeaking() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}
