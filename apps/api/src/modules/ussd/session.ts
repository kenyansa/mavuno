import type { Language } from '@mavuno/shared';
import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { findByPhone, provePhone } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { allProducts } from '../catalogue/index.ts';
import { badgeSteps } from './badge.ts';
import { bookingSteps } from './bookings.ts';
import { listSteps } from './list-harvest.ts';
import { listingSteps } from './listings.ts';
import { requestSteps } from './requests.ts';
import { answer, show, type Answers, type Farmer, type Next, type Screen, type Step, type Visit } from './screens.ts';
import { ussdSessions, type SessionRow } from './tables.ts';
import { texts, type Texts } from './text.ts';

const MENU = 'menu';
const CONTINUE = 'continue';
const BACK_TO_MENU = '0';
const MENU_STEPS = ['list.product', 'bookings', 'requests', 'handover', 'listings', 'badge', 'help'];
/** For numbers that we do not know. */
const USUAL_LANGUAGE: Language = 'sw';

const steps: Record<string, Step> = {
  [MENU]: ({ t }) => ({
    title: t.menu,
    choices: MENU_STEPS.map((step, index) => ({ text: t.menuItems[index] ?? '', pick: () => ({ step, answers: {} }) })),
  }),
  [CONTINUE]: ({ t, answers: { resume = MENU, ...answers } }) => ({
    title: t.continue,
    choices: [
      { text: t.continueItems[0] ?? '', pick: () => ({ step: resume, answers }) },
      { text: t.continueItems[1] ?? '', pick: () => ({ step: MENU, answers: {} }) },
    ],
  }),
  help: ({ t }) => ({
    title: t.helpTitle,
    choices: [
      { text: t.helpItems[0] ?? '', pick: () => ({ end: t.help }) },
      { text: t.helpItems[1] ?? '', pick: () => ({ step: 'report', answers: {} }) },
    ],
  }),
  ...listSteps,
  ...bookingSteps,
  ...requestSteps,
  ...listingSteps,
  ...badgeSteps,
};

const inWords = (error: unknown, t: Texts): string => {
  if (!(error instanceof Refusal)) throw error;
  const known: Partial<Record<string, string>> = t.errors;
  return known[error.code] ?? t.failed;
};

export interface UssdCall {
  sessionId: string;
  phone: string;
  /** Everything typed since dialling, with a "*" between the answers. */
  text: string;
}

/** Deals with what was typed since the last call, and gives the next screen. */
export async function dial(db: Db, keys: Keys, { sessionId, phone, text }: UssdCall): Promise<string> {
  const inputs = text === '' ? [] : text.split('*');
  return db.transaction(async (tx) => {
    // One phone's calls wait for each other, so a request that arrives twice does its work once.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('ussd ' || ${phone}::text, 0))`);
    const [known] = await tx.select().from(ussdSessions).where(eq(ussdSessions.providerSessionId, sessionId));
    if (known && known.phone !== phone) throw new Refusal(404, 'not_found');
    // Our last answer was lost on the way, so here it is again.
    if (known?.screen && (known.endedAt || inputs.length <= known.inputs)) return known.screen;

    const farmer = await findByPhone(tx, phone);
    const t = texts[farmer?.language ?? USUAL_LANGUAGE];
    if (!farmer) return `END ${t.noAccount}`;
    if (!farmer.roles.includes('farmer')) return `END ${t.notFarmer}`;
    await provePhone(tx, farmer.id);
    const session = known ?? (await begin(tx, sessionId, phone, farmer.id));
    if (!session) return `END ${t.tooOften}`;
    return walk(tx, keys, farmer, session, inputs);
  });
}

