import { centsPerKg, formatCents, searchSchema, type Group, type Match, type Product, type WardPlace } from '@mavuno/shared';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useSearchParams } from 'react-router';
import { productsQuery, searchQuery, wardCentreQuery, wardQuery } from '../../api.ts';
import { Failure, TextButton } from '../../parts/form.tsx';
import { useDay, useDistance, useName } from '../../parts/names.ts';
import { bigLink, orderLink } from '../../parts/order-link.ts';
import { Page } from '../../parts/page.tsx';
import type { Spot } from '../../parts/places-map.tsx';

const PlacesMap = lazy(() => import('../../parts/places-map.tsx'));

const link = 'inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4';

/** What was found. The whole search is in the address, so it can be shared, and "back" works. */
export function Results() {
  const { t } = useTranslation();
  const [asked] = useSearchParams();
  const checked = searchSchema.safeParse(Object.fromEntries(asked));
  const products = useQuery(productsQuery);
  const ward = useQuery({ ...wardQuery(checked.data?.wardId ?? 0), enabled: checked.success });
  if (!checked.success) return <Navigate to={`/search?${asked}`} replace />;
  const error = products.error ?? ward.error;
  if (error) return <Page title={t('search.title')}><Failure error={error} /></Page>;
  if (!products.data || !ward.data) return <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  const product = products.data.find((one) => one.id === checked.data.productId);
  if (!product) return <Navigate to="/search" replace />;
  return <Found asked={asked} product={product} place={ward.data} />;
}

function Found({ asked, product, place }: { asked: URLSearchParams; product: Product; place: WardPlace }) {
  const { t } = useTranslation();
  const name = useName();
  const { data, error, isPending } = useQuery(searchQuery(asked.toString()));
  const unit = product.units.find((one) => String(one.id) === asked.get('unitId'));
  const quantity = Number(asked.get('quantity'));
  return (
    <Page title={t('search.results', { product: name(product), ...place })}>
      {quantity > 0 && unit && <p>{t('search.asked', { quantity: quantity.toLocaleString('en-KE'), unit: name(unit) })}</p>}
      <Link to={`/search?${asked}`} className={link}>
        {t('search.change')}
      </Link>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {data?.total === 0 && <p className="mt-4">{t('search.none')}</p>}
      {data && (
        <p className="mt-4">
          {t('search.orAsk')}{' '}
          <Link to={`/requests/new?${asked}`} className={link}>{t('request.title')}</Link>
        </p>
      )}
      {data && data.total > 0 && (
        <>
          {data.group && unit && <Together group={data.group} asked={quantity} unit={name(unit)} wardId={place.wardId} />}
          <h2 className="mt-8 text-xl font-bold">{t('search.count', { count: data.total })}</h2>
          <p className="text-base text-soft">
            {t('search.order')} {data.matches.length < data.total && t('search.best', { shown: data.matches.length, total: data.total })}
          </p>
          <ResultsMap matches={data.matches} place={place} />
          <ul className="mt-4 divide-y divide-line/40 border-y border-line/40">
            {data.matches.map((match) => (
              <Result key={match.id} match={match} wardId={place.wardId} />
            ))}
          </ul>
        </>
      )}
    </Page>
  );
}

/** Where the results are, by ward. It opens only when asked for, to save data. */
function ResultsMap({ matches, place }: { matches: Match[]; place: WardPlace }) {
  const { t } = useTranslation();
  const distance = useDistance();
  const [isOpen, setOpen] = useState(false);
  const here = useQuery({ ...wardCentreQuery(place.wardId), enabled: isOpen });
  const spots = useMemo((): Spot[] => {
    if (!here.data) return [];
    const byWard = Map.groupBy(matches, (match) => match.place.wardId);
    return [
      { ...here.data, id: 0, size: 22, isHere: true, text: t('map.here', { ward: place.ward }) },
      ...[...byWard].flatMap(([id, [first, ...rest]]): Spot[] => {
        if (!first) return [];
        const count = rest.length + 1;
        const text = `${first.place.ward} · ${distance(first.distanceKm)} · ${t('search.count', { count })}`;
        return [{ ...first.wardCentre, id, size: 32, short: String(count), text }];
      }),
    ];
  }, [here.data, matches, place, t, distance]);
  return (
    <>
      <TextButton aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        {t(isOpen ? 'map.close' : 'map.open')}
      </TextButton>
      {isOpen && here.data && (
        <Suspense fallback={<p>{t('loading')}</p>}>
          <PlacesMap label={t('map.results')} spots={spots} closeUp />
        </Suspense>
      )}
    </>
  );
}

