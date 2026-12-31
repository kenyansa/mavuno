import { suggestSchema, type Product, type SuggestInput } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, interestsQuery, meQuery, mySuggestionsQuery, productsQuery } from '../api.ts';
import { Failure, Field, focusFirstError, inputStyle, Submit, typedIn } from '../parts/form.tsx';
import { useByName, useName } from '../parts/names.ts';
import { Page } from '../parts/page.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from '../parts/problems.ts';

const heading = 'mt-10 text-xl font-bold';

export function Products() {
  const { t } = useTranslation();
  const name = useName();
  const byName = useByName();
  const { data: products, error, isPending } = useQuery(productsQuery);
  const { data: me } = useQuery(meQuery);
  const isTrader = me?.roles.some((role) => role === 'farmer' || role === 'buyer') ?? false;

  return (
    <Page title={t('products.title')}>
      <p>{t('products.intro')}</p>
      {isPending && <p className="mt-6">{t('loading')}</p>}
      <Failure error={error} />
      {products && (
        <>
          <h2 className={heading}>{t('products.open')}</h2>
          <ul className="mt-2 divide-y divide-line/40 border-y border-line/40">
            {byName(products)
              .filter((product) => product.status === 'active')
              .map((product) => (
                <li key={product.id} className="py-3">
                  <p className="font-semibold">{name(product)}</p>
                  <p className="text-base text-soft">{product.varieties.filter((kind) => !kind.needsNote).map(name).join(', ')}</p>
                </li>
              ))}
          </ul>
          <ComingSoon products={byName(products).filter((product) => product.status === 'coming_soon')} isTrader={isTrader} />
        </>
      )}
      {/* Staff look after the list itself, so they are not asked for suggestions. */}
      {(isTrader || me === null) && <h2 className={heading}>{t('products.suggestTitle')}</h2>}
      {isTrader && <Suggest />}
      {me === null && (
        <p className="mt-2">
          <Link to="/sign-in" className="font-semibold text-leaf underline underline-offset-4">
            {t('products.signInFirst')}
          </Link>
        </p>
      )}
    </Page>
  );
}

function ComingSoon({ products, isTrader }: { products: Product[]; isTrader: boolean }) {
  const { t } = useTranslation();
  const name = useName();
  const queries = useQueryClient();
  const { data: interests = [] } = useQuery({ ...interestsQuery, enabled: isTrader });
  const change = useMutation({
    mutationFn: ({ id, wanted }: { id: number; wanted: boolean }) => (wanted ? api.wantProduct(id) : api.unwantProduct(id)),
    // Shown at once, or a tap seems to do nothing on a slow connection. The answer from the API follows,
    // and takes the tick back if it was not saved.
    onMutate: async ({ id, wanted }) => {
      await queries.cancelQueries({ queryKey: interestsQuery.queryKey });
      queries.setQueryData(interestsQuery.queryKey, (before = []) =>
        wanted ? [...before, id] : before.filter((one) => one !== id),
      );
    },
    onSettled: () => queries.invalidateQueries({ queryKey: interestsQuery.queryKey }),
  });

  return (
    <>
      <h2 className={heading}>{t('products.soon')}</h2>
      {isTrader && <p className="text-base text-soft">{t('products.soonHint')}</p>}
      <Failure error={change.error} />
      <ul className={isTrader ? 'mt-2 divide-y divide-line/40 border-y border-line/40' : 'mt-2 columns-2'}>
        {products.map((product) => {
          const wanted = interests.includes(product.id);
          if (!isTrader) return <li key={product.id}>{name(product)}</li>;
          return (
            <li key={product.id}>
              <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4">
                {name(product)}
                <input
                  type="checkbox"
                  checked={wanted}
                  onChange={() => change.mutate({ id: product.id, wanted: !wanted })}
                  className="size-6 shrink-0 accent-leaf"
                />
              </label>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Suggest() {
  const { t } = useTranslation();
  const name = useName();
  const queries = useQueryClient();
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const { data: mine = [] } = useQuery(mySuggestionsQuery);
  const send = useMutation({
    mutationFn: (sent: { input: SuggestInput; form: HTMLFormElement }) => api.suggest(sent.input),
    onSuccess: (_, { form }) => {
      form.reset();
      return queries.invalidateQueries(mySuggestionsQuery);
    },
    onError: (error, { form }) => {
      setProblems(foundByApi(error));
      focusFirstError(form);
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const checked = suggestSchema.safeParse({ name: typedIn(form, 'name'), notes: typedIn(form, 'notes') });
    setProblems(foundHere(checked.error));
    if (checked.success) send.mutate({ input: checked.data, form });
    else focusFirstError(form);
  }
  const errorFor = (field: 'name' | 'notes') => {
    const problem = problems.get(field);
    if (!problem) return undefined;
    return t(problem === 'contact' ? 'fields.contact' : field === 'name' ? 'fields.productName' : 'fields.notes');
  };

  return (
    <>
      <p>{t('products.suggestIntro')}</p>
      <form onSubmit={submit} noValidate>
        <Field label={t('products.suggestName')} error={errorFor('name')}>
          {(props) => <input {...props} name="name" maxLength={60} required className={inputStyle} />}
        </Field>
        <Field label={t('products.suggestNotes')} optional error={errorFor('notes')}>
          {(props) => <textarea {...props} name="notes" rows={2} maxLength={300} className={inputStyle} />}
        </Field>
        <Failure error={send.error} />
        <p role="status" className={send.isSuccess ? 'mt-6 font-semibold' : ''}>
          {send.isSuccess && t('products.suggested')}
        </p>
        <Submit busy={send.isPending}>{t('products.suggest')}</Submit>
      </form>
      {mine.length > 0 && (
        <>
          <h2 className={heading}>{t('products.mine')}</h2>
          <ul className="mt-2 divide-y divide-line/40 border-y border-line/40">
            {mine.map((suggestion) => (
              <li key={suggestion.id} className="py-3">
                <p className="font-semibold">{suggestion.name}</p>
                <p>{t(`products.status.${suggestion.status}`, { product: suggestion.product ? name(suggestion.product) : '' })}</p>
                {suggestion.decisionReason && <p className="text-soft">{suggestion.decisionReason}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
