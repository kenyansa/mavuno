import { FARMER_REASONS, farmerCancelSchema, handoverSchema, reduceLotSchema, type Booking, type FarmerReason, type Handover } from '@mavuno/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, bookingsQuery, earningsQuery, listingsQuery } from '../../api.ts';
import { Failure, Field, focusFirstError, inputStyle, Submit, typedIn } from '../../parts/form.tsx';
import { useName } from '../../parts/names.ts';
import { Opener } from '../../parts/opener.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from '../../parts/problems.ts';

/** What a farmer does with a booking that is paid: finish it, or say early that something is wrong. */
export function ManageBooking({ booking }: { booking: Booking }) {
  const { t } = useTranslation();
  const isFree = new Date(booking.freeUntil) > new Date();
  return (
    <div className="mt-3">
      <Opener title={t('booking.finish')}>
        <Finish booking={booking} />
      </Opener>
      {isFree && booking.quantity > 1 && (
        <Opener title={t('booking.smaller')}>
          <Reduce booking={booking} />
        </Opener>
      )}
      <Opener title={t('booking.cannot')}>
        <Cancel id={booking.id} />
      </Opener>
    </div>
  );
}

function useRefresh() {
  const queries = useQueryClient();
  return () => Promise.all([bookingsQuery, listingsQuery, earningsQuery].map(({ queryKey }) => queries.invalidateQueries({ queryKey })));
}

function Finish({ booking }: { booking: Booking }) {
  const { t } = useTranslation();
  const name = useName();
  const refresh = useRefresh();
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const finish = useMutation({
    mutationFn: (input: Handover) => api.handOver(booking.id, input),
    onError: (error) => setProblems(foundByApi(error)),
    onSettled: refresh,
  });
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const checked = handoverSchema.safeParse({ code: typedIn(form, 'code').replaceAll(' ', ''), quantity: Number(typedIn(form, 'quantity')) });
    setProblems(foundHere(checked.error));
    if (checked.success) finish.mutate(checked.data);
    else focusFirstError(form);
  }
  return (
    <form onSubmit={submit} noValidate>
      <p>{t('booking.finishHint')}</p>
      <Field label={t('booking.collected', { unit: name(booking.names.unit) })} error={problems.has('quantity') ? t('order.quantityWrong', { most: booking.quantity }) : undefined}>
        {(props) => <input {...props} name="quantity" inputMode="numeric" defaultValue={booking.quantity} className={inputStyle} />}
      </Field>
      <Field label={t('booking.code')} error={problems.has('code') ? t('fields.code') : undefined}>
        {(props) => <input {...props} name="code" inputMode="numeric" autoComplete="off" maxLength={7} className={`${inputStyle} font-mono text-2xl tracking-widest`} />}
      </Field>
      <Failure error={finish.error} />
      <Submit busy={finish.isPending}>{t('booking.finishSave')}</Submit>
    </form>
  );
}

function Reduce({ booking }: { booking: Booking }) {
  const { t } = useTranslation();
  const name = useName();
  const refresh = useRefresh();
  const [wrong, setWrong] = useState(false);
  const reduce = useMutation({ mutationFn: (quantity: number) => api.reduceLot(booking.id, quantity), onSettled: refresh });
  const most = booking.quantity - 1;
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const checked = reduceLotSchema.safeParse({ quantity: Number(typedIn(form, 'quantity')) });
    const ok = checked.success && checked.data.quantity <= most;
    setWrong(!ok);
    if (ok) reduce.mutate(checked.data.quantity);
    else focusFirstError(form);
  }
  return (
    <form onSubmit={submit} noValidate>
      <p>{t('booking.smallerHint')}</p>
      <Field label={t('booking.smallerHow', { unit: name(booking.names.unit) })} error={wrong ? t('order.quantityWrong', { most }) : undefined}>
        {(props) => <input {...props} name="quantity" inputMode="numeric" className={inputStyle} />}
      </Field>
      <Failure error={reduce.error} />
      <Submit busy={reduce.isPending}>{t('booking.smallerSave')}</Submit>
    </form>
  );
}

function Cancel({ id }: { id: string }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [wrong, setWrong] = useState(false);
  const cancel = useMutation({ mutationFn: (reason: FarmerReason) => api.cancelBooking(id, reason), onSettled: refresh });
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const checked = farmerCancelSchema.safeParse({ reason: typedIn(form, 'reason') });
    setWrong(!checked.success);
    if (checked.success) cancel.mutate(checked.data.reason);
    else focusFirstError(form);
  }
  return (
    <form onSubmit={submit} noValidate>
      <p>{t('booking.cannotHint')}</p>
      <Field label={t('booking.reason')} error={wrong ? t('fields.choose') : undefined}>
        {(props) => (
          <select {...props} name="reason" className={inputStyle}>
            <option value="">{t('signUp.choose')}</option>
            {FARMER_REASONS.map((reason) => (
              <option key={reason} value={reason}>{t(`booking.reasons.${reason}`)}</option>
            ))}
          </select>
        )}
      </Field>
      <Failure error={cancel.error} />
      <Submit busy={cancel.isPending}>{t('booking.cannotSave')}</Submit>
    </form>
  );
}
