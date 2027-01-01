import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, identityQuery } from '../../api.ts';
import { Failure, TextButton } from '../../parts/form.tsx';
import { useClock } from '../../parts/names.ts';
import { OpenDetails } from '../../parts/open-details.tsx';
import { Opener } from '../../parts/opener.tsx';
import { Page } from '../../parts/page.tsx';

/** ID numbers that wait for a check, the oldest first. */
export function Identity() {
  const { t } = useTranslation();
  const clock = useClock();
  const { data, error, isPending } = useQuery(identityQuery);
  return (
    <Page title={t('identity.list')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {data?.length === 0 && <p>{t('identity.none')}</p>}
      <ul className="mt-2 divide-y divide-line/40 border-y border-line/40 empty:hidden">
        {data?.map((one) => (
          <li key={one.id} className="py-4">
            <h2 className="font-semibold">{t('identity.sent', { time: clock(one.createdAt) })}</h2>
            {one.sameId && <p className="font-semibold text-alert">{t('conduct.flag.same_id', { count: 1 })}</p>}
            <Link to={`/admin/people/${one.userId}`} className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">{t('conduct.person')}</Link>
            <Opener title={t('identity.check')}>
              <OpenDetails open={(reason) => api.openIdentity(one.id, reason)}>
                {({ name, idNumber }) => (
                  <>
                    <p className="font-semibold">{name}</p>
                    <p>{t('identity.number', { number: idNumber })}</p>
                    <Decide id={one.id} />
                  </>
                )}
              </OpenDetails>
            </Opener>
          </li>
        ))}
      </ul>
    </Page>
  );
}

function Decide({ id }: { id: string }) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const check = useMutation({
    mutationFn: (passed: boolean) => api.checkIdentity(id, passed),
    onSettled: () => queries.invalidateQueries({ queryKey: identityQuery.queryKey }),
  });
  return (
    <>
      <div className="flex flex-wrap gap-x-6">
        {[true, false].map((passed) => (
          <TextButton key={String(passed)} aria-disabled={check.isPending} onClick={() => { if (!check.isPending) check.mutate(passed); }}>
            {t(passed ? 'identity.pass' : 'identity.fail')}
          </TextButton>
        ))}
      </div>
      <Failure error={check.error} />
    </>
  );
}
