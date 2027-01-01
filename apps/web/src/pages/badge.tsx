import { idNumberSchema, type MyTrust } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, trustQuery } from '../api.ts';
import { FactList, type Fact } from '../parts/facts.tsx';
import { Failure, Field, focusFirstError, inputStyle, Submit, typedIn } from '../parts/form.tsx';
import { Page } from '../parts/page.tsx';
import { useRecord } from '../parts/record.tsx';

/** What someone's badge says, and what is missing for the next one. */
export function Badge() {
  const { t } = useTranslation();
  const { data, error, isPending } = useQuery(trustQuery);
  return (
    <Page title={t('badge.title')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {data && <Details trust={data} />}
    </Page>
  );
}

function Details({ trust }: { trust: MyTrust }) {
  const { t } = useTranslation();
  const record = useRecord();
  const facts: Fact[] = [
    [t('badge.id'), t(`badge.identity.${trust.identity}`)],
    ...(trust.farmVerified === null ? [] : [[t('badge.farm'), t(trust.farmVerified ? 'badge.farmYes' : 'badge.farmNo')] satisfies Fact]),
    [t('badge.record'), record(trust.record)],
  ];
  return (
    <>
      <p className="text-xl font-semibold">{t(`listing.trust.${trust.level}`)}</p>
      <p className="mt-2">{t('badge.lead')}</p>
      <FactList facts={facts} />
      <p>{t('badge.trusted', trust.needs)}</p>
      {trust.farmVerified === false && <p className="mt-2"><Link to="/farms" className="font-semibold text-leaf underline underline-offset-4">{t('farm.list')}</Link></p>}
      {(trust.identity === 'none' || trust.identity === 'failed') && <SendIdentity keepYears={trust.keepYears} />}
    </>
  );
}

function SendIdentity({ keepYears }: { keepYears: number }) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const [wrong, setWrong] = useState(false);
  const send = useMutation({ mutationFn: api.sendIdentity, onSettled: () => queries.invalidateQueries({ queryKey: trustQuery.queryKey }) });
  return (
    <form
      noValidate
      onChange={() => setWrong(false)}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const checked = idNumberSchema.safeParse(typedIn(form, 'idNumber'));
        setWrong(!checked.success);
        if (checked.success) send.mutate(checked.data);
        else focusFirstError(form);
      }}
    >
      <p className="mt-8 rounded-md border-2 border-alert bg-white px-4 py-3 font-semibold">{t('badge.demo')}</p>
      <Field label={t('badge.number')} hint={t('badge.numberHint', { years: keepYears })} error={wrong ? t('badge.numberWrong') : undefined}>
        {(props) => <input {...props} name="idNumber" inputMode="numeric" autoComplete="off" maxLength={9} className={inputStyle} />}
      </Field>
      <Failure error={send.error} />
      <Submit busy={send.isPending}>{t('badge.send')}</Submit>
    </form>
  );
}
