import { searchSchema, todayInKenya, type Product, type WardPlace } from '@mavuno/shared';
import { useQuery } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { meQuery, productsQuery, wardQuery } from '../../api.ts';
import { Failure, Field, focusFirstError, inputStyle, Submit, typedIn } from '../../parts/form.tsx';
import { useByName, useName } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';
import { PlaceFields } from '../../parts/place-fields.tsx';
import { foundHere, NO_PROBLEMS } from '../../parts/problems.ts';

/** Asks what a buyer needs. Coming back to change a search, it starts with what was asked before. */
export function SearchForm() {
  const { t } = useTranslation();
  const [asked] = useSearchParams();
  const wardId = Number(asked.get('wardId'));
  const products = useQuery(productsQuery);
  const me = useQuery(meQuery);
  const ward = useQuery({ ...wardQuery(wardId), enabled: wardId > 0 });
  const error = products.error ?? me.error;
  if (error) return <Page title={t('search.title')}><Failure error={error} /></Page>;
  if (!products.data || me.isPending || ward.isLoading) return <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  const place = ward.data ?? me.data?.place;
  return <Questions products={products.data.filter((product) => product.status === 'active')} place={place} asked={asked} />;
}

interface QuestionsProps {
  products: Product[];
  place: WardPlace | undefined;
  asked: URLSearchParams;
}

const FIELDS = ['productId', 'varietyId', 'quantity', 'unitId', 'from', 'to'] as const;

function Questions({ products, place, asked }: QuestionsProps) {
  const { t } = useTranslation();
  const name = useName();
  const byName = useByName();
  const navigate = useNavigate();
  const before = (field: string) => asked.get(field) ?? '';
  const [productId, setProductId] = useState(before('productId'));
  const [unitId, setUnitId] = useState(before('unitId'));
  const [wardId, setWardId] = useState(place?.wardId ?? null);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const product = products.find((one) => String(one.id) === productId);
  const unit = product?.units.find((one) => String(one.id) === unitId) ?? product?.units[0];

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const query = new URLSearchParams();
    for (const field of FIELDS) {
      const value = typedIn(form, field).trim();
      if (value) query.set(field, field === 'quantity' ? value.replaceAll(',', '') : value);
    }
    if (wardId !== null) query.set('wardId', String(wardId));
    // A unit alone says nothing, and would only make one search look like two.
    if (!query.has('quantity')) query.delete('unitId');
    const checked = searchSchema.safeParse(Object.fromEntries(query));
    setProblems(foundHere(checked.error));
    if (checked.success) void navigate(`/search/results?${query}`);
    else focusFirstError(form);
  }

  return (
    <Page title={t('search.title')}>
      <p>{t('search.intro')}</p>
      <form onSubmit={submit} noValidate>
        <Field label={t('search.product')} error={problems.has('productId') ? t('fields.choose') : undefined}>
          {(props) => (
            <select
              {...props}
              name="productId"
              value={productId}
              onChange={(event) => {
                setProductId(event.target.value);
                setUnitId('');
              }}
              className={inputStyle}
            >
              <option value="">{t('signUp.choose')}</option>
              {byName(products).map((one) => (
                <option key={one.id} value={one.id}>
                  {name(one)}
                </option>
              ))}
            </select>
          )}
        </Field>
        {product && product.varieties.length > 0 && (
          <Field key={`variety-${product.id}`} label={t('search.variety')} optional>
            {(props) => (
              <select {...props} name="varietyId" defaultValue={before('varietyId')} className={inputStyle}>
                <option value="">{t('search.anyVariety')}</option>
                {product.varieties.map((one) => (
                  <option key={one.id} value={one.id}>
                    {name(one)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {product && (
          <div className="grid gap-x-4 sm:grid-cols-2">
            <Field label={t('search.quantity')} optional error={problems.has('quantity') ? t('harvest.quantityNeeded') : undefined}>
              {(props) => (
                <input {...props} name="quantity" inputMode="numeric" defaultValue={before('quantity')} className={inputStyle} />
              )}
            </Field>
            <Field label={t('search.unit')} hint={unit?.grams === null ? t('search.onlyUnit') : undefined}>
              {(props) => (
                <select
                  {...props}
                  name="unitId"
                  value={unit?.id}
                  onChange={(event) => setUnitId(event.target.value)}
                  className={inputStyle}
                >
                  {product.units.map((one) => (
                    <option key={one.id} value={one.id}>
                      {name(one)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
        )}
        <div className="grid gap-x-4 sm:grid-cols-2">
          {(['from', 'to'] as const).map((field) => (
            <Field key={field} label={t(`search.${field}`)} optional error={problems.has(field) ? t('harvest.datesOrder') : undefined}>
              {(props) => (
                <input {...props} type="date" name={field} min={todayInKenya()} defaultValue={before(field)} className={inputStyle} />
              )}
            </Field>
          ))}
        </div>
        <PlaceFields
          title={t('search.place')}
          hint={t('search.placeHint')}
          {...(place ? { start: place } : {})}
          error={problems.has('wardId') ? t('fields.wardId') : undefined}
          onChange={setWardId}
        />
        <Submit busy={false}>{t('search.submit')}</Submit>
      </form>
    </Page>
  );
}
