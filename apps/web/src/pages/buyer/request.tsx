import { acceptOffersSchema, formatCents, inUnitOf, todayInKenya, withCharges, type AcceptOffers, type MyRequest, type OfferToBuyer } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { api, ordersQuery, orderTermsQuery, requestQuery, requestsQuery } from '../../api.ts';
import { Failure, focusFirstError, Submit, TextButton, typedIn } from '../../parts/form.tsx';
import { useDay, useDistance, useName } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';
import { PickupFields, sharedDays } from '../../parts/pickup-fields.tsx';
import { RequestFacts } from '../../parts/request-facts.tsx';
import { Sums } from './sums.tsx';

/** One request, and what farmers offer for it. */
export function Request() {
  const { t } = useTranslation();
  const name = useName();
  const { id = '' } = useParams();
  const queries = useQueryClient();
  const { data: request, error, isPending } = useQuery(requestQuery(id));
  const withdraw = useMutation({
    mutationFn: () => api.withdrawRequest(id),
    onSettled: () => queries.invalidateQueries({ queryKey: requestsQuery.queryKey }),
  });
  if (isPending) return <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  if (!request) return <Page title={t('request.list')}><Failure error={error} /></Page>;
  return (
    <Page title={`${name(request.names.product)}, ${request.quantity.toLocaleString('en-KE')} × ${name(request.names.unit)}`}>
      <p className="font-semibold text-soft" role="status">
        {request.offers.length ? t('request.offers', { count: request.offers.length }) : t(`request.status.${request.status}`)}
      </p>
      <RequestFacts request={request} />
      {request.status === 'open' && (
        <>
          <h2 className="mt-8 text-xl font-bold">{t('request.offersTitle')}</h2>
          {request.offers.length ? <Offers request={request} /> : <p>{t('request.noOffers')}</p>}
          <div className="mt-8">
            <TextButton onClick={() => { if (!withdraw.isPending) withdraw.mutate(); }}>{t('request.stop')}</TextButton>
          </div>
          <Failure error={withdraw.error} />
        </>
      )}
    </Page>
  );
}

function Offers({ request }: { request: MyRequest }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queries = useQueryClient();
  const { data: terms } = useQuery(orderTermsQuery);
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const [wrong, setWrong] = useState(false);
  const accept = useMutation({
    mutationFn: (input: AcceptOffers) => api.acceptOffers(request.id, input),
    onSuccess: async ({ id }) => {
      void queries.invalidateQueries({ queryKey: ordersQuery.queryKey });
      await navigate(`/orders/${id}`);
    },
    onSettled: () => queries.invalidateQueries({ queryKey: requestsQuery.queryKey }),
  });
  // An offer may disappear while the buyer is choosing.
  const chosen = request.offers.filter((offer) => ticked.includes(offer.id));
  const days = chosen.length ? sharedDays(todayInKenya(), chosen) : null;
  const covered = Math.floor(chosen.reduce((sum, one) => sum + inUnitOf(request, one.quantity, one.unitGrams), 0));
  const charged = terms ? withCharges(chosen, terms) : [];
  const add = (amounts: number[]) => amounts.reduce((sum, amount) => sum + amount, 0);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const pickup = { day: typedIn(form, 'day'), hour: Number(typedIn(form, 'hour')) };
    const checked = acceptOffersSchema.safeParse({ offerIds: chosen.map((offer) => offer.id), pickup });
    const ok = checked.success && days !== null && pickup.day >= days.from && pickup.day <= days.to;
    setWrong(!ok);
    if (ok) accept.mutate(checked.data);
    else focusFirstError(form);
  }
  return (
    <form onSubmit={submit} noValidate>
      <fieldset>
        <legend className="text-soft">{t('request.chooseOffers')}</legend>
        <ul className="mt-2 divide-y divide-line/40 border-y border-line/40">
          {request.offers.map((offer) => (
            <Offer
              key={offer.id}
              offer={offer}
              checked={ticked.includes(offer.id)}
              onChange={(on) => setTicked(on ? [...ticked, offer.id] : ticked.filter((one) => one !== offer.id))}
            />
          ))}
        </ul>
      </fieldset>
      {days && days.from > days.to && <p className="mt-4 font-semibold">{t('request.noDay')}</p>}
      {days && days.from <= days.to && (
        <>
          <p className="mt-4 font-semibold">
            {t('request.covered', { covered: covered.toLocaleString('en-KE'), quantity: request.quantity.toLocaleString('en-KE') })}
          </p>
          <PickupFields {...days} wrong={wrong} />
          {terms && (
            <>
              <Sums
                valueCents={add(chosen.map((one) => one.valueCents))}
                depositCents={add(charged.map((one) => one.depositCents))}
                feeCents={add(charged.map((one) => one.feeCents))}
              />
              <p>{t('request.thenPay', { minutes: terms.paymentMinutes })}</p>
            </>
          )}
          <Submit busy={accept.isPending}>{t('request.accept', { count: chosen.length })}</Submit>
        </>
      )}
      <Failure error={accept.error} />
    </form>
  );
}

function Offer({ offer, checked, onChange }: { offer: OfferToBuyer; checked: boolean; onChange: (on: boolean) => void }) {
  const { t } = useTranslation();
  const name = useName();
  const day = useDay();
  const distance = useDistance();
  return (
    <li>
      <label className="flex cursor-pointer gap-3 py-4">
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-1 size-6 shrink-0 accent-leaf" />
        <span>
          <span className="block font-semibold">
            {offer.quantity.toLocaleString('en-KE')} × {name(offer.names.unit)}
            {offer.names.variety && `, ${offer.varietyNote ?? name(offer.names.variety)}`}
          </span>
          <span className="block">
            {t('search.price', { price: formatCents(offer.pricePerUnitCents), unit: name(offer.names.unit) })} · {formatCents(offer.valueCents)}
          </span>
          <span className="block">{offer.place.ward}, {offer.place.county} · {distance(offer.distanceKm)}</span>
          <span className="block text-base text-soft">{t('request.collect', { from: day(offer.harvestFrom), to: day(offer.lastPickupDate) })}</span>
          {offer.trustLevel === 'trusted' && <span className="block text-base font-semibold text-leaf">{t('search.reason.trusted')}</span>}
        </span>
      </label>
    </li>
  );
}
