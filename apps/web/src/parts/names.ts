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
