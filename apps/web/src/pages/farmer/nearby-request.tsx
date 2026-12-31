import {
  answersRequest, formatCents, highestPrice, isWaitingToBeConfirmed, makeOfferSchema, parseShillings, todayInKenya,
  type MakeOffer, type MyListing, type NearbyRequest,
} from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { api, listingsQuery, nearbyQuery, nearbyRequestQuery } from '../../api.ts';
import { Failure, Field, focusFirstError, inputStyle, Submit, TextButton, typedIn } from '../../parts/form.tsx';
import { useDay, useName } from '../../parts/names.ts';
import { bigLink } from '../../parts/order-link.ts';
import { Page } from '../../parts/page.tsx';
import { RequestFacts } from '../../parts/request-facts.tsx';

const freeIn = (listing: MyListing) => listing.quantityBookable - listing.quantityHeld - listing.quantityBooked;

/** One request, for a farmer who may have what it asks for. */
export function NearbyRequestPage() {
  const { t } = useTranslation();
  const name = useName();
  const { id = '' } = useParams();
  const { data: request, error, isPending } = useQuery(nearbyRequestQuery(id));
  const listings = useQuery(listingsQuery);
  if (isPending || listings.isPending) return <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  if (!request || !listings.data) return <Page title={t('nearby.list')}><Failure error={error ?? listings.error} /></Page>;
  const offered = new Set(request.myOffers.map((offer) => offer.listingId));
  const mine = listings.data.filter(
    (one) =>
      one.status === 'active' && !isWaitingToBeConfirmed(one, todayInKenya()) && freeIn(one) > 0 && !offered.has(one.id) && answersRequest(one, request),
  );
  return (
    <Page title={`${name(request.names.product)}, ${request.quantity.toLocaleString('en-KE')} × ${name(request.names.unit)}`}>
      <RequestFacts request={request} />
      {request.myOffers.map((offer) => <MyOffer key={offer.id} offer={offer} />)}
      {mine.length > 0 && <OfferForm request={request} listings={mine} />}
      {mine.length === 0 && !request.myOffers.length && (
        <>
          <p>{t('nearby.noHarvest')}</p>
          <Link to="/harvests/new" className={bigLink}>{t('harvest.add')}</Link>
        </>
      )}
    </Page>
  );
}

/** Reads again what can still be offered. */
function useRefresh() {
  const queries = useQueryClient();
  return () => Promise.all([nearbyQuery, listingsQuery].map(({ queryKey }) => queries.invalidateQueries({ queryKey })));
}

function MyOffer({ offer }: { offer: NearbyRequest['myOffers'][number] }) {
  const { t } = useTranslation();
  const name = useName();
  const withdraw = useMutation({ mutationFn: () => api.withdrawOffer(offer.id), onSettled: useRefresh() });
  return (
    <section className="mt-6 rounded-md border-2 border-leaf bg-white px-4 py-3">
      <h2 className="font-bold">{t('nearby.yourOffer')}</h2>
      <p>
        {offer.quantity.toLocaleString('en-KE')} × {name(offer.names.unit)} · {t('search.price', { price: formatCents(offer.pricePerUnitCents), unit: name(offer.names.unit) })}
      </p>
      <p>{t('nearby.waiting')}</p>
      <TextButton onClick={() => { if (!withdraw.isPending) withdraw.mutate(); }}>{t('nearby.takeBack')}</TextButton>
      <Failure error={withdraw.error} />
    </section>
  );
}

function OfferForm({ request, listings }: { request: NearbyRequest; listings: MyListing[] }) {
  const { t } = useTranslation();
  const name = useName();
  const day = useDay();
  const [listingId, setListingId] = useState(listings[0]?.id);
  const [problems, setProblems] = useState<ReadonlySet<string>>(new Set());
  const send = useMutation({ mutationFn: (input: MakeOffer) => api.makeOffer(request.id, input), onSettled: useRefresh() });
  const listing = listings.find((one) => one.id === listingId) ?? listings[0];
  if (!listing) return null;
  const free = freeIn(listing);
  const most = highestPrice(request, listing.unitGrams);
  const unit = name(listing.names.unit);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const checked = makeOfferSchema.safeParse({
      listingId: listing?.id,
      quantity: Number(typedIn(form, 'quantity').replaceAll(',', '')),
      pricePerUnitCents: parseShillings(typedIn(form, 'price')) ?? Number.NaN,
    });
    const wrong = new Set(checked.error?.issues.map((issue) => String(issue.path[0])));
    if (checked.success && checked.data.quantity > free) wrong.add('quantity');
    if (checked.success && most !== null && checked.data.pricePerUnitCents > most) wrong.add('pricePerUnitCents');
    setProblems(wrong);
    if (checked.success && !wrong.size) send.mutate(checked.data);
    else focusFirstError(form);
  }
  return (
    <form onSubmit={submit} noValidate>
      <h2 className="mt-8 text-xl font-bold">{t('nearby.offer')}</h2>
      <Field label={t('nearby.fromHarvest')}>
        {(props) => (
          <select {...props} value={listing.id} onChange={(event) => setListingId(event.target.value)} className={inputStyle}>
            {listings.map((one) => (
              <option key={one.id} value={one.id}>
                {name(one.names.variety ?? one.names.product)}, {day(one.harvestFrom)}, {t('search.free', { quantity: freeIn(one).toLocaleString('en-KE'), unit: name(one.names.unit) })}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        label={t('nearby.quantity', { unit })}
        error={problems.has('quantity') ? t('nearby.quantityWrong', { most: free.toLocaleString('en-KE') }) : undefined}
      >
        {(props) => <input {...props} name="quantity" inputMode="numeric" className={inputStyle} />}
      </Field>
      <Field
        key={listing.id}
        label={t('harvest.price', { unit })}
        hint={most === null ? undefined : t('nearby.most', { price: formatCents(most) })}
        error={problems.has('pricePerUnitCents') ? t(most === null ? 'harvest.priceNeeded' : 'errors.price_too_high') : undefined}
      >
        {(props) => (
          <input {...props} name="price" inputMode="decimal" defaultValue={formatCents(listing.pricePerUnitCents).slice(4)} className={inputStyle} />
        )}
      </Field>
      <p className="mt-4">{t('nearby.promise')}</p>
      <Failure error={send.error} />
      <Submit busy={send.isPending}>{t('nearby.send')}</Submit>
    </form>
  );
}