/** Starts a session, where the last one stopped if it was in the middle of listing a harvest. */
async function begin(tx: Db, providerSessionId: string, phone: string, userId: string): Promise<SessionRow | null> {
  const settings = await readSettings(tx, 'ussd_continue_hours', 'ussd_sessions_per_phone_per_hour');
  const recent = and(eq(ussdSessions.phone, phone), gt(ussdSessions.createdAt, sql`now() - interval '1 hour'`));
  if ((await tx.$count(ussdSessions, recent)) >= settings.ussd_sessions_per_phone_per_hour) return null;

  const isOpen = and(eq(ussdSessions.phone, phone), eq(ussdSessions.userId, userId), isNull(ussdSessions.endedAt));
  const [last] = await tx
    .select()
    .from(ussdSessions)
    .where(and(isOpen, gt(ussdSessions.expiresAt, sql`now()`)))
    .orderBy(desc(ussdSessions.id))
    .limit(1);
  await tx.update(ussdSessions).set({ endedAt: sql`now()` }).where(isOpen);
  let start: { step: string; answers: Answers } = { step: MENU, answers: {} };
  if (last?.step === CONTINUE) start = { step: CONTINUE, answers: last.answers };
  // With nothing chosen yet, there is nothing to go on with.
  else if (last?.step.startsWith('list.') && last.answers.productId) start = { step: CONTINUE, answers: { ...last.answers, resume: last.step } };
  const [session] = await tx
    .insert(ussdSessions)
    .values({
      providerSessionId, phone, userId,
      expiresAt: sql`now() + make_interval(hours => ${settings.ussd_continue_hours})`,
      ...start,
    })
    .returning();
  return session ?? null;
}

/** Takes each new answer to its step, saves where that leads, and gives the screen to show. */
async function walk(tx: Db, keys: Keys, farmer: Farmer, session: SessionRow, inputs: string[]): Promise<string> {
  const { ussd_screen_letters: room } = await readSettings(tx, 'ussd_screen_letters');
  const products = (await allProducts(tx)).filter((product) => product.status === 'active');
  const t = texts[farmer.language];
  let { step, answers } = session;
  let problem: string | undefined;
  let end: string | undefined;

  const look = async (): Promise<{ visit: Visit; screen: Screen }> => {
    const visit: Visit = {
      db: tx, keys, farmer, answers, t, products,
      // The word that keeps the line open does not reach the phone.
      room,
      name: (thing) => (farmer.language === 'sw' ? thing.nameSw : thing.nameEn),
    };
    // What the step was about may have gone since it was saved.
    const build = async (): Promise<Screen> => steps[step]?.(visit) ?? { end: t.failed };
    const screen = await build().catch((error: unknown) => ({ end: inWords(error, t) }));
    return { visit, screen };
  };
  const take = async (typed: string): Promise<Next> => {
    if (typed === BACK_TO_MENU && step !== MENU) return { step: MENU, answers: {} };
    const { visit, screen } = await look();
    if ('end' in screen) return screen;
    // Not in a savepoint of our own: a wrong handover code is refused, and must stay counted.
    return answer(screen, visit, step, typed).catch((error: unknown) => ({ problem: inWords(error, t) }));
  };

  for (const input of inputs.slice(session.inputs)) {
    const next = await take(input.trim());
    if ('end' in next) end = next.end;
    else if ('problem' in next) problem = next.problem;
    else ({ step, answers = {} as Answers } = next);
    // Whatever was dialled after this was meant for another screen.
    if (end !== undefined || problem !== undefined) break;
  }
  let words = end;
  if (words === undefined) {
    const { visit, screen } = await look();
    if ('end' in screen) end = words = screen.end;
    else words = show(screen, visit, step === MENU, problem);
  }
  const screen = `${end === undefined ? 'CON' : 'END'} ${words}`;
  await tx
    .update(ussdSessions)
    .set({ step, answers, screen, inputs: inputs.length, ...(end === undefined ? {} : { endedAt: sql`now()` }) })
    .where(eq(ussdSessions.id, session.id));
  return screen;
}

/** Deletes what nobody can continue any more. It holds phone numbers. */
export async function cleanUpUssd(db: Db): Promise<void> {
  await db.delete(ussdSessions).where(lt(ussdSessions.expiresAt, sql`now() - interval '1 day'`));
}
