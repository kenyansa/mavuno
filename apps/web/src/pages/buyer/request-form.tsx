import { parseShillings, saveRequestSchema, todayInKenya, type Product, type SaveRequest, type WardPlace } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { api, meQuery, productsQuery, requestsQuery, wardQuery } from '../../api.ts';
import { Failure, Field, focusFirstError, inputStyle, Submit, typedIn } from '../../parts/form.tsx';
import { signInFrom } from '../../parts/next-page.ts';
import { Page } from '../../parts/page.tsx';
import { PlaceFields } from '../../parts/place-fields.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from '../../parts/problems.ts';
import { ProductFields } from '../../parts/product-fields.tsx';

/** Asks farmers for something. It starts with what was searched for, when that found nothing. */
export function RequestForm() {
  const { t } = useTranslation();
  const location = useLocation();
  const [asked] = useSearchParams();
  const wardId = Number(asked.get('wardId'));
  const products = useQuery(productsQuery);
  const me = useQuery(meQuery);
  const ward = useQuery({ ...wardQuery(wardId), enabled: wardId > 0 });
  if (me.data === null) return <Navigate to={signInFrom(location)} replace />;
  const error = products.error ?? me.error;
  if (error) return <Page title={t('request.title')}><Failure error={error} /></Page>;
  if (!products.data || !me.data || ward.isLoading) return <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  if (!me.data.roles.includes('buyer')) return <Page title={t('request.title')}><p>{t('order.buyersOnly')}</p></Page>;
  return <Questions products={products.data.filter((product) => product.status === 'active')} place={ward.data ?? me.data.place} asked={asked} />;
}

function Questions({ products, place, asked }: { products: Product[]; place: WardPlace; asked: URLSearchParams }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queries = useQueryClient();
  const before = (field: string) => asked.get(field) ?? '';
  const [wardId, setWardId] = useState<number | null>(place.wardId);
  const [found, setFound] = useState(NO_PROBLEMS);
  const send = useMutation({
    mutationFn: (input: SaveRequest) => api.postRequest(input),
    onSuccess: async ({ id }) => {
      void queries.invalidateQueries({ queryKey: requestsQuery.queryKey });
      await navigate(`/requests/${id}`, { replace: true });
    },
  });
  const problems = found.size ? found : foundByApi(send.error);
  const dayOf = { neededFrom: 'from', neededBy: 'to' } as const;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = (field: string) => typedIn(form, field).trim();
    const price = value('price');
    const checked = saveRequestSchema.safeParse({
      productId: Number(value('productId')),
      varietyId: value('varietyId') ? Number(value('varietyId')) : null,
      unitId: Number(value('unitId')),
      quantity: Number(value('quantity').replaceAll(',', '')),
      wardId,
      neededFrom: value('neededFrom'),
      neededBy: value('neededBy'),
      // Something that is no amount must be refused, and not taken for "any price".
      maxPricePerUnitCents: price ? (parseShillings(price) ?? Number.NaN) : null,
      notes: value('notes'),
    });
    setFound(foundHere(checked.error));
    if (checked.success) send.mutate(checked.data);
    else focusFirstError(form);
  }

  return (
    <Page title={t('request.title')}>
      <p>{t('request.intro')}</p>
      <form onSubmit={submit} noValidate>
        <ProductFields products={products} before={before} problems={problems} quantityNeeded />
        <div className="grid gap-x-4 sm:grid-cols-2">
          {(['neededFrom', 'neededBy'] as const).map((field) => (
            <Field key={field} label={t(`request.${field}`)} error={problems.has(field) ? t('request.dayWrong') : undefined}>
              {(props) => (
                <input {...props} type="date" name={field} min={todayInKenya()} defaultValue={before(dayOf[field])} className={inputStyle} />
              )}
            </Field>
          ))}
        </div>
        <Field
          label={t('request.maxPrice')}
          hint={t('request.maxPriceHint')}
          optional
          error={problems.has('maxPricePerUnitCents') ? t('harvest.priceNeeded') : undefined}
        >
          {(props) => <input {...props} name="price" inputMode="decimal" className={inputStyle} />}
        </Field>
        <Field
          label={t('request.notes')}
          hint={t('request.notesHint')}
          optional
          error={problems.has('notes') ? t(problems.get('notes') === 'contact' ? 'fields.contact' : 'fields.notes') : undefined}
        >
          {(props) => <textarea {...props} name="notes" rows={3} className={inputStyle} />}
        </Field>
        <PlaceFields
          title={t('search.place')}
          hint={t('request.placeHint')}
          start={place}
          error={problems.has('wardId') ? t('fields.wardId') : undefined}
          onChange={setWardId}
        />
        <Failure error={send.error} />
        <Submit busy={send.isPending}>{t('request.send')}</Submit>
      </form>
    </Page>
  );
}
