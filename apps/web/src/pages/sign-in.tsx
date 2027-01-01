import { codeSchema, phoneSchema } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate } from 'react-router';
import { renderSVG } from 'uqr';
import { api, demoQuery, meQuery } from '../api.ts';
import { Failure, Field, focusFirstError, inputStyle, Submit, TextButton, typedIn } from '../parts/form.tsx';
import { useNextPage } from '../parts/next-page.ts';
import { Page } from '../parts/page.tsx';
import { changeLanguage, currentLanguage } from '../text/index.ts';

export function SignIn() {
  const { data: me } = useQuery(meQuery);
  const { next } = useNextPage();
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(false);
  const [staff, setStaff] = useState<{ setupUri: string | null } | null>(null);

  if (me) return <Navigate to={next} replace />;
  if (staff) return <AuthenticatorStep setupUri={staff.setupUri} />;
  // Each step is its own page, with its own heading for focus to move to.
  return sent ? (
    <CodeStep phone={phone} onOtherPhone={() => setSent(false)} onStaff={setStaff} />
  ) : (
    <PhoneStep
      phone={phone}
      onSent={(number) => {
        setPhone(number);
        setSent(true);
      }}
    />
  );
}

function PhoneStep({ phone, onSent }: { phone: string; onSent: (phone: string) => void }) {
  const { t } = useTranslation();
  const { data: demo } = useQuery(demoQuery);
  const [invalid, setInvalid] = useState(false);
  const send = useMutation({
    mutationFn: (number: string) => api.sendCode(number, currentLanguage()),
    onSuccess: (_, number) => onSent(number),
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = typedIn(event.currentTarget, 'phone');
    const ok = phoneSchema.safeParse(typed).success;
    setInvalid(!ok);
    if (ok) send.mutate(typed);
    else focusFirstError(event.currentTarget);
  }

  return (
    <Page title={t('signIn.title')}>
      {demo?.isOn ? (
        <p className="mb-4 rounded-md border-2 border-maize bg-white px-4 py-3">
          {t('story.noSms')}{' '}
          <Link to="/demo" className="font-semibold text-leaf underline underline-offset-4">{t('story.home')}</Link>
        </p>
      ) : (
        <p>{t('signIn.intro')}</p>
      )}
      <form onSubmit={submit} noValidate>
        <Field label={t('signIn.phone')} hint={t('signIn.phoneHint')} error={invalid ? t('fields.phone') : undefined}>
          {(props) => (
            <input {...props} name="phone" type="tel" autoComplete="tel" defaultValue={phone} required className={inputStyle} />
          )}
        </Field>
        <Failure error={send.error} />
        <Submit busy={send.isPending}>{t('signIn.send')}</Submit>
      </form>
    </Page>
  );
}

interface CodeStepProps {
  phone: string;
  onOtherPhone: () => void;
  onStaff: (step: { setupUri: string | null }) => void;
}

function CodeStep({ phone, onOtherPhone, onStaff }: CodeStepProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { query } = useNextPage();
  const queries = useQueryClient();
  const [invalid, setInvalid] = useState(false);
  const again = useMutation({ mutationFn: () => api.sendCode(phone, currentLanguage()) });
  const check = useMutation({
    mutationFn: (code: string) => api.signIn(phone, code),
    onMutate: () => again.reset(),
    onSuccess: async (result) => {
      if (result.status === 'new') return navigate(`/sign-up${query}`);
      if (result.status === 'authenticator') return onStaff(result);
      await changeLanguage(result.me.language);
      queries.setQueryData(meQuery.queryKey, result.me);
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = typedIn(event.currentTarget, 'code').replaceAll(/\s/g, '');
    const ok = codeSchema.safeParse(code).success;
    setInvalid(!ok);
    if (ok) check.mutate(code);
    else focusFirstError(event.currentTarget);
  }

  return (
    <Page title={t('signIn.codeTitle')}>
      <p>{t('signIn.codeIntro', { phone })}</p>
      <form onSubmit={submit} noValidate>
        <Field label={t('signIn.code')} hint={t('signIn.codeHint')} error={invalid ? t('fields.code') : undefined}>
          {(props) => (
            <input
              {...props}
              name="code"
              inputMode="numeric"
              // Lets the phone offer the code from the SMS.
              autoComplete="one-time-code"
              required
              className={`${inputStyle} max-w-48 text-2xl tracking-widest`}
            />
          )}
        </Field>
        <Failure error={check.error ?? again.error} />
        <p role="status" className={again.isSuccess ? 'mt-6 font-semibold' : ''}>
          {again.isSuccess && t('signIn.sentAgain')}
        </p>
        <Submit busy={check.isPending}>{t('signIn.check')}</Submit>
      </form>
      <div className="mt-4 flex flex-wrap gap-x-6">
        <TextButton
          onClick={() => {
            check.reset();
            again.mutate();
          }}
        >
          {t('signIn.again')}
        </TextButton>
        <TextButton onClick={onOtherPhone}>{t('signIn.otherPhone')}</TextButton>
      </div>
    </Page>
  );
}

/** The second step for staff. */
function AuthenticatorStep({ setupUri }: { setupUri: string | null }) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const [invalid, setInvalid] = useState(false);
  const check = useMutation({
    mutationFn: api.authenticator,
    onSuccess: async (me) => {
      await changeLanguage(me.language);
      queries.setQueryData(meQuery.queryKey, me);
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = typedIn(event.currentTarget, 'code').replaceAll(/\s/g, '');
    const ok = codeSchema.safeParse(code).success;
    setInvalid(!ok);
    if (ok) check.mutate(code);
    else focusFirstError(event.currentTarget);
  }

  return (
    <Page title={t(setupUri ? 'authenticator.setupTitle' : 'authenticator.title')}>
      <p>{t(setupUri ? 'authenticator.setupIntro' : 'authenticator.intro')}</p>
      {setupUri && (
        <>
          <img
            alt={t('authenticator.qr')}
            src={`data:image/svg+xml,${encodeURIComponent(renderSVG(setupUri))}`}
            className="my-6 size-56"
          />
          <p>{t('authenticator.byHand')}</p>
          <p className="font-mono break-all select-all">{new URL(setupUri).searchParams.get('secret')}</p>
        </>
      )}
      <form onSubmit={submit} noValidate>
        <Field label={t('authenticator.code')} error={invalid ? t('fields.code') : undefined}>
          {(props) => (
            <input
              {...props}
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              className={`${inputStyle} max-w-48 text-2xl tracking-widest`}
            />
          )}
        </Field>
        <Failure error={check.error} />
        <Submit busy={check.isPending}>{t('authenticator.submit')}</Submit>
      </form>
    </Page>
  );
}
