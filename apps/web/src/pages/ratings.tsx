import type { SCORES } from '@mavuno/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { myRatingsQuery } from '../api.ts';
import { Failure } from '../parts/form.tsx';
import { Page } from '../parts/page.tsx';
import { useRecord } from '../parts/record.tsx';

/** What others said about this person, and how they stand. */
export function Ratings() {
  const { t } = useTranslation();
  const record = useRecord();
  const { data, error, isPending } = useQuery(myRatingsQuery);
  return (
    <Page title={t('rate.mine')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {data && (
        <>
          <p className="font-semibold">{record(data.record)}</p>
          <p className="mt-2 text-base text-soft">{t('rate.mineHint')}</p>
          {data.ratings.length > 0 && (
            <ul className="mt-6 divide-y divide-line/40 border-y border-line/40">
              {data.ratings.map((one) => (
                <li key={one.id} className="py-4">
                  <h2 className="font-semibold">{one.score}. {t(`rate.score.s${one.score as (typeof SCORES)[number]}`)}</h2>
                  {one.comment && <p className="break-words">{one.comment}</p>}
                  <p className="text-base text-soft">{t('earning.for', { reference: one.reference })}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Page>
  );
}
