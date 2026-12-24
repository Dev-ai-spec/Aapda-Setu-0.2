// 3-Tier Zero-API-Key Live Translation Engine for Aapada Setu
// Tier 1: Browser Built-in On-Device Translator API ('Translator' in self)
// Tier 2: Free Keyless MyMemory HTTP Fallback with UTF-8 450-byte chunking
// Tier 3: Instant Offline Emergency Dictionary (13 Indian languages)

export interface LangMeta {
  code: string;
  bcp47: string;
  name: string;
  nativeName: string;
  dir: 'ltr' | 'rtl';
}

export const TRANSLATION_LANGUAGES: LangMeta[] = [
  { code: 'en', bcp47: 'en-IN', name: 'English', nativeName: 'English', dir: 'ltr' },
  { code: 'hi', bcp47: 'hi-IN', name: 'Hindi', nativeName: 'हिन्दी', dir: 'ltr' },
  { code: 'te', bcp47: 'te-IN', name: 'Telugu', nativeName: 'తెలుగు', dir: 'ltr' },
  { code: 'ta', bcp47: 'ta-IN', name: 'Tamil', nativeName: 'தமிழ்', dir: 'ltr' },
  { code: 'bn', bcp47: 'bn-IN', name: 'Bengali', nativeName: 'বাংলা', dir: 'ltr' },
  { code: 'mr', bcp47: 'mr-IN', name: 'Marathi', nativeName: 'मराठी', dir: 'ltr' },
  { code: 'gu', bcp47: 'gu-IN', name: 'Gujarati', nativeName: 'ગુજરાતી', dir: 'ltr' },
  { code: 'kn', bcp47: 'kn-IN', name: 'Kannada', nativeName: 'ಕನ್ನಡ', dir: 'ltr' },
  { code: 'ml', bcp47: 'ml-IN', name: 'Malayalam', nativeName: 'മലയാളം', dir: 'ltr' },
  { code: 'pa', bcp47: 'pa-IN', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', dir: 'ltr' },
  { code: 'or', bcp47: 'or-IN', name: 'Odia', nativeName: 'ଓଡ଼ିଆ', dir: 'ltr' },
  { code: 'ur', bcp47: 'ur-IN', name: 'Urdu', nativeName: 'اردو', dir: 'rtl' },
  { code: 'as', bcp47: 'as-IN', name: 'Assamese', nativeName: 'অসমীয়া', dir: 'ltr' },
];

export function getLangMeta(code: string): LangMeta {
  return TRANSLATION_LANGUAGES.find((l) => l.code === code) ?? TRANSLATION_LANGUAGES[0];
}

export type TranslationTier = 'on-device' | 'mymemory' | 'offline-dict' | 'cache' | 'same';

export interface TranslationResult {
  text: string;
  sourceLanguage: string;
  targetLanguage: string;
  tier: TranslationTier;
  note?: string;
}

// Instant Offline Emergency Phrase Dictionary (13 Indian languages)
export interface EmergencyPhrase {
  id: string;
  key: 'trapped' | 'medical' | 'family' | 'shelter' | 'water';
  labels: Record<string, string>;
}

export const EMERGENCY_PHRASES: EmergencyPhrase[] = [
  {
    id: 'p-trapped',
    key: 'trapped',
    labels: {
      en: 'I am trapped, please send rescue immediately.',
      hi: 'मैं फंसा हुआ हूँ, कृपया तुरंत बचाव भेजें।',
      te: 'నేను చిక్కుకున్నాను, దయచేసి వెంటనే రెస్క్యూ పంపండి.',
      ta: 'நான் சிக்கிக் கொண்டேன், தயவுசெய்து உடனே மீட்பு அனுப்பவும்.',
      bn: 'আমি আটকে পড়েছি, দয়া করে অবিলম্বে উদ্ধার দল পাঠান।',
      mr: 'मी अडकलो आहे, कृपया ताबडतोब मदत पाठवा.',
      gu: 'હું ફસાઈ ગયો છું, કૃપા કરીને તરત જ બચાવ ટીમ મોકલો.',
      kn: 'ನಾನು ಸಿಕ್ಕಿಹಾಕಿಕೊಂಡಿದ್ದೇನೆ, ದಯವಿಟ್ಟು ತಕ್ಷಣ ರಕ್ಷಣೆ ಕಳುಹಿಸಿ.',
      ml: 'ഞാൻ കുടുങ്ങിക്കിടക്കുകയാണ്, ദയവായി ഉടൻ രക്ഷാപ്രവർത്തകരെ അയയ്ക്കൂ.',
      pa: 'ਮੈਂ ਫਸਿਆ ਹੋਇਆ ਹਾਂ, ਕਿਰਪਾ ਕਰਕੇ ਤੁਰੰਤ ਬਚਾਅ ਭੇਜੋ।',
      or: 'ମୁଁ ଫସି ରହିଛି, ଦୟାକରି ତୁରନ୍ତ ଉଦ୍ଧାରକାରୀ ଦଳ ପଠାନ୍ତୁ।',
      ur: 'میں پھنس گیا ہوں، براہ کرم فوراً ریسکیو بھیجیں۔',
      as: 'মই আবদ্ধ হৈ পৰিছো, অনুগ্ৰহ কৰি তৎক্ষণাত উদ্ধাৰকাৰী পঠাওক।',
    },
  },
  {
    id: 'p-medical',
    key: 'medical',
    labels: {
      en: 'We need medical help immediately.',
      hi: 'हमें तुरंत चिकित्सा सहायता चाहिए।',
      te: 'మాకు వెంటనే వైద్య సహాయం కావాలి.',
      ta: 'எங்களுக்கு உடனடியாக மருத்துவ உதவி தேவை.',
      bn: 'আমাদের অবিলম্বে চিকিৎসা সহায়তা প্রয়োজন।',
      mr: 'आम्हाला तातडीने वैद्यकीय मदतीची गरज आहे.',
      gu: 'અમને તાત્કાલિક તબીબી મદદની જરૂર છે.',
      kn: 'ನಮಗೆ ತಕ್ಷಣ ವೈದ್ಯಕೀಯ ಸಹಾಯ ಬೇಕು.',
      ml: 'ഞങ്ങൾക്ക് ഉടൻ വൈദ്യസഹായം ആവശ്യമാണ്.',
      pa: 'ਸਾਨੂੰ ਤੁਰੰਤ ਡਾਕਟਰੀ ਸਹਾਇਤਾ ਚਾਹੀਦੀ ਹੈ।',
      or: 'ଆମକୁ ତୁରନ୍ତ ଡାକ୍ତରୀ ସହାୟତା ଦରକାର।',
      ur: 'ہمیں فوراً طبی مدد کی ضرورت ہے۔',
      as: 'আমাক তৎক্ষণাত চিকিৎসা সহায়ৰ প্ৰয়োজন।',
    },
  },
  {
    id: 'p-family',
    key: 'family',
    labels: {
      en: 'Children and elderly people are with me.',
      hi: 'मेरे साथ बच्चे और बुजुर्ग लोग हैं।',
      te: 'నాతో పిల్లలు మరియు వృద్ధులు ఉన్నారు.',
      ta: 'என்னுடன் குழந்தைகள் மற்றும் முதியவர்கள் உள்ளனர்.',
      bn: 'আমার সাথে শিশু এবং বয়স্ক ব্যক্তিরা আছেন।',
      mr: 'माझ्यासोबत लहान मुले आणि वडीलधारी माणसे आहेत.',
      gu: 'મારી સાથે બાળકો અને વૃદ્ધ લોકો છે.',
      kn: 'ನನ್ನೊಂದಿಗೆ ಮಕ್ಕಳು ಮತ್ತು ವೃದ್ಧರು ಇದ್ದಾರೆ.',
      ml: 'എന്നോടൊപ്പം കുട്ടികളും പ്രായമായവരുമുണ്ട്.',
      pa: 'ਮੇਰੇ ਨਾਲ ਬੱਚੇ ਅਤੇ ਬਜ਼ੁਰਗ ਲੋਕ ਹਨ।',
      or: 'ମୋ ସହିତ ଶିଶୁ ଏବଂ ବୃଦ୍ଧ ବ୍ୟକ୍ତି ଅଛନ୍ତି।',
      ur: 'میرے ساتھ بچے اور بزرگ لوگ ہیں۔',
      as: 'মোৰ লগত শিশু আৰু বৃদ্ধ লোক আছে।',
    },
  },
  {
    id: 'p-shelter',
    key: 'shelter',
    labels: {
      en: 'Where is the nearest safe shelter?',
      hi: 'सबसे नजदीकी सुरक्षित आश्रय कहाँ है?',
      te: 'సమీప సురక్షిత ఆశ్రయం ఎక్కడ ఉంది?',
      ta: 'அருகிலுள்ள பாதுகாப்பான தங்குமிடம் எங்கே உள்ளது?',
      bn: 'নিকটতম নিরাপদ আশ্রয়কেন্দ্র কোথায়?',
      mr: 'जवळचे सुरक्षित निवारा केंद्र कोठे आहे?',
      gu: 'સૌથી નજીકનું સલામત આશ્રયસ્થાન ક્યાં છે?',
      kn: 'ಹತ್ತಿರದ ಸುರక్షిತ ಆಶ್ರಯ ಎಲ್ಲಿದೆ?',
      ml: 'ഏറ്റവും അടുത്തുള്ള സുരക്ഷിത അഭയകേന്ദ്രം എവിടെയാണ്?',
      pa: 'ਸਭ ਤੋਂ ਨੇੜਲਾ ਸੁਰੱਖਿਅਤ ਆਸਰਾ ਕਿੱਥੇ ਹੈ?',
      or: 'ନିକଟତମ ସୁରକ୍ଷିତ ଆଶ୍ରୟସ୍ଥଳ କେଉଁଠି ଅଛି?',
      ur: 'قریب ترین محفوظ پناہ گاہ کہاں ہے؟',
      as: 'নিকটতম সুৰক্ষিত আশ্ৰয়স্থল ক’ত আছে?',
    },
  },
  {
    id: 'p-water',
    key: 'water',
    labels: {
      en: 'Flood water is rising fast around us.',
      hi: 'हमारे चारों ओर बाढ़ का पानी तेजी से बढ़ रहा है।',
      te: 'మా చుట్టూ వరద నీరు వేగంగా పెరుగుతోంది.',
      ta: 'எங்களைச் சுற்றி வெள்ள நீர் வேகமாக உயர்ந்து வருகிறது.',
      bn: 'আমাদের চারপাশে বন্যার জল দ্রুত বাড়ছে।',
      mr: 'आमच्या सभोवताली पुराचे पाणी वेगाने वाढत आहे.',
      gu: 'અમારી આસપાસ પૂરનું પાણી ઝડપથી વધી રહ્યું છે.',
      kn: 'ನಮ್ಮ ಸುತ್ತಲೂ ಪ್ರವಾಹದ ನೀರು ವೇಗವಾಗಿ ಏರುತ್ತಿದೆ.',
      ml: 'ഞങ്ങളുടെ ചുറ്റും വെള്ളപ്പൊക്ക ജലം വേഗത്തിൽ ഉയരുകയാണ്.',
      pa: 'ਸਾਡੇ ਆਲੇ-ਦੁਆਲੇ ਹੜ੍ਹ ਦਾ ਪਾਣੀ ਤੇਜ਼ੀ ਨਾਲ ਵਧ ਰਿਹਾ ਹੈ।',
      or: 'ଆମ ଚାରିପାଖରେ ବନ୍ୟାଜଳ ଦ୍ରୁତଗତିରେ ବଢ଼ୁଛି।',
      ur: 'ہمارے اردگرد سیلاب کا پانی تیزی سے بڑھ رہا ہے۔',
      as: 'আমাৰ চাৰিওফালে বানপানীৰ স্তৰ দ্ৰুতগতিত বাঢ়ি আছে।',
    },
  },
];

// Fast local cache
const CACHE_KEY = 'aapada_setu_tx_cache_v1';

function readCache(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeCacheEntry(key: string, value: string) {
  try {
    const map = readCache();
    map[key] = value;
    const keys = Object.keys(map);
    if (keys.length > 220) {
      delete map[keys[0]];
    }
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

// Type guard interfaces for Chromium global Translator & LanguageDetector APIs (never window.ai)
interface OnDeviceTranslatorInstance {
  translate: (text: string) => Promise<string>;
  destroy?: () => void;
}

interface OnDeviceTranslatorCtor {
  availability: (opts: { sourceLanguage: string; targetLanguage: string }) => Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  create: (opts: {
    sourceLanguage: string;
    targetLanguage: string;
    monitor?: (m: EventTarget) => void;
  }) => Promise<OnDeviceTranslatorInstance>;
}

interface OnDeviceDetectorInstance {
  detect: (text: string) => Promise<Array<{ detectedLanguage: string; confidence: number }>>;
}

interface OnDeviceDetectorCtor {
  availability?: () => Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  create: () => Promise<OnDeviceDetectorInstance>;
}

function getGlobalTranslator(): OnDeviceTranslatorCtor | null {
  if (typeof self !== 'undefined' && 'Translator' in self) {
    return (self as unknown as { Translator: OnDeviceTranslatorCtor }).Translator;
  }
  return null;
}

function getGlobalDetector(): OnDeviceDetectorCtor | null {
  if (typeof self !== 'undefined' && 'LanguageDetector' in self) {
    return (self as unknown as { LanguageDetector: OnDeviceDetectorCtor }).LanguageDetector;
  }
  return null;
}

// Fast zero-cost Unicode Script Range Detector
export function detectScriptLanguage(text: string): string {
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn';
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml';
  if (/[\u0A80-\u0AFF]/.test(text)) return 'gu';
  if (/[\u0A00-\u0A7F]/.test(text)) return 'pa';
  if (/[\u0B00-\u0B7F]/.test(text)) return 'or';
  if (/[\u0600-\u06FF]/.test(text)) return 'ur';
  if (/[\u0980-\u09FF]/.test(text)) {
    return /ৰ|ৱ/.test(text) ? 'as' : 'bn';
  }
  if (/[\u0900-\u097F]/.test(text)) {
    return /ळ|झाले|आहे|मला/.test(text) ? 'mr' : 'hi';
  }
  return 'en';
}

export async function detectLanguage(text: string): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return 'en';

  if (trimmed.length > 12) {
    const Detector = getGlobalDetector();
    if (Detector) {
      try {
        const status = Detector.availability ? await Detector.availability() : 'available';
        if (status === 'available') {
          const detector = await Detector.create();
          const preds = await detector.detect(trimmed);
          const best = preds[0];
          if (best && best.confidence >= 0.45) {
            const code = best.detectedLanguage.split('-')[0].toLowerCase();
            if (TRANSLATION_LANGUAGES.some((l) => l.code === code)) return code;
          }
        }
      } catch {
        // Fall through to Unicode detector
      }
    }
  }

  return detectScriptLanguage(trimmed);
}

// Safely chunk text under 450 UTF-8 bytes for MyMemory HTTP API
export function chunkTextByUtf8Bytes(input: string, maxBytes = 450): string[] {
  const encoder = new TextEncoder();
  if (encoder.encode(input).length <= maxBytes) return [input];

  const sentences = input.split(/(?<=[.!?।॥\n])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const part of sentences) {
    const candidate = current ? `${current} ${part}` : part;
    if (encoder.encode(candidate).length <= maxBytes) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      if (encoder.encode(part).length <= maxBytes) {
        current = part;
      } else {
        // Hard split long single word/sentence by character boundary
        let sub = '';
        for (const ch of part) {
          if (encoder.encode(sub + ch).length > maxBytes) {
            if (sub) chunks.push(sub);
            sub = ch;
          } else {
            sub += ch;
          }
        }
        current = sub;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export async function getOnDeviceAvailability(
  sourceLanguage: string,
  targetLanguage: string
): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'> {
  if (sourceLanguage === targetLanguage) return 'available';
  const Translator = getGlobalTranslator();
  if (!Translator) return 'unavailable';
  try {
    return await Translator.availability({ sourceLanguage, targetLanguage });
  } catch {
    return 'unavailable';
  }
}

function lookupOfflineDictionary(text: string, targetLanguage: string): string | null {
  const clean = text.trim().toLowerCase();
  for (const phrase of EMERGENCY_PHRASES) {
    for (const val of Object.values(phrase.labels)) {
      if (val.trim().toLowerCase() === clean) {
        return phrase.labels[targetLanguage] ?? phrase.labels.en;
      }
    }
  }
  return null;
}

export async function translateText(
  text: string,
  sourceLanguage: string,
  targetLanguage: string,
  options?: {
    allowDownload?: boolean;
    onDownloadProgress?: (pct: number) => void;
  }
): Promise<TranslationResult> {
  const trimmed = text.trim();
  if (!trimmed) {
    return { text: '', sourceLanguage, targetLanguage, tier: 'same' };
  }

  const src = sourceLanguage === 'auto' ? await detectLanguage(trimmed) : sourceLanguage;
  if (src === targetLanguage) {
    return { text: trimmed, sourceLanguage: src, targetLanguage, tier: 'same' };
  }

  // Tier 3 exact match check first (instant zero-latency for urgent emergency phrases!)
  const dictHit = lookupOfflineDictionary(trimmed, targetLanguage);
  if (dictHit) {
    return { text: dictHit, sourceLanguage: src, targetLanguage, tier: 'offline-dict' };
  }

  // LocalStorage cache hit
  const cacheKey = `${src}|${targetLanguage}|${trimmed}`;
  const cached = readCache()[cacheKey];
  if (cached) {
    return { text: cached, sourceLanguage: src, targetLanguage, tier: 'cache' };
  }

  // Tier 1: Global Browser On-Device Translator API
  const Translator = getGlobalTranslator();
  if (Translator) {
    try {
      const opts = { sourceLanguage: src, targetLanguage };
      const status = await Translator.availability(opts);
      const canCreate =
        status === 'available' ||
        (Boolean(options?.allowDownload) && (status === 'downloadable' || status === 'downloading'));

      if (canCreate) {
        const translator = await Translator.create({
          ...opts,
          monitor: (m: EventTarget) => {
            m.addEventListener('downloadprogress', (ev: Event) => {
              const e = ev as unknown as { loaded?: number; total?: number };
              if (e.total && e.loaded !== undefined) {
                options?.onDownloadProgress?.(Math.min(100, Math.round((e.loaded / e.total) * 100)));
              } else if (typeof e.loaded === 'number') {
                options?.onDownloadProgress?.(Math.min(100, Math.round(e.loaded * 100)));
              }
            });
          },
        });
        const out = await translator.translate(trimmed);
        translator.destroy?.();
        if (out) {
          writeCacheEntry(cacheKey, out);
          return { text: out, sourceLanguage: src, targetLanguage, tier: 'on-device' };
        }
      }
    } catch {
      // Seamlessly fall through to Tier 2
    }
  }

  // Tier 2: Free Keyless MyMemory HTTP Fallback with UTF-8 chunking & 5s timeout
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const chunks = chunkTextByUtf8Bytes(trimmed, 450);
      const translatedChunks: string[] = [];

      for (const chunk of chunks) {
        const ctrl = new AbortController();
        const timer = window.setTimeout(() => ctrl.abort(), 5000);
        try {
          const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
            chunk
          )}&langpair=${encodeURIComponent(`${src}|${targetLanguage}`)}`;
          const res = await fetch(url, { signal: ctrl.signal });
          if (!res.ok) throw new Error('MyMemory HTTP error');
          const data = (await res.json()) as {
            responseStatus?: number;
            responseData?: { translatedText?: string };
            quotaFinished?: boolean;
          };
          if (data.quotaFinished || data.responseStatus === 429) {
            return {
              text: trimmed,
              sourceLanguage: src,
              targetLanguage,
              tier: 'offline-dict',
              note: 'Daily free translation limit reached — showing original/saved phrase.',
            };
          }
          const t = data.responseData?.translatedText?.trim();
          translatedChunks.push(t || chunk);
        } finally {
          window.clearTimeout(timer);
        }
      }

      const finalOut = translatedChunks.join(' ').trim();
      if (finalOut) {
        writeCacheEntry(cacheKey, finalOut);
        return { text: finalOut, sourceLanguage: src, targetLanguage, tier: 'mymemory' };
      }
    } catch {
      // Graceful offline fallback
    }
  }

  // Tier 3 final fallback
  return {
    text: trimmed,
    sourceLanguage: src,
    targetLanguage,
    tier: 'offline-dict',
    note: 'Showing saved/offline phrase (no live connection).',
  };
}

// Cross-language hazard intent & urgent danger keyword detector
export function detectEmergencyIntent(text: string): {
  category: 'Flood' | 'Medical' | 'Landslide' | 'Food / Water' | 'Trapped';
  urgent: boolean;
} {
  const lower = text.toLowerCase();
  const urgent =
    /trapped|drowning|bleeding|heart attack|collapse|building collapse|fire|die|stuck|help|फंस|डूबा|खून|आग|చిక్కు|రక్ష|சிக்கி|ஆபத்து|আটকে|अडक|ફસા|ಸಿಕ್ಕಿ|കുടുങ്ങി|ਫਸ|ଫସି|پھنس|আবদ্ধ/.test(
      lower
    );

  if (/trapped|stuck|rescue|collapse|फंस|बचाव|చిక్కు|சிக்கி|আটকে|अडक|ફસા|ಸಿಕ್ಕಿ|കുടുങ്ങി|ਫਸ|ଫସି|پھنس|আবদ্ধ/.test(lower)) {
    return { category: 'Trapped', urgent: true };
  }
  if (/medic|hospital|doctor|ambulance|injur|bleed|heart|fever|pregnant|चिकित्सा|अस्पताल|खून|వైద్య|மருத்துவ|চিকিৎসা|वैद्यकीय|તબીબી|ವೈದ್ಯಕೀಯ|വൈദ്യ|ਡਾਕਟਰੀ|ଡାକ୍ତରୀ|طبی/.test(lower)) {
    return { category: 'Medical', urgent };
  }
  if (/landslide|mud|rock|hill|slope|भूस्खलन|కొండచరియ|நிலச்சரிவு|ভূমিধস|दरड|ભૂસ્ખલન|ಭೂಕುಸಿತ|ഉരുൾപൊട്ടൽ|ਭੂ-ਖਿਸਕਣ|ଭୂସ୍ଖଳନ|لینڈ سلائیڈ/.test(lower)) {
    return { category: 'Landslide', urgent };
  }
  if (/food|water|hungry|drink|ration|milk|खाना|पानी|భోజనం|உணவு|খাবার|अन्न|ખોરાક|ಆಹಾರ|ഭക്ഷണം|ਖਾਣਾ|ଖାଦ୍ୟ|کھانا/.test(lower)) {
    return { category: 'Food / Water', urgent };
  }
  return { category: 'Flood', urgent };
}