/** Several farmers who make up the quantity together. */
function Together({ group, asked, unit, wardId }: { group: Group; asked: number; unit: string; wardId: number }) {
  const { t } = useTranslation();
  const name = useName();
  const day = useDay();
  const distance = useDistance();
  const count = (quantity: number) => quantity.toLocaleString('en-KE');
  return (
    <section aria-labelledby="together" className="mt-8 rounded-md border-2 border-leaf bg-white p-4">
      <h2 id="together" className="text-xl font-bold">
        {t('group.title', { count: group.farmers })}
      </h2>
      <p>
        {group.enough
          ? t('group.enough', { quantity: count(asked), unit })
          : t('group.notEnough', { quantity: count(group.quantity), asked: count(asked), unit })}
      </p>
      <ul className="mt-3 divide-y divide-line/40 border-y border-line/40">
        {group.parts.map(({ match, units, cents }) => (
          <li key={match.id} className="py-2">
            <Link to={`/listings/${match.id}?wardId=${wardId}`} className={link}>
              {match.place.ward}
            </Link>
            <span className="text-base text-soft"> · {distance(match.distanceKm)}</span>
            <p className="flex flex-wrap justify-between gap-x-4">
              <span>
                {count(units)} × {name(match.names.unit)}
              </span>
              <span className="font-semibold">{formatCents(cents)}</span>
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex flex-wrap justify-between gap-x-4 font-bold">
        <span>{t('group.total')}</span>
        <span>{formatCents(group.totalCents)}</span>
      </p>
      <p className="mt-2">
        {!group.days
          ? t('group.noDays')
          : group.days.from === group.days.to
            ? t('group.oneDay', { day: day(group.days.from) })
            : t('group.days', { from: day(group.days.from), to: day(group.days.to) })}
      </p>
      {group.days && (
        <Link to={orderLink(wardId, group.parts.map(({ match, units }) => ({ listingId: match.id, quantity: units })))} className={bigLink}>
          {t('order.fromGroup')}
        </Link>
      )}
    </section>
  );
}

function Result({ match, wardId }: { match: Match; wardId: number }) {
  const { t } = useTranslation();
  const name = useName();
  const day = useDay();
  const distance = useDistance();
  const { product, variety, unit } = match.names;
  const kind = match.varietyNote ?? (variety && name(variety));
  const [photo] = match.photoIds;
  return (
    <li className="flex gap-4 py-4">
      <div className="min-w-0 flex-1">
        <h3>
          <Link to={`/listings/${match.id}?wardId=${wardId}`} className={link}>
            {name(product)}
            {kind && `, ${kind}`} · {match.place.ward}
          </Link>
        </h3>
        <p className="font-semibold">{t('search.price', { price: formatCents(match.pricePerUnitCents), unit: name(unit) })}</p>
        <p className="text-base text-soft">
          {t('search.perKg', { price: formatCents(centsPerKg(match.pricePerUnitCents, match.unitGrams)) })}
        </p>
        <p>{t('search.free', { quantity: match.quantityFree.toLocaleString('en-KE'), unit: name(unit) })}</p>
        <p>
          {distance(match.distanceKm)} · {match.place.county}
        </p>
        <p>
          {day(match.harvestFrom)} – {day(match.lastPickupDate)}
        </p>
        {match.reasons.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2 text-base font-semibold">
            {match.reasons.map((reason) => (
              <li key={reason} className="rounded-sm border border-leaf bg-white px-2 text-leaf">
                {t(`search.reason.${reason}`)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {photo && (
        <img
          src={`/api/listings/${match.id}/photos/${photo}`}
          alt=""
          loading="lazy"
          className="size-24 shrink-0 rounded-md border border-line object-cover"
        />
      )}
    </li>
  );
}
