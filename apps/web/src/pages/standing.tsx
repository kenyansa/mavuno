import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, standingQuery } from '../api.ts';
import { Failure } from '../parts/form.tsx';
import { useClock } from '../parts/names.ts';
import { Opener } from '../parts/opener.tsx';
import { Page } from '../parts/page.tsx';
import { StrikeItem } from '../parts/strike.tsx';
import { WordsForm } from '../parts/words-form.tsx';

/** Whether anything counts against this person, why, and how to appeal. */
export function Standing() {
  const { t } = useTranslation();
  const clock = useClock();
  const { data, error, isPending } = useQuery(standingQuery);
  return (
    <Page title={t('standing.title')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {data && (
        <>
          <p className="font-semibold">
            {t(`standing.now.${data.standing}`)}
            {data.until && ` ${t('standing.until', { time: clock(data.until) })}`}
          </p>
          <p className="mt-2"><Link to="/rules" className="font-semibold text-leaf underline underline-offset-4">{t('nav.rules')}</Link></p>
          {data.strikes.length > 0 && (
            <>
              <h2 className="mt-8 text-xl font-bold">{t('standing.strikes')}</h2>
              <ul className="mt-2 divide-y divide-line/40 border-y border-line/40">
                {data.strikes.map((strike) => (
                  <StrikeItem key={strike.id} strike={strike}>
                    {strike.appealUntil && (
                      <Opener title={t('standing.appeal')}>
                        <Appeal id={strike.id} until={clock(strike.appealUntil)} />
                      </Opener>
                    )}
                  </StrikeItem>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Page>
  );
}

function Appeal({ id, until }: { id: string; until: string }) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const appeal = useMutation({
    mutationFn: (reason: string) => api.appealStrike(id, reason),
    onSettled: () => queries.invalidateQueries({ queryKey: standingQuery.queryKey }),
  });
  return <WordsForm label={t('standing.why')} hint={t('standing.whyHint', { time: until })} send={t('standing.send')} work={appeal} />;
}
