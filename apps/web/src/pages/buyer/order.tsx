import { formatCents, type LotStatus, type Order as OrderData } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { api, ApiFailure, isPaying, orderQuery, ordersQuery } from '../../api.ts';
import { ContactCard } from '../../parts/contact-card.tsx';
import { Failure, Submit, TextButton } from '../../parts/form.tsx';
import { useClock, useName } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';
import { ProblemLink } from '../../parts/problem-link.tsx';
import { RateLink } from '../../parts/rate.tsx';
import { ReportPerson } from '../../parts/report.tsx';
import { RecordLine } from '../../parts/record.tsx';
import { NotFound } from '../not-found.tsx';
import { ChangeBooking } from './change-booking.tsx';
import { Sums } from './sums.tsx';

/** One order, from the farmers' answers to the pickup. */
export function Order() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const { data: order, error } = useQuery(orderQuery(id));
  if (error instanceof ApiFailure && (error.code === 'not_found' || error.code === 'invalid_input')) return <NotFound />;
  if (!order) return error ? <Page title={t('order.title')}><Failure error={error} /></Page> : <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  return <Details order={order} />;
}

const GONE = new Set<LotStatus>(['declined', 'expired', 'cancelled', 'cancelled_by_buyer', 'cancelled_by_farmer', 'refunded']);

function Details({ order }: { order: OrderData }) {
  const { t } = useTranslation();
  const clock = useClock();
  const payCents = order.depositCents + order.feeCents;
  const paying = isPaying(order);
  const goesOn = order.lots.filter((lot) => !GONE.has(lot.status));
  return (
    <Page title={order.reference}>
      <div role="status">
        <p className="text-xl font-semibold">{t(`order.stage.${order.stage}`)}</p>
        {order.stage === 'waiting' && <p>{t('order.waiting')}</p>}
        {order.stage === 'to_pay' && order.paymentDueAt && (
          <p>{t('order.payBy', { amount: formatCents(payCents), time: clock(order.paymentDueAt) })}</p>
        )}
        {order.stage === 'to_pay' && paying && <p className="mt-2 font-semibold">{t('order.paying')}</p>}
        {order.stage === 'to_pay' && order.payment === 'failed' && <p className="mt-2 font-semibold text-alert">{t('order.payFailed')}</p>}
        {order.stage === 'ended' && paying && <p>{t('order.payingLate')}</p>}
      </div>
      {order.stage === 'to_pay' && !paying && <Pay id={order.id} amount={formatCents(payCents)} />}
      <ul className="mt-6 divide-y divide-line/40 border-y border-line/40">
        {order.lots.map((lot) => (
          <LotRow key={lot.id} orderId={order.id} lot={lot} />
        ))}
      </ul>
      {goesOn.length > 0 && (
        <Sums valueCents={goesOn.reduce((sum, lot) => sum + lot.valueCents, 0)} depositCents={order.depositCents} feeCents={order.feeCents} isPaid={order.stage === 'booked' || order.stage === 'ended'} />
      )}
      {order.stage === 'to_pay' && !paying && <Cancel id={order.id} />}
    </Page>
  );
}

/** Rings the buyer's own phone, where M-Pesa asks for the PIN. */
function Pay({ id, amount }: { id: string; amount: string }) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const pay = useMutation({
    mutationFn: () => api.payOrder(id),
    onSettled: () => queries.invalidateQueries({ queryKey: ordersQuery.queryKey }),
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        pay.mutate();
      }}
    >
      <Failure error={pay.error} />
      <Submit busy={pay.isPending}>{t('order.pay', { amount })}</Submit>
      <p className="mt-2 text-base text-soft">{t('order.payHint')}</p>
    </form>
  );
}

function LotRow({ orderId, lot }: { orderId: string; lot: OrderData['lots'][number] }) {
  const { t } = useTranslation();
  const name = useName();
  const clock = useClock();
  const kind = lot.varietyNote ?? (lot.names.variety && name(lot.names.variety));
  return (
    <li className="py-4">
      <h2 className="font-semibold">
        {name(lot.names.product)}
        {kind && `, ${kind}`}
      </h2>
      <p className="flex flex-wrap justify-between gap-x-4">
        <span>{lot.quantity.toLocaleString('en-KE')} × {name(lot.names.unit)}</span>
        <span className="font-semibold">{formatCents(lot.valueCents)}</span>
      </p>
      <p>{t('listing.placeValue', lot.place)}</p>
      <p>{t('order.pickup')}: {clock(lot.pickupAt)}</p>
      <p className="font-semibold text-soft">{t(`order.lot.${lot.status}`)}</p>
      {lot.quantityCollected !== null && <p>{t('order.collected', { quantity: lot.quantityCollected.toLocaleString('en-KE') })}</p>}
      {lot.status === 'cancelled_by_farmer' && <p>{t('order.allBack')}</p>}
      {lot.contact && <ContactCard contact={lot.contact} title={t('order.yourFarmer')} />}
      {lot.contact && <RecordLine record={lot.record} />}
      {lot.code && (
        <div className="mt-3 rounded-md border-2 border-leaf bg-white p-4">
          <p className="font-semibold">{t('order.code')}</p>
          <p className="font-mono text-3xl font-bold tracking-widest">{lot.code}</p>
          <p className="text-base">{t('order.codeHint', { amount: formatCents(lot.balanceCents) })}</p>
        </div>
      )}
      <ProblemLink lot={lot} />
      <RateLink lot={lot} other="farmer" />
      <ReportPerson lot={lot} other="farmer" />
      {lot.status === 'booked' && <ChangeBooking orderId={orderId} lot={lot} />}
      {lot.status === 'offered' && <p className="text-base text-soft">{t('order.answerBy', { time: clock(lot.respondBy) })}</p>}
    </li>
  );
}

function Cancel({ id }: { id: string }) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const [asked, setAsked] = useState(false);
  const cancel = useMutation({
    mutationFn: () => api.cancelOrder(id),
    onSettled: () => queries.invalidateQueries({ queryKey: ordersQuery.queryKey }),
  });
  return (
    <div>
      {asked ? (
        <div role="alert">
          <p className="font-semibold">{t('order.cancelSure')}</p>
          <p className="flex flex-wrap gap-6">
            <TextButton onClick={() => cancel.mutate()}>{t('order.cancelYes')}</TextButton>
            <TextButton onClick={() => setAsked(false)}>{t('order.cancelNo')}</TextButton>
          </p>
        </div>
      ) : (
        <TextButton onClick={() => setAsked(true)}>{t('order.cancel')}</TextButton>
      )}
      <Failure error={cancel.error} />
    </div>
  );
}
