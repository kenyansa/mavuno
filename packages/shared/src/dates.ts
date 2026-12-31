import { z } from 'zod';

/** A day without a time, such as "2026-03-14". Harvests are planned by the day. */
export const daySchema = z.iso.date();

const inKenya = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', dateStyle: 'short' });

/** What day it is in Kenya, wherever the server or the phone is. */
export const todayInKenya = (now = new Date()): string => inKenya.format(now);

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The Monday of the week that a day is in. */
export const mondayOf = (day: string): string => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
