import { clockInKenya, FARMER_PROBLEMS, formatCents, reportProblemSchema, type Booking } from '@mavuno/shared';
import { reportProblem } from '../disputes/index.ts';
import { answerLot, handOver, myBookings } from '../orders/index.ts';
import { readCount } from './read-input.ts';
import { inWords, type Next, type Step, type Visit } from './screens.ts';

const OPEN = ['offered', 'accepted', 'booked'] as const;
type OpenStatus = (typeof OPEN)[number];
type OpenBooking = Booking & { status: OpenStatus };
const isOpen = (booking: Booking): booking is OpenBooking => (OPEN as readonly string[]).includes(booking.status);

/** Those that wait for an answer first. */
const openBookings = async ({ db, farmer }: Visit): Promise<OpenBooking[]> =>
  (await myBookings(db, farmer.id)).filter(isOpen).toSorted((a, b) => OPEN.indexOf(a.status) - OPEN.indexOf(b.status));

const label = (visit: Visit, { reference, quantity, names, status }: OpenBooking) =>
  `${reference} ${quantity} x ${visit.name(names.product)} (${visit.t.bookingStatus[status]})`;

const localPhone = (phone: string) => phone.replace(/^\+254/, '0');

async function chosen(visit: Visit): Promise<OpenBooking | undefined> {
  return (await openBookings(visit)).find((one) => one.id === visit.answers.bookingId);
}

export const bookingSteps: Record<string, Step> = {
  bookings: async (visit) => {
    const bookings = await openBookings(visit);
    if (!bookings.length) return { end: visit.t.noBookings };
    return {
      title: visit.t.whichBooking,
      choices: bookings.map((one) => ({ text: label(visit, one), pick: () => ({ step: 'booking', answers: { bookingId: one.id } }) })),
    };
  },
  booking: async (visit) => {
    const { db, keys, farmer, t } = visit;
    const booking = await chosen(visit);
    if (!booking) return { end: t.errors.lot_changed };
    const { reference, status, contact } = booking;
    const what = inWords(visit, booking.quantity, booking.names);
    const pickup = clockInKenya(booking.pickupAt, farmer.language);
    if (status === 'accepted') return { end: t.waiting(reference, what) };
    if (status === 'booked') {
      const who = contact ? [contact.name, contact.phone && localPhone(contact.phone)].filter(Boolean).join(', ') : '';
      return { end: t.booked(reference, what, pickup, who, formatCents(booking.balanceCents)) };
    }
    const say = async (accept: boolean): Promise<Next> => {
      await answerLot(db, keys, farmer.id, booking.id, accept);
      return { end: accept ? t.accepted : t.declined };
    };
    return {
      title: t.offered(reference, what, pickup, formatCents(booking.valueCents)),
      choices: t.offeredItems.map((text, index) => ({ text, pick: () => say(index === 0) })),
    };
  },

  report: async (visit) => {
    const { t } = visit;
    const now = new Date().toISOString();
    const possible = (await openBookings(visit)).filter((one) => one.status === 'booked' && one.reportFrom <= now);
    if (!possible.length) return { end: t.noReport };
    return {
      title: t.whichReport,
      choices: possible.map((one) => ({
        text: `${one.reference} ${one.quantity} x ${visit.name(one.names.product)}`,
        pick: () => ({ step: 'report.kind', answers: { bookingId: one.id } }),
      })),
    };
  },
  'report.kind': ({ t, answers }) => ({
    title: t.whatProblem,
    choices: FARMER_PROBLEMS.map((problem) => ({ text: t.problems[problem], pick: () => ({ step: 'report.words', answers: { ...answers, problem } }) })),
  }),
  'report.words': ({ db, keys, farmer, t, answers }) => ({
    title: t.problemWords,
    read: async (reason) => {
      const checked = reportProblemSchema.safeParse({ kind: answers.problem, reason });
      if (!checked.success) return { problem: t.problemWrong };
      await reportProblem(db, keys, farmer.id, answers.bookingId ?? '', checked.data);
      return { end: t.reported };
    },
  }),

  handover: async (visit) => {
    const { t } = visit;
    const ready = (await openBookings(visit)).filter((one) => one.status === 'booked');
    if (!ready.length) return { end: t.noHandover };
    return {
      title: t.whichHandover,
      choices: ready.map((one) => ({
        text: `${one.reference} ${one.quantity} x ${visit.name(one.names.product)}`,
        pick: () => ({ step: 'handover.quantity', answers: { bookingId: one.id } }),
      })),
    };
  },
  'handover.quantity': async (visit) => {
    const { t, answers } = visit;
    const booking = await chosen(visit);
    if (!booking) return { end: t.errors.lot_changed };
    return {
      title: t.collected(booking.reference, booking.quantity),
      read: (text) => {
        const quantity = readCount(text);
        return quantity && quantity <= booking.quantity ? { step: 'handover.code', answers: { ...answers, quantity } } : { problem: t.wrongNumber };
      },
    };
  },
  // Last, so that the code is used at once and never has to be saved.
  'handover.code': ({ db, keys, farmer, answers, t }) => ({
    title: t.code,
    read: async (code) => {
      if (!/^\d{6}$/.test(code)) return { problem: t.errors.handover_code_wrong };
      await handOver(db, keys, farmer.id, answers.bookingId ?? '', { code, quantity: answers.quantity ?? 0 });
      return { end: t.completed };
    },
  }),
};
