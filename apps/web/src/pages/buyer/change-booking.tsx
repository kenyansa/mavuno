import { formatCents, PICKUP_HOURS, pickupSchema, todayInKenya, type Order } from '@mavuno/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ordersQuery } from '../../api.ts';
import { Failure, Field, focusFirstError, inputStyle, Submit, typedIn } from '../../parts/form.tsx';
import { useClock } from '../../parts/names.ts';
import { Opener } from '../../parts/opener.tsx';

type Lot = Order['lots'][number];

/** What a buyer can still change after paying. */
export function ChangeBooking({ orderId, lot }: { orderId: string; lot: Lot }) {
  const { t } = useTranslation();
  const isFree = new Date(lot.freeUntil) > new Date();
  return (
    <div className="mt-3">
      {isFree && (
        <Opener title={t('order.changeDay')}>
          <ChangeDay orderId={orderId} lot={lot} />
        </Opener>
      )}
      <Opener title={t('order.lotCancel')}>
        <CancelLot orderId={orderId} lot={lot} isFree={isFree} />
      </Opener>
    </div>
  );
}

function ChangeDay({ orderId, lot }: { orderId: string; lot: Lot }) {
  const { t } = useTranslation();
  const clock = useClock();
  const queries = useQueryClient();
  const [wrong, setWrong] = useState(false);
  const change = useMutation({
    mutationFn: (pickup: { day: string; hour: number }) => api.changePickup(orderId, lot.id, pickup),
    onSettled: () => queries.invalidateQueries({ queryKey: ordersQuery.queryKey }),
  });
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const checked = pickupSchema.safeParse({ day: typedIn(form, 'day'), hour: Number(typedIn(form, 'hour')) });
        setWrong(!checked.success);
        if (checked.success) change.mutate(checked.data);
        else focusFirstError(form);
      }}
    >
      <p>{t('order.changeDayHint', { time: clock(lot.freeUntil) })}</p>
      <Field label={t('order.day')} error={wrong ? t('fields.choose') : undefined}>
        {(props) => <input {...props} type="date" name="day" min={todayInKenya()} className={inputStyle} />}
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
      <Failure error={change.error} />
      <p role="status" className="mt-4 font-semibold">{change.isSuccess && t('order.dayChanged')}</p>
      <Submit busy={change.isPending}>{t('order.saveDay')}</Submit>
    </form>
  );
}

function CancelLot({ orderId, lot, isFree }: { orderId: string; lot: Lot; isFree: boolean }) {
  const { t } = useTranslation();
  const clock = useClock();
  const queries = useQueryClient();
  const cancel = useMutation({
    // Says what the buyer has read here, so that nobody loses a deposit by surprise.
    mutationFn: () => api.cancelLot(orderId, lot.id, isFree),
    onSettled: () => queries.invalidateQueries({ queryKey: ordersQuery.queryKey }),
  });
  const words = { amount: formatCents(lot.depositCents), time: clock(lot.freeUntil) };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        cancel.mutate();
      }}
    >
      <p>{t(isFree ? 'order.lotCancelFree' : 'order.lotCancelLate', words)}</p>
      <Failure error={cancel.error} />
      <Submit busy={cancel.isPending}>{t('order.cancelYes')}</Submit>
    </form>
  );
}
