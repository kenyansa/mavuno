import { LANGUAGES, type Language } from '@mavuno/shared';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { en } from './en.ts';
import { sw } from './sw.ts';

/** The same keys as English, so that a missing translation does not compile. */
type Same<Text> = { readonly [Key in keyof Text]: Text[Key] extends string ? string : Same<Text[Key]> };
export type Words = Same<typeof en>;

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: { translation: typeof en };
  }
}

const KEY = 'mavuno-language';
const isLanguage = (value: string | null): value is Language => LANGUAGES.some((language) => language === value);

function firstLanguage(): Language {
  const saved = localStorage.getItem(KEY);
  if (isLanguage(saved)) return saved;
  return navigator.language.startsWith('sw') ? 'sw' : 'en';
}

export const currentLanguage = (): Language => (i18next.language === 'sw' ? 'sw' : 'en');

export async function changeLanguage(language: Language): Promise<void> {
  localStorage.setItem(KEY, language);
  await i18next.changeLanguage(language);
}

// Screen readers pick their voice by this.
i18next.on('languageChanged', (language) => (document.documentElement.lang = language));

await i18next.use(initReactI18next).init({
  resources: { en: { translation: en }, sw: { translation: sw } },
  lng: firstLanguage(),
  // React already makes text safe.
  interpolation: { escapeValue: false },
});
