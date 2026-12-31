import type { Language } from '@mavuno/shared';

interface ProductNames {
  nameEn: string;
  nameSw: string;
}

/** What each SMS needs. `secret` values are encrypted while they wait, and never kept. */
export interface Messages {
  sign_in_code: { params: { minutes: number }; secret: { code: string } };
  suggestion_approved: { params: { name: string }; secret: null };
  suggestion_merged: { params: { name: string } & ProductNames; secret: null };
  suggestion_declined: { params: { name: string }; secret: null };
  product_opened: { params: ProductNames; secret: null };
}
export type Template = keyof Messages;

type Writer<Name extends Template> = (
  values: Messages[Name]['params'] & (Messages[Name]['secret'] extends null ? unknown : Messages[Name]['secret']),
) => string;

// Under 160 plain characters, so each is one SMS. A code comes with a reminder not to share it (rule G7).
export const templates: { [Name in Template]: Record<Language, Writer<Name>> } = {
  sign_in_code: {
    en: ({ code, minutes }) =>
      `Mavuno: your code is ${code}. It works for ${minutes} minutes. Never tell it to anyone, even someone who says they are from Mavuno.`,
    sw: ({ code, minutes }) =>
      `Mavuno: nambari yako ni ${code}. Itatumika kwa dakika ${minutes}. Usimwambie mtu yeyote, hata akisema anatoka Mavuno.`,
  },
  suggestion_approved: {
    en: ({ name }) => `Mavuno: thank you. Your suggestion "${name}" is now on our list of products.`,
    sw: ({ name }) => `Mavuno: asante. Pendekezo lako "${name}" sasa liko kwenye orodha yetu ya mazao.`,
  },
  suggestion_merged: {
    en: ({ name, nameEn }) => `Mavuno: thank you. "${name}" is on our list already, as "${nameEn}".`,
    sw: ({ name, nameSw }) => `Mavuno: asante. "${name}" tayari iko kwenye orodha yetu, kama "${nameSw}".`,
  },
  suggestion_declined: {
    en: ({ name }) => `Mavuno: we cannot add "${name}" for now. Sign in to Mavuno to see why.`,
    sw: ({ name }) => `Mavuno: hatuwezi kuongeza "${name}" kwa sasa. Ingia Mavuno uone sababu.`,
  },
  product_opened: {
    en: ({ nameEn }) => `Mavuno: you asked us to tell you. ${nameEn} can now be sold and bought on Mavuno.`,
    sw: ({ nameSw }) => `Mavuno: ulituomba tukujulishe. ${nameSw} sasa inaweza kuuzwa na kununuliwa Mavuno.`,
  },
};
