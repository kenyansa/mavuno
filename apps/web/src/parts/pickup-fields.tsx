import { PICKUP_HOURS } from '@mavuno/shared';
import { useTranslation } from 'react-i18next';
import { Field, inputStyle } from './form.tsx';
import { useDay } from './names.ts';

/** When the buyer will come: day and hour in the form. */
export function PickupFields({ from, to, wrong }: { from: string; to: string; wrong: boolean }) {
  const { t } = useTranslation();
  const day = useDay();
  const limits = { from: day(from), to: day(to) };
  return (
    <>
      <Field label={t('order.day')} hint={t('order.dayHint', limits)} error={wrong ? t('order.dayWrong', limits) : undefined}>
        {(props) => <input {...props} type="date" name="day" min={from} max={to} className={inputStyle} />}
      </Field>
      <Field label={t('order.hour')}>
        {(props) => (
          <select {...props} name="hour" defaultValue={9} className={inputStyle}>
            {PICKUP_HOURS.map((hour) => (
              <option key={hour} value={hour}>{`${String(hour).padStart(2, '0')}:00`}</option>
            ))}
          </select>
        )}
      </Field>
    </>
  );
}

const latest = (days: string[]) => days.reduce((a, b) => (a > b ? a : b));
const earliest = (days: string[]) => days.reduce((a, b) => (a < b ? a : b));
/** The days on which all of it can be collected in one trip. Not one, when "from" is after "to". */
export const sharedDays = (today: string, harvests: { harvestFrom: string; lastPickupDate: string }[]) => ({
  from: latest([today, ...harvests.map((one) => one.harvestFrom)]),
  to: earliest(harvests.map((one) => one.lastPickupDate)),
});
