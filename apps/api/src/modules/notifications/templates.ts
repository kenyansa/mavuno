import type { Language } from '@mavuno/shared';

/** What each SMS needs. `secret` values are encrypted while they wait, and never kept. */
export interface Messages {
  sign_in_code: { params: { minutes: number }; secret: { code: string } };
}
export type Template = keyof Messages;

type Writer<Name extends Template> = (values: Messages[Name]['params'] & Messages[Name]['secret']) => string;

// Under 160 plain characters, so each is one SMS. A code comes with a reminder not to share it (rule G7).
export const templates: { [Name in Template]: Record<Language, Writer<Name>> } = {
  sign_in_code: {
    en: ({ code, minutes }) =>
      `Mavuno: your code is ${code}. It works for ${minutes} minutes. Never tell it to anyone, even someone who says they are from Mavuno.`,
    sw: ({ code, minutes }) =>
      `Mavuno: nambari yako ni ${code}. Itatumika kwa dakika ${minutes}. Usimwambie mtu yeyote, hata akisema anatoka Mavuno.`,
  },
};
