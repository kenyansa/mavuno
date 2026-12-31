import { formatCents } from '@mavuno/shared';
import { useTranslation } from 'react-i18next';

interface SumsProps {
  valueCents: number;
  depositCents: number;
  feeCents: number;
  isPaid?: boolean;
}

/** What an order costs: on Mavuno, and at the farm. */
export function Sums({ valueCents, depositCents, feeCents, isPaid = false }: SumsProps) {
  const { t } = useTranslation();
  const rows = [
    [t('order.produce'), valueCents, false],
    [t('order.deposit'), depositCents, false],
    [t('order.fee'), feeCents, false],
    [t(isPaid ? 'order.paid' : 'order.now'), depositCents + feeCents, true],
    [t('order.balance'), Math.max(0, valueCents - depositCents), true],
  ] as const;
  return (
    <dl className="my-6 divide-y divide-line/40 border-y border-line/40">
      {rows.map(([title, cents, isTotal]) => (
        <div key={title} className={`flex flex-wrap justify-between gap-x-4 py-2 ${isTotal ? 'font-bold' : ''}`}>
          <dt>{title}</dt>
          <dd>{formatCents(cents)}</dd>
        </div>
      ))}
    </dl>
  );
}
