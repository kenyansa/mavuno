import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ordersQuery } from '../../api.ts';
import { Failure } from '../../parts/form.tsx';
import { useClock, useName } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';

export function Orders() {
  const { t } = useTranslation();
  const name = useName();
  const clock = useClock();
  const { data: orders, error, isPending } = useQuery(ordersQuery);
  return (
    <Page title={t('order.list')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {orders?.length === 0 && <p>{t('order.none')}</p>}
      <ul className="mt-4 divide-y divide-line/40 border-y border-line/40 empty:hidden">
        {orders?.map(({ id, reference, stage, lots }) => (
          <li key={id} className="py-3">
            <Link to={`/orders/${id}`} className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">
              {reference}: {[...new Set(lots.map((lot) => name(lot.names.product)))].join(', ')}
            </Link>
            <p>
              {t('order.farmer', { count: lots.length })}
              {lots[0] && ` · ${clock(lots[0].pickupAt)}`}
            </p>
            <p className="text-base font-semibold text-soft">{t(`order.stage.${stage}`)}</p>
          </li>
        ))}
      </ul>
    </Page>
  );
}
