import { z } from 'zod';

// Rule G4: contacts are shared only after a deposit. This finds the usual ways of writing a phone number,
// an email or a link in free text. A determined person can still get past it, so there is a report
// button too; but it must not refuse honest notes about dates, prices and weights.

const DIGIT_WORDS: Record<string, string> = {
  zero: '0', oh: '0', nought: '0', sifuri: '0', sufuri: '0',
  one: '1', moja: '1',
  two: '2', mbili: '2',
  three: '3', tatu: '3',
  four: '4', nne: '4',
  five: '5', tano: '5',
  six: '6', sita: '6',
  seven: '7', saba: '7',
  eight: '8', nane: '8',
  nine: '9', tisa: '9',
};

const LINK = /https?:|www\.|\b[a-z0-9-]+\.(?:com|net|org|info|me|io|app|shop|(?:co\.|or\.)?ke)\b/;
const EMAIL = /\S@\S|\b(?:at|@)\s*(?:gmail|yahoo|hotmail|outlook|icloud)\b|\bdot\s*com\b/;
const HANDLE = /(?:^|\s)@[a-z0-9_.]{3,}|\b(?:whatsapp|telegram|facebook|instagram|tiktok)\b/;
const DATE = /\b(?:20\d\d([-/.])\d{1,2}\1\d{1,2}|\d{1,2}([-/.])\d{1,2}\2(?:20)?\d\d|\d{1,2}\/20\d\d)\b/g;

/** 07..., 01..., +254... in one piece or many; or 7... without the 0. */
const PHONE = /^(?:0|(?:00)?254)[17]\d{8}$|^7\d{8}$/;

export function hasContact(text: string): boolean {
  const plain = text
    .normalize('NFKC')
    // Invisible characters that split a number without showing.
    .replaceAll(/\p{Cf}/gu, '')
    .toLowerCase();
  if (LINK.test(plain) || EMAIL.test(plain) || HANDLE.test(plain)) return true;

  const digits = plain
    .replaceAll(DATE, ' | ')
    .replaceAll(/\p{L}+/gu, (word) => DIGIT_WORDS[word] ?? word)
    // The letter O typed for a zero.
    .replaceAll(/(?<=\d)o|o(?=\d)/g, '0');
  // Digits with only spaces and punctuation between them. Words, and "|" from dates, end a run.
  return (digits.match(/\d(?:[^\p{L}|\d]{0,3}\d)*/gu) ?? []).some((run) => hidesPhone(run.match(/\d+/g) ?? []));
}

/** Whether some neighbouring groups of digits, joined, make a phone number. */
function hidesPhone(groups: string[]): boolean {
  return groups.some((_, start) => {
    let joined = '';
    for (const group of groups.slice(start)) {
      joined += group;
      if (joined.length > 14) return false;
      if (PHONE.test(joined)) return true;
    }
    return false;
  });
}

/** Marks a refusal that the person should hear the reason for. */
export const CONTACT_ISSUE = 'contact';

/** Text that other users may see. */
export const publicText = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((text) => !hasContact(text), { error: CONTACT_ISSUE });

export const optionalPublicText = (max: number) =>
  publicText(max)
    .transform((text) => (text === '' ? null : text))
    .nullable()
    .default(null);
