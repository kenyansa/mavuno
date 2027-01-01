import { LANGUAGES, registerFarmerSchema, type Point } from '@mavuno/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { agentCountiesQuery, api, ApiFailure } from '../../api.ts';
import { Failure, Field, FieldError, focusFirstError, inputStyle, Submit, TextButton, typedIn } from '../../parts/form.tsx';
import { Page } from '../../parts/page.tsx';
import { PinField } from '../../parts/pin-field.tsx';
import { PlaceFields } from '../../parts/place-fields.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from '../../parts/problems.ts';

/** For an agent who sits with a farmer without a smartphone. */
export function RegisterFarmer() {
  const { t } = useTranslation();
  const { data: counties, error } = useQuery(agentCountiesQuery);
  const [count, setCount] = useState(0);
  return (
    <Page title={t('agent.register')}>
      <Failure error={error} />
      {counties?.length === 0 && <p>{t('agent.noCountyYet')}</p>}
      {counties && counties.length > 0 && (
        <>
          <p>{t('agent.where', { counties: counties.map((one) => one.name).join(', ') })}</p>
          <p className="mt-2">{t('agent.free')}</p>
          {/* The next farmer starts with an empty form. */}
          <FarmerForm key={count} onNext={() => setCount(count + 1)} />
        </>
      )}
    </Page>
  );
}

function FarmerForm({ onNext }: { onNext: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [wardId, setWardId] = useState<number | null>(null);
  const [pin, setPin] = useState<Point | null>(null);
  const [found, setFound] = useState(NO_PROBLEMS);
  const save = useMutation({ mutationFn: api.registerFarmer, onError: () => setFound(NO_PROBLEMS) });
  const problems = new Map([...foundByApi(save.error), ...found]);
  if (save.isSuccess) {
    return (
      <div role="status" className="mt-6">
        <p className="font-semibold">{t('agent.done')}</p>
        <TextButton onClick={onNext}>{t('agent.another')}</TextButton>
      </div>
    );
  }
  const nameProblem = problems.get('name');
  return (
    <form
      noValidate
      onChange={() => {
        setFound(NO_PROBLEMS);
        if (save.isError) save.reset();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const checked = registerFarmerSchema.safeParse({
          name: typedIn(form, 'name'), phone: typedIn(form, 'phone'), language: typedIn(form, 'language'), wardId, pin, rulesAccepted: typedIn(form, 'rules') === 'yes',
        });
        setFound(foundHere(checked.error));
        if (checked.success) save.mutate(checked.data);
        else focusFirstError(form);
      }}
    >
      <Field label={t('agent.name')} error={nameProblem && t(nameProblem === 'contact' ? 'fields.contact' : 'agent.nameWrong')}>
        {(props) => <input {...props} name="name" autoComplete="off" maxLength={100} className={inputStyle} />}
      </Field>
      <Field label={t('agent.phone')} hint={t('agent.phoneHint')} error={problems.has('phone') ? t(save.error instanceof ApiFailure && save.error.code === 'phone_taken' ? 'errors.phone_taken' : 'agent.phoneWrong') : undefined}>
        {(props) => <input {...props} name="phone" type="tel" autoComplete="off" className={inputStyle} />}
      </Field>
      <fieldset className="mt-6">
        <legend className="font-semibold">{t('agent.language')}</legend>
        {LANGUAGES.map((one) => (
          <label key={one} className="flex min-h-11 items-center gap-3">
            <input type="radio" name="language" value={one} defaultChecked={one === 'sw'} className="size-5 shrink-0 accent-leaf" />
            {t(`agent.languages.${one}`)}
          </label>
        ))}
      </fieldset>
      <PlaceFields title={t('agent.place')} error={problems.has('wardId') ? t('agent.placeWrong') : undefined} onChange={setWardId} />
      <PinField wardId={wardId} pin={pin} error={problems.has('pin') ? t('errors.pin_too_far') : undefined} onChange={setPin} />
      <div className="mt-6">
        <label className="flex items-start gap-3">
          <input
            type="checkbox" name="rules" value="yes" className="mt-0.5 size-6 shrink-0 accent-leaf"
            aria-invalid={problems.has('rulesAccepted') || undefined} aria-describedby={`${id}-rules`}
          />
          {t('agent.rules')}
        </label>
        <FieldError id={`${id}-rules`} error={problems.has('rulesAccepted') ? t('agent.rulesWrong') : undefined} />
        <Link to="/rules" target="_blank" className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">{t('nav.rules')}</Link>
      </div>
      <Failure error={save.error} />
      <Submit busy={save.isPending}>{t('agent.save')}</Submit>
    </form>
  );
}
