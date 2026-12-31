import { randomInt } from 'node:crypto';

const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const PREFIX = { payment: 'MVP', payout: 'MVO', refund: 'MVR' } as const;

/** Ours, made before M-Pesa is asked. Letters that nobody confuses when reading them out. */
export const newReference = (kind: keyof typeof PREFIX): string =>
  `${PREFIX[kind]}-${Array.from({ length: 12 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`;
