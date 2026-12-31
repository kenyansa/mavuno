import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { farmsQuery } from '../../api.ts';
import { Failure } from '../../parts/form.tsx';
import { Page } from '../../parts/page.tsx';

export function Farms() {
  const { t } = useTranslation();
  const { data: farms, error, isPending } = useQuery(farmsQuery);
  return (
    <Page title={t('farm.list')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {farms?.length === 0 && <p>{t('farm.none')}</p>}
      <ul className="mt-4 divide-y divide-line/40 border-y border-line/40 empty:hidden">
        {farms?.map((farm) => (
          <li key={farm.id} className="py-3">
            <Link to={`/farms/${farm.id}`} className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">
              {farm.name ?? t('farm.unnamed', farm.place)}
            </Link>
            <p>{t('account.placeValue', farm.place)}</p>
            <p className="text-base text-soft">
              {t(farm.pin ? 'farm.pinSet' : 'farm.pinMissing')} {farm.verified && t('farm.verified')}
            </p>
          </li>
        ))}
      </ul>
      <Link
        to="/farms/new"
        className="mt-8 inline-flex min-h-12 w-full items-center justify-center rounded-md bg-leaf px-6 font-bold text-white hover:bg-leaf-dark"
      >
        {t('farm.add')}
      </Link>
    </Page>
  );
}
