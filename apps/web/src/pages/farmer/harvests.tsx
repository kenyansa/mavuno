import { formatCents } from '@mavuno/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { listingsQuery } from '../../api.ts';
import { Failure } from '../../parts/form.tsx';
import { useDay, useName } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';

export function Harvests() {
  const { t } = useTranslation();
  const name = useName();
  const day = useDay();
  const { data: listings, error, isPending } = useQuery(listingsQuery);
  return (
    <Page title={t('harvest.list')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {listings?.length === 0 && <p>{t('harvest.none')}</p>}
      <Link
        to="/harvests/new"
        className="my-6 inline-flex min-h-12 w-full items-center justify-center rounded-md bg-leaf px-6 font-bold text-white hover:bg-leaf-dark"
      >
        {t('harvest.add')}
      </Link>
      <ul className="divide-y divide-line/40 border-y border-line/40 empty:hidden">
        {listings?.map((listing) => (
          <li key={listing.id} className="py-3">
            <Link
              to={`/harvests/${listing.id}`}
              className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4"
            >
              {name(listing.names.product)}, {listing.quantityEstimated.toLocaleString('en-KE')} × {name(listing.names.unit)}
            </Link>
            <p>
              {formatCents(listing.pricePerUnitCents)} · {day(listing.harvestFrom)}
            </p>
            <p className="text-base font-semibold text-soft">{t(`harvest.status.${listing.status}`)}</p>
          </li>
        ))}
      </ul>
    </Page>
  );
}
