import { registerSchema, RULES_VERSION, type RegisterInput } from '@mavuno/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { api, ApiFailure, meQuery } from '../api.ts';
import { Failure, Field, FieldError, focusFirstError, inputStyle, Submit } from '../parts/form.tsx';
import { useNextPage } from '../parts/next-page.ts';
import { Page } from '../parts/page.tsx';
import { PlaceFields } from '../parts/place-fields.tsx';
import { foundByApi, foundHere, NO_PROBLEMS } from '../parts/problems.ts';
import { currentLanguage } from '../text/index.ts';

type FieldName = 'roles' | 'name' | 'businessName' | 'email' | 'wardId' | 'notes' | 'rulesVersion';

export function SignUp() {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const { next } = useNextPage();
  const queries = useQueryClient();
  const [wardId, setWardId] = useState<number | null>(null);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const register = useMutation({
    mutationFn: (sent: { input: RegisterInput; form: HTMLFormElement }) => api.register(sent.input),
    onSuccess: async (me) => {
      queries.setQueryData(meQuery.queryKey, me);
      await navigate(next, { replace: true });
    },
    onError: (error, { form }) => {
      const emailTaken = error instanceof ApiFailure && error.code === 'email_taken';
      setProblems(emailTaken ? new Map([['email', 'invalid']]) : foundByApi(error));
      focusFirstError(form);
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    // The same check as the API, without a trip over a slow network.
    const input = {
      name: data.get('name'),
      businessName: data.get('businessName'),
      email: data.get('email'),
      notes: data.get('notes'),
      roles: data.getAll('roles'),
      wardId,
      language: currentLanguage(),
      rulesVersion: data.get('rulesVersion'),
    };
    const checked = registerSchema.safeParse(input);
    setProblems(foundHere(checked.error));
    if (checked.success) register.mutate({ input: checked.data, form });
    else focusFirstError(form);
  }

  const errorFor = (field: FieldName) => {
    const problem = problems.get(field);
    return problem && t(problem === 'contact' ? 'fields.contact' : `fields.${field}`);
  };
  const mustStartAgain =
    register.error instanceof ApiFailure && ['sign_up_expired', 'phone_taken'].includes(register.error.code);
  const checkbox = 'size-6 shrink-0 accent-leaf';

  return (
    <Page title={t('signUp.title')}>
      <p>{t('signUp.intro')}</p>
      <form onSubmit={submit} noValidate>
        <fieldset className="mt-8" aria-describedby={`${id}-roles`}>
          <legend className="text-xl font-bold">{t('signUp.roles')}</legend>
          <p className="text-base text-soft">{t('signUp.rolesHint')}</p>
          {(['farmer', 'buyer'] as const).map((role) => (
            <label key={role} className="mt-2 flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-line bg-white px-3">
              <input type="checkbox" name="roles" value={role} aria-invalid={problems.has('roles') || undefined} className={checkbox} />
              {t(`signUp.${role}`)}
            </label>
          ))}
          <FieldError id={`${id}-roles`} error={errorFor('roles')} />
        </fieldset>
        <Field label={t('signUp.name')} error={errorFor('name')}>
          {(props) => <input {...props} name="name" autoComplete="name" maxLength={100} required className={inputStyle} />}
        </Field>
        <Field label={t('signUp.businessName')} optional error={errorFor('businessName')}>
          {(props) => <input {...props} name="businessName" autoComplete="organization" maxLength={100} className={inputStyle} />}
        </Field>
        <Field label={t('signUp.email')} optional error={errorFor('email')}>
          {(props) => <input {...props} name="email" type="email" autoComplete="email" className={inputStyle} />}
        </Field>
        <PlaceFields title={t('signUp.place')} hint={t('signUp.placeHint')} error={errorFor('wardId')} onChange={setWardId} />
        <Field label={t('signUp.notes')} optional error={errorFor('notes')}>
          {(props) => <textarea {...props} name="notes" rows={3} maxLength={300} className={inputStyle} />}
        </Field>
        <div className="mt-6 flex items-start gap-3">
          <input
            id={`${id}-accept`}
            type="checkbox"
            name="rulesVersion"
            value={RULES_VERSION}
            aria-invalid={problems.has('rulesVersion') || undefined}
            aria-describedby={`${id}-accept-error`}
            className={`${checkbox} mt-0.5`}
          />
          <div>
            <label htmlFor={`${id}-accept`}>
              {t('signUp.acceptBefore')}
              <Link to="/rules" target="_blank" className="font-semibold text-leaf underline underline-offset-4">
                {t('signUp.acceptLink')}
              </Link>
              {t('signUp.acceptAfter')}
            </label>
            <FieldError id={`${id}-accept-error`} error={errorFor('rulesVersion')} />
          </div>
        </div>
        <Failure error={register.error} />
        {mustStartAgain && (
          <Link to="/sign-in" className="mt-3 inline-block font-semibold text-leaf underline underline-offset-4">
            {t('signIn.title')}
          </Link>
        )}
        <Submit busy={register.isPending}>{t('signUp.submit')}</Submit>
      </form>
    </Page>
  );
}
