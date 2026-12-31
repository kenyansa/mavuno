import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { requestsQuery } from '../../api.ts';
import { Failure } from '../../parts/form.tsx';
import { useDay, useName } from '../../parts/names.ts';
import { bigLink } from '../../parts/order-link.ts';
import { Page } from '../../parts/page.tsx';

/** What this buyer has asked farmers for. */
export function Requests() {
  const { t } = useTranslation();
  const name = useName();
  const day = useDay();
  const { data: requests, error, isPending } = useQuery(requestsQuery);
  return (
    <Page title={t('request.list')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {requests?.length === 0 && <p>{t('request.none')}</p>}
      <Link to="/requests/new" className={bigLink}>{t('request.title')}</Link>
      <ul className="mt-4 divide-y divide-line/40 border-y border-line/40 empty:hidden">
        {requests?.map(({ id, names, quantity, neededBy, status, offers }) => (
          <li key={id} className="py-3">
            <Link to={`/requests/${id}`} className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">
              {name(names.product)}, {quantity.toLocaleString('en-KE')} × {name(names.unit)}
            </Link>
            <p>{t('request.by', { day: day(neededBy) })}</p>
            <p className="text-base font-semibold text-soft">
              {status === 'open' && offers.length ? t('request.offers', { count: offers.length }) : t(`request.status.${status}`)}
            </p>
          </li>
        ))}
      </ul>
    </Page>
  );
}
