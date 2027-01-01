import { idNumberSchema } from '@mavuno/shared';
import { hmac } from '../../lib/crypto.ts';
import { myTrust, sendIdentity } from '../trust/index.ts';
import type { Step, Visit } from './screens.ts';

/** Enough to tell whether the same number was typed twice. The number itself is never saved with the session. */
const markOf = ({ keys }: Visit, idNumber: string) => hmac(keys.identity, `ussd ${idNumber}`).toString('base64url');

export const badgeSteps: Record<string, Step> = {
  badge: async ({ db, farmer, t }) => {
    const { level, identity, farmVerified } = await myTrust(db, farmer.id);
    const title = t.badge(t.badgeLevels[level], t.badgeIdentity[identity], farmVerified ? t.badgeFarmYes : t.badgeFarmNo);
    if (identity === 'pending' || identity === 'passed') return { end: title };
    return { title, choices: t.badgeItems.map((text) => ({ text, pick: () => ({ step: 'badge.number', answers: {} }) })) };
  },
  'badge.number': async (visit) => {
    const { db, farmer, t, answers } = visit;
    const { keepYears } = await myTrust(db, farmer.id);
    return {
      title: `${answers.idDiffered ? `${t.idDiffered}\n` : ''}${t.idNumber(keepYears)}`,
      read: (typed) => {
        const checked = idNumberSchema.safeParse(typed);
        return checked.success ? { step: 'badge.again', answers: { idMark: markOf(visit, checked.data) } } : { problem: t.idWrong };
      },
    };
  },
  'badge.again': (visit) => ({
    title: visit.t.idAgain,
    read: async (typed) => {
      const { db, keys, farmer, t, answers } = visit;
      // From the start, because the mistake may have been in the first one.
      if (markOf(visit, typed) !== answers.idMark) return { step: 'badge.number', answers: { idDiffered: true } };
      await sendIdentity(db, keys, farmer.id, typed);
      return { end: t.idSent };
    },
  }),
};
