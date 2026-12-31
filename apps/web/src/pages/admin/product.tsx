import {
  addUnitSchema,
  addVarietySchema,
  editProductSchema,
  PRODUCT_STATUSES,
  type AdminProduct,
} from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { z } from 'zod';
import { adminProductsQuery, api, productsQuery } from '../../api.ts';
import { Failure, Field, focusFirstError, inputStyle, Submit, typedIn } from '../../parts/form.tsx';
import { useName } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from '../../parts/problems.ts';
import { NotFound } from '../not-found.tsx';

export function AdminProduct() {
  const { t } = useTranslation();
  const name = useName();
  const { id } = useParams();
  const { data: products, error } = useQuery(adminProductsQuery);
  if (error) return <Page title={t('admin.products')}><Failure error={error} /></Page>;
  if (!products) return <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  const product = products.find((one) => String(one.id) === id);
  if (!product) return <NotFound />;

  const grams = (unit: AdminProduct['units'][number]) =>
    unit.grams === null ? t('admin.farmerEstimates') : `${unit.grams / 1000} kg`;
  return (
    <Page title={name(product)}>
      <EditForm product={product} />
      <h2 className="mt-12 text-xl font-bold">{t('admin.varieties')}</h2>
      <p>{product.varieties.map(name).join(', ') || t('admin.none')}</p>
      <VarietyForm id={product.id} />
      <h2 className="mt-12 text-xl font-bold">{t('admin.units')}</h2>
      <ul>
        {product.units.map((unit) => (
          <li key={unit.id}>
            {name(unit)}: {grams(unit)}
          </li>
        ))}
      </ul>
      <UnitForm id={product.id} />
    </Page>
  );
}

interface AdminFormProps<Schema extends z.ZodType> {
  schema: Schema;
  read: (form: HTMLFormElement) => unknown;
  send: (input: z.output<Schema>) => Promise<unknown>;
  submit: string;
  clears?: boolean;
  children: (errorFor: (field: string) => string | undefined) => ReactNode;
}

/** What the three forms on this page share: check, send, explain, and refresh the products. */
function AdminForm<Schema extends z.ZodType>({ schema, read, send, submit, clears = false, children }: AdminFormProps<Schema>) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const save = useMutation({
    mutationFn: (sent: { input: z.output<Schema>; form: HTMLFormElement }) => send(sent.input),
    onSuccess: async (_, { form }) => {
      if (clears) form.reset();
      await Promise.all([
        queries.invalidateQueries({ queryKey: adminProductsQuery.queryKey }),
        queries.invalidateQueries({ queryKey: productsQuery.queryKey }),
      ]);
    },
    onError: (error, { form }) => {
      setProblems(foundByApi(error));
      focusFirstError(form);
    },
  });
  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const checked = schema.safeParse(read(form));
    setProblems(foundHere(checked.error));
    if (checked.success) save.mutate({ input: checked.data, form });
    else focusFirstError(form);
  }
  const errorFor = (field: string) => {
    if (!problems.has(field)) return undefined;
    return t(field.startsWith('name') ? 'fields.productName' : 'fields.number');
  };
  return (
    <form onSubmit={onSubmit} noValidate>
      {children(errorFor)}
      <Failure error={save.error} />
      <p role="status" className={save.isSuccess ? 'mt-6 font-semibold' : ''}>
        {save.isSuccess && t('admin.saved')}
      </p>
      <Submit busy={save.isPending}>{submit}</Submit>
    </form>
  );
}

function NameFields({ product, errorFor }: { product?: AdminProduct; errorFor: (field: string) => string | undefined }) {
  const { t } = useTranslation();
  return (['nameEn', 'nameSw'] as const).map((field) => (
    <Field key={field} label={t(`admin.${field}`)} error={errorFor(field)}>
      {(props) => <input {...props} name={field} defaultValue={product?.[field]} maxLength={60} className={inputStyle} />}
    </Field>
  ));
}

const readNames = (form: HTMLFormElement) => ({ nameEn: typedIn(form, 'nameEn'), nameSw: typedIn(form, 'nameSw') });
/** An empty field means "none". Anything that is not a number is refused by the check. */
const readNumber = (form: HTMLFormElement, name: string) => {
  const typed = typedIn(form, name).trim();
  return typed === '' ? null : Number(typed);
};

function EditForm({ product }: { product: AdminProduct }) {
  const { t } = useTranslation();
  return (
    <AdminForm
      schema={editProductSchema}
      read={(form) => ({ ...readNames(form), status: typedIn(form, 'status'), maxDistanceKm: readNumber(form, 'maxDistanceKm') })}
      send={(input) => api.editProduct(product.id, input)}
      submit={t('admin.save')}
    >
      {(errorFor) => (
        <>
          <NameFields product={product} errorFor={errorFor} />
          <Field label={t('admin.statusLabel')}>
            {(props) => (
              <select {...props} name="status" defaultValue={product.status} className={inputStyle}>
                {PRODUCT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {t(`admin.status.${status}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t('admin.maxDistance')} hint={t('admin.maxDistanceHint')} error={errorFor('maxDistanceKm')}>
            {(props) => (
              <input {...props} name="maxDistanceKm" inputMode="numeric" defaultValue={product.maxDistanceKm ?? ''} className={inputStyle} />
            )}
          </Field>
        </>
      )}
    </AdminForm>
  );
}

function VarietyForm({ id }: { id: number }) {
  const { t } = useTranslation();
  return (
    <AdminForm
      schema={addVarietySchema}
      read={(form) => ({ ...readNames(form), needsNote: typedIn(form, 'needsNote') === 'yes' })}
      send={(input) => api.addVariety(id, input)}
      submit={t('admin.addVariety')}
      clears
    >
      {(errorFor) => (
        <>
          <NameFields errorFor={errorFor} />
          <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-3">
            <input type="checkbox" name="needsNote" value="yes" className="size-6 shrink-0 accent-leaf" />
            {t('admin.needsNote')}
          </label>
        </>
      )}
    </AdminForm>
  );
}

function UnitForm({ id }: { id: number }) {
  const { t } = useTranslation();
  return (
    <AdminForm
      schema={addUnitSchema}
      read={(form) => {
        const kilos = readNumber(form, 'grams');
        return { ...readNames(form), grams: kilos === null ? null : Math.round(kilos * 1000) };
      }}
      send={(input) => api.addUnit(id, input)}
      submit={t('admin.addUnit')}
      clears
    >
      {(errorFor) => (
        <>
          <NameFields errorFor={errorFor} />
          <Field label={t('admin.kilos')} hint={t('admin.kilosHint')} error={errorFor('grams')}>
            {(props) => <input {...props} name="grams" inputMode="decimal" className={inputStyle} />}
          </Field>
        </>
      )}
    </AdminForm>
  );
}
