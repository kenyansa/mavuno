import { formatCents, type Booking } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, bookingsQuery, listingsQuery } from '../../api.ts';
import { ContactCard } from '../../parts/contact-card.tsx';
import { Failure } from '../../parts/form.tsx';
import { useClock, useName } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';
import { ProblemLink } from '../../parts/problem-link.tsx';
import { RateLink } from '../../parts/rate.tsx';
import { ReportPerson } from '../../parts/report.tsx';
import { useRecord } from '../../parts/record.tsx';
import { ManageBooking } from './manage-booking.tsx';

/** What buyers want from this farmer. Those that wait for an answer come first. */
export function Bookings() {
  const { t } = useTranslation();
  const { data: bookings, error, isPending } = useQuery(bookingsQuery);
  const waiting = bookings?.filter((one) => one.status === 'offered') ?? [];
  const others = bookings?.filter((one) => one.status !== 'offered') ?? [];
  return (
    <Page title={t('booking.list')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {bookings?.length === 0 && <p>{t('booking.none')}</p>}
      <Group title={t('booking.toAnswer')} bookings={waiting} />
      <Group title={t('booking.others')} bookings={others} />
    </Page>
  );
}

function Group({ title, bookings }: { title: string; bookings: Booking[] }) {
  if (!bookings.length) return null;
  return (
    <section>
      <h2 className="mt-8 text-xl font-bold">{title}</h2>
      <ul className="mt-2 divide-y divide-line/40 border-y border-line/40">
        {bookings.map((booking) => (
          <Row key={booking.id} booking={booking} />
        ))}
      </ul>
    </section>
  );
}

function Row({ booking }: { booking: Booking }) {
  const { t } = useTranslation();
  const name = useName();
  const clock = useClock();
  const record = useRecord();
  return (
    <li className="py-4">
      <h3 className="font-semibold">{name(booking.names.product)}</h3>
      <p>
        {t('booking.for', { reference: booking.reference, quantity: booking.quantity.toLocaleString('en-KE'), unit: name(booking.names.unit) })}
      </p>
      <p>{t('booking.price', { amount: formatCents(booking.valueCents) })}</p>
      <p>
        {t('order.pickup')}: {clock(booking.pickupAt)}
      </p>
      <p className="text-base text-soft">{t('booking.yourBuyer')}: {record(booking.record)}</p>
      {booking.status === 'offered' ? (
        <Answer booking={booking} />
      ) : (
        <p className="font-semibold text-soft">{t(`order.lot.${booking.status}`)}</p>
      )}
      {booking.quantityCollected !== null && <p>{t('order.collected', { quantity: booking.quantityCollected.toLocaleString('en-KE') })}</p>}
      {booking.contact && <ContactCard contact={booking.contact} title={t('booking.yourBuyer')} />}
      {booking.status === 'booked' && <p>{t('booking.bookedNote', { amount: formatCents(booking.balanceCents) })}</p>}
      <ProblemLink lot={booking} />
      <RateLink lot={booking} other="buyer" />
      <ReportPerson lot={booking} other="buyer" />
      {booking.status === 'booked' && <ManageBooking booking={booking} />}
      {booking.status === 'accepted' && (
        <p>
          {booking.paymentDueAt ? t('booking.acceptedNote', { time: clock(booking.paymentDueAt) }) : t('booking.acceptedWaiting')}
        </p>
      )}
    </li>
  );
}

function Answer({ booking }: { booking: Booking }) {
  const { t } = useTranslation();
  const clock = useClock();
  const queries = useQueryClient();
  const answer = useMutation({
    mutationFn: (accept: boolean) => api.answerLot(booking.id, accept),
    // Accepting also changes how much of the harvest can still be booked.
    onSettled: () =>
      Promise.all([bookingsQuery, listingsQuery].map(({ queryKey }) => queries.invalidateQueries({ queryKey }))),
  });
  const button = 'min-h-12 flex-1 cursor-pointer rounded-md border-2 border-leaf px-6 font-semibold aria-disabled:cursor-wait';
  const press = (accept: boolean) => {
    if (!answer.isPending) answer.mutate(accept);
  };
  return (
    <>
      <p className="text-base text-soft">{t('booking.answerBy', { time: clock(booking.respondBy) })}</p>
      <div className="mt-3 flex flex-wrap gap-4">
        <button type="button" aria-disabled={answer.isPending} onClick={() => press(true)} className={`${button} bg-leaf text-white hover:bg-leaf-dark`}>
          {t('booking.accept')}
        </button>
        <button type="button" aria-disabled={answer.isPending} onClick={() => press(false)} className={`${button} bg-white text-leaf`}>
          {t('booking.decline')}
        </button>
      </div>
      <Failure error={answer.error} />
    </>
  );
}
