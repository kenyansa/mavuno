import type { Agent } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { agentsQuery, api, placesQuery } from '../../api.ts';
import { Failure, Submit } from '../../parts/form.tsx';
import { Opener } from '../../parts/opener.tsx';
import { Page } from '../../parts/page.tsx';

/** Our agents, and the counties each one works in. */
export function Agents() {
  const { t } = useTranslation();
  const { data, error, isPending } = useQuery(agentsQuery);
  return (
    <Page title={t('agent.list')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {data?.length === 0 && <p>{t('agent.none')}</p>}
      <ul className="mt-2 divide-y divide-line/40 border-y border-line/40 empty:hidden">
        {data?.map((agent) => (
          <li key={agent.id} className="py-4">
            <h2 className="font-semibold">{agent.name}</h2>
            <p>{agent.counties.map((county) => county.name).join(', ') || t('agent.noCounty')}</p>
            {/* Drawn again once saved, so that it starts from what is true now. */}
            <Opener key={agent.counties.map((county) => county.id).join()} title={t('agent.choose')}><Counties agent={agent} /></Opener>
          </li>
        ))}
      </ul>
    </Page>
  );
}

function Counties({ agent }: { agent: Agent }) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const counties = useQuery(placesQuery('counties'));
  const save = useMutation({
    mutationFn: (countyIds: number[]) => api.assignCounties(agent.id, countyIds),
    onSuccess: () => queries.invalidateQueries({ queryKey: agentsQuery.queryKey }),
  });
  if (!counties.data) return counties.error ? <Failure error={counties.error} /> : <p>{t('loading')}</p>;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(new FormData(event.currentTarget).getAll('county').map(Number));
      }}
    >
      <fieldset>
        <legend className="font-semibold">{t('agent.counties')}</legend>
        <div className="sm:columns-2">
          {counties.data.map((county) => (
            <label key={county.id} className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox" name="county" value={county.id} className="size-5 shrink-0 accent-leaf"
                defaultChecked={agent.counties.some((one) => one.id === county.id)}
              />
              {county.name}
            </label>
          ))}
        </div>
      </fieldset>
      <Failure error={save.error} />
      <Submit busy={save.isPending}>{t('agent.save')}</Submit>
    </form>
  );
}
