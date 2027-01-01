import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { disputesQuery } from '../../api.ts';
import { Failure } from '../../parts/form.tsx';
import { useClock } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';

/** What staff have to decide, the most urgent first. */
export function Disputes() {
  const { t } = useTranslation();
  const clock = useClock();
  const { data, error, isPending } = useQuery(disputesQuery);
  return (
    <Page title={t('dispute.list')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {data?.length === 0 && <p>{t('dispute.none')}</p>}
      {data && data.length > 0 && (
        <ul className="mt-2 divide-y divide-line/40 border-y border-line/40">
          {data.map((one) => (
            <li key={one.id} className="py-4">
              <Link to={`/admin/disputes/${one.id}`} className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">
                {one.reference}: {t(`problem.kind.${one.kind}`)}
              </Link>
              <p>{t(`problem.status.${one.status}`)}</p>
              {one.decisionDueAt && one.status !== 'decided' && <p className="text-base text-soft">{t('dispute.decideBy', { time: clock(one.decisionDueAt) })}</p>}
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
