import { verifyFarmSchema } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { agentFarmsQuery, api } from '../../api.ts';
import { Failure, FieldError, focusFirstError, Submit, typedIn } from '../../parts/form.tsx';
import { foundHere, NO_PROBLEMS } from '../../parts/problems.ts';
import { useClock } from '../../parts/names.ts';
import { OpenDetails } from '../../parts/open-details.tsx';
import { Opener } from '../../parts/opener.tsx';
import { Page } from '../../parts/page.tsx';

/** Farms in the agent's counties that nobody has checked yet. */
export function FarmsToVerify() {
  const { t } = useTranslation();
  const clock = useClock();
  const { data, error, isPending } = useQuery(agentFarmsQuery);
  return (
    <Page title={t('agent.farms')}>
      <p>{t('agent.farmsLead')}</p>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {data?.length === 0 && <p className="mt-4 font-semibold">{t('agent.noFarms')}</p>}
      <ul className="mt-4 divide-y divide-line/40 border-y border-line/40 empty:hidden">
        {data?.map((farm) => (
          <li key={farm.id} className="py-4">
            <h2 className="font-semibold">{t('account.placeValue', farm.place)}</h2>
            <p className="text-base text-soft">{t(farm.hasPin ? 'farm.pinSet' : 'farm.pinMissing')} {t('agent.added', { time: clock(farm.createdAt) })}</p>
            <Opener title={t('agent.check')}>
              <OpenDetails open={(reason) => api.openFarm(farm.id, reason)}>
                {({ name, phone, pin }) => (
                  <>
                    <p className="font-semibold">{name}</p>
                    {phone && <p><a href={`tel:${phone}`} className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">{t('agent.call', { phone })}</a></p>}
                    {pin && (
                      <p>
                        <a
                          href={`https://www.openstreetmap.org/?mlat=${pin.latitude}&mlon=${pin.longitude}#map=15/${pin.latitude}/${pin.longitude}`}
                          target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4"
                        >
                          {t('agent.map')}
                        </a>
                      </p>
                    )}
                    <Verify id={farm.id} />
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

function Verify({ id }: { id: string }) {
  const { t } = useTranslation();
  const names = useId();
  const queries = useQueryClient();
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const verify = useMutation({
    mutationFn: (input: Parameters<typeof api.verifyFarm>[1]) => api.verifyFarm(id, input),
    onSuccess: () => queries.invalidateQueries({ queryKey: agentFarmsQuery.queryKey }),
  });
  return (
    <form
      noValidate
      onChange={() => setProblems(NO_PROBLEMS)}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const checked = verifyFarmSchema.safeParse({ how: typedIn(form, 'how'), noConflict: typedIn(form, 'noConflict') === 'yes' });
        setProblems(foundHere(checked.error));
        if (checked.success) verify.mutate(checked.data);
        else focusFirstError(form);
      }}
    >
      <fieldset className="mt-4">
        <legend className="font-semibold">{t('agent.how')}</legend>
        {(['visit', 'call'] as const).map((how) => (
          <label key={how} className="flex min-h-11 items-center gap-3">
            <input type="radio" name="how" value={how} className="size-5 shrink-0 accent-leaf" aria-invalid={problems.has('how') || undefined} aria-describedby={`${names}-how`} />
            {t(`agent.by.${how}`)}
          </label>
        ))}
        <FieldError id={`${names}-how`} error={problems.has('how') ? t('fields.choose') : undefined} />
      </fieldset>
      <label className="mt-4 flex items-start gap-3">
        <input
          type="checkbox" name="noConflict" value="yes" className="mt-0.5 size-6 shrink-0 accent-leaf"
          aria-invalid={problems.has('noConflict') || undefined} aria-describedby={`${names}-conflict`}
        />
        {t('agent.noConflict')}
      </label>
      <FieldError id={`${names}-conflict`} error={problems.has('noConflict') ? t('agent.noConflictWrong') : undefined} />
      <Failure error={verify.error} />
      <Submit busy={verify.isPending}>{t('agent.verify')}</Submit>
    </form>
  );
}
