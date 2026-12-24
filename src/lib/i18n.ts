export interface LocaleChip {
  label: string;
  query: string;
}

export interface LocalePack {
  code: string;
  name: string;
  nativeName: string;
  speechLang: string;
  dir: 'ltr' | 'rtl';
  ui: {
    sos: string;
    shelter: string;
    helpBot: string;
    installApp: string;
    resetView: string;
    send: string;
    sendSosHere: string;
    call112: string;
    safe: string;
    watch: string;
    alert: string;
    helpline: string;
    openShelter: string;
    tapRoute: string;
    promptHint: string;
    botTitle: string;
    botSubtitle: string;
    botGreeting: string;
    inputPlaceholder: string;
    voiceListening: string;
    voiceUnsupported: string;
    savedOffline: string;
    chips: LocaleChip[];
  };
  intents: Record<string, { keywords: string[]; reply: string }>;
}

export const SUPPORTED_LANGUAGES: Array<{ code: string; name: string; nativeName: string }> = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া' },
];

export const FALLBACK_EN_LOCALE: LocalePack = {
  code: 'en',
  name: 'English',
  nativeName: 'English',
  speechLang: 'en-IN',
  dir: 'ltr',
  ui: {
    sos: 'SOS — Get Help',
    shelter: 'Nearest Safe Shelter',
    helpBot: 'Ask Help Bot',
    installApp: 'Install App',
    resetView: 'Reset India View',
    send: 'Send',
    sendSosHere: 'Send SOS Here',
    call112: 'Call 112',
    safe: 'Safe',
    watch: 'Watch',
    alert: 'Alert',
    helpline: 'Helpline',
    openShelter: 'Nearest Open Shelter',
    tapRoute: 'Tap for Route',
    promptHint: "You're safe to tap any state. We'll find the closest open shelter.",
    botTitle: 'Help Assistant',
    botSubtitle: 'Works offline · Voice or text',
    botGreeting: "I'm here with you. Tell me what's happening or tap a quick option below.",
    inputPlaceholder: 'Type or tap the mic…',
    voiceListening: 'Listening… speak calmly.',
    voiceUnsupported: 'Voice input is not available in this browser.',
    savedOffline: 'Saved on phone — will send automatically when signal returns.',
    chips: [
      { label: 'I need rescue', query: 'medical trapped rescue' },
      { label: 'Nearest shelter', query: 'nearest shelter' },
      { label: 'Flood safety steps', query: 'flood water rising' },
      { label: 'Call 112', query: 'helpline 112' },
    ],
  },
  intents: {
    flood: {
      keywords: ['flood', 'water', 'rain', 'drown', 'submerged', 'river'],
      reply:
        'Move to higher ground right away. Keep away from electric poles and flowing water. Tap Nearest Safe Shelter below or dial 112 if water enters your home.',
    },
    earthquake: {
      keywords: ['earthquake', 'quake', 'tremor', 'shaking'],
      reply:
        'Drop down, cover your head under a sturdy table, and hold on until shaking stops. Stay away from glass and balconies. Use stairs once calm.',
    },
    cyclone: {
      keywords: ['cyclone', 'storm', 'wind', 'gale'],
      reply:
        'Stay indoors away from windows. Switch off gas and loose power plugs. Keep water, torch, and phone close.',
    },
    landslide: {
      keywords: ['landslide', 'mudslide', 'rock', 'hill', 'slope'],
      reply:
        'Move away from steep slopes and cracking walls immediately. Go to flat open ground. Call 112 or 1070 if anyone is trapped.',
    },
    heatwave_fire: {
      keywords: ['heat', 'heatwave', 'fire', 'burn', 'smoke'],
      reply:
        'For fire: stay low under smoke, exit via stairs, and dial 101 or 112. For heatwave: move to shade and sip cool ORS water.',
    },
    medical_trapped: {
      keywords: ['trapped', 'medical', 'injured', 'hurt', 'help', 'rescue'],
      reply:
        'Take a slow breath—you are not alone. Tap SOS — Get Help right now to share your live location, and call 112 immediately.',
    },
    shelter_helpline: {
      keywords: ['shelter', 'camp', 'helpline', '112', '1070', '1077', 'safe'],
      reply:
        'Dial 112 for National Emergency Rescue (free, 24/7). State Disaster Helpline is 1070 and District Helpline is 1077.',
    },
    fallback: {
      keywords: [],
      reply:
        'I am here to help. Ask about flood, earthquake, cyclone, landslide, fire, rescue, or nearest shelter—or call 112 anytime.',
    },
  },
};

const localeCache = new Map<string, LocalePack>([['en', FALLBACK_EN_LOCALE]]);

export async function loadLocalePack(code: string): Promise<LocalePack> {
  const cached = localeCache.get(code);
  if (cached && code !== 'en') return cached;
  try {
    const res = await fetch(`/locales/${code}.json`);
    if (!res.ok) return FALLBACK_EN_LOCALE;
    const data = (await res.json()) as LocalePack;
    localeCache.set(code, data);
    return data;
  } catch {
    return localeCache.get(code) ?? FALLBACK_EN_LOCALE;
  }
}

export function matchOfflineIntent(
  query: string,
  locale: LocalePack
): { intent: string; reply: string } {
  const q = query.trim().toLowerCase();
  if (!q) {
    return { intent: 'fallback', reply: locale.intents.fallback?.reply ?? FALLBACK_EN_LOCALE.intents.fallback.reply };
  }

  for (const [intentKey, def] of Object.entries(locale.intents)) {
    if (intentKey === 'fallback') continue;
    if (def.keywords.some((kw) => q.includes(kw.toLowerCase()))) {
      return { intent: intentKey, reply: def.reply };
    }
  }

  // Secondary cross-language English keyword fallback
  if (locale.code !== 'en') {
    for (const [intentKey, def] of Object.entries(FALLBACK_EN_LOCALE.intents)) {
      if (intentKey === 'fallback') continue;
      if (def.keywords.some((kw) => q.includes(kw.toLowerCase()))) {
        return {
          intent: intentKey,
          reply: locale.intents[intentKey]?.reply ?? def.reply,
        };
      }
    }
  }

  return {
    intent: 'fallback',
    reply: locale.intents.fallback?.reply ?? FALLBACK_EN_LOCALE.intents.fallback.reply,
  };
}
