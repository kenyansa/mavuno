import type { TrustRecord } from '@mavuno/shared';
import { useTranslation } from 'react-i18next';

/** How someone has kept to what they agreed before, in one or two sentences. */
export function useRecord(): (record: TrustRecord) => string {
  const { t } = useTranslation();
  return ({ kept, broken, ratings, average }) => {
    const all = kept + broken;
    const bookings = all ? t('record.kept', { kept, count: all }) : t('record.none');
    return average === null ? bookings : `${bookings} ${t('record.rated', { average: average.toFixed(1), count: ratings })}`;
  };
}

/** The same, under the name of whoever it is about. */
export function RecordLine({ record }: { record: TrustRecord }) {
  return <p className="text-base text-soft">{useRecord()(record)}</p>;
}
