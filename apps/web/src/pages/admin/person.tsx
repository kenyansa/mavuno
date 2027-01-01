import { giveStrikeSchema, needsAdmin, RULES, SEVERITIES, type PersonPage, type Severity } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { api, ApiFailure, conductQuery, meQuery, personQuery } from '../../api.ts';
import { FactList } from '../../parts/facts.tsx';
import { Failure, Field, FieldError, focusFirstError, inputStyle, Submit, TextButton, typedIn } from '../../parts/form.tsx';
import { useClock } from '../../parts/names.ts';
import { Opener } from '../../parts/opener.tsx';
import { Page } from '../../parts/page.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from '../../parts/problems.ts';
import { useRecord } from '../../parts/record.tsx';
import { useRule } from '../../parts/rule-words.ts';
import { StrikeItem } from '../../parts/strike.tsx';
import { WordsForm } from '../../parts/words-form.tsx';
import { NotFound } from '../not-found.tsx';

/** What is known about how someone behaves, without saying who it is. */
export function Person() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const { data, error } = useQuery(personQuery(id));
  if (error instanceof ApiFailure && (error.code === 'not_found' || error.code === 'invalid_input')) return <NotFound />;
  if (!data) return error ? <Page title={t('conduct.person')}><Failure error={error} /></Page> : <p className="mx-auto max-w-xl px-4 py-8">{t('loading')}</p>;
  return <Details person={data} />;
}

const useRefresh = () => {
  const queries = useQueryClient();
  return () => queries.invalidateQueries({ queryKey: conductQuery.queryKey });
};

