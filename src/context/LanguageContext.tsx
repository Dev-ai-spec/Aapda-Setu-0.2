import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  LANGUAGE_OPTIONS,
  getLanguageOption,
  translateKey,
  type LangCode,
  type LanguageOption,
  type TranslationKey,
} from '../data/translations.ts';
import {
  FALLBACK_EN_LOCALE,
  loadLocalePack,
  type LocalePack,
} from '../lib/i18n.ts';
import { translateText } from '../services/translator.ts';

const STORAGE_KEY = 'aapada_setu_lang';

function detectInitialLanguage(): LangCode {
  try {
    const saved =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.localStorage.getItem('bharat_drishti_lang');
    if (saved && LANGUAGE_OPTIONS.some((l) => l.code === saved)) {
      return saved as LangCode;
    }
    const navLangs = navigator.languages?.length
      ? navigator.languages
      : [navigator.language || 'en'];
    for (const raw of navLangs) {
      const code = raw.split('-')[0].toLowerCase();
      if (LANGUAGE_OPTIONS.some((l) => l.code === code)) {
        return code as LangCode;
      }
    }
  } catch {
    // ignore storage/navigator errors
  }
  return 'en';
}

interface LanguageContextValue {
  language: LangCode;
  langOption: LanguageOption;
  dir: 'ltr' | 'rtl';
  localePack: LocalePack;
  setLanguage: (code: LangCode) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  translateDynamic: (text: string) => Promise<string>;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<LangCode>(detectInitialLanguage);
  const [localePack, setLocalePack] = useState<LocalePack>(FALLBACK_EN_LOCALE);

  const langOption = useMemo(() => getLanguageOption(language), [language]);

  const setLanguage = useCallback((code: LangCode) => {
    setLanguageState(code);
    try {
      window.localStorage.setItem(STORAGE_KEY, code);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    let active = true;
    document.documentElement.lang = langOption.bcp47;
    document.documentElement.dir = langOption.dir;
    document.title = translateKey(language, 'app.title');

    void loadLocalePack(language).then((pack) => {
      if (active) setLocalePack(pack);
    });
    return () => {
      active = false;
    };
  }, [language, langOption]);

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translateKey(language, key, params),
    [language]
  );

  const translateDynamic = useCallback(
    async (text: string): Promise<string> => {
      const trimmed = text.trim();
      if (!trimmed || language === 'en') return trimmed;
      try {
        const res = await translateText(trimmed, 'en', language);
        return res.text || trimmed;
      } catch {
        return trimmed;
      }
    },
    [language]
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      langOption,
      dir: langOption.dir,
      localePack,
      setLanguage,
      t,
      translateDynamic,
    }),
    [language, langOption, localePack, setLanguage, t, translateDynamic]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
}
