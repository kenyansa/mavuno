import { formatCents, PICKUP_HOURS, placeOrderSchema, todayInKenya, valueOf, withCharges, type ListingPage, type PlaceOrder } from '@mavuno/shared';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { api, listingQuery, meQuery, ordersQuery, orderTermsQuery } from '../../api.ts';
import { Failure, Field, focusFirstError, inputStyle, Submit, typedIn } from '../../parts/form.tsx';
import { useDay, useName } from '../../parts/names.ts';
import { signInFrom } from '../../parts/next-page.ts';
import { lotsIn } from '../../parts/order-link.ts';
import { Page } from '../../parts/page.tsx';
import { Sums } from './sums.tsx';

interface Line extends ListingPage {
  quantity: number;
}

/** Checks an order before it goes to the farmers. What is ordered comes from the address of the page. */
export function OrderForm() {
  const { t } = useTranslation();
  const location = useLocation();
  const [asked] = useSearchParams();
  const wanted = lotsIn(asked);
  const wardId = Number(asked.get('wardId'));
  const me = useQuery(meQuery);
  const isBuyer = me.data?.roles.includes('buyer') ?? false;
  const listings = useQueries({ queries: wanted.map((lot) => listingQuery(lot.listingId, String(wardId))) });
  const simple = (content: ReactNode) => <Page title={t('order.title')}>{content}</Page>;

  if (me.data === null) return <Navigate to={signInFrom(location)} replace />;
  if (me.data && !isBuyer) return simple(<p>{t('order.buyersOnly')}</p>);
  if (!wanted.length || !wardId) {
    return simple(<Link to="/search" className="font-semibold text-leaf underline underline-offset-4">{t('order.again')}</Link>);
  }
  const error = me.error ?? listings.find((one) => one.error)?.error;
  if (error) return simple(<Failure error={error} />);
  const lines = listings.flatMap(({ data }, index): Line[] => (data ? [{ ...data, quantity: wanted[index]?.quantity ?? 0 }] : []));
  if (!me.data || lines.length < wanted.length) return <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  return simple(<Form lines={lines} wardId={wardId} />);
}

const latest = (days: string[]) => days.reduce((a, b) => (a > b ? a : b));
const earliest = (days: string[]) => days.reduce((a, b) => (a < b ? a : b));

function Form({ lines, wardId }: { lines: Line[]; wardId: number }) {
  const { t } = useTranslation();
  const name = useName();
  const day = useDay();
  const navigate = useNavigate();
  const queries = useQueryClient();
  const { data: terms, error } = useQuery(orderTermsQuery);
  const [wrong, setWrong] = useState(false);
  const send = useMutation({
    mutationFn: (input: PlaceOrder) => api.placeOrder(input),
    onSuccess: async ({ id }) => {
      void queries.invalidateQueries({ queryKey: ordersQuery.queryKey });
      await navigate(`/orders/${id}`, { replace: true });
    },
    // The price or the quantity may have changed: show it as it is now.
    onError: () => queries.invalidateQueries({ queryKey: ['listing'] }),
  });
  const from = latest([todayInKenya(), ...lines.map((line) => line.harvestFrom)]);
  const to = earliest(lines.map((line) => line.lastPickupDate));
  if (from > to) return <p>{t('order.noDay')}</p>;
  const limits = { from: day(from), to: day(to) };

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const chosen = typedIn(form, 'day');
    const checked = placeOrderSchema.safeParse({
      wardId,
      pickup: { day: chosen, hour: Number(typedIn(form, 'hour')) },
      lots: lines.map(({ id, quantity, pricePerUnitCents }) => ({ listingId: id, quantity, pricePerUnitCents })),
    });
    const ok = checked.success && chosen >= from && chosen <= to;
    setWrong(!ok);
    if (ok) send.mutate(checked.data);
    else focusFirstError(form);
  }
  const charged = terms ? withCharges(lines, terms) : [];
  const add = (amounts: number[]) => amounts.reduce((sum, amount) => sum + amount, 0);
  const deposit = add(charged.map((line) => line.depositCents));
  return (
    <form onSubmit={submit} noValidate>
      <ul className="mt-4 divide-y divide-line/40 border-y border-line/40">
        {lines.map((line) => (
          <li key={line.id} className="py-3">
            <Link to={`/listings/${line.id}?wardId=${wardId}`} className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">
              {name(line.names.product)} · {line.place.ward}
            </Link>
            <p className="flex flex-wrap justify-between gap-x-4">
              <span>{line.quantity.toLocaleString('en-KE')} × {name(line.names.unit)}</span>
              <span className="font-semibold">{formatCents(valueOf(line))}</span>
            </p>
          </li>
        ))}
      </ul>
      <Field label={t('order.day')} hint={t('order.dayHint', limits)} error={wrong ? t('order.dayWrong', limits) : undefined}>
        {(props) => <input {...props} type="date" name="day" min={from} max={to} className={inputStyle} />}
      </Field>
      <Field label={t('order.hour')}>
        {(props) => (
          <select {...props} name="hour" defaultValue={9} className={inputStyle}>
            {PICKUP_HOURS.map((hour) => (
              <option key={hour} value={hour}>{`${String(hour).padStart(2, '0')}:00`}</option>
            ))}
          </select>
        )}
      </Field>
      {terms && (
        <>
          <Sums valueCents={add(lines.map(valueOf))} depositCents={deposit} feeCents={add(charged.map((line) => line.feeCents))} />
          <p>{t('order.fees', { hours: terms.answerHours, minutes: terms.paymentMinutes })}</p>
        </>
      )}
      <Failure error={error ?? send.error} />
      <Submit busy={send.isPending}>{t('order.place')}</Submit>
    </form>
  );
}
