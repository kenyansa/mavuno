import { clockInKenya } from '@mavuno/shared';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

interface Named {
  nameEn: string;
  nameSw: string;
}

/** Picks the name in the current language, of things that have both in the database. */
export function useName(): (thing: Named) => string {
  const { i18n } = useTranslation();
  return (thing) => (i18n.language === 'sw' ? thing.nameSw : thing.nameEn);
}

/** Puts things in the order of their names in the current language. The API sorts by the English ones. */
export function useByName(): <Thing extends Named>(things: Thing[]) => Thing[] {
  const name = useName();
  return (things) => things.toSorted((a, b) => name(a).localeCompare(name(b)));
}

/** Picks the words in the current language, of questions that hold both. */
export function useWords(): (thing: { en: string; sw: string }) => string {
  const { i18n } = useTranslation();
  return (thing) => (i18n.language === 'sw' ? thing.sw : thing.en);
}

/** A day such as "2026-03-14", written out. */
export function useDay(): (day: string) => string {
  const { i18n } = useTranslation();
  // The day has no time zone, so both sides use the same one.
  const format = new Intl.DateTimeFormat(i18n.language === 'sw' ? 'sw-KE' : 'en-KE', { dateStyle: 'medium', timeZone: 'UTC' });
  return (day) => format.format(new Date(`${day}T00:00:00Z`));
}

/** A moment on the clock in Kenya, such as "12 Jan, 09:00". */
export function useClock(): (moment: string) => string {
  const { i18n } = useTranslation();
  return (moment) => clockInKenya(moment, i18n.language === 'sw' ? 'sw' : 'en');
}

/** How far away something is, from the centre of one ward to the centre of another. */
export function useDistance(): (km: number) => string {
  const { t } = useTranslation();
  // The same function until the language changes, so that a map is not drawn again for nothing.
  return useCallback((km) => (km === 0 ? t('search.sameWard') : t('search.away', { km })), [t]);
}
