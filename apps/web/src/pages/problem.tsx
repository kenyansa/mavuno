import { problemsOf, reportProblemSchema, type Dispute, type MyDispute, type Side } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { api, ApiFailure, bookingsQuery, myDisputeQuery, ordersQuery } from '../api.ts';
import { DisputedLotFacts, DisputeStory } from '../parts/dispute-story.tsx';
import { Failure, Field, FieldError, focusFirstError, inputStyle, Submit, typedIn } from '../parts/form.tsx';
import { useClock } from '../parts/names.ts';
import { Opener } from '../parts/opener.tsx';
import { Page } from '../parts/page.tsx';
import { foundHere, NO_PROBLEMS } from '../parts/problems.ts';
import { shrinkPhoto } from '../parts/shrink-photo.ts';
import { NotFound } from './not-found.tsx';

/** A problem with one booking, for the buyer and the farmer: reporting it, answering, the decision and an appeal. */
export function Problem() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const { data, error } = useQuery(myDisputeQuery(id));
  if (error instanceof ApiFailure && (error.code === 'not_found' || error.code === 'invalid_input')) return <NotFound />;
  if (!data) return error ? <Page title={t('problem.title')}><Failure error={error} /></Page> : <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  return <Details key={id} found={data} />;
}

function Details({ found: { lot, side, dispute, may } }: { found: MyDispute }) {
  const { t } = useTranslation();
  const can = (action: MyDispute['may'][number]) => may.includes(action);
  return (
    <Page title={dispute ? t('problem.title') : t('problem.report')}>
      {dispute && <Where dispute={dispute} />}
      <DisputedLotFacts lot={lot} />
      {can('report') && <Report lotId={lot.id} side={side} />}
      {!dispute && !can('report') && <p>{t('problem.notNow')}</p>}
      {dispute && <DisputeStory dispute={dispute} photoUrl={(id) => `/api/me/lots/${lot.id}/dispute/photos/${id}`} />}
      {can('answer') && <Words lotId={lot.id} label={t('problem.yourSide')} hint={t('problem.yourSideHint')} button={t('problem.sendAnswer')} send={api.answerProblem} />}
      {can('add_photo') && <AddPhoto lotId={lot.id} />}
      {can('accept') && <Accept lotId={lot.id} />}
      {can('appeal') && (
        <div className="mt-4">
          <Opener title={t('problem.appeal')}>
            <Words lotId={lot.id} label={t('problem.appealWhy')} hint={t('problem.appealHint')} button={t('problem.sendAppeal')} send={api.appealProblem} />
          </Opener>
        </div>
      )}
      <p className="mt-8">
        <Link to={side === 'buyer' ? `/orders/${lot.orderId}` : '/bookings'} className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">
          {side === 'buyer' ? t('problem.toOrder') : t('problem.toBookings')}
        </Link>
      </p>
    </Page>
  );
}

/** What happens next, and until when. */
function Where({ dispute: { status, answerDueAt, decisionDueAt, appealUntil } }: { dispute: Dispute }) {
  const { t } = useTranslation();
  const clock = useClock();
  const until = status === 'waiting_for_answer' ? answerDueAt : status === 'decided' ? appealUntil : decisionDueAt;
  return (
    <div role="status">
      <p className="text-xl font-semibold">{t(`problem.status.${status}`)}</p>
      <p>{t(`problem.next.${status}`, { time: until ? clock(until) : '' })}</p>
    </div>
  );
}

/** Everything here may also change the order and the bookings. */
function useSend<Input>(send: (input: Input) => Promise<unknown>) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSettled: () => Promise.all([['dispute'], ordersQuery.queryKey, bookingsQuery.queryKey].map((queryKey) => queries.invalidateQueries({ queryKey }))),
  });
}

function Report({ lotId, side }: { lotId: string; side: Side }) {
  const { t } = useTranslation();
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const report = useSend((input: Parameters<typeof api.reportProblem>[1]) => api.reportProblem(lotId, input));
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const checked = reportProblemSchema.safeParse({ kind: typedIn(form, 'kind'), reason: typedIn(form, 'reason') });
        setProblems(foundHere(checked.error));
        if (checked.success) report.mutate(checked.data);
        else focusFirstError(form);
      }}
    >
      <p>{t('problem.reportLead')}</p>
      <fieldset className="mt-6">
        <legend className="font-semibold">{t('problem.what')}</legend>
        {problemsOf(side).map((kind) => (
          <label key={kind} className="flex min-h-11 items-center gap-3">
            <input type="radio" name="kind" value={kind} aria-invalid={problems.has('kind') || undefined} aria-describedby={problems.has('kind') ? 'kind-error' : undefined} className="size-5 shrink-0 accent-leaf" />
            {t(`problem.kind.${kind}`)}
          </label>
        ))}
        <FieldError id="kind-error" error={problems.has('kind') ? t('fields.choose') : undefined} />
      </fieldset>
      <Field label={t('problem.tell')} hint={t('problem.tellHint')} error={problems.has('reason') ? t('problem.write') : undefined}>
        {(props) => <textarea {...props} name="reason" rows={5} maxLength={1000} className={inputStyle} />}
      </Field>
      <Failure error={report.error} />
      <Submit busy={report.isPending}>{t('problem.send')}</Submit>
    </form>
  );
}

function Words({ lotId, label, hint, button, send }: { lotId: string; label: string; hint: string; button: string; send: (lotId: string, words: string) => Promise<null> }) {
  const { t } = useTranslation();
  const [isEmpty, setIsEmpty] = useState(false);
  const sending = useSend((words: string) => send(lotId, words));
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const words = typedIn(form, 'words').trim();
        setIsEmpty(!words);
        if (words) sending.mutate(words);
        else focusFirstError(form);
      }}
    >
      <Field label={label} hint={hint} error={isEmpty ? t('problem.write') : undefined}>
        {(props) => <textarea {...props} name="words" rows={5} maxLength={1000} className={inputStyle} />}
      </Field>
      <Failure error={sending.error} />
      <Submit busy={sending.isPending}>{button}</Submit>
    </form>
  );
}

function AddPhoto({ lotId }: { lotId: string }) {
  const { t } = useTranslation();
  const add = useSend(async (file: File) => api.addProblemPhoto(lotId, await shrinkPhoto(file)));
  return (
    <>
      <label className="mt-8 flex min-h-12 cursor-pointer items-center justify-center rounded-md border-2 border-leaf bg-white px-5 font-bold text-leaf focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-ink hover:bg-paper">
        {add.isPending ? t('photo.sending') : t('problem.addPhoto')}
        <input
          type="file"
          accept="image/*"
          disabled={add.isPending}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // So that the same photo can be picked again after a failure.
            event.target.value = '';
            if (file) add.mutate(file);
          }}
        />
      </label>
      <p role="status" className="sr-only">{add.isSuccess && t('photo.added')}</p>
      <Failure error={add.error} />
    </>
  );
}

function Accept({ lotId }: { lotId: string }) {
  const { t } = useTranslation();
  const accept = useSend(() => api.acceptDecision(lotId));
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        accept.mutate(undefined);
      }}
    >
      <Failure error={accept.error} />
      <Submit busy={accept.isPending}>{t('problem.accept')}</Submit>
      <p className="mt-2 text-base text-soft">{t('problem.acceptHint')}</p>
    </form>
  );
}
