import { decideSchema, type Decision, type Suggestion } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { adminProductsQuery, api, pendingSuggestionsQuery, productsQuery } from '../../api.ts';
import { Failure, Field, focusFirstError, inputStyle, Submit, typedIn } from '../../parts/form.tsx';
import { useByName, useName } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from '../../parts/problems.ts';

export function Suggestions() {
  const { t } = useTranslation();
  const { data: queue, error, isPending } = useQuery(pendingSuggestionsQuery);
  return (
    <Page title={t('admin.suggestions')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {queue?.length === 0 && <p>{t('admin.noSuggestions')}</p>}
      <ul className="mt-6 space-y-10">
        {queue?.map((suggestion) => (
          <li key={suggestion.id} className="border-t-4 border-maize pt-3">
            <Decide suggestion={suggestion} />
          </li>
        ))}
      </ul>
    </Page>
  );
}

const CHOICES = ['approve', 'merge', 'decline'] as const;

function Decide({ suggestion }: { suggestion: Suggestion }) {
  const { t } = useTranslation();
  const id = useId();
  const name = useName();
  const byName = useByName();
  const queries = useQueryClient();
  const { data: products = [] } = useQuery(adminProductsQuery);
  const [choice, setChoice] = useState<Decision['decision']>('approve');
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const decide = useMutation({
    mutationFn: (sent: { input: Decision; form: HTMLFormElement }) => api.decide(suggestion.id, sent.input),
    onSuccess: () =>
      Promise.all([pendingSuggestionsQuery, adminProductsQuery, productsQuery].map((query) => queries.invalidateQueries({ queryKey: query.queryKey }))),
    onError: (error, { form }) => {
      setProblems(foundByApi(error));
      focusFirstError(form);
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const checked = decideSchema.safeParse({
      decision: choice,
      nameEn: typedIn(form, 'nameEn'),
      nameSw: typedIn(form, 'nameSw'),
      productId: Number(typedIn(form, 'productId')) || null,
      reason: typedIn(form, 'reason'),
    });
    setProblems(foundHere(checked.error));
    if (checked.success) decide.mutate({ input: checked.data, form });
    else focusFirstError(form);
  }
  const errorFor = (field: string, text: string) => (problems.has(field) ? text : undefined);

  return (
    <form onSubmit={submit} noValidate aria-labelledby={`${id}-name`}>
      <h2 id={`${id}-name`} className="text-xl font-bold">
        {suggestion.name}
      </h2>
      {suggestion.notes && <p>{suggestion.notes}</p>}
      <fieldset className="mt-3">
        <legend className="sr-only">{t('admin.decision')}</legend>
        <div className="flex flex-wrap gap-x-6">
          {CHOICES.map((one) => (
            <label key={one} className="flex min-h-11 cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="decision"
                checked={choice === one}
                onChange={() => {
                  setChoice(one);
                  setProblems(NO_PROBLEMS);
                }}
                className="size-5 accent-leaf"
              />
              {t(`admin.${one}`)}
            </label>
          ))}
        </div>
      </fieldset>
      {choice === 'approve' && (
        <>
          <Field label={t('admin.nameEn')} error={errorFor('nameEn', t('fields.productName'))}>
            {(props) => <input {...props} name="nameEn" defaultValue={suggestion.name} maxLength={60} className={inputStyle} />}
          </Field>
          <Field label={t('admin.nameSw')} error={errorFor('nameSw', t('fields.productName'))}>
            {(props) => <input {...props} name="nameSw" maxLength={60} className={inputStyle} />}
          </Field>
        </>
      )}
      {choice === 'merge' && (
        <Field label={t('admin.mergeWith')} error={errorFor('productId', t('fields.choose'))}>
          {(props) => (
            <select {...props} name="productId" className={inputStyle}>
              <option value="">{t('signUp.choose')}</option>
              {byName(products).map((product) => (
                <option key={product.id} value={product.id}>
                  {name(product)}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      {choice === 'decline' && (
        <Field label={t('admin.reason')} hint={t('admin.reasonHint')} error={errorFor('reason', t('fields.reason'))}>
          {(props) => <textarea {...props} name="reason" rows={2} maxLength={300} className={inputStyle} />}
        </Field>
      )}
      <Failure error={decide.error} />
      <Submit busy={decide.isPending}>{t('admin.decide')}</Submit>
    </form>
  );
}