function Details({ person }: { person: PersonPage }) {
  const { t } = useTranslation();
  const clock = useClock();
  const record = useRecord();
  const roles = (['farmer', 'buyer'] as const).filter((role) => person.roles.includes(role));
  return (
    <Page title={t('conduct.person')}>
      <p role="status" className="text-xl font-semibold">
        {t(`conduct.standing.${person.standing}`)}
        {person.until && ` ${t('standing.until', { time: clock(person.until) })}`}
      </p>
      <FactList
        facts={[
          [t('conduct.roles'), roles.map((role) => t(`account.${role}`)).join(', ')],
          [t('conduct.trust'), t(`listing.trust.${person.trustLevel}`)],
          [t('record.title'), record(person.record)],
        ]}
      />
      <Opener title={t('conduct.open')}><Open id={person.id} /></Opener>
      <List title={t('conduct.reports')}>
        {person.reports.map((one) => (
          <li key={one.id} className="py-4">
            <h3 className="font-semibold">{t(`report.kind.${one.kind}`)}</h3>
            <p className="break-words whitespace-pre-line">{one.text}</p>
            <p className="text-base text-soft">{clock(one.createdAt)}</p>
            <Handle what="reports" id={one.id} status={one.status} hint={one.kind === 'unsafe_food' ? t('conduct.unsafeHint') : undefined} />
          </li>
        ))}
      </List>
      <List title={t('conduct.flags')}>
        {person.flags.map((one) => {
          const other = one.userId === person.id ? one.otherUserId : one.userId;
          return (
            <li key={one.id} className="py-4">
              <h3 className="font-semibold">{t(`conduct.flag.${one.kind}`, { count: one.times })}</h3>
              {other && <Link to={`/admin/people/${other}`} className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">{t('conduct.other')}</Link>}
              <p className="text-base text-soft">{clock(one.createdAt)}</p>
              <Handle what="flags" id={one.id} status={one.status} />
            </li>
          );
        })}
      </List>
      <List title={t('standing.strikes')}>
        {person.strikes.map((strike) => (
          <StrikeItem key={strike.id} strike={strike}>
            {strike.may.includes('review') && <Review id={strike.id} />}
            {strike.may.includes('decide_appeal') && <DecideAppeal id={strike.id} />}
          </StrikeItem>
        ))}
      </List>
      {person.standing !== 'banned' && <GiveStrike person={person} />}
    </Page>
  );
}

function List({ title, children }: { title: string; children: ReactNode[] }) {
  if (!children.length) return null;
  return (
    <section className="mt-8">
      <h2 className="text-xl font-bold">{title}</h2>
      <ul className="mt-2 divide-y divide-line/40 border-y border-line/40">{children}</ul>
    </section>
  );
}

/** Who it is, for a reason that is written down (rule S5). */
function Open({ id }: { id: string }) {
  const { t } = useTranslation();
  const open = useMutation({ mutationFn: (reason: string) => api.openDetails(id, reason) });
  if (!open.data) return <WordsForm label={t('conduct.openWhy')} hint={t('conduct.openHint')} send={t('conduct.openSend')} least={5} most={300} work={open} />;
  const { name, businessName, phone } = open.data;
  return <p role="status" className="font-semibold">{[name, businessName, phone].filter(Boolean).join(', ')}</p>;
}

function Handle({ what, id, status, hint }: { what: 'reports' | 'flags'; id: string; status: 'open' | 'dismissed' | 'acted_on'; hint?: string | undefined }) {
  const { t } = useTranslation();
  const handle = useMutation({ mutationFn: (result: 'dismissed' | 'acted_on') => api.handle(what, id, result), onSettled: useRefresh() });
  if (status !== 'open') return <p className="font-semibold">{t(`conduct.handled.${status}`)}</p>;
  return (
    <>
      {hint && <p>{hint}</p>}
      <div className="flex flex-wrap gap-x-6">
        {(['dismissed', 'acted_on'] as const).map((result) => (
          <TextButton key={result} aria-disabled={handle.isPending} onClick={() => { if (!handle.isPending) handle.mutate(result); }}>
            {t(`conduct.handle.${result}`)}
          </TextButton>
        ))}
      </div>
      <Failure error={handle.error} />
    </>
  );
}

function Review({ id }: { id: string }) {
  const { t } = useTranslation();
  const review = useMutation({ mutationFn: (ban: boolean) => api.reviewStrike(id, ban), onSettled: useRefresh() });
  return (
    <div>
      <p className="mt-2">{t('conduct.reviewHint')}</p>
      <div className="flex flex-wrap gap-x-6">
        {[true, false].map((ban) => (
          <TextButton key={String(ban)} aria-disabled={review.isPending} onClick={() => { if (!review.isPending) review.mutate(ban); }}>
            {t(ban ? 'conduct.ban' : 'conduct.takeBack')}
          </TextButton>
        ))}
      </div>
      <Failure error={review.error} />
    </div>
  );
}

function DecideAppeal({ id }: { id: string }) {
  const { t } = useTranslation();
  const [remove, setRemove] = useState(false);
  const decide = useMutation({ mutationFn: (answer: string) => api.decideAppeal(id, { remove, answer }), onSettled: useRefresh() });
  return (
    <div className="mt-4">
      <fieldset>
        <legend className="font-semibold">{t('conduct.appeal')}</legend>
        {[false, true].map((one) => (
          <label key={String(one)} className="flex min-h-11 items-center gap-3">
            <input type="radio" name={`appeal-${id}`} checked={remove === one} onChange={() => setRemove(one)} className="size-5 shrink-0 accent-leaf" />
            {t(one ? 'conduct.takeBack' : 'conduct.uphold')}
          </label>
        ))}
      </fieldset>
      <WordsForm label={t('dispute.reason')} hint={t('conduct.theyRead')} send={t('dispute.save')} work={decide} />
    </div>
  );
}

function GiveStrike({ person }: { person: PersonPage }) {
  const { t } = useTranslation();
  const rule = useRule();
  const [asked] = useSearchParams();
  const lotId = asked.get('lot');
  const { data: me } = useQuery(meQuery);
  const [severity, setSeverity] = useState<Severity | null>(null);
  const [found, setFound] = useState(NO_PROBLEMS);
  const give = useMutation({ mutationFn: (input: Parameters<typeof api.giveStrike>[1]) => api.giveStrike(person.id, input), onSettled: useRefresh() });
  const problems = new Map([...foundByApi(give.error), ...found]);
  const consequence = severity && person.next[severity];
  const mayGive = !consequence || !needsAdmin(consequence) || me?.roles.includes('admin');
  return (
    <form
      noValidate
      // What was marked may be right now, and is checked again when it is sent.
      onChange={() => setFound(NO_PROBLEMS)}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const checked = giveStrikeSchema.safeParse({ severity, rule: typedIn(form, 'rule'), reason: typedIn(form, 'reason'), lotId, consequence });
        setFound(foundHere(checked.error));
        if (!checked.success) focusFirstError(form);
        else if (mayGive) give.mutate(checked.data, { onSuccess: () => { form.reset(); setSeverity(null); } });
      }}
    >
      <h2 className="mt-10 text-xl font-bold">{t('conduct.give')}</h2>
      <p>{t(lotId ? 'conduct.giveLot' : 'conduct.giveHint')}</p>
      <Field label={t('conduct.rule')} error={problems.has('rule') ? t('fields.choose') : undefined}>
        {(props) => (
          <select {...props} name="rule" defaultValue="" className={inputStyle}>
            <option value="" disabled>{t('fields.choose')}</option>
            {RULES.map((one) => <option key={one} value={one}>{rule(one)}</option>)}
          </select>
        )}
      </Field>
      <fieldset className="mt-6">
        <legend className="font-semibold">{t('conduct.severity')}</legend>
        {SEVERITIES.map((one) => (
          <label key={one} className="flex min-h-11 items-center gap-3 py-1">
            <input
              type="radio" name="severity" checked={severity === one} onChange={() => setSeverity(one)} className="size-5 shrink-0 accent-leaf"
              aria-invalid={problems.has('severity') || undefined} aria-describedby={problems.has('severity') ? 'severity-error' : undefined}
            />
            {t(`conduct.severities.${one}`)}
          </label>
        ))}
        <FieldError id="severity-error" error={problems.has('severity') ? t('fields.choose') : undefined} />
      </fieldset>
      <p role="status" className="mt-4 font-semibold">
        {consequence && t('conduct.brings', { what: t(`standing.brought.${consequence}`) })}
        {!mayGive && ` ${t('errors.needs_admin')}`}
      </p>
      <Field label={t('dispute.reason')} hint={t('conduct.theyRead')} error={problems.has('reason') ? t('problem.write') : undefined}>
        {(props) => <textarea {...props} name="reason" rows={4} maxLength={1000} className={inputStyle} />}
      </Field>
      <Failure error={give.error} />
      <Submit busy={give.isPending}>{t('conduct.save')}</Submit>
    </form>
  );
}
