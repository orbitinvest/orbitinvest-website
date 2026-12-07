import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { InvestmentPlan, LanguageCode } from '../types';
import { EN, EN_PLANS } from './locales/en';
import type { LocaleModule, LocalizedPlanCopy, TranslationBundle } from './locales/types';
import {
  DEFAULT_LANGUAGE_SETTINGS,
  getCachedClientTranslation,
  LanguageSettingsDoc,
  requestDynamicTranslation,
  subscribeLanguageSettings,
} from './translationClient';

export type { LocalizedPlanCopy, TranslationBundle };

export interface LanguageOption {
  code: LanguageCode;
  nativeName: string;
  englishName: string;
  rtl?: boolean;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'en', nativeName: 'English', englishName: 'English' },
  { code: 'es', nativeName: 'Español', englishName: 'Spanish' },
  { code: 'fr', nativeName: 'Français', englishName: 'French' },
  { code: 'de', nativeName: 'Deutsch', englishName: 'German' },
  { code: 'pt', nativeName: 'Português', englishName: 'Portuguese' },
  { code: 'ru', nativeName: 'Русский', englishName: 'Russian' },
  { code: 'it', nativeName: 'Italiano', englishName: 'Italian' },
  { code: 'nl', nativeName: 'Nederlands', englishName: 'Dutch' },
  { code: 'pl', nativeName: 'Polski', englishName: 'Polish' },
  { code: 'uk', nativeName: 'Українська', englishName: 'Ukrainian' },
  { code: 'zh-CN', nativeName: '中文（简体）', englishName: 'Mandarin Chinese' },
  { code: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi' },
  { code: 'bn', nativeName: 'বাংলা', englishName: 'Bengali' },
  { code: 'ur', nativeName: 'اردو', englishName: 'Urdu', rtl: true },
  { code: 'ja', nativeName: '日本語', englishName: 'Japanese' },
  { code: 'id', nativeName: 'Bahasa Indonesia', englishName: 'Indonesian' },
  { code: 'vi', nativeName: 'Tiếng Việt', englishName: 'Vietnamese' },
  { code: 'ko', nativeName: '한국어', englishName: 'Korean' },
  { code: 'th', nativeName: 'ไทย', englishName: 'Thai' },
  { code: 'tr', nativeName: 'Türkçe', englishName: 'Turkish' },
  { code: 'ar', nativeName: 'العربية', englishName: 'Arabic', rtl: true },
  { code: 'fa', nativeName: 'فارسی', englishName: 'Persian (Farsi)', rtl: true },
  { code: 'he', nativeName: 'עברית', englishName: 'Hebrew', rtl: true },
  { code: 'sw', nativeName: 'Kiswahili', englishName: 'Swahili' },
  { code: 'am', nativeName: 'አማርኛ', englishName: 'Amharic' },
  { code: 'ta', nativeName: 'தமிழ்', englishName: 'Tamil' },
  { code: 'ms', nativeName: 'Bahasa Melayu', englishName: 'Malay' },
];

export const VALID_LANGUAGES = new Set<LanguageCode>(SUPPORTED_LANGUAGES.map((l) => l.code));
const STORAGE_KEY = 'orbitinvest_lang_v1';

export function getLanguageOption(code: LanguageCode): LanguageOption {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code) || SUPPORTED_LANGUAGES[0];
}

export function getLanguageDisplayLabel(code: LanguageCode): string {
  const opt = getLanguageOption(code);
  return opt.nativeName === opt.englishName
    ? opt.englishName
    : `${opt.nativeName} (${opt.englishName})`;
}

// Runtime cache for lazily loaded non-English locale modules
const localeCache: Partial<Record<LanguageCode, LocaleModule>> = {
  en: { strings: EN, plans: EN_PLANS },
};

