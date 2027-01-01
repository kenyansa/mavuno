import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { WordsForm } from './words-form.tsx';

interface Props<Details> {
  open: (reason: string) => Promise<Details>;
  children: (details: Details) => ReactNode;
}
/** Somebody's personal details, for a reason that is written down (rule S5). */
export function OpenDetails<Details>({ open, children }: Props<Details>) {
  const { t } = useTranslation();
  const opened = useMutation({ mutationFn: open });
  if (!opened.isSuccess) return <WordsForm label={t('conduct.openWhy')} hint={t('conduct.openHint')} send={t('conduct.openSend')} least={5} most={300} work={opened} />;
  return <div role="status">{children(opened.data)}</div>;
}
