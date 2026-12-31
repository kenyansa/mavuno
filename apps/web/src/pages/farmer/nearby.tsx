import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { farmsQuery, nearbyQuery } from '../../api.ts';
import { Failure } from '../../parts/form.tsx';
import { useDay, useDistance, useName } from '../../parts/names.ts';
import { bigLink } from '../../parts/order-link.ts';
import { Page } from '../../parts/page.tsx';

/** What buyers need, near enough for this farmer's produce to arrive in good condition. */
export function Nearby() {
  const { t } = useTranslation();
  const name = useName();
  const day = useDay();
  const distance = useDistance();
  const farms = useQuery(farmsQuery);
  const { data: requests, error, isPending } = useQuery(nearbyQuery);
  const hasNoFarm = farms.data?.length === 0;
  return (
    <Page title={t('nearby.list')}>
      <p>{t('nearby.intro')}</p>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error ?? farms.error} />
      {hasNoFarm && (
        <>
          <p className="mt-4">{t('nearby.noFarm')}</p>
          <Link to="/farms/new" className={bigLink}>{t('farm.add')}</Link>
        </>
      )}
      {!hasNoFarm && requests?.length === 0 && <p className="mt-4">{t('nearby.none')}</p>}
      <ul className="mt-4 divide-y divide-line/40 border-y border-line/40 empty:hidden">
        {requests?.map(({ id, names, quantity, neededBy, place, distanceKm, myOffers }) => (
          <li key={id} className="py-3">
            <Link to={`/nearby/${id}`} className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">
              {name(names.product)}, {quantity.toLocaleString('en-KE')} × {name(names.unit)}
            </Link>
            <p>{place.ward}, {place.county} · {distance(distanceKm)}</p>
            <p>{t('request.by', { day: day(neededBy) })}</p>
            {myOffers.length > 0 && <p className="text-base font-semibold text-soft">{t('nearby.offered')}</p>}
          </li>
        ))}
      </ul>
    </Page>
  );
}
