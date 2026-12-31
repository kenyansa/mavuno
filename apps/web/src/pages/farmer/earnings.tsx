import { formatCents } from '@mavuno/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { earningsQuery } from '../../api.ts';
import { Failure } from '../../parts/form.tsx';
import { useClock } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';

/** The deposits that Mavuno has sent to this farmer, or soon will. */
export function Earnings() {
  const { t } = useTranslation();
  const clock = useClock();
  const { data: payouts, error, isPending } = useQuery(earningsQuery);
  return (
    <Page title={t('earning.list')}>
      <p>{t('earning.intro')}</p>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {payouts?.length === 0 && <p className="mt-4">{t('earning.none')}</p>}
      <ul className="mt-6 divide-y divide-line/40 border-y border-line/40 empty:hidden">
        {payouts?.map(({ id, reference, amountCents, arrived, createdAt }) => (
          <li key={id} className="py-3">
            <p className="flex flex-wrap justify-between gap-x-4 font-semibold">
              <span>{t('earning.for', { reference })}</span>
              <span>{formatCents(amountCents)}</span>
            </p>
            <p className="text-base text-soft">
              {t(arrived ? 'earning.arrived' : 'earning.waiting')} · {clock(createdAt)}
            </p>
          </li>
        ))}
      </ul>
    </Page>
  );
}
