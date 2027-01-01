import { LISTING_REPORTS, LOT_REPORTS, sendReportSchema, type Lot, type ReportKind } from '@mavuno/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, meQuery } from '../api.ts';
import { Failure, Field, FieldError, focusFirstError, inputStyle, Submit, typedIn } from './form.tsx';
import { Opener } from './opener.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from './problems.ts';

/** Something is wrong with a listing. Only for people we can ask about it. */
export function ReportListing({ id }: { id: string }) {
  const { t } = useTranslation();
  const { data: me } = useQuery(meQuery);
  if (!me?.roles.some((role) => role === 'buyer' || role === 'farmer')) return null;
  return (
    <Opener title={t('report.listing')}>
      <ReportForm about={{ listingId: id }} kinds={LISTING_REPORTS} />
    </Opener>
  );
}

/** How the other side of a booking behaves. What went wrong with the produce or the money is a dispute instead. */
export function ReportPerson({ lot, other }: { lot: Lot; other: 'farmer' | 'buyer' }) {
  const { t } = useTranslation();
  return (
    <Opener title={t(`report.${other}`)}>
      <ReportForm about={{ lotId: lot.id }} kinds={other === 'farmer' ? LOT_REPORTS.filter((one) => one !== 'visit') : LOT_REPORTS.filter((one) => one !== 'unsafe_food')} />
    </Opener>
  );
}

function ReportForm({ about, kinds }: { about: { listingId: string } | { lotId: string }; kinds: readonly ReportKind[] }) {
  const { t } = useTranslation();
  const id = useId();
  const [found, setFound] = useState(NO_PROBLEMS);
  const send = useMutation({ mutationFn: api.sendReport });
  const problems = new Map([...foundByApi(send.error), ...found]);
  if (send.isSuccess) return <p role="status" className="font-semibold">{t('report.sent')}</p>;
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const input = { ...about, kind: typedIn(form, 'kind'), text: typedIn(form, 'text') };
        const checked = sendReportSchema.safeParse(input);
        // A union says only that nothing fits, so the two fields are looked at one by one.
        const wrong = new Map(checked.success ? foundHere(undefined) : [...(input.kind ? [] : [['kind', 'invalid'] as const]), ...(input.text.trim() ? [] : [['text', 'invalid'] as const])]);
        setFound(wrong);
        if (checked.success) send.mutate(checked.data);
        else focusFirstError(form);
      }}
    >
      <p>{t('report.lead')}</p>
      <fieldset className="mt-4">
        <legend className="font-semibold">{t('report.what')}</legend>
        {kinds.map((kind) => (
          <label key={kind} className="flex min-h-11 items-center gap-3">
            <input
              type="radio" name="kind" value={kind} className="size-5 shrink-0 accent-leaf"
              aria-invalid={problems.has('kind') || undefined} aria-describedby={problems.has('kind') ? id : undefined}
            />
            {t(`report.kind.${kind}`)}
          </label>
        ))}
        <FieldError id={id} error={problems.has('kind') ? t('fields.choose') : undefined} />
      </fieldset>
      <Field label={t('problem.what')} error={problems.has('text') ? t('problem.write') : undefined}>
        {(props) => <textarea {...props} name="text" rows={3} maxLength={1000} className={inputStyle} />}
      </Field>
      <Failure error={send.error} />
      <Submit busy={send.isPending}>{t('report.send')}</Submit>
    </form>
  );
}
