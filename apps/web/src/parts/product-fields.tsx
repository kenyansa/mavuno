import type { Product } from '@mavuno/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, inputStyle } from './form.tsx';
import { useByName, useName } from './names.ts';
import type { Problems } from './problems.ts';

interface ProductFieldsProps {
  products: Product[];
  /** What to begin with, by the name of the field. */
  before: (field: string) => string;
  problems: Problems;
  quantityNeeded?: boolean;
}

/** What someone needs, and how much: productId, varietyId, quantity and unitId in the form. */
export function ProductFields({ products, before, problems, quantityNeeded = false }: ProductFieldsProps) {
  const { t } = useTranslation();
  const name = useName();
  const byName = useByName();
  const [productId, setProductId] = useState(before('productId'));
  const [unitId, setUnitId] = useState(before('unitId'));
  const product = products.find((one) => String(one.id) === productId);
  const unit = product?.units.find((one) => String(one.id) === unitId) ?? product?.units[0];
  return (
    <>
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
          <Field label={t('search.quantity')} optional={!quantityNeeded} error={problems.has('quantity') ? t('harvest.quantityNeeded') : undefined}>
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
    </>
  );
}
