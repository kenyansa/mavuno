import { z } from 'zod';

/** A day without a time, such as "2026-03-14". Harvests are planned by the day. */
export const daySchema = z.iso.date();

const inKenya = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', dateStyle: 'short' });

/** What day it is in Kenya, wherever the server or the phone is. */
export const todayInKenya = (now = new Date()): string => inKenya.format(now);

const DAY_AND_HOUR = { timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;

/** A moment on the clock in Kenya, such as "12 Jan, 09:00". */
export const clockInKenya = (moment: Date | string, language: 'sw' | 'en'): string =>
  new Intl.DateTimeFormat(language === 'sw' ? 'sw-KE' : 'en-GB', DAY_AND_HOUR).format(new Date(moment));

/** A day such as "12 Jan". */
export const dayInKenya = (day: string, language: 'sw' | 'en'): string =>
  new Intl.DateTimeFormat(language === 'sw' ? 'sw-KE' : 'en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${day}T00:00:00Z`));

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The Monday of the week that a day is in. */
export const mondayOf = (day: string): string => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

/** Some working days later, at the same hour in Kenya. Holidays are not known here. */
export function addWorkingDays(from: Date, days: number): Date {
  const date = new Date(from);
  for (let left = days; left > 0; ) {
    date.setUTCDate(date.getUTCDate() + 1);
    const dayOfWeek = new Date(date.getTime() + 3 * 3_600_000).getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) left -= 1;
  }
  return date;
}
