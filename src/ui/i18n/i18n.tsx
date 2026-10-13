import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { de } from './locales/de';
import { en, type MessageKey, type Messages } from './locales/en';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { it } from './locales/it';
import { ja } from './locales/ja';
import { ko } from './locales/ko';
import { pt } from './locales/pt';
import { ru } from './locales/ru';
import { zh } from './locales/zh';

export const LOCALES = {
  en: { name: 'English', messages: en as Messages },
  fr: { name: 'Français', messages: fr },
  es: { name: 'Español', messages: es },
  de: { name: 'Deutsch', messages: de },
  it: { name: 'Italiano', messages: it },
  pt: { name: 'Português', messages: pt },
  zh: { name: '中文', messages: zh },
  ja: { name: '日本語', messages: ja },
  ko: { name: '한국어', messages: ko },
  ru: { name: 'Русский', messages: ru },
} as const;

export type Locale = keyof typeof LOCALES;
export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

const STORAGE_KEY = 'gimbalo:locale';

/** First supported language among the browser's preferences (`pt-BR` → `pt`), English otherwise. */
export function detectLocale(preferences: readonly string[]): Locale {
  for (const preference of preferences) {
    const base = preference.toLowerCase().split('-')[0]!;
    if (base in LOCALES) return base as Locale;
  }
  return 'en';
}

export function translator(locale: Locale): Translate {
  const messages = LOCALES[locale].messages;
  return (key, params) => {
    const template = messages[key] ?? en[key];
    return params ? template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match)) : template;
  };
}

function initialLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && saved in LOCALES) return saved as Locale;
  } catch { /* storage unavailable */ }
  return detectLocale(typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language]);
}

interface I18n {
  locale: Locale;
  t: Translate;
  setLocale: (locale: Locale) => void;
}

const I18nContext = createContext<I18n>({ locale: 'en', t: translator('en'), setLocale: () => undefined });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const value = useMemo<I18n>(() => ({
    locale,
    t: translator(locale),
    setLocale: (next) => {
      setLocaleState(next);
      try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
      document.documentElement.lang = next;
    },
  }), [locale]);
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = (): I18n => useContext(I18nContext);
export const useT = (): Translate => useContext(I18nContext).t;
