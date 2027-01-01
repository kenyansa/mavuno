import { useTranslation } from 'react-i18next';
import english from '../../../../docs/rules.en.md?raw';
import swahili from '../../../../docs/rules.sw.md?raw';

const read = (text: string) => new Map(Array.from(text.matchAll(/^- \*\*(\w+)\*\* (.*)$/gm), ([, code = '', words = '']) => [code, words]));
const words = { en: read(english), sw: read(swahili) };

/** A rule as everyone reads it, such as "F4. Keep the agreed price." */
export function useRule(): (code: string) => string {
  const { i18n } = useTranslation();
  return (code) => `${code}. ${words[i18n.language === 'sw' ? 'sw' : 'en'].get(code) ?? ''}`;
}
