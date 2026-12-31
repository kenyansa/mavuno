import type { HarvestMap, Product } from '@mavuno/shared';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { harvestMapQuery, productsQuery } from '../api.ts';
import { Failure, Field, inputStyle } from '../parts/form.tsx';
import { useByName, useDay, useName } from '../parts/names.ts';
import { Page } from '../parts/page.tsx';
import type { Spot } from '../parts/places-map.tsx';

const PlacesMap = lazy(() => import('../parts/places-map.tsx'));

/** What will be harvested, where and when. The product and the week are in the address, to be shared. */
export function HarvestMapPage() {
  const { t } = useTranslation();
  const name = useName();
  const byName = useByName();
  const [asked, setAsked] = useSearchParams();
  const { data: products, error } = useQuery(productsQuery);
  const open = byName((products ?? []).filter((product) => product.status === 'active'));
  const product = open.find((one) => String(one.id) === asked.get('productId')) ?? open[0];
  const change = (field: string, value: string) => setAsked({ ...Object.fromEntries(asked), [field]: value }, { replace: true });

  return (
    <Page title={t('map.title')} wide>
      <p>{t('map.intro')}</p>
      <Failure error={error} />
      {!products && !error && <p>{t('loading')}</p>}
      {product && (
        <>
          <Field label={t('map.product')}>
            {(props) => (
              <select {...props} value={product.id} onChange={(event) => change('productId', event.target.value)} className={inputStyle}>
                {open.map((one) => (
                  <option key={one.id} value={one.id}>
                    {name(one)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Weeks product={product} week={asked.get('week')} onChoose={(week) => change('week', week)} />
          <p className="mt-6">
            <Link to={`/search?productId=${product.id}`} className="font-semibold text-leaf underline underline-offset-4">
              {t('search.title')}
            </Link>
          </p>
        </>
      )}
    </Page>
  );
}

function Weeks({ product, week, onChoose }: { product: Product; week: string | null; onChoose: (week: string) => void }) {
  const { t } = useTranslation();
  const day = useDay();
  const { data, error } = useQuery(harvestMapQuery(product.id));
  if (error) return <Failure error={error} />;
  if (!data) return <p className="mt-6">{t('loading')}</p>;
  // Without a choice, the first week with something to see.
  const shown = data.weeks.find((one) => one.from === week) ?? data.weeks.find((one) => one.counties.length) ?? data.weeks[0];
  if (!shown) return null;
  return (
    <>
      <Field label={t('map.week')}>
        {(props) => (
          <select {...props} value={shown.from} onChange={(event) => onChoose(event.target.value)} className={inputStyle}>
            {data.weeks.map(({ from, counties }) => (
              <option key={from} value={from}>
                {day(from)}: {t('map.counties', { count: counties.length })}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Counties map={data} counties={shown.counties} />
      <p className="mt-4 text-base text-soft">{t('map.hidden', { fewest: data.fewestFarmers })}</p>
    </>
  );
}

type County = HarvestMap['weeks'][number]['counties'][number];
const LARGEST = 56;
const SMALLEST = 14;

function Counties({ map, counties }: { map: HarvestMap; counties: County[] }) {
  const { t } = useTranslation();
  const spots = useMemo((): Spot[] => {
    // One scale for all weeks, so that circles can be compared when the week changes.
    const most = Math.max(...map.weeks.flatMap((week) => week.counties.map((county) => county.kg)));
    return counties.map((county) => {
      // The area shows the amount, so the width grows with its square root.
      const size = Math.max(SMALLEST, Math.round(LARGEST * Math.sqrt(county.kg / most)));
      const amount = t('map.tonnes', { tonnes: tonnes(county.kg) });
      return {
        id: county.id,
        latitude: county.latitude,
        longitude: county.longitude,
        size,
        ...(size >= 32 ? { short: tonnes(county.kg) } : {}),
        text: t('map.spot', { county: county.name, amount, farmers: county.farmers }),
      };
    });
  }, [map, counties, t]);

  return (
    <>
      <Suspense fallback={<p className="mt-4 h-112">{t('loading')}</p>}>
        <PlacesMap label={t('map.label')} spots={spots} />
      </Suspense>
      {counties.length === 0 ? (
        <p className="mt-4 font-semibold">{t('map.empty')}</p>
      ) : (
        <>
          <p className="mt-2 text-base text-soft">{t('map.size')}</p>
          <table className="mt-4 w-full border-y border-line/40 text-left">
            <thead className="text-base text-soft">
              <tr>
                <th className="py-2 font-normal">{t('map.county')}</th>
                <th className="py-2 text-right font-normal">{t('map.amount')}</th>
                <th className="py-2 text-right font-normal">{t('map.farmers')}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {counties.map((county) => (
                <tr key={county.id} className="border-t border-line/40">
                  <th scope="row" className="py-2 font-semibold">
                    {county.name}
                  </th>
                  <td className="py-2 text-right">{t('map.tonnes', { tonnes: tonnes(county.kg) })}</td>
                  <td className="py-2 text-right">{county.farmers}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

/** Whole tonnes, or one decimal when there are only a few. */
const tonnes = (kg: number): string => (kg / 1000).toLocaleString('en-KE', { maximumFractionDigits: kg < 10_000 ? 1 : 0 });
