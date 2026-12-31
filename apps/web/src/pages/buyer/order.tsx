import { formatCents, type Lot, type Order as OrderData } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { api, ApiFailure, orderQuery, ordersQuery } from '../../api.ts';
import { Failure, TextButton } from '../../parts/form.tsx';
import { useClock, useName } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';
import { NotFound } from '../not-found.tsx';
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

function Details({ order }: { order: OrderData }) {
  const { t } = useTranslation();
  const clock = useClock();
  const payCents = order.depositCents + order.feeCents;
  const goesOn = order.lots.filter((lot) => !['declined', 'expired', 'cancelled'].includes(lot.status));
  return (
    <Page title={order.reference}>
      <div role="status">
        <p className="text-xl font-semibold">{t(`order.stage.${order.stage}`)}</p>
        {order.stage === 'waiting' && <p>{t('order.waiting')}</p>}
        {order.stage === 'to_pay' && order.paymentDueAt && (
          <p>{t('order.payBy', { amount: formatCents(payCents), time: clock(order.paymentDueAt) })}</p>
        )}
      </div>
      {order.stage === 'to_pay' && <p className="mt-2 text-soft">{t('order.payLater')}</p>}
      <ul className="mt-6 divide-y divide-line/40 border-y border-line/40">
        {order.lots.map((lot) => (
          <LotRow key={lot.id} lot={lot} />
        ))}
      </ul>
      {goesOn.length > 0 && (
        <Sums valueCents={goesOn.reduce((sum, lot) => sum + lot.valueCents, 0)} depositCents={order.depositCents} feeCents={order.feeCents} />
      )}
      {order.stage === 'to_pay' && <Cancel id={order.id} />}
    </Page>
  );
}

function LotRow({ lot }: { lot: Lot }) {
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
