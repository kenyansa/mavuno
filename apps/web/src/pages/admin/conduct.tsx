import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { conductQuery } from '../../api.ts';
import { Failure } from '../../parts/form.tsx';
import { useClock } from '../../parts/names.ts';
import { Page } from '../../parts/page.tsx';

/** Reports, flags and appeals that wait for a member of staff, the oldest first. */
export function Conduct() {
  const { t } = useTranslation();
  const { data, error, isPending } = useQuery(conductQuery);
  const isEmpty = data && !data.reports.length && !data.flags.length && !data.waiting.length;
  return (
    <Page title={t('conduct.list')}>
      {isPending && <p>{t('loading')}</p>}
      <Failure error={error} />
      {isEmpty && <p>{t('conduct.none')}</p>}
      {data && (
        <>
          <Group title={t('conduct.waiting')}>
            {data.waiting.map((one) => <Item key={one.strikeId} userId={one.userId} title={t(`conduct.why.${one.why}`)} at={one.createdAt} />)}
          </Group>
          <Group title={t('conduct.reports')}>
            {data.reports.map((one) => <Item key={one.id} userId={one.reportedId} title={t(`report.kind.${one.kind}`)} at={one.createdAt} text={one.text} />)}
          </Group>
          <Group title={t('conduct.flags')}>
            {data.flags.map((one) => <Item key={one.id} userId={one.userId} title={t(`conduct.flag.${one.kind}`, { count: one.times })} at={one.createdAt} />)}
          </Group>
        </>
      )}
    </Page>
  );
}

function Group({ title, children }: { title: string; children: ReactNode[] }) {
  if (!children.length) return null;
  return (
    <section className="mt-8">
      <h2 className="text-xl font-bold">{title}</h2>
      <ul className="mt-2 divide-y divide-line/40 border-y border-line/40">{children}</ul>
    </section>
  );
}

function Item({ userId, title, at, text }: { userId: string; title: string; at: string; text?: string }) {
  const clock = useClock();
  return (
    <li className="py-4">
      <Link to={`/admin/people/${userId}`} className="inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4">{title}</Link>
      {text && <p className="break-words whitespace-pre-line">{text}</p>}
      <p className="text-base text-soft">{clock(at)}</p>
    </li>
  );
}
