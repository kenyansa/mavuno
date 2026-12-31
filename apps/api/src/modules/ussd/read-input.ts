import { addDays, MAX_QUANTITY, parseShillings, type Cents } from '@mavuno/shared';

/** A whole number of at least 1, as typed on a phone. */
export function readCount(typed: string): number | null {
  const count = /^\d{1,7}$/.test(typed) ? Number(typed) : 0;
  return count > 0 && count <= MAX_QUANTITY ? count : null;
}

const MOST_CENTS = 1_000_000_000;
export function readPrice(typed: string): Cents | null {
  const cents = parseShillings(typed);
  return cents !== null && cents > 0 && cents <= MOST_CENTS ? cents : null;
}

/** Harvests may have begun a while ago. A day further back than this must be meant for next year. */
const DAYS_BACK = 60;

/** A day typed as "0502", "5/2" or "5-2", in the year that makes sense. */
export function readDay(typed: string, today: string): string | null {
  const [, day = '', month = ''] = /^(\d{2})(\d{2})$/.exec(typed) ?? /^(\d{1,2})[/.\- ](\d{1,2})$/.exec(typed) ?? [];
  if (!day) return null;
  const thisYear = Number(today.slice(0, 4));
  for (const year of [thisYear - 1, thisYear, thisYear + 1]) {
    const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    const isReal = !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
    if (isReal && date >= addDays(today, -DAYS_BACK)) return date;
  }
  return null;
}
