import { decideDisputeSchema, formatCents, OUTCOMES, parseShillings, shareOut, SIDES, type DisputedLot, type Outcome, type Side, type StaffDispute } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { api, ApiFailure, demoQuery, disputesQuery, staffDisputeQuery } from '../../api.ts';
import { DecisionPart, DisputedLotFacts, DisputeStory } from '../../parts/dispute-story.tsx';
import { Failure, Field, FieldError, focusFirstError, inputStyle, Submit, TextButton, typedIn } from '../../parts/form.tsx';
import { Page } from '../../parts/page.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from '../../parts/problems.ts';
import { NotFound } from '../not-found.tsx';

/** One dispute, for the person who decides it. */
export function DisputePage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const { data, error } = useQuery(staffDisputeQuery(id));
  if (error instanceof ApiFailure && (error.code === 'not_found' || error.code === 'invalid_input')) return <NotFound />;
  if (!data) return error ? <Page title={t('dispute.title')}><Failure error={error} /></Page> : <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  return <Details found={data} />;
}

function Details({ found: { lot, dispute, may, proposed } }: { found: StaffDispute }) {
  const { t } = useTranslation();
  return (
    <Page title={`${t('dispute.title')} ${lot.reference}`}>
      <p role="status" className="text-xl font-semibold">{t(`problem.status.${dispute.status}`)}</p>
      <DisputedLotFacts lot={lot} />
      <DisputeStory dispute={dispute} photoUrl={(id) => `/api/admin/disputes/${dispute.id}/photos/${id}`} />
      {proposed && <DecisionPart decision={proposed} title={t('dispute.proposed')} />}
      {may.includes('decide') && <Decide id={dispute.id} lot={lot} />}
      {may.includes('check') && <Check id={dispute.id} />}
      <PersonLinks lotId={lot.id} />
      {proposed && !may.includes('check') && <p className="mt-4">{t('dispute.needsSecond')}</p>}
      {dispute.status === 'appealed' && !proposed && !may.includes('decide') && <p className="mt-4">{t('dispute.needsOther')}</p>}
    </Page>
  );
}

/** To look at how someone behaved before, and to give a strike for this booking. */
function PersonLinks({ lotId }: { lotId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: demo } = useQuery(demoQuery);
  const open = useMutation({
    mutationFn: (side: Side) => api.personOfLot(lotId, side),
    onSuccess: ({ id }) => void navigate(`/admin/people/${id}?lot=${lotId}`),
  });
  // Support in the demo may see the disputes of its own story, and nothing else.
  if (demo?.story?.current === 'support') return null;
  return (
    <div className="mt-6 flex flex-wrap gap-x-6">
      {SIDES.map((side) => <TextButton key={side} onClick={() => open.mutate(side)}>{t(`conduct.see.${side}`)}</TextButton>)}
      <Failure error={open.error} />
    </div>
  );
}

const useRefresh = () => {
  const queries = useQueryClient();
  return () => queries.invalidateQueries({ queryKey: disputesQuery.queryKey });
};

function Decide({ id, lot }: { id: string; lot: DisputedLot }) {
  const { t } = useTranslation();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [share, setShare] = useState('');
  const [found, setFound] = useState(NO_PROBLEMS);
  const decide = useMutation({ mutationFn: (input: Parameters<typeof api.decideDispute>[1]) => api.decideDispute(id, input), onSettled: useRefresh() });
  const problems = new Map([...foundByApi(decide.error), ...found]);
  const shareCents = outcome === 'completed' ? lot.depositCents : outcome === 'refunded' ? 0 : parseShillings(share);
  const isPossible = outcome && shareCents !== null && shareCents <= lot.depositCents && shareCents % 100 === 0;
  const parts = isPossible ? shareOut(lot, shareCents) : null;
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const checked = decideDisputeSchema.safeParse({
          outcome, reason: typedIn(form, 'reason'), ...(outcome === 'split' ? { farmerShareCents: shareCents ?? 0 } : {}),
        });
        const wrong = new Map(foundHere(checked.error));
        if (outcome === 'split' && !(parts && parts.farmerCents > 0 && parts.depositBack > 0)) wrong.set('farmerShareCents', 'invalid');
        setFound(wrong);
        if (checked.success && !wrong.size) decide.mutate(checked.data);
        else focusFirstError(form);
      }}
    >
      <h2 className="mt-10 text-xl font-bold">{t('dispute.decide')}</h2>
      <fieldset className="mt-4">
        <legend className="font-semibold">{t('dispute.who')}</legend>
        {OUTCOMES.map((one) => (
          <label key={one} className="flex min-h-11 items-center gap-3">
            <input
              type="radio" name="outcome" value={one} checked={outcome === one} onChange={() => setOutcome(one)}
              aria-invalid={problems.has('outcome') || undefined} aria-describedby={problems.has('outcome') ? 'outcome-error' : undefined}
              className="size-5 shrink-0 accent-leaf"
            />
            {t(`dispute.choice.${one}`)}
          </label>
        ))}
        <FieldError id="outcome-error" error={problems.has('outcome') ? t('fields.choose') : undefined} />
      </fieldset>
      {outcome === 'split' && (
        <Field label={t('dispute.share')} hint={t('dispute.shareHint', { most: formatCents(lot.depositCents) })} error={problems.has('farmerShareCents') ? t('dispute.shareWrong') : undefined}>
          {(props) => <input {...props} inputMode="numeric" value={share} onChange={(event) => { setShare(event.target.value); setFound(NO_PROBLEMS); }} className={inputStyle} />}
        </Field>
      )}
      <p role="status" className="mt-4 font-semibold">
        {parts && t('problem.parts', { farmer: formatCents(parts.farmerCents), buyer: formatCents(parts.buyerCents) })}
      </p>
      <Field label={t('dispute.reason')} hint={t('dispute.reasonHint')} error={problems.has('reason') ? t('problem.write') : undefined}>
        {(props) => <textarea {...props} name="reason" rows={4} maxLength={1000} className={inputStyle} />}
      </Field>
      <Failure error={decide.error} />
      <Submit busy={decide.isPending}>{t('dispute.save')}</Submit>
    </form>
  );
}

function Check({ id }: { id: string }) {
  const { t } = useTranslation();
  const check = useMutation({ mutationFn: (approve: boolean) => api.checkDecision(id, approve), onSettled: useRefresh() });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        check.mutate(true);
      }}
    >
      <p className="mt-4">{t('dispute.checkHint')}</p>
      <Failure error={check.error} />
      <Submit busy={check.isPending}>{t('dispute.approve')}</Submit>
      <TextButton
        aria-disabled={check.isPending}
        onClick={() => {
          if (!check.isPending) check.mutate(false);
        }}
      >
        {t('dispute.sendBack')}
      </TextButton>
    </form>
  );
}
