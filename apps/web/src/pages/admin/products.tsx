import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { adminProductsQuery } from '../../api.ts';
import { Failure } from '../../parts/form.tsx';
import { useByName, useName } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';

export function AdminProducts() {
  const { t } = useTranslation();
  const name = useName();
  const byName = useByName();
  const { data: products, error, isPending } = useQuery(adminProductsQuery);
  return (
    <Page title={t('admin.products')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      <ul className="mt-4 divide-y divide-line/40 border-y border-line/40">
        {byName(products ?? []).map((product) => (
          <li key={product.id} className="py-2">
            <Link
              to={`/admin/products/${product.id}`}
              className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4"
            >
              {name(product)}
            </Link>
            <p className="text-base text-soft">
              {t(`admin.status.${product.status}`)}
              {product.interested > 0 && ` · ${t('admin.waiting', { people: product.interested })}`}
            </p>
          </li>
        ))}
      </ul>
    </Page>
  );
}
