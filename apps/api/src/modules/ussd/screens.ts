import type { Language, Problem, Product } from '@mavuno/shared';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import type { Texts } from './text.ts';

export interface Farmer {
  id: string;
  wardId: number;
  language: Language;
}

/** What was typed so far. Saved after every step, so it holds plain values only, and never a buyer's code. */
export interface Answers {
  /** Which part of a long list is shown. */
  page?: number;
  productId?: number;
  varietyId?: number | null;
  varietyNote?: string;
  unitId?: number;
  unitGrams?: number;
  quantity?: number;
  priceCents?: number;
  harvestFrom?: string;
  harvestTo?: string;
  lastPickupDate?: string;
  /** Answers to the questions of the product. */
  asked?: Record<string, string | number>;
  bookingId?: string;
  problem?: Problem;
  requestId?: string;
  listingId?: string;
  farmId?: string;
  /** A keyed hash of an ID number, never the number. */
  idMark?: string;
  idDiffered?: boolean;
  /** The step to go on with, for someone who dialled again. */
  resume?: string;
}

export interface Visit {
  db: Db;
  keys: Keys;
  farmer: Farmer;
  answers: Answers;
  t: Texts;
  /** Letters that fit on one screen. */
  room: number;
  name: (thing: { nameEn: string; nameSw: string }) => string;
  products: Product[];
}

export interface Choice {
  text: string;
  /** Where choosing it leads. */
  pick: () => Promise<Next> | Next;
}
/** A step asks for one of a list, or for something to be typed. */
export type Screen =
  | { title: string; choices: Choice[] }
  | { title: string; read: (typed: string) => Promise<Next> | Next }
  | { end: string };

/** What to do with an answer: go to a step, ask again and say why, or end the session. */
export type Next = { step: string; answers?: Answers } | { problem: string } | { end: string };

export type Step = (visit: Visit) => Promise<Screen> | Screen;

/** "10 x Mangoes, crate" */
export const inWords = ({ name }: Visit, quantity: number, names: { product: Parameters<Visit['name']>[0]; unit: Parameters<Visit['name']>[0] }) =>
  `${quantity} x ${name(names.product)}, ${name(names.unit).toLowerCase()}`;

const MORE = '99';

/** Splits a long list into parts that fit. Numbers go on from part to part, so a number means one thing only. */
export function pagesOf(title: string, choices: readonly Choice[], room: number, t: Texts): string[][] {
  const lines = choices.map((choice, index) => `${index + 1}. ${choice.text}`);
  const frame = title.length + t.more.length + t.back.length + 3;
  const pages: string[][] = [[]];
  let used = frame;
  for (const line of lines) {
    if (pages.at(-1)?.length && used + line.length + 1 > room) {
      pages.push([]);
      used = frame;
    }
    pages.at(-1)?.push(line);
    used += line.length + 1;
  }
  return pages;
}

/** The text of a screen, without the word that keeps the line open. */
export function show(screen: Exclude<Screen, { end: string }>, visit: Visit, isMenu: boolean, problem?: string): string {
  const { t, room, answers } = visit;
  const title = problem ? `${problem}\n${screen.title}` : screen.title;
  const last = isMenu ? [] : [t.back];
  if (!('choices' in screen)) return [title, ...last].join('\n');
  const pages = pagesOf(title, screen.choices, room, t);
  const page = Math.min(answers.page ?? 0, pages.length - 1);
  const more = page < pages.length - 1 ? [t.more] : [];
  return [title, ...(pages[page] ?? []), ...more, ...last].join('\n');
}

export async function answer(screen: Exclude<Screen, { end: string }>, visit: Visit, step: string, typed: string): Promise<Next> {
  if ('read' in screen) return screen.read(typed);
  const { t, answers } = visit;
  if (typed === MORE) {
    const pages = pagesOf(screen.title, screen.choices, visit.room, t).length;
    return { step, answers: { ...answers, page: ((answers.page ?? 0) + 1) % pages } };
  }
  const choice = /^\d{1,2}$/.test(typed) ? screen.choices[Number(typed) - 1] : undefined;
  return choice ? choice.pick() : { problem: t.wrongChoice };
}
