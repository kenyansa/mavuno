import { rateSchema, SCORES, type Lot } from '@mavuno/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, bookingsQuery, ordersQuery } from '../api.ts';
import { Failure, Field, FieldError, focusFirstError, inputStyle, Submit, typedIn } from './form.tsx';
import { useClock } from './names.ts';
import { Opener } from './opener.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from './problems.ts';

/** To say how the other side did, for some days after the end. */
export function RateLink({ lot, other }: { lot: Lot; other: 'farmer' | 'buyer' }) {
  const { t } = useTranslation();
  if (!lot.rateUntil) return null;
  return (
    <Opener title={t(`rate.${other}`)}>
      <RateForm lotId={lot.id} until={lot.rateUntil} />
    </Opener>
  );
}

function RateForm({ lotId, until }: { lotId: string; until: string }) {
  const { t } = useTranslation();
  const clock = useClock();
  const queries = useQueryClient();
  const [found, setFound] = useState(NO_PROBLEMS);
  const rate = useMutation({
    mutationFn: (input: Parameters<typeof api.rate>[1]) => api.rate(lotId, input),
    onSettled: () => Promise.all([ordersQuery, bookingsQuery].map(({ queryKey }) => queries.invalidateQueries({ queryKey }))),
  });
  const problems = new Map([...foundByApi(rate.error), ...found]);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const checked = rateSchema.safeParse({ score: Number(typedIn(form, 'score')), comment: typedIn(form, 'comment') });
        setFound(foundHere(checked.error));
        if (checked.success) rate.mutate(checked.data);
        else focusFirstError(form);
      }}
    >
      <p>{t('rate.lead', { time: clock(until) })}</p>
      <fieldset className="mt-4">
        <legend className="font-semibold">{t('rate.how')}</legend>
        {SCORES.map((score) => (
          <label key={score} className="flex min-h-11 items-center gap-3">
            <input
              type="radio" name="score" value={score} className="size-5 shrink-0 accent-leaf"
              aria-invalid={problems.has('score') || undefined} aria-describedby={problems.has('score') ? `${lotId}-score` : undefined}
            />
            {t(`rate.score.s${score}`)}
          </label>
        ))}
        <FieldError id={`${lotId}-score`} error={problems.has('score') ? t('fields.choose') : undefined} />
      </fieldset>
      <Field
        label={t('rate.comment')} hint={t('rate.commentHint')} optional
        error={problems.has('comment') ? t(problems.get('comment') === 'contact' ? 'fields.contact' : 'fields.notes') : undefined}
      >
        {(props) => <textarea {...props} name="comment" rows={3} maxLength={300} className={inputStyle} />}
      </Field>
      <Failure error={rate.error} />
      <Submit busy={rate.isPending}>{t('rate.send')}</Submit>
    </form>
  );
}
