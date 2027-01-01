import { centsPerKg, formatCents, type ListingPage } from '@mavuno/shared';
import { useQuery } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ApiFailure, listingQuery } from '../../api.ts';
import { FactList, useAnswers, type Fact } from '../../parts/facts.tsx';
import { Failure, Field, focusFirstError, inputStyle, Submit, typedIn } from '../../parts/form.tsx';
import { useDay, useDistance, useName } from '../../parts/names.ts';
import { orderLink } from '../../parts/order-link.ts';
import { Page } from '../../parts/page.tsx';
import { useRecord } from '../../parts/record.tsx';
import { ReportListing } from '../../parts/report.tsx';
import { NotFound } from '../not-found.tsx';

/** One harvest, as a buyer sees it. */
export function Listing() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const [asked] = useSearchParams();
  const { data: listing, error } = useQuery(listingQuery(id, asked.get('wardId')));
  if (error instanceof ApiFailure && (error.code === 'not_found' || error.code === 'invalid_input')) return <NotFound />;
  if (error) return <Page title={t('search.title')}><Failure error={error} /></Page>;
  if (!listing) return <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  return <Details listing={listing} />;
}

function Details({ listing }: { listing: ListingPage }) {
  const { t } = useTranslation();
  const name = useName();
  const day = useDay();
  const answers = useAnswers(listing.productId, listing.answers);
  const { product, variety, unit } = listing.names;
  const free = `${listing.quantityFree.toLocaleString('en-KE')} × ${name(unit)}`;
  const distance = useDistance();
  const record = useRecord();
  const away = listing.distanceKm === null ? '' : `. ${distance(listing.distanceKm)}`;
  const facts: Fact[] = [
    ...(variety ? [[t('harvest.variety'), listing.varietyNote ?? name(variety)] satisfies Fact] : []),
    [t('harvest.pricePerUnit'), `${formatCents(listing.pricePerUnitCents)} (${t('search.perKg', { price: formatCents(centsPerKg(listing.pricePerUnitCents, listing.unitGrams)) })})`],
    [t('listing.free'), listing.harvestConfirmed ? free : `${free}. ${t('listing.more')}`],
    [t('harvest.weight'), `${listing.unitGrams / 1000} kg`],
    ...answers,
    [t('listing.when'), `${day(listing.harvestFrom)} – ${day(listing.harvestTo)}`],
    [t('harvest.lastDay'), day(listing.lastPickupDate)],
    [t('listing.place'), t('listing.placeValue', listing.place) + away],
    [t('listing.farmer'), t(`listing.trust.${listing.trustLevel}`) + (listing.farmVerified ? `. ${t('listing.farmVerified')}` : '')],
    [t('record.title'), record(listing.record)],
    ...(listing.notes ? [[t('harvest.notes'), listing.notes] satisfies Fact] : []),
  ];
  return (
    <Page title={name(product)}>
      {listing.tooFar && (
        <p className="mt-4 rounded-md border-2 border-alert bg-white px-4 py-3 font-semibold text-alert">{t('listing.tooFar')}</p>
      )}
      {listing.photoIds.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-4">
          {listing.photoIds.map((id, index) => (
            <li key={id}>
              <img
                src={`/api/listings/${listing.id}/photos/${id}`}
                alt={t('photo.alt', { number: index + 1 })}
                className="aspect-square w-full rounded-md border border-line object-cover"
              />
            </li>
          ))}
        </ul>
      )}
      <FactList facts={facts} />
      <p>{t('listing.private')}</p>
      {!listing.tooFar && <Book listing={listing} />}
      <div className="mt-8">
        <ReportListing id={listing.id} />
      </div>
    </Page>
  );
}

/** How much, and then on to the order. Without a place in the address, it goes to the ward of the harvest itself. */
function Book({ listing }: { listing: ListingPage }) {
  const { t } = useTranslation();
  const name = useName();
  const navigate = useNavigate();
  const [asked] = useSearchParams();
  const [wrong, setWrong] = useState(false);
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const quantity = Number(typedIn(form, 'quantity').replaceAll(',', ''));
    const ok = Number.isInteger(quantity) && quantity >= 1 && quantity <= listing.quantityFree;
    setWrong(!ok);
    if (!ok) return focusFirstError(form);
    const wardId = Number(asked.get('wardId')) || listing.place.wardId;
    void navigate(orderLink(wardId, [{ listingId: listing.id, quantity }]));
  }
  return (
    <form onSubmit={submit} noValidate>
      <Field
        label={t('order.howMany', { unit: name(listing.names.unit) })}
        error={wrong ? t('order.quantityWrong', { most: listing.quantityFree.toLocaleString('en-KE') }) : undefined}
      >
        {(props) => <input {...props} name="quantity" inputMode="numeric" className={inputStyle} />}
      </Field>
      <Submit busy={false}>{t('order.start')}</Submit>
    </form>
  );
}