export async function loadLocaleModule(lang: LanguageCode): Promise<LocaleModule> {
  if (localeCache[lang]) {
    return localeCache[lang]!;
  }
  let mod: LocaleModule;
  try {
    switch (lang) {
      case 'es':
        mod = (await import('./locales/es')).default;
        break;
      case 'fr':
        mod = (await import('./locales/fr')).default;
        break;
      case 'de':
        mod = (await import('./locales/de')).default;
        break;
      case 'pt':
        mod = (await import('./locales/pt')).default;
        break;
      case 'ru':
        mod = (await import('./locales/ru')).default;
        break;
      case 'it':
        mod = (await import('./locales/it')).default;
        break;
      case 'nl':
        mod = (await import('./locales/nl')).default;
        break;
      case 'pl':
        mod = (await import('./locales/pl')).default;
        break;
      case 'uk':
        mod = (await import('./locales/uk')).default;
        break;
      case 'zh-CN':
        mod = (await import('./locales/zh-CN')).default;
        break;
      case 'hi':
        mod = (await import('./locales/hi')).default;
        break;
      case 'bn':
        mod = (await import('./locales/bn')).default;
        break;
      case 'ur':
        mod = (await import('./locales/ur')).default;
        break;
      case 'ja':
        mod = (await import('./locales/ja')).default;
        break;
      case 'id':
        mod = (await import('./locales/id')).default;
        break;
      case 'vi':
        mod = (await import('./locales/vi')).default;
        break;
      case 'ko':
        mod = (await import('./locales/ko')).default;
        break;
      case 'th':
        mod = (await import('./locales/th')).default;
        break;
      case 'tr':
        mod = (await import('./locales/tr')).default;
        break;
      case 'ar':
        mod = (await import('./locales/ar')).default;
        break;
      case 'fa':
        mod = (await import('./locales/fa')).default;
        break;
      case 'he':
        mod = (await import('./locales/he')).default;
        break;
      case 'sw':
        mod = (await import('./locales/sw')).default;
        break;
      case 'am':
        mod = (await import('./locales/am')).default;
        break;
      case 'ta':
        mod = (await import('./locales/ta')).default;
        break;
      case 'ms':
        mod = (await import('./locales/ms')).default;
        break;
      case 'en':
      default:
        mod = { strings: EN, plans: EN_PLANS };
        break;
    }
  } catch {
    mod = { strings: EN, plans: EN_PLANS };
  }
  localeCache[lang] = mod;
  return mod;
}

export function getLocalizedPlanCopy(
  plan: InvestmentPlan,
  language: LanguageCode
): LocalizedPlanCopy {
  const mod = localeCache[language];
  const override = language !== 'en' ? mod?.plans?.[plan.code] : undefined;
  return {
    name: override?.name || plan.name,
    subtitle: override?.subtitle || plan.subtitle,
    description: override?.description || plan.description,
    objective: override?.objective || plan.objective,
    explanation: override?.explanation || plan.explanation,
    risk_level: override?.risk_level || plan.risk_level,
    duration_label: override?.duration_label || plan.duration_label,
    risk_disclosure: override?.risk_disclosure || plan.risk_disclosure,
  };
}

function detectInitialLanguage(): LanguageCode {
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(STORAGE_KEY) as LanguageCode | null;
    if (saved && VALID_LANGUAGES.has(saved)) return saved;
    const browser = (navigator.language || 'en').toLowerCase();
    if (browser.startsWith('zh')) return 'zh-CN';
    if (browser.startsWith('iw')) return 'he';
    if (browser.startsWith('in')) return 'id';
    const short = browser.split('-')[0] as LanguageCode;
    if (VALID_LANGUAGES.has(short)) return short;
  }
  return 'en';
}

