import type { Strike } from '@mavuno/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useClock } from './names.ts';
import { useRule } from './rule-words.ts';

/** One breach, what it brought, and its appeal. */
export function StrikeItem({ strike, children }: { strike: Strike; children?: ReactNode }) {
  const { t } = useTranslation();
  const clock = useClock();
  const rule = useRule();
  const { appeal } = strike;
  return (
    <li className="py-4">
      <h3 className="font-semibold">{rule(strike.rule)}</h3>
      <p className="break-words whitespace-pre-line">{strike.reason}</p>
      <p>
        {t(`standing.brought.${strike.consequence}`)}
        {strike.until && ` ${t('standing.until', { time: clock(strike.until) })}`}
      </p>
      <p className="text-base text-soft">{t(`standing.state.${strike.state}`, { time: clock(strike.expiresAt) })}</p>
      {appeal && (
        <div className="mt-2 border-l-4 border-line pl-4">
          <p className="font-semibold">{t('standing.appealed')}</p>
          <p className="break-words whitespace-pre-line">{appeal.reason}</p>
          <p className="mt-2 font-semibold">{t(`standing.outcome.${appeal.outcome ?? 'waiting'}`)}</p>
          {appeal.answer && <p className="break-words whitespace-pre-line">{appeal.answer}</p>}
        </div>
      )}
      {children}
    </li>
  );
}
