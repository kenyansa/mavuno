import type { Language } from '@mavuno/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, meQuery } from '../api.ts';
import { changeLanguage } from '../text/index.ts';

const names: Record<Language, string> = { sw: 'Kiswahili', en: 'English' };

export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  const queries = useQueryClient();
  const { data: me } = useQuery(meQuery);

  async function choose(language: Language) {
    await changeLanguage(language);
    if (!me) return;
    queries.setQueryData(meQuery.queryKey, { ...me, language });
    // The page has changed already. If this fails, only the language of the next SMS is wrong.
    await api.saveLanguage(language).catch(() => undefined);
  }

  return (
    <div role="group" aria-label={t('language.label')} className="flex">
      {(['sw', 'en'] as const).map((language) => (
        <button
          key={language}
          type="button"
          lang={language}
          aria-pressed={i18n.language === language}
          onClick={() => void choose(language)}
          className="min-h-11 cursor-pointer border-b-4 border-transparent px-1.5 sm:px-2 aria-pressed:border-maize aria-pressed:font-semibold"
        >
          {/* Small phones have room only for the short form. Screen readers get both. */}
          <span className="uppercase sm:hidden">{language} </span>
          <span className="sr-only sm:not-sr-only">{names[language]}</span>
        </button>
      ))}
    </div>
  );
}