interface I18nContextValue {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode, options?: { skipRemoteSync?: boolean }) => void;
  applySyncedUserLanguage: (lang: LanguageCode | null | undefined) => void;
  registerLanguagePersistHandler: (handler: ((lang: LanguageCode) => void) | null) => void;
  languageSettings: LanguageSettingsDoc;
  availableLanguages: LanguageOption[];
  isRtl: boolean;
  t: (key: keyof TranslationBundle) => string;
  localizePlan: (plan: InvestmentPlan) => InvestmentPlan;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<LanguageCode>(detectInitialLanguage);
  const [loadedModule, setLoadedModule] = useState<LocaleModule>({ strings: EN, plans: EN_PLANS });
  const [languageSettings, setLanguageSettings] = useState<LanguageSettingsDoc>(
    DEFAULT_LANGUAGE_SETTINGS
  );
  const persistHandlerRef = useRef<((lang: LanguageCode) => void) | null>(null);

  // Subscribe to Super Admin managed supported language settings from Firestore
  useEffect(() => {
    const unsub = subscribeLanguageSettings((nextSettings) => {
      setLanguageSettings(nextSettings);
    });
    return () => unsub();
  }, []);

  const availableLanguages = useMemo(() => {
    const enabledSet = new Set<LanguageCode>(languageSettings.enabledLanguages);
    enabledSet.add('en');
    return SUPPORTED_LANGUAGES.filter((opt) => enabledSet.has(opt.code));
  }, [languageSettings.enabledLanguages]);

  // If the current language was disabled by Super Admin, revert safely to defaultLanguage
  useEffect(() => {
    const enabledSet = new Set<LanguageCode>(languageSettings.enabledLanguages);
    enabledSet.add('en');
    if (!enabledSet.has(language)) {
      const fallback = enabledSet.has(languageSettings.defaultLanguage)
        ? languageSettings.defaultLanguage
        : 'en';
      setLanguageState(fallback);
    }
  }, [language, languageSettings.enabledLanguages, languageSettings.defaultLanguage]);

  const registerLanguagePersistHandler = useCallback(
    (handler: ((lang: LanguageCode) => void) | null) => {
      persistHandlerRef.current = handler;
    },
    []
  );

  const setLanguage = useCallback(
    (lang: LanguageCode, options?: { skipRemoteSync?: boolean }) => {
      if (!VALID_LANGUAGES.has(lang)) return;
      const enabledSet = new Set<LanguageCode>(languageSettings.enabledLanguages);
      enabledSet.add('en');
      const resolvedLang = enabledSet.has(lang) ? lang : languageSettings.defaultLanguage || 'en';
      setLanguageState(resolvedLang);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(STORAGE_KEY, resolvedLang);
        } catch {
          // ignore storage errors
        }
      }
      if (!options?.skipRemoteSync && persistHandlerRef.current) {
        persistHandlerRef.current(resolvedLang);
      }
    },
    [languageSettings.enabledLanguages, languageSettings.defaultLanguage]
  );

  const applySyncedUserLanguage = useCallback(
    (lang: LanguageCode | null | undefined) => {
      if (!lang || !VALID_LANGUAGES.has(lang)) return;
      setLanguage(lang, { skipRemoteSync: true });
    },
    [setLanguage]
  );

  useEffect(() => {
    let active = true;
    if (language === 'en') {
      setLoadedModule({ strings: EN, plans: EN_PLANS });
    } else if (localeCache[language]) {
      setLoadedModule(localeCache[language]!);
    } else {
      void loadLocaleModule(language).then((mod) => {
        if (active) setLoadedModule(mod);
      });
    }
    return () => {
      active = false;
    };
  }, [language]);

  const isRtl = Boolean(getLanguageOption(language).rtl);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
      document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
    }
  }, [language, isRtl]);

  const t = useCallback(
    (key: keyof TranslationBundle): string => {
      if (language === 'en') return EN[key];
      const override = loadedModule.strings[key];
      return override && override.trim().length > 0 ? override : EN[key];
    },
    [language, loadedModule]
  );

  const localizePlan = useCallback(
    (plan: InvestmentPlan): InvestmentPlan => {
      if (language === 'en') return plan;
      const planOverride = loadedModule.plans[plan.code];
      if (!planOverride) return plan;
      return {
        ...plan,
        name: planOverride.name || plan.name,
        subtitle: planOverride.subtitle || plan.subtitle,
        description: planOverride.description || plan.description,
        objective: planOverride.objective || plan.objective,
        explanation: planOverride.explanation || plan.explanation,
        risk_level: planOverride.risk_level || plan.risk_level,
        duration_label: planOverride.duration_label || plan.duration_label,
        risk_disclosure: planOverride.risk_disclosure || plan.risk_disclosure,
      };
    },
    [language, loadedModule]
  );

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      applySyncedUserLanguage,
      registerLanguagePersistHandler,
      languageSettings,
      availableLanguages,
      isRtl,
      t,
      localizePlan,
    }),
    [
      language,
      setLanguage,
      applySyncedUserLanguage,
      registerLanguagePersistHandler,
      languageSettings,
      availableLanguages,
      isRtl,
      t,
      localizePlan,
    ]
  );

  return React.createElement(I18nContext.Provider, { value }, children);
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within LanguageProvider');
  }
  return ctx;
}

/**
 * Automatically translates any dynamic English or platform text into the customer's
 * selected language with client caching and graceful fallback to original text.
 */
export function useAutoTranslate(
  text: string | null | undefined,
  context: 'ui' | 'support' | 'notification' | 'email' | 'financial' = 'ui'
): string {
  const { language, languageSettings } = useI18n();
  const source = text ?? '';
  const shouldTranslate =
    Boolean(source.trim()) &&
    language !== 'en' &&
    languageSettings.autoTranslatePlatform !== false;

  const [translated, setTranslated] = useState<string>(() => {
    if (!shouldTranslate) return source;
    return getCachedClientTranslation(source, language) || source;
  });

  useEffect(() => {
    if (!shouldTranslate) {
      setTranslated(source);
      return;
    }
    const cached = getCachedClientTranslation(source, language);
    if (cached !== null) {
      setTranslated(cached);
      return;
    }
    setTranslated(source);
    let cancelled = false;
    void requestDynamicTranslation(source, language, context).then((result) => {
      if (!cancelled) {
        setTranslated(result || source);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [source, language, shouldTranslate, context]);

  return translated;
}

export const AutoTranslate: React.FC<{
  text: string | null | undefined;
  context?: 'ui' | 'support' | 'notification' | 'email' | 'financial';
}> = ({ text, context = 'ui' }) => {
  const translated = useAutoTranslate(text, context);
  return React.createElement(React.Fragment, null, translated);
};
