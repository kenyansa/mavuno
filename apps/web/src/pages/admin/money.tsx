import { formatCents, type MoneyAttention } from '@mavuno/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, moneyQuery } from '../../api.ts';
import { Failure, TextButton } from '../../parts/form.tsx';
import { useDay } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';

/** Money that is stuck, and whether our books agree with M-Pesa's. */
export function Money() {
  const { t } = useTranslation();
  const { data, error, isPending } = useQuery(moneyQuery);
  return (
    <Page title={t('money.title')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {data && <Details money={data} />}
    </Page>
  );
}

function Details({ money: { failed, slow, lockedLots, checks, accounts } }: { money: MoneyAttention }) {
  const { t } = useTranslation();
  const day = useDay();
  const isQuiet = !failed.length && !slow.length && !lockedLots.length;
  return (
    <>
      {isQuiet && <p>{t('money.quiet')}</p>}
      <Group title={t('money.failed')} hint={t('money.failedHint')}>
        {failed.map(({ kind, id, reference, amountCents }) => (
          <Row key={id} name={`${t(`money.kind.${kind}`)} ${reference}`} value={formatCents(amountCents)}>
            <Fix label={t('money.retry')} about={reference} fix={() => api.retryTransfer(kind, id)} />
          </Row>
        ))}
      </Group>
      <Group title={t('money.slow')} hint={t('money.slowHint')}>
        {slow.map(({ kind, reference, amountCents }) => (
          <Row key={reference} name={`${t(`money.kind.${kind}`)} ${reference}`} value={formatCents(amountCents)} />
        ))}
      </Group>
      <Group title={t('money.locked')} hint={t('money.lockedHint')}>
        {lockedLots.map(({ id, reference }) => (
          <Row key={id} name={reference}>
            <Fix label={t('money.unlock')} about={reference} fix={() => api.unlockLot(id)} />
          </Row>
        ))}
      </Group>
      <Group title={t('money.checks')} hint={t('money.checksHint')} none={t('money.noChecks')}>
        {checks.map(({ day: on, compared, differences }) => (
          <Row key={on} name={day(on)} value={differences.length ? t('money.differences', { count: differences.length }) : t('money.agree', { count: compared })}>
            {differences.map(({ reference, problem }) => (
              <p key={reference} className="text-base font-semibold text-alert">
                {reference}: {t(`money.problem.${problem}`)}
              </p>
            ))}
          </Row>
        ))}
      </Group>
      <Group title={t('money.accounts')} hint={t('money.accountsHint')} none={t('money.noAccounts')}>
        {accounts.map(({ account, cents }) => (
          <Row key={account} name={t(`money.account.${account}`)} value={formatCents(cents)} />
        ))}
      </Group>
    </>
  );
}

function Group({ title, hint, none, children }: { title: string; hint: string; none?: string; children: ReactNode[] }) {
  if (!children.length && !none) return null;
  return (
    <section>
      <h2 className="mt-8 text-xl font-bold">{title}</h2>
      <p className="text-base text-soft">{hint}</p>
      {children.length ? <ul className="mt-2 divide-y divide-line/40 border-y border-line/40">{children}</ul> : <p className="mt-2">{none}</p>}
    </section>
  );
}

function Row({ name, value, children }: { name: string; value?: string; children?: ReactNode }) {
  return (
    <li className="py-3">
      <p className="flex flex-wrap justify-between gap-x-4">
        <span>{name}</span>
        {value && <span className="font-semibold">{value}</span>}
      </p>
      {children}
    </li>
  );
}

function Fix({ label, about, fix }: { label: string; about: string; fix: () => Promise<null> }) {
  const queries = useQueryClient();
  const run = useMutation({ mutationFn: fix, onSettled: () => queries.invalidateQueries({ queryKey: moneyQuery.queryKey }) });
  return (
    <>
      <TextButton
        aria-label={`${label}: ${about}`}
        aria-disabled={run.isPending}
        onClick={() => {
          if (!run.isPending) run.mutate();
        }}
      >
        {label}
      </TextButton>
      <Failure error={run.error} />
    </>
  );
}
