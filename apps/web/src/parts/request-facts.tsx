import { formatCents, type MyRequest, type NearbyRequest } from '@mavuno/shared';
import { useTranslation } from 'react-i18next';
import { FactList, type Fact } from './facts.tsx';
import { useDay, useDistance, useName } from './names.ts';

/** What was asked for, as both sides see it. */
export function RequestFacts({ request }: { request: MyRequest | NearbyRequest }) {
  const { t } = useTranslation();
  const name = useName();
  const day = useDay();
  const distance = useDistance();
  const { names, neededFrom, neededBy, maxPricePerUnitCents: most, place, notes } = request;
  const facts: Fact[] = [
    [t('search.variety'), names.variety ? name(names.variety) : t('search.anyVariety')],
    [t('request.when'), t('request.between', { from: day(neededFrom), to: day(neededBy) })],
    [t('request.goesTo'), `${place.ward}, ${place.county}${'distanceKm' in request ? ` · ${distance(request.distanceKm)}` : ''}`],
    ...(most === null ? [] : [[t('request.maxPrice'), t('search.price', { price: formatCents(most), unit: name(names.unit) })] satisfies Fact]),
    ...(notes ? [[t('request.notes'), notes] satisfies Fact] : []),
  ];
  return <FactList facts={facts} />;
}
